#pragma once

#include "cad_trace_math.h"

namespace cad_trace {
struct AnisotropicLobe { Vec tangent, bitangent; float alpha_t, alpha_b; };

inline AnisotropicLobe anisotropic_lobe(Vec normal, Vec authored_tangent, float alpha, float amount, float rotation) {
    Vec tangent=authored_tangent-normal*dot(authored_tangent,normal);
    if(dot(tangent,tangent)<1e-8f) {
        const Vec axis=abs(normal.x)>=max(abs(normal.y),abs(normal.z))?Vec{0,1,0}:Vec{1,0,0};
        tangent=axis-normal*dot(axis,normal);
    }
    if(dot(tangent,tangent)<1e-8f)tangent=local_direction(normal,{1,0,0});
    tangent=unit(tangent);
    const float angle=2.f*pi*(rotation+(amount<0.f?.25f:0.f));
    tangent=unit(tangent*cosine(angle)+cross(normal,tangent)*sine(angle));
    const float aspect=sqrt(1.f-.9f*abs(amount));
    return {tangent,cross(normal,tangent),min(1.f,alpha/aspect),max(.002f,alpha*aspect)};
}

inline float anisotropic_distribution(const AnisotropicLobe& lobe, Vec half, float normal_cosine) {
    const float f=square(dot(lobe.tangent,half)/lobe.alpha_t)+square(dot(lobe.bitangent,half)/lobe.alpha_b)+square(normal_cosine);
    return 1.f/(pi*lobe.alpha_t*lobe.alpha_b*square(f));
}

inline float anisotropic_masking(const AnisotropicLobe& lobe, Vec direction, float normal_cosine) {
    const float z=sqrt(square(lobe.alpha_t*dot(lobe.tangent,direction))
        +square(lobe.alpha_b*dot(lobe.bitangent,direction))+square(normal_cosine));
    return 2.f*normal_cosine/max(1e-7f,normal_cosine+z);
}
}
