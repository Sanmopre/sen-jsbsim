#pragma once

#include "flight/airframe.h"
#include "flight/model.h"

#include <optional>
#include <string>
#include <vector>

namespace flight {

// What can go wrong with an aircraft.
enum class Failure {
    engineFailure, flameOut, engineFire, fuelLeak, flapsStuck, gearStuck, rudderStuck, aileronsStuck, hydraulics, wingDamage
};
inline constexpr int kFailures = int(Failure::wingDamage) + 1;
const char* toString(Failure failure);

// One thing that is wrong now.
struct Trouble {
    Failure failure = Failure::engineFailure;
    int engine = -1;    // which one, from 0, or -1 if it is not about an engine
    double age = 0;     // s
    bool noticed = false; // by the pilot
    bool burning = false;
    bool shut = false;  // the fuel to this engine is off
};

// What an aircraft with these troubles still can do, for its pilot to know.
struct Limits {
    Model model;                 // the original with lower limits for ordinary flight, and a glider once no engine runs
    Model able;                  // the same with what it can still do when it has to, to get out of a dive
    double mostSpeed = 1e9;      // calibrated, m/s
    std::string trouble;         // the worst one, in words, or empty if there is none that matters for flying
    bool powerless = false;      // it had an engine, and none runs any more
};

// Whatever lies between the hands of the pilot and the flight model, and can break: engines, tanks, controls and wings. It also
// holds what the crew does about it from a checklist: shut a burning engine down, put the fire out, start an engine again.
class Systems {
public:
    explicit Systems(const Model& model) : model_(model) {}

    // What can fail on this model.
    static std::vector<Failure> possible(const Model& model);
    static bool isAboutEngine(Failure failure);

    // `engine` counts from 0; -1 is the first one that runs. Returns what is wrong with the request, or nothing.
    std::string fail(Failure failure, int engine, const State& state);
    // Everything works again, and the fuel that leaked out is back.
    void repair(Airframe& airframe);

    // What gets through of these controls.
    Controls pass(const Controls& wanted, double dt);
    // Lets the troubles take their course, before the airframe moves on.
    void step(Airframe& airframe, double dt);

    const std::vector<Trouble>& troubles() const { return troubles_; }
    bool has(Failure failure) const;
    bool burning() const;
    bool leaking() const { return leaking_; }
    bool powerless() const { return powerless_; }
    Limits limits() const;
    // Goes up whenever limits() has something new.
    unsigned changes() const { return changes_; }
    // What the crew says, in order. Cleared by the call.
    std::vector<std::string> takeNews();

private:
    std::string nameOf(int engine) const; // "engine 2", or "the engine" if there is only one
    void notice(Trouble& trouble);

    Model model_;
    std::vector<Trouble> troubles_;
    std::vector<std::string> news_;
    Controls passed_;
    bool started_ = false;   // whether passed_ is what was passed last
    int engines_ = 0;
    double leaked_ = 0;      // kg
    bool leaking_ = false;
    bool powerless_ = false;
    unsigned changes_ = 0;
    double silent_ = 0;      // s without any engine
};

} // namespace flight
