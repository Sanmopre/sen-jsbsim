// Many fights and many careless orders, each different: nobody may be lost, whatever the start, the weather or the order.
//
//   survival_tests <kind> <first seed> <last seed>      kind: huelva, low, orders, tactics, teams or failures, and some of them over hills. A failure tells the seed that repeats it.
#include "surveyor.h"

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
    int asked = 0, accepted = 0;        // orders
};

std::string at(double time) { return " at " + std::to_string(int(time)) + " s"; }

class Sky {
public:
    Fleet fleet{MODEL_FOLDER, JSBSIM_FOLDER};
    std::optional<Surveyor> surveyor; // who tells about the ground, if it is not the sea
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
            if (surveyor) surveyor->step(fleet, period);
            fleet.advance(period);
            time += period;
            for (const Crash& crash : fleet.takeCrashes())
                for (const std::string& name : crash.aircraft)
                    result.lost.push_back(name + (crash.aircraft.size() > 1 ? " in a collision" : " on the ground") + at(time));
            const auto& all = fleet.aircraft();
            for (auto a = all.begin(); a != all.end(); ++a) {
                const State& s = a->second->state();
                if (!std::isfinite(s.position.alt + s.roll + s.pitch + s.airspeed)) result.lost.push_back(a->first + " has no numbers" + at(time));
                const double height = surveyor ? s.position.alt - surveyor->ground(s.position) : s.heightAboveGround;
                // In the first moments nobody knows the ground, and somebody may even begin inside a hill.
                if (height < result.lowest && (!surveyor || time > 30)) result.lowest = height, result.low = a->first + at(time);
                for (auto b = all.begin(); b != a; ++b) {
                    const double d = norm(offsetNed(s.position, b->second->state().position));
                    if (d < result.nearest) result.nearest = d, result.pair = a->first + " and " + b->first + at(time);
                }
            }
        }
    }
};

// Notes whether an order was accepted.
void note(Sky& sky, const Reply& reply) { ++sky.result.asked, sky.result.accepted += reply.accepted; }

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
    for (const std::string& name : blue) note(sky, sky.fleet.find(name)->pilot().mockFight(red));
    for (const std::string& name : red) note(sky, sky.fleet.find(name)->pilot().mockFight(blue));
    sky.fly(150);
}

// Orders of every kind, at any moment and as low as the pilots allow. Many are refused; none may end in the ground.
void orders(Sky& sky, Dice& dice)
{
    std::vector<std::string> names;
    int i = 0;
    const double up = sky.surveyor ? 600 : 0; // not into a hill before anybody can know of it
    for (const Model& m : sky.fleet.models()) {
        names.push_back(m.id);
        sky.add(m.id, m.id, moved({47, 11, dice.between(700, 0.6 * m.cruiseAltitude + 800) + up}, {5000.0 * (i % 4), 5000.0 * (i / 4), 0}), dice.between(0, 6.28));
        ++i;
    }
    sky.fleet.setWeather({{dice.between(-15, 15), dice.between(-15, 15), 0}, dice.between(0, 3)});
    for (int k = 0; k < 40; ++k) {
        for (int j = 0; j < 3; ++j) {
            const std::string& name = names[dice.below(unsigned(names.size()))];
            const std::string& other = names[dice.below(unsigned(names.size()))];
            if (!sky.fleet.find(name) || !sky.fleet.find(other)) continue; // the glider may have landed on a hill
            Aircraft& a = *sky.fleet.find(name);
            Pilot& p = a.pilot();
            const Side side = Side(dice.below(3));
            const double angle = dice.between(-1, 7);
            const GeoPoint place = moved(a.state().position, {dice.between(-20000, 20000), dice.between(-20000, 20000), 0});
            switch (dice.below(24)) {
            case 0: note(sky, p.setHeading(angle, side)); break;
            case 1: note(sky, p.setAltitude(dice.between(-500, 13000))); break;
            case 2: note(sky, p.setSpeed(dice.between(0, 400))); break;
            case 3: case 4: case 5: note(sky, p.flyFigure(Figure(dice.below(kFigures)), dice.below(2) == 0)); break;
            case 6: note(sky, p.hardTurn(angle, side, dice.between(0, 9))); break;
            case 7: note(sky, p.orbit(place, dice.between(0, 20000), dice.below(2) == 0)); break;
            case 8: note(sky, p.flyRoute({{place, true, dice.between(50, 300)}, {moved(place, {5000, 5000, 0}), false, {}}}, dice.below(2) == 0)); break;
            case 9: if (name != other) note(sky, p.joinFormation(other, dice.between(-300, 300), dice.between(-300, 300), dice.between(-100, 100))); break;
            case 10: if (name != other) note(sky, p.chase(other, dice.between(0, 2000))); break;
            case 11: if (name != other) note(sky, p.mockFight({other})); break;
            case 12: if (name != other) note(sky, p.evade({other})); break;
            case 13: note(sky, p.levelOff()); break;
            case 14: case 15: {
                std::vector<Figure> figures;
                for (unsigned n = 1 + dice.below(4); n > 0; --n) figures.push_back(Figure(dice.below(kFigures)));
                note(sky, p.flyFigures(figures, dice.below(2) == 0));
                break;
            }
            case 16: case 17: note(sky, p.flyExercise(Exercise(dice.below(kExercises)))); break;
            case 18: note(sky, p.holdOver(place, angle, dice.between(0, 20000), dice.below(2) == 0)); break;
            case 19: note(sky, p.climbBest(dice.between(0, 14000))); break;
            case 20: note(sky, p.arriveAt(place, dice.between(0, 600))); break;
            case 21: note(sky, p.search(Search(dice.below(3)), place, angle, dice.between(0, 30000), dice.between(0, 5000))); break;
            case 22: {
                std::vector<GeoPoint> line;
                for (unsigned n = dice.below(8); n > 0; --n)
                    line.push_back(moved(a.state().position, {dice.between(-6000, 6000), dice.between(-6000, 6000), dice.between(-1500, 1500)}));
                note(sky, p.flyLine(line));
                break;
            }
            // The stick anywhere, and then nobody holds it.
            case 23: note(sky, p.takeStick(dice.between(-1, 1), dice.between(-1, 1), dice.between(-1, 1), dice.between(0, 1))); break;
            }
            if (!sky.result.lost.empty()) return; // the names would be wrong from here on
        }
        sky.fly(dice.between(1, 8));
        if (!sky.result.lost.empty()) return;
    }
}

const std::vector<std::string> kTeams[2] = {{"blue1", "blue2", "blue3", "blue4"}, {"red1", "red2", "red3"}};

// Two teams of mixed models, near each other.
void takeSides(Sky& sky, Dice& dice, double least, double most)
{
    for (int side = 0; side < 2; ++side) {
        double along = 0;
        for (const std::string& name : kTeams[side]) {
            const GeoPoint p = moved({37, -7, dice.between(least, most)}, {along += 500, side ? 3500.0 : -3500.0, 0});
            sky.add(name, kFighters[dice.below(5)], p, side ? 1.5 * kPi : kPi / 2);
        }
    }
    sky.fleet.setWeather({{dice.between(-10, 10), dice.between(-10, 10), 0}, dice.between(0, 2)});
}

// Every way to fly against a rival, changed for another one at any moment.
void tactics(Sky& sky, Dice& dice)
{
    takeSides(sky, dice, 1500, 5000);
    for (int k = 0; k < 15; ++k) {
        for (int side = 0; side < 2; ++side)
            for (const std::string& name : kTeams[side])
                if (Aircraft* a = sky.fleet.find(name); a && dice.below(2) == 0) {
                    const std::vector<std::string>& rivals = kTeams[1 - side];
                    note(sky, a->pilot().useTactic(Tactic(dice.below(kTactics)), rivals[dice.below(unsigned(rivals.size()))]));
                }
        sky.fly(dice.between(5, 20));
        if (!sky.result.lost.empty()) return;
    }
}

// Every order to a team, one after the other, also in the middle of the last one.
void teams(Sky& sky, Dice& dice)
{
    takeSides(sky, dice, 2500, 5500);
    for (int k = 0; k < 10; ++k) {
        for (int side = 0; side < 2; ++side) {
            TeamOrder order;
            order.tactic = TeamTactic(dice.below(kTeamTactics));
            order.members = kTeams[side];
            order.rivals = kTeams[1 - side];
            if (order.tactic == TeamTactic::escort) order.charge = kTeams[side].back(), order.members.pop_back();
            order.point = moved({37, -7, 4000}, {dice.between(-8000, 8000), dice.between(-8000, 8000), 0});
            order.heading = dice.between(0, 6.28);
            order.text = "OLE";
            order.size = dice.between(3000, 20000);
            for (const std::string& name : order.members) note(sky, sky.fleet.find(name)->pilot().flyTogether(order));
        }
        sky.fly(dice.between(10, 40));
        if (!sky.result.lost.empty()) return;
    }
}

// Something breaks on everybody, at any moment of a fight or a figure, up to two things at once, and is repaired again. Who has no engine comes down and is
// gone, which is fine as long as it is gently.
void breakdowns(Sky& sky, Dice& dice)
{
    std::vector<std::string> names;
    for (const Model& m : sky.fleet.models()) {
        const int i = int(names.size());
        names.push_back(m.id);
        sky.add(m.id, m.id, moved({37, -7, std::max(1800.0, 0.5 * m.cruiseAltitude)}, {6000.0 * (i % 4), 6000.0 * (i / 4), 0}), dice.between(0, 6.28));
    }
    sky.fleet.setWeather({{dice.between(-10, 10), dice.between(-10, 10), 0}, dice.between(0, 2)});
    for (int k = 0; k < 12; ++k) {
        for (const std::string& name : names) {
            Aircraft* a = sky.fleet.find(name);
            if (!a) continue;
            const std::string& other = names[dice.below(unsigned(names.size()))];
            switch (dice.below(5)) {
            case 0: a->pilot().flyFigure(Figure(dice.below(kFigures)), dice.below(2) == 0); break;
            case 1: if (name != other && sky.fleet.find(other)) a->pilot().mockFight({other}); break;
            case 2: if (name != other && sky.fleet.find(other)) a->pilot().joinFormation(other, 80, 80, 0); break;
            case 3: a->pilot().setHeading(dice.between(0, 6.28), Side::shortest); break;
            default: a->pilot().hardTurn(dice.between(0, 6.28), Side::left, 3); break;
            }
        }
        sky.fly(dice.between(2, 12));
        for (const std::string& name : names)
            if (Aircraft* a = sky.fleet.find(name)) {
                if (dice.below(3) == 0) a->repair();
                else if (a->systems().troubles().size() < 2) note(sky, a->fail(Failure(dice.below(kFailures))));
            }
        sky.fly(dice.between(5, 25));
        if (!sky.result.lost.empty()) return;
    }
}

// The same over hills that the pilots have to ask about.
void overHills(Sky& sky) { sky.surveyor.emplace(hills); }
void lowHills(Sky& sky, Dice& dice) { overHills(sky), low(sky, dice); }
void ordersHills(Sky& sky, Dice& dice) { overHills(sky), orders(sky, dice); }

struct Kind {
    void (*run)(Sky&, Dice&);
    double lowest, nearest; // m, what is still fine
};

} // namespace

int main(int argc, char** argv)
{
    const std::map<std::string, Kind> kinds = {{"huelva", {huelva, 60, 15}}, {"low", {low, 30, 15}}, {"orders", {orders, 30, 10}}, {"tactics", {tactics, 30, 10}}, {"teams", {teams, 30, 10}}, {"failures", {breakdowns, -10, 10}},
                                               {"low-hills", {lowHills, 20, 15}}, {"orders-hills", {ordersHills, 20, 10}}};
    const auto kind = argc == 4 ? kinds.find(argv[1]) : kinds.end();
    if (kind == kinds.end()) {
        std::printf("survival_tests huelva|low|orders|tactics|teams|failures|low-hills|orders-hills <first seed> <last seed>\n");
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
        // If most orders were refused there would be nothing to survive.
        const bool ok = r.lost.empty() && r.accepted * 4 >= r.asked && r.lowest > kind->second.lowest && r.nearest > kind->second.nearest;
        std::printf("%s %s %d: lowest %.0f m (%s), nearest %.0f m (%s), %d of %d orders accepted\n", ok ? "ok  " : "FAIL", argv[1], seed, r.lowest, r.low.c_str(),
                    r.nearest, r.pair.c_str(), r.accepted, r.asked);
        for (const std::string& lost : r.lost) std::printf("       lost %s\n", lost.c_str());
        std::fflush(stdout);
        failed += !ok;
    }
    return failed ? 1 : 0;
}
