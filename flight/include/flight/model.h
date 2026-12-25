#pragma once

#include <array>
#include <cmath>
#include <filesystem>
#include <string>
#include <vector>

namespace flight {

// One moving part of the aircraft: which RPR articulated part it is and which JSBSim property moves it.
struct Part {
    std::string type;     // rpr.ArticulatedPartsTypeEnum32, e.g. "rudder"
    std::string metric;   // rpr.ArticulatedTypeMetricEnum32, e.g. "azimuth"
    std::string property; // JSBSim property
    double scale = 1;     // published value = property * scale + offset (radians, or 0..1 for a position)
    double offset = 0;
};

struct RollGains {
    double p = 0.2, i = 0.2, ff = 0.2;
};
struct PitchGains {
    double p = 1, i = 1, ff = 0.5, load = 0.5;
};
struct YawGains {
    double slip = 0, rate = 0;
};

// Everything the pilot has to know about one aircraft model. Read from models/<id>.xml.
struct Model {
    std::string id;       // "f16"
    std::string name;     // "F-16C Fighting Falcon"
    std::string category; // fighter, trainer, transport, warbird, light or glider
    bool glider = false;  // no engine
    std::string jsbsim;   // JSBSim aircraft folder and file
    std::string folder;   // where that aircraft is; empty for the ones that come with JSBSim
    std::array<int, 7> dis{}; // kind, domain, country, category, subcategory, specific, extra

    // What the airframe can take.
    double maxLoad = 3.5, minLoad = -1;  // g
    double maxAlpha = 0.2;               // rad
    double minSpeed = 50, maxSpeed = 200; // calibrated airspeed, m/s
    double maxMach = 0.8;
    double ceiling = 10000;              // m
    double rollRate = 1.0;               // rad/s, the most the pilot asks for
    double rollAccel = 2.0;              // rad/s^2, how briskly a roll starts and stops

    // How it is flown when nothing special is asked.
    double cruiseSpeed = 100;            // calibrated airspeed, m/s
    double cruiseAltitude = 3000;        // m
    double bank = 0.52;                  // rad
    double comfortLoad = 0.25;           // g, load change used to start and stop climbs
    double climbRate = 10, sinkRate = 10; // m/s
    double courseGain = 0.3;             // 1/s, turn rate per radian of course error

    int engines = 1;

    // Throttle.
    double dryThrottle = 1;              // lever position of the most thrust without afterburner
    bool afterburner = false;
    double throttleRange = 1;            // what JSBSim wants to hear for a lever that is fully forward

    bool aerobatic = false;
    double aerobaticSpeed = 0;           // calibrated airspeed to enter a loop, m/s
    double aerobaticLoad = 4;            // g pulled at the bottom of a loop

    // Figures past the stall that JSBSim flies believably with this model.
    bool spins = false, snaps = false, leaves = false, slides = false, pivots = false;
    bool bunts = true;                   // whether it comes out of a hard push without a jerk

    // What it does best, measured with tools/measure.
    double climbSpeed = 0;               // calibrated airspeed of the fastest climb, m/s
    double glideSpeed = 0;               // of the longest glide, m/s
    double glideRatio = 0;               // metres forward for each metre down in it
    double turnSpeed = 0, turnLoad = 1;  // the fastest turn that it can keep up: m/s and g
    double turnRate() const { return turnSpeed > 0 ? 9.80665 * std::sqrt(turnLoad * turnLoad - 1) / turnSpeed : 0; } // rad/s

    // Hands of the pilot, tuned with tools/tune against the JSBSim model.
    double tuneQbar = 5000;              // Pa, dynamic pressure at which the gains hold as written
    double liftSlope = 20;               // g gained per radian of angle of attack at that pressure
    double rollScaling = 1, pitchScaling = 1; // gains go with (tuneQbar / qbar) to this power
    RollGains roll;
    PitchGains pitch;
    YawGains yaw;

    std::vector<std::pair<std::string, double>> setup; // JSBSim properties set once, before flying
    // Properties copied before every step, for models that expect a host program to pass them on.
    std::vector<std::pair<std::string, std::string>> links;
    std::vector<Part> parts;
};

Model loadModel(const std::filesystem::path& file);
std::vector<Model> loadModels(const std::filesystem::path& folder);

} // namespace flight
