#include "stl/fleet/cameras.stl.h"

#include "iris/gimbal.stl.h"
#include "iris/sensors/eo.stl.h"
#include "iris/sensors/ir.stl.h"
#include "iris/view.stl.h"

#include "sen/kernel/component_api.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <initializer_list>
#include <map>
#include <memory>
#include <stdexcept>
#include <variant>
#include <vector>

namespace fleet {

namespace {

constexpr double kLongestSteer = 1; // s that the stick of a gimbal stays where it is when nobody holds it any more

// The classes of Iris that are published here. All they do is hold their settings.
template <typename Base>
class Published final : public Base {
    SEN_NOCOPY_NOMOVE(Published)

public:
    using Base::Base;
    ~Published() override = default;
};
using FreeView = Published<iris::FreeViewBase<>>;
using AttachView = Published<iris::AttachViewBase<>>;
using GimbalView = Published<iris::GimbalViewBase<>>;
using EoSensor = Published<iris::ElectroOpticSensorBase<>>;
using IrSensor = Published<iris::InfraredSensorBase<>>;
using ObjectPtr = std::shared_ptr<sen::NativeObject>;

void show(const FreeCamera& camera, FreeView& view)
{
    view.setNextPosition(camera.position);
    view.setNextOrientation(camera.orientation);
}

void show(const AttachedCamera& camera, AttachView& view)
{
    view.setNextEntity(camera.entity);
    view.setNextSituation(camera.situation);
}

void show(const GimbalCamera& camera, GimbalView& view)
{
    view.setNextEntity(camera.entity);
    view.setNextPosition(camera.position);
    view.setNextProfile(camera.profile);
    view.setNextConfiguration(camera.configuration);
    view.setNextFunction(camera.function);
}

void show(const ElectroOptic& settings, EoSensor& sensor)
{
    sensor.setNextFocalLengthMm(settings.focalLengthMm);
    sensor.setNextHorizontalFovDeg(settings.horizontalFovDeg);
    sensor.setNextFocusDistanceM(settings.focusDistanceM);
    sensor.setNextGainMode(settings.gainMode);
    sensor.setNextManualGainDb(settings.manualGainDb);
    sensor.setNextExposureTimeS(settings.exposureTimeS);
    sensor.setNextExposureCompensationEv(settings.exposureCompensationEv);
    sensor.setNextVisibilityKm(settings.visibilityKm);
    sensor.setNextTurbulence(settings.turbulence);
    sensor.setNextStages(settings.stages);
}

void show(const Infrared& settings, IrSensor& sensor)
{
    sensor.setNextGainMode(settings.gainMode);
    sensor.setNextManualGain(settings.manualGain);
    sensor.setNextManualLevel(settings.manualLevel);
    sensor.setNextPalette(settings.palette);
    sensor.setNextBlackHot(settings.blackHot);
    sensor.setNextDisplay(settings.display);
    sensor.setNextTemperatureMinC(settings.temperatureMinC);
    sensor.setNextTemperatureMaxC(settings.temperatureMaxC);
    sensor.setNextVisibilityKm(settings.visibilityKm);
    sensor.setNextStages(settings.stages);
}

// Puts the settings on the old object if it is of the right class, and on a new one if not.
template <typename Class, typename Settings>
std::shared_ptr<Class> showOn(const ObjectPtr& old, const std::string& name, const Settings& settings)
{
    auto object = std::dynamic_pointer_cast<Class>(old);
    if (!object) object = std::make_shared<Class>(name);
    show(settings, *object);
    return object;
}

ObjectPtr publish(const ObjectPtr& old, const Camera& camera)
{
    std::shared_ptr<iris::BaseViewBase> view;
    if (const auto* free = std::get_if<FreeCamera>(&camera.kind)) view = showOn<FreeView>(old, camera.name, *free);
    else if (const auto* attached = std::get_if<AttachedCamera>(&camera.kind)) view = showOn<AttachView>(old, camera.name, *attached);
    else view = showOn<GimbalView>(old, camera.name, std::get<GimbalCamera>(camera.kind));
    view->setNextFov(camera.fov);
    view->setNextClip(camera.clip);
    view->setNextMirror(camera.mirror);
    view->setNextSensorObject(camera.sensorObject);
    return view;
}

ObjectPtr publish(const ObjectPtr& old, const Sensor& sensor)
{
    if (const auto* eo = std::get_if<ElectroOptic>(&sensor.kind)) return showOn<EoSensor>(old, sensor.name, *eo);
    return showOn<IrSensor>(old, sensor.name, std::get<Infrared>(sensor.kind));
}

// What is wrong with the settings, or nothing. sen itself refuses what is outside of a range with two ends, such as a latitude.
std::string faultOf(const Camera& camera)
{
    if (camera.clip && !(camera.clip->near > 0 && camera.clip->far > camera.clip->near))
        return "the near plane has to be further than 0 m, and the far plane further than the near one";
    const auto* gimbal = std::get_if<GimbalCamera>(&camera.kind);
    if (!gimbal) return {};
    if (gimbal->configuration) {
        const iris::GimbalConfiguration& c = *gimbal->configuration;
        for (const double n : {c.panRateMaxDegS.get(), c.tiltRateMaxDegS.get(), c.accelerationDegS2.get(), c.bandwidthHz.get(),
                               c.jitterUrad.get(), c.vibrationUrad.get(), c.trackNoiseUrad.get(), c.trackLatencyS.get(), c.coastS.get()})
            if (!(n >= 0)) return "rates, times and noise of a gimbal cannot be negative";
        if (!c.panContinuous && c.panMinDeg.get() > c.panMaxDeg.get()) return "the left limit of the gimbal is beyond the right one";
        if (c.tiltMinDeg.get() > c.tiltMaxDeg.get()) return "the lower limit of the gimbal is above the upper one";
    }
    if (const auto* scan = std::get_if<iris::GimbalScan>(&gimbal->function))
        if (scan->bars < 1 || !(scan->rate.get() > 0)) return "a scan needs at least one bar and a rate above 0";
    return {};
}

std::string faultOf(const Sensor& sensor)
{
    const auto negative = [](std::initializer_list<double> numbers) {
        return std::any_of(numbers.begin(), numbers.end(), [](double n) { return !(n >= 0); });
    };
    if (const auto* eo = std::get_if<ElectroOptic>(&sensor.kind)) {
        if (negative({eo->focalLengthMm.get(), eo->focusDistanceM.get(), eo->exposureTimeS.get(), eo->visibilityKm.get()}))
            return "lengths, distances and times of a sensor cannot be negative";
    } else {
        const auto& ir = std::get<Infrared>(sensor.kind);
        if (negative({ir.manualGain.get(), ir.visibilityKm.get()})) return "gain and visibility cannot be negative";
        if (ir.temperatureMinC.get() < -273.15 || ir.temperatureMaxC.get() < -273.15) return "nothing is colder than -273.15 degrees";
    }
    return {};
}

bool isName(const std::string& name)
{
    return !name.empty() && std::isalpha(static_cast<unsigned char>(name.front())) &&
           std::all_of(name.begin(), name.end(), [](unsigned char c) { return std::isalnum(c) || c == '_'; });
}

} // namespace

// Holds the cameras and sensors as the objects that Iris looks for.
class CameraManagerImpl final : public CameraManagerBase {
    SEN_NOCOPY_NOMOVE(CameraManagerImpl)

public:
    using CameraManagerBase::CameraManagerBase;
    ~CameraManagerImpl() override = default;

    void registered(sen::kernel::RegistrationApi& api) override
    {
        bus_ = api.getSource(getViewBus());
        for (const Sensor& sensor : getStartSensors()) begin(setSensorImpl(sensor));
        for (const Camera& camera : getStartCameras()) begin(setCameraImpl(camera));
    }

    void update(sen::kernel::RunApi& api) override
    {
        now_ = api.getTime();
        for (const ObjectPtr& object : arriving_) bus_->add(object);
        arriving_ = std::move(waiting_);
        waiting_.clear();
        for (auto it = steered_.begin(); it != steered_.end();) {
            if ((now_ - it->second).toSeconds() < kLongestSteer) {
                ++it;
                continue;
            }
            if (const auto gimbal = gimbalOf(it->first)) gimbal->setNextJoystick({});
            it = steered_.erase(it);
        }
    }

protected:
    Reply setCameraImpl(const Camera& camera) override
    {
        if (sensors_.count(camera.name)) return {false, "there already is a sensor called " + camera.name};
        const Reply reply = set(cameras_, camera);
        if (reply.accepted) tellCameras();
        return reply;
    }

    Reply removeCameraImpl(const std::string& name) override
    {
        const auto it = cameras_.find(name);
        if (it == cameras_.end()) return {false, "there is no camera called " + name};
        withdraw(it->second.object);
        cameras_.erase(it);
        steered_.erase(name);
        tellCameras();
        return {true, name + " is gone"};
    }

    Reply setSensorImpl(const Sensor& sensor) override
    {
        if (cameras_.count(sensor.name)) return {false, "there already is a camera called " + sensor.name};
        const Reply reply = set(sensors_, sensor);
        if (reply.accepted) tellSensors();
        return reply;
    }

    Reply removeSensorImpl(const std::string& name) override
    {
        const auto it = sensors_.find(name);
        if (it == sensors_.end()) return {false, "there is no sensor called " + name};
        for (auto& [_, camera] : cameras_) {
            if (camera.settings.sensorObject != name) continue;
            camera.settings.sensorObject.clear();
            publish(camera.object, camera.settings);
        }
        withdraw(it->second.object);
        sensors_.erase(it);
        tellCameras();
        tellSensors();
        return {true, name + " is gone"};
    }

    Reply steerImpl(const std::string& name, f64 x, f64 y) override
    {
        const auto gimbal = gimbalOf(name);
        if (!gimbal) return {false, "there is no camera on a gimbal called " + name};
        if (!(std::abs(x) <= 1 && std::abs(y) <= 1)) return {false, "the stick goes from -1 to 1"};
        gimbal->setNextJoystick({x, y});
        if (x == 0 && y == 0) steered_.erase(name);
        else steered_[name] = now_;
        return {true, name + " turns"};
    }

private:
    template <typename Settings>
    struct Shown {
        Settings settings;
        ObjectPtr object;
    };
    template <typename Settings>
    using ShownMap = std::map<std::string, Shown<Settings>>;

    template <typename Settings>
    Reply set(ShownMap<Settings>& all, const Settings& settings)
    {
        const std::string& name = settings.name;
        if (!isName(name)) return {false, "a name has letters, digits and _, and starts with a letter"};
        if (const std::string fault = faultOf(settings); !fault.empty()) return {false, fault};
        const auto it = all.find(name);
        const ObjectPtr old = it == all.end() ? nullptr : it->second.object;
        const ObjectPtr object = publish(old, settings);
        if (!old && !bus_->add(object)) return {false, "something else on " + getViewBus() + " is called " + name};
        if (old && object != old) {
            // The new one has the same name, so it has to wait until everybody knows that the old one is gone.
            withdraw(old);
            waiting_.push_back(object);
        }
        all[name] = {settings, object};
        return {true, name + (old ? " has changed" : " is there")};
    }

    void withdraw(const ObjectPtr& object)
    {
        for (auto* list : {&waiting_, &arriving_}) list->erase(std::remove(list->begin(), list->end(), object), list->end());
        bus_->remove(object); // which does nothing if it has not arrived yet
    }

    std::shared_ptr<GimbalView> gimbalOf(const std::string& name) const
    {
        const auto it = cameras_.find(name);
        return it == cameras_.end() ? nullptr : std::dynamic_pointer_cast<GimbalView>(it->second.object);
    }

    static void begin(const Reply& reply)
    {
        if (!reply.accepted) throw std::runtime_error(reply.message);
    }

    void tellCameras()
    {
        CameraList list;
        for (const auto& [_, camera] : cameras_) list.push_back(camera.settings);
        setNextCameras(list);
    }

    void tellSensors()
    {
        SensorList list;
        for (const auto& [_, sensor] : sensors_) list.push_back(sensor.settings);
        setNextSensors(list);
    }

    std::shared_ptr<sen::ObjectSource> bus_;
    ShownMap<Camera> cameras_;
    ShownMap<Sensor> sensors_;
    std::vector<ObjectPtr> arriving_, waiting_; // to be put on the bus with the next update, and with the one after it
    std::map<std::string, sen::TimeStamp> steered_; // gimbals whose stick is out of the centre, and since when
    sen::TimeStamp now_;
};

SEN_EXPORT_CLASS(CameraManagerImpl)

} // namespace fleet
