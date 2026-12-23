#pragma once

#include "flight/airframe.h"

#include <array>
#include <cstdint>
#include <map>
#include <optional>
#include <unordered_map>
#include <vector>

namespace flight {

// The height of one place, for somebody outside to look up.
struct Question {
    std::uint64_t id = 0;
    GeoPoint at; // its altitude is that of whoever asks
};

// What the pilots know about the ground. The heights come from outside, one place at a time, and asking for one costs
// something there. So each is asked for once and shared by everybody, and only where an aircraft may soon come near the ground.
//
// The places are the corners of squares in four sizes. High above the ground the large ones do. The smaller ones are only
// asked for where the larger ones say that the ground is nearer than about the size of a square.
class Terrain {
public:
    static constexpr int kSizes = 4;              // of squares: 0 is 62 m, then 250 m, 1 km and 4 km
    static constexpr int kFine = 0, kDetailed = 1, kRough = 2, kCoarsest = kSizes - 1;

    // The height of the ground here, from the smallest squares that are known, but none larger than `coarsest`. Nothing if
    // nobody knows.
    std::optional<double> height(const GeoPoint& at, int coarsest = kCoarsest) const;
    // The highest corner of the square that this is in.
    std::optional<double> highest(const GeoPoint& at, int coarsest = kCoarsest) const;
    // Whether the smallest squares are known here, which is good enough to tell who hits the ground.
    bool exact(const GeoPoint& at) const;
    // Nothing is known and nobody answers.
    bool unused() const { return known_ == 0 && time_ - lastAsked_ > 1; }

    // Somebody may be here in `seconds`, or is right above it now if that is 0. This decides whether that is worth a question, and for
    // which squares, but never for smaller ones than `finest`.
    void need(const GeoPoint& at, double seconds, int finest = kFine);

    // At most this many of the questions that are open, the most urgent first. Each has to be answered with learn(), or it
    // is asked again. As long as nobody calls this, no questions are collected.
    std::vector<Question> ask(std::size_t most);
    // The answer: the height of the ground in metres, or nothing if it cannot be told now.
    void learn(std::uint64_t id, std::optional<double> height);

    void advance(double seconds) { time_ += seconds; }
    std::size_t known() const { return known_; } // places

private:
    struct Place {
        std::optional<double> height;
        double asked = -1e9, answered = -1e9; // s
        bool waiting = false;
        int misses = 0; // answers without a height since the last one with it
    };
    struct Wish { GeoPoint at; double urgency = 0, time = 0; };
    using Corners = std::array<std::uint64_t, 4>;

    // The corners of the square around a point, and where in it the point is, 0..1 to the north and east.
    static Corners corners(const GeoPoint& at, int size, double& north, double& east);
    static GeoPoint place(std::uint64_t id);
    const Place* find(std::uint64_t id) const;
    bool due(const Place* place, int size) const;

    std::unordered_map<std::uint64_t, Place> places_;
    std::map<std::uint64_t, Wish> wishes_;
    std::size_t known_ = 0;
    double time_ = 0;
    double lastAsked_ = -1e9; // when somebody called ask()
};

// The ground that matters to one aircraft in the next minute or so. Metres above sea level; nothing where it is not known.
struct Relief {
    std::optional<double> ahead; // the highest on the way
    std::optional<double> far;   // so high it has to be now to climb at leisure over what comes after that
    std::optional<double> climb; // so high it has to be over sea level now to get over everything with a steady climb
    std::optional<double> pull;  // the same for a hard pull, over the next seconds
    std::optional<double> left, right; // the highest on a turn to either side. Only looked up when it cannot get over what is ahead.
};

// Looks along the way that the aircraft is on, and tells `terrain` what it needs to know there.
Relief lookAhead(Terrain& terrain, const State& state, const Model& model);

} // namespace flight
