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
        {".woff2", "font/woff2"},
    };
    const auto it = types.find(file.extension().string());
    return it == types.end() ? "application/octet-stream" : it->second;
}

// Tells the page where to look, and whoever else reads it: the commander, the tools and the tests.
std::string busFile(const std::string& fleetBus, const std::string& commandBus, const std::string& cameraBus, const std::string& heightBus)
{
    return R"({"fleetBus": ")" + fleetBus + R"(", "commandBus": ")" + commandBus + R"(", "cameraBus": ")" + cameraBus + R"(", "heightBus": ")" + heightBus + "\"}\n";
}

sen::VarMap toFile(const std::string& path, const std::string& type, sen::VarList contents)
{
    sen::VarMap file;
    file["path"] = path;
    file["contentType"] = type;
    file["contents"] = std::move(contents);
    return file;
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
            bytes.reserve(entry.file_size()); // each byte takes many here, so do not let it grow in steps
            for (std::istreambuf_iterator<char> it(in), end; it != end; ++it) bytes.emplace_back(static_cast<u8>(*it));
            files.emplace_back(toFile(entry.path().lexically_relative(folder).generic_string(), contentType(entry.path()), std::move(bytes)));
        }
        sen::VarList buses;
        for (const char c : busFile(getFleetBus(), getCommandBus(), getCameraBus(), getHeightBus())) buses.emplace_back(static_cast<u8>(c));
        files.emplace_back(toFile("buses.json", "application/json", std::move(buses)));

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
