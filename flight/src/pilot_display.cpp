// What a display team flies.
#include "pilot_tools.h"

#include <algorithm>
#include <array>
#include <cctype>
#include <utility>

namespace flight {

namespace {

// Letters of five lines and five columns, top line first; bit 4 is the left column.
std::array<int, 5> letter(char c)
{
    switch (c) {
    case 'A': return {14, 17, 31, 17, 17};
    case 'B': return {30, 17, 30, 17, 30};
    case 'C': return {15, 16, 16, 16, 15};
    case 'D': return {30, 17, 17, 17, 30};
    case 'E': return {31, 16, 30, 16, 31};
    case 'F': return {31, 16, 30, 16, 16};
    case 'G': return {15, 16, 19, 17, 15};
    case 'H': return {17, 17, 31, 17, 17};
    case 'I': return {14, 4, 4, 4, 14};
    case 'J': return {7, 2, 2, 18, 12};
    case 'K': return {17, 18, 28, 18, 17};
    case 'L': return {16, 16, 16, 16, 31};
    case 'M': return {17, 27, 21, 17, 17};
    case 'N': return {17, 25, 21, 19, 17};
    case 'O': return {14, 17, 17, 17, 14};
    case 'P': return {30, 17, 30, 16, 16};
    case 'Q': return {14, 17, 21, 18, 13};
    case 'R': return {30, 17, 30, 18, 17};
    case 'S': return {15, 16, 14, 1, 30};
    case 'T': return {31, 4, 4, 4, 4};
    case 'U': return {17, 17, 17, 17, 14};
    case 'V': return {17, 17, 17, 10, 4};
    case 'W': return {17, 17, 21, 27, 17};
    case 'X': return {17, 10, 4, 10, 17};
    case 'Y': return {17, 10, 4, 4, 4};
    case 'Z': return {31, 2, 4, 8, 31};
    case '0': return {14, 19, 21, 25, 14};
    case '1': return {4, 12, 4, 4, 14};
    case '2': return {30, 1, 14, 16, 31};
    case '3': return {30, 1, 14, 1, 30};
    case '4': return {18, 18, 31, 2, 2};
    case '5': return {31, 16, 30, 1, 30};
    case '6': return {14, 16, 30, 17, 14};
    case '7': return {31, 2, 4, 8, 8};
    case '8': return {14, 17, 14, 17, 14};
    case '9': return {14, 17, 15, 1, 14};
    case '-': return {0, 0, 14, 0, 0};
    case '!': return {4, 4, 4, 0, 4};
    default: return {};
    }
}

constexpr int kLetterWidth = 6; // columns, with the gap to the next one

// Draws a line by flying it: straight on, or round an arc.
struct Pen {
    std::vector<Vec3>& points;
    Vec3 at, dir;
    void straight(double length)
    {
        for (int i = 0, n = std::max(1, int(length / 30)); i < n; ++i) at = at + dir * (length / n), points.push_back(at);
    }
    // Turns by `angle` towards `side`, which is at a right angle to the direction.
    void arc(const Vec3& side, double angle, double radius)
    {
        const Vec3 axis = cross(dir, side);
        for (int i = 0, n = std::max(1, int(angle * radius / 30)); i < n; ++i) {
            const Vec3 middle = rotated(dir, axis, 0.5 * angle / n);
            at = at + middle * (angle * radius / n);
            dir = rotated(dir, axis, angle / n);
            points.push_back(at);
        }
    }
};

} // namespace

Demand Pilot::flyDisplay(const State& s, Team& team, const std::vector<const Traffic*>& members, int index, const std::vector<Traffic>& traffic,
                         const std::string& ownId, const Autopilot& ap, double dt)
{
    using T = TeamTactic;
    const TeamOrder& order = team.order;
    const int count = int(members.size());
    const Traffic& lead = *members.front();
    const Vec3 path = pathOf(s);
    const double track = course(s.velocity), v = s.airspeed;
    const Vec3 ahead = towardsCourse(order.heading), right{-ahead.y, ahead.x, 0};
    const auto next = [&] { ++team.stage, team.stageTime = 0; };
    const auto steerTo = [&](double heading, double bank = 0) {
        return cruise(s, ap, towards(s, heading, track, Side::shortest, bank > 0 ? bank : model_.bank), dt);
    };
    const auto pullTo = [&](const Vec3& aim, double speed, double effort) {
        bubble_ = 25; // close is the point of it
        return steer(s, normalized(aim, path), speed, effort, s.heightAboveGround, s.position.alt, team.duel.tired, traffic, ownId, ap, dt);
    };
    // The end of it: the leader goes on, the others take a place on it.
    const auto rejoin = [&](double heading, double out, double back) {
        if (index == 0) {
            say(text("%s finished", toString(order.tactic)));
            become(Cruise{wrap2Pi(heading), Side::shortest});
            return steerTo(heading);
        }
        const Formation now = team.place; // before the new task takes the place of this one
        Formation f;
        f.leader = lead.id, f.right = out, f.behind = back;
        become(now.leader == lead.id && now.close ? now : f);
        if (now.leader == lead.id && now.close) joinFormation(lead.id, out, back, 0);
        if (const auto d = flyFormation(s, std::get<Formation>(task_), traffic, ownId, ap, dt)) return *d;
        return cruise(s, ap, {0, 0}, dt);
    };
    const auto finish = [&](double heading) {
        say(text("%s finished", toString(order.tactic)));
        smoke_ = false;
        become(Cruise{wrap2Pi(heading), Side::shortest});
        altitude_ = std::max(s.position.alt, s.position.alt - s.heightAboveGround + 2 * floor_);
        return steerTo(heading);
    };
    const auto beside = [&](double out, double back, double up) {
        if (team.place.leader != lead.id) {
            team.place = {};
            // Whoever is near already changes places instead of going straight there.
            const Vec3 gap = offsetNed(lead.position, s.position), its = normalized(flat(lead.velocity), {1, 0, 0});
            if (norm(gap) < 600 && angleBetween(lead.velocity, s.velocity) < 0.3) {
                team.place.close = true;
                team.place.shift = 1;
                team.place.at = team.place.from = {dot(gap, Vec3{-its.y, its.x, 0}), -dot(gap, its), -gap.z};
            }
        }
        team.place.leader = lead.id;
        team.place.right = out, team.place.behind = back, team.place.above = up;
        return *flyFormation(s, team.place, traffic, ownId, ap, dt);
    };
    const double echelon = 60.0 * ((index + 1) / 2) * (index % 2 ? 1 : -1);
    phase_ = toString(order.tactic);
    // How far this one is along the line over the point.
    const Vec3 off = order.point ? offsetNed(*order.point, s.position) : Vec3{};
    const double along = dot(off, ahead);
    // Leads a formation over the point: first to a place far enough before it, then along the line.
    const auto runIn = [&](double before) {
        speed_ = model_.cruiseSpeed;
        if (team.stage == 0) {
            const Vec3 gate = off + ahead * before;
            phase_ = text("run-in, %.1f km to go", norm(flat(gate)) / 1000);
            const double miss = std::abs(dot(off, right));
            if (norm(flat(gate)) < 1500 || (along < -0.4 * before && miss < 500 && std::abs(wrapPi(track - order.heading)) < 0.6)) next();
            return steerTo(course(gate * -1));
        }
        phase_ = text("run-in, %.1f km to go", std::max(0.0, -along) / 1000);
        return cruise(s, ap, followLine(s, *order.point, order.heading), dt);
    };

    switch (order.tactic) {
    case T::pitchOut: {
        // One after the other breaks away; on the way back they are in a long line, and close up again.
        if (team.stage == 0) {
            team.side = track;
            next();
        }
        if (team.stage == 1) {
            phase_ = "waiting to break";
            if (team.stageTime > 1 + 2.0 * index) say("breaking"), next();
            return steerTo(team.side);
        }
        const double back = team.side + kPi;
        const double left = std::abs(wrapPi(back - track));
        if (team.stage == 2) {
            phase_ = "breaking to the right";
            if (team.stageTime > 3 && left < 0.25) next();
            const double level = clamp(0.004 * (s.position.alt - team.altitude), -0.2, 0.2);
            return pullTo(rightOf(path) + path * (left < 0.6 ? 2 : 0.2) + Vec3{0, 0, level}, tasFor(s, model_.cruiseSpeed), 0.6);
        }
        altitude_ = team.altitude;
        speed_ = index == 0 ? 0.9 * model_.cruiseSpeed : model_.cruiseSpeed;
        phase_ = "in line, closing up";
        if (team.stageTime < 2.0 * (count - index) + 3) return steerTo(back);
        return rejoin(back, echelon, std::abs(echelon));
    }

    case T::tacticalTurn: {
        // A wide line abreast turns in turn: whoever is on the outside begins, so that they end abreast again.
        if (team.stage == 0) {
            team.side = track;
            const double turn = wrapPi(order.heading - track);
            const Vec3 across{-std::sin(track), std::cos(track), 0};
            double first = 0; // s, seen from the moment of this one
            for (const Traffic* m : members) {
                const Vec3 gap = offsetNed(s.position, m->position);
                const double when = std::abs(turn) < 0.1 ? 0 : dot(gap, across) / (v * std::tan(0.5 * turn));
                first = std::min(first, when);
            }
            team.calm = -first;
            next();
        }
        if (team.stage == 1) {
            phase_ = text("turning in %.0f s", std::max(0.0, team.calm - team.stageTime));
            if (team.stageTime >= team.calm) say("turning"), next();
            return steerTo(team.side);
        }
        if (team.stage == 2) {
            phase_ = "turning";
            altitude_ = team.altitude + 60 * (index - 0.5 * (count - 1)); // their ways cross
            if (std::abs(wrapPi(order.heading - track)) < 0.06) next();
            return steerTo(order.heading, model_.aerobatic ? 1.05 : 1.2 * model_.bank);
        }
        phase_ = "waiting for the others";
        bool all = true;
        for (const Traffic* m : members) all = all && std::abs(wrapPi(course(m->velocity) - order.heading)) < 0.1;
        if (!all && team.stageTime < 60) return steerTo(order.heading);
        altitude_ = team.altitude;
        const Vec3 gap = offsetNed(lead.position, s.position);
        return rejoin(order.heading, std::copysign(std::max(60.0, std::abs(dot(gap, right))), dot(gap, right)), 0);
    }

    case T::bombBurst: {
        // Straight up together, then everybody over the top in a direction of their own.
        if (team.stage == 0) {
            team.axis = normalized(flat(path), {1, 0, 0});
            next();
        }
        const double fast = std::max(1.05 * model_.aerobaticSpeed, model_.cruiseSpeed);
        if (team.stage == 1) {
            phase_ = "speeding up for the pull";
            speed_ = 1.03 * fast;
            bool ready = team.stageTime > 40;
            if (s.calibrated > 0.98 * fast || s.mach > 0.95 * model_.maxMach) ready = true;
            if (ready && team.stageTime > 2) next();
            return steerTo(course(team.axis));
        }
        if (team.stage == 2) {
            phase_ = "going up";
            const double steep = climbAngle(path);
            if (steep > 62 * kDeg || s.calibrated < 1.7 * model_.minSpeed || team.stageTime > 15) say("burst"), next();
            Demand d = pullTo(team.axis * std::cos(75 * kDeg) + kUp * std::sin(75 * kDeg), tasFor(s, model_.maxSpeed), 0.75);
            d.afterburner = model_.afterburner;
            return d;
        }
        const double way = course(team.axis) + 2 * kPi * index / count;
        phase_ = text("bursting out towards %03d", degrees(way));
        const Vec3 out = towardsCourse(way);
        if (team.stageTime > 4 && angleBetween(flat(path), out) < 0.3 && std::abs(climbAngle(path)) < 0.12) return finish(way);
        if (team.stageTime > 40) return finish(way);
        // Out over the top while still climbing, and down the other side a little.
        return pullTo(out + kUp * (team.stageTime < 3 ? 0.5 : clamp(-0.0015 * (s.position.alt - team.altitude), -0.5, 0.1)), tasFor(s, fast), 0.8);
    }

    case T::oppositionPass: {
        // Two sides fly at each other and pass right over the point, each keeping to its right.
        const bool second = index % 2;
        const Vec3 my = second ? ahead * -1 : ahead, mine{-my.y, my.x, 0};
        const double way = course(my), gate = 55 * tasFor(s, model_.cruiseSpeed);
        const double lane = 45.0 + 60 * (index / 2);
        const double left = -dot(off, my), radius = turnRadius(v, model_.bank);
        // How far the others are from the point, on average.
        double others = 0;
        for (const Traffic* m : members) others += norm(flat(offsetNed(*order.point, m->position))) / count;
        const auto even = [&](double ahead) { // keeps the distances equal; ahead: how much nearer to the end of the leg this one is
            speed_ = clamp(model_.cruiseSpeed - clamp(0.1 * ahead, -0.18 * v, 0.18 * v) * s.calibrated / v, 1.15 * model_.minSpeed, 0.95 * model_.maxSpeed);
        };
        altitude_ = team.altitude + (team.stage < 3 ? 80 * index : 0); // different heights until everybody is in line
        speed_ = model_.cruiseSpeed;
        if (team.stage == 0) {
            // Together over the point first, so that both sides begin at the same moment.
            const double away = norm(flat(off)), near = std::max(1800.0, 1.4 * radius);
            phase_ = text("on the way to the point, %.1f km", away / 1000);
            bool all = true;
            for (const Traffic* m : members) all = all && norm(flat(offsetNed(*order.point, m->position))) < 1.5 * near;
            if (all || team.stageTime > 900) next();
            if (away > near) return steerTo(course(off * -1));
            return cruise(s, ap, flyOrbit(s, {*order.point, near, true}), dt);
        }
        if (team.stage == 1) {
            // Out on a line beside the one to come back on.
            phase_ = text("going out, %.1f km from the point", left / 1000);
            if (left > gate) say("running in"), next();
            even(norm(flat(off)) - others);
            return cruise(s, ap, followLine(s, moved(*order.point, mine * (lane + 2 * radius)), way + kPi), dt);
        }
        if (team.stage == 2) {
            phase_ = "turning in";
            if (std::abs(wrapPi(way - track)) < 0.5) next();
            return cruise(s, ap, towards(s, way, track, Side::right, model_.bank), dt);
        }
        if (left > 500) even(others - norm(flat(off)));
        phase_ = text("%.1f km to the point", std::max(0.0, left) / 1000);
        if (left < -2500) return finish(way);
        // Late turns: not beside each other but on the line of its own.
        return cruise(s, ap, followLine(s, moved(*order.point, mine * lane), way, 7), dt);
    }

    case T::crossoverBreak: {
        // From a line, the ones on the left break to the right and the other way round, one above the other.
        if (team.stage == 0) {
            team.axis = normalized(flat(lead.velocity), {1, 0, 0});
            const Vec3 aside{-team.axis.y, team.axis.x, 0};
            Vec3 middle;
            for (const Traffic* m : members) middle = middle + offsetNed(s.position, m->position) * (1.0 / count);
            const double place = -dot(middle, aside);
            team.side = std::abs(place) < 5 ? (index % 2 ? -1 : 1) : place > 0 ? -1 : 1;
            next();
        }
        // First apart in height, then across.
        altitude_ = team.altitude + 50 * (index - 0.5 * (count - 1));
        if (team.stage == 1) {
            phase_ = "ready to break";
            if (team.stageTime > 12) say(team.side > 0 ? "breaking right" : "breaking left"), next();
            return steerTo(course(team.axis));
        }
        const double way = course(team.axis) + team.side * kPi / 2;
        phase_ = team.side > 0 ? "breaking to the right" : "breaking to the left";
        if (std::abs(wrapPi(way - track)) < 0.15) return finish(way);
        return pullTo(rightOf(path) * team.side + path * 0.2 + Vec3{0, 0, clamp(0.004 * (s.position.alt - altitude_), -0.2, 0.2)}, tasFor(s, model_.cruiseSpeed), 0.6);
    }

    case T::heart: {
        // Two draw one half each: standing in the sky if the engine can lift them that high, otherwise lying flat.
        if (index > 1) return phase_ = "watching the heart", finish(track);
        const bool standing = model_.afterburner && model_.maxLoad >= 7.5;
        const double side = index == 0 ? -1 : 1, speed = tasFor(s, model_.cruiseSpeed);
        const double r = standing ? speed * speed / (kGravity * (model_.aerobaticLoad - 1.8)) : 1.15 * turnRadius(speed, model_.aerobatic ? 0.9 : model_.bank);
        const Vec3 out = right * side, up = standing ? kUp : ahead;
        Line line;
        line.origin = *order.point;
        line.origin.alt = standing ? std::max(s.position.alt - s.heightAboveGround + 600, std::min(s.position.alt, 0.5 * model_.ceiling)) : s.position.alt;
        const double half = 60, entry = 45 * kDeg;
        Pen pen{line.points, out * half - ahead * (standing ? 1500 + r : 1500), ahead};
        line.apart = index * 100; // their ways to the beginning may cross
        line.points.push_back(pen.at);
        pen.straight(1500);
        // Into the slope of the first half, along the lobe until straight down, and out in front.
        line.smokeFrom = line.points.size() - 1;
        const Vec3 slope = out * std::sin(entry) + up * std::cos(entry);
        if (standing) pen.arc(normalized(slope), kPi / 2, r);
        else pen.arc(out, entry, r);
        pen.dir = slope;
        pen.straight(std::max(0.0, dot(pen.at, out) < half + 1 ? 2.414 * r : 2.414 * r - (dot(pen.at, out) - half) / std::sin(entry)));
        pen.arc(up * std::sin(entry) - out * std::cos(entry), kPi + entry, r);
        pen.dir = up * -1;
        line.smokeTo = line.points.size() - 1;
        pen.straight(0.4 * r);
        if (standing) pen.arc(ahead, kPi / 2, r);
        pen.straight(1200);
        speed_ = model_.cruiseSpeed;
        say(index == 0 ? "drawing the left half" : "drawing the right half");
        become(std::move(line));
        return flyLine(s, std::get<Line>(task_), ap, dt);
    }

    case T::missingMan: {
        if (index == 0) {
            const Demand d = runIn(9000);
            if (team.stage == 1 && along > 25 * v) return finish(order.heading);
            return d;
        }
        const double out = echelon, back = 0.9 * std::abs(echelon);
        const double leadAlong = dot(offsetNed(*order.point, lead.position), ahead);
        const bool leaves = index == std::min(2, count - 1);
        if (leaves && team.stage == 0 && leadAlong > 0 && leadAlong < 3000 && std::abs(wrapPi(course(lead.velocity) - order.heading)) < 0.3) {
            say("leaving the formation");
            smoke_ = true;
            next();
        }
        if (leaves && team.stage == 1) {
            phase_ = "climbing away";
            team.place.leader.clear();
            if (team.stageTime > 14 || s.calibrated < 1.4 * model_.minSpeed) return smoke_ = false, finish(order.heading - kPi / 3);
            return pullTo(ahead * 0.5 - right * 0.25 + kUp, tasFor(s, model_.maxSpeed), 0.7);
        }
        if (leadAlong > 24 * v && leadAlong < 40 * v) return rejoin(order.heading, out, back);
        const Demand d = beside(out, back, 0);
        return d;
    }

    case T::skyWriting: {
        if (index >= 5) return finish(track);
        // A line abreast, one aircraft for each line of the letters; each lets smoke go where its line has a dot.
        const double dot_ = std::max(90.0, 0.8 * tasFor(s, model_.cruiseSpeed));
        const double wide = dot_ * kLetterWidth * order.text.size();
        const int line = index == 0 ? 2 : index <= 2 ? index - 1 : index; // the leader flies in the middle
        const Demand d = index == 0 ? runIn(14000) : beside((line - 2) * dot_, 0, 0);
        const double column = (dot(off, ahead) + 0.5 * wide) / dot_;
        const bool lined = std::abs(wrapPi(track - order.heading)) < 0.15 && std::abs(dot(off, right) - (line - 2) * dot_) < 0.5 * dot_;
        smoke_ = false;
        if (lined && column >= 0 && column < kLetterWidth * double(order.text.size())) {
            const int c = int(column), at = c % kLetterWidth;
            const char what = char(std::toupper(static_cast<unsigned char>(order.text[std::size_t(c / kLetterWidth)])));
            if (at < 5) smoke_ = (letter(what)[std::size_t(line)] >> (4 - at) & 1) && column - c < 0.7;
            phase_ = text("writing %c", what);
        }
        if (lined && column > kLetterWidth * double(order.text.size()) + 2) return smoke_ = false, rejoin(order.heading, echelon, std::abs(echelon));
        return d;
    }
    default: break;
    }
    return cruise(s, ap, {0, 0}, dt);
}

} // namespace flight
