#include "cad_trace_volume.h"

namespace cad_trace {
namespace {
bool inside(Bounds bounds, Vec point) {
    return point.x>=bounds.lower.x && point.x<=bounds.upper.x && point.y>=bounds.lower.y && point.y<=bounds.upper.y
        && point.z>=bounds.lower.z && point.z<=bounds.upper.z;
}

template<class Each>
void for_lobes(const VolumeData& data, const VolumeStack& stack, Vec position, Vec direction, const CadShaderPath& path, Each each) {
    for (unsigned index=0;index<stack.count;++index) {
        const auto instance=stack.active[index];
        const auto& program=data.materials->programs[instance.material].volume;
        const auto& profile=data.profiles[instance.material];
        if (program.flags & (VolumeVarying | VolumePathDependent)) {
            CadShaderRegisters registers;
            volume_shader_registers(*data.materials,instance.material,position+data.origin,direction,registers,path);
            for (unsigned lobe=0;lobe<program.count;++lobe) each(volume_lobe(program.closures[lobe],registers),instance.receivers);
        } else {
            for (unsigned lobe=0;lobe<program.count;++lobe) each(profile.homogeneous[lobe],instance.receivers);
        }
    }
}

float mean(Vec v) { return (v.x+v.y+v.z)/3.f; }

struct VolumeSample { Vec scattering; float anisotropy, mass; LightMask receivers; };
VolumeSample pick_scattering(const VolumeData& data, const VolumeStack& stack, Vec point, Vec direction, Random& random,
    const CadShaderPath& path) {
    VolumeSample selected{};
    float sum=0.f;
    for_lobes(data,stack,point,direction,path,[&](const VolumeLobe& lobe,LightMask mask) {
        const float mass=maximum(lobe.scattering);
        if (mass<=0.f) return;
        sum+=mass;
        if (random.next()*sum<mass) selected={lobe.scattering,lobe.anisotropy,mass,mask};
    });
    if (selected.mass>0.f) selected.scattering=selected.scattering*(sum/selected.mass);
    return selected;
}
}

void build_volumes(VolumeData& data, unsigned material_count) {
    data.active=data.world_material!=absent;
    data.bounds={white*infinity,white*(-infinity)};
    bool authored=false;
    for (unsigned id=0;id<material_count;++id) {
        const auto& program=data.materials->programs[id].volume;
        if (!program.count) continue;
        authored=true;
        auto& profile=data.profiles[id];
        profile={};
        profile.step=infinity;
        if (program.flags & VolumeVarying) {
            const float tile=data.materials->materials[id].surface.repeat_metres;
            profile.step=clamp(tile*.08f,.001f,.16f);
        }
        if (program.flags & (VolumeVarying | VolumePathDependent)) {
            for (unsigned i=0;i<program.count;++i) {
                const auto kind=program.closures[i].kind;
                profile.scattering|=kind==CadVolumeKind::Scatter||kind==CadVolumeKind::Principled;
                profile.emission|=kind==CadVolumeKind::Emission||kind==CadVolumeKind::Principled;
            }
        } else {
            CadShaderRegisters registers;
            volume_shader_registers(*data.materials,id,data.origin,{0.f,0.f,-1.f},registers,{});
            for (unsigned i=0;i<program.count;++i) {
                auto& lobe=profile.homogeneous[i];
                lobe=volume_lobe(program.closures[i],registers);
                profile.scattering|=maximum(lobe.scattering)>0.f;
                profile.emission|=maximum(lobe.emission)>0.f;
            }
        }
    }
    if (!authored) return;
    const auto& geometry=*data.geometry;
    for (unsigned index=0;index<geometry.face_count;++index) {
        const auto& face=geometry.faces[index];
        if (!geometry.volume_materials[face.interior()]) continue;
        data.active=true;
        const unsigned vertices[]{face.a,face.b,face.c};
        for (unsigned vertex:vertices) {
            const Vec point=geometry.vertices[vertex].position;
            data.bounds.lower=min(data.bounds.lower,point);
            data.bounds.upper=max(data.bounds.upper,point);
        }
    }
}

void cross_volume(const VolumeData& data, VolumeStack& stack, unsigned index, bool entering) {
    const auto& geometry=*data.geometry;
    const Face& face=geometry.faces[index];
    const unsigned material=face.interior();
    if (!geometry.volume_materials[material]) return;
    const unsigned first_object=data.world_material==absent?0u:1u;
    for (unsigned i=first_object;i<stack.count;++i) {
        if (stack.active[i].object!=face.object) continue;
        if (!entering) stack.active[i]=stack.active[--stack.count];
        return;
    }
    if (entering && stack.count<max_active_volumes+first_object)
        stack.active[stack.count++]={face.object,material,face_links(geometry,index).receivers};
}

VolumeStack initial_volumes(const VolumeData& data, Vec position, LightMask blocker_bit) {
    VolumeStack stack{};
    if(data.world_material!=absent)stack.active[stack.count++]={absent,data.world_material,0};
    if (!data.active || !inside(data.bounds,position)) return stack;
    const auto& geometry=*data.geometry;
    const Vec direction=unit({.4112f,.8227f,.3927f});
    const float start=length(data.bounds.upper-data.bounds.lower)+1.f;
    Ray probe=ray(position-direction*start,direction);
    for (unsigned crossing=0;crossing<256;++crossing) {
        const float remaining=dot(position-probe.origin,direction)-1e-6f;
        if (remaining<=0.f) break;
        const Hit hit=intersect(geometry,probe,remaining,blocker_bit,true);
        if (hit.face==absent) break;
        const Vec outward=face_normal(geometry,hit.face);
        cross_volume(data,stack,hit.face,dot(direction,outward)<0.f);
        probe=surface_ray(probe.origin+direction*hit.distance,outward,direction);
    }
    return stack;
}

VolumeSegment travel_volume(const VolumeData& data, const VolumeStack& stack, Ray beam, float distance, Vec absorption, Random* random,
    const CadShaderPath& path) {
    VolumeSegment result{zero,white,distance,0.f,0,false};
    const bool unbounded=distance>=infinity;
    if (distance<=0.f || (unbounded&&data.world_material==absent)) return result;
    float spacing=infinity;
    bool scattering=false, emission=false;
    for (unsigned index=0;index<stack.count;++index) {
        const auto& profile=data.profiles[stack.active[index].material];
        spacing=min(spacing,profile.step);
        scattering|=profile.scattering;
        emission|=profile.emission;
    }
    const bool sample=scattering && random;
    const unsigned channel=sample?static_cast<unsigned>(min(2.f,random->next()*3.f)):0;
    const float target=sample?-volume_log(clamp(random->next(),1e-7f,1.f-1e-7f)):infinity;
    const unsigned steps=unbounded?1u:static_cast<unsigned>(min(95.f,distance/spacing))+1;
    const float size=distance/static_cast<float>(steps);
    Vec depth=zero;
    for (unsigned index=0;index<steps;++index) {
        const float start=size*index;
        const Vec midpoint=unbounded?beam.origin:beam.origin+beam.direction*(start+size*.5f);
        Vec extinction=absorption, emitted=zero;
        for_lobes(data,stack,midpoint,beam.direction,path,[&](const VolumeLobe& lobe,LightMask) {
            extinction+=lobe.absorption+lobe.scattering;
            emitted+=lobe.emission;
        });
        if (sample && !result.collided && extinction[channel]>0.f && (unbounded||depth[channel]+extinction[channel]*size>=target)) {
            const float travel=clamp((target-depth[channel])/extinction[channel],0.f,size);
            const Vec transmitted=volume_transmittance(depth+extinction*travel);
            const float pdf=mean(transmitted*extinction);
            const auto scatter=pick_scattering(data,stack,midpoint,beam.direction,*random,path);
            result.weight=pdf>1e-20f ? transmitted*scatter.scattering/pdf : zero;
            result.distance=start+travel;
            result.anisotropy=scatter.anisotropy;
            result.receivers=scatter.receivers;
            result.collided=true;
            if (!emission) break;
        }
        if(unbounded){
            const auto integrated=[](float e,float extinction){return e<=0.f?0.f:extinction>0.f?min(1e6f,e/extinction):1e6f;};
            if(random&&emission)result.emission={integrated(emitted.x,extinction.x),integrated(emitted.y,extinction.y),integrated(emitted.z,extinction.z)};
            depth={extinction.x>0.f?80.f:0.f,extinction.y>0.f?80.f:0.f,extinction.z>0.f?80.f:0.f};
        }else{
            if (random && maximum(emitted)>0.f) result.emission+=volume_transmittance(depth)*emitted*emission_integral(extinction,size);
            depth+=extinction*size;
        }
    }
    if (!result.collided) {
        result.weight=volume_transmittance(depth);
        if (sample) {
            const float probability=mean(result.weight);
            result.weight=probability>1e-20f?result.weight/probability:zero;
        }
    }
    return result;
}
}
