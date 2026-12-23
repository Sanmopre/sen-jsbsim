#pragma once

#include "flight/terrain.h"

#include "ig_interface/request_manager.stl.h"

#include "sen/core/obj/native_object.h"
#include "sen/core/obj/subscription.h"
#include "sen/kernel/component_api.h"

#include <memory>
#include <string>

namespace fleet {

// Has Iris answer what the pilots ask about the ground, with requestHatHot of its RequestManager. Never more than so many
// questions a second, and none while there is no Iris.
class IrisGround {
public:
    // The answers arrive in the thread of `owner`, and no more once that is gone. It has to own this and `terrain`.
    IrisGround(sen::kernel::KernelApi& api, sen::NativeObject& owner, flight::Terrain& terrain, const std::string& bus, double perSecond);
    SEN_NOCOPY_NOMOVE(IrisGround)

    void update(double seconds);

    bool connected() const { return !managers_->list.getObjects().empty(); }
    // Questions since the last call.
    unsigned takeCount() { return std::exchange(count_, 0); }

private:
    sen::NativeObject& owner_;
    flight::Terrain& terrain_;
    double perSecond_, budget_ = 0;
    unsigned count_ = 0;
    std::shared_ptr<sen::Subscription<ig_interface::RequestManagerInterface>> managers_;
};

} // namespace fleet
