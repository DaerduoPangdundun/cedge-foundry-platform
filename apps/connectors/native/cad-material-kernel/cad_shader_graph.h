#pragma once

#include "cad_world_rays.h"

// The JavaScript compiler and WebGL emitter share this register program with the native preview.
enum class CadShaderOp : unsigned {
    Constant, Coordinate, Image, Alpha, Luminance, Add, Subtract, Multiply, Divide, Minimum, Maximum,
    Less, Greater, Mix, Ramp, Noise, Rotate, Normal, Saturate, Fresnel,
    Combine, Component, Checker, Wave, Brick,
    Voronoi, VoronoiOutput, BumpCoordinate, Bump, SurfaceUV, LightPath,
};

// The JavaScript compiler stores this socket index in the first operand.
enum class CadLightPathSocket : unsigned {
    IsCamera, IsShadow, IsDiffuse, IsGlossy, IsSingular, IsReflection, IsTransmission, IsVolumeScatter,
    RayLength, RayDepth, DiffuseDepth, GlossyDepth, TransparentDepth, TransmissionDepth, Count,
};

struct CadShaderPath {
    cad_trace::WorldRay ray = cad_trace::WorldRay::Camera;
    bool shadow = false;
    float length = 0.f;
    unsigned depth = 0, diffuse = 0, glossy = 0, transparent = 0, transmission = 0;
};

enum CadShaderOutput : unsigned {
    ShaderColor, ShaderRoughness, ShaderMetallic, ShaderOpacity, ShaderNormal,
    ShaderEmissionColor, ShaderEmissionStrength, ShaderTransmission, ShaderThickness, ShaderCoat,
    ShaderCoatRoughness, ShaderSheen, ShaderSheenColor, ShaderSheenRoughness, ShaderIor,
    ShaderAnisotropy, ShaderAnisotropyRotation, ShaderTangent, ShaderFilmThickness, ShaderFilmIor, ShaderOutputCount,
};

constexpr unsigned CadShaderTextureLimit = 8;
constexpr unsigned CadShaderOpLimit = 256;
constexpr unsigned CadShaderClosureLimit = 8;
constexpr unsigned CadShaderAbsent = 0xffffffffu;

struct CadShaderInstruction {
    CadShaderOp operation;
    unsigned a, b, c;
    float x, y, z, w;
};
static_assert(sizeof(CadShaderInstruction) == 32);

struct CadShaderValue { float x, y, z, w; };
enum class CadShaderClosureKind : unsigned { Principled, Diffuse, Glossy, Glass, Emission, Transparent, Translucent };
struct CadShaderClosure {
    CadShaderClosureKind kind;
    unsigned weight;
    unsigned outputs[ShaderOutputCount];
};
static_assert(sizeof(CadShaderClosure) == (2 + ShaderOutputCount) * sizeof(unsigned));

enum class CadVolumeKind : unsigned { Scatter, Absorption, Principled, Emission };
enum CadVolumeOutput : unsigned { VolumeColor, VolumeDensity, VolumeAnisotropy, VolumeAbsorptionColor,
    VolumeEmissionColor, VolumeEmissionStrength, VolumeOutputCount };
enum CadVolumeFlags : unsigned { VolumeOnly = 1u, VolumeVarying = 2u, VolumePathDependent = 4u };
struct CadVolumeClosure {
    CadVolumeKind kind;
    unsigned weight;
    unsigned outputs[VolumeOutputCount];
};
struct CadVolumeProgram {
    const CadVolumeClosure* closures;
    unsigned count, flags;
};
static_assert(sizeof(CadVolumeClosure) == (VolumeOutputCount + 2) * sizeof(unsigned));

struct CadShaderInputs {
    CadShaderValue position, weights;
    CadShaderValue normal{0.f, 0.f, 1.f, 0.f};
    CadShaderValue view{0.f, 0.f, 1.f, 0.f};
    bool front = true;
    float repeat_metres = 1.f;
    CadShaderPath path{};
};
struct CadShaderRegisters { CadShaderValue values[CadShaderOpLimit]; };
struct CadShaderResult {
    unsigned mask;
    CadShaderValue values[ShaderOutputCount];
    bool has(CadShaderOutput output) const { return (mask & (1u << output)) != 0; }
};

using CadShaderSample = CadShaderValue (*)(const void* context, unsigned index, bool color, CadShaderValue position, CadShaderValue weights);

struct CadShaderProgramView {
    const CadShaderInstruction* instructions;
    const unsigned* outputs;
    unsigned count;
    unsigned mask;
    const CadShaderClosure* closures;
    unsigned closure_count;
    CadVolumeProgram volume;
};

bool cad_shader_program_view(const CadShaderInstruction* program, const unsigned* outputs, unsigned count,
    unsigned image_count, CadShaderProgramView& view, const CadShaderClosure* closures = nullptr, unsigned closure_count = 0,
    CadVolumeProgram volume = {});
bool cad_shader_instructions_valid(const CadShaderInstruction* program, unsigned count, unsigned image_count);
void cad_shader_registers(const CadShaderProgramView& view, const CadShaderInputs& inputs,
    CadShaderSample sample, const void* context, CadShaderRegisters& registers);
CadShaderResult cad_shader_results(const unsigned* outputs, const CadShaderRegisters& registers);
CadShaderValue cad_shader_tangent_displacement(CadShaderValue offset, CadShaderValue normal);

void cad_shader_reset();
const CadShaderProgramView& cad_shader_preview_program();

extern "C" {
CadShaderInstruction* cad_material_graph_program();
unsigned* cad_material_graph_outputs();
CadShaderClosure* cad_material_graph_closures();
bool cad_material_graph_activate(unsigned count, unsigned image_count);
bool cad_material_graph_activate_composition(unsigned count, unsigned image_count, unsigned closure_count);
CadVolumeClosure* cad_material_graph_volume();
bool cad_material_graph_activate_volume(unsigned count, unsigned image_count, unsigned closure_count,
    unsigned volume_count, unsigned flags, bool composed);
}
