#include "flight/terrain.h"

#include <algorithm>
#include <functional>
#include <limits>
#include <utility>

namespace flight {

namespace {

// Squares along one degree of latitude, for each size.
constexpr int kPerDegree[Terrain::kSizes] = {1792, 448, 112, 28};
// The ground has to be nearer than this, m, for smaller squares than these to matter.
constexpr double kEnough[Terrain::kSizes] = {0, 150, 1000, 4000};
// Mountains do not move, but Iris shows them in more detail once a camera comes nearer. So an answer is good for this long, s.
constexpr double kKeep[Terrain::kSizes] = {30, 120, 600, 600};

constexpr double kNoAnswer = 5;     // s until a question counts as lost
constexpr double kAskAgain = 5;     // s after an answer without a height, and twice as long after each further one
constexpr double kLongestWait = 40; // s
constexpr double kWishLasts = 0.6;  // s; the aircraft say more often than this what they need
constexpr double kFineAhead = 4;    // s of flight for which the smallest squares are worth it
constexpr std::size_t kMostPlaces = 300000; // about 30 MB. Then it begins again.

constexpr double kHighest = 8900;   // m. No mountain is higher.

int sizeOf(std::uint64_t id) { return int(id >> 62); }

// Degrees of longitude of a square. The same in a whole band of one degree of latitude, so that the squares fit together.
double width(int band, int size)
{
    return 1.0 / (kPerDegree[size] * std::max(0.01, std::cos((band + 0.5) * kDeg)));
}

void raise(std::optional<double>& highest, const std::optional<double>& height, double less = 0)
{
    if (height && (!highest || *height - less > *highest)) highest = *height - less;
}

} // namespace

Terrain::Corners Terrain::corners(const GeoPoint& at, int size, double& north, double& east)
{
    const int band = int(clamp(std::floor(at.lat), -90, 89));
    const double y = clamp(at.lat - band, 0, 1) * kPerDegree[size];
    const double x = (clamp(at.lon, -180, 180) + 180) / width(band, size);
    const double row = std::min(std::floor(y), double(kPerDegree[size] - 1)), column = std::floor(x);
    north = y - row, east = x - column;
    const auto id = [&](int up, int right) {
        return std::uint64_t(size) << 62 | std::uint64_t(band + 90) << 48 | std::uint64_t(row + up) << 32 | std::uint64_t(column + right);
    };
    return {id(0, 0), id(0, 1), id(1, 0), id(1, 1)};
}

GeoPoint Terrain::place(std::uint64_t id)
{
    const int size = sizeOf(id), band = int(id >> 48 & 0xff) - 90;
    double lon = double(id & 0xffffffff) * width(band, size) - 180;
    if (lon > 180) lon -= 360;
    return {band + double(id >> 32 & 0xffff) / kPerDegree[size], lon, 0};
}

const Terrain::Place* Terrain::find(std::uint64_t id) const
{
    const auto it = places_.find(id);
    return it == places_.end() ? nullptr : &it->second;
}

std::optional<double> Terrain::height(const GeoPoint& at, int coarsest) const
{
    std::optional<double> partly;
    for (int size = 0; known_ > 0 && size <= coarsest; ++size) {
        double north = 0, east = 0, sum = 0, weights = 0;
        int count = 0;
        const Corners ids = corners(at, size, north, east);
        for (int i = 0; i < 4; ++i) {
            const Place* p = find(ids[i]);
            if (!p || !p->height) continue;
            const double weight = (i & 2 ? north : 1 - north) * (i & 1 ? east : 1 - east) + 1e-9;
            sum += weight * *p->height, weights += weight, ++count;
        }
        if (count == 4) return sum / weights;
        // Without all four corners larger squares are better, if there are any.
        if (count > 0 && !partly) partly = sum / weights;
    }
    return partly;
}

std::optional<double> Terrain::highest(const GeoPoint& at, int coarsest) const
{
    std::optional<double> most;
    for (int size = 0; known_ > 0 && size <= coarsest; ++size) {
        double north = 0, east = 0;
        int count = 0;
        for (const std::uint64_t id : corners(at, size, north, east))
            if (const Place* p = find(id); p && p->height) raise(most, p->height), ++count;
        if (count == 4) break;
    }
    return most;
}

bool Terrain::exact(const GeoPoint& at) const
{
    double north = 0, east = 0;
    const Corners ids = corners(at, kFine, north, east);
    return std::all_of(ids.begin(), ids.end(), [&](std::uint64_t id) { const Place* p = find(id); return p && p->height; });
}

bool Terrain::due(const Place* p, int size) const
{
    if (!p) return true;
    if (p->waiting) return time_ - p->asked > kNoAnswer;
    if (p->misses > 0) return time_ - p->asked > std::min(kLongestWait, kAskAgain * (1 << std::min(p->misses - 1, 4)));
    return time_ - p->answered > kKeep[size];
}

void Terrain::need(const GeoPoint& at, double seconds, int finest)
{
    if (time_ - lastAsked_ > 1 || at.alt > kHighest + kEnough[kDetailed]) return;
    for (int size = kCoarsest; size >= finest; --size) {
        if (size == kFine && seconds > kFineAhead) return;
        double north = 0, east = 0;
        const Corners ids = corners(at, size, north, east);
        std::optional<double> most;
        bool answered = true;
        for (const std::uint64_t id : ids) {
            const Place* p = find(id);
            if (p) raise(most, p->height);
            answered = answered && p && (p->height || p->misses > 0);
        }
        // Nobody touches the ground sooner than it takes to get down there.
        const double above = at.alt - most.value_or(0);
        const double urgency = std::max(seconds, above / 100);
        for (const std::uint64_t id : ids) {
            if (!due(find(id), size)) continue;
            Wish& wish = wishes_[id];
            if (wish.time < time_ - kWishLasts || urgency < wish.urgency || wish.time == 0) wish = {{0, 0, at.alt}, urgency, time_};
        }
        if (most) {
            if (above > kEnough[size]) return;
        } else if (seconds > 0 || !answered || size == kDetailed) {
            // Where Iris has nothing for the large squares it has nothing for the small ones either. Only right below it is worth a try.
            return;
        }
    }
}

std::vector<Question> Terrain::ask(std::size_t most)
{
    lastAsked_ = time_;
    std::vector<std::pair<double, std::uint64_t>> open;
    for (auto it = wishes_.begin(); it != wishes_.end();) {
        if (time_ - it->second.time > kWishLasts) {
            it = wishes_.erase(it);
            continue;
        }
        open.emplace_back(it->second.urgency, it->first);
        ++it;
    }
    const std::size_t count = std::min(most, open.size());
    std::partial_sort(open.begin(), open.begin() + std::ptrdiff_t(count), open.end());
    if (count > 0 && places_.size() > kMostPlaces) places_.clear(), known_ = 0;
    std::vector<Question> questions;
    for (std::size_t i = 0; i < count; ++i) {
        const std::uint64_t id = open[i].second;
        Place& p = places_[id];
        p.waiting = true;
        p.asked = time_;
        Question& q = questions.emplace_back();
        q.id = id;
        q.at = place(id);
        const auto wish = wishes_.find(id);
        q.at.alt = wish->second.at.alt;
        wishes_.erase(wish);
    }
    return questions;
}

void Terrain::learn(std::uint64_t id, std::optional<double> height)
{
    const auto it = places_.find(id);
    if (it == places_.end()) return;
    Place& p = it->second;
    p.waiting = false;
    if (!height || !std::isfinite(*height)) {
        ++p.misses; // what was known before stays
        return;
    }
    if (!p.height) ++known_;
    p.height = height;
    p.answered = time_;
    p.misses = 0;
}

Relief lookAhead(Terrain& terrain, const State& s, const Model& model)
{
    Relief relief;
    const double v = std::hypot(s.velocity.x, s.velocity.y);
    terrain.need(s.position, 0);
    if (v < 5) return relief;
    const Vec3 along{s.velocity.x / v, s.velocity.y / v, 0}, right{-along.y, along.x, 0};
    const double steady = kGravity * std::tan(model.bank) / v; // rad/s, in an ordinary turn
    // As it turns now, or straight on while it goes up or down steeply.
    const double most = kGravity * 3 / v;
    const double turning = v > 0.7 * norm(s.velocity) ? clamp(dot(s.acceleration, right) / v, -most, most) : 0;
    // Far enough to turn round in front of a wall.
    const double horizon = clamp(25 + 1.5 / steady, 40, 90);

    const auto sweep = [&](double rate, double seconds, const std::function<void(double, const GeoPoint&)>& look) {
        const double step = std::max(0.25, 110 / v);
        Vec3 offset;
        double angle = 0;
        for (double t = step; t <= seconds && std::abs(angle) < 2 * kPi; t += step) {
            angle += rate * step;
            const double middle = angle - 0.5 * rate * step;
            offset = offset + (along * std::cos(middle) + right * std::sin(middle)) * (v * step);
            offset.z = s.velocity.z > 0 ? s.velocity.z * std::min(t, 10.0) : 0; // a climb may end at any time
            look(t, moved(s.position, offset));
        }
    };
    raise(relief.ahead, terrain.highest(s.position));
    sweep(turning, horizon, [&](double t, const GeoPoint& at) {
        terrain.need(at, t);
        raise(relief.ahead, terrain.highest(at));
        const auto detailed = terrain.highest(at, Terrain::kDetailed);
        raise(relief.climb, detailed, 0.6 * model.climbRate * std::max(0.0, t - 3));
        if (t < 15) raise(relief.pull, detailed, (1.2 * model.climbRate + 0.1 * v) * std::max(0.0, t - 2));
    });
    // Further on only roughly, in time to begin with a long climb.
    for (double t = horizon; t < 5 * horizon && std::abs(turning) * horizon < 0.5; t += 1500 / v) {
        GeoPoint at = moved(s.position, along * (v * t));
        terrain.need(at, t, Terrain::kCoarsest);
        raise(relief.far, terrain.highest(at), 0.5 * model.climbRate * (t - horizon));
    }
    if (relief.climb && s.position.alt < *relief.climb + 250)
        for (const int side : {-1, 1})
            sweep(side * steady, kPi / steady, [&](double t, const GeoPoint& at) {
                terrain.need(at, t, Terrain::kRough);
                raise(side < 0 ? relief.left : relief.right, terrain.highest(at));
            });
    return relief;
}

} // namespace flight
