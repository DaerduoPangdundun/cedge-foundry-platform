#include "cad_shader_graph.h"
#include "cad_shader_voronoi.h"
#include "cad_trace_math.h"

namespace {
CadShaderInstruction instructions[CadShaderOpLimit];
unsigned outputs[ShaderOutputCount];
CadShaderClosure closures[CadShaderClosureLimit];
CadShaderInstruction active_instructions[CadShaderOpLimit];
unsigned active_slots[ShaderOutputCount];
CadShaderClosure active_closures[CadShaderClosureLimit];
CadShaderProgramView active;

using Op = CadShaderOp;
using Value = CadShaderValue;

float min(float a, float b) { return a < b ? a : b; }
float max(float a, float b) { return a > b ? a : b; }
float clamp(float v, float lo, float hi) { return min(max(v, lo), hi); }
float unit(float v) { return clamp(v, 0.f, 1.f); }
float abs_value(float v) { return v < 0.f ? -v : v; }
float lerp(float a, float b, float t) { return a * (1.f - t) + b * t; }
Value uniform(float v) { return {v, v, v, 1.f}; }
Value mix(Value a, Value b, float t) { return {lerp(a.x,b.x,t), lerp(a.y,b.y,t), lerp(a.z,b.z,t), lerp(a.w,b.w,t)}; }
Value bounded(Value v) { return {clamp(v.x,-1e6f,1e6f),clamp(v.y,-1e6f,1e6f),clamp(v.z,-1e6f,1e6f),clamp(v.w,0.f,1.f)}; }

unsigned projection_axis(Value normal) {
    const float x=abs_value(normal.x),y=abs_value(normal.y),z=abs_value(normal.z);
    if (x>=y && x>=z) return 0;
    return y>=z ? 1 : 2;
}

Value surface_uv(Value position, Value normal) {
    const unsigned axis=projection_axis(normal);
    return {axis==0 ? position.y : position.x,axis==2 ? position.y : position.z,0.f,0.f};
}

int floor_cell(float value) {
    const int integer = static_cast<int>(value);
    return value < integer ? integer - 1 : integer;
}

int wrapped_cell(int value) {
    const int remainder = value % 61;
    return remainder < 0 ? remainder + 61 : remainder;
}

float lattice(int x, int y, int z) {
    const int index = wrapped_cell(x) + 61 * wrapped_cell(y) + 3721 * wrapped_cell(z);
    const int seed = (index * 97 + 29) % 251;
    return ((seed * seed * 19 + 17) % 251) / 250.f;
}

float blend_curve(float x) { return x * x * (3.f - 2.f * x); }

float value_noise(float x, float y, float z) {
    const int ix = floor_cell(x), iy = floor_cell(y), iz = floor_cell(z);
    const float u = blend_curve(x - ix), v = blend_curve(y - iy), w = blend_curve(z - iz);
    return lerp(lerp(lerp(lattice(ix,iy,iz),lattice(ix+1,iy,iz),u),lerp(lattice(ix,iy+1,iz),lattice(ix+1,iy+1,iz),u),v),
        lerp(lerp(lattice(ix,iy,iz+1),lattice(ix+1,iy,iz+1),u),lerp(lattice(ix,iy+1,iz+1),lattice(ix+1,iy+1,iz+1),u),v),w);
}

cad_trace::Vec scaled_position(Value p, float scale) {
    return cad_trace::clamp(cad_trace::Vec{p.x,p.y,p.z} * clamp(scale, 0.f, 10000.f), -32760.f, 32760.f);
}

float noise(cad_trace::Vec p, float scale, float detail, float roughness) {
    auto position = scaled_position({p.x,p.y,p.z,0.f}, scale);
    float amplitude = 1.f, sum = 0.f, weight = 0.f;
    for (unsigned octave = 0; octave <= 4; ++octave) {
        const float blend = unit(detail + 1.f - octave);
        if (blend == 0.f) break;
        const float contribution = amplitude * blend;
        sum += value_noise(position.x,position.y,position.z) * contribution;
        weight += contribution;
        position = position * 2.f + cad_trace::Vec{11.5f,17.25f,5.75f};
        amplitude *= roughness;
    }
    return sum / weight;
}

float checker(Value coordinates, float scale) {
    const auto p = scaled_position(coordinates, scale) + cad_trace::Vec{1e-5f,1e-5f,1e-5f};
    return (floor_cell(p.x) + floor_cell(p.y) + floor_cell(p.z)) % 2 == 0 ? 0.f : 1.f;
}

float wave(Value coordinates, Value controls, Value noise_controls, const CadShaderInstruction& step) {
    using cad_trace::Vec;
    const Vec p = scaled_position(coordinates, controls.x);
    const unsigned direction = static_cast<unsigned>(step.y);
    float distance = p[direction];
    if (step.x == 1.f) {
        const Vec radial = {direction == 0 ? 0.f : p.x, direction == 1 ? 0.f : p.y, direction == 2 ? 0.f : p.z};
        distance = cad_trace::length(radial);
    } else if (direction == 3) {
        distance = (p.x + p.y + p.z) * .5773502691896258f;
    }
    float phase = distance * 20.f + clamp(controls.z,-10000.f,10000.f);
    const float distortion = clamp(controls.y,0.f,1000.f);
    if (distortion > 0.f) {
        const float modulation = noise(p,noise_controls.y,clamp(noise_controls.x,0.f,4.f),unit(noise_controls.z));
        phase += distortion * (2.f * modulation - 1.f);
    }
    const float cycle = cad_trace::fraction(phase * .15915494309189535f);
    if (step.z == 1.f) return cycle;
    if (step.z == 2.f) return 1.f - abs_value(2.f * cycle - 1.f);
    return unit(.5f - .5f * cad_trace::cosine(cycle * (2.f * cad_trace::pi)));
}

unsigned cell_key(int value) {
    return value < 0 ? static_cast<unsigned>(-value) * 2u + 1u : static_cast<unsigned>(value) * 2u;
}

Value brick(Value coordinates, Value dimensions, Value joint, const CadShaderInstruction& step) {
    const auto p = scaled_position(coordinates, dimensions.x);
    const float height = clamp(dimensions.z,.001f,100.f);
    const float y = p.y / height;
    const int row = floor_cell(y);
    const bool squash = row % static_cast<int>(step.w) == 0;
    const float width = max(.001f,clamp(dimensions.y,.001f,100.f) * (squash ? step.z : 1.f));
    const bool offset = row % static_cast<int>(step.y) == 0;
    const float x = p.x / width + (offset ? step.x : 0.f);
    const int column = floor_cell(x);
    const float u = x - column, v = y - row;
    const float edge = min(min(u,1.f-u)*width,min(v,1.f-v)*height);
    const float size = clamp(joint.x,0.f,1.f);
    const float softness = size * unit(joint.y);
    const float mortar = softness > 1e-8f ? 1.f - blend_curve(unit(1.f + (edge - size) / softness))
        : (edge < size ? 1.f : 0.f);
    const unsigned seed = cell_key(column) * 0x9e3779b9u ^ cell_key(row) * 0x85ebca6bu;
    const float variation = (cad_trace::hash(seed) >> 8) * (1.f / 16777215.f);
    return {mortar,unit(variation + clamp(joint.z,-1.f,1.f)),0.f,1.f};
}

float safe_divide(float a, float b) { return abs_value(b) < .000001f ? 0.f : a / b; }

Value rotate(Value a, unsigned axis, float cosine, float sine) {
    if (axis == 0) return {a.x, cosine*a.y-sine*a.z, sine*a.y+cosine*a.z, a.w};
    if (axis == 1) return {cosine*a.x+sine*a.z, a.y, -sine*a.x+cosine*a.z, a.w};
    return {cosine*a.x-sine*a.y, sine*a.x+cosine*a.y, a.z, a.w};
}

Value bump(Value heights,Value base,Value controls,const CadShaderInputs& input,float filter_width,bool invert) {
    const float strength=unit(controls.x), distance=clamp(controls.y,0.f,10.f);
    if (strength==0.f||distance==0.f||(heights.x==heights.y&&heights.x==heights.z)) return base;
    using cad_trace::Vec;
    const Vec normal{input.normal.x,input.normal.y,input.normal.z}, slope{base.x,base.y,base.z};
    const float factor=(invert?distance:-distance)/filter_width;
    const Vec relief=cad_trace::local_direction(normal,{(heights.y-heights.x)*factor,(heights.z-heights.x)*factor,0.f});
    const Vec tangent=slope-normal*dot(normal,slope);
    if (strength==1.f) {
        const Vec result=tangent+relief;
        return {result.x,result.y,result.z,0.f};
    }
    const Vec flat=cad_trace::unit(normal+tangent), raised=cad_trace::unit(normal+tangent+relief);
    const Vec blended=flat*(1.f-strength)+raised*strength;
    const Vec result=blended/max(1e-6f,dot(normal,blended))-normal;
    return {result.x,result.y,result.z,0.f};
}

float path_value(const CadShaderPath& path, CadLightPathSocket socket) {
    using cad_trace::WorldRay;
    const bool singular=path.ray==WorldRay::Singular||path.ray==WorldRay::SingularTransmission;
    const bool transmission=path.ray==WorldRay::Transmission||path.ray==WorldRay::SingularTransmission;
    const bool diffuse_transmission=path.ray==WorldRay::DiffuseTransmission;
    switch(socket) {
        case CadLightPathSocket::IsCamera: return path.ray==WorldRay::Camera;
        case CadLightPathSocket::IsShadow: return path.shadow;
        case CadLightPathSocket::IsDiffuse: return path.ray==WorldRay::Diffuse||diffuse_transmission;
        case CadLightPathSocket::IsGlossy: return path.ray==WorldRay::Glossy||singular||transmission;
        case CadLightPathSocket::IsSingular: return singular;
        case CadLightPathSocket::IsReflection: return path.ray==WorldRay::Diffuse||path.ray==WorldRay::Glossy||path.ray==WorldRay::Singular;
        case CadLightPathSocket::IsTransmission: return transmission||diffuse_transmission;
        case CadLightPathSocket::IsVolumeScatter: return path.ray==WorldRay::Volume;
        case CadLightPathSocket::RayLength: return path.length;
        case CadLightPathSocket::RayDepth: return static_cast<float>(path.depth);
        case CadLightPathSocket::DiffuseDepth: return static_cast<float>(path.diffuse);
        case CadLightPathSocket::GlossyDepth: return static_cast<float>(path.glossy);
        case CadLightPathSocket::TransparentDepth: return static_cast<float>(path.transparent);
        case CadLightPathSocket::TransmissionDepth: return static_cast<float>(path.transmission);
        case CadLightPathSocket::Count: break;
    }
    return 0.f;
}

Value execute(const CadShaderInstruction& step, const Value* registers, const CadShaderInputs& input,
    CadShaderSample sample, const void* context,CadVoronoiSample& voronoi) {
    // Texture indices and axis selectors share the operand fields with register indices.
    const auto a = [&] { return registers[step.a]; };
    const auto b = [&] { return registers[step.b]; };
    switch (step.operation) {
        case Op::Constant: return {step.x,step.y,step.z,step.w};
        case Op::Coordinate: return input.position;
        case Op::LightPath: return uniform(path_value(input.path,static_cast<CadLightPathSocket>(step.a)));
        case Op::Image: return sample(context,step.b,step.c!=0,a(),step.x==1.f ? Value{0.f,0.f,1.f,0.f} : input.weights);
        case Op::SurfaceUV: return surface_uv(a(),input.normal);
        case Op::Alpha: return uniform(a().w);
        case Op::Luminance: return uniform(a().x*.2126f+a().y*.7152f+a().z*.0722f);
        case Op::Add: return {a().x+b().x,a().y+b().y,a().z+b().z,1.f};
        case Op::Subtract: return {a().x-b().x,a().y-b().y,a().z-b().z,1.f};
        case Op::Multiply: return {a().x*b().x,a().y*b().y,a().z*b().z,1.f};
        case Op::Divide: return uniform(safe_divide(a().x,b().x));
        case Op::Minimum: return uniform(min(a().x,b().x));
        case Op::Maximum: return uniform(max(a().x,b().x));
        case Op::Less: return uniform(a().x<b().x?1.f:0.f);
        case Op::Greater: return uniform(a().x>b().x?1.f:0.f);
        case Op::Mix: return mix(a(),b(),unit(registers[step.c].x));
        case Op::Ramp: return mix(a(),b(),unit((registers[step.c].x-step.x)/step.y));
        case Op::Noise: return uniform(noise({a().x,a().y,a().z},b().x,static_cast<float>(step.c),step.x));
        case Op::Rotate: return rotate(a(),step.b,step.x,step.y);
        case Op::Normal: {
            const float strength=clamp(b().x,0.f,4.f);
            const float z=max(a().z*2.f-1.f,.2f);
            const float x=(a().x*2.f-1.f)*strength/z,y=(a().y*2.f-1.f)*strength/z;
            const auto weights = input.weights;
            return {x*(weights.y+weights.z),x*weights.x+y*weights.z,y*(weights.x+weights.y),0.f};
        }
        case Op::Saturate: return uniform(unit(a().x));
        case Op::Combine: return {a().x,b().x,registers[step.c].x,1.f};
        case Op::Component: return uniform(step.b == 0 ? a().x : step.b == 1 ? a().y : a().z);
        case Op::Checker: return uniform(checker(a(),b().x));
        case Op::Wave: return uniform(wave(a(),b(),registers[step.c],step));
        case Op::Brick: return brick(a(),b(),registers[step.c],step);
        case Op::Voronoi:
            voronoi=cad_shader_voronoi(a(),b(),registers[step.c],registers[static_cast<unsigned>(step.x)],
                static_cast<unsigned>(step.y),static_cast<unsigned>(step.z),static_cast<unsigned>(step.w));
            return uniform(voronoi.distance);
        case Op::VoronoiOutput:
            if (step.b==0) return voronoi.color;
            if (step.b==1) return {voronoi.position.x,voronoi.position.y,voronoi.position.z,0.f};
            return uniform(voronoi.position.w);
        case Op::BumpCoordinate: {
            const auto n=input.normal;
            const auto offset=cad_trace::local_direction({n.x,n.y,n.z},{step.x,step.y,0.f})/input.repeat_metres;
            return {input.position.x+offset.x,input.position.y+offset.y,input.position.z+offset.z,0.f};
        }
        case Op::Bump: return bump(a(),b(),registers[step.c],input,step.x,step.y!=0.f);
        case Op::Fresnel: {
            using namespace cad_trace;
            Vec normal{input.normal.x, input.normal.y, input.normal.z};
            if (step.b != CadShaderAbsent) {
                const auto value = b();
                const Vec slope{value.x, value.y, value.z};
                normal = cad_trace::unit(normal + slope - normal * dot(normal, slope));
            }
            const float ior = cad_trace::clamp(a().x, 1.f, 4.f);
            const float cosine = dot(normal, {input.view.x, input.view.y, input.view.z});
            return uniform(dielectric_fresnel(cosine, input.front ? 1.f / ior : ior));
        }
    }
    return {};
}

bool valid_number(float v) { return v >= -1e6f && v <= 1e6f; }
bool integer_between(float value, unsigned low, unsigned high) {
    return value >= low && value <= high && value == static_cast<unsigned>(value);
}

bool valid_instruction(const CadShaderInstruction* program,unsigned index,unsigned textures) {
    const auto& step=program[index];
    if (!valid_number(step.x)||!valid_number(step.y)||!valid_number(step.z)||!valid_number(step.w)) return false;
    if (step.operation==Op::Constant||step.operation==Op::Coordinate) return true;
    if (step.operation==Op::LightPath) return step.a<static_cast<unsigned>(CadLightPathSocket::Count);
    if (step.operation==Op::BumpCoordinate) return step.x>=0.f&&step.x<=64.f&&step.y>=0.f&&step.y<=64.f;
    if (step.a>=index) return false;
    switch (step.operation) {
        case Op::Image: return step.b<textures&&step.c<=1&&integer_between(step.x,0,1);
        case Op::Alpha: case Op::Luminance: case Op::Saturate: case Op::SurfaceUV: return true;
        case Op::Fresnel: return step.b == CadShaderAbsent || step.b < index;
        case Op::Rotate: return step.b<3;
        case Op::Component: return step.b<3;
        case Op::Noise: return step.b<index&&step.c<=4&&step.x>=0.f&&step.x<=1.f;
        case Op::Ramp: return step.b<index&&step.c<index&&step.y>=.0000001f;
        case Op::Mix: case Op::Combine: return step.b<index&&step.c<index;
        case Op::Wave: return step.b<index&&step.c<index&&integer_between(step.x,0,1)&&integer_between(step.y,0,3)&&integer_between(step.z,0,2);
        case Op::Brick: return step.b<index&&step.c<index&&step.x>=0.f&&step.x<=1.f&&integer_between(step.y,1,100)
            &&step.z>=.01f&&step.z<=10.f&&integer_between(step.w,1,100);
        case Op::Voronoi: return step.b<index&&step.c<index&&integer_between(step.x,0,index-1)
            &&integer_between(step.y,1,4)&&integer_between(step.z,0,4)&&integer_between(step.w,0,7);
        case Op::VoronoiOutput:
            // These projections read the sample computed by the preceding Voronoi instruction.
            return step.b<3&&index==step.a+step.b+1&&program[step.a].operation==Op::Voronoi
                &&(step.b==0||(program[index-1].operation==Op::VoronoiOutput&&program[index-1].a==step.a));
        case Op::Bump: return step.b<index&&step.c<index&&step.x>=.0001f&&step.x<=1.f&&integer_between(step.y,0,1);
        case Op::Add: case Op::Subtract: case Op::Multiply: case Op::Divide: case Op::Minimum:
        case Op::Maximum: case Op::Less: case Op::Greater: case Op::Normal: case Op::Checker: return step.b<index;
        default: return false;
    }
}

bool read_slots(const unsigned* slots, unsigned count, unsigned& mask) {
    mask = 0;
    for (unsigned slot=0;slot<ShaderOutputCount;++slot) {
        if (slots[slot]==CadShaderAbsent) continue;
        if (slots[slot]>=count) return false;
        mask|=1u<<slot;
    }
    return true;
}

CadVolumeClosure volume_slots[CadShaderClosureLimit], active_volume[CadShaderClosureLimit];

bool activate(unsigned count, unsigned image_count, const CadShaderClosure* branches, unsigned branch_count, CadVolumeProgram volume = {}) {
    cad_shader_reset();
    CadShaderProgramView view;
    if (!cad_shader_program_view(instructions, outputs, count, image_count, view, branches, branch_count, volume)) return false;
    for (unsigned index=0;index<count;++index) active_instructions[index]=instructions[index];
    if (!branches) for (unsigned slot=0;slot<ShaderOutputCount;++slot) active_slots[slot]=outputs[slot];
    for (unsigned index=0;index<branch_count;++index) active_closures[index]=branches[index];
    for (unsigned index=0;index<volume.count;++index) active_volume[index]=volume.closures[index];
    active = {active_instructions, branches ? nullptr : active_slots, count, view.mask, branches ? active_closures : nullptr, branch_count,
        {volume.closures ? active_volume : nullptr, volume.count, volume.flags}};
    return true;
}
}

void cad_shader_reset() { active = {}; }
const CadShaderProgramView& cad_shader_preview_program() { return active; }
CadShaderValue cad_shader_tangent_displacement(CadShaderValue offset, CadShaderValue normal) {
    using namespace cad_trace;
    const unsigned axis=projection_axis(normal);
    const Vec n{normal.x,normal.y,normal.z};
    const Vec u=axis==0 ? Vec{0.f,1.f,0.f} : Vec{1.f,0.f,0.f};
    const Vec v=axis==2 ? Vec{0.f,1.f,0.f} : Vec{0.f,0.f,1.f};
    Vec tangent=cad_trace::unit(cross(v,n));
    if (dot(tangent,u)<0.f) tangent=-tangent;
    Vec bitangent=cross(n,tangent);
    if (dot(bitangent,v)<0.f) bitangent=-bitangent;
    const Vec moved=tangent*offset.x+n*offset.y+bitangent*offset.z;
    return {moved.x,moved.y,moved.z,0.f};
}
CadShaderInstruction* cad_material_graph_program() { return instructions; }
unsigned* cad_material_graph_outputs() { return outputs; }
CadShaderClosure* cad_material_graph_closures() { return closures; }
CadVolumeClosure* cad_material_graph_volume() { return volume_slots; }

bool cad_shader_instructions_valid(const CadShaderInstruction* program, unsigned count, unsigned image_count) {
    if (!program || !count || count > CadShaderOpLimit || image_count > CadShaderTextureLimit) return false;
    for (unsigned index=0; index<count; ++index) if (!valid_instruction(program,index,image_count)) return false;
    return true;
}

bool cad_shader_program_view(const CadShaderInstruction* program, const unsigned* slots, unsigned count,
    unsigned image_count, CadShaderProgramView& view, const CadShaderClosure* branches, unsigned branch_count, CadVolumeProgram volume) {
    view = {};
    if (!cad_shader_instructions_valid(program,count,image_count) || branch_count > CadShaderClosureLimit
        || (branch_count && !branches) || volume.count > CadShaderClosureLimit || (volume.count && !volume.closures)
        || (volume.flags & ~(VolumeOnly | VolumeVarying | VolumePathDependent)) || (volume.flags && !volume.closures)) return false;
    unsigned mask = 0;
    if (!branches && (!slots || !read_slots(slots, count, mask) || (!mask && !volume.closures))) return false;
    if ((volume.flags & VolumeOnly) && (branches || mask)) return false;
    for (unsigned index = 0; index < branch_count; ++index) {
        const auto& branch = branches[index];
        unsigned ignored;
        if (branch.kind > CadShaderClosureKind::Translucent || branch.weight >= count || !read_slots(branch.outputs, count, ignored)) return false;
    }
    for (unsigned index=0;index<volume.count;++index) {
        const auto& layer=volume.closures[index];
        if (layer.kind>CadVolumeKind::Emission || layer.weight>=count) return false;
        for (unsigned output:layer.outputs) if (output!=CadShaderAbsent && output>=count) return false;
    }
    view = {program, branches ? nullptr : slots, count, mask, branches, branch_count, volume};
    return true;
}

bool cad_material_graph_activate(unsigned count, unsigned image_count) { return activate(count, image_count, nullptr, 0); }
bool cad_material_graph_activate_composition(unsigned count, unsigned image_count, unsigned branch_count) {
    return activate(count, image_count, closures, branch_count);
}
bool cad_material_graph_activate_volume(unsigned count, unsigned image_count, unsigned branch_count,
    unsigned volume_count, unsigned flags, bool composed) {
    return activate(count,image_count,composed?closures:nullptr,branch_count,{volume_slots,volume_count,flags});
}

void cad_shader_registers(const CadShaderProgramView& view, const CadShaderInputs& inputs,
    CadShaderSample sample, const void* context, CadShaderRegisters& registers) {
    CadVoronoiSample voronoi{};
    for (unsigned index = 0; index < view.count; ++index)
        registers.values[index] = bounded(execute(view.instructions[index], registers.values, inputs, sample, context,voronoi));
}

CadShaderResult cad_shader_results(const unsigned* slots, const CadShaderRegisters& registers) {
    CadShaderResult result{};
    if (slots) for (unsigned slot = 0; slot < ShaderOutputCount; ++slot) if (slots[slot] != CadShaderAbsent) {
        result.mask |= 1u << slot;
        result.values[slot] = registers.values[slots[slot]];
    }
    return result;
}

