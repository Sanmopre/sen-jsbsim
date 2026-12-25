#include "flight/fleet.h"

#include <algorithm>
#include <stdexcept>
#include <utility>

namespace flight {

namespace {

constexpr double kSettleTime = 20; // s flown before the aircraft is shown to anybody

// A rope as gliders are towed with: it gives a little, and breaks before anything else does.
constexpr double kRope = 50;            // m
constexpr double kRopeStiffness = 900;  // N/m
constexpr double kRopeDamping = 700;    // N s/m
constexpr double kRopeBreaks = 5000;    // N

constexpr double kFlarePeriod = 0.25; // s between two flares
constexpr double kFlareSideways = 12, kFlareDown = 8; // m/s, away from the aircraft

constexpr double kBulletPeriod = 60.0 / Aircraft::kBulletsPerMinute; // s between two bullets
constexpr double kMuzzle = 10;        // m ahead of the aircraft
constexpr double kRail = 3;           // m below it
constexpr double kNearMiss = 8;       // m from the middle of somebody, where a bullet counts as having reached them

// An aircraft counts as a ball of this part of its span. Smaller than the real one, so that only a real hit counts.
constexpr double kBody = 0.25;
constexpr double kLookPeriod = 0.25; // s between two looks at the ground ahead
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
    : name_(std::move(name)), model_(model), airframe_(model, jsbsimRoot, seed), autopilot_(model), pilot_(model), systems_(model)
{
    airframe_.start(start, weather);
    Start early = before(start, norm(airframe_.state().velocity));
    // Without an engine it goes down and slows meanwhile: see where that leads, and start again from the right place.
    for (int again = model.glider ? 2 : 0; again >= 0; --again) {
        airframe_.start(early, weather);
        pilot_.takeOver(airframe_.state());
        pilot_.setHeading(start.heading, Side::shortest);
        pilot_.setAltitude(start.position.alt);
        pilot_.setSpeed(start.calibrated);
        for (int i = 0; i < int(kSettleTime / Airframe::kStep); ++i) step({});
        if (again) early.position = moved(early.position, offsetNed(airframe_.state().position, start.position));
    }
    pilot_.takeNews();
    shown_ = 0;
    span_ = airframe_.property("metrics/bw-ft") * kFoot;
}

Reply Aircraft::fail(Failure failure, int engine)
{
    if (std::string wrong = systems_.fail(failure, engine, state()); !wrong.empty()) return {false, std::move(wrong)};
    return {true, toString(failure)};
}

void Aircraft::adapt()
{
    if (known_ == systems_.changes()) return;
    known_ = systems_.changes();
    const Limits limits = systems_.limits();
    pilot_.setLimits(limits);
    autopilot_.setModel(limits.able);
}

Reply Aircraft::repair()
{
    if (systems_.troubles().empty()) return {false, "nothing is broken"};
    systems_.repair(airframe_);
    adapt(); // so that the next order finds it well
    return {true, "everything works again"};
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

Reply Aircraft::fireBullets(int count)
{
    if (count < 1 || count > kMostBullets) return {false, "between 1 and " + std::to_string(kMostBullets) + " bullets at a time"};
    if (bulletsToFire_ > 0) return {false, "still firing the last ones"};
    bulletsToFire_ = count;
    burstBegins_ = true;
    untilBullet_ = 0;
    return {true, "firing " + std::to_string(count) + (count == 1 ? " bullet" : " bullets")};
}

Reply Aircraft::fireMissile(const std::string& target)
{
    if (!missileFor_.empty()) return {false, "still firing the last one"};
    missileFor_ = target;
    return {true, "missile away, after " + target};
}

std::vector<Shot> Aircraft::releaseShots(double dt)
{
    std::vector<Shot> shots;
    const State& s = state();
    const auto release = [&](Shot::Kind kind, const Vec3& offset, double speed) -> Shot& {
        Shot& shot = shots.emplace_back();
        shot.kind = kind;
        shot.from = name_;
        shot.position = moved(s.position, offset);
        shot.velocity = s.forward * speed;
        return shot;
    };
    const auto nextSalvo = [&] {
        if (++salvos_ == 0) salvos_ = 1; // the standard counts from one
        return salvos_;
    };
    if (!missileFor_.empty()) {
        Shot& missile = release(Shot::Kind::missile, s.down * kRail, Shot::kMissileSpeed);
        missile.target = std::exchange(missileFor_, {});
        missile.salvo = nextSalvo();
        missile.rounds = 1;
    }
    if (bulletsToFire_ > 0 && (untilBullet_ -= dt) <= 0) {
        untilBullet_ += kBulletPeriod;
        Shot& bullet = release(Shot::Kind::bullet, s.forward * kMuzzle, Shot::kBulletSpeed);
        if (std::exchange(burstBegins_, false)) {
            burst_ = nextSalvo();
            bullet.rounds = bulletsToFire_;
        }
        bullet.salvo = burst_;
        --bulletsToFire_;
    }
    return shots;
}

void Aircraft::feelGround(const Terrain* terrain)
{
    const State& s = state();
    const double before = ground_;
    const std::optional<double> known = terrain ? terrain->height(s.position) : std::nullopt;
    ground_ = known.value_or(0);
    airframe_.setGround(ground_);
    // Only what is known well makes a crash. And if the ground moved more than any slope can, it did not come nearer: it has just
    // become known, or known better. Then the aircraft may be inside a mountain through no fault of its own, and flies out.
    const bool sure = !known || terrain->exact(s.position);
    const bool jumped = std::abs(ground_ - before) > 0.5 + 3 * std::hypot(s.velocity.x, s.velocity.y) * Airframe::kStep;
    const bool above = s.position.alt - ground_ >= kTouch;
    wasClear_ = clear_ && sure && !jumped;
    clear_ = above;
}

void Aircraft::step(const std::vector<Traffic>& traffic, Terrain* terrain)
{
    if (terrain && !terrain->unused() && (untilLook_ -= Airframe::kStep) <= 0) {
        untilLook_ = kLookPeriod;
        pilot_.see(lookAhead(*terrain, state(), model_), terrain);
    }
    adapt();
    demand_ = pilot_.fly(airframe_.state(), traffic, name_, autopilot_, Airframe::kStep);
    controls_ = autopilot_.update(airframe_.state(), demand_, Airframe::kStep);
    systems_.step(airframe_, Airframe::kStep);
    for (std::string& text : systems_.takeNews()) pilot_.tell(std::move(text));
    airframe_.step(systems_.pass(controls_, Airframe::kStep));
    feelGround(terrain);
    shown_ += Airframe::kStep;
}

Traffic Aircraft::seenByOthers() const
{
    const State& s = airframe_.state();
    const Vec3 ahead = normalized(s.velocity, s.forward);
    const Vec3 spin = cross(ahead, s.acceleration) * (1 / std::max(30.0, norm(s.velocity))) + ahead * (s.rates.x * std::cos(s.alpha) + s.rates.z * std::sin(s.alpha));
    return {name_, pilot_.leader(), pilot_.chasing(), pilot_.circling(), s.position, s.velocity, s.acceleration, pilot_.settled(), false,
            pilot_.group(), pilot_.asks(), model_.turnRate(), pilot_.lowFuel(), -s.down, spin, pilot_.figure(), pilot_.shift(), pilot_.onRope()};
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
    const double lowest = terrain_.height(start.position).value_or(0) + 300;
    if (start.position.alt < lowest || start.position.alt > model->ceiling)
        throw std::invalid_argument(model->name + " can start between " + std::to_string(int(std::ceil(lowest / kFoot / 100)) * 100) + " ft and " +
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

std::optional<Start> Fleet::behindTug(const std::string& name, const Model& glider, std::string& why)
{
    Aircraft* tug = find(name);
    const double most = 0.72 * glider.maxSpeed;
    why.clear();
    if (!tug) why = "there is nobody called " + name;
    else if (tug->model().glider) why = "a glider cannot tow";
    else if (tug->model().minSpeed > most / 1.15) why = "this aircraft is too fast for a glider: only light ones can tow";
    else if (!towedBy(name).empty()) why = "it has a glider behind it already";
    else if (weather_.turbulence > 3) why = "the air is too rough to tow a glider: the rope would break";
    if (!why.empty()) return {};
    tug->pilot().takeTow(most);
    const State& s = tug->state();
    if (s.calibrated > 1.04 * most || std::abs(s.roll) > 0.1 || std::abs(s.velocity.z) > 1 || norm(s.acceleration) > 0.15 + 0.4 * weather_.turbulence || s.position.alt > 0.95 * glider.ceiling) return {};
    const Vec3 back = normalized(Vec3{s.velocity.x, s.velocity.y, 0}) * -(kRope + norm(tug->airframe().hook()) + 1);
    return Start{moved(s.position, back + Vec3{0, 0, -3}), s.heading, std::min(s.calibrated, glider.maxSpeed)};
}

void Fleet::startTow(const std::string& tug, const std::string& glider)
{
    find(glider)->pilot().hookOn(tug);
    ropes_.push_back({tug, glider});
}

Reply Fleet::release(const std::string& name, const std::string& news)
{
    const auto it = std::find_if(ropes_.begin(), ropes_.end(), [&](const Rope& r) { return r.tug == name || r.glider == name; });
    if (it == ropes_.end()) {
        if (Aircraft* a = find(name)) a->pilot().unhook(news);
        return {false, "there is no rope"};
    }
    for (const std::string& end : {it->tug, it->glider})
        if (Aircraft* a = find(end)) a->airframe().pull({}), a->pilot().unhook(news);
    ropes_.erase(it);
    return {true, "the rope is off"};
}

std::string Fleet::towedBy(const std::string& tug) const
{
    for (const Rope& r : ropes_)
        if (r.tug == tug) return r.glider;
    return {};
}

void Fleet::stepRopes()
{
    std::vector<std::pair<std::string, std::string>> off; // who, and the news
    for (const Rope& r : ropes_) {
        Aircraft *tug = find(r.tug), *glider = find(r.glider);
        if (!tug || !glider || !glider->pilot().onRope() || tug->systems().powerless()) {
            off.emplace_back(tug ? r.tug : r.glider, "the rope is off");
            continue;
        }
        const Vec3 way = offsetNed(glider->state().position, tug->state().position) + tug->airframe().hook() - glider->airframe().hook();
        const double length = norm(way);
        const Vec3 along = way * (1 / std::max(1.0, length));
        const double opening = dot(tug->state().velocity - glider->state().velocity, along);
        const double force = length > kRope ? std::max(0.0, kRopeStiffness * (length - kRope) + kRopeDamping * std::min(1.0, length - kRope) * opening) : 0;
        if (force > kRopeBreaks) {
            off.emplace_back(r.tug, "the rope broke");
            continue;
        }
        glider->airframe().pull(along * force);
        tug->airframe().pull(along * -force);
    }
    for (const auto& [name, news] : off) release(name, news);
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
        stepRopes();
        terrain_.advance(Airframe::kStep);
        for (auto& [name, a] : aircraft_) a->step(traffic, &terrain_);
        stepFlares();
        stepShots(traffic);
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

void Fleet::stepShots(const std::vector<Traffic>& traffic)
{
    constexpr double dt = Airframe::kStep;
    // Whether the shot explodes in this step, and with whom.
    const auto explodes = [&](Shot& shot, std::string& hit) {
        const auto reaches = [&](const Traffic& t, double within) {
            return std::abs(t.position.lat - shot.position.lat) < 0.01 &&
                   nearestWithin(offsetNed(shot.position, t.position), t.velocity - shot.velocity, dt) < within;
        };
        const Traffic* target = nullptr;
        for (const Traffic& t : traffic) {
            const bool missile = shot.kind == Shot::Kind::missile;
            if (missile ? t.id != shot.target : t.id == shot.from) continue;
            if (missile) target = &t;
            if (!reaches(t, missile ? norm(shot.velocity) * dt : kNearMiss)) continue;
            hit = t.id;
            shot.position = t.position;
            return true;
        }
        shot.step(target ? &target->position : nullptr, dt);
        return shot.position.alt <= terrain_.height(shot.position).value_or(0) || (shot.kind == Shot::Kind::missile && shot.spent());
    };
    std::vector<Shot> flying;
    for (Shot& shot : shots_) {
        std::string hit;
        if (explodes(shot, hit)) impacts_.push_back({std::move(shot), std::move(hit)});
        else if (!shot.spent()) flying.push_back(std::move(shot));
    }
    shots_ = std::move(flying);
    for (auto& [name, a] : aircraft_)
        for (Shot& shot : a->releaseShots(dt)) {
            shot.id = ++shotId_;
            if (shot.rounds > 0) launches_.push_back(shot);
            shots_.push_back(std::move(shot));
        }
}

std::vector<Shot> Fleet::takeLaunches() { return std::exchange(launches_, {}); }

std::vector<Impact> Fleet::takeImpacts() { return std::exchange(impacts_, {}); }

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
        if (a->grounded()) {
            const bool gently = (a->model().glider || a->systems().powerless()) && s.velocity.z < 5 && std::abs(s.roll) < 0.4;
            if (gently) landings_.push_back(name);
            else found.push_back({{name}, s.position, s.velocity});
        }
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
    for (const std::string& name : landings_) aircraft_.erase(name);
}

std::vector<Crash> Fleet::takeCrashes() { return std::exchange(crashes_, {}); }

} // namespace flight
