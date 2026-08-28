// cad_json_sanitize.exe — streaming sanitizer/minifier for GNU LibreDWG JSON output.
//
// LibreDWG's `-O JSON` emits non-standard bare NaN/Infinity tokens that strict
// JSON parsers reject. The platform's reference behavior (Python,
// normalize_libredwg_json) replaces them with `null` using:
//
//     "(?:\\.|[^"\\])*" | (?:-?nan|[+-]?inf)(?=[,\]\}\s])     (IGNORECASE)
//
// This tool reproduces those exact semantics in a single streaming pass over
// arbitrarily large inputs (the largest observed corpus drawing produces a
// ~505 MB JSON payload), while also minifying insignificant whitespace outside
// strings — the shape the bridge previously produced via a json.loads ->
// json.dumps(compact) round trip.
//
// Semantics contract:
//   * Inside a JSON string (with backslash escapes) bytes pass through
//     untouched, including nan/inf spellings.
//   * Outside strings, the tokens nan / -nan / inf / +inf / -inf
//     (ASCII case-insensitive) become `null` when immediately followed by
//     ',', ']', '}', whitespace, or end-of-input. Longer spellings such as
//     "infinity" do NOT match, mirroring the reference lookahead.
//   * Whitespace outside strings is dropped; every other byte is copied.

#include <cstdio>
#include <cstdlib>
#include <deque>
#include <string>
#include <vector>

namespace {

constexpr size_t kIoBufferSize = 1 << 20;

bool isLookaheadByte(unsigned char c) {
    return c == ',' || c == ']' || c == '}' || c == ' '
        || c == '\t' || c == '\n' || c == '\r';
}

unsigned char lowerAscii(unsigned char c) {
    return (c >= 'A' && c <= 'Z') ? static_cast<unsigned char>(c - 'A' + 'a') : c;
}

// Candidate prefixes that may still grow into a full bare token.
bool isViableTokenPrefix(const std::vector<unsigned char>& candidate) {
    static const char* kTokens[] = { "nan", "-nan", "inf", "+inf", "-inf" };
    for (const char* token : kTokens) {
        size_t length = 0;
        while (token[length] != '\0') ++length;
        if (candidate.size() >= length) {
            bool fullMatch = true;
            for (size_t index = 0; index < length; ++index) {
                if (lowerAscii(candidate[index]) != static_cast<unsigned char>(token[index])) {
                    fullMatch = false;
                    break;
                }
            }
            if (fullMatch) continue;  // handled by completion logic, still viable
        } else {
            bool prefixMatch = true;
            for (size_t index = 0; index < candidate.size(); ++index) {
                if (lowerAscii(candidate[index]) != static_cast<unsigned char>(token[index])) {
                    prefixMatch = false;
                    break;
                }
            }
            if (prefixMatch) return true;
        }
    }
    // Full-length token matches are still viable until the lookahead decides.
    return false;
}

// Returns the matched token length when `candidate` is a complete token whose
// lookahead byte (already appended) satisfies the reference pattern, or when
// end-of-input follows a complete token. Returns 0 while more bytes are
// required, and SIZE_MAX when the candidate is definitively not a token.
size_t completedTokenLength(const std::vector<unsigned char>& candidate, bool atEof) {
    static const char* kTokens[] = { "nan", "-nan", "inf", "+inf", "-inf" };
    for (const char* token : kTokens) {
        size_t length = 0;
        while (token[length] != '\0') ++length;
        if (candidate.size() < length) continue;
        bool fullMatch = true;
        for (size_t index = 0; index < length; ++index) {
            if (lowerAscii(candidate[index]) != static_cast<unsigned char>(token[index])) {
                fullMatch = false;
                break;
            }
        }
        if (!fullMatch) continue;
        if (candidate.size() == length) {
            if (atEof) return length;      // EOF acts as a clean boundary
            return 0;                      // need one more byte to decide
        }
        if (isLookaheadByte(candidate[length])) return length;
        return SIZE_MAX;
    }
    return SIZE_MAX;
}

class OutputBuffer {
public:
    explicit OutputBuffer(std::FILE* stream) : stream_(stream), buffer_(kIoBufferSize) {}

    void push(unsigned char byte) {
        buffer_[used_++] = byte;
        if (used_ == buffer_.size()) flush();
    }

    void append(const unsigned char* bytes, size_t length) {
        for (size_t index = 0; index < length; ++index) push(bytes[index]);
    }

    void appendLiteral(const char* literal, size_t length) {
        for (size_t index = 0; index < length; ++index) push(static_cast<unsigned char>(literal[index]));
    }

    void flush() {
        if (used_ && std::fwrite(buffer_.data(), 1, used_, stream_) != used_) {
            std::fputs("cad_json_sanitize: write failed\n", stderr);
            std::exit(2);
        }
        used_ = 0;
    }

private:
    std::FILE* stream_;
    std::vector<unsigned char> buffer_;
    size_t used_ = 0;
};

int run(std::FILE* input, std::FILE* output) {
    std::vector<unsigned char> inBuffer(kIoBufferSize);
    OutputBuffer out(output);
    bool inString = false;
    bool escaped = false;
    std::vector<unsigned char> candidate;
    std::deque<unsigned char> replay;

    auto nextByte = [&](unsigned char& value) -> bool {
        if (!replay.empty()) {
            value = replay.front();
            replay.pop_front();
            return true;
        }
        size_t read = std::fread(inBuffer.data(), 1, inBuffer.size(), input);
        if (read == 0) return false;
        value = inBuffer[0];
        for (size_t index = 1; index < read; ++index) replay.push_back(inBuffer[index]);
        return true;
    };

    unsigned char byte = 0;
    while (nextByte(byte)) {
        if (inString) {
            out.push(byte);
            if (escaped) escaped = false;
            else if (byte == '\\') escaped = true;
            else if (byte == '"') inString = false;
            continue;
        }
        if (!candidate.empty()) {
            candidate.push_back(byte);
            size_t decision = completedTokenLength(candidate, false);
            if (decision == 0 && !std::feof(input)) continue;         // need more bytes
            if (decision == 0 && std::feof(input)) decision = completedTokenLength(candidate, true);
            if (decision > 0 && decision != SIZE_MAX) {
                out.appendLiteral("null", 4);
                candidate.clear();
                continue;
            }
            // Not a bare token: replay every buffered byte except the first,
            // which flows out verbatim; later bytes may start strings/tokens.
            out.push(candidate[0]);
            for (size_t index = 1; index < candidate.size(); ++index) replay.push_front(candidate[candidate.size() - index]);
            candidate.clear();
            continue;
        }
        if (byte == '"') {
            inString = true;
            out.push(byte);
            continue;
        }
        if (byte == ' ' || byte == '\t' || byte == '\n' || byte == '\r') continue;
        bool mayStartToken =
            byte == 'n' || byte == 'N' || byte == 'i' || byte == 'I'
            || byte == '+' || byte == '-';
        if (!mayStartToken) {
            out.push(byte);
            continue;
        }
        candidate.push_back(byte);
        size_t decision = completedTokenLength(candidate, std::feof(input) != 0);
        if (decision > 0 && decision != SIZE_MAX) {
            out.appendLiteral("null", 4);
            candidate.clear();
        } else if (decision == SIZE_MAX) {
            out.push(candidate[0]);
            candidate.clear();
        }
        // Otherwise keep collecting single-byte candidates.
    }

    // Flush a candidate left dangling at end-of-input.
    if (!candidate.empty()) {
        size_t decision = completedTokenLength(candidate, true);
        if (decision > 0 && decision != SIZE_MAX) out.appendLiteral("null", 4);
        else out.append(candidate.data(), candidate.size());
    }
    out.flush();
    return std::ferror(input) ? 1 : 0;
}

}  // namespace

int main(int argc, char** argv) {
    std::FILE* input = stdin;
    std::FILE* output = stdout;
    if (argc > 1) {
        input = std::fopen(argv[1], "rb");
        if (!input) {
            std::fprintf(stderr, "cad_json_sanitize: cannot open input '%s'\n", argv[1]);
            return 2;
        }
    }
    if (argc > 2) {
        output = std::fopen(argv[2], "wb");
        if (!output) {
            std::fprintf(stderr, "cad_json_sanitize: cannot open output '%s'\n", argv[2]);
            return 2;
        }
    }
    int status = run(input, output);
    if (input != stdin) std::fclose(input);
    if (output != stdout) std::fclose(output);
    return status;
}
