#pragma once

#include <algorithm>
#include <cmath>

namespace flight {

inline constexpr double kPi = 3.14159265358979323846;
inline constexpr double kDeg = kPi / 180.0;    // degrees to radians
inline constexpr double kGravity = 9.80665;    // m/s^2
inline constexpr double kFoot = 0.3048;        // feet to metres
inline constexpr double kKnot = 1852.0 / 3600; // knots to m/s

// A vector. North, east, down when it is a world vector; forward, right, down when it is a body vector.
struct Vec3 {
    double x = 0, y = 0, z = 0;

    Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
    Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
    Vec3 operator-() const { return {-x, -y, -z}; }
    Vec3 operator*(double s) const { return {x * s, y * s, z * s}; }
};

inline double dot(const Vec3& a, const Vec3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec3 cross(const Vec3& a, const Vec3& b)
{
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline double norm(const Vec3& a) { return std::sqrt(dot(a, a)); }
inline Vec3 normalized(const Vec3& a, const Vec3& fallback = {1, 0, 0})
{
    const double n = norm(a);
    return n > 1e-9 ? a * (1.0 / n) : fallback;
}
// The part of `a` at right angles to the unit vector `axis`.
inline Vec3 across(const Vec3& a, const Vec3& axis) { return a - axis * dot(a, axis); }
// `a` turned by `angle` radians around the unit vector `axis` (right-hand rule).
inline Vec3 rotated(const Vec3& a, const Vec3& axis, double angle)
{
    const double c = std::cos(angle), s = std::sin(angle);
    return a * c + cross(axis, a) * s + axis * (dot(axis, a) * (1 - c));
}

inline double clamp(double v, double lo, double hi) { return std::max(lo, std::min(hi, v)); }
inline double wrapPi(double a)
{
    a = std::fmod(a + kPi, 2 * kPi);
    return a < 0 ? a + kPi : a - kPi;
}
inline double wrap2Pi(double a)
{
    a = std::fmod(a, 2 * kPi);
    return a < 0 ? a + 2 * kPi : a;
}
// Moves `from` towards `to` by at most `step`.
inline double approach(double from, double to, double step) { return from + clamp(to - from, -step, step); }

// Geodetic position on WGS84. Degrees, and metres above mean sea level.
struct GeoPoint {
    double lat = 0, lon = 0, alt = 0;
};

// Where `to` is seen from `from`: metres north, east and down. Exact enough for guidance up to some 100 km.
Vec3 offsetNed(const GeoPoint& from, const GeoPoint& to);
// The point `ned` metres away from `from`.
GeoPoint moved(const GeoPoint& from, const Vec3& ned);
// Great-circle distance in metres and initial bearing in radians, for any distance.
double distance(const GeoPoint& a, const GeoPoint& b);
double bearing(const GeoPoint& a, const GeoPoint& b);

} // namespace flight
