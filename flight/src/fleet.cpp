#include "flight/fleet.h"

#include <stdexcept>

namespace flight {

namespace {

constexpr double kSettleTime = 20; // s flown before the aircraft is shown to anybody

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
}

void Aircraft::step(const std::vector<Traffic>& traffic)
{
    demand_ = pilot_.fly(airframe_.state(), traffic, name_, autopilot_, Airframe::kStep);
    controls_ = autopilot_.update(airframe_.state(), demand_, Airframe::kStep);
    airframe_.step(controls_);
}

Traffic Aircraft::seenByOthers() const
{
    const State& s = airframe_.state();
    return {name_, pilot_.leader(), pilot_.chasing(), s.position, s.velocity, s.acceleration, pilot_.settled()};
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
        for (auto& [name, a] : aircraft_) a->step(traffic);
    }
}

} // namespace flight
