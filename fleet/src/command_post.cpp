#include "stl/fleet/fleet.stl.h"

#include "sen/kernel/component_api.h"

#include <optional>

namespace fleet {

namespace {

constexpr std::size_t kLongestConversation = 200;
constexpr std::size_t kLongestOrder = 4000;
constexpr std::size_t kLongestName = 100;
constexpr double kPatience = 15; // s without a report before the commander counts as gone

} // namespace

class CommandPostImpl final : public CommandPostBase {
    SEN_NOCOPY_NOMOVE(CommandPostImpl)

public:
    using CommandPostBase::CommandPostBase;
    ~CommandPostImpl() override = default;

    void update(sen::kernel::RunApi& api) override
    {
        now_ = api.getTime();
        if (reported_ && !lastReport_) lastReport_ = now_;
        if (lastReport_ && (now_ - *lastReport_).toSeconds() > kPatience) {
            reported_ = false;
            lastReport_.reset();
            setNextOnline(false);
        }
    }

protected:
    u32 giveOrderImpl(const std::string& text) override
    {
        const u32 order = ++orders_;
        add({order, "you", text.substr(0, kLongestOrder), false});
        if (reported_)
            ordered(order, text.substr(0, kLongestOrder));
        else
            add({order, "commander", "Say again? Without the commander I only know short orders, such as: viper1, turn left heading 270. Start the commander for more, see the README.", true});
        return order;
    }

    u32 noteOrderImpl(const std::string& text) override
    {
        const u32 order = ++orders_;
        add({order, "you", text.substr(0, kLongestOrder), false});
        return order;
    }

    void radioImpl(u32 order, const std::string& from, const std::string& text, bool finished) override
    {
        add({order, from.substr(0, kLongestName), text.substr(0, kLongestOrder), finished});
    }

    void answerImpl(u32 order, const std::string& text, bool finished) override
    {
        add({order, "commander", text, finished});
    }

    void reportImpl(const std::string& commander) override
    {
        reported_ = true;
        lastReport_.reset(); // the time is filled in by update()
        setNextOnline(true);
        setNextCommander(commander);
    }

    void askPageImpl(u32 order, const std::string& request) override { pageAsked(order, request.substr(0, kLongestOrder)); }

    void answerPageImpl(u32 order, const std::string& text) override { pageAnswered(order, text.substr(0, kLongestOrder)); }

private:
    void add(Message message)
    {
        if (conversation_.size() >= kLongestConversation) conversation_.erase(conversation_.begin());
        conversation_.push_back(std::move(message));
        setNextConversation(conversation_);
    }

    Conversation conversation_;
    sen::TimeStamp now_;
    std::optional<sen::TimeStamp> lastReport_;
    bool reported_ = false;
    u32 orders_ = 0;
};

SEN_EXPORT_CLASS(CommandPostImpl)

} // namespace fleet
