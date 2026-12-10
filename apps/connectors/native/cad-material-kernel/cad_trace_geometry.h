#pragma once

#include "cad_path_tracer.h"

namespace cad_trace {
struct Ray { Vec origin, direction, inverse; };
struct Hit { float distance, u, v; unsigned face; };
struct Bounds { Vec lower, upper; };
struct Node { Bounds bounds; unsigned first, count; };
struct Geometry {
    const Vertex* vertices;
    const Face* faces;
    unsigned face_count;
    unsigned* order;
    Node* nodes;
    const LightLinks* profiles;
    const unsigned char* volume_materials;
};

Ray ray(Vec origin, Vec direction);
Ray surface_ray(Vec position, Vec geometric, Vec direction);
void build_bvh(const Geometry& geometry);
inline LightLinks face_links(const Geometry& geometry, unsigned face) {
    return geometry.profiles ? geometry.profiles[geometry.faces[face].links] : LightLinks{};
}
Hit intersect(const Geometry& geometry, const Ray& beam, float limit = infinity, LightMask blocker_bit = 0, bool volume_only = false,
    unsigned object = absent);
float face_area(const Geometry& geometry, unsigned face);
Vec face_normal(const Geometry& geometry, unsigned face);
Vec face_point(const Geometry& geometry, unsigned face, float u, float v);
Vec shading_normal(const Geometry& geometry, const Hit& hit, Vec normal);
}
