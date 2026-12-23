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

// Aircraft count from one, flares from here, so that they do not take each other's number.
std::uint16_t numberOf(std::uint32_t id) { return static_cast<std::uint16_t>(10000 + id % 50000); }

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

void Detonations::tell(const flight::Crash& crash)
{
    // No munition is involved, so its type stays empty. The one that was hit is the target.
    const bool ground = crash.aircraft.size() == 1;
    tell(crash.position, crash.velocity,
         ground ? rpr::DetonationResultCodeEnum8::groundImpact : rpr::DetonationResultCodeEnum8::entityImpact, {},
         crash.aircraft.front(), ground ? std::string() : crash.aircraft.back());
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
                       const rpr::EntityTypeStruct& munition, const std::string& from, const std::string& target)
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
    munitionDetonation({}, location, result, event, from, final, rpr::FuseTypeEnum16::other, {}, munition, 1, 0, {}, target,
                       rpr::WarheadTypeEnum16::other);
}

} // namespace fleet
