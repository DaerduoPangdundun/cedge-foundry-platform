#include "cad_trace_material.h"
#include "cad_anisotropy.h"

namespace cad_trace {
namespace {
struct Sample {
    Vec color;
    float alpha;
    Sample operator*(float weight) const { return {color * weight, alpha * weight}; }
    Sample operator+(const Sample& other) const { return {color + other.color, alpha + other.alpha}; }
};
Sample texel(const MaterialsData& data, const Texture& texture, unsigned x, unsigned y, bool color) {
    const auto value = cad_texture_texel(data.pixels, texture, x, y, color, data.linear);
    return {{value.x, value.y, value.z}, value.w};
}
Sample sample(const MaterialsData& data, const Texture& texture, float u, float v, bool color) {
    const float x = fraction(clamp(u, -1e7f, 1e7f)) * texture.width + texture.width - .5f;
    const float y = fraction(clamp(v, -1e7f, 1e7f)) * texture.height + texture.height - .5f;
    const unsigned column = static_cast<unsigned>(x), row = static_cast<unsigned>(y);
    const unsigned x0 = column % texture.width, x1 = (column + 1) % texture.width;
    const unsigned y0 = row % texture.height, y1 = (row + 1) % texture.height;
    const float wx = x - column, wy = y - row;
    return (texel(data, texture, x0, y0, color) * (1.f - wx) + texel(data, texture, x1, y0, color) * wx) * (1.f - wy)
        + (texel(data, texture, x0, y1, color) * (1.f - wx) + texel(data, texture, x1, y1, color) * wx) * wy;
}
Vec weights(Vec normal) {
    const Vec amount{square(square(square(normal.x))), square(square(square(normal.y))), square(square(square(normal.z)))};
    return amount / max(1e-10f, amount.x + amount.y + amount.z);
}
Sample project(const MaterialsData& data, unsigned id, Vec p, Vec weight, bool color) {
    if (id == absent) return {{1.f, 0.f, 1.f}, 1.f};
    const Texture& image = data.textures[id];
    return sample(data, image, p.y, p.z, color) * weight.x + sample(data, image, p.x, p.z, color) * weight.y
        + sample(data, image, p.x, p.y, color) * weight.z;
}
struct SampleContext { const MaterialsData& data; const Material& material; };
CadShaderValue sample_graph(const void* raw, unsigned slot, bool color, CadShaderValue p, CadShaderValue weight) {
    const auto& context = *static_cast<const SampleContext*>(raw);
    const auto value = project(context.data, context.material.graph_images[slot], {p.x,p.y,p.z}, {weight.x,weight.y,weight.z}, color);
    return {value.color.x, value.color.y, value.color.z, value.alpha};
}
Vec graph_vec(const CadShaderResult& graph, CadShaderOutput slot, Vec fallback) {
    if (!graph.has(slot)) return fallback;
    const auto value = graph.values[slot];
    return {value.x, value.y, value.z};
}
float graph_scalar(const CadShaderResult& graph, CadShaderOutput slot, float fallback, float upper = 1.f) {
    return graph.has(slot) ? clamp(graph.values[slot].x, 0.f, upper) : fallback;
}
Vec mapped_normal(const MaterialsData& data, unsigned id, Vec p, Vec normal, Vec weight, float strength) {
    const Texture& texture = data.textures[id];
    const Vec x = sample(data, texture, p.y, p.z, false).color * 2.f - white;
    const Vec y = sample(data, texture, p.x, p.z, false).color * 2.f - white;
    const Vec z = sample(data, texture, p.x, p.y, false).color * 2.f - white;
    const Vec slope = Vec{0.f, x.x, x.y} * (weight.x / max(.2f, x.z)) + Vec{y.x, 0.f, y.y} * (weight.y / max(.2f, y.z))
        + Vec{z.x, z.y, 0.f} * (weight.z / max(.2f, z.z));
    return unit(normal + (slope - normal * dot(normal, slope)) * strength);
}

Vec emission(const CadMaterialLayers& layers, const CadShaderResult& graph) {
    return clamp(graph_vec(graph, ShaderEmissionColor, {layers.emission_red, layers.emission_green, layers.emission_blue}), 0.f, 1e6f)
        * graph_scalar(graph, ShaderEmissionStrength, layers.emission_strength, 50.f);
}

float alpha(float roughness) { return max(.002f, square(roughness)); }
float distribution(float noh, float a) {
    const float squared = square(a);
    return squared / (pi * square(square(noh) * (squared - 1.f) + 1.f));
}
float masking(float cosine, float a) { return 2.f * cosine / max(1e-7f, cosine + sqrt(square(a) + (1.f - square(a)) * square(cosine))); }
Vec reflectance(const Surface& surface) {
    const float f0 = square((surface.ior - 1.f) / (surface.ior + 1.f)) * surface.specular;
    return mix(white * f0, surface.base, surface.metallic);
}
Vec schlick(Vec f0, float cosine) { return mix(f0, white, fifth(1.f - saturate(cosine))); }

Vec glass_reflectance(const Surface& surface,float cosine,float eta) {
    if(surface.film.thickness>0.f)return coated_dielectric(surface.film,cosine,eta,surface.ior);
    return white*dielectric_fresnel(cosine,eta);
}
struct Lobes { float diffuse, glossy, coat, glass, transmission; };
Lobes lobes(const Surface& surface, Vec f0) {
    const float glass = (1.f - surface.metallic) * surface.transmission;
    const float diffuse = (1.f - glass) * ((1.f - surface.metallic) * maximum(surface.base) + .32f * surface.sheen);
    const float glossy = (1.f - glass) * (.12f + .88f * maximum(f0));
    const float coat = surface.coat * .22f;
    const float total = max(1e-6f, diffuse + glossy + coat + glass);
    return {diffuse / total, glossy / total, coat / total, glass / total, glass};
}

Vec microfacet(Vec normal, float a, Random& random) {
    const Vec angle = unit(disk(random));
    const float sample = random.next();
    const float cosine = sqrt((1.f - sample) / (1.f + (square(a) - 1.f) * sample));
    const float sine = sqrt(max(0.f, 1.f - square(cosine)));
    return local_direction(normal, {angle.x * sine, angle.y * sine, cosine});
}

AnisotropicLobe glossy_lobe(const Surface& surface) {
    return anisotropic_lobe(surface.normal,surface.tangent,alpha(surface.roughness),surface.anisotropy,surface.anisotropy_rotation);
}
}

void build_linear_table(float* linear) {
    for (unsigned i = 0; i < 256; ++i) {
        const float s = i / 255.f;
        if (s <= .04045f) {
            linear[i] = s / 12.92f;
            continue;
        }
        const float x = square((s + .055f) / 1.055f);
        float lower = 0.f, upper = 1.f;
        for (unsigned step = 0; step < 18; ++step) {
            const float middle = (lower + upper) * .5f;
            if (fifth(middle) < x) lower = middle;
            else upper = middle;
        }
        linear[i] = x * ((lower + upper) * .5f);
    }
}

namespace {
using Kind = CadShaderClosureKind;

Surface read_surface(const MaterialsData& data, const Material& material, Vec p, Vec weight, Vec normal, Vec geometric,
    const CadShaderResult& graph, Kind kind) {
    const auto& base = material.surface;
    const auto& layers = material.layers;
    const bool principled = kind == Kind::Principled;
    const auto map = [&](CadMaterialChannel channel, float fallback) {
        const unsigned image = material.maps[channel];
        return image == absent ? fallback : saturate(project(data, image, p, weight, false).color.x);
    };
    Vec color = principled ? Vec{base.red, base.green, base.blue} : white;
    if (graph.has(ShaderColor)) color = clamp(graph_vec(graph, ShaderColor, color), 0.f, 1.f);
    else if (principled && material.maps[BaseColor] != absent) {
        const bool pattern = (material.flags & PresetPattern) != 0;
        const Vec detail = project(data, material.maps[BaseColor], p, weight, !pattern).color;
        color = pattern ? color * mix(.68f, 1.18f, detail.x) : color * detail;
    }
    if (graph.has(ShaderNormal)) {
        const Vec slope = graph_vec(graph, ShaderNormal, zero);
        normal = unit(normal + slope - normal * dot(normal, slope));
    } else if (principled && material.maps[Normal] != absent) normal = mapped_normal(data, material.maps[Normal], p, normal, weight, base.normal_strength);
    if (dot(geometric, normal) <= .04f) normal = geometric;

    if (!principled) {
        Surface surface{};
        surface.base = clamp(color, 0.f, 1.f);
        surface.normal = normal;
        surface.attenuation = white;
        surface.roughness = graph_scalar(graph, ShaderRoughness, 0.f);
        surface.metallic = kind == Kind::Glossy ? 1.f : 0.f;
        surface.transmission = kind == Kind::Glass ? 1.f : 0.f;
        surface.ior = max(1.f, graph_scalar(graph, ShaderIor, 1.5f, 4.f));
        surface.opacity = 1.f;
        surface.attenuation_distance = 1.f;
        surface.kind = kind;
        if(kind==Kind::Glass)surface.film={graph_scalar(graph,ShaderFilmThickness,0.f,100000.f),max(1.f,graph_scalar(graph,ShaderFilmIor,1.33f,4.f))};
        return surface;
    }
    return {clamp(color, 0.f, 1.f), normal, emission(layers, graph), {layers.attenuation_red,layers.attenuation_green,layers.attenuation_blue},
        clamp(graph_vec(graph, ShaderSheenColor, {layers.sheen_red,layers.sheen_green,layers.sheen_blue}), 0.f, 1.f),
        clamp(graph_scalar(graph, ShaderRoughness, map(Roughness, base.roughness)), .025f, 1.f),
        graph_scalar(graph, ShaderMetallic, map(Metallic, base.metallic)),
        graph_scalar(graph, ShaderOpacity, base.opacity * map(Opacity, 1.f)),
        graph_scalar(graph, ShaderTransmission, layers.transmission), max(1.f, graph_scalar(graph, ShaderIor, layers.ior, 4.f)),
        graph_scalar(graph, ShaderThickness, layers.thickness, 1000.f), layers.attenuation_distance,
        graph_scalar(graph, ShaderCoat, layers.coat), graph_scalar(graph, ShaderCoatRoughness, layers.coat_roughness),
        graph_scalar(graph, ShaderSheen, layers.sheen), graph_scalar(graph, ShaderSheenRoughness, layers.sheen_roughness), layers.specular_intensity,
        kind, graph_vec(graph,ShaderTangent,zero),
        graph.has(ShaderAnisotropy)?clamp(graph.values[ShaderAnisotropy].x,-1.f,1.f):layers.anisotropy,
        graph_scalar(graph,ShaderAnisotropyRotation,layers.anisotropy_rotation),
        {graph_scalar(graph,ShaderFilmThickness,layers.film_thickness,100000.f),max(1.f,graph_scalar(graph,ShaderFilmIor,layers.film_ior,4.f))},
        Vec{layers.subsurface_radius_red,layers.subsurface_radius_green,layers.subsurface_radius_blue}*layers.subsurface_scale,layers.subsurface_weight};
}

void add_surface(SurfaceStack& stack, const Surface& surface, float weight) {
    const float covered = weight * surface.opacity;
    stack.straight += white * (weight - covered);
    stack.emission += surface.emission * covered;
    if (covered <= 0.f) return;
    stack.lobes[stack.count++] = {surface, covered};
    stack.scattering_weight += covered;
    stack.guide_normal += surface.normal * covered;
    stack.guide_albedo += surface.base * covered;
}
}

SurfaceStack evaluate_surfaces(const MaterialsData& data, unsigned id, Vec position, Vec normal, Vec geometric, Vec view, bool front,
    const CadShaderPath& path) {
    const auto& material = data.materials[id];
    const auto& program = data.programs[id];
    const Vec p = position / material.surface.repeat_metres, weight = weights(geometric);
    const SampleContext context{data, material};
    const CadShaderInputs inputs{{p.x,p.y,p.z,0.f},{weight.x,weight.y,weight.z,0.f},{normal.x,normal.y,normal.z,0.f},
        {view.x,view.y,view.z,0.f},front,material.surface.repeat_metres,path};
    CadShaderRegisters registers;
    cad_shader_registers(program, inputs, sample_graph, &context, registers);
    SurfaceStack stack{};
    if (!program.closures) {
        const auto graph = cad_shader_results(program.outputs, registers);
        add_surface(stack, read_surface(data, material, p, weight, normal, geometric, graph, Kind::Principled), 1.f);
    } else for (unsigned index = 0; index < program.closure_count; ++index) {
        const auto& closure = program.closures[index];
        const float amount = max(0.f, registers.values[closure.weight].x);
        if (amount <= 0.f) continue;
        const auto graph = cad_shader_results(closure.outputs, registers);
        if (closure.kind == Kind::Transparent) stack.straight += clamp(graph_vec(graph, ShaderColor, white), 0.f, 1.f) * amount;
        else if (closure.kind == Kind::Emission) stack.emission += clamp(graph_vec(graph, ShaderEmissionColor, white), 0.f, 1e6f)
            * (amount * graph_scalar(graph, ShaderEmissionStrength, 1.f, 50.f));
        else add_surface(stack, read_surface(data, material, p, weight, normal, geometric, graph, closure.kind), amount);
    }
    if (stack.scattering_weight > 0.f) {
        stack.guide_normal = unit(stack.guide_normal);
        stack.guide_albedo = stack.guide_albedo / stack.scattering_weight;
    } else {
        stack.guide_normal = normal;
        stack.guide_albedo = clamp(stack.emission + stack.straight, 0.f, 1.f);
    }
    return stack;
}

Vec only_emission(const MaterialsData& data, unsigned id, Vec position, Vec geometric, Vec view, const CadShaderPath& path) {
    const bool front = dot(geometric, view) >= 0.f;
    const Vec normal = front ? geometric : -geometric;
    return evaluate_surfaces(data, id, position, normal, normal, view, front,path).emission;
}

float emission_potential(const Material& material, const CadShaderProgramView& program) {
    if (program.volume.flags & VolumeOnly) return 0.f;
    const auto& layers = material.layers;
    const auto potential = [&](bool graph_strength, bool graph_color) {
        const float strength = graph_strength ? max(1.f, layers.emission_strength) : layers.emission_strength;
        const float energy = graph_color ? 1.f : luminance({layers.emission_red,layers.emission_green,layers.emission_blue});
        return energy * strength;
    };
    if (!program.closures) return potential((program.mask & (1u << ShaderEmissionStrength)) != 0, (program.mask & (1u << ShaderEmissionColor)) != 0);
    float total = 0.f;
    for (unsigned index = 0; index < program.closure_count; ++index) {
        const auto& closure = program.closures[index];
        if (closure.kind == Kind::Emission) total += 1.f;
        if (closure.kind == Kind::Principled)
            total += potential(closure.outputs[ShaderEmissionStrength] != CadShaderAbsent, closure.outputs[ShaderEmissionColor] != CadShaderAbsent);
    }
    return total;
}

void volume_shader_registers(const MaterialsData& data, unsigned id, Vec position, Vec direction, CadShaderRegisters& registers,
    CadShaderPath path) {
    const Material& material = data.materials[id];
    const Vec p = position / material.surface.repeat_metres;
    constexpr float third=1.f/3.f;
    path.length=0.f;
    const CadShaderInputs input{{p.x,p.y,p.z,0.f},{third,third,third,0.f},{0.f,0.f,1.f,0.f},
        {-direction.x,-direction.y,-direction.z,0.f},true,material.surface.repeat_metres,path};
    const SampleContext context{data,material};
    cad_shader_registers(data.programs[id],input,sample_graph,&context,registers);
}

Bsdf evaluate_bsdf(const Surface& surface, Vec view, Vec light, float eta) {
    const Vec normal = surface.normal;
    const float nov = dot(normal, view), nol = dot(normal, light);
    if (nov <= 1e-6f || abs(nol) <= 1e-6f) return {};
    if (surface.kind == Kind::Diffuse) {
        if (nol <= 0.f) return {};
        const Vec diffuse = surface.base * rough_diffuse(normal, view, light, surface.roughness);
        return {diffuse, nol / pi, diffuse, zero, nol / pi, 0.f};
    }
    if (surface.kind == Kind::Translucent) {
        if (nol >= 0.f) return {};
        const Vec diffuse = surface.base / pi;
        return {diffuse, -nol / pi, diffuse, zero, -nol / pi, 0.f};
    }
    if ((surface.kind == Kind::Glass || surface.kind == Kind::Glossy) && surface.roughness == 0.f) return {};
    const Vec glass_tint = surface.kind == Kind::Glass ? surface.base : white;
    const Vec f0 = reflectance(surface);
    const Lobes blend = lobes(surface, f0);
    const float a = alpha(surface.roughness), ca = alpha(surface.coat_roughness);
    if (nol < 0.f) {
        if (!blend.glass || abs(eta - 1.f) < 1e-4f) return {};
        const float relative = 1.f / eta;
        Vec half = unit(view + light * relative);
        if (dot(normal, half) < 0.f) half = -half;
        const float noh = dot(normal, half), voh = dot(view, half), loh = dot(light, half);
        if (voh <= 0.f || loh >= 0.f || noh <= 0.f) return {};
        const Vec fresnel = glass_reflectance(surface,voh,eta);
        const float d = distribution(noh, a), g = masking(nov, a) * masking(-nol, a);
        const float denominator = max(1e-12f, square(voh + relative * loh));
        const float jacobian = square(relative) * abs(loh) / denominator;
        const float pdf = blend.glass * (1.f - luminance(fresnel)) * d * noh * jacobian;
        // Radiance transport contributes eta^2 after the half-vector change of variables.
        return {glass_tint * (white-fresnel) * (blend.transmission*d*g*abs(voh*loh)/(nov*-nol*denominator)), pdf};
    }

    const Vec half = unit(view + light);
    const float noh = saturate(dot(normal, half)), voh = saturate(dot(view, half));
    if (noh <= 0.f || voh <= 1e-6f) return {};
    const float d = distribution(noh, a), d_coat = distribution(noh, ca);
    const float g = masking(nov, a) * masking(nol, a), coat_g = masking(nov, ca) * masking(nol, ca);
    const float coat_f = mix(.04f, 1.f, fifth(1.f - voh));
    Vec f = schlick(f0, voh);
    if(surface.film.thickness>0.f){
        const Vec dielectric=white*(film_f0(surface.ior,1.f)*surface.specular);
        f=mix(coated_reflectance(surface.film,dielectric,voh,surface.ior,0.f),
            coated_reflectance(surface.film,surface.base,voh,surface.ior,1.f),surface.metallic);
    }
    const Vec glass_f=blend.glass>0.f?glass_reflectance(surface,voh,eta):zero;
    const float glass_pdf=abs(eta-1.f)<1e-4f?luminance(glass_reflectance(surface,nov,1.f)):luminance(glass_f);
    const float common = 1.f / (4.f * nov * nol);
    const float bare = (1.f - blend.transmission) * (1.f - surface.coat * coat_f);
    const Vec diffuse = surface.base * (white - f) * (bare * (1.f - surface.metallic) * (1.f - surface.subsurface_weight) / pi);
    float glossy_d=d, glossy_g=g;
    if(surface.anisotropy!=0.f){
        const auto lobe=glossy_lobe(surface);
        glossy_d=anisotropic_distribution(lobe,half,noh);
        glossy_g=anisotropic_masking(lobe,view,nov)*anisotropic_masking(lobe,light,nol);
    }
    const Vec glossy = (f * (bare*glossy_d*glossy_g) + glass_tint * glass_f * (blend.transmission*d*g)) * common;
    const Vec coat = white * (surface.coat * coat_f * d_coat * coat_g * common);
    const Vec sheen = surface.sheen_color * (surface.sheen * bare * (1.f - surface.metallic) * fifth(1.f - voh)
        * mix(.5f, 1.f, surface.sheen_roughness) / pi);
    const float diffuse_pdf = blend.diffuse * nol / pi;
    const float glossy_pdf = (blend.glossy*glossy_d+blend.glass*glass_pdf*d+blend.coat*d_coat) * noh / (4.f * voh);
    return {diffuse + glossy + coat + sheen, diffuse_pdf + glossy_pdf, diffuse + sheen, glossy + coat, diffuse_pdf, glossy_pdf};
}

Scatter scatter_bsdf(const Surface& surface, Vec view, float eta, Random& random) {
    const float view_cosine = dot(surface.normal, view);
    if (view_cosine <= 0.f) return {};
    if (surface.kind == Kind::Diffuse) {
        const Vec direction = cosine_direction(surface.normal, random);
        return {direction, surface.base * (pi * rough_diffuse(surface.normal, view, direction, surface.roughness)),
            max(0.f,dot(surface.normal,direction)) / pi, false, false, true};
    }
    if (surface.kind == Kind::Translucent) {
        const Vec direction = cosine_direction(-surface.normal, random);
        return {direction, surface.base, max(0.f,dot(-surface.normal,direction)) / pi, true, false, true};
    }
    if (surface.kind == Kind::Glossy && surface.roughness == 0.f)
        return {reflect(-view, surface.normal), schlick(surface.base, view_cosine), 1.f, false, true};
    if (surface.kind == Kind::Glass && surface.roughness == 0.f) {
        const Vec fresnel=glass_reflectance(surface,view_cosine,eta);
        const float probability=luminance(fresnel);
        if (random.next() < probability) return {reflect(-view, surface.normal),surface.base*fresnel/max(1e-7f,probability),1.f,false,true};
        const float transmitted = sqrt(max(0.f, 1.f - square(eta) * (1.f - square(view_cosine))));
        return {unit(-view*eta+surface.normal*(eta*view_cosine-transmitted)),surface.base*(white-fresnel)*(square(eta)/max(1e-7f,1.f-probability)),1.f,true,true};
    }
    const Lobes blend = lobes(surface, reflectance(surface));
    const float pick = random.next();
    Vec direction;
    bool transmitted = false;
    const bool diffuse = pick < blend.diffuse;
    if (diffuse) direction = cosine_direction(surface.normal, random);
    else {
        const bool glass = blend.glass > 0.f && pick >= blend.diffuse + blend.glossy + blend.coat;
        const bool matched=glass&&abs(eta-1.f)<1e-4f;
        if (matched) {
            const Vec fresnel=glass_reflectance(surface,view_cosine,1.f);
            const float probability=luminance(fresnel);
            const Vec tint = surface.kind == Kind::Glass ? surface.base : white;
            if(probability<=0.f||random.next()>=probability)
                return {-view,tint*(white-fresnel)*(blend.transmission/(blend.glass*max(1e-7f,1.f-probability))),1.f,true,true};
        }
        const bool clearcoat = !glass && pick >= blend.diffuse + blend.glossy;
        Vec half;
        if(!glass&&!clearcoat&&surface.anisotropy!=0.f){
            const auto lobe=glossy_lobe(surface);
            const Vec angle=unit(disk(random));
            const float u=random.next();
            const float slope=sqrt(u/max(1e-7f,1.f-u));
            half=unit(surface.normal+(lobe.tangent*(lobe.alpha_t*angle.x)+lobe.bitangent*(lobe.alpha_b*angle.y))*slope);
        }else half=microfacet(surface.normal,alpha(clearcoat?surface.coat_roughness:surface.roughness),random);
        const float cosine = dot(view, half);
        if (cosine <= 0.f) return {};
        const float fresnel=glass&&!matched?luminance(glass_reflectance(surface,cosine,eta)):1.f;
        if (glass && !matched && random.next() > fresnel) {
            const float k = max(0.f, 1.f - square(eta) * (1.f - square(cosine)));
            direction = unit(-view * eta + half * (eta * cosine - sqrt(k)));
            transmitted = true;
        } else direction = reflect(-view, half);
    }
    const float cosine = dot(surface.normal, direction);
    if ((cosine < 0.f) != transmitted) return {};
    const Bsdf sample = evaluate_bsdf(surface, view, direction, eta);
    if (sample.pdf <= 1e-10f) return {};
    return {direction, sample.value * (abs(cosine) / sample.pdf), sample.pdf, transmitted, false, diffuse};
}
}
