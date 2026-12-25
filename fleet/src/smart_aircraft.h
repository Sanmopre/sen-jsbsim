#pragma once

#include "entity.h"

#include "stl/fleet/fleet.stl.h"

#include "flight/fleet.h"

#include <functional>
#include <memory>

namespace fleet {

// What an aircraft asks of the fleet about the rope to a glider.
struct Ropes {
    std::function<Reply(const std::string&)> take, release;
    std::function<std::string(const std::string&)> towedBy;
};

// Takes the orders for one aircraft and shows what it does. It lives only as long as it is on the bus, but somebody may
// still hold it after that, so the aircraft itself can go away first.
class SmartAircraftImpl final : public SmartAircraftBase {
    SEN_NOCOPY_NOMOVE(SmartAircraftImpl)

public:
    // `isFlying` tells whether an aircraft or a contact with that name exists.
    SmartAircraftImpl(flight::Aircraft& aircraft, Team team, std::uint16_t number,
                      std::function<bool(const std::string&)> isFlying, Ropes ropes);
    ~SmartAircraftImpl() override = default;

    const std::shared_ptr<Entity>& entity() const { return entity_; }

    // Publishes the state that the aircraft had at `time`. The instruments are only read when asked, since people do not
    // need them as often.
    void show(sen::TimeStamp time, bool instruments);

    // The aircraft is gone.
    void retire() { aircraft_ = nullptr; }

protected:
    Reply flyHeadingImpl(f64 headingDeg, const Side& side) override;
    Reply setAltitudeImpl(f64 altitudeFt) override;
    Reply setSpeedImpl(f64 speedKt) override;
    Reply flyRouteImpl(const Route& route, bool repeat) override;
    Reply orbitImpl(f64 latitudeDeg, f64 longitudeDeg, f64 radiusKm, bool clockwise) override;
    Reply joinFormationImpl(const std::string& leader, f64 rightM, f64 behindM, f64 aboveM) override;
    Reply hardTurnImpl(f64 headingDeg, const Side& side, f64 loadG) override;
    Reply flyFigureImpl(const Figure& figure, const Side& side) override;
    Reply flyFiguresImpl(const FigureList& figures, const Side& side) override;
    Reply flyExerciseImpl(const Exercise& exercise) override;
    Reply holdOverImpl(f64 latitudeDeg, f64 longitudeDeg, f64 inboundDeg, f64 legKm, const Side& side) override;
    Reply climbBestImpl(f64 altitudeFt) override;
    Reply arriveAtImpl(f64 latitudeDeg, f64 longitudeDeg, f64 seconds) override;
    Reply searchAreaImpl(const SearchPattern& pattern, f64 latitudeDeg, f64 longitudeDeg, f64 headingDeg, f64 sizeKm, f64 spacingKm) override;
    Reply flyLineImpl(const Route& points) override;
    Reply takeStickImpl(f64 roll, f64 pull, f64 rudder, f64 throttle, bool brakes) override;
    Reply useTacticImpl(const Tactic& tactic, const std::string& rival) override;
    Reply flyTogetherImpl(const TeamOrder& order) override;
    Reply setSmokeImpl(const Smoke& smoke) override;
    Reply towGliderImpl() override;
    Reply releaseRopeImpl() override;
    Reply chaseImpl(const std::string& target, f64 distanceM) override;
    Reply evadeImpl(const NameList& rivals) override;
    Reply mockFightImpl(const NameList& rivals) override;
    Reply dropFlaresImpl(u32 count) override;
    Reply fireMissileImpl(const std::string& target) override;
    Reply fireBulletsImpl(u32 count) override;
    Reply failImpl(const Failure& failure, u32 engine) override;
    Reply repairImpl() override;
    Reply levelOffImpl() override;

private:
    // Hands a command to the pilot, unless one of the numbers in it is not a number.
    Reply tell(std::initializer_list<double> numbers, const std::function<flight::Reply(flight::Pilot&)>& command);

    Instruments seen() const;
    Mission busyWith() const;

    // Why these cannot be the rivals of this aircraft, or nothing if they can.
    std::string wrongWith(const NameList& rivals) const;

    flight::Aircraft* aircraft_;
    std::function<bool(const std::string&)> isFlying_;
    Ropes ropes_;
    std::shared_ptr<Entity> entity_;
    Smoke smoke_ = Smoke::white; // the colour, whether it is on or not
};

} // namespace fleet
