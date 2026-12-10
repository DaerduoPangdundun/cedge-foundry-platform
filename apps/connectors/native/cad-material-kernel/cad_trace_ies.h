#pragma once

#include "cad_trace_math.h"

namespace cad_trace {
constexpr unsigned max_ies_words = 2200000;

// Profile layout: horizontal count, vertical count, LM-63 type, both angle axes in degrees,
// then the horizontal-major intensity grid divided by its peak.
inline bool valid_ies_profile(const float* profile, unsigned words) {
    if (words < 3 || !(profile[0] >= 1.f && profile[0] <= 722.f && profile[1] >= 2.f && profile[1] <= 721.f
        && profile[2] >= 1.f && profile[2] <= 3.f)) return false;
    const unsigned h=static_cast<unsigned>(profile[0]), v=static_cast<unsigned>(profile[1]), type=static_cast<unsigned>(profile[2]);
    if (profile[0]!=float(h) || profile[1]!=float(v) || profile[2]!=float(type) || 3u+h+v+h*v>words) return false;
    const auto ordered=[](const float* angles, unsigned count, float minimum, float maximum) {
        for (unsigned i=0; i<count; ++i)
            if (!(angles[i]>=minimum && angles[i]<=maximum) || (i>0 && angles[i]<=angles[i-1])) return false;
        return true;
    };
    const float minimum=type==1 ? 0.f : -90.f;
    if (!ordered(profile+3,h,minimum,type==1 ? 360.f : 90.f) || !ordered(profile+3+h,v,minimum,type==1 ? 180.f : 90.f)) return false;
    for (unsigned i=0; i<h*v; ++i) {
        const float sample=profile[3+h+v+i];
        if (!(sample>=0.f && sample<=1.f)) return false;
    }
    return true;
}

struct IesInterval { unsigned low,high; float weight; };

inline IesInterval ies_interval(const float* axis, unsigned count, float angle) {
    if (count==1) return {0,0,0.f};
    unsigned low=0,high=count-1;
    while (high-low>1) {
        const unsigned mid=(low+high)/2;
        if (axis[mid]<=angle) low=mid;
        else high=mid;
    }
    return {low,high,saturate((angle-axis[low])/(axis[high]-axis[low]))};
}

inline float ies_gain(const float* profile, Vec outward) {
    const unsigned h=static_cast<unsigned>(profile[0]), v=static_cast<unsigned>(profile[1]);
    const float* horizontal=profile+3;
    const float* vertical=horizontal+h;
    const float* samples=vertical+v;
    const float degrees=180.f/pi;
    const float lateral=sqrt(square(outward.x)+square(outward.y));
    const float polar=degrees*atan2(lateral,outward.z);
    float azimuth=lateral>1e-7f ? degrees*atan2(outward.y,outward.x) : 0.f;
    if (azimuth<0.f) azimuth+=360.f;
    float a=azimuth,b=polar;
    if (profile[2]==1.f) {
        const float first=horizontal[0], end=horizontal[h-1];
        if (first==90.f && end==270.f) {
            if (a<90.f) a=180.f-a;
            if (a>270.f) a=540.f-a;
        } else if (end==90.f || end==180.f) {
            a=min(a,360.f-a);
            if (end==90.f) a=min(a,180.f-a);
        }
    } else if (profile[2]==2.f) {
        // Type B uses the horizontal polar axis. This transposed convention matches Cycles.
        a=polar-90.f;
        b=azimuth-90.f;
        if (horizontal[0]==0.f) a=abs(a);
        if (vertical[0]==0.f) b=abs(b);
    } else {
        a=180.f-azimuth;
        b=polar-90.f;
        if (horizontal[0]==0.f) a=abs(a);
    }
    if ((h>1 && (a<horizontal[0]-1e-4f || a>horizontal[h-1]+1e-4f)) || b<vertical[0]-1e-4f || b>vertical[v-1]+1e-4f) return 0.f;
    const auto x=ies_interval(horizontal,h,a), y=ies_interval(vertical,v,b);
    const float left=mix(samples[x.low*v+y.low],samples[x.low*v+y.high],y.weight);
    const float right=mix(samples[x.high*v+y.low],samples[x.high*v+y.high],y.weight);
    return mix(left,right,x.weight);
}
}
