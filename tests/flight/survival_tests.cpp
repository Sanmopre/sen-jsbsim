// Many fights and many careless orders, each different: nobody may be lost, whatever the start, the weather or the order.
//
//   survival_tests <kind> <first seed> <last seed>      kind: huelva, low or orders. A failure tells the seed that repeats it.
#include "flight/fleet.h"

#include <cstdio>
#include <cstdlib>
#include <map>
#include <random>
#include <string>
#include <vector>

using namespace flight;

namespace {

// The same numbers on every compiler, which the distributions of the standard library do not promise.
class Dice {
public:
    explicit Dice(unsigned seed) : engine_(seed) {}
    double between(double least, double most) { return least + (most - least) * (engine_() / 4294967296.0); }
    unsigned below(unsigned n) { return engine_() % n; }

private:
    std::mt19937 engine_;
};

struct Result {
    double lowest = 1e9, nearest = 1e9; // m
    std::string low, pair;              // who and when
    std::vector<std::string> lost;
};

std::string at(double time) { return " at " + std::to_string(int(time)) + " s"; }

class Sky {
public:
    Fleet fleet{MODEL_FOLDER, JSBSIM_FOLDER};
    double time = 0;
    Result result;

    void add(const std::string& name, const std::string& model, const GeoPoint& position, double heading, double speed = 0)
    {
        fleet.spawn(name, model, {position, heading, speed > 0 ? speed : fleet.findModel(model)->cruiseSpeed});
    }

    void fly(double seconds)
    {
        const double period = 4 * Airframe::kStep;
        for (double t = 0; t < seconds; t += period) {
            fleet.advance(period);
            time += period;
            for (const Crash& crash : fleet.takeCrashes())
                for (const std::string& name : crash.aircraft)
                    result.lost.push_back(name + (crash.aircraft.size() > 1 ? " in a collision" : " on the ground") + at(time));
            const auto& all = fleet.aircraft();
            for (auto a = all.begin(); a != all.end(); ++a) {
                const State& s = a->second->state();
                if (!std::isfinite(s.position.alt + s.roll + s.pitch + s.airspeed)) result.lost.push_back(a->first + " has no numbers" + at(time));
                if (s.heightAboveGround < result.lowest) result.lowest = s.heightAboveGround, result.low = a->first + at(time);
                for (auto b = all.begin(); b != a; ++b) {
                    const double d = norm(offsetNed(s.position, b->second->state().position));
                    if (d < result.nearest) result.nearest = d, result.pair = a->first + " and " + b->first + at(time);
                }
            }
        }
    }
};

struct Flight {
    const char* name;
    const char* model;
    int count;
    bool blue;
    double from, distance, altitude; // deg and m from the meeting point; m
};

// The fight of web/scenarios/huelva.js, from other places and in other weather each time.
void huelva(Sky& sky, Dice& dice)
{
    const std::vector<Flight> flights = {
        {"lince", "f16", 4, true, 262, 9000, 5200},    {"aguila", "f15", 2, true, 272, 9000, 5800},
        {"halcon", "t38", 2, true, 280, 8500, 4600},   {"gavilan", "a4", 3, true, 250, 8000, 4300},
        {"cernicalo", "p51d", 3, true, 290, 6000, 3650}, {"toro", "f15", 2, false, 88, 10000, 6100},
        {"zorro", "f16", 3, false, 100, 9000, 4900}};
    const GeoPoint meeting{37.12, -6.98, 0};
    const double wind = dice.between(0, 15), windTo = dice.between(0, 2 * kPi);
    sky.fleet.setWeather({{wind * std::cos(windTo), wind * std::sin(windTo), 0}, dice.between(0, 2)});
    std::vector<std::string> blue, red;
    for (const Flight& f : flights) {
        const double from = (f.from + dice.between(-15, 15)) * kDeg, distance = f.distance * dice.between(0.8, 1.2);
        for (int i = 0; i < f.count; ++i) {
            GeoPoint p = moved(meeting, {distance * std::cos(from) + 150.0 * i, distance * std::sin(from) + 100.0 * i, 0});
            p.alt = f.altitude + dice.between(-300, 300) + 40 * i;
            const std::string name = f.name + std::to_string(i + 1);
            sky.add(name, f.model, p, wrap2Pi(from + kPi));
            (f.blue ? blue : red).push_back(name);
        }
    }
    for (const auto& [mine, theirs] : {std::pair(blue, red), std::pair(red, blue)})
        for (const std::string& name : mine)
            if (const Reply r = sky.fleet.find(name)->pilot().mockFight(theirs); !r.accepted) sky.result.lost.push_back(name + ": " + r.message);
    sky.fly(200);
}

const std::vector<std::string> kFighters = {"a4", "f15", "f16", "p51d", "t38"};

// Three against three with little height to dive into.
void low(Sky& sky, Dice& dice)
{
    std::vector<std::string> blue, red;
    for (int i = 0; i < 6; ++i) {
        const bool isBlue = i < 3;
        const std::string model = kFighters[dice.below(5)], name = (isBlue ? "blue" : "red") + std::to_string(i % 3 + 1) + "_" + model;
        const GeoPoint p = moved({37, -7, dice.between(900, 1800)}, {600.0 * i, isBlue ? -2500.0 : 2500.0, 0});
        sky.add(name, model, p, isBlue ? kPi / 2 : 1.5 * kPi);
        (isBlue ? blue : red).push_back(name);
    }
    sky.fleet.setWeather({{dice.between(-10, 10), dice.between(-10, 10), 0}, dice.between(0, 3)});
    for (const std::string& name : blue) sky.fleet.find(name)->pilot().mockFight(red);
    for (const std::string& name : red) sky.fleet.find(name)->pilot().mockFight(blue);
    sky.fly(150);
}

// Orders of every kind, at any moment and as low as the pilots allow. Many are refused; none may end in the ground.
void orders(Sky& sky, Dice& dice)
{
    std::vector<std::string> names;
    int i = 0;
    for (const Model& m : sky.fleet.models()) {
        names.push_back(m.id);
        sky.add(m.id, m.id, moved({47, 11, dice.between(700, 0.6 * m.cruiseAltitude + 800)}, {5000.0 * (i % 4), 5000.0 * (i / 4), 0}), dice.between(0, 6.28));
        ++i;
    }
    sky.fleet.setWeather({{dice.between(-15, 15), dice.between(-15, 15), 0}, dice.between(0, 3)});
    for (int k = 0; k < 40; ++k) {
        for (int j = 0; j < 3; ++j) {
            const std::string& name = names[dice.below(unsigned(names.size()))];
            const std::string& other = names[dice.below(unsigned(names.size()))];
            Aircraft& a = *sky.fleet.find(name);
            Pilot& p = a.pilot();
            const Side side = Side(dice.below(3));
            const double angle = dice.between(-1, 7);
            const GeoPoint place = moved(a.state().position, {dice.between(-20000, 20000), dice.between(-20000, 20000), 0});
            switch (dice.below(14)) {
            case 0: p.setHeading(angle, side); break;
            case 1: p.setAltitude(dice.between(-500, 13000)); break;
            case 2: p.setSpeed(dice.between(0, 400)); break;
            case 3: case 4: case 5: p.flyFigure(Figure(dice.below(7)), dice.below(2) == 0); break;
            case 6: p.hardTurn(angle, side, dice.between(0, 9)); break;
            case 7: p.orbit(place, dice.between(0, 20000), dice.below(2) == 0); break;
            case 8: p.flyRoute({{place, true, dice.between(50, 300)}, {moved(place, {5000, 5000, 0}), false, {}}}, dice.below(2) == 0); break;
            case 9: if (name != other) p.joinFormation(other, dice.between(-300, 300), dice.between(-300, 300), dice.between(-100, 100)); break;
            case 10: if (name != other) p.chase(other, dice.between(0, 2000)); break;
            case 11: if (name != other) p.mockFight({other}); break;
            case 12: if (name != other) p.evade({other}); break;
            case 13: p.levelOff(); break;
            }
            if (!sky.result.lost.empty()) return; // the names would be wrong from here on
        }
        sky.fly(dice.between(1, 8));
        if (!sky.result.lost.empty()) return;
    }
}

struct Kind {
    void (*run)(Sky&, Dice&);
    double lowest, nearest; // m, what is still fine
};

} // namespace

int main(int argc, char** argv)
{
    const std::map<std::string, Kind> kinds = {{"huelva", {huelva, 60, 15}}, {"low", {low, 30, 15}}, {"orders", {orders, 30, 10}}};
    const auto kind = argc == 4 ? kinds.find(argv[1]) : kinds.end();
    if (kind == kinds.end()) {
        std::printf("survival_tests huelva|low|orders <first seed> <last seed>\n");
        return 2;
    }
    int failed = 0;
    for (int seed = std::atoi(argv[2]); seed <= std::atoi(argv[3]); ++seed) {
        Sky sky;
        Dice dice(static_cast<unsigned>(seed));
        try {
            kind->second.run(sky, dice);
        } catch (const std::exception& e) {
            sky.result.lost.push_back(e.what());
        }
        const Result& r = sky.result;
        const bool ok = r.lost.empty() && r.lowest > kind->second.lowest && r.nearest > kind->second.nearest;
        std::printf("%s %s %d: lowest %.0f m (%s), nearest %.0f m (%s)\n", ok ? "ok  " : "FAIL", argv[1], seed, r.lowest, r.low.c_str(),
                    r.nearest, r.pair.c_str());
        for (const std::string& lost : r.lost) std::printf("       lost %s\n", lost.c_str());
        std::fflush(stdout);
        failed += !ok;
    }
    return failed ? 1 : 0;
}
