#include "cad_path_tracer.h"
#include "cad_trace_ies.h"
#include "cad_trace_lighting.h"
#include "cad_volume_shader.h"

#include <algorithm>
#include <cstdio>
#include <cstdlib>

using namespace cad_trace;

namespace {
constexpr unsigned width = 72, height = 56, samples = 36;

void require(bool condition, const char* message) {
    if (condition) return;
    std::fprintf(stderr, "%s\n", message);
    std::exit(1);
}

template<class T> T* buffer(Section section) { return static_cast<T*>(cad_trace_buffer(section)); }

Material finish(Vec base) {
    Material result{};
    result.surface = {base.x,base.y,base.z,.85f,0.f,1.f,1.f,1.f,0};
    result.layers = {1.f,1.f,1.f,0.f,0.f,1.5f,.05f,1.f,1.f,1.f,1.f,0.f,.1f,1.f,1.f,1.f,0.f,.35f,1.f};
    std::fill_n(result.maps, ChannelCount, absent);
    std::fill_n(result.graph_images, CadShaderTextureLimit, absent);
    std::fill_n(result.graph_outputs, ShaderOutputCount, absent);
    return result;
}

void quad(unsigned id, Vec a, Vec b, Vec c, Vec d, unsigned material, unsigned links = 0, unsigned object = 0) {
    Vertex* vertices = buffer<Vertex>(Vertices) + 4 * id;
    const Vec normal = unit(cross(b - a, c - a));
    vertices[0] = {a, normal}; vertices[1] = {b, normal}; vertices[2] = {c, normal}; vertices[3] = {d, normal};
    Face* faces = buffer<Face>(Faces) + 2 * id;
    const unsigned first = 4 * id;
    faces[0] = {first, first + 1, first + 2, material, links, object};
    faces[1] = {first, first + 2, first + 3, material, links, object};
}

void cornell_room() {
    require(cad_trace_allocate(16, 8, 2, 1, 0, 0, 1, 0, 0, width, height, 1), "trace allocation failed");
    const Vec forward = unit({0.f, 5.f, -.9f}), right{1.f, 0.f, 0.f};
    *buffer<Frame>(FrameData) = {{0.f,-5.4f,2.25f},forward,right,cross(right,forward),zero,.38f,0.f,0.f,1.f,0.f,0,0};
    auto* materials = buffer<Material>(Materials);
    materials[0] = finish({.68f,.68f,.68f});
    materials[1] = finish({.68f,.68f,.68f});
    materials[1].graph_count = 1;
    materials[1].graph_outputs[ShaderColor] = 0;
    *buffer<CadShaderInstruction>(ShaderInstructions) = {CadShaderOp::Constant,0,0,0,.86f,.045f,.028f,1.f};
    *buffer<Light>(Lights) = {{0.f,-.22f,2.75f},{0.f,0.f,-1.f},{1.f,0.f,0.f},{0.f,1.f,0.f},white,16.f,0.f,0.f,0.f,1.15f,.92f,Area,1};
    quad(0, {-2.f,-1.7f,0.f}, {2.f,-1.7f,0.f}, {2.f,2.2f,0.f}, {-2.f,2.2f,0.f}, 0);
    quad(1, {-2.f,2.2f,0.f}, {2.f,2.2f,0.f}, {2.f,2.2f,3.f}, {-2.f,2.2f,3.f}, 0);
    quad(2, {-2.f,-1.7f,0.f}, {-2.f,2.2f,0.f}, {-2.f,2.2f,3.f}, {-2.f,-1.7f,3.f}, 1);
    quad(3, {2.f,2.2f,0.f}, {2.f,-1.7f,0.f}, {2.f,-1.7f,3.f}, {2.f,2.2f,3.f}, 0);
}

void dielectric_room() {
    require(cad_trace_allocate(12, 6, 2, 0, 0, 0, 0, 0, 0, width, height), "dielectric allocation failed");
    *buffer<Frame>(FrameData) = {{0.f,-3.f,0.f},{0.f,1.f,0.f},{1.f,0.f,0.f},{0.f,0.f,1.f},zero,.22f,0.f,0.f,1.f,0.f,0,0};
    auto* materials = buffer<Material>(Materials);
    materials[0] = finish(white);
    materials[0].surface.roughness = .06f;
    materials[0].layers.transmission = 1.f;
    materials[0].layers.attenuation_red = .20f;
    materials[0].layers.attenuation_green = .65f;
    materials[0].layers.attenuation_blue = .95f;
    materials[0].layers.attenuation_distance = .3f;
    materials[1] = finish(white);
    materials[1].layers.emission_strength = .65f;
    quad(0, {-1.f,-.15f,-1.f}, {1.f,-.15f,-1.f}, {1.f,-.15f,1.f}, {-1.f,-.15f,1.f}, 0);
    quad(1, {1.f,.15f,-1.f}, {-1.f,.15f,-1.f}, {-1.f,.15f,1.f}, {1.f,.15f,1.f}, 0);
    quad(2, {-1.4f,1.4f,-1.4f}, {1.4f,1.4f,-1.4f}, {1.4f,1.4f,1.4f}, {-1.4f,1.4f,1.4f}, 1);
}

void unlit_panorama_with_ambient() {
    require(cad_trace_allocate(4, 2, 1, 0, 0, 0, 0, 2, 2, width, height), "world allocation failed");
    *buffer<Frame>(FrameData) = {{0.f,-3.f,0.f},{0.f,1.f,0.f},{1.f,0.f,0.f},{0.f,0.f,1.f},zero,.22f,1.f,0.f,1.f,0.f,0,0};
    *buffer<Material>(Materials) = finish(white);
    std::fill_n(buffer<unsigned short>(Environment), 16, 0x3c00u);
    quad(0, {-1.f,0.f,-1.f}, {1.f,0.f,-1.f}, {1.f,0.f,1.f}, {-1.f,0.f,1.f}, 0);
}

void composed_room(float first, float second, bool tint_backdrop) {
    require(cad_trace_allocate(8, 4, 2, 0, 0, 0, 6, 0, 0, width, height), "composition allocation failed");
    *buffer<Frame>(FrameData) = {{0.f,-3.f,0.f},{0.f,1.f,0.f},{1.f,0.f,0.f},{0.f,0.f,1.f},zero,.22f,0.f,0.f,1.f,0.f,1,0};
    auto* materials=buffer<Material>(Materials);
    materials[0]=finish(white);
    materials[0].flags=ShaderComposition;
    materials[0].graph_count=4;
    materials[0].closure_count=2;
    auto* operations=buffer<CadShaderInstruction>(ShaderInstructions);
    const auto constant=[](Vec v) {return CadShaderInstruction{CadShaderOp::Constant,0,0,0,v.x,v.y,v.z,1.f};};
    operations[0]=constant({first,first,first});
    operations[1]=constant({second,second,second});
    operations[2]=constant(tint_backdrop?Vec{.1f,.3f,0.f}:Vec{.8f,0.f,0.f});
    operations[3]=constant(tint_backdrop?Vec{.25f,.75f,1.f}:Vec{0.f,0.f,.4f});
    for (unsigned index=0;index<2;++index) {
        auto& closure=materials[0].closures[index];
        const bool transparent=tint_backdrop&&index==1;
        closure.kind=transparent?CadShaderClosureKind::Transparent:CadShaderClosureKind::Emission;
        closure.weight=index;
        std::fill_n(closure.outputs,ShaderOutputCount,absent);
        closure.outputs[transparent?ShaderColor:ShaderEmissionColor]=index+2;
    }
    materials[1]=finish(white);
    materials[1].flags=ShaderComposition;
    materials[1].graph_begin=4;
    materials[1].graph_count=2;
    materials[1].closure_count=1;
    operations[4]=constant(white);
    operations[5]=constant({.8f,.4f,.6f});
    auto& background=materials[1].closures[0];
    background.kind=CadShaderClosureKind::Emission;
    background.weight=0;
    std::fill_n(background.outputs,ShaderOutputCount,absent);
    background.outputs[ShaderEmissionColor]=1;
    quad(0, {-1.f,0.f,-1.f}, {1.f,0.f,-1.f}, {1.f,0.f,1.f}, {-1.f,0.f,1.f}, 0);
    quad(1, {-1.f,1.f,-1.f}, {1.f,1.f,-1.f}, {1.f,1.f,1.f}, {-1.f,1.f,1.f}, 1);
}

void linked_room(unsigned kind, bool mirror = false,unsigned key=0,unsigned fill=1) {
    const unsigned lamps_count=mirror?key+1:(key>fill?key+1:fill+1);
    require(cad_trace_allocate(8,4,1,lamps_count,0,0,mirror?1:0,0,0,width,height,0,2),"light linking allocation failed");
    *buffer<Frame>(FrameData) = {{0.f,-3.f,0.f},{0.f,1.f,0.f},{1.f,0.f,0.f},{0.f,0.f,1.f},zero,.22f,0.f,0.f,1.f,0.f,1,0};
    auto& finish_packet=*buffer<Material>(Materials);
    finish_packet=finish(white);
    auto* profiles=buffer<LightLinks>(LinkProfiles);
    profiles[0]={0,0};
    profiles[1]={light_bit(key),0};
    const Vec forward=unit({-1.f,1.f,0.f}), up{0.f,0.f,1.f};
    auto* lamps=buffer<Light>(Lights);
    std::fill_n(lamps,lamps_count,Light{});
    lamps[key]={{1.5f,-1.5f,0.f},forward,cross(forward,up),up,{1.f,0.f,0.f},10.f,0.f,.7f,.85f,
        mirror?.7f:.3f,mirror?.7f:.3f,kind,1};
    if (!mirror) lamps[fill]={{-1.5f,-1.5f,0.f},zero,zero,zero,{0.f,0.f,1.f},8.f,0.f,0.f,0.f,0.f,0.f,Point,0};
    const Vec across=mirror?Vec{.9238795f,.3826834f,0.f}:Vec{1.f,0.f,0.f};
    if (mirror) {
        finish_packet.flags=ShaderComposition;
        finish_packet.graph_count=1;
        finish_packet.closure_count=1;
        auto& closure=finish_packet.closures[0];
        closure.kind=CadShaderClosureKind::Glossy;
        closure.weight=0;
        std::fill_n(closure.outputs,ShaderOutputCount,absent);
        *buffer<CadShaderInstruction>(ShaderInstructions)={CadShaderOp::Constant,0,0,0,1.f,1.f,1.f,1.f};
    }
    quad(0,-across-up,across-up,across+up,-across+up,0);
    quad(1,{.42f,-.65f,-.8f},{1.4f,-.65f,-.8f},{1.4f,-.65f,.8f},{.42f,-.65f,.8f},0,1);
}

void volume_box(unsigned first, Vec center, Vec half, unsigned object) {
    const Vec x{half.x,0,0},y{0,half.y,0},z{0,0,half.z};
    const auto side=[&](unsigned face, Vec at, Vec u, Vec v) {
        quad(first+face,at-u-v,at+u-v,at+u+v,at-u+v,0,0,object);
    };
    side(0,center-y,x,z); side(1,center+y,z,x);
    side(2,center-x,z,y); side(3,center+x,y,z);
    side(4,center-z,y,x); side(5,center+z,x,y);
}

void paint_world_plane(unsigned plane,unsigned pixels,unsigned short red,unsigned short green,unsigned short blue) {
    auto* out=buffer<unsigned short>(Environment)+plane*pixels*4;
    for(unsigned index=0;index<pixels;++index) {
        out[4*index]=red;out[4*index+1]=green;out[4*index+2]=blue;out[4*index+3]=0x3c00;
    }
}

void volume_room(CadVolumeKind kind,bool overlapping=false,bool variable=false,bool separate_world=false,unsigned light_index=0) {
    const unsigned boxes=overlapping?2:1, slabs=boxes*6+(separate_world?0:1);
    require(cad_trace_allocate(slabs*4,slabs*2,2,light_index+1,0,0,variable?11:5,separate_world?8:0,separate_world?4:0,
        width,height,0,1,0,separate_world?3:1), "failed to allocate the volume test room");
    *buffer<Frame>(FrameData)={{0.f,-3.f,0.f},{0.f,1.f,0.f},{1.f,0.f,0.f},{0.f,0.f,1.f},zero,.5f,0.f,0.f,1.f,0.f,1,1};
    *buffer<LightLinks>(LinkProfiles)={0,0};
    auto* materials=buffer<Material>(Materials);
    materials[0]=finish(white);
    auto& medium=materials[0];
    medium.flags=Volumetric;
    medium.graph_count=variable?11:5;
    medium.volume_count=1;
    medium.volume_flags=VolumeOnly|(variable?VolumeVarying:0u);
    auto& layer=medium.volumes[0];
    layer.kind=kind;
    layer.weight=0;
    std::fill_n(layer.outputs,VolumeOutputCount,absent);
    layer.outputs[VolumeColor]=1;
    layer.outputs[VolumeDensity]=variable?10:2;
    layer.outputs[VolumeAnisotropy]=3;
    layer.outputs[VolumeAbsorptionColor]=1;
    layer.outputs[VolumeEmissionColor]=4;
    layer.outputs[VolumeEmissionStrength]=0;
    auto* instructions=buffer<CadShaderInstruction>(ShaderInstructions);
    instructions[0]={CadShaderOp::Constant,0,0,0,1.f,1.f,1.f,1.f};
    instructions[1]={CadShaderOp::Constant,0,0,0,.65f,.34f,.84f,1.f};
    instructions[2]={CadShaderOp::Constant,0,0,0,.8f,.8f,.8f,1.f};
    instructions[3]={CadShaderOp::Constant,0,0,0,0.f,0.f,0.f,1.f};
    instructions[4]={CadShaderOp::Constant,0,0,0,.25f,.12f,.05f,1.f};
    if (variable) {
        instructions[5]={CadShaderOp::Coordinate,0,0,0,0.f,0.f,0.f,0.f};
        instructions[6]={CadShaderOp::Constant,0,0,0,2.f,2.f,2.f,1.f};
        instructions[7]={CadShaderOp::Noise,5,6,2,.5f,0.f,0.f,1.f};
        instructions[8]={CadShaderOp::Constant,0,0,0,.52f,.52f,.52f,1.f};
        instructions[9]={CadShaderOp::Greater,7,8,0,0.f,0.f,0.f,1.f};
        instructions[10]={CadShaderOp::Multiply,9,6,0,0.f,0.f,0.f,1.f};
    }
    materials[1]=finish(zero);
    materials[1].layers.specular_intensity=0.f;
    materials[1].layers.emission_strength=kind==CadVolumeKind::Scatter?0.f:1.f;
    auto* lamps=buffer<Light>(Lights);
    std::fill_n(lamps,light_index,Light{});
    lamps[light_index]={{0,2,0},{0,-1,0},zero,zero,white,0.f,0.f,0.f,0.f,0.f,0.f,Sun,0};
    volume_box(0,zero,{1.1f,1.f,1.1f},0);
    if (overlapping) volume_box(6,zero,{.9f,.5f,.9f},1);
    if(!separate_world)
        quad(boxes*6,{-1.2f,1.5f,-1.2f},{1.2f,1.5f,-1.2f},{1.2f,1.5f,1.2f},{-1.2f,1.5f,1.2f},1,0,boxes);
    if(separate_world) {
        auto& frame=*buffer<Frame>(FrameData);
        frame.world_graph=1;frame.world_intensity=1;
        frame.world_plane[world_ray_index(WorldRay::Camera)]=1;
        frame.world_plane[world_ray_index(WorldRay::Volume)]=2;
        paint_world_plane(0,32,0,0x3c00,0);
        paint_world_plane(1,32,0,0,0);
        paint_world_plane(2,32,0,0,0);
    }
}

Vec patch(unsigned bounces) {
    require(cad_trace_build(), "trace scene failed validation");
    require(!cad_trace_render_rows(0,bounces,1,3), "accepted a nonsequential render tile");
    for (unsigned sample = 0; sample < samples; ++sample) require(cad_trace_render_rows(sample,bounces,0,height), "trace sample failed");
    const Vec* film = buffer<Vec>(Film);
    Vec sum = zero;
    unsigned count = 0;
    for (unsigned y = 21; y < 33; ++y) for (unsigned x = 26; x < 37; ++x) {
        sum += film[y * width + x];
        ++count;
    }
    return sum / static_cast<float>(samples * count);
}

float variation(const Vec* film) {
    float total = 0.f;
    for (unsigned y = 21; y < 32; ++y) for (unsigned x = 26; x < 36; ++x) {
        const auto pixel = y * width + x;
        total += cad_trace::abs(luminance(film[pixel]) - luminance(film[pixel + 1]));
    }
    return total;
}

void area_shapes() {
    Light lamp{zero, {0.f,0.f,-1.f}, {1.f,0.f,0.f}, {0.f,1.f,0.f}, white, 8.f, 0.f, 0.f, 0.f, 2.f, 1.f, Area, 1};
    const Vec observer{0.f,0.f,-3.f};
    const Vec towards_lamp{0.f,0.f,1.f};
    const Ray corner=ray({.85f,.425f,-3.f},towards_lamp);
    require(area_light_distance(lamp,corner)==3.f,"rectangular emitter lost its corners");
    lamp.flags=RoundEmitter|NormalizeAreaPower;
    require(area_light_distance(lamp,corner)==infinity,"ellipse included the bounding rectangle corner");
    require(area_light_distance(lamp,ray({.92f,0.f,-3.f},towards_lamp))==3.f,"ellipse lost its major axis");
    require(area_light_distance(lamp,ray({0.f,.55f,-3.f},towards_lamp))==infinity,"ellipse ignored its minor axis");

    double powers[]{1.0,1.0};
    Lighting lighting{};
    lighting.lights=&lamp;
    lighting.count=1;
    lighting.powers=powers;
    Random random{14927};
    float squared_radius=0.f;
    for (unsigned index=0;index<2048;++index) {
        const LightSample sample=sample_light(lighting,{}, {},observer,0,random);
        const Vec point=observer+sample.direction*sample.distance;
        const float radius=square(point.x/(lamp.width*.5f))+square(point.y/(lamp.height*.5f));
        require(sample.analytic==0 && sample.pdf>0.f && radius<=1.000002f,"round lamp sampled outside its emitting surface");
        const float expected_pdf=square(sample.distance)/(area_light_measure(lamp)*sample.direction.z);
        require(cad_trace::abs(sample.pdf-expected_pdf)<.0001f,"round light PDF uses the wrong emitting area");
        squared_radius+=radius/2048.f;
    }
    require(squared_radius>.46f&&squared_radius<.54f,"ellipse did not sample uniformly by area");
    const float power=light_radiance(lamp).x*pi*area_light_measure(lamp);
    lamp.width=5.f;
    lamp.flags=NormalizeAreaPower;
    require(cad_trace::abs(power-8.f)<.00001f
        && cad_trace::abs(light_radiance(lamp).x*pi*area_light_measure(lamp)-power)<.00001f,
        "resizing or changing shape changed normalized power");
    std::printf("Round area sampler mean squared radius %.4f, normalized power %.4f\n",squared_radius,power);
}

void area_spread() {
    const Vec up{0,0,1},center{0,0,-3};
    Light lamp{zero,-up,{1,0,0},{0,1,0},white,2.f,0.f,0.f,0.f,8.f,8.f,Area,1};
    double powers[]{1.0,1.0};
    Lighting lighting{};
    lighting.lights=&lamp;
    lighting.count=1;
    lighting.powers=powers;
    lamp.beam_tangent=.15f;
    lamp.beam_gain=lamp.beam_tangent/(lamp.beam_tangent-std::atan(lamp.beam_tangent));
    Random random{65021};
    constexpr unsigned trials=20000;
    float energy=0.f;
    for (unsigned index=0;index<trials;++index) {
        const auto sample=sample_light(lighting,{}, {},center,0,random);
        if (sample.pdf<=0.f || sample.radiance.x<=0.f) continue;
        require(!sample.delta && sample.direction.z>.988f,"area beam emitted outside its cone");
        const float pdf=local_light_pdf(lighting,0,0,center,sample.direction,sample.distance,0);
        require(std::abs(sample.pdf-pdf)<.0001f,"area beam disagrees with its MIS density");
        const auto hit=local_light_emission(lighting,lamp,center,sample.direction);
        require(sample.radiance.x==hit.x,"area beam reflected radiance differs from direct radiance");
        energy+=sample.radiance.x*sample.direction.z/sample.pdf/trials;
    }
    require(std::abs(energy-2.f*pi)<.15f,"area beam failed to conserve projected angular power");
    require(sample_light(lighting,{}, {},{5,0,-3},0,random).pdf==0.f,"beam reached outside its footprint");
    require(local_light_distance(lamp,ray(center,unit({.5f,0,1})))==infinity,"off-axis ray hit a non-emitting area beam");

    lamp.beam_tangent=-1.f;
    const auto parallel=sample_light(lighting,{}, {},center,0,random);
    require(parallel.delta && parallel.pdf==1.f && parallel.distance==3.f && parallel.direction.z==1.f,
        "zero spread did not produce a collimated beam");
    require(std::abs(parallel.radiance.x-2.f*pi)<.0001f,"zero-spread power diverged from the finite spread limit");
    lamp.flags=RoundEmitter;
    require(sample_light(lighting,{}, {},{3,3,-3},0,random).pdf==0.f,"collimated ellipse illuminated outside its footprint");
    std::printf("Area beam projected power %.4f, target %.4f\n",energy,2.f*pi);
}

void nearby_light_importance() {
    const Vec observer{0,0,0};
    Light lamps[]{
        {{0,0,1},zero,zero,zero,white,1.f,0,0,0,0,0,Point,0},
        {{0,0,8},zero,zero,zero,white,1.f,0,0,0,0,0,Point,0},
        {{0,0,16},zero,zero,zero,white,1.f,0,0,0,0,0,Point,0},
    };
    double powers[]{1.,2.,3.,3.};
    Lighting lighting{};
    lighting.lights=lamps;
    lighting.count=3;
    lighting.powers=powers;
    auto estimate=[&](float coverage, unsigned denied) {
        lighting.proposal_coverage=coverage;
        Random random{388573};
        double mean=0.0, second=0.0;
        constexpr unsigned trials=24000;
        for(unsigned index=0;index<trials;++index) {
            const LightSample sample=sample_light(lighting,{}, {},observer,denied,random);
            require(sample.pdf>0.f && !(light_bit(sample.analytic)&denied),"importance sampling selected an excluded lamp");
            const float contribution=sample.radiance.x/sample.pdf;
            mean+=contribution;
            second+=square(contribution);
        }
        mean/=trials;
        return Vec{static_cast<float>(mean),static_cast<float>(second/trials-mean*mean),0.f};
    };
    const Vec global=estimate(0.f,0), local=estimate(1.f,0), linked=estimate(1.f,1);
    const float far=1.f/64.f+1.f/256.f;
    require(std::abs(local.x-(1.f+far))<.0001f && std::abs(linked.x-far)<.0001f,
        "local proposal changed the expected light energy");
    require(local.y<global.y*.01f,"local proposal did not reduce lighting variance");
    std::printf("Nearby lamps mean %.6f, variance global %.6f, local %.6f\n",local.x,global.y,local.y);
}

void emissive_mesh_tree() {
    Vertex vertices[]{
        {{-.5f,-.5f,1.f},{0,0,1}},{{.5f,-.5f,1.f},{0,0,1}},{{0,.5f,1.f},{0,0,1}},
        {{-.5f,-.5f,8.f},{0,0,1}},{{.5f,-.5f,8.f},{0,0,1}},{{0,.5f,8.f},{0,0,1}},
    };
    Face faces[8]{};
    for(unsigned index=0;index<8;++index){
        const unsigned first=index<4?0:3;
        faces[index]={first,first+1,first+2,0,0,0,absent};
    }
    unsigned order[8];
    Node bounds[16];
    Geometry geometry{vertices,faces,8,order,bounds,nullptr,nullptr};
    build_bvh(geometry);
    Frame frame{};
    double powers[9];
    MeshLightNode tree[16];
    unsigned leaves[8];
    Lighting lighting{};
    lighting.frame=&frame;lighting.powers=powers;lighting.geometry=&geometry;
    lighting.mesh_tree=tree;lighting.mesh_leaf=leaves;
    Material material=finish(white);
    material.layers.emission_strength=1.f;
    CadShaderProgramView program{};
    const MaterialsData data{&material,&program,nullptr,nullptr,nullptr};
    build_lighting(lighting,geometry,data);
    Random random{718269};
    unsigned near=0,far=0;
    for(unsigned index=0;index<4096;++index){
        const auto sample=sample_light(lighting,geometry,data,zero,0,random);
        require(sample.pdf>0.f&&sample.radiance.x>0.f,"mesh light tree lost an emissive triangle");
        const bool nearby=sample.distance<3.f;
        nearby?++near:++far;
        const unsigned face=nearby?0:4;
        const float reverse=emitter_pdf(lighting,8,face,zero,face_area(geometry,face),sample.distance,sample.direction.z,0);
        require(std::abs(reverse-sample.pdf)<.00001f,"mesh light tree reported a mismatched PDF for reflection rays");
    }
    require(near>3800&&far>20,"mesh light tree did not prioritize the nearby emitters while retaining distant support");
}

void adaptive_sampling() {
    auto render=[&](unsigned adaptive) {
        require(cad_trace_allocate(4,2,1,0,0,0,0,0,0,width,height,1,0,0,1,adaptive),"adaptive fixture allocation failed");
        *buffer<Frame>(FrameData)={{0,-3,0},{0,1,0},{1,0,0},{0,0,1},zero,.5f,0,0,1,0,1,0};
        *buffer<Material>(Materials)=finish(white);
        quad(0,{5,0,-1},{6,0,-1},{6,0,1},{5,0,1},0);
        require(cad_trace_build(),"adaptive fixture build failed");
        for(unsigned sample=0;sample<64;++sample)
            require(cad_trace_render_rows(sample,1,0,height),"adaptive fixture render failed");
        require(cad_trace_samples_traced()==width*height*(adaptive?32.:64.),"adaptive sample count is incorrect");
        require(cad_trace_active_pixels()==(adaptive?0:width*height),"adaptive pixels did not converge");
        const auto* filtered=cad_trace_denoise();
        require(filtered,"adaptive film could not be denoised");
        const Vec average=adaptive?filtered[0]:filtered[0]/64.f;
        require(length(average-Vec{.465f,.515f,.57f})<.00001f,"adaptive averaging changed constant film brightness");
        return average;
    };
    require(length(render(0)-render(1))<.00001f,"adaptive and uniform film disagree on constant radiance");
}

void light_group_passes() {
    require(cad_trace_allocate(4,2,1,2,0,0,0,0,0,width,height,1,0,0,1,1,2),"light group allocation failed");
    *buffer<Frame>(FrameData)={{0,-3,0},{0,1,0},{1,0,0},{0,0,1},zero,.5f,0,0,1,0,1,0};
    *buffer<Material>(Materials)=finish(white);
    auto* lamps=buffer<Light>(Lights);
    lamps[0]={{0,-2,0},zero,zero,zero,{1,0,0},4.f,0,0,0,0,0,Point,0};
    lamps[1]={{0,-2,0},zero,zero,zero,{0,1,0},4.f,0,0,0,0,0,Point,0};
    lamps[0].group=1;lamps[1].group=2;
    quad(0,{-1,0,-1},{1,0,-1},{1,0,1},{-1,0,1},0);
    require(cad_trace_build(),"light group fixture build failed");
    for(unsigned sample=0;sample<48;++sample)
        require(cad_trace_render_rows(sample,0,0,height),"light group render failed");
    constexpr unsigned center=height/2*width+width/2;
    const auto* groups=buffer<Vec>(LightGroupFilm);
    const Vec red=groups[center],green=groups[width*height+center],beauty=buffer<Vec>(Film)[center];
    require(red.x>.10f&&maximum(red-Vec{red.x,0,0})==0.f&&green.y>.10f&&maximum(green-Vec{0,green.y,0})==0.f,
        "group film mixed different light colors");
    require(length(beauty-red-green)<1e-5f,"group films did not reproduce the beauty");
    const Vec denoised=cad_trace_denoise()[center], filtered_red=cad_trace_denoise_group(0)[center], filtered_green=cad_trace_denoise_group(1)[center];
    require(length(denoised-filtered_red-filtered_green)<1e-5f,"group denoising did not preserve additivity");
    require(!cad_trace_denoise_group(2),"accepted a light-group index outside its film");
}

void subsurface_scattering() {
    auto render=[](float half_depth,float weight) {
        require(cad_trace_allocate(24,12,1,1,0,0,0,0,0,width,height),"subsurface fixture allocation failed");
        *buffer<Frame>(FrameData)={{0,-3,0},{0,1,0},{1,0,0},{0,0,1},zero,.5f,0,0,1,0,1,1};
        auto& material=*buffer<Material>(Materials);
        material=finish(white);
        material.layers.subsurface_weight=weight;
        material.layers.subsurface_scale=.10f;
        material.layers.subsurface_radius_red=1.5f;
        material.layers.subsurface_radius_green=.5f;
        material.layers.subsurface_radius_blue=.15f;
        *buffer<Light>(Lights)={zero,{0,-1,0},zero,zero,white,3.f,0,0,0,0,0,Sun,1};
        volume_box(0,zero,{1.2f,half_depth,1.2f},7);
        return patch(0);
    };
    const Vec opaque=render(.06f,0.f), thin=render(.06f,1.f), thick=render(.24f,1.f);
    std::printf("Subsurface backlight opaque %.5f, thin %.5f %.5f %.5f, thick %.5f %.5f %.5f\n",
        opaque.x,thin.x,thin.y,thin.z,thick.x,thick.y,thick.z);
    require(maximum(opaque)<.0001f,"opaque control leaked backlight");
    require(thin.x>.03f&&thin.x>thin.z*2.f,"subsurface radius did not produce a chromatic backlight");
    require(luminance(thick)<luminance(thin)*.65f&&thick.z<thin.z*.2f,"subsurface transmission ignored the geometry thickness");
}

void extended_sources() {
    const Vec observer{0.f,0.f,-4.f}, up{0.f,0.f,1.f};
    constexpr unsigned trials=1536;
    for (unsigned kind : {Point, Spot, Sun}) {
        Light lamp{zero,-up,{1.f,0.f,0.f},{0.f,1.f,0.f},white,4.f,0.f,.75f,.91f,0.f,0.f,kind,1};
        lamp.source_size=kind==Sun?.2f:.75f;
        double powers[]{1.,1.};
        Lighting lighting{};
        lighting.lights=&lamp;
        lighting.count=1;
        lighting.powers=powers;
        Random random{15812};
        float result=0.f, spread=0.f;
        for (unsigned index=0;index<trials;++index) {
            const LightSample sample=sample_light(lighting,{}, {},observer,0,random);
            require(sample.analytic==0 && !sample.delta && sample.pdf>0.f,"sized light did not sample a solid angle");
            spread=max(spread,length(cross(sample.direction,up)));
            result+=sample.radiance.x*dot(sample.direction,up)/(sample.pdf*trials);
            if (kind==Sun) {
                require(sample.distance==infinity && sun_disk_emission(lamp,sample.direction).x>0.f,"sunlight fell outside its disk");
            } else {
                const Vec hit=observer+sample.direction*sample.distance;
                require(cad_trace::abs(length(hit)-lamp.source_size)<.0001f,"finite source sample missed its sphere");
                const float reverse_pdf=local_light_pdf(lighting,0,0,observer,sample.direction,sample.distance,0);
                require(cad_trace::abs(reverse_pdf-sample.pdf)<.0001f,"finite source direct and reflection PDFs diverged");
            }
        }
        const float expected=kind==Sun?4.f:.25f;
        require(cad_trace::abs(result-expected)<expected*.008f,"resizing the source changed its reference irradiance");
        require(spread>.16f,"sized emitter remained angularly sharp");
        if (kind==Sun) {
            require(sun_disk_emission(lamp,{1.f,0.f,0.f}).x==0.f,"sun disk leaked into the opposite sky");
            require(distant_light_emission(lighting,0,up,0.f,true,1).x==0.f,"linked sun appeared in an excluded reflection");
        }
        std::printf("Extended source %u irradiance %.5f, angular extent %.5f\n",kind,result,spread);
    }
}

void ies_lamps() {
    constexpr float profile[]{5,4,1,0,90,180,270,360,0,20,35,90,
        .03f,1,.9f,0, .03f,.08f,.08f,0, .03f,.015f,.015f,0, .03f,.08f,.08f,0, .03f,1,.9f,0};
    constexpr unsigned words=sizeof(profile)/sizeof(float);
    require(valid_ies_profile(profile,words),"a complete asymmetric Type C grid was rejected");
    require(!valid_ies_profile(profile,words-1),"a truncated intensity grid was accepted");
    require(ies_gain(profile,{0,0,-1})==0.f,"a downward photometric grid illuminated the unmeasured hemisphere");
    constexpr float side[]{2,2,2,0,90,0,90,1,.2f,.6f,.1f};
    require(valid_ies_profile(side,8+3)&&ies_gain(side,{0,1,0})>.999f,"Type B center angles did not follow the transposed coordinates");
    constexpr float flood[]{2,2,3,0,90,-90,90,1,.2f,.6f,.1f};
    require(valid_ies_profile(flood,8+3)&&cad_trace::abs(ies_gain(flood,{-1,0,0})-.6f)<.0001f,"Type A signed axes did not reach the measured center");

    require(cad_trace_allocate(4,2,1,1,0,0,0,0,0,width,height,0,0,words),"unable to allocate the photometric scene");
    std::copy_n(profile,words,buffer<float>(IesPhotometry));
    *buffer<Frame>(FrameData)={{1,0,4},{0,0,-1},{1,0,0},{0,1,0},zero,.85f,0.f,0.f,1.f,0.f,1,0};
    *buffer<Material>(Materials)=finish(white);
    quad(0,{-3,-3,0},{3,-3,0},{3,3,0},{-3,3,0},0);
    auto& lamp=*buffer<Light>(Lights);
    lamp={{0,0,2},{0,0,-1},{1,0,0},{0,1,0},white,7.f,0.f,.75f,.9f,0.f,0.f,Point,1,0,0.f,0};
    const Vec east=patch(0);
    lamp.right={-1,0,0};lamp.up={0,-1,0};
    const Vec turned=patch(0);
    buffer<Frame>(FrameData)->eye.x=-1;
    const Vec west=patch(0);
    require(east.x>.1f&&west.x>.1f&&turned.x<.05f*east.x,"the photometric lobe did not rotate with a point source");
    lamp.kind=Spot;lamp.source_size=.14f;
    const Vec soft_spot=patch(0);
    require(soft_spot.x>.09f&&soft_spot.x<west.x*1.2f,"the finite spot emitter lost its measured lobe");
    lamp.ies_offset=words-1;
    require(!cad_trace_build(),"a light referenced a truncated IES profile");
    std::printf("Photometric lobe east %.4f, rotated east %.4f, rotated west %.4f, area-sampled spot %.4f\n",
        east.x,turned.x,west.x,soft_spot.x);
}

void hdr_emissive_texture() {
    require(cad_trace_allocate(4,2,1,0,1,16,2,0,0,width,height), "HDR material texture allocation failed");
    *buffer<Frame>(FrameData) = {{0.f,-3.f,0.f},{0.f,1.f,0.f},{1.f,0.f,0.f},{0.f,0.f,1.f},zero,.22f,0.f,0.f,1.f,0.f,0,0};
    *buffer<Material>(Materials) = finish(zero);
    auto& material = *buffer<Material>(Materials);
    material.graph_images[0] = 0;
    material.graph_count = 2;
    material.graph_outputs[ShaderEmissionColor] = 1;
    material.layers.emission_strength = 1.f;
    auto* program = buffer<CadShaderInstruction>(ShaderInstructions);
    program[0] = {CadShaderOp::Coordinate,0,0,0,0,0,0,0};
    program[1] = {CadShaderOp::Image,0,0,1,1,0,0,0};
    const float pixel[]{2.75f, .123456f, -.125f, 1.f};
    std::memcpy(buffer<unsigned char>(TextureBytes), pixel, sizeof(pixel));
    auto& texture = *buffer<Texture>(Textures);
    texture = {4,1,1,CadTextureRgba32f};
    quad(0, {-2.f,0.f,-2.f}, {2.f,0.f,-2.f}, {2.f,0.f,2.f}, {-2.f,0.f,2.f}, 0);
    require(!cad_trace_build(), "accepted a truncated float texture");
    texture.offset = 0;
    const Vec emitted = patch(0);
    require(cad_trace::abs(emitted.x-2.75f)<.001f && cad_trace::abs(emitted.y-.123456f)<.001f && emitted.z==0.f,
        "the linear film lost signed/HDR texture precision");
    std::printf("HDR texture linear film %.6f %.6f %.6f\n", emitted.x, emitted.y, emitted.z);
}
void world_solar_disc() {
    require(cad_trace_allocate(4,2,1,1,0,0,0,64,32,width,height),"sky disc allocation failed");
    auto& frame=*buffer<Frame>(FrameData);
    frame={{0.f,0.f,0.f},{1.f,0.f,0.f},{0.f,-1.f,0.f},{0.f,0.f,1.f},zero,1.f,0.f,1.f,1.f,0.f,1,1};
    *buffer<Material>(Materials)=finish(zero);
    std::fill_n(buffer<unsigned short>(Environment),64*32*4,0);
    auto& emitter=*buffer<Light>(Lights);
    constexpr float radius=.016f;
    emitter={zero,{-1.f,0.f,0.f},zero,zero,{1.f,.5f,.25f},4.f*pi*radius*radius,
        0.f,0.f,0.f,0.f,0.f,Sun,1,WorldSunEmitter,radius};
    quad(0,{-2.f,-1.f,-1.f},{-2.f,-1.f,1.f},{-2.f,1.f,1.f},{-2.f,1.f,-1.f},0);
    const Vec disk=patch(0);
    require(disk.x>3.99f&&disk.y>1.99f,"the physical sky lost its resolved solar disc");
    frame.world_background=0;
    require(patch(0).x<.7f,"a hidden world drew the solar disc into the camera");
    frame.world_background=1;
    emitter.flags=0;
    require(patch(0).x==0.f,"an ordinary directional lamp entered the camera background");
}

void independent_world_background() {
    require(cad_trace_allocate(4,2,1,2,0,0,0,8,4,width,height,0,0,0,2),"world graph allocation failed");
    auto& frame=*buffer<Frame>(FrameData);
    frame={zero,{1,0,0},{0,-1,0},{0,0,1},zero,1,0,1,1,0,1,1};
    frame.world_graph=1;
    frame.world_disk_count=2;
    frame.world_plane[world_ray_index(WorldRay::Camera)]=1;
    constexpr float radius=.02f, cap=pi*radius*radius;
    for (unsigned disk=0;disk<2;++disk) {
        frame.world_disks[disk].direction={1,0,0};
        frame.world_disks[disk].radius=radius;
        for (Vec& energy:frame.world_disks[disk].irradiance) energy=disk?white*cap:Vec{0,0,cap};
    }
    frame.world_disks[0].irradiance[world_ray_index(WorldRay::Camera)]={.5f*cap,0,0};
    frame.world_disks[1].irradiance[world_ray_index(WorldRay::Camera)]={0,.75f*cap,0};
    *buffer<Material>(Materials)=finish(zero);
    auto* environment=buffer<unsigned short>(Environment);
    paint_world_plane(0,32,0,0x3800,0x3c00);
    paint_world_plane(1,32,0x3400,0x3000,0);
    auto* suns=buffer<Light>(Lights);
    suns[0]={zero,{-1,0,0},zero,zero,{0,0,1},cap,0,0,0,0,0,Sun,1,WorldSunEmitter,radius,absent,0};
    suns[1]={zero,{-1,0,0},zero,zero,{1,1,1},cap,0,0,0,0,0,Sun,1,WorldSunEmitter,radius,absent,1};
    quad(0,{-2,-1,-1},{-2,-1,1},{-2,1,1},{-2,1,-1},0);
    const Vec camera_color=patch(0);
    require(length(camera_color-Vec{.75f,.875f,0})<.001f,"the camera graph mixed in lighting-only color or a lighting-only sun");
    Lighting dome{};
    dome.frame=&frame;
    dome.environment=environment;
    dome.world_width=8;dome.world_height=4;
    require(length(sky_radiance(dome,{1,0,0},WorldRay::Diffuse)-Vec{0,.5f,1})<.001f,"lighting sampled the camera graph");
    for(unsigned disk=0;disk<2;++disk)frame.world_disks[disk].irradiance[world_ray_index(WorldRay::Camera)]=zero;
    require(length(patch(0)-Vec{.25f,.125f,0})<.001f,"lighting discs appeared in a graph with no camera discs");
    frame.world_disk_count=max_world_disks+1;
    require(!cad_trace_build(),"accepted excess camera discs");
}

void world_ray_routing() {
    require(cad_trace_allocate(4,2,1,1,0,0,2,8,4,width,height,0,0,0,world_ray_count),"light path allocation failed");
    auto& frame=*buffer<Frame>(FrameData);
    frame={{0,-3,0},{0,1,0},{1,0,0},{0,0,1},zero,.25f,0,1,1,0,1,1};
    frame.world_graph=1;
    for(unsigned ray=0;ray<world_ray_count;++ray) frame.world_plane[ray]=ray;
    auto paint=[](WorldRay ray,unsigned short r,unsigned short g,unsigned short b){paint_world_plane(world_ray_index(ray),32,r,g,b);};
    paint(WorldRay::Diffuse,0,0x3c00,0);paint(WorldRay::Camera,0x3400,0x3000,0x3000);
    paint(WorldRay::Glossy,0x3c00,0,0);paint(WorldRay::Transmission,0,0,0x3c00);
    paint(WorldRay::Singular,0,0x3c00,0x3c00);paint(WorldRay::SingularTransmission,0x3c00,0x3c00,0);
    paint(WorldRay::Volume,0,0,0);
    paint(WorldRay::DiffuseTransmission,0x3c00,0,0x3c00);
    auto& material=*buffer<Material>(Materials);
    material=finish({.75f,.75f,.75f});material.surface.roughness=.55f;
    auto& lamp=*buffer<Light>(Lights);lamp={};
    quad(0,{-1,0,-1},{1,0,-1},{1,0,1},{-1,0,1},0);
    const Vec direct=patch(0), continued=patch(1);
    require(direct.x>.009f&&direct.y>.60f&&direct.z==0.f,"direct light merged diffuse and glossy world outputs");
    require(length(direct-continued)<.06f,"light sampling and BSDF paths disagreed about ray-dependent lighting");

    auto& closure=material.closures[0];
    material.flags=ShaderComposition;material.graph_count=2;material.closure_count=1;
    closure.weight=0;std::fill_n(closure.outputs,ShaderOutputCount,absent);
    auto* program=buffer<CadShaderInstruction>(ShaderInstructions);
    program[0]={CadShaderOp::Constant,0,0,0,1,1,1,1};
    program[1]={CadShaderOp::Constant,0,0,0,.3f,.3f,.3f,1};
    closure.kind=CadShaderClosureKind::Glossy;
    const Vec sharp=patch(1);
    require(length(sharp-Vec{0,1,1})<.001f,"a perfect reflection missed the singular branch");
    closure.kind=CadShaderClosureKind::Glass;
    const Vec sharp_glass=patch(1);
    require(sharp_glass.x>.38f&&sharp_glass.y>.40f&&sharp_glass.z>.01f&&sharp_glass.z<.09f,
        "sharp glass did not separate singular reflection and refraction");
    closure.outputs[ShaderRoughness]=1;
    const Vec rough_glass=patch(1);
    require(rough_glass.z>.28f&&rough_glass.x>.01f&&rough_glass.y==0.f,
        "rough refraction read the glossy reflection or camera output");
    closure.kind=CadShaderClosureKind::Transparent;
    require(length(patch(1)-Vec{.25f,.125f,.125f})<.001f,"transparent pass-through lost the camera ray type");

    closure.kind=CadShaderClosureKind::Translucent;
    const Vec transmitted=patch(0), transmission_bounce=patch(1);
    require(transmitted.x>.85f&&transmitted.y==0.f&&transmitted.z>.85f,
        "direct diffuse transmission did not read its world branch");
    require(length(transmitted-transmission_bounce)<.10f,"diffuse transmission sample and BSDF used different world branches");
    frame.world_intensity=0.f;
    lamp={{0,2,0},zero,zero,zero,{0,1,0},16.f,0,0,0,0,0,Point,0};
    const Vec backlit=patch(0);
    require(backlit.y>1.f&&backlit.x==0.f&&backlit.z==0.f,"translucent material did not respond to a backlight");
    lamp.position.y=-2.f;
    require(maximum(patch(0))==0.f,"translucent material reflected the front light");
    frame.world_intensity=1.f;
    closure.kind=CadShaderClosureKind::Glossy;
    paint(WorldRay::Glossy,0,0,0);
    constexpr float radius=.11f;
    frame.world_disk_count=1;
    frame.world_disks[0].direction={0,-1,0};frame.world_disks[0].radius=radius;
    frame.world_disks[0].irradiance[world_ray_index(WorldRay::Glossy)]={.6f,0,0};
    lamp={zero,{0,1,0},zero,zero,white,.6f,0,0,0,0,0,Sun,1,WorldSunEmitter,radius,absent,0};
    const Vec sun=patch(0);
    require(sun.x>.4f&&sun.y==0.f&&sun.z==0.f,"a glossy-only sky sun reused the proposal color or diffuse branch");

    volume_room(CadVolumeKind::Scatter,false,false,true);
    require(maximum(patch(1))==0.f,"the volume scattered diffuse-only world light");
    paint_world_plane(2,32,0x3c00,0,0x3c00);
    const Vec volume=patch(1);
    require(volume.x>.03f&&volume.z>.03f&&volume.y==0.f,"the volume did not sample its own world branch");
    std::printf("World routes diffuse %.4f glossy %.4f rough transmission %.4f volume %.4f\n",
        continued.y,continued.x,rough_glass.z,volume.z);
}

CadShaderInstruction path_socket(CadLightPathSocket socket) {
    return {CadShaderOp::LightPath,static_cast<unsigned>(socket),0,0,0,0,0,1};
}

void material_surface_paths() {
    using Socket=CadLightPathSocket;
    using Op=CadShaderOp;
    require(cad_trace_allocate(8,4,2,0,0,0,7,0,0,width,height),"material path fixture allocation failed");
    auto& frame=*buffer<Frame>(FrameData);
    frame={{0,-3,0},{0,1,0},{1,0,0},{0,0,1},zero,.25f,0,0,1,0,1,0};
    auto* materials=buffer<Material>(Materials);
    materials[0]=finish(white);materials[0].flags=ShaderComposition;
    materials[0].graph_count=1;materials[0].closure_count=1;
    auto& first=materials[0].closures[0];
    first.kind=CadShaderClosureKind::Glossy;first.weight=0;
    std::fill_n(first.outputs,ShaderOutputCount,absent);
    materials[1]=finish(zero);materials[1].layers.emission_strength=1.f;
    materials[1].layers.specular_intensity=0.f;
    materials[1].graph_begin=1;materials[1].graph_count=6;
    materials[1].graph_outputs[ShaderEmissionColor]=5;
    auto* instructions=buffer<CadShaderInstruction>(ShaderInstructions);
    instructions[0]={Op::Constant,0,0,0,1,1,1,1};
    auto* graph=instructions+1;
    graph[3]={Op::Constant,0,0,0,.125f,.125f,.125f,1};
    graph[4]={Op::Multiply,2,3,0,0,0,0,1};
    const auto sockets=[&](Socket r,Socket g,Socket b,bool scale=false) {
        graph[0]=path_socket(r);graph[1]=path_socket(g);graph[2]=path_socket(b);
        graph[5]={Op::Combine,0,1,scale?4u:2u,0,0,0,1};
    };
    const auto panel=[](unsigned index,float y,unsigned material) {
        quad(index,{-2,y,-2},{2,y,-2},{2,y,2},{-2,y,2},material,0,index);
    };
    panel(0,0,0);panel(1,-4,1);
    sockets(Socket::IsCamera,Socket::IsGlossy,Socket::IsSingular);
    require(length(patch(1)-Vec{0,1,1})<.001f,"mirror did not evaluate the reflected material path");
    frame.forward={0,-1,0};frame.right={-1,0,0};
    require(length(patch(0)-Vec{1,0,0})<.001f,"direct material view did not use the camera branch");
    frame.forward={0,1,0};frame.right={1,0,0};
    sockets(Socket::RayDepth,Socket::GlossyDepth,Socket::RayLength,true);
    require(length(patch(1)-Vec{1,1,.5f})<.001f,"reflected distance or bounce counters were incorrect");

    panel(1,4,1);first.kind=CadShaderClosureKind::Transparent;
    sockets(Socket::IsCamera,Socket::TransparentDepth,Socket::RayLength,true);
    require(length(patch(0)-Vec{1,1,.875f})<.001f,"transparency reset the camera path or its traveled distance");
    sockets(Socket::RayDepth,Socket::DiffuseDepth,Socket::GlossyDepth);
    require(maximum(patch(0))==0.f,"transparent crossings counted as regular bounces");
    first.kind=CadShaderClosureKind::Glass;
    sockets(Socket::IsTransmission,Socket::TransmissionDepth,Socket::GlossyDepth);
    const Vec glass=patch(1);
    require(glass.x>.35f&&glass.x<.52f&&cad_trace::abs(glass.x-glass.y)<.0001f&&glass.z==0.f,
        "glass did not advance the transmission counters independently");
    graph[0].a=static_cast<unsigned>(Socket::Count);
    require(!cad_trace_build(),"accepted an invalid material light path socket");
}

void material_shadow_and_volume_paths() {
    using Socket=CadLightPathSocket;
    require(cad_trace_allocate(12,6,3,1,0,0,4,0,0,width,height),"shadow path fixture allocation failed");
    *buffer<Frame>(FrameData)={{0,-3,0},{0,1,0},{1,0,0},{0,0,1},zero,.22f,0,0,1,0,1,0};
    *buffer<Light>(Lights)={zero,{-.6f,.8f,0},zero,zero,white,4,0,0,0,0,0,Sun,1};
    auto* materials=buffer<Material>(Materials);
    materials[0]=finish(white);materials[0].layers.specular_intensity=0.f;
    auto* graph=buffer<CadShaderInstruction>(ShaderInstructions);
    graph[0]=path_socket(Socket::IsShadow);graph[1]=path_socket(Socket::RayDepth);
    graph[2]={CadShaderOp::Multiply,0,1,0,0,0,0,1};
    graph[3]=path_socket(Socket::TransparentDepth);
    for(unsigned id=1;id<3;++id) {
        auto& material=materials[id];material=finish(white);
        material.flags=ShaderComposition;material.graph_count=4;material.closure_count=1;
        auto& closure=material.closures[0];
        closure.kind=CadShaderClosureKind::Transparent;closure.weight=id+1;
        std::fill_n(closure.outputs,ShaderOutputCount,absent);
    }
    quad(0,{-2,0,-2},{2,0,-2},{2,0,2},{-2,0,2},0);
    quad(1,{.2f,-.6f,-.5f},{.7f,-.6f,-.5f},{.7f,-.6f,.5f},{.2f,-.6f,.5f},1);
    quad(2,{.7f,-1.2f,-.5f},{1.2f,-1.2f,-.5f},{1.2f,-1.2f,.5f},{.7f,-1.2f,.5f},2);
    require(patch(0).x>.9f,"shadow and transparent-depth branches did not let light through both panels");
    graph[0]=path_socket(Socket::IsCamera);
    require(maximum(patch(0))==0.f,"shadow ray was evaluated as a camera ray");

    volume_room(CadVolumeKind::Emission);
    auto* volume_materials=buffer<Material>(Materials);
    volume_materials[1].layers.emission_strength=0.f;
    volume_materials[0].volume_flags|=VolumePathDependent;
    volume_materials[0].volumes[0].outputs[VolumeEmissionStrength]=3;
    auto& volume_gate=buffer<CadShaderInstruction>(ShaderInstructions)[3];
    volume_gate=path_socket(Socket::IsCamera);
    require(length(patch(0)-Vec{.5f,.24f,.1f})<.001f,"volume evaluated without its camera path");
    volume_gate=path_socket(Socket::IsShadow);
    require(maximum(patch(0))==0.f,"the camera read a shadow-only volume branch");
}
}

void world_volume_transport() {
    require(cad_trace_allocate(4,2,2,1,0,0,4,8,4,width,height),"world medium allocation failed");
    auto& frame=*buffer<Frame>(FrameData);
    frame={{0,-3,0},{0,1,0},{1,0,0},{0,0,1},zero,.2f,0,1,1,0,1,1};
    frame.world_graph=1;frame.world_volume=2;
    paint_world_plane(0,32,0x3c00,0x3c00,0x3c00);
    auto* materials=buffer<Material>(Materials);
    materials[0]=finish(zero);materials[0].flags=ShaderComposition;
    materials[0].graph_count=1;materials[0].closure_count=1;
    auto& emitter=materials[0].closures[0];
    emitter.kind=CadShaderClosureKind::Emission;emitter.weight=0;
    std::fill_n(emitter.outputs,ShaderOutputCount,absent);
    materials[1]=finish(zero);materials[1].flags=Volumetric;materials[1].volume_flags=VolumeOnly;
    materials[1].volume_count=1;materials[1].graph_count=4;
    auto& layer=materials[1].volumes[0];
    layer.kind=CadVolumeKind::Absorption;layer.weight=0;
    std::fill_n(layer.outputs,VolumeOutputCount,absent);
    layer.outputs[VolumeColor]=1;layer.outputs[VolumeDensity]=2;
    auto* graph=buffer<CadShaderInstruction>(ShaderInstructions);
    graph[0]={CadShaderOp::Constant,0,0,0,1,1,1,1};
    graph[1]={CadShaderOp::Constant,0,0,0,0,.5f,1,1};
    graph[2]={CadShaderOp::Constant,0,0,0,.4f,.4f,.4f,1};
    graph[3]={CadShaderOp::Constant,0,0,0,.2f,.4f,.8f,1};
    auto& light=*buffer<Light>(Lights);light={};
    quad(0,{-2,0,-2},{2,0,-2},{2,0,2},{-2,0,2},0);
    const Vec finite=patch(0);
    require(length(finite-volume_transmittance({1.2f,.6f,0}))<.001f,"world absorption did not integrate over model distance");
    frame.forward={0,-1,0};frame.right={-1,0,0};
    require(length(patch(0)-Vec{0,0,1})<.001f,"infinite world absorption discarded a clear channel or leaked the environment");
    materials[0]=finish(zero);materials[0].layers.specular_intensity=0.f;
    layer.kind=CadVolumeKind::Principled;
    layer.outputs[VolumeColor]=0;layer.outputs[VolumeEmissionColor]=3;layer.outputs[VolumeEmissionStrength]=2;
    require(length(patch(0)-Vec{.2f,.4f,.8f})<.001f,"infinite emission did not integrate to its source function");

    layer.kind=CadVolumeKind::Scatter;
    light={{.25f,-2,.4f},{0,0,-1},zero,zero,white,10,0,0,0,0,0,Point,1};
    require(patch(0).x>.02f,"a finite point lamp did not illuminate the world medium");
    light.kind=Sun;light.direction={0,0,-1};
    require(maximum(patch(0))==0.f,"light from infinity passed through the world medium");
    frame.world_volume=1;
    require(!cad_trace_build(),"accepted a non-volume world material slot");
}

void anisotropic_reflection() {
    Surface surface{};
    surface.kind=CadShaderClosureKind::Principled;
    surface.base=white;surface.normal={0,0,1};surface.metallic=1.f;
    surface.roughness=.4f;surface.ior=1.5f;surface.specular=1.f;
    const Vec view{0,0,1}, x=unit({.37f,0,1}), y=unit({0,.37f,1});
    const auto response=[&](Vec light){return evaluate_bsdf(surface,view,light,1.f/1.5f);};
    require(length(response(x).glossy-response(y).glossy)<.0001f,"zero anisotropy did not preserve the isotropic lobe");
    surface.anisotropy=.9f;
    const auto along=response(x), across=response(y);
    require(along.glossy.x>8.f*across.glossy.x&&along.glossy_pdf>8.f*across.glossy_pdf,"brush did not stretch the GGX response and PDF together");
    const auto moments=[&](){
        Random random{10029};float xx=0.f, yy=0.f;
        for(unsigned i=0;i<2048;++i){
            const auto ray=scatter_bsdf(surface,view,1.f/1.5f,random);
            if(ray.pdf<=0.f)continue;
            xx+=square(ray.direction.x);yy+=square(ray.direction.y);
            require(cad_trace::abs(ray.pdf-response(ray.direction).pdf)<.00001f,"brush sampling and evaluation PDFs disagreed");
        }
        return Vec{xx,yy,0};
    };
    const Vec horizontal=moments();
    require(horizontal.x>3.f*horizontal.y,"GGX half vectors ignored the brush direction");
    surface.anisotropy_rotation=.25f;
    const Vec vertical=moments();
    require(vertical.y>3.f*vertical.x&&length(response(y).glossy-along.glossy)<.0001f,"a quarter turn did not rotate the highlight and sampler together");
    surface.anisotropy_rotation=0;surface.anisotropy=-.9f;
    require(length(response(y).glossy-along.glossy)<.0001f,"negative anisotropy did not swap the broad and narrow directions");
    surface.anisotropy=.9f;surface.tangent={0,1,2};
    require(length(response(y).glossy-along.glossy)<.0001f,"the authored tangent was not projected onto the surface");
}

void thin_film_reflection_and_transmission() {
    const Vec f0{.025f,.025f,.025f};
    const Vec bare=coated_reflectance({0,1.33f},f0,.61f,1.5f,0.f);
    require(length(coated_reflectance({550,1.f},f0,.61f,1.5f,0.f)-bare)<1e-6f,"optically absent film changed the bare reflection");
    require(length(coated_reflectance({550,1.5f},f0,.61f,1.5f,0.f)-bare)<1e-6f,"index-matched film changed the bare reflection");
    const Vec first=coated_reflectance({280,1.6f},f0,.87f,1.5f,0.f);
    const Vec thick=coated_reflectance({660,1.6f},f0,.87f,1.5f,0.f);
    const Vec oblique=coated_reflectance({280,1.6f},f0,.5f,1.5f,0.f);
    require(length(first-thick)>.008f&&length(first-oblique)>.015f,"film ignored thickness or incidence angle");
    require(length(coated_dielectric({400,1.33f},.3f,1.5f,1.5f)-white)<.000001f,"film leaked through total internal reflection");

    Surface glass{};
    glass.kind=CadShaderClosureKind::Glass;glass.base=white;glass.normal={0,0,1};
    glass.ior=1.5f;glass.transmission=1.f;glass.film={420,1.8f};
    const float eta=1.f/1.5f;
    const Vec view=unit({.5f,0,1});
    const Vec expected=coated_dielectric(glass.film,view.z,eta,glass.ior);
    Vec reflected=zero,transmitted=zero;
    constexpr unsigned trials=12000;
    Random random{428521};
    for(unsigned i=0;i<trials;++i){
        const Scatter ray=scatter_bsdf(glass,view,eta,random);
        if(ray.transmitted)transmitted+=ray.weight/square(eta);
        else reflected+=ray.weight;
    }
    require(length(reflected/trials-expected)<.014f&&length(transmitted/trials-(white-expected))<.014f,
        "coated glass lost spectral energy or used inconsistent branch probabilities");
    glass.ior=1.f;glass.roughness=.28f;
    const Vec mirror=reflect(-view,glass.normal);
    require(evaluate_bsdf(glass,view,mirror,1.f).glossy_pdf>0.f,"an index-matched substrate lost thin-film reflection");
}

int main() {
    require(cad_trace_abi() == 26, "unexpected tracer ABI");
    world_solar_disc();
    independent_world_background();
    world_ray_routing();
    material_surface_paths();
    material_shadow_and_volume_paths();
    world_volume_transport();
    anisotropic_reflection();
    thin_film_reflection_and_transmission();
    hdr_emissive_texture();
    area_shapes();
    area_spread();
    nearby_light_importance();
    emissive_mesh_tree();
    adaptive_sampling();
    light_group_passes();
    subsurface_scattering();
    extended_sources();
    ies_lamps();
    require(!cad_trace_allocate(3, 1, 1, 0, 0, 0, 0, 0, 1, 64, 64), "accepted an incomplete environment");
    cornell_room();
    const Vec direct = patch(0), indirect = patch(4);
    std::printf("Neutral wall direct %.4f %.4f %.4f, global %.4f %.4f %.4f\n", direct.x,direct.y,direct.z,indirect.x,indirect.y,indirect.z);
    require(direct.x > .01f && cad_trace::abs(direct.x - direct.y) < .00001f, "direct sample must be lit and neutral");
    require(indirect.x > direct.x * 1.10f && indirect.x > indirect.y * 1.06f, "indirect red wall light did not reach the neutral wall");
    const Vec repeat = patch(4);
    require(repeat.x == indirect.x && repeat.y == indirect.y && repeat.z == indirect.z, "trace is nondeterministic");
    const Vec* filtered = cad_trace_denoise();
    const Vec* raw = buffer<Vec>(Film);
    require(filtered && filtered != raw, "denoising must retain the raw film");
    require(variation(filtered) < variation(raw) * .75f, "denoising did not reduce neutral wall noise");
    buffer<Face>(Faces)[0].c = 16;
    require(!cad_trace_build(), "accepted a face with an out-of-range vertex");
    require(!cad_trace_render_rows(0,4,0,height), "rendered an invalidated scene");
    dielectric_room();
    const Vec through_glass = patch(5);
    std::printf("Emissive panel through tinted dielectric %.4f %.4f %.4f\n", through_glass.x, through_glass.y, through_glass.z);
    require(through_glass.z > .24f && through_glass.z > through_glass.x * 2.f, "dielectric did not transmit and attenuate the emissive panel");
    unlit_panorama_with_ambient();
    require(maximum(patch(0)) > .06f, "the HDRI's zero intensity suppressed studio ambient illumination");

    const auto close=[](Vec a, Vec b) {return length(a-b)<.0001f;};
    composed_room(.75f,.25f,false);
    const Vec mixed=patch(0);
    require(close(mixed,{.6f,0.f,.1f}), "Mix Shader did not preserve weighted radiance");
    composed_room(1.f,1.f,false);
    const Vec added=patch(0);
    require(close(added,{.8f,0.f,.4f}), "Add Shader did not preserve summed radiance");
    composed_room(.35f,.65f,true);
    const Vec tint=patch(0);
    std::printf("Composed energy mix %.3f %.3f %.3f, add %.3f %.3f %.3f, tint %.3f %.3f %.3f\n",
        mixed.x,mixed.y,mixed.z,added.x,added.y,added.z,tint.x,tint.y,tint.z);
    require(close(tint,{.165f,.3f,.39f}), "colored transparent closure did not pass radiance with zero bounces");
    require(cad_trace::abs(dielectric_fresnel(1.f,1.f/1.5f)-.04f)<.00001f &&
        dielectric_fresnel(.5f,1.5f)==1.f && dielectric_fresnel(0.f,1.f)==0.f,
        "dielectric Fresnel disagrees with normal incidence, total internal reflection, or an equal IOR");

    for (unsigned kind=Point;kind<=Area;++kind) {
        linked_room(kind);
        const Vec blocked=patch(0);
        auto* profiles=buffer<LightLinks>(LinkProfiles);
        profiles[1].blockers=1u;
        const Vec unblocked=patch(0);
        profiles[0].receivers=1u;
        const Vec rejected=patch(0);
        profiles[0].receivers=2u;
        const Vec linked=patch(0);
        std::printf("Light %u center red blocked %.5f, unblocked %.5f, rejected %.5f, linked %.5f, blue %.5f\n",
            kind,blocked.x,unblocked.x,rejected.x,linked.x,rejected.z);
        require(blocked.x<.00001f && unblocked.x>.025f && rejected.x<.00001f && linked.x>.025f,
            "a linked direct light ignored receiver or blocker membership");
        require(unblocked.z>.025f && rejected.z>.025f && linked.z<.00001f, "linking one lamp affected the other lamp");
        require(cad_trace::abs(unblocked.x-linked.x)<linked.x*.15f && cad_trace::abs(blocked.z-rejected.z)<rejected.z*.15f,
            "receiver filtering changed the energy of an allowed lamp");
    }
    linked_room(Area,true);
    const Vec unlinked_mirror=patch(1);
    buffer<LightLinks>(LinkProfiles)[1].blockers=1u;
    const Vec linked_mirror=patch(1);
    buffer<LightLinks>(LinkProfiles)[0].receivers=1u;
    const Vec unlit_mirror=patch(1);
    std::printf("Area mirror red blocked %.4f, unblocked %.4f, rejected %.4f\n",unlinked_mirror.x,linked_mirror.x,unlit_mirror.x);
    require(unlinked_mirror.x<.00001f && linked_mirror.x>.25f && unlit_mirror.x<.00001f,
        "delta reflection ignored area-light links");
    buffer<LightLinks>(LinkProfiles)[0].receivers=2u;
    require(!cad_trace_build(), "accepted a light link to an out-of-range slot");

    for(unsigned kind=Point;kind<=Area;++kind){
        linked_room(kind,false,63,31);
        const Vec blocked=patch(0);
        auto* profiles=buffer<LightLinks>(LinkProfiles);
        profiles[1].blockers=light_bit(63);
        const Vec lit=patch(0);
        profiles[0].receivers=light_bit(63);
        const Vec denied=patch(0);
        require(blocked.x<.00001f&&lit.x>.025f&&denied.x<.00001f&&denied.z>.025f,
            "slot 64 shadow or receiver filtering aliased slot 32");
    }
    linked_room(Area,true,32);
    buffer<LightLinks>(LinkProfiles)[1].blockers=light_bit(32);
    require(patch(1).x>.25f,"slot 33 shadow link was lost along a mirror ray");
    buffer<LightLinks>(LinkProfiles)[0].receivers=light_bit(32);
    require(patch(1).x<.00001f,"slot 33 receiver link was lost along a mirror ray");
    buffer<LightLinks>(LinkProfiles)[0].receivers=light_bit(63);
    require(!cad_trace_build(),"accepted a high-word link beyond the available lights");

    volume_room(CadVolumeKind::Absorption,true);
    const Vec optical{.28f,.528f,.128f};
    const Vec overlap=patch(0);
    require(length(overlap-volume_transmittance(optical*3.f))<.0004f,"overlapping volumes lost optical distance");
    buffer<Frame>(FrameData)->eye.y=0.f;
    const Vec inside=patch(0);
    require(length(inside-volume_transmittance(optical*1.5f))<.0004f,"the camera inside a volume lost attenuation");

    volume_room(CadVolumeKind::Absorption);
    buffer<Frame>(FrameData)->eye.y=0.f;
    auto* slotted_faces=buffer<Face>(Faces);
    for(unsigned face=2;face<4;++face){
        slotted_faces[face].material=1;
        slotted_faces[face].interior_material=0;
    }
    const Vec slotted=patch(0);
    require(length(slotted-volume_transmittance(optical))<.0004f,"a face's emissive finish replaced the containing solid's interior");
    slotted_faces[2].interior_material=2;
    require(!cad_trace_build(),"accepted an invalid interior material slot");

    volume_room(CadVolumeKind::Emission);
    buffer<Material>(Materials)[1].layers.emission_strength=0.f;
    const Vec emission=patch(0);
    require(length(emission-Vec{.5f,.24f,.1f})<.0004f,"volume emission did not integrate over world distance");

    volume_room(CadVolumeKind::Principled);
    buffer<Material>(Materials)[0].volumes[0].outputs[VolumeColor]=3;
    const Vec layered_volume=patch(0);
    require(length(layered_volume-volume_transmittance(optical*2.f)-Vec{.25f,.12f,.05f}*emission_integral(optical,2.f))<.0005f,
        "a principled volume did not combine absorption and emission");

    volume_room(CadVolumeKind::Scatter);
    require(maximum(patch(0))<.00001f,"unlit scattering glowed");
    buffer<Light>(Lights)->intensity=3.f;
    auto* phase=buffer<CadShaderInstruction>(ShaderInstructions)+3;
    phase->x=-.45f;
    const Vec back_scatter=patch(0);
    phase->x=.45f;
    const Vec forward_scatter=patch(0);
    require(forward_scatter.x>back_scatter.x*5.f&&forward_scatter.x>.1f,"anisotropy did not alter a light beam");
    buffer<Light>(Lights)->casts_shadows=1;
    require(maximum(patch(0))<.00001f,"a solid blocker did not shadow the volume");
    buffer<Light>(Lights)->casts_shadows=0;
    buffer<LightLinks>(LinkProfiles)->receivers=1;
    require(maximum(patch(0))<.00001f,"a fog volume ignored a lamp's receiver links");

    volume_room(CadVolumeKind::Scatter,false,false,false,63);
    buffer<Light>(Lights)[63].intensity=3.f;
    require(maximum(patch(0))>.03f,"slot 64 failed to illuminate a fog volume");
    buffer<LightLinks>(LinkProfiles)->receivers=light_bit(63);
    require(maximum(patch(0))<.00001f,"a fog volume ignored a slot 64 receiver link");

    volume_room(CadVolumeKind::Absorption,false,true);
    const Vec heterogeneous=patch(0);
    const auto* film=buffer<Vec>(Film);
    float lo=1.f,hi=0.f;
    for (unsigned y=11;y<45;++y) for (unsigned x=12;x<58;++x) {
        const float value=film[y*width+x].y/samples;
        lo=min(lo,value);hi=max(hi,value);
    }
    std::printf("Volume overlap %.4f %.4f %.4f, camera inside %.4f %.4f %.4f, emission %.4f %.4f %.4f\n",
        overlap.x,overlap.y,overlap.z,inside.x,inside.y,inside.z,emission.x,emission.y,emission.z);
    std::printf("Volume directional response forward %.4f, backward %.4f, procedural average %.4f and range %.4f\n",
        forward_scatter.x,back_scatter.x,heterogeneous.y,hi-lo);
    require(hi-lo>.12f,"a noise-driven density did not vary across the volume");
}
