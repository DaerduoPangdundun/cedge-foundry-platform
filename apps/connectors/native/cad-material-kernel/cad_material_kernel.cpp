#include "cad_material_kernel.h"
#include "cad_anisotropy.h"
#include "cad_thin_film.h"
#include "cad_texture_pixels.h"
#include "cad_trace_math.h"
#include "cad_volume_shader.h"

#ifndef __wasm__
#include <cmath>
#include <cstdlib>
#else
extern "C" unsigned char __heap_base;
#endif

namespace {
struct Vec {
    float x, y, z;
    Vec operator+(Vec other) const { return {x + other.x, y + other.y, z + other.z}; }
    Vec operator-(Vec other) const { return {x - other.x, y - other.y, z - other.z}; }
    Vec operator*(float scale) const { return {x * scale, y * scale, z * scale}; }
    Vec operator*(Vec other) const { return {x * other.x, y * other.y, z * other.z}; }
};

constexpr Vec white{1.f, 1.f, 1.f};
constexpr float pi = 3.141592654f;
constexpr float radius = .79f;
constexpr float epsilon = .00001f;
constexpr unsigned channel_mask = (1u << ChannelCount) - 1;

float min(float a, float b) { return a < b ? a : b; }
float max(float a, float b) { return a > b ? a : b; }
float clamp(float value, float lower, float upper) { return min(max(value, lower), upper); }
float positive(float value) { return max(value, 0.f); }
float magnitude(float value) { return value < 0.f ? -value : value; }
float sq(float value) { return value * value; }
float power5(float value) { return sq(sq(value)) * value; }
float root(float value) {
#ifdef __wasm__
    return __builtin_sqrtf(value);
#else
    return std::sqrt(value);
#endif
}

float dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
Vec unit(Vec value) { return value * (1.f / root(max(dot(value, value), epsilon))); }
Vec mix(Vec a, Vec b, float t) { return a * (1.f - t) + b * t; }
float wrap(float value) {
    const float fraction = value - static_cast<int>(value);
    return fraction < 0.f ? fraction + 1.f : fraction;
}

CadMaterialSurface surface;
constexpr CadMaterialLayers default_layers{1.f, 1.f, 1.f, 0.f, 0.f, 1.5f, .05f, 1.f, 1.f, 1.f, 1.f,
    0.f, .1f, 1.f, 1.f, 1.f, 0.f, .35f, 1.f};
CadMaterialLayers layers = default_layers;
CadTextureLayout textures[CadMaterialTextureSlots];
unsigned char* texture_buffer = nullptr;
unsigned texture_bytes = 0;
unsigned char pixels[CadMaterialPreviewLimit * CadMaterialPreviewLimit * 4];
float linear[256];
bool initialized = false;
constexpr unsigned displacement_batch = 2048;
float displacement_vertices[displacement_batch*6];
CadShaderProgramView displacement_program{};
unsigned displacement_offset = CadShaderAbsent, displacement_normal = CadShaderAbsent;
unsigned displacement_mode = DisplaceHeight;

void init_color_table() {
    if (initialized) return;
    for (unsigned i = 0; i < 256; ++i) {
        const float srgb = i / 255.f;
        if (srgb <= .04045f) {
            linear[i] = srgb / 12.92f;
        } else {
            // x^2.4 = x^2 times the fifth root of x^2. The table is computed once.
            const float square = sq((srgb + .055f) / 1.055f);
            float lower = 0.f, upper = 1.f;
            for (int step = 0; step < 18; ++step) {
                const float middle = (lower + upper) * .5f;
                if (power5(middle) < square) lower = middle;
                else upper = middle;
            }
            linear[i] = square * (lower + upper) * .5f;
        }
    }
    initialized = true;
}

unsigned char encode(float value) {
    unsigned lower = 0, upper = 255;
    while (upper - lower > 1) {
        const unsigned middle = (upper + lower) / 2;
        if (linear[middle] < value) lower = middle;
        else upper = middle;
    }
    return static_cast<unsigned char>(value - linear[lower] < linear[upper] - value ? lower : upper);
}

Vec decode(unsigned rgb) {
    return {linear[(rgb >> 16) & 255], linear[(rgb >> 8) & 255], linear[rgb & 255]};
}

struct ImageSample {
    Vec rgb;
    float alpha;
    ImageSample operator+(ImageSample other) const { return {rgb + other.rgb, alpha + other.alpha}; }
    ImageSample operator*(float scale) const { return {rgb * scale, alpha * scale}; }
};

ImageSample texel(const CadTextureLayout& texture, unsigned x, unsigned y, bool color) {
    const auto value = cad_texture_texel(texture_buffer, texture, x, y, color, linear);
    return {{value.x, value.y, value.z}, value.w};
}

ImageSample sample_rgba(const CadTextureLayout& texture, float u, float v, bool color) {
    // Wrapped bilinear sampling follows the CAD viewport's texel-center convention.
    const float x = wrap(u) * texture.width + texture.width - .5f;
    const float y = wrap(v) * texture.height + texture.height - .5f;
    const auto column = static_cast<unsigned>(x);
    const auto row = static_cast<unsigned>(y);
    const unsigned x0 = column % texture.width, x1 = (column + 1) % texture.width;
    const unsigned y0 = row % texture.height, y1 = (row + 1) % texture.height;
    const float wx=x-column, wy=y-row;
    const ImageSample upper=texel(texture,x0,y0,color)*(1.f-wx)+texel(texture,x1,y0,color)*wx;
    const ImageSample lower=texel(texture,x0,y1,color)*(1.f-wx)+texel(texture,x1,y1,color)*wx;
    return upper*(1.f-wy)+lower*wy;
}

Vec sample(const CadTextureLayout& texture, float u, float v, bool color) {
    return sample_rgba(texture,u,v,color).rgb;
}

CadShaderValue sample_graph(const void*, unsigned index, bool color, CadShaderValue p, CadShaderValue weight) {
    const auto& texture=textures[ChannelCount+index];
    if (!texture.width) return {1.f,0.f,1.f,1.f};
    const auto value=sample_rgba(texture,p.y,p.z,color)*weight.x
        +sample_rgba(texture,p.x,p.z,color)*weight.y+sample_rgba(texture,p.x,p.y,color)*weight.z;
    return {value.rgb.x,value.rgb.y,value.rgb.z,value.alpha};
}

Vec projection_weights(Vec normal) {
    const Vec weights{sq(sq(sq(normal.x))), sq(sq(sq(normal.y))), sq(sq(sq(normal.z)))};
    return weights * (1.f / max(epsilon, weights.x + weights.y + weights.z));
}

bool connected(CadMaterialChannel channel) {
    return (surface.channels & (1u << channel)) && textures[channel].width;
}

Vec projected(CadMaterialChannel channel, Vec p, Vec weights) {
    const auto& texture = textures[channel];
    const bool color = channel == BaseColor;
    return sample(texture, p.y, p.z, color) * weights.x
        + sample(texture, p.x, p.z, color) * weights.y
        + sample(texture, p.x, p.y, color) * weights.z;
}

Vec mapped_normal(Vec normal, Vec p, Vec weights) {
    const auto& map = textures[Normal];
    const Vec x = sample(map, p.y, p.z, false) * 2.f - white;
    const Vec y = sample(map, p.x, p.z, false) * 2.f - white;
    const Vec z = sample(map, p.x, p.y, false) * 2.f - white;
    const Vec displacement = Vec{0.f, x.x, x.y} * (weights.x / max(.2f, x.z))
        + Vec{y.x, 0.f, y.y} * (weights.y / max(.2f, y.z))
        + Vec{z.x, z.y, 0.f} * (weights.z / max(.2f, z.z));
    return unit(normal + (displacement - normal * dot(normal, displacement)) * surface.normal_strength);
}

struct Orientation {
    float cy, sy, cp, sp;
    Vec to_object(Vec v) const {
        const float y = cp * v.y + sp * v.z;
        const float z = cp * v.z - sp * v.y;
        return {cy * v.x - sy * z, y, cy * z + sy * v.x};
    }
    Vec to_view(Vec v) const {
        const float x = cy * v.x + sy * v.z;
        const float z = cy * v.z - sy * v.x;
        return {x, cp * v.y - sp * z, cp * z + sp * v.y};
    }
};

Vec fresnel(Vec f0, float cosine) { return f0 + (white - f0) * power5(1.f - clamp(cosine, 0.f, 1.f)); }

Vec finish_fresnel(Vec f0,float cosine,cad_trace::ThinFilm film,float ior,float metallic) {
    if(film.thickness<=0.f)return fresnel(f0,cosine);
    const auto reflected=cad_trace::coated_reflectance(film,{f0.x,f0.y,f0.z},cosine,ior,metallic);
    return {reflected.x,reflected.y,reflected.z};
}

Vec direct_light(Vec n, Vec l, Vec light, Vec color, Vec f0, float metallic, float roughness,cad_trace::ThinFilm film,float ior) {
    const Vec h = unit(l + Vec{0.f, 0.f, 1.f});
    const float nv = max(n.z, epsilon), nl = positive(dot(n, l)), nh = positive(dot(n, h));
    const float alpha2 = sq(sq(roughness));
    const float distribution = alpha2 / max(epsilon, pi * sq(1.f + sq(nh) * (alpha2 - 1.f)));
    const float k = sq(roughness + 1.f) / 8.f;
    const float visibility = .25f / ((nv * (1.f - k) + k) * (nl * (1.f - k) + k));
    const Vec reflectance = finish_fresnel(f0,h.z,film,ior,metallic);
    const Vec diffuse = (white - reflectance) * color * ((1.f - metallic) / pi);
    return (diffuse + reflectance * (distribution * visibility)) * light * nl;
}

float softbox(Vec reflected, Vec direction, float width, float roughness) {
    const float spread = width + sq(roughness) * .7f;
    return sq(positive((dot(reflected, direction) - 1.f + spread) / spread)) * width / spread;
}

Vec background(float x, float y);

Vec refract_through_sphere(Vec normal, float ior, Vec backdrop) {
    const float cosine = clamp(normal.z, 0.f, 1.f), eta = 1.f / ior;
    const float entrance = root(positive(1.f - sq(eta) * (1.f - sq(cosine))));
    const Vec inside = Vec{0.f, 0.f, -eta} + normal * (eta * cosine - entrance);
    const Vec exit = normal * radius - inside * (2.f * radius * dot(normal, inside));
    const Vec exit_normal = unit(exit);
    const float angle = clamp(dot(exit_normal, inside), 0.f, 1.f);
    const float discriminant = 1.f - sq(ior) * (1.f - sq(angle));
    if (discriminant < 0.f) return backdrop;
    const Vec outgoing = inside * ior + exit_normal * (root(discriminant) - ior * angle);
    return background(exit.x + outgoing.x * .75f, exit.y + outgoing.y * .75f);
}

Vec display_map(Vec light) { return {light.x / (.90f + light.x), light.y / (.90f + light.y), light.z / (.90f + light.z)}; }
Vec display_inverse(Vec display) {
    return {.90f * display.x / max(.0001f, 1.f - display.x), .90f * display.y / max(.0001f, 1.f - display.y),
        .90f * display.z / max(.0001f, 1.f - display.z)};
}

Vec shade_branch(Vec n, const Orientation& rotation, Vec backdrop, Vec object_normal, Vec p, Vec weights,
    const CadShaderResult& graph, CadShaderClosureKind kind, bool composite) {
    using Kind = CadShaderClosureKind;
    const bool principled = kind == Kind::Principled;
    const auto scalar=[&](CadShaderOutput slot,float fallback,float upper=1.f) {
        return graph.has(slot)?clamp(graph.values[slot].x,0.f,upper):fallback;
    };
    const auto rgb=[&](CadShaderOutput slot,Vec fallback,float upper=1.f) {
        if(!graph.has(slot))return fallback;
        const auto v=graph.values[slot];
        return Vec{clamp(v.x,0.f,upper),clamp(v.y,0.f,upper),clamp(v.z,0.f,upper)};
    };
    Vec color = principled ? Vec{surface.red, surface.green, surface.blue} : white;
    if (graph.has(ShaderColor)) color=rgb(ShaderColor,color);
    else if (principled && connected(BaseColor)) {
        const auto image = projected(BaseColor, p, weights);
        color = color * Vec{clamp(image.x,0.f,1.f),clamp(image.y,0.f,1.f),clamp(image.z,0.f,1.f)};
    }
    if (kind == Kind::Transparent) return display_inverse(backdrop) * color;
    if (kind == Kind::Emission) return rgb(ShaderEmissionColor, white, 1e6f) * scalar(ShaderEmissionStrength, 1.f, 50.f);
    const float authored_roughness = graph.has(ShaderRoughness)?scalar(ShaderRoughness,surface.roughness)
        :principled&&connected(Roughness)?clamp(projected(Roughness,p,weights).x,0.f,1.f):surface.roughness;
    const float roughness = max(.065f, authored_roughness);
    const float metallic = principled ? (graph.has(ShaderMetallic)?scalar(ShaderMetallic,surface.metallic)
        :connected(Metallic)?clamp(projected(Metallic,p,weights).x,0.f,1.f):surface.metallic) : kind == Kind::Glossy ? 1.f : 0.f;
    const float opacity = principled ? (graph.has(ShaderOpacity)?scalar(ShaderOpacity,surface.opacity)
        :surface.opacity * (connected(Opacity)?clamp(projected(Opacity,p,weights).x,0.f,1.f):1.f)) : 1.f;
    if (graph.has(ShaderNormal)) {
        const auto v=graph.values[ShaderNormal]; const Vec slope{v.x,v.y,v.z};
        n=rotation.to_view(unit(object_normal+slope-object_normal*dot(object_normal,slope)));
    } else if (principled && connected(Normal)) n = rotation.to_view(mapped_normal(object_normal, p, weights));

    const float ior = max(1.f, scalar(ShaderIor, layers.ior, 4.f));
    const cad_trace::ThinFilm film{scalar(ShaderFilmThickness,principled?layers.film_thickness:0.f,100000.f),
        max(1.f,scalar(ShaderFilmIor,principled?layers.film_ior:1.33f,4.f))};
    const float dielectric = sq((ior - 1.f) / (ior + 1.f)) * (principled ? layers.specular_intensity : 1.f);
    const Vec f0 = mix(white * dielectric, color, metallic);
    const Vec key{-.510f, .680f, .527f}, rim{.646f, .506f, -.571f}, fill{.590f, -.322f, .740f};
    if (kind == Kind::Translucent) {
        constexpr float inv_pi=1.f/cad_trace::pi;
        const Vec backlight=Vec{.58f,.78f,1.22f}*positive(-dot(n,rim))
            + Vec{1.5f,1.40f,1.29f}*positive(-dot(n,key)) + Vec{.27f,.34f,.45f}*positive(-dot(n,fill));
        const Vec lit=color*(Vec{.13f,.15f,.20f}+backlight*inv_pi);
        return composite ? lit : display_map(lit);
    }
    const Vec reflected = n * (2.f * n.z) - Vec{0.f, 0.f, 1.f};
    const float bounce = .15f + .22f * positive(n.y) + .12f * positive(n.z);
    const float anisotropy=principled?(graph.has(ShaderAnisotropy)?clamp(graph.values[ShaderAnisotropy].x,-1.f,1.f):layers.anisotropy):0.f;
    cad_trace::AnisotropicLobe brush{};
    if(anisotropy!=0.f){
        const auto localNormal=rotation.to_object(n);
        const auto authored=graph.has(ShaderTangent)?graph.values[ShaderTangent]:CadShaderValue{};
        brush=cad_trace::anisotropic_lobe({localNormal.x,localNormal.y,localNormal.z},
            {authored.x,authored.y,authored.z},max(.002f,sq(roughness)),anisotropy,scalar(ShaderAnisotropyRotation,layers.anisotropy_rotation));
    }
    const auto highlight=[&](Vec direction,float width){
        if(anisotropy==0.f)return softbox(reflected,direction,width,roughness);
        const Vec offset=rotation.to_object(direction-reflected);
        const cad_trace::Vec delta{offset.x,offset.y,offset.z};
        const float t=cad_trace::dot(delta,brush.tangent),b=cad_trace::dot(delta,brush.bitangent);
        const float spread=width+sq(roughness)*.7f;
        const float stretch_t=(width+brush.alpha_t*.7f)/spread, stretch_b=(width+brush.alpha_b*.7f)/spread;
        const float distance=1.f-dot(reflected,direction)+.5f*(t*t*(1.f/stretch_t-1.f)+b*b*(1.f/stretch_b-1.f));
        return sq(positive(1.f-max(0.f,distance)/spread))*width/spread;
    };
    const Vec studio = Vec{.13f, .15f, .20f} + Vec{2.2f, 2.0f, 1.8f} * highlight(key,.25f)
        + Vec{.58f, .78f, 1.22f} * highlight(rim,.34f)
        + Vec{.43f, .48f, .54f} * highlight(fill,.28f);
    Vec lit;
    if (kind == Kind::Diffuse) {
        const cad_trace::Vec normal{n.x, n.y, n.z};
        const auto diffuse = [&](Vec direction, Vec energy) {
            return color * energy * (positive(dot(n, direction)) * cad_trace::rough_diffuse(normal, {0.f,0.f,1.f},
                {direction.x,direction.y,direction.z}, authored_roughness));
        };
        lit = color * bounce + diffuse(key, {1.5f,1.40f,1.29f}) + diffuse(fill,{.27f,.34f,.45f});
    } else {
        const Vec diffuse = kind == Kind::Glass ? Vec{} : color;
        lit = diffuse * (bounce * (1.f - metallic)) + finish_fresnel(f0,n.z,film,ior,metallic) * studio;
        lit = lit + direct_light(n,key,{1.5f,1.40f,1.29f},diffuse,f0,metallic,roughness,film,ior)
            + direct_light(n,fill,{.27f,.34f,.45f},diffuse,f0,metallic,roughness,film,ior);
    }
    const float coat=principled?scalar(ShaderCoat,layers.coat):0.f;
    if(principled&&layers.subsurface_weight>0.f){
        const Vec radius=Vec{layers.subsurface_radius_red,layers.subsurface_radius_green,layers.subsurface_radius_blue}*layers.subsurface_scale;
        const float distance=.025f*positive(n.z)+.002f;
        const Vec tint{radius.x/(radius.x+distance),radius.y/(radius.y+distance),radius.z/(radius.z+distance)};
        lit=lit+color*tint*(layers.subsurface_weight*(1.f-metallic)*(.28f*positive(-dot(n,rim))+.08f));
    }
    if (coat > 0.f) {
        const float lobe = softbox(reflected, key, .24f, scalar(ShaderCoatRoughness,layers.coat_roughness));
        lit = lit * (1.f - .12f * coat) + fresnel(white * .04f, n.z) * (3.1f * coat * lobe);
    }
    const float sheen=principled?scalar(ShaderSheen,layers.sheen):0.f;
    if (sheen > 0.f) {
        const Vec tint=rgb(ShaderSheenColor,{layers.sheen_red,layers.sheen_green,layers.sheen_blue});
        const float grazing = power5(1.f - clamp(n.z, 0.f, 1.f));
        lit = lit + tint * (sheen * grazing * (.36f + .45f * scalar(ShaderSheenRoughness,layers.sheen_roughness)));
    }
    const float emission_strength=principled?scalar(ShaderEmissionStrength,layers.emission_strength,50.f):0.f;
    lit = lit + rgb(ShaderEmissionColor,{layers.emission_red,layers.emission_green,layers.emission_blue},1e6f) * emission_strength;
    Vec display = composite ? lit : display_map(lit);
    const float transmission=principled?scalar(ShaderTransmission,layers.transmission):kind==Kind::Glass?1.f:0.f;
    if (transmission > 0.f) {
        const float distance = principled ? scalar(ShaderThickness,layers.thickness,1000.f) / layers.attenuation_distance : 0.f;
        const Vec loss = white - Vec{layers.attenuation_red, layers.attenuation_green, layers.attenuation_blue};
        const Vec attenuation{1.f / (1.f + distance * loss.x), 1.f / (1.f + distance * loss.y), 1.f / (1.f + distance * loss.z)};
        const Vec through = refract_through_sphere(n, ior, backdrop) * attenuation * color;
        const float entering=1.f-fresnel(white*dielectric,n.z).x;
        const float weight=transmission*(1.f-metallic)*entering;
        if(cad_trace::has_thin_film(film,1.f,ior)){
            const auto colored=cad_trace::white-cad_trace::coated_dielectric(film,n.z,1.f/ior,ior);
            const float average=cad_trace::luminance(colored);
            const Vec tint{colored.x,colored.y,colored.z};
            const float total=transmission*(1.f-metallic)/(1.f+emission_strength);
            display=display*(1.f-total*average)+(composite?display_inverse(through):through)*tint*total;
        }else display=mix(display,composite?display_inverse(through):through,weight/(1.f+emission_strength));
    }
    return mix(composite ? display_inverse(backdrop) : backdrop, display, opacity);
}

Vec volume_preview(const CadShaderProgramView& program,const CadShaderRegisters& homogeneous,Vec normal,Vec view,Vec backdrop,
    const Orientation& rotation) {
    using cad_trace::volume_transmittance;
    using CadVec=cad_trace::Vec;
    const auto convert=[](Vec value) {return CadVec{value.x,value.y,value.z};};
    const CadVec forward=-convert(view);
    const CadVec key=cad_trace::unit(convert(rotation.to_object({-.45f,.65f,.68f})));
    const CadVec rim=cad_trace::unit(convert(rotation.to_object({.68f,.38f,-.62f})));
    const CadVec entry=convert(normal)*radius;
    const float distance=2.f*radius*positive(dot(normal,view));
    const bool varying=(program.volume.flags&VolumeVarying)!=0;
    const bool path_dependent=(program.volume.flags&VolumePathDependent)!=0;
    const unsigned steps=varying?12u:6u;
    const float span=distance/static_cast<float>(steps);
    CadVec depth{},light{};
    CadShaderRegisters local;
    for (unsigned index=0;index<steps;++index) {
        const CadVec center=entry+forward*(span*(index+.5f));
        const CadVec p=center/surface.repeat_metres;
        if (varying || (path_dependent && index==0)) {
            constexpr float third=1.f/3.f;
            const CadShaderInputs input{{p.x,p.y,p.z,0.f},{third,third,third,0.f},{0.f,0.f,1.f,0.f},
                {view.x,view.y,view.z,0.f},true,surface.repeat_metres};
            cad_shader_registers(program,input,sample_graph,nullptr,local);
        }
        const auto& values=varying||path_dependent?local:homogeneous;
        cad_trace::VolumeLobe lobes[CadShaderClosureLimit];
        CadVec extinction{},emitted{};
        for (unsigned i=0;i<program.volume.count;++i) {
            lobes[i]=cad_trace::volume_lobe(program.volume.closures[i],values);
            extinction+=lobes[i].scattering+lobes[i].absorption;
            emitted+=lobes[i].emission;
        }
        const auto incident=[&](CadVec direction,CadVec color,const cad_trace::VolumeLobe& lobe) {
            const float cosine=cad_trace::dot(center,direction);
            const float reach=cad_trace::sqrt(positive(sq(cosine)+sq(radius)-cad_trace::dot(center,center)))-cosine;
            const float phase=cad_trace::phase_henyey_greenstein(cad_trace::dot(forward,direction),lobe.anisotropy);
            return color*volume_transmittance(extinction*reach)*phase;
        };
        for (unsigned i=0;i<program.volume.count;++i) {
            const auto& lobe=lobes[i];
            if(cad_trace::maximum(lobe.scattering)<=0.f)continue;
            emitted+=lobe.scattering*(incident(key,{4.8f,4.5f,4.0f},lobe)+incident(rim,{2.8f,3.3f,4.2f},lobe));
        }
        light+=volume_transmittance(depth)*emitted*cad_trace::emission_integral(extinction,span);
        depth+=extinction*span;
    }
    light+=convert(display_inverse(backdrop))*volume_transmittance(depth);
    return display_map({light.x,light.y,light.z});
}

Vec shade(Vec n, const Orientation& rotation, Vec backdrop) {
    const Vec object_normal = rotation.to_object(n), view = rotation.to_object({0.f,0.f,1.f});
    const Vec p = object_normal * (radius / surface.repeat_metres);
    const Vec weights = projection_weights(object_normal);
    const CadShaderInputs inputs{{p.x,p.y,p.z,0.f},{weights.x,weights.y,weights.z,0.f},
        {object_normal.x,object_normal.y,object_normal.z,0.f},{view.x,view.y,view.z,0.f},true,surface.repeat_metres,
        {cad_trace::WorldRay::Camera,false,radius*(2.f-n.z)}};
    const auto& program = cad_shader_preview_program();
    CadShaderRegisters registers;
    cad_shader_registers(program, inputs, sample_graph, nullptr, registers);
    if (program.volume.closures) {
        if(program.volume.count)backdrop=volume_preview(program,registers,object_normal,view,backdrop,rotation);
        if(program.volume.flags&VolumeOnly)return backdrop;
    }
    if (!program.closures)
        return shade_branch(n, rotation, backdrop, object_normal, p, weights, cad_shader_results(program.outputs, registers), CadShaderClosureKind::Principled, false);
    Vec linear{};
    for (unsigned index = 0; index < program.closure_count; ++index) {
        const auto& branch = program.closures[index];
        const float weight = positive(registers.values[branch.weight].x);
        if (weight <= 0.f) continue;
        linear = linear + shade_branch(n, rotation, backdrop, object_normal, p, weights, cad_shader_results(branch.outputs, registers), branch.kind, true) * weight;
    }
    return display_map(linear);
}

Vec background(float x, float y) {
    const float glow = positive(1.f - .33f * (sq(x + .25f) + sq(y - .42f)));
    const float shadow = .77f / (1.f + 7.f * sq(x - .13f) + 178.f * sq(y + .82f));
    return Vec{.049f, .057f, .073f} * ((.62f + glow * .63f) * (1.f - shadow));
}
}

unsigned cad_material_abi() { return 15; }

bool cad_material_displacement_prepare(unsigned count, unsigned image_count, unsigned offset, unsigned normal, unsigned mode) {
    displacement_program = {};
    const auto* instructions = cad_material_graph_program();
    if (offset >= count || mode > DisplaceTangentVector || (normal != CadShaderAbsent && (normal >= count || mode != DisplaceHeight))
        || !cad_shader_instructions_valid(instructions,count,image_count)) return false;
    displacement_program.instructions = instructions;
    displacement_program.count = count;
    displacement_offset = offset;
    displacement_normal = normal;
    displacement_mode = mode;
    init_color_table();
    return true;
}

float* cad_material_displacement_buffer() { return displacement_vertices; }

bool cad_material_displace(unsigned count, float repeat_metres) {
    if (!displacement_program.count || !count || count > displacement_batch || !(repeat_metres >= .01f && repeat_metres <= 100.f)) return false;
    for (unsigned index=0; index<count; ++index) {
        auto* vertex=displacement_vertices+index*6;
        const auto p=Vec{vertex[0],vertex[1],vertex[2]}*(1.f/repeat_metres);
        const Vec n{vertex[3],vertex[4],vertex[5]};
        if (!(magnitude(p.x)<1e9f && magnitude(p.y)<1e9f && magnitude(p.z)<1e9f && dot(n,n)>.9f && dot(n,n)<1.1f)) return false;
        const auto w=projection_weights(n);
        const CadShaderInputs input{{p.x,p.y,p.z,0.f},{w.x,w.y,w.z,0.f},{n.x,n.y,n.z,0.f},{n.x,n.y,n.z,0.f},true,repeat_metres,
            {cad_trace::WorldRay::Count}};
        CadShaderRegisters registers;
        cad_shader_registers(displacement_program,input,sample_graph,nullptr,registers);
        auto offset=registers.values[displacement_offset];
        if (displacement_mode != DisplaceHeight) {
            if (displacement_mode == DisplaceTangentVector) offset=cad_shader_tangent_displacement(offset,input.normal);
            if (!(magnitude(offset.x)<=100000.f && magnitude(offset.y)<=100000.f && magnitude(offset.z)<=100000.f)) return false;
            vertex[0]=offset.x; vertex[1]=offset.y; vertex[2]=offset.z; vertex[3]=0.f;
            continue;
        }
        const float amount=offset.x;
        if (!(magnitude(amount)<=100000.f)) return false;
        auto direction=n;
        if (displacement_normal != CadShaderAbsent) {
            const auto s=registers.values[displacement_normal];
            const Vec slope{s.x,s.y,s.z};
            if (!(dot(slope,slope)<=1e18f)) return false;
            direction=unit(n + (slope - n*dot(n,slope)));
        }
        // Return the offset and scalar in the same transfer buffer.
        vertex[0]=direction.x*amount;
        vertex[1]=direction.y*amount;
        vertex[2]=direction.z*amount;
        vertex[3]=amount;
    }
    return true;
}

const CadMaterialSurface* cad_material_compile(unsigned srgb, float roughness, float metallic,
    float opacity, float repeat_metres, float normal_strength, unsigned channels) {
    if (srgb > 0xffffffu || !(roughness >= 0.f && roughness <= 1.f)
        || !(metallic >= 0.f && metallic <= 1.f) || !(opacity >= 0.f && opacity <= 1.f)
        || !(repeat_metres >= .01f && repeat_metres <= 100.f)
        || !(normal_strength >= 0.f && normal_strength <= 2.f) || (channels & ~channel_mask)) return nullptr;
    init_color_table();
    const Vec color = decode(srgb);
    surface = {color.x, color.y, color.z, roughness, metallic, opacity, repeat_metres, normal_strength, channels};
    layers = default_layers;
    cad_shader_reset();
    return &surface;
}

const CadMaterialLayers* cad_material_compile_layers(unsigned emission_rgb, float emission_strength, float transmission,
    float ior, float thickness, unsigned attenuation_rgb, float attenuation_distance, float coat, float coat_roughness,
    unsigned sheen_rgb, float sheen, float sheen_roughness, float specular_intensity, float anisotropy, float anisotropy_rotation,
    float film_thickness,float film_ior,float subsurface_weight,float subsurface_scale,
    float radius_red,float radius_green,float radius_blue) {
    const auto in_unit = [](float value) { return value >= 0.f && value <= 1.f; };
    const auto radius=[](float value){return value>=.01f&&value<=10.f;};
    if (emission_rgb > 0xffffffu || attenuation_rgb > 0xffffffu || sheen_rgb > 0xffffffu
        || !(emission_strength >= 0.f && emission_strength <= 50.f) || !in_unit(transmission)
        || !(ior >= 1.f && ior <= 2.333f) || !(thickness >= 0.f && thickness <= 1000.f)
        || !(attenuation_distance >= .001f && attenuation_distance <= 10000.f)
        || !in_unit(coat) || !in_unit(coat_roughness) || !in_unit(sheen) || !in_unit(sheen_roughness) || !in_unit(specular_intensity)
        || !(anisotropy>=-1.f&&anisotropy<=1.f) || !in_unit(anisotropy_rotation)
        || !(film_thickness>=0.f&&film_thickness<=100000.f) || !(film_ior>=1.f&&film_ior<=4.f)
        || !in_unit(subsurface_weight)||!(subsurface_scale>=.00001f&&subsurface_scale<=100.f)
        || !radius(radius_red)||!radius(radius_green)||!radius(radius_blue)) return nullptr;
    init_color_table();
    const Vec emission = decode(emission_rgb), attenuation = decode(attenuation_rgb), tint = decode(sheen_rgb);
    layers = {emission.x, emission.y, emission.z, emission_strength, transmission, ior, thickness,
        attenuation.x, attenuation.y, attenuation.z, attenuation_distance, coat, coat_roughness,
        tint.x,tint.y,tint.z,sheen,sheen_roughness,specular_intensity,anisotropy,anisotropy_rotation,film_thickness,film_ior,
        subsurface_weight,subsurface_scale,radius_red,radius_green,radius_blue};
    return &layers;
}

unsigned char* cad_material_texture_buffer(unsigned bytes) {
    if (bytes > CadTextureMaxBytes) return nullptr;
#ifdef __wasm__
    constexpr unsigned page = 65536;
    const auto base = reinterpret_cast<unsigned>(&__heap_base);
    const auto pages = (base + bytes + page - 1) / page;
    const auto current = __builtin_wasm_memory_size(0);
    if (pages > current && __builtin_wasm_memory_grow(0, pages - current) == static_cast<decltype(current)>(-1)) return nullptr;
    texture_buffer = &__heap_base;
#else
    static unsigned capacity = 0;
    if (bytes > capacity || !texture_buffer) {
        auto* resized = static_cast<unsigned char*>(std::realloc(texture_buffer, bytes ? bytes : 1u));
        if (!resized) return nullptr;
        texture_buffer = resized;
        capacity = bytes;
    }
#endif
    texture_bytes = bytes;
    for (auto& texture : textures) texture = {};
    return texture_buffer;
}

bool cad_material_bind(unsigned channel, unsigned width, unsigned height, unsigned format, unsigned offset) {
    const CadTextureLayout texture{offset, width, height, static_cast<CadTextureFormat>(format)};
    if (channel >= CadMaterialTextureSlots || !cad_texture_valid(texture, texture_bytes)) return false;
    textures[channel] = texture;
    return true;
}

const unsigned char* cad_material_preview(unsigned size, float yaw_cos, float yaw_sin, float pitch_cos, float pitch_sin) {
    if (size < 16 || size > CadMaterialPreviewLimit || !initialized
        || !(magnitude(yaw_cos) <= 1.f && magnitude(yaw_sin) <= 1.f && magnitude(pitch_cos) <= 1.f && magnitude(pitch_sin) <= 1.f)) return nullptr;
    const Orientation rotation{yaw_cos, yaw_sin, pitch_cos, pitch_sin};
    const float step = 2.28f / size;
    unsigned char* output = pixels;
    for (unsigned row = 0; row < size; ++row) {
        const float y = 1.06f - step * (row + .5f);
        for (unsigned column = 0; column < size; ++column) {
            const float x = -1.14f + step * (column + .5f);
            const float distance2 = sq(x) + sq(y);
            const Vec backdrop = background(x, y);
            Vec color = backdrop;
            if (distance2 < sq(radius + step * .5f)) {
                const Vec normal = unit({x, y, root(positive(sq(radius) - distance2))});
                const float coverage = clamp((radius - root(distance2)) / step + .5f, 0.f, 1.f);
                color = mix(backdrop, shade(normal, rotation, backdrop), coverage);
            }
            *output++ = encode(color.x);
            *output++ = encode(color.y);
            *output++ = encode(color.z);
            *output++ = 255;
        }
    }
    return pixels;
}
