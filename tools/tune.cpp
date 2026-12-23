// Finds the control gains of an aircraft model by flying it.
//
// Each candidate set of gains flies the same short test at slow, cruise and fast speed: a series of bank changes and
// load changes in light to moderate turbulence. The search keeps the gains that follow the wanted roll rate and load most closely
// without working the controls hard, within the gains that a human or a real autopilot would use. The result is written into the model file.
//
//   tune <jsbsim folder> <model file>

#include "flight/autopilot.h"

#include <cstdio>
#include <fstream>
#include <functional>
#include <iterator>
#include <regex>
#include <stdexcept>
#include <utility>
#include <vector>

using namespace flight;

namespace {

struct Point {
    double altitude, calibrated;
};

struct Cost {
    double roll = 0, pitch = 0, yaw = 0;
};

constexpr double kDt = Airframe::kStep;

// Level flight with the wings at `bank`.
Demand level(const State& s, const Model& m, double bank, double extraLoad, double airspeed)
{
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const Vec3 right = normalized(cross(path, {0, 0, -1}));
    const Vec3 up = cross(right, path);
    // Stop any climb or descent gently. A glider keeps its speed by going down.
    const double sink = m.glider ? s.airspeed * clamp(0.05 + 0.02 * (airspeed - s.airspeed), 0, 0.2) : 0;
    const double climb = clamp(0.4 * (s.velocity.z - sink), -2, 2);
    const double vertical = kGravity * (1 + extraLoad) + climb;
    Demand d;
    d.lift = right * (kGravity * std::tan(bank)) + up * vertical;
    d.maxRollRate = m.rollRate;
    d.loadOnset = std::max(0.5, 0.6 * m.maxLoad);
    d.airspeed = airspeed;
    return d;
}

Cost fly(const Model& m, const std::string& jsbsim, const std::vector<Point>& points)
{
    Cost total;
    for (const Point& point : points) {
        Airframe a(m, jsbsim, 7);
        Autopilot pilot(m);
        a.start({{40, 0, point.altitude}, 0, point.calibrated}, {{0, 0, 0}, 2});
        const double airspeed = a.state().airspeed;
        const bool agile = m.maxLoad > 4;
        const double bank = agile ? 1.0 : 0.45;
        const double pull = agile ? std::min(1.5, 0.6 * (pilot.availableLoad(a.state()) - 1)) : 0.3;

        double lagged = 1;
        Controls last;
        Cost c;
        const double settle = 8, end = 34;
        for (int i = 0; i * kDt < end; ++i) {
            const double t = i * kDt - settle;
            double phi = 0, extra = 0;
            if (t > 0 && t < 5) phi = bank;
            else if (t >= 5 && t < 11) phi = -bank;
            else if (t >= 16 && t < 20) extra = pull;
            else if (t >= 20 && t < 22) extra = -0.5 * pull;
            const Controls u = pilot.update(a.state(), level(a.state(), m, phi, extra, airspeed), kDt);
            a.step(u);
            const State& s = a.state();
            if (!std::isfinite(s.airspeed) || std::abs(s.alpha) > 1) return {1e6, 1e6, 1e6};

            lagged += (pilot.loadCommand() - lagged) * kDt / (agile ? 0.3 : 0.6);
            if (t > 0) {
                const double p = s.rates.x * std::cos(s.alpha) + s.rates.z * std::sin(s.alpha);
                const double rollError = (pilot.rollCommand() - p) / m.rollRate;
                const double loadError = (lagged - s.load) / std::max(0.3, pull);
                const auto speedOf = [](double now, double before) { return (now - before) / kDt; };
                c.roll += std::pow(rollError, 2) + 0.01 * std::pow(speedOf(u.aileron, last.aileron), 2);
                c.pitch += std::pow(loadError, 2) + 0.01 * std::pow(speedOf(u.elevator, last.elevator), 2);
                c.yaw += std::pow(s.beta / (1 * kDeg), 2) + 0.01 * std::pow(speedOf(u.rudder, last.rudder), 2);
            }
            last = u;
        }
        const double n = (end - settle) / kDt;
        total.roll += std::sqrt(c.roll / n);
        total.pitch += std::sqrt(c.pitch / n);
        total.yaw += std::sqrt(c.yaw / n);
    }
    total.roll /= double(points.size());
    total.pitch /= double(points.size());
    total.yaw /= double(points.size());
    return total;
}

// Pattern search: scale one number at a time up and down, with ever smaller factors, keeping it below its limit.
double search(const std::vector<std::pair<double*, double>>& numbers, const std::function<double()>& cost)
{
    for (const auto& [x, most] : numbers) *x = std::min(*x, most);
    double best = cost();
    for (double factor : {3.0, 2.0, 1.5, 1.25, 1.1}) {
        for (int round = 0; round < 3; ++round) {
            bool better = false;
            for (const auto& [x, most] : numbers) {
                const double before = *x;
                for (double f : {factor, 1 / factor}) {
                    *x = std::min(before * f, most);
                    const double c = cost();
                    if (c < best * 0.999) {
                        best = c;
                        better = true;
                        break;
                    }
                    *x = before;
                }
            }
            if (!better) break;
        }
    }
    return best;
}

// How the bare airframe answers the stick at cruise: gives the search a sensible start.
void identify(Model& m, const std::string& jsbsim, const Point& point)
{
    const auto respond = [&](Controls input, double seconds) {
        std::vector<State> states;
        for (double k : {0.0, 1.0}) {
            Airframe a(m, jsbsim, 1);
            a.start({{40, 0, point.altitude}, 0, point.calibrated}, {});
            for (int i = 0; i * kDt < 4 + seconds; ++i) {
                Controls u;
                u.throttle = 0.6 * m.dryThrottle;
                // Damp the first seconds so that both runs start from quiet flight.
                u.elevator = clamp(-0.5 * a.state().rates.y, -0.2, 0.2);
                if (i * kDt > 4) {
                    u.aileron += k * input.aileron;
                    u.elevator += k * input.elevator;
                    u.rudder += k * input.rudder;
                }
                a.step(u);
            }
            states.push_back(a.state());
        }
        return states;
    };
    const auto roll = respond([] { Controls c; c.aileron = 0.15; return c; }(), 0.6);
    const auto pitch = respond([] { Controls c; c.elevator = 0.08; return c; }(), 0.8);
    m.tuneQbar = roll[0].qbar;
    m.liftSlope = clamp((pitch[1].load - pitch[0].load) / (pitch[1].alpha - pitch[0].alpha), 3, 80);
    const double p = std::max(0.02, (roll[1].rates.x - roll[0].rates.x) / 0.15);
    const double q = std::max(0.01, (pitch[1].rates.y - pitch[0].rates.y) / 0.08);
    m.roll = {0.5 / p, 0.5 / p, 0.7 / p};
    m.pitch = {1.0 / q, 1.0 / q, 0.7 / q, 1.0};
    m.yaw = {0.5, 0.2};
}

void write(const Model& m, const std::string& file)
{
    std::ifstream in(file);
    std::string text((std::istreambuf_iterator<char>(in)), {});
    char gains[600];
    std::snprintf(gains, sizeof gains,
                  "<gains qbar-pa=\"%.0f\" lift-slope-g-rad=\"%.1f\" roll-scaling=\"%.3g\" pitch-scaling=\"%.3g\"\n"
                  "         roll-p=\"%.4g\" roll-i=\"%.4g\" roll-ff=\"%.4g\"\n"
                  "         pitch-p=\"%.4g\" pitch-i=\"%.4g\" pitch-ff=\"%.4g\" pitch-load=\"%.4g\"\n"
                  "         yaw-slip=\"%.4g\" yaw-rate=\"%.4g\"/>",
                  m.tuneQbar, m.liftSlope, m.rollScaling, m.pitchScaling, m.roll.p, m.roll.i, m.roll.ff, m.pitch.p,
                  m.pitch.i, m.pitch.ff, m.pitch.load, m.yaw.slip, m.yaw.rate);
    text = std::regex_replace(text, std::regex("<gains[^>]*/>"), gains);
    std::ofstream(file) << text;
}

} // namespace

int main(int argc, char** argv)
{
    if (argc != 3) {
        std::fprintf(stderr, "usage: tune <jsbsim folder> <model file>\n");
        return 2;
    }
    const std::string jsbsim = argv[1];
    Model m = loadModel(argv[2]);
    const double fast = std::min(0.8 * m.maxSpeed, 1.45 * m.cruiseSpeed);
    const std::vector<Point> points = {{std::min(3000.0, m.cruiseAltitude), 1.3 * m.minSpeed},
                                       {m.cruiseAltitude, m.cruiseSpeed},
                                       {std::min(3000.0, m.cruiseAltitude), fast}};
    identify(m, jsbsim, points[1]);
    m.rollScaling = m.pitchScaling = 0.7;

    Cost c;
    const auto rollCost = [&] { c = fly(m, jsbsim, points); return c.roll + 0.05 * c.pitch; };
    const auto pitchCost = [&] { c = fly(m, jsbsim, points); return c.pitch + 0.05 * c.roll; };
    const auto yawCost = [&] { c = fly(m, jsbsim, points); return c.yaw + 0.3 * c.roll; };
    // The loops influence each other, so go round twice.
    for (int pass = 0; pass < 2; ++pass) {
        search({{&m.pitch.p, 6}, {&m.pitch.i, 10}, {&m.pitch.ff, 5}, {&m.pitch.load, 4}, {&m.pitchScaling, 1.2}}, pitchCost);
        search({{&m.yaw.slip, 10}, {&m.yaw.rate, 5}}, yawCost);
        search({{&m.roll.p, 5}, {&m.roll.i, 8}, {&m.roll.ff, 5}, {&m.rollScaling, 1.2}}, rollCost);
    }
    c = fly(m, jsbsim, points);
    std::printf("%-6s cost: roll %.3f pitch %.3f yaw %.3f\n", m.id.c_str(), c.roll, c.pitch, c.yaw);
    write(m, argv[2]);
    return 0;
}
