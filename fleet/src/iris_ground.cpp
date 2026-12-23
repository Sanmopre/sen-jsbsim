#include "iris_ground.h"

#include <algorithm>
#include <utility>

namespace fleet {

IrisGround::IrisGround(sen::kernel::KernelApi& api, sen::NativeObject& owner, flight::Terrain& terrain, const std::string& bus, double perSecond)
    : owner_(owner), terrain_(terrain), perSecond_(perSecond), managers_(api.selectAllFrom<ig_interface::RequestManagerInterface>(bus))
{
}

void IrisGround::update(double seconds)
{
    if (!connected() || perSecond_ <= 0) return;
    // What was not used in quiet moments is not saved up for a burst.
    budget_ = std::min(budget_ + perSecond_ * seconds, std::max(1.0, 0.1 * perSecond_));
    const auto questions = terrain_.ask(static_cast<std::size_t>(budget_));
    budget_ -= static_cast<double>(questions.size());
    count_ += static_cast<unsigned>(questions.size());
    auto* iris = *managers_->list.getObjects().begin();
    for (const flight::Question& q : questions) {
        ig_interface::GeodeticHatHotRequest request;
        request.source.lat = q.at.lat;
        request.source.lon = q.at.lon;
        request.source.alt = q.at.alt;
        request.type = ig_interface::HatHotRequestType::hot;
        iris->requestHatHot(request, {&owner_, [this, id = q.id](const sen::MethodResult<ig_interface::HatHotResponseBody>& answer) {
            // The heights of Iris and those of our aircraft are both above the WGS84 ellipsoid.
            const bool known = answer.isOk() && answer.getValue().valid && answer.getValue().hot;
            terrain_.learn(id, known ? std::optional<double>(answer.getValue().hot->get()) : std::nullopt);
        }});
    }
}

} // namespace fleet
