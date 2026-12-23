#pragma once

#include "stl/fleet/fleet.stl.h"

#include "flight/fleet.h"

#include "base/base.xml.h"
#include "rpr/rpr-physical_v2.0.xml.h"
#include "sen/util/dr/settable_dead_reckoner.h"

#include <cstdint>
#include <string>

namespace fleet {

// A burning flare on the effect bus. It is taken off the bus when it has burnt out.
class FlareEntity final : public rpr::ExpendablesBase<> {
    SEN_NOCOPY_NOMOVE(FlareEntity)

public:
    explicit FlareEntity(std::uint32_t id);
    ~FlareEntity() override = default;

    // Copies the state of the flare, which it had at `time`.
    void show(const flight::Flare& flare, sen::TimeStamp time);

private:
    sen::util::SettableDeadReckoner<rpr::BaseEntityBase<>> spatial_;
};

// What a missile or a bullet is called and which type it has on the effect bus.
std::string nameOf(const flight::Shot& shot);
rpr::EntityTypeStruct typeOf(flight::Shot::Kind kind);
// Links the detonation of a shot to the weaponFire that it began with.
rpr::EventIdentifierStruct eventOf(const flight::Shot& shot);

// A missile or a bullet on the effect bus, for as long as it flies.
class ShotEntity final : public rpr::MunitionBase<> {
    SEN_NOCOPY_NOMOVE(ShotEntity)

public:
    explicit ShotEntity(const flight::Shot& shot);
    ~ShotEntity() override = default;

    // Copies the state of the shot, which it had at `time`.
    void show(const flight::Shot& shot, sen::TimeStamp time);

private:
    sen::util::SettableDeadReckoner<rpr::BaseEntityBase<>> spatial_;
};

// Tells the detonation bus about explosions.
class Detonations final : public base::MunitionEventSourceBase<> {
    SEN_NOCOPY_NOMOVE(Detonations)

public:
    using MunitionEventSourceBase::MunitionEventSourceBase;
    ~Detonations() override = default;

    // Aircraft that hit each other or the ground.
    void tell(const flight::Crash& crash);
    // A missile or a bullet that exploded.
    void tell(const flight::Impact& impact);
    // An explosion that somebody asked for.
    void tell(const flight::GeoPoint& position, BlastSize size);

private:
    rpr::EventIdentifierStruct nextEvent();
    void tell(const rpr::EventIdentifierStruct& event, const flight::GeoPoint& position, const flight::Vec3& velocity, rpr::DetonationResultCodeEnum8 result,
              const rpr::EntityTypeStruct& munition, const std::string& from, const std::string& target,
              const std::string& object = {});

    std::uint16_t count_ = 0;
};

} // namespace fleet
