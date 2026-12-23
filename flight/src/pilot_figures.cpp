// Aerobatic figures that are put together from pieces: turns of the flight path, lines, rolls, and what lies past the stall.
#include "pilot_tools.h"

#include <algorithm>
#include <utility>

namespace flight {

const char* toString(Figure figure)
{
    switch (figure) {
    case Figure::loop: return "loop";
    case Figure::immelmann: return "Immelmann turn";
    case Figure::splitS: return "split S";
    case Figure::barrelRoll: return "barrel roll";
    case Figure::aileronRoll: return "aileron roll";
    case Figure::halfCubanEight: return "half Cuban eight";
    case Figure::wingover: return "wingover";
    case Figure::cubanEight: return "Cuban eight";
    case Figure::reverseHalfCubanEight: return "reverse half Cuban eight";
    case Figure::lazyEight: return "lazy eight";
    case Figure::chandelle: return "chandelle";
    case Figure::slowRoll: return "slow roll";
    case Figure::fourPointRoll: return "four-point roll";
    case Figure::eightPointRoll: return "eight-point roll";
    case Figure::knifeEdge: return "knife edge";
    case Figure::invertedFlight: return "inverted flight";
    case Figure::verticalRoll: return "vertical roll";
    case Figure::hammerhead: return "hammerhead";
    case Figure::humptyBump: return "humpty bump";
    case Figure::squareLoop: return "square loop";
    case Figure::cloverLeaf: return "clover leaf";
    case Figure::outsideLoop: return "outside loop";
    case Figure::bunt: return "bunt";
    case Figure::snapRoll: return "snap roll";
    case Figure::spin: return "spin";
    case Figure::tailslide: return "tailslide";
    case Figure::fallingLeaf: return "falling leaf";
    case Figure::cobra: return "cobra";
    }
    return "";
}

namespace {

// Height below and above the entry that a figure needs, and where it ends, in radii of its pull.
struct Height {
    double below, end;
};

Height heightOf(Figure figure)
{
    switch (figure) {
    case Figure::splitS: return {2.2, -2};
    case Figure::immelmann: return {0, 2};
    case Figure::loop:
    case Figure::halfCubanEight: return {0, 0};
    case Figure::cubanEight:
    case Figure::squareLoop:
    case Figure::cloverLeaf: return {0.5, 0};
    case Figure::reverseHalfCubanEight: return {1.8, -1.2};
    case Figure::chandelle: return {0, 0.5};
    case Figure::verticalRoll: return {0, 2};
    case Figure::tailslide: return {1.5, 0};
    case Figure::hammerhead:
    case Figure::humptyBump: return {0.6, 0};
    default: return {0.3, 0};
    }
}

bool pushes(Figure f) { return f == Figure::outsideLoop || f == Figure::bunt; }
bool gentle(Figure f) { return f == Figure::lazyEight || f == Figure::chandelle; }

} // namespace

bool Pilot::isScripted(Figure figure) { return figure > Figure::wingover; }

bool Pilot::endsAtEntry(Figure f)
{
    switch (f) {
    case Figure::immelmann:
    case Figure::splitS:
    case Figure::halfCubanEight:
    case Figure::reverseHalfCubanEight:
    case Figure::chandelle:
    case Figure::verticalRoll:
    case Figure::bunt:
    case Figure::spin:
    case Figure::snapRoll:
    case Figure::tailslide:
    case Figure::fallingLeaf: return false;
    default: return true;
    }
}

bool Pilot::entersSlowly(Figure f)
{
    return f == Figure::splitS || f == Figure::aileronRoll || pushes(f) || f == Figure::snapRoll || f == Figure::spin ||
           f == Figure::fallingLeaf;
}

double Pilot::entrySpeed(Figure f) const
{
    if (!model_.aerobatic) return std::min(1.1 * model_.cruiseSpeed, 0.85 * model_.maxSpeed);
    if (f == Figure::spin || f == Figure::fallingLeaf) return 1.15 * model_.minSpeed;
    if (f == Figure::snapRoll) return 1.35 * model_.minSpeed;
    if (pushes(f)) return std::max(1.2 * model_.minSpeed, 0.5 * model_.aerobaticSpeed);
    if (entersSlowly(f)) return std::max(1.35 * model_.minSpeed, 0.7 * model_.aerobaticSpeed);
    if (f == Figure::lazyEight) return 0.85 * model_.aerobaticSpeed;
    return model_.aerobaticSpeed;
}

double Pilot::entryLoad(Figure f) const
{
    if (!model_.aerobatic) return 1.8;
    if (pushes(f)) return 1 - model_.minLoad; // the difference to one g counts, the other way round
    return f == Figure::squareLoop ? std::min(1.25 * model_.aerobaticLoad, 0.8 * model_.maxLoad) : model_.aerobaticLoad;
}

Reply Pilot::flyFigures(const std::vector<Figure>& figures, bool toTheRight)
{
    if (model_.glider || towSpeed_ > 0) return {false, "not with a glider, nor with one on the rope"};
    if (figures.empty()) return {false, "which figure?"};
    if (figures.size() > 12) return {false, "no more than 12 figures at a time"};
    if (last_.fuel < 0.05 * last_.fuelCapacity) return {false, "not enough fuel for aerobatics"};
    double end = 0; // height gained or lost so far
    for (const Figure figure : figures) {
        const char* name = toString(figure);
        if (!model_.aerobatic && !gentle(figure)) return {false, "this aircraft is not built for aerobatics"};
        if (figure == Figure::cobra) return {false, "a cobra needs an engine whose thrust can be turned, which this aircraft does not have"};
        if (pushes(figure) && model_.minLoad > -2.5)
            return {false, text("%s would need -2.5 g, this aircraft takes %.1f g", name, model_.minLoad)};
        if ((figure == Figure::spin && !model_.spins) || (figure == Figure::snapRoll && !model_.snaps) ||
            (figure == Figure::fallingLeaf && !model_.leaves) || (figure == Figure::tailslide && !model_.slides) ||
            (figure == Figure::hammerhead && !model_.pivots) || (figure == Figure::bunt && !model_.bunts))
            return {false, text("this aircraft does not come out of a %s well, so better not", name)};
        // Height that the figure loses, from the radius of the pull.
        const double v = tasFor(last_, entrySpeed(figure));
        const double radius = v * v / (kGravity * std::max(0.6, entryLoad(figure) - 1));
        const Height height = heightOf(figure);
        double below = height.below * radius, change = height.end * radius;
        if (pushes(figure)) below = 7 * radius, change = -(figure == Figure::bunt ? 7 : 2.5) * radius;
        if (figure == Figure::spin) below = 4500, change = -4300;
        if (figure == Figure::fallingLeaf) below = 3200, change = -3000;
        if (figure == Figure::snapRoll) below = 2600, change = -2500;
        // Thin air: the wings cannot carry the load that a figure needs.
        const double entry = entrySpeed(figure) / last_.calibrated;
        const double carried = model_.liftSlope * last_.qbar * entry * entry / model_.tuneQbar * model_.maxAlpha;
        const bool pulls = !entersSlowly(figure) || figure == Figure::splitS;
        if (pulls && carried < (figure == Figure::splitS ? 0.35 : 0.7) * entryLoad(figure))
            return {false, text("the air is too thin up here for a %s, go lower first", name)};
        const double needed = floor_ + kAerobaticMargin + below - end;
        if (last_.heightAboveGround < needed)
            return {false, text("a %s needs %.0f ft above the ground, this aircraft has %.0f ft", name, feet(needed), feet(last_.heightAboveGround))};
        end += std::min(0.0, change); // height gained is not counted on
    }
    Aerobatics a;
    a.figure = figures.front();
    a.next.assign(figures.begin() + 1, figures.end());
    a.sign = toTheRight ? 1 : -1;
    a.entryAltitude = last_.position.alt;
    become(a);
    if (figures.size() > 1) return {true, text("flying %d figures, first a %s", int(figures.size()), toString(a.figure))};
    const char first = toString(a.figure)[0];
    return {true, text("flying %s %s", first == 'I' || first == 'a' || first == 'e' || first == 'i' || first == 'o' ? "an" : "a", toString(a.figure))};
}

std::vector<Pilot::Piece> Pilot::script(Figure figure, double sign) const
{
    using Kind = Piece::Kind;
    using Until = Piece::Until;
    const auto turn = [](double degrees) { Piece p; p.kind = Kind::turn; p.angle = degrees * kDeg; return p; };
    const auto line = [](double seconds, Until until = Until::time, double speed = 0) {
        Piece p;
        p.seconds = seconds, p.until = until, p.speed = speed;
        return p;
    };
    const auto roll = [&](double degrees, double rate, int stops = 1) {
        Piece p;
        p.kind = Kind::roll, p.angle = sign * degrees * kDeg, p.rate = rate, p.stops = stops;
        return p;
    };
    const auto sweep = [&](double degrees, double climb, double bank, double slowest = 0) {
        Piece p;
        p.kind = Kind::sweep, p.angle = sign * degrees * kDeg, p.climb = climb * kDeg, p.bank = bank * kDeg, p.slowest = slowest;
        return p;
    };
    const auto special = [](Kind kind) { Piece p; p.kind = kind; return p; };
    const double brisk = 0.6 * model_.rollRate;
    const double slow = std::min(0.4 * model_.rollRate, 45 * kDeg);
    const double climb = 6; // degrees, so that a roll along a line begins on the way up and ends on the way down

    switch (figure) {
    case Figure::cubanEight: {
        std::vector<Piece> half{turn(225), line(0.5), roll(180, brisk), line(30, Until::low), turn(45)}, both = half;
        both.insert(both.end(), half.begin(), half.end());
        return both;
    }
    case Figure::reverseHalfCubanEight: return {turn(45), line(0.8), roll(180, brisk), line(0.8), turn(225)};
    case Figure::lazyEight: {
        const double steep = model_.aerobatic ? 28 : 12, bank = model_.aerobatic ? 50 : 27;
        return {sweep(180, steep, bank), sweep(-180, steep, bank)};
    }
    case Figure::chandelle: return {sweep(180, 0, model_.aerobatic ? 58 : 28, 1.25 * model_.minSpeed)};
    case Figure::slowRoll: return {turn(climb), roll(360, slow)};
    case Figure::fourPointRoll: return {turn(climb), roll(360, brisk, 4)};
    case Figure::eightPointRoll: return {turn(1.3 * climb), roll(360, brisk, 8)};
    case Figure::knifeEdge: return {turn(climb), roll(90, brisk), line(5), roll(-90, brisk)};
    case Figure::invertedFlight: return {turn(climb), roll(180, brisk), turn(climb), line(10), roll(180, brisk)};
    case Figure::verticalRoll: return {turn(90), roll(360, 0.8 * model_.rollRate), turn(90), roll(180, brisk)};
    case Figure::hammerhead:
        return {turn(90), line(40, Until::slow, 0.7 * model_.minSpeed), special(Kind::pivot), line(40, Until::low), turn(90)};
    case Figure::humptyBump:
        return {turn(90), line(40, Until::slow, 1.1 * model_.minSpeed), turn(180), line(40, Until::low), turn(90)};
    case Figure::squareLoop: return {turn(90), line(1.2), turn(90), line(2), turn(90), line(30, Until::low), turn(90)};
    case Figure::cloverLeaf: {
        std::vector<Piece> all;
        for (int i = 0; i < 4; ++i)
            for (const Piece& p : {turn(90), roll(90, brisk), turn(180), line(30, Until::low), turn(90)}) all.push_back(p);
        return all;
    }
    case Figure::outsideLoop: return {turn(-360)};
    case Figure::bunt: return {turn(-180), roll(180, brisk)};
    case Figure::snapRoll: return {special(Kind::snap), special(Kind::recover)};
    case Figure::spin: return {special(Kind::stall), special(Kind::recover)};
    case Figure::fallingLeaf: return {special(Kind::leaf), special(Kind::recover)};
    case Figure::tailslide: return {turn(88), line(40, Until::slow, 0.35 * model_.minSpeed), special(Kind::slide), special(Kind::recover)};
    default: return {};
    }
}

void Pilot::beginScript(const State& s, Aerobatics& a) const
{
    a.pieces = script(a.figure, a.sign);
    a.piece = 0;
    a.dir = a.ahead;
    a.up = kUp;
    a.lastPath = pathOf(s);
}

bool Pilot::canBeFollowed(Figure figure)
{
    switch (figure) {
    case Figure::loop:
    case Figure::barrelRoll:
    case Figure::wingover:
    case Figure::lazyEight:
    case Figure::chandelle: return true;
    default: return false;
    }
}

void Pilot::rescue()
{
    Aerobatics a;
    a.rescue = true;
    a.figure = Figure::spin; // which is what this ends like
    a.stage = 1;
    a.entrySpeed = model_.cruiseSpeed, a.entryRate = 0.1;
    a.entryAltitude = last_.position.alt;
    Piece p;
    p.kind = Piece::Kind::recover;
    a.pieces = {p};
    become(a);
}

Demand Pilot::hold(const State& s, const Vec3& wanted, const Vec3& up, bool strictly) const
{
    const Vec3 path = pathOf(s);
    const Vec3 lift = weightless(path) + across(wanted, path);
    const Vec3 body = normalized(across(-s.down, path), upOf(path));
    Vec3 head = normalized(across(up, path), body);
    if (!strictly && norm(lift) > 0.5 * kGravity) {
        // Lean over a bit, to correct sideways; pushing when the lift is needed away from the head.
        const Vec3 along = normalized(lift) * (dot(lift, head) >= 0 ? 1.0 : -1.0);
        if (dot(along, head) > 0.5) head = along;
    }
    const double error = std::atan2(dot(cross(body, head), path), dot(body, head));
    const double limit = 0.8 * model_.rollRate;
    Demand d;
    d.holdVertical = false;
    d.rollByRate = true;
    d.rollRate = std::copysign(std::min({limit, 2.5 * std::abs(error), std::sqrt(model_.rollAccel * std::abs(error))}), error);
    d.load = clamp(dot(lift, body) / kGravity, 0.9 * model_.minLoad, 0.95 * model_.maxLoad);
    // What the wings cannot do sideways the body does, a little.
    if (strictly) d.slip = -clamp(dot(lift, cross(path, body)) / kGravity, -1, 1) * 4 * kDeg;
    // A hard push is let go of slowly.
    d.loadOnset = s.load < -1 ? 1.5 : 0.5 * model_.maxLoad;
    return d;
}

std::optional<Demand> Pilot::flyScript(const State& s, Aerobatics& a, const Autopilot& ap, double dt)
{
    using Kind = Piece::Kind;
    const Vec3 path = pathOf(s);
    const double v = s.airspeed;
    const auto next = [&](const Vec3& dir, const Vec3& up) {
        ++a.piece;
        a.dir = dir, a.up = up;
        a.stageTime = a.turned = a.lastRoll = a.pause = 0;
        a.lastPath = path;
    };
    if (a.piece >= a.pieces.size()) return {};
    const Piece& p = a.pieces[a.piece];
    const auto give = [&](const std::string& why) -> std::optional<Demand> {
        say(text("%s abandoned, %s", toString(a.figure), why.c_str()));
        a.next.clear();
        a.pieces = {[] { Piece r; r.kind = Kind::recover; return r; }()};
        a.piece = 0;
        a.stageTime = 0;
        return hold(s, {}, kUp, false);
    };
    const bool stalls = p.kind == Kind::pivot || p.kind == Kind::stall || p.kind == Kind::slide || p.kind == Kind::leaf ||
                        p.kind == Kind::snap || p.kind == Kind::recover || p.until == Piece::Until::slow;
    if (!stalls && path.z < 0 && s.calibrated < 0.4 * model_.minSpeed) return give("too slow");
    if (a.stageTime > 120) return give("it took too long");

    // Full power going up; coming down gravity does the work.
    const auto power = [&](Demand d) {
        const bool down = path.z > 0.1;
        d.afterburner = model_.afterburner && !down;
        d.airspeed = down ? a.entrySpeed : 2 * a.entrySpeed;
        if (pushes(a.figure) && path.z > -0.05) d.airspeed = 0.6 * a.entrySpeed;
        if (p.kind == Kind::roll || (p.kind == Kind::line && std::abs(a.dir.z) < 0.3)) d.airspeed = std::min(d.airspeed, a.entrySpeed); // it does not climb
        return d;
    };
    const Vec3 right = cross(a.dir, a.up);
    // Quicker when it gets slow, so that the top is round and not a stall.
    const double rate = std::max(0.02, a.entryRate) * std::sqrt(clamp(a.entrySpeed / v, 0.7, 2.0));

    switch (p.kind) {
    case Kind::turn: {
        a.turned += dot(cross(right, a.lastPath), path);
        a.lastPath = path;
        const double sign = p.angle < 0 ? -1 : 1;
        phase_ = sign < 0 ? "pushing" : path.z < 0 ? "pulling up" : "coming down";
        if (sign * a.turned > sign * p.angle - 0.12 * rate - 0.02) {
            next(rotated(a.dir, right, p.angle), rotated(a.up, right, p.angle));
            break;
        }
        // On the way down there is speed to spare.
        double now = rate;
        if (path.z > 0.1) now = std::max(now, std::min((model_.aerobatic ? model_.aerobaticLoad : 1.8) * kGravity / v, 0.8 * ap.availableLoad(s) * kGravity / v) - 0.5 * kGravity / v);
        const Vec3 up = rotated(a.up, right, a.turned);
        // Pushing, gravity helps at the top and works against it at the bottom.
        if (sign < 0) now = -std::max(0.05, (-0.9 * model_.minLoad + dot(kUp, up)) * kGravity / v);
        return power(hold(s, cross(right, path) * (v * now) - right * (0.8 * v * dot(path, right)), up, false));
    }
    case Kind::line: {
        phase_ = a.dir.z < -0.9 ? "straight up" : a.dir.z > 0.9 ? "straight down" : a.up.z > 0.5 ? "on its back" : "on a line";
        bool over = a.stageTime > p.seconds;
        if (p.until == Piece::Until::slow) over = over || s.calibrated < p.speed || path.z > 0;
        if (p.until == Piece::Until::low) {
            // Start the pull-out so that it ends at the entry altitude.
            const double radius = v / std::max(0.05, a.entryRate);
            over = over || s.position.alt - a.entryAltitude < 1.1 * radius * (1 - std::cos(climbAngle(path))) + 0.4 * s.velocity.z;
        }
        if (over) {
            next(a.dir, a.up);
            break;
        }
        const bool aside = std::abs(right.z) > 0.7;
        return power(hold(s, (a.dir - path) * (1.0 * v), a.up, aside || std::abs(a.dir.z) > 0.9));
    }
    case Kind::roll: {
        const double sign = p.angle < 0 ? -1 : 1, whole = std::abs(p.angle), part = whole / p.stops;
        phase_ = "rolling";
        const Vec3 body = normalized(across(-s.down, a.dir), a.up);
        const Vec3 head = rotated(a.up, a.dir, sign * a.turned);
        const double behind = sign * std::atan2(dot(cross(body, head), a.dir), dot(body, head));
        const double left = part * std::floor(a.turned / part + 1 + 1e-6) - a.turned;
        if (a.pause > 0) {
            a.pause -= dt;
            phase_ = "holding the roll";
        } else if (a.turned >= whole - 1e-6) {
            if (behind < 0.12) {
                next(a.dir, rotated(a.up, a.dir, p.angle));
                break;
            }
        } else if (behind < 0.6) {
            a.lastRoll = std::min({p.rate, a.lastRoll + model_.rollAccel * dt, std::sqrt(1.2 * model_.rollAccel * left) + 0.05});
            const double step = std::min(left, a.lastRoll * dt);
            a.turned += step;
            if (left - step < 1e-6 && p.stops > 1) a.pause = 0.7, a.lastRoll = 0;
        }
        const bool vertical = std::abs(a.dir.z) > 0.7;
        Demand d = hold(s, (a.dir - path) * (vertical ? 0.4 * v : 0.8 * v), head, true);
        if (a.pause <= 0) d.rollRate = clamp(d.rollRate + sign * a.lastRoll * (a.turned < whole ? 1 : 0), -0.9 * model_.rollRate, 0.9 * model_.rollRate);
        return power(d);
    }
    case Kind::sweep: {
        // A half turn on a smooth curve: up and down again, or climbing until the speed is nearly gone.
        const double sign = p.angle < 0 ? -1 : 1;
        const double slowest = p.slowest * v / s.calibrated;
        const double mean = p.slowest > 0 ? 0.5 * (a.entrySpeed + slowest) : 0.9 * a.entrySpeed;
        const double duration = 1.2 * std::abs(p.angle) * mean / (kGravity * std::tan(p.bank));
        const double x = clamp(a.stageTime / duration, 0, 1);
        phase_ = p.slowest > 0 ? "climbing round" : x < 0.5 ? "up and over" : "coming down";
        const auto along = [&](double at) {
            const double y = clamp(at, 0, 1);
            const Vec3 level = rotated(a.dir, kUp, -sign * std::abs(p.angle) * y * y * (3 - 2 * y));
            const double climb = p.climb * std::sin(2 * kPi * y);
            return level * std::cos(climb) + kUp * std::sin(climb);
        };
        Vec3 aim = along(x), soon = along(x + 0.1 / duration);
        if (p.slowest > 0) {
            const double wanted = a.entrySpeed + (slowest - a.entrySpeed) * x;
            const double slope = (s.thrustAccel - (slowest - a.entrySpeed) / duration + 0.15 * (v - wanted)) / kGravity;
            const double ease = std::min({1.0, 6 * x, 6 * (1 - x)});
            a.lastRoll += (std::asin(clamp(slope, 0, 0.42)) * ease - a.lastRoll) * std::min(1.0, dt / 1.5);
            aim = flat(aim) * std::cos(a.lastRoll) + kUp * std::sin(a.lastRoll);
            soon = flat(soon) * std::cos(a.lastRoll) + kUp * std::sin(a.lastRoll);
        }
        if (x >= 1) {
            next(normalized(flat(aim)), kUp);
            break;
        }
        Demand d;
        d.holdVertical = false;
        d.maxRollRate = (model_.aerobatic ? 0.6 : 0.45) * model_.rollRate;
        d.loadOnset = 0.3 * model_.maxLoad;
        d.afterburner = false;
        d.airspeed = p.slowest > 0 ? a.entrySpeed + (slowest - a.entrySpeed) * x + 10 : a.entrySpeed;
        d.lift = weightless(path) + across((soon - aim) * (v / 0.1) + (aim - path) * (0.7 * v), path);
        return d;
    }
    case Kind::pivot: {
        // Round the rudder at the top, wings in the plane of the turn.
        phase_ = "turning round the rudder";
        if ((s.forward.z > 0.85 && path.z > 0.8) || a.stageTime > 14) {
            next({0, 0, 1}, a.up);
            break;
        }
        Controls c;
        const bool swinging = s.forward.z < 0.4;
        c.rudder = swinging ? a.sign : clamp(-2 * s.rates.z - 3 * s.beta, -1, 1);
        // The faster wing wants to go over the top, and the nose must not come towards the pilot.
        c.aileron = clamp(-1.5 * s.rates.x, -1, 1);
        c.elevator = clamp(-1.2 * s.rates.y - 1.0 * s.alpha, -0.6, 0.6);
        Demand d;
        d.hands = c;
        d.throttle = model_.dryThrottle * (s.forward.z < 0 ? 0.8 : 0.1);
        return d;
    }
    case Kind::slide: {
        // Hands and feet still, until the nose has fallen through.
        phase_ = "sliding back";
        const double along = dot(s.airVelocity, s.forward);
        a.lastRoll = std::min(a.lastRoll, along);
        if ((s.forward.z > 0.7 && along > 0.5 * model_.minSpeed) || a.stageTime > 25) {
            next({0, 0, 1}, a.up);
            break;
        }
        Demand d;
        Controls c;
        c.elevator = along < 0 ? 0.0 : clamp(-0.5 * s.rates.y, -0.3, 0.3);
        d.hands = c;
        d.throttle = 0;
        return d;
    }
    case Kind::stall: {
        // Into the spin with the stick back and full rudder, three turns, and out again.
        Demand d;
        Controls c;
        d.throttle = 0;
        c.elevator = std::min(1.0, 0.35 * a.stageTime);
        const bool deep = s.alpha > 0.95 * model_.maxAlpha || a.stageTime > 7 || a.pause > 0;
        if (deep) a.pause = 1;
        c.rudder = deep ? a.sign : 0;
        if (deep) a.turned += a.sign * dot(s.forward * s.rates.x + s.right * s.rates.y + s.down * s.rates.z, {0, 0, 1}) * dt;
        phase_ = deep ? text("spinning, turn %d", int(std::max(0.0, a.turned) / (2 * kPi)) + 1) : "slowing to the stall";
        d.hands = c;
        if (a.turned > 6 * kPi) {
            say("three turns, recovering");
            next(a.dir, a.up);
        } else if (a.stageTime > 45) {
            return give("it would not spin");
        }
        return d;
    }
    case Kind::leaf: {
        // Held in the stall, falling to one side and then to the other.
        phase_ = "falling like a leaf";
        Demand d;
        Controls c;
        d.throttle = 0.15 * model_.dryThrottle;
        c.elevator = std::min(1.0, 0.35 * a.stageTime);
        const bool deep = s.alpha > 0.9 * model_.maxAlpha;
        if (deep || a.pause > 0) a.pause += dt;
        // The rudder picks up the wing that falls, a little late, so that it falls to the other side next.
        const double beat = a.sign * std::sin(2 * kPi * a.pause / 5);
        c.rudder = a.pause > 0 ? clamp(0.8 * beat - 0.8 * s.roll - 0.6 * s.rates.x, -1, 1) : 0;
        d.hands = c;
        if (a.pause > 20) next(a.dir, a.up);
        return d;
    }
    case Kind::snap: {
        // Stick back and full rudder at once: one wing stalls and the aircraft goes round it.
        phase_ = "snapping round";
        Demand d;
        Controls c;
        d.throttle = 0.6 * model_.dryThrottle;
        a.turned += a.sign * s.rates.x * dt;
        const double left = 2 * kPi - a.turned;
        const bool stop = left < 0.35 * std::abs(s.rates.x);
        c.elevator = stop ? -0.3 : 1;
        c.rudder = stop ? -a.sign : a.sign;
        c.aileron = stop ? clamp(-0.5 * s.rates.x, -1, 1) : 0.6 * a.sign;
        d.hands = c;
        if (left < 0.2) next(a.dir, a.up);
        else if (a.stageTime > 15) return give("it would not snap");
        return d;
    }
    case Kind::recover: {
        const bool flying = s.calibrated > 0.95 * model_.minSpeed && std::abs(s.alpha) < 0.8 * model_.maxAlpha && std::abs(s.beta) < 0.25;
        if (a.pause > 0) a.pause = flying || s.calibrated > 0.9 * model_.minSpeed ? 1 : 0;
        else if (flying && norm(s.rates) < 1.2) a.pause = 1;
        Demand d;
        if (a.pause <= 0) {
            // Rudder against the turn, stick forward until the wings work again.
            phase_ = "recovering";
            const double turning = dot(s.forward * s.rates.x + s.right * s.rates.y + s.down * s.rates.z, {0, 0, 1});
            Controls c;
            c.rudder = std::abs(s.alpha) > 0.5 * model_.maxAlpha ? clamp(-2.5 * turning, -1, 1) : clamp(-1.0 * s.rates.z, -0.5, 0.5);
            c.elevator = s.alpha > 0.5 * model_.maxAlpha ? -0.8 : clamp(-1.5 * s.alpha - 0.5 * s.rates.y, -0.5, 0.5);
            c.aileron = std::abs(s.alpha) < model_.maxAlpha ? clamp(-0.6 * s.rates.x, -1, 1) : 0;
            d.hands = c;
            d.throttle = 0;
            return d;
        }
        phase_ = "pulling out";
        const double climb = climbAngle(path), up = dot(-s.down, upOf(path));
        const double most = kGravity * 0.85 * std::min(ap.availableLoad(s), model_.maxLoad);
        d.lift = upOf(path) * clamp(kGravity * std::cos(climb) + 1.2 * v * (0.03 - climb), 0.3 * kGravity, most);
        d.holdVertical = false;
        d.maxRollRate = 0.8 * model_.rollRate;
        d.loadOnset = 0.4 * model_.maxLoad;
        d.airspeed = tasFor(s, model_.cruiseSpeed);
        if (climb > -0.05 && up > 0.98) {
            ++a.piece;
            return {};
        }
        return d;
    }
    }
    // The last piece ended in this step: fly on with the next one.
    if (a.piece >= a.pieces.size()) return {};
    return power(hold(s, (a.dir - path) * v, a.up, false));
}

} // namespace flight
