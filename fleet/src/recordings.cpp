#include "recordings.h"

#include "sen/core/meta/class_type.h"

#include <algorithm>
#include <cmath>
#include <ctime>
#include <filesystem>
#include <stdexcept>

namespace fleet {

namespace {

namespace files = std::filesystem;

// Between the live fleet and a recording nothing flies for a moment. Whoever sees one leave and another of the same name come
// in the same step takes them for one, and loses both.
constexpr double kPause = 0.3;  // s, for other programs
constexpr int kSteps = 5;       // of this program, because after a stall one step can be longer than the pause
constexpr int kAnswers = 2;     // of the web server: one can still be from the step in which it saw them leave
constexpr double kPatience = 5; // s to wait for the web server
constexpr double kWriting = 0.3; // s that a recorder gets for its last lines

std::string timeAsName()
{
    const std::time_t now = std::time(nullptr);
    std::tm local {};
#ifdef _WIN32
    localtime_s(&local, &now);
#else
    localtime_r(&now, &local);
#endif
    char text[32];
    std::strftime(text, sizeof text, "%Y-%m-%d_%H-%M-%S", &local);
    return text;
}

std::string lengthAsText(double seconds)
{
    const int s = static_cast<int>(std::lround(seconds));
    return s < 60 ? std::to_string(s) + " s" : std::to_string(s / 60) + " min " + std::to_string(s % 60) + " s";
}

bool isRecording(const files::path& folder)
{
    std::error_code error;
    return files::is_regular_file(folder / "runtime", error) && files::is_regular_file(folder / "types", error);
}

// People paste paths with quotes around them, or of a file in the folder.
files::path folderFrom(std::string text)
{
    const auto isEdge = [](char c) { return c == ' ' || c == '\t' || c == '"' || c == '\''; };
    while (!text.empty() && isEdge(text.back())) text.pop_back();
    text.erase(text.begin(), std::find_if_not(text.begin(), text.end(), isEdge));
    files::path path = text;
    std::error_code error;
    if (files::is_regular_file(path, error)) path = path.parent_path();
    path = files::absolute(path, error).lexically_normal();
    return path.has_filename() ? path : path.parent_path(); // without a slash at the end
}

} // namespace

Recordings::Recordings(const std::string& name, sen::kernel::KernelApi& api, std::shared_ptr<sen::ObjectSource> bus,
                       const NameList& recordedBuses, std::string folder, const std::string& controlBus,
                       std::function<void(bool)> showFleet)
    : RecordingManagerBase(name),
      api_(api),
      bus_(std::move(bus)),
      recordedBuses_(recordedBuses),
      folder_(std::move(folder)),
      showFleet_(std::move(showFleet)),
      servers_(api.selectAllFrom<sen::Object>(controlBus))
{
    listRecordings();
}

void Recordings::listRecordings()
{
    std::error_code error;
    NameList found;
    for (auto it = files::directory_iterator(folder_, error); !error && it != files::directory_iterator(); it.increment(error))
        if (isRecording(it->path())) found.push_back(folderFrom(it->path().string()).string());
    std::sort(found.rbegin(), found.rend());
    setNextRecordings(found);
}

// Not as a component, because that only makes recordings that the configuration names, and each only once.
void Recordings::loadRecorder()
{
    if (!packages_) packages_ = std::make_unique<sen::kernel::PackageManager>(api_.getTypes());
    packages_->import({"recorder"});
    const sen::Type* type = packages_->lookupType("recorder.RecorderImpl");
    if (!type) throw std::runtime_error("the recorder of sen is not there");
    recorderType_ = type->asClassType();
}

Reply Recordings::recordImpl()
{
    if (recorder_) return {false, "it is recording already"};
    if (playback_) return {false, "a recording is playing"};

    std::error_code error;
    files::create_directories(folder_, error);
    if (error) return {false, "cannot write to " + files::absolute(folder_).string() + ": " + error.message()};
    const std::string time = timeAsName();
    std::string name = time;
    for (int i = 2; names_.count(name) || files::exists(files::path(folder_) / name); ++i) name = time + "_" + std::to_string(i);

    sen::VarList selections;
    for (const std::string& bus : recordedBuses_) selections.emplace_back("SELECT * FROM " + bus);
    sen::VarMap settings;
    settings["name"] = name;
    settings["folder"] = folder_;
    settings["selections"] = std::move(selections);
    settings["keyframePeriod"] = sen::Duration(std::chrono::seconds(5));
    settings["indexKeyframes"] = true;
    settings["indexObjects"] = true;
    settings["autoStart"] = true;
    sen::VarMap arguments;
    arguments["settings"] = std::move(settings);
    try {
        if (!recorderType_) loadRecorder();
        recorder_ = api_.getTypes().makeInstance(recorderType_, "recorder_" + std::to_string(names_.size() + 1), arguments);
    } catch (const std::exception& e) {
        return {false, e.what()};
    }
    names_.insert(name);
    bus_->add(recorder_);
    began_ = now_;
    setNextPath(folderFrom((files::path(folder_) / name).string()).string());
    setNextLength(0);
    setNextSeconds(0);
    setNextState(RecordingState::recording);
    return {true, "recording"};
}

Reply Recordings::playImpl(const std::string& path)
{
    if (recorder_) return {false, "stop recording first"};
    if (playback_) return {false, "a recording is playing already"};
    if (!finished_.empty()) return {false, "the last recording is still being written; try again in a moment"};
    const files::path folder = folderFrom(path);
    if (!isRecording(folder)) return {false, "there is no sen recording in " + folder.string()};
    try {
        playback_ = std::make_unique<Playback>(api_, folder.string());
    } catch (const std::exception& e) {
        return {false, std::string("cannot open this recording: ") + e.what()};
    }
    if (!fleetAway_) showFleet_(false);
    fleetAway_ = true;
    beginHandover();
    setNextPath(folder.string());
    setNextLength(playback_->length());
    setNextSeconds(0);
    setNextState(RecordingState::playing);
    return {true, "playing " + folder.filename().string() + ", " + lengthAsText(playback_->length())};
}

Reply Recordings::stopImpl()
{
    if (recorder_) {
        stopRecording();
        return {true, "the recording is in " + getNextPath()};
    }
    if (playback_) {
        stopPlaying("the recording was stopped");
        return {true, "stopped"};
    }
    return {false, "nothing is being recorded or played"};
}

void Recordings::stopRecording()
{
    // It closes its files when it goes away, one step after it has stopped.
    sen::Object& recorder = *recorder_;
    recorder.invokeUntyped(recorder.getClass()->searchMethodByName("stop"), {});
    finished_.emplace_back(std::move(recorder_), now_.value_or(sen::TimeStamp {}));
    recorder_ = nullptr;
    setNextState(RecordingState::idle);
    news("recorded " + lengthAsText(getNextSeconds()) + " in " + getNextPath());
}

void Recordings::stopPlaying(const std::string& why)
{
    playback_.reset();
    beginHandover();
    setNextState(RecordingState::idle);
    news(why);
}

void Recordings::beginHandover()
{
    changed_ = now_;
    ++handover_;
    steps_ = answers_ = 0;
    asked_ = false;
}

// Whether everybody has seen the ones before leave. To be called in every step until it is so.
bool Recordings::handedOver(double passed)
{
    if (++steps_ <= kSteps) return false;
    if (answers_ < kAnswers && passed < kPatience) {
        for (sen::Object* server : servers_->list.getObjects()) {
            // It does nothing for a number that it does not know, but it answers. Its interface is not among the files of sen.
            const auto* method = server->getClass()->searchMethodByName("unregisterStaticBundle");
            if (!method) continue;
            if (!asked_) {
                server->invokeUntyped(method, {sen::Var(std::uint64_t {0})}, {this, [this, handover = handover_](const auto&) {
                    if (handover != handover_) return;
                    ++answers_;
                    asked_ = false;
                }});
            }
            asked_ = true;
            return false;
        }
    }
    return passed >= kPause;
}

void Recordings::advance(sen::TimeStamp now)
{
    now_ = now;
    const auto passed = [&](const std::optional<sen::TimeStamp>& since) { return since ? (now - *since).toSeconds() : 0.0; };

    if (recorder_) {
        const double seconds = passed(began_);
        if (std::abs(seconds - getSeconds()) >= 0.25) setNextSeconds(seconds);
        const auto state = recorder_->getPropertyUntyped(recorder_->getClass()->searchPropertyByName("state"));
        if (state.getCopyAs<std::string>() == "error") {
            bus_->remove(recorder_);
            recorder_.reset();
            setNextState(RecordingState::idle);
            news("the recording failed; sen says why in its window");
        }
    }
    while (!finished_.empty() && passed(finished_.front().second) >= kWriting) {
        bus_->remove(finished_.front().first);
        finished_.erase(finished_.begin());
        if (finished_.empty() && !recorder_) listRecordings(); // only when all of them can be played
    }
    if (changed_ && handedOver(passed(changed_))) changed_.reset();
    if (playback_ && !changed_) {
        try {
            if (!playback_->advance(now)) stopPlaying("the recording is over");
            else if (std::abs(playback_->seconds() - getSeconds()) >= 0.25) setNextSeconds(playback_->seconds());
        } catch (const std::exception& e) {
            stopPlaying(std::string("the recording is damaged: ") + e.what());
        }
    }
    if (fleetAway_ && !playback_ && !changed_) {
        fleetAway_ = false;
        showFleet_(true);
    }
}

} // namespace fleet
