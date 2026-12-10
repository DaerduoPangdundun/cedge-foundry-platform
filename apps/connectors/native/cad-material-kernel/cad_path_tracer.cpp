#include "cad_path_tracer.h"
#include "cad_trace_denoise.h"
#include "cad_trace_ies.h"
#include "cad_trace_lighting.h"
#include "cad_trace_volume.h"

#ifdef __wasm__
extern "C" unsigned char __heap_base;
extern "C" double cad_trace_pow(double base, double exponent) __attribute__((import_module("math"), import_name("pow")));
#else
#include <cstdlib>
#endif

namespace cad_trace {
namespace {
constexpr unsigned section_count = LightGroupFilm + 1;
constexpr unsigned max_memory = 512u * 1024u * 1024u;
using Size = decltype(sizeof(0));
struct Sizes {
    unsigned vertices, faces, materials, lights, textures, texture_bytes, instructions, world_width, world_height, width, height;
    unsigned denoise, link_profiles, ies_words, world_planes, adaptive, light_groups;
};
struct PixelVariance { float moment; unsigned count; };
struct Scene {
    Sizes size;
    void* buffers[section_count];
    CadShaderProgramView* programs;
    Frame* frame;
    Geometry geometry;
    MaterialsData materials;
    Lighting lighting;
    VolumeData volumes;
    VolumeStack camera_volumes;
    unsigned char* volume_materials;
    Vec* film;
    FilmGuide* guide;
    Vec* filtered;
    Vec* filter_scratch;
    PixelVariance* variance;
    double traced;
    unsigned active_pixels;
    float linear[256];
    unsigned next_sample, next_row, bounces;
    bool allocated, ready, guide_ready;
} scene;

unsigned char* reserve(Size bytes) {
#ifdef __wasm__
    constexpr unsigned page = 65536;
    const auto base = reinterpret_cast<Size>(&__heap_base);
    const Size required = base + bytes;
    if (required > max_memory) return nullptr;
    const Size pages = (required + page - 1) / page;
    const Size current = __builtin_wasm_memory_size(0);
    if (pages > current && __builtin_wasm_memory_grow(0, pages - current) == static_cast<Size>(-1)) return nullptr;
    return &__heap_base;
#else
    static Size capacity = 0;
    static unsigned char* memory = nullptr;
    if (bytes > max_memory) return nullptr;
    if (bytes > capacity) {
        void* resized = std::realloc(memory, bytes);
        if (!resized) return nullptr;
        memory = static_cast<unsigned char*>(resized);
        capacity = bytes;
    }
    return memory;
#endif
}

struct Layout {
    Size size = 0;
    template<class T> Size add(Size count) {
        const Size start = (size + 15u) & ~static_cast<Size>(15u);
        size = start + sizeof(T) * count;
        return start;
    }
};

bool allocate(Sizes size) {
    scene.ready = scene.allocated = false;
    if (!size.vertices || size.vertices > max_vertices || !size.faces || size.faces > max_faces || !size.materials
        || size.materials > max_materials || size.lights > max_lights || size.textures > max_textures || size.texture_bytes > max_texture_bytes
        || size.instructions > size.materials * CadShaderOpLimit || size.world_width > 4096 || size.world_height > 2048
        || (!size.world_width != !size.world_height) || !size.width || !size.height || size.width > max_resolution
        || size.height > max_resolution || size.width * size.height > max_pixels || size.denoise > 1 || size.link_profiles > size.faces
        || size.ies_words > max_ies_words || !size.world_planes || size.world_planes > world_ray_count
        || (size.world_planes > 1 && !size.world_width) || size.adaptive > 1 || size.light_groups>max_light_groups) return false;

    Layout layout;
    const Size offsets[section_count]{layout.add<Frame>(1), layout.add<Vertex>(size.vertices), layout.add<Face>(size.faces),
        layout.add<Material>(size.materials), layout.add<Light>(size.lights), layout.add<Texture>(size.textures), layout.add<unsigned char>(size.texture_bytes),
        layout.add<CadShaderInstruction>(size.instructions), layout.add<unsigned short>(size.world_width * size.world_height * 4u * size.world_planes),
        layout.add<Vec>(size.width * size.height), layout.add<LightLinks>(size.link_profiles), layout.add<float>(size.ies_words),
        layout.add<Vec>(static_cast<Size>(size.width)*size.height*size.light_groups)};
    const Size order = layout.add<unsigned>(size.faces), nodes = layout.add<Node>(2u * size.faces);
    const Size programs = layout.add<CadShaderProgramView>(size.materials), world_power = layout.add<double>(size.world_width * size.world_height);
    const Size powers = layout.add<double>(size.faces + size.lights + 1u);
    const Size volume_profiles=layout.add<VolumeMaterial>(size.materials), volume_materials=layout.add<unsigned char>(size.materials);
    const Size guides_count = size.denoise ? size.width * size.height : 0u;
    const Size guide = layout.add<FilmGuide>(guides_count), filtered = layout.add<Vec>(guides_count), filter_scratch = layout.add<Vec>(guides_count);
    const Size variance = layout.add<PixelVariance>(size.adaptive ? size.width * size.height : 0u);
    const Size core_bytes=layout.size;
    const Size mesh_tree=layout.add<MeshLightNode>(2u*size.faces), mesh_leaf=layout.add<unsigned>(size.faces);
    unsigned char* memory = reserve(layout.size);
    const bool tree_available=memory!=nullptr;
    if(!memory)memory=reserve(core_bytes);
    if (!memory) return false;
    for (unsigned section = 0; section < section_count; ++section) scene.buffers[section] = memory + offsets[section];
    scene.size = size;
    scene.frame = static_cast<Frame*>(scene.buffers[FrameData]);
    *scene.frame = {};
    scene.programs = reinterpret_cast<CadShaderProgramView*>(memory + programs);
    scene.volume_materials=memory+volume_materials;
    scene.geometry = {static_cast<const Vertex*>(scene.buffers[Vertices]), static_cast<const Face*>(scene.buffers[Faces]), size.faces,
        reinterpret_cast<unsigned*>(memory + order), reinterpret_cast<Node*>(memory + nodes),
        size.link_profiles ? static_cast<const LightLinks*>(scene.buffers[LinkProfiles]) : nullptr, scene.volume_materials};
    scene.materials = {static_cast<const Material*>(scene.buffers[Materials]), scene.programs, static_cast<const Texture*>(scene.buffers[Textures]),
        static_cast<const unsigned char*>(scene.buffers[TextureBytes]), scene.linear};
    scene.lighting = {scene.frame, static_cast<const Light*>(scene.buffers[Lights]), size.lights,
        static_cast<const unsigned short*>(scene.buffers[Environment]), size.world_width, size.world_height,
        reinterpret_cast<double*>(memory + world_power), reinterpret_cast<double*>(memory + powers),
        static_cast<const float*>(scene.buffers[IesPhotometry])};
    scene.lighting.geometry=&scene.geometry;
    if(tree_available){
        scene.lighting.mesh_tree=reinterpret_cast<MeshLightNode*>(memory+mesh_tree);
        scene.lighting.mesh_leaf=reinterpret_cast<unsigned*>(memory+mesh_leaf);
    }
    scene.volumes={&scene.geometry,&scene.materials,reinterpret_cast<VolumeMaterial*>(memory+volume_profiles),zero,{},false};
    scene.film = static_cast<Vec*>(scene.buffers[Film]);
    scene.guide = size.denoise ? reinterpret_cast<FilmGuide*>(memory + guide) : nullptr;
    scene.filtered = size.denoise ? reinterpret_cast<Vec*>(memory + filtered) : nullptr;
    scene.filter_scratch = size.denoise ? reinterpret_cast<Vec*>(memory + filter_scratch) : nullptr;
    scene.variance = size.adaptive ? reinterpret_cast<PixelVariance*>(memory + variance) : nullptr;
    scene.allocated = true;
    return true;
}

bool positive_number(float number, float maximum) { return number >= 0.f && number <= maximum; }
bool unit_color(Vec color) { return positive_number(color.x, 1.f) && positive_number(color.y, 1.f) && positive_number(color.z, 1.f); }
bool direction(Vec vector) {
    const float squared = dot(vector, vector);
    return squared > .9f && squared < 1.1f;
}
bool valid_frame() {
    const Frame& frame = *scene.frame;
    if (frame.world_volume>scene.size.materials || (frame.world_volume&&!frame.world_graph)) return false;
    if (frame.world_graph > 1 || frame.world_disk_count > max_world_disks
        || (frame.world_graph && !scene.size.world_width)
        || (!frame.world_graph && (frame.world_disk_count || scene.size.world_planes != 1))) return false;
    for (unsigned plane : frame.world_plane) if (plane >= scene.size.world_planes) return false;
    for (unsigned index = 0; index < frame.world_disk_count; ++index) {
        const WorldDisk& disk = frame.world_disks[index];
        if (!direction(disk.direction) || !(disk.radius > 1e-6f && disk.radius <= 1.f)) return false;
        for (Vec energy : disk.irradiance)
            if (!positive_number(energy.x,1e12f) || !positive_number(energy.y,1e12f) || !positive_number(energy.z,1e12f)) return false;
    }
    return finite(frame.eye, 1e14f) && finite(frame.world_origin, 1e14f) && direction(frame.forward) && direction(frame.right) && direction(frame.up)
        && frame.vertical_scale > 0.f && frame.vertical_scale <= 1e13f && positive_number(frame.ambient, 8.f)
        && positive_number(frame.world_intensity, 16.f) && finite(frame.world_cos, 1.01f) && finite(frame.world_sin, 1.01f)
        && frame.orthographic <= 1 && frame.world_background <= 1;
}

bool world_lighting_depends_on_ray(const Frame& frame) {
    for (unsigned ray = 1; ray < world_ray_count; ++ray) {
        if (ray == world_ray_index(WorldRay::Camera)) continue;
        if (frame.world_plane[ray] != frame.world_plane[0]) return true;
        for (unsigned disk = 0; disk < frame.world_disk_count; ++disk) {
            const Vec base=frame.world_disks[disk].irradiance[0], current=frame.world_disks[disk].irradiance[ray];
            if (base.x != current.x || base.y != current.y || base.z != current.z) return true;
        }
    }
    return false;
}

bool valid_lights() {
    unsigned world_suns = 0;
    unsigned used_world_disks = 0;
    for (unsigned index = 0; index < scene.size.lights; ++index) {
        const Light& lamp = scene.lighting.lights[index];
        const unsigned valid_flags = lamp.kind == Area ? (RoundEmitter | NormalizeAreaPower) : lamp.kind == Sun ? WorldSunEmitter : 0u;
        if (lamp.kind > Area || lamp.casts_shadows > 1 || lamp.group>scene.size.light_groups || !unit_color(lamp.color) || !positive_number(lamp.intensity, 1e12f)
            || !finite(lamp.position, 1e14f) || !positive_number(lamp.range, 1e12f)
            || !positive_number(lamp.source_size, lamp.kind == Sun ? 1.f : lamp.kind == Area ? 0.f : 1e9f)
            || (lamp.flags & ~valid_flags)) return false;
        if (lamp.flags & WorldSunEmitter) {
            if (++world_suns > (scene.frame->world_graph ? max_world_disks : 1u)
                || !scene.size.world_width || lamp.source_size <= 1e-6f) return false;
            if (scene.frame->world_graph) {
                if (lamp.world_disk >= scene.frame->world_disk_count || (used_world_disks & (1u << lamp.world_disk))) return false;
                const WorldDisk& disk=scene.frame->world_disks[lamp.world_disk];
                if (lamp.source_size != disk.radius || dot(-lamp.direction,disk.direction) < .999f) return false;
                used_world_disks |= 1u << lamp.world_disk;
            } else if (lamp.world_disk != absent) return false;
        } else if (lamp.world_disk != absent) return false;
        if (lamp.kind != Point && !direction(lamp.direction)) return false;
        if (lamp.kind == Spot && (!finite(lamp.cone_outer, 1.f) || !finite(lamp.cone_inner, 1.f) || lamp.cone_inner < lamp.cone_outer)) return false;
        if (lamp.kind == Area && (!direction(lamp.right) || !direction(lamp.up) || !(lamp.width > 0.f && lamp.width <= 1e9f)
            || !(lamp.height > 0.f && lamp.height <= 1e9f)
            || !(lamp.beam_tangent == -1.f || positive_number(lamp.beam_tangent, 2e5f))
            || !(lamp.beam_gain >= 1.f && lamp.beam_gain <= 4e10f))) return false;
        if (lamp.ies_offset!=absent && ((lamp.kind!=Point && lamp.kind!=Spot) || !direction(lamp.direction)
            || !direction(lamp.right) || !direction(lamp.up) || lamp.ies_offset>=scene.size.ies_words
            || !valid_ies_profile(scene.lighting.ies_photometry+lamp.ies_offset,scene.size.ies_words-lamp.ies_offset))) return false;
    }
    return true;
}
bool valid_textures() {
    for (unsigned index = 0; index < scene.size.textures; ++index) {
        const Texture& image = scene.materials.textures[index];
        if (!cad_texture_valid(image, scene.size.texture_bytes)) return false;
    }
    return true;
}
bool valid_materials() {
    const auto* instructions = static_cast<const CadShaderInstruction*>(scene.buffers[ShaderInstructions]);
    for (unsigned index = 0; index < scene.size.materials; ++index) {
        const Material& material = scene.materials.materials[index];
        const auto& surface = material.surface;
        const auto& layers = material.layers;
        if (!unit_color({surface.red,surface.green,surface.blue}) || !positive_number(surface.roughness, 1.f)
            || !positive_number(surface.metallic, 1.f) || !positive_number(surface.opacity, 1.f) || !positive_number(surface.normal_strength, 4.f)
            || !(surface.repeat_metres >= .0001f && surface.repeat_metres <= 100000.f)) return false;
        if (!unit_color({layers.emission_red,layers.emission_green,layers.emission_blue})
            || !unit_color({layers.attenuation_red,layers.attenuation_green,layers.attenuation_blue})
            || !unit_color({layers.sheen_red,layers.sheen_green,layers.sheen_blue}) || !positive_number(layers.emission_strength, 50.f)
            || !positive_number(layers.transmission, 1.f) || !(layers.ior >= 1.f && layers.ior <= 2.334f)
            || !positive_number(layers.thickness, 1000.f) || !(layers.attenuation_distance >= .001f && layers.attenuation_distance <= 10000.f)
            || !positive_number(layers.coat, 1.f) || !positive_number(layers.coat_roughness, 1.f) || !positive_number(layers.sheen, 1.f)
            || !positive_number(layers.sheen_roughness, 1.f) || !positive_number(layers.specular_intensity, 1.f)
            || !(layers.anisotropy>=-1.f&&layers.anisotropy<=1.f) || !positive_number(layers.anisotropy_rotation,1.f)
            || !positive_number(layers.film_thickness,100000.f) || !(layers.film_ior>=1.f&&layers.film_ior<=4.f)
            || !positive_number(layers.subsurface_weight,1.f)||!(layers.subsurface_scale>=.00001f&&layers.subsurface_scale<=100.f)
            || !(layers.subsurface_radius_red>=.01f&&layers.subsurface_radius_red<=10.f)
            || !(layers.subsurface_radius_green>=.01f&&layers.subsurface_radius_green<=10.f)
            || !(layers.subsurface_radius_blue>=.01f&&layers.subsurface_radius_blue<=10.f)) return false;
        for (const unsigned id : material.maps) if (id != absent && id >= scene.size.textures) return false;
        for (const unsigned id : material.graph_images) if (id != absent && id >= scene.size.textures) return false;
        scene.programs[index] = {};
        scene.volume_materials[index]=0;
        const bool composed = (material.flags & ShaderComposition) != 0;
        const bool volumetric = (material.flags & Volumetric) != 0;
        if (!volumetric && (material.volume_count||material.volume_flags)) return false;
        if (!material.graph_count) {
            if (composed || material.closure_count || volumetric) return false;
            continue;
        }
        const CadVolumeProgram volume{volumetric?material.volumes:nullptr,material.volume_count,material.volume_flags};
        if (material.graph_begin > scene.size.instructions || material.graph_count > scene.size.instructions - material.graph_begin
            || !cad_shader_program_view(instructions + material.graph_begin, material.graph_outputs, material.graph_count, CadShaderTextureLimit,
                scene.programs[index], composed ? material.closures : nullptr, material.closure_count, volume)) return false;
        scene.volume_materials[index]=volume.count?1:0;
    }
    return true;
}
bool valid_geometry() {
    for (unsigned index = 0; index < scene.size.vertices; ++index) {
        const Vertex& vertex = scene.geometry.vertices[index];
        if (!finite(vertex.position, 1e14f) || !finite(vertex.normal, 1.01f)) return false;
    }
    for (unsigned index = 0; index < scene.size.faces; ++index) {
        const Face& face = scene.geometry.faces[index];
        if (face.a >= scene.size.vertices || face.b >= scene.size.vertices || face.c >= scene.size.vertices
            || face.material >= scene.size.materials || face.interior() >= scene.size.materials
            || face.links >= (scene.size.link_profiles ? scene.size.link_profiles : 1u)
            || face.object >= scene.size.faces) return false;
    }
    return true;
}

bool read_link_profiles() {
    const LightMask allowed=scene.size.lights>=max_authored_lights?~LightMask{0}:light_bit(scene.size.lights)-1;
    LightMask blockers = 0;
    for (unsigned index = 0; index < scene.size.link_profiles; ++index) {
        const auto profile = scene.geometry.profiles[index];
        if ((profile.receivers | profile.blockers) & ~allowed) return false;
        blockers |= profile.blockers;
    }
    scene.lighting.blocker_bits = blockers;
    return true;
}

Vec power(Vec color, float exponent) {
    color = clamp(color, 1e-5f, 1.f);
    if (exponent <= 0.f) return white;
#ifdef __wasm__
    return {static_cast<float>(cad_trace_pow(color.x, exponent)), static_cast<float>(cad_trace_pow(color.y, exponent)),
        static_cast<float>(cad_trace_pow(color.z, exponent))};
#else
    return {std::pow(color.x, exponent), std::pow(color.y, exponent), std::pow(color.z, exponent)};
#endif
}

Vec trace_shadow(Ray shadow, float distance, LightMask blocker_bit, CadShaderPath path, bool media_only = false) {
    path.ray=WorldRay::Count;
    path.shadow=true;
    path.length=0.f;
    const bool bounded = distance < infinity;
    const Vec endpoint = shadow.origin + shadow.direction * (bounded ? distance : 0.f);
    Vec filter = white;
    VolumeStack volumes;
    volumes.count=0;
    if (scene.volumes.active) volumes=initial_volumes(scene.volumes,shadow.origin,blocker_bit);
    const unsigned crossings=scene.volumes.active?128u:32u;
    for (unsigned step = 0; step < crossings; ++step) {
        const float limit = bounded ? dot(endpoint - shadow.origin, shadow.direction) - max(.000002f, distance * .000002f) : infinity;
        if (limit <= 0.f) return filter;
        const Hit hit = intersect(scene.geometry, shadow, limit, blocker_bit, media_only);
        if (volumes.count) {
            filter=filter*travel_volume(scene.volumes,volumes,shadow,hit.distance,zero,nullptr,path).weight;
            if (maximum(filter)<.0001f) return zero;
        }
        if (hit.face == absent) return filter;
        path.length+=hit.distance;
        const unsigned id = scene.geometry.faces[hit.face].material;
        const Vec point = shadow.origin + shadow.direction * hit.distance;
        const Vec outward = face_normal(scene.geometry, hit.face);
        const bool front = dot(outward, shadow.direction) < 0.f;
        const Vec normal = front ? outward : -outward;
        if (media_only || (scene.programs[id].volume.flags & VolumeOnly)) {
            cross_volume(scene.volumes,volumes,hit.face,front);
            shadow=surface_ray(point,normal,shadow.direction);
            continue;
        }
        const Material& material = scene.materials.materials[id];
        const auto mask = scene.programs[id].mask;
        if (!scene.programs[id].closures && material.surface.opacity == 1.f && material.maps[Opacity] == absent && material.layers.transmission == 0.f
            && (mask & ((1u << ShaderOpacity) | (1u << ShaderTransmission))) == 0) return zero;
        const auto stack = evaluate_surfaces(scene.materials,id,point + scene.frame->world_origin,normal,normal,-shadow.direction,front,path);
        Vec transmitted = stack.straight;
        for (unsigned layer = 0; layer < stack.count; ++layer) {
            const auto& lobe = stack.lobes[layer];
            const auto& surface = lobe.surface;
            if (surface.transmission <= 0.f) continue;
            Vec tint = power(surface.attenuation, surface.thickness / surface.attenuation_distance);
            if (surface.kind == CadShaderClosureKind::Glass) tint = tint * surface.base;
            transmitted += tint * (lobe.weight * surface.transmission * (1.f - surface.metallic));
        }
        filter = filter * clamp(transmitted, 0.f, 1.f);
        if (maximum(filter) < .0001f) return zero;
        ++path.transparent;
        if (scene.volumes.active) cross_volume(scene.volumes,volumes,hit.face,front);
        shadow = surface_ray(point, normal, shadow.direction);
    }
    return zero;
}

Vec light_visibility(Ray shadow, float distance, const LightSample& source, CadShaderPath path) {
    if (!source.casts_shadows && !scene.volumes.active) return white;
    ++path.depth;
    return trace_shadow(shadow,distance,light_bit(source.analytic)&scene.lighting.blocker_bits,path,!source.casts_shadows);
}

Vec shadow_filter(Vec position, Vec geometric, const LightSample& source, const CadShaderPath& path) {
    const Ray shadow = surface_ray(position, geometric, source.direction);
    const float distance = source.distance < infinity ? source.distance + dot(position - shadow.origin, source.direction) : infinity;
    return light_visibility(shadow,distance,source,path);
}

float light_sample_weight(const LightSample& source,float competing_pdf,bool continuation) {
    // A linked shadow ray can connect to a lamp through geometry that still scatters ordinary paths.
    const bool linked_blockers=(light_bit(source.analytic)&scene.lighting.blocker_bits)!=0;
    return source.delta||!source.casts_shadows||!continuation||linked_blockers?1.f:heuristic(source.pdf,competing_pdf);
}

struct Boundary {
    float current_ior, outside_ior;
    bool front, inside_medium;
    float eta(const Surface& branch) const {
        if (front) return current_ior / branch.ior;
        return (inside_medium ? current_ior : branch.ior) / outside_ior;
    }
};

struct StackBsdf { Vec cosine_value; float pdf; };
struct StackResponse { StackBsdf all, diffuse, glossy; };

StackResponse evaluate_stack(const SurfaceStack& stack, Vec geometric, Vec view, Vec light, const Boundary& boundary, bool split_paths) {
    const float total = stack.scattering_weight + maximum(stack.straight);
    StackResponse result{};
    if (total <= 0.f) return result;
    const float side = dot(geometric, light);
    for (unsigned index = 0; index < stack.count; ++index) {
        const auto& lobe = stack.lobes[index];
        const float cosine = dot(lobe.surface.normal, light);
        if (cosine * side <= 0.f) continue;
        const auto response = evaluate_bsdf(lobe.surface, view, light, boundary.eta(lobe.surface));
        const float weight = abs(cosine) * lobe.weight, probability = lobe.weight / total;
        result.all.cosine_value += response.value * weight;
        result.all.pdf += response.pdf * probability;
        if (!split_paths) continue;
        if (side > 0.f) {
            result.diffuse.cosine_value += response.diffuse * weight;
            result.glossy.cosine_value += response.glossy * weight;
            result.diffuse.pdf += response.diffuse_pdf * probability;
            result.glossy.pdf += response.glossy_pdf * probability;
        } else {
            auto& transmission = lobe.surface.kind == CadShaderClosureKind::Translucent ? result.diffuse : result.glossy;
            transmission.cosine_value += response.value * weight;
            transmission.pdf += response.pdf * probability;
        }
    }
    return result;
}

Vec direct(Vec point, Vec geometric, Vec view, const SurfaceStack& stack, const Boundary& boundary, bool continuation,
    LightMask receivers, Random& random, const CadShaderPath& path, unsigned& group, EmitterProposal& proposal,
    float continuation_probability=1.f) {
    if (!stack.count) return zero;
    const LightSample source = sample_light(scene.lighting,scene.geometry,scene.materials,point,receivers,random,path,&proposal);
    if(source.analytic!=absent)group=scene.lighting.lights[source.analytic].group;
    const bool split=scene.lighting.split_paths;
    if (source.pdf <= 1e-12f || (!split && maximum(source.radiance) <= 0.f)) return zero;
    const auto response = evaluate_stack(stack,geometric,view,source.direction,boundary,split);
    if (maximum(response.all.cosine_value) <= 0.f) return zero;
    if (!split) {
        const float mis=light_sample_weight(source,response.all.pdf*continuation_probability,continuation);
        return response.all.cosine_value*source.radiance*shadow_filter(point,geometric,source,path)*(mis/source.pdf);
    }
    auto contribution=[&](const StackBsdf& bsdf,WorldRay ray){
        const float mis=light_sample_weight(source,bsdf.pdf*continuation_probability,continuation);
        return bsdf.cosine_value*sampled_radiance(scene.lighting,source,ray)*(mis/source.pdf);
    };
    // Each continuous lobe competes with its own continuation PDF when a shader distinguishes these paths.
    const Vec light=dot(geometric,source.direction)<0.f
        ? contribution(response.diffuse,WorldRay::DiffuseTransmission)+contribution(response.glossy,WorldRay::Transmission)
        : contribution(response.diffuse,WorldRay::Diffuse)+contribution(response.glossy,WorldRay::Glossy);
    return maximum(light)>0.f ? light*shadow_filter(point,geometric,source,path) : zero;
}

struct ScatterChoice { Scatter scatter; const Surface* surface; bool straight; };

ScatterChoice scatter_stack(const SurfaceStack& stack, Vec geometric, Vec view, const Boundary& boundary, bool continuation, Random& random) {
    const float straight = maximum(stack.straight);
    const float total = (continuation ? stack.scattering_weight : 0.f) + straight;
    if (total <= 0.f) return {};
    if ((!continuation || !stack.count) && straight > 0.f) return {{-view, stack.straight, 1.f, false, true}, nullptr, true};
    const float pick = stack.count > 1 || straight > 0.f ? random.next() * total : 0.f;
    if (pick < straight) return {{-view, stack.straight * (total / straight), 1.f, false, true}, nullptr, true};
    unsigned index = 0;
    float running = straight + stack.lobes[0].weight;
    while (index + 1 < stack.count && pick >= running) running += stack.lobes[++index].weight;
    const auto& lobe = stack.lobes[index];
    Scatter selected = scatter_bsdf(lobe.surface, view, boundary.eta(lobe.surface), random);
    if (selected.pdf <= 0.f || (dot(geometric, selected.direction) < 0.f) != selected.transmitted) return {};
    if (selected.delta) selected.weight = selected.weight * total;
    else {
        const bool split=scene.lighting.split_paths;
        const auto response=evaluate_stack(stack,geometric,view,selected.direction,boundary,split);
        const auto& branch=!split ? response.all : selected.diffuse?response.diffuse:response.glossy;
        if (branch.pdf <= 1e-10f) return {};
        selected.weight = branch.cosine_value / branch.pdf;
        selected.pdf = branch.pdf;
    }
    return {selected, &lobe.surface, false};
}

struct Medium { unsigned id; float ior, distance; Vec attenuation; };
Vec attenuation(const Medium* media, unsigned count, float distance) {
    if (!count) return white;
    const Medium& volume = media[count - 1];
    return power(volume.attenuation, distance / volume.distance);
}

Vec absorption(const Medium* media,unsigned count) {
    if (!count) return zero;
    const Medium& medium=media[count-1];
    const Vec c=clamp(medium.attenuation,1e-5f,1.f);
    return Vec{-volume_log(c.x),-volume_log(c.y),-volume_log(c.z)}/medium.distance;
}

Vec volume_lighting(Vec point,Vec incoming,const VolumeSegment& event,bool continuation,Random& random,const CadShaderPath& path,
    unsigned& group,EmitterProposal& proposal) {
    const LightSample source=sample_light(scene.lighting,scene.geometry,scene.materials,point,event.receivers,random,path,&proposal);
    if(source.analytic!=absent)group=scene.lighting.lights[source.analytic].group;
    const Vec radiance=scene.lighting.split_paths?sampled_radiance(scene.lighting,source,WorldRay::Volume):source.radiance;
    if (source.pdf<=1e-12f||maximum(radiance)<=0.f) return zero;
    const float phase=phase_henyey_greenstein(dot(incoming,source.direction),event.anisotropy);
    const float mis=light_sample_weight(source,phase,continuation);
    return radiance*light_visibility(ray(point,source.direction),source.distance,source,path)*(phase*mis/source.pdf);
}

bool survive_path(Vec& throughput,unsigned depth,Random& random) {
    if (depth<3) return true;
    const float survival=clamp(maximum(throughput),.05f,.95f);
    if (random.next()>survival) return false;
    throughput=throughput/survival;
    return true;
}

float subsurface_strength(const SurfaceLobe& lobe,Vec view) {
    const auto& surface=lobe.surface;
    if(surface.subsurface_weight<=0.f||maximum(surface.base)<=0.f)return 0.f;
    const float fresnel=mix(square((surface.ior-1.f)/(surface.ior+1.f))*surface.specular,1.f,
        fifth(1.f-saturate(dot(view,surface.normal))));
    return lobe.weight*surface.subsurface_weight*(1.f-surface.transmission)*(1.f-surface.metallic)
        *(1.f-fresnel)*(1.f-.04f*surface.coat);
}

struct SubsurfaceExit { Vec point, normal, weight; unsigned face=absent; };

SubsurfaceExit subsurface_walk(const Surface& surface,Vec point,Vec normal,unsigned object,Random& random) {
    const unsigned channel=static_cast<unsigned>(random.next()*3.f);
    const float mean_free_path=surface.subsurface_distance[channel];
    const float albedo=surface.base[channel];
    if(mean_free_path<=0.f||albedo<=0.f)return {};
    Ray beam=surface_ray(point,normal,cosine_direction(-normal,random));
    for(unsigned step=0;step<64;++step){
        const float flight=-volume_log(max(1e-7f,1.f-random.next()))*mean_free_path;
        const Hit boundary=intersect(scene.geometry,beam,max(flight,1e-7f),0,false,object);
        if(boundary.face!=absent){
            if(!step)return {};
            const Vec outward=face_normal(scene.geometry,boundary.face);
            if(dot(outward,beam.direction)<=0.f)return {};
            Vec tint=channel==0?Vec{3.f,0,0}:channel==1?Vec{0,3.f,0}:Vec{0,0,3.f};
            return {beam.origin+beam.direction*boundary.distance,outward,tint,boundary.face};
        }
        if(random.next()>albedo)return {};
        const Vec direction=sample_volume_phase(beam.direction,0.f,random);
        beam=ray(beam.origin+beam.direction*flight,direction);
    }
    return {};
}

Vec linked_delta_emitters(const Ray& beam, const Hit& hit, LightMask receivers, LightMask& connected, const Medium* media, unsigned count,
    const CadShaderPath& path, Vec* passes, Vec throughput) {
    if (hit.face == absent) return zero;
    const LightMask candidates = face_links(scene.geometry, hit.face).blockers & ~(receivers | connected);
    if (!candidates) return zero;
    Vec result = zero;
    for (unsigned index = 0; index < scene.lighting.count; ++index) {
        const LightMask bit = light_bit(index);
        if (!(candidates & bit)) continue;
        const auto& lamp = scene.lighting.lights[index];
        if (!lamp.intensity || !lamp.casts_shadows) continue;
        const bool distant=lamp.kind==Sun;
        const float distance=distant?infinity:local_light_distance(lamp,beam);
        if (distance<=hit.distance||(!distant&&distance>=infinity)) continue;
        const Vec radiance=distant?sun_disk_emission(lamp,beam.direction):local_light_emission(scene.lighting,lamp,beam.origin,beam.direction);
        if (maximum(radiance)<=0.f) continue;
        const Vec filter = trace_shadow(beam, distance, bit,path);
        if (maximum(filter) <= 0.f) continue;
        const Vec contribution=radiance*attenuation(media,count,distance)*filter;
        result+=contribution;
        add_light_group(passes,lamp.group,throughput*contribution);
        connected |= bit;
    }
    return result;
}

Vec trace(Ray beam, unsigned bounces, Random& random, Vec* passes) {
    Vec result = zero, throughput = white;
    Vec previous_source = beam.origin;
    EmitterProposal proposal;
    Medium media[max_bounces + 1];
    unsigned medium_count = 0;
    LightMask previous_receivers = 0, connected_emitters = 0;
    float previous_pdf = 0.f, distance_since_scatter = 0.f;
    bool delta = true;
    CadShaderPath path;
    VolumeStack volumes;
    volumes.count=0;
    if (scene.volumes.active) volumes=scene.frame->orthographic?initial_volumes(scene.volumes,beam.origin):scene.camera_volumes;
    const unsigned segments=max_bounces+(scene.volumes.active?256u:64u);
    for (unsigned segment = 0; segment < segments; ++segment) {
        const Hit hit = intersect(scene.geometry, beam);
        const EmitterHit emitter=path.depth?intersect_emitters(scene.lighting,beam,hit.distance,delta,previous_receivers|connected_emitters)
            :EmitterHit{absent,hit.distance};
        if (emitter.light==absent&&path.depth&&delta&&scene.lighting.blocker_bits)
            result+=throughput*linked_delta_emitters(beam,hit,previous_receivers,connected_emitters,media,medium_count,path,passes,throughput);
        const bool continuation=path.depth<bounces;
        if (volumes.count && (emitter.distance<infinity||scene.volumes.world_material!=absent)) {
            const auto traveled=travel_volume(scene.volumes,volumes,beam,emitter.distance,absorption(media,medium_count),&random,path);
            result+=throughput*traveled.emission;
            throughput=throughput*traveled.weight;
            if (!finite(throughput)||maximum(throughput)<.00001f) break;
            if (traveled.collided) {
                const Vec point=beam.origin+beam.direction*traveled.distance;
                unsigned group=0;
                const Vec volume=throughput*volume_lighting(point,beam.direction,traveled,continuation,random,path,group,proposal);
                result+=volume;
                add_light_group(passes,group,volume);
                if (!continuation) break;
                const Vec direction=sample_volume_phase(beam.direction,traveled.anisotropy,random);
                previous_pdf=phase_henyey_greenstein(dot(beam.direction,direction),traveled.anisotropy);
                previous_receivers=traveled.receivers;
                previous_source=point;
                distance_since_scatter=0.f;
                connected_emitters=0;
                delta=false;
                path.ray=WorldRay::Volume;
                beam=ray(point,direction);
                if (!survive_path(throughput,++path.depth,random)) break;
                continue;
            }
        } else if (emitter.distance<infinity) {
            throughput=throughput*attenuation(media,medium_count,emitter.distance);
        }
        if (emitter.light!=absent) {
            const Light& lamp=scene.lighting.lights[emitter.light];
            const float mis=delta?1.f:heuristic(previous_pdf,local_light_pdf(scene.lighting,scene.size.faces,emitter.light,previous_source,
                beam.direction,distance_since_scatter+emitter.distance,previous_receivers,&proposal));
            const Vec contribution=throughput*local_light_emission(scene.lighting,lamp,previous_source,beam.direction)*mis;
            result+=contribution;
            add_light_group(passes,lamp.group,contribution);
            break;
        }
        if (hit.face == absent) {
            const float mis=delta?1.f:heuristic(previous_pdf,sky_pdf(scene.lighting,scene.size.faces,previous_source,beam.direction,
                previous_receivers,&proposal));
            result += throughput * sky_radiance(scene.lighting,beam.direction,path.ray) * mis;
            if (path.depth) result+=throughput*distant_light_emission(scene.lighting,scene.size.faces,beam.direction,previous_pdf,delta,
                previous_receivers|connected_emitters,path.ray,previous_source,passes,throughput,&proposal);
            break;
        }

        const auto& face=scene.geometry.faces[hit.face];
        const unsigned id=face.material;
        const LightMask receivers = face_links(scene.geometry,hit.face).receivers;
        const Vec point = beam.origin + beam.direction * hit.distance;
        const Vec outward = face_normal(scene.geometry, hit.face);
        const bool front = dot(outward, beam.direction) < 0.f;
        const Vec geometric = front ? outward : -outward;
        if (scene.programs[id].volume.flags & VolumeOnly) {
            cross_volume(scene.volumes,volumes,hit.face,front);
            distance_since_scatter+=hit.distance;
            beam=surface_ray(point,geometric,beam.direction);
            continue;
        }
        const Vec view = -beam.direction;
        path.length=distance_since_scatter+hit.distance;
        const SurfaceStack surfaces = evaluate_surfaces(scene.materials, id, point + scene.frame->world_origin,
            shading_normal(scene.geometry, hit, geometric), geometric, view, front,path);
        if (maximum(surfaces.emission) > 0.f) {
            const float mis=delta?1.f:heuristic(previous_pdf,emitter_pdf(scene.lighting,scene.size.faces,scene.lighting.count+hit.face,
                previous_source,face_area(scene.geometry,hit.face),distance_since_scatter+hit.distance,abs(dot(outward,view)),previous_receivers,&proposal));
            result+=throughput*surfaces.emission*mis;
        }

        unsigned match = medium_count;
        if (!front) {
            for (unsigned index = medium_count; index > 0; --index) if (media[index - 1].id == face.object) { match = index - 1; break; }
        }
        const Boundary boundary{medium_count ? media[medium_count - 1].ior : 1.f,
            match && match < medium_count ? media[match - 1].ior : 1.f, front, medium_count != 0};
        float subsurface=0.f;
        if(front&&!medium_count)for(unsigned index=0;index<surfaces.count;++index)
            subsurface+=subsurface_strength(surfaces.lobes[index],view);
        const float walk_probability=clamp(subsurface/(max(1.f,surfaces.scattering_weight)),0.f,.95f);
        const float local_probability=1.f-walk_probability;
        unsigned group=0;
        const Vec reflected=throughput*direct(point,geometric,view,surfaces,boundary,continuation,receivers,random,path,group,proposal,local_probability);
        result+=reflected;
        add_light_group(passes,group,reflected);
        if(walk_probability>0.f&&random.next()<walk_probability){
            float choice=random.next()*subsurface;
            const Surface* branch=nullptr;
            for(unsigned index=0;index<surfaces.count;++index){
                const auto& lobe=surfaces.lobes[index];
                const float strength=subsurface_strength(lobe,view);
                if(strength<=0.f)continue;
                branch=&lobe.surface;
                if(choice<strength)break;
                choice-=strength;
            }
            if(!branch)break;
            const auto exit=subsurface_walk(*branch,point,geometric,face.object,random);
            if(exit.face==absent)break;
            throughput=throughput*exit.weight*(subsurface/walk_probability);
            Surface diffuse{};
            diffuse.kind=CadShaderClosureKind::Diffuse;
            diffuse.base=white;diffuse.normal=exit.normal;diffuse.ior=1.f;
            SurfaceStack exit_stack{};
            exit_stack.lobes[0]={diffuse,1.f};
            exit_stack.count=1;exit_stack.scattering_weight=1.f;
            previous_receivers=face_links(scene.geometry,exit.face).receivers;
            group=0;
            const Vec scattered=throughput*direct(exit.point,exit.normal,exit.normal,exit_stack,{1.f,1.f,true,false},continuation,
                previous_receivers,random,path,group,proposal);
            result+=scattered;
            add_light_group(passes,group,scattered);
            if(!continuation||!survive_path(throughput,++path.depth,random))break;
            ++path.diffuse;path.ray=WorldRay::Diffuse;
            const Vec direction=cosine_direction(exit.normal,random);
            previous_pdf=saturate(dot(exit.normal,direction))/pi;
            previous_source=exit.point;
            distance_since_scatter=0.f;
            connected_emitters=0;
            delta=false;
            beam=surface_ray(exit.point,exit.normal,direction);
            continue;
        }
        const auto choice = scatter_stack(surfaces, geometric, view, boundary, continuation, random);
        const Scatter& scatter = choice.scatter;
        if (scatter.pdf <= 0.f) break;
        throughput = throughput * (scatter.weight/local_probability);
        if (!finite(throughput) || maximum(throughput) < .00001f) break;
        beam = surface_ray(point, geometric, scatter.direction);
        if (choice.straight) {
            if (scene.volumes.active) cross_volume(scene.volumes,volumes,hit.face,front);
            distance_since_scatter += hit.distance;
            ++path.transparent;
            continue;
        }
        distance_since_scatter = 0.f;
        previous_receivers = receivers;
        previous_source = point;
        connected_emitters = 0;
        if (scatter.transmitted) {
            const auto& surface = *choice.surface;
            if (scene.volumes.active) cross_volume(scene.volumes,volumes,hit.face,front);
            if (front && !scatter.diffuse) media[medium_count++] = {face.object, surface.ior, surface.attenuation_distance, surface.attenuation};
            else if (!front && match < medium_count) medium_count = match;
        }
        if (!survive_path(throughput,++path.depth,random)) break;
        previous_pdf = scatter.pdf*local_probability;
        delta = scatter.delta;
        path.ray=scatter.transmitted ? (delta?WorldRay::SingularTransmission:scatter.diffuse?WorldRay::DiffuseTransmission:WorldRay::Transmission)
            : delta?WorldRay::Singular:scatter.diffuse?WorldRay::Diffuse:WorldRay::Glossy;
        if (scatter.transmitted) ++path.transmission;
        if (scatter.diffuse) ++path.diffuse;
        else if (!scatter.transmitted) ++path.glossy;
    }
    const Vec bounded=finite(result)?clamp(result,0.f,1e6f):zero;
    if(passes&&(bounded.x!=result.x||bounded.y!=result.y||bounded.z!=result.z)){
        const auto ratio=[](float a,float b){return finite(b)&&b>0.f?a/b:0.f;};
        const Vec scale{ratio(bounded.x,result.x),ratio(bounded.y,result.y),ratio(bounded.z,result.z)};
        for(unsigned index=0;index<scene.size.light_groups;++index)passes[index]=finite(passes[index])?passes[index]*scale:zero;
    }
    return bounded;
}

Ray camera_ray(float x, float y) {
    const Sizes& size = scene.size;
    const Frame& frame = *scene.frame;
    const float tx = (2.f * x / size.width - 1.f) * frame.vertical_scale * size.width / size.height;
    const float ty = (1.f - 2.f * y / size.height) * frame.vertical_scale;
    const Vec displacement = frame.right * tx + frame.up * ty;
    return frame.orthographic ? ray(frame.eye + displacement, frame.forward) : ray(frame.eye, unit(frame.forward + displacement));
}

Hit guide_surface(Ray view) {
    float traveled=0.f;
    for (unsigned index=0;index<128;++index) {
        Hit hit=intersect(scene.geometry,view);
        if (hit.face==absent||!(scene.programs[scene.geometry.faces[hit.face].material].volume.flags & VolumeOnly)) {
            hit.distance+=traveled;
            return hit;
        }
        const Vec old=view.origin;
        view=surface_ray(old+view.direction*hit.distance,face_normal(scene.geometry,hit.face),view.direction);
        traveled+=dot(view.origin-old,view.direction);
    }
    return {infinity,0.f,0.f,absent};
}

void prepare_film_guide() {
    for (unsigned y = 0; y < scene.size.height; ++y) {
        for (unsigned x = 0; x < scene.size.width; ++x) {
            const Ray view = camera_ray(x + .5f, y + .5f);
            const Hit hit = guide_surface(view);
            auto& guide = scene.guide[y * scene.size.width + x];
            if (hit.face == absent) {
                guide = {zero, zero, 0.f, absent};
                continue;
            }
            const unsigned id = scene.geometry.faces[hit.face].material;
            const Vec outward = face_normal(scene.geometry, hit.face);
            const Vec geometric = dot(outward, view.direction) < 0.f ? outward : -outward;
            const Vec point = view.origin + view.direction * hit.distance + scene.frame->world_origin;
            const auto finish = evaluate_surfaces(scene.materials, id, point, shading_normal(scene.geometry, hit, geometric), geometric,
                -view.direction, dot(outward, view.direction) < 0.f,{WorldRay::Camera,false,hit.distance});
            guide = {finish.guide_normal, finish.guide_albedo, hit.distance, id};
        }
    }
    scene.guide_ready = true;
}
}
}

using namespace cad_trace;

unsigned cad_trace_abi() { return abi; }

bool cad_trace_allocate(unsigned vertices, unsigned faces, unsigned materials, unsigned lights, unsigned textures,
    unsigned texture_bytes, unsigned shader_instructions, unsigned world_width, unsigned world_height, unsigned width, unsigned height,
    unsigned denoise, unsigned link_profiles, unsigned ies_words, unsigned world_planes, unsigned adaptive, unsigned light_groups) {
    return allocate({vertices, faces, materials, lights, textures, texture_bytes, shader_instructions, world_width, world_height, width, height,
        denoise, link_profiles, ies_words, world_planes, adaptive, light_groups});
}

void* cad_trace_buffer(unsigned section) { return scene.allocated && section < section_count ? scene.buffers[section] : nullptr; }

bool cad_trace_build() {
    scene.ready = false;
    if (!scene.allocated || !valid_frame() || !valid_textures() || !valid_materials() || !valid_lights() || !valid_geometry() || !read_link_profiles()) return false;
    scene.lighting.split_paths = scene.frame->world_graph && world_lighting_depends_on_ray(*scene.frame);
    // A material later in the path may distinguish between coincident diffuse and glossy rays.
    for (unsigned id=0;id<scene.size.materials&&!scene.lighting.split_paths;++id) {
        const auto& program=scene.programs[id];
        for (unsigned index=0;index<program.count;++index)
            if (program.instructions[index].operation==CadShaderOp::LightPath) {
                scene.lighting.split_paths=true;
                break;
            }
    }
    build_linear_table(scene.linear);
    build_bvh(scene.geometry);
    scene.volumes.origin=scene.frame->world_origin;
    scene.volumes.world_material=scene.frame->world_volume?scene.frame->world_volume-1:absent;
    if(scene.volumes.world_material!=absent){
        const auto& world=scene.programs[scene.volumes.world_material].volume;
        if(!world.count||!(world.flags&VolumeOnly)||(world.flags&VolumeVarying))return false;
        for(unsigned i=0;i<scene.size.faces;++i){
            const auto& face=scene.geometry.faces[i];
            if(face.material==scene.volumes.world_material||face.interior()==scene.volumes.world_material)return false;
        }
    }
    build_volumes(scene.volumes,scene.size.materials);
    if (scene.volumes.active&&!scene.frame->orthographic) scene.camera_volumes=initial_volumes(scene.volumes,scene.frame->eye);
    build_lighting(scene.lighting, scene.geometry, scene.materials);
    for (unsigned index = 0; index < scene.size.width * scene.size.height; ++index) scene.film[index] = zero;
    auto* passes=static_cast<Vec*>(scene.buffers[LightGroupFilm]);
    for(unsigned index=0;index<scene.size.width*scene.size.height*scene.size.light_groups;++index)passes[index]=zero;
    scene.active_pixels = scene.size.width * scene.size.height;
    scene.traced = 0.0;
    if (scene.variance) for (unsigned index=0;index<scene.active_pixels;++index) scene.variance[index]={};
    scene.next_sample = scene.next_row = 0;
    scene.guide_ready = false;
    scene.ready = true;
    return true;
}

bool cad_trace_render_rows(unsigned sample, unsigned bounces, unsigned first_row, unsigned row_count) {
    if (!scene.ready || sample != scene.next_sample || first_row != scene.next_row || !row_count || row_count > scene.size.height - first_row
        || sample >= max_samples || bounces > max_bounces || ((sample || first_row) && bounces != scene.bounces)) return false;
    scene.bounces = bounces;
    constexpr unsigned converged = 0x80000000u;
    const unsigned pixels=scene.size.width*scene.size.height;
    auto* passes=static_cast<Vec*>(scene.buffers[LightGroupFilm]);
    for (unsigned y = first_row; y < first_row + row_count; ++y) {
        for (unsigned x = 0; x < scene.size.width; ++x) {
            const unsigned pixel = y * scene.size.width + x;
            PixelVariance* stats = scene.variance ? scene.variance + pixel : nullptr;
            if (stats && (stats->count & converged)) continue;
            Random random{hash(pixel * 0x9e3779b9u ^ hash(sample + 1u))};
            const float sample_x = x + random.next(), sample_y = y + random.next();
            Vec contributions[max_light_groups]{};
            const Vec radiance=trace(camera_ray(sample_x, sample_y),bounces,random,scene.size.light_groups?contributions:nullptr);
            ++scene.traced;
            Vec& pixel_film=scene.film[pixel];
            const unsigned count=stats?++stats->count:1;
            for(unsigned group=0;group<scene.size.light_groups;++group){
                Vec& channel=passes[group*pixels+pixel];
                if(stats)channel+=(contributions[group]-channel)/static_cast<float>(count);
                else channel+=contributions[group];
            }
            if (!stats) {
                pixel_film+=radiance;
                continue;
            }
            const Vec residual=radiance-pixel_film;
            pixel_film+=residual/static_cast<float>(count);
            stats->moment+=dot(residual,radiance-pixel_film);
            // A fixed warmup keeps rare first hits from ending the pilot at very low sample counts.
            if (count>=32 && count%8==0) {
                const float tolerance=.03f*max(.05f,luminance(pixel_film));
                if (stats->moment<=square(tolerance)*count*(count-1)) {
                    stats->count|=converged;
                    --scene.active_pixels;
                }
            }
        }
    }
    scene.next_row += row_count;
    if (scene.next_row == scene.size.height) { ++scene.next_sample; scene.next_row = 0; }
    return true;
}

double cad_trace_samples_traced() { return scene.ready ? scene.traced : 0.; }
unsigned cad_trace_active_pixels() { return scene.ready ? scene.active_pixels : 0u; }

static const Vec* denoise_pass(const Vec* source) {
    if (!scene.ready || !scene.size.denoise || !scene.next_sample || scene.next_row) return nullptr;
    if (!scene.guide_ready) prepare_film_guide();
    const float samples=scene.variance ? static_cast<float>(scene.traced / (scene.size.width*scene.size.height))
        : static_cast<float>(scene.next_sample);
    return filter_film(source,scene.guide,scene.filtered,scene.filter_scratch,scene.size.width,scene.size.height,
        samples,scene.variance!=nullptr,scene.size.light_groups?scene.film:nullptr);
}

const Vec* cad_trace_denoise() { return denoise_pass(scene.film); }

const Vec* cad_trace_denoise_group(unsigned group) {
    if(group>=scene.size.light_groups)return nullptr;
    const auto* passes=static_cast<const Vec*>(scene.buffers[LightGroupFilm]);
    return denoise_pass(passes+group*scene.size.width*scene.size.height);
}
