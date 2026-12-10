#include "cad_trace_geometry.h"

namespace cad_trace {
namespace {
constexpr Bounds empty_bounds{{infinity, infinity, infinity}, {-infinity, -infinity, -infinity}};
constexpr unsigned leaf_size = 6;
void expand(Bounds& box, Vec point) {
    box.lower = min(box.lower, point);
    box.upper = max(box.upper, point);
}
Bounds face_bounds(const Geometry& geometry, unsigned index) {
    const Face& face = geometry.faces[index];
    Bounds result = empty_bounds;
    expand(result, geometry.vertices[face.a].position);
    expand(result, geometry.vertices[face.b].position);
    expand(result, geometry.vertices[face.c].position);
    return result;
}
Vec center(const Bounds& box) { return (box.lower + box.upper) * .5f; }

void build_node(const Geometry& geometry, unsigned index, unsigned begin, unsigned count, unsigned depth, unsigned& used) {
    Bounds bounds = empty_bounds, centers = empty_bounds;
    for (unsigned i = begin; i < begin + count; ++i) {
        const Bounds face = face_bounds(geometry, geometry.order[i]);
        expand(bounds, face.lower);
        expand(bounds, face.upper);
        expand(centers, center(face));
    }
    Node& node = geometry.nodes[index];
    node = {bounds, begin, count};
    if (count <= leaf_size || depth >= 48) return;

    const Vec span = centers.upper - centers.lower;
    const unsigned axis = span.x >= span.y && span.x >= span.z ? 0u : span.y >= span.z ? 1u : 2u;
    const float pivot = center(centers)[axis];
    unsigned left = begin, right = begin + count;
    while (left < right) {
        if (center(face_bounds(geometry, geometry.order[left]))[axis] < pivot) {
            ++left;
        } else {
            const unsigned displaced = geometry.order[--right];
            geometry.order[right] = geometry.order[left];
            geometry.order[left] = displaced;
        }
    }
    unsigned split = left - begin;
    // Slivers and coincident centroids still produce a bounded tree.
    if (split < (count + 7) / 8 || count - split < (count + 7) / 8) split = count / 2;
    const unsigned child = used;
    used += 2;
    node.first = child;
    node.count = 0;
    build_node(geometry, child, begin, split, depth + 1, used);
    build_node(geometry, child + 1, begin + split, count - split, depth + 1, used);
}

float inverse(float value) { return abs(value) < 1e-25f ? (value < 0.f ? -infinity : infinity) : 1.f / value; }
float near_bound(const Ray& beam, const Bounds& bounds, float limit) {
    const Vec first = (bounds.lower - beam.origin) * beam.inverse;
    const Vec last = (bounds.upper - beam.origin) * beam.inverse;
    const Vec lower = min(first, last), upper = max(first, last);
    const float near = max(0.f, maximum(lower));
    const float far = min(limit, min(upper.x, min(upper.y, upper.z)));
    return near <= far ? near : infinity;
}

void test_face(const Geometry& geometry, unsigned index, const Ray& beam, Hit& nearest) {
    const Face& face = geometry.faces[index];
    const Vec a = geometry.vertices[face.a].position;
    const Vec first = geometry.vertices[face.b].position - a, second = geometry.vertices[face.c].position - a;
    const Vec perpendicular = cross(beam.direction, second);
    const float det = dot(first, perpendicular);
    if (abs(det) < 1e-26f) return;
    const float scale = 1.f / det;
    const Vec relative = beam.origin - a;
    const float u = dot(relative, perpendicular) * scale;
    if (u < 0.f || u > 1.f) return;
    const Vec q = cross(relative, first);
    const float v = dot(beam.direction, q) * scale;
    if (v < 0.f || u + v > 1.f) return;
    const float distance = dot(second, q) * scale;
    if (distance > 0.f && distance < nearest.distance) nearest = {distance, u, v, index};
}
}

Ray ray(Vec origin, Vec direction) { return {origin, direction, {inverse(direction.x), inverse(direction.y), inverse(direction.z)}}; }

Ray surface_ray(Vec position, Vec geometric, Vec direction) {
    const float magnitude = max(abs(position.x), max(abs(position.y), abs(position.z)));
    const float offset = max(.000001f, magnitude * .0000005f);
    return ray(position + geometric * (dot(geometric, direction) < 0.f ? -offset : offset), direction);
}

void build_bvh(const Geometry& geometry) {
    for (unsigned face = 0; face < geometry.face_count; ++face) geometry.order[face] = face;
    unsigned used = 1;
    build_node(geometry, 0, 0, geometry.face_count, 0, used);
}

Hit intersect(const Geometry& geometry, const Ray& beam, float limit, LightMask blocker_bit, bool volume_only, unsigned object) {
    Hit nearest{limit, 0.f, 0.f, absent};
    if (near_bound(beam, geometry.nodes[0].bounds, limit) == infinity) return nearest;
    unsigned stack[50], used = 0, index = 0;
    while (true) {
        const Node& node = geometry.nodes[index];
        if (node.count) {
            for (unsigned i = node.first; i < node.first + node.count; ++i) {
                const unsigned face = geometry.order[i];
                if(object!=absent&&geometry.faces[face].object!=object)continue;
                if (volume_only && !geometry.volume_materials[geometry.faces[face].interior()]) continue;
                if (blocker_bit && (face_links(geometry, face).blockers & blocker_bit)) continue;
                test_face(geometry, face, beam, nearest);
            }
        } else {
            const unsigned left = node.first, right = left + 1;
            const float dl = near_bound(beam, geometry.nodes[left].bounds, nearest.distance);
            const float dr = near_bound(beam, geometry.nodes[right].bounds, nearest.distance);
            if (dl != infinity || dr != infinity) {
                if (dl != infinity && dr != infinity) stack[used++] = dl <= dr ? right : left;
                index = dl <= dr ? left : right;
                continue;
            }
        }
        if (!used) return nearest;
        index = stack[--used];
    }
}

namespace {
Vec face_cross(const Geometry& geometry, unsigned index) {
    const Face& face = geometry.faces[index];
    const Vec a = geometry.vertices[face.a].position;
    return cross(geometry.vertices[face.b].position - a, geometry.vertices[face.c].position - a);
}
}

float face_area(const Geometry& geometry, unsigned index) { return length(face_cross(geometry, index)) * .5f; }
Vec face_normal(const Geometry& geometry, unsigned index) { return unit(face_cross(geometry, index)); }
Vec face_point(const Geometry& geometry, unsigned index, float u, float v) {
    const Face& face = geometry.faces[index];
    return geometry.vertices[face.a].position * (1.f - u - v) + geometry.vertices[face.b].position * u + geometry.vertices[face.c].position * v;
}
Vec shading_normal(const Geometry& geometry, const Hit& hit, Vec normal) {
    const Face& face = geometry.faces[hit.face];
    const Vec smooth = unit(geometry.vertices[face.a].normal * (1.f - hit.u - hit.v)
        + geometry.vertices[face.b].normal * hit.u + geometry.vertices[face.c].normal * hit.v);
    const float alignment = dot(smooth, normal);
    if (abs(alignment) < .05f) return normal;
    return alignment < 0.f ? -smooth : smooth;
}
}
