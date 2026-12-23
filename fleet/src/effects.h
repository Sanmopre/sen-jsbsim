#pragma once

#include "stl/fleet/fleet.stl.h"

#include "flight/fleet.h"

#include "base/base.xml.h"
#include "rpr/rpr-physical_v2.0.xml.h"
#include "sen/util/dr/settable_dead_reckoner.h"

#include <cstdint>
#include <string>

namespace fleet {

// A burning flare on the entity bus. It is taken off the bus when it has burnt out.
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

// Tells the entity bus about explosions.
class Detonations final : public base::MunitionEventSourceBase<> {
    SEN_NOCOPY_NOMOVE(Detonations)

public:
    using MunitionEventSourceBase::MunitionEventSourceBase;
    ~Detonations() override = default;

    // Aircraft that hit each other or the ground.
    void tell(const flight::Crash& crash);
    // An explosion that somebody asked for.
    void tell(const flight::GeoPoint& position, BlastSize size);

private:
    void tell(const flight::GeoPoint& position, const flight::Vec3& velocity, rpr::DetonationResultCodeEnum8 result,
              const rpr::EntityTypeStruct& munition, const std::string& from, const std::string& target);

    std::uint16_t count_ = 0;
};

} // namespace fleet
