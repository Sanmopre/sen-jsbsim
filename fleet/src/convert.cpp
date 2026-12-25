#include "convert.h"

#include "sen/util/dr/settable_dead_reckoner.h"

#include <cmath>

namespace fleet {

using flight::kFoot;
using flight::kKnot;

namespace {

constexpr double kDegree = 3.14159265358979323846 / 180;

} // namespace

double toRadians(double degrees) { return degrees * kDegree; }
double toDegrees(double radians) { return radians / kDegree; }

double toBearing(double radians)
{
    const double degrees = std::fmod(toDegrees(radians), 360.0);
    return degrees < 0 ? degrees + 360 : degrees;
}

flight::Side toFlight(Side side)
{
    switch (side) {
    case Side::left: return flight::Side::left;
    case Side::right: return flight::Side::right;
    case Side::shortest: break;
    }
    return flight::Side::shortest;
}

// These lists are the same on both sides, in the same order.
static_assert(static_cast<int>(Figure::cobra) + 1 == flight::kFigures);
static_assert(static_cast<int>(Exercise::highAlphaPass) + 1 == flight::kExercises);
static_assert(static_cast<int>(Tactic::identify) + 1 == flight::kTactics);
static_assert(static_cast<int>(TeamTactic::skyWriting) + 1 == flight::kTeamTactics);
static_assert(static_cast<int>(SearchPattern::sector) == static_cast<int>(flight::Search::sector));

flight::Figure toFlight(Figure figure) { return static_cast<flight::Figure>(figure); }
flight::Exercise toFlight(Exercise exercise) { return static_cast<flight::Exercise>(exercise); }
flight::Failure toFlight(Failure failure) { return static_cast<flight::Failure>(failure); }
flight::Search toFlight(SearchPattern pattern) { return static_cast<flight::Search>(pattern); }
flight::Tactic toFlight(Tactic tactic) { return static_cast<flight::Tactic>(tactic); }

flight::TeamOrder toFlight(const TeamOrder& order)
{
    flight::TeamOrder o;
    o.tactic = static_cast<flight::TeamTactic>(order.tactic);
    o.members.assign(order.members.begin(), order.members.end());
    o.rivals.assign(order.rivals.begin(), order.rivals.end());
    o.charge = order.charge;
    if (order.hasPoint) o.point = flight::GeoPoint{order.latitudeDeg, order.longitudeDeg, 0};
    o.heading = toRadians(order.headingDeg);
    if (order.sizeKm > 0) o.size = order.sizeKm * 1000;
    o.text = order.text;
    return o;
}

flight::Weather toFlight(const Weather& weather)
{
    // The wind is named after where it comes from.
    const double speed = weather.windKt * kKnot;
    const double from = toRadians(weather.windFromDeg);
    return {{-speed * std::cos(from), -speed * std::sin(from), 0}, weather.turbulence};
}

flight::Start toFlight(const Start& start, const flight::Model& model)
{
    flight::Start s;
    s.position = {start.latitudeDeg, start.longitudeDeg, start.altitudeFt * kFoot};
    s.heading = toRadians(start.headingDeg);
    s.calibrated = start.speedKt > 0 ? start.speedKt * kKnot : model.cruiseSpeed;
    return s;
}

ModelInfo describe(const flight::Model& m)
{
    ModelInfo info;
    info.id = m.id;
    info.name = m.name;
    info.category = m.category;
    info.minSpeedKt = std::round(m.minSpeed / kKnot);
    info.maxSpeedKt = std::round(m.maxSpeed / kKnot);
    info.cruiseSpeedKt = std::round(m.cruiseSpeed / kKnot);
    info.cruiseAltitudeFt = std::round(m.cruiseAltitude / kFoot);
    info.ceilingFt = std::round(m.ceiling / kFoot);
    info.maxLoadG = m.maxLoad;
    info.aerobatic = m.aerobatic;
    info.engines = static_cast<u32>(m.engines);
    for (const flight::Failure f : flight::Systems::possible(m)) info.failures.push_back(static_cast<Failure>(f));
    return info;
}

Instruments readInstruments(const flight::Aircraft& aircraft)
{
    const flight::State& s = aircraft.state();
    const flight::Controls& c = aircraft.controls();
    Instruments i;
    i.latitudeDeg = s.position.lat;
    i.longitudeDeg = s.position.lon;
    i.altitudeFt = s.position.alt / kFoot;
    i.heightFt = s.heightAboveGround / kFoot;
    i.headingDeg = toBearing(s.heading);
    i.trackDeg = toBearing(std::atan2(s.velocity.y, s.velocity.x));
    i.rollDeg = toDegrees(s.roll);
    i.pitchDeg = toDegrees(s.pitch);
    i.speedKt = s.calibrated / kKnot;
    i.trueSpeedKt = s.airspeed / kKnot;
    i.groundSpeedKt = std::hypot(s.velocity.x, s.velocity.y) / kKnot;
    i.mach = s.mach;
    i.verticalFpm = -s.velocity.z / kFoot * 60;
    i.loadG = s.load;
    i.angleOfAttackDeg = toDegrees(s.alpha);
    i.sideslipDeg = toDegrees(s.beta);
    i.fuelKg = s.fuel;
    i.fuelPercent = s.fuelCapacity > 0 ? 100 * s.fuel / s.fuelCapacity : 0;
    for (const flight::EngineState& e : s.engines) i.afterburner = i.afterburner || e.afterburner;
    i.stickRoll = c.aileron;
    i.stickPitch = c.elevator;
    i.rudder = c.rudder;
    i.throttle = c.throttle;
    i.speedbrake = c.speedbrake;
    return i;
}

TroubleList readTroubles(const flight::Systems& systems)
{
    TroubleList list;
    for (const flight::Trouble& t : systems.troubles()) {
        Trouble trouble;
        trouble.failure = static_cast<Failure>(t.failure);
        trouble.engine = static_cast<u32>(t.engine + 1);
        trouble.burning = t.burning;
        list.push_back(trouble);
    }
    return list;
}

Mission readMission(const flight::Pilot& pilot)
{
    Mission m;
    m.task = pilot.task();
    m.phase = pilot.phase();
    m.leader = pilot.leader();
    m.chasing = pilot.chasing();
    m.avoiding = pilot.avoiding();
    m.targetAltitudeFt = std::round(pilot.targetAltitude() / kFoot);
    m.targetSpeedKt = std::round(pilot.targetSpeed() / kKnot);
    const std::optional<double> heading = pilot.targetHeading();
    m.targetHeadingDeg = heading ? std::round(toBearing(*heading)) : -1;
    for (const flight::Waypoint& w : pilot.route()) {
        Waypoint p;
        p.latitudeDeg = w.position.lat;
        p.longitudeDeg = w.position.lon;
        p.altitudeFt = w.hasAltitude ? w.position.alt / kFoot : 0;
        p.speedKt = w.speed ? *w.speed / kKnot : 0;
        m.route.push_back(p);
    }
    m.nextWaypoint = static_cast<u32>(pilot.nextWaypoint());
    return m;
}

Reply toReply(const flight::Reply& reply) { return {reply.accepted, reply.message}; }

sen::util::GeodeticSituation situationOf(const flight::State& s, sen::TimeStamp time)
{
    sen::util::GeodeticSituation g;
    g.timeStamp = time;
    g.worldLocation = {s.position.lat, s.position.lon, s.position.alt};
    g.orientation = {static_cast<f32>(s.heading), static_cast<f32>(s.pitch), static_cast<f32>(s.roll)};
    g.velocityVector = {static_cast<f32>(s.velocity.x), static_cast<f32>(s.velocity.y), static_cast<f32>(s.velocity.z)};
    g.angularVelocity = {static_cast<f32>(s.rates.x), static_cast<f32>(s.rates.y), static_cast<f32>(s.rates.z)};
    g.accelerationVector = {static_cast<f32>(s.acceleration.x), static_cast<f32>(s.acceleration.y),
                            static_cast<f32>(s.acceleration.z)};
    return g;
}

rpr::WorldLocationStruct locationOf(const flight::GeoPoint& position)
{
    const auto at = sen::util::impl::toEcef(sen::util::GeodeticWorldLocation {position.lat, position.lon, position.alt});
    rpr::WorldLocationStruct location;
    location.x = at.x.get();
    location.y = at.y.get();
    location.z = at.z.get();
    return location;
}

rpr::VelocityVectorStruct velocityOf(const flight::Vec3& velocity, const flight::GeoPoint& position)
{
    const auto speed = sen::util::impl::nedToEcef(
        sen::util::Velocity {static_cast<f32>(velocity.x), static_cast<f32>(velocity.y), static_cast<f32>(velocity.z)},
        sen::util::GeodeticWorldLocation {position.lat, position.lon, position.alt});
    rpr::VelocityVectorStruct v;
    v.xVelocity = speed.x.get();
    v.yVelocity = speed.y.get();
    v.zVelocity = speed.z.get();
    return v;
}

rpr::EntityIdentifierStruct identifier(std::uint16_t number)
{
    rpr::EntityIdentifierStruct id;
    id.federateIdentifier.siteID = 1;
    id.federateIdentifier.applicationID = 1;
    id.entityNumber = number;
    return id;
}

} // namespace fleet
