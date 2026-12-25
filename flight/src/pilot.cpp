#include "pilot_tools.h"

#include <algorithm>
#include <utility>

namespace flight {

Pilot::Pilot(const Model& model) : model_(model), able_(model), altitude_(model.cruiseAltitude), speed_(model.cruiseSpeed) {}

void Pilot::takeOver(const State& s)
{
    last_ = s;
    altitude_ = s.position.alt;
    speed_ = s.calibrated;
    task_ = Cruise{s.heading, Side::shortest};
}

void Pilot::become(Task task)
{
    task_ = std::move(task);
    overhead_ = {};
    phase_.clear();
}

// ---------------------------------------------------------------------------------------------------- commands

std::string Pilot::unfit(bool engineOnly) const
{
    if (powerless_ || (!trouble_.empty() && !engineOnly)) return "not in this state: " + trouble_;
    if (model_.glider || towSpeed_ > 0) return "not with a glider, nor with one on the rope";
    return {};
}

void Pilot::setLimits(const Limits& limits)
{
    const bool worse = !limits.trouble.empty() && limits.trouble != trouble_, recovered = powerless_ && !limits.powerless;
    const bool eased = recovered || (mostSpeed_ < limits.mostSpeed && speed_ >= mostSpeed_ - 0.1);
    model_ = limits.model;
    able_ = limits.able;
    mostSpeed_ = limits.mostSpeed;
    trouble_ = limits.trouble;
    powerless_ = limits.powerless;
    if (powerless_) speed_ = model_.glideSpeed, pullingUp_ = false;
    else if (eased) speed_ = model_.cruiseSpeed;
    if (recovered) altitude_ = clamp(last_.position.alt, last_.position.alt - last_.heightAboveGround + 2 * floor_, model_.ceiling), landing_ = false;
    speed_ = std::min(speed_, mostSpeed_);
    if (worse) breakOff();
}

void Pilot::breakOff()
{
    const auto* f = std::get_if<Formation>(&task_);
    const bool goesOn = std::holds_alternative<Cruise>(task_) || std::holds_alternative<Route>(task_) || std::holds_alternative<Orbit>(task_) ||
                        std::holds_alternative<Holding>(task_) || std::holds_alternative<Hand>(task_) || (f && f->rope) ||
                        (!powerless_ && (std::holds_alternative<Climb>(task_) || std::holds_alternative<Appointment>(task_)));
    if (goesOn) return;
    if (const auto* a = std::get_if<Aerobatics>(&task_); a && a->rescue) return;
    say("breaking off");
    levelOff();
    if (isOdd(last_)) rescue();
}

bool Pilot::isOdd(const State& s) { return dot(-s.down, kUp) < 0.5 || std::abs(normalized(s.airVelocity, s.forward).z) > 0.6; }

double Pilot::turnRadius(double v, double bank) const { return v * v / (kGravity * std::tan(bank)); }

Reply Pilot::setHeading(double heading, Side side)
{
    become(Cruise{wrap2Pi(heading), side});
    return {true, text("heading %03d", degrees(heading))};
}

Reply Pilot::setAltitude(double altitude)
{
    if (powerless_) return {false, "no engine runs: it only goes down"};
    if (model_.glider) return {false, "a glider cannot choose its altitude: without an engine it only goes down"};
    if (altitude > model_.ceiling)
        return {false, text("%.0f ft is above the ceiling of this aircraft, %.0f ft", feet(altitude), feet(model_.ceiling))};
    const double ground = last_.position.alt - last_.heightAboveGround;
    if (altitude < ground + floor_)
        return {false, text("%.0f ft is below the lowest safe altitude here, %.0f ft", feet(altitude), feet(ground + floor_))};
    altitude_ = altitude;
    return {true, text("%s to %.0f ft", altitude > last_.position.alt ? "climbing" : "descending", feet(altitude))};
}

void Pilot::hookOn(const std::string& tug)
{
    Formation f;
    f.leader = tug, f.behind = 55, f.above = 4, f.close = true, f.rope = true;
    become(f);
}

void Pilot::takeTow(double most)
{
    towSpeed_ = most;
    speed_ = std::min(speed_, most);
}

void Pilot::unhook(const std::string& news)
{
    if (towSpeed_ > 0 || onRope()) say(news);
    if (towSpeed_ > 0) speed_ = model_.cruiseSpeed;
    towSpeed_ = 0;
    if (!onRope()) return;
    speed_ = model_.cruiseSpeed;
    // To the right, out of the way of the one ahead.
    become(Cruise{wrap2Pi(course(last_.airVelocity) + kPi / 2), Side::right});
}

bool Pilot::onRope() const
{
    const auto* f = std::get_if<Formation>(&task_);
    return f && f->rope;
}

Reply Pilot::setSpeed(double calibrated)
{
    if (towSpeed_ > 0 && calibrated > towSpeed_) return {false, text("not more than %.0f kt with a glider behind", knots(towSpeed_))};
    if (powerless_) return {false, "no engine runs: the speed has to stay at the best one for gliding"};
    if (calibrated > mostSpeed_ && calibrated <= model_.maxSpeed) return {false, text("not more than %.0f kt with this: %s", knots(mostSpeed_), trouble_.c_str())};
    if (calibrated < model_.minSpeed || calibrated > model_.maxSpeed)
        return {false, text("%.0f kt is outside the speed range of this aircraft, %.0f to %.0f kt", knots(calibrated),
                            knots(model_.minSpeed), knots(model_.maxSpeed))};
    speed_ = calibrated;
    return {true, text("speed %.0f kt", knots(calibrated))};
}

Reply Pilot::flyRoute(std::vector<Waypoint> route, bool loop)
{
    if (route.empty()) return {false, "the route has no waypoints"};
    for (std::size_t i = 0; i < route.size(); ++i) {
        const Waypoint& w = route[i];
        if (std::abs(w.position.lat) > 89 || std::abs(w.position.lon) > 180)
            return {false, text("waypoint %d is not a position on the map", int(i + 1))};
        const double ground = groundAt(w.position);
        if (w.hasAltitude && (w.position.alt > model_.ceiling || w.position.alt < ground + floor_))
            return {false, text("waypoint %d: this aircraft can fly between %.0f and %.0f ft", int(i + 1), feet(ground + floor_),
                                feet(model_.ceiling))};
        if (w.speed && (*w.speed < model_.minSpeed || *w.speed > model_.maxSpeed))
            return {false, text("waypoint %d: this aircraft flies between %.0f and %.0f kt", int(i + 1), knots(model_.minSpeed),
                                knots(model_.maxSpeed))};
    }
    if (loop && route.size() < 2) return {false, "a route that repeats needs at least two waypoints"};
    const std::size_t count = route.size();
    if (route[0].hasAltitude) altitude_ = route[0].position.alt;
    if (route[0].speed) speed_ = *route[0].speed;
    Route r;
    r.points = std::move(route);
    r.loop = loop;
    become(std::move(r));
    return {true, text("flying a route of %d waypoint%s", int(count), count == 1 ? "" : "s")};
}

Reply Pilot::orbit(const GeoPoint& centre, double radius, bool clockwise)
{
    if (std::abs(centre.lat) > 89 || std::abs(centre.lon) > 180) return {false, "that is not a position on the map"};
    // Leave some bank to correct with, and to cope with the wind.
    const double least = 1.25 * turnRadius(tasFor(last_, speed_), std::min(1.0, model_.bank * 1.2));
    if (radius < least)
        return {false, text("at %.0f kt this aircraft needs a circle of at least %.1f km radius", knots(speed_), least / 1000)};
    become(Orbit{centre, radius, clockwise});
    return {true, text("circling %s, radius %.1f km", clockwise ? "clockwise" : "anticlockwise", radius / 1000)};
}

Reply Pilot::joinFormation(const std::string& leader, double right, double behind, double above)
{
    if (std::string no = unfit(); !no.empty()) return {false, std::move(no)};
    const double apart = std::sqrt(right * right + behind * behind + above * above);
    if (apart < 25) return {false, text("%.0f m is too close to fly", apart)};
    if (apart > 20000) return {false, "a place in formation has to be within 20 km of the leader"};
    if (auto* now = std::get_if<Formation>(&task_); now && now->leader == leader && now->close && !overhead_.on) {
        // Already there: across to the new place without crossing the way of the others.
        const Vec3 at = now->shift ? now->at : Vec3{now->right, now->behind, now->above};
        now->right = right, now->behind = behind, now->above = above;
        now->at = now->from = at;
        now->shift = 1;
        now->shiftTime = now->layer = 0;
        return {true, "changing places"};
    }
    Formation f;
    f.leader = leader, f.right = right, f.behind = behind, f.above = above;
    become(f);
    return {true, "joining " + leader};
}

Reply Pilot::hardTurn(double heading, Side side, double load)
{
    if (std::string no = unfit(); !no.empty()) return {false, std::move(no)};
    if (load < 1.1 || load > model_.maxLoad)
        return {false, text("this aircraft can turn at 1.1 to %.1f g", model_.maxLoad)};
    if (side == Side::shortest) side = wrapPi(heading - last_.heading) >= 0 ? Side::right : Side::left;
    become(HardTurn{wrap2Pi(heading), side, load});
    return {true, text("turning %s to %03d at %.1f g", side == Side::left ? "left" : "right", degrees(heading), load)};
}

Reply Pilot::chase(const std::string& target, double distance)
{
    if (std::string no = unfit(); !no.empty()) return {false, std::move(no)};
    if (distance < 100 || distance > 5000) return {false, "stay between 100 and 5000 m behind"};
    Duel duel;
    duel.rivals = {target};
    duel.defend = false;
    duel.distance = distance;
    become(std::move(duel));
    return {true, "chasing " + target};
}

Reply Pilot::evade(std::vector<std::string> rivals)
{
    if (std::string no = unfit(); !no.empty()) return {false, std::move(no)};
    if (rivals.empty()) return {false, "evade whom?"};
    Duel duel;
    duel.rivals = std::move(rivals);
    duel.attack = false;
    become(std::move(duel));
    return {true, "watching my tail"};
}

Reply Pilot::mockFight(std::vector<std::string> rivals)
{
    if (std::string no = unfit(); !no.empty()) return {false, std::move(no)};
    if (rivals.empty()) return {false, "a mock fight needs a rival"};
    if (!model_.aerobatic) return {false, "this aircraft is not built for that"};
    Duel duel;
    duel.rivals = std::move(rivals);
    become(std::move(duel));
    return {true, "fight's on"};
}

Reply Pilot::levelOff()
{
    altitude_ = clamp(last_.position.alt, last_.position.alt - last_.heightAboveGround + 2 * floor_, model_.ceiling);
    become(Cruise{wrap2Pi(course(last_.airVelocity)), Side::shortest});
    return {true, text("level at %.0f ft, heading %03d", feet(altitude_), degrees(course(last_.airVelocity)))};
}

// ---------------------------------------------------------------------------------------------------- what is shown

std::string Pilot::task() const
{
    struct Names {
        std::string operator()(const Cruise& c) const { return text("heading %03d", degrees(c.heading)); }
        std::string operator()(const Route& r) const { return text("route, waypoint %d of %d", int(r.next + 1), int(r.points.size())); }
        std::string operator()(const Orbit& o) const { return text("orbit, radius %.1f km", o.radius / 1000); }
        std::string operator()(const Formation& f) const { return "formation on " + f.leader; }
        std::string operator()(const HardTurn& t) const { return text("hard turn to %03d at %.1f g", degrees(t.heading), t.load); }
        std::string operator()(const Aerobatics& a) const
        {
            if (a.rescue) return "recovering";
            return a.next.empty() ? toString(a.figure) : text("%s, then %d more", toString(a.figure), int(a.next.size()));
        }
        std::string operator()(const Duel& d) const
        {
            if (d.tactic && !d.byItself) return text("%s, %s", toString(*d.tactic), d.rivals.front().c_str());
            if (!d.attack) return "evading";
            return d.defend ? "mock fight" : "chasing " + d.rivals.front();
        }
        std::string operator()(const Holding& h) const { return text("holding pattern, %.0f km legs", h.leg / 1000); }
        std::string operator()(const Climb& c) const { return text("best climb to %.0f ft", feet(c.altitude)); }
        std::string operator()(const Appointment& a) const { return text("due over a point in %d s", int(std::lround(std::max(0.0, a.left)))); }
        std::string operator()(const Line&) const { return "following a drawn line"; }
        std::string operator()(const Test& t) const { return toString(t.kind); }
        std::string operator()(const Team& t) const { return text("%s, %d aircraft", toString(t.order.tactic), int(t.order.members.size())); }
        std::string operator()(const Hand&) const { return "flown by hand"; }
    };
    return std::visit(Names{}, task_);
}

std::string Pilot::leader() const
{
    if (const auto* f = std::get_if<Formation>(&task_)) return f->leader;
    if (const auto* d = std::get_if<Duel>(&task_)) return d->place.leader;
    if (const auto* t = std::get_if<Team>(&task_)) return t->fighting ? "" : t->place.leader;
    return "";
}

int Pilot::shift() const
{
    if (const auto* f = std::get_if<Formation>(&task_)) return f->shift;
    const auto* t = std::get_if<Team>(&task_);
    return t ? t->place.shift : 0;
}

Traffic::Figure Pilot::figure() const
{
    const auto* a = std::get_if<Aerobatics>(&task_);
    if (!a || a->stage == 0) return Traffic::Figure::none;
    return !a->rescue && canBeFollowed(a->figure) ? Traffic::Figure::together : Traffic::Figure::alone;
}

std::string Pilot::chasing() const
{
    if (const auto* d = std::get_if<Duel>(&task_)) return d->target;
    const auto* t = std::get_if<Team>(&task_);
    return t && t->fighting ? t->duel.target : "";
}

std::optional<double> Pilot::targetHeading() const
{
    if (const auto* c = std::get_if<Cruise>(&task_)) return c->heading;
    if (const auto* t = std::get_if<HardTurn>(&task_)) return t->heading;
    return {};
}

std::vector<Waypoint> Pilot::route() const
{
    const auto* r = std::get_if<Route>(&task_);
    return r ? r->points : std::vector<Waypoint>{};
}

std::size_t Pilot::nextWaypoint() const
{
    const auto* r = std::get_if<Route>(&task_);
    return r ? r->next : 0;
}

std::vector<std::string> Pilot::takeNews() { return std::exchange(news_, {}); }

// ---------------------------------------------------------------------------------------------------- flying

double Pilot::tasFor(const State& s, double calibrated) const
{
    // Near the current speed the ratio of true to calibrated airspeed hardly changes.
    const double ratio = s.airspeed / s.calibrated;
    const double sound = s.airspeed / std::max(0.02, s.mach);
    return std::min(calibrated * ratio, model_.maxMach * sound);
}

double Pilot::limitedSpeed(const State& s, double calibrated) const
{
    // Leave a margin over the stall when the wings carry more than the weight.
    const double least = model_.minSpeed * std::sqrt(clamp(s.load, 1.0, 4.0));
    return tasFor(s, clamp(std::min(calibrated, mostSpeed_), std::min(least, model_.maxSpeed), model_.maxSpeed));
}

Demand Pilot::fly(const State& state, const std::vector<Traffic>& traffic, const std::string& ownId, const Autopilot& ap, double dt)
{
    last_ = state;
    // From here on the ground is whatever is in the way soon, so that everything that minds the ground minds mountains too.
    last_.heightAboveGround = state.position.alt - groundNear(state);
    const State& s = last_;
    if (!lowFuel_ && s.fuel < 0.12 * s.fuelCapacity) {
        lowFuel_ = true;
        say("low on fuel");
    }
    lookOut(s, traffic, ownId, dt);
    answer(traffic, ownId);
    followed_ = false;
    width_ = 0;
    for (const Traffic& t : traffic) {
        // Those who follow a follower count as well.
        std::string first = t.leader;
        for (int i = 0; i < 5 && !first.empty() && first != ownId; ++i) {
            const auto it = std::find_if(traffic.begin(), traffic.end(), [&](const Traffic& o) { return o.id == first; });
            first = it == traffic.end() ? "" : it->leader;
        }
        if (first != ownId || t.id == ownId) continue;
        followed_ = true;
        if (const double away = norm(offsetNed(s.position, t.position)); away < 1500) width_ = std::max(width_, away);
    }
    push_ = settled() ? apart(s, traffic, ownId) : Vec3{};
    if (rocking_ > 0) rocking_ -= dt;

    // Something broken lets it stall, or without an engine nothing but the height is left to get out of an odd attitude.
    const auto* figure = std::get_if<Aerobatics>(&task_);
    const bool stalled = !trouble_.empty() && s.alpha > 1.3 * model_.maxAlpha;
    if (!(figure && figure->rescue) && !std::holds_alternative<Hand>(task_) && s.heightAboveGround > 60 && (stalled || (powerless_ && isOdd(s)))) rescue();

    // A glider cannot climb away: near the ground it flies on, as slowly as it can.
    if (tooLow(s) && !model_.glider) {
        if (!pullingUp_) {
            say("pulling up, too low");
            // Over ground that is known, cruise() stays high by itself for as long as that is needed.
            if (!relief_.ahead) altitude_ = std::max(altitude_, s.position.alt - s.heightAboveGround + 2.5 * floor_);
            if (std::holds_alternative<Aerobatics>(task_) || std::holds_alternative<Test>(task_) || std::holds_alternative<Line>(task_)) become(Cruise{wrap2Pi(course(s.airVelocity)), Side::shortest});
        }
        pullingUp_ = true;
    } else if (pullingUp_ && s.velocity.z < -2) {
        pullingUp_ = false;
    }
    if (pullingUp_) return pullUp(s);

    if (auto* a = std::get_if<Aerobatics>(&task_)) return flyAerobatics(s, *a, ap, dt);
    if (auto* t = std::get_if<HardTurn>(&task_)) {
        const HardTurn turn = *t; // the task may change underneath
        return flyHardTurn(s, turn, ap, dt);
    }
    if (auto* d = std::get_if<Duel>(&task_)) return flyDuel(s, *d, traffic, ownId, ap, dt);
    if (auto* t = std::get_if<Team>(&task_)) return flyTeam(s, *t, traffic, ownId, ap, dt);
    if (auto* f = std::get_if<Formation>(&task_)) {
        if (const auto d = flyFormation(s, *f, traffic, ownId, ap, dt)) return *d;
    }
    if (auto* r = std::get_if<Route>(&task_)) {
        const Sideways turn = flyRoute(s, *r);
        return cruise(s, ap, turn, dt);
    }
    if (const auto* o = std::get_if<Orbit>(&task_)) return cruise(s, ap, flyOrbit(s, *o), dt);
    if (auto* h = std::get_if<Holding>(&task_)) return cruise(s, ap, flyHolding(s, *h), dt);
    if (auto* a = std::get_if<Appointment>(&task_)) return cruise(s, ap, flyAppointment(s, *a, dt), dt);
    if (auto* climb = std::get_if<Climb>(&task_)) {
        return flyClimb(s, *climb, ap, dt);
    }
    if (auto* l = std::get_if<Line>(&task_)) return flyLine(s, *l, ap, dt);
    if (auto* t = std::get_if<Test>(&task_)) return flyTest(s, *t, ap, dt);
    if (auto* h = std::get_if<Hand>(&task_)) {
        h->silence += dt;
        if (h->silence < 1) return flyByHand(s, *h);
        say("nobody at the stick, I have it");
        levelOff();
        return cruise(s, ap, {0, 0}, dt);
    }

    auto* c = std::get_if<Cruise>(&task_);
    const double heading = course(s.airVelocity);
    double bank = model_.bank;
    const double left = std::abs(wrapPi(c->heading - heading));
    if (left < 10 * kDeg) c->side = Side::shortest;
    return cruise(s, ap, towards(s, c->heading, heading, c->side, bank), dt);
}

// Acceleration to the right that turns from the current direction to the wanted one.
Pilot::Sideways Pilot::towards(const State& s, double wanted, double current, Side side, double bank) const
{
    double error = wrapPi(wanted - current);
    if (side == Side::right && error < 0) error += 2 * kPi;
    if (side == Side::left && error > 0) error -= 2 * kPi;
    return {s.airspeed * model_.courseGain * error, bank};
}

// Ordinary flight: turn sideways as asked, and look after altitude and speed.
Demand Pilot::cruise(const State& s, const Autopilot& ap, Sideways turn, double dt)
{
    // A stuck rudder or a torn wing pushes the aircraft aside: find out how much, and lean against it.
    if (trouble_.empty()) pushed_ = 0;
    else {
        const double most = kGravity * std::tan(std::min(turn.bank, 0.3)), asked = clamp(turn.acceleration, -most, most);
        const double got = dot(s.acceleration, rightOf(normalized(s.airVelocity, s.forward)));
        if (std::abs(turn.acceleration) < most) pushed_ = clamp(pushed_ + (asked - got) * dt / 10, -2, 2);
        turn.acceleration += pushed_;
    }
    // Without an engine the nose looks after the speed, and the height goes.
    if (model_.glider) {
        if (width_ == 0) phase_ = "gliding";
        altitude_ = s.position.alt;
        // Down there it goes straight on, wings level, to come down gently.
        if (s.heightAboveGround < 120) {
            if (!landing_) say("coming down");
            landing_ = true;
            phase_ = "coming down";
            turn = {};
            // What is faster and heavier than a glider has to round out: it sinks more slowly the lower it is, and the speed pays for it.
            if (powerless_) {
                const double sink = 1 + 0.15 * std::max(0.0, s.heightAboveGround), fast = tasFor(s, model_.glideSpeed);
                const double slope = -std::asin(clamp(sink / s.airspeed, 0.0, 0.4));
                const bool rounds = s.velocity.z > sink - 1 && s.airspeed > tasFor(s, model_.minSpeed);
                Demand d = onSpeed(s, ap, fast, rounds ? slope : -0.2, rounds ? slope : 0, turn, dt);
                d.gearDown = true;
                return d;
            }
        }
        // A route may ask for a speed, but without the engine only one is right.
        return onSpeed(s, ap, tasFor(s, powerless_ ? model_.glideSpeed : speed_), powerless_ ? -0.2 : -0.4, 0.3, turn, dt);
    }
    if (towSpeed_ > 0) {
        speed_ = std::min(speed_, towSpeed_);
        turn.bank = std::min(turn.bank, 0.35);
    }
    if (rocking_ > 0) {
        turn.acceleration += kGravity * std::tan(0.45) * std::sin(2 * kPi * rocking_ / 3.5);
        turn.bank = std::max(turn.bank, 0.45);
    }
    const double lowest = clearMountains(s, turn, dt);
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double v = s.airspeed;
    const double gamma = std::asin(clamp(-path.z, -1, 1));
    // High up the Mach number is the limit. Stay below where the nose comes up against overspeed, or the aircraft climbs away.
    const double fastest = tasFor(s, model_.maxSpeed);
    // In front of mountains height is what counts, not the speed that was asked for.
    const bool hurry = around_ != 0 && model_.climbSpeed > 0 && !followed_;
    const double wantedSpeed = std::min(limitedSpeed(s, hurry ? std::min(speed_, model_.climbSpeed) : speed_), 0.97 * fastest);

    // Altitude: a climb rate that fades out so that the level-off is as gentle as the start of the climb.
    const double target = std::max(avoiding_.empty() ? altitude_ : avoidAltitude_, lowest);
    const double error = target - s.position.alt;
    const double gentle = model_.comfortLoad * kGravity;
    const double fade = std::sqrt(0.7 * gentle * std::abs(error));
    double rate = std::min(0.25 * std::abs(error), fade);
    rate = error > 0 ? std::min(rate, model_.climbRate) : -std::min(rate, model_.sinkRate);
    double wantedGamma = std::asin(clamp(rate / v, -0.5, 0.5));

    // Energy: never climb so steeply that the speed cannot be kept, nor dive into overspeed.
    speedChange_ += (s.thrustAccel + kGravity * path.z - speedChange_) * std::min(1.0, dt / 0.8);
    const double missing = wantedSpeed - v;
    if (ap.throttleSaturated() && missing > 1) climbLimited_ = true;
    if (climbLimited_) {
        // Climb at full power and hold the speed with the nose, until the altitude or the speed no longer needs it.
        // Altitude is only given up when the speed gets low.
        const double least = s.calibrated < 1.15 * model_.minSpeed ? -0.05 : 0;
        const double steepest = std::max(gamma + (speedChange_ - clamp(0.12 * missing, -0.5, 0.8)) / kGravity, least);
        if (wantedGamma < steepest - 0.004 && missing < 1) climbLimited_ = false;
        wantedGamma = std::min(wantedGamma, steepest);
    }
    if (v > 0.98 * fastest) wantedGamma = std::max(wantedGamma, gamma + (speedChange_ + 0.3 * (v - 0.98 * fastest)) / kGravity);

    const double pull = clamp(0.9 * v * (wantedGamma - gamma), -gentle, gentle);
    climb_ = approach(climb_, pull, 1.5 * gentle * dt);

    // The outer ones of a wide formation have to keep up in a turn, and the inner ones must not stall.
    if (width_ > 0) turn.bank = std::min(turn.bank, std::max(0.07, std::atan(0.2 * v * v / (kGravity * width_))));

    // Bank: not more than asked, nor more than the wings can carry.
    const double carry = kGravity * std::cos(gamma) + climb_;
    const double load = std::max(1.02, 0.85 * std::min(ap.availableLoad(s), 0.9 * model_.maxLoad));
    const double carried = std::acos(clamp(carry / kGravity / load, 0.0, 1.0));
    const double most = carry * std::tan(std::min(turn.bank, carried));
    const double side = clamp(turn.acceleration, -most, most);

    Demand d;
    d.lift = rightOf(path) * side + upOf(path) * carry + across(push_, path);
    d.maxRollRate = std::max(0.12, 0.45 * model_.rollRate);
    // Gently, except to let go of a hard pull that is left over from a figure.
    d.loadOnset = std::max({0.3, 2 * model_.comfortLoad, 2 * (std::abs(s.load - carry / kGravity) - 0.5)});
    d.airspeed = wantedSpeed;
    // With others behind, the speed changes slowly enough for them to keep their places.
    if (followed_) d.airspeed = clamp(d.airspeed, v - 5, v + 8);
    d.afterburner = missing > 25 && model_.afterburner && !followed_;
    return d;
}

Pilot::Sideways Pilot::flyRoute(const State& s, Route& r)
{
    const double v = std::max(20.0, norm({s.velocity.x, s.velocity.y, 0}));
    const double track = course(s.velocity);
    if (!r.from) r.from = s.position;

    const auto after = [&](std::size_t i) -> std::optional<std::size_t> {
        if (i + 1 < r.points.size()) return i + 1;
        if (r.loop) return std::size_t(0);
        return {};
    };

    const GeoPoint& to = r.points[r.next].position;
    const double left = distance(s.position, to);
    const double leg = distance(*r.from, to) > 50 ? wrapPi(bearing(to, *r.from) + kPi) : bearing(s.position, to);

    // Start the turn onto the next leg before the waypoint, so as to come out on that leg.
    const auto next = after(r.next);
    double lead = 1.5 * v;
    if (next) {
        const double corner = std::abs(wrapPi(bearing(to, r.points[*next].position) - leg));
        lead = turnRadius(v, 0.85 * model_.bank) * std::tan(std::min(0.5 * corner, 1.1)) + v * (model_.bank / (0.45 * model_.rollRate) + 0.5);
    }
    const Vec3 off = offsetNed(to, s.position); // from the waypoint to the aircraft
    const double beyond = off.x * std::cos(leg) + off.y * std::sin(leg);
    if (left < lead || (beyond > 0 && left < 4 * turnRadius(v, model_.bank))) {
        say(text("passed waypoint %d", int(r.next + 1)));
        if (!next) {
            say("route finished, holding here");
            const double radius = std::max(3000.0, 1.5 * turnRadius(v, std::min(1.0, model_.bank)));
            const Orbit hold{to, radius, true};
            const Sideways turn = flyOrbit(s, hold);
            become(hold);
            return turn;
        }
        r.from = to;
        r.next = *next;
        const Waypoint& w = r.points[r.next];
        if (w.hasAltitude) altitude_ = w.position.alt;
        if (w.speed) speed_ = *w.speed;
        return towards(s, bearing(s.position, w.position), track, Side::shortest, model_.bank);
    }

    // Follow the line of the leg, not just the direction to the waypoint.
    double wanted = bearing(s.position, to);
    if (left > 2 * lead) {
        const double aside = -off.x * std::sin(leg) + off.y * std::cos(leg);
        const double reach = std::max(12 * v, 1.5 * turnRadius(v, model_.bank));
        wanted = leg - std::atan2(aside, reach);
        if (std::abs(aside) > 3 * reach) wanted = bearing(s.position, to);
    }
    return towards(s, wanted, track, Side::shortest, model_.bank);
}

Pilot::Sideways Pilot::flyOrbit(const State& s, const Orbit& o) const
{
    const double sign = o.clockwise ? 1 : -1;
    const double track = course(s.velocity);
    const double v = norm({s.velocity.x, s.velocity.y, 0});
    const double away = distance(o.centre, s.position);
    const double outwards = bearing(o.centre, s.position);
    // On the circle fly along it; off the circle blend towards the centre or away from it.
    const double aim = std::atan((away - o.radius) / (0.35 * o.radius + 4 * v));
    const double wanted = outwards + sign * (kPi / 2 + aim);
    Sideways turn = towards(s, wanted, track, Side::shortest, std::min(1.1, 1.25 * model_.bank));
    const double curve = v * v / std::max(o.radius, away);
    if (std::abs(away - o.radius) < 0.5 * o.radius) turn.acceleration += sign * curve * std::cos(aim);
    return turn;
}

double Pilot::usableLoad(const State& s, const Autopilot& ap) const
{
    const double sensible = std::max(1.15, 0.85 * std::pow(s.calibrated / model_.minSpeed, 2));
    return std::max(1.05, std::min(0.95 * ap.availableLoad(s), sensible));
}

Demand Pilot::flyHardTurn(const State& s, const HardTurn& t, const Autopilot& ap, double dt)
{
    const double heading = course(s.airVelocity);
    const double left = std::abs(wrapPi(t.heading - heading));
    const double usable = std::min(t.load, usableLoad(s, ap));
    // Roll out early: the turn goes on while the wings come back to level.
    const double bank = std::acos(1 / usable);
    const double rate = kGravity * std::tan(bank) / s.airspeed;
    const bool rightWay = (t.side == Side::right) == (wrapPi(t.heading - heading) > 0);
    if (rightWay && left < rate * (0.6 * bank / (0.7 * model_.rollRate) + 0.4)) {
        say(text("turn finished, heading %03d", degrees(t.heading)));
        become(Cruise{t.heading, Side::shortest});
    }
    phase_ = text("pulling %.1f g", s.load);

    Demand d = cruise(s, ap, {0, 0}, dt); // the speed may go, the altitude stays
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double carry = dot(d.lift, upOf(path));
    const double side = kGravity * std::sqrt(std::max(0.0, usable * usable - std::pow(carry / kGravity, 2)));
    d.lift = rightOf(path) * (t.side == Side::right ? side : -side) + upOf(path) * carry;
    d.maxRollRate = 0.8 * model_.rollRate;
    d.loadOnset = 0.6 * model_.maxLoad;
    d.afterburner = model_.afterburner;
    return d;
}

// ---------------------------------------------------------------------------------------------------- slow company

bool Pilot::tooSlow(const State& s, const Traffic& t) const
{
    return t.surface || norm(t.velocity) < (overhead_.on ? 1.1 : 0.95) * tasFor(s, model_.minSpeed);
}

bool Pilot::staysOverhead(const State& s, const Traffic& t, double above, double dt)
{
    constexpr double kPatience = 10; // s, so that a moment at the top of a loop does not count
    const bool slow = tooSlow(s, t), fresh = overhead_.target != t.id;
    overhead_.doubt = slow == overhead_.on ? 0 : overhead_.doubt + dt;
    if (slow == overhead_.on && !fresh) return slow;
    if (!fresh && !t.surface && overhead_.doubt < kPatience) return overhead_.on;
    overhead_ = {t.id, slow, 0, 0, t.position.alt};
    if (slow) {
        // A good look from above, slow enough for a small circle. Altitude and speed can still be changed by command.
        altitude_ = std::max(t.position.alt, s.position.alt - s.heightAboveGround) + std::max(1000.0, above);
        speed_ = std::min(1.5 * model_.minSpeed, model_.cruiseSpeed);
        say((t.surface ? "circling over " : "too slow to fly with, circling over ") + t.id);
    }
    return slow;
}

Demand Pilot::circleOver(const State& s, const Traffic& t, const std::vector<Traffic>& traffic, const std::string& ownId,
                         const Autopilot& ap, double dt)
{
    // Several over the same one stay 300 m above each other, in the order of their names.
    int rank = 0;
    for (const Traffic& other : traffic) rank += other.circling == t.id && other.id < ownId;
    altitude_ += 300.0 * (rank - overhead_.rank) + t.position.alt - overhead_.targetAltitude;
    altitude_ = clamp(altitude_, s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
    overhead_.rank = rank;
    overhead_.targetAltitude = t.position.alt;

    const Vec3 drift{t.velocity.x, t.velocity.y, 0};
    const double radius = std::max(1000.0, 1.35 * turnRadius(tasFor(s, speed_) + norm(drift), model_.bank));
    const double away = distance(s.position, t.position);
    phase_ = away < 1.5 * radius ? "circling over " + t.id : text("%.1f km from %s", away / 1000, t.id.c_str());
    // The circle moves along with the target.
    State seen = s;
    seen.velocity = s.velocity - drift;
    const double keep = speed_;
    if (away > 4 * radius) speed_ = std::max(speed_, model_.cruiseSpeed);
    const Demand d = cruise(s, ap, flyOrbit(seen, {t.position, radius, true}), dt);
    speed_ = keep;
    return d;
}

Vec3 Pilot::apart(const State& s, const std::vector<Traffic>& traffic, const std::string& ownId) const
{
    constexpr double kNear = 20; // m, less than the closest place in a formation
    const std::string flown = leader(), team = group();
    const Vec3 path = pathOf(s);
    Vec3 push;
    for (const Traffic& t : traffic) {
        if (t.id == ownId || t.leader == ownId || !t.settled) continue; // the leader of a formation is not the one to give way
        const bool mate = t.id == flown || (!flown.empty() && !t.leader.empty()) || (!team.empty() && t.group == team);
        if (!mate) continue;
        const Vec3 gap = offsetNed(s.position, t.position), motion = t.velocity - s.velocity;
        if (norm(gap) > 500) continue;
        const double when = clamp(-dot(gap, motion) / std::max(1.0, dot(motion, motion)), 0, 4);
        const Vec3 pass = across(gap + motion * when, path);
        const double miss = norm(gap + motion * when);
        if (miss > kNear) continue;
        const Vec3 away = norm(pass) > 3 ? normalized(pass) * -1 : upOf(path) * (ownId < t.id ? -1.0 : 1.0);
        push = push + away * (2 * (kNear - miss) / std::pow(std::max(0.8, when), 2));
    }
    const double most = model_.maxLoad > 4 ? 9 : 2.5;
    return norm(push) > most ? push * (most / norm(push)) : push;
}

// Returns how fast the place moves relative to the leader: right, behind, above.
Vec3 Pilot::changePlaces(Formation& f, const std::vector<Traffic>& traffic, const std::string& ownId, double dt) const
{
    if (!f.shift) return {};
    f.shiftTime += dt;
    // Everybody waits until nobody is at an earlier step.
    int rank = 0;
    bool wait = f.shiftTime < 0.5;
    for (const Traffic& t : traffic) {
        if (t.id == ownId || t.leader != f.leader) continue;
        rank += t.id < ownId;
        wait = wait || (t.shift > 0 && t.shift < f.shift);
    }
    if (f.shift == 1 && f.layer == 0) f.layer = (rank % 2 ? 1 : -1) * 35.0 * (rank / 2 + 1);
    const Vec3 to = f.shift == 1 ? Vec3{f.from.x, f.from.y, f.from.z + f.layer}
                  : f.shift == 2 ? Vec3{f.right, f.behind, f.from.z + f.layer} : Vec3{f.right, f.behind, f.above};
    const Vec3 left = to - f.at;
    const double far = norm(left), pace = std::min({f.shift == 2 ? 12.0 : 6.0, 1.5 * std::sqrt(far) + 0.3, 3 * f.shiftTime});
    if (far < 0.5) {
        f.at = to;
        if (!wait) {
            f.shift = (f.shift + 1) % 4;
            f.shiftTime = 0;
        }
        return {};
    }
    const Vec3 velocity = left * (pace / far);
    f.at = f.at + velocity * dt;
    return velocity;
}

std::optional<Demand> Pilot::flyFormation(const State& s, Formation& f, const std::vector<Traffic>& traffic,
                                          const std::string& ownId, const Autopilot& ap, double dt)
{
    const Traffic* leader = nullptr;
    for (const Traffic& t : traffic)
        if (t.id == f.leader) leader = &t;
    if (!leader) {
        say(f.leader + " is gone, holding course");
        altitude_ = clamp(s.position.alt, s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
        become(Cruise{wrap2Pi(course(s.airVelocity)), Side::shortest});
        return {};
    }
    if (!f.rope && leader->figure == Traffic::Figure::none && staysOverhead(s, *leader, f.above, dt)) {
        f.close = false;
        return circleOver(s, *leader, traffic, ownId, ap, dt);
    }

    // In a loop or a barrel roll the whole formation turns with the leader, not with the horizon.
    const bool together = leader->figure == Traffic::Figure::together && f.close && model_.aerobatic;
    if (leader->figure != Traffic::Figure::none && !together) {
        if (f.lost == false) altitude_ = std::max(s.position.alt, s.position.alt - s.heightAboveGround + 2 * floor_);
        f.lost = true;
        f.close = false;
        phase_ = "waiting until " + leader->id + " is finished";
        speed_ = clamp(speed_, 1.2 * model_.minSpeed, model_.cruiseSpeed);
        return cruise(s, ap, {0, 0}, dt);
    }
    f.lost = false;

    // The place, and how it moves: it turns with the leader.
    const Vec3 ahead = together ? normalized(leader->velocity) : normalized({leader->velocity.x, leader->velocity.y, 0});
    const Vec3 right = together ? normalized(cross(ahead, leader->up), rightOf(ahead)) : Vec3{-ahead.y, ahead.x, 0};
    const Vec3 above = cross(right, ahead);
    const Vec3 change = f.rope ? Vec3{} : changePlaces(f, traffic, ownId, dt);
    const Vec3 at = f.shift ? f.at : Vec3{f.right, f.behind, f.above};
    const Vec3 arm = right * at.x - ahead * at.y + above * at.z;
    const double leaderSpeed = std::max(30.0, norm({leader->velocity.x, leader->velocity.y, 0}));
    const double turning = dot(leader->acceleration, right) / leaderSpeed; // rad/s
    const Vec3 spin = together ? leader->spin : Vec3{0, 0, turning};
    const Vec3 slotVelocity = leader->velocity + cross(spin, arm) + right * change.x - ahead * change.y + above * change.z;
    const Vec3 slotAcceleration = leader->acceleration + cross(spin, cross(spin, arm));
    const Vec3 gap = offsetNed(s.position, leader->position) + arm;
    const double away = norm(gap);

    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double lined = dot(normalized(s.velocity), normalized(slotVelocity));
    const bool agile = model_.maxLoad > 4;
    const double near = agile ? 1200 : 2500;
    if (!f.close && away < near && lined > 0.8) f.close = true;
    if (f.close && !f.rope && (away > 1.6 * near || lined < 0.4)) f.close = false;

    // Closing speed that can still be taken off in time.
    const double brake = agile ? 1.2 : 0.35;
    const double along = dot(gap, normalized(slotVelocity));
    const double closing = std::copysign(std::min(0.18 * std::abs(along), std::sqrt(brake * std::abs(along))), along);
    const double groundAlong = dot(s.velocity, normalized(slotVelocity));
    double airspeed = s.airspeed + (dot(slotVelocity, normalized(slotVelocity)) + closing - groundAlong);
    airspeed += (agile ? 2.0 : 5.0) * dot(slotAcceleration, normalized(slotVelocity));
    const double slowest = tasFor(s, 1.05 * model_.minSpeed), fastest = tasFor(s, model_.maxSpeed);

    if (!f.close) {
        phase_ = text("joining, %.1f km to go", away / 1000);
        // Fly to where the place will be, not to where it is.
        const double own = std::max(norm(s.velocity), 1.0);
        double time = away / own;
        for (int i = 0; i < 3; ++i) time = std::min(300.0, norm(gap + slotVelocity * time) / (1.1 * own));
        const Vec3 aim = gap + slotVelocity * time;
        altitude_ = clamp(s.position.alt - gap.z, s.position.alt - s.heightAboveGround + floor_, model_.ceiling);
        const double wanted = std::atan2(aim.y, aim.x);
        const double keep = speed_;
        speed_ = clamp(std::max(model_.cruiseSpeed, 1.15 * leaderSpeed * s.calibrated / s.airspeed), 1.1 * model_.minSpeed, 0.95 * model_.maxSpeed);
        if (away < 3 * near && lined > 0.7) speed_ = clamp(airspeed * s.calibrated / s.airspeed, 1.05 * model_.minSpeed, model_.maxSpeed);
        Demand d = cruise(s, ap, towards(s, wanted, course(s.velocity), Side::shortest, model_.bank), dt);
        speed_ = keep;
        return d;
    }

    if (together) {
        // Not so stiff that the wings run out of strength, and with the head where the leader has it.
        phase_ = away < 30 ? "in position, turning with " + leader->id : text("%.0f m from position", away);
        const double stiff = 0.5;
        Vec3 pull = gap * (stiff * stiff);
        if (norm(pull) > 12) pull = pull * (12 / norm(pull));
        Demand d = hold(s, push_ + slotAcceleration + pull + (slotVelocity - s.velocity) * (1.8 * stiff), leader->up, false);
        d.airspeed = clamp(airspeed + 2 * dot(slotAcceleration, normalized(slotVelocity)), 0.6 * slowest, fastest);
        d.afterburner = model_.afterburner && airspeed - s.airspeed > 4;
        altitude_ = s.position.alt;
        climb_ = 0;
        return d;
    }
    phase_ = f.rope ? "on the rope behind " + leader->id : f.shift ? "changing places" : away < 30 ? "in position" : text("%.0f m from position", away);
    altitude_ = s.position.alt - gap.z;
    speed_ = clamp(leaderSpeed * s.calibrated / s.airspeed, model_.minSpeed, model_.maxSpeed);
    // Steer the position like a spring with a damper, on top of the leader's own acceleration.
    const double stiff = agile ? 0.45 : 0.22;
    Vec3 pull = gap * (stiff * stiff);
    const double soft = agile ? 6.0 : 1.2;
    if (norm(pull) > soft) pull = pull * (soft / norm(pull));
    Vec3 wanted = slotAcceleration + pull + (slotVelocity - s.velocity) * (1.8 * stiff);
    wanted = across(wanted + push_, path);
    Vec3 lift = wanted - across({0, 0, kGravity}, path);

    // The same limits as in ordinary flight, with some more bank to follow the leader's turns.
    const Vec3 up = upOf(path), side = rightOf(path);
    const double carry = clamp(dot(lift, up), 0.4 * kGravity, 0.8 * model_.maxLoad * kGravity);
    const double bank = std::min(agile ? 1.3 : 0.75, std::acos(clamp(1.1 / std::max(1.11, ap.availableLoad(s)), 0.0, 1.0)));
    const double most = carry * std::tan(bank);
    Demand d;
    d.lift = side * clamp(dot(lift, side), -most, most) + up * carry;
    d.maxRollRate = 0.6 * model_.rollRate;
    d.loadOnset = std::max(0.4, 0.3 * model_.maxLoad);
    // On a rope that hangs loose: slow down before the jerk gets hard.
    d.brakes = f.rope && along < -1.5 && groundAlong > norm(slotVelocity) - 0.3;
    // Whoever has a flight of its own does not shut the throttle in front of it.
    if (followed_) airspeed = std::max(airspeed, s.airspeed - 5);
    d.airspeed = clamp(airspeed, slowest, fastest);
    d.afterburner = model_.afterburner && airspeed - s.airspeed > 20;
    climb_ = 0;
    return d;
}

// ---------------------------------------------------------------------------------------------------- aerobatics

Demand Pilot::flyAerobatics(const State& s, Aerobatics& a, const Autopilot& ap, double dt)
{
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double v = s.airspeed;
    a.stageTime += dt;

    const auto next = [&](int stage) {
        a.stage = stage;
        a.stageTime = 0;
        a.turned = 0;
        a.lastPath = path;
        a.lastRoll = s.roll;
    };
    const auto finish = [&](double heading) {
        say(a.rescue ? "flying normally again" : text("%s finished", toString(a.figure)));
        const double altitude = s.position.alt;
        const bool back = endsAtEntry(a.figure);
        altitude_ = clamp(back ? a.entryAltitude : altitude, altitude - s.heightAboveGround + 2 * floor_, model_.ceiling);
        // The rest of a sequence, unless this one took too much height.
        const std::vector<Figure> rest = a.next;
        const double sign = a.sign;
        become(Cruise{wrap2Pi(heading), Side::shortest});
        if (!rest.empty())
            if (const Reply reply = flyFigures(rest, sign > 0); !reply.accepted) say("the rest is off: " + reply.message);
        return cruise(s, ap, towards(s, heading, course(s.airVelocity), Side::shortest, model_.bank), dt);
    };

    if (a.stage == 0) {
        // Level and fast enough first.
        const double keepSpeed = speed_;
        const double keepAltitude = altitude_;
        const double entry = entrySpeed(a.figure);
        const bool slowEntry = entersSlowly(a.figure);
        if (a.stageTime <= dt) a.lastPath = path;
        speed_ = entry * 1.03;
        altitude_ = a.entryAltitude;
        Demand d = cruise(s, ap, towards(s, course(a.lastPath), course(s.airVelocity), Side::shortest, model_.bank), dt);
        speed_ = keepSpeed;
        altitude_ = keepAltitude;
        d.afterburner = model_.afterburner;
        const bool fast = s.calibrated > 0.98 * entry || s.mach > 0.98 * model_.maxMach;
        const bool slow = !slowEntry || s.calibrated < 1.25 * entry;
        phase_ = fast ? "slowing down for the entry" : "speeding up for the entry";
        if (fast && slow && std::abs(s.roll) < 0.1 && std::abs(s.velocity.z) < 6) {
            a.ahead = normalized({s.airVelocity.x, s.airVelocity.y, 0});
            a.across = rightOf(a.ahead);
            a.entrySpeed = v;
            // With others behind, a rounder figure: they need strength in reserve to keep their places.
            const bool gently = followed_ && canBeFollowed(a.figure);
            a.entryRate = (std::min((gently ? 0.85 : 1.0) * entryLoad(a.figure), 0.9 * ap.availableLoad(s)) - 1) * kGravity / v;
            next(1);
            if (isScripted(a.figure)) beginScript(s, a);
        } else if (a.stageTime > 120) {
            say(text("cannot reach the entry speed for a %s", toString(a.figure)));
            return finish(course(s.airVelocity));
        }
        return d;
    }

    if (isScripted(a.figure)) {
        if (const auto d = flyScript(s, a, ap, dt)) return *d;
        return finish(course(s.airVelocity));
    }

    // How far the flight path has turned in this stage: pulling up counts, falling back does not.
    a.turned += dot(cross(a.across, a.lastPath), path) * (a.figure == Figure::splitS ? -1 : 1);
    a.lastPath = path;
    const bool pullingUp = a.stage == 1 && a.figure != Figure::splitS;
    if (s.calibrated < 0.4 * model_.minSpeed || (pullingUp && a.turned < -0.3)) {
        say(text("%s abandoned, too slow", toString(a.figure)));
        altitude_ = clamp(s.position.alt, s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
        become(Cruise{wrap2Pi(std::atan2(a.ahead.y, a.ahead.x)), Side::shortest});
        return cruise(s, ap, {0, 0}, dt);
    }

    Demand d;
    d.holdVertical = false;
    d.maxRollRate = 0.8 * model_.rollRate;
    d.loadOnset = 0.5 * model_.maxLoad;
    // Full power going up; coming down gravity does the work.
    const bool down = path.z > 0.1;
    d.afterburner = model_.afterburner && !down && !(followed_ && canBeFollowed(a.figure));
    d.airspeed = down ? a.entrySpeed : 2 * a.entrySpeed;
    if (followed_ && !down && canBeFollowed(a.figure) && !model_.afterburner) d.throttle = 0.88 * model_.dryThrottle;
    // Some power on the way down as well: with the leader at idle, those behind have nothing left to close and run into it.
    if (followed_ && down && canBeFollowed(a.figure)) d.throttle = 0.65 * model_.dryThrottle;
    const Vec3 weightless = -across({0, 0, kGravity}, path);

    // Pull in the vertical plane of the entry. `side` is the direction that is to the pilot's right with the lift up.
    const auto pull = [&](const Vec3& side) {
        const Vec3 towardsCentre = normalized(cross(side, path));
        // The pitch rate of the entry, eased off as the speed drops so that the top of a loop is round and not a stall.
        const double rate = a.entryRate * std::sqrt(clamp(a.entrySpeed / v, 0.7, 2.0));
        const double drift = dot(path, a.across);
        d.lift = weightless + towardsCentre * (v * rate) - a.across * (0.8 * v * drift);
    };
    // Roll upright, aiming the flight path along `aim` meanwhile.
    const auto rollOut = [&](const Vec3& aim) {
        d.lift = weightless + across(aim - path, path) * (1.0 * v);
        const Vec3 up = upOf(path);
        // While inverted, unload and roll instead of pulling the wrong way.
        if (dot(-s.down, up) < 0.3) {
            d.rollByRate = true;
            d.rollRate = a.sign * 0.6 * model_.rollRate;
            d.load = clamp(dot(d.lift, normalized(across(-s.down, path))) / kGravity, -0.5, 1);
        }
        d.holdVertical = true;
        return dot(-s.down, up) > 0.97;
    };

    const double heading = std::atan2(a.ahead.y, a.ahead.x);
    switch (a.figure) {
    case Figure::loop:
        phase_ = a.turned < kPi ? "pulling up" : "coming down";
        pull(a.across);
        if (a.turned > 2 * kPi - 0.12) return finish(heading);
        break;

    case Figure::immelmann:
        if (a.stage == 1) {
            phase_ = "pulling up";
            pull(a.across);
            if (a.turned > kPi - 0.06) next(2);
        } else {
            phase_ = "rolling upright";
            if (rollOut(-a.ahead) || a.stageTime > 12) return finish(heading + kPi);
        }
        break;

    case Figure::splitS:
        d.airspeed = a.entrySpeed;
        d.afterburner = false;
        if (a.stage == 1) {
            phase_ = "rolling inverted";
            const double angle = std::acos(clamp(dot(-s.down, upOf(path)), -1, 1));
            d.rollByRate = true;
            d.load = 0.7 * std::cos(angle);
            // Slow the roll so that it stops upside down.
            d.rollRate = a.sign * std::min(0.6 * model_.rollRate, std::sqrt(1.2 * model_.rollAccel * std::max(0.0, kPi - angle)) + 0.05);
            if (angle > kPi - 0.12) next(2);
        } else {
            phase_ = "pulling through";
            pull(-a.across);
            // On the way down there is speed to spare: pull what the wings give, or the figure gets very tall.
            const double load = std::min(model_.aerobaticLoad, 0.8 * ap.availableLoad(s));
            d.lift = normalized(cross(-a.across, path)) * (load * kGravity) - a.across * (0.8 * v * dot(path, a.across));
            if (a.turned > kPi - 0.10) return finish(heading + kPi);
        }
        break;

    case Figure::halfCubanEight:
        if (a.stage == 1) {
            phase_ = "pulling up";
            pull(a.across);
            if (a.turned > 1.25 * kPi - 0.05) next(2);
        } else {
            phase_ = "diving out";
            const double slope = 40 * kDeg;
            const bool upright = rollOut(-a.ahead * std::cos(slope) + Vec3{0, 0, std::sin(slope)});
            // Start the pull-out so that it ends at the entry altitude.
            const double radius = v / std::max(0.05, a.entryRate);
            const double angle = std::asin(clamp(path.z, 0, 1));
            if (upright && s.position.alt - a.entryAltitude < 1.15 * radius * (1 - std::cos(angle)) + 0.5 * s.velocity.z) next(3);
        }
        if (a.stage == 3) {
            phase_ = "pulling out";
            d.holdVertical = true;
            pull(-a.across);
            if (path.z < 0.05) return finish(heading + kPi);
        }
        break;

    case Figure::barrelRoll: {
        // The flight path runs around a cone whose axis lies to the side of the entry direction.
        phase_ = "rolling round";
        const double cone = 18 * kDeg;
        const double load = std::min(0.75 * model_.aerobaticLoad, 3.8);
        const double rate = (load - 1) * kGravity / (v * std::sin(cone));
        a.lastRoll += rate * dt; // used here as the angle around the cone
        if (a.stageTime <= dt) a.lastRoll = 0;
        const double angle = a.lastRoll;
        const Vec3 axis = rotated(a.ahead, kUp, -a.sign * cone);
        const Vec3 out = -rightOf(axis) * a.sign, up = upOf(axis);
        const auto around = [&](double at) { return axis * std::cos(cone) + (out * std::cos(at) + up * std::sin(at)) * std::sin(cone); };
        const Vec3 aim = around(angle);
        const Vec3 along = normalized(up * std::cos(angle) - out * std::sin(angle));
        d.lift = weightless + across(along * (v * std::sin(cone) * rate) + (aim - path) * (0.9 * v), path);
        if (angle > 2 * kPi) return finish(heading);
        break;
    }

    case Figure::aileronRoll:
        if (a.stage == 1) {
            phase_ = "raising the nose";
            const double climb = std::asin(clamp(-path.z, -1, 1));
            d.lift = weightless + upOf(path) * (0.5 * a.entryRate * v);
            if (climb > 10 * kDeg) next(2);
        } else {
            phase_ = "rolling";
            const double rate = s.rates.x * std::cos(s.alpha) + s.rates.z * std::sin(s.alpha);
            a.lastRoll = a.stageTime <= dt ? 0 : a.lastRoll + a.sign * rate * dt;
            const double left = 2 * kPi - a.lastRoll;
            d.rollByRate = true;
            d.load = 0.35 + 0.3 * std::cos(a.lastRoll);
            d.rollRate = a.sign * clamp(std::sqrt(1.2 * model_.rollAccel * std::max(0.0, left)), 0.1, 0.7 * model_.rollRate);
            if (left < 0.15) return finish(heading);
        }
        break;

    case Figure::wingover: {
        // Up, over the side and back down the other way, on a smooth curve.
        phase_ = "over the top";
        const double duration = 1.1 * kPi * a.entrySpeed / (kGravity * std::tan(55 * kDeg)) * 0.75;
        const auto along = [&](double t) {
            const double x = clamp(t / duration, 0, 1);
            const double turn = kPi * x * x * (3 - 2 * x);
            const double climb = 32 * kDeg * std::sin(2 * kPi * x);
            const Vec3 level = rotated(a.ahead, kUp, -a.sign * turn);
            return level * std::cos(climb) + kUp * std::sin(climb);
        };
        const Vec3 now = along(a.stageTime), soon = along(a.stageTime + 0.1);
        d.airspeed = a.entrySpeed;
        d.lift = weightless + across((soon - now) * (v / 0.1) + (now - path) * (0.7 * v), path);
        if (a.stageTime > duration) return finish(heading + kPi);
        break;
    }
    default: break; // the others are scripts
    }
    if (a.stageTime > 90) {
        say(text("%s abandoned", toString(a.figure)));
        become(Cruise{wrap2Pi(course(s.airVelocity)), Side::shortest});
    }
    return d;
}

// ---------------------------------------------------------------------------------------------------- mock fights

// From 0 to 1, always the same for the same name.
static double skill(const std::string& name)
{
    std::uint32_t hash = 2166136261u;
    for (const char c : name) hash = (hash ^ std::uint8_t(c)) * 16777619u;
    return ((hash >> 8) % 1000) / 999.0;
}

Demand Pilot::flyDuel(const State& s, Duel& duel, const std::vector<Traffic>& traffic, const std::string& ownId,
                      const Autopilot& ap, double dt)
{
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double v = s.airspeed;
    if (!duel.arena) duel.arena = s.position;
    duel.chosen += dt;

    const bool visiting = duel.tactic == Tactic::intercept || duel.tactic == Tactic::identify; // nobody is anybody's prey
    const auto isRival = [&](const std::string& id) {
        return std::find(duel.rivals.begin(), duel.rivals.end(), id) != duel.rivals.end();
    };
    const auto angle = [](const Vec3& a, const Vec3& b) { return std::acos(clamp(dot(normalized(a), normalized(b)), -1, 1)); };

    // Who is behind, and who is worth going after?
    const Traffic *threat = nullptr, *target = nullptr;
    double worst = 0, best = 1e9;
    bool anyone = false;
    for (const Traffic& t : traffic) {
        if (!isRival(t.id)) continue;
        anyone = true;
        const Vec3 gap = offsetNed(s.position, t.position);
        const double range = norm(gap);
        const double offMyNose = angle(gap, path), offItsNose = angle(-gap, t.velocity);
        const bool same = t.id == duel.threat;
        if (duel.defend && !visiting && !t.surface && (duel.onTail < 3 || same) && range < (same ? 2500 : 1500) && offItsNose < (same ? 0.8 : 0.45) && offMyNose > 1.4) {
            const double danger = 1 / (range + 300) / (0.3 + offItsNose);
            if (danger > worst) worst = danger, threat = &t;
        }
        if (duel.attack && (duel.only.empty() || duel.only == t.id)) {
            double cost = range / 1500 + 1.5 * offMyNose;
            for (const Traffic& other : traffic)
                if (other.chasing == t.id && !isRival(other.id)) cost += 1.5; // leave it to the others
            if (t.id == duel.target) cost -= duel.chosen < 8 ? 100 : 2; // do not dither
            if (cost < best) best = cost, target = &t;
        }
    }
    if (!anyone) {
        say("nobody left, levelling off");
        levelOff();
        return cruise(s, ap, {0, 0}, dt);
    }
    if (threat && threat->id != duel.threat) say(threat->id + " is behind me, breaking");
    if (!threat && !duel.threat.empty()) say("shook off " + duel.threat);
    if (!threat || threat->id != duel.threat) duel.defending = 0;
    duel.threat = threat ? threat->id : "";
    if (threat) duel.defending += dt, target = nullptr;
    const std::string wanted = target ? target->id : "";
    if (wanted != duel.target) {
        duel.target = wanted;
        duel.onTail = duel.chosen = 0;
        duel.leaving = false;
    }
    if (target && !duel.defend && staysOverhead(s, *target, 0, dt)) return circleOver(s, *target, traffic, ownId, ap, dt);
    // Who turns worse than the other one had better not try: come from above and leave again.
    if (duel.defend && !duel.tactic && target && target->turnRate > 0 && model_.turnRate() < 0.9 * target->turnRate) {
        say(target->id + " turns better, using height and speed");
        begin(duel, Tactic::energyFight, true);
    }
    if (duel.tactic) {
        if (duel.byItself && !target) duel.tactic.reset();
        else if (const auto d = flyTactic(s, duel, traffic, ownId, ap, dt)) return *d;
    }
    double height = s.heightAboveGround;

    const double cruiseTas = tasFor(s, model_.cruiseSpeed);
    const double fighting = model_.aerobatic ? std::max(model_.cruiseSpeed, 0.95 * model_.aerobaticSpeed) : 1.1 * model_.cruiseSpeed;
    double speed = tasFor(s, fighting);
    Vec3 aim = path;           // where to point the flight path
    double effort = 0.8;       // part of the airframe limit to use
    if (threat) {
        // Turn into the one behind so that it flies past; every few seconds the other way or the other height.
        phase_ = "breaking away from " + threat->id;
        const Vec3 gap = offsetNed(s.position, threat->position);
        const Vec3 right = rightOf(path);
        double side = dot(gap, right) >= 0 ? 1 : -1;
        const int beat = int(duel.defending / 7);
        if (beat % 3 == 2) side = -side;
        const double climb = beat % 2 == 0 ? -0.15 : 0.45;
        const bool slow = s.calibrated < 1.5 * model_.minSpeed;
        aim = normalized(right * side + path * 0.15 + kUp * (slow ? -0.35 : climb));
    } else if (target && tooSlow(s, *target)) {
        // Nobody can stay behind this one: fly low over it, go on for a while, turn round and come back.
        const Vec3 gap = offsetNed(s.position, target->position);
        const double range = std::hypot(gap.x, gap.y), room = std::max(4000.0, 2.5 * turnRadius(v, 1.2));
        if (target->surface) height = std::min(height, gap.z); // there may be a hill below it
        if (!duel.leaving && (range < 400 || (range < 0.6 * room && angle({gap.x, gap.y, 0}, {path.x, path.y, 0}) > 1.0))) {
            if (range < 400) say("passed over " + target->id);
            duel.leaving = true;
        } else if (duel.leaving && range > room) {
            duel.leaving = false;
        }
        phase_ = (duel.leaving ? "turning back to " : "low pass over ") + target->id;
        aim = duel.leaving ? normalized({path.x, path.y, 0}, path) + kUp * 0.15
                           : normalized(gap + target->velocity * (range / std::max(v, 1.0)), path);
        aim = normalized(aim, path);
    } else if (target) {
        const Vec3 gap = offsetNed(s.position, target->position);
        const double range = norm(gap);
        const Vec3 heading = normalized(target->velocity);
        const double itsSpeed = norm(target->velocity);
        const double closing = -dot(gap, target->velocity - s.velocity) / std::max(range, 1.0);
        // Far away cut the corner; close in go for the place behind it.
        const double lead = clamp((range - 3 * duel.distance) / 4000, 0, 1) * range / std::max(v, 1.0) * 0.6;
        const Vec3 place = gap + target->velocity * lead - heading * std::min(duel.distance, 0.5 * range);
        aim = normalized(place, path);
        const double along = range - duel.distance;
        speed = clamp(itsSpeed + std::min(0.12 * along, 60.0), 0.7 * itsSpeed, tasFor(s, 0.95 * model_.maxSpeed));
        if (range > 6000) speed = std::max(speed, 1.1 * cruiseTas);
        // A tight turn wants the speed at which the wings can use all their strength, not more.
        if (angle(aim, path) > 0.4) speed = std::min(speed, tasFor(s, fighting));
        if (range < 1500 && angle(gap, heading) < 1.0 && closing > 0.12 * std::max(0.0, along) + 40) {
            // Too fast to stay behind: trade the speed for height and come down again.
            aim = normalized(aim + kUp * 0.5);
            phase_ = "yo-yo over " + target->id;
        } else {
            phase_ = text("%.1f km from %s", range / 1000, target->id.c_str());
        }
        const bool behind = range < 3 * duel.distance && angle(gap, path) < 0.45 && angle(gap, heading) < 0.8;
        const double before = duel.onTail;
        duel.onTail = behind ? duel.onTail + dt : std::max(0.0, std::min(duel.onTail, 3.0) - dt);
        if (before < 3 && duel.onTail >= 3) say("on the tail of " + target->id);
        if (behind) phase_ = "on the tail of " + target->id;
        effort = 0.85;
    } else {
        // Nobody close: go on fast and level, turning back when the arena is left behind.
        phase_ = "looking around";
        aim = normalized({path.x, path.y, clamp(0.002 * (s.position.alt - duel.arena->alt), -0.3, 0.3)}, path);
        effort = 0.4;
    }
    if (!target) {
        const Vec3 back = offsetNed(s.position, *duel.arena);
        const Vec3 flat{back.x, back.y, 0};
        if (norm(flat) > 12000) aim = normalized(aim + normalized(flat) * 0.8, path);
    }

    return steer(s, aim, speed, effort, height, duel.arena->alt, duel.tired, traffic, ownId, ap, dt);
}

// Points the flight path at `aim` within what the airframe, the ground and the others allow.
Demand Pilot::steer(const State& s, Vec3 aim, double speed, double effort, double height, double middle, double& tired,
                    const std::vector<Traffic>& traffic, const std::string& ownId, const Autopilot& ap, double dt)
{
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double v = s.airspeed;
    // The deck and the top of the arena.
    const double deck = 4 * floor_, top = std::min(0.75 * model_.ceiling, middle + 2500);
    const double soon = height - 5 * std::max(0.0, s.velocity.z); // where this descent leads
    if (soon < 3 * deck) aim.z = std::min(aim.z, clamp((soon - deck) / (3 * deck), -0.5, 1.0));
    const double peak = s.position.alt + 5 * std::max(0.0, -s.velocity.z);
    if (peak > top - 500) aim.z = std::max(aim.z, clamp((peak - top) / 800, -0.4, 0.5));
    // Too fast for the airframe: nose up.
    const double share = std::max(s.calibrated / model_.maxSpeed, s.mach / model_.maxMach);
    if (share > 0.83) {
        aim.z = std::min(aim.z, clamp(8 * (0.95 - share), -0.3, 1.0));
        effort = std::max(effort, 0.8);
    }
    if (!model_.aerobatic) aim.z = clamp(aim.z, -0.2, 0.2);
    // No speed, no turning: nose down first.
    if (s.calibrated < 1.25 * model_.minSpeed && height > 2 * deck) aim.z = std::max(aim.z, 0.25);
    aim = normalized(aim, path);

    // Some pull harder than others, and nobody keeps it up for long. Without this, equals would circle for ever.
    tired = clamp(tired + (s.load > 0.55 * model_.maxLoad ? dt / 25 : -dt / 15), 0, 1);
    effort *= (0.65 + 0.35 * skill(ownId)) * (1 - 0.3 * tired);
    const double limit = std::min(std::max(1.5, effort * model_.maxLoad), effort * usableLoad(s, ap) / 0.8) * kGravity;
    const double off = angleBetween(aim, path);
    Vec3 across_ = across(aim, path);
    if (norm(across_) < 0.05 && off > 1.5) across_ = rightOf(path); // straight behind: any side will do
    const Vec3 weightless = -across({0, 0, kGravity}, path);
    Vec3 lift = weightless + normalized(across_, rightOf(path)) * std::min(0.9 * v * off, limit);

    // The shortest way to somebody below or behind may be to pull through on the back. Without the height for that, go round
    // with the wings the right way up instead.
    const double room = height - recoveryLoss(s) - 0.6 * floor_;
    const double low = clamp(1 - room / deck, 0, 1) * clamp(s.velocity.z / 20, 0, 1);
    if (low > 0) {
        const Vec3 up = upOf(path);
        const double least = limit * (1.7 * low - 1); // from anything goes to mostly up
        lift = lift + up * std::max(0.0, least - dot(lift, up));
    }

    // Nobody wants to touch. This goes before everything else.
    const double bubble = std::exchange(bubble_, 220);
    for (const Traffic& t : traffic) {
        const Vec3 gap = offsetNed(s.position, t.position), motion = t.velocity - s.velocity;
        if (t.id == ownId || norm(gap) < 1 || norm(gap) > 3000) continue;
        const double when = clamp(-dot(gap, motion) / std::max(1.0, dot(motion, motion)), 0, 5);
        const Vec3 pass = gap + motion * when;
        const double miss = norm(pass);
        if (miss > bubble) continue;
        const Vec3 fallback = t.id < ownId ? kUp : -kUp;
        const Vec3 away = normalized(across(miss > 15 ? -pass : fallback, path), upOf(path));
        const double urgency = clamp(1.3 * (1 - miss / bubble) + (when < 2.5 ? 0.4 : 0), 0, 1);
        lift = lift * (1 - urgency) + (weightless + away * limit) * urgency;
        phase_ = "keeping clear of " + t.id;
    }
    if (norm(lift) > limit) lift = lift * (limit / norm(lift));
    // What is not built for aerobatics never rolls on its back, not even to get out of the way.
    if (!model_.aerobatic) lift = lift + upOf(path) * std::max(0.0, 0.6 * kGravity - dot(lift, upOf(path)));

    Demand d;
    d.lift = lift;
    d.maxRollRate = 0.85 * model_.rollRate;
    d.loadOnset = 0.6 * model_.maxLoad;
    d.holdVertical = false;
    d.airspeed = limitedSpeed(s, speed * s.calibrated / v);
    d.afterburner = model_.afterburner && d.airspeed - v > 8;
    altitude_ = clamp(s.position.alt, s.position.alt - height + 2 * floor_, model_.ceiling);
    climb_ = 0;
    return d;
}

// ---------------------------------------------------------------------------------------------------- safety

double Pilot::groundAt(const GeoPoint& point) const { return terrain_ ? terrain_->height(point).value_or(0) : 0; }

double Pilot::groundNear(const State& s) const
{
    double ground = s.position.alt - s.heightAboveGround;
    // Large squares tell little about the ground right here. If only those are known, the smaller ones are on their way.
    if (terrain_ && !terrain_->height(s.position, Terrain::kDetailed)) ground = std::min(ground, std::max(0.0, s.position.alt - 1000));
    return relief_.pull && !model_.glider ? std::max(ground, *relief_.pull) : ground;
}

double Pilot::clearMountains(const State& s, Sideways& turn, double dt)
{
    constexpr double kRemember = 120; // s, enough to turn round to the mountains again after having turned away
    constexpr double kLongClimb = 900; // s
    const double ahead = std::max(relief_.ahead.value_or(-1e9), relief_.far.value_or(-1e9));
    sinceBarrier_ += dt;
    if (ahead >= barrier_ - 30 || (around_ == 0 && sinceBarrier_ > kRemember)) {
        if (around_ == 0 || ahead > barrier_) barrier_ = ahead;
        sinceBarrier_ = 0;
    }
    if (barrier_ < -1e8) return -1e9;
    const double most = 0.98 * model_.ceiling;
    if (around_ == 0 && relief_.climb && s.position.alt < *relief_.climb + 0.9 * floor_ && s.position.alt < most) {
        // It cannot get over that in time. Round to where the ground is lower, and up.
        around_ = relief_.left.value_or(0) < relief_.right.value_or(0) ? -1 : 1;
        circled_ = 0;
        say(barrier_ + floor_ > model_.ceiling ? "these mountains are too high for me, circling" : "mountains ahead, circling up");
    } else if (around_ != 0) {
        const double before = circled_;
        circled_ += dt;
        if (before < kLongClimb && circled_ >= kLongClimb) say("I cannot climb over these mountains, circling here");
        if (s.position.alt >= std::min(barrier_ + 1.8 * floor_, most)) around_ = 0, sinceBarrier_ = 0;
        else turn = {around_ * kGravity * 10, 0.8 * model_.bank}, phase_ = "circling up in front of mountains";
    }
    // Low over the ground is fine if that is what was asked for. Over what is in the way they keep twice that height.
    const bool needed = barrier_ + floor_ > altitude_ + 1;
    const double over = std::min(barrier_ + (needed || climbingOver_ ? 2 : 1) * floor_, model_.ceiling);
    if (needed && !climbingOver_ && around_ == 0) say(text("high ground ahead, staying above %.0f ft", feet(over)));
    if (needed || barrier_ + 2 * floor_ < altitude_) climbingOver_ = needed;
    return over;
}

double Pilot::recoveryLoss(const State& s) const
{
    if (s.velocity.z <= 0) return 0;
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double tilted = std::acos(clamp(dot(normalized(across(-s.down, path), upOf(path)), upOf(path)), -1, 1));
    // Until the wings are level nothing holds the aircraft up, and the dive gets steeper. A roll takes about twice as long as
    // its top speed suggests: it has to start and stop, and in a fast dive the ailerons do not get to that speed.
    const double rolling = 0.6 + tilted / (0.5 * able_.rollRate);
    const double sink = s.velocity.z + kGravity * rolling;
    const double level = std::hypot(s.velocity.x, s.velocity.y);
    double lost = 0.5 * (s.velocity.z + sink) * rolling;
    // Then the pull, as hard as pullUp() asks for and the wings can give. A slow aircraft falls until it is fast enough for that.
    const double wings = model_.liftSlope * s.qbar / model_.tuneQbar * 0.92 * model_.maxAlpha / std::max(1.0, dot(s.velocity, s.velocity));
    constexpr double tick = 0.25;
    double v = std::hypot(level, sink), dive = std::atan2(sink, level);
    for (int i = 0; i < 240 && dive > 0; ++i) {
        const double load = 0.9 * std::min(0.7 * able_.maxLoad, wings * v * v);
        lost += v * std::sin(dive) * tick;
        dive -= std::max(kGravity * (load - std::cos(dive)) / v, 0.01) * tick;
        v += kGravity * std::sin(dive) * tick;
    }
    return lost;
}

bool Pilot::tooLow(const State& s) const
{
    if (s.velocity.z <= 0) return s.heightAboveGround < 0.5 * floor_;
    return s.heightAboveGround - recoveryLoss(s) < 0.6 * floor_;
}

Demand Pilot::pullUp(const State& s) const
{
    const Vec3 path = normalized(s.airVelocity, s.forward);
    Demand d;
    // Pull hard into a climb that the engine can keep up, not into a stall.
    const double v = s.airspeed;
    const double climb = std::asin(clamp(1.2 * model_.climbRate / v, 0.05, s.calibrated < 1.2 * model_.minSpeed ? 0.05 : 0.35));
    const double now = std::asin(clamp(-path.z, -1, 1));
    const double most = kGravity * std::max(1.25, 0.7 * able_.maxLoad);
    d.lift = upOf(path) * clamp(kGravity * std::cos(now) + 1.5 * v * (climb - now), 0.3 * kGravity, most);
    d.maxRollRate = able_.rollRate;
    d.loadOnset = able_.maxLoad;
    d.airspeed = tasFor(s, model_.cruiseSpeed);
    d.afterburner = model_.afterburner;
    d.holdVertical = false;
    return d;
}

void Pilot::lookOut(const State& s, const std::vector<Traffic>& traffic, const std::string& ownId, double dt)
{
    constexpr double kAhead = 40, kAside = 600, kAbove = 150; // s, m, m
    const bool busy = std::holds_alternative<Aerobatics>(task_) || std::holds_alternative<HardTurn>(task_) ||
                      std::holds_alternative<Line>(task_) || std::holds_alternative<Test>(task_) || std::holds_alternative<Hand>(task_) ||
                      ((std::holds_alternative<Duel>(task_) || (std::get_if<Team>(&task_) && std::get<Team>(task_).fighting)) && !overhead_.on);
    // A formation is put in the air one by one: give each a moment to take its place before it counts as traffic.
    if (!settled()) {
        age_ += dt;
        return;
    }
    const std::string flown = leader();
    // Flights in a larger formation belong together as well.
    const auto first = [&](std::string id) {
        for (int i = 0; i < 6; ++i) {
            const auto it = std::find_if(traffic.begin(), traffic.end(), [&](const Traffic& t) { return t.id == id; });
            if (it == traffic.end() || it->leader.empty()) break;
            id = it->leader;
        }
        return id;
    };
    const std::string head = first(ownId);
    const Traffic* danger = nullptr;
    double soonest = kAhead;
    for (const Traffic& t : traffic) {
        if (t.id == ownId || !t.settled || t.surface) continue;
        // Aircraft in the same formation look after each other by keeping their places.
        if (t.chasing == ownId || t.asks == ownId) continue; // it keeps clear, and dodging would only make that harder
        if (!overhead_.on && (t.id == flown || t.leader == ownId || (!flown.empty() && t.leader == flown) || first(t.id) == head)) continue;
        if (!t.group.empty() && t.group == group()) continue;
        const Vec3 gap = offsetNed(s.position, t.position);
        const Vec3 closing = t.velocity - s.velocity;
        const Vec3 flat{closing.x, closing.y, 0};
        const double speed2 = std::max(1.0, dot(flat, flat));
        const double when = clamp(-(gap.x * flat.x + gap.y * flat.y) / speed2, 0, kAhead);
        const Vec3 then = gap + closing * when;
        const bool sideClear = std::hypot(then.x, then.y) > kAside;
        // Count on the other one keeping its climb only for a moment: it may level off.
        const bool above = std::min(std::abs(gap.z), std::abs(then.z)) > kAbove && gap.z * then.z > 0;
        if (!sideClear && !above && when < soonest) {
            soonest = when;
            danger = &t;
        }
    }
    if (busy) danger = nullptr;
    if (danger) {
        const double other = danger->position.alt;
        if (avoiding_.empty()) {
            // The higher one goes up. At the same height the names decide, the same way on both sides.
            const double difference = s.position.alt - other;
            const bool climb = std::abs(difference) > 15 ? difference > 0 : ownId > danger->id;
            const double ground = s.position.alt - s.heightAboveGround;
            avoidAltitude_ = std::max(ground + floor_, s.position.alt + (climb ? 1 : -1) * 1.5 * kAbove);
            avoidAltitude_ = std::min(avoidAltitude_, model_.ceiling);
            say("avoiding " + danger->id);
        }
        avoiding_ = danger->id;
        avoidClear_ = 0;
    } else if (!avoiding_.empty()) {
        avoidClear_ += dt;
        if (avoidClear_ > 4) {
            say("clear of " + avoiding_);
            avoiding_.clear();
        }
    }
}

} // namespace flight
