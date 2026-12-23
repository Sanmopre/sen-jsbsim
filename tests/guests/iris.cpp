#include "stl/guests/guests.stl.h"

#include "iris/feedback.stl.h"
#include "iris/iris.stl.h"
#include "iris/view.stl.h"

#include "sen/kernel/component_api.h"

#include <map>
#include <memory>

namespace guests {

namespace {

class Control final : public iris::IrisControlBase {
    SEN_NOCOPY_NOMOVE(Control)

public:
    explicit Control(const std::string& bus) : IrisControlBase("control", bus, "", "", "1.1") {}
    ~Control() override = default;

protected:
    iris::MaybeError addNewQueryImpl(const std::string&) override { return std::string("not here"); }
    iris::MaybeError removeQueryImpl(const std::string&) override { return std::string("not here"); }
    iris::MaybeError createEntityExtensionImpl(const std::string&, const std::string&) override { return std::string("not here"); }
    iris::MaybeError deleteEntityExtensionImpl(const std::string&, const std::string&) override { return std::string("not here"); }
};

class Feedback final : public iris::ViewFeedbackBase {
    SEN_NOCOPY_NOMOVE(Feedback)

public:
    explicit Feedback(const std::string& view) : ViewFeedbackBase(view + "_feedback", view) {}
    ~Feedback() override = default;
};

} // namespace

class IrisStandInImpl final : public IrisStandInBase {
    SEN_NOCOPY_NOMOVE(IrisStandInImpl)

public:
    using IrisStandInBase::IrisStandInBase;
    ~IrisStandInImpl() override = default;

    void registered(sen::kernel::RegistrationApi& api) override
    {
        bus_ = api.getSource(getPublishBus());
        control_ = std::make_shared<Control>(getPublishBus());
        bus_->add(control_);
        views_ = api.selectAllFrom<iris::BaseViewInterface>(getViewBus());
        sensors_ = api.selectAllFrom<iris::BaseSensorInterface>(getViewBus());
    }

    void update(sen::kernel::RunApi& /*api*/) override
    {
        std::map<std::string, std::shared_ptr<Feedback>> now;
        iris::StringList names;
        for (const iris::BaseViewInterface* view : views_->list.getObjects()) {
            const std::string name = view->asObject().getName();
            const auto it = feedback_.find(name);
            const auto feedback = it == feedback_.end() ? std::make_shared<Feedback>(name) : it->second;
            answer(*view, *feedback);
            if (it == feedback_.end()) bus_->add(feedback);
            else feedback_.erase(it);
            now[name] = feedback;
            names.push_back(name);
        }
        for (const auto& [name, gone] : feedback_) bus_->remove(gone);
        feedback_ = std::move(now);
        control_->setNextAvailableCameras(names);
    }

private:
    // The same words as Iris', and a gimbal that is always where it is told to be.
    void answer(const iris::BaseViewInterface& view, Feedback& feedback) const
    {
        const std::string& wanted = view.getSensorObject();
        const iris::BaseSensorInterface* sensor = nullptr;
        for (const iris::BaseSensorInterface* s : sensors_->list.getObjects())
            if (s->asObject().getName() == wanted) sensor = s;
        feedback.setNextStatus(wanted.empty() || sensor ? "" : "waiting for sensor '" + wanted + "'");

        const auto* gimbal = dynamic_cast<const iris::GimbalViewInterface*>(&view);
        if (!gimbal) return;
        iris::GimbalFeedback g;
        g.profile = gimbal->getProfile().empty() ? "Airborne turret (15 in)" : gimbal->getProfile();
        g.availableProfiles = {"Airborne turret (15 in)", "Only in this test"};
        g.configuration.panRateMaxDegS = 77;
        if (gimbal->getConfiguration()) g.configuration = *gimbal->getConfiguration();
        if (const auto* track = std::get_if<iris::GimbalTrack>(&gimbal->getFunction())) {
            g.target = track->entity;
            g.status.mode = iris::GimbalMode::track;
            g.status.trackState = iris::GimbalTrackState::tracking;
        } else if (const auto* angles = std::get_if<iris::GimbalAngles>(&gimbal->getFunction())) {
            g.status.mode = iris::GimbalMode::angles;
            g.status.panDeg = angles->pan;
            g.status.tiltDeg = angles->tilt;
        }
        const iris::GimbalJoystick& stick = gimbal->getJoystick();
        if (stick.x.get() != 0 || stick.y.get() != 0) g.status.mode = iris::GimbalMode::rate;
        g.status.panRateDegS = stick.x.get() * g.configuration.panRateMaxDegS.get();
        g.status.tiltRateDegS = stick.y.get() * g.configuration.tiltRateMaxDegS.get();
        feedback.setNextGimbal(g);
    }

    std::shared_ptr<sen::ObjectSource> bus_;
    std::shared_ptr<Control> control_;
    std::shared_ptr<sen::Subscription<iris::BaseViewInterface>> views_;
    std::shared_ptr<sen::Subscription<iris::BaseSensorInterface>> sensors_;
    std::map<std::string, std::shared_ptr<Feedback>> feedback_;
};

SEN_EXPORT_CLASS(IrisStandInImpl)

} // namespace guests
