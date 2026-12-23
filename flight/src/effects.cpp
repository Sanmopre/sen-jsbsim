#include "flight/effects.h"

namespace flight {

namespace {

constexpr double kFallSpeed = 40; // m/s, at which the air carries the weight of a flare

} // namespace

void Flare::step(const Vec3& wind, double dt)
{
    const Vec3 air = velocity - wind;
    acceleration = Vec3{0, 0, kGravity} - air * (norm(air) * kGravity / (kFallSpeed * kFallSpeed));
    position = moved(position, velocity * dt + acceleration * (0.5 * dt * dt));
    velocity = velocity + acceleration * dt;
    age += dt;
}

void Shot::step(const GeoPoint* target, double dt)
{
    if (target) velocity = normalized(offsetNed(position, *target), normalized(velocity)) * norm(velocity);
    position = moved(position, velocity * dt);
    age += dt;
}

double nearestWithin(const Vec3& offset, const Vec3& relativeVelocity, double dt)
{
    const double speed2 = dot(relativeVelocity, relativeVelocity);
    const double when = speed2 > 1e-9 ? clamp(-dot(offset, relativeVelocity) / speed2, 0, dt) : 0;
    return norm(offset + relativeVelocity * when);
}

} // namespace flight
