#pragma once

#include "cad_volume_shader.h"

namespace cad_trace {
struct ThinFilm { float thickness = 0.f, ior = 1.33f; };

inline bool has_thin_film(ThinFilm film, float outside, float substrate) {
    return film.thickness>0.f&&abs(film.ior-outside)>1e-5f&&abs(film.ior-substrate)>1e-5f;
}

// Belcour and Barla's Fourier thin-film model, using the XYZ sensitivity fit used by Three.js.
inline Vec film_sensitivity(float distance, Vec shift) {
    const float phase=2.f*pi*distance*1e-9f;
    const auto band=[&](float amplitude,float centre,float variance,float offset){
        const float angle=centre*phase+offset;
        const float reduced=(fraction(angle/(2.f*pi)+.5f)-.5f)*(2.f*pi);
        return amplitude*sqrt(2.f*pi*variance)*cosine(reduced)*volume_transmittance(square(phase)*variance);
    };
    const float x=(band(5.4856e-13f,1.6810e6f,4.3278e9f,shift.x)+band(9.7470e-14f,2.2399e6f,4.5282e9f,shift.x))/1.0685e-7f;
    const float y=band(4.4201e-13f,1.7953e6f,9.3046e9f,shift.y)/1.0685e-7f;
    const float z=band(5.2481e-13f,2.2084e6f,6.6121e9f,shift.z)/1.0685e-7f;
    return {3.2404542f*x-1.5371385f*y-.4985314f*z,-.9692660f*x+1.8760108f*y+.0415560f*z,
        .0556434f*x-.2040259f*y+1.0572252f*z};
}

inline float film_f0(float a,float b) { return square((a-b)/(a+b)); }

inline Vec film_reflectance(ThinFilm film,float outside,Vec substrate,float cosine_value) {
    const float cosine_i=saturate(cosine_value);
    const float film_cosine_sq=1.f-square(outside/film.ior)*(1.f-square(cosine_i));
    if(film_cosine_sq<=0.f)return white;
    const float film_cosine=sqrt(film_cosine_sq);
    const float entry=mix(film_f0(film.ior,outside),1.f,fifth(1.f-cosine_i));
    const float through=1.f-entry;
    const float phase_end=film.ior<outside?0.f:pi;
    const Vec phase=white*phase_end+Vec{substrate.x<film.ior?pi:0.f,substrate.y<film.ior?pi:0.f,substrate.z<film.ior?pi:0.f};
    const Vec reflect_base=Vec{film_f0(substrate.x,film.ior),film_f0(substrate.y,film.ior),film_f0(substrate.z,film.ior)};
    const Vec exit=mix(reflect_base,white,fifth(1.f-film_cosine));
    const Vec loop=clamp(exit*entry,1e-5f,.9999f);
    const Vec amplitude{sqrt(loop.x),sqrt(loop.y),sqrt(loop.z)};
    const Vec series{exit.x*square(through)/(1.f-loop.x),exit.y*square(through)/(1.f-loop.y),exit.z*square(through)/(1.f-loop.z)};
    const Vec first=(series-white*through)*amplitude;
    const float distance=2.f*film.ior*film.thickness*film_cosine;
    return clamp(white*entry+series+first*film_sensitivity(distance,phase)*2.f
        +first*amplitude*film_sensitivity(2.f*distance,phase*2.f)*2.f,0.f,1.f);
}

inline Vec film_substrate(Vec normal_reflectance) {
    const auto index=[](float f0){const float r=sqrt(clamp(f0,0.f,.9999f));return (1.f+r)/(1.f-r);};
    return {index(normal_reflectance.x),index(normal_reflectance.y),index(normal_reflectance.z)};
}

inline Vec coated_reflectance(ThinFilm film,Vec f0,float cosine_value,float base_ior,float metalness) {
    const float cos_i=saturate(cosine_value);
    const Vec regular=mix(f0,white,fifth(1.f-cos_i));
    if(!has_thin_film(film,1.f,metalness>0.f?0.f:base_ior))return regular;
    const float turn=saturate(film.thickness/.03f);
    return mix(regular,film_reflectance(film,1.f,film_substrate(f0),cos_i),square(turn)*(3.f-2.f*turn));
}

inline Vec coated_dielectric(ThinFilm film,float cosine_value,float eta,float ior) {
    const float regular=dielectric_fresnel(cosine_value,eta);
    if(regular>=1.f)return white;
    const float outside=eta>1.f?ior:eta*ior;
    const float substrate=outside/eta;
    if(!has_thin_film(film,outside,substrate))return white*regular;
    const float turn=saturate(film.thickness/.03f);
    return mix(white*regular,film_reflectance(film,outside,white*substrate,cosine_value),square(turn)*(3.f-2.f*turn));
}
}
