#pragma once

#include "flight/airframe.h"
#include "flight/autopilot.h"
#include "flight/model.h"
#include "flight/systems.h"
#include "flight/terrain.h"

#include <optional>
#include <string>
#include <variant>
#include <vector>

namespace flight {

// Another aircraft, as the pilot sees it.
struct Traffic {
    std::string id;
    std::string leader; // whom it flies formation on, if anyone
    std::string chasing; // whom it is after in a mock fight, if anyone
    std::string circling; // whom it circles over, if anyone
    GeoPoint position;
    Vec3 velocity;      // NED, m/s
    Vec3 acceleration;  // NED, m/s^2
    bool settled = true; // false in its first moments
    bool surface = false; // drives or sails, so it can be watched from above but not flown next to
    std::string group;       // the first of the team that it flies with, if any
    std::string asks;        // who is asked to follow it, if anyone
    double turnRate = 0;     // rad/s it can keep up, 0 if nobody knows
    bool lowFuel = false;
    Vec3 up{0, 0, -1};       // where its head points
    Vec3 spin;               // rad/s, NED: how its flight path and its head turn
    enum class Figure { none, together, alone } figure = Figure::none; // whether it flies one, and if a formation can follow
    int shift = 0;           // which step of changing places in a formation it is at, 0 if none
    bool onRope = false;     // towed by its leader
};

struct Waypoint {
    GeoPoint position;              // the altitude counts only if hasAltitude
    bool hasAltitude = false;
    std::optional<double> speed;    // calibrated, m/s
};

enum class Side { left, right, shortest };

enum class Figure {
    loop, immelmann, splitS, barrelRoll, aileronRoll, halfCubanEight, wingover,
    cubanEight, reverseHalfCubanEight, lazyEight, chandelle, slowRoll, fourPointRoll, eightPointRoll, knifeEdge, invertedFlight,
    verticalRoll, hammerhead, humptyBump, squareLoop, cloverLeaf, outsideLoop, bunt, snapRoll, spin, tailslide, fallingLeaf, cobra
};
inline constexpr int kFigures = int(Figure::cobra) + 1;
const char* toString(Figure figure);

// What test pilots and research aircraft fly.
enum class Exercise { zoomClimb, emergencyDescent, slowFlight, supersonicDash, weightless, lowPass, glide, highAlphaPass };
inline constexpr int kExercises = int(Exercise::highAlphaPass) + 1;
const char* toString(Exercise exercise);

// Ways to search an area.
enum class Search { ladder, expandingSquare, sector };

// What one pilot does about one rival. All of it is flying: being behind somebody is the score.
enum class Tactic {
    purePursuit, leadPursuit, lagPursuit, highYoYo, lowYoYo, lagRoll, displacementRoll, flatScissors, rollingScissors,
    breakTurn, defensiveSpiral, extend, energyFight, anglesFight, intercept, identify
};
inline constexpr int kTactics = int(Tactic::identify) + 1;
const char* toString(Tactic tactic);

// What several do together.
enum class TeamTactic {
    wingman, bracket, dragAndBag, weave, split, sandwich, lufbery, shareRivals, regroup, patrol, escort, sweep, pincer, highLow, decoy,
    // Displays.
    pitchOut, tacticalTurn, bombBurst, oppositionPass, crossoverBreak, heart, missingMan, skyWriting
};
inline constexpr int kTeamTactics = int(TeamTactic::skyWriting) + 1;
const char* toString(TeamTactic tactic);

// Everybody in the team gets the same order, and finds its own part in it from its place among the members.
struct TeamOrder {
    TeamTactic tactic = TeamTactic::shareRivals;
    std::vector<std::string> members;
    std::vector<std::string> rivals;
    std::string charge;          // whom to escort
    std::optional<GeoPoint> point;
    double heading = 0;          // rad: where the others are expected, or where to go
    std::string text;            // to write in the sky
    double size = 20000;         // m: how long a patrol's legs are, how far a sweep goes, how wide a Lufbery circle is
};

// The answer to a command. A refused command changes nothing.
struct Reply {
    bool accepted = true;
    std::string message;
};

// The pilot: keeps flying the last task it was given, and says no to what the aircraft cannot do.
class Pilot {
public:
    explicit Pilot(const Model& model);

    // Commands. Angles in radians, distances in metres, speeds calibrated in m/s.
    Reply setHeading(double heading, Side side);
    Reply setAltitude(double altitude);
    Reply setSpeed(double calibrated);
    Reply flyRoute(std::vector<Waypoint> route, bool loop);
    Reply orbit(const GeoPoint& centre, double radius, bool clockwise);
    // Circle on a racetrack: a leg of `leg` metres towards `fix` on the course `inbound`, a half turn, and back.
    Reply holdOver(const GeoPoint& fix, double inbound, double leg, bool turnRight);
    // Climb at full power and the speed at which this model climbs fastest, then go on at cruise speed.
    Reply climbBest(double altitude);
    // Be over a point in `seconds` from now, not earlier and not later.
    Reply arriveAt(const GeoPoint& point, double seconds);
    // Look over an area `size` metres across, on lines that are `spacing` metres apart. The first one runs along `heading`.
    Reply search(Search pattern, const GeoPoint& centre, double heading, double size, double spacing);
    // Follow a line in space as well as this model can.
    Reply flyLine(std::vector<GeoPoint> points);
    Reply flyExercise(Exercise exercise);
    // A person moves the stick: roll and pull -1..1, rudder -1..1, throttle 0..1. The pilot takes over when the ground
    // comes too near, or when nothing has been heard for a second.
    Reply takeStick(double roll, double pull, double rudder, double throttle, bool brakes = false);
    // Hold a place relative to another aircraft: metres to its right, behind and above it. What is too slow for that, such as a
    // ship, gets circled over instead; the same goes for chase().
    Reply joinFormation(const std::string& leader, double right, double behind, double above);
    // A tight turn at `load` g to a heading.
    Reply hardTurn(double heading, Side side, double load);
    Reply flyFigure(Figure figure, bool toTheRight) { return flyFigures({figure}, toTheRight); }
    // Several figures without a break. Refused if the height does not last for all of them.
    Reply flyFigures(const std::vector<Figure>& figures, bool toTheRight);
    // Get behind another aircraft and stay there, whatever it does.
    Reply chase(const std::string& target, double distance);
    // Shake off these aircraft when they come up from behind.
    Reply evade(std::vector<std::string> rivals);
    // Both: chase one of the rivals, unless one of them is behind. Passes low over the ones that are too slow to stay behind.
    Reply mockFight(std::vector<std::string> rivals);
    // One particular way to fly against a rival, or to meet it.
    Reply useTactic(Tactic tactic, const std::string& rival);
    Reply flyTogether(TeamOrder order);
    // For a glider: hang on a rope behind this aircraft, until released.
    void hookOn(const std::string& tug);
    // For who tows it: not faster than `most`.
    void takeTow(double most);
    // The rope is off, at either end. `news` is what it says about it.
    void unhook(const std::string& news);
    bool onRope() const;
    // Smoke for a display.
    void setSmoke(bool on) { smoke_ = on; }
    bool smoke() const { return smoke_; }
    // Stop what you are doing and fly straight and level.
    Reply levelOff();

    // Something broke or works again. The pilot stops what the aircraft can no longer do, and refuses it from then on.
    void setLimits(const Limits& limits);
    // Passes on what somebody else on board says.
    void tell(std::string text) { say(std::move(text)); }

    // The task for the aircraft from now on, before it flies for the first time.
    void takeOver(const State& state);
    // One tick: looks at the aircraft and its surroundings, decides what to ask of the autopilot.
    Demand fly(const State& state, const std::vector<Traffic>& traffic, const std::string& ownId, const Autopilot& autopilot,
               double dt);

    // What the pilot sees of the ground ahead, now and then, and the ground as far as it is known.
    void see(const Relief& relief, const Terrain* terrain) { relief_ = relief, terrain_ = terrain; }

    // Whether it has been in the air for long enough to look out for others.
    bool settled() const { return age_ >= 2; }
    void setFloor(double metresAboveGround) { floor_ = metresAboveGround; }

    // For display.
    std::string task() const;
    std::string phase() const { return phase_; }
    std::string leader() const;
    std::string chasing() const;
    Traffic::Figure figure() const;
    int shift() const;
    std::string group() const;
    std::string asks() const;
    bool lowFuel() const { return lowFuel_; }
    std::string circling() const { return overhead_.on ? overhead_.target : ""; }
    std::string avoiding() const { return avoiding_; }
    double targetAltitude() const { return altitude_; }
    double targetSpeed() const { return speed_; }
    std::optional<double> targetHeading() const;
    std::vector<Waypoint> route() const;
    std::size_t nextWaypoint() const;
    // Things worth telling, in order. Cleared by the call.
    std::vector<std::string> takeNews();

private:
    struct Cruise { double heading = 0; Side side = Side::shortest; };
    struct Route { std::vector<Waypoint> points; std::size_t next = 0; bool loop = false; std::optional<GeoPoint> from; };
    struct Orbit { GeoPoint centre; double radius = 0; bool clockwise = true; };
    struct Formation { std::string leader; double right = 0, behind = 0, above = 0; bool close = false; bool lost = false;
        // Changing places: up or down to a layer of its own, across, and back to the height that was asked for.
        int shift = 0;
        double shiftTime = 0, layer = 0;
        bool rope = false; // hangs on it
        Vec3 at, from; // right, behind and above
    };
    struct HardTurn { double heading = 0; Side side = Side::right; double load = 1; };
    // One piece of a figure. Angles turn the flight path towards the head of the pilot, or away from it when negative.
    struct Piece {
        enum class Kind { turn, line, roll, sweep, pivot, stall, slide, leaf, snap, recover };
        enum class Until { time, slow, low }; // what ends a line
        Kind kind = Kind::line;
        double angle = 0;     // rad: to turn or roll, positive to the right
        double seconds = 0;   // how long a line lasts, at most
        Until until = Until::time;
        double speed = 0;     // m/s calibrated, for Until::slow
        double rate = 0;      // rad/s, how fast to roll
        int stops = 1;        // of a roll
        double climb = 0;     // rad, how steep a sweep gets
        double bank = 0;      // rad, how tightly a sweep turns
        double slowest = 0;   // m/s calibrated at the end of a sweep that climbs all the way
    };
    struct Aerobatics {
        Figure figure = Figure::loop;
        double sign = 1;       // +1 to the right
        int stage = 0;
        double stageTime = 0;
        double turned = 0;     // angle flown or rolled so far, rad
        Vec3 ahead, across;    // entry direction and the horizontal to its right
        double entryRate = 0;  // rad/s, how fast the flight path turns at the entry speed
        double entrySpeed = 0;
        double entryAltitude = 0;
        double lastRoll = 0;
        Vec3 lastPath;
        bool rescue = false;      // no figure, just getting back to normal flight
        std::vector<Figure> next; // to fly after this one
        // Where a figure made of pieces is: the piece, and the direction and the head of the pilot where the piece began.
        std::vector<Piece> pieces;
        std::size_t piece = 0;
        Vec3 dir, up;
        double pause = 0;      // s left of a stop in a roll
    };
    // A contest of flying: who gets behind whom.
    struct Duel {
        std::vector<std::string> rivals;
        bool attack = true, defend = true;
        double distance = 300; // m, how far behind the other one to stay
        std::string target, threat;
        double onTail = 0;     // s spent behind the target
        double tired = 0;      // 0 fresh .. 1 cannot pull hard any more
        double defending = 0;  // s since the threat came up
        double chosen = 0;     // s since the target was chosen
        std::optional<GeoPoint> arena; // where it began, so that it does not drift away
        bool leaving = false;  // flying on after a low pass, to have room for turning back
        std::string only;      // the one to go after, if it was decided
        // A chosen way to do it, and where it is.
        std::optional<Tactic> tactic;
        bool byItself = false; // the pilot chose it
        int stage = 0;
        double stageTime = 0;
        double side = 0, angle = 0;
        Vec3 axis;
        Formation place;       // beside the one to identify
        double heading = 0;
    };
    // Circling over somebody who is too slow to fly with.
    struct Overhead {
        std::string target;
        bool on = false;
        double doubt = 0;      // s since the target seems to have got faster or slower
        int rank = 0;          // how many others circle below this one
        double targetAltitude = 0;
    };
    struct Holding {
        enum class Stage { toFix, entry, turnOut, outbound, turnIn, inbound };
        GeoPoint fix;
        double inbound = 0, leg = 0;
        bool right = true;
        Stage stage = Stage::toFix;
        double entryCourse = 0; // of the first leg away, which depends on where the aircraft comes from
        bool parallel = false;  // that leg is on the wrong side, so the turn back goes the other way
        int laps = 0;
    };
    struct Team {
        TeamOrder order;
        int stage = 0;
        double stageTime = 0;
        bool fighting = false;
        Duel duel;
        Formation place;       // next to another member
        Holding track;
        Vec3 axis;             // where the team was looking when it began
        double altitude = 0, side = 0, calm = 0;
        std::string told;      // what was said last
        bool reserve = false;
    };
    struct Climb { double heading = 0, altitude = 0; double slow = 0; };
    struct Appointment { GeoPoint point; double left = 0; double turned = 0, lastTrack = 0; };
    struct Line {
        GeoPoint origin;
        std::vector<Vec3> points; // close together, NED from the origin
        double apart = 0; // m higher on the way to its beginning
        std::size_t next = 0;
        int approach = 0;         // 0 on the way to where it can line up, 1 lined up with its beginning, 2 on it
        double side = 0;          // 1 when it lines up in a turn to the right, -1 to the left
        std::size_t smokeFrom = 0, smokeTo = 0; // points between which to make smoke
        double worst = 0;         // m, farthest from the line so far
    };
    struct Test {
        Exercise kind = Exercise::glide;
        int stage = 0;
        double stageTime = 0, heading = 0, altitude = 0, speed = 0, fuel = 0;
        double best = 0;  // the figure to report at the end
        double lever = 0; // where the throttle is held
        int count = 0;
        std::optional<GeoPoint> from;
    };
    struct Hand { double roll = 0, pull = 0, rudder = 0, throttle = 0.5; bool brakes = false; double silence = 0; };
    using Task = std::variant<Cruise, Route, Orbit, Formation, HardTurn, Aerobatics, Duel, Holding, Climb, Appointment, Line, Test, Hand, Team>;

    struct Sideways { double acceleration = 0; double bank = 0; }; // m/s^2 to the right, and the most bank to use

    Demand cruise(const State& s, const Autopilot& ap, Sideways turn, double dt);
    Sideways towards(const State& s, double course, double current, Side side, double bank) const;
    Sideways flyRoute(const State& s, Route& route);
    Sideways flyOrbit(const State& s, const Orbit& orbit) const;
    // Follow the line through `on` along `along`, joining it gently.
    Sideways followLine(const State& s, const GeoPoint& on, double along, double brisk = 0) const;
    Sideways flyHolding(const State& s, Holding& h);
    Demand flyClimb(const State& s, Climb& c, const Autopilot& ap, double dt);
    Sideways flyAppointment(const State& s, Appointment& a, double dt);
    Demand flyLine(const State& s, Line& line, const Autopilot& ap, double dt);
    Demand flyTest(const State& s, Test& t, const Autopilot& ap, double dt);
    Demand flyByHand(const State& s, const Hand& h) const;
    // Hold a true airspeed with the nose, whatever the engine does, between these climb angles.
    Demand onSpeed(const State& s, const Autopilot& ap, double airspeed, double shallowest, double steepest, Sideways turn, double dt);
    std::optional<Demand> flyFormation(const State& s, Formation& f, const std::vector<Traffic>& traffic, const std::string& ownId,
                                       const Autopilot& ap, double dt);
    Vec3 changePlaces(Formation& f, const std::vector<Traffic>& traffic, const std::string& ownId, double dt) const;
    // A push away from whoever in the own formation or team is about to come too near.
    Vec3 apart(const State& s, const std::vector<Traffic>& traffic, const std::string& ownId) const;
    // Whether to circle over this one instead of flying with it.
    bool tooSlow(const State& s, const Traffic& t) const;
    bool staysOverhead(const State& s, const Traffic& t, double above, double dt);
    Demand circleOver(const State& s, const Traffic& t, const std::vector<Traffic>& traffic, const std::string& ownId,
                      const Autopilot& ap, double dt);
    Demand flyHardTurn(const State& s, const HardTurn& turn, const Autopilot& ap, double dt);
    Demand flyAerobatics(const State& s, Aerobatics& a, const Autopilot& ap, double dt);
    static bool canBeFollowed(Figure figure); // by a formation
    static bool isScripted(Figure figure);
    static bool endsAtEntry(Figure figure);
    static bool entersSlowly(Figure figure);
    double entrySpeed(Figure figure) const;
    double entryLoad(Figure figure) const;
    std::vector<Piece> script(Figure figure, double sign) const;
    // From whatever this is back to straight and level.
    void rescue();
    static bool isOdd(const State& s); // on its back, or steeply up or down
    void beginScript(const State& s, Aerobatics& a) const;
    std::optional<Demand> flyScript(const State& s, Aerobatics& a, const Autopilot& ap, double dt); // nothing once it is over
    // Follow the acceleration `wanted` across the path, with the head of the pilot towards `up`: also inverted or on the side.
    Demand hold(const State& s, const Vec3& wanted, const Vec3& up, bool strictly) const;
    Demand flyDuel(const State& s, Duel& duel, const std::vector<Traffic>& traffic, const std::string& ownId,
                   const Autopilot& ap, double dt);
    Demand steer(const State& s, Vec3 aim, double speed, double effort, double height, double middle, double& tired,
                 const std::vector<Traffic>& traffic, const std::string& ownId, const Autopilot& ap, double dt);
    static void begin(Duel& duel, Tactic tactic, bool byItself);
    std::optional<Demand> flyTactic(const State& s, Duel& duel, const std::vector<Traffic>& traffic, const std::string& ownId,
                                    const Autopilot& ap, double dt); // nothing once it is over
    Demand flyTeam(const State& s, Team& team, const std::vector<Traffic>& traffic, const std::string& ownId, const Autopilot& ap, double dt);
    Demand flyDisplay(const State& s, Team& team, const std::vector<const Traffic*>& members, int index, const std::vector<Traffic>& traffic,
                      const std::string& ownId, const Autopilot& ap, double dt);
    void answer(const std::vector<Traffic>& traffic, const std::string& ownId);
    // The most load worth pulling: beyond it the speed goes and the turn gets slower instead of tighter.
    double usableLoad(const State& s, const Autopilot& ap) const;
    Demand pullUp(const State& s) const;
    // The height that it takes to come out of the present descent: roll upright, then pull.
    double recoveryLoss(const State& s) const;
    bool tooLow(const State& s) const;
    void lookOut(const State& s, const std::vector<Traffic>& traffic, const std::string& ownId, double dt);

    // The ground to stay clear of here: what is below, and what comes too soon to climb over at leisure. Above sea level, m.
    double groundNear(const State& s) const;
    double groundAt(const GeoPoint& point) const;
    // Climbs in time for high ground, and in a circle where the way is too short for that. Returns the lowest altitude to fly at.
    double clearMountains(const State& s, Sideways& turn, double dt);

    double tasFor(const State& s, double calibrated) const;
    double limitedSpeed(const State& s, double calibrated) const;
    double turnRadius(double trueSpeed, double bank) const;
    void become(Task task);
    // Why nothing special can be flown now, or nothing if it can. `engineOnly`: only a glider or a rope is in the way.
    std::string unfit(bool engineOnly = false) const;
    void breakOff();
    void say(std::string text) { news_.push_back(std::move(text)); }

    Model model_;
    Model able_; // what it can still do to get out of a dive, when model_ has the lower limits of a broken aircraft
    Task task_ = Cruise{};
    Overhead overhead_;
    double altitude_ = 0;
    double speed_ = 0;
    double routeAltitude_ = 0;
    double age_ = 0; // s, counted until the pilot has settled in
    double floor_ = 150;
    double climb_ = 0;          // m/s^2, the vertical acceleration asked for last
    double speedChange_ = 0;    // m/s^2 along the path, smoothed
    bool climbLimited_ = false; // climbing as steeply as the engine allows
    State last_;
    std::string phase_;
    std::string avoiding_;
    double avoidAltitude_ = 0;
    double avoidClear_ = 0;
    bool pullingUp_ = false;
    Relief relief_;
    const Terrain* terrain_ = nullptr;
    // Going up in a circle in front of mountains: to which side, or 0 if it does not, and the highest ground that was ahead.
    double around_ = 0, barrier_ = -1e9;
    double sinceBarrier_ = 0;   // s since it was last ahead
    double circled_ = 0;        // s spent in that circle
    bool climbingOver_ = false;
    bool lowFuel_ = false;
    double bubble_ = 220;       // m that a duel keeps between aircraft, for the next step only
    bool smoke_ = false;
    double mostSpeed_ = 1e9;    // calibrated, m/s, with what is broken
    std::string trouble_;       // what is broken, or empty
    double pushed_ = 0;         // m/s^2 to the left, by something broken
    bool powerless_ = false;    // no engine runs any more
    double towSpeed_ = 0;       // the most while towing, 0 if not
    bool landing_ = false;      // a glider close to the ground
    bool followed_ = false;     // somebody flies formation on this one
    double width_ = 0;          // m to the farthest of them
    Vec3 push_;                 // m/s^2, away from company that comes too near
    double rocking_ = 0;        // s left of rocking the wings
    std::string answered_;      // who asked to be followed last
    std::vector<std::string> news_;
};

} // namespace flight
