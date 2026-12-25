#pragma once

#include "stl/fleet/fleet.stl.h"

#include "flight/fleet.h"

#include "rpr/rpr-physical_v2.0.xml.h"
#include "sen/util/dr/settable_dead_reckoner.h"

#include <cstdint>
#include <string>
#include <vector>

namespace fleet {

// The aircraft as the rest of the simulation sees it: an rpr.Aircraft with everything JSBSim knows about it.
class Entity final : public rpr::AircraftBase<> {
    SEN_NOCOPY_NOMOVE(Entity)

public:
    Entity(const flight::Aircraft& aircraft, Team team, std::uint16_t number);
    ~Entity() override = default;

    // Copies the state of the aircraft, which it had at `time`.
    void show(const flight::Aircraft& aircraft, sen::TimeStamp time);

    // Tells the entity bus that the aircraft fired a missile or a burst of bullets, of which this is the first.
    void tellFire(const flight::Shot& first);

    // The moving parts as they were published last.
    PartList parts() const;

private:
    void showParts(const flight::Aircraft& aircraft);
    void showDamage(const flight::Systems& systems);
    void showEngines(const flight::State& state);

    sen::util::SettableDeadReckoner<rpr::BaseEntityBase<>> spatial_;
    std::vector<std::string> names_;
    rpr::ArticulatedParameterStructLengthlessArray parts_;
};

} // namespace fleet
