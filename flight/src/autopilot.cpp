#include "flight/autopilot.h"

namespace flight {

namespace {

// How fast the controls move, in full strokes from the middle per second.
constexpr double kHand = 5, kFeet = 3;

} // namespace

double Autopilot::availableLoad(const State& s) const
{
    const double slope = model_.liftSlope * s.qbar / model_.tuneQbar;
    return clamp(s.load + slope * (0.92 * model_.maxAlpha - s.alpha), 0.5, model_.maxLoad);
}

void Autopilot::setModel(const Model& model)
{
    // Nothing pulls to one side any more: do not go on holding against it.
    if (model.roll.i < model_.roll.i) rollIntegral_ = 0;
    model_ = model;
}

Controls Autopilot::update(const State& s, const Demand& d, double dt)
{
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const Vec3 lift = across(d.lift, path);
    const Vec3 up = normalized(across(-s.down, path), {0, 0, -1}); // where the lift points now

    double error = 0; // roll angle left to go
    if (norm(lift) > 0.1 * kGravity) error = std::atan2(dot(cross(up, lift), path), dot(up, lift));

    double load = d.load;
    if (!d.rollByRate) {
        load = dot(lift, up) / kGravity;
        const Vec3 vertical = normalized(across({0, 0, -1}, path), up);
        const double upright = dot(up, vertical);
        if (d.holdVertical && upright > 0.3) load = dot(lift, vertical) / kGravity / upright;
        // While the lift still points somewhere else, neither pull hard nor push: unloaded, the aircraft rolls best.
        if (std::abs(error) > 1.0) load = clamp(load, 0.0, 1.0);
    }

    if (d.hands) {
        byHand(*d.hands, dt);
        rollCommand_ = s.rates.x;
        loadCommand_ = s.load;
    } else {
        roll(s, d, error, dt);
        pitch(s, d, load, dt);
        yaw(s, d, dt);
    }
    throttle(s, d, dt);
    controls_.flaps = approach(controls_.flaps, d.flaps, 0.2 * dt);
    controls_.gearDown = d.gearDown;
    return controls_;
}

void Autopilot::roll(const State& s, const Demand& d, double error, double dt)
{
    double wanted = d.rollRate;
    if (!d.rollByRate) {
        // Start stopping early enough that the wings arrive on the bank angle without overshooting.
        const double limit = std::min(d.maxRollRate, model_.rollRate);
        const double angle = std::abs(error);
        const double brisk = std::min(model_.rollAccel, 3 * limit);
        const double rate = std::min({limit, 1.6 * angle, std::sqrt(brisk * angle)});
        wanted = std::copysign(rate, error);
    }
    rollCommand_ = approach(rollCommand_, wanted, model_.rollAccel * dt);

    const double scale = clamp(std::pow(model_.tuneQbar / s.qbar, model_.rollScaling), 0.15, 6.0);
    // Roll about the flight path, not about the nose: at high angle of attack that needs yaw as well.
    const double rate = s.rates.x * std::cos(s.alpha) + s.rates.z * std::sin(s.alpha);
    const double e = rollCommand_ - rate;
    const double free = (model_.roll.ff * rollCommand_ + model_.roll.p * e) * scale + rollIntegral_;
    controls_.aileron = approach(controls_.aileron, clamp(free, -1, 1), kHand * dt);
    if (std::abs(free) <= 1 || free * e < 0) rollIntegral_ = clamp(rollIntegral_ + model_.roll.i * e * scale * dt, -0.5, 0.5);
}

void Autopilot::pitch(const State& s, const Demand& d, double load, double dt)
{
    const double slope = model_.liftSlope * s.qbar / model_.tuneQbar; // g per rad
    const double upper = std::min(model_.maxLoad, s.load + slope * (model_.maxAlpha - s.alpha));
    load = clamp(load, d.leastLoad.value_or(model_.minLoad), std::max(upper, 0.3));
    loadCommand_ = approach(loadCommand_, load, d.loadOnset * dt);
    loadCommand_ = std::min(loadCommand_, std::max(upper, 0.3));

    const Vec3 path = normalized(s.airVelocity, s.forward);
    const Vec3 up = normalized(across(-s.down, path), {0, 0, -1});
    const double weight = dot(Vec3{0, 0, -1}, up); // part of gravity the lift has to carry
    const double perSecond = kGravity / s.airspeed;

    // The pitch rate that keeps the wanted load once it is there, plus some to get there.
    double wanted = perSecond * (loadCommand_ - weight) + model_.pitch.load * (loadCommand_ - s.load) * std::min(1.0 / slope, 0.1);
    // Angle of attack protection.
    const double kinematic = perSecond * (s.load - weight);
    wanted = std::min(wanted, kinematic + 2.5 * (model_.maxAlpha - s.alpha));
    wanted = std::max(wanted, kinematic - 2.5 * (0.5 * model_.maxAlpha + s.alpha));

    const double scale = clamp(std::pow(model_.tuneQbar / s.qbar, model_.pitchScaling), 0.15, 6.0);
    const double e = wanted - s.rates.y;
    const double free = (model_.pitch.ff * wanted + model_.pitch.p * e) * scale + pitchIntegral_;
    controls_.elevator = approach(controls_.elevator, clamp(free, -1, 1), kHand * dt);
    if (std::abs(free) <= 1 || free * e < 0) pitchIntegral_ = clamp(pitchIntegral_ + model_.pitch.i * e * scale * dt, -1, 1);
}

void Autopilot::byHand(const Controls& hands, double dt)
{
    controls_.aileron = approach(controls_.aileron, clamp(hands.aileron, -1, 1), kHand * dt);
    controls_.elevator = approach(controls_.elevator, clamp(hands.elevator, -1, 1), kHand * dt);
    controls_.rudder = approach(controls_.rudder, clamp(hands.rudder, -1, 1), kFeet * dt);
    rollIntegral_ = yawIntegral_ = 0;
}

void Autopilot::yaw(const State& s, const Demand& d, double dt)
{
    const double beta = s.beta - d.slip;
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const Vec3 up = normalized(across(-s.down, path), {0, 0, -1});
    // Yaw rate of a coordinated turn, and the yaw that belongs to a roll at this angle of attack.
    const double turn = kGravity / s.airspeed * dot(cross(path, up), {0, 0, 1});
    const double wanted = turn + s.rates.x * std::tan(s.alpha);
    const double scale = clamp(model_.tuneQbar / s.qbar, 0.15, 3.0);
    // Some aircraft need a steady foot on the pedal in a long turn.
    yawIntegral_ = clamp(yawIntegral_ + 0.5 * model_.yaw.slip * beta * dt, -0.5, 0.5);
    const double pedal = clamp((model_.yaw.slip * beta + model_.yaw.rate * (wanted - s.rates.z) + yawIntegral_) * scale, -1, 1);
    controls_.rudder = approach(controls_.rudder, pedal, kFeet * dt);
}

void Autopilot::throttle(const State& s, const Demand& d, double dt)
{
    thrustAccel_ += (s.thrustAccel - thrustAccel_) * std::min(1.0, dt / 0.5);
    const double error = d.airspeed - s.airspeed;
    if (model_.glider) {
        controls_.throttle = 0;
        controls_.speedbrake = approach(controls_.speedbrake, d.brakes ? 1 : 0, dt);
        return;
    }
    if (d.throttle) {
        controls_.throttle = approach(controls_.throttle, clamp(*d.throttle, 0, 1), 1.5 * dt);
        throttleIntegral_ = controls_.throttle;
        saturated_ = false;
        controls_.speedbrake = d.brakes ? 1 : 0;
        return;
    }
    const double top = d.afterburner ? 1.0 : model_.dryThrottle;
    // Speed change along the path, gravity included: used to ease off before the speed is reached.
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const double change = thrustAccel_ + kGravity * path.z;
    const double free = throttleIntegral_ + 0.05 * (error - 4.0 * change);
    controls_.throttle = clamp(free, 0, top);
    // The lever moves at the pace of a hand.
    if ((free < top || error < 0) && (free > 0 || error > 0))
        throttleIntegral_ = clamp(throttleIntegral_ + 0.006 * clamp(error, -10, 10) * dt * 1.0, 0, top);
    saturated_ = free >= top;

    const double fast = -error;
    if (free <= 0 && fast > 12 && s.load < 2 && s.load > 0) controls_.speedbrake = 1;
    if (fast < 4 || free > 0.1 || s.load > 3 || s.load < -0.5) controls_.speedbrake = 0;
}

} // namespace flight
