#include "flight/math.h"

namespace flight {

namespace {
constexpr double kSemiMajor = 6378137.0;
constexpr double kEcc2 = 6.69437999014e-3;
constexpr double kMeanRadius = 6371008.8;

// Metres per radian of latitude and of longitude at a latitude.
void radii(double latRad, double& north, double& east)
{
    const double s = std::sin(latRad);
    const double w = std::sqrt(1 - kEcc2 * s * s);
    north = kSemiMajor * (1 - kEcc2) / (w * w * w);
    east = kSemiMajor / w * std::max(0.01, std::cos(latRad));
}
} // namespace

Vec3 offsetNed(const GeoPoint& from, const GeoPoint& to)
{
    double north = 0, east = 0;
    radii(0.5 * (from.lat + to.lat) * kDeg, north, east);
    const double alt = 0.5 * (from.alt + to.alt);
    return {(to.lat - from.lat) * kDeg * (north + alt), wrapPi((to.lon - from.lon) * kDeg) * (east + alt),
            from.alt - to.alt};
}

GeoPoint moved(const GeoPoint& from, const Vec3& ned)
{
    double north = 0, east = 0;
    radii(from.lat * kDeg, north, east);
    const double alt = from.alt;
    const double lat = from.lat + ned.x / (north + alt) / kDeg;
    radii(0.5 * (from.lat + lat) * kDeg, north, east);
    const double lon = from.lon * kDeg + ned.y / (east + alt);
    return {lat, wrapPi(lon) / kDeg, from.alt - ned.z};
}

double distance(const GeoPoint& a, const GeoPoint& b)
{
    const double la = a.lat * kDeg, lb = b.lat * kDeg;
    const double sLat = std::sin(0.5 * (lb - la)), sLon = std::sin(0.5 * (b.lon - a.lon) * kDeg);
    const double h = sLat * sLat + std::cos(la) * std::cos(lb) * sLon * sLon;
    return 2 * kMeanRadius * std::asin(std::min(1.0, std::sqrt(h)));
}

double bearing(const GeoPoint& a, const GeoPoint& b)
{
    const double la = a.lat * kDeg, lb = b.lat * kDeg, dLon = (b.lon - a.lon) * kDeg;
    return wrap2Pi(std::atan2(std::sin(dLon) * std::cos(lb),
                              std::cos(la) * std::sin(lb) - std::sin(la) * std::cos(lb) * std::cos(dLon)));
}

} // namespace flight
