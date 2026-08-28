#pragma once

#include "cad_geometry/segment_topology.hpp"

#include <array>
#include <bit>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <stdexcept>
#include <type_traits>

namespace foundry::cad_geometry::protocol {

inline constexpr std::array<char, 8> request_magic{'C', 'A', 'D', 'S', 'E', 'G', '0', '1'};
inline constexpr std::array<char, 8> response_magic{'C', 'A', 'D', 'R', 'S', 'L', '0', '1'};
inline constexpr std::uint32_t protocol_version = 1;
inline constexpr std::uint32_t max_segments = 5'000'000;

template <typename T>
T read_little_endian(std::istream& stream) {
  static_assert(std::is_integral_v<T> || std::is_floating_point_v<T>);
  std::array<std::byte, sizeof(T)> bytes{};
  stream.read(reinterpret_cast<char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
  if (!stream) {
    throw std::runtime_error("truncated native CAD geometry request");
  }
  if constexpr (std::endian::native == std::endian::big) {
    for (std::size_t left = 0, right = bytes.size() - 1; left < right; ++left, --right) {
      std::swap(bytes[left], bytes[right]);
    }
  }
  T value{};
  std::memcpy(&value, bytes.data(), sizeof(T));
  return value;
}

template <typename T>
void write_little_endian(std::ostream& stream, T value) {
  static_assert(std::is_integral_v<T> || std::is_floating_point_v<T>);
  std::array<std::byte, sizeof(T)> bytes{};
  std::memcpy(bytes.data(), &value, sizeof(T));
  if constexpr (std::endian::native == std::endian::big) {
    for (std::size_t left = 0, right = bytes.size() - 1; left < right; ++left, --right) {
      std::swap(bytes[left], bytes[right]);
    }
  }
  stream.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
}

}  // namespace foundry::cad_geometry::protocol
