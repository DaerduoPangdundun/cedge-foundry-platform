#include "cad_world_composer.h"
#include "cad_world_rays.h"

#include <cstdio>
#include <cstdlib>

namespace {
using namespace cad_trace;

void require(bool condition,const char* error) {
    if (condition) return;
    std::fprintf(stderr,"%s\n",error);
    std::exit(1);
}

bool near(float a,float b) { return cad_trace::abs(a-b) < .004f; }
}

int main() {
    require(cad_world_abi()==3,"invalid world composition ABI");
    require(!cad_world_begin(1025,4,1),"accepted oversized world output");
    require(cad_world_begin(8,4,world_ray_count),"rejected one plane per supported ray");
    require(!cad_world_begin(8,4,world_ray_count+1),"accepted too many world output planes");
    require(cad_world_begin(8,4,3)&&cad_world_constant(1,.25f,0,.5f),"could not begin an independent world composition");
    require(!cad_world_source(4097,4),"accepted oversized source panorama");
    auto* source=cad_world_source(8,4);
    require(source,"could not reserve source pixels");
    for(unsigned pixel=0;pixel<32;++pixel){
        source[4*pixel]=pixel%8==1?0x4000:0;
        source[4*pixel+1]=0x3800;
        source[4*pixel+2]=0x3c00;
        source[4*pixel+3]=0x3c00;
    }
    auto* rotate=cad_world_rotation();
    auto* weight=cad_world_gains();
    rotate[0]={1,0,0};rotate[1]={0,1,0};rotate[2]={0,0,1};
    weight[0]=.5f;weight[1]=0;weight[2]=1.5f;
    require(cad_world_accumulate(),"could not compose two environment gains");
    rotate[0]={0,0,-1};rotate[1]={0,1,0};rotate[2]={1,0,0};
    weight[0]=0;weight[1]=1;weight[2]=0;
    require(cad_world_accumulate(),"could not compose the rotated camera environment");
    const auto* light=cad_world_panorama(0);
    const auto* background=cad_world_panorama(1);
    require(near(light[9].x,1)&&near(light[9].y,.25f)&&near(light[9].z,.5f)&&near(light[11].x,0),
        "lighting did not keep the undistorted source and gain");
    require(near(background[11].x,2.25f)&&near(background[11].y,.5f)&&near(background[11].z,1.5f)
        &&near(background[9].x,.25f),"camera output did not independently rotate and add HDR radiance");
    const auto* glossy=cad_world_panorama(2);
    require(near(glossy[9].x,3)&&near(glossy[9].y,.75f)&&near(glossy[9].z,1.5f)&&near(glossy[11].x,0),
        "the rotated second source changed the separate glossy plane");
    rotate[0]={0,0,0};
    require(!cad_world_accumulate(),"accepted a collapsed environment direction");
    require(cad_world_begin(8,4,1)&&!cad_world_panorama(1)&&maximum(cad_world_panorama(0)[9])==0.f,
        "the next world reused pixels from an older composition");
}
