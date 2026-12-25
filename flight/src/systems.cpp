#include "flight/systems.h"

#include <algorithm>
#include <utility>

namespace flight {

namespace {

constexpr double kNotice = 3;       // s until the pilot knows
constexpr double kFelt = 0.7;       // the same for what pulls at the stick
constexpr double kShutDown = 7;     // s until the fuel to a burning engine is off
constexpr double kExtinguished = 28; // s until the fire is out
constexpr double kRelight = 25;     // s until an engine that went out runs again
constexpr double kEmptyIn = 420;    // s in which a leak empties full tanks

constexpr double kFlaps = 0.5;      // where they stick
constexpr double kRudder = 0.15;    // where it sticks, to the right
constexpr double kAilerons = 0.12;  // where one of them sticks
constexpr double kOneAileron = 0.55; // what the other one still does
constexpr double kTornAileron = 0.75; // the same if the stuck one is on the damaged wing, and mostly gone
constexpr double kNoPressure = 0.6; // how far the controls still go
constexpr double kHeavy = 1.5;      // full strokes in a second, at most

// How much of the lift of all of the wing goes with its tip, and how much drag the torn end adds, as a part of the weight.
constexpr double kLostLift = 0.04, kTornDrag = 0.03;

bool movedBy(const Model& model, const std::string& part, const std::string& property)
{
    return std::any_of(model.parts.begin(), model.parts.end(), [&](const Part& p) { return p.type == part && p.property.rfind(property, 0) == 0; });
}

} // namespace

const char* toString(Failure failure)
{
    switch (failure) {
    case Failure::engineFailure: return "engine failure";
    case Failure::flameOut: return "flame-out";
    case Failure::engineFire: return "engine fire";
    case Failure::fuelLeak: return "fuel leak";
    case Failure::flapsStuck: return "stuck flaps";
    case Failure::gearStuck: return "stuck landing gear";
    case Failure::rudderStuck: return "stuck rudder";
    case Failure::aileronsStuck: return "stuck aileron";
    case Failure::hydraulics: return "loss of hydraulic pressure";
    case Failure::wingDamage: return "damaged wing";
    }
    return "";
}

bool Systems::isAboutEngine(Failure f) { return f == Failure::engineFailure || f == Failure::flameOut || f == Failure::engineFire; }

std::vector<Failure> Systems::possible(const Model& model)
{
    std::vector<Failure> list;
    for (int i = 0; i < kFailures; ++i) {
        const auto f = Failure(i);
        if (model.glider && (isAboutEngine(f) || f == Failure::fuelLeak)) continue;
        // The flaps of an F-16 belong to its flight computer, and an F-15 as JSBSim has it shows none.
        if (f == Failure::flapsStuck && !movedBy(model, "leftFlap", "fcs/flap-pos")) continue;
        if (f == Failure::gearStuck && !movedBy(model, "landingGear", "gear/")) continue;
        // Light aircraft move everything with cables.
        if (f == Failure::hydraulics && (model.glider || model.category == "light" || model.category == "warbird")) continue;
        list.push_back(f);
    }
    return list;
}

std::string Systems::nameOf(int engine) const { return engines_ > 1 ? "engine " + std::to_string(engine + 1) : "the engine"; }

std::string Systems::fail(Failure failure, int engine, const State& state)
{
    engines_ = int(state.engines.size());
    const std::vector<Failure> can = possible(model_);
    if (std::find(can.begin(), can.end(), failure) == can.end()) return "this aircraft has nothing that can fail like that";
    if (!isAboutEngine(failure)) {
        if (has(failure)) return std::string("it has a ") + toString(failure) + " already";
        engine = -1;
    } else {
        if (engine == -1)
            for (int i = engines_ - 1; i >= 0; --i)
                if (state.engines[std::size_t(i)].running) engine = i;
        if (engine == -1) return "no engine runs";
        if (engine < 0 || engine >= engines_)
            return engines_ == 1 ? "this aircraft has only engine 1" : "this aircraft has engines 1 to " + std::to_string(engines_);
        const auto same = std::find_if(troubles_.begin(), troubles_.end(), [&](const Trouble& t) { return t.engine == engine; });
        if (same != troubles_.end()) return nameOf(engine) + " has failed already";
        if (!state.engines[std::size_t(engine)].running) return nameOf(engine) + " does not run";
    }
    if (failure == Failure::fuelLeak && state.fuel < 1) return "there is no fuel left";
    Trouble t;
    t.failure = failure;
    t.engine = engine;
    t.burning = failure == Failure::engineFire;
    t.shut = isAboutEngine(failure) && !t.burning;
    if (failure == Failure::fuelLeak) leaking_ = true;
    troubles_.push_back(t);
    return {};
}

void Systems::repair(Airframe& airframe)
{
    troubles_.clear();
    powerless_ = false;
    silent_ = 0;
    ++changes_;
    airframe.tear({});
    airframe.addFuel(std::exchange(leaked_, 0));
    leaking_ = false;
    for (int i = 0; i < int(airframe.state().engines.size()); ++i) airframe.letRun(i, true);
}

bool Systems::has(Failure failure) const
{
    return std::any_of(troubles_.begin(), troubles_.end(), [&](const Trouble& t) { return t.failure == failure; });
}

bool Systems::burning() const
{
    return std::any_of(troubles_.begin(), troubles_.end(), [](const Trouble& t) { return t.burning; });
}

Controls Systems::pass(const Controls& wanted, double dt)
{
    Controls c = wanted;
    for (const Trouble& t : troubles_) {
        switch (t.failure) {
        case Failure::flapsStuck: c.flaps = kFlaps; break;
        case Failure::gearStuck: c.gearDown = true; break;
        case Failure::rudderStuck: c.rudder = kRudder; break;
        case Failure::aileronsStuck:
            c.aileron = has(Failure::wingDamage) ? kTornAileron * c.aileron : kAilerons + kOneAileron * c.aileron;
            break;
        default: break;
        }
    }
    if (has(Failure::hydraulics)) {
        const double step = kHeavy * dt;
        c.aileron = clamp(c.aileron, -kNoPressure, kNoPressure);
        c.elevator = clamp(c.elevator, -kNoPressure, kNoPressure);
        if (!has(Failure::rudderStuck)) c.rudder = clamp(c.rudder, -kNoPressure, kNoPressure);
        if (started_) {
            c.aileron = approach(passed_.aileron, c.aileron, step);
            c.elevator = approach(passed_.elevator, c.elevator, step);
            c.rudder = approach(passed_.rudder, c.rudder, step);
        }
        c.speedbrake = 0;
    }
    // What breaks does not jump into its place either.
    else if (started_ && !troubles_.empty()) {
        c.rudder = approach(passed_.rudder, c.rudder, 3 * dt);
        c.aileron = approach(passed_.aileron, c.aileron, 5 * dt);
    }
    if (started_) c.flaps = approach(passed_.flaps, c.flaps, 0.2 * dt);
    passed_ = c;
    started_ = true;
    return c;
}

void Systems::notice(Trouble& t)
{
    t.noticed = true;
    ++changes_;
    const std::string engine = nameOf(t.engine);
    switch (t.failure) {
    case Failure::engineFailure: news_.push_back(engine + " has failed"); break;
    case Failure::flameOut: news_.push_back(engine + " went out, trying to start it again"); break;
    case Failure::engineFire: news_.push_back("fire in " + engine + ", shutting it down"); break;
    case Failure::fuelLeak: news_.push_back("losing fuel, there is a leak"); break;
    case Failure::flapsStuck: news_.push_back("the flaps came out and are stuck, staying slow"); break;
    case Failure::gearStuck: news_.push_back("the landing gear fell out and stays out, staying slow"); break;
    case Failure::rudderStuck: news_.push_back("the rudder is stuck to the right, holding against it"); break;
    case Failure::aileronsStuck: news_.push_back("an aileron is stuck, turning gently"); break;
    case Failure::hydraulics: news_.push_back("no hydraulic pressure, the controls are heavy"); break;
    case Failure::wingDamage: news_.push_back("the right wing is damaged, holding it up"); break;
    }
}

void Systems::step(Airframe& airframe, double dt)
{
    const State& s = airframe.state();
    engines_ = int(s.engines.size());
    for (Trouble& t : troubles_) {
        const double before = t.age;
        t.age += dt;
        const auto passes = [&](double moment) { return before < moment && t.age >= moment; };
        const bool felt = t.failure == Failure::rudderStuck || t.failure == Failure::aileronsStuck || t.failure == Failure::wingDamage;
        if (passes(felt ? kFelt : kNotice)) notice(t);
        if (t.failure == Failure::engineFire) {
            if (passes(kShutDown)) t.shut = true;
            if (passes(kExtinguished)) {
                t.burning = false;
                news_.push_back("the fire is out");
            }
        }
    }
    // Engines that went out start again, as long as there is something to burn.
    troubles_.erase(std::remove_if(troubles_.begin(), troubles_.end(), [&](const Trouble& t) {
        if (t.failure != Failure::flameOut || t.age < kRelight || s.fuel < 1) return false;
        airframe.letRun(t.engine, true);
        news_.push_back(nameOf(t.engine) + " runs again");
        ++changes_;
        return true;
    }), troubles_.end());
    for (const Trouble& t : troubles_)
        if (t.shut) airframe.letRun(t.engine, false);

    if (has(Failure::fuelLeak)) {
        const double lost = std::min(s.fuel, s.fuelCapacity / kEmptyIn * dt);
        leaking_ = s.fuel > 0.01;
        if (leaking_) leaked_ += lost, airframe.addFuel(-lost);
    }
    if (has(Failure::wingDamage)) {
        const double weight = airframe.mass() * kGravity;
        // The missing piece no longer carries its part, and its edge brakes. Drag goes with the pressure of the air.
        const double qbar = std::min(4.0, s.qbar / model_.tuneQbar);
        airframe.tear({-kTornDrag * weight * qbar, 0, kLostLift * weight * clamp(s.load, -1, 3)});
    }

    const bool running = std::any_of(s.engines.begin(), s.engines.end(), [](const EngineState& e) { return e.running; });
    silent_ = running || model_.glider ? 0 : silent_ + dt;
    if (!powerless_ && silent_ > 4) {
        powerless_ = true;
        ++changes_;
        news_.push_back(s.fuel < 1 ? "out of fuel, gliding" : "no engine left, gliding");
    } else if (powerless_ && running) {
        powerless_ = false;
        ++changes_;
    }
}

Limits Systems::limits() const
{
    Limits l;
    l.model = l.able = model_;
    const auto least = [](double& value, double most) { value = std::min(value, most); };
    const auto careful = [&](double load, double speed) {
        l.model.aerobatic = false;
        least(l.model.maxLoad, load);
        least(l.model.bank, 0.45);
        least(l.model.rollRate, 0.6);
        least(l.mostSpeed, speed);
    };
    // Something pulls to one side all the time: find out soon how much stick holds against it.
    const auto steady = [&] { l.model.roll.i = l.able.roll.i = std::max(model_.roll.i, model_.roll.ff); };
    for (const Trouble& t : troubles_) {
        if (!t.noticed) continue;
        switch (t.failure) {
        case Failure::engineFailure:
        case Failure::flameOut:
        case Failure::engineFire: careful(3.5, 1e9); break;
        // Slowly, to make it last.
        case Failure::fuelLeak: careful(3.5, std::max(1.4 * model_.minSpeed, 0.75 * model_.cruiseSpeed)); break;
        case Failure::flapsStuck: careful(2, 1.5 * model_.minSpeed); break;
        case Failure::gearStuck: careful(2, 1.6 * model_.minSpeed); break;
        case Failure::rudderStuck: steady(), careful(2.5, model_.cruiseSpeed); break;
        case Failure::aileronsStuck: least(l.able.rollRate, 0.4 * model_.rollRate), steady(), careful(2.5, model_.cruiseSpeed); break;
        case Failure::hydraulics: least(l.able.rollRate, 0.5 * model_.rollRate), careful(2.5, model_.cruiseSpeed); break;
        case Failure::wingDamage: least(l.able.maxLoad, 5), steady(), careful(2, std::max(1.4 * model_.minSpeed, 0.85 * model_.cruiseSpeed)); break;
        }
        if (l.trouble.empty() || isAboutEngine(t.failure)) l.trouble = toString(t.failure);
    }
    if (powerless_) {
        careful(3.5, 1e9);
        l.powerless = true;
        l.model.glider = l.able.glider = true;
        // Not as slowly as it may: something has to be left for coming down gently.
        l.model.glideSpeed = clamp(model_.glideSpeed, 1.3 * model_.minSpeed, 1.6 * model_.minSpeed);
        l.trouble = "engine out";
    }
    return l;
}

std::vector<std::string> Systems::takeNews() { return std::exchange(news_, {}); }

} // namespace flight
