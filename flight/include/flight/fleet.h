#pragma once

#include "flight/airframe.h"
#include "flight/autopilot.h"
#include "flight/pilot.h"

#include <map>
#include <memory>
#include <string>
#include <vector>

namespace flight {

// One aircraft with its pilot.
class Aircraft {
public:
    Aircraft(std::string name, const Model& model, const std::string& jsbsimRoot, const Start& start, const Weather& weather,
             std::uint32_t seed);

    void step(const std::vector<Traffic>& traffic);

    const std::string& name() const { return name_; }
    const Model& model() const { return model_; }
    const State& state() const { return airframe_.state(); }
    const Controls& controls() const { return controls_; }
    const Demand& demand() const { return demand_; }
    Pilot& pilot() { return pilot_; }
    const Pilot& pilot() const { return pilot_; }
    Airframe& airframe() { return airframe_; }
    const Airframe& airframe() const { return airframe_; }
    Traffic seenByOthers() const;

private:
    std::string name_;
    Model model_;
    Airframe airframe_;
    Autopilot autopilot_;
    Pilot pilot_;
    Demand demand_;
    Controls controls_;
};

// All aircraft of the simulation, advancing together.
class Fleet {
public:
    Fleet(const std::filesystem::path& models, std::string jsbsimRoot);

    const std::vector<Model>& models() const { return models_; }
    const Model* findModel(const std::string& id) const;

    // Puts an aircraft in the air, in settled level flight. Throws std::invalid_argument if that cannot be.
    Aircraft& spawn(const std::string& name, const std::string& modelId, const Start& start);
    bool remove(const std::string& name) { return aircraft_.erase(name) > 0; }
    Aircraft* find(const std::string& name);
    const std::map<std::string, std::unique_ptr<Aircraft>>& aircraft() const { return aircraft_; }

    void setWeather(const Weather& weather);
    const Weather& weather() const { return weather_; }

    // Advances everything by `seconds`, in steps of Airframe::kStep. What is left over is kept for the next call.
    void advance(double seconds);
    // How far the aircraft are behind the time asked for: less than one step.
    double pending() const { return pending_; }

private:
    std::vector<Model> models_;
    std::string jsbsimRoot_;
    std::map<std::string, std::unique_ptr<Aircraft>> aircraft_;
    Weather weather_;
    double pending_ = 0; // s
    std::uint32_t seed_ = 0;
};

} // namespace flight
