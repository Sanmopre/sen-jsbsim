// Made-up ground for the tests, and somebody who answers the pilots about it.
#pragma once

#include "flight/fleet.h"

#include <cmath>
#include <functional>
#include <utility>
#include <vector>

namespace flight {

// Hills up to 970 m high with valleys between them.
inline double hills(const GeoPoint& p)
{
    const double north = p.lat * 111200, east = p.lon * 76000;
    return 500 + 350 * std::sin(north / 2300) * std::cos(east / 1900) + 120 * std::sin(north / 610 + east / 700);
}

// Answers the pilots as Iris does over the network: a moment later, and so many a second at most.
struct Surveyor {
    explicit Surveyor(std::function<double(const GeoPoint&)> theGround) : ground(std::move(theGround)) {}

    std::function<double(const GeoPoint&)> ground;
    std::function<bool(const GeoPoint&)> knows = [](const GeoPoint&) { return true; };
    double perSecond = 20, delay = 0.1;
    int asked = 0;

    // To be called before the fleet advances by `seconds`.
    void step(Fleet& fleet, double seconds)
    {
        time_ += seconds;
        while (!open_.empty() && open_.front().first <= time_) {
            const Question q = open_.front().second;
            fleet.terrain().learn(q.id, knows(q.at) ? std::optional<double>(ground(q.at)) : std::nullopt);
            open_.erase(open_.begin());
        }
        budget_ = std::min(budget_ + perSecond * seconds, 1 + perSecond * seconds);
        const auto questions = fleet.terrain().ask(std::size_t(budget_));
        budget_ -= double(questions.size()), asked += int(questions.size());
        for (const Question& q : questions) open_.emplace_back(time_ + delay, q);
    }

private:
    double time_ = 0, budget_ = 0;
    std::vector<std::pair<double, Question>> open_;
};

} // namespace flight
