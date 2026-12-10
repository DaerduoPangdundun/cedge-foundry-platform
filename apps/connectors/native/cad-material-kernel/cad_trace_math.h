#pragma once

#ifndef __wasm__
#include <cmath>
#endif

namespace cad_trace {
constexpr float pi = 3.14159265358979323846f;
constexpr float infinity = 1e30f;

inline float min(float a, float b) { return a < b ? a : b; }
inline float max(float a, float b) { return a > b ? a : b; }
inline float clamp(float value, float lo, float hi) { return min(max(value, lo), hi); }
inline float saturate(float value) { return clamp(value, 0.f, 1.f); }
inline float abs(float x) { return x < 0.f ? -x : x; }
inline float square(float x) { return x * x; }
inline float fifth(float x) { return square(square(x)) * x; }
inline float mix(float a, float b, float weight) { return a + (b - a) * weight; }
inline bool finite(float x, float limit = infinity) { return x >= -limit && x <= limit; }
inline float sqrt(float x) {
#ifdef __wasm__
    return __builtin_sqrtf(x);
#else
    return std::sqrt(x);
#endif
}
inline float fraction(float x) {
    const float remainder = x - static_cast<int>(x);
    return remainder < 0.f ? remainder + 1.f : remainder;
}

struct Vec {
    float x, y, z;
    float operator[](unsigned axis) const { return axis == 0 ? x : axis == 1 ? y : z; }
    Vec operator-() const { return {-x, -y, -z}; }
    Vec operator+(Vec other) const { return {x + other.x, y + other.y, z + other.z}; }
    Vec operator-(Vec other) const { return {x - other.x, y - other.y, z - other.z}; }
    Vec operator*(float weight) const { return {x * weight, y * weight, z * weight}; }
    Vec operator*(Vec other) const { return {x * other.x, y * other.y, z * other.z}; }
    Vec operator/(float divisor) const { return *this * (1.f / divisor); }
    Vec& operator+=(Vec other) { return *this = *this + other; }
};
constexpr Vec zero{0.f, 0.f, 0.f};
constexpr Vec white{1.f, 1.f, 1.f};
inline float dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec cross(Vec a, Vec b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline float length(Vec v) { return sqrt(dot(v, v)); }
inline Vec unit(Vec v) { return v / max(length(v), 1e-20f); }
inline Vec mix(Vec a, Vec b, float weight) { return a + (b - a) * weight; }
inline Vec clamp(Vec v, float lo, float hi) { return {clamp(v.x, lo, hi), clamp(v.y, lo, hi), clamp(v.z, lo, hi)}; }
inline Vec min(Vec a, Vec b) { return {min(a.x, b.x), min(a.y, b.y), min(a.z, b.z)}; }
inline Vec max(Vec a, Vec b) { return {max(a.x, b.x), max(a.y, b.y), max(a.z, b.z)}; }
inline float maximum(Vec v) { return max(v.x, max(v.y, v.z)); }
inline bool finite(Vec v, float limit = infinity) { return finite(v.x, limit) && finite(v.y, limit) && finite(v.z, limit); }
inline float luminance(Vec v) { return dot(v, {.2126f, .7152f, .0722f}); }
inline Vec reflect(Vec direction, Vec normal) { return direction - normal * (2.f * dot(direction, normal)); }

inline float dielectric_fresnel(float cosine, float eta) {
    if (eta == 1.f) return 0.f;
    cosine = saturate(cosine);
    const float sin_transmitted = square(eta) * (1.f - square(cosine));
    if (sin_transmitted >= 1.f) return 1.f;
    const float transmitted = sqrt(1.f - sin_transmitted);
    const float rs = (eta * cosine - transmitted) / max(1e-7f, eta * cosine + transmitted);
    const float rp = (cosine - eta * transmitted) / max(1e-7f, cosine + eta * transmitted);
    return .5f * (square(rs) + square(rp));
}

inline float rough_diffuse(Vec normal, Vec view, Vec light, float roughness) {
    const float sigma2 = square(roughness * (.5f * pi));
    if (sigma2 == 0.f) return 1.f / pi;
    const float nv = saturate(dot(normal, view)), nl = saturate(dot(normal, light));
    const float alignment = max(0.f, dot(view, light) - nv * nl);
    const float a = 1.f - .5f * sigma2 / (sigma2 + .33f);
    const float b = .45f * sigma2 / (sigma2 + .09f);
    return (a + b * alignment / max(1e-5f, max(nv, nl))) / pi;
}

inline Vec rotate_z(Vec v, float cosine, float sine) { return {cosine * v.x - sine * v.y, sine * v.x + cosine * v.y, v.z}; }

// Smooth polynomial approximations keep spherical sampling inside the freestanding WASM kernel.
inline float sine(float angle) {
    if (angle > pi) angle -= 2.f * pi;
    if (angle < -pi) angle += 2.f * pi;
    if (angle > pi * .5f) angle = pi - angle;
    if (angle < -pi * .5f) angle = -pi - angle;
    const float t = square(angle);
    return angle * (1.f + t * (-.166666667f + t * (.008333333f + t * (-.0001984127f
        + t * (.00000275573f + t * (-.00000002505211f + t * .00000000016059f))))));
}
inline float cosine(float angle) { return sine(angle + pi * .5f); }
inline float atan2(float y, float x) {
    const float ax = abs(x), ay = abs(y);
    const float t = min(ax, ay) / max(max(ax, ay), 1e-20f);
    const float z = square(t);
    float a = t * (.999866f + z * (-.3302995f + z * (.180141f + z * (-.085133f + z * .0208351f))));
    if (ay > ax) a = pi * .5f - a;
    if (x < 0.f) a = pi - a;
    return y < 0.f ? -a : a;
}
inline float asin(float value) { return atan2(value, sqrt(max(0.f, 1.f - square(value)))); }

inline unsigned hash(unsigned value) {
    value ^= value >> 16;
    value *= 0x7feb352du;
    value ^= value >> 15;
    value *= 0x846ca68bu;
    return value ^ (value >> 16);
}
struct Random {
    unsigned state;
    float next() {
        state += 0x9e3779b9u;
        return ((hash(state) >> 9) + .5f) * (1.f / 8388608.f);
    }
};

inline Vec local_direction(Vec normal, Vec local) {
    const Vec axis = abs(normal.z) < .99f ? Vec{0.f, 0.f, 1.f} : Vec{1.f, 0.f, 0.f};
    const Vec tangent = unit(cross(axis, normal));
    return tangent * local.x + cross(normal, tangent) * local.y + normal * local.z;
}
inline Vec disk(Random& random) {
    while (true) {
        const float x = random.next() * 2.f - 1.f, y = random.next() * 2.f - 1.f;
        if (square(x) + square(y) < 1.f) return {x, y, 0.f};
    }
}
inline Vec cosine_direction(Vec normal, Random& random) {
    Vec point = disk(random);
    point.z = sqrt(max(0.f, 1.f - dot(point, point)));
    return local_direction(normal, point);
}

inline float heuristic(float numerator, float other) {
    if (numerator <= 0.f) return 0.f;
    const float ratio = other / numerator;
    return 1.f / (1.f + square(ratio));
}
}
