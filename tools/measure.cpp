// Measures what an aircraft model can do, by flying it, and writes the result into the model file: the pilots use it to
// climb and glide well, and to choose a way to fight.
//
// At one altitude it holds a speed and a load for a few seconds and reads how much climb would be left over ("specific excess
// power"). The best climb, the best glide and the tightest turn that can go on for ever follow from that.
//
//   measure <jsbsim folder> <model file>

#include "flight/autopilot.h"

#include <cstdio>
#include <fstream>
#include <iterator>
#include <regex>

using namespace flight;

namespace {

constexpr double kDt = Airframe::kStep;

// The climb rate (m/s) at which this speed could be kept at this load, or less than -500 where the wings do not carry it.
double spare(const Model& m, const std::string& jsbsim, double altitude, double calibrated, double load, bool power)
{
    Airframe a(m, jsbsim, 1);
    Autopilot ap(m);
    a.start({{40, 0, altitude}, 0, calibrated}, {});
    double sum = 0, carried = 0;
    int n = 0;
    for (int i = 0; i * kDt < 9; ++i) {
        const State& s = a.state();
        const Vec3 path = normalized(s.airVelocity, s.forward);
        const Vec3 right = normalized(cross(path, {0, 0, -1}));
        const double carry = kGravity + clamp(0.5 * s.velocity.z, -3, 3);
        Demand d;
        d.lift = right * (kGravity * std::sqrt(load * load - 1)) + cross(right, path) * carry;
        d.maxRollRate = m.rollRate;
        d.loadOnset = 0.6 * m.maxLoad;
        d.airspeed = power ? 1000 : 1;
        d.afterburner = m.afterburner;
        Controls c = ap.update(s, d, kDt);
        c.speedbrake = 0;
        c.throttle = power ? 1 : 0;
        a.step(c);
        if (!std::isfinite(a.state().airspeed)) return -999;
        if (i * kDt < 7) continue;
        sum += a.state().airspeed * (a.state().thrustAccel) / kGravity;
        carried += a.state().load;
        ++n;
    }
    return carried / n < 0.93 * load ? -999 : sum / n;
}

void write(const Model& m, const std::string& file)
{
    std::ifstream in(file);
    std::string text((std::istreambuf_iterator<char>(in)), {});
    char line[300];
    std::snprintf(line, sizeof line,
                  "<performance climb-speed-kt=\"%.0f\" glide-speed-kt=\"%.0f\" glide-ratio=\"%.1f\" turn-speed-kt=\"%.0f\" turn-load-g=\"%.1f\"/>",
                  m.climbSpeed / kKnot, m.glideSpeed / kKnot, m.glideRatio, m.turnSpeed / kKnot, m.turnLoad);
    const std::regex old("<performance[^>]*/>");
    if (std::regex_search(text, old)) text = std::regex_replace(text, old, line);
    else text = std::regex_replace(text, std::regex("(\n *<!-- Written by tools/tune)"), "\n  <!-- Written by tools/measure. -->\n  " + std::string(line) + "$1");
    std::ofstream(file) << text;
}

} // namespace

int main(int argc, char** argv)
{
    if (argc != 3) {
        std::fprintf(stderr, "usage: measure <jsbsim folder> <model file>\n");
        return 2;
    }
    const std::string jsbsim = argv[1];
    Model m = loadModel(argv[2]);
    const double altitude = std::min(4000.0, 0.5 * m.ceiling);
    double climb = -999, ratio = 0, rate = 0;
    for (double v = m.minSpeed; v <= 0.95 * m.maxSpeed; v += std::max(2.5, 0.02 * m.maxSpeed)) {
        const double up = spare(m, jsbsim, altitude, v, 1, true);
        if (up > climb) climb = up, m.climbSpeed = v;
        const double down = spare(m, jsbsim, altitude, v, 1, false);
        const double tas = v * std::sqrt(1.225 / (1.225 * std::exp(-altitude / 9500)));
        if (down > -500 && down < 0 && tas / -down > ratio) ratio = tas / -down, m.glideSpeed = v;
        // The most load that this speed can be kept with.
        double low = 1, high = m.maxLoad;
        if (up <= 0) continue;
        for (int i = 0; i < 7; ++i) {
            const double load = 0.5 * (low + high);
            (spare(m, jsbsim, altitude, v, load, true) > 0 ? low : high) = load;
        }
        const double turning = std::sqrt(low * low - 1) / v;
        if (turning > rate) rate = turning, m.turnSpeed = v, m.turnLoad = low;
    }
    m.glideRatio = ratio;
    std::printf("%-6s climbs %.0f m/s at %.0f kt, glides 1:%.1f at %.0f kt, turns at %.1f g and %.0f kt\n", m.id.c_str(), climb,
                m.climbSpeed / kKnot, ratio, m.glideSpeed / kKnot, m.turnLoad, m.turnSpeed / kKnot);
    write(m, argv[2]);
    return 0;
}
