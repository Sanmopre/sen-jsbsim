#include "playback.h"

#include "../sen_replayer/replayed_object.h"
#include "../sen_replayer/replayed_object_proxy.h"

#include <algorithm>
#include <variant>

namespace fleet {

namespace {

using sen::components::replayer::ReplayedObject;
using sen::components::replayer::ReplayedObjectProxy;

// The objects that run a program rather than being part of what happens in it. This program has its own.
bool isMachinery(std::string_view type)
{
    return type.substr(0, 4) == "sen." || (type.substr(0, 6) == "fleet." && type != "fleet.SmartAircraft");
}

} // namespace

Playback::Playback(sen::kernel::KernelApi& api, const std::string& path) : api_(api), input_(path, types_), cursor_(input_.begin())
{
    ++cursor_; // it starts before the first entry
}

Playback::~Playback()
{
    for (const auto& [id, player] : players_) player.bus->remove(player.object);
}

double Playback::length() const
{
    const auto& summary = input_.getSummary();
    return std::max(0.0, (summary.lastTime - summary.firstTime).toSeconds()); // an empty recording ends before it begins
}

bool Playback::advance(sen::TimeStamp now)
{
    if (cursor_.atEnd()) return false;
    if (!started_) shift_ = now - cursor_.get().time;
    started_ = true;
    seconds_ = (now - shift_ - input_.getSummary().firstTime).toSeconds();

    while (!cursor_.atEnd() && cursor_.get().time + shift_ <= now) {
        // Receivers extrapolate from the time of a position, so everything happens now and not when it was recorded.
        apply(cursor_.get().time + shift_);
        ++cursor_;
    }
    for (const auto& [id, player] : players_) player.object->flushPendingChanges(now);
    return true;
}

void Playback::apply(sen::TimeStamp time)
{
    const auto& what = cursor_.get().payload;
    const auto find = [&](sen::ObjectId id) { return players_.find(id); };
    if (const auto* creation = std::get_if<sen::db::Creation>(&what)) {
        add(creation->getSnapshot(), time);
    } else if (const auto* deletion = std::get_if<sen::db::Deletion>(&what)) {
        if (const auto it = find(deletion->getObjectId()); it != players_.end()) {
            it->second.bus->remove(it->second.object);
            players_.erase(it);
        }
    } else if (const auto* change = std::get_if<sen::db::PropertyChange>(&what)) {
        if (const auto it = find(change->getObjectId()); it != players_.end()) it->second.object->inject(time, *change);
    } else if (const auto* event = std::get_if<sen::db::Event>(&what)) {
        if (const auto it = find(event->getObjectId()); it != players_.end()) it->second.object->inject(time, *event);
    }
    // Keyframes only repeat what the other entries say.
}

void Playback::add(const sen::db::Snapshot& snapshot, sen::TimeStamp time)
{
    const auto type = snapshot.getType();
    if (players_.count(snapshot.getObjectId()) || snapshot.getSessionName().empty() || snapshot.getBusName().empty()) return;
    if (isMachinery(type->getQualifiedName())) return;

    type->setLocalProxyMaker([](sen::NativeObject* object, const std::string& prefix) -> std::shared_ptr<sen::impl::NativeObjectProxy> {
        return std::make_shared<ReplayedObjectProxy>(dynamic_cast<ReplayedObject*>(object), prefix);
    });
    Player player {std::make_shared<ReplayedObject>(snapshot, time),
                   api_.getSource(sen::kernel::BusAddress {snapshot.getSessionName(), snapshot.getBusName()})};
    player.bus->add(player.object);
    players_.emplace(snapshot.getObjectId(), std::move(player));
}

} // namespace fleet
