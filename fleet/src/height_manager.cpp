#include "height_file.h"

#include "stl/fleet/fleet.stl.h"

#include "sen/kernel/component_api.h"

#include <algorithm>
#include <map>
#include <memory>
#include <optional>
#include <spdlog/logger.h>
#include <utility>

namespace fleet {

namespace {

constexpr double kLookAgain = 3; // s

// The answers of sen are JSON, which has no bytes.
std::string base64(const std::string& bytes)
{
    static constexpr char kLetters[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string text;
    text.reserve((bytes.size() + 2) / 3 * 4);
    for (std::size_t i = 0; i < bytes.size(); i += 3) {
        const auto byte = [&](std::size_t k) { return k < bytes.size() ? static_cast<unsigned char>(bytes[k]) : 0u; };
        const unsigned three = byte(i) << 16 | byte(i + 1) << 8 | byte(i + 2);
        for (std::size_t k = 0; k < 4; ++k) text += i + k > bytes.size() ? '=' : kLetters[three >> (18 - 6 * k) & 63];
    }
    return text;
}

} // namespace

class HeightManagerImpl final : public HeightManagerBase {
    SEN_NOCOPY_NOMOVE(HeightManagerImpl)

public:
    using HeightManagerBase::HeightManagerBase;
    ~HeightManagerImpl() override = default;

    void registered(sen::kernel::RegistrationApi& api) override
    {
        log_ = api.getOrCreateLogger("fleet");
        look();
    }

    void update(sen::kernel::RunApi& api) override
    {
        const auto now = api.getTime();
        if (looked_ && (now - *looked_).toSeconds() < kLookAgain) return;
        looked_ = now;
        look();
    }

protected:
    std::string squareImpl(u32 level, u32 x, u32 y) override
    {
        for (auto& [name, file] : files_) {
            if (!file.squares) continue;
            try {
                if (const auto picture = file.squares->square(level, x, y); !picture.empty()) return base64(picture);
            } catch (const std::exception& error) {
                complain(name, file, error.what());
            }
        }
        return {};
    }

    std::string aboutImpl(const std::string& name) override
    {
        const auto it = files_.find(name);
        if (it == files_.end() || !it->second.squares) return {};
        try {
            return it->second.squares->about();
        } catch (const std::exception& error) {
            complain(name, it->second, error.what());
            return {};
        }
    }

private:
    struct File {
        std::uintmax_t size = 0;
        std::unique_ptr<HeightFile> squares; // none if it cannot be used
        std::string problem;
    };

    // Files can come and go while the fleet flies. One that cannot be used is tried again, as it may still be on its way.
    void look()
    {
        std::map<std::string, std::filesystem::path> there;
        std::error_code error;
        for (std::filesystem::directory_iterator it(getFolder(), error), end; !error && it != end; it.increment(error))
            if (it->path().extension() == ".pmtiles") there.emplace(it->path().filename().u8string(), it->path());

        for (auto it = files_.begin(); it != files_.end();) it = there.count(it->first) ? std::next(it) : files_.erase(it);
        for (const auto& [name, path] : there) {
            const auto size = std::filesystem::file_size(path, error);
            auto& file = files_[name];
            if (error || (file.squares && file.size == size)) continue;
            file.squares.reset();
            file.size = size;
            try {
                file.squares = std::make_unique<HeightFile>(path);
                file.problem.clear();
                log_->info("heights from {}", name);
            } catch (const std::exception& problem) {
                complain(name, file, problem.what());
            }
        }
        NameList names;
        for (const auto& [name, file] : files_)
            if (file.squares) names.push_back(name);
        if (names != names_) setNextFiles(names_ = names);
    }

    // Once for each reason.
    void complain(const std::string& name, File& file, const std::string& problem)
    {
        if (file.problem != problem) log_->warn("{} cannot be used: {}", name, problem);
        file.problem = problem;
    }

    std::shared_ptr<spdlog::logger> log_;
    std::optional<sen::TimeStamp> looked_;
    std::map<std::string, File> files_;
    NameList names_;
};

SEN_EXPORT_CLASS(HeightManagerImpl)

} // namespace fleet
