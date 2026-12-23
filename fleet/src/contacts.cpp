#include "contacts.h"

#include "convert.h"
#include "entity.h"

#include "sen/util/dr/dead_reckoner.h"

#include <algorithm>
#include <cmath>
#include <set>

namespace fleet {

namespace {

using Reckoner = sen::util::DeadReckoner<rpr::BaseEntityInterface>;

constexpr double kClockError = 1; // s that the clock of another computer may be off before we stop trusting it

ContactKind kindOf(const rpr::PlatformInterface& platform)
{
    if (dynamic_cast<const rpr::AircraftInterface*>(&platform)) return ContactKind::aircraft;
    if (dynamic_cast<const rpr::GroundVehicleInterface*>(&platform)) return ContactKind::groundVehicle;
    if (dynamic_cast<const rpr::AmphibiousVehicleInterface*>(&platform)) return ContactKind::amphibiousVehicle;
    if (dynamic_cast<const rpr::SurfaceVesselInterface*>(&platform)) return ContactKind::surfaceVessel;
    if (dynamic_cast<const rpr::SubmersibleVesselInterface*>(&platform)) return ContactKind::submersibleVessel;
    if (dynamic_cast<const rpr::SpacecraftInterface*>(&platform)) return ContactKind::spacecraft;
    if (dynamic_cast<const rpr::MultiDomainPlatformInterface*>(&platform)) return ContactKind::multiDomainPlatform;
    return ContactKind::other;
}

bool onSurface(ContactKind kind)
{
    return kind == ContactKind::groundVehicle || kind == ContactKind::amphibiousVehicle || kind == ContactKind::surfaceVessel ||
           kind == ContactKind::submersibleVessel;
}

// The FOM has several friendly, opposing and neutral sides. They come in turns: 1 friendly, 2 opposing, 3 neutral, 4 friendly...
Team teamOf(rpr::ForceIdentifierEnum8 force)
{
    const auto n = static_cast<unsigned>(force);
    if (n == 0) return Team::neutral;
    return n % 3 == 1 ? Team::blue : n % 3 == 2 ? Team::red : Team::neutral;
}

std::string textOf(const rpr::EntityTypeStruct& t)
{
    std::string text = std::to_string(t.entityKind);
    for (const unsigned n : {unsigned(t.domain), unsigned(t.countryCode), unsigned(t.category), unsigned(t.subcategory),
                             unsigned(t.specific), unsigned(t.extra)})
        text += "." + std::to_string(n);
    return text;
}

std::string textOf(const rpr::MarkingStruct& marking)
{
    std::string text;
    if (marking.markingEncodingType != rpr::MarkingEncodingEnum8::ascii) return text;
    for (const auto c : marking.markingData) {
        if (c == 0) break;
        if (c >= 32 && c < 127) text += static_cast<char>(c);
    }
    return text;
}

} // namespace

class ContactImpl final : public ContactBase {
    SEN_NOCOPY_NOMOVE(ContactImpl)

public:
    ContactImpl(const std::string& source, std::shared_ptr<sen::Object> object, const rpr::PlatformInterface& platform)
        : ContactBase(object->getName()), object_(std::move(object)), platform_(platform), reckoner_(platform), kind_(kindOf(platform))
    {
        setNextKind(kind_);
        setNextSource(source);
    }
    ~ContactImpl() override = default;

    // Whether it has said where it is.
    bool update(sen::TimeStamp time)
    {
        // The time of a position is only worth something if both clocks agree. If not, take the time when it got here.
        auto config = reckoner_.getConfig();
        config.useCommitTimeAsOrigin = std::abs((time - object_->getLastCommitTime()).toSeconds()) < kClockError;
        reckoner_.setConfig(config);
        now_ = reckoner_.geodeticSituation(time);

        const auto& at = now_.worldLocation;
        const auto& v = now_.velocityVector;
        const double sum = double(at.latitude) + double(at.longitude) + double(at.altitude) + double(v.x) + double(v.y) + double(v.z);
        // A platform without a position is at the centre of the earth.
        return std::isfinite(sum) && double(at.altitude) > -20000;
    }

    flight::Visitor visitor() const
    {
        const auto& at = now_.worldLocation;
        flight::Visitor visitor;
        visitor.name = getName();
        visitor.position = {double(at.latitude), double(at.longitude), double(at.altitude)};
        if (!now_.isFrozen) {
            const auto &v = now_.velocityVector;
            const auto &a = now_.accelerationVector;
            visitor.velocity = {double(v.x), double(v.y), double(v.z)};
            const flight::Vec3 acceleration {double(a.x), double(a.y), double(a.z)};
            if (std::isfinite(norm(acceleration))) visitor.acceleration = acceleration;
        }
        visitor.surface = onSurface(kind_);
        return visitor;
    }

    void show(const flight::Visitor& visitor)
    {
        const auto& o = now_.orientation;
        ContactTrack track;
        track.latitudeDeg = visitor.position.lat;
        track.longitudeDeg = visitor.position.lon;
        track.altitudeFt = visitor.position.alt / flight::kFoot;
        if (std::isfinite(double(o.psi) + double(o.theta) + double(o.phi))) {
            track.headingDeg = toBearing(double(o.psi));
            track.pitchDeg = toDegrees(double(o.theta));
            track.rollDeg = toDegrees(double(o.phi));
        }
        track.speedKt = std::hypot(visitor.velocity.x, visitor.velocity.y) / flight::kKnot;
        track.verticalFpm = -visitor.velocity.z / flight::kFoot * 60;
        setNextTrack(track);
        setNextTeam(teamOf(platform_.getForceIdentifier()));
        setNextEntityType(textOf(platform_.getEntityType()));
        setNextMarking(textOf(platform_.getMarking()));
    }

    bool shown = false;

private:
    std::shared_ptr<sen::Object> object_; // keeps the platform alive
    const rpr::PlatformInterface& platform_;
    Reckoner reckoner_;
    ContactKind kind_;
    sen::util::GeodeticSituation now_;
};

Contacts::Contacts(sen::kernel::KernelApi& api, const std::string& platformBus, const std::string& contactBus)
    : bus_(api.getSource(contactBus)),
      platforms_(api.selectAllFrom<rpr::PlatformInterface>(platformBus))
{
}

Contacts::~Contacts() = default;

bool Contacts::has(const std::string& name) const
{
    return std::any_of(visitors_.begin(), visitors_.end(), [&](const flight::Visitor& v) { return v.name == name; });
}

void Contacts::update(sen::kernel::KernelApi& api, sen::TimeStamp time, bool show)
{
    std::set<const sen::Object*> here;
    auto platform = platforms_->list.getObjects().begin();
    for (const auto& object : platforms_->list.getUntypedObjects()) {
        const rpr::PlatformInterface& p = **platform++;
        if (dynamic_cast<const Entity*>(&p)) continue; // one of our own
        here.insert(object.get());
        if (contacts_.count(object.get())) continue;
        const auto* owner = api.fetchOwnerInfo(object.get());
        contacts_[object.get()] = std::make_shared<ContactImpl>(owner ? owner->appName : api.getAppName(), object, p);
    }
    for (auto it = contacts_.begin(); it != contacts_.end();) {
        if (here.count(it->first)) {
            ++it;
            continue;
        }
        if (it->second->shown) bus_->remove(it->second);
        it = contacts_.erase(it);
    }

    visitors_.clear();
    for (const auto& [object, contact] : contacts_) {
        if (!contact->update(time)) continue;
        visitors_.push_back(contact->visitor());
        if (show || !contact->shown) contact->show(visitors_.back());
        if (!contact->shown) bus_->add(contact);
        contact->shown = true;
    }
}

} // namespace fleet
