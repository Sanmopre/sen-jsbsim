#pragma once

#include "playback.h"

#include "stl/fleet/fleet.stl.h"

#include "sen/kernel/component_api.h"
#include "sen/kernel/package_manager.h"

#include <functional>
#include <memory>
#include <optional>
#include <string>

namespace fleet {

// Records what is on the buses with the recorder of sen, and plays recordings. The fleet steps aside while one plays, because
// the aircraft in it may well have the same names.
class Recordings final : public RecordingManagerBase {
    SEN_NOCOPY_NOMOVE(Recordings)

public:
    // `showFleet` takes the live fleet off its buses, or puts it back.
    Recordings(const std::string& name, sen::kernel::KernelApi& api, std::shared_ptr<sen::ObjectSource> bus, const NameList& recordedBuses,
               std::string folder, std::function<void(bool)> showFleet);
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

    sen::kernel::KernelApi& api_;
    std::shared_ptr<sen::ObjectSource> bus_;
    NameList recordedBuses_;
    std::string folder_;
    std::function<void(bool)> showFleet_;

    std::unique_ptr<sen::kernel::PackageManager> packages_; // has the recorder of sen; before the objects that come from it
    const sen::ClassType* recorderType_ = nullptr;
    std::shared_ptr<sen::NativeObject> recorder_;
    std::shared_ptr<sen::NativeObject> finished_; // the one before, which still has to write its last lines
    std::unique_ptr<Playback> playback_;
    bool fleetAway_ = false;
    std::optional<sen::TimeStamp> now_, began_, changed_;
};

} // namespace fleet
