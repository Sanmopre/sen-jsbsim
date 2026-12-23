#include "smart_aircraft.h"

#include "convert.h"

#include <algorithm>
#include <cmath>

namespace fleet {

using flight::kFoot;
using flight::kKnot;

namespace {

bool onTheMap(double latitude, double longitude) { return std::abs(latitude) <= 85 && std::abs(longitude) <= 180; }

} // namespace

SmartAircraftImpl::SmartAircraftImpl(flight::Aircraft& aircraft, Team team, std::uint16_t number,
                                     std::function<bool(const std::string&)> isFlying)
    : SmartAircraftBase(aircraft.name()),
      aircraft_(&aircraft),
      isFlying_(std::move(isFlying)),
      entity_(std::make_shared<Entity>(aircraft, team, number))
{
    setNextTeam(team);
    setNextModel(describe(aircraft.model()));
    // Without these it would show up at zero height off the coast of Africa until the first update.
    setNextInstruments(readInstruments(aircraft));
    setNextMission(readMission(aircraft.pilot()));
}

void SmartAircraftImpl::show(sen::TimeStamp time, bool instruments)
{
    entity_->show(*aircraft_, time);
    for (const std::string& text : aircraft_->pilot().takeNews()) news(text);
    if (!instruments) return;
    setNextInstruments(readInstruments(*aircraft_));
    setNextMission(readMission(aircraft_->pilot()));
    setNextParts(entity_->parts());
}

Reply SmartAircraftImpl::tell(std::initializer_list<double> numbers,
                              const std::function<flight::Reply(flight::Pilot&)>& command)
{
    if (!aircraft_) return {false, "this aircraft has left"};
    for (const double n : numbers)
        if (!std::isfinite(n)) return {false, "that is not a number"};
    const Reply reply = toReply(command(aircraft_->pilot()));
    if (reply.accepted) setNextMission(readMission(aircraft_->pilot()));
    return reply;
}

Reply SmartAircraftImpl::flyHeadingImpl(f64 headingDeg, const Side& side)
{
    return tell({headingDeg}, [&](flight::Pilot& p) { return p.setHeading(toRadians(headingDeg), toFlight(side)); });
}

Reply SmartAircraftImpl::setAltitudeImpl(f64 altitudeFt)
{
    return tell({altitudeFt}, [&](flight::Pilot& p) { return p.setAltitude(altitudeFt * kFoot); });
}

Reply SmartAircraftImpl::setSpeedImpl(f64 speedKt)
{
    return tell({speedKt}, [&](flight::Pilot& p) { return p.setSpeed(speedKt * kKnot); });
}

Reply SmartAircraftImpl::flyRouteImpl(const Route& route, bool repeat)
{
    std::vector<flight::Waypoint> points;
    for (const Waypoint& w : route) {
        if (!std::isfinite(w.altitudeFt) || !std::isfinite(w.speedKt) || !onTheMap(w.latitudeDeg, w.longitudeDeg))
            return {false, "waypoint " + std::to_string(points.size() + 1) + " is not on the map"};
        flight::Waypoint p;
        p.position = {w.latitudeDeg, w.longitudeDeg, w.altitudeFt * kFoot};
        p.hasAltitude = w.altitudeFt != 0;
        if (w.speedKt != 0) p.speed = w.speedKt * kKnot;
        points.push_back(p);
    }
    return tell({}, [&](flight::Pilot& p) { return p.flyRoute(points, repeat); });
}

Reply SmartAircraftImpl::orbitImpl(f64 latitudeDeg, f64 longitudeDeg, f64 radiusKm, bool clockwise)
{
    if (!onTheMap(latitudeDeg, longitudeDeg)) return {false, "that point is not on the map"};
    return tell({radiusKm}, [&](flight::Pilot& p) {
        return p.orbit({latitudeDeg, longitudeDeg, 0}, radiusKm * 1000, clockwise);
    });
}

Reply SmartAircraftImpl::joinFormationImpl(const std::string& leader, f64 rightM, f64 behindM, f64 aboveM)
{
    if (leader == getName()) return {false, "an aircraft cannot follow itself"};
    if (!isFlying_(leader)) return {false, "there is nobody called " + leader};
    return tell({rightM, behindM, aboveM},
                [&](flight::Pilot& p) { return p.joinFormation(leader, rightM, behindM, aboveM); });
}

Reply SmartAircraftImpl::hardTurnImpl(f64 headingDeg, const Side& side, f64 loadG)
{
    return tell({headingDeg, loadG},
                [&](flight::Pilot& p) { return p.hardTurn(toRadians(headingDeg), toFlight(side), loadG); });
}

Reply SmartAircraftImpl::flyFigureImpl(const Figure& figure, const Side& side)
{
    return tell({}, [&](flight::Pilot& p) { return p.flyFigure(toFlight(figure), side != Side::left); });
}

std::string SmartAircraftImpl::wrongWith(const NameList& rivals) const
{
    for (const std::string& name : rivals) {
        if (name == getName()) return "an aircraft cannot be its own rival";
        if (!isFlying_(name)) return "there is nobody called " + name;
    }
    return {};
}

Reply SmartAircraftImpl::chaseImpl(const std::string& target, f64 distanceM)
{
    if (const std::string wrong = wrongWith({target}); !wrong.empty()) return {false, wrong};
    return tell({distanceM}, [&](flight::Pilot& p) { return p.chase(target, distanceM); });
}

Reply SmartAircraftImpl::evadeImpl(const NameList& rivals)
{
    if (const std::string wrong = wrongWith(rivals); !wrong.empty()) return {false, wrong};
    return tell({}, [&](flight::Pilot& p) { return p.evade({rivals.begin(), rivals.end()}); });
}

Reply SmartAircraftImpl::mockFightImpl(const NameList& rivals)
{
    if (const std::string wrong = wrongWith(rivals); !wrong.empty()) return {false, wrong};
    return tell({}, [&](flight::Pilot& p) { return p.mockFight({rivals.begin(), rivals.end()}); });
}

Reply SmartAircraftImpl::dropFlaresImpl(u32 count)
{
    if (!aircraft_) return {false, "this aircraft has left"};
    return toReply(aircraft_->dropFlares(static_cast<int>(std::min<u32>(count, 1000))));
}

Reply SmartAircraftImpl::fireMissileImpl(const std::string& target)
{
    if (!aircraft_) return {false, "this aircraft has left"};
    if (target == getName()) return {false, "an aircraft cannot fire at itself"};
    if (!isFlying_(target)) return {false, "there is nobody called " + target};
    return toReply(aircraft_->fireMissile(target));
}

Reply SmartAircraftImpl::fireBulletsImpl(u32 count)
{
    if (!aircraft_) return {false, "this aircraft has left"};
    return toReply(aircraft_->fireBullets(static_cast<int>(std::min<u32>(count, 1000))));
}

Reply SmartAircraftImpl::levelOffImpl()
{
    return tell({}, [](flight::Pilot& p) { return p.levelOff(); });
}

} // namespace fleet
