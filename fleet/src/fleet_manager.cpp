#include "convert.h"
#include "smart_aircraft.h"

#include "stl/fleet/fleet.stl.h"

#include "sen/kernel/component_api.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <optional>
#include <spdlog/logger.h>
#include <stdexcept>

namespace fleet {

namespace {

// After a stall longer than this the simulation goes on from where it was, rather than rushing to catch up.
constexpr double kLongestStep = 0.5; // s

constexpr double kInstrumentPeriod = 0.05; // s

} // namespace

// Runs all aircraft in step with the clock of sen and puts them on the two buses.
class FleetManagerImpl final : public FleetManagerBase {
    SEN_NOCOPY_NOMOVE(FleetManagerImpl)

public:
    using FleetManagerBase::FleetManagerBase;
    ~FleetManagerImpl() override = default;

    void registered(sen::kernel::RegistrationApi& api) override
    {
        log_ = api.getOrCreateLogger("fleet");
        fleet_.emplace(getModelFolder(), getJsbsimFolder());
        aircraftBus_ = api.getSource(getAircraftBus());
        entityBus_ = api.getSource(getEntityBus());

        ModelList models;
        for (const flight::Model& m : fleet_->models()) models.push_back(describe(m));
        setNextModels(models);

        for (const Start& start : getScenario())
            if (const Reply reply = spawnImpl(start); !reply.accepted) throw std::runtime_error(reply.message);
    }

    void update(sen::kernel::RunApi& api) override
    {
        const sen::TimeStamp now = api.getTime();
        const double passed = time_ ? (now - *time_).toSeconds() : 0;
        time_ = now;
        if (passed > kLongestStep) log_->warn("the simulation lost {:.1f} s: this computer is too slow or was asleep", passed);
        fleet_->advance(std::clamp(passed, 0.0, kLongestStep));

        sinceInstruments_ += passed;
        const bool instruments = sinceInstruments_ >= kInstrumentPeriod - 1e-6;
        if (instruments) sinceInstruments_ = 0;
        // JSBSim runs in fixed steps, so what it shows is a moment behind the clock. Say so, and the movement is smooth.
        const sen::TimeStamp shown =
            now - sen::Duration(std::chrono::nanoseconds(static_cast<std::int64_t>(fleet_->pending() * 1e9)));
        for (auto& [name, aircraft] : aircraft_) aircraft->show(shown, instruments);
    }

protected:
    Reply spawnImpl(const Start& start) override
    {
        if (aircraft_.count(start.name)) return {false, "there already is an aircraft called " + start.name};
        const flight::Model* model = fleet_->findModel(start.model);
        if (!model) return {false, "there is no aircraft model '" + start.model + "'"};
        for (const double n : {start.latitudeDeg, start.longitudeDeg, start.altitudeFt, start.headingDeg, start.speedKt})
            if (!std::isfinite(n)) return {false, "that is not a number"};
        try {
            flight::Aircraft& flying = fleet_->spawn(start.name, start.model, toFlight(start, *model));
            auto aircraft = std::make_shared<SmartAircraftImpl>(
                flying, start.team, ++number_, [this](const std::string& name) { return aircraft_.count(name) > 0; });
            entityBus_->add(aircraft->entity());
            aircraftBus_->add(aircraft);
            aircraft_[start.name] = std::move(aircraft);
        } catch (const std::exception& e) {
            fleet_->remove(start.name);
            return {false, e.what()};
        }
        log_->info("{} is flying ({})", start.name, model->name);
        return {true, start.name + " is flying"};
    }

    Reply removeImpl(const std::string& name) override
    {
        const auto it = aircraft_.find(name);
        if (it == aircraft_.end()) return {false, "there is no aircraft called " + name};
        it->second->retire();
        entityBus_->remove(it->second->entity());
        aircraftBus_->remove(it->second);
        aircraft_.erase(it);
        fleet_->remove(name);
        return {true, name + " has left"};
    }

    Reply setWeatherImpl(const Weather& weather) override
    {
        if (!(weather.windKt >= 0 && weather.windKt <= 150)) return {false, "the wind can be between 0 and 150 kt"};
        if (!(weather.turbulence >= 0 && weather.turbulence <= 7)) return {false, "turbulence goes from 0 to 7"};
        if (!std::isfinite(weather.windFromDeg)) return {false, "that is not a wind direction"};
        fleet_->setWeather(toFlight(weather));
        setNextWeather(weather);
        return {true, "the weather has changed"};
    }

private:
    std::shared_ptr<spdlog::logger> log_;
    std::optional<flight::Fleet> fleet_;
    std::shared_ptr<sen::ObjectSource> aircraftBus_, entityBus_;
    std::map<std::string, std::shared_ptr<SmartAircraftImpl>> aircraft_;
    std::optional<sen::TimeStamp> time_;
    double sinceInstruments_ = 0;
    std::uint16_t number_ = 0;
};

SEN_EXPORT_CLASS(FleetManagerImpl)

} // namespace fleet
