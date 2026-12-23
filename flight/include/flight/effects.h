#pragma once

#include "flight/airframe.h"
#include "flight/math.h"

#include <cstdint>
#include <string>
#include <vector>

namespace flight {

// A burning flare. It is only there to be seen: it falls, slowed down by the air, until it has burnt out.
struct Flare {
    static constexpr double kBurnTime = 5; // s

    std::uint32_t id = 0;
    GeoPoint position;
    Vec3 velocity;     // NED, m/s
    Vec3 acceleration; // NED, m/s^2
    double age = 0;    // s

    void step(const Vec3& wind, double dt);
    bool burnt() const { return age >= kBurnTime || position.alt <= 0; }
};

// Aircraft that hit each other or the ground. They are gone afterwards.
struct Crash {
    std::vector<std::string> aircraft; // one that hit the ground, or two that hit each other
    GeoPoint position;
    Vec3 velocity; // of the first one, NED, m/s
};

// How near two aircraft come within the next `dt` seconds if both keep their speed.
double nearestWithin(const Vec3& offset, const Vec3& relativeVelocity, double dt);

} // namespace flight
