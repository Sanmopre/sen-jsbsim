#pragma once

#include "stl/fleet/fleet.stl.h"

#include "flight/fleet.h"

#include "rpr/rpr-physical_v2.0.xml.h"

#include "sen/core/base/timestamp.h"
#include "sen/util/dr/algorithms.h"

#include <cstdint>

// From the units of the flight library (SI, radians) to the ones on the bus, and back.
namespace fleet {

double toRadians(double degrees);
double toDegrees(double radians);
// 0..360
double toBearing(double radians);

flight::Side toFlight(Side side);
flight::Figure toFlight(Figure figure);
flight::Exercise toFlight(Exercise exercise);
flight::Failure toFlight(Failure failure);
flight::Search toFlight(SearchPattern pattern);
flight::Tactic toFlight(Tactic tactic);
flight::TeamOrder toFlight(const TeamOrder& order);
flight::Weather toFlight(const Weather& weather);
flight::Start toFlight(const Start& start, const flight::Model& model);

ModelInfo describe(const flight::Model& model);
Instruments readInstruments(const flight::Aircraft& aircraft);
TroubleList readTroubles(const flight::Systems& systems);
Mission readMission(const flight::Pilot& pilot);
Reply toReply(const flight::Reply& reply);

sen::util::GeodeticSituation situationOf(const flight::State& state, sen::TimeStamp time);
// The same in metres along the axes of the earth, as the events of the FOM want it.
rpr::WorldLocationStruct locationOf(const flight::GeoPoint& position);
rpr::VelocityVectorStruct velocityOf(const flight::Vec3& velocity, const flight::GeoPoint& position);

rpr::EntityIdentifierStruct identifier(std::uint16_t number);

} // namespace fleet
