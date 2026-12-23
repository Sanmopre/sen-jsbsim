#pragma once

#include "flight/airframe.h"
#include "flight/model.h"

#include <optional>

namespace flight {

// What the pilot wants the aircraft to do right now. The autopilot turns it into stick, rudder and throttle.
struct Demand {
    // Wanted force on the airframe across the flight path, per unit of mass (m/s^2, NED, gravity not included).
    // The aircraft rolls until its lift points that way and pulls that hard.
    Vec3 lift{0, 0, -kGravity};
    // Keep the vertical part of `lift` while still rolling towards it. For ordinary flight, where height matters more
    // than turning; off for aerobatics.
    bool holdVertical = true;

    // Roll at a rate instead of towards `lift`, holding `load` meanwhile.
    bool rollByRate = false;
    double rollRate = 0; // rad/s
    double load = 1;     // g
    std::optional<double> leastLoad; // g, instead of the limit of the model

    double maxRollRate = 1; // rad/s
    double loadOnset = 1;   // g/s, how fast the load may change
    double airspeed = 100;  // true, m/s
    bool afterburner = false;

    // Wanted sideslip, positive with the wind on the right cheek. Flying on the side needs it.
    double slip = 0;
    // The stick and pedals moved directly, for what lies past the stall: aileron, elevator and rudder of these count.
    std::optional<Controls> hands;
    std::optional<double> throttle; // the lever moved directly, 0..1
    bool brakes = false;            // speed brakes out, if the lever is moved directly
    double flaps = 0;               // 0..1
    bool gearDown = false;
};

// The hands on the controls: rate loops around the JSBSim model, inside its limits.
class Autopilot {
public:
    explicit Autopilot(const Model& model) : model_(model) {}

    void setModel(const Model& model) { model_ = model; }
    Controls update(const State& state, const Demand& demand, double dt);

    // Load factor at which the angle-of-attack limit is reached at this dynamic pressure.
    double availableLoad(const State& state) const;
    bool throttleSaturated() const { return saturated_; }
    // What the inner loops are chasing, for tuning and tests.
    double rollCommand() const { return rollCommand_; }
    double loadCommand() const { return loadCommand_; }

private:
    void roll(const State& s, const Demand& d, double error, double dt);
    void pitch(const State& s, const Demand& d, double load, double dt);
    void yaw(const State& s, const Demand& d, double dt);
    void byHand(const Controls& hands, double dt);
    void throttle(const State& s, const Demand& d, double dt);

    Model model_;
    Controls controls_;
    double rollCommand_ = 0;   // rad/s
    double loadCommand_ = 1;   // g
    double rollIntegral_ = 0, pitchIntegral_ = 0, yawIntegral_ = 0, throttleIntegral_ = 0.5;
    double thrustAccel_ = 0;
    bool saturated_ = false;
};

} // namespace flight
