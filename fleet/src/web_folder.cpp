#include "stl/fleet/fleet.stl.h"

#include "sen/core/meta/class_type.h"
#include "sen/kernel/component_api.h"

#include <filesystem>
#include <fstream>
#include <iterator>
#include <map>
#include <spdlog/logger.h>
#include <stdexcept>

namespace fleet {

namespace {

const char* contentType(const std::filesystem::path& file)
{
    static const std::map<std::string, const char*> types = {
        {".html", "text/html; charset=utf-8"}, {".js", "text/javascript; charset=utf-8"},
        {".css", "text/css; charset=utf-8"},   {".json", "application/json"},
        {".geojson", "application/json"},      {".svg", "image/svg+xml"},
        {".png", "image/png"},                 {".txt", "text/plain; charset=utf-8"},
    };
    const auto it = types.find(file.extension().string());
    return it == types.end() ? "application/octet-stream" : it->second;
}

} // namespace

// The interface of sen's web server is not among the files that sen installs, so it is called by name.
class WebFolderImpl final : public WebFolderBase {
    SEN_NOCOPY_NOMOVE(WebFolderImpl)

public:
    using WebFolderBase::WebFolderBase;
    ~WebFolderImpl() override = default;

    void registered(sen::kernel::RegistrationApi& api) override
    {
        log_ = api.getOrCreateLogger("fleet");
        const std::filesystem::path folder = getFolder();
        if (!std::filesystem::is_regular_file(folder / "index.html"))
            throw std::runtime_error("there is no web page in " + folder.string());
        servers_ = api.selectFrom<sen::Object>(
            getControlBus(), "SELECT * FROM " + getControlBus(), [this](const auto& added) {
                for (auto* object : added) serveOn(*object);
            });
    }

private:
    void serveOn(sen::Object& server)
    {
        const auto* method = server.getClass()->searchMethodByName("registerStaticBundle");
        if (!method) return;

        sen::VarList files;
        const std::filesystem::path folder = getFolder();
        for (const auto& entry : std::filesystem::recursive_directory_iterator(folder)) {
            if (!entry.is_regular_file()) continue;
            std::ifstream in(entry.path(), std::ios::binary);
            sen::VarList bytes;
            for (std::istreambuf_iterator<char> it(in), end; it != end; ++it) bytes.emplace_back(static_cast<u8>(*it));
            sen::VarMap file;
            file["path"] = entry.path().lexically_relative(folder).generic_string();
            file["contentType"] = std::string(contentType(entry.path()));
            file["contents"] = std::move(bytes);
            files.emplace_back(std::move(file));
        }
        sen::VarMap bundle;
        bundle["urlPrefix"] = getPath();
        bundle["indexFileName"] = std::string("index.html");
        bundle["files"] = std::move(files);
        server.invokeUntyped(method, {sen::Var(std::move(bundle))});
        log_->info("the web page is at {}/", getPath());
    }

    std::shared_ptr<spdlog::logger> log_;
    std::shared_ptr<sen::Subscription<sen::Object>> servers_;
};

SEN_EXPORT_CLASS(WebFolderImpl)

} // namespace fleet
