#pragma once

#include "sen/core/meta/type_registry.h"
#include "sen/db/input.h"
#include "sen/kernel/component_api.h"

#include <map>
#include <memory>
#include <string>

namespace sen::components::replayer {
class ReplayedObject;
}

namespace fleet {

// Plays a sen recording: puts its objects on the buses that they were recorded from, and lets them do again what they did.
class Playback {
public:
    // Opens the recording. Throws if it is not one.
    Playback(sen::kernel::KernelApi& api, const std::string& path);
    ~Playback(); // takes the objects off their buses
    SEN_NOCOPY_NOMOVE(Playback)

    // Goes on to where the recording is at `now`; the first call starts it. Returns false when it is over.
    bool advance(sen::TimeStamp now);

    double seconds() const { return seconds_; }
    double length() const;

private:
    struct Player {
        std::shared_ptr<sen::components::replayer::ReplayedObject> object;
        std::shared_ptr<sen::ObjectSource> bus;
    };

    void apply(sen::TimeStamp time);
    void add(const sen::db::Snapshot& snapshot, sen::TimeStamp time);

    sen::kernel::KernelApi& api_;
    sen::CustomTypeRegistry types_; // apart from those of the program: see sen_replayer/source.txt
    sen::db::Input input_;
    sen::db::DataCursor cursor_;
    std::map<sen::ObjectId, Player> players_;
    bool started_ = false;
    sen::Duration shift_ {}; // from the time of the recording to now
    double seconds_ = 0;
};

} // namespace fleet
