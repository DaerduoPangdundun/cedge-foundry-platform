#include "cad_material_kernel.h"
#include "cad_shader_voronoi.h"
#include "cad_texture_pixels.h"

#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <vector>

namespace {
constexpr unsigned size = 96;
constexpr unsigned center = (size * (size / 2) + size / 2) * 4;

std::vector<unsigned char> render() {
    const auto* result = cad_material_preview(size, 1.f, 0.f, 1.f, 0.f);
    return result ? std::vector<unsigned char>(result, result + size * size * 4) : std::vector<unsigned char>{};
}

bool verify() {
    if (cad_material_abi() != 15 || cad_material_preview(8, 1, 0, 1, 0)) return false;
    if (cad_material_compile(0xffffff, std::numeric_limits<float>::quiet_NaN(), 0, 1, 1, 1, 0)
        || cad_material_compile(0xffffff, .4f, 0, 1, 0, 1, 0)
        || cad_material_compile(0xffffff, .4f, 0, 1, 1, 1, 1u << ChannelCount)) return false;
    const auto* surface = cad_material_compile(0x804020, .45f, 0, 1, 1, 1, 0);
    if (!surface || std::abs(surface->red - .21586f) > .0001f || surface->roughness != .45f) return false;
    const auto brown = render();
    if (brown.empty() || brown[center] <= brown[center + 2] || brown[center + 3] != 255) return false;
    const auto* glow = cad_material_compile_layers(0x0050ff, 3, 0, 1.5f, .05f, 0xffffff, 1, 0, .1f, 0xffffff, 0, .35f, 1);
    if (!glow || glow->emission_blue < .999f || render()[center + 2] <= brown[center + 2]) return false;
    cad_material_compile(0x804020, .45f, 0, 1, 1, 1, 0);
    if (render() != brown) return false;
    const auto* glass = cad_material_compile_layers(0xffffff, 0, 1, 1.52f, .25f, 0x409aff, .3f, .5f, .1f, 0xffffff, .2f, .35f, 1);
    if (!glass || glass->transmission != 1.f || render() == brown) return false;

    cad_material_compile(0x804020, .13f, 1, 1, 1, 1, 0);
    if (render() == brown) return false;
    cad_material_compile(0xffffff, .45f, 0, 1, 1, 1, 1u << BaseColor);
    unsigned char* texel = cad_material_texture_buffer(8);
    if (!texel || cad_material_bind(CadMaterialTextureSlots, 1, 1, CadTextureRgba8, 0)
        || cad_material_bind(BaseColor, 2049, 1, CadTextureRgba8, 0)) return false;
    const unsigned char blue[] = {8, 65, 242, 255};
    std::copy_n(blue, 4, texel);
    if (!cad_material_bind(BaseColor, 1, 1, CadTextureRgba8, 0)) return false;
    const auto painted = render();
    if (painted[center + 2] <= painted[center] * 1.5f) return false;

    cad_material_compile(0xffffff, .45f, 0, 1, 1, 1, (1u << BaseColor) | (1u << Opacity));
    std::fill_n(texel + 4, 4, 0);
    if (!cad_material_bind(Opacity, 1, 1, CadTextureRgba8, 4)) return false;
    const auto masked = render();
    cad_material_compile(0xffffff, .45f, 0, 0, 1, 1, 0);
    if (masked != render() || painted == masked) return false;

    cad_material_compile(0xffffff, .45f, 0, 1, 1, 1, 0);
    const auto unlinked=render();
    using Op=CadShaderOp;
    auto* graph=cad_material_graph_program();
    graph[0]={Op::Coordinate,0,0,0,0,0,0,0};
    graph[1]={Op::Image,0,0,1,0,0,0,0};
    graph[2]={Op::Alpha,1,0,0,0,0,0,0};
    graph[3]={Op::Constant,0,0,0,2,2,2,1};
    graph[4]={Op::Noise,0,3,2,.55f,0,0,0};
    graph[5]={Op::Constant,0,0,0,.24f,.02f,0,1};
    graph[6]={Op::Mix,1,5,4,0,0,0,0};
    auto* sockets=cad_material_graph_outputs();
    std::fill_n(sockets,ShaderOutputCount,CadShaderAbsent);
    sockets[ShaderColor]=6;
    sockets[ShaderOpacity]=2;
    if (!cad_material_bind(ChannelCount, 1, 1, CadTextureRgba8, 0) || !cad_material_graph_activate(7,1)) return false;
    const auto layered=render();
    if (layered==unlinked) return false;
    graph[6].a=6;
    if (render()!=layered||cad_material_graph_activate(7,1)) return false;
    return render()==unlinked;
}

bool verify_composition() {
    cad_material_compile(0xffffff, .45f, 0, 1, 1, 1, 0);
    using Op=CadShaderOp;
    using Kind=CadShaderClosureKind;
    auto* operations=cad_material_graph_program();
    operations[0]={Op::Constant,0,0,0,.7f,.7f,.7f,1.f};
    operations[1]={Op::Constant,0,0,0,.3f,.3f,.3f,1.f};
    operations[2]={Op::Constant,0,0,0,1.f,0.f,0.f,1.f};
    operations[3]={Op::Constant,0,0,0,0.f,0.f,1.f,1.f};
    auto* closures=cad_material_graph_closures();
    for (unsigned index=0;index<2;++index) {
        closures[index].kind=Kind::Emission;
        closures[index].weight=index;
        std::fill_n(closures[index].outputs,ShaderOutputCount,CadShaderAbsent);
        closures[index].outputs[ShaderEmissionColor]=index+2;
    }
    if (!cad_material_graph_activate_composition(4,0,2)) return false;
    const auto red_mix=render();
    if (red_mix.empty() || red_mix[center] <= red_mix[center+2] || red_mix[center+2] == 0) return false;
    std::swap(closures[0].weight,closures[1].weight);
    if (render()!=red_mix||!cad_material_graph_activate_composition(4,0,2)) return false;
    const auto blue_mix=render();
    if (blue_mix.empty() || blue_mix[center+2] != red_mix[center] || blue_mix[center] != red_mix[center+2]) return false;
    closures[0].weight=4;
    return !cad_material_graph_activate_composition(4,0,2);
}

bool verify_volume() {
    if(!cad_material_compile(0xffffff,.45f,0,1,1,1,0))return false;
    auto* graph=cad_material_graph_program();
    graph[0]={CadShaderOp::Constant,0,0,0,1.f,1.f,1.f,1.f};
    graph[1]={CadShaderOp::Constant,0,0,0,.06f,.18f,.92f,1.f};
    graph[2]={CadShaderOp::Constant,0,0,0,1.2f,1.2f,1.2f,1.f};
    std::fill_n(cad_material_graph_outputs(),ShaderOutputCount,CadShaderAbsent);
    if(!cad_material_graph_activate_volume(3,0,0,0,VolumeOnly,false))return false;
    const auto clear=render();
    auto* layer=cad_material_graph_volume();
    layer->kind=CadVolumeKind::Absorption;
    layer->weight=0;
    std::fill_n(layer->outputs,VolumeOutputCount,CadShaderAbsent);
    layer->outputs[VolumeColor]=1;
    layer->outputs[VolumeDensity]=2;
    if(!cad_material_graph_activate_volume(3,0,0,1,VolumeOnly,false))return false;
    const auto dyed=render();
    if(dyed.empty()||clear.empty()||dyed[center]>=clear[center]*.75f||dyed[center+2]<clear[center+2]*.85f)return false;
    layer->outputs[VolumeDensity]=3;
    return !cad_material_graph_activate_volume(3,0,0,1,VolumeOnly,false);
}

bool verify_procedural_textures() {
    using Op = CadShaderOp;
    CadShaderInstruction graph[] = {
        {Op::Coordinate,0,0,0,0.f,0.f,0.f,0.f},
        {Op::Constant,0,0,0,1.f,1.f,1.f,1.f},
        {Op::Checker,0,1,0,0.f,0.f,0.f,0.f},
        {Op::Constant,0,0,0,1.f,0.f,0.f,1.f},
        {Op::Constant,0,0,0,1.5f,1.7f,.5f,1.f},
        {Op::Wave,0,3,4,0.f,0.f,0.f,0.f},
        {Op::Constant,0,0,0,1.f,.5f,.25f,1.f},
        {Op::Constant,0,0,0,.03f,.5f,0.f,1.f},
        {Op::Brick,0,6,7,.5f,2.f,1.f,2.f},
        {Op::Component,8,1,0,0.f,0.f,0.f,0.f},
    };
    unsigned outputs[ShaderOutputCount];
    std::fill_n(outputs,ShaderOutputCount,CadShaderAbsent);
    outputs[ShaderColor] = 9;
    auto prepare = [&](CadShaderProgramView& view) { return cad_shader_program_view(graph,outputs,10,0,view); };
    CadShaderProgramView view{};
    if (!prepare(view)) return false;
    auto at = [&](float x, float y, float z, unsigned index) {
        CadShaderRegisters registers{};
        cad_shader_registers(view,{{x,y,z,0.f},{0.f,0.f,1.f,0.f}},nullptr,nullptr,registers);
        return registers.values[index].x;
    };
    if (at(-.25f,.25f,.25f,2) != 1.f || at(-1.25f,.25f,.25f,2) != 0.f) return false;
    if (at(-.25f,.25f,.999999f,2) != at(-.25f,.25f,1.000001f,2)) return false;
    constexpr float half_wave = .1570796327f;
    if (at(0.f,0.f,0.f,5) > .001f || at(half_wave,0.f,0.f,5) < .999f) return false;
    graph[5].x = 1.f;
    graph[5].y = 2.f;
    if (at(0.f,0.f,half_wave,5) > .001f || at(half_wave,0.f,0.f,5) < .999f) return false;
    graph[5].y = 3.f;
    graph[5].z = 2.f;
    if (std::abs(at(0.f,0.f,half_wave*.5f,5) - .5f) > .001f) return false;
    graph[5].z = 1.f;
    if (std::abs(at(0.f,0.f,half_wave*.5f,5) - .25f) > .001f) return false;
    graph[3].z = half_wave * 20.f;
    if (std::abs(at(0.f,0.f,half_wave*.5f,5) - .75f) > .001f) return false;
    const float undistorted = at(.11f,.23f,-.07f,5);
    graph[3].y = 5.f;
    if (std::abs(at(.11f,.23f,-.07f,5) - undistorted) < .01f) return false;

    if (at(.25f,.125f,0.f,8) != 1.f || at(.25f,.375f,0.f,8) != 0.f || at(.25f,-.375f,0.f,8) != 1.f) return false;
    if (std::abs(at(.275f,.125f,0.f,8) - .25926f) > .001f || at(.35f,.125f,0.f,9) == at(.85f,.125f,0.f,9)) return false;
    graph[8].z = .5f;
    if (at(.125f,.125f,0.f,8) != 1.f || at(.125f,.375f,0.f,8) != 0.f) return false;
    graph[7].x = 0.f;
    graph[7].z = -1.f;
    if (at(.125f,.125f,0.f,8) != 0.f || at(.125f,.125f,0.f,9) != 0.f) return false;
    graph[7].z = 1.f;
    if (at(.125f,.125f,0.f,9) != 1.f) return false;
    graph[8].y = 0.f;
    if (prepare(view)) return false;
    graph[8].y = 2.f;
    graph[5].z = 1.5f;
    return !prepare(view);
}

bool verify_voronoi() {
    const CadShaderValue zero{}, fractal{0.f,.5f,2.f,0.f}, shape{1.f,.5f,0.f,0.f};
    const CadShaderValue domain{1.f,-.2f,0.f,0.f};
    const auto f1=cad_shader_voronoi(zero,domain,fractal,shape,1,0,0);
    const auto f2=cad_shader_voronoi(zero,domain,fractal,shape,1,1,0);
    const auto edge=cad_shader_voronoi(zero,domain,fractal,shape,1,3,0);
    const auto radius=cad_shader_voronoi(zero,domain,fractal,shape,1,4,0);
    const auto near=[](float a,float b){ return std::abs(a-b)<.0001f; };
    if (!near(f1.distance,.2f)||!near(f2.distance,.8f)||!near(f1.position.w,0.f)||!near(f2.position.w,-1.f)
        ||!near(edge.distance,.3f)||!near(radius.distance,.5f)||near(f1.color.x,f2.color.x)) return false;
    const auto smooth=cad_shader_voronoi(zero,{1.f,.5f,0.f,0.f},fractal,shape,1,2,0);
    if (!near(smooth.distance,.375f)||!near(smooth.position.w,.5f)) return false;
    const auto layered=cad_shader_voronoi(zero,{1.f,.2f,0.f,0.f},{.5f,.6f,2.f,0.f},shape,1,0,4);
    if (!near(layered.distance,.32f/.65f)) return false;
    const auto four=cad_shader_voronoi({.26f,.17f,.38f,0.f},{1.f,-.72f,0.f,0.f},fractal,shape,4,0,5);
    if (!near(four.distance,.545f)||!near(four.position.w,-1.f)) return false;
    const auto two=cad_shader_voronoi({.2f,.3f,12.f,0.f},domain,fractal,shape,2,0,3);
    return near(two.distance,.5f+2.f*std::sqrt(.06f));
}

bool verify_bump() {
    using Op = CadShaderOp;
    CadShaderInstruction graph[] = {
        {Op::Coordinate,0,0,0,0.f,0.f,0.f,0.f},
        {Op::BumpCoordinate,0,0,0,.02f,0.f,0.f,0.f},
        {Op::BumpCoordinate,0,0,0,0.f,.02f,0.f,0.f},
        {Op::Component,0,0,0,0.f,0.f,0.f,0.f},
        {Op::Component,1,0,0,0.f,0.f,0.f,0.f},
        {Op::Component,2,0,0,0.f,0.f,0.f,0.f},
        {Op::Combine,3,4,5,0.f,0.f,0.f,0.f},
        {Op::Constant,0,0,0,.1f,.2f,0.f,0.f},
        {Op::Constant,0,0,0,1.f,.1f,0.f,0.f},
        {Op::Bump,6,7,8,.02f,0.f,0.f,0.f},
    };
    unsigned slots[ShaderOutputCount];
    std::fill_n(slots,ShaderOutputCount,CadShaderAbsent);
    slots[ShaderNormal]=9;
    CadShaderProgramView view{};
    if (!cad_shader_program_view(graph,slots,10,0,view)) return false;
    const CadShaderInputs input{{.3f,.4f,0.f,0.f},{0.f,0.f,1.f,0.f},{0.f,0.f,1.f,0.f},{0.f,0.f,1.f,0.f},true,2.f};
    CadShaderRegisters registers;
    const auto x_slope=[&]() {
        cad_shader_registers(view,input,nullptr,nullptr,registers);
        return registers.values[9].x;
    };
    if (std::abs(x_slope()-.05f)>.0001f||std::abs(registers.values[9].y-.2f)>.0001f) return false;
    graph[9].y=1.f;
    if (std::abs(x_slope()-.15f)>.0001f) return false;
    graph[8].x=0.f;
    if (std::abs(x_slope()-.1f)>.0001f) return false;
    graph[9].x=0.f;
    return !cad_shader_program_view(graph,slots,10,0,view);
}

bool verify_displacement() {
    using Op = CadShaderOp;
    const CadShaderInstruction graph[]{
        {Op::Coordinate,0,0,0,0,0,0,0}, {Op::Component,0,0,0,0,0,0,0},
        {Op::Constant,0,0,0,.5f,.5f,.5f,0}, {Op::Subtract,1,2,0,0,0,0,0},
        {Op::Constant,0,0,0,.2f,.2f,.2f,0}, {Op::Multiply,3,4,0,0,0,0,0},
        {Op::Constant,0,0,0,1,0,0,0},
    };
    std::copy_n(graph,7,cad_material_graph_program());
    if (!cad_material_displacement_prepare(7,0,5,CadShaderAbsent)) return false;
    const float source[]{.5f,0,0,0,0,1, 1.5f,0,0,1,0,0};
    auto* vertices=cad_material_displacement_buffer();
    std::copy_n(source,12,vertices);
    if (!cad_material_displace(2,2.f) || std::abs(vertices[2]+.05f)>.0001f || std::abs(vertices[6]-.05f)>.0001f) return false;
    if (!cad_material_displacement_prepare(7,0,5,6)) return false;
    std::copy_n(source,12,vertices);
    if (!cad_material_displace(2,2.f) || std::abs(vertices[0]-vertices[2])>.0001f || std::abs(vertices[0]+.035355f)>.0001f) return false;
    return !cad_material_displacement_prepare(7,0,7,6) && !cad_material_displace(2,2.f);
}

bool verify_vector_displacement() {
    using Op=CadShaderOp;
    const CadShaderInstruction graph[]{{Op::Constant,0,0,0,.18f,.06f,-.18f,0}};
    cad_material_graph_program()[0]=graph[0];
    const float vertices[]{.2f,.3f,0,0,0,1, 0,.7f,.1f,1,0,0, .2f,.3f,0,0,0,-1};
    auto* data=cad_material_displacement_buffer();
    const auto near=[](float a,float b){return std::abs(a-b)<.0001f;};
    if (!cad_material_displacement_prepare(1,0,0,CadShaderAbsent,DisplaceVector)) return false;
    std::copy_n(vertices,18,data);
    if (!cad_material_displace(3,1.f)||!near(data[0],.18f)||!near(data[1],.06f)||!near(data[2],-.18f)) return false;
    if (!cad_material_displacement_prepare(1,0,0,CadShaderAbsent,DisplaceTangentVector)) return false;
    std::copy_n(vertices,18,data);
    if (!cad_material_displace(3,1.f)) return false;
    return near(data[0],.18f)&&near(data[1],-.18f)&&near(data[2],.06f)
        &&near(data[6],.06f)&&near(data[7],.18f)&&near(data[8],-.18f)
        &&near(data[12],.18f)&&near(data[13],-.18f)&&near(data[14],-.06f)
        &&!cad_material_displacement_prepare(1,0,0,0,DisplaceVector);
}

bool verify_float_texture() {
    using Op=CadShaderOp;
    constexpr unsigned columns = 512, column = 333, total = columns * 16;
    auto* pixels = cad_material_texture_buffer(total);
    if (!pixels || cad_material_bind(ChannelCount, columns, 1, CadTextureRgba32f, 4)
        || cad_material_bind(ChannelCount, columns, 1, 17, 0)) return false;
    std::fill_n(pixels, total, 0);
    const float texel[]{-.137125f, 1.48725f, .00125f, 1.f};
    std::memcpy(pixels + column * sizeof(texel), texel, sizeof(texel));
    if (!cad_material_bind(ChannelCount, columns, 1, CadTextureRgba32f, 0)) return false;
    const CadShaderInstruction graph[]{{Op::Coordinate,0,0,0,0,0,0,0}, {Op::Image,0,0,1,1,0,0,0}};
    std::copy_n(graph,2,cad_material_graph_program());
    if (!cad_material_displacement_prepare(2,1,1,CadShaderAbsent,DisplaceVector)) return false;
    auto* vertices=cad_material_displacement_buffer();
    const float sample[]{(column + .5f) / columns, .5f, 0.f, 0.f, 0.f, 1.f};
    std::copy_n(sample,6,vertices);
    return cad_material_displace(1,1.f) && std::abs(vertices[0]-texel[0]) < 1e-6f
        && std::abs(vertices[1]-texel[1]) < 1e-6f && std::abs(vertices[2]-texel[2]) < 1e-6f;
}

bool verify_surface_uv() {
    using Op=CadShaderOp;
    CadShaderInstruction graph[]{{Op::Coordinate,0,0,0,0,0,0,0},{Op::SurfaceUV,0,0,0,0,0,0,0},
        {Op::Image,1,0,0,1,0,0,0}};
    unsigned slots[ShaderOutputCount];std::fill_n(slots,ShaderOutputCount,CadShaderAbsent);slots[ShaderColor]=2;
    CadShaderProgramView view{};
    if(!cad_shader_program_view(graph,slots,3,1,view))return false;
    const auto sample=[](const void*,unsigned,bool,CadShaderValue position,CadShaderValue weights){
        return CadShaderValue{position.x,position.y,weights.z,1.f};
    };
    const CadShaderInputs face{{.1f,.4f,.8f,0},{1,0,0,0},{1,0,0,0}};
    CadShaderRegisters registers;
    cad_shader_registers(view,face,sample,nullptr,registers);
    const auto result=registers.values[2];
    graph[2].x=2.f;
    return result.x==.4f&&result.y==.8f&&result.z==1.f&&!cad_shader_program_view(graph,slots,3,1,view);
}
}

int main() {
    if (verify() && verify_composition() && verify_volume() && verify_procedural_textures() && verify_voronoi() && verify_bump()
        && verify_displacement() && verify_vector_displacement() && verify_surface_uv() && verify_float_texture()) return 0;
    std::cerr << "CAD material kernel verification failed\n";
    return 1;
}
