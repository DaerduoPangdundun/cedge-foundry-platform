#include "cad_geometry/stream_normalize.hpp"

#include <array>
#include <istream>
#include <ostream>
#include <stdexcept>
#include <vector>

namespace foundry::cad_geometry {

StreamNormalizeResult normalize_libredwg_crcrlf(std::istream& input, std::ostream& output) {
  constexpr std::size_t buffer_size = 1U << 20U;
  // A 1 MiB std::array overflows the default Windows worker-thread stack.
  // Keep the high-throughput buffer on the heap so the same binary is safe
  // under the connector service and under CTest.
  std::vector<char> buffer(buffer_size);
  StreamNormalizeResult result;
  std::uint64_t pending_carriage_returns = 0;

  const auto flush_pending = [&](std::uint64_t count) {
    constexpr std::size_t chunk_size = 4096;
    const std::array<char, chunk_size> carriage_returns = [] {
      std::array<char, chunk_size> values{};
      values.fill('\r');
      return values;
    }();
    while (count > 0) {
      const auto chunk = static_cast<std::streamsize>(
          count > chunk_size ? chunk_size : count);
      output.write(carriage_returns.data(), chunk);
      result.output_bytes += static_cast<std::uint64_t>(chunk);
      count -= static_cast<std::uint64_t>(chunk);
    }
  };

  while (input) {
    input.read(buffer.data(), static_cast<std::streamsize>(buffer.size()));
    const auto bytes_read = input.gcount();
    if (bytes_read <= 0) {
      break;
    }
    result.input_bytes += static_cast<std::uint64_t>(bytes_read);
    for (std::streamsize index = 0; index < bytes_read; ++index) {
      const char value = buffer[static_cast<std::size_t>(index)];
      if (value == '\r') {
        ++pending_carriage_returns;
        continue;
      }
      if (value == '\n' && pending_carriage_returns >= 2) {
        flush_pending(pending_carriage_returns - 1);
        ++result.crcrlf_replacements;
      } else {
        flush_pending(pending_carriage_returns);
      }
      pending_carriage_returns = 0;
      output.put(value);
      ++result.output_bytes;
    }
  }
  flush_pending(pending_carriage_returns);
  if (input.bad()) {
    throw std::runtime_error("failed to read LibreDWG normalization input");
  }
  if (!output) {
    throw std::runtime_error("failed to write LibreDWG normalization output");
  }
  return result;
}

}  // namespace foundry::cad_geometry
