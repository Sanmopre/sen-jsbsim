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

// A missile or a bullet as in a video game. It is only there to be seen: it harms nobody, and nothing about it is worked out.
// A missile goes straight at where its target is, at one made-up speed. A bullet keeps its direction.
struct Shot {
    enum class Kind { missile, bullet };

    static constexpr double kMissileSpeed = 500, kBulletSpeed = 900; // m/s
    static constexpr double kMissileTime = 30, kBulletTime = 2;      // s

    Kind kind = Kind::bullet;
    std::uint32_t id = 0;
    std::string from;
    std::string target; // of a missile
    std::uint16_t salvo = 0; // the number that its aircraft gave to the missile or to the whole burst
    int rounds = 0;          // how many are in the salvo, on the first one; 0 on the ones after it
    GeoPoint position;
    Vec3 velocity;      // NED, m/s
    double age = 0;     // s

    // Moves on, and a missile first turns to `target`, if that is still there.
    void step(const GeoPoint* target, double dt);
    bool spent() const { return age >= (kind == Kind::missile ? kMissileTime : kBulletTime); }
};

// The end of a shot in an explosion.
struct Impact {
    Shot shot;
    std::string hit; // who was there, or empty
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
