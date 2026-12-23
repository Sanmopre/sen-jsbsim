// Everyday flying beyond routes and circles, and what test pilots do.
#include "pilot_tools.h"

#include <algorithm>
#include <utility>

namespace flight {

const char* toString(Exercise exercise)
{
    switch (exercise) {
    case Exercise::zoomClimb: return "zoom climb";
    case Exercise::emergencyDescent: return "emergency descent";
    case Exercise::slowFlight: return "slow flight";
    case Exercise::supersonicDash: return "supersonic dash";
    case Exercise::weightless: return "weightless parabola";
    case Exercise::lowPass: return "low pass";
    case Exercise::glide: return "glide";
    case Exercise::highAlphaPass: return "high angle of attack pass";
    }
    return "";
}

namespace {

constexpr int kParabolas = 3;

bool onMap(const GeoPoint& p) { return std::abs(p.lat) <= 89 && std::abs(p.lon) <= 180; }

} // namespace

// ---------------------------------------------------------------------------------------------------- commands

Reply Pilot::holdOver(const GeoPoint& fix, double inbound, double leg, bool turnRight)
{
    if (!onMap(fix)) return {false, "that is not a position on the map"};
    if (leg < 1000 || leg > 200000) return {false, "a leg can be between 1 and 200 km long"};
    Holding h;
    h.fix = fix;
    h.inbound = wrap2Pi(inbound);
    h.leg = leg;
    h.right = turnRight;
    become(h);
    return {true, text("holding with %s turns, %.0f km legs, inbound %03d", turnRight ? "right" : "left", leg / 1000, degrees(inbound))};
}

Reply Pilot::climbBest(double altitude)
{
    if (model_.glider || towSpeed_ > 0) return {false, "not with a glider, nor with one on the rope"};
    if (altitude < last_.position.alt + 300) return {false, "that is no climb worth the name from here"};
    const double before = altitude_;
    const Reply reply = setAltitude(altitude);
    if (!reply.accepted) return altitude_ = before, reply;
    become(Climb{wrap2Pi(course(last_.airVelocity)), altitude});
    return {true, text("climbing to %.0f ft at %.0f kt", feet(altitude), knots(model_.climbSpeed))};
}

Reply Pilot::arriveAt(const GeoPoint& point, double seconds)
{
    if (model_.glider || towSpeed_ > 0) return {false, "not with a glider, nor with one on the rope"};
    if (!onMap(point)) return {false, "that is not a position on the map"};
    const double away = distance(last_.position, point);
    const double most = tasFor(last_, 0.93 * model_.maxSpeed);
    // Turning towards it takes time too.
    const double turning = std::abs(wrapPi(bearing(last_.position, point) - course(last_.airVelocity))) * last_.airspeed /
                           (kGravity * std::tan(model_.bank)) * 0.6;
    const double soonest = away / most + turning;
    if (seconds < soonest) return {false, text("this aircraft needs at least %.0f s to get there", std::ceil(soonest))};
    if (seconds > 7200) return {false, "no more than two hours ahead"};
    become(Appointment{point, seconds});
    return {true, text("over the point in %.0f s", seconds)};
}

Reply Pilot::search(Search pattern, const GeoPoint& centre, double heading, double size, double spacing)
{
    if (!onMap(centre)) return {false, "that is not a position on the map"};
    if (size < 2000 || size > 300000) return {false, "an area to search can be between 2 and 300 km across"};
    if (spacing < 200 || spacing > size) return {false, "the lines have to be at least 200 m apart, and closer than the area is wide"};
    std::vector<Vec3> corners; // along the heading, to its right
    if (pattern == Search::ladder) {
        const int lines = int(size / spacing) + 1;
        for (int i = 0; i < lines; ++i) {
            const double y = -0.5 * spacing * (lines - 1) + spacing * i, x = i % 2 ? 0.5 * size : -0.5 * size;
            corners.push_back({x, y, 0});
            corners.push_back({-x, y, 0});
        }
    } else if (pattern == Search::expandingSquare) {
        // Legs of 1, 1, 2, 2, 3, 3... spacings, each a right turn after the last one.
        Vec3 at{}, along{1, 0, 0};
        corners.push_back(at);
        for (int leg = 2; (leg / 2) * spacing <= size; ++leg) {
            at = at + along * ((leg / 2) * spacing);
            corners.push_back(at);
            along = {-along.y, along.x, 0};
        }
    } else {
        // Three triangles that meet over the centre, each turned by 120 degrees.
        const double r = 0.5 * size;
        for (int i = 0; i < 3; ++i) {
            const double a = 2 * kPi / 3 * i;
            corners.push_back({});
            corners.push_back({r * std::cos(a), r * std::sin(a), 0});
            corners.push_back({r * std::cos(a + kPi / 3), r * std::sin(a + kPi / 3), 0});
        }
        corners.push_back({});
    }
    if (corners.size() > 200) return {false, "that would be more than 200 corners: take a smaller area or lines farther apart"};
    std::vector<Waypoint> route;
    for (const Vec3& c : corners) route.push_back({moved(centre, rotated(c, {0, 0, 1}, heading)), false, {}});
    double length = distance(last_.position, route.front().position);
    for (std::size_t i = 1; i < route.size(); ++i) length += distance(route[i - 1].position, route[i].position);
    const Reply reply = flyRoute(route, false);
    if (!reply.accepted) return reply;
    static constexpr const char* names[] = {"ladder", "expanding square", "sector"};
    return {true, text("%s search, %.0f km to fly", names[int(pattern)], length / 1000)};
}

Reply Pilot::flyLine(std::vector<GeoPoint> points)
{
    if (model_.glider || towSpeed_ > 0) return {false, "not with a glider, nor with one on the rope"};
    if (points.size() < 2) return {false, "a line needs at least two points"};
    if (points.size() > 500) return {false, "a line can have 500 points at most"};
    const double ground = last_.position.alt - last_.heightAboveGround;
    for (const GeoPoint& p : points) {
        if (!onMap(p)) return {false, "the line leaves the map"};
        if (p.alt < ground + floor_ || p.alt > model_.ceiling)
            return {false, text("the line has to stay between %.0f and %.0f ft", feet(ground + floor_), feet(model_.ceiling))};
    }
    Line line;
    line.origin = points.front();
    std::vector<Vec3> corners;
    for (const GeoPoint& p : points) {
        const Vec3 at = offsetNed(line.origin, p);
        if (corners.empty() || norm(at - corners.back()) > 1) corners.push_back(at);
    }
    if (corners.size() < 2) return {false, "all points of the line are in the same place"};
    // A smooth curve through all the points (Catmull-Rom), in steps of some 30 m.
    for (std::size_t i = 0; i + 1 < corners.size(); ++i) {
        const Vec3 &b = corners[i], &c = corners[i + 1];
        const Vec3 a = i > 0 ? corners[i - 1] : b * 2 - c, d = i + 2 < corners.size() ? corners[i + 2] : c * 2 - b;
        const int steps = std::max(1, int(norm(c - b) / 30));
        for (int k = 0; k < steps; ++k) {
            const double t = double(k) / steps;
            line.points.push_back((b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * (t * t) + (b * 3 - a - c * 3 + d) * (t * t * t)) * 0.5);
        }
        if (line.points.size() > 50000) return {false, "that line is too long"};
    }
    line.points.push_back(corners.back());
    become(std::move(line));
    return {true, text("following the line, %d points", int(points.size()))};
}

Reply Pilot::flyExercise(Exercise exercise)
{
    if (model_.glider || towSpeed_ > 0) return {false, "not with a glider, nor with one on the rope"};
    const double height = last_.heightAboveGround;
    const char* name = toString(exercise);
    if (last_.fuel < 0.05 * last_.fuelCapacity && exercise != Exercise::glide) return {false, "not enough fuel for that"};
    double needed = 2 * floor_;
    switch (exercise) {
    case Exercise::supersonicDash:
        if (model_.maxMach < 1.3) return {false, "this aircraft is not made to go faster than sound in level flight"};
        needed = 3000;
        break;
    case Exercise::highAlphaPass:
        if (model_.maxAlpha < 20 * kDeg) return {false, "this aircraft would stall long before"};
        needed = 600;
        break;
    case Exercise::slowFlight: needed = 900; break;
    case Exercise::weightless: needed = 1500; break;
    case Exercise::emergencyDescent: needed = 2000; break;
    case Exercise::glide: needed = 1000; break;
    default: break;
    }
    if (height < needed) return {false, text("%s: it needs %.0f ft above the ground, this aircraft has %.0f ft", name, feet(needed), feet(height))};
    if (exercise == Exercise::weightless) {
        const double entry = 0.8 * model_.maxSpeed / last_.calibrated;
        if (model_.liftSlope * last_.qbar * entry * entry / model_.tuneQbar * model_.maxAlpha < 2.2)
            return {false, "the air is too thin up here to pull out again, go lower first"};
    }
    Test t;
    t.kind = exercise;
    t.heading = wrap2Pi(course(last_.airVelocity));
    t.altitude = last_.position.alt;
    t.speed = speed_;
    t.fuel = last_.fuel;
    t.lever = 0.6 * model_.dryThrottle;
    become(t);
    return {true, text("flying %s %s", name[0] == 'e' ? "an" : "a", name)};
}

Reply Pilot::takeStick(double roll, double pull, double rudder, double throttle, bool brakes)
{
    Hand h;
    h.roll = clamp(roll, -1, 1), h.pull = clamp(pull, -1, 1), h.rudder = clamp(rudder, -1, 1), h.throttle = clamp(throttle, 0, 1), h.brakes = brakes;
    if (pullingUp_) return {false, "too low, I have it"};
    if (auto* now = std::get_if<Hand>(&task_)) *now = h;
    else become(h);
    return {true, "you have it"};
}

// ---------------------------------------------------------------------------------------------------- patterns

Pilot::Sideways Pilot::followLine(const State& s, const GeoPoint& on, double along, double brisk) const
{
    const double v = std::max(20.0, norm(flat(s.velocity)));
    const Vec3 off = offsetNed(on, s.position);
    const double aside = -off.x * std::sin(along) + off.y * std::cos(along);
    const double reach = brisk > 0 ? brisk * v : std::max(10 * v, 1.2 * turnRadius(v, model_.bank));
    return towards(s, along - std::atan2(aside, reach), course(s.velocity), Side::shortest, model_.bank);
}

Pilot::Sideways Pilot::flyHolding(const State& s, Holding& h)
{
    using Stage = Holding::Stage;
    const double v = std::max(20.0, norm(flat(s.velocity)));
    const double track = course(s.velocity);
    const double sign = h.right ? 1 : -1;
    const Side turnSide = h.right ? Side::right : Side::left, otherSide = h.right ? Side::left : Side::right;
    const double radius = 1.15 * turnRadius(tasFor(s, speed_), model_.bank);
    const Vec3 off = offsetNed(h.fix, s.position);
    const double before = -(off.x * std::cos(h.inbound) + off.y * std::sin(h.inbound)); // m left to the fix, along the inbound leg
    const double outbound = h.inbound + kPi;
    const GeoPoint beside = moved(h.fix, towardsCourse(h.inbound + sign * kPi / 2) * (2 * radius));

    switch (h.stage) {
    case Stage::toFix:
        phase_ = "on the way to the fix";
        if (norm(flat(off)) < 2 * v) {
            // The three ways to enter a holding pattern, by the direction that the aircraft comes from.
            const double from = sign * wrapPi(track - h.inbound) / kDeg;
            h.parallel = from > 70;
            h.entryCourse = h.parallel ? outbound : outbound - sign * 30 * kDeg;
            const bool direct = !h.parallel && from > -110;
            say(direct ? "direct entry" : h.parallel ? "parallel entry" : "teardrop entry");
            h.stage = direct ? Stage::turnOut : Stage::entry;
        }
        return towards(s, bearing(s.position, h.fix), track, Side::shortest, model_.bank);
    case Stage::entry:
        phase_ = "entering";
        if (before > h.leg) h.stage = Stage::turnIn;
        return towards(s, h.entryCourse, track, Side::shortest, model_.bank);
    case Stage::turnOut:
        phase_ = "turning outbound";
        if (std::abs(wrapPi(outbound - track)) < 0.35) h.stage = Stage::outbound;
        return towards(s, outbound, track, turnSide, model_.bank);
    case Stage::outbound:
        phase_ = "outbound";
        if (before > h.leg) h.stage = Stage::turnIn;
        return followLine(s, beside, outbound);
    case Stage::turnIn:
        phase_ = "turning inbound";
        if (std::abs(wrapPi(h.inbound - track)) < 0.35) h.stage = Stage::inbound, h.parallel = false;
        return towards(s, h.inbound, track, h.parallel ? otherSide : turnSide, model_.bank);
    case Stage::inbound:
        phase_ = "inbound";
        if (before < 0) {
            h.stage = Stage::turnOut;
            say(text("over the fix, lap %d", ++h.laps));
        }
        return followLine(s, h.fix, h.inbound);
    }
    return {};
}

Pilot::Sideways Pilot::flyAppointment(const State& s, Appointment& a, double dt)
{
    a.left -= dt;
    const double v = std::max(20.0, norm(flat(s.velocity)));
    const double away = distance(s.position, a.point);
    const double to = bearing(s.position, a.point);
    const double track = course(s.velocity);
    if (away < std::max(60.0, 0.5 * v) || (away < 3 * v && std::abs(wrapPi(to - track)) > kPi / 2)) {
        const int late = int(std::lround(away / v - a.left));
        say(late == 0 ? "over the point, on time" : text("over the point, %d s %s", std::abs(late), late > 0 ? "late" : "early"));
        speed_ = clamp(speed_, 1.1 * model_.minSpeed, model_.cruiseSpeed);
        become(Cruise{wrap2Pi(track), Side::shortest});
        return {};
    }
    // The ground speed that is needed, with the wind as it is now.
    const double needed = away / std::max(1.0, a.left);
    const double wind = v - s.airspeed;
    const double least = 1.12 * model_.minSpeed * std::sqrt(std::max(1.0, s.load));
    const double calibrated = (needed - wind) * s.calibrated / s.airspeed;
    speed_ = clamp(calibrated + 0.6 * (calibrated - s.calibrated), least, 0.95 * model_.maxSpeed);
    phase_ = text("%.1f km to go", away / 1000);
    // Too early even at the slowest: a full circle takes the time away, if there is enough of it for that.
    const double circle = 2 * kPi * v / (kGravity * std::tan(model_.bank));
    if (a.turned <= 0 && calibrated < 0.97 * least && away / std::max(1.0, a.left - 2 * circle) < tasFor(s, model_.cruiseSpeed) + wind)
        a.turned = 2 * kPi, a.lastTrack = track;
    if (a.turned > 0) {
        a.turned -= wrapPi(track - a.lastTrack);
        a.lastTrack = track;
        speed_ = std::max(least, std::min(speed_, model_.cruiseSpeed));
        phase_ += ", circling to lose time";
        return {kGravity * std::tan(model_.bank), model_.bank};
    }
    // Not enough for a circle: a detour, wide at first, that ends at the point.
    const double slow = tasFor(s, least) + wind;
    if (a.left > 15 && needed < 0.98 * slow) {
        const double aside = std::min(75 * kDeg, 1.5 * std::acos(clamp(needed / slow, 0, 1)));
        phase_ += ", going the long way round";
        return towards(s, wrap2Pi(to + aside), track, Side::shortest, model_.bank);
    }
    return towards(s, to, track, Side::shortest, model_.bank);
}

// ---------------------------------------------------------------------------------------------------- speed with the nose

Demand Pilot::onSpeed(const State& s, const Autopilot& ap, double airspeed, double shallowest, double steepest, Sideways turn, double dt)
{
    const Vec3 path = pathOf(s);
    const double v = s.airspeed, gamma = climbAngle(path);
    speedChange_ += (s.thrustAccel + kGravity * path.z - speedChange_) * std::min(1.0, dt / 0.8);
    const double slope = gamma + (speedChange_ - clamp(0.12 * (airspeed - v), -2, 2)) / kGravity;
    const double wanted = clamp(slope, shallowest, steepest);
    const double brisk = std::max(model_.comfortLoad, model_.maxLoad > 4 ? 1.0 : 0.35) * kGravity;
    const double pull = clamp(0.7 * v * (wanted - gamma), -brisk, brisk);
    climb_ = approach(climb_, pull, 1.5 * brisk * dt);
    const double carry = kGravity * std::cos(gamma) + climb_;
    const double load = std::max(1.02, 0.85 * std::min(ap.availableLoad(s), 0.9 * model_.maxLoad));
    const double most = std::max(0.0, carry) * std::tan(std::min(turn.bank, std::acos(clamp(carry / kGravity / load, 0, 1))));
    Demand d;
    d.lift = rightOf(path) * clamp(turn.acceleration, -most, most) + upOf(path) * carry;
    d.maxRollRate = std::max(0.12, 0.45 * model_.rollRate);
    d.loadOnset = std::max(0.3, 2 * brisk / kGravity);
    d.airspeed = airspeed;
    return d;
}

Demand Pilot::flyClimb(const State& s, Climb& c, const Autopilot& ap, double dt)
{
    const double rate = -s.velocity.z;
    const double left = c.altitude - s.position.alt;
    // Level off without floating over the top.
    if (left < rate * rate / (1.2 * model_.comfortLoad * kGravity) * 0.5 + rate) {
        say(text("reaching %.0f ft", feet(c.altitude)));
        speed_ = model_.cruiseSpeed;
        climb_ = 0;
        const double heading = c.heading; // become() ends the climb and what belongs to it
        become(Cruise{heading, Side::shortest});
        return cruise(s, ap, {0, 0}, dt);
    }
    phase_ = text("%.0f ft/min", feet(rate) * 60);
    c.slow = rate < 1.5 ? c.slow + dt : 0;
    if (c.slow > 40) {
        say(text("no higher than %.0f ft", feet(s.position.alt)));
        altitude_ = s.position.alt;
        speed_ = model_.cruiseSpeed;
        const double heading = c.heading;
        become(Cruise{heading, Side::shortest});
        return cruise(s, ap, {0, 0}, dt);
    }
    // High up the Mach number counts, not the airspeed.
    const double best = std::min(tasFor(s, model_.climbSpeed), 0.88 * model_.maxMach * s.airspeed / std::max(0.02, s.mach));
    Demand d = onSpeed(s, ap, best, -0.05, 45 * kDeg, towards(s, c.heading, course(s.airVelocity), Side::shortest, model_.bank), dt);
    d.throttle = 1;
    return d;
}

// ---------------------------------------------------------------------------------------------------- a line in space

Demand Pilot::flyLine(const State& s, Line& line, const Autopilot& ap, double dt)
{
    const Vec3 path = pathOf(s);
    const double v = s.airspeed;
    const Vec3 here = offsetNed(line.origin, s.position);
    const auto away = [&](std::size_t i) { return norm(line.points[i] - here); };
    // The nearest point, only ever forward and not far, since a line may cross itself.
    const std::size_t last = line.points.size() - 1, reach = std::min(last, line.next + 40);
    const bool joined = line.approach == 2;
    for (std::size_t i = line.next + 1; joined && i <= reach; ++i)
        if (away(i) < away(line.next)) line.next = i;
    if (line.next >= last || (line.next + 3 >= last && dot(line.points[last] - here, path) < 0)) {
        if (line.smokeTo > 0) smoke_ = false;
        say(text("the line is finished, never more than %.0f m off it", line.worst));
        levelOff();
        return cruise(s, ap, {0, 0}, dt);
    }
    if (joined && line.smokeTo > 0) smoke_ = line.next >= line.smokeFrom && line.next < line.smokeTo;
    if (joined && line.next > 5) line.worst = std::max(line.worst, away(line.next));

    if (!joined) {
        // First to its beginning, and in its direction.
        const Vec3 along = normalized(line.points[std::min<std::size_t>(last, 5)] - line.points[0]);
        const double range = away(0), bank = model_.aerobatic ? 1.1 : model_.bank, radius = turnRadius(v, 0.9 * bank);
        const Vec3 level = normalized(flat(along), flat(path));
        const double before = -dot(here - line.points[0], level), aside = norm(flat(here - line.points[0] + level * before));
        const bool pointing = angleBetween(flat(path), level) < 0.5;
        if (line.approach == 0 && before > 4 * v && aside < 0.12 * before && pointing) line.approach = 1;
        if (range < 3 * v && angleBetween(flat(path), level) < 0.2 && aside < (model_.aerobatic ? 0.4 : 1.2) * v) line.approach = 2;
        else if (line.approach == 1 && before < v) line.approach = 0, line.side = 0; // missed it, once more
        phase_ = text("%.1f km to its beginning", range / 1000);
        altitude_ = line.origin.alt + line.apart * clamp((range - 15 * v) / (10 * v), 0, 1);
        if (line.approach == 1) {
            Sideways turn = followLine(s, moved(line.origin, line.points[0]), course(level), model_.aerobatic ? 5 : 0);
            turn.bank = bank;
            return cruise(s, ap, turn, dt);
        }
        // Straight to a circle that touches the line some seconds before its beginning, and around it, left or right: whatever is shorter.
        const double r = 1.2 * radius, track = course(s.velocity);
        const Vec3 gate = line.points[0] - level * (5 * v) - here, across_{-level.y, level.x, 0};
        const auto way = [&](double side) { // to the point where the circle begins, and along it
            const Vec3 centre = flat(gate + across_ * (side * r));
            const double far = norm(centre), touch = far > r ? std::asin(r / far) : kPi / 2 + 1.5 * (1 - far / r);
            return std::pair{wrap2Pi(course(centre) - side * touch), std::sqrt(std::max(0.0, far * far - r * r))};
        };
        if (line.side == 0) {
            const auto length = [&](double side) {
                const auto [to, straight] = way(side);
                return straight + r * (std::abs(wrapPi(to - track)) + wrap2Pi(side * (course(level) - to)));
            };
            line.side = length(1) < length(-1) ? 1 : -1;
        }
        return cruise(s, ap, towards(s, way(line.side).first, track, Side::shortest, bank), dt);
    }

    phase_ = text("%d %% flown, %.0f m off", int(100 * line.next / last), away(line.next));
    std::size_t ahead = line.next;
    const double look = v * (1.2 + 1.6 / model_.rollRate); // slow rollers have to see a turn coming
    while (ahead < last && norm(line.points[ahead] - here) < look) ++ahead;
    Vec3 aim = line.points[ahead] - here;
    if (ahead == last) aim = aim + normalized(line.points[last] - line.points[last - 1]) * std::max(0.0, look - norm(aim));
    if (s.calibrated < 1.05 * model_.minSpeed && path.z < -0.3) {
        if (line.smokeTo > 0) smoke_ = false;
        say("too slow for this line, leaving it");
        rescue();
        return cruise(s, ap, {0, 0}, dt);
    }
    // Too slow to go on climbing: do what is possible.
    if (s.calibrated < 1.2 * model_.minSpeed && aim.z < 0) aim.z *= clamp((s.calibrated / model_.minSpeed - 1) / 0.2, 0, 1);
    const double range = std::max(1.0, norm(aim));
    Vec3 lift = weightless(path) + across(aim, path) * (2 * v * v / (range * range));
    const double most = kGravity * std::min(0.85 * model_.maxLoad, 0.95 * ap.availableLoad(s));
    if (!model_.aerobatic) {
        const Vec3 up = upOf(path), side = rightOf(path);
        const double carry = clamp(dot(lift, up), 0.6 * kGravity, 0.8 * most);
        const double wide = carry * std::tan(std::acos(clamp(carry / std::max(most, 1.02 * carry), 0, 1)));
        lift = up * carry + side * clamp(dot(lift, side), -wide, wide);
    }
    if (norm(lift) > most) lift = lift * (most / norm(lift));
    Demand d;
    d.lift = lift;
    d.holdVertical = false;
    d.maxRollRate = 0.8 * model_.rollRate;
    d.loadOnset = 0.5 * model_.maxLoad;
    d.airspeed = limitedSpeed(s, speed_);
    d.afterburner = model_.afterburner && d.airspeed - v > 10;
    altitude_ = clamp(s.position.alt, s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
    climb_ = 0;
    return d;
}

// ---------------------------------------------------------------------------------------------------- by hand

Demand Pilot::flyByHand(const State& s, const Hand& h) const
{
    const Vec3 path = pathOf(s);
    const Vec3 body = normalized(across(-s.down, path), upOf(path));
    Demand d;
    d.holdVertical = false;
    d.rollByRate = true;
    // Fine in the middle, everything at the end.
    const auto soft = [](double x) { return x * (0.4 + 0.6 * std::abs(x)); };
    d.rollRate = 0.9 * model_.rollRate * soft(h.roll);
    // With the stick in the middle the flight path stays straight, whatever the bank.
    const double straight = dot(weightless(path), body) / kGravity;
    const double pull = soft(h.pull);
    d.load = straight + pull * (pull > 0 ? model_.maxLoad - straight : straight - model_.minLoad);
    d.loadOnset = model_.maxLoad;
    d.slip = -h.rudder * 6 * kDeg;
    d.throttle = h.throttle;
    d.brakes = h.brakes;
    d.airspeed = s.airspeed;
    return d;
}

// ---------------------------------------------------------------------------------------------------- exercises

Demand Pilot::flyTest(const State& s, Test& t, const Autopilot& ap, double dt)
{
    const Vec3 path = pathOf(s);
    const double v = s.airspeed, gamma = climbAngle(path);
    const bool agile = model_.maxLoad > 4;
    t.stageTime += dt;
    const auto next = [&] { ++t.stage, t.stageTime = 0, climb_ = 0; };
    const Sideways straight = towards(s, t.heading, course(s.airVelocity), Side::shortest, model_.bank);
    const auto level = [&](double altitude, double calibrated) {
        const double keepSpeed = speed_, keepAltitude = altitude_;
        speed_ = calibrated, altitude_ = altitude;
        const Demand d = cruise(s, ap, straight, dt);
        speed_ = keepSpeed, altitude_ = keepAltitude;
        return d;
    };
    const auto pullTo = [&](double angle, double load) { // a steady pull or push towards a climb angle
        Demand d;
        const double most = (load - 1) * kGravity;
        const double wanted = clamp(1.5 * v * (angle - gamma), -0.8 * kGravity, most);
        d.lift = weightless(path) + upOf(path) * wanted + rightOf(path) * clamp(straight.acceleration, -2, 2);
        d.maxRollRate = 0.5 * model_.rollRate;
        d.loadOnset = agile ? 0.4 * model_.maxLoad : 0.6;
        d.airspeed = v;
        return d;
    };
    const auto finish = [&](const std::string& result) {
        say(text("%s finished", toString(t.kind)) + (result.empty() ? "" : ", " + result));
        altitude_ = clamp(t.kind == Exercise::glide || t.kind == Exercise::emergencyDescent ? s.position.alt : t.altitude,
                          s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
        speed_ = clamp(t.speed, 1.1 * model_.minSpeed, model_.maxSpeed);
        climb_ = 0;
        const double heading = t.kind == Exercise::emergencyDescent ? wrap2Pi(course(s.airVelocity)) : t.heading;
        become(Cruise{heading, Side::shortest});
        return cruise(s, ap, {0, 0}, dt);
    };
    const double fast = 0.88 * model_.maxSpeed;
    const auto isFast = [&] { return s.calibrated > 0.97 * fast || s.mach > 0.93 * model_.maxMach || t.stageTime > 100 || (t.stageTime > 15 && std::abs(speedChange_) < 0.12); };
    const auto accelerate = [&] {
        phase_ = "speeding up";
        Demand d = level(t.altitude, fast);
        d.afterburner = model_.afterburner;
        return d;
    };

    switch (t.kind) {
    case Exercise::zoomClimb: {
        const double steep = (agile ? 55 : 20) * kDeg;
        t.best = std::max(t.best, s.position.alt);
        if (t.stage == 0) {
            if (isFast()) next();
            return accelerate();
        }
        if (t.stage == 1) {
            phase_ = "zooming up";
            if (s.calibrated < 1.3 * model_.minSpeed) next();
            Demand d = pullTo(steep, agile ? std::min(3.5, 0.5 * model_.maxLoad) : 1.5);
            d.throttle = 1;
            return d;
        }
        if (t.stage == 2) {
            // Nearly weightless over the top, where the wings do not have to carry much.
            phase_ = "over the top";
            if (gamma < -10 * kDeg) {
                say(text("over the top at %.0f ft", feet(t.best)));
                next();
            }
            Demand d = pullTo(-20 * kDeg, 1.2);
            d.lift = upOf(path) * std::min(dot(d.lift, upOf(path)), 0.25 * kGravity);
            d.throttle = 1;
            return d;
        }
        phase_ = "coming down";
        if (s.position.alt < t.altitude + 600 || t.stageTime > 200) return finish(text("%.0f ft higher than the entry", feet(t.best - t.altitude)));
        Demand d = onSpeed(s, ap, tasFor(s, std::max(model_.cruiseSpeed, 1.4 * model_.minSpeed)), -30 * kDeg, 0, straight, dt);
        d.throttle = 0;
        return d;
    }

    case Exercise::emergencyDescent: {
        const double ground = s.position.alt - s.heightAboveGround;
        const double bottom = t.altitude > 3600 ? std::max(3050.0, ground + 1000) : ground + 700;
        t.best += dt;
        phase_ = text("%.0f ft/min down", feet(s.velocity.z) * 60);
        // The pull-out takes height as well.
        if (s.position.alt - bottom < s.velocity.z * s.velocity.z / (kGravity * (agile ? 1.5 : 0.5)) + 2 * s.velocity.z * 0.5)
            return finish(text("%.0f ft in %.0f s", feet(t.altitude - s.position.alt), t.best));
        const double bank = agile ? 60 * kDeg : 40 * kDeg;
        const Sideways spiral{kGravity * std::tan(bank), bank};
        Demand d = onSpeed(s, ap, tasFor(s, 0.85 * model_.maxSpeed), agile ? -45 * kDeg : -18 * kDeg, 0, spiral, dt);
        d.throttle = 0;
        d.brakes = true;
        return d;
    }

    case Exercise::slowFlight: {
        if (t.stage == 0) {
            phase_ = "slowing down";
            if (s.calibrated < 1.25 * model_.minSpeed) next();
            return level(t.altitude, 1.2 * model_.minSpeed);
        }
        if (t.stage == 1) {
            // Level, slower and slower, until the wings begin to let go.
            phase_ = "gear and flaps out, slower and slower";
            Demand d = level(t.altitude, model_.minSpeed);
            t.lever = clamp(t.lever + clamp(0.02 * (-0.5 - s.thrustAccel), -0.05, 0.05) * dt, 0, model_.dryThrottle);
            d.throttle = t.lever;
            d.flaps = 1;
            d.gearDown = true;
            t.best = s.calibrated;
            if (s.alpha > 0.86 * model_.maxAlpha || t.stageTime > 120) {
                say(text("shuddering at %.0f kt, recovering", knots(s.calibrated)));
                next();
            }
            return d;
        }
        phase_ = "nose down, full power";
        Demand d = onSpeed(s, ap, tasFor(s, 1.35 * model_.minSpeed), -12 * kDeg, 0.02, straight, dt);
        d.throttle = 1;
        d.flaps = t.stageTime < 3 ? 0.5 : 0;
        if (s.calibrated > 1.25 * model_.minSpeed && t.stageTime > 5)
            return finish(text("%.0f ft lost", feet(std::max(0.0, t.altitude - s.position.alt))));
        if (t.stageTime > 90) return finish("");
        return d;
    }

    case Exercise::supersonicDash: {
        t.best = std::max(t.best, s.mach);
        if (t.stage == 0) {
            phase_ = text("Mach %.2f", s.mach);
            const bool through = s.mach > 1.1;
            if (through) {
                say("through Mach 1.1");
                next();
            } else if (t.stageTime > 240) {
                return finish(text("no more than Mach %.2f up here", t.best));
            }
            // A shallow dive helps through the worst drag.
            Demand d = level(t.altitude - (s.mach > 0.9 ? 600 : 0), model_.maxSpeed);
            d.throttle = 1;
            return d;
        }
        phase_ = text("Mach %.2f", s.mach);
        if (t.stage == 1) {
            if (t.stageTime > 12) next();
            return level(t.altitude, s.calibrated * 1.15 / s.mach);
        }
        Demand d = level(t.altitude, t.speed);
        if (s.mach < 0.92) return finish(text("Mach %.2f for %.0f kg of fuel", t.best, t.fuel - s.fuel));
        return d;
    }

    case Exercise::weightless: {
        const double steep = (model_.maxSpeed > 150 ? 42 : 22) * kDeg;
        const double load = agile ? 2.5 : std::min(1.9, 0.75 * model_.maxLoad);
        if (t.stage == 0) {
            if (isFast()) next();
            return accelerate();
        }
        if (t.stage == 1) {
            phase_ = text("pulling up, parabola %d of %d", t.count + 1, kParabolas);
            if (gamma > steep - 0.06 || (gamma > 0.2 && s.calibrated < 1.35 * model_.minSpeed)) next(), t.best = 0, t.lever = 0.4 * model_.dryThrottle;
            Demand d = pullTo(steep + 0.1, load);
            d.throttle = 1;
            return d;
        }
        if (t.stage == 2) {
            // No lift at all, and just as much thrust as drag: everybody floats.
            phase_ = "weightless";
            Demand d;
            d.lift = {};
            d.leastLoad = 0;
            d.rollByRate = true;
            d.rollRate = clamp(-1.5 * s.roll, -0.2, 0.2);
            d.load = 0;
            d.loadOnset = agile ? 3 : 1.2;
            d.holdVertical = false;
            t.lever = clamp(t.lever - 0.12 * s.thrustAccel * dt, 0, model_.dryThrottle);
            d.throttle = t.lever;
            if (std::abs(s.load) < 0.1) t.best += dt;
            if (gamma < -steep || t.stageTime > 60) {
                say(text("%.0f s weightless", t.best));
                next();
            }
            return d;
        }
        phase_ = "pulling out";
        if (gamma > -0.05) {
            if (++t.count >= kParabolas) return finish("");
            t.stage = 0, t.stageTime = 0;
            t.altitude = std::max(t.altitude, s.position.alt);
        }
        Demand d = pullTo(0.1, load);
        d.throttle = 0.3 * model_.dryThrottle;
        return d;
    }

    case Exercise::lowPass: {
        const double low = s.position.alt - s.heightAboveGround + 1.1 * floor_;
        const double pass = std::min(1.35 * model_.cruiseSpeed, 0.85 * model_.maxSpeed);
        if (t.stage == 0) {
            phase_ = "going down for the pass";
            if (s.position.alt < low + 25) next();
            return level(low, pass);
        }
        if (t.stage == 1) {
            phase_ = "low and fast";
            t.best = s.calibrated;
            if (t.stageTime > 14) next();
            return level(low, pass);
        }
        phase_ = "pulling up";
        if (s.position.alt > t.altitude - 0.8 * s.velocity.z * s.velocity.z / kGravity || t.stageTime > 60 || s.calibrated < 1.2 * model_.minSpeed)
            return finish(text("at %.0f kt", knots(t.best)));
        Demand d = pullTo((agile ? 40 : 12) * kDeg, agile ? 0.55 * model_.maxLoad : 1.6);
        d.throttle = 1;
        return d;
    }

    case Exercise::glide: {
        if (!t.from) t.from = s.position;
        const double flown = distance(*t.from, s.position);
        phase_ = text("engine idle, %.0f km so far", flown / 1000);
        if (s.heightAboveGround < 600)
            return finish(text("%.1f km for %.0f ft of height", flown / 1000, feet(t.altitude - s.position.alt)));
        Demand d = onSpeed(s, ap, tasFor(s, model_.glideSpeed), -0.4, 0.15, straight, dt);
        d.throttle = 0;
        return d;
    }

    case Exercise::highAlphaPass: {
        const double wanted = 0.8 * model_.maxAlpha;
        if (t.stage == 0) {
            phase_ = "slowing down";
            if (s.alpha > 0.95 * wanted) next();
            else if (t.stageTime > 150) return finish("it would not go that slow");
        } else {
            phase_ = text("nose %d degrees up", int(std::lround(s.alpha / kDeg)));
            t.best = std::max(t.best, s.alpha);
            if (t.stageTime > 15) return finish(text("%.0f degrees at %.0f kt", t.best / kDeg, knots(s.calibrated)));
        }
        Demand d = level(t.altitude, model_.minSpeed);
        // The speed follows the angle of attack: slower while there is some left.
        d.airspeed = v + clamp(60 * (s.alpha - wanted), -6, 10);
        d.afterburner = model_.afterburner;
        return d;
    }
    }
    return finish("");
}

} // namespace flight
