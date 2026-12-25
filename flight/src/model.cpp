#include "flight/model.h"

#include "flight/math.h"

#include <input_output/FGXMLElement.h>
#include <input_output/FGXMLFileRead.h>
#include <simgear/misc/sg_path.hxx>

#include <algorithm>
#include <map>
#include <sstream>
#include <stdexcept>

namespace flight {

namespace {

class Reader {
public:
    Reader(JSBSim::Element* element, std::string where) : element_(element), where_(std::move(where)) {}

    void number(const char* key, double& value, double unit = 1) const
    {
        if (element_ && element_->HasAttribute(key)) value = element_->GetAttributeValueAsNumber(key) * unit;
    }
    double required(const char* key, double unit = 1) const
    {
        if (!element_ || !element_->HasAttribute(key)) throw std::runtime_error(where_ + ": missing '" + key + "'");
        return element_->GetAttributeValueAsNumber(key) * unit;
    }

private:
    JSBSim::Element* element_;
    std::string where_;
};

std::string text(JSBSim::Element* e, const char* key, const std::string& where)
{
    const std::string value = e->GetAttributeValue(key);
    if (value.empty()) throw std::runtime_error(where + ": missing '" + key + "'");
    return value;
}

} // namespace

Model loadModel(const std::filesystem::path& file)
{
    JSBSim::FGXMLFileRead reader;
    JSBSim::Element* root = reader.LoadXMLDocument(SGPath(file.string()), false);
    const std::string where = file.filename().string();
    if (!root || root->GetName() != "model") throw std::runtime_error(where + ": not an aircraft model file");

    Model m;
    m.id = file.stem().string();
    m.name = text(root, "name", where);
    m.category = text(root, "category", where);
    m.glider = m.category == "glider";
    m.jsbsim = text(root, "jsbsim", where);
    // An aircraft kept in this repository wins over the one that comes with JSBSim.
    const auto own = std::filesystem::absolute(file).parent_path() / "jsbsim";
    if (std::filesystem::exists(own / m.jsbsim)) m.folder = own.string();

    std::stringstream dis(text(root, "dis", where));
    std::string field;
    for (int& value : m.dis) {
        if (!std::getline(dis, field, '.')) throw std::runtime_error(where + ": 'dis' needs seven numbers");
        value = std::stoi(field);
    }

    const Reader limits(root->FindElement("limits"), where + " <limits>");
    m.maxLoad = limits.required("max-load-g");
    m.minLoad = limits.required("min-load-g");
    m.maxAlpha = limits.required("max-alpha-deg", kDeg);
    m.minSpeed = limits.required("min-speed-kt", kKnot);
    m.maxSpeed = limits.required("max-speed-kt", kKnot);
    m.maxMach = limits.required("max-mach");
    m.ceiling = limits.required("ceiling-ft", kFoot);
    m.rollRate = limits.required("roll-rate-deg-s", kDeg);
    m.rollAccel = limits.required("roll-accel-deg-s2", kDeg);

    const Reader cruise(root->FindElement("cruise"), where + " <cruise>");
    m.cruiseSpeed = cruise.required("speed-kt", kKnot);
    m.cruiseAltitude = cruise.required("altitude-ft", kFoot);
    m.bank = cruise.required("bank-deg", kDeg);
    m.comfortLoad = cruise.required("load-change-g");
    m.climbRate = cruise.required("climb-fpm", kFoot / 60);
    m.sinkRate = cruise.required("descent-fpm", kFoot / 60);
    m.courseGain = cruise.required("course-gain");

    m.engines = m.glider ? 0 : 1;
    if (auto* e = root->FindElement("engine")) {
        const Reader engine(e, where + " <engine>");
        if (e->HasAttribute("count")) m.engines = int(e->GetAttributeValueAsNumber("count"));
        engine.number("dry-throttle", m.dryThrottle);
        m.afterburner = m.dryThrottle < 1;
        engine.number("throttle-range", m.throttleRange);
    }
    if (auto* e = root->FindElement("aerobatics")) {
        m.aerobatic = true;
        m.aerobaticSpeed = Reader(e, where + " <aerobatics>").required("entry-speed-kt", kKnot);
        m.aerobaticLoad = Reader(e, where + " <aerobatics>").required("entry-load-g");
        const std::string stalls = e->GetAttributeValue("past-the-stall");
        const auto can = [&](const char* what) { return stalls.find(what) != std::string::npos; };
        m.spins = can("spin"), m.snaps = can("snap"), m.leaves = can("leaf"), m.slides = can("slide"), m.pivots = can("hammerhead");
        m.bunts = e->GetAttributeValue("avoid") != "bunt";
    }
    m.climbSpeed = m.glideSpeed = m.turnSpeed = m.cruiseSpeed;
    if (auto* e = root->FindElement("performance")) {
        const Reader best(e, where + " <performance>");
        best.number("climb-speed-kt", m.climbSpeed, kKnot);
        best.number("glide-speed-kt", m.glideSpeed, kKnot);
        best.number("glide-ratio", m.glideRatio);
        best.number("turn-speed-kt", m.turnSpeed, kKnot);
        best.number("turn-load-g", m.turnLoad);
    }

    if (auto* e = root->FindElement("gains")) {
        const Reader gains(e, where + " <gains>");
        gains.number("qbar-pa", m.tuneQbar);
        gains.number("lift-slope-g-rad", m.liftSlope);
        gains.number("roll-scaling", m.rollScaling);
        gains.number("pitch-scaling", m.pitchScaling);
        gains.number("roll-p", m.roll.p);
        gains.number("roll-i", m.roll.i);
        gains.number("roll-ff", m.roll.ff);
        gains.number("pitch-p", m.pitch.p);
        gains.number("pitch-i", m.pitch.i);
        gains.number("pitch-ff", m.pitch.ff);
        gains.number("pitch-load", m.pitch.load);
        gains.number("yaw-slip", m.yaw.slip);
        gains.number("yaw-rate", m.yaw.rate);
    }

    if (auto* list = root->FindElement("setup")) {
        for (auto* e = list->FindElement("set"); e; e = list->FindNextElement("set"))
            m.setup.emplace_back(text(e, "property", where), e->GetAttributeValueAsNumber("value"));
    }
    if (auto* list = root->FindElement("links")) {
        for (auto* e = list->FindElement("link"); e; e = list->FindNextElement("link"))
            m.links.emplace_back(text(e, "from", where), text(e, "to", where));
    }
    if (auto* list = root->FindElement("parts")) {
        for (auto* e = list->FindElement("part"); e; e = list->FindNextElement("part")) {
            Part part{text(e, "type", where), text(e, "metric", where), text(e, "property", where)};
            Reader(e, where).number("scale", part.scale);
            Reader(e, where).number("offset", part.offset);
            m.parts.push_back(part);
        }
    }
    return m;
}

std::vector<Model> loadModels(const std::filesystem::path& folder)
{
    std::vector<Model> models;
    for (const auto& entry : std::filesystem::directory_iterator(folder))
        if (entry.path().extension() == ".xml") models.push_back(loadModel(entry.path()));
    if (models.empty()) throw std::runtime_error("no aircraft models in " + folder.string());
    std::sort(models.begin(), models.end(), [](const Model& a, const Model& b) { return a.id < b.id; });
    return models;
}

} // namespace flight
