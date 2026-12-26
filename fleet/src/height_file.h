#pragma once

#include <cstdint>
#include <filesystem>
#include <string>
#include <vector>

namespace fleet {

// Map squares in one file: a PMTiles archive, version 3 (https://github.com/protomaps/PMTiles), whose directories are not compressed.
class HeightFile {
public:
    // Throws std::runtime_error if it cannot be read or is not complete.
    explicit HeightFile(const std::filesystem::path& path);

    // The picture of a square as it is in the file, or nothing if it is not there. x counts from the west, y from the north.
    std::string square(std::uint32_t level, std::uint32_t x, std::uint32_t y);

    // What the file says of itself, as JSON.
    std::string about() { return read(about_, aboutLength_); }

private:
    struct Entry {
        std::uint64_t id, offset;
        std::uint32_t length, run; // run: how many squares in a row look like this
    };

    // Opens the file each time, so that Windows lets others replace or delete it.
    std::string read(std::uint64_t offset, std::uint64_t length);
    void addDirectory(std::uint64_t offset, std::uint64_t length, bool root);

    std::filesystem::path path_;
    std::uint64_t size_ = 0, about_ = 0, aboutLength_ = 0, leaves_ = 0, data_ = 0;
    std::vector<Entry> entries_; // by id
};

} // namespace fleet
