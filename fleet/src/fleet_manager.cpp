#include "contacts.h"
#include "convert.h"
#include "effects.h"
#include "iris_ground.h"
#include "recordings.h"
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

constexpr const char* kAway = "a recording is playing, and the fleet waits until it is over";

} // namespace

// Runs all aircraft in step with the clock of sen and puts them on their buses.
class FleetManagerImpl final : public FleetManagerBase {
    SEN_NOCOPY_NOMOVE(FleetManagerImpl)

public:
    using FleetManagerBase::FleetManagerBase;
    ~FleetManagerImpl() override = default;

    void registered(sen::kernel::RegistrationApi& api) override
    {
        log_ = api.getOrCreateLogger("fleet");
        // These are twins with the same name, and names are unique on a bus.
        if (getAircraftBus() == getEntityBus()) throw std::runtime_error("aircraftBus and entityBus have to be different buses");
        if (getContactBus() == getPlatformBus()) throw std::runtime_error("contactBus and platformBus have to be different buses");
        fleet_.emplace(getModelFolder(), getJsbsimFolder());
        aircraftBus_ = api.getSource(getAircraftBus());
        entityBus_ = api.getSource(getEntityBus());
        effectBus_ = api.getSource(getEffectBus());
        detonationBus_ = api.getSource(getDetonationBus());
        detonations_ = std::make_shared<Detonations>("detonationManager");
        detonationBus_->add(detonations_);

        const double most = getTerrainQuestionsPerSecond();
        if (!(most >= 0 && most <= 1000)) throw std::runtime_error("terrainQuestionsPerSecond has to be between 0 and 1000");
        ground_.emplace(api, *this, fleet_->terrain(), getTerrainBus(), most);

        contacts_.emplace(api, getPlatformBus(), getContactBus());

        const auto recordingBus = api.getSource(getRecordingBus());
        recordings_ = std::make_shared<Recordings>("recordingManager", api, recordingBus, getRecordedBuses(), getRecordingFolder(), getControlBus(),
                                                   [this](bool show) { showFleet(show); });
        recordingBus->add(recordings_);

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
        sinceInstruments_ += passed;
        const bool instruments = sinceInstruments_ >= kInstrumentPeriod - 1e-6;
        if (instruments) sinceInstruments_ = 0;

        contacts_->update(api, now, instruments);
        recordings_->advance(now);
        if (away_) return;
        ground_->update(std::clamp(passed, 0.0, kLongestStep));
        if ((sinceTerrain_ += passed) >= 1) {
            sinceTerrain_ = 0;
            setNextTerrain({ground_->connected(), static_cast<u32>(fleet_->terrain().known()), ground_->takeCount()});
        }
        fleet_->setVisitors(contacts_->visitors());
        fleet_->advance(std::clamp(passed, 0.0, kLongestStep));
        for (const flight::Shot& first : fleet_->takeLaunches())
            if (const auto it = aircraft_.find(first.from); it != aircraft_.end()) it->second->entity()->tellFire(first);
        for (const flight::Crash& crash : fleet_->takeCrashes()) showCrash(crash);
        for (const flight::Impact& impact : fleet_->takeImpacts()) showImpact(impact);
        for (const std::string& name : fleet_->takeLandings())
            if (const auto it = aircraft_.find(name); it != aircraft_.end()) log_->info("{} has landed", name), withdraw(it);
        bringGliders();

        // JSBSim runs in fixed steps, so what it shows is a moment behind the clock. Say so, and the movement is smooth.
        const sen::TimeStamp shown =
            now - sen::Duration(std::chrono::nanoseconds(static_cast<std::int64_t>(fleet_->pending() * 1e9)));
        for (auto& [name, aircraft] : aircraft_) aircraft->show(shown, instruments);
        showAll(flares_, fleet_->flares(), shown, [](const flight::Flare& f) { return std::make_shared<FlareEntity>(f.id); });
        showAll(shots_, fleet_->shots(), shown, [](const flight::Shot& s) { return std::make_shared<ShotEntity>(s); });
    }

protected:
    Reply spawnImpl(const Start& start) override
    {
        if (away_) return {false, kAway};
        if (aircraft_.count(start.name)) return {false, "there already is an aircraft called " + start.name};
        if (contacts_->has(start.name)) return {false, "another program already has something called " + start.name};
        const flight::Model* model = fleet_->findModel(start.model);
        if (!model) return {false, "there is no aircraft model '" + start.model + "'"};
        for (const double n : {start.latitudeDeg, start.longitudeDeg, start.altitudeFt, start.headingDeg, start.speedKt})
            if (!std::isfinite(n)) return {false, "that is not a number"};
        return put(start.name, *model, toFlight(start, *model), start.team);
    }

    Reply removeImpl(const std::string& name) override
    {
        if (away_) return {false, kAway};
        const auto it = aircraft_.find(name);
        if (it == aircraft_.end()) return {false, "there is no aircraft called " + name};
        withdraw(it);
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

    Reply detonateImpl(f64 latitudeDeg, f64 longitudeDeg, f64 altitudeFt, const BlastSize& size) override
    {
        if (away_) return {false, kAway};
        if (!(std::abs(latitudeDeg) <= 90 && std::abs(longitudeDeg) <= 180)) return {false, "that is not a position on the map"};
        if (!(altitudeFt >= -2000 && altitudeFt <= 100000)) return {false, "an explosion can be between -2000 and 100000 ft"};
        detonations_->tell({latitudeDeg, longitudeDeg, altitudeFt * flight::kFoot}, size);
        detonated(latitudeDeg, longitudeDeg, altitudeFt, size, "an explosion");
        return {true, "exploded"};
    }

private:
    using Flying = std::map<std::string, std::shared_ptr<SmartAircraftImpl>>;

    // Takes everything that flies off the buses, where it waits, or puts it back.
    void showFleet(bool show)
    {
        away_ = !show;
        for (const auto& [name, aircraft] : aircraft_) {
            if (show) {
                entityBus_->add(aircraft->entity());
                aircraftBus_->add(aircraft);
            } else {
                entityBus_->remove(aircraft->entity());
                aircraftBus_->remove(aircraft);
            }
        }
        if (show) {
            detonationBus_->add(detonations_);
            return;
        }
        detonationBus_->remove(detonations_);
        // These come back by themselves with the next step.
        for (const auto& [id, flare] : flares_) effectBus_->remove(flare);
        for (const auto& [id, shot] : shots_) effectBus_->remove(shot);
        flares_.clear();
        shots_.clear();
    }

    Reply put(const std::string& name, const flight::Model& model, const flight::Start& start, Team team)
    {
        try {
            flight::Aircraft& flying = fleet_->spawn(name, model.id, start);
            auto aircraft = std::make_shared<SmartAircraftImpl>(
                flying, team, ++number_,
                [this](const std::string& other) { return aircraft_.count(other) > 0 || contacts_->has(other); },
                Ropes{[this](const std::string& tug) { return towGlider(tug); }, [this](const std::string& end) { return release(end); },
                      [this](const std::string& tug) { return fleet_->towedBy(tug); }});
            entityBus_->add(aircraft->entity());
            aircraftBus_->add(aircraft);
            aircraft_[name] = std::move(aircraft);
        } catch (const std::exception& e) {
            fleet_->remove(name);
            return {false, e.what()};
        }
        log_->info("{} is flying ({})", name, model.name);
        return {true, name + " is flying"};
    }

    Reply towGlider(const std::string& tug)
    {
        const auto& models = fleet_->models();
        const auto glider = std::find_if(models.begin(), models.end(), [](const flight::Model& m) { return m.glider; });
        if (glider == models.end()) return {false, "there is no model of a glider"};
        std::string why;
        fleet_->behindTug(tug, *glider, why);
        if (!why.empty()) return {false, why};
        waiting_[tug] = &*glider;
        return {true, "slowing down; the glider comes once it flies straight and level"};
    }

    Reply release(const std::string& name)
    {
        const bool waited = waiting_.erase(name) > 0;
        const Reply reply = toReply(fleet_->release(name));
        return waited ? Reply{true, "no glider then"} : reply;
    }

    // Puts a glider behind each aircraft that waits for one and flies well for it now.
    void bringGliders()
    {
        for (auto it = waiting_.begin(); it != waiting_.end();) {
            const auto& [tug, glider] = *it;
            std::string why;
            const auto start = fleet_->behindTug(tug, *glider, why);
            if (!start && why.empty()) {
                ++it;
                continue;
            }
            if (start) {
                std::string name = tug + "_glider";
                for (int i = 2; aircraft_.count(name) || contacts_->has(name); ++i) name = tug + "_glider" + std::to_string(i);
                if (put(name, *glider, *start, aircraft_.at(tug)->getTeam()).accepted) fleet_->startTow(tug, name);
                else fleet_->release(tug, "no glider can come here");
            }
            it = waiting_.erase(it);
        }
    }

    // Takes an aircraft off both buses.
    void withdraw(Flying::iterator it)
    {
        it->second->retire();
        entityBus_->remove(it->second->entity());
        aircraftBus_->remove(it->second);
        aircraft_.erase(it);
    }

    void showCrash(const flight::Crash& crash)
    {
        for (const std::string& name : crash.aircraft)
            if (const auto it = aircraft_.find(name); it != aircraft_.end()) withdraw(it);
        detonations_->tell(crash);
        const std::string text = crash.aircraft.size() == 1 ? crash.aircraft.front() + " hit the ground"
                                                            : crash.aircraft.front() + " and " + crash.aircraft.back() + " collided";
        log_->info("{}", text);
        detonated(crash.position.lat, crash.position.lon, crash.position.alt / flight::kFoot, BlastSize::large, text);
    }

    void showImpact(const flight::Impact& impact)
    {
        const flight::Shot& shot = impact.shot;
        const bool missile = shot.kind == flight::Shot::Kind::missile;
        detonations_->tell(impact);
        const std::string text = !missile             ? std::string()
                                 : impact.hit.empty() ? "a missile from " + shot.from + " reached nobody"
                                                      : "a missile from " + shot.from + " reached " + impact.hit;
        detonated(shot.position.lat, shot.position.lon, shot.position.alt / flight::kFoot,
                  missile ? BlastSize::medium : BlastSize::small, text);
    }

    template <typename T>
    using Shown = std::map<std::uint32_t, std::shared_ptr<T>>;

    // Puts exactly these flares, or shots, on the effect bus. `make` makes the entity of a new one.
    template <typename T, typename State, typename Make>
    void showAll(Shown<T>& shown, const std::vector<State>& states, sen::TimeStamp time, const Make& make)
    {
        Shown<T> now;
        for (const State& state : states) {
            const auto it = shown.find(state.id);
            const bool fresh = it == shown.end();
            const std::shared_ptr<T> entity = fresh ? make(state) : it->second;
            entity->show(state, time);
            if (fresh) effectBus_->add(entity);
            else shown.erase(it);
            now[state.id] = entity;
        }
        for (const auto& [id, gone] : shown) effectBus_->remove(gone);
        shown = std::move(now);
    }

    std::shared_ptr<spdlog::logger> log_;
    std::optional<flight::Fleet> fleet_;
    std::optional<IrisGround> ground_;
    std::optional<Contacts> contacts_;
    std::shared_ptr<sen::ObjectSource> aircraftBus_, entityBus_, effectBus_, detonationBus_;
    std::shared_ptr<Detonations> detonations_;
    std::shared_ptr<Recordings> recordings_;
    bool away_ = false; // off the buses, because a recording plays
    Flying aircraft_;
    Shown<FlareEntity> flares_;
    Shown<ShotEntity> shots_;
    std::optional<sen::TimeStamp> time_;
    std::map<std::string, const flight::Model*> waiting_; // for a glider, by the name of who will tow it
    double sinceInstruments_ = 0, sinceTerrain_ = 0;
    std::uint16_t number_ = 0;
};

SEN_EXPORT_CLASS(FleetManagerImpl)

} // namespace fleet
