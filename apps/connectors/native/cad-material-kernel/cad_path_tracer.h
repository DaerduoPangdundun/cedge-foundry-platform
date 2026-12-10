#pragma once

#include "cad_material_kernel.h"
#include "cad_texture_pixels.h"
#include "cad_trace_math.h"
#include "cad_world_rays.h"

namespace cad_trace {
constexpr unsigned abi = 26;
constexpr unsigned max_light_groups = 8;
constexpr unsigned max_faces = 1000000;
constexpr unsigned max_vertices = 3000000;
constexpr unsigned max_materials = 1024;
constexpr unsigned max_world_disks = 4;
constexpr unsigned max_authored_lights = 64;
constexpr unsigned max_lights = max_authored_lights + 2 + max_world_disks;
constexpr unsigned max_textures = 192;
constexpr unsigned max_texture_bytes = CadTextureMaxBytes;
constexpr unsigned max_resolution = 4096;
constexpr unsigned max_pixels = 4096u * 2160u;
constexpr unsigned max_samples = 512;
constexpr unsigned max_bounces = 12;
constexpr unsigned absent = 0xffffffffu;

enum Section : unsigned { FrameData, Vertices, Faces, Materials, Lights, Textures, TextureBytes, ShaderInstructions, Environment, Film, LinkProfiles, IesPhotometry, LightGroupFilm };
enum LightType : unsigned { Point, Sun, Spot, Area };
enum LightFlags : unsigned { RoundEmitter = 1u, NormalizeAreaPower = 2u, WorldSunEmitter = 4u };
enum FinishFlags : unsigned { PresetPattern = 1u, ShaderComposition = 2u, Volumetric = 4u };

// These standard-layout packets are populated by the browser worker and validated before rendering.
struct WorldDisk { Vec direction; float radius; Vec irradiance[world_ray_count]; };
struct Frame {
    Vec eye, forward, right, up, world_origin;
    float vertical_scale, ambient, world_intensity, world_cos, world_sin;
    unsigned orthographic, world_background;
    unsigned world_graph = 0, world_disk_count = 0;
    unsigned world_plane[world_ray_count]{};
    WorldDisk world_disks[max_world_disks]{};
    unsigned world_volume = 0;
};
struct Vertex { Vec position, normal; };
struct Face {
    unsigned a, b, c, material, links, object;
    unsigned interior_material = absent;
    unsigned interior() const { return interior_material == absent ? material : interior_material; }
};
using LightMask = unsigned long long;
struct LightLinks { LightMask receivers, blockers; };
inline constexpr LightMask light_bit(unsigned index) { return index < max_authored_lights ? LightMask{1} << index : 0; }
struct Material {
    CadMaterialSurface surface;
    CadMaterialLayers layers;
    unsigned maps[ChannelCount];
    unsigned graph_images[CadShaderTextureLimit];
    unsigned graph_begin, graph_count;
    unsigned graph_outputs[ShaderOutputCount];
    unsigned flags;
    unsigned closure_count;
    CadShaderClosure closures[CadShaderClosureLimit];
    unsigned volume_count, volume_flags;
    CadVolumeClosure volumes[CadShaderClosureLimit];
};
struct Light {
    Vec position, direction, right, up, color;
    float intensity, range, cone_outer, cone_inner, width, height;
    unsigned kind, casts_shadows;
    unsigned flags = 0;
    float source_size = 0.f;
    unsigned ies_offset = absent;
    unsigned world_disk = absent;
    float beam_tangent = 0.f, beam_gain = 1.f;
    unsigned group = 0;
};
using Texture = CadTextureLayout;

static_assert(sizeof(Vec)==12 && sizeof(WorldDisk)==112 && sizeof(Frame)==580 && sizeof(Vertex)==24 && sizeof(Face)==28);
static_assert(sizeof(LightLinks)==16);
static_assert(sizeof(Material)==1264 && sizeof(Light)==120 && sizeof(Texture)==16);
}

extern "C" {
unsigned cad_trace_abi();
bool cad_trace_allocate(unsigned vertices, unsigned faces, unsigned materials, unsigned lights, unsigned textures,
    unsigned texture_bytes, unsigned shader_instructions, unsigned world_width, unsigned world_height, unsigned width, unsigned height,
    unsigned denoise = 0, unsigned link_profiles = 0, unsigned ies_words = 0, unsigned world_planes = 1,
    unsigned adaptive = 0, unsigned light_groups = 0);
void* cad_trace_buffer(unsigned section);
bool cad_trace_build();
bool cad_trace_render_rows(unsigned sample, unsigned bounces, unsigned first_row, unsigned row_count);
double cad_trace_samples_traced();
unsigned cad_trace_active_pixels();
const cad_trace::Vec* cad_trace_denoise();
const cad_trace::Vec* cad_trace_denoise_group(unsigned group);
}
