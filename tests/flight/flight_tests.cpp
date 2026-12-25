// Flies the aircraft models without sen and checks that they move like aircraft.
//
//   flight_tests              runs everything
//   flight_tests <case>...    runs these cases, such as "turn/f16"; -v also prints what was measured
//   flight_tests --list
#include "surveyor.h"

#include "flight/fleet.h"

#include <cstdio>
#include <cstring>
#include <functional>
#include <map>
#include <sstream>
#include <tuple>
#include <vector>

using namespace flight;

namespace {

bool verbose = false;
std::vector<std::string> failures;

void check(bool ok, const std::string& what)
{
    if (!ok && failures.size() < 20) failures.push_back(what);
}

template <typename T>
std::string str(T value)
{
    std::ostringstream s;
    s << value;
    return s.str();
}

// The number must lie in this range.
void measure(const std::string& what, double value, double least, double most)
{
    const bool ok = value >= least && value <= most;
    const std::string line = what + " is " + str(value) + ", allowed " + str(least) + " to " + str(most);
    if (verbose) std::printf("    %s %s\n", ok ? " " : "!", line.c_str());
    check(ok, line);
}

double degrees(double radians) { return radians / kDeg; }

// Watches one aircraft at every step and notices what no aircraft can do.
class Watch {
public:
    explicit Watch(const Aircraft& aircraft) : a_(aircraft), last_(aircraft.state()) {}

    double maxLoad = -99, minLoad = 99, maxBank = 0, maxSlip = 0, lowest = 1e9, highest = -1e9, slowest = 1e9, fastest = 0;
    bool stalls = false; // is meant to fly past the stall

    void look()
    {
        const State& s = a_.state();
        const Model& m = a_.model();
        const double dt = Airframe::kStep;
        const std::string who = a_.name() + " at " + str(s.time) + " s: ";
        check(std::isfinite(s.position.alt + s.roll + s.pitch + s.heading + s.airspeed), who + "the state is not a number");

        // Moves by its velocity, and changes that by its acceleration: no jumps.
        const Vec3 step = offsetNed(last_.position, s.position);
        const Vec3 mean = (s.velocity + last_.velocity) * 0.5;
        check(norm(step - mean * dt) < 0.02, who + "jumped " + str(norm(step - mean * dt)) + " m");
        const Vec3 change = s.velocity - last_.velocity;
        check(norm(change) < 1.6 * m.maxLoad * kGravity * dt, who + "velocity jumped " + str(norm(change)) + " m/s");
        check(norm(change - s.acceleration * dt) < 0.25, who + "velocity and acceleration disagree");
        // Turns by its rates.
        const double turned = std::acos(clamp(dot(s.forward, last_.forward), -1, 1));
        const double rates = std::hypot(s.rates.y, s.rates.z);
        check(turned < (rates + 0.05) * dt + 0.002, who + "the nose jumped");
        if (!stalls) {
            check(std::abs(s.rates.x) < 1.35 * m.rollRate + 0.1, who + "rolls at " + str(degrees(s.rates.x)) + " deg/s");
            check(std::abs(s.rates.x - last_.rates.x) < 6 * m.rollAccel * dt + 0.02, who + "the roll starts with a jerk");
            check(s.alpha < m.maxAlpha + 0.05, who + "angle of attack " + str(degrees(s.alpha)) + " deg");
        }

        // Stays within what the airframe takes.
        check(s.load < 1.08 * m.maxLoad + 0.1 && s.load > m.minLoad - 0.4, who + str(s.load) + " g");
        check(s.calibrated < 1.06 * m.maxSpeed, who + "too fast, " + str(s.calibrated / kKnot) + " kt");
        check(s.heightAboveGround > 30, who + "too low, " + str(s.heightAboveGround) + " m");
        for (const EngineState& e : s.engines) check(e.running, who + "an engine stopped");

        maxLoad = std::max(maxLoad, s.load);
        minLoad = std::min(minLoad, s.load);
        maxBank = std::max(maxBank, std::abs(s.roll));
        maxSlip = std::max(maxSlip, std::abs(s.beta));
        lowest = std::min(lowest, s.position.alt);
        highest = std::max(highest, s.position.alt);
        slowest = std::min(slowest, s.calibrated);
        fastest = std::max(fastest, s.calibrated);
        last_ = s;
    }

private:
    const Aircraft& a_;
    State last_;
};

struct Sky {
    Fleet fleet{MODEL_FOLDER, JSBSIM_FOLDER};
    std::map<std::string, Watch> watches;
    std::vector<std::string> news;
    std::vector<Visitor> visitors; // they go on as their velocity and acceleration say
    double time = 0;

    Aircraft& add(const std::string& name, const std::string& model, Vec3 offset = {}, double heading = 0, double speed = 0,
                  double altitude = 0)
    {
        const Model* m = fleet.findModel(model);
        if (!m) throw std::runtime_error("no model " + model);
        Start start;
        start.position = moved({47, 11, altitude > 0 ? altitude : m->cruiseAltitude}, offset);
        start.heading = heading;
        start.calibrated = speed > 0 ? speed : m->cruiseSpeed;
        Aircraft& a = fleet.spawn(name, model, start);
        watches.emplace(name, Watch(a));
        return a;
    }

    // Flies on; stops early when `until` says so. Returns the time flown.
    double fly(double seconds, const std::function<bool()>& until = {})
    {
        for (double t = 0; t < seconds; t += Airframe::kStep) {
            const double dt = Airframe::kStep;
            for (Visitor& v : visitors) {
                v.position = moved(v.position, v.velocity * dt + v.acceleration * (0.5 * dt * dt));
                v.velocity = v.velocity + v.acceleration * dt;
            }
            if (!visitors.empty()) fleet.setVisitors(visitors);
            fleet.advance(dt);
            // The other tests hold on to their aircraft, and none of them should lose one.
            for (const Crash& crash : fleet.takeCrashes()) throw std::runtime_error(crash.aircraft.front() + " crashed");
            time += Airframe::kStep;
            for (auto& [name, watch] : watches) watch.look();
            for (const auto& [name, a] : fleet.aircraft())
                for (std::string& n : a->pilot().takeNews()) {
                    if (verbose) std::printf("      %6.1f s %s: %s\n", time, name.c_str(), n.c_str());
                    news.push_back(name + ": " + n);
                }
            if (until && until()) return t;
        }
        return seconds;
    }

    bool heard(const std::string& text) const
    {
        for (const std::string& n : news)
            if (n.find(text) != std::string::npos) return true;
        return false;
    }
};

void accept(const Reply& reply) { check(reply.accepted, "refused: " + reply.message); }
void refuse(const Reply& reply) { check(!reply.accepted, "should have refused: " + reply.message); }

double climbOf(const State& s) { return std::asin(clamp(-s.velocity.z / std::max(1.0, norm(s.velocity)), -1, 1)); }
double headingError(const State& s, double wanted) { return degrees(std::abs(wrapPi(s.heading - wanted))); }

// ---------------------------------------------------------------------------------------------- one aircraft, any model

void straightAndLevel(const std::string& model)
{
    Sky sky;
    Aircraft& a = sky.add("one", model);
    const double altitude = a.model().cruiseAltitude;
    sky.fly(60);
    const Watch& w = sky.watches.at("one");
    measure("lowest, m from the altitude", w.lowest - altitude, -8, 8);
    measure("highest, m from the altitude", w.highest - altitude, -8, 8);
    measure("heading error, deg", headingError(a.state(), 0), 0, 1);
    measure("speed error, kt", (a.state().calibrated - a.model().cruiseSpeed) / kKnot, -5, 5);
    measure("most bank, deg", degrees(w.maxBank), 0, 2);
    measure("most sideslip, deg", degrees(w.maxSlip), 0, 0.7);
    measure("load, g", w.maxLoad, 0.97, 1.05);
}

// Where the Mach number limits the speed. The nose must not come up against overspeed there.
void highUp(const std::string& model)
{
    Sky sky;
    const double altitude = 35000 * kFoot;
    const Aircraft& a = sky.add("one", model, {}, 0, 0, altitude);
    sky.fly(120);
    measure("altitude, m off", a.state().position.alt - altitude, -8, 8);
    measure("Mach number", a.state().mach, 0.9 * a.model().maxMach, a.model().maxMach);
}

void turn(const std::string& model)
{
    for (const double sign : {1.0, -1.0}) {
        Sky sky;
        Aircraft& a = sky.add("one", model);
        const Model& m = a.model();
        const double altitude = m.cruiseAltitude, wanted = sign * 120 * kDeg;
        accept(a.pilot().setHeading(wrap2Pi(wanted), Side::shortest));
        double overshoot = 0, flown = 0, steadyLoad = 0, steadyBank = 0, steadySlip = 0;
        int steady = 0;
        sky.fly(240, [&] {
            const State& s = a.state();
            flown += s.rates.z * std::cos(s.roll) * Airframe::kStep;
            const double left = sign * wrapPi(wanted - s.heading);
            if (left < 0 && left > -1) overshoot = std::max(overshoot, -left);
            if (left > 40 * kDeg && left < 80 * kDeg) {
                steadyLoad += s.load, steadyBank += std::abs(s.roll), steadySlip += std::abs(s.beta), ++steady;
                check(sign * s.roll > 0, "banks to the outside of the turn");
            }
            return false;
        });
        const Watch& w = sky.watches.at("one");
        check(steady > 0, "never got into the turn");
        steady = std::max(steady, 1);
        measure("bank in the turn, deg", degrees(steadyBank / steady), degrees(m.bank) - 4, degrees(m.bank) + 3);
        // A level turn needs 1/cos(bank) g, whatever the aircraft.
        measure("load against 1/cos(bank)", steadyLoad / steady * std::cos(steadyBank / steady), 0.95, 1.05);
        measure("sideslip in the turn, deg", degrees(steadySlip / steady), 0, 0.8);
        measure("overshoot, deg", degrees(overshoot), 0, 2.5);
        measure("heading error, deg", headingError(a.state(), wanted), 0, 1);
        measure("altitude lost, m", altitude - w.lowest, -1, 30);
        measure("altitude gained, m", w.highest - altitude, -1, 30);
        measure("slowest, kt", w.slowest / kKnot, m.minSpeed / kKnot, 999);
    }
}

void climbAndDescend(const std::string& model)
{
    Sky sky;
    const double base = std::max(1200.0, 0.5 * sky.fleet.findModel(model)->cruiseAltitude);
    Aircraft& a = sky.add("one", model, {}, 1.0, 0, base);
    const Model& m = a.model();
    Watch& w = sky.watches.at("one");
    for (const double step : {900.0, -900.0}) {
        const double from = a.state().position.alt, to = from + step;
        accept(a.pilot().setAltitude(to));
        w.lowest = 1e9, w.highest = -1e9, w.maxLoad = -99, w.minLoad = 99;
        const double t = sky.fly(700, [&] { return std::abs(a.state().position.alt - to) < 15; });
        measure(step > 0 ? "average climb, fpm" : "average descent, fpm", std::abs(step) / t / kFoot * 60,
                std::min(200.0, 0.3 * m.climbRate / kFoot * 60), 1.1 * std::max(m.climbRate, m.sinkRate) / kFoot * 60);
        sky.fly(40);
        measure("altitude error, m", a.state().position.alt - to, -6, 6);
        measure("overshoot, m", step > 0 ? w.highest - to : to - w.lowest, -9, 12);
        measure("load, g", w.maxLoad, 1, 1 + 1.6 * m.comfortLoad);
        measure("least load, g", w.minLoad, 1 - 1.6 * m.comfortLoad, 1);
        measure("slowest, kt from the speed", (w.slowest - m.cruiseSpeed) / kKnot, -0.12 * m.cruiseSpeed / kKnot, 0);
    }
}

void changeSpeed(const std::string& model)
{
    Sky sky;
    Aircraft& a = sky.add("one", model);
    const Model& m = a.model();
    const double altitude = m.cruiseAltitude;
    for (const double speed : {std::max(1.1 * m.minSpeed, 0.75 * m.cruiseSpeed), m.cruiseSpeed}) {
        accept(a.pilot().setSpeed(speed));
        const double t = sky.fly(400, [&] { return std::abs(a.state().calibrated - speed) < 2 * kKnot; });
        measure("time to change speed, s", t, 1, 300);
        sky.fly(30);
        measure("speed error, kt", (a.state().calibrated - speed) / kKnot, -6, 6);
    }
    const Watch& w = sky.watches.at("one");
    measure("lowest, m from the altitude", w.lowest - altitude, -25, 1);
    measure("highest, m from the altitude", w.highest - altitude, -1, 25);
}

void roughAir(const std::string& model)
{
    Sky sky;
    Aircraft& a = sky.add("one", model);
    sky.fleet.setWeather({{-15, 20, 0}, 3});
    sky.fly(20);
    accept(a.pilot().setHeading(90 * kDeg, Side::shortest));
    double sum = 0, squares = 0;
    int n = 0;
    sky.fly(150, [&] {
        if (sky.time > 90) sum += a.state().load, squares += a.state().load * a.state().load, ++n;
        return false;
    });
    const Watch& w = sky.watches.at("one");
    const double shake = std::sqrt(std::max(0.0, squares / n - sum / n * sum / n));
    measure("shaking, g rms", shake, 0.005, 0.5);
    measure("heading error, deg", headingError(a.state(), 90 * kDeg), 0, 8);
    measure("altitude error, m", a.state().position.alt - a.model().cruiseAltitude, -60, 60);
    measure("slowest, part of the least speed", w.slowest / a.model().minSpeed, 0.9, 99);
}

void route(const std::string& model)
{
    Sky sky;
    Aircraft& a = sky.add("one", model);
    const Model& m = a.model();
    const double v = a.state().airspeed;
    const double radius = v * v / (kGravity * std::tan(m.bank));
    const double leg = 4 * radius + 40 * v; // room for the turns
    const GeoPoint home = a.state().position;
    std::vector<Waypoint> points;
    for (const Vec3 p : {Vec3{leg, 0, 0}, Vec3{leg, leg, 0}, Vec3{0, leg, 0}}) points.push_back({moved(home, p), false, {}});
    points[1].hasAltitude = true;
    points[1].position.alt = m.cruiseAltitude + 200;
    accept(a.pilot().flyRoute(points, false));

    std::vector<double> nearest(3, 1e9);
    double aside = 0;
    int samples = 0;
    sky.fly(4 * leg / v, [&] {
        const GeoPoint& p = a.state().position;
        for (int i = 0; i < 3; ++i) nearest[i] = std::min(nearest[i], distance(p, points[i].position));
        // Halfway along the second leg it has to be on the line.
        const Vec3 off = offsetNed(home, p);
        if (off.y > 0.55 * leg && off.y < 0.65 * leg && off.x > 0.5 * leg) aside = std::max(aside, std::abs(off.x - leg)), ++samples;
        return sky.heard("route finished");
    });
    check(sky.heard("route finished"), "never finished the route");
    for (int i = 0; i < 3; ++i) measure("passes a waypoint at, m", nearest[i], 0, std::max(400.0, 1.2 * radius));
    check(samples > 0, "never flew the second leg");
    measure("off the line of a leg, m", aside, 0, 0.12 * radius + 60);
    measure("altitude error, m", a.state().position.alt - m.cruiseAltitude - 200, -15, 15);
}

void orbit(const std::string& model)
{
    for (const double wind : {0.0, 0.1}) {
        Sky sky;
        Aircraft& a = sky.add("one", model);
        const Model& m = a.model();
        const double v = a.state().airspeed;
        sky.fleet.setWeather({{wind * v, 0, 0}, 0});
        const double radius = 2 * v * v / (kGravity * std::tan(m.bank));
        const GeoPoint centre = moved(a.state().position, {2 * radius, 2 * radius, 0});
        const bool clockwise = wind == 0;
        accept(a.pilot().orbit(centre, radius, clockwise));
        sky.fly(4 * radius / v + 60);
        double worst = 0, sense = 0;
        sky.fly(2 * kPi * radius / v, [&] {
            const State& s = a.state();
            worst = std::max(worst, std::abs(distance(centre, s.position) - radius));
            const Vec3 off = offsetNed(centre, s.position);
            sense = (off.x * s.velocity.y - off.y * s.velocity.x) * (clockwise ? 1 : -1);
            check(sense > 0, "flies round the wrong way");
            return false;
        });
        measure("off the circle, part of the radius", worst / radius, 0, wind > 0 ? 0.06 : 0.03);
    }
}

void hardTurn(const std::string& model)
{
    Sky sky;
    Aircraft& a = sky.add("one", model);
    const Model& m = a.model();
    const double load = std::min(0.75 * m.maxLoad, 6.0);
    accept(a.pilot().hardTurn(170 * kDeg, Side::right, load));
    double altitudeOff = 0;
    const double t = sky.fly(200, [&] {
        altitudeOff = std::max(altitudeOff, std::abs(a.state().position.alt - m.cruiseAltitude));
        return sky.heard("turn finished");
    });
    check(sky.heard("turn finished"), "never finished the turn");
    const Watch& w = sky.watches.at("one");
    measure("time, s", t, 3, 120);
    measure("most load, g", w.maxLoad, 1.1, load + 0.5);
    measure("altitude change, m", altitudeOff, 0, 60);
    sky.fly(20);
    measure("heading error, deg", headingError(a.state(), 170 * kDeg), 0, 3);
    refuse(a.pilot().hardTurn(0, Side::left, m.maxLoad + 1));
}

void pullUp(const std::string& model)
{
    Sky sky;
    const Model& known = *sky.fleet.findModel(model);
    Aircraft& a = sky.add("one", model, {}, 0, 0, 700);
    refuse(a.pilot().setAltitude(20));
    // A floor that rises, as a hill would: the aircraft has to climb away by itself.
    a.pilot().setFloor(1600);
    sky.fly(120);
    check(sky.heard("pulling up"), "did not notice");
    measure("height reached, m", a.state().heightAboveGround, 850, 6000);
    measure("least speed, part of the slowest allowed", sky.watches.at("one").slowest / known.minSpeed, 0.85, 99);
}

// The ground comes up during a split S, when the aircraft is on its back and diving: the pilot has to see in time how much
// height it takes to roll upright and pull out.
void pullUpFromDive(const std::string& model)
{
    for (const double below : {300.0, 600.0, 900.0}) {
        Sky sky;
        Aircraft& a = sky.add("one", model, {}, 0, 0, 7200);
        accept(a.pilot().flyFigure(Figure::splitS, true));
        const double keep = a.state().heightAboveGround - below;
        a.pilot().setFloor(keep / 0.6); // the pilot keeps 0.6 of it in a dive
        sky.fly(40);
        check(sky.heard("pulling up"), "did not notice");
        measure("height kept, less what was asked for, m", sky.watches.at("one").lowest - keep, -60, below);
    }
}

void movingParts(const std::string& model)
{
    Sky sky;
    Aircraft& a = sky.add("one", model);
    const Model& m = a.model();
    std::map<std::string, std::size_t> index;
    for (std::size_t i = 0; i < m.parts.size(); ++i) index[m.parts[i].type] = i;
    check(m.parts.size() >= 7, "only " + str(m.parts.size()) + " moving parts");
    const auto part = [&](const std::string& name) {
        return index.count(name) ? a.airframe().parts()[index[name]] : (check(false, "no " + name), 0.0);
    };
    for (const double sign : {1.0, -1.0}) {
        // Rolling into a turn: the aileron on the side of the turn goes up, the other one down.
        accept(a.pilot().setHeading(wrap2Pi(a.state().heading + sign * 120 * kDeg), Side::shortest));
        double left = 0, right = 0;
        sky.fly(1.5, [&] {
            left = std::max(left, sign * part("leftAileron"));
            right = std::max(right, -sign * part("rightAileron"));
            return false;
        });
        measure("aileron on the outside goes down, deg", degrees(left), 0.05, 45);
        measure("aileron on the inside goes up, deg", degrees(right), 0.05, 45);
        sky.fly(40);
    }
    // Pulling: the trailing edge of the tail goes up. Compare it with level flight.
    const double before = part("leftStabilatorStabilatorNumber1") + part("rightStabilatorStabilatorNumber2");
    double most = 0;
    accept(a.pilot().hardTurn(wrap2Pi(a.state().heading + 170 * kDeg), Side::right, std::min(3.0, 0.7 * m.maxLoad)));
    sky.fly(8, [&] {
        most = std::max(most, before - part("leftStabilatorStabilatorNumber1") - part("rightStabilatorStabilatorNumber2"));
        return false;
    });
    measure("tail trailing edge goes up in a pull, deg", degrees(most) / 2, 0.1, 45);

    // Whatever else is published has to answer the lever that moves it.
    const auto operate = [&](const std::string& name, double least, const std::function<void(Controls&)>& set) {
        if (!index.count(name)) return;
        Airframe airframe(m, JSBSIM_FOLDER);
        airframe.start({{47, 11, 1500}, 0, 0.9 * m.cruiseSpeed}, {});
        Controls c = a.controls();
        for (int i = 0; i < 120; ++i) airframe.step(c);
        const double from = airframe.parts()[index[name]];
        set(c);
        double moved = 0;
        for (int i = 0; i < 1800; ++i) {
            airframe.step(c);
            moved = std::max(moved, std::abs(airframe.parts()[index[name]] - from));
            if (moved > least || airframe.state().heightAboveGround < 100) break;
        }
        measure(name + " moves", moved, least, 7);
    };
    for (const char* flap : {"leftFlap", "rightFlap"}) operate(flap, 0.1, [](Controls& c) { c.flaps = 1; });
    for (const char* gear : {"landingGear", "landingGearNose", "landingGearLeftMain", "landingGearRightMain"})
        operate(gear, 0.9, [](Controls& c) { c.gearDown = true; });
    operate("speedBrake", 0.5, [](Controls& c) { c.speedbrake = 1; });
    operate("rudder", 0.02, [](Controls& c) { c.rudder = 1; });
    for (const auto& [name, i] : index)
        if (name.rfind("propeller", 0) == 0) measure(name + ", rad/s", part(name), 50, 350);
}

// ---------------------------------------------------------------------------------------------- figures

void figure(const std::string& model, Figure f)
{
    for (const bool right : {true, false}) {
        Sky sky;
        const double altitude = f == Figure::splitS ? (model == "t38" || model == "f15" ? 7500 : 5500) : std::max(3500.0, 0.6 * sky.fleet.findModel(model)->cruiseAltitude);
        Aircraft& a = sky.add("one", model, {}, 0, 0, altitude);
        accept(a.pilot().flyFigure(f, right));
        bool inverted = false;
        double steepest = 0, rolled = 0;
        const double t = sky.fly(150, [&] {
            const State& s = a.state();
            inverted = inverted || -s.down.z < -0.9;
            steepest = std::max(steepest, -s.forward.z);
            rolled += s.rates.x * Airframe::kStep;
            return sky.heard("finished");
        });
        check(sky.heard("finished") && !sky.heard("cannot reach") && !sky.heard("abandoned"), "did not finish");
        const Watch& w = sky.watches.at("one");
        measure("time, s", t, 3, 110);
        const double change = a.state().position.alt - altitude;
        const bool turnsBack = f == Figure::immelmann || f == Figure::splitS || f == Figure::halfCubanEight || f == Figure::wingover;
        const double course = std::atan2(a.state().velocity.y, a.state().velocity.x);
        measure("course at the end, deg off", degrees(std::abs(wrapPi(course - (turnsBack ? kPi : 0)))), 0, 15);
        // A wingover may lean past the vertical, but no more.
        if (f != Figure::wingover) {
            check(inverted, "should be on its back once");
        }
        if (f == Figure::loop) measure("height of the loop, m", w.highest - altitude, 250, 3500);
        if (f == Figure::loop || f == Figure::halfCubanEight) measure("altitude change, m", change, -450, 450);
        if (f == Figure::immelmann) measure("altitude gained, m", change, 250, 3500);
        if (f == Figure::splitS) measure("altitude lost, m", -change, 250, 4200);
        if (f == Figure::barrelRoll || f == Figure::aileronRoll) {
            measure("rolled in the right sense, deg", degrees(rolled) * (right ? 1 : -1), 250, 460);
            measure("altitude change, m", change, -300, 300);
        }
        sky.fly(45);
        measure("bank afterwards, deg", degrees(std::abs(a.state().roll)), 0, 5);
        measure("load afterwards, g", a.state().load, 0.8, 1.2);
    }
}

struct FigureCase { const char* name; Figure figure; double altitude; const char* refusedBy; };
const FigureCase kMoreFigures[] = {
    {"cuban-eight", Figure::cubanEight, 3500, ""},
    {"reverse-half-cuban-eight", Figure::reverseHalfCubanEight, 5000, ""},
    {"lazy-eight", Figure::lazyEight, 3500, ""},
    {"chandelle", Figure::chandelle, 3500, ""},
    {"slow-roll", Figure::slowRoll, 3500, ""},
    {"four-point-roll", Figure::fourPointRoll, 3500, ""},
    {"eight-point-roll", Figure::eightPointRoll, 3500, ""},
    {"knife-edge", Figure::knifeEdge, 3500, ""},
    {"inverted-flight", Figure::invertedFlight, 3500, ""},
    {"vertical-roll", Figure::verticalRoll, 3500, ""},
    {"hammerhead", Figure::hammerhead, 3500, "f15 f16 t38"},
    {"humpty-bump", Figure::humptyBump, 3500, ""},
    {"square-loop", Figure::squareLoop, 3500, ""},
    {"clover-leaf", Figure::cloverLeaf, 3500, ""},
    {"outside-loop", Figure::outsideLoop, 9000, "f15 p51d t38"},
    {"bunt", Figure::bunt, 9000, "f15 f16 p51d t38"},
    {"snap-roll", Figure::snapRoll, 5000, "a4 f15 t38"},
    {"spin", Figure::spin, 6500, "f16 p51d t38"},
    {"tailslide", Figure::tailslide, 5000, "f15 p51d"},
    {"falling-leaf", Figure::fallingLeaf, 6500, "f15 p51d"},
    {"cobra", Figure::cobra, 6500, "a4 f15 f16 p51d t38"},
};

void anotherFigure(const std::string& model, const FigureCase& c)
{
    Sky sky;
    const bool prop = model == "p51d";
    Aircraft& a = sky.add("one", model, {}, 0, 0, prop ? std::min(c.altitude, 4000.0) : c.altitude);
    const std::string task = a.pilot().task();
    const Reply reply = a.pilot().flyFigure(c.figure, true);
    if (std::string(c.refusedBy).find(model) != std::string::npos) {
        refuse(reply);
        check(!reply.message.empty() && a.pilot().task() == task, "refused without a word, or changed the task");
        return;
    }
    accept(reply);
    using F = Figure;
    const F f = c.figure;
    Watch& w = sky.watches.at("one");
    w.stalls = f == F::hammerhead || f == F::snapRoll || f == F::spin || f == F::tailslide || f == F::fallingLeaf || f == F::humptyBump;
    double onBack = 0, onEdge = 0, turned = 0, steepest = 0, alpha = 0, backwards = 0;
    const double altitude = a.state().position.alt;
    const double t = sky.fly(330, [&] {
        const State& s = a.state();
        const double dt = Airframe::kStep;
        if (s.down.z < -0.8) onBack += dt;
        if (std::abs(s.down.z) < 0.35 && std::abs(s.forward.z) < 0.4) onEdge += dt;
        turned += s.rates.x * dt;
        steepest = std::max(steepest, -s.forward.z);
        alpha = std::max(alpha, s.alpha);
        if (dot(s.airVelocity, s.forward) < 0) backwards += dt;
        return sky.heard("finished");
    });
    check(sky.heard("finished") && !sky.heard("cannot reach") && !sky.heard("abandoned") && !sky.heard("too low"), "did not finish");
    measure("time, s", t, 5, 320);
    if (f == F::slowRoll || f == F::fourPointRoll || f == F::eightPointRoll || f == F::snapRoll) measure("rolled, deg", degrees(turned), 270, 460);
    if (f == F::invertedFlight) measure("on its back, s", onBack, 7, 30);
    if (f == F::knifeEdge) measure("on its edge, s", onEdge, 3, 30);
    if (f == F::verticalRoll || f == F::hammerhead || f == F::humptyBump || f == F::tailslide || f == F::squareLoop) measure("steepest, sine", steepest, 0.95, 1);
    if (f == F::spin || f == F::fallingLeaf) measure("past the stall, deg", degrees(alpha), degrees(a.model().maxAlpha), 90);
    if (f == F::spin) measure("turns", std::abs(degrees(turned)) / 360, 1.5, 9);
    if (f == F::tailslide) measure("slid backwards, s", backwards, 0.5, 20);
    if (f == F::cubanEight || f == F::cloverLeaf || f == F::lazyEight || f == F::outsideLoop || f == F::squareLoop) {
        const double course = std::atan2(a.state().velocity.y, a.state().velocity.x);
        if (f != F::cloverLeaf || t < 320) measure("course at the end, deg off", degrees(std::abs(wrapPi(course))), 0, 20);
    }
    if (f == F::chandelle) measure("height gained, m", a.state().position.alt - altitude, 800, 5000);
    if (f == F::bunt) measure("height lost, m", altitude - a.state().position.alt, 1000, 8000);
    if (f == F::outsideLoop || f == F::bunt) measure("most pull, g", w.maxLoad, 0.9, 2);
    w.stalls = false;
    sky.fly(45);
    measure("bank afterwards, deg", degrees(std::abs(a.state().roll)), 0, 5);
    measure("load afterwards, g", a.state().load, 0.6, 1.4); // some are still on the way back to an altitude
}

void sequence()
{
    Sky sky;
    Aircraft& a = sky.add("one", "f16", {}, 0, 0, 3500);
    accept(a.pilot().flyFigures({Figure::loop, Figure::slowRoll, Figure::immelmann}, true));
    sky.fly(300, [&] { return sky.heard("Immelmann turn finished"); });
    check(sky.heard("loop finished") && sky.heard("slow roll finished") && sky.heard("Immelmann turn finished"), "did not fly all three");
    refuse(a.pilot().flyFigures({}, true));
    refuse(a.pilot().flyFigures({Figure::splitS, Figure::splitS, Figure::splitS, Figure::splitS, Figure::splitS, Figure::splitS}, true));
}

// ---------------------------------------------------------------------------------------------- patterns and exercises

void holding(const std::string& model)
{
    for (const double inbound : {0.0, 120 * kDeg, 240 * kDeg}) {
        Sky sky;
        Aircraft& a = sky.add("one", model);
        const double v = a.state().airspeed, radius = v * v / (kGravity * std::tan(a.model().bank)), leg = 15 * v + 2 * radius;
        const GeoPoint fix = moved(a.state().position, {4 * radius + 5000, 2000, 0});
        const bool right = inbound < 3;
        accept(a.pilot().holdOver(fix, inbound, leg, right));
        const double round = (2 * kPi * radius + 2 * leg) / v;
        sky.fly((4 * radius + 9000) / v + round);
        // From now on it has to come by once a round, on the right course and within the racetrack.
        int passes = 0;
        bool near = false;
        double off = 0, farthest = 0;
        const Vec3 ahead{std::cos(inbound), std::sin(inbound), 0};
        sky.fly(2.5 * round, [&] {
            const Vec3 gap = offsetNed(fix, a.state().position);
            const bool now = std::hypot(gap.x, gap.y) < 0.25 * radius + 100 && dot(a.state().velocity, ahead) > 0;
            if (now && !near) ++passes;
            if (now) off = std::max(off, std::acos(clamp(dot(normalized({a.state().velocity.x, a.state().velocity.y, 0}), ahead), -1, 1)));
            near = now;
            farthest = std::max(farthest, std::hypot(gap.x, gap.y));
            return false;
        });
        measure("times over the point", passes, 2, 4);
        measure("course over the point, deg off", degrees(off), 0, 25);
        measure("farthest, part of the racetrack", farthest / (leg + 3 * radius), 0.3, 1.2);
        measure("altitude error, m", a.state().position.alt - a.model().cruiseAltitude, -15, 15);
    }
    Sky sky;
    refuse(sky.add("one", model).pilot().holdOver({47, 11, 0}, 0, 100, true));
}

void searching(const std::string& model)
{
    for (const Search pattern : {Search::ladder, Search::expandingSquare, Search::sector}) {
        Sky sky;
        Aircraft& a = sky.add("one", model);
        const double v = a.state().airspeed, radius = v * v / (kGravity * std::tan(a.model().bank));
        const double space = 2.5 * radius, size = 4 * space;
        const GeoPoint centre = moved(a.state().position, {size, 0, 0});
        accept(a.pilot().search(pattern, centre, 0.5, size, space));
        // How much of the area has been within half a line's distance, on a grid.
        constexpr int n = 20;
        bool seen[n][n] = {};
        const double t = sky.fly(60 * size / v, [&] {
            const Vec3 gap = offsetNed(centre, a.state().position);
            for (int i = 0; i < n; ++i)
                for (int k = 0; k < n; ++k) {
                    const Vec3 cell{((i + 0.5) / n - 0.5) * size, ((k + 0.5) / n - 0.5) * size, 0};
                    if (std::hypot(gap.x - cell.x, gap.y - cell.y) < 0.6 * space) seen[i][k] = true;
                }
            return sky.heard("finished");
        });
        check(sky.heard("finished"), "never finished the search");
        int found = 0, all = 0;
        for (int i = 0; i < n; ++i)
            for (int k = 0; k < n; ++k)
                if (std::hypot(i + 0.5 - n / 2, k + 0.5 - n / 2) < n / 2) ++all, found += seen[i][k];
        if (verbose) std::printf("      %.0f s\n", t);
        measure("part of the area looked at", double(found) / all, pattern == Search::sector ? 0.6 : 0.9, 1);
    }
}

void arrival(const std::string& model)
{
    for (const double factor : {0.95, 1.1, 2.0}) { // a bit faster, a bit slower, and with time to kill
        Sky sky;
        Aircraft& a = sky.add("one", model);
        const double v = a.state().airspeed, far = 260 * v;
        const GeoPoint point = moved(a.state().position, {far, 0.2 * far, 0});
        const double due = std::hypot(far, 0.2 * far) / v * factor;
        accept(a.pilot().arriveAt(point, due));
        double nearest = 1e9, when = 0;
        sky.fly(due + 60, [&] {
            const Vec3 gap = offsetNed(point, a.state().position);
            const double d = std::hypot(gap.x, gap.y);
            if (sky.time > 0.8 * due && d < nearest) nearest = d, when = sky.time;
            return false;
        });
        measure("nearest, m", nearest, 0, 400);
        measure("late by, s", when - due, -6, 6);
    }
    Sky sky;
    Aircraft& a = sky.add("one", model);
    refuse(a.pilot().arriveAt(moved(a.state().position, {100000, 0, 0}), 60));
}

void drawnLine(const std::string& model)
{
    Sky sky;
    Aircraft& a = sky.add("one", model);
    const double v = a.state().airspeed, radius = v * v / (kGravity * std::tan(a.model().bank));
    std::vector<GeoPoint> points;
    for (int i = 0; i < 10; ++i)
        points.push_back(moved(a.state().position, {4000 + 1.8 * radius * i, 1.2 * radius * std::sin(i * 0.8), -90 * (1 - std::cos(i * 0.6))}));
    accept(a.pilot().flyLine(points));
    std::vector<double> nearest(points.size(), 1e9);
    sky.fly((8000 + 60 * radius) / v, [&] {
        for (std::size_t i = 0; i < points.size(); ++i) nearest[i] = std::min(nearest[i], distance(points[i], a.state().position));
        return sky.heard("finished");
    });
    check(sky.heard("finished"), "never came to its end");
    // It joins the line near its beginning.
    for (std::size_t i = 0; i < nearest.size(); ++i) measure("passes a point of the line at, m", nearest[i], 0, (i ? 0.12 : 0.25) * radius + 40);
    refuse(a.pilot().flyLine({points[0]}));
}

void exercise(const std::string& model, Exercise e)
{
    Sky sky;
    const Model& m = *sky.fleet.findModel(model);
    const double altitude = e == Exercise::emergencyDescent ? std::min(9000.0, 0.8 * m.ceiling) : m.cruiseAltitude;
    Aircraft& a = sky.add("one", model, {}, 0, 0, e == Exercise::lowPass ? 1500 : altitude);
    accept(a.pilot().flyExercise(e));
    Watch& w = sky.watches.at("one");
    double light = 0, fastest = 0, sinking = 0;
    sky.fly(900, [&] {
        if (std::abs(a.state().load) < 0.15) light += Airframe::kStep;
        fastest = std::max(fastest, a.state().mach);
        sinking = std::max(sinking, a.state().velocity.z);
        return sky.heard("finished");
    });
    check(sky.heard("finished"), "never finished");
    switch (e) {
    case Exercise::zoomClimb: measure("height gained, m", w.highest - m.cruiseAltitude, 200, 12000); break;
    case Exercise::emergencyDescent: measure("sinks at, m/s", sinking, 15, 250); break;
    case Exercise::slowFlight: measure("slowest, part of the least speed", w.slowest / m.minSpeed, 0.6, 1.1); break;
    case Exercise::supersonicDash: measure("Mach number", fastest, 1.05, 3); break;
    case Exercise::weightless: measure("weightless for, s", light, 10, 400); break;
    case Exercise::lowPass: measure("lowest, m", w.lowest, 100, 250); break;
    case Exercise::glide: measure("height lost, m", m.cruiseAltitude - w.lowest, 200, 9000); break;
    case Exercise::highAlphaPass: measure("least speed, part of the least speed", w.slowest / m.minSpeed, 0.6, 1.2); break;
    }
    sky.fly(60);
    measure("bank afterwards, deg", degrees(std::abs(a.state().roll)), 0, 5);
}

void byHand()
{
    Sky sky;
    Aircraft& a = sky.add("one", "f16", {}, 0, 0, 3000);
    double turned = 0;
    for (int i = 0; i < 40; ++i) {
        accept(a.pilot().takeStick(0.15, 0, 0, 0.8));
        sky.fly(0.05, [&] { return turned = std::max(turned, a.state().roll), false; });
    }
    measure("rolls to the right, deg", degrees(turned), 10, 180);
    check(a.pilot().task() == "flown by hand", a.pilot().task());
    // Nobody at the stick any more.
    sky.fly(30);
    check(a.pilot().task() != "flown by hand", "waits for a hand that never comes");
    measure("bank afterwards, deg", degrees(std::abs(a.state().roll)), 0, 5);
    // Straight at the sea: the pilot takes over in time.
    sky.watches.at("one").stalls = true; // hands know no limits
    for (int i = 0; i < 1200 && !sky.heard("too low") && !sky.heard("taking over"); ++i) {
        a.pilot().takeStick(0, a.state().pitch > -40 * kDeg ? -0.25 : 0.05, 0, 0.7);
        sky.fly(0.05);
    }
    sky.fly(20);
    measure("lowest, m", sky.watches.at("one").lowest, 60, 1500);
}

// Two alike side by side at idle, one of them with the speed brakes out.
void handBrakes()
{
    Sky sky;
    Aircraft &with = sky.add("with", "t38", {}, 0, 0, 5000), &without = sky.add("without", "t38", {0, 3000, 0}, 0, 0, 5000);
    for (int i = 0; i < 100; ++i) {
        accept(with.pilot().takeStick(0, 0, 0, 0, true));
        accept(without.pilot().takeStick(0, 0, 0, 0));
        sky.fly(0.05);
    }
    measure("slower with the brakes, m/s", without.state().airspeed - with.state().airspeed, 3, 60);
}

// ---------------------------------------------------------------------------------------------- several aircraft

void formation(const std::string& leader, const std::string& wingman)
{
    Sky sky;
    // Both at a speed and altitude that suits the slower one.
    const Model &l = *sky.fleet.findModel(leader), &w = *sky.fleet.findModel(wingman);
    const double speed = std::min(l.cruiseSpeed, w.cruiseSpeed), altitude = std::min(l.cruiseAltitude, w.cruiseAltitude);
    Aircraft& one = sky.add("lead", leader, {}, 0, speed, altitude);
    Aircraft& two = sky.add("wing", wingman, {-2500, 1500, 100}, 0.5, speed, altitude);
    const bool agile = w.maxLoad > 4;
    const Vec3 place = agile ? Vec3{-20, 25, 5} : Vec3{-60, 80, 0};
    accept(two.pilot().joinFormation("lead", place.y, -place.x, -place.z));
    const auto off = [&] {
        const State& s = one.state();
        const Vec3 ahead = normalized({s.velocity.x, s.velocity.y, 0});
        const Vec3 slot = ahead * place.x + Vec3{-ahead.y, ahead.x, 0} * place.y + Vec3{0, 0, place.z};
        return norm(offsetNed(s.position, two.state().position) - slot);
    };
    double nearest = 1e9;
    const auto watch = [&] {
        nearest = std::min(nearest, norm(offsetNed(one.state().position, two.state().position)));
        return false;
    };
    const double limit = agile ? 5 : 15;
    const double t = sky.fly(700, [&] { return watch(), off() < limit; });
    // An airliner has little speed to spare for catching up.
    measure("time to join, s", t, 0, agile ? 200 : 600);
    sky.fly(40, watch);
    measure("off its place, m", off(), 0, limit);
    accept(one.pilot().setHeading(120 * kDeg, Side::right));
    double worst = 0;
    sky.fly(60, [&] { return worst = std::max(worst, off()), watch(); });
    measure("off its place in a turn, m", worst, 0, agile ? 25 : 90);
    sky.fly(60, watch);
    measure("off its place after the turn, m", off(), 0, limit);
    measure("nearest to each other, m", nearest, agile ? 18 : 50, 1e9);
    sky.watches.erase("lead");
    sky.fleet.remove("lead");
    sky.fly(10);
    check(sky.heard("lead is gone") && two.pilot().leader().empty(), "did not notice that the leader is gone");
}

// An agile aircraft gets behind a transport that tries to shake it off, and stays there.
void chase()
{
    Sky sky;
    Aircraft& one = sky.add("one", "f16", {}, 0, 0, 5000);
    Aircraft& two = sky.add("two", "c130", {6000, 3000, 0}, kPi, 0, 5000);
    accept(one.pilot().chase("two", 400));
    accept(two.pilot().evade({"one"}));
    double nearest = 1e9, behind = 0;
    sky.fly(240, [&] {
        const Vec3 gap = offsetNed(one.state().position, two.state().position);
        nearest = std::min(nearest, norm(gap));
        const double aspect = std::acos(clamp(dot(normalized(gap), normalized(two.state().velocity)), -1, 1));
        if (sky.time > 120 && aspect < 60 * kDeg && norm(gap) < 2000) behind += Airframe::kStep;
        return false;
    });
    check(sky.heard("two: one is behind me") && sky.heard("on the tail of two"), "never got there");
    measure("time spent behind in the last two minutes, s", behind, 50, 121);
    measure("nearest, m", nearest, 100, 1500);
    accept(one.pilot().levelOff());
    sky.watches.erase("one");
    sky.fleet.remove("one");
    sky.fly(5);
    check(sky.heard("nobody left"), "still evading");
    sky.fly(30);
    measure("bank afterwards, deg", degrees(std::abs(two.state().roll)), 0, 5);
    refuse(two.pilot().mockFight({"one"}));
    refuse(two.pilot().chase("one", 10));
}

void mockFight()
{
    Sky sky;
    std::vector<std::string> blue, red;
    int i = 0;
    for (const char* m : {"f16", "f15", "f16", "t38", "a4", "p51d", "a4", "t38"}) {
        blue.push_back("blue" + str(++i));
        sky.add(blue.back(), m, {700.0 * i, 0, 0}, kPi / 2, 0, 4500);
    }
    for (const char* m : {"f16", "f15", "f16"}) {
        red.push_back("red" + str(++i));
        sky.add(red.back(), m, {700.0 * (i - 6), 9000, 0}, -kPi / 2, 0, 5000);
    }
    for (const std::string& b : blue) accept(sky.fleet.find(b)->pilot().mockFight(red));
    for (const std::string& r : red) accept(sky.fleet.find(r)->pilot().mockFight(blue));
    double nearest = 1e9, inverted = 0;
    sky.fly(180, [&] {
        const auto& all = sky.fleet.aircraft();
        for (auto a = all.begin(); a != all.end(); ++a) {
            if (a->second->state().down.z < 0) inverted += Airframe::kStep;
            for (auto b = all.begin(); b != a; ++b)
                nearest = std::min(nearest, norm(offsetNed(a->second->state().position, b->second->state().position)));
        }
        return false;
    });
    check(sky.heard("breaking") && sky.heard("shook off") && sky.heard("on the tail"), "nobody fought");
    measure("nearest to each other, m", nearest, 60, 1e9);
    measure("flown on the back, all together, s", inverted, 20, 1e9);
}

// Somebody simulated elsewhere: an aircraft to fly with, and things too slow for that.
void visitors()
{
    {
        // Formation, then a chase, on an aircraft that turns.
        Sky sky;
        Aircraft& wing = sky.add("wing", "f16", {-2500, 1500, 100}, 0.3, 0, 5000);
        sky.visitors.push_back({"guest", {47, 11, 5000}, {180, 0, 0}, {}, false});
        accept(wing.pilot().joinFormation("guest", 25, 20, 0));
        const auto gap = [&] { return offsetNed(sky.visitors[0].position, wing.state().position); };
        const auto turning = [&] { // to the right, at 1.5 deg/s
            Vec3& v = sky.visitors[0].velocity;
            sky.visitors[0].acceleration = Vec3{-v.y, v.x, 0} * (1.5 * kDeg);
            return false;
        };
        sky.fly(150);
        measure("off its place, m", norm(gap() - Vec3{-20, 25, 0}), 0, 5);
        sky.fly(60, turning);
        measure("distance in a turn, m", norm(gap()), 15, 60);
        accept(wing.pilot().chase("guest", 400));
        sky.fly(90, turning);
        measure("distance in a chase, m", norm(gap()), 150, 1200);
        check(sky.heard("on the tail of guest"), "never got behind");
        accept(wing.pilot().mockFight({"guest"}));
        sky.fly(30, turning);
        sky.visitors.clear();
        sky.fleet.setVisitors({});
        sky.fly(5);
        check(sky.heard("nobody left"), "did not notice that the guest is gone");
    }
    {
        // Low passes, one after the other, without going near the hill that it is on.
        Sky sky;
        Aircraft& one = sky.add("one", "f16", {-15000, 0, 0}, 0, 0, 4500);
        sky.visitors.push_back({"lorry", {47, 11, 900}, {0, 20, 0}, {}, true});
        accept(one.pilot().mockFight({"lorry"}));
        int passes = 0;
        bool over = false;
        double lowest = 1e9;
        sky.fly(400, [&] {
            const Vec3 gap = offsetNed(sky.visitors[0].position, one.state().position);
            const bool now = std::hypot(gap.x, gap.y) < 500;
            passes += now && !over;
            over = now;
            lowest = std::min(lowest, -gap.z);
            return false;
        });
        measure("low passes", passes, 4, 30);
        measure("lowest above the lorry, m", lowest, 200, 1200);
        check(!sky.heard("is behind me"), "afraid of a lorry");
    }
    {
        // Between two calls the visitors move on: the steps in between see them where they are at that time.
        Fleet fleet{MODEL_FOLDER, JSBSIM_FOLDER};
        const Model& m = *fleet.findModel("f16");
        fleet.spawn("wing", "f16", {{47, 11, 5000}, 0, m.cruiseSpeed});
        const State& wing = fleet.find("wing")->state();
        Visitor guest{"guest", moved(wing.position, {20, -25, 0}), wing.velocity, {}, false};
        accept(fleet.find("wing")->pilot().joinFormation("guest", 25, 20, 0));
        double most = 0;
        for (int i = 0; i < 300; ++i) {
            guest.position = moved(guest.position, guest.velocity * 0.1);
            fleet.setVisitors({guest});
            fleet.advance(0.1);
            const Vec3 gap = offsetNed(guest.position, moved(wing.position, guest.velocity * fleet.pending()));
            if (i > 150) most = std::max(most, norm(gap - Vec3{-20, 25, 0}));
        }
        measure("off its place with rare updates, m", most, 0, 3);
    }
}

// Circles over a lorry on a hill, a ship, a ship at anchor and a slow helicopter. Both orders come to the same.
void circling(const std::string& model)
{
    struct Slow { const char* what; double altitude; Vec3 velocity; bool surface; };
    for (const Slow& slow : {Slow{"lorry", 900, {15, 15, 0}, true}, Slow{"ship", 0, {-12, 0, 0}, true},
                             Slow{"anchored", 0, {}, true}, Slow{"helicopter", 1500, {}, false}}) {
        Sky sky;
        Aircraft& one = sky.add("one", model, {-9000, 4000, 0}, 1, 0, 3000);
        Aircraft& two = sky.add("two", model, {-9000, 6000, 0}, 1, 0, 3000);
        // The helicopter is a bit slower than the slowest that this aircraft can fly.
        const Vec3 velocity = slow.surface ? slow.velocity : Vec3{0, 0.8 * one.model().minSpeed, 0};
        sky.visitors.push_back({slow.what, {47, 11, slow.altitude}, velocity, {}, slow.surface});
        accept(one.pilot().joinFormation(slow.what, 60, 60, 0));
        accept(two.pilot().chase(slow.what, 300));
        sky.fly(420);
        double nearest = 1e9, farthest = 0, apart = 1e9;
        sky.fly(300, [&] {
            for (const Aircraft* a : {&one, &two}) {
                const Vec3 gap = offsetNed(sky.visitors[0].position, a->state().position);
                nearest = std::min(nearest, std::hypot(gap.x, gap.y));
                farthest = std::max(farthest, std::hypot(gap.x, gap.y));
            }
            apart = std::min(apart, norm(offsetNed(one.state().position, two.state().position)));
            return false;
        });
        const std::string who = model + " over a " + slow.what;
        measure(who + ": nearest, m", nearest, 500, 1e9);
        // Seen from something that moves almost as fast, the aircraft goes round at nearly twice its speed: a wide circle.
        measure(who + ": farthest, m", farthest, 0, one.model().maxLoad > 4 ? 7500 : 15000);
        measure(who + ": to each other, m", apart, 200, 1e9);
        measure(who + ": height, m", one.state().position.alt - slow.altitude, 950, 1050);
        measure(who + ": height of the second, m", two.state().position.alt - slow.altitude, 1250, 1350);
        check(one.pilot().circling() == slow.what && two.pilot().chasing() == slow.what, "wrong target");
        accept(two.pilot().setAltitude(slow.altitude + 1500));
        sky.fly(120);
        measure(who + ": height after a command, m", two.state().position.alt - slow.altitude, 1450, 1550);
    }
}

// The nearest that any two of them come to each other.
struct Apart {
    double nearest = 1e9;
    std::string who;
    void look(const Sky& sky)
    {
        const auto& all = sky.fleet.aircraft();
        for (auto a = all.begin(); a != all.end(); ++a)
            for (auto b = all.begin(); b != a; ++b) {
                const double d = norm(offsetNed(a->second->state().position, b->second->state().position));
                if (d < nearest) nearest = d, who = b->first + " and " + a->first + " at " + str(sky.time) + " s";
            }
    }
    void check(double least) const { measure("nearest to each other, m (" + who + ")", nearest, least, 1e9); }
};

double angle(const Vec3& a, const Vec3& b) { return std::acos(clamp(dot(normalized(a), normalized(b)), -1, 1)); }

// Whether a is behind b, close, and pointing at it.
bool behind(const Aircraft& a, const Aircraft& b)
{
    const Vec3 gap = offsetNed(a.state().position, b.state().position);
    return norm(gap) < 1500 && angle(gap, a.state().velocity) < 0.6 && angle(gap, b.state().velocity) < 0.8;
}

// One against one. The rival turns, sits on our tail, or flies the same.
void tactic(Tactic what)
{
    using T = Tactic;
    const bool chased = what == T::breakTurn || what == T::defensiveSpiral || what == T::extend;
    const bool both = what == T::flatScissors || what == T::rollingScissors;
    const bool fight = what == T::energyFight || what == T::anglesFight;
    const std::string rival = what == T::anglesFight ? "p51d" : what == T::energyFight ? "f16" : both ? "f16" : "t38";
    Sky sky;
    Aircraft& one = sky.add("one", what == T::energyFight ? "f15" : "f16", {}, 0, 0, 5000);
    const Vec3 offset = both ? Vec3{0, 700, 0} : chased ? Vec3{-900, -60, 0} : fight ? Vec3{12000, 500, 0} : Vec3{1400, -150, 0};
    Aircraft& two = sky.add("two", rival, offset, fight ? kPi : 0, 0, 5000);
    sky.fly(1);
    if (chased) accept(two.pilot().chase("one", 300));
    else if (both) accept(two.pilot().useTactic(what, "one"));
    else if (fight) accept(two.pilot().mockFight({"one"}));
    else accept(two.pilot().hardTurn(170 * kDeg, Side::right, 3));
    accept(one.pilot().useTactic(what, "two"));
    check(one.pilot().task().find(toString(what)) == 0, one.pilot().task());
    Apart apart;
    double tail = 0, shaken = 0;
    sky.fly(fight ? 150 : 90, [&] {
        apart.look(sky);
        if (behind(one, two)) tail += Airframe::kStep;
        if (sky.time > 30 && !behind(two, one)) shaken += Airframe::kStep;
        return false;
    });
    apart.check(25);
    if (chased) measure("without the rival behind, s of the last 60", shaken, 20, 62);
    else if (!both && !fight) measure("time behind the rival, s", tail, 15, 91);
    accept(one.pilot().levelOff());
    refuse(one.pilot().useTactic(what, ""));
}

// Meets an airliner, ends behind it or beside it.
void interception(Tactic what)
{
    for (const Vec3 from : {Vec3{40000, 3000, 0}, Vec3{10000, 30000, 0}}) {
        Sky sky;
        Aircraft& one = sky.add("one", "f16", {}, 0, 0, 6000);
        Aircraft& two = sky.add("two", "a320", from, from.x > 20000 ? kPi : -kPi / 2, 0, 7000);
        accept(one.pilot().useTactic(what, "two"));
        Apart apart;
        const auto gap = [&] { return offsetNed(one.state().position, two.state().position); };
        bool rocked = false;
        sky.fly(420, [&] {
            apart.look(sky);
            rocked = rocked || (norm(gap()) < 400 && std::abs(one.state().roll) > 20 * kDeg);
            return false;
        });
        measure("distance at the end, m", norm(gap()), 20, 2500);
        measure("course against the other one, deg", degrees(angle(one.state().velocity, two.state().velocity)), 0, 30);
        apart.check(40);
        if (what == Tactic::identify) check(rocked, "never rocked its wings beside it");
    }
}

struct TeamCase { const char* name; TeamTactic what; int members; const char* model; int rivals; const char* rivalModel; char scene; double seconds, behind; };
// behind: for how many seconds at least somebody has to sit behind a rival. scene: a, the rivals attack from far; c, they sit behind the team; n, nobody attacks.
const TeamCase kTeamCases[] = {
    {"wingman", TeamTactic::wingman, 2, "f16", 1, "t38", 'a', 240, 8},
    {"bracket", TeamTactic::bracket, 2, "f16", 1, "t38", 'a', 240, 8},
    {"pincer", TeamTactic::pincer, 4, "f16", 2, "t38", 'a', 240, 8},
    {"high-low", TeamTactic::highLow, 4, "f16", 2, "t38", 'a', 240, 8},
    {"decoy", TeamTactic::decoy, 5, "f16", 2, "f15", 'a', 240, 8},
    {"share-rivals", TeamTactic::shareRivals, 6, "f16", 3, "t38", 'a', 240, 8},
    {"drag-and-bag", TeamTactic::dragAndBag, 2, "f16", 1, "t38", 'c', 120, 8},
    {"sandwich", TeamTactic::sandwich, 2, "f16", 1, "t38", 'c', 120, 8},
    {"split", TeamTactic::split, 2, "f16", 1, "t38", 'c', 200, 8},
    {"weave", TeamTactic::weave, 2, "f16", 1, "t38", 'c', 150, 0},
    {"weave-alone", TeamTactic::weave, 2, "c130", 1, "t38", 'n', 200, 8},
    {"lufbery", TeamTactic::lufbery, 6, "p51d", 1, "f16", 'n', 300, 8},
    {"regroup", TeamTactic::regroup, 8, "f15", 1, "f16", 'n', 240, 8},
    {"patrol", TeamTactic::patrol, 4, "f16", 1, "f15", 'n', 500, 8},
    {"patrol-attacked", TeamTactic::patrol, 4, "f16", 2, "f15", 'a', 300, 8},
    {"escort", TeamTactic::escort, 4, "f16", 2, "t38", 'n', 240, 8},
    {"escort-attacked", TeamTactic::escort, 4, "f16", 2, "t38", 'g', 300, 8},
    {"sweep", TeamTactic::sweep, 6, "f15", 2, "t38", 'a', 300, 8},
};

void teamTactic(const TeamCase& c)
{
    using T = TeamTactic;
    Sky sky;
    const bool far = c.what == T::patrol || c.what == T::escort || c.what == T::sweep;
    const double altitude = c.model == std::string("c130") ? 5000 : 4500;
    TeamOrder order;
    order.tactic = c.what;
    std::vector<Aircraft*> team, rivals;
    for (int i = 0; i < c.members; ++i) {
        order.members.push_back("a" + str(i));
        team.push_back(&sky.add(order.members.back(), c.model, {-120.0 * i, (i % 2 ? 200.0 : -200.0) * ((i + 1) / 2), 0}, 0, 0, altitude));
    }
    Aircraft* charge = nullptr;
    if (c.what == T::escort) charge = &sky.add("big", "a320", {800, 0, 0}, 0, 0, altitude + 300), order.charge = "big";
    for (int i = 0; i < c.rivals; ++i) {
        order.rivals.push_back("b" + str(i));
        const Vec3 place = c.scene == 'c' ? Vec3{-1500, 150.0 + 300 * i, 0} : Vec3{(far ? 45000 : c.scene == 'n' ? 60000 : 22000) + 150.0 * i, 300.0 * i, 0};
        rivals.push_back(&sky.add(order.rivals.back(), c.rivalModel, place, c.scene == 'c' || c.scene == 'n' ? 0 : kPi, 0, altitude));
    }
    sky.fly(3);
    for (Aircraft* rival : rivals) {
        if (c.scene == 'c') accept(rival->pilot().chase(c.what == T::dragAndBag ? "a0" : order.members.back(), 300));
        if (c.scene == 'a') accept(rival->pilot().mockFight(order.members));
        if (c.scene == 'g') accept(rival->pilot().chase("big", 500));
    }
    const GeoPoint home = moved({47, 11, altitude}, {c.what == T::sweep ? 25000.0 : 12000.0, 0, 0});
    if (c.what == T::patrol || c.what == T::sweep) order.point = home;
    order.size = c.what == T::lufbery ? 3000 : c.what == T::sweep ? 30000 : 20000;
    for (Aircraft* a : team) accept(a->pilot().flyTogether(order));
    Apart apart;
    double tail = 0, farthest = 0;
    sky.fly(c.seconds, [&] {
        apart.look(sky);
        bool any = false;
        for (const Aircraft* a : team) {
            for (const Aircraft* b : rivals) any = any || behind(*a, *b);
            if (sky.time > 0.6 * c.seconds) {
                const Vec3 gap = offsetNed(charge ? charge->state().position : c.what == T::patrol ? home : team[0]->state().position, a->state().position);
                farthest = std::max(farthest, std::hypot(gap.x, gap.y));
            }
        }
        if (any) tail += Airframe::kStep;
        return false;
    });
    apart.check(25);
    for (const Aircraft* a : team) measure(a->name() + ": slowest, part of the least speed", sky.watches.at(a->name()).slowest / a->model().minSpeed, 0.5, 9);
    if (c.scene != 'n') measure("somebody is behind a rival, s", tail, c.behind, c.seconds);
    if (c.scene == 'n') measure("farthest from where they should be, m", farthest, 0, c.what == T::patrol ? 26000 : 8000);
    for (const Aircraft* a : team) check(!a->pilot().task().empty(), "no task");
}

void teamRefusals()
{
    Sky sky;
    Aircraft& a = sky.add("a", "f16");
    sky.add("b", "f16", {500, 500, 0});
    sky.fly(1);
    TeamOrder order;
    order.tactic = TeamTactic::bracket;
    order.members = {"a"};
    order.rivals = {"b"};
    refuse(a.pilot().flyTogether(order)); // takes two
    order.members = {"a", "b"};
    order.rivals = {};
    refuse(a.pilot().flyTogether(order)); // against nobody
    order.tactic = TeamTactic::skyWriting;
    refuse(a.pilot().flyTogether(order)); // where, and what?
}

// A loop or a roll of the leader: the others stay in their places all the way round.
void figureTogether(const std::string& model, Figure f)
{
    Sky sky;
    Aircraft& lead = sky.add("a0", model, {}, 0, 0, 3000);
    const Vec3 places[] = {{45, 45, 0}, {-45, 45, 0}, {0, 90, -10}}; // right, behind, above
    for (int i = 0; i < 3; ++i) {
        const Vec3 p = places[i];
        Aircraft& a = sky.add("a" + str(i + 1), model, {-p.y, p.x, -p.z}, 0, 0, 3000);
        accept(a.pilot().joinFormation("a0", p.x, p.y, p.z));
    }
    sky.fly(20);
    accept(lead.pilot().flyFigure(f, true));
    Apart apart;
    double farthest = 0;
    int inverted = 0;
    const std::string done = std::string("a0: ") + toString(f) + " finished";
    std::map<std::string, bool> onBack;
    sky.fly(200, [&] {
        apart.look(sky);
        for (const auto& [name, a] : sky.fleet.aircraft()) {
            farthest = std::max(farthest, norm(offsetNed(lead.state().position, a->state().position)));
            if (a->state().down.z < -0.7 && !onBack[name]) onBack[name] = true, ++inverted;
        }
        return sky.heard(done);
    });
    check(sky.heard(done), "never finished");
    // Afterwards the leader slows down in front of the others.
    sky.fly(30, [&] {
        apart.look(sky);
        return false;
    });
    apart.check(20);
    measure("farthest from the leader, m", farthest, 80, 300);
    if (f == Figure::loop || f == Figure::barrelRoll) measure("were on their back", inverted, 4, 4);
    sky.fly(120);
    for (int i = 1; i < 4; ++i) check(sky.fleet.find("a" + str(i))->pilot().phase() == "in position", "a" + str(i) + ": " + sky.fleet.find("a" + str(i))->pilot().phase());
}

// From a vic into a line abreast, all at once.
void changePlaces(const std::string& model, int count)
{
    Sky sky;
    const double space = model == "a320" ? 90 : 45;
    const double altitude = std::min(4000.0, sky.fleet.findModel(model)->cruiseAltitude);
    sky.add("a0", model, {}, 0, 0, altitude);
    const auto order = [&](int i, double right, double back) { accept(sky.fleet.find("a" + str(i))->pilot().joinFormation("a0", right, back, 0)); };
    const auto step = [&](int i) { return space * ((i + 1) / 2) * (i % 2 ? 1 : -1); };
    for (int i = 1; i < count; ++i) {
        sky.add("a" + str(i), model, {-std::abs(step(i)), step(i), 0}, 0, 0, altitude);
        order(i, step(i), std::abs(step(i)));
    }
    sky.fly(20);
    Apart apart;
    for (int i = 1; i < count; ++i) order(i, -step(i), 0); // to the other side as well
    sky.fly(120, [&] { return apart.look(sky), false; });
    apart.check(18);
    for (int i = 1; i < count; ++i) check(sky.fleet.find("a" + str(i))->pilot().phase() == "in position", "a" + str(i) + ": " + sky.fleet.find("a" + str(i))->pilot().phase());
}

// Four flights of four: each has its place in the large shape, and the leader of all of them turns.
void flightsOfFour(const std::string& model)
{
    Sky sky;
    const Vec3 four[] = {{0, 0, 0}, {45, 36, 0}, {-45, 36, 0}, {90, 72, 0}}, flights[] = {{0, 0, 0}, {200, 200, 0}, {-200, 200, 0}, {400, 400, 0}};
    for (int i = 0; i < 16; ++i) {
        const Vec3 own = four[i % 4], group = flights[i / 4], p = own + group;
        Aircraft& a = sky.add("a" + str(i), model, {-p.y, p.x, 0}, 0, 0, 3000);
        if (i % 4) accept(a.pilot().joinFormation("a" + str(i / 4 * 4), own.x, own.y, 0));
        else if (i) accept(a.pilot().joinFormation("a0", group.x, group.y, 0));
    }
    sky.fly(20);
    accept(sky.fleet.find("a0")->pilot().setHeading(90 * kDeg, Side::right));
    Apart apart;
    sky.fly(150, [&] { return apart.look(sky), false; });
    apart.check(18);
    for (int i = 1; i < 16; ++i) check(sky.fleet.find("a" + str(i))->pilot().phase() == "in position", "a" + str(i) + ": " + sky.fleet.find("a" + str(i))->pilot().phase());
}

struct DisplayCase { const char* name; TeamTactic what; int members; const char* model; double seconds; };
const DisplayCase kDisplays[] = {
    {"pitch-out", TeamTactic::pitchOut, 4, "f16", 240}, {"tactical-turn", TeamTactic::tacticalTurn, 4, "f16", 150},
    {"bomb-burst", TeamTactic::bombBurst, 6, "t38", 200}, {"opposition-pass", TeamTactic::oppositionPass, 2, "f16", 330},
    {"crossover-break", TeamTactic::crossoverBreak, 4, "f16", 120}, {"heart", TeamTactic::heart, 2, "f16", 330},
    {"flat-heart", TeamTactic::heart, 2, "p51d", 420}, {"missing-man", TeamTactic::missingMan, 4, "f16", 330},
    {"sky-writing", TeamTactic::skyWriting, 5, "f16", 330},
};

void display(const DisplayCase& c)
{
    using T = TeamTactic;
    Sky sky;
    const bool wide = c.what == T::tacticalTurn;
    const GeoPoint stage = moved({47, 11, 4000}, {25000, 3000, 0});
    TeamOrder order;
    order.tactic = c.what;
    order.point = stage;
    order.text = "SEN";
    if (wide) order.heading = 90 * kDeg;
    std::vector<Aircraft*> team;
    for (int i = 0; i < c.members; ++i) {
        order.members.push_back("a" + str(i));
        const double right = 45.0 * ((i + 1) / 2) * (i % 2 ? 1 : -1);
        team.push_back(&sky.add(order.members.back(), c.model, wide ? Vec3{0, 1000.0 * i, 0} : Vec3{-0.8 * std::abs(right), right, 0}, 0, 0, 4000));
        if (i && !wide) accept(team.back()->pilot().joinFormation("a0", right, 0.8 * std::abs(right), 0));
    }
    sky.fly(15);
    for (Aircraft* a : team) accept(a->pilot().flyTogether(order));
    Apart apart;
    std::vector<double> over(team.size(), 1e9);
    std::vector<GeoPoint> smoke;
    int step = 0;
    double steepest = 0;
    sky.fly(c.seconds, [&] {
        apart.look(sky);
        ++step;
        for (std::size_t i = 0; i < team.size(); ++i) {
            const Vec3 gap = offsetNed(stage, team[i]->state().position);
            over[i] = std::min(over[i], std::hypot(gap.x, gap.y));
            steepest = std::max(steepest, -team[i]->state().forward.z);
            if (team[i]->pilot().smoke() && step % 30 == 0) smoke.push_back(team[i]->state().position);
        }
        return false;
    });
    apart.check(18);
    if (c.what == T::bombBurst) measure("goes up, sine", steepest, 0.7, 1);
    if (c.what == T::oppositionPass)
        for (double d : over) measure("passes the point at, m", d, 0, 150);
    if (c.what == T::missingMan) check(sky.heard("leaving the formation"), "nobody left");
    if (c.what == T::heart || c.what == T::skyWriting) {
        // The drawing: as wide as it should be, and there on both sides.
        double least[3] = {1e9, 1e9, 1e9}, most[3] = {-1e9, -1e9, -1e9};
        for (const GeoPoint& p : smoke) {
            const Vec3 gap = offsetNed(stage, p);
            const double at[] = {gap.x, gap.y, -gap.z};
            for (int k = 0; k < 3; ++k) least[k] = std::min(least[k], at[k]), most[k] = std::max(most[k], at[k]);
        }
        check(smoke.size() > 50, "hardly any smoke");
        const bool standing = c.what == T::heart && c.model == std::string("f16");
        measure("width of the drawing, m", most[1] - least[1], 300, 9000);
        measure(standing ? "height of the drawing, m" : "length of the drawing, m", standing ? most[2] - least[2] : most[0] - least[0], 500, 9000);
        measure("off the middle, part of the width", std::abs(most[1] + least[1]) / (most[1] - least[1]), 0, 0.15);
        for (const Aircraft* a : team) check(!a->pilot().smoke(), "still smoking");
    }
    if (c.what == T::pitchOut || c.what == T::tacticalTurn || c.what == T::skyWriting)
        for (std::size_t i = 1; i < team.size(); ++i) check(team[i]->pilot().leader() == "a0", team[i]->name() + ": " + team[i]->pilot().task());
}

void avoidance()
{
    // Head on, crossing and overtaking, at the same altitude.
    const auto meet = [](double bearing, const std::string& other, double seconds) {
        Sky sky;
        const Model &m = *sky.fleet.findModel("a4"), &n = *sky.fleet.findModel(other);
        const double altitude = std::min(m.cruiseAltitude, n.cruiseAltitude);
        Aircraft& one = sky.add("one", "a4", {}, 0, 0, altitude);
        const double v = one.state().airspeed, u = n.cruiseSpeed * v / m.cruiseSpeed;
        Aircraft& two = sky.add("two", other,
                                {v * seconds - u * seconds * std::cos(bearing), -u * seconds * std::sin(bearing), 0}, bearing, 0,
                                altitude);
        sky.fly(0.01);
        double nearest = 1e9;
        sky.fly(2 * seconds, [&] {
            return nearest = std::min(nearest, norm(offsetNed(one.state().position, two.state().position))), false;
        });
        measure("nearest at " + str(degrees(bearing)) + " deg, m", nearest, 100, 1e9);
        sky.fly(90);
        measure("back at its altitude, m off", one.state().position.alt - altitude, -10, 10);
        measure("back at its altitude, m off", two.state().position.alt - altitude, -10, 10);
        check(sky.heard("clear of"), "never clear");
    };
    meet(kPi, "a4", 60);
    meet(kPi / 2, "f16", 60);
    meet(0, "c130", 120);
}

void manyAircraft()
{
    Sky sky;
    int i = 0;
    std::vector<Aircraft*> all;
    for (int round = 0; round < 3; ++round)
        for (const Model& m : sky.fleet.models()) {
            if (m.glider) continue;
            all.push_back(&sky.add(m.id + "-" + str(round), m.id, {4000.0 * (i % 6), 4000.0 * (i / 6), 0}, 0.7 * i));
            ++i;
        }
    // Orders keep coming, some while the last one is still going on.
    unsigned random = 1;
    const auto dice = [&](unsigned n) { return (random = random * 1103515245u + 12345u) / 65536u % n; };
    for (int k = 0; k < 40; ++k) {
        for (int j = 0; j < 6; ++j) {
            Pilot& p = all[dice(unsigned(all.size()))]->pilot();
            const Model& m = all[0]->model();
            switch (dice(6)) {
            case 0: p.setHeading(dice(360) * kDeg, Side::shortest); break;
            case 1: p.setAltitude(1000 + dice(8000)); break;
            case 2: p.setSpeed((60 + dice(300)) * kKnot); break;
            case 3: p.flyFigure(Figure(dice(7)), dice(2) == 0); break;
            case 4: p.hardTurn(dice(360) * kDeg, Side::shortest, 1.1 + 0.1 * dice(unsigned(10 * m.maxLoad))); break;
            case 5: p.joinFormation(all[dice(unsigned(all.size()))]->name(), 60, 60, 0); break;
            }
        }
        sky.fly(6);
    }
    if (verbose) std::printf("      %d aircraft, %.0f s\n", i, sky.time);
}

void flares()
{
    Sky sky;
    Aircraft& a = sky.add("one", "f16");
    refuse(a.dropFlares(0));
    refuse(a.dropFlares(Aircraft::kMostFlares + 1));
    accept(a.dropFlares(4));
    refuse(a.dropFlares(1));
    std::map<std::uint32_t, Flare> last;
    std::size_t most = 0;
    double steepest = 0;
    sky.fly(8, [&] {
        const auto& now = sky.fleet.flares();
        most = std::max(most, now.size());
        for (const Flare& f : now) {
            if (last.count(f.id)) {
                const Vec3 moved = offsetNed(last[f.id].position, f.position);
                check(norm(moved - f.velocity * Airframe::kStep) < 0.02, "a flare jumped");
            }
            steepest = std::max(steepest, f.velocity.z / std::max(1.0, norm(f.velocity)));
            last[f.id] = f;
        }
        return false;
    });
    measure("flares seen", double(last.size()), 4, 4);
    measure("flares burning at once", double(most), 4, 4);
    check(sky.fleet.flares().empty(), "the flares never burn out");
    for (const auto& [id, f] : last) {
        measure("burnt for, s", f.age, Flare::kBurnTime - 0.02, Flare::kBurnTime);
        measure("fell below the aircraft, m", a.state().position.alt - f.position.alt, 50, 250);
        measure("behind the aircraft, m", offsetNed(f.position, a.state().position).x, 300, 5000);
    }
    measure("falls as steeply as, sine", steepest, 0.7, 1);
    measure("aircraft kept its altitude, m off", a.state().position.alt - a.pilot().targetAltitude(), -10, 10);
}

void shots()
{
    Sky sky;
    Aircraft& a = sky.add("one", "f16");
    sky.add("two", "f16", {3000, 800, 0});
    refuse(a.fireBullets(0));
    refuse(a.fireBullets(Aircraft::kMostBullets + 1));
    accept(a.fireBullets(5));
    refuse(a.fireBullets(1));
    accept(a.fireMissile("two"));
    std::map<std::uint32_t, Shot> last;
    std::vector<Impact> impacts;
    const auto look = [&] {
        for (const Shot& s : sky.fleet.shots()) {
            const bool missile = s.kind == Shot::Kind::missile;
            check(std::abs(norm(s.velocity) - (missile ? Shot::kMissileSpeed : Shot::kBulletSpeed)) < 0.01, "the speed changed");
            if (last.count(s.id)) {
                check(norm(offsetNed(last[s.id].position, s.position) - s.velocity * Airframe::kStep) < 0.02, "a shot jumped");
                check(missile || norm(s.velocity - last[s.id].velocity) < 1e-9, "a bullet turned");
            }
            last[s.id] = s;
        }
        for (Impact& i : sky.fleet.takeImpacts()) impacts.push_back(std::move(i));
        return false;
    };
    sky.fly(20, look);
    measure("shots seen", double(last.size()), 6, 6);
    check(sky.fleet.shots().empty(), "the shots never end");
    const std::vector<Shot> launches = sky.fleet.takeLaunches();
    check(launches.size() == 2, "not one launch for the missile and one for the burst");
    for (const Shot& l : launches) check(l.rounds == (l.kind == Shot::Kind::missile ? 1 : 5), "wrong number of rounds");
    for (const auto& [id, s] : last)
        for (const Shot& l : launches) check((l.kind == s.kind) == (l.salvo == s.salvo), "a shot is in the wrong salvo");
    check(impacts.size() == 1 && impacts[0].hit == "two" && impacts[0].shot.from == "one", "the missile did not reach two");
    if (!impacts.empty()) measure("time of the missile, s", impacts[0].shot.age, 3, 20);
    check(sky.fleet.aircraft().size() == 2, "somebody was harmed");

    // A bullet explodes on somebody right ahead, and on the ground.
    impacts.clear();
    sky.visitors.push_back({"ahead", moved(a.state().position, a.state().forward * 600), a.state().velocity, {}, false});
    accept(a.fireBullets(1));
    sky.fly(3, look);
    check(impacts.size() == 1 && impacts[0].hit == "ahead", "the bullet did not reach the one ahead");

    // A missile whose target has left goes straight on, and explodes when its time is up.
    impacts.clear();
    sky.add("three", "f16", {60000, 0, 0});
    accept(a.fireMissile("three"));
    sky.fly(1, look);
    sky.watches.erase("three");
    sky.fleet.remove("three");
    sky.fly(Shot::kMissileTime + 1, look);
    check(impacts.size() == 1 && impacts[0].hit.empty(), "the missile without a target did not end");
}

// ---- the ground

// A made-up world: hills, a wall of mountains across the way north, a deep valley, or one tall mountain. Metres.
double wall(const GeoPoint& p)
{
    const double north = (p.lat - 47) * 111200;
    return 400 + 2800 * std::exp(-std::pow((north - 30000) / 4000, 2)) + 120 * std::sin(north / 900) * std::sin(p.lon * 80);
}
double lowWall(const GeoPoint& p) { return 0.6 * wall(p); }

// Flies over a made-up world, and returns the least height that anybody had over it.
double overGround(Sky& sky, Surveyor& surveyor, double seconds, const std::function<bool()>& until = {})
{
    double least = 1e9;
    for (double t = 0; t < seconds; t += Airframe::kStep) {
        surveyor.step(sky.fleet, Airframe::kStep);
        sky.fly(Airframe::kStep / 2);
        for (const auto& [name, a] : sky.fleet.aircraft()) least = std::min(least, a->state().position.alt - surveyor.ground(a->state().position));
        if (until && until()) break;
    }
    return least;
}

// Straight at mountains, lower than their tops.
void overMountains(const std::string& id)
{
    Sky sky;
    Surveyor surveyor{id == "c172" ? lowWall : wall}; // it cannot climb over the other one
    Aircraft& a = sky.add("a", id, {}, 0, 0, 1500);
    accept(a.pilot().setAltitude(1500));
    const double least = overGround(sky, surveyor, 3600, [&] { return a.state().position.lat > 47.5; });
    measure("least height over the ground, m", least, 60, 3000);
    check(a.state().position.lat > 47.5, "it did not get to the other side");
    overGround(sky, surveyor, 300, [&] { return std::abs(a.state().position.alt - 1500) < 60; });
    measure("altitude behind the mountains, m", a.state().position.alt, 1400, 1600);
    if (verbose) std::printf("      %d questions in %.0f s\n", surveyor.asked, sky.time);
}

void lowOverHills(const std::string& id)
{
    Sky sky;
    Surveyor surveyor{hills};
    Aircraft& a = sky.add("a", id, {}, 0.7, 0, 1400);
    accept(a.pilot().setAltitude(700));
    measure("least height over the ground, m", overGround(sky, surveyor, 300), 60, 1000);
    measure("questions a second", surveyor.asked / sky.time, 0.1, 12);
}

// Few questions, and only when they matter.
void questions()
{
    {
        Sky sky;
        Surveyor surveyor{hills};
        sky.add("a", "a320", {}, 0, 0, 10500);
        overGround(sky, surveyor, 60);
        measure("questions above all mountains", surveyor.asked, 0, 0);
    }
    {
        Sky sky;
        Surveyor surveyor{hills};
        sky.add("a", "f16", {}, 0, 0, 7000);
        overGround(sky, surveyor, 60);
        measure("questions a second high up", surveyor.asked / 60.0, 0.05, 1);
    }
    {
        // Round and round over the same place: known after the first time.
        Sky sky;
        Surveyor surveyor{hills};
        Aircraft& a = sky.add("a", "c172", {}, 0, 0, 1500);
        accept(a.pilot().orbit({47, 11, 0}, 1500, true));
        overGround(sky, surveyor, 200);
        const int first = surveyor.asked;
        for (int i = 0; i < 5; ++i) sky.add("b" + std::to_string(i), "c172", {500.0 * i - 1000, 0, 0}, 0, 0, 1500 + 200 * i);
        for (const auto& [name, other] : sky.fleet.aircraft()) accept(other->pilot().orbit({47, 11, 0}, 1500, true));
        overGround(sky, surveyor, 100);
        measure("questions of six in the same circle, a second", (surveyor.asked - first) / 100.0, 0, 5);
    }
    {
        // Iris has nothing there: they try now and then, and fly on over the sea level as before.
        Sky sky;
        Surveyor surveyor{hills};
        surveyor.knows = [](const GeoPoint&) { return false; };
        Aircraft& a = sky.add("a", "f16", {}, 0, 0, 3000);
        overGround(sky, surveyor, 60);
        measure("questions a second without answers", surveyor.asked / 60.0, 0.1, 6);
        measure("height, m", a.state().heightAboveGround, 2950, 3050);
        accept(a.pilot().setAltitude(400));
    }
}

void groundCrashes()
{
    {
        // The ground becomes known around somebody who is inside a mountain: it flies out and does not explode.
        Sky sky;
        Surveyor surveyor{[](const GeoPoint&) { return 2000.0; }};
        Fleet& fleet = sky.fleet;
        fleet.spawn("inside", "f16", {{47, 11, 1500}, 0, 180});
        for (double t = 0; t < 60; t += Airframe::kStep) surveyor.step(fleet, Airframe::kStep), fleet.advance(Airframe::kStep);
        check(fleet.takeCrashes().empty(), "it exploded inside the mountain");
        check(fleet.find("inside") && fleet.find("inside")->state().heightAboveGround > 100, "it did not get out");
    }
    {
        // Somebody who does not mind the ground hits it where it is.
        Fleet fleet{MODEL_FOLDER, JSBSIM_FOLDER};
        Surveyor surveyor{[](const GeoPoint&) { return 2000.0; }};
        fleet.spawn("low", "a4", {{47, 11, 2600}, 0, 150});
        Pilot& pilot = fleet.find("low")->pilot();
        pilot.setFloor(-3000);
        accept(pilot.setAltitude(1000));
        for (double t = 0; t < 90 && fleet.find("low"); t += Airframe::kStep) surveyor.step(fleet, Airframe::kStep), fleet.advance(Airframe::kStep);
        const std::vector<Crash> seen = fleet.takeCrashes();
        check(seen.size() == 1, "it did not hit the ground");
        if (!seen.empty()) measure("altitude of the crash, m", seen[0].position.alt, 1980, 2020);
        bool refused = false;
        try {
            fleet.spawn("below", "a4", {{47, 11, 1900}, 0, 150});
        } catch (const std::invalid_argument&) {
            refused = true;
        }
        check(refused, "somebody could start inside the ground");
    }
}

void crashes()
{
    const auto start = [](Fleet& fleet, const std::string& name, const std::string& model, Vec3 offset, double altitude) {
        const Model& m = *fleet.findModel(model);
        fleet.spawn(name, model, {moved({47, 11, altitude}, offset), 0, m.cruiseSpeed});
    };
    {
        // Two airliners in the same place, too big to get out of each other's way in time, and one well clear of them.
        Fleet fleet{MODEL_FOLDER, JSBSIM_FOLDER};
        start(fleet, "one", "a320", {}, 5000);
        start(fleet, "two", "a320", {}, 5000);
        start(fleet, "near", "a320", {0, 300, 0}, 5000);
        fleet.advance(1.5);
        check(fleet.takeCrashes().empty() && fleet.aircraft().size() == 3, "crashed as soon as they appeared");
        fleet.advance(1);
        const std::vector<Crash> seen = fleet.takeCrashes();
        check(seen.size() == 1 && seen[0].aircraft == std::vector<std::string>{"one", "two"}, "one and two did not crash");
        if (!seen.empty()) measure("altitude of the crash, m", seen[0].position.alt, 4900, 5100);
        check(fleet.aircraft().size() == 1 && fleet.find("near"), "the wrong ones are gone");
        check(fleet.takeCrashes().empty(), "a crash was told twice");
        fleet.advance(10);
        check(fleet.takeCrashes().empty() && fleet.find("near"), "the third one crashed too");
    }
    {
        // Into the ground, with a pilot who has been told not to mind it.
        Fleet fleet{MODEL_FOLDER, JSBSIM_FOLDER};
        start(fleet, "low", "a4", {}, 400);
        Pilot& pilot = fleet.find("low")->pilot();
        pilot.setFloor(-3000);
        accept(pilot.setAltitude(-1000));
        for (int i = 0; i < 120 && fleet.find("low"); ++i) fleet.advance(0.5);
        const std::vector<Crash> seen = fleet.takeCrashes();
        check(seen.size() == 1 && seen[0].aircraft == std::vector<std::string>{"low"}, "it did not hit the ground");
        if (!seen.empty()) measure("altitude of the crash, m", seen[0].position.alt, -20, 20);
    }
    // Fast ones do not slip through each other between two steps.
    measure("nearest, head on, m", nearestWithin({4, 1, 0}, {-1000, 0, 0}, Airframe::kStep), 0.99, 1.01);
    measure("nearest, going apart, m", nearestWithin({4, 0, 0}, {1000, 0, 0}, Airframe::kStep), 3.99, 4.01);
}

// Slows down, gets a glider on the rope, and says how long that took.
Aircraft& hook(Sky& sky, const std::string& tug)
{
    std::string why;
    std::optional<Start> behind;
    const double time = sky.fly(120, [&] { return (behind = sky.fleet.behindTug(tug, *sky.fleet.findModel("sgs233"), why)).has_value(); });
    if (!behind) throw std::runtime_error("no glider came: " + why);
    measure("until the glider comes, s", time, 5, 90);
    Aircraft& glider = sky.fleet.spawn("glider", "sgs233", *behind);
    sky.fleet.startTow(tug, "glider");
    check(sky.fleet.towedBy(tug) == "glider", "nobody on the rope");
    return glider;
}

void tow()
{
    Sky sky;
    Aircraft& tug = sky.add("tug", "c172", {}, 0, 0, 800);
    Aircraft& glider = hook(sky, "tug");
    double nearest = 1e9, farthest = 0, off = 0;
    const auto watch = [&] {
        const double apart = norm(offsetNed(tug.state().position, glider.state().position));
        nearest = std::min(nearest, apart), farthest = std::max(farthest, apart);
        off = std::max(off, std::abs(glider.state().position.alt - tug.state().position.alt));
        return false;
    };
    accept(tug.pilot().setAltitude(1100));
    sky.fly(60, watch);
    accept(tug.pilot().setHeading(kPi, Side::right));
    sky.fly(120, watch);
    measure("pulled up, m", glider.state().position.alt, 1000, 1110);
    measure("turned with the tug, deg off", headingError(glider.state(), kPi), 0, 3);
    measure("nearest, m", nearest, 45, 60);
    measure("farthest, m", farthest, 50, 62);
    measure("above or below the tug, m", off, 0, 15);
    check(sky.heard("the rope") == false, "the rope came off");

    accept(sky.fleet.release("glider"));
    check(sky.fleet.towedBy("tug").empty(), "still on the rope");
    sky.fly(30);
    const double before = glider.state().position.alt;
    double way = 0;
    GeoPoint last = glider.state().position;
    accept(glider.pilot().setHeading(0, Side::left));
    sky.fly(120, [&] {
        way += norm(offsetNed(last, glider.state().position));
        last = glider.state().position;
        return false;
    });
    measure("metres forward for each metre down", way / (before - last.alt), 9, 24);
    measure("glides at, kt", glider.state().calibrated / kKnot, 44, 54);
    measure("turned, deg off", headingError(glider.state(), 0), 0, 3);
    measure("the tug flies at, kt", tug.state().calibrated / kKnot, 90, 110);
    std::vector<std::string> landed;
    sky.watches.clear();
    sky.fly(900, [&] { return !(landed = sky.fleet.takeLandings()).empty(); });
    check(landed == std::vector<std::string>{"glider"}, "it has not landed");
    check(sky.heard("glider: coming down"), "it said nothing");
}

void towInRoughAir()
{
    Sky sky;
    sky.fleet.setWeather({{6, 3, 0}, 2});
    sky.add("tug", "c172", {}, 0, 0, 1200);
    hook(sky, "tug");
    accept(sky.fleet.find("tug")->pilot().setHeading(2, Side::shortest));
    sky.fly(180);
    check(sky.fleet.towedBy("tug") == "glider", "the rope came off");
    // Whoever leaves takes the rope along.
    sky.fleet.remove("tug");
    sky.watches.clear();
    sky.fly(1);
    check(sky.fleet.towedBy("tug").empty() && !sky.fleet.find("glider")->pilot().onRope(), "on a rope to nobody");
}

void towRefusals()
{
    Sky sky;
    const Model& model = *sky.fleet.findModel("sgs233");
    std::string why;
    sky.add("jet", "f16");
    sky.add("tug", "c172", {5000, 0, 0});
    sky.add("alone", "sgs233", {0, 5000, 0});
    for (const char* name : {"jet", "alone", "nobody"}) {
        why.clear();
        check(!sky.fleet.behindTug(name, model, why) && !why.empty(), std::string(name) + " can tow");
    }
    refuse(sky.fleet.release("tug"));
    hook(sky, "tug");
    check(!sky.fleet.behindTug("tug", model, why) && !why.empty(), "two gliders");
    Pilot& tug = sky.fleet.find("tug")->pilot();
    refuse(tug.setSpeed(100 * kKnot));
    refuse(tug.chase("alone", 300));
    Pilot& glider = sky.fleet.find("alone")->pilot();
    refuse(glider.setAltitude(2000));
    refuse(glider.climbBest(2000));
    refuse(glider.joinFormation("tug", 50, 50, 0));
    refuse(glider.mockFight({"jet"}));
    refuse(glider.evade({"jet"}));
    refuse(glider.flyFigure(Figure::loop, true));
    refuse(glider.useTactic(Tactic::breakTurn, "jet"));
    sky.fleet.setWeather({{}, 5});
    sky.add("rough", "c172", {-5000, 0, 0});
    why.clear();
    check(!sky.fleet.behindTug("rough", model, why) && !why.empty(), "towing in rough air");
}

// ---------------------------------------------------------------------------------------------- what can break

// Every failure of this model in ordinary flight: the pilot tells it, turns to a heading, and keeps the height as long as an engine runs.
void breakdown(const std::string& id)
{
    const Model model = *Fleet(MODEL_FOLDER, JSBSIM_FOLDER).findModel(id);
    for (const Failure f : Systems::possible(model)) {
        if (verbose) std::printf("    %s\n", toString(f));
        Sky sky;
        Aircraft& a = sky.add("one", id);
        sky.watches.clear(); // it is right that an engine stops
        check(int(a.state().engines.size()) == model.engines, "the model file has the wrong number of engines");
        sky.fly(2);
        accept(a.fail(f));
        refuse(a.fail(f, a.systems().troubles().front().engine)); // it is broken already
        double lowest = 1e9, highest = -1e9, roll = 0;
        const auto look = [&] {
            const State& s = a.state();
            lowest = std::min(lowest, s.position.alt), highest = std::max(highest, s.position.alt), roll = std::max(roll, std::abs(s.roll));
            check(s.alpha < model.maxAlpha + 0.05, "it stalls");
            check(s.load < 3 && s.load > 0, str(s.load) + " g");
            return false;
        };
        sky.fly(12, look);
        check(!sky.news.empty(), "the pilot says nothing");
        accept(a.pilot().setHeading(1.5, Side::right));
        // Whoever cannot turn as fast as others gets the time for it.
        sky.fly(110, look);
        measure(std::string(toString(f)) + ": course error, deg", degrees(std::abs(wrapPi(std::atan2(a.state().velocity.y, a.state().velocity.x) - 1.5))), 0, 3);
        measure(std::string(toString(f)) + ": most bank, deg", degrees(roll), 0, 62);
        measure(std::string(toString(f)) + ": airspeed, kt over the least", (a.state().calibrated - model.minSpeed) / kKnot, 0, 1000);
        const bool glides = model.glider || (Systems::isAboutEngine(f) && f != Failure::flameOut && model.engines == 1);
        check(a.systems().powerless() == (glides && !model.glider), "it is wrong about its engines");
        if (!glides && f != Failure::flameOut) measure(std::string(toString(f)) + ": height lost, m", model.cruiseAltitude - lowest, -5, 40);
        // What it was too fast for gliding it turns into height first.
        measure(std::string(toString(f)) + ": height gained, m", highest - model.cruiseAltitude, -1000, Systems::isAboutEngine(f) ? 600 : 60);

        a.repair();
        check(a.systems().troubles().empty(), "it is still broken");
        refuse(a.repair());
        sky.fly(40);
        for (const EngineState& e : a.state().engines) check(e.running, "an engine does not run after the repair");
        if (!model.glider) {
            accept(a.pilot().setSpeed(model.cruiseSpeed));
            accept(a.pilot().setAltitude(model.cruiseAltitude + 300));
        }
    }
}

// Without any engine it glides, comes down gently and is gone.
void forcedLanding(const std::string& id)
{
    Sky sky;
    Aircraft& a = sky.add("one", id, {}, 0, 0, 900);
    sky.watches.clear();
    const double least = a.model().minSpeed; // the aircraft is gone in the end
    for (int i = 0; i < a.model().engines; ++i) accept(a.fail(Failure::engineFailure, i));
    refuse(a.fail(Failure::engineFire));
    double sink = 0, roll = 0, speed = 0;
    bool gear = false;
    const double took = sky.fly(1500, [&] {
        if (!sky.fleet.find("one")) return true;
        const State& s = a.state();
        sink = s.velocity.z, roll = s.roll, speed = s.calibrated, gear = a.controls().gearDown;
        return false;
    });
    check(sky.fleet.takeLandings() == std::vector<std::string>{"one"}, "it has not come down gently");
    measure("time in the air, s", took, 60, 800);
    measure("sink at the ground, m/s", sink, 0, 4);
    measure("bank at the ground, deg", degrees(std::abs(roll)), 0, 4);
    measure("speed at the ground, part of the least", speed / least, 0.9, 1.6);
    check(gear, "the wheels are up");
    check(sky.heard("gliding") && sky.heard("coming down"), "it does not say what happens");
}

// A fire from beginning to end: seen, shut down, out.
void engineFire()
{
    Sky sky;
    Aircraft& a = sky.add("one", "a320");
    sky.watches.clear();
    accept(a.fail(Failure::engineFire, 1));
    check(a.systems().burning() && a.state().engines[1].running, "it does not burn");
    refuse(a.fail(Failure::engineFailure, 1));
    refuse(a.fail(Failure::engineFailure, 2));
    measure("until the engine is off, s", sky.fly(20, [&] { return !a.state().engines[1].running; }), 5, 9);
    check(a.systems().burning(), "the fire is out at once");
    sky.fly(30);
    check(!a.systems().burning() && a.systems().has(Failure::engineFire), "the fire is not out");
    check(a.state().engines[0].running && !a.state().engines[1].running, "the wrong engine is off");
    check(sky.heard("fire in engine 2") && sky.heard("the fire is out"), "the pilot does not tell");
    accept(a.fail(Failure::engineFailure)); // the first one that runs
    sky.fly(10);
    check(a.systems().powerless(), "the last engine still runs");
    refuse(a.pilot().setAltitude(5000));
    refuse(a.pilot().setSpeed(a.model().cruiseSpeed));
    accept(a.repair());
    sky.fly(60);
    for (const EngineState& e : a.state().engines) check(e.running, "an engine does not run after the repair");
    measure("climb after the repair, m/s", -a.state().velocity.z, -1, 30);
    refuse(sky.add("glider", "sgs233", {5000, 0, 0}).fail(Failure::engineFailure));
    refuse(sky.fleet.find("glider")->fail(Failure::fuelLeak));
}

// The tanks run dry, and the engines stop one way or another. A repair brings the fuel back.
void fuelLeak()
{
    Sky sky;
    Aircraft& a = sky.add("one", "c172");
    sky.watches.clear();
    const double before = a.state().fuel;
    accept(a.fail(Failure::fuelLeak));
    sky.fly(60);
    measure("lost in a minute, part of full tanks", (before - a.state().fuel) / a.state().fuelCapacity, 0.13, 0.17);
    sky.fly(400, [&] { return a.systems().powerless(); });
    check(sky.heard("losing fuel") && sky.heard("low on fuel") && sky.heard("out of fuel"), "the pilot does not tell");
    check(!a.systems().leaking(), "it leaks although it is empty");
    refuse(a.fail(Failure::engineFailure)); // none runs
    accept(a.repair());
    sky.fly(20);
    measure("fuel after the repair, part of what it had", a.state().fuel / before, 0.95, 1);
    check(a.state().engines[0].running && !a.systems().powerless(), "the engine does not run");
}

// In the middle of a figure, a fight and a formation: it breaks off, flies level, and refuses to do that again until it is repaired.
void breakingOff()
{
    for (const Figure f : {Figure::loop, Figure::splitS, Figure::barrelRoll, Figure::cubanEight, Figure::hammerhead})
        for (const Failure what : {Failure::wingDamage, Failure::engineFailure, Failure::aileronsStuck}) {
            Sky sky;
            Aircraft& a = sky.add("one", "a4", {}, 0, 0, 6000);
            sky.watches.clear();
            if (!a.pilot().flyFigure(f, true).accepted) continue;
            sky.fly(60, [&] { return std::abs(climbOf(a.state())) > 0.7 || std::abs(a.state().roll) > 2; });
            accept(a.fail(what));
            sky.fly(60);
            check(sky.heard("breaking off"), std::string(toString(f)) + ": it does not break off");
            measure(std::string(toString(f)) + ", " + toString(what) + ": bank, deg", degrees(std::abs(a.state().roll)), 0, 30);
            measure("  height, m", a.state().position.alt, 2500, 9500);
            refuse(a.pilot().flyFigure(Figure::loop, true));
            accept(a.pilot().setHeading(1, Side::shortest));
        }
    Sky sky;
    Aircraft& one = sky.add("one", "f16");
    Aircraft& two = sky.add("two", "f16", {-300, 100, 0});
    Aircraft& three = sky.add("three", "t38", {3000, 0, 0});
    sky.watches.clear();
    accept(two.pilot().joinFormation("one", 60, 60, 0));
    accept(three.pilot().mockFight({"one"}));
    sky.fly(20);
    accept(two.fail(Failure::gearStuck));
    accept(three.fail(Failure::hydraulics));
    sky.fly(20);
    check(two.pilot().leader().empty() && three.pilot().chasing().empty(), "they go on");
    refuse(two.pilot().joinFormation("one", 60, 60, 0));
    refuse(three.pilot().mockFight({"one"}));
    refuse(two.pilot().setSpeed(two.model().cruiseSpeed)); // too fast with the wheels out
    accept(three.repair());
    accept(three.pilot().mockFight({"one"}));
    check(one.systems().troubles().empty(), "it spreads");
}

// Somebody flies it by hand while it breaks.
void brokenByHand()
{
    Sky sky;
    Aircraft& a = sky.add("one", "f16");
    sky.watches.clear();
    accept(a.fail(Failure::engineFire));
    for (int i = 0; i < 300; ++i) {
        accept(a.pilot().takeStick(0, 0, 0, 1));
        sky.fly(0.1);
    }
    check(a.pilot().task() == "flown by hand", "the pilot takes it away");
    check(a.systems().powerless(), "the engine still runs");
    sky.fly(5);
    check(a.pilot().task() != "flown by hand", "nobody flies it");
    sky.fly(60);
    measure("speed, part of the least", a.state().calibrated / a.model().minSpeed, 1.15, 1.7);
}

void refusals()
{
    Sky sky;
    const auto cannot = [&](const std::string& name, const std::string& model, double lat, double altitude, double speed) {
        try {
            sky.fleet.spawn(name, model, {{lat, 0, altitude}, 0, speed * kKnot});
            check(false, "spawned " + name + ", a " + model);
        } catch (const std::invalid_argument&) {
        }
    };
    Aircraft& a = sky.add("one", "b737");
    cannot("one", "b737", 0, 5000, 250);
    cannot("", "b737", 0, 5000, 250);
    cannot("two words", "b737", 0, 5000, 250);
    cannot("two", "b747", 0, 5000, 250);
    cannot("two", "b737", 95, 5000, 250);
    cannot("two", "b737", 0, 25000, 250);
    cannot("two", "b737", 0, 5000, 80);
    Pilot& p = a.pilot();
    const std::string task = p.task();
    refuse(p.flyFigure(Figure::loop, true));
    refuse(p.setAltitude(20000));
    refuse(p.setSpeed(100 * kKnot));
    refuse(p.setSpeed(500 * kKnot));
    refuse(p.flyRoute({}, false));
    refuse(p.orbit(a.state().position, 1000, true));
    refuse(p.joinFormation("two", 3, 3, 0));
    check(p.task() == task, "a refused command changed the task");
    check(sky.fleet.remove("one") && !sky.fleet.remove("one"), "removing");
}

} // namespace

int main(int argc, char** argv)
{
    std::vector<std::pair<std::string, std::function<void()>>> cases;
    for (const Model& m : loadModels(MODEL_FOLDER)) {
        const std::string id = m.id;
        if (m.glider) continue; // it has tests of its own
        for (const auto& [name, run] : std::vector<std::pair<std::string, void (*)(const std::string&)>>{
                 {"level", straightAndLevel}, {"turn", turn}, {"climb", climbAndDescend}, {"speed", changeSpeed},
                 {"rough-air", roughAir}, {"route", route}, {"orbit", orbit}, {"hard-turn", hardTurn}, {"pull-up", pullUp},
                 {"parts", movingParts}, {"circling", circling}})
            cases.emplace_back(name + "/" + id, [run = run, id] { run(id); });
        if (m.aerobatic) {
            const char* names[] = {"loop", "immelmann", "split-s", "barrel-roll", "aileron-roll", "half-cuban-eight", "wingover"};
            for (int f = 0; f < 7; ++f)
                cases.emplace_back(std::string(names[f]) + "/" + id, [id, f] { figure(id, Figure(f)); });
            for (const FigureCase& c : kMoreFigures) cases.emplace_back("figures/" + id + "/" + c.name, [id, &c] { anotherFigure(id, c); });
        }
    }
    for (const auto& [l, w] : std::vector<std::pair<std::string, std::string>>{
             {"f16", "f16"}, {"f15", "f16"}, {"t38", "t38"}, {"a4", "a4"}, {"p51d", "p51d"}, {"c130", "p51d"}, {"b737", "a320"},
             {"c130", "c130"}, {"c172", "c172"}, {"c310", "c310"}})
        cases.emplace_back("formation/" + w + "-on-" + l, [l = l, w = w] { formation(l, w); });
    for (const std::string id : {"a320", "b737"}) cases.emplace_back("high/" + id, [id] { highUp(id); });
    for (const std::string id : {"a4", "f15", "f16", "p51d", "t38"}) cases.emplace_back("dive/" + id, [id] { pullUpFromDive(id); });
    for (const std::string id : {"c172", "c130", "a320", "f16"})
        for (const auto& [name, run] : std::vector<std::pair<std::string, void (*)(const std::string&)>>{
                 {"holding", holding}, {"search", searching}, {"arrival", arrival}, {"drawn-line", drawnLine}})
            cases.emplace_back(name + "/" + id, [run = run, id] { run(id); });
    for (const auto& [name, e, models] : std::vector<std::tuple<std::string, Exercise, std::vector<std::string>>>{
             {"zoom-climb", Exercise::zoomClimb, {"f16", "p51d"}}, {"emergency-descent", Exercise::emergencyDescent, {"a320", "c172"}},
             {"slow-flight", Exercise::slowFlight, {"f16", "c130"}}, {"supersonic-dash", Exercise::supersonicDash, {"f15", "f16"}},
             {"weightless", Exercise::weightless, {"c130", "f16"}}, {"low-pass", Exercise::lowPass, {"f16", "c130"}},
             {"glide", Exercise::glide, {"f16", "c172"}}, {"high-alpha", Exercise::highAlphaPass, {"f16", "f15"}}})
        for (const std::string& id : models) cases.emplace_back("exercise/" + name + "/" + id, [e = e, id] { exercise(id, e); });
    for (const auto& [name, what] : std::vector<std::pair<std::string, Tactic>>{
             {"pure-pursuit", Tactic::purePursuit}, {"lead-pursuit", Tactic::leadPursuit}, {"lag-pursuit", Tactic::lagPursuit},
             {"high-yo-yo", Tactic::highYoYo}, {"low-yo-yo", Tactic::lowYoYo}, {"lag-roll", Tactic::lagRoll},
             {"displacement-roll", Tactic::displacementRoll}, {"flat-scissors", Tactic::flatScissors},
             {"rolling-scissors", Tactic::rollingScissors}, {"break-turn", Tactic::breakTurn},
             {"defensive-spiral", Tactic::defensiveSpiral}, {"extend", Tactic::extend}, {"energy-fight", Tactic::energyFight},
             {"angles-fight", Tactic::anglesFight}})
        cases.emplace_back("tactic/" + name, [what = what] { tactic(what); });
    cases.emplace_back("tactic/intercept", [] { interception(Tactic::intercept); });
    cases.emplace_back("tactic/identify", [] { interception(Tactic::identify); });
    for (const TeamCase& c : kTeamCases) cases.emplace_back(std::string("team/") + c.name, [&c] { teamTactic(c); });
    cases.emplace_back("team/refusals", teamRefusals);
    for (const char* id : {"f16", "t38", "p51d"}) {
        cases.emplace_back(std::string("together/loop/") + id, [id] { figureTogether(id, Figure::loop); });
        cases.emplace_back(std::string("together/barrel-roll/") + id, [id] { figureTogether(id, Figure::barrelRoll); });
    }
    cases.emplace_back("together/wingover/f16", [] { figureTogether("f16", Figure::wingover); });
    cases.emplace_back("shapes/f16", [] { changePlaces("f16", 7); });
    cases.emplace_back("shapes/a320", [] { changePlaces("a320", 5); });
    cases.emplace_back("shapes/flights-of-four/f16", [] { flightsOfFour("f16"); });
    cases.emplace_back("shapes/flights-of-four/c172", [] { flightsOfFour("c172"); });
    for (const DisplayCase& c : kDisplays) cases.emplace_back(std::string("display/") + c.name, [&c] { display(c); });
    cases.emplace_back("tow/up-and-away", tow);
    cases.emplace_back("tow/rough-air", towInRoughAir);
    cases.emplace_back("tow/refusals", towRefusals);
    cases.emplace_back("sequence", sequence);
    cases.emplace_back("by-hand", byHand);
    cases.emplace_back("hand-brakes", handBrakes);
    cases.emplace_back("avoidance", avoidance);
    cases.emplace_back("chase", chase);
    cases.emplace_back("mock-fight", mockFight);
    cases.emplace_back("visitors", visitors);
    cases.emplace_back("many", manyAircraft);
    cases.emplace_back("flares", flares);
    cases.emplace_back("shots", shots);
    cases.emplace_back("crashes", crashes);
    for (const std::string id : {"f16", "a4", "p51d", "c172", "c310", "c130", "a320", "b737"}) cases.emplace_back("ground/mountains/" + id, [id] { overMountains(id); });
    for (const std::string id : {"f16", "c172", "a320"}) cases.emplace_back("ground/hills/" + id, [id] { lowOverHills(id); });
    cases.emplace_back("ground/questions", questions);
    cases.emplace_back("ground/crashes", groundCrashes);
    for (const Model& m : loadModels(MODEL_FOLDER)) {
        const std::string id = m.id;
        cases.emplace_back("failures/any/" + id, [id] { breakdown(id); });
        if (!m.glider) cases.emplace_back("failures/landing/" + id, [id] { forcedLanding(id); });
    }
    cases.emplace_back("failures/fire", engineFire);
    cases.emplace_back("failures/leak", fuelLeak);
    cases.emplace_back("failures/breaking-off", breakingOff);
    cases.emplace_back("failures/by-hand", brokenByHand);
    cases.emplace_back("refusals", refusals);

    std::vector<std::string> wanted;
    for (int i = 1; i < argc; ++i) {
        if (!std::strcmp(argv[i], "--list")) {
            for (const auto& c : cases) std::printf("%s\n", c.first.c_str());
            return 0;
        }
        if (!std::strcmp(argv[i], "-v")) verbose = true;
        else wanted.push_back(argv[i]);
    }
    int failed = 0, ran = 0;
    for (const auto& [name, run] : cases) {
        bool chosen = wanted.empty();
        // "turn" stands for every "turn/...".
        for (const std::string& w : wanted) chosen = chosen || name == w || name.rfind(w + "/", 0) == 0;
        if (!chosen) continue;
        ++ran;
        failures.clear();
        if (verbose) std::printf("%s\n", name.c_str());
        try {
            run();
        } catch (const std::exception& e) {
            failures.push_back(e.what());
        }
        std::printf("%s %s\n", failures.empty() ? "ok  " : "FAIL", name.c_str());
        for (const std::string& f : failures) std::printf("       %s\n", f.c_str());
        std::fflush(stdout);
        failed += !failures.empty();
    }
    if (!ran) {
        std::printf("no such case\n");
        return 2;
    }
    std::printf("%d of %d passed\n", ran - failed, ran);
    return failed ? 1 : 0;
}
