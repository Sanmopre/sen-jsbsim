#include "effects.h"

#include "convert.h"

#include <cmath>

namespace fleet {

namespace {

// A flare is a light in the sky, so it need not be as exact as an aircraft.
const sen::util::DrThreshold kThreshold {0.2, 0.05f, sen::util::ReferenceSystem::world};

// An expendable for the air, from the United States, of the category that Iris shows as a flare.
rpr::EntityTypeStruct flareType()
{
    rpr::EntityTypeStruct t;
    t.entityKind = 8;
    t.domain = 2;
    t.countryCode = 225;
    t.category = 2;
    t.subcategory = 1;
    return t;
}

// Aircraft count from one, flares and shots from here, so that they do not take each other's number.
std::uint16_t numberOf(std::uint32_t id) { return static_cast<std::uint16_t>(10000 + id % 25000); }
std::uint16_t numberOfShot(std::uint32_t id) { return static_cast<std::uint16_t>(35000 + id % 25000); }

// What it looks like: the missile is the one that Iris has a model of, the bullet is of no particular type.
rpr::EntityTypeStruct typeOf(flight::Shot::Kind kind)
{
    rpr::EntityTypeStruct t;
    t.entityKind = 2;
    t.domain = 1;
    t.category = 2;
    if (kind == flight::Shot::Kind::missile) {
        t.countryCode = 225;
        t.category = 1;
        t.subcategory = 1;
        t.specific = 3;
    }
    return t;
}

std::string nameOf(const flight::Shot& shot)
{
    return (shot.kind == flight::Shot::Kind::missile ? "missile_" : "bullet_") + std::to_string(shot.id);
}

} // namespace

FlareEntity::FlareEntity(std::uint32_t id)
    : ExpendablesBase("flare_" + std::to_string(id), flareType(), identifier(numberOf(id)), flareType()),
      spatial_(*this, kThreshold)
{
}

void FlareEntity::show(const flight::Flare& flare, sen::TimeStamp time)
{
    sen::util::GeodeticSituation g;
    g.timeStamp = time;
    g.worldLocation = {flare.position.lat, flare.position.lon, flare.position.alt};
    g.velocityVector = {static_cast<f32>(flare.velocity.x), static_cast<f32>(flare.velocity.y),
                        static_cast<f32>(flare.velocity.z)};
    g.accelerationVector = {static_cast<f32>(flare.acceleration.x), static_cast<f32>(flare.acceleration.y),
                            static_cast<f32>(flare.acceleration.z)};
    spatial_.setSpatial(g);
}

ShotEntity::ShotEntity(const flight::Shot& shot)
    : MunitionBase(nameOf(shot), typeOf(shot.kind), identifier(numberOfShot(shot.id)), typeOf(shot.kind)), spatial_(*this, kThreshold)
{
}

void ShotEntity::show(const flight::Shot& shot, sen::TimeStamp time)
{
    const flight::Vec3& v = shot.velocity;
    sen::util::GeodeticSituation g;
    g.timeStamp = time;
    g.worldLocation = {shot.position.lat, shot.position.lon, shot.position.alt};
    // The nose points where it goes.
    g.orientation = {static_cast<f32>(std::atan2(v.y, v.x)), static_cast<f32>(std::atan2(-v.z, std::hypot(v.x, v.y))), 0.0f};
    g.velocityVector = {static_cast<f32>(v.x), static_cast<f32>(v.y), static_cast<f32>(v.z)};
    spatial_.setSpatial(g);
}

void Detonations::tell(const flight::Crash& crash)
{
    // No munition is involved, so its type stays empty. The one that was hit is the target.
    const bool ground = crash.aircraft.size() == 1;
    tell(crash.position, crash.velocity,
         ground ? rpr::DetonationResultCodeEnum8::groundImpact : rpr::DetonationResultCodeEnum8::entityImpact, {},
         crash.aircraft.front(), ground ? std::string() : crash.aircraft.back());
}

void Detonations::tell(const flight::Impact& impact)
{
    const flight::Shot& shot = impact.shot;
    tell(shot.position, shot.velocity,
         shot.kind == flight::Shot::Kind::missile ? rpr::DetonationResultCodeEnum8::heHitMedium
                                                  : rpr::DetonationResultCodeEnum8::heHitSmall,
         typeOf(shot.kind), shot.from, impact.hit, nameOf(shot));
}

void Detonations::tell(const flight::GeoPoint& position, BlastSize size)
{
    rpr::EntityTypeStruct munition;
    munition.entityKind = 2; // a munition, of no particular type
    const auto result = size == BlastSize::small   ? rpr::DetonationResultCodeEnum8::heHitSmall
                        : size == BlastSize::large ? rpr::DetonationResultCodeEnum8::heHitLarge
                                                   : rpr::DetonationResultCodeEnum8::heHitMedium;
    tell(position, {}, result, munition, {}, {});
}

void Detonations::tell(const flight::GeoPoint& position, const flight::Vec3& velocity, rpr::DetonationResultCodeEnum8 result,
                       const rpr::EntityTypeStruct& munition, const std::string& from, const std::string& target,
                       const std::string& object)
{
    const sen::util::GeodeticWorldLocation where {position.lat, position.lon, position.alt};
    const auto at = sen::util::impl::toEcef(where);
    const auto speed = sen::util::impl::nedToEcef(
        sen::util::Velocity {static_cast<f32>(velocity.x), static_cast<f32>(velocity.y), static_cast<f32>(velocity.z)}, where);
    rpr::WorldLocationStruct location;
    location.x = at.x.get();
    location.y = at.y.get();
    location.z = at.z.get();
    rpr::VelocityVectorStruct final;
    final.xVelocity = speed.x.get();
    final.yVelocity = speed.y.get();
    final.zVelocity = speed.z.get();
    if (++count_ == 0) count_ = 1; // the standard counts from one
    rpr::EventIdentifierStruct event;
    event.eventCount = count_;
    event.issuingObjectIdentifier = getName();
    munitionDetonation({}, location, result, event, from, final, rpr::FuseTypeEnum16::other, object, munition, 1, 0, {}, target,
                       rpr::WarheadTypeEnum16::other);
}

} // namespace fleet
