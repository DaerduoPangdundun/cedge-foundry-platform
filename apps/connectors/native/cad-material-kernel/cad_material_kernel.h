#pragma once

#include "cad_shader_graph.h"

// The ABI uses scalar arguments and fixed-size buffers shared with the browser.
// Textures are RGBA8 or scene-linear RGBA32F with row zero at v=0.
enum CadMaterialChannel { BaseColor, Roughness, Metallic, Normal, Opacity, ChannelCount };
enum CadMaterialDisplacementMode : unsigned { DisplaceHeight, DisplaceVector, DisplaceTangentVector };
constexpr unsigned CadMaterialPreviewLimit = 256;
constexpr unsigned CadMaterialTextureSlots = ChannelCount + CadShaderTextureLimit;

struct CadMaterialSurface {
    float red, green, blue;
    float roughness, metallic, opacity, repeat_metres, normal_strength;
    unsigned channels;
};

static_assert(sizeof(float) == 4 && sizeof(unsigned) == 4 && sizeof(CadMaterialSurface) == 36);

struct CadMaterialLayers {
    float emission_red, emission_green, emission_blue, emission_strength;
    float transmission, ior, thickness;
    float attenuation_red, attenuation_green, attenuation_blue, attenuation_distance;
    float coat, coat_roughness;
    float sheen_red, sheen_green, sheen_blue, sheen, sheen_roughness, specular_intensity;
    float anisotropy = 0.f, anisotropy_rotation = 0.f;
    float film_thickness = 0.f, film_ior = 1.33f;
    float subsurface_weight = 0.f, subsurface_scale = .01f;
    float subsurface_radius_red = 1.f, subsurface_radius_green = .35f, subsurface_radius_blue = .2f;
};

static_assert(sizeof(CadMaterialLayers) == 112);

extern "C" {
unsigned cad_material_abi();
bool cad_material_displacement_prepare(unsigned count, unsigned image_count, unsigned offset, unsigned normal, unsigned mode = DisplaceHeight);
float* cad_material_displacement_buffer();
bool cad_material_displace(unsigned count, float repeat_metres);
const CadMaterialSurface* cad_material_compile(unsigned srgb, float roughness, float metallic,
    float opacity, float repeat_metres, float normal_strength, unsigned channels);
const CadMaterialLayers* cad_material_compile_layers(unsigned emission_rgb, float emission_strength, float transmission,
    float ior, float thickness, unsigned attenuation_rgb, float attenuation_distance, float coat, float coat_roughness,
    unsigned sheen_rgb, float sheen, float sheen_roughness, float specular_intensity, float anisotropy = 0.f, float anisotropy_rotation = 0.f,
    float film_thickness = 0.f,float film_ior = 1.33f,float subsurface_weight = 0.f,float subsurface_scale = .01f,
    float subsurface_radius_red = 1.f,float subsurface_radius_green = .35f,float subsurface_radius_blue = .2f);
unsigned char* cad_material_texture_buffer(unsigned bytes);
bool cad_material_bind(unsigned channel, unsigned width, unsigned height, unsigned format, unsigned offset);
const unsigned char* cad_material_preview(unsigned size, float yaw_cos, float yaw_sin,
    float pitch_cos, float pitch_sin);
}
