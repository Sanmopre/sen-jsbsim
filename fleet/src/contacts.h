#pragma once

#include "stl/fleet/fleet.stl.h"

#include "flight/fleet.h"

#include "rpr/rpr-physical_v2.0.xml.h"

#include "sen/core/obj/subscription.h"
#include "sen/kernel/component_api.h"

#include <map>
#include <memory>
#include <string>
#include <vector>

namespace fleet {

class ContactImpl;

// Finds the platforms that other programs publish on the platform bus, and shows each as a fleet.Contact.
class Contacts {
public:
    Contacts(sen::kernel::KernelApi& api, const std::string& platformBus, const std::string& contactBus);
    ~Contacts();
    SEN_NOCOPY_NOMOVE(Contacts)

    // Works out where everybody is at `time`.
    void update(sen::kernel::KernelApi& api, sen::TimeStamp time, bool show);

    bool has(const std::string& name) const;

    // The same for the pilots, as of the last update.
    const std::vector<flight::Visitor>& visitors() const { return visitors_; }

private:
    using Platforms = sen::Subscription<rpr::PlatformInterface>;

    std::shared_ptr<sen::ObjectSource> bus_;
    std::shared_ptr<Platforms> platforms_;
    std::map<const sen::Object*, std::shared_ptr<ContactImpl>> contacts_;
    std::vector<flight::Visitor> visitors_;
};

} // namespace fleet
