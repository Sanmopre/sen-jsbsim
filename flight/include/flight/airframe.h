#pragma once

#include "flight/math.h"
#include "flight/model.h"

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

namespace flight {

struct EngineState {
    bool running = false;
    double thrust = 0;   // N
    double throttle = 0; // 0..1 of the lever travel
    double rpm = 0;      // propeller speed, or fan speed in percent for a jet
    bool propeller = false;
    bool afterburner = false;
};

// What the aircraft is doing, as JSBSim computed it.
struct State {
    double time = 0;            // s since the start
    GeoPoint position;
    Vec3 velocity;              // over the ground, NED, m/s
    Vec3 airVelocity;           // through the air, NED, m/s
    Vec3 acceleration;          // NED, m/s^2, gravity included
    double roll = 0, pitch = 0, heading = 0; // rad
    Vec3 rates;                 // p, q, r in body axes, rad/s
    Vec3 forward, right, down;  // the body axes, NED
    double alpha = 0, beta = 0; // rad
    double airspeed = 1;        // true, m/s
    double calibrated = 1;      // m/s
    double mach = 0;
    double qbar = 1;            // Pa
    double load = 1;            // g, along the lift direction
    double thrustAccel = 0;     // m/s^2 along the flight path, gravity excluded
    double fuel = 0, fuelCapacity = 0; // kg
    double heightAboveGround = 0; // m
    std::vector<EngineState> engines;
};

// The controls in the cockpit. This is the only thing that ever moves an aircraft.
struct Controls {
    double aileron = 0;    // -1..1, positive rolls right
    double elevator = 0;   // -1..1, positive pulls
    double rudder = 0;     // -1..1, positive yaws right
    double throttle = 0.5; // 0..1
    double speedbrake = 0; // 0..1
    double flaps = 0;      // 0..1
    bool gearDown = false;
};

struct Weather {
    Vec3 wind;              // NED velocity of the air, m/s
    double turbulence = 0;  // 0 calm .. 7 thunderstorm (MIL-F-8785C severity)
};

struct Start {
    GeoPoint position;
    double heading = 0;     // rad
    double calibrated = 100; // m/s
};

// One JSBSim aircraft.
class Airframe {
public:
    static constexpr double kStep = 1.0 / 120;

    Airframe(const Model& model, const std::string& jsbsimRoot, std::uint32_t seed = 1);
    ~Airframe();
    Airframe(const Airframe&) = delete;
    Airframe& operator=(const Airframe&) = delete;

    void start(const Start& start, const Weather& weather);
    void setWeather(const Weather& weather);
    // Where a rope is made fast: under the tail of the aircraft that tows, or under the nose of a glider. NED from its middle, m.
    Vec3 hook() const;
    // Pulls there with this force, N, NED, from the next step on.
    void pull(const Vec3& force);
    // Pulls at the outer end of the right wing with this force, N, in body axes, from the next step on.
    void tear(const Vec3& force);
    // Turns the fuel of an engine off, or starts it again. An engine with its fuel off has to be told so before every step.
    void letRun(int engine, bool on);
    // Adds fuel, or takes some out, from all tanks alike.
    void addFuel(double kilograms);
    double mass() const; // kg
    // The height of the ground below, metres above sea level.
    void setGround(double height) { ground_ = height; }
    // Advances one kStep with these controls.
    void step(const Controls& controls);

    const State& state() const { return state_; }
    double property(const std::string& name) const;
    // The moving parts in the order of Model::parts, already scaled.
    std::vector<double> parts() const;

private:
    struct Impl;
    void bindForces();
    void startEngines();
    void keepEnginesTurning();
    void read();

    std::unique_ptr<Impl> impl_;
    State state_;
    double ground_ = 0;
};

} // namespace flight
