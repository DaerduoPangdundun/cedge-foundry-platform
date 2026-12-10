#include "cad_trace_lighting.h"
#include "cad_trace_ies.h"
#include "cad_panorama.h"

namespace cad_trace {
namespace {
constexpr float two_pi = 2.f * pi;
constexpr float four_pi = 4.f * pi;

const unsigned short* world_plane(const Lighting& lighting, WorldRay ray) {
    const unsigned stride=lighting.world_width*lighting.world_height*4;
    return lighting.environment+stride*lighting.frame->world_plane[world_ray_index(ray)];
}
const WorldDisk* world_disk(const Lighting& lighting,const Light& lamp) {
    return lamp.world_disk==absent ? nullptr : lighting.frame->world_disks+lamp.world_disk;
}
Vec disk_radiance(const WorldDisk& disk,WorldRay ray) {
    return disk.irradiance[world_ray_index(ray)]/(pi*square(disk.radius));
}
bool hits_disk(Vec axis,float radius,Vec direction) {
    if (dot(axis,direction)<=0.f) return false;
    const Vec tangent=cross(axis,direction);
    return dot(tangent,tangent)<=square(radius);
}
float row_height(const Lighting& lighting, unsigned row) {
    return clamp(cosine(pi * row / lighting.world_height), -1.f, 1.f);
}
Vec world_uv(const Lighting& lighting, Vec direction) {
    const Frame& frame = *lighting.frame;
    return panorama_uv(rotate_z(direction, frame.world_cos, -frame.world_sin));
}
unsigned index_below(float coordinate, unsigned extent) {
    const unsigned index = static_cast<unsigned>(coordinate * extent);
    return index < extent ? index : extent - 1;
}
double weight(const double* cdf, unsigned index) { return cdf[index] - (index ? cdf[index - 1] : 0.0); }
unsigned choose(const double* cdf, unsigned count, double sample) {
    unsigned lo = 0, hi = count;
    while (lo < hi) {
        const unsigned mid = lo + (hi - lo) / 2;
        if (cdf[mid] <= sample) lo = mid + 1;
        else hi = mid;
    }
    return lo < count ? lo : count - 1;
}

double analytic_weight(const Lighting& lighting, unsigned index, Vec position, LightMask receivers) {
    if (receivers & light_bit(index)) return 0.0;
    const double power = weight(lighting.powers, index);
    const Light& lamp = lighting.lights[index];
    if (power <= 0.0 || lamp.kind == Sun || lighting.proposal_coverage <= 0.f) return power;
    const Vec offset = position - lamp.position;
    const float distance_squared = dot(offset, offset);
    const float radius_squared = lamp.kind == Area ? .25f * (square(lamp.width) + square(lamp.height)) : square(lamp.source_size);
    const float distance = max(.01f, max(distance_squared, radius_squared));
    float alignment = 1.f;
    if (distance_squared > 1e-12f && (lamp.kind == Area || lamp.kind == Spot)) {
        const float axial = dot(offset, lamp.direction) / sqrt(distance_squared);
        alignment = lamp.kind == Area ? max(.02f, axial)
            : clamp((axial - lamp.cone_outer) / max(.02f, 1.f - lamp.cone_outer), .02f, 1.f);
    }
    return power * clamp(lighting.proposal_coverage * alignment / distance, .0001f, 10000.f);
}

double build_mesh_tree(Lighting& lighting, unsigned index, unsigned parent) {
    const Geometry& geometry=*lighting.geometry;
    const Node& node=geometry.nodes[index];
    double power=0.;
    if(node.count){
        for(unsigned item=node.first;item<node.first+node.count;++item){
            const unsigned face=geometry.order[item];
            power+=weight(lighting.powers,lighting.count+face);
            lighting.mesh_leaf[face]=index;
        }
    }else{
        power=build_mesh_tree(lighting,node.first,index);
        power+=build_mesh_tree(lighting,node.first+1,index);
    }
    lighting.mesh_tree[index]={power,parent};
    return power;
}

double mesh_node_weight(const Lighting& lighting, unsigned index, Vec position) {
    const Bounds& bounds=lighting.geometry->nodes[index].bounds;
    const Vec half=(bounds.upper-bounds.lower)*.5f;
    const Vec offset=position-(bounds.lower+half);
    const float distance=max(.01f,max(dot(offset,offset),dot(half,half)));
    return lighting.mesh_tree[index].power*clamp(lighting.proposal_coverage/distance,.0001f,10000.f);
}

}

void EmitterProposal::prepare(const Lighting& lighting,unsigned faces,Vec point,LightMask excluded) {
    const unsigned environment=lighting.count+faces;
    if(owner==&lighting&&sky==environment&&receivers==excluded
        &&position.x==point.x&&position.y==point.y&&position.z==point.z)return;
    owner=&lighting;
    sky=environment;
    receivers=excluded;
    position=point;
    double sum=0.;
    for(unsigned index=0;index<lighting.count;++index){
        sum+=analytic_weight(lighting,index,position,receivers);
        analytic[index]=sum;
    }
    mesh=has_mesh_tree()?mesh_node_weight(lighting,0,position)
        : sky>lighting.count?lighting.powers[sky-1]-ordinary_analytic_power():0.;
    world=weight(lighting.powers,sky);
    total=sum+mesh+world;
}

double EmitterProposal::ordinary_analytic_power() const { return owner->count ? owner->powers[owner->count-1] : 0.; }
double EmitterProposal::analytic_power() const { return owner->count ? analytic[owner->count-1] : 0.; }
bool EmitterProposal::has_mesh_tree() const { return owner->mesh_tree && owner->mesh_tree[0].power>0.; }

unsigned EmitterProposal::sample(double target) const {
    const auto& lighting=*owner;
    const double near=analytic_power();
    if(target<near)return choose(analytic,lighting.count,target);
    target-=near;
    if(target>=mesh||mesh<=0.)return sky;
    if(!has_mesh_tree())return lighting.count+choose(lighting.powers+lighting.count,sky-lighting.count,
        target+ordinary_analytic_power());
    double fraction=target/mesh;
    unsigned index=0;
    const auto& geometry=*lighting.geometry;
    while(!geometry.nodes[index].count){
        const unsigned left=geometry.nodes[index].first,right=left+1;
        const double wl=mesh_node_weight(lighting,left,position),wr=mesh_node_weight(lighting,right,position);
        const double cut=wl/(wl+wr);
        if(cut>=1.||fraction<cut){index=left;fraction/=cut;}
        else {index=right;fraction=(fraction-cut)/(1.-cut);}
    }
    const Node& node=geometry.nodes[index];
    double remaining=fraction*lighting.mesh_tree[index].power;
    unsigned selected=absent;
    for(unsigned item=node.first;item<node.first+node.count;++item){
        const unsigned candidate=lighting.count+geometry.order[item];
        const double power=weight(lighting.powers,candidate);
        if(power<=0.)continue;
        selected=candidate;
        if(remaining<power)break;
        remaining-=power;
    }
    return selected;
}

float EmitterProposal::probability(unsigned index) const {
    if(total<=0.)return 0.f;
    const auto& lighting=*owner;
    if(index<lighting.count)return static_cast<float>(weight(analytic,index)/total);
    if(index==sky)return static_cast<float>(world/total);
    const double power=weight(lighting.powers,index);
    if(!has_mesh_tree()||power<=0.)return static_cast<float>(power/total);
    unsigned child=lighting.mesh_leaf[index-lighting.count];
    double result=(mesh/total)*(power/lighting.mesh_tree[child].power);
    for(unsigned parent=lighting.mesh_tree[child].parent;parent!=absent;parent=lighting.mesh_tree[child].parent){
        const unsigned left=lighting.geometry->nodes[parent].first;
        const double wl=mesh_node_weight(lighting,left,position),wr=mesh_node_weight(lighting,left+1,position);
        result*=(child==left?wl:wr)/(wl+wr);
        child=parent;
    }
    return static_cast<float>(result);
}

namespace {
float environment_pdf(const Lighting& lighting, unsigned index) {
    const unsigned row = index / lighting.world_width;
    const float solid_angle = two_pi * (row_height(lighting, row) - row_height(lighting, row + 1)) / lighting.world_width;
    const double total = lighting.world_power[lighting.world_width * lighting.world_height - 1];
    if (total <= 0.0 || solid_angle <= 0.f) return 0.f;
    return static_cast<float>(weight(lighting.world_power, index) / (total * solid_angle));
}

double studio_power(const Lighting& lighting) { return lighting.frame->ambient * .20 * four_pi; }
double panorama_power(const Lighting& lighting) {
    if (!lighting.world_width) return 0.0;
    const unsigned last = lighting.world_width * lighting.world_height - 1;
    return lighting.world_power[last] * two_pi * lighting.frame->world_intensity / lighting.world_width;
}
float panorama_fraction(const Lighting& lighting) {
    const double panorama = panorama_power(lighting), total = panorama + studio_power(lighting);
    return total > 0.0 ? static_cast<float>(panorama / total) : 0.f;
}
float mixed_sky_density(const Lighting& lighting, Vec direction, float panorama) {
    if (panorama <= 0.f) return 1.f / four_pi;
    const Vec uv = world_uv(lighting, direction);
    const unsigned index = index_below(uv.y, lighting.world_height) * lighting.world_width + index_below(uv.x, lighting.world_width);
    return mix(1.f / four_pi, environment_pdf(lighting, index), panorama);
}

LightSample sample_sky(const Lighting& lighting, float selection, Random& random) {
    Vec direction;
    const float panorama = panorama_fraction(lighting);
    if (panorama > 0.f && random.next() < panorama) {
        const unsigned size = lighting.world_width * lighting.world_height;
        const unsigned cell = choose(lighting.world_power, size, random.next() * lighting.world_power[size - 1]);
        const unsigned x = cell % lighting.world_width, y = cell / lighting.world_width;
        const float longitude = two_pi * ((x + random.next()) / lighting.world_width - .5f);
        const float vertical = mix(row_height(lighting, y), row_height(lighting, y + 1), random.next());
        const float horizontal = sqrt(max(0.f, 1.f - square(vertical)));
        direction = rotate_z({cosine(longitude) * horizontal, vertical, sine(longitude) * horizontal},
            lighting.frame->world_cos, lighting.frame->world_sin);
    } else {
        const Vec point = unit(disk(random));
        const float vertical = random.next() * 2.f - 1.f;
        const float horizontal = sqrt(max(0.f, 1.f - square(vertical)));
        direction = {point.x * horizontal, point.y * horizontal, vertical};
    }
    direction = unit(direction);
    return {direction, sky_radiance(lighting,direction,WorldRay::Diffuse), infinity,
        mixed_sky_density(lighting,direction,panorama)*selection,false,true,absent,true};
}

struct AreaBeamRegion {
    Vec lower, upper;
    float area() const { return max(0.f,upper.x-lower.x)*max(0.f,upper.y-lower.y); }
};

Vec area_coordinates(const Light& lamp, Vec offset) {
    return {dot(offset,lamp.right),dot(offset,lamp.up),0.f};
}

bool inside_area(const Light& lamp, Vec point) {
    const float u=2.f*point.x/lamp.width,v=2.f*point.y/lamp.height;
    return (lamp.flags & RoundEmitter) ? square(u)+square(v)<=1.f : max(abs(u),abs(v))<=1.f;
}

AreaBeamRegion area_beam_region(const Light& lamp, Vec position, float depth) {
    const Vec axis=area_coordinates(lamp,position-lamp.position);
    const Vec extent{depth*lamp.beam_tangent,depth*lamp.beam_tangent,0.f};
    const Vec half{lamp.width*.5f,lamp.height*.5f,0.f};
    return {max(axis-extent,-half),min(axis+extent,half)};
}

float area_beam_gain(const Light& lamp, Vec incoming) {
    if (lamp.beam_tangent == 0.f) return 1.f;
    const float axial=dot(-incoming,lamp.direction);
    if (axial <= 0.f || lamp.beam_tangent < 0.f) return 0.f;
    const float lateral=length(cross(incoming,lamp.direction));
    return lamp.beam_gain*max(0.f,1.f-lateral/(axial*lamp.beam_tangent));
}

float area_density(float selection, float area, float distance, float facing) {
    return area > 0.f && facing > 1e-7f ? selection * square(distance) / (area * facing) : 0.f;
}

bool sized_source(const Light& lamp) { return lamp.source_size > 1e-6f; }

float cap_extent(float sine_squared) {
    sine_squared = saturate(sine_squared);
    return sine_squared / (1.f + sqrt(1.f - sine_squared));
}

float sphere_extent(const Light& lamp, float distance_squared) {
    const float radius_squared = square(lamp.source_size);
    return distance_squared < radius_squared ? 2.f : cap_extent(radius_squared / max(radius_squared, distance_squared));
}

float cap_pdf(float extent) { return 1.f / max(1e-30f, two_pi * extent); }

Vec sample_cap(Vec axis, float extent, Random& random) {
    const float sag = extent * random.next();
    const Vec around = unit(disk(random));
    const float lateral = sqrt(max(0.f, sag * (2.f - sag)));
    return unit(local_direction(axis,{around.x*lateral,around.y*lateral,1.f-sag}));
}

float light_cutoff(const Lighting& lighting, const Light& lamp, float distance, Vec incoming) {
    float attenuation = lamp.range > 0.f ? square(saturate(1.f - square(square(distance / lamp.range)))) : 1.f;
    if (lamp.kind == Spot) {
        const float cosine = dot(lamp.direction, -incoming);
        const float blend = lamp.cone_inner > lamp.cone_outer ? saturate((cosine - lamp.cone_outer) / (lamp.cone_inner - lamp.cone_outer))
            : (cosine >= lamp.cone_outer ? 1.f : 0.f);
        attenuation *= square(blend) * (3.f - 2.f * blend);
    }
    if (lamp.ies_offset!=absent && attenuation>0.f) {
        const Vec outgoing=-incoming;
        const Vec local{dot(outgoing,lamp.right),dot(outgoing,lamp.up),dot(outgoing,lamp.direction)};
        attenuation*=ies_gain(lighting.ies_photometry+lamp.ies_offset,local);
    }
    return attenuation;
}

LightSample sample_analytic(const Lighting& lighting, const Light& lamp, Vec position, float selection, Random& random) {
    const Vec energy = light_radiance(lamp);
    const bool shadow = lamp.casts_shadows != 0;
    if (lamp.kind == Sun) {
        if (!sized_source(lamp)) return {-lamp.direction, energy, infinity, selection, true, shadow};
        const float extent = cap_extent(square(lamp.source_size));
        const Vec direction = sample_cap(-lamp.direction, extent, random);
        return {direction, energy / (pi * square(lamp.source_size)), infinity, selection * cap_pdf(extent), false, shadow};
    }
    if (lamp.kind != Area && sized_source(lamp)) {
        const Vec offset = lamp.position - position;
        const float d2 = dot(offset, offset);
        const float extent = sphere_extent(lamp,d2);
        if (extent > 1e-13f) {
            const Vec axis = d2 > 1e-20f ? unit(offset) : Vec{0.f,0.f,1.f};
            const Vec direction = sample_cap(axis,extent,random);
            const float distance = local_light_distance(lamp,ray(position,direction));
            if (distance >= infinity) return {};
            return {direction, local_light_emission(lighting,lamp,position,direction), distance, selection * cap_pdf(extent), false, shadow};
        }
    }
    Vec point = lamp.position;
    float proposal_area=0.f;
    if (lamp.kind == Area) {
        const float depth=dot(position-lamp.position,lamp.direction);
        if (depth <= 1e-6f) return {};
        if (lamp.beam_tangent < 0.f) {
            if (!inside_area(lamp,area_coordinates(lamp,position-lamp.position))) return {};
            return {-lamp.direction,energy*pi,depth,selection,true,shadow};
        }
        Vec sample;
        if (lamp.beam_tangent > 0.f) {
            const auto region=area_beam_region(lamp,position,depth);
            proposal_area=region.area();
            if (proposal_area <= 0.f) return {};
            sample={mix(region.lower.x,region.upper.x,random.next()),mix(region.lower.y,region.upper.y,random.next()),0.f};
            if (!inside_area(lamp,sample)) return {};
        } else {
            const Vec unit_sample=(lamp.flags & RoundEmitter) ? disk(random)
                : Vec{2.f*random.next()-1.f,2.f*random.next()-1.f,0.f};
            sample={unit_sample.x*lamp.width*.5f,unit_sample.y*lamp.height*.5f,0.f};
            proposal_area=area_light_measure(lamp);
        }
        point += lamp.right*sample.x+lamp.up*sample.y;
    }
    const Vec difference = point - position;
    const float distance = length(difference);
    if (distance < 1e-6f) return {};
    const Vec direction = difference / distance;
    if (lamp.kind == Area) {
        const float pdf = area_density(selection,proposal_area,distance,dot(lamp.direction,-direction));
        // For an emitter with disabled shadows, the direct estimator owns the whole path.
        return {direction,energy*area_beam_gain(lamp,direction),distance,pdf,!shadow,shadow};
    }
    const float attenuation = light_cutoff(lighting,lamp,distance,direction) / max(.01f, square(distance));
    return {direction, energy * attenuation, distance, selection, true, shadow};
}
}

void build_lighting(Lighting& lighting, const Geometry& geometry, const MaterialsData& data) {
    const Vec extent = geometry.nodes[0].bounds.upper - geometry.nodes[0].bounds.lower;
    const double coverage = max(.001f, (extent.x * extent.y + extent.x * extent.z + extent.y * extent.z) / 3.f);
    lighting.proposal_coverage = static_cast<float>(coverage);
    auto& visible=lighting.visible;
    visible.finite_count=visible.distant_count=0;
    visible.built=true;
    double total = 0.0;
    for (unsigned index = 0; index < lighting.count; ++index) {
        const Light& lamp = lighting.lights[index];
        if(lamp.kind==Sun){
            if(sized_source(lamp)||lamp.world_disk!=absent)visible.distant[visible.distant_count++]=index;
        }else if(lamp.intensity>0.f&&(lamp.kind==Area||sized_source(lamp))){
            visible.finite[visible.finite_count++]=index;
        }
        const double scale = lamp.kind == Area ? static_cast<double>(area_light_measure(lamp)) * pi : lamp.kind == Sun ? coverage : four_pi;
        Vec proposal=light_radiance(lamp);
        if (lighting.split_paths) if (const auto* disk=world_disk(lighting,lamp)) {
            proposal=zero;
            for (WorldRay ray : continuous_world_rays) proposal=max(proposal,disk->irradiance[world_ray_index(ray)]);
        }
        total += luminance(proposal) * scale;
        lighting.powers[index] = total;
    }
    const double lamp_power=total;
    for (unsigned index = 0; index < geometry.face_count; ++index) {
        const unsigned id = geometry.faces[index].material;
        const float potential = emission_potential(data.materials[id], data.programs[id]);
        if (potential > 0.f) total += static_cast<double>(potential) * face_area(geometry, index) * two_pi;
        lighting.powers[lighting.count + index] = total;
    }
    if(lighting.mesh_tree){
        if(total>lamp_power)build_mesh_tree(lighting,0,absent);
        else lighting.mesh_tree[0]={};
    }
    if (lighting.world_width) {
        // One importance distribution covers every continuous world branch. Each path still reads its own radiance.
        const unsigned short* planes[world_ray_count]{world_plane(lighting,WorldRay::Diffuse)};
        unsigned planes_used=1;
        if (lighting.split_paths) for (WorldRay ray : continuous_world_rays) {
            const auto* plane=world_plane(lighting,ray);
            unsigned index=0;
            while (index<planes_used&&planes[index]!=plane) ++index;
            if (index==planes_used) planes[planes_used++]=plane;
        }
        double weighted_world = 0.0;
        for (unsigned y = 0; y < lighting.world_height; ++y) {
            const float angle = row_height(lighting, y) - row_height(lighting, y + 1);
            for (unsigned x = 0; x < lighting.world_width; ++x) {
                float peak=luminance(panorama_texel(planes[0],lighting.world_width,x,y));
                for (unsigned plane=1;plane<planes_used;++plane)
                    peak=max(peak,luminance(panorama_texel(planes[plane],lighting.world_width,x,y)));
                weighted_world += peak * angle;
                lighting.world_power[y * lighting.world_width + x] = weighted_world;
            }
        }
    }
    lighting.powers[lighting.count + geometry.face_count] = total + (studio_power(lighting) + panorama_power(lighting)) * coverage;
}

LightSample sample_light(const Lighting& lighting, const Geometry& geometry, const MaterialsData& data, Vec position,
    LightMask receivers, Random& random, const CadShaderPath& path,EmitterProposal* cache) {
    EmitterProposal local;
    auto& proposal=cache?*cache:local;
    proposal.prepare(lighting,geometry.face_count,position,receivers);
    if (proposal.power() <= 0.0) return {};
    const unsigned emitter = proposal.sample(random.next() * proposal.power());
    if(emitter==absent)return {};
    const float selected = proposal.probability(emitter);
    if (emitter == proposal.environment_index()) return sample_sky(lighting, selected, random);
    if (emitter < lighting.count) {
        auto source = sample_analytic(lighting, lighting.lights[emitter], position, selected, random);
        source.analytic = emitter;
        return source;
    }

    const unsigned index = emitter - lighting.count;
    const float u = random.next(), v = random.next();
    const Vec point = u + v < 1.f ? face_point(geometry, index, u, v) : face_point(geometry, index, 1.f - u, 1.f - v);
    const Vec normal = face_normal(geometry, index);
    const Vec relative = point - position;
    const float distance = length(relative);
    if (distance <= 1e-6f) return {};
    const Vec direction = relative / distance;
    const float pdf = area_density(selected, face_area(geometry, index), distance, abs(dot(normal, direction)));
    // A directly sampled emitter is shared by all evaluated BSDF lobes.
    auto emission_path=path;
    emission_path.ray=WorldRay::Count;
    emission_path.length=distance;
    ++emission_path.depth;
    const Vec radiance=only_emission(data,geometry.faces[index].material,point+lighting.frame->world_origin,normal,-direction,emission_path);
    return {direction,radiance,distance,pdf,false,true};
}

Vec sky_radiance(const Lighting& lighting, Vec direction, WorldRay ray) {
    const bool camera=ray==WorldRay::Camera;
    if (camera && !lighting.frame->world_background) return mix({.34f,.38f,.42f}, {.59f,.65f,.72f}, saturate(.5f + .5f * direction.z));
    const Vec studio = mix({.14f,.128f,.11f}, {.19f,.21f,.25f}, saturate(.5f + .5f * direction.z)) * lighting.frame->ambient;
    if (!lighting.world_width) return studio;
    const Vec panorama = sample_panorama(world_plane(lighting,ray),lighting.world_width,lighting.world_height,world_uv(lighting,direction))
        * lighting.frame->world_intensity;
    if (!camera) return panorama + studio;
    if (lighting.frame->world_graph) {
        Vec radiance = panorama;
        for (unsigned index=0;index<lighting.frame->world_disk_count;++index) {
            const WorldDisk& disk=lighting.frame->world_disks[index];
            if (hits_disk(disk.direction,disk.radius,direction)) radiance+=disk_radiance(disk,ray);
        }
        return radiance;
    }
    for (unsigned index = 0; index < lighting.count; ++index) {
        const Light& light=lighting.lights[index];
        if (light.flags & WorldSunEmitter) return panorama + sun_disk_emission(light,direction);
    }
    return panorama;
}

Vec sampled_radiance(const Lighting& lighting,const LightSample& source,WorldRay ray) {
    if (source.environment) return sky_radiance(lighting,source.direction,ray);
    if (source.analytic!=absent)
        if (const auto* disk=world_disk(lighting,lighting.lights[source.analytic])) return disk_radiance(*disk,ray);
    return source.radiance;
}

float sky_pdf(const Lighting& lighting, unsigned faces, Vec from, Vec direction, LightMask receivers,EmitterProposal* cache) {
    const unsigned sky=lighting.count+faces;
    if(weight(lighting.powers,sky)<=0.)return 0.f;
    EmitterProposal local;
    auto& proposal=cache?*cache:local;
    proposal.prepare(lighting,faces,from,receivers);
    return proposal.probability(sky)*mixed_sky_density(lighting,direction,panorama_fraction(lighting));
}

float emitter_pdf(const Lighting& lighting, unsigned faces, unsigned emitter, Vec from, float area, float distance, float normal_cosine,
    LightMask receivers,EmitterProposal* cache) {
    EmitterProposal local;
    auto& proposal=cache?*cache:local;
    proposal.prepare(lighting,faces,from,receivers);
    return area_density(proposal.probability(emitter),area,distance,normal_cosine);
}

float area_light_distance(const Light& lamp, const Ray& beam) {
    const float facing = dot(lamp.direction, beam.direction);
    if (facing >= -1e-7f) return infinity;
    const float distance = dot(lamp.position - beam.origin, lamp.direction) / facing;
    if (distance <= 0.f) return infinity;
    const Vec local = beam.origin + beam.direction * distance - lamp.position;
    return inside_area(lamp,area_coordinates(lamp,local)) ? distance : infinity;
}

float local_light_distance(const Light& lamp, const Ray& beam) {
    if (lamp.kind == Area) return area_beam_gain(lamp,beam.direction)>0.f ? area_light_distance(lamp,beam) : infinity;
    if (lamp.kind == Sun || !sized_source(lamp)) return infinity;
    const Vec offset = lamp.position - beam.origin;
    const Vec perpendicular = cross(offset,beam.direction);
    const float discriminant = square(lamp.source_size)-dot(perpendicular,perpendicular);
    if (discriminant < 0.f) return infinity;
    const float along = dot(offset,beam.direction);
    const float half = sqrt(discriminant);
    const float first = along-half, last = along+half;
    return first > 1e-7f ? first : (last > 1e-7f ? last : infinity);
}

Vec local_light_emission(const Lighting& lighting, const Light& lamp, Vec from, Vec direction) {
    if (lamp.kind == Area) return light_radiance(lamp)*area_beam_gain(lamp,direction);
    const float cutoff = light_cutoff(lighting,lamp,length(from-lamp.position),direction);
    return light_radiance(lamp) * (cutoff / (pi * square(lamp.source_size)));
}

float local_light_pdf(const Lighting& lighting, unsigned faces, unsigned emitter, Vec from, Vec direction, float distance, LightMask denied,
    EmitterProposal* cache) {
    const Light& lamp = lighting.lights[emitter];
    if (lamp.kind == Area) {
        if (area_beam_gain(lamp,direction)<=0.f) return 0.f;
        const float depth=dot(from-lamp.position,lamp.direction);
        const float area=lamp.beam_tangent>0.f ? area_beam_region(lamp,from,depth).area() : area_light_measure(lamp);
        return emitter_pdf(lighting,faces,emitter,from,area,distance,dot(lamp.direction,-direction),denied,cache);
    }
    EmitterProposal local;
    auto& proposal=cache?*cache:local;
    proposal.prepare(lighting,faces,from,denied);
    const Vec offset = lamp.position - from;
    return cap_pdf(sphere_extent(lamp,dot(offset,offset))) * proposal.probability(emitter);
}

Vec sun_disk_emission(const Light& lamp, Vec direction) {
    if (lamp.kind != Sun || !sized_source(lamp) || !hits_disk(-lamp.direction,lamp.source_size,direction)) return zero;
    return light_radiance(lamp)/(pi*square(lamp.source_size));
}

Vec distant_light_emission(const Lighting& lighting, unsigned faces, Vec direction, float competing_pdf, bool delta, LightMask denied,
    WorldRay ray, Vec from, Vec* passes, Vec throughput,EmitterProposal* cache) {
    Vec result = zero;
    EmitterProposal local;
    auto& proposal=cache?*cache:local;
    const auto& visible=lighting.visible;
    const unsigned count=visible.built?visible.distant_count:lighting.count;
    for (unsigned slot=0;slot<count;++slot) {
        const unsigned index=visible.built?visible.distant[slot]:slot;
        const LightMask bit=light_bit(index);
        const Light& lamp=lighting.lights[index];
        if ((denied & bit) || (!delta && (!lamp.casts_shadows || (lighting.blocker_bits & bit)))) continue;
        const auto* disk=world_disk(lighting,lamp);
        const Vec radiance=disk?(hits_disk(disk->direction,disk->radius,direction)?disk_radiance(*disk,ray):zero)
            :sun_disk_emission(lamp,direction);
        if (maximum(radiance) <= 0.f) continue;
        float mis=1.f;
        if(!delta){
            proposal.prepare(lighting,faces,from,denied);
            const float pdf=cap_pdf(cap_extent(square(lamp.source_size)))*proposal.probability(index);
            mis=heuristic(competing_pdf,pdf);
        }
        const Vec contribution=radiance*mis;
        result+=contribution;
        add_light_group(passes,lamp.group,throughput*contribution);
    }
    return result;
}

EmitterHit intersect_emitters(const Lighting& lighting, const Ray& beam, float limit, bool delta, LightMask denied) {
    EmitterHit result{absent, limit};
    const auto& visible=lighting.visible;
    const unsigned count=visible.built?visible.finite_count:lighting.count;
    for (unsigned slot=0;slot<count;++slot) {
        const unsigned index=visible.built?visible.finite[slot]:slot;
        const Light& lamp = lighting.lights[index];
        const LightMask bit = light_bit(index);
        if (lamp.kind == Sun || (!sized_source(lamp) && lamp.kind != Area) || !lamp.intensity || (denied & bit)
            || (!delta && (!lamp.casts_shadows || (lighting.blocker_bits & bit)))) continue;
        const float distance = local_light_distance(lamp, beam);
        if (distance < result.distance && (lamp.kind == Area || light_cutoff(lighting,lamp,length(beam.origin-lamp.position),beam.direction)>0.f))
            result = {index, distance};
    }
    return result;
}
}
