// Small things that the parts of the pilot share.
#pragma once

#include "flight/pilot.h"

#include <cstdio>
#include <string>

namespace flight {

inline const Vec3 kUp{0, 0, -1};
inline constexpr double kAerobaticMargin = 300; // m above the floor that an aerobatic figure keeps

template <typename... Args>
std::string text(const char* format, Args... args)
{
    char buffer[256];
    std::snprintf(buffer, sizeof buffer, format, args...);
    return buffer;
}

inline int degrees(double angle) { return int(std::lround(wrap2Pi(angle) / kDeg)) % 360; }
inline double feet(double metres) { return metres / kFoot; }
inline double knots(double speed) { return speed / kKnot; }

inline Vec3 rightOf(const Vec3& path) { return normalized(cross(path, kUp)); }
inline Vec3 upOf(const Vec3& path) { return cross(rightOf(path), path); }
inline double course(const Vec3& velocity) { return std::atan2(velocity.y, velocity.x); }
inline Vec3 flat(const Vec3& v) { return {v.x, v.y, 0}; }
inline Vec3 towardsCourse(double angle) { return {std::cos(angle), std::sin(angle), 0}; }
inline double angleBetween(const Vec3& a, const Vec3& b) { return std::acos(clamp(dot(normalized(a), normalized(b)), -1, 1)); }
inline double climbAngle(const Vec3& path) { return std::asin(clamp(-path.z, -1, 1)); }
inline Vec3 pathOf(const State& s) { return normalized(s.airVelocity, s.forward); }
// What the wings have to carry against gravity to keep the flight path straight.
inline Vec3 weightless(const Vec3& path) { return -across({0, 0, kGravity}, path); }

} // namespace flight
