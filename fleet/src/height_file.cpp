#include "height_file.h"

#include <algorithm>
#include <fstream>
#include <limits>
#include <stdexcept>

namespace fleet {

namespace {

constexpr std::uint64_t kHeader = 127;
constexpr std::uint64_t kLargestDirectory = 64u << 20, kLargestSquare = 16u << 20;
constexpr std::uint32_t kDeepest = 24;

[[noreturn]] void broken() { throw std::runtime_error("it is damaged"); }

std::uint64_t number(const std::string& bytes, std::size_t at)
{
    std::uint64_t value = 0;
    for (int i = 7; i >= 0; --i) value = value << 8 | static_cast<unsigned char>(bytes[at + static_cast<std::size_t>(i)]);
    return value;
}

// The numbers of a directory, seven bits in each byte.
class Numbers {
public:
    explicit Numbers(const std::string& bytes) : bytes_(bytes) {}

    std::uint64_t next()
    {
        std::uint64_t value = 0;
        for (unsigned shift = 0; shift < 64; shift += 7) {
            if (at_ >= bytes_.size()) broken();
            const auto byte = static_cast<unsigned char>(bytes_[at_++]);
            value |= static_cast<std::uint64_t>(byte & 0x7f) << shift;
            if (!(byte & 0x80)) return value;
        }
        broken();
    }

    std::uint32_t nextSmall()
    {
        const auto value = next();
        if (value > std::numeric_limits<std::uint32_t>::max()) broken();
        return static_cast<std::uint32_t>(value);
    }

private:
    const std::string& bytes_;
    std::size_t at_ = 0;
};

// The place of a square in the file: level by level, and in each along a Hilbert curve.
std::uint64_t idOf(std::uint32_t level, std::uint32_t x, std::uint32_t y)
{
    std::uint64_t id = ((std::uint64_t{1} << (2 * level)) - 1) / 3;
    for (std::uint32_t s = level ? 1u << (level - 1) : 0; s > 0; s /= 2) {
        const std::uint32_t right = (x & s) ? 1 : 0, down = (y & s) ? 1 : 0;
        id += std::uint64_t{s} * s * ((3 * right) ^ down);
        x &= s - 1;
        y &= s - 1;
        if (!down) {
            if (right) {
                x = s - 1 - x;
                y = s - 1 - y;
            }
            std::swap(x, y);
        }
    }
    return id;
}

} // namespace

HeightFile::HeightFile(const std::filesystem::path& path) : path_(path), size_(std::filesystem::file_size(path))
{
    if (size_ < kHeader) throw std::runtime_error("it is not a PMTiles file");
    const auto header = read(0, kHeader);
    if (header.compare(0, 7, "PMTiles") != 0 || header[7] != 3) throw std::runtime_error("it is not a PMTiles file of version 3");
    if (header[97] != 1) throw std::runtime_error("its directories are compressed, which the fleet cannot read");
    about_ = number(header, 24);
    aboutLength_ = number(header, 32);
    leaves_ = number(header, 40);
    data_ = number(header, 56);
    const auto length = number(header, 64);
    if (data_ > size_ || length > size_ - data_) throw std::runtime_error("it is not complete");
    addDirectory(number(header, 8), number(header, 16), true);
    for (std::size_t i = 1; i < entries_.size(); ++i)
        if (entries_[i].id <= entries_[i - 1].id) broken();
}

std::string HeightFile::square(std::uint32_t level, std::uint32_t x, std::uint32_t y)
{
    if (level > kDeepest || (x >> level) || (y >> level)) return {};
    const auto id = idOf(level, x, y);
    auto it = std::upper_bound(entries_.begin(), entries_.end(), id, [](std::uint64_t i, const Entry& entry) { return i < entry.id; });
    if (it == entries_.begin() || id - (--it)->id >= it->run) return {};
    return read(data_ + it->offset, it->length);
}

std::string HeightFile::read(std::uint64_t offset, std::uint64_t length)
{
    if (offset > size_ || length > size_ - offset || length > kLargestDirectory) broken();
    std::string bytes(static_cast<std::size_t>(length), '\0');
    std::ifstream in(path_, std::ios::binary);
    in.seekg(static_cast<std::streamoff>(offset));
    if (!in.read(bytes.data(), static_cast<std::streamsize>(length))) throw std::runtime_error("it cannot be read");
    return bytes;
}

void HeightFile::addDirectory(std::uint64_t offset, std::uint64_t length, bool root)
{
    const auto bytes = read(offset, length);
    Numbers numbers(bytes);
    const auto count = numbers.next();
    if (count > bytes.size()) broken(); // each takes several bytes
    std::vector<Entry> entries(static_cast<std::size_t>(count));
    std::uint64_t id = 0;
    for (auto& entry : entries) entry.id = id += numbers.next();
    for (auto& entry : entries) entry.run = numbers.nextSmall();
    for (auto& entry : entries) entry.length = numbers.nextSmall();
    for (std::size_t i = 0; i < entries.size(); ++i) {
        const auto value = numbers.next();
        if (!value && !i) broken();
        entries[i].offset = value ? value - 1 : entries[i - 1].offset + entries[i - 1].length;
    }
    for (const auto& entry : entries) {
        if (entry.run) {
            if (entry.length > kLargestSquare || entry.offset > size_) broken();
            entries_.push_back(entry);
        } else if (root) {
            if (entry.offset > size_) broken();
            addDirectory(leaves_ + entry.offset, entry.length, false);
        } else {
            broken();
        }
    }
}

} // namespace fleet
