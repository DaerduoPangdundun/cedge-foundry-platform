#include "cad_shader_voronoi.h"
#include "cad_trace_math.h"

#ifdef __wasm__
extern "C" double cad_shader_pow(double base, double exponent) __attribute__((import_module("math"), import_name("pow")));
#endif

namespace {
using Point = CadShaderValue;
using cad_trace::abs;
using cad_trace::clamp;
using cad_trace::hash;
using cad_trace::max;
using cad_trace::min;
using cad_trace::saturate;
using cad_trace::sqrt;

enum Feature : unsigned { F1, F2, SmoothF1, DistanceToEdge, SphereRadius };
enum Metric : unsigned { Euclidean, Manhattan, Chebyshev, Minkowski };

struct Cell { int x,y,z,w; };
struct Site { Cell cell; Point position; unsigned seed; float score; };

Point operator+(Point a, Point b) { return {a.x+b.x,a.y+b.y,a.z+b.z,a.w+b.w}; }
Point operator-(Point a, Point b) { return {a.x-b.x,a.y-b.y,a.z-b.z,a.w-b.w}; }
Point operator*(Point p, float s) { return {p.x*s,p.y*s,p.z*s,p.w*s}; }
float dot(Point a, Point b) { return a.x*b.x+a.y*b.y+a.z*b.z+a.w*b.w; }
Point interpolate(Point a, Point b, float t) { return a*(1.f-t)+b*t; }

float power(float base,float exponent) {
#ifdef __wasm__
    return static_cast<float>(cad_shader_pow(base,exponent));
#else
    return std::pow(base,exponent);
#endif
}

float metric_score(Point p, unsigned metric, float exponent) {
    if (metric==Euclidean) return dot(p,p);
    const Point d{abs(p.x),abs(p.y),abs(p.z),abs(p.w)};
    if (metric==Manhattan) return d.x+d.y+d.z+d.w;
    if (metric==Chebyshev) return max(max(d.x,d.y),max(d.z,d.w));
    return power(d.x,exponent)+power(d.y,exponent)+power(d.z,exponent)+power(d.w,exponent);
}

float metric_distance(float score, unsigned metric, float exponent) {
    if (metric==Euclidean) return sqrt(score);
    if (metric==Minkowski) return power(score,1.f/exponent);
    return score;
}

int floor_cell(float x) {
    const int whole=static_cast<int>(x);
    return whole-(x<whole?1:0);
}

Point as_point(Cell c) {
    return {static_cast<float>(c.x),static_cast<float>(c.y),static_cast<float>(c.z),static_cast<float>(c.w)};
}

unsigned cell_key(int x) { return x<0?static_cast<unsigned>(-x)*2u+1u:static_cast<unsigned>(x)*2u; }

unsigned cell_seed(Cell c) {
    return hash(cell_key(c.x)*0x9e3779b9u ^ cell_key(c.y)*0x85ebca6bu
        ^ cell_key(c.z)*0xc2b2ae35u ^ cell_key(c.w)*0x27d4eb2fu);
}

float random_channel(unsigned seed) { return (hash(seed)>>8)*(1.f/16777215.f); }

Point cell_color(unsigned seed) {
    return {random_channel(seed^0xa511e9b3u),random_channel(seed^0x63d83595u),random_channel(seed^0xd8163841u),0.f};
}

Point cell_position(Cell cell, Cell origin, unsigned seed, unsigned dimensions, float randomness) {
    const Point offset=as_point({cell.x-origin.x,cell.y-origin.y,cell.z-origin.z,cell.w-origin.w});
    if (randomness==0.f) return offset;
    const Point jitter{random_channel(seed),dimensions>=2?random_channel(seed^0xb5297a4du):0.f,
        dimensions>=3?random_channel(seed^0x68e31da4u):0.f,dimensions==4?random_channel(seed^0x1b56c4e9u):0.f};
    return offset+jitter*randomness;
}

template<typename Visit>
void neighbors(Cell center,unsigned dimensions,int radius,Visit visit) {
    const int dy=dimensions>=2?radius:0,dz=dimensions>=3?radius:0,dw=dimensions==4?radius:0;
    for (int w=-dw;w<=dw;++w) for (int z=-dz;z<=dz;++z)
        for (int y=-dy;y<=dy;++y) for (int x=-radius;x<=radius;++x)
            visit(Cell{center.x+x,center.y+y,center.z+z,center.w+w});
}

CadVoronoiSample sample_lattice(Point p,float randomness,float smoothing,float exponent,
    unsigned dimensions,unsigned feature,unsigned metric) {
    const Cell origin{floor_cell(p.x),floor_cell(p.y),floor_cell(p.z),floor_cell(p.w)};
    const Point offset=as_point(origin);
    const Point local=p-offset;
    const bool smooth=feature==SmoothF1&&smoothing>1e-6f;
    Site first{},second{};
    first.score=second.score=cad_trace::infinity;
    CadVoronoiSample blended{cad_trace::infinity,{},{}};
    neighbors(origin,dimensions,smooth?2:1,[&](Cell cell) {
        const unsigned seed=cell_seed(cell);
        const Point site=cell_position(cell,origin,seed,dimensions,randomness);
        const float score=metric_score(site-local,metric,exponent);
        if (smooth) {
            const float distance=metric_distance(score,metric,exponent);
            const float a=saturate(.5f+.5f*(blended.distance-distance)/smoothing);
            const float h=a*a*(3.f-2.f*a);
            if (h==0.f) return;
            blended.distance=blended.distance*(1.f-h)+distance*h-smoothing*h*(1.f-h);
            blended.color=interpolate(blended.color,cell_color(seed),h);
            blended.position=interpolate(blended.position,site,h);
        } else if (score<first.score) {
            second=first;
            first={cell,site,seed,score};
        } else if (score<second.score) {
            second={cell,site,seed,score};
        }
    });
    if (smooth) {
        blended.distance=max(0.f,blended.distance);
        blended.position=blended.position+offset;
        return blended;
    }
    if (feature==DistanceToEdge||feature==SphereRadius) {
        float result=cad_trace::infinity;
        const bool edge=feature==DistanceToEdge;
        neighbors(edge?origin:first.cell,dimensions,1,[&](Cell cell) {
            const Point site=cell_position(cell,origin,cell_seed(cell),dimensions,randomness);
            const Point separation=site-first.position;
            const float length_squared=dot(separation,separation);
            if (length_squared<=1e-8f) return;
            const float value=edge?dot((first.position+site)*.5f-local,separation)/sqrt(length_squared):length_squared;
            result=min(result,value);
        });
        return {edge?max(0.f,result):.5f*sqrt(result),{},{}};
    }
    const Site& selected=feature==F2?second:first;
    return {metric_distance(selected.score,metric,exponent),cell_color(selected.seed),selected.position+offset};
}
}

CadVoronoiSample cad_shader_voronoi(Point coordinate,Point domain,Point fractal,Point shape,
    unsigned dimensions,unsigned feature,unsigned flags) {
    unsigned metric=(dimensions==1||feature>=DistanceToEdge)?Euclidean:(flags&3u);
    const float exponent=clamp(shape.y,.5f,32.f);
    if (metric==Minkowski&&exponent==1.f) metric=Manhattan;
    if (metric==Minkowski&&exponent==2.f) metric=Euclidean;
    const Point p=dimensions==1?Point{domain.y,0.f,0.f,0.f}
        :Point{coordinate.x,coordinate.y,dimensions>=3?coordinate.z:0.f,dimensions==4?domain.y:0.f};
    const float scale=clamp(domain.x,0.f,10000.f), randomness=saturate(domain.z), smoothing=.5f*saturate(shape.x);
    const float detail=feature==SphereRadius?0.f:clamp(fractal.x,0.f,15.f);
    const float roughness=saturate(fractal.y), lacunarity=clamp(fractal.z,.1f,10.f);
    const bool edge=feature==DistanceToEdge, normalize=(flags&4u)!=0;
    float weight_sum=0.f, amplitude=1.f, frequency=1.f;
    CadVoronoiSample result{};
    for (unsigned octave=0;octave<=15;++octave) {
        const float weight=amplitude*saturate(detail+1.f-octave);
        if (weight<=0.f) break;
        const float factor=scale*frequency;
        const Point q{clamp(p.x*factor,-32760.f,32760.f),clamp(p.y*factor,-32760.f,32760.f),
            clamp(p.z*factor,-32760.f,32760.f),clamp(p.w*factor,-32760.f,32760.f)};
        const auto octave_sample=sample_lattice(q,randomness,smoothing,exponent,dimensions,feature,metric);
        if (edge) {
            const float distance=octave_sample.distance/frequency;
            result.distance=octave==0?distance:cad_trace::mix(result.distance,min(result.distance,distance),weight);
        } else {
            result.distance+=octave_sample.distance*weight;
            result.color=result.color+octave_sample.color*weight;
            if (factor>1e-6f) result.position=result.position+octave_sample.position*(weight/factor);
        }
        weight_sum+=weight;
        amplitude*=roughness;
        frequency*=lacunarity;
    }
    if (normalize&&feature!=SphereRadius) {
        const float reach=.5f+.5f*randomness;
        const Point extent{reach,dimensions>=2?reach:0.f,dimensions>=3?reach:0.f,dimensions==4?reach:0.f};
        const float span=edge?reach:metric_distance(metric_score(extent,metric,exponent),metric,exponent)*weight_sum;
        result.distance=saturate(result.distance/span);
        result.color=result.color*(1.f/weight_sum);
    }
    result.position=result.position*(1.f/weight_sum);
    if (dimensions==1) result.position={0.f,0.f,0.f,result.position.x};
    result.color.w=1.f;
    return result;
}
