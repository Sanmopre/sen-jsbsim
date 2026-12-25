#include "entity.h"

#include "convert.h"
#include "effects.h"

#include <cmath>
#include <stdexcept>

namespace fleet {

namespace {

// Receivers extrapolate the position themselves, so a new one is only sent when they would be off by this much.
const sen::util::DrThreshold kThreshold {0.02, 0.001f, sen::util::ReferenceSystem::world};

// Parts that move less than this are not worth a message. In radians, or as part of the full travel.
constexpr double kPartStep = 0.0005;

// JSBSim gives the fan speed of a jet in percent, but the FOM wants rpm. This is a typical full speed.
constexpr double kFanRpm = 10000;

rpr::EntityTypeStruct typeOf(const flight::Model& model)
{
    rpr::EntityTypeStruct t;
    t.entityKind = static_cast<u8>(model.dis[0]);
    t.domain = static_cast<u8>(model.dis[1]);
    t.countryCode = static_cast<u16>(model.dis[2]);
    t.category = static_cast<u8>(model.dis[3]);
    t.subcategory = static_cast<u8>(model.dis[4]);
    t.specific = static_cast<u8>(model.dis[5]);
    t.extra = static_cast<u8>(model.dis[6]);
    return t;
}

// The value of an enum by the name that it has in the FOM.
template <typename T>
T byName(const std::string& name)
{
    const auto* e = sen::MetaTypeTrait<T>::meta()->getEnumFromName(name);
    if (!e) throw std::invalid_argument("'" + name + "' is not in " + std::string(sen::MetaTypeTrait<T>::meta()->getName()));
    return static_cast<T>(e->key);
}

} // namespace

Entity::Entity(const flight::Aircraft& aircraft, Team team, std::uint16_t number)
    : AircraftBase(aircraft.name(), typeOf(aircraft.model()), identifier(number), typeOf(aircraft.model())),
      spatial_(*this, kThreshold)
{
    for (const flight::Part& part : aircraft.model().parts) {
        rpr::ArticulatedPartsStruct value;
        value.classVal = byName<rpr::ArticulatedPartsTypeEnum32>(part.type);
        value.typeMetric = byName<rpr::ArticulatedTypeMetricEnum32>(part.metric);
        rpr::ArticulatedParameterStruct parameter;
        parameter.partAttachedTo = 0; // the aircraft itself
        parameter.parameterValue = value;
        parts_.push_back(parameter);
        names_.push_back(part.type);
    }

    rpr::MarkingStruct marking;
    marking.markingEncodingType = rpr::MarkingEncodingEnum8::ascii;
    for (std::size_t i = 0; i < 11; ++i)
        marking.markingData.push_back(i < aircraft.name().size() ? static_cast<u8>(aircraft.name()[i]) : u8 {0});
    setNextMarking(marking);

    setNextForceIdentifier(team == Team::blue  ? rpr::ForceIdentifierEnum8::friendly
                           : team == Team::red ? rpr::ForceIdentifierEnum8::opposing
                                               : rpr::ForceIdentifierEnum8::neutral);
    setNextNavigationLightsOn(true);
    setNextAntiCollisionLightsOn(true);
    setNextFormationLightsOn(aircraft.model().category == "fighter");
}

void Entity::show(const flight::Aircraft& aircraft, sen::TimeStamp time)
{
    const flight::State& s = aircraft.state();
    spatial_.setSpatial(situationOf(s, time));
    showParts(aircraft);
    showEngines(s);
    showDamage(aircraft.systems());
    setNextEngineSmokeOn(aircraft.pilot().smoke());
    setNextLandingLightsOn(aircraft.controls().gearDown);
}

void Entity::tellFire(const flight::Shot& first)
{
    const bool missile = first.kind == flight::Shot::Kind::missile;
    weaponFire(eventOf(first), {}, 0, locationOf(first.position), getName(), rpr::FuseTypeEnum16::other,
               velocityOf(first.velocity, first.position), missile ? nameOf(first) : std::string(), typeOf(first.kind),
               static_cast<u16>(first.rounds), first.rounds > 1 ? flight::Aircraft::kBulletsPerMinute : 0, first.target,
               rpr::WarheadTypeEnum16::other);
}

void Entity::showParts(const flight::Aircraft& aircraft)
{
    const std::vector<double> values = aircraft.airframe().parts();
    bool moved = false;
    for (std::size_t i = 0; i < parts_.size(); ++i) {
        auto& part = std::get<rpr::ArticulatedPartsStruct>(parts_[i].parameterValue);
        // The full stop at the end of a movement counts, however small.
        const double shown = part.value;
        if (std::abs(values[i] - shown) < kPartStep && !(values[i] == 0 && shown != 0)) continue;
        part.value = static_cast<f32>(values[i]);
        ++parts_[i].articulatedParameterChange;
        moved = true;
    }
    if (moved) setNextArticulatedParametersArray(parts_);
}

void Entity::showDamage(const flight::Systems& systems)
{
    using flight::Failure;
    const bool burning = systems.burning();
    // An image generator makes smoke for any damage, so only what smokes or can be seen from outside counts as such.
    const bool visible = systems.has(Failure::engineFire) || systems.has(Failure::engineFailure) || systems.has(Failure::wingDamage);
    setNextFlamesPresent(burning);
    setNextSmokePlumePresent(burning);
    setNextDamageState(burning   ? rpr::DamageStatusEnum32::moderateDamage
                       : visible ? rpr::DamageStatusEnum32::slightDamage
                                 : rpr::DamageStatusEnum32::noDamage);
    // Fuel that leaks out turns to a white mist.
    setNextTrailingEffectsCode(systems.leaking() ? rpr::TrailingEffectsCodeEnum32::smallTrail : rpr::TrailingEffectsCodeEnum32::noTrail);
}

void Entity::showEngines(const flight::State& state)
{
    rpr::PropulsionSystemDataStructLengthlessArray engines;
    bool running = false, afterburner = false;
    for (const flight::EngineState& e : state.engines) {
        rpr::PropulsionSystemDataStruct data;
        // Steps of one percent and ten turns, so that this is not sent all the time.
        data.powerSetting = static_cast<f32>(std::round(100 * e.throttle));
        data.engineRPM = static_cast<f32>(10 * std::round(e.rpm * (e.propeller ? 1 : kFanRpm / 100) / 10));
        engines.push_back(data);
        running = running || e.running;
        afterburner = afterburner || e.afterburner;
    }
    setNextPropulsionSystemsData(engines);
    setNextPowerPlantOn(running);
    setNextAfterburnerOn(afterburner);
}

PartList Entity::parts() const
{
    PartList list;
    for (std::size_t i = 0; i < parts_.size(); ++i) {
        const auto& part = std::get<rpr::ArticulatedPartsStruct>(parts_[i].parameterValue);
        PartPosition p;
        p.part = names_[i];
        p.metric = sen::MetaTypeTrait<rpr::ArticulatedTypeMetricEnum32>::meta()
                       ->getEnumFromKey(static_cast<std::uint32_t>(part.typeMetric))->name;
        p.value = part.value;
        list.push_back(p);
    }
    return list;
}

} // namespace fleet
