#include "flight/fleet.h"

#include <algorithm>
#include <stdexcept>
#include <utility>

namespace flight {

namespace {

constexpr double kSettleTime = 20; // s flown before the aircraft is shown to anybody

constexpr double kFlarePeriod = 0.25; // s between two flares
constexpr double kFlareSideways = 12, kFlareDown = 8; // m/s, away from the aircraft

// An aircraft counts as a ball of this part of its span. Smaller than the real one, so that only a real hit counts.
constexpr double kBody = 0.25;
constexpr double kTouch = 3; // m above the ground. There are no landings, so whoever gets there has crashed.

// So far behind the wanted position that the aircraft gets there just when it has settled.
Start before(const Start& start, double trueSpeed)
{
    Start s = start;
    const double back = -trueSpeed * kSettleTime;
    s.position = moved(start.position, {back * std::cos(start.heading), back * std::sin(start.heading), 0});
    return s;
}

} // namespace

Aircraft::Aircraft(std::string name, const Model& model, const std::string& jsbsimRoot, const Start& start,
                   const Weather& weather, std::uint32_t seed)
    : name_(std::move(name)), model_(model), airframe_(model, jsbsimRoot, seed), autopilot_(model), pilot_(model)
{
    airframe_.start(start, weather);
    airframe_.start(before(start, norm(airframe_.state().velocity)), weather);
    pilot_.takeOver(airframe_.state());
    pilot_.setHeading(start.heading, Side::shortest);
    pilot_.setAltitude(start.position.alt);
    pilot_.setSpeed(start.calibrated);
    for (int i = 0; i < int(kSettleTime / Airframe::kStep); ++i) step({});
    pilot_.takeNews();
    shown_ = 0;
    span_ = airframe_.property("metrics/bw-ft") * kFoot;
}

Reply Aircraft::dropFlares(int count)
{
    if (count < 1 || count > kMostFlares) return {false, "between 1 and " + std::to_string(kMostFlares) + " flares at a time"};
    if (flaresToDrop_ > 0) return {false, "still dropping the last ones"};
    flaresToDrop_ = count;
    untilFlare_ = 0;
    return {true, "dropping " + std::to_string(count) + (count == 1 ? " flare" : " flares")};
}

std::optional<Flare> Aircraft::releaseFlare(double dt)
{
    if (flaresToDrop_ == 0) return {};
    untilFlare_ -= dt;
    if (untilFlare_ > 0) return {};
    untilFlare_ += kFlarePeriod;
    --flaresToDrop_;
    flareToTheRight_ = !flareToTheRight_;
    const State& s = state();
    Flare flare;
    flare.position = moved(s.position, s.down * 2);
    flare.velocity = s.velocity + s.right * (flareToTheRight_ ? kFlareSideways : -kFlareSideways) + s.down * kFlareDown;
    return flare;
}

void Aircraft::step(const std::vector<Traffic>& traffic)
{
    demand_ = pilot_.fly(airframe_.state(), traffic, name_, autopilot_, Airframe::kStep);
    controls_ = autopilot_.update(airframe_.state(), demand_, Airframe::kStep);
    airframe_.step(controls_);
    shown_ += Airframe::kStep;
}

Traffic Aircraft::seenByOthers() const
{
    const State& s = airframe_.state();
    return {name_, pilot_.leader(), pilot_.chasing(), pilot_.circling(), s.position, s.velocity, s.acceleration, pilot_.settled()};
}

Fleet::Fleet(const std::filesystem::path& models, std::string jsbsimRoot)
    : models_(loadModels(models)), jsbsimRoot_(std::move(jsbsimRoot))
{
    if (!std::filesystem::is_directory(std::filesystem::path(jsbsimRoot_) / "aircraft"))
        throw std::runtime_error("no JSBSim aircraft in " + jsbsimRoot_);
}

const Model* Fleet::findModel(const std::string& id) const
{
    for (const Model& m : models_)
        if (m.id == id) return &m;
    return nullptr;
}

Aircraft* Fleet::find(const std::string& name)
{
    const auto it = aircraft_.find(name);
    return it == aircraft_.end() ? nullptr : it->second.get();
}

Aircraft& Fleet::spawn(const std::string& name, const std::string& modelId, const Start& start)
{
    const Model* model = findModel(modelId);
    if (!model) throw std::invalid_argument("no aircraft model '" + modelId + "'");
    if (name.empty() || name.find_first_of(" \t\n\"'/") != std::string::npos)
        throw std::invalid_argument("'" + name + "' is not a usable name: no spaces, quotes or slashes");
    if (find(name)) throw std::invalid_argument("there already is an aircraft called " + name);
    if (std::abs(start.position.lat) > 85 || std::abs(start.position.lon) > 180)
        throw std::invalid_argument("that is not a position on the map");
    if (start.position.alt < 300 || start.position.alt > model->ceiling)
        throw std::invalid_argument(model->name + " can start between 1000 ft and " +
                                    std::to_string(int(model->ceiling / kFoot)) + " ft");
    if (start.calibrated < model->minSpeed || start.calibrated > model->maxSpeed)
        throw std::invalid_argument(model->name + " flies between " + std::to_string(int(std::lround(model->minSpeed / kKnot))) +
                                    " and " + std::to_string(int(std::lround(model->maxSpeed / kKnot))) + " kt");
    auto aircraft = std::make_unique<Aircraft>(name, *model, jsbsimRoot_, start, weather_, ++seed_);
    return *(aircraft_[name] = std::move(aircraft));
}

void Fleet::setWeather(const Weather& weather)
{
    weather_ = weather;
    for (auto& [name, a] : aircraft_) a->airframe().setWeather(weather);
}

void Fleet::advance(double seconds)
{
    pending_ += seconds;
    std::vector<Traffic> traffic;
    while (pending_ >= Airframe::kStep - 1e-9) {
        pending_ -= Airframe::kStep;
        traffic.clear();
        for (const auto& [name, a] : aircraft_) traffic.push_back(a->seenByOthers());
        const double early = pending_ + Airframe::kStep; // s from this step to the moment that the visitors were given for
        for (const Visitor& v : visitors_) {
            Traffic& t = traffic.emplace_back();
            t.id = v.name;
            t.position = moved(v.position, v.velocity * -early + v.acceleration * (0.5 * early * early));
            t.velocity = v.velocity - v.acceleration * early;
            t.acceleration = v.acceleration;
            t.surface = v.surface;
        }
        for (auto& [name, a] : aircraft_) a->step(traffic);
        stepFlares();
        findCrashes();
    }
}

void Fleet::stepFlares()
{
    for (Flare& flare : flares_) flare.step(weather_.wind, Airframe::kStep);
    flares_.erase(std::remove_if(flares_.begin(), flares_.end(), [](const Flare& f) { return f.burnt(); }), flares_.end());
    for (auto& [name, a] : aircraft_)
        if (std::optional<Flare> flare = a->releaseFlare(Airframe::kStep)) {
            flare->id = ++flareId_;
            flares_.push_back(*flare);
        }
}

void Fleet::findCrashes()
{
    const auto lose = [&](Crash crash) {
        for (const std::string& name : crash.aircraft) aircraft_.erase(name);
        crashes_.push_back(std::move(crash));
    };
    std::vector<const Aircraft*> flying;
    std::vector<Crash> found;
    for (const auto& [name, a] : aircraft_) {
        const State& s = a->state();
        if (s.heightAboveGround < kTouch) found.push_back({{name}, s.position, s.velocity});
        else if (a->solid()) flying.push_back(a.get());
    }
    for (std::size_t i = 0; i < flying.size(); ++i) {
        if (!flying[i]) continue;
        for (std::size_t k = i + 1; k < flying.size(); ++k) {
            if (!flying[k]) continue;
            const State &a = flying[i]->state(), &b = flying[k]->state();
            // Far apart is told quickly; a degree of latitude is 111 km everywhere.
            if (std::abs(a.position.lat - b.position.lat) > 0.01) continue;
            const Vec3 offset = offsetNed(a.position, b.position);
            if (nearestWithin(offset, b.velocity - a.velocity, Airframe::kStep) >= kBody * (flying[i]->span() + flying[k]->span()))
                continue;
            found.push_back({{flying[i]->name(), flying[k]->name()}, moved(a.position, offset * 0.5), a.velocity});
            flying[k] = nullptr;
            break;
        }
    }
    for (Crash& crash : found) lose(std::move(crash));
}

std::vector<Crash> Fleet::takeCrashes() { return std::exchange(crashes_, {}); }

} // namespace flight
