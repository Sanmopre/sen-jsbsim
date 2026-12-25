#include "flight/airframe.h"

#include <FGFDMExec.h>
#include <initialization/FGInitialCondition.h>
#include <input_output/FGLog.h>
#include <input_output/FGPropertyManager.h>
#include <input_output/FGXMLElement.h>
#include <models/FGAccelerations.h>
#include <models/FGAuxiliary.h>
#include <models/FGExternalReactions.h>
#include <models/FGFCS.h>
#include <models/FGInput.h>
#include <models/FGOutput.h>
#include <models/FGPropagate.h>
#include <models/FGPropulsion.h>
#include <models/propulsion/FGEngine.h>
#include <models/propulsion/FGTank.h>
#include <models/propulsion/FGThruster.h>
#include <models/propulsion/FGTurbine.h>
#include <simgear/misc/sg_path.hxx>

#include <set>
#include <stdexcept>

namespace flight {

namespace {

constexpr double kPsf = 47.880258888889; // lb/ft^2 to Pa
constexpr double kPound = 0.45359237;    // lb to kg
constexpr double kEngineStartTime = 3;   // s
constexpr double kPoundForce = 4.4482216152605;

} // namespace

struct Airframe::Impl {
    Model model;
    std::unique_ptr<JSBSim::FGFDMExec> fdm;
    std::uint32_t seed;
    std::set<unsigned> tanksUsed;
    std::vector<SGPropertyNode_ptr> parts;
    std::vector<std::pair<SGPropertyNode_ptr, SGPropertyNode_ptr>> links;
    // A force that comes from outside, once there has been one.
    struct Force {
        SGPropertyNode_ptr size, x, y, z;
        void set(const Vec3& force) const
        {
            const Vec3 way = normalized(force, {1, 0, 0});
            size->setDoubleValue(norm(force) / kPoundForce);
            x->setDoubleValue(way.x), y->setDoubleValue(way.y), z->setDoubleValue(way.z);
        }
    };
    Force rope, wing;
    SGPropertyNode_ptr aileron, elevator, rudder, speedbrake, flaps, gear;

    SGPropertyNode_ptr node(const std::string& name, bool create = false) const
    {
        return fdm->GetPropertyManager()->GetNode(name, create);
    }
    void link() const
    {
        for (const auto& [from, to] : links) to->setDoubleValue(from->getDoubleValue());
    }
    void set(const std::string& name, double value) const { fdm->SetPropertyValue(name, value); }
};

Airframe::Airframe(const Model& model, const std::string& jsbsimRoot, std::uint32_t seed)
    : impl_(std::make_unique<Impl>())
{
    auto logger = std::make_shared<JSBSim::FGLogConsole>();
    logger->SetMinLevel(JSBSim::LogLevel::ERROR);
    JSBSim::SetLogger(logger);

    impl_->model = model;
    impl_->seed = seed;
    impl_->fdm = std::make_unique<JSBSim::FGFDMExec>();
    auto& fdm = *impl_->fdm;
    fdm.SetDebugLevel(0);
    fdm.SetRootDir(SGPath(jsbsimRoot));
    fdm.SetAircraftPath(model.folder.empty() ? SGPath("aircraft") : SGPath(model.folder));
    fdm.SetEnginePath(SGPath("engine"));
    fdm.SetSystemsPath(SGPath("systems"));
    fdm.Setdt(kStep);
    // Some models open network ports or write log files of their own.
    fdm.GetInput()->Disable();
    fdm.GetOutput()->Disable();
    if (!fdm.LoadModel(model.jsbsim)) throw std::runtime_error("JSBSim cannot load " + model.jsbsim);

    for (const Part& part : model.parts) {
        auto node = impl_->node(part.property);
        if (!node) throw std::runtime_error(model.id + ": no JSBSim property " + part.property);
        impl_->parts.push_back(node);
    }
    for (const auto& [from, to] : model.links) impl_->links.emplace_back(impl_->node(from, true), impl_->node(to, true));
    impl_->aileron = impl_->node("fcs/aileron-cmd-norm", true);
    impl_->elevator = impl_->node("fcs/elevator-cmd-norm", true);
    impl_->rudder = impl_->node("fcs/rudder-cmd-norm", true);
    impl_->speedbrake = impl_->node("fcs/speedbrake-cmd-norm", true);
    impl_->flaps = impl_->node("fcs/flap-cmd-norm", true);
    impl_->gear = impl_->node("gear/gear-cmd-norm", true);
}

Airframe::~Airframe() = default;

void Airframe::start(const Start& start, const Weather& weather)
{
    auto& fdm = *impl_->fdm;
    auto ic = fdm.GetIC();
    ic->InitializeIC();
    ic->SetGeodLatitudeDegIC(start.position.lat);
    ic->SetLongitudeDegIC(start.position.lon);
    ic->SetAltitudeASLFtIC(start.position.alt / kFoot);
    ic->SetPsiDegIC(start.heading / kDeg);
    ic->SetVcalibratedKtsIC(start.calibrated / kKnot);
    ic->SetFlightPathAngleDegIC(0);

    impl_->gear->setDoubleValue(0);
    for (const auto& [name, value] : impl_->model.setup) impl_->set(name, value);
    impl_->set("atmosphere/randomseed", impl_->seed);
    setWeather(weather);
    if (!fdm.RunIC()) throw std::runtime_error("JSBSim cannot start " + impl_->model.jsbsim);
    startEngines();
    // The wheels are up from the first moment, not on their way up.
    if (auto pos = impl_->node("gear/gear-pos-norm")) pos->setDoubleValue(0);
    for (const auto& [name, value] : impl_->model.setup) impl_->set(name, value);
    read();
}

void Airframe::startEngines()
{
    using namespace JSBSim;
    auto& fdm = *impl_->fdm;
    const auto propulsion = fdm.GetPropulsion();
    for (unsigned i = 0; i < propulsion->GetNumEngines(); ++i) fdm.GetFCS()->SetThrottleCmd(int(i), 0.7);
    impl_->link();
    fdm.GetFCS()->Run(false);
    propulsion->InitRunning(-1);
}

void Airframe::keepEnginesTurning()
{
    // Some models only open their throttle once the engine runs, and the engine only runs with an open throttle.
    const auto propulsion = impl_->fdm->GetPropulsion();
    for (unsigned i = 0; i < propulsion->GetNumEngines(); ++i)
        if (!propulsion->GetEngine(i)->GetRunning()) propulsion->GetEngine(i)->InitRunning();
}

void Airframe::setWeather(const Weather& w)
{
    impl_->set("atmosphere/wind-north-fps", w.wind.x / kFoot);
    impl_->set("atmosphere/wind-east-fps", w.wind.y / kFoot);
    impl_->set("atmosphere/wind-down-fps", w.wind.z / kFoot);
    impl_->set("atmosphere/turb-type", w.turbulence > 0 ? 3 : 0); // 3: MIL-F-8785C
    impl_->set("atmosphere/turbulence/milspec/severity", w.turbulence);
    // Wind near the ground that goes with each severity; it drives the turbulence below 300 m.
    impl_->set("atmosphere/turbulence/milspec/windspeed_at_20ft_AGL-fps", 8 * w.turbulence);
}

Vec3 Airframe::hook() const
{
    const double behind = impl_->model.glider ? -2.0 : impl_->fdm->GetPropertyValue("metrics/lh-ft") * kFoot;
    return state_.forward * -behind;
}

// Everything that pulls at the aircraft from outside has to be told to JSBSim at once.
void Airframe::bindForces()
{
    using namespace JSBSim;
    auto& i = *impl_;
    if (i.rope.size) return;
    const auto number = [](Element* to, const char* name, double value) {
        auto* e = new Element(name);
        e->AddData(std::to_string(value));
        to->AddChildElement(e);
    };
    Element_ptr all = new Element("external_reactions");
    // `behind` and `right` of the middle, m
    const auto add = [&](const char* name, const char* frame, double behind, double right) {
        auto* one = new Element("force");
        one->AddAttribute("name", name);
        one->AddAttribute("frame", frame);
        auto* location = new Element("location");
        location->AddAttribute("unit", "IN");
        number(location, "x", i.fdm->GetPropertyValue("inertia/cg-x-in") + behind / kFoot * 12);
        number(location, "y", right / kFoot * 12);
        number(location, "z", i.fdm->GetPropertyValue("inertia/cg-z-in"));
        auto* direction = new Element("direction");
        number(direction, "x", 1), number(direction, "y", 0), number(direction, "z", 0);
        one->AddChildElement(location);
        one->AddChildElement(direction);
        all->AddChildElement(one);
    };
    add("rope", "LOCAL", i.model.glider ? -2.0 : i.fdm->GetPropertyValue("metrics/lh-ft") * kFoot, 0);
    add("wing", "BODY", 0, 0.42 * i.fdm->GetPropertyValue("metrics/bw-ft") * kFoot);
    // A model that has such forces of its own gets the names of their sums a second time, which is harmless but not said quietly.
    const auto logger = std::make_shared<FGLogConsole>();
    logger->SetMinLevel(LogLevel::FATAL);
    const auto before = GetLogger();
    SetLogger(logger);
    const bool bound = i.fdm->GetExternalReactions()->Load(all);
    SetLogger(before);
    if (!bound) throw std::runtime_error(i.model.id + ": nothing can pull at it");
    for (auto [force, name] : {std::pair{&i.rope, "rope"}, std::pair{&i.wing, "wing"}}) {
        const std::string path = std::string("external_reactions/") + name + "/";
        force->size = i.node(path + "magnitude", true);
        force->x = i.node(path + "x", true), force->y = i.node(path + "y", true), force->z = i.node(path + "z", true);
    }
}

void Airframe::pull(const Vec3& force)
{
    bindForces();
    impl_->rope.set(force);
}

void Airframe::tear(const Vec3& force)
{
    if (!impl_->wing.size && norm(force) == 0) return;
    bindForces();
    impl_->wing.set(force);
}

void Airframe::letRun(int number, bool on)
{
    auto& fdm = *impl_->fdm;
    const auto engine = fdm.GetPropulsion()->GetEngine(unsigned(number));
    fdm.GetFCS()->SetFeatherCmd(number, !on);
    if (!on) engine->SetStarved(true);
    else if (!engine->GetRunning() && state_.fuel > 0) {
        engine->SetStarved(false);
        engine->InitRunning();
    }
}

void Airframe::addFuel(double kilograms)
{
    const auto propulsion = impl_->fdm->GetPropulsion();
    double room = 0; // what the tanks have, or what still goes in
    const auto share = [&](unsigned i) {
        const auto tank = propulsion->GetTank(i);
        return kilograms < 0 ? tank->GetContents() : std::max(0.0, tank->GetCapacity() - tank->GetContents());
    };
    for (const unsigned i : impl_->tanksUsed) room += share(i);
    if (room <= 0) return;
    const double part = clamp(kilograms / kPound / room, -1, 1);
    for (const unsigned i : impl_->tanksUsed) propulsion->GetTank(i)->SetContents(propulsion->GetTank(i)->GetContents() + part * share(i));
}

double Airframe::mass() const { return impl_->fdm->GetPropertyValue("inertia/mass-slugs") * 14.59390294; }

void Airframe::step(const Controls& c)
{
    auto& fdm = *impl_->fdm;
    impl_->aileron->setDoubleValue(c.aileron);
    impl_->elevator->setDoubleValue(-c.elevator); // JSBSim: negative is stick back
    impl_->rudder->setDoubleValue(-c.rudder);     // JSBSim: positive is nose left
    impl_->speedbrake->setDoubleValue(c.speedbrake);
    impl_->flaps->setDoubleValue(c.flaps);
    impl_->gear->setDoubleValue(c.gearDown ? 1 : 0);
    for (unsigned i = 0; i < fdm.GetPropulsion()->GetNumEngines(); ++i)
        fdm.GetFCS()->SetThrottleCmd(int(i), c.throttle * impl_->model.throttleRange);
    impl_->link();
    if (state_.time < kEngineStartTime) keepEnginesTurning();
    // Nobody lands, so the wheels never carry anything. Below the ground, where one can be before the ground is known, they would
    // throw the aircraft into the sky.
    fdm.GetPropagate()->SetTerrainElevation(std::min(ground_, state_.position.alt - 3) / kFoot);
    fdm.Run();
    read();
}

void Airframe::read()
{
    using namespace JSBSim;
    auto& fdm = *impl_->fdm;
    const auto propagate = fdm.GetPropagate();
    const auto aux = fdm.GetAuxiliary();
    const auto accel = fdm.GetAccelerations();
    const auto vec = [](const FGColumnVector3& v, double unit) { return Vec3{v(1) * unit, v(2) * unit, v(3) * unit}; };

    State& s = state_;
    s.time = fdm.GetSimTime();
    s.position = {propagate->GetGeodLatitudeDeg(), propagate->GetLongitudeDeg(), propagate->GetAltitudeASL() * kFoot};
    s.heightAboveGround = s.position.alt - ground_;
    s.velocity = vec(propagate->GetVel(), kFoot);
    s.roll = propagate->GetEuler(1);
    s.pitch = propagate->GetEuler(2);
    s.heading = propagate->GetEuler(3);
    s.rates = vec(propagate->GetPQR(), 1);

    const FGMatrix33& toLocal = propagate->GetTb2l();
    s.forward = {toLocal(1, 1), toLocal(2, 1), toLocal(3, 1)};
    s.right = {toLocal(1, 2), toLocal(2, 2), toLocal(3, 2)};
    s.down = {toLocal(1, 3), toLocal(2, 3), toLocal(3, 3)};

    s.airVelocity = vec(toLocal * aux->GetAeroUVW(), kFoot);
    s.airspeed = std::max(1.0, aux->GetVt() * kFoot);
    s.calibrated = std::max(1.0, aux->GetVcalibratedKTS() * kKnot);
    s.mach = aux->GetMach();
    s.qbar = std::max(10.0, aux->Getqbar() * kPsf);
    s.alpha = aux->Getalpha();
    s.beta = aux->Getbeta();

    const Vec3 body = vec(accel->GetBodyAccel(), kFoot);
    const Vec3 specific = s.forward * body.x + s.right * body.y + s.down * body.z;
    s.acceleration = specific + Vec3{0, 0, kGravity};
    const Vec3 path = normalized(s.airVelocity, s.forward);
    const Vec3 up = normalized(across(-s.down, path), {0, 0, -1});
    s.load = dot(specific, up) / kGravity;
    s.thrustAccel = dot(specific, path);

    const auto propulsion = fdm.GetPropulsion();
    s.fuel = 0;
    s.fuelCapacity = 0;
    for (unsigned i = 0; i < propulsion->GetNumTanks(); ++i) {
        s.fuel += propulsion->GetTank(i)->GetContents() * kPound;
        if (propulsion->GetTank(i)->GetContents() > 0 || impl_->tanksUsed.count(i)) {
            impl_->tanksUsed.insert(i); // the drop tanks stay at home, so they do not count
            s.fuelCapacity += propulsion->GetTank(i)->GetCapacity() * kPound;
        }
    }
    s.engines.resize(propulsion->GetNumEngines());
    for (unsigned i = 0; i < s.engines.size(); ++i) {
        EngineState& out = s.engines[i];
        const auto engine = propulsion->GetEngine(i);
        out.running = engine->GetRunning();
        out.thrust = engine->GetThruster()->GetThrust() * kPoundForce;
        out.throttle = fdm.GetFCS()->GetThrottleCmd(int(i)) / impl_->model.throttleRange;
        out.propeller = engine->GetThruster()->GetType() == FGThruster::ttPropeller;
        if (out.propeller) {
            out.rpm = engine->GetThruster()->GetRPM();
        } else if (engine->GetType() == FGEngine::etTurbine) {
            const auto turbine = std::static_pointer_cast<FGTurbine>(engine);
            out.rpm = turbine->GetN1();
            out.afterburner = turbine->GetAugmentation();
        }
    }
}

double Airframe::property(const std::string& name) const { return impl_->fdm->GetPropertyValue(name); }

std::vector<double> Airframe::parts() const
{
    std::vector<double> values;
    values.reserve(impl_->parts.size());
    for (std::size_t i = 0; i < impl_->parts.size(); ++i)
        values.push_back(impl_->parts[i]->getDoubleValue() * impl_->model.parts[i].scale + impl_->model.parts[i].offset);
    return values;
}

} // namespace flight
