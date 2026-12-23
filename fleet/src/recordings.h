#pragma once

#include "playback.h"

#include "stl/fleet/fleet.stl.h"

#include "sen/kernel/component_api.h"
#include "sen/kernel/package_manager.h"

#include <functional>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace fleet {

// Records what is on the buses with the recorder of sen, and plays recordings. The fleet steps aside while one plays, because
// the aircraft in it may well have the same names.
class Recordings final : public RecordingManagerBase {
    SEN_NOCOPY_NOMOVE(Recordings)

public:
    // `showFleet` takes the live fleet off its buses, or puts it back.
    Recordings(const std::string& name, sen::kernel::KernelApi& api, std::shared_ptr<sen::ObjectSource> bus, const NameList& recordedBuses,
               std::string folder, const std::string& controlBus, std::function<void(bool)> showFleet);
    ~Recordings() override = default;

    // To be called in every step.
    void advance(sen::TimeStamp now);

protected:
    Reply recordImpl() override;
    Reply playImpl(const std::string& path) override;
    Reply stopImpl() override;

private:
    void loadRecorder();
    void stopRecording();
    void stopPlaying(const std::string& why);
    void listRecordings();
    void beginHandover();
    bool handedOver(double passed);

    sen::kernel::KernelApi& api_;
    std::shared_ptr<sen::ObjectSource> bus_;
    NameList recordedBuses_;
    std::string folder_;
    std::function<void(bool)> showFleet_;

    std::unique_ptr<sen::kernel::PackageManager> packages_; // has the recorder of sen; before the objects that come from it
    const sen::ClassType* recorderType_ = nullptr;
    std::shared_ptr<sen::NativeObject> recorder_;
    // The ones before, which still have to write their last lines, and since when.
    std::vector<std::pair<std::shared_ptr<sen::NativeObject>, sen::TimeStamp>> finished_;
    std::set<std::string> names_; // of the recordings made; their folders appear a moment later
    std::unique_ptr<Playback> playback_;
    bool fleetAway_ = false;
    std::optional<sen::TimeStamp> now_, began_, changed_;

    // The change between the live fleet and a recording.
    std::shared_ptr<sen::Subscription<sen::Object>> servers_; // sen's web server
    int handover_ = 0, steps_ = 0, answers_ = 0;              // its number, and since it began
    bool asked_ = false;
};

} // namespace fleet
