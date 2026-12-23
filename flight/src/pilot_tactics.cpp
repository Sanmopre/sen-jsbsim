// What one pilot does about one rival. A contest of flying: being behind somebody is the score.
#include "pilot_tools.h"

#include <algorithm>
#include <utility>

namespace flight {

const char* toString(Tactic tactic)
{
    switch (tactic) {
    case Tactic::purePursuit: return "pure pursuit";
    case Tactic::leadPursuit: return "lead pursuit";
    case Tactic::lagPursuit: return "lag pursuit";
    case Tactic::highYoYo: return "high yo-yo";
    case Tactic::lowYoYo: return "low yo-yo";
    case Tactic::lagRoll: return "lag roll";
    case Tactic::displacementRoll: return "displacement roll";
    case Tactic::flatScissors: return "flat scissors";
    case Tactic::rollingScissors: return "rolling scissors";
    case Tactic::breakTurn: return "break turn";
    case Tactic::defensiveSpiral: return "defensive spiral";
    case Tactic::extend: return "extend and come back";
    case Tactic::energyFight: return "energy fight";
    case Tactic::anglesFight: return "angles fight";
    case Tactic::intercept: return "intercept";
    case Tactic::identify: return "identification pass";
    }
    return "";
}

Reply Pilot::useTactic(Tactic tactic, const std::string& rival)
{
    if (model_.glider || towSpeed_ > 0) return {false, "not with a glider, nor with one on the rope"};
    if (rival.empty()) return {false, "against whom?"};
    const bool gentle = tactic == Tactic::purePursuit || tactic == Tactic::leadPursuit || tactic == Tactic::lagPursuit ||
                        tactic == Tactic::intercept || tactic == Tactic::identify;
    if (!gentle && !model_.aerobatic) return {false, "this aircraft is not built for that"};
    if (tactic == Tactic::defensiveSpiral && last_.heightAboveGround < 10 * floor_)
        return {false, text("a spiral needs %.0f ft above the ground, this aircraft has %.0f ft", feet(10 * floor_), feet(last_.heightAboveGround))};
    Duel duel;
    duel.rivals = {rival};
    begin(duel, tactic, false);
    become(std::move(duel));
    return {true, text("%s, %s", toString(tactic), rival.c_str())};
}

void Pilot::begin(Duel& duel, Tactic tactic, bool byItself)
{
    duel.tactic = tactic;
    duel.byItself = byItself;
    duel.stage = 0;
    duel.stageTime = duel.side = duel.angle = 0;
    duel.axis = {};
}

std::string Pilot::asks() const
{
    const auto* d = std::get_if<Duel>(&task_);
    return d && d->tactic == Tactic::identify && d->stage >= 2 ? d->rivals.front() : "";
}

// Somebody came up beside this aircraft and rocked its wings: that means "follow me", all over the world.
void Pilot::answer(const std::vector<Traffic>& traffic, const std::string& ownId)
{
    for (const Traffic& t : traffic) {
        if (t.asks != ownId || answered_ == t.id) continue;
        answered_ = t.id;
        say(t.id + " wants me to follow, following");
        rocking_ = 7;
        Formation f;
        f.leader = t.id, f.right = 100, f.behind = 300;
        become(f);
        return;
    }
}

std::optional<Demand> Pilot::flyTactic(const State& s, Duel& duel, const std::vector<Traffic>& traffic, const std::string& ownId,
                                       const Autopilot& ap, double dt)
{
    const std::string& name = duel.byItself ? duel.target : duel.rivals.front();
    const auto it = std::find_if(traffic.begin(), traffic.end(), [&](const Traffic& t) { return t.id == name; });
    if (it == traffic.end()) return {};
    const Traffic& rival = *it;
    const Tactic tactic = *duel.tactic;
    const bool visit = tactic == Tactic::intercept || tactic == Tactic::identify;
    if (tooSlow(s, rival) && !visit) return {}; // the ordinary way has an answer to that

    duel.stageTime += dt;
    const Vec3 path = pathOf(s), right = rightOf(path);
    const double v = s.airspeed;
    const Vec3 gap = offsetNed(s.position, rival.position), its = normalized(rival.velocity, path);
    const double range = std::max(1.0, norm(gap)), itsSpeed = norm(rival.velocity);
    const double closing = -dot(gap, rival.velocity - s.velocity) / range;
    const double fromTail = angleBetween(gap, its); // 0 straight behind it, 180 degrees in front of it
    const double offNose = angleBetween(gap, path);
    const double fighting = tasFor(s, std::max(model_.cruiseSpeed, 0.95 * model_.aerobaticSpeed));
    const double fastest = tasFor(s, 0.93 * model_.maxSpeed);
    // The inside of its turn, seen from it; the side that this aircraft is on if it flies straight.
    const Vec3 itsRight = rightOf(its);
    const double pull = dot(rival.acceleration, itsRight);
    const Vec3 inside = itsRight * (std::abs(pull) > 3 ? std::copysign(1.0, pull) : dot(-gap, itsRight) >= 0 ? 1.0 : -1.0);

    const auto next = [&] { ++duel.stage, duel.stageTime = 0; };
    const auto over = [&](const std::string& how) {
        say(text("%s finished", toString(tactic)) + how);
        duel.tactic.reset();
        duel.chosen = 0;
        return std::nullopt;
    };
    const auto go = [&](const Vec3& aim, double speed, double effort) {
        return steer(s, normalized(aim, path), clamp(speed, tasFor(s, 1.15 * model_.minSpeed), fastest), effort, s.heightAboveGround,
                     std::max(duel.arena->alt, s.position.alt - 1000), duel.tired, traffic, ownId, ap, dt);
    };
    // The speed that ends at the distance to stay behind.
    const double matching = clamp(itsSpeed + clamp(0.12 * (range - duel.distance), -40, 80), 0.7 * itsSpeed, fastest);
    const auto behind = [&] { return range < 3 * duel.distance && offNose < 0.5 && fromTail < 0.8; };
    const auto count = [&] {
        const double before = duel.onTail;
        duel.onTail = behind() ? duel.onTail + dt : std::max(0.0, std::min(duel.onTail, 3.0) - dt);
        if (before < 3 && duel.onTail >= 3) say("on the tail of " + name);
    };
    phase_ = text("%s, %.1f km from %s", toString(tactic), range / 1000, name.c_str());

    switch (tactic) {
    case Tactic::purePursuit: count(); return go(gap, matching, 0.85);
    case Tactic::leadPursuit: {
        count();
        // Ahead of it by the time it takes to get there, more so when far away: this cuts the corner and closes in.
        const double time = clamp(range / std::max(v, 1.0), 0.8, 12) * 0.7;
        const bool tooFast = range < 2 * duel.distance && closing > 40;
        return go(gap + rival.velocity * time + rival.acceleration * (0.5 * std::min(time, 3.0) * std::min(time, 3.0)) + (tooFast ? kUp * (0.5 * range) : Vec3{}),
                  range < 3 * duel.distance ? matching : std::max(matching, fighting), 0.9);
    }
    case Tactic::lagPursuit:
        count();
        // Behind it and a little outside of its turn, where the distance stays the same.
        return go(gap - its * std::min(1.4 * duel.distance, 0.7 * range) - inside * std::min(0.4 * duel.distance, 0.2 * range), matching, 0.8);
    case Tactic::highYoYo:
        // Out of the plane of the turn, over the top, and down again behind it.
        if (duel.stage == 0) {
            phase_ = "high yo-yo, up and over " + name;
            if (duel.stageTime > 5 || (duel.stageTime > 1.5 && closing < 0) || s.calibrated < 1.5 * model_.minSpeed) next();
            return go(normalized(gap - its * duel.distance) + kUp * 0.9, itsSpeed, 0.85);
        }
        phase_ = "high yo-yo, down behind " + name;
        if (behind() || duel.stageTime > 14) return over(behind() ? ", behind " + name : "");
        return go(gap + rival.velocity * 0.5 - its * (0.5 * duel.distance), std::max(itsSpeed, fighting), 0.9);
    case Tactic::lowYoYo:
        // Into the turn and down for speed, then up into it from below.
        if (duel.stage == 0) {
            phase_ = "low yo-yo, cutting the corner below " + name;
            if (duel.stageTime > 6 || range < 2 * duel.distance) next();
            return go(normalized(gap + rival.velocity * 1.5) + inside * 0.35 - kUp * 0.45, fastest, 0.9);
        }
        phase_ = "low yo-yo, up again to " + name;
        if (behind() || duel.stageTime > 14) return over(behind() ? ", behind " + name : "");
        return go(gap + rival.velocity * 0.8, std::max(matching, fighting), 0.9);
    case Tactic::lagRoll:
    case Tactic::displacementRoll: {
        // A barrel roll away from its turn: the longer way takes the overshoot away, and the roll ends behind it.
        const bool lag = tactic == Tactic::lagRoll;
        if (duel.stage == 0) {
            duel.side = dot(inside, right) >= 0 ? -1 : 1;
            duel.axis = path;
            next();
        }
        const double rate = std::min(0.9, 5 * kGravity / v) * (lag ? 1 : 1.25), open = (lag ? 45 : 32) * kDeg;
        duel.angle += rate * dt;
        phase_ = text("%s around %s, %.0f degrees", toString(tactic), name.c_str(), duel.angle / kDeg);
        if (duel.angle >= 2 * kPi) return over(fromTail < 1 ? ", behind " + name : "");
        // The middle of the roll swings from where the nose was to the place behind the rival.
        const Vec3 axis = normalized(duel.axis * (1 - duel.angle / (2 * kPi)) + normalized(gap - its * duel.distance, path) * (duel.angle / (2 * kPi)), path);
        const double turn = duel.angle;
        const Vec3 around = upOf(axis) * std::cos(turn) + rightOf(axis) * (duel.side * std::sin(turn));
        return go(axis * std::cos(open) + around * std::sin(open), std::min(itsSpeed, fighting), 0.85);
    }
    case Tactic::flatScissors: {
        // Turn towards the other one, cross, turn back; whoever flies slower forward ends up behind.
        const double side = dot(gap, right) >= 0 ? 1 : -1;
        if (duel.side == 0) duel.side = side;
        if (side != duel.side && duel.stageTime > 2.5) {
            duel.side = side;
            say(text("scissors, crossing %d", ++duel.stage));
            duel.stageTime = 0;
        }
        phase_ = text("%s with %s, crossed %d times", toString(tactic), name.c_str(), duel.stage);
        if (behind() && duel.stage > 0) return over(", behind " + name);
        if (duel.stage >= 8 || duel.stageTime > 25) return over("");
        // A small step in height between the two, so that they can cross close to each other.
        const double level = clamp(0.004 * (s.position.alt - duel.arena->alt - (ownId < name ? 60 : -60)), -0.3, 0.3);
        bubble_ = 90;
        return go(flat(right) * duel.side + flat(path) * 0.5 + Vec3{0, 0, level}, tasFor(s, 1.5 * model_.minSpeed), 0.75);
    }
    case Tactic::rollingScissors: {
        // Both barrel roll around the same line, on opposite sides of it.
        if (duel.stage == 0) {
            duel.axis = normalized(normalized(flat(path)) + normalized(flat(its)) * (angleBetween(path, its) < 1.6 ? 1 : 0), path);
            duel.angle = ownId < name ? 0 : kPi;
            next();
        }
        const double rate = std::min(0.75, 4.5 * kGravity / v);
        duel.angle += rate * dt;
        const int turns = int((duel.angle - (ownId < name ? 0 : kPi)) / (2 * kPi));
        phase_ = text("%s with %s, %d turns", toString(tactic), name.c_str(), turns);
        if (turns >= 3) return over(fromTail < 1 && offNose < 1 ? ", behind " + name : "");
        // Stay close to the middle between the two.
        const Vec3 middle = across(gap * 0.5, duel.axis);
        const Vec3 around = kUp * std::cos(duel.angle) + rightOf(duel.axis) * std::sin(duel.angle);
        const double open = 42 * kDeg;
        return go(duel.axis * std::cos(open) + around * std::sin(open) + middle * std::min(1 / 1500.0, 0.35 / std::max(1.0, norm(middle))) + kUp * 0.04,
                  std::min(fighting, 2.2 * tasFor(s, model_.minSpeed)), 0.85);
    }
    case Tactic::breakTurn: {
        // As hard as it goes towards the one behind; once it has flown past, back the other way.
        if (duel.stage == 0) {
            duel.side = dot(gap, right) >= 0 ? 1 : -1;
            duel.heading = 0;
            next();
        }
        if (duel.stage == 1) {
            duel.heading += duel.side * dot(cross(path, kUp), s.acceleration) / v * dt; // angle turned
            phase_ = "breaking into " + name;
            const bool past = duel.stageTime > 1.5 && dot(gap, right) * duel.side < 0 && range < 1500;
            if (past) duel.side = -duel.side, duel.heading = 0, say(name + " flew past, reversing"), next();
            else if (duel.heading > 1.1 * kPi || duel.stageTime > 15) return over("");
            return go(right * duel.side + path * 0.1 - kUp * 0.12, fastest, 1.0);
        }
        phase_ = "reversing behind " + name;
        if (behind() || duel.stageTime > 7) return over(behind() ? ", behind " + name : "");
        return go(right * duel.side + path * 0.2 + kUp * 0.1, itsSpeed, 1.0);
    }
    case Tactic::defensiveSpiral: {
        if (duel.stage == 0) {
            duel.side = dot(gap, right) >= 0 ? 1 : -1;
            next();
        }
        const double loss = v * v * (1 - std::cos(0.8)) / (0.4 * model_.maxLoad * kGravity);
        phase_ = "spiralling down from " + name;
        if (s.heightAboveGround < 5 * floor_ + 1.3 * loss || (duel.stageTime > 8 && range > 3000)) {
            say("spiral finished, leaving low and fast");
            begin(duel, Tactic::extend, duel.byItself);
            return go(flat(path) + kUp * 0.1, fastest, 0.8);
        }
        const Vec3 round = normalized(flat(right) * duel.side + flat(path) * 0.5);
        return go(round * std::cos(0.75) - kUp * std::sin(0.75), fighting, 0.85);
    }
    case Tactic::extend: {
        // No load, full power, away; with speed in hand turn around and meet it again.
        if (duel.stage == 0) {
            phase_ = text("leaving %s behind, %.1f km", name.c_str(), range / 1000);
            const bool fast = s.calibrated > 0.8 * model_.maxSpeed || s.mach > 0.8 * model_.maxMach;
            if (duel.stageTime > 40 || (duel.stageTime > 6 && range > 4500 && (fast || duel.stageTime > 20))) next();
            const Vec3 away = normalized(flat(gap) * -1, path);
            // Unloaded, the nose falls by itself: that is speed for nothing.
            const double down = s.heightAboveGround > 12 * floor_ && duel.stageTime < 10 ? 0.25 : 0;
            return go((offNose < 2 ? away + flat(path) * 0.3 : normalized(flat(path) + away * 0.2)) - kUp * down, fastest, offNose < 2 ? 0.8 : 0.35);
        }
        phase_ = "coming back to " + name;
        if (offNose < 0.4 || duel.stageTime > 25) return over(", facing " + name);
        return go(gap + (s.calibrated > 1.6 * model_.minSpeed ? kUp * (0.4 * range) : Vec3{}), fastest, 0.85);
    }
    case Tactic::energyFight: {
        // Down on it from above, one pass, and up again: never a turning match.
        const double above = gap.z; // m that it is below
        const double advantage = 900;
        const bool slow = s.calibrated < 1.35 * model_.minSpeed;
        count();
        if (duel.stage == 0) {
            phase_ = "climbing above " + name;
            if (above > advantage && !slow && s.calibrated > 1.6 * model_.minSpeed) next();
            // Up at the speed of the best climb, not straight above it but where it can be seen.
            const double steep = clamp(0.35 + 0.03 * (s.calibrated - model_.climbSpeed), slow ? -0.2 : 0.02, 0.8);
            return go(normalized(flat(range > 2500 ? gap : path * range)) + kUp * steep, fastest, 0.6);
        }
        if (duel.stage == 1) {
            phase_ = "diving on " + name;
            if (range < 1.2 * duel.distance || (range < 1500 && closing < 0) || above < -100 || duel.stageTime > 25)
                duel.stage = 2, duel.stageTime = 0, say("one pass on " + name + ", going up again");
            return go(gap + rival.velocity * std::min(4.0, 0.7 * range / v) - its * std::min(duel.distance, 0.3 * range), fastest, 0.85);
        }
        phase_ = "zooming up from " + name;
        if (slow || duel.stageTime > 12 || (above > advantage && duel.stageTime > 4)) duel.stage = 0, duel.stageTime = 0;
        return go(normalized(flat(path), path) * 0.6 + kUp * 0.8, fastest, 0.85);
    }
    case Tactic::anglesFight: {
        // Always turning towards it, at the speed at which this aircraft turns best.
        count();
        const double best = model_.turnSpeed > 0 ? tasFor(s, model_.turnSpeed) : fighting;
        const bool tooFast = range < 2 * duel.distance && closing > 50 && fromTail < 1;
        const double time = clamp(range / std::max(v, 1.0), 0, 6) * 0.5;
        return go(normalized(gap + rival.velocity * time - its * std::min(0.5 * duel.distance, 0.3 * range)) + (tooFast ? kUp * 0.5 : Vec3{}),
                  offNose > 0.35 ? best : std::max(matching, range > 2000 ? fighting : 0), 1.0);
    }
    case Tactic::intercept:
    case Tactic::identify: break;
    }

    // Meeting somebody who is far away, and ending behind.
    if (duel.stage == 0) {
        if (staysOverhead(s, rival, 0, dt)) return circleOver(s, rival, traffic, ownId, ap, dt);
        const double radius = 1.3 * v * v / (kGravity * std::sqrt(std::pow(std::max(1.4, 0.45 * model_.maxLoad), 2) - 1));
        const bool front = fromTail > 1.4;
        Vec3 aim = gap;
        double speed = fastest;
        const double pace = std::max(v, 0.8 * fastest);
        double time = range / pace;
        if (front && range > 2.2 * radius) {
            // Not head on but beside it, with room for the turn that ends behind.
            const double side = dot(-gap, itsRight) >= 0 ? 1 : -1;
            const Vec3 beside = itsRight * (side * 2 * radius);
            for (int i = 0; i < 6; ++i) time = std::min(600.0, norm(gap + rival.velocity * time + beside) / pace);
            aim = gap + rival.velocity * time + beside;
            phase_ = text("on the way to meet %s, %.0f s", name.c_str(), time);
        } else {
            for (int i = 0; i < 6; ++i) time = std::min(600.0, norm(gap + rival.velocity * time - its * duel.distance) / pace);
            aim = gap - its * std::min(duel.distance, 0.6 * range) + rival.velocity * (fromTail < 0.5 ? 0.8 * time : 0.4 * time);
            speed = clamp(itsSpeed + std::sqrt(std::max(0.0, 1.2 * (range - duel.distance))), 0.8 * itsSpeed, fastest);
            phase_ = text("turning in behind %s, %.1f km", name.c_str(), range / 1000);
        }
        if (behind() && range < 1.8 * duel.distance) duel.onTail += dt;
        else duel.onTail = 0;
        if (duel.onTail > 2 || (tactic == Tactic::identify && fromTail < 0.6 && range < 1200 && offNose < 0.8)) {
            if (tactic == Tactic::intercept) {
                say("intercepted " + name + ", staying behind");
                const double distance = duel.distance;
                const std::string other = name; // the new task takes the place of all this
                const Demand d = go(aim, speed, 0.7);
                chase(other, distance);
                return d;
            }
            say("coming up beside " + name);
            // On its left, a little ahead and above: where its captain can see it.
            duel.place = {};
            duel.place.leader = name, duel.place.right = -90, duel.place.behind = -20, duel.place.above = 15;
            next();
        }
        return go(aim, speed, 0.7);
    }
    if (duel.stage == 1) {
        // Forward beside it, not below it, and only then closer.
        duel.place.right = -90 - clamp(0.8 * dot(gap, its), 0, 400);
        const auto d = flyFormation(s, duel.place, traffic, ownId, ap, dt);
        const Vec3 off = gap + rightOf(normalized(flat(its))) * -90;
        if (norm(off) > 60) duel.stageTime = 0;
        if (duel.stageTime > 6) {
            say("beside " + name + ", rocking my wings: follow me");
            duel.place = {};
            duel.heading = course(rival.velocity);
            altitude_ = s.position.alt;
            speed_ = clamp(rival.turnRate >= 0 ? itsSpeed * s.calibrated / v : 0, 1.05 * model_.minSpeed, model_.maxSpeed);
            rocking_ = 7;
            next();
        }
        return d;
    }
    if (duel.stage == 2) {
        phase_ = "rocking the wings beside " + name;
        if (duel.stageTime > 8) duel.heading -= kPi / 2, next();
        return cruise(s, ap, towards(s, duel.heading, course(s.velocity), Side::shortest, model_.bank), dt);
    }
    // A gentle turn away to the left, slow enough to be followed.
    phase_ = rival.leader == ownId ? "leading " + name + " away" : "waiting for " + name + " to follow";
    if (rival.leader == ownId && duel.side == 0) duel.side = 1, say(name + " is following me");
    if (rival.leader != ownId && duel.stageTime > 60) {
        say(name + " does not follow, staying behind it");
        const std::string other = name;
        chase(other, 600);
        return cruise(s, ap, {0, 0}, dt);
    }
    return cruise(s, ap, towards(s, duel.heading, course(s.velocity), Side::left, 0.7 * model_.bank), dt);
}

} // namespace flight
