#pragma once

#include "flight/airframe.h"
#include "flight/autopilot.h"
#include "flight/effects.h"
#include "flight/pilot.h"
#include "flight/systems.h"
#include "flight/terrain.h"

#include <map>
#include <memory>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace flight {

// One aircraft with its pilot.
class Aircraft {
public:
    Aircraft(std::string name, const Model& model, const std::string& jsbsimRoot, const Start& start, const Weather& weather,
             std::uint32_t seed);

    // `terrain` is what is known of the ground; without it the ground is the sea level.
    void step(const std::vector<Traffic>& traffic, Terrain* terrain = nullptr);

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
    double span() const { return span_; } // m

    // Whether others can hit it. Not in its first two seconds, so that a group can be put in the air one by one.
    bool solid() const { return shown_ >= 2; }

    // Whether it has come down on the ground. Not if it was below the ground already when that became known.
    bool grounded() const { return wasClear_ && !clear_; }

    static constexpr int kMostFlares = 20;
    // Lets go of flares one after the other, to the left and the right in turn.
    Reply dropFlares(int count);
    // The flare that leaves the aircraft in this step, if one does.
    std::optional<Flare> releaseFlare(double dt);

    static constexpr int kMostBullets = 50;
    static constexpr int kBulletsPerMinute = 600;
    // Fires bullets straight ahead, one after the other.
    Reply fireBullets(int count);
    // Fires a missile that follows `target`, who has to exist.
    Reply fireMissile(const std::string& target);
    // What leaves the aircraft in this step.
    std::vector<Shot> releaseShots(double dt);

    // Lets something fail. Engines count from 0; -1 is the first one that runs.
    Reply fail(Failure failure, int engine = -1);
    // Makes everything work again.
    Reply repair();
    const Systems& systems() const { return systems_; }

private:
    void adapt(); // tells the pilot what the aircraft can still do

    std::string name_;
    Model model_;
    Airframe airframe_;
    Autopilot autopilot_;
    Pilot pilot_;
    Systems systems_;
    unsigned known_ = 0; // which of the changes of the systems the pilot knows
    Demand demand_;
    Controls controls_;
    double span_ = 0;
    double shown_ = 0; // s since it appeared
    void feelGround(const Terrain* terrain);
    double ground_ = 0;            // m above sea level
    bool clear_ = false, wasClear_ = false; // above the ground now, and in the step before
    double untilLook_ = 0;         // s until it looks at the ground ahead again
    int flaresToDrop_ = 0;
    double untilFlare_ = 0; // s
    bool flareToTheRight_ = false;
    int bulletsToFire_ = 0;
    double untilBullet_ = 0; // s
    std::uint16_t salvos_ = 0, burst_ = 0; // how many there were, and the number of the burst being fired
    bool burstBegins_ = false;
    std::string missileFor_; // the target of a missile that is about to leave, or empty
};

// Somebody whom others simulate: the pilots see it and can follow it, but it is not ours to move.
struct Visitor {
    std::string name;
    GeoPoint position;
    Vec3 velocity;     // NED, m/s
    Vec3 acceleration; // NED, m/s^2
    bool surface = false; // drives or sails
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

    // The ground. Whoever knows its height answers the questions of the pilots there.
    Terrain& terrain() { return terrain_; }
    const Terrain& terrain() const { return terrain_; }

    // Where a glider of this model has to start so that it hangs behind this aircraft, once that flies slowly and straight
    // enough. startTow() then makes the rope fast. `why` says what is wrong if it can never be.
    std::optional<Start> behindTug(const std::string& tug, const Model& glider, std::string& why);
    void startTow(const std::string& tug, const std::string& glider);
    // Lets go of the rope that this aircraft has at either end.
    Reply release(const std::string& name, const std::string& news = "the rope is off");
    // Who is on the rope of this one, or nobody.
    std::string towedBy(const std::string& tug) const;

    // Everybody who is simulated elsewhere, as they are at the end of the next call of advance(), however long that is.
    void setVisitors(std::vector<Visitor> visitors) { visitors_ = std::move(visitors); }

    // The flares that are burning now.
    const std::vector<Flare>& flares() const { return flares_; }
    // The missiles and bullets that are flying now.
    const std::vector<Shot>& shots() const { return shots_; }
    // The first shot of each salvo fired since the last call.
    std::vector<Shot> takeLaunches();
    // The shots that exploded since the last call. Whoever they reached flies on.
    std::vector<Impact> takeImpacts();
    // The crashes since the last call. The aircraft in them are no longer in the fleet.
    std::vector<Crash> takeCrashes();

    // The gliders that have come down gently since the last call. They are no longer in the fleet either.
    std::vector<std::string> takeLandings() { return std::exchange(landings_, {}); }

    // Advances everything by `seconds`, in steps of Airframe::kStep. What is left over is kept for the next call.
    void advance(double seconds);
    // How far the aircraft are behind the time asked for: less than one step.
    double pending() const { return pending_; }

private:
    struct Rope { std::string tug, glider; };
    void stepRopes();
    void stepFlares();
    void stepShots(const std::vector<Traffic>& traffic);
    void findCrashes();

    std::vector<Model> models_;
    std::string jsbsimRoot_;
    std::map<std::string, std::unique_ptr<Aircraft>> aircraft_;
    std::vector<Visitor> visitors_;
    std::vector<Rope> ropes_;
    std::vector<Flare> flares_;
    std::vector<Shot> shots_;
    std::vector<Shot> launches_;
    std::vector<Impact> impacts_;
    std::vector<Crash> crashes_;
    std::vector<std::string> landings_;
    std::uint32_t flareId_ = 0;
    std::uint32_t shotId_ = 0;
    Weather weather_;
    Terrain terrain_;
    double pending_ = 0; // s
    std::uint32_t seed_ = 0;
};

} // namespace flight
