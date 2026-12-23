// What several do together. Everybody gets the same order and sees the same sky, so each can work out its own part.
#include "pilot_tools.h"

#include <algorithm>
#include <tuple>
#include <utility>

namespace flight {

const char* toString(TeamTactic tactic)
{
    switch (tactic) {
    case TeamTactic::wingman: return "leader and wingman";
    case TeamTactic::bracket: return "bracket";
    case TeamTactic::dragAndBag: return "drag and bag";
    case TeamTactic::weave: return "weave";
    case TeamTactic::split: return "defensive split";
    case TeamTactic::sandwich: return "sandwich";
    case TeamTactic::lufbery: return "Lufbery circle";
    case TeamTactic::shareRivals: return "sharing out rivals";
    case TeamTactic::regroup: return "regrouping";
    case TeamTactic::patrol: return "combat air patrol";
    case TeamTactic::escort: return "escort";
    case TeamTactic::sweep: return "sweep";
    case TeamTactic::pincer: return "pincer";
    case TeamTactic::highLow: return "high and low";
    case TeamTactic::decoy: return "decoy pair";
    case TeamTactic::pitchOut: return "pitch-out and rejoin";
    case TeamTactic::tacticalTurn: return "tactical turn";
    case TeamTactic::bombBurst: return "bomb burst";
    case TeamTactic::oppositionPass: return "opposition pass";
    case TeamTactic::crossoverBreak: return "crossover break";
    case TeamTactic::heart: return "heart";
    case TeamTactic::missingMan: return "missing man";
    case TeamTactic::skyWriting: return "sky writing";
    }
    return "";
}

namespace {

constexpr int kMostMembers = 40;

const Traffic* find(const std::vector<Traffic>& traffic, const std::string& id)
{
    for (const Traffic& t : traffic)
        if (t.id == id) return &t;
    return nullptr;
}

std::vector<const Traffic*> present(const std::vector<Traffic>& traffic, const std::vector<std::string>& ids)
{
    std::vector<const Traffic*> found;
    for (const std::string& id : ids)
        if (const Traffic* t = find(traffic, id)) found.push_back(t);
    return found;
}

const Traffic* nearest(const GeoPoint& from, const std::vector<const Traffic*>& to)
{
    const Traffic* best = nullptr;
    double least = 1e12;
    for (const Traffic* t : to)
        if (const double range = norm(offsetNed(from, t->position)); range < least) least = range, best = t;
    return best;
}

// The one of `rivals` that is behind `t` and points at it, if any.
const Traffic* chaserOf(const Traffic& t, const std::vector<const Traffic*>& rivals, double within)
{
    const Traffic* worst = nullptr;
    double least = within;
    for (const Traffic* r : rivals) {
        const Vec3 gap = offsetNed(r->position, t.position); // from the rival to its prey
        const double range = norm(gap);
        if (r->surface || range > least || angleBetween(gap, r->velocity) > 0.6 || angleBetween(gap, t.velocity) > 1.2) continue;
        least = range, worst = r;
    }
    return worst;
}

// Who takes whom: the shortest distances first, and nobody gets more company than needed. Everybody comes to the same result.
const Traffic* share(const std::vector<const Traffic*>& members, const std::vector<const Traffic*>& rivals, const std::string& me)
{
    struct Pair { double cost; std::size_t member, rival; };
    std::vector<Pair> pairs;
    for (std::size_t m = 0; m < members.size(); ++m)
        for (std::size_t r = 0; r < rivals.size(); ++r) {
            double cost = norm(offsetNed(members[m]->position, rivals[r]->position));
            if (members[m]->chasing == rivals[r]->id) cost -= 3000; // do not dither
            pairs.push_back({cost, m, r});
        }
    std::sort(pairs.begin(), pairs.end(), [](const Pair& a, const Pair& b) {
        return std::tie(a.cost, a.member, a.rival) < std::tie(b.cost, b.member, b.rival);
    });
    std::vector<bool> busy(members.size());
    std::vector<std::size_t> company(rivals.size());
    // First one each, then a second one each, and so on.
    for (std::size_t round = 1; round <= members.size(); ++round)
        for (const Pair& p : pairs) {
            if (busy[p.member] || company[p.rival] >= round) continue;
            busy[p.member] = true;
            ++company[p.rival];
            if (members[p.member]->id == me) return rivals[p.rival];
        }
    return nullptr;
}

} // namespace

Reply Pilot::flyTogether(TeamOrder order)
{
    if (model_.glider || towSpeed_ > 0) return {false, "not with a glider, nor with one on the rope"};
    using T = TeamTactic;
    const T what = order.tactic;
    const auto is = [&](std::initializer_list<T> list) { return std::find(list.begin(), list.end(), what) != list.end(); };
    const std::size_t least = is({T::shareRivals, T::regroup, T::patrol, T::escort, T::sweep}) ? 1 : 2;
    if (order.members.size() < least) return {false, text("%s needs at least %d aircraft", toString(what), int(least))};
    if (order.members.size() > kMostMembers) return {false, text("no more than %d aircraft in a team", kMostMembers)};
    if (order.rivals.empty() && is({T::bracket, T::dragAndBag, T::sandwich, T::shareRivals, T::pincer, T::highLow, T::decoy}))
        return {false, text("%s needs a rival", toString(what))};
    if (order.charge.empty() && what == T::escort) return {false, "escort whom?"};
    if (!order.point && is({T::patrol, T::sweep})) return {false, text("a %s needs a place", toString(what))};
    if (order.point && (std::abs(order.point->lat) > 89 || std::abs(order.point->lon) > 180)) return {false, "that is not a position on the map"};
    if (!order.point && is({T::oppositionPass, T::heart, T::missingMan, T::skyWriting})) return {false, text("%s: where?", toString(what))};
    if (what == T::skyWriting) {
        if (order.members.size() < 5) return {false, "writing takes five aircraft, one for each line of the letters"};
        if (order.text.empty() || order.text.size() > 16) return {false, "write what? Up to 16 letters and digits"};
    }
    if (what == T::missingMan && order.members.size() < 3) return {false, "it takes three or more to miss one"};
    if (!model_.aerobatic && !is({T::tacticalTurn, T::oppositionPass, T::heart, T::skyWriting, T::regroup, T::lufbery, T::weave, T::patrol})) return {false, "this aircraft is not built for that"};
    if (!(order.size >= 500 && order.size <= 200000)) return {false, "the size can be between 0.5 and 200 km"};
    Team team;
    team.duel.rivals = order.rivals;
    team.altitude = altitude_;
    order.heading = wrap2Pi(order.heading);
    team.order = std::move(order);
    speed_ = clamp(speed_, 1.2 * model_.minSpeed, std::max(model_.cruiseSpeed, 1.2 * model_.minSpeed));
    become(std::move(team));
    return {true, text("%s, with %d aircraft", toString(what), int(std::get<Team>(task_).order.members.size()))};
}

std::string Pilot::group() const
{
    const auto* t = std::get_if<Team>(&task_);
    return t && !t->fighting ? t->order.members.front() : "";
}

Demand Pilot::flyTeam(const State& s, Team& team, const std::vector<Traffic>& traffic, const std::string& ownId, const Autopilot& ap, double dt)
{
    using T = TeamTactic;
    const TeamOrder& order = team.order;
    const std::vector<const Traffic*> members = present(traffic, order.members);
    std::vector<const Traffic*> rivals = present(traffic, order.rivals);
    const int count = int(members.size());
    int index = 0;
    while (index < count && members[std::size_t(index)]->id != ownId) ++index;
    if (index == count) { // the order was not for this one
        levelOff();
        return cruise(s, ap, {0, 0}, dt);
    }
    const Traffic& self = *members[std::size_t(index)];
    const double track = course(s.velocity);
    const bool wasFighting = std::exchange(team.fighting, false);
    team.stageTime += dt;
    const auto next = [&] { ++team.stage, team.stageTime = 0; };
    const auto tell = [&](const std::string& what) {
        if (team.told != what) say(team.told = what);
    };
    phase_ = toString(order.tactic);

    // The things that every part is made of.
    const auto fight = [&](const std::string& whom, bool defend) {
        if (!wasFighting) team.duel.arena.reset(), team.duel.target.clear();
        team.fighting = true;
        team.place.leader.clear();
        team.duel.only = whom;
        team.duel.defend = defend;
        return flyDuel(s, team.duel, traffic, ownId, ap, dt);
    };
    const auto steerTo = [&](double heading, double bank = 0) {
        return cruise(s, ap, towards(s, heading, track, Side::shortest, bank > 0 ? bank : model_.bank), dt);
    };
    const auto flyBeside = [&](const Traffic& lead, double right, double behind, double above) {
        if (team.place.leader != lead.id) team.place = {};
        team.place.leader = lead.id;
        team.place.right = right, team.place.behind = behind, team.place.above = above;
        // Nobody follows a leader straight up until the speed is gone: level off and look for it from there.
        const double steep = climbAngle(pathOf(s));
        if (steep > 50 * kDeg || (steep > 20 * kDeg && s.calibrated < 1.6 * model_.minSpeed)) {
            const Vec3 aim = normalized(flat(offsetNed(s.position, lead.position)), flat(pathOf(s)));
            return steer(s, aim + Vec3{0, 0, 0.1}, tasFor(s, model_.cruiseSpeed), 0.8, s.heightAboveGround, s.position.alt, team.duel.tired, traffic, ownId, ap, dt);
        }
        return *flyFormation(s, team.place, traffic, ownId, ap, dt); // the leader is there
    };
    const auto shared = [&]() -> Demand {
        const Traffic* mine = share(members, rivals, ownId);
        if (mine) tell("taking " + mine->id);
        return fight(mine ? mine->id : "", true);
    };
    const auto finish = [&](const char* why) {
        say(why);
        levelOff();
        return cruise(s, ap, {0, 0}, dt);
    };
    const auto middle = [&](const std::vector<const Traffic*>& of) {
        Vec3 sum;
        for (const Traffic* t : of) sum = sum + offsetNed(s.position, t->position);
        return moved(s.position, sum * (1.0 / std::max<std::size_t>(1, of.size())));
    };
    const auto near = [&](const GeoPoint& place, double within) {
        std::vector<const Traffic*> found;
        for (const Traffic* r : rivals)
            if (distance(place, r->position) < within) found.push_back(r);
        return found;
    };
    // Pairs: the one with the even number leads, the next one follows.
    const Traffic* partner = nullptr;
    if ((index ^ 1) < count) partner = members[std::size_t(index ^ 1)];

    if (order.tactic >= T::pitchOut) return flyDisplay(s, team, members, index, traffic, ownId, ap, dt);

    switch (order.tactic) {
    default: break;
    case T::shareRivals:
        if (rivals.empty()) return finish("no rivals left");
        return shared();

    case T::wingman: {
        if (index % 2 == 0) { // leads the pair
            if (rivals.empty()) return phase_ = "leading, looking around", steerTo(team.stage ? team.side : (team.stage = 1, team.side = track));
            std::vector<const Traffic*> leaders;
            for (int i = 0; i < count; i += 2) leaders.push_back(members[std::size_t(i)]);
            const Traffic* mine = share(leaders, rivals, ownId);
            return fight(mine ? mine->id : "", true);
        }
        const Traffic& lead = *partner;
        const Traffic* chaser = chaserOf(lead, rivals, 2500);
        if (chaser) team.told = chaser->id, team.calm = 0;
        else team.calm += dt;
        // Stay on it until it has been gone for a while.
        if (!team.told.empty() && (team.calm > 6 || !find(traffic, team.told))) team.told.clear(), say("back to " + lead.id);
        if (!team.told.empty()) {
            if (team.stage == 0) say(lead.id + ", " + team.told + " is behind you, I am on it");
            team.stage = 1;
            return fight(team.told, false);
        }
        team.stage = 0;
        const Demand d = flyBeside(lead, 220, 260, 50);
        phase_ = "watching behind " + lead.id;
        return d;
    }

    case T::bracket:
    case T::pincer:
    case T::highLow:
    case T::decoy: {
        if (rivals.empty()) return finish("no rivals left");
        const GeoPoint us = middle(members);
        const Traffic& rival = *nearest(us, rivals);
        const Vec3 gap = offsetNed(s.position, rival.position);
        if (team.stage == 0) {
            team.axis = normalized(flat(offsetNed(us, rival.position)), {1, 0, 0});
            next();
        }
        if (team.stage == 1) {
            const Vec3 sideways{-team.axis.y, team.axis.x, 0};
            const bool second = index >= (count + 1) / 2;
            const bool bait = index < std::max(1, std::min(2, count - 1));
            double wide = 0, above = 0, back = 0, start = 0;
            switch (order.tactic) {
            case T::bracket: wide = 3000, start = 3600; break;
            case T::pincer: wide = 9000, start = 9800; break;
            case T::highLow: wide = 500, above = second ? -1000 : 1200, start = 2600; break;
            default: back = bait ? 0 : 6000, above = bait ? 0 : 1500, start = 2500; break; // the decoys go first
            }
            // Everybody turns in at the same moment: when the first one is there.
            bool now = team.stageTime > 240;
            for (const Traffic* m : members) now = now || norm(flat(offsetNed(m->position, rival.position))) < start;
            if (now) {
                say(order.tactic == T::decoy && !bait ? "they took the bait, going in" : "now, turning in on " + rival.id);
                altitude_ = s.position.alt;
                next();
                return shared();
            }
            const Vec3 place = gap + sideways * ((second ? 1 : -1) * wide + (index % 2 ? 150 : 0)) - team.axis * back + flat(rival.velocity) * std::min(40.0, 0.5 * norm(gap) / s.airspeed);
            altitude_ = clamp(rival.position.alt + above + 60 * (index % 2), s.position.alt - s.heightAboveGround + 3 * floor_, 0.8 * model_.ceiling);
            speed_ = back > 0 ? model_.cruiseSpeed : 0.8 * model_.maxSpeed;
            phase_ = text("%s, %s, %.1f km from %s", toString(order.tactic),
                          order.tactic == T::highLow ? second ? "going low" : "going high" : order.tactic == T::decoy ? bait ? "the decoy" : "waiting behind" : second ? "going right" : "going left",
                          norm(gap) / 1000, rival.id.c_str());
            // Those who wait keep their distance instead of flying to a point behind them.
            if (back > 0 && dot(flat(place), team.axis) < 0) return steerTo(course(team.axis) + (std::fmod(team.stageTime, 40) < 20 ? 1.0 : -1.0));
            return steerTo(course(place), std::min(1.1, 1.4 * model_.bank));
        }
        return shared();
    }

    case T::dragAndBag: {
        if (rivals.empty()) return finish("no rivals left");
        const Traffic& bait = *members.front();
        const Traffic* prey = chaserOf(bait, rivals, 6000);
        const Traffic& rival = prey ? *prey : *nearest(bait.position, rivals);
        bool caught = false;
        for (int i = 1; i < count; ++i) {
            const Traffic& m = *members[std::size_t(i)];
            const Vec3 gap = offsetNed(m.position, rival.position);
            caught = caught || (norm(gap) < 900 && angleBetween(gap, m.velocity) < 0.6 && angleBetween(gap, rival.velocity) < 0.9);
        }
        team.calm = caught ? team.calm + dt : std::max(0.0, team.calm - dt);
        if (team.stage < 2 && team.calm > 3) {
            team.stage = 2;
            say(index == 0 ? rival.id + " is caught, turning back" : "behind " + rival.id);
        }
        if (team.stage == 2) return shared();
        const Vec3 gap = offsetNed(s.position, rival.position);
        if (index == 0) {
            // Away from it, just fast enough to stay interesting.
            const double range = norm(gap);
            const Vec3 away = normalized(flat(gap) * -1, flat(pathOf(s)));
            if (team.stage == 0) team.axis = away, team.stage = 1;
            if (angleBetween(team.axis, away) > 0.6) team.axis = normalized(team.axis * 50 + away, away);
            speed_ = clamp((norm(rival.velocity) + clamp(0.05 * (1300 - range), -60, 60)) * s.calibrated / s.airspeed, 1.3 * model_.minSpeed, 0.93 * model_.maxSpeed);
            phase_ = text("dragging %s, %.1f km behind me", rival.id.c_str(), range / 1000);
            return steerTo(course(team.axis) + 0.35 * std::sin(team.stageTime / 6), std::min(1.1, 1.5 * model_.bank));
        }
        const Vec3 toBait = offsetNed(s.position, bait.position);
        if (norm(offsetNed(bait.position, rival.position)) < 3500 && dot(offsetNed(rival.position, s.position), rival.velocity) < 1500 * norm(rival.velocity)) {
            tell("it follows " + bait.id + ", going in behind it");
            return fight(rival.id, false);
        }
        // Beside the way of the bait, outside of what the chaser looks at.
        const Vec3 along = normalized(flat(bait.velocity), {1, 0, 0}), aside{-along.y, along.x, 0};
        const Vec3 place = toBait + aside * ((index % 2 ? 1 : -1) * (2500.0 + 300 * (index / 2))) + flat(bait.velocity) * 8;
        altitude_ = clamp(bait.position.alt + 300 + 60 * index, s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
        speed_ = clamp((norm(bait.velocity) + 0.04 * dot(toBait, along)) * s.calibrated / s.airspeed, 1.3 * model_.minSpeed, 0.93 * model_.maxSpeed);
        phase_ = "waiting beside " + bait.id;
        return steerTo(course(place), std::min(1.1, 1.4 * model_.bank));
    }

    case T::weave: {
        // Two aircraft side by side turn towards each other, cross, and turn back again: each sees who is behind the other.
        if (!partner) return phase_ = "nobody to weave with", steerTo(order.heading);
        const Vec3 ahead = towardsCourse(order.heading), right{-ahead.y, ahead.x, 0};
        const Vec3 gap = offsetNed(s.position, partner->position);
        const double aside = dot(gap, right), wide = std::max(900.0, 1.6 * turnRadius(tasFor(s, speed_), 1.0));
        const Traffic* chaser = rivals.empty() ? nullptr : chaserOf(*partner, rivals, 1800);
        if (chaser && model_.aerobatic) team.told = chaser->id, team.calm = 0;
        else team.calm += dt;
        if (!team.told.empty() && team.calm < 4 && find(traffic, team.told)) {
            if (team.stage < 100) say(partner->id + ", turn to me, " + team.told + " is behind you"), team.stage = 100;
            return fight(team.told, false);
        }
        if (team.stage >= 100) team.stage = 0, team.told.clear();
        if (team.side == 0) team.side = index % 2 ? 1 : -1; // first a little apart
        // Too far apart: towards the other one.
        if (std::abs(aside) > wide && aside * team.side < 0) team.side = -team.side;
        // The one that is ahead flies a little slower. A small step in height, so that nothing happens at the crossing.
        altitude_ = team.altitude + (index % 2 ? 45 : -45);
        const double keep = speed_;
        speed_ = clamp(speed_ + clamp(0.06 * dot(gap, ahead), -12, 12), 1.15 * model_.minSpeed, 0.95 * model_.maxSpeed);
        phase_ = text("weaving with %s, %.0f m apart", partner->id.c_str(), std::abs(aside));
        const Demand d = steerTo(order.heading + team.side * 45 * kDeg, std::max(model_.bank, model_.aerobatic ? 1.0 : 0));
        speed_ = keep;
        return d;
    }

    case T::split:
        if (team.stage == 0) {
            team.side = track + (index % 2 ? 75 : -75) * kDeg;
            altitude_ = std::max(s.position.alt + (index % 2 ? -400 : 400), s.position.alt - s.heightAboveGround + 3 * floor_);
            speed_ = 0.85 * model_.maxSpeed;
            say(index % 2 ? "splitting right and low" : "splitting left and high");
            next();
        }
        if (team.stageTime < 10) return phase_ = "splitting", steerTo(team.side, 1.15);
        if (rivals.empty()) return finish("nobody followed");
        // Whoever has somebody behind defends; the other one is free to come back.
        return shared();

    case T::sandwich: {
        const Traffic *chased = nullptr, *chaser = nullptr;
        double least = 3000;
        for (const Traffic* m : members)
            if (const Traffic* c = chaserOf(*m, rivals, least)) chased = m, chaser = c, least = norm(offsetNed(m->position, c->position));
        if (!chased) {
            if (rivals.empty()) return finish("no rivals left");
            return shared();
        }
        if (chased == &self) {
            const std::vector<const Traffic*> others = [&] {
                std::vector<const Traffic*> list;
                for (const Traffic* m : members) if (m != &self) list.push_back(m);
                return list;
            }();
            // Turn so that the one behind has to fly past the noses of the others.
            const Vec3 to = offsetNed(s.position, nearest(s.position, others)->position);
            tell(chaser->id + " is behind me, dragging it past you");
            team.fighting = true;
            const Demand d = steer(s, normalized(flat(to), pathOf(s)), tasFor(s, 0.9 * model_.maxSpeed), 0.75, s.heightAboveGround, s.position.alt, team.duel.tired, traffic, ownId, ap, dt);
            phase_ = "in front of " + chaser->id;
            return d;
        }
        tell("closing the sandwich around " + chaser->id);
        return fight(chaser->id, false);
    }

    case T::lufbery: {
        // One behind the other in a circle: whoever gets behind one has the next one behind.
        if (team.stage == 0) {
            team.track.fix = order.point ? *order.point : middle(members);
            team.altitude = 0;
            for (const Traffic* m : members) team.altitude += m->position.alt / count;
            next();
        }
        if (index + 1 <= count && count > 1 && !rivals.empty()) {
            const Traffic& ahead = *members[std::size_t((index + count - 1) % count)];
            if (const Traffic* chaser = chaserOf(ahead, rivals, 1500); chaser && model_.aerobatic) {
                tell(chaser->id + " is behind " + ahead.id + ", mine");
                return fight(chaser->id, false);
            }
        }
        team.told.clear();
        const double radius = clamp(0.5 * order.size, 1.3 * turnRadius(tasFor(s, speed_), 1.0), 20000);
        const GeoPoint& centre = team.track.fix;
        altitude_ = std::max(team.altitude, s.position.alt - s.heightAboveGround + 2 * floor_);
        // Clockwise, each a slot behind the one before.
        double behind = 0;
        if (index > 0) {
            const Traffic& ahead = *members[std::size_t(index - 1)];
            const double apart = wrap2Pi(bearing(centre, ahead.position) - bearing(centre, s.position));
            behind = wrapPi(apart - 2 * kPi / count);
        }
        const double off = std::abs(distance(centre, s.position) - radius);
        // While they sort themselves out, everybody has a height of their own.
        if (off > 300 || std::abs(behind) > 0.25) altitude_ += 80 * (index - 0.5 * (count - 1));
        phase_ = off < 300 && std::abs(behind) < 0.15 ? "in the circle" : "finding a place in the circle";
        const double keep = speed_;
        speed_ = clamp(speed_ * (1 + clamp(0.5 * behind, -0.15, 0.2)), 1.2 * model_.minSpeed, 0.95 * model_.maxSpeed);
        Orbit circle{centre, radius, true};
        Sideways turn = flyOrbit(s, circle);
        turn.bank = std::max(turn.bank, model_.aerobatic ? 1.1 : 0);
        const Demand d = cruise(s, ap, turn, dt);
        speed_ = keep;
        return d;
    }

    case T::regroup: {
        const Traffic& lead = *members.front();
        if (index > 0) {
            // A place in echelon, on both sides. From here on this is an ordinary formation.
            const double out = 60.0 * ((index + 1) / 2);
            say("back to " + lead.id);
            Formation f;
            f.leader = lead.id, f.right = index % 2 ? out : -out, f.behind = 0.8 * out;
            become(f);
            if (const auto d = flyFormation(s, std::get<Formation>(task_), traffic, ownId, ap, dt)) return *d;
            return cruise(s, ap, {0, 0}, dt);
        }
        if (team.stage == 0) {
            team.track.fix = order.point ? *order.point : middle(members);
            next();
        }
        int here = 0;
        for (const Traffic* m : members) here += m != &self && m->leader == ownId && norm(offsetNed(s.position, m->position)) < 60.0 * count + 400;
        phase_ = text("waiting at the meeting point, %d of %d here", here + 1, count);
        if (here == count - 1 && team.stageTime > 5) {
            say("everybody is back");
            const double heading = order.heading;
            become(Cruise{heading, Side::shortest});
            return steerTo(heading);
        }
        return cruise(s, ap, flyOrbit(s, {team.track.fix, std::max(3000.0, 2 * turnRadius(tasFor(s, speed_), model_.bank)), true}), dt);
    }

    case T::patrol: {
        if (team.stage == 0) {
            team.track.fix = *order.point;
            team.track.inbound = order.heading;
            team.track.leg = std::max(order.size, 4000.0);
            next();
        }
        // Who comes near the patrol is met; the others go on.
        if (const auto close = near(*order.point, team.stage == 2 ? 30000 : 22000); !close.empty() && !lowFuel_ && model_.aerobatic) {
            if (team.stage != 2) say("somebody is coming, going to meet " + close.front()->id);
            team.stage = 2;
            rivals = close;
            return shared();
        }
        if (team.stage == 2) say("back to the patrol"), team.stage = 1, team.track.stage = Holding::Stage::toFix;
        std::vector<const Traffic*> fresh;
        for (const Traffic* m : members)
            if (!m->lowFuel) fresh.push_back(m);
        const int slot = int(std::find(fresh.begin(), fresh.end(), &self) - fresh.begin());
        const bool reserve = lowFuel_ || slot >= 4;
        const Vec3 threat = towardsCourse(order.heading);
        if (reserve) {
            if (!team.reserve && lowFuel_) say("low on fuel, leaving the patrol");
            team.reserve = true;
            const GeoPoint home = moved(*order.point, threat * -(team.track.leg + 15000));
            altitude_ = clamp(team.altitude - 300.0 * (index + 1), s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
            phase_ = lowFuel_ ? "low on fuel, waiting behind the patrol" : "in reserve behind the patrol";
            return cruise(s, ap, flyOrbit(s, {home, std::max(3000.0, 1.6 * turnRadius(tasFor(s, speed_), model_.bank)), true}), dt);
        }
        if (team.reserve) team.reserve = false, say("taking a place in the patrol"), team.track.stage = Holding::Stage::toFix;
        altitude_ = team.altitude;
        if (slot % 2 == 1) return flyBeside(*fresh[std::size_t(slot - 1)], 250, 200, 30);
        team.place.leader.clear();
        const double keep = speed_;
        if (slot == 2) {
            // The second pair flies away while the first one looks ahead, and the other way round.
            const Vec3 side{-threat.y, threat.x, 0};
            const auto phase = [&](const Traffic& t) {
                const Vec3 off = offsetNed(*order.point, t.position);
                const double back = clamp(-dot(off, threat) / team.track.leg, 0, 1);
                return dot(t.velocity, threat) > 0 ? 0.5 * (1 - back) : 0.5 + 0.5 * back;
            };
            double error = phase(*fresh[0]) + 0.5 - phase(self);
            error -= std::round(error);
            speed_ = clamp(speed_ * (1 + clamp(0.8 * error, -0.15, 0.15)), 1.15 * model_.minSpeed, 0.95 * model_.maxSpeed);
        }
        const Demand d = cruise(s, ap, flyHolding(s, team.track), dt);
        if (std::cos(track - order.heading) > 0.7) phase_ = "on patrol, facing the threat";
        else phase_ = "on patrol, " + phase_;
        speed_ = keep;
        return d;
    }

    case T::escort: {
        const Traffic* charge = find(traffic, order.charge);
        if (!charge) return finish("nobody left to escort");
        const auto close = near(charge->position, team.stage == 2 ? 14000 : 9000);
        if (!close.empty()) {
            // The nearest escorts go, one for each, and a second one if there are enough.
            rivals = close;
            const Traffic* mine = share(members, rivals, ownId);
            int rank = 0;
            for (const Traffic* m : members)
                rank += m != &self && norm(offsetNed(m->position, mine->position)) < norm(offsetNed(s.position, mine->position));
            if (rank < 2 * int(rivals.size())) {
                if (team.stage != 2) say(mine->id + " comes near " + order.charge + ", turning towards it");
                team.stage = 2;
                return fight(mine->id, true);
            }
        }
        if (team.stage == 2) team.stage = 1, team.side = 0, say("back to " + order.charge);
        if (staysOverhead(s, *charge, 300, dt)) return circleOver(s, *charge, traffic, ownId, ap, dt);
        const Vec3 along = normalized(flat(charge->velocity), {1, 0, 0}), right{-along.y, along.x, 0};
        const Vec3 gap = offsetNed(s.position, charge->position);
        const double slow = norm(flat(charge->velocity)), away = norm(flat(gap));
        const double lane = (index % 2 ? 1 : -1) * (900.0 + 700 * (index / 2)), aside = -dot(gap, right), ahead = -dot(gap, along);
        altitude_ = clamp(charge->position.alt + 350 + 60 * index, s.position.alt - s.heightAboveGround + 2 * floor_, model_.ceiling);
        speed_ = std::max(model_.cruiseSpeed, std::min(1.25 * slow * s.calibrated / s.airspeed, 0.93 * model_.maxSpeed));
        if (away > 6000 + std::abs(lane)) {
            speed_ = 0.85 * model_.maxSpeed;
            phase_ = text("on the way to %s, %.1f km", order.charge.c_str(), away / 1000);
            return steerTo(course(gap + right * lane + flat(charge->velocity) * std::min(120.0, away / s.airspeed)));
        }
        // Faster than the one below: weave, as steeply as it takes to stay above it.
        if (team.side == 0) team.side = aside < lane ? 1 : -1;
        if (aside > lane + 500) team.side = -1;
        if (aside < lane - 500) team.side = 1;
        const double pace = clamp((slow - clamp(0.02 * ahead, -0.5 * slow, 0.5 * slow)) / std::max(1.0, norm(flat(s.velocity))), -0.2, 1);
        phase_ = "weaving above " + order.charge;
        return steerTo(course(along) + team.side * std::max(8 * kDeg, std::acos(pace)), std::min(1.1, 1.3 * model_.bank));
    }

    case T::sweep: {
        const Vec3 ahead = towardsCourse(order.heading), right{-ahead.y, ahead.x, 0};
        if (const auto close = near(s.position, team.stage == 2 ? 14000 : 10000); !close.empty()) {
            if (team.stage != 2) say("found " + close.front()->id);
            team.stage = 2;
            rivals = close;
            return shared();
        }
        if (team.stage == 2) team.stage = 1, say("going on with the sweep"), altitude_ = team.altitude;
        const Vec3 off = offsetNed(*order.point, s.position);
        if (index % 2 == 1) {
            const Demand d = flyBeside(*partner, 250, 200, 30);
            if (dot(off, ahead) > 0.5 * order.size + 500) return finish("the area is clear");
            return d;
        }
        const int pairs = (count + 1) / 2;
        const double lane = (index / 2 - 0.5 * (pairs - 1)) * 3000;
        const double keep = speed_;
        if (index > 0) speed_ = clamp(speed_ + clamp(0.03 * dot(offsetNed(s.position, members[0]->position), ahead), -25, 40), 1.2 * model_.minSpeed, 0.93 * model_.maxSpeed);
        altitude_ = team.altitude;
        phase_ = text("sweeping, %.0f km to go", std::max(0.0, 0.5 * order.size - dot(off, ahead)) / 1000);
        if (dot(off, ahead) > 0.5 * order.size) return finish("the area is clear");
        const Demand d = cruise(s, ap, followLine(s, moved(*order.point, right * lane), order.heading), dt);
        speed_ = keep;
        return d;
    }
    }
    return cruise(s, ap, {0, 0}, dt);
}

} // namespace flight
