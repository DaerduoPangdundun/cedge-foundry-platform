import {CAD_IMPORTED_STEP_MAX_REFERENCE_SURFACES} from "../../cad/modeling/cad_modeling_contract.js";
import {CAD_STEP_MULTI_FACE_OFFSET_LIMIT} from "#shared/cad-profile";
import {CAD_REVOLUTION_MIN_DEGREES} from "#shared/cad-revolution";
import {CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_FUSED_COMPONENT_LIMIT} from "#shared/cad-model-preview";
import {STEP_VIEWPORT_COMPRESSED_BYTES,STEP_VIEWPORT_DELTA_ENCODING,STEP_VIEWPORT_FACE_RANGE_LIMIT,STEP_VIEWPORT_CURVED_RANGE_LIMIT} from "../platform_mcp_step_viewport.js";
import {STEP_VIEWPORT_COLOR_RANGE_LIMIT} from "../../cad/cad_step_display_colors.js";

export const stepViewportScript=String.raw`
  function isStepAssetResult(result){
    var data=drawingPreviewResult(result);
    return ['foundry_step_viewport_chunk','foundry_step_viewport_failed','foundry_step_image','foundry_step_image_failed'].includes((data?.structuredContent || data)?.kind);
  }
  function stepViewportRanges(value,maximum,triangleCount){
    if(!Array.isArray(value)||!value.length||value.length>maximum)return;
    var lastFace=0,lastEnd=0;
    for(var range of value){
      if(!Array.isArray(range)||range.length!==3||!range.every(Number.isSafeInteger)
        ||range[0]<=lastFace||range[1]<lastEnd||range[2]<=range[1]||range[2]>triangleCount)return;
      lastFace=range[0];lastEnd=range[2];
    }
    return value;
  }
  function stepViewportFace(group,includeCurved,matches){
    return group.faceRanges?.find(matches) || (includeCurved?group.curvedFaceRanges?.find(matches):undefined);
  }
  var stepPushPullUnits=1e6,stepPushPullLimit=100000;
  function stepPushPullVector(value){return Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);}
  function validStepPushPullPlane(plane){
    return Number.isSafeInteger(plane?.faceNumber)&&plane.faceNumber>0&&stepPushPullVector(plane.centerMetres)
      &&stepPushPullVector(plane.outwardNormal)&&Math.abs(Math.hypot(...plane.outwardNormal)-1)<=1e-8
      &&Number.isFinite(plane.distanceMetres)&&Math.abs(plane.distanceMetres)<=stepPushPullLimit;
  }
  function sameStepPushPullPlane(first,second){
    return first.faceNumber===second.faceNumber&&first.distanceMetres===second.distanceMetres
      &&first.centerMetres.every((value,i)=>value===second.centerMetres[i])&&first.outwardNormal.every((value,i)=>value===second.outwardNormal[i]);
  }
  function stepPushPullGroup(target){
    var group=target.group;
    if(!['together','individual'].includes(group?.mode)||!Array.isArray(group.members)
      ||group.members.length<1||group.members.length>${CAD_STEP_MULTI_FACE_OFFSET_LIMIT}||!group.members.every(validStepPushPullPlane)
      ||new Set(group.members.map(member=>member.faceNumber)).size!==group.members.length
      ||!group.members.some(member=>sameStepPushPullPlane(member,target)))return;
    var max=stepPushPullLimit*stepPushPullUnits;
    var members=group.members.map(member=>{
      var units=member.distanceMetres*stepPushPullUnits,nearest=Math.round(units);
      // Suppress binary roundoff on the micrometre grid while preserving finer typed starting values.
      var baseUnits=Math.abs(units-nearest)<=2*Number.EPSILON*Math.max(1,Math.abs(units))?nearest:units;
      return {...member,baseUnits};
    });
    var bases=members.map(member=>member.baseUnits);
    return {mode:group.mode,members,minIncrement:Math.ceil(-max-Math.min(...bases)),maxIncrement:Math.floor(max-Math.max(...bases))};
  }
  function sameStepPushPullGroup(first,second){
    return !first||!second?!first&&!second:first.mode===second.mode&&first.members.length===second.members.length
      &&first.members.every((member,i)=>sameStepPushPullPlane(member,second.members[i]));
  }
  function stepPushPullStart(target){return target.group?.mode==='together'?0:target.distanceMetres;}
  function stepPushPullRound(target,metres){
    var limit=stepPushPullLimit*stepPushPullUnits,group=target.group?.mode==='together'?target.group:null;
    var units=Math.max(group?.minIncrement??-limit,Math.min(group?.maxIncrement??limit,metres*stepPushPullUnits));
    return Math.sign(units)*Math.round(Math.abs(units))/stepPushPullUnits || 0;
  }
  function stepPushPullProposal(target,value){
    var group=target.group,faces;
    if(group?.mode==='together'){
      var increment=value??0,units=Math.round(increment*stepPushPullUnits);
      faces=group.members.map(member=>increment?{...member,distanceMetres:(member.baseUnits+units)/stepPushPullUnits}:member);
      return {...target,distanceMetres:faces.find(member=>member.faceNumber===target.faceNumber).distanceMetres,increment,faces};
    }
    var distanceMetres=value??target.distanceMetres;
    faces=group?.members.map(member=>member.faceNumber===target.faceNumber?{...member,distanceMetres}:member);
    return {...target,distanceMetres,faces};
  }
  function checkedViewport(mesh,data,bodies,authored){
    if(authored ? mesh?.format!=='indexed-components-v1' || mesh.indexBytes!==(mesh.vertexCount>65536?4:2)
      : mesh?.format!=='indexed-step-v1' || mesh.stepSha256!==data.stepSha256 || mesh.runtimeSha256!==data.nativeRuntimeSha256
        || mesh.indexBytes!==undefined)return null;
    var references=!authored&&Array.isArray(data.referenceSurfaces)?data.referenceSurfaces:[];
    if(references.length>${CAD_IMPORTED_STEP_MAX_REFERENCE_SURFACES} || !/^[a-f0-9]{64}$/u.test(mesh.sha256 || '')
      || mesh.pageBytes!==229376 || !Number.isSafeInteger(mesh.vertexCount)
      || mesh.vertexCount<3 || mesh.vertexCount>(authored?160000:56000) || !Array.isArray(mesh.groups)
      || mesh.groups.length!==bodies.length+references.length || !mesh.groups.length)return null;
    var indices=0,groups=[],remaining=${STEP_VIEWPORT_FACE_RANGE_LIMIT},curvedRemaining=${STEP_VIEWPORT_CURVED_RANGE_LIMIT},colorRemaining=${STEP_VIEWPORT_COLOR_RANGE_LIMIT};
    for(var i=0;i<mesh.groups.length;i++){
      var group=mesh.groups[i];
      var reference=i>=bodies.length,expected=reference?references[i-bodies.length]?.id:bodies[i].id;
      if(!group || group.id!==expected || (group.referenceSurface===true)!==reference
        || reference&&expected!=='surface-'+(i-bodies.length+1)
        || !Number.isSafeInteger(group.indexCount) || group.indexCount<3 || group.indexCount%3
        || !Array.isArray(group.center) || group.center.length!==3 || !group.center.every(value=>Number.isFinite(value)&&Math.abs(value)<=1.01)
        || !Number.isFinite(group.radius) || group.radius<=0 || group.radius>1.01)return null;
      indices+=group.indexCount;
      var planar=!authored&&!reference?stepViewportRanges(group.faceRanges,remaining,group.indexCount/3):undefined;
      var curved=!authored&&!reference?stepViewportRanges(group.curvedFaceRanges,curvedRemaining,group.indexCount/3):undefined;
      remaining-=planar?.length||0;curvedRemaining-=curved?.length||0;
      var color=!reference&&stepViewportRgb(group.surfaceColor)?group.surfaceColor:undefined;
      var colorRanges=!authored&&!reference?stepViewportColorRanges(group.colorRanges,group.indexCount/3,colorRemaining):undefined;
      colorRemaining-=colorRanges?.length||0;
      groups.push({...group,faceRanges:planar,curvedFaceRanges:curved,surfaceColor:color,colorRanges});
    }
    if(indices>(authored?600000:168000) || mesh.sizeBytes!==12*mesh.vertexCount+(mesh.indexBytes||2)*indices)return null;
    return {...mesh,groups};
  }
  function stepViewportRgb(value){
    return Array.isArray(value)&&value.length===3&&value.every(channel=>Number.isFinite(channel)&&channel>=0&&channel<=1);
  }
  function stepViewportColorRanges(value,triangles,budget){
    if(!Array.isArray(value)||!value.length||value.length>Math.min(budget,256))return;
    var end=0;
    for(var range of value){
      if(!Array.isArray(range)||range.length!==5||!Number.isSafeInteger(range[0])||!Number.isSafeInteger(range[1])
        ||range[0]<end||range[1]<=range[0]||range[1]>triangles||!stepViewportRgb(range.slice(2)))return;
      end=range[1];
    }
    return value;
  }
  function putStepMeshPage(target,encoded,offset,length){
    if(typeof encoded!=='string' || encoded.length!==4*Math.ceil(length/3))throw new Error('STEP 三维视图数据不完整。');
    var binary=atob(encoded);
    if(binary.length!==length)throw new Error('STEP 三维视图数据不完整。');
    for(var i=0;i<binary.length;i++)target[offset+i]=binary.charCodeAt(i);
  }
  function supportsStepViewportGzip(){return typeof DecompressionStream==='function';}
  function restoreStepViewportIndices(bytes,mesh){
    var wire=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),width=mesh.indexBytes||2,index=0;
    for(var offset=mesh.vertexCount*12;offset<bytes.length;offset+=width){
      if(width===4){
        index=(index+wire.getUint32(offset,true))>>>0;
        wire.setUint32(offset,index,true);
      }else{
        index=(index+wire.getUint16(offset,true))&65535;
        wire.setUint16(offset,index,true);
      }
    }
  }
  async function checkStepMeshDigest(bytes,sha256){
    if(window.crypto?.subtle){
      var hash=await crypto.subtle.digest('SHA-256',bytes);
      if(Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')!==sha256)throw new Error('STEP 三维视图校验失败。');
    }
  }
  async function readStepViewportPage(mesh,uri,offset){
    var result=drawingPreviewResult(await callPanelTool('cedge_edit_step',{uri:uri,
      viewport:{sha256:mesh.sha256,runtimeSha256:mesh.runtimeSha256,offset:offset}},30000));
    var page=result?.structuredContent || result;
    if(result?.isError || page?.kind!=='foundry_step_viewport_chunk' || page.stepSha256!==mesh.stepSha256
      || page.runtimeSha256!==mesh.runtimeSha256 || page.sha256!==mesh.sha256 || page.offset!==offset || page.sizeBytes!==mesh.sizeBytes){
      var problem=new Error('STEP 三维视图数据不可用。');problem.expired=page?.expired===true;throw problem;
    }
    return result?._meta?.['cedge/stepViewportChunk'];
  }
  async function viewportBytes(mesh,active,readEncodedPage){
    var bytes=new Uint8Array(mesh.sizeBytes);
    if(mesh.compressed&&supportsStepViewportGzip()){
      try{
        var packed=mesh.compressed,withDeltas=packed.encoding==='${STEP_VIEWPORT_DELTA_ENCODING}';
        var maxPacked=withDeltas?${STEP_VIEWPORT_COMPRESSED_BYTES}:mesh.pageBytes;
        if((!withDeltas&&packed.encoding!=='gzip+base64')||!Number.isSafeInteger(packed.sizeBytes)||packed.sizeBytes<18||packed.sizeBytes>maxPacked)
          throw new Error('STEP 三维视图压缩数据无效。');
        var compressed=new Uint8Array(packed.sizeBytes);
        putStepMeshPage(compressed,packed.data,0,compressed.length);
        await inflateCadPreview(compressed,bytes);
        if(!active())return null;
        if(withDeltas)restoreStepViewportIndices(bytes,mesh);
        await checkStepMeshDigest(bytes,mesh.sha256);
        return bytes;
      }catch(problem){
        if(!active())return null;
        if(!canCall())throw problem;
      }
    }
    if(mesh.data!==undefined){
      putStepMeshPage(bytes,mesh.data,0,bytes.length);
      await checkStepMeshDigest(bytes,mesh.sha256);
      return bytes;
    }
    async function readPage(offset){
      putStepMeshPage(bytes,await readEncodedPage(offset),offset,Math.min(mesh.pageBytes,bytes.length-offset));
    }
    var start=0;
    if(mesh.firstPage!==undefined){
      try{putStepMeshPage(bytes,mesh.firstPage,0,Math.min(mesh.pageBytes,bytes.length));start=mesh.pageBytes;}
      catch(problem){if(!canCall())throw problem;}
    }
    for(var offset=start;offset<bytes.length;offset+=2*mesh.pageBytes){
      if(!active())return null;
      var pages=[readPage(offset)];
      if(offset+mesh.pageBytes<bytes.length)pages.push(readPage(offset+mesh.pageBytes));
      var outcomes=await Promise.allSettled(pages),failure=outcomes.find(page=>page.status==='rejected');
      if(failure)throw failure.reason;
    }
    if(start){
      try{await checkStepMeshDigest(bytes,mesh.sha256);return bytes;}
      catch(problem){
        if(!active())return null;
        if(!canCall())throw problem;
        await readPage(0);
      }
    }
    await checkStepMeshDigest(bytes,mesh.sha256);
    return bytes;
  }
  function stepDot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
  function stepVertexDot(positions,index,axis){
    return positions[index]*axis[0]+positions[index+1]*axis[1]+positions[index+2]*axis[2];
  }
  function stepSurfacePoint(positions,indices,offset,group,view,relative,x,y,radius){
    var depthOffset=stepDot(relative,view.depth),nearest=-Infinity,hit;
    x-=stepDot(relative,view.right);y-=stepDot(relative,view.up);
    // Recover the display point on the body chosen by the GPU depth test.
    for(var i=offset;i<offset+group.indexCount;i+=3){
      var a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
      var ax=stepVertexDot(positions,a,view.right),ay=stepVertexDot(positions,a,view.up);
      var bx=stepVertexDot(positions,b,view.right)-ax,by=stepVertexDot(positions,b,view.up)-ay;
      var cx=stepVertexDot(positions,c,view.right)-ax,cy=stepVertexDot(positions,c,view.up)-ay;
      var area=bx*cy-by*cx;
      if(area<=0)continue;
      var u=((x-ax)*cy-(y-ay)*cx)/area,v=(bx*(y-ay)-by*(x-ax))/area,w=1-u-v;
      if(Math.min(u,v,w)<-1e-6)continue;
      var depth=w*stepVertexDot(positions,a,view.depth)+u*stepVertexDot(positions,b,view.depth)
        +v*stepVertexDot(positions,c,view.depth)+depthOffset;
      if(depth>nearest && Math.abs(depth)<=4){
        nearest=depth;
        hit={triangle:(i-offset)/3,point:group.centerMetres.map((center,axis)=>center+(w*positions[a+axis]+u*positions[b+axis]+v*positions[c+axis])*radius)};
      }
    }
    return hit;
  }
  function stepWorldPointToViewport(point,group,target,view,width,height,extent,radius){
    var local=point.map((value,index)=>(value-group.centerMetres[index])/radius+group.center[index]-target[index]);
    return [width/2+stepDot(local,view.right)*extent/2,height/2-stepDot(local,view.up)*extent/2];
  }
  function createStepDistanceOverlay(){
    var element=document.createElement('div');element.className='step-face-distance-overlay';element.hidden=true;
    element.setAttribute('data-step-face-distance-overlay','');element.setAttribute('aria-hidden','true');
    element.innerHTML='<span data-step-face-distance-line></span><span data-step-face-distance-endpoint="first"></span>'
      +'<span data-step-face-distance-endpoint="second"></span><span data-step-face-distance-label></span>';
    var [line,first,second,label]=element.children;
    return {element,line,first,second,label};
  }
  function drawStepDistanceOverlay(overlay,measurement,group,target,view,rect,width,height,extent,radius){
    if(!measurement||!stepPushPullVector(group?.centerMetres)||!rect.width||!rect.height){overlay.element.hidden=true;return;}
    function project(point){
      var [x,y]=stepWorldPointToViewport(point,group,target,view,width,height,extent,radius);
      return [x*rect.width/width,y*rect.height/height];
    }
    var [ax,ay]=project(measurement.firstPointMetres),[bx,by]=project(measurement.secondPointMetres);
    if(![ax,ay,bx,by].every(Number.isFinite)){overlay.element.hidden=true;return;}
    var contact=measurement.distanceMetres===0,dx=bx-ax,dy=by-ay;
    function locate(element,x,y){element.style.left=x+'px';element.style.top=y+'px';}
    locate(overlay.first,ax,ay);
    overlay.second.hidden=overlay.line.hidden=contact;
    if(!contact){
      locate(overlay.second,bx,by);locate(overlay.line,ax,ay);
      overlay.line.style.width=Math.hypot(dx,dy)+'px';overlay.line.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';
    }
    var x=(ax+bx)/2,y=(ay+by)/2,margin=Math.min(52,rect.width/2);
    overlay.label.hidden=x<0||x>rect.width||y<0||y>rect.height;
    locate(overlay.label,Math.max(margin,Math.min(rect.width-margin,x)),Math.max(12,Math.min(rect.height-12,y-14)));
    if(overlay.label.textContent!==measurement.label)overlay.label.textContent=measurement.label;
    overlay.element.dataset.stepFaceDistanceState=contact?'contact':'separated';
    overlay.element.hidden=false;
  }
  function drawStepOutline(outline,box,profile,surfaceGuide,group,target,view,width,height,extent,radius){
    var showGuide=!!(surfaceGuide?.points.length||surfaceGuide?.contour?.length);
    outline.hidden=(!box&&!profile&&!showGuide)||!Array.isArray(group?.centerMetres);
    outline.toggleAttribute('data-step-face-split-guide',!outline.hidden&&showGuide&&surfaceGuide.kind==='split');
    outline.toggleAttribute('data-step-cylinder-range-guide',!outline.hidden&&showGuide&&surfaceGuide.kind==='cylinder-range');
    outline.toggleAttribute('data-step-cylinder-split-guide',!outline.hidden&&showGuide&&surfaceGuide.kind==='cylinder-split');
    outline.toggleAttribute('data-step-control-net-guide',!outline.hidden&&showGuide&&surfaceGuide.kind==='control-net');
    if(outline.hidden)return;
    if(outline.width!==width)outline.width=width;
    if(outline.height!==height)outline.height=height;
    var ctx=outline.getContext('2d');if(!ctx)return;
    ctx.clearRect(0,0,width,height);
    function project(point){
      return stepWorldPointToViewport(point,group,target,view,width,height,extent,radius);
    }
    if(box){
      var corners=Array.from({length:8},(_,index)=>project(box.origin.map((min,axis)=>min+(index&(1<<axis)?box.size[axis]:0))));
      ctx.beginPath();
      corners.forEach(function(point,index){
        for(var axis=1;axis<=4;axis*=2){
          if(index&axis)continue;
          ctx.moveTo(...point);ctx.lineTo(...corners[index|axis]);
        }
      });
      ctx.lineWidth=5;ctx.strokeStyle='#42210a';ctx.stroke();
      ctx.lineWidth=2.5;ctx.strokeStyle='#ffad48';ctx.stroke();
    }
    if(profile){
      ctx.beginPath();
      for(var path of profile){
        ctx.moveTo(...project(path[0]));
        for(var point of path.slice(1))ctx.lineTo(...project(point));
        ctx.closePath();
      }
      ctx.lineWidth=5;ctx.strokeStyle='#15394b';ctx.stroke();
      ctx.lineWidth=2.5;ctx.strokeStyle='#68e3ff';ctx.stroke();
    }
    if(showGuide&&surfaceGuide.kind==='control-net'){
      var drag=surfaceGuide.drag;
      function projectControl(control){return project(drag?.key===control.key?drag.position:control.position);}
      ctx.beginPath();
      for(var line of surfaceGuide.contours){
        ctx.moveTo(...projectControl(line[0]));
        for(var control of line.slice(1))ctx.lineTo(...projectControl(control));
      }
      ctx.lineWidth=1.25;ctx.strokeStyle='#a9daff';ctx.stroke();
      for(var control of surfaceGuide.points){
        var chosen=control.key===surfaceGuide.selected,hovered=control.key===surfaceGuide.hovered;
        var point=projectControl(control),changed=control.position!==control.original||drag?.key===control.key;
        if(chosen&&changed){
          ctx.beginPath();ctx.moveTo(...project(control.original));ctx.lineTo(...point);
          ctx.lineWidth=2;ctx.strokeStyle='#ffbd70';ctx.stroke();
        }
        ctx.beginPath();ctx.arc(...point,chosen?7:hovered?6:4.5,0,2*Math.PI);
        ctx.fillStyle=chosen||changed?'#ffa94a':'#c8ecff';ctx.fill();
        ctx.lineWidth=1.5;ctx.strokeStyle=chosen||changed?'#42210a':'#21374d';ctx.stroke();
      }
      return;
    }
    if(showGuide){
      var picks=surfaceGuide.points.map(project).filter(pick=>pick.every(Number.isFinite));
      if(surfaceGuide.infinite&&picks.length===2){
        var [x,y]=picks[0],dx=picks[1][0]-x,dy=picks[1][1]-y,length=Math.hypot(dx,dy);
        if(length>.5){
          dx/=length;dy/=length;
          var nearest=(width/2-x)*dx+(height/2-y)*dy,reach=Math.hypot(width,height);
          x+=nearest*dx;y+=nearest*dy;
          ctx.beginPath();ctx.moveTo(x-reach*dx,y-reach*dy);ctx.lineTo(x+reach*dx,y+reach*dy);
          ctx.setLineDash([9,6]);ctx.lineWidth=5;ctx.strokeStyle='#15394b';ctx.stroke();
          ctx.lineWidth=2.5;ctx.strokeStyle='#68e3ff';ctx.stroke();ctx.setLineDash([]);
        }
      }
      var contours=surfaceGuide.contours||(surfaceGuide.contour?[surfaceGuide.contour]:[]);
      if(contours.length){
        ctx.beginPath();
        for(var contour of contours){
          var path=contour.map(project).filter(position=>position.every(Number.isFinite));
          if(path.length<2)continue;
          ctx.moveTo(...path[0]);
          for(var position of path.slice(1))ctx.lineTo(...position);
          if(surfaceGuide.closed)ctx.closePath();
        }
        ctx.lineWidth=5;ctx.strokeStyle='#15394b';ctx.stroke();
        ctx.lineWidth=2.5;ctx.strokeStyle='#68e3ff';ctx.stroke();
      }
      for(var pick of picks){
        ctx.beginPath();ctx.arc(pick[0],pick[1],4.5,0,2*Math.PI);
        ctx.fillStyle='#68e3ff';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#15394b';ctx.stroke();
      }
    }
  }
  function stepCurvedNormals(positions,indices,groups){
    if(!groups.some(group=>group.curvedFaceRanges?.length))return;
    var normals=new Float32Array(positions.length),owner=new Int32Array(positions.length/3);
    var offset=0,faceToken=0;
    for(var group of groups){
      var ranges=group.curvedFaceRanges || [],rangeIndex=0;
      for(var i=0;i<group.indexCount;i+=3){
        var triangle=i/3;
        while(ranges[rangeIndex]&&triangle>=ranges[rangeIndex][2])rangeIndex++;
        var range=ranges[rangeIndex],token=range&&triangle>=range[1]?faceToken+rangeIndex+1:-1;
        for(var j=0;j<3;j++){
          var vertex=indices[offset+i+j];
          owner[vertex]=!owner[vertex]||owner[vertex]===token?token:-1;
        }
      }
      faceToken+=ranges.length;
      offset+=group.indexCount;
    }
    offset=0;faceToken=0;
    for(var group of groups){
      for(var [,start,end] of group.curvedFaceRanges || []){
        faceToken++;
        var byPosition=new Map(),byVertex=new Map();
        for(var i=offset+start*3;i<offset+end*3;i+=3){
          var a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
          var ux=positions[b]-positions[a],uy=positions[b+1]-positions[a+1],uz=positions[b+2]-positions[a+2];
          var vx=positions[c]-positions[a],vy=positions[c+1]-positions[a+1],vz=positions[c+2]-positions[a+2];
          var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
          var area=Math.hypot(nx,ny,nz);
          if(!area)continue;
          var dot=ux*vx+uy*vy+uz*vz;
          var angles=[Math.atan2(area,dot),Math.atan2(area,ux*ux+uy*uy+uz*uz-dot),Math.atan2(area,vx*vx+vy*vy+vz*vz-dot)];
          for(var j=0;j<3;j++){
            var vertex=indices[i+j],p=vertex*3;
            if(owner[vertex]!==faceToken)continue;
            var sum=byVertex.get(p);
            if(!sum){
              // Join duplicate seam nodes only within this exact STEP face.
              var position=positions[p]+','+positions[p+1]+','+positions[p+2];
              sum=byPosition.get(position);
              if(!sum){sum=[0,0,0];byPosition.set(position,sum);}
              byVertex.set(p,sum);
            }
            var weight=angles[j]/area;
            sum[0]+=nx*weight;sum[1]+=ny*weight;sum[2]+=nz*weight;
          }
        }
        for(var [p,sum] of byVertex){
          var length=Math.hypot(...sum);
          if(length>1e-8){normals[p]=sum[0]/length;normals[p+1]=sum[1]/length;normals[p+2]=sum[2]/length;}
        }
      }
      offset+=group.indexCount;
    }
    return normals;
  }
  function createStepRenderer(canvas,outline){
    var gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:true});
    if(!gl)return null;
    function shader(type,lines){
      var value=gl.createShader(type);
      if(!value)throw new Error('三维渲染资源不足。');
      gl.shaderSource(value,lines.join('\n'));gl.compileShader(value);
      if(!gl.getShaderParameter(value,gl.COMPILE_STATUS)){gl.deleteShader(value);throw new Error('三维着色器编译失败。');}
      return value;
    }
    var program,positionBuffer,normalBuffer,indexBuffer,wireIndices,edgeBuffer,positions,indices,edgeLines=[],panFrame;
    var smoothNormals=false;
    var edgePickBase=1024;
    function destroy(){
      if(positionBuffer)gl.deleteBuffer(positionBuffer);
      if(normalBuffer)gl.deleteBuffer(normalBuffer);
      if(indexBuffer)gl.deleteBuffer(indexBuffer);
      if(wireIndices)gl.deleteBuffer(wireIndices);
      if(edgeBuffer)gl.deleteBuffer(edgeBuffer);
      if(program)gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    try{
      program=gl.createProgram();
      if(!program)throw new Error('三维渲染资源不足。');
      var vert=shader(gl.VERTEX_SHADER,['#version 300 es','layout(location=0) in vec3 position; layout(location=1) in vec3 curvedNormal;',
        'uniform mat3 orientation; uniform vec3 origin; uniform vec2 scale; uniform float depthScale; uniform float edgePass;',
        'out vec3 viewPoint; out vec3 viewNormal;',
        'void main(){ viewPoint=orientation*(position+origin); viewNormal=orientation*curvedNormal;',
        'gl_Position=vec4(viewPoint.xy*scale,-viewPoint.z*depthScale-edgePass*0.00008,1.0); }']);
      gl.attachShader(program,vert);gl.deleteShader(vert);
      var frag=shader(gl.FRAGMENT_SHADER,['#version 300 es','precision highp float;',
        'in vec3 viewPoint; in vec3 viewNormal; uniform vec3 tint; uniform float pick; uniform float edgePass; uniform float opacity; out vec4 color;',
        'void main(){ if(pick!=0.0){float id=max(pick,0.0);color=vec4(mod(id,256.0),floor(id/256.0),0.0,255.0)/255.0;return;}',
        'if(edgePass!=0.0){color=vec4(tint,opacity);return;}',
        'vec3 facet=cross(dFdx(viewPoint),dFdy(viewPoint));',
        'vec3 normal=normalize(dot(viewNormal,viewNormal)>0.000001?viewNormal:facet);',
        'float light=0.66+0.34*max(0.0,dot(normal,normalize(vec3(-0.48,0.55,0.74))));',
        'color=vec4(tint*light,1.0); }']);
      gl.attachShader(program,frag);gl.deleteShader(frag);gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error('三维着色器链接失败。');
      positionBuffer=gl.createBuffer();indexBuffer=gl.createBuffer();
      if(!positionBuffer||!indexBuffer)throw new Error('三维渲染资源不足。');
      gl.useProgram(program);
      var orientation=gl.getUniformLocation(program,'orientation'),origin=gl.getUniformLocation(program,'origin'),scale=gl.getUniformLocation(program,'scale');
      var tint=gl.getUniformLocation(program,'tint'),pick=gl.getUniformLocation(program,'pick');
      var depthScale=gl.getUniformLocation(program,'depthScale');
      var edgePass=gl.getUniformLocation(program,'edgePass'),opacity=gl.getUniformLocation(program,'opacity');
      gl.clearColor(0,0,0,0);gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.disable(gl.DITHER);
    }catch(error){destroy();throw error;}
    function pickEdge(x,y,radius,width,height){
      var left=Math.max(0,x-radius),bottom=Math.max(0,y-radius),right=Math.min(width,x+radius+1),top=Math.min(height,y+radius+1);
      var columns=right-left,rows=top-bottom;
      if(columns<=0||rows<=0)return;
      var pixels=new Uint8Array(4*columns*rows),best=radius*radius+1,edge;
      gl.readPixels(left,bottom,columns,rows,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      for(var row=0;row<rows;row++)for(var column=0;column<columns;column++){
        var index=4*(row*columns+column),id=pixels[index]+256*pixels[index+1]-edgePickBase;
        if(pixels[index+3]!==255||id<0||id>=edgeLines.length)continue;
        var distance=(left+column-x)**2+(bottom+row-y)**2;
        if(distance<best){best=distance;edge=edgeLines[id].id;}
      }
      return edge;
    }
    return {
      destroy:destroy,
      pan:function(camera,dx,dy){
        if(!panFrame)return;
        var {view,cssWidth,cssHeight,width,height,extent}=panFrame;
        var x=2*dx*width/(cssWidth*extent),y=2*dy*height/(cssHeight*extent);
        camera.pan=camera.pan.map((value,i)=>value-view.right[i]*x+view.up[i]*y);
      },
      controlPointAt:function(event,guide){
        if(panFrame?.body?.id!==guide.bodyId)return;
        var {body,target,view,radius,width,height,extent,cssWidth,cssHeight}=panFrame;
        var rect=canvas.getBoundingClientRect();
        if(Math.abs(rect.width-cssWidth)>.1||Math.abs(rect.height-cssHeight)>.1)return;
        var x=event.clientX-rect.left,y=event.clientY-rect.top;
        var best=event.pointerType==='touch'?14**2:9**2,hit;
        for(var control of guide.points){
          var [px,py]=stepWorldPointToViewport(control.position,body,target,view,width,height,extent,radius);
          var distance=(x-px*cssWidth/width)**2+(y-py*cssHeight/height)**2;
          if(distance<best||distance===best&&hit&&control.key===guide.selected){best=distance;hit=control;}
        }
        if(!hit)return;
        return {control:hit,view,metresPerX:2*radius*width/(extent*cssWidth),metresPerY:2*radius*height/(extent*cssHeight)};
      },
      prepareWireframe:function(){
        if(wireIndices)return true;
        var buffer=gl.createBuffer();
        if(!buffer)return false;
        try{
          var lines=new indices.constructor(indices.length*2);
          for(var i=0,j=0;i<indices.length;i+=3,j+=6){
            var a=indices[i],b=indices[i+1],c=indices[i+2];
            lines[j]=a;lines[j+1]=b;lines[j+2]=b;lines[j+3]=c;lines[j+4]=c;lines[j+5]=a;
          }
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,lines,gl.STATIC_DRAW);
          if(gl.getError()!==gl.NO_ERROR)return false;
          wireIndices=buffer;
          return true;
        }catch{return false;}
        finally{
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
          if(wireIndices!==buffer)gl.deleteBuffer(buffer);
        }
      },
      upload:function(bytes,mesh){
        var vertexFloats=mesh.vertexCount*3;
        positions=new Float32Array(bytes.buffer,0,vertexFloats);
        indices=mesh.indexBytes===4?new Uint32Array(bytes.buffer,vertexFloats*4):new Uint16Array(bytes.buffer,vertexFloats*4);
        if(positions.some(value=>!Number.isFinite(value)||Math.abs(value)>1.01) || indices.some(value=>value>=mesh.vertexCount))
          throw new Error('STEP 三维视图的网格无效。');
        gl.bindBuffer(gl.ARRAY_BUFFER,positionBuffer);gl.bufferData(gl.ARRAY_BUFFER,positions,gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
        var normals=stepCurvedNormals(positions,indices,mesh.groups);
        if(normals)normalBuffer=normalBuffer||gl.createBuffer();
        smoothNormals=Boolean(normals&&normalBuffer);
        if(smoothNormals){
          gl.bindBuffer(gl.ARRAY_BUFFER,normalBuffer);gl.bufferData(gl.ARRAY_BUFFER,normals,gl.STATIC_DRAW);
          gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,0,0);
        }else gl.disableVertexAttribArray(1);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
        if(gl.getError()!==gl.NO_ERROR)throw new Error('STEP 三维视图无法加载。');
      },
      uploadEdges:function(entries,body,radius){
        edgeLines=[];
        if(!entries.length||!body||!Number.isFinite(radius)||radius<=0)return;
        var vertices=[];
        for(var item of entries){
          var first=vertices.length/3;
          for(var point of item.points)vertices.push(...point.map((value,i)=>(value-body.centerMetres[i])/radius));
          edgeLines.push({id:item.id,chosen:item.chosen,first:first,count:item.points.length});
        }
        if(!vertices.every(value=>Number.isFinite(value)&&Math.abs(value)<=2)){edgeLines=[];return;}
        edgeBuffer=edgeBuffer||gl.createBuffer();
        if(!edgeBuffer){edgeLines=[];return;}
        gl.bindBuffer(gl.ARRAY_BUFFER,edgeBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.DYNAMIC_DRAW);
      },
      draw:function(mesh,camera,selected,box,preview,point,placing,facePicking,selectedFaces,profile,neutralFace,pushPull,surfaceGuide,referenceFace,
        distanceOverlay,measurement){
        if(gl.isContextLost())return;
        var rect=canvas.getBoundingClientRect(),dpr=Math.min(2,Math.max(1.5,window.devicePixelRatio || 1));
        var width=Math.max(1,Math.round(rect.width*dpr)),height=Math.max(1,Math.round(rect.height*dpr));
        if(canvas.width!==width || canvas.height!==height){canvas.width=width;canvas.height=height;}
        gl.viewport(0,0,width,height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        var c=Math.cos(camera.yaw),s=Math.sin(camera.yaw),p=Math.sin(camera.pitch),q=Math.cos(camera.pitch);
        var view={right:[c,s,0],up:[-s*p,c*p,q],depth:[s*q,-c*q,p]};
        var cameraMatrix=[c,view.up[0],view.depth[0],s,view.up[1],view.depth[1],0,q,p];
        gl.uniformMatrix3fv(orientation,false,cameraMatrix);
        var body=mesh.groups.find(group=>group.id===selected),focus=camera.focus&&body;
        var target=camera.pan.map((value,i)=>value+(focus?focus.center[i]:0));
        var move=preview?.shift,rotation=preview?.matrix;
        var rotatedView=rotation?.flatMap(column=>[stepDot(view.right,column),stepDot(view.up,column),stepDot(view.depth,column)]);
        var extent=.88*Math.min(width,height)*camera.zoom*(focus?Math.min(1e7,1/focus.radius):1);
        var depthFactor=.25;
        if(move&&body&&!focus){
          // Fit a candidate outside the current view using the same transform for drawing and picking.
          var proposedCenter=body.center.map((value,axis)=>value+move[axis]);
          var spanX=Math.abs(stepDot(proposedCenter,view.right))+body.radius;
          var spanY=Math.abs(stepDot(proposedCenter,view.up))+body.radius;
          extent/=Math.max(1,spanX*extent/(width*.94),spanY*extent/(height*.94));
          depthFactor/=Math.max(1,(Math.abs(stepDot(proposedCenter,view.depth))+body.radius)*.25);
        }
        if(!point&&rect.width&&rect.height)panFrame={view,body,target,radius:mesh.radiusMetres,cssWidth:rect.width,cssHeight:rect.height,width,height,extent};
        gl.uniform2f(scale,extent/width,extent/height);
        gl.uniform1f(depthScale,depthFactor);
        var wireframe=!point&&camera.wireframe&&wireIndices;
        var indexMultiplier=wireframe?2:1,triangleStride=3*indexMultiplier,primitive=wireframe?gl.LINES:gl.TRIANGLES;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,wireframe||indexBuffer);
        gl.uniform1f(edgePass,wireframe?1:0);gl.uniform1f(opacity,1);
        var offset=0,bodyOffset,offsets=point&&facePicking?[]:null;
        for(var i=0;i<mesh.groups.length;i++){
          var group=mesh.groups[i];
          if(offsets)offsets[i]=offset;
          if(group.referenceSurface&&!mesh.groups[i-1]?.referenceSurface)gl.disable(gl.CULL_FACE);
          var shifted=group===body&&move;
          var relative=group.center.map((value,axis)=>value-target[axis]+
            (move?((shifted?move[axis]:0)-(focus?move[axis]:0)):0));
          var rotating=group===body&&rotatedView;
          // Apply the candidate rotation to the selected mesh using its draw
          // matrix. Project the translation into the same local frame.
          gl.uniform3fv(origin,rotating?rotation.map(column=>stepDot(relative,column)):relative);
          gl.uniform1f(pick,point?(group.referenceSurface?-1:i+1):0);
          if(group===body)bodyOffset=offset;
          var groupColor=group===body?[.27,.56,.96]:group.referenceSurface?[.96,.63,.30]:group.surfaceColor||[.62,.71,.81];
          if(rotating)gl.uniformMatrix3fv(orientation,false,rotatedView);
          var indexType=indices.BYTES_PER_ELEMENT===4?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT;
          var runs=!point&&group!==body?group.colorRanges:undefined;
          var painted=0;
          if(runs)for(var [first,last,r,g,b] of runs){
            if(first>painted){
              gl.uniform3fv(tint,groupColor);
              gl.drawElements(primitive,(first-painted)*triangleStride,indexType,(offset*indexMultiplier+painted*triangleStride)*indices.BYTES_PER_ELEMENT);
            }
            gl.uniform3f(tint,r,g,b);
            gl.drawElements(primitive,(last-first)*triangleStride,indexType,(offset*indexMultiplier+first*triangleStride)*indices.BYTES_PER_ELEMENT);
            painted=last;
          }
          if(painted*3<group.indexCount){
            gl.uniform3fv(tint,groupColor);
            gl.drawElements(primitive,(group.indexCount-painted*3)*indexMultiplier,indexType,(offset*indexMultiplier+painted*triangleStride)*indices.BYTES_PER_ELEMENT);
          }
          var referenceRange=!point&&referenceFace?.bodyId===group.id?stepViewportFace(group,false,range=>range[0]===referenceFace.faceNumber):undefined;
          if(!point&&(referenceRange||group===body&&(selectedFaces?.length||neutralFace!==undefined))){
            gl.depthFunc(gl.LEQUAL);
            var base=referenceRange||(group===body&&neutralFace!==undefined?stepViewportFace(group,facePicking==='all',range=>range[0]===neutralFace):undefined);
            if(base){
              gl.uniform3f(tint,.20,.78,.48);
              gl.drawElements(primitive,(base[2]-base[1])*triangleStride,indexType,
                (offset*indexMultiplier+base[1]*triangleStride)*indices.BYTES_PER_ELEMENT);
            }
            if(group===body){
              gl.uniform3f(tint,.99,.56,.16);
              for(var faceNumber of selectedFaces){
                var chosen=stepViewportFace(group,facePicking==='all',range=>range[0]===faceNumber);
                if(chosen)gl.drawElements(primitive,(chosen[2]-chosen[1])*triangleStride,indexType,
                  (offset*indexMultiplier+chosen[1]*triangleStride)*indices.BYTES_PER_ELEMENT);
              }
            }
            gl.depthFunc(gl.LESS);
          }
          offset+=group.indexCount;
          if(rotating)gl.uniformMatrix3fv(orientation,false,cameraMatrix);
        }
        if(mesh.groups.at(-1)?.referenceSurface)gl.enable(gl.CULL_FACE);
        if(body&&edgeLines.length&&!preview){
          if(smoothNormals)gl.disableVertexAttribArray(1);
          gl.bindBuffer(gl.ARRAY_BUFFER,edgeBuffer);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
          gl.uniform3fv(origin,body.center.map((value,i)=>value-target[i]));
          gl.uniform1f(edgePass,1);gl.depthMask(false);gl.depthFunc(gl.LEQUAL);
          for(var edgeIndex=0;edgeIndex<edgeLines.length;edgeIndex++){
            var line=edgeLines[edgeIndex];
            gl.uniform1f(pick,point?edgePickBase+edgeIndex:0);
            if(line.chosen)gl.uniform3f(tint,1,.64,.16);else gl.uniform3f(tint,.1,.8,1);
            gl.drawArrays(gl.LINE_STRIP,line.first,line.count);
          }
          gl.uniform1f(edgePass,0);gl.depthMask(true);gl.depthFunc(gl.LESS);
          gl.bindBuffer(gl.ARRAY_BUFFER,positionBuffer);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
          if(smoothNormals)gl.enableVertexAttribArray(1);
        }
        if(point&&rect.width&&rect.height){
          var pixel=new Uint8Array(4),x=Math.floor((point.clientX-rect.left)*width/rect.width),y=height-1-Math.floor((point.clientY-rect.top)*height/rect.height);
          if(body&&edgeLines.length&&!preview){
            var edgeId=pickEdge(x,y,Math.round(dpr*7),width,height);
            if(edgeId)return {id:body.id,edgeId:edgeId};
          }
          if(x>=0&&x<width&&y>=0&&y<height)gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          var hitIndex=pixel[0]+256*pixel[1]-1,hit=pixel[3]===255?mesh.groups[hitIndex]:null;
          if(!hit)return;
          var canPickFace=facePicking&&(hit.faceRanges?.length||facePicking==='all'&&hit.curvedFaceRanges?.length);
          var pickOffset=placing&&hit===body?bodyOffset:canPickFace?offsets[hitIndex]:undefined;
          var surface=pickOffset!==undefined?stepSurfacePoint(positions,indices,pickOffset,hit,view,
            hit.center.map((value,axis)=>value-target[axis]),(2*x+1-width)/extent,(2*y+1-height)/extent,mesh.radiusMetres):undefined;
          var range=canPickFace&&surface?stepViewportFace(hit,facePicking==='all',range=>range[1]<=surface.triangle&&surface.triangle<range[2]):null;
          return {id:hit.id,surface:surface?.point,faceNumber:range?.[0]};
        }
        var proposal;
        if(pushPull&&body?.id===pushPull.bodyId&&!preview&&rect.width&&rect.height){
          var range=stepViewportFace(body,false,item=>item[0]===pushPull.faceNumber);
          var bodyOrigin=body.center.map((value,axis)=>value-target[axis]);
          if(range){
            var normal=pushPull.outwardNormal,displacement=pushPull.distanceMetres/mesh.radiusMetres;
            var center=pushPull.centerMetres.map((value,axis)=>(value-body.centerMetres[axis])/mesh.radiusMetres
              +bodyOrigin[axis]+normal[axis]*displacement);
            var sx=extent*rect.width/(2*width),sy=extent*rect.height/(2*height);
            var right=stepDot(normal,view.right),up=stepDot(normal,view.up),fallback=Math.hypot(right,up)<.12;
            proposal={x:rect.width/2+stepDot(center,view.right)*sx,y:rect.height/2-stepDot(center,view.up)*sy,
              width:rect.width,height:rect.height,axisX:fallback?0:right*sx/mesh.radiusMetres,
              axisY:(fallback?-1:-up)*sy/mesh.radiusMetres,fallback};
          }
          var patches=[];
          for(var face of pushPull.faces||[pushPull]){
            var shift=face.distanceMetres/mesh.radiusMetres;
            if(shift===0||!Number.isFinite(Math.fround(shift)))continue;
            var activePatch=face.faceNumber===pushPull.faceNumber;
            var triangles=activePatch?range:stepViewportFace(body,false,item=>item[0]===face.faceNumber);
            if(triangles)patches.push({triangles,normal:face.outwardNormal,shift,active:activePatch});
          }
          if(patches.length){
            // Translate each known patch. The exact edit later rebuilds the neighboring faces.
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
            gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.enable(gl.BLEND);
            gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.uniform1f(pick,0);gl.uniform1f(edgePass,1);gl.uniform3f(tint,.12,.90,.82);
            var elementType=indices.BYTES_PER_ELEMENT===4?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT;
            for(var patch of patches){
              gl.uniform3fv(origin,bodyOrigin.map((value,axis)=>value+patch.normal[axis]*patch.shift));
              gl.uniform1f(opacity,patch.active ? .58 : .42);
              gl.drawElements(gl.TRIANGLES,(patch.triangles[2]-patch.triangles[1])*3,elementType,
                (bodyOffset+patch.triangles[1]*3)*indices.BYTES_PER_ELEMENT);
            }
            gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);gl.enable(gl.DEPTH_TEST);
            gl.uniform1f(edgePass,0);gl.uniform1f(opacity,1);
          }
        }
        drawStepOutline(outline,box,profile,surfaceGuide,body,target,view,width,height,extent,mesh.radiusMetres);
        if(distanceOverlay)drawStepDistanceOverlay(distanceOverlay,measurement,body,target,view,rect,width,height,extent,mesh.radiusMetres);
        return proposal;
      }
    };
  }
  function disposeStepViewport(){
    state.stepViewport?.dispose();state.stepViewport=null;
  }
  var stepViewAngles={isometric:[Math.PI/4,Math.asin(1/Math.sqrt(3))],front:[0,0],back:[Math.PI,0],
    right:[Math.PI/2,0],left:[-Math.PI/2,0],top:[0,Math.PI/2],bottom:[0,-Math.PI/2]};
  var stepViewKeys={Numpad1:['front','back'],Numpad3:['right','left'],Numpad7:['top','bottom']};
  function mountStepViewport(image,raw,data,bodies,showImage,onSelect,onPlace,authored){
    var mesh=checkedViewport(raw,data,bodies,authored);
    if(!mesh || (!canCall()&&mesh.data===undefined&&!(mesh.compressed&&supportsStepViewportGzip())
        &&!(mesh.firstPage!==undefined&&mesh.sizeBytes<=mesh.pageBytes)))return null;
    var canvas=document.createElement('canvas'),outline=document.createElement('canvas'),engine;
    try{engine=createStepRenderer(canvas,outline);}catch{return null;}
    if(!engine)return null;
    var stage=document.createElement('div');stage.className='step-viewport';
    var toolbar=document.createElement('div');toolbar.className='step-view-tools';toolbar.hidden=true;
    toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','模型视图');
    toolbar.innerHTML='<button type="button" class="file-preview-button" data-step-fit>查看整体</button>'
      +'<details class="step-zoom-menu"><summary class="file-preview-button">缩放</summary><div class="step-zoom-options">'
      +'<button type="button" class="file-preview-button" data-step-plus>放大模型</button>'
      +'<button type="button" class="file-preview-button" data-step-minus>缩小模型</button></div></details>';
    var zoomMenu=toolbar.querySelector('details'),fitButton=toolbar.querySelector('[data-step-fit]');
    var viewMenu=document.createElement('details');viewMenu.className='step-axis-menu';
    viewMenu.innerHTML='<summary class="file-preview-button">视角</summary><div class="step-zoom-options">'
      +'<button type="button" class="file-preview-button" data-step-view="isometric">等轴测</button>'
      +'<button type="button" class="file-preview-button" data-step-view="front">前视</button>'
      +'<button type="button" class="file-preview-button" data-step-view="back">后视</button>'
      +'<button type="button" class="file-preview-button" data-step-view="right">右视</button>'
      +'<button type="button" class="file-preview-button" data-step-view="left">左视</button>'
      +'<button type="button" class="file-preview-button" data-step-view="top">顶视</button>'
      +'<button type="button" class="file-preview-button" data-step-view="bottom">底视</button>'
      +'<button type="button" class="file-preview-button" data-step-view-face disabled title="Shift+小键盘 7；加 Ctrl 从背面看">正视选中面</button></div>';
    var faceViewButton=viewMenu.querySelector('[data-step-view-face]');
    toolbar.append(viewMenu);
    var shading=document.createElement('div');shading.className='step-shading-controls';
    shading.setAttribute('role','group');shading.setAttribute('aria-label','视口着色');
    shading.innerHTML='<button type="button" class="file-preview-button" data-step-shading="wireframe" title="线框（Shift+Z）">线框</button>'
      +'<button type="button" class="file-preview-button" data-step-shading="solid">实体</button>';
    toolbar.append(shading);
    var shadingPie=document.createElement('div');shadingPie.className='step-shading-pie';shadingPie.hidden=true;
    shadingPie.setAttribute('role','group');shadingPie.setAttribute('aria-label','视口着色快捷菜单');
    shadingPie.append(...Array.from(shading.children,button=>button.cloneNode(true)));
    var startPushPull=document.createElement('button');startPushPull.type='button';startPushPull.className='file-preview-button';
    startPushPull.textContent='推拉平面';startPushPull.hidden=true;startPushPull.setAttribute('data-step-start-face-push-pull','');
    var startMultiPushPull=document.createElement('button');startMultiPushPull.type='button';startMultiPushPull.className='file-preview-button';
    startMultiPushPull.textContent='多面推拉';startMultiPushPull.hidden=true;startMultiPushPull.setAttribute('data-step-start-multi-push-pull','');
    toolbar.prepend(startPushPull,startMultiPushPull);
    var context=document.createElement('div');context.className='step-view-context';context.hidden=true;
    var gestureHint=document.createElement('span');gestureHint.className='step-gesture-hint';
    var orbitHint=matchMedia('(pointer:coarse)').matches?'拖动旋转':'中键旋转 · Shift+中键平移';
    gestureHint.textContent=orbitHint+(bodies.length?' · 点选'+(authored?'组件':'实体'):'');
    var defaultGestureHint=gestureHint.textContent;
    var focusButton=document.createElement('button');focusButton.type='button';
    focusButton.className='file-preview-button';focusButton.textContent='聚焦所选';focusButton.hidden=true;
    var groupMode=document.createElement('select');groupMode.className='file-preview-button';groupMode.hidden=true;
    groupMode.setAttribute('data-step-push-pull-group-mode','');groupMode.setAttribute('aria-label','多面推拉范围');
    groupMode.append(new Option('一起推拉','together'),new Option('逐面微调','individual'));
    context.append(gestureHint,focusButton,groupMode);
    var status=document.createElement('div');status.className='step-viewport-status';status.setAttribute('role','status');status.hidden=true;
    var moveStatus=document.createElement('div');moveStatus.className='step-viewport-status';moveStatus.setAttribute('role','status');moveStatus.hidden=true;
    canvas.className='step-model-canvas';canvas.hidden=true;canvas.tabIndex=0;
    canvas.setAttribute('aria-label','可旋转的 STEP 模型');canvas.setAttribute('role','img');
    canvas.setAttribute('aria-keyshortcuts','Z Shift+Z Home');
    var frame=document.createElement('div');frame.className='step-model-frame';
    outline.className='step-cut-outline';outline.hidden=true;outline.setAttribute('aria-hidden','true');
    var pushPullHandle=document.createElement('button');pushPullHandle.type='button';pushPullHandle.className='step-push-pull-handle';
    pushPullHandle.hidden=true;pushPullHandle.setAttribute('data-step-face-push-pull','');
    pushPullHandle.setAttribute('aria-label','拖动推拉平面');pushPullHandle.setAttribute('aria-describedby','step-face-push-pull-reading');
    pushPullHandle.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space Escape');
    pushPullHandle.title='方向键微调，Enter 应用，Esc 取消';
    var pushPullArrow=document.createElement('span');pushPullArrow.textContent='↑';pushPullArrow.setAttribute('aria-hidden','true');
    pushPullHandle.append(pushPullArrow);
    var pushPullReading=document.createElement('span');pushPullReading.className='step-push-pull-reading';pushPullReading.hidden=true;
    pushPullReading.id='step-face-push-pull-reading';pushPullReading.setAttribute('data-step-face-push-pull-distance','');
    var distanceOverlay=!authored&&data.stepFaceDistanceMeasurements===true?createStepDistanceOverlay():null;
    frame.append(canvas,outline);
    if(distanceOverlay)frame.append(distanceOverlay.element);
    frame.append(toolbar,context,pushPullReading,pushPullHandle,shadingPie);
    var placement=document.createElement('div');placement.className='step-cut-controls';placement.hidden=true;
    var placeButton=document.createElement('button');placeButton.type='button';placeButton.className='file-preview-button';
    placeButton.textContent='点选切除位置';placeButton.setAttribute('aria-pressed','false');
    var hint=document.createElement('span');hint.setAttribute('role','status');hint.id='step-cut-hint';
    placeButton.setAttribute('aria-describedby',hint.id);placement.append(placeButton,hint);
    image.before(stage);stage.append(image,frame,placement,moveStatus,status);
    var camera=state.stepCamera || {yaw:stepViewAngles.isometric[0],pitch:stepViewAngles.isometric[1],zoom:1,focus:false,pan:[0,0,0]};
    state.stepCamera=camera;
    var closed=false,ready=false,loading=false,verifiedBytes,raf=0,pointer=null,selected='',observer,sourceUri=data.uri;
    var validScale=Number.isFinite(mesh.radiusMetres)&&mesh.radiusMetres>0;
    var positionable=Boolean(onPlace && validScale && mesh.groups.every(group=>
      Array.isArray(group.centerMetres)&&group.centerMetres.length===3&&group.centerMetres.every(Number.isFinite)));
    var cutEnabled=false,placing=false,box=null,preview=null,profile=null,surfaceGuide=null,measurement=null,controlHover;
    function active(){return !closed&&!disposed&&stage.isConnected&&(authored?authored.active():state.importedStep===data);}
    var facePicking=false,selectedFaces=[],neutralFace,referenceFace,edgeOverlay=[],faceView;
    var pushPullTarget=null,pushPullAction=null,pushPullGroupAction=null,pushPullProjection,pushPullDrag,pushPullKeyboard;
    var canStartPushPull=!authored&&validScale&&mesh.groups.some(group=>group.faceRanges?.length);
    var pushPullMillimetres=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3,signDisplay:'exceptZero'});
    function closeShadingPie(){shadingPie.hidden=true;}
    function setShading(wireframe){
      if(wireframe&&!engine.prepareWireframe())return false;
      camera.wireframe=wireframe;
      canvas.dataset.stepShading=wireframe?'wireframe':'solid';
      for(var controls of [shading,shadingPie])for(var button of controls.children){
        button.setAttribute('aria-pressed',String(button.dataset.stepShading===canvas.dataset.stepShading));
      }
      schedule();return true;
    }
    for(var controls of [shading,shadingPie])controls.addEventListener('click',function(event){
      var button=event.target.closest('button[data-step-shading]');
      if(!ready||!button||pushPullDrag||pointer?.mode==='control-net')return;
      if(!setShading(button.dataset.stepShading==='wireframe')){
        status.textContent='无法加载线框视图。';status.hidden=false;notifySize();
      }else if(!status.hidden){status.hidden=true;notifySize();}
      closeShadingPie();canvas.focus({preventScroll:true});
    });
    shadingPie.addEventListener('keydown',function(event){
      if(event.key==='Escape'){
        event.preventDefault();closeShadingPie();canvas.focus({preventScroll:true});
      }else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
        event.preventDefault();shadingPie.children[event.key==='ArrowLeft'?0:1].focus({preventScroll:true});
      }
    });
    shadingPie.addEventListener('focusout',function(event){if(!shadingPie.contains(event.relatedTarget))closeShadingPie();});
    function uploadEdges(){
      if(ready)engine.uploadEdges(edgeOverlay,mesh.groups.find(group=>group.id===selected),mesh.radiusMetres);
    }
    function setSurfaceGuide(kind,guide){
      var previous=surfaceGuide;
      if(validScale&&guide?.bodyId===selected)surfaceGuide={...guide,kind};
      else if(surfaceGuide?.kind===kind)surfaceGuide=null;
      else return;
      if(previous?.kind==='control-net'&&(surfaceGuide?.kind!=='control-net'||surfaceGuide.token!==previous.token
        ||surfaceGuide.axis!==previous.axis||surfaceGuide.disabled)){
        setControlHover(undefined);
        if(pointer?.mode==='control-net')finishControlPointer(false);
      }
      canvas.toggleAttribute('data-step-split-picking',!!surfaceGuide?.picking&&surfaceGuide.kind==='split');
      canvas.toggleAttribute('data-step-cylinder-range-picking',!!surfaceGuide?.picking&&surfaceGuide.kind==='cylinder-range');
      canvas.toggleAttribute('data-step-cylinder-split-picking',!!surfaceGuide?.picking&&surfaceGuide.kind==='cylinder-split');
      canvas.toggleAttribute('data-step-normal-picking',!!surfaceGuide?.picking&&surfaceGuide.kind==='normal-pull');
      schedule();
    }
    function schedule(){
      if(!active()||!ready||raf)return;
      raf=requestAnimationFrame(function(){
        raf=0;if(!active()||!ready)return;
        var target=pushPullTarget&&pushPullTarget.bodyId===selected&&!placing
          ?stepPushPullProposal(pushPullTarget,pushPullDrag?.value??pushPullKeyboard):null;
        var guide=surfaceGuide;
        if(guide?.kind==='control-net'){
          var drag=pointer?.mode==='control-net'?pointer:undefined;
          var point=drag?.value?{key:drag.control.key,position:drag.control.original.map((value,i)=>value+drag.value[i])}:undefined;
          guide={...guide,hovered:controlHover,drag:point};
          if(point)drag.guide.onPreview(point.key,drag.value);
        }
        var projection=engine.draw(mesh,camera,selected,box,preview,undefined,false,facePicking,selectedFaces,profile,neutralFace,target,guide,
          referenceFace,distanceOverlay,measurement);
        showPushPull(projection,target);
      });
    }
    function pushPullBusy(target){return target?.busy===true||pushPullAction?.busy===true||pushPullGroupAction?.busy===true;}
    function showPushPullAction(){
      startPushPull.hidden=!(ready&&canStartPushPull&&pushPullAction);
      startMultiPushPull.hidden=!(ready&&canStartPushPull&&pushPullGroupAction);
      startPushPull.disabled=startMultiPushPull.disabled=pushPullBusy(pushPullTarget);
      startPushPull.setAttribute('aria-pressed',String(pushPullAction?.active===true));
      startMultiPushPull.setAttribute('aria-pressed',String(pushPullGroupAction?.active===true));
      var group=pushPullTarget?.bodyId===selected?pushPullTarget.group:null;
      groupMode.hidden=!(ready&&pushPullGroupAction?.active&&group?.members.length>=2);
      groupMode.disabled=!!pushPullDrag||pushPullBusy(pushPullTarget);
      if(!groupMode.hidden)groupMode.value=group.mode;
      var choosingSingle=canStartPushPull&&pushPullAction?.active&&!pushPullTarget;
      var choosingGroup=canStartPushPull&&pushPullGroupAction?.active&&(!group||group.members.length<2);
      gestureHint.hidden=!!selected&&!choosingSingle&&!choosingGroup;
      gestureHint.textContent=choosingGroup?'点选至少两个平面 · '+orbitHint:choosingSingle?'点选要推拉的平面 · '+orbitHint:defaultGestureHint;
    }
    function showPushPull(projection,target){
      pushPullProjection=projection;
      pushPullReading.hidden=!projection;
      if(!projection){pushPullHandle.hidden=true;return;}
      var {x,y,width,height,axisX,axisY,fallback}=projection,length=Math.hypot(axisX,axisY);
      var visible=[x,y,length].every(Number.isFinite)&&length>0&&(!!pushPullDrag||x>=0&&x<=width&&y>=0&&y<=height);
      pushPullHandle.hidden=!visible;
      pushPullHandle.disabled=pushPullBusy(target);
      var together=target.group?.mode==='together';
      pushPullReading.textContent=(together?'一起增量 ':'预计位移 ')+pushPullMillimetres.format((together?target.increment:target.distanceMetres)*1000)+' mm';
      if(!visible)return;
      var inset=22;
      x=Math.max(inset,Math.min(width-inset,x));y=Math.max(inset,Math.min(height-inset,y));
      pushPullHandle.style.left=x+'px';pushPullHandle.style.top=y+'px';
      pushPullArrow.style.transform='rotate('+Math.atan2(axisX,-axisY)+'rad)';
      pushPullHandle.setAttribute('data-step-face-push-pull-direction',axisX/length+','+axisY/length);
      pushPullHandle.toggleAttribute('data-step-face-push-pull-fallback',fallback);
      pushPullHandle.toggleAttribute('data-step-face-push-pull-dragging',!!pushPullDrag?.moved);
    }
    function cancelPushPull(){
      var pointerId=pushPullDrag?.pointerId;
      pushPullDrag=pushPullKeyboard=undefined;
      groupMode.disabled=pushPullBusy(pushPullTarget);
      if(pointerId!==undefined&&pushPullHandle.hasPointerCapture(pointerId))pushPullHandle.releasePointerCapture(pointerId);
    }
    function canPushPull(){
      return ready&&active()&&pushPullTarget?.bodyId===selected&&!pushPullBusy(pushPullTarget)&&!pushPullHandle.hidden;
    }
    function commitPushPull(value){
      var target=pushPullTarget,proposal=value!==undefined&&canPushPull()&&value!==stepPushPullStart(target)
        ?stepPushPullProposal(target,value):null;
      cancelPushPull();schedule();
      if(!proposal)return;
      if(!target.group){target.onCommit(proposal.distanceMetres);return;}
      var faces=target.group.mode==='together'?proposal.faces:[proposal];
      target.onCommit(proposal.distanceMetres,faces.map(({faceNumber,distanceMetres})=>({faceNumber,distanceMetres})));
    }
    function startPushPullMode(button,action){
      if(!active()||button.disabled||button.hidden||pushPullDrag)return;
      action?.onStart();canvas.focus({preventScroll:true});
    }
    startPushPull.addEventListener('click',()=>startPushPullMode(startPushPull,pushPullAction));
    startMultiPushPull.addEventListener('click',()=>startPushPullMode(startMultiPushPull,pushPullGroupAction));
    groupMode.addEventListener('change',function(){
      if(!active()||groupMode.hidden||groupMode.disabled||pushPullDrag)return;
      var mode=groupMode.value;
      if(!['together','individual'].includes(mode)||mode===pushPullTarget?.group?.mode)return;
      cancelPushPull();pushPullGroupAction?.onModeChange(mode);schedule();
    });
    pushPullHandle.addEventListener('pointerdown',function(event){
      if(event.button!==0||pointer||pushPullDrag||!canPushPull()||!pushPullProjection)return;
      try{pushPullHandle.setPointerCapture(event.pointerId);}catch{return;}
      event.preventDefault();pushPullHandle.focus({preventScroll:true});
      var {axisX,axisY}=pushPullProjection,pixelsPerMetre=Math.hypot(axisX,axisY);
      var start=pushPullKeyboard??stepPushPullStart(pushPullTarget);
      pushPullDrag={pointerId:event.pointerId,x:event.clientX,y:event.clientY,start,value:start,
        directionX:axisX/pixelsPerMetre,directionY:axisY/pixelsPerMetre,pixelsPerMetre,moved:false};
      groupMode.disabled=true;
    });
    pushPullHandle.addEventListener('pointermove',function(event){
      var drag=pushPullDrag;if(drag?.pointerId!==event.pointerId)return;
      var pixels=(event.clientX-drag.x)*drag.directionX+(event.clientY-drag.y)*drag.directionY;
      if(!drag.moved&&Math.abs(pixels)<2)return;
      drag.moved=true;drag.value=stepPushPullRound(pushPullTarget,drag.start+pixels/drag.pixelsPerMetre);schedule();
    });
    pushPullHandle.addEventListener('pointerup',function(event){
      var drag=pushPullDrag;if(drag?.pointerId!==event.pointerId)return;
      event.preventDefault();
      // Keep the last displayed drag value. A release may arrive beyond its last move event.
      commitPushPull(drag.moved?drag.value:undefined);
    });
    function stopPushPullPointer(event){
      if(pushPullDrag?.pointerId!==event.pointerId)return;
      cancelPushPull();schedule();
    }
    pushPullHandle.addEventListener('pointercancel',stopPushPullPointer);
    pushPullHandle.addEventListener('lostpointercapture',stopPushPullPointer);
    pushPullHandle.addEventListener('wheel',function(event){if(pushPullDrag)event.preventDefault();},{passive:false});
    pushPullHandle.addEventListener('click',event=>event.preventDefault());
    pushPullHandle.addEventListener('keydown',function(event){
      if(event.key==='Escape'&&(pushPullDrag||pushPullKeyboard!==undefined)){
        event.preventDefault();event.stopPropagation();cancelPushPull();schedule();return;
      }
      if(pushPullDrag||!canPushPull())return;
      var direction=event.key==='ArrowUp'||event.key==='ArrowRight'?1:event.key==='ArrowDown'||event.key==='ArrowLeft'?-1:0;
      if(direction){
        event.preventDefault();var step=event.altKey ? .000001 : event.shiftKey ? .001 : .0001;
        pushPullKeyboard=stepPushPullRound(pushPullTarget,(pushPullKeyboard??stepPushPullStart(pushPullTarget))+direction*step);schedule();
      }else if(event.key==='Enter'||event.key===' '){event.preventDefault();commitPushPull(pushPullKeyboard);}
    });
    pushPullHandle.addEventListener('blur',function(){if(!pushPullDrag&&pushPullKeyboard!==undefined){cancelPushPull();schedule();}});
    function showPlacement(){
      placement.hidden=!(ready&&cutEnabled&&selected);
      placeButton.setAttribute('aria-pressed',String(placing));
      canvas.toggleAttribute('data-step-placing',placing);
      hint.textContent=placing?'请点击所选实体的表面':box?'橙色框为待切除范围':'';
      var moving=Boolean(ready&&preview&&selected);
      if(moveStatus.hidden===moving){moveStatus.hidden=!moving;notifySize();}
    }
    placeButton.addEventListener('click',function(){
      if(pushPullDrag||pointer?.mode==='control-net')return;
      placing=!placing;showPlacement();notifySize();
      if(placing)canvas.focus({preventScroll:true});
    });
    function zoom(factor){if(pushPullDrag||pointer?.mode==='control-net')return;camera.zoom=Math.min(12,Math.max(.28,camera.zoom*factor));schedule();}
    function markView(view){
      camera.view=view;canvas.dataset.stepView=view;
      for(var button of viewMenu.querySelectorAll('[data-step-view]')){
        button.setAttribute('aria-pressed',String(button.dataset.stepView===view));
      }
    }
    function setView(view){
      if(pushPullDrag||pointer?.mode==='control-net')return;
      [camera.yaw,camera.pitch]=stepViewAngles[view];markView(view);schedule();
    }
    function syncFaceView(){
      faceViewButton.disabled=!faceView||faceView.bodyId!==selected;
    }
    function viewSelectedFace(opposite){
      if(!ready||pointer||pushPullDrag||faceViewButton.disabled)return false;
      var sign=opposite?-1:1,[x,y,z]=faceView.outwardNormal.map(value=>value*sign);
      var horizontal=Math.hypot(x,y);
      if(horizontal>Number.EPSILON)camera.yaw=Math.atan2(x,-y);
      camera.pitch=Math.atan2(z,horizontal);
      markView(opposite?'face-back':'face');
      zoomMenu.open=viewMenu.open=false;
      schedule();return true;
    }
    function rotate(dx,dy){
      if(pushPullDrag||pointer?.mode==='control-net')return;
      camera.yaw=(camera.yaw+dx)%(Math.PI*2);
      camera.pitch=Math.min(Math.PI/2,Math.max(-Math.PI/2,camera.pitch+dy));
      if(camera.view!=='user')markView('user');
      schedule();
    }
    function setControlHover(key){
      if(controlHover===key)return;
      controlHover=key;canvas.toggleAttribute('data-step-control-hover',key!==undefined);schedule();
    }
    function startControlPointer(event){
      var guide=surfaceGuide;
      if(placing||guide?.kind!=='control-net'||guide.disabled)return false;
      var hit=engine.controlPointAt(event,guide);
      if(!hit)return false;
      event.preventDefault();guide.onSelect(hit.control.key);
      var axis=guide.axis,projection;
      if(axis>=0){
        if(Math.hypot(hit.view.right[axis],hit.view.up[axis])<.1){guide.onAxisUnavailable();return true;}
        projection=[hit.view.right[axis]/hit.metresPerX,-hit.view.up[axis]/hit.metresPerY];
      }
      try{canvas.setPointerCapture(event.pointerId);}catch{return true;}
      pointer={...hit,guide,axis,projection,id:event.pointerId,mode:'control-net',x:event.clientX,y:event.clientY};
      return true;
    }
    function moveControlPointer(event){
      var drag=pointer,dx=event.clientX-drag.x,dy=event.clientY-drag.y;
      if(!drag.value&&Math.hypot(dx,dy)<=3)return;
      var change;
      if(drag.projection){
        var [u,v]=drag.projection;
        change=[0,0,0];change[drag.axis]=(dx*u+dy*v)/(u*u+v*v);
      }else change=drag.view.right.map((right,axis)=>dx*drag.metresPerX*right-dy*drag.metresPerY*drag.view.up[axis]);
      var value=drag.control.delta.map((start,axis)=>{
        var increment=change[axis]*stepPushPullUnits;
        return start+Math.sign(increment)*Math.round(Math.abs(increment))/stepPushPullUnits;
      });
      if(!stepPushPullVector(value)||Math.hypot(...value)>100000)return;
      drag.value=value;
      canvas.setAttribute('data-step-control-dragging','');schedule();
    }
    function finishControlPointer(commit){
      var drag=pointer;
      if(drag?.mode!=='control-net')return;
      pointer=null;canvas.removeAttribute('data-step-control-dragging');setControlHover(undefined);
      if(canvas.hasPointerCapture(drag.id))canvas.releasePointerCapture(drag.id);
      if(drag.value)drag.guide.onEnd(drag.control.key,commit?drag.value:undefined);
      schedule();
    }
    canvas.addEventListener('pointerdown',function(event){
      if(!ready||pointer||pushPullDrag||(event.button!==0&&event.button!==1))return;
      var middle=event.button===1;
      if(middle)event.preventDefault();
      canvas.focus({preventScroll:true});
      if(!middle&&startControlPointer(event))return;
      setControlHover(undefined);
      var mode=middle?(event.shiftKey?'pan':event.ctrlKey?'zoom':'orbit'):event.pointerType==='mouse'?'select':'orbit';
      pointer={id:event.pointerId,button:event.button,x:event.clientX,y:event.clientY,drag:false,mode,
        camera:{yaw:camera.yaw,pitch:camera.pitch,pan:camera.pan,zoom:camera.zoom,view:camera.view}};
      canvas.toggleAttribute('data-step-navigating',mode!=='select');
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove',function(event){
      if(!pointer&&event.pointerType==='mouse'&&surfaceGuide?.kind==='control-net'&&!surfaceGuide.disabled){
        setControlHover(engine.controlPointAt(event,surfaceGuide)?.control.key);return;
      }
      if(pointer?.id!==event.pointerId)return;
      if(pointer.mode==='control-net'){moveControlPointer(event);return;}
      var dx=event.clientX-pointer.x,dy=event.clientY-pointer.y;
      if(!pointer.drag&&Math.hypot(dx,dy)<=4)return;
      pointer.drag=true;pointer.x=event.clientX;pointer.y=event.clientY;
      if(pointer.mode==='pan'){engine.pan(camera,dx,dy);schedule();}
      else if(pointer.mode==='zoom')zoom(Math.exp(-dy*.012));
      else if(pointer.mode==='orbit')rotate(-dx*.012,dy*.012);
    });
    canvas.addEventListener('pointerup',function(event){
      if(pointer?.id!==event.pointerId)return;
      if(pointer.mode==='control-net'){event.preventDefault();finishControlPointer(true);return;}
      if(pointer.button===0&&!pointer.drag){
        var hit=engine.draw(mesh,camera,selected,box,preview,event,placing,facePicking);
        if(placing){
          if(hit?.surface&&onPlace(hit.surface)){placing=false;showPlacement();}
          else hint.textContent='请点选蓝色实体上可见的表面';
          notifySize();
        }else if(hit||surfaceGuide?.picking)onSelect(hit?.id,hit?.faceNumber,hit?.edgeId,{shiftKey:event.shiftKey,surface:hit?.surface});
        schedule();
      }
      finishPointer();
    });
    function finishPointer(){pointer=null;canvas.removeAttribute('data-step-navigating');}
    function cancelPointer(event){
      if(pointer?.id!==event.pointerId)return;
      if(pointer.mode==='control-net')finishControlPointer(false);else finishPointer();
    }
    canvas.addEventListener('pointercancel',cancelPointer);
    canvas.addEventListener('lostpointercapture',cancelPointer);
    canvas.addEventListener('pointerleave',()=>{if(!pointer)setControlHover(undefined);});
    canvas.addEventListener('auxclick',function(event){if(event.button===1)event.preventDefault();});
    canvas.addEventListener('wheel',function(event){
      if(!ready||document.activeElement!==canvas||!event.deltaY)return;
      event.preventDefault();zoom(event.deltaY<0?1.14:1/1.14);
    },{passive:false});
    canvas.addEventListener('keydown',function(event){
      var axis=stepViewKeys[event.code];
      if(event.key==='Escape'&&pointer?.mode==='control-net')finishControlPointer(false);
      else if(pointer?.mode==='control-net')return;
      else if(event.key==='Escape'&&pointer?.button===1){
        var {id,camera:original}=pointer;finishPointer();
        if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
        Object.assign(camera,original);markView(camera.view);schedule();
      }
      else if(ready&&!pushPullDrag&&!pointer&&axis&&!event.metaKey&&!event.altKey){
        if(event.shiftKey){if(event.code!=='Numpad7'||!viewSelectedFace(event.ctrlKey))return;}
        else setView(axis[event.ctrlKey?1:0]);
      }
      else if(ready&&!pushPullDrag&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&event.key.toLowerCase()==='z'){
        if(!event.repeat){
          if(event.shiftKey)shading.children[camera.wireframe?1:0].click();
          else{zoomMenu.open=viewMenu.open=false;shadingPie.hidden=false;shadingPie.children[camera.wireframe?0:1].focus({preventScroll:true});}
        }
      }
      else if(event.key==='Escape'&&surfaceGuide?.picking)surfaceGuide.onCancel();
      else if(event.key==='Escape'&&placing){placing=false;showPlacement();placeButton.focus();notifySize();}
      else if(event.key==='ArrowLeft')rotate(.14,0);
      else if(event.key==='ArrowRight')rotate(-.14,0);
      else if(event.key==='ArrowUp')rotate(0,.14);
      else if(event.key==='ArrowDown')rotate(0,-.14);
      else if(event.key==='+')zoom(1.25);
      else if(event.key==='-')zoom(.8);
      else if(event.key==='Home')fit();
      else if(event.code==='NumpadDecimal'&&selected&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey)focusSelection();
      else return;
      event.preventDefault();
    });
    toolbar.querySelector('[data-step-minus]').addEventListener('click',function(){zoom(.8);});
    toolbar.querySelector('[data-step-plus]').addEventListener('click',function(){zoom(1.25);});
    function fit(){if(pushPullDrag||pointer?.mode==='control-net')return;zoomMenu.open=viewMenu.open=false;camera.focus=false;camera.zoom=1;camera.pan=[0,0,0];schedule();}
    fitButton.addEventListener('click',fit);
    function focusSelection(){
      if(!selected||pushPullDrag||pointer?.mode==='control-net')return;
      zoomMenu.open=viewMenu.open=false;camera.focus=true;camera.zoom=1;camera.pan=[0,0,0];schedule();
    }
    focusButton.addEventListener('click',focusSelection);
    viewMenu.addEventListener('click',function(event){
      if(event.target===faceViewButton){
        if(viewSelectedFace(false))canvas.focus({preventScroll:true});
        return;
      }
      var button=event.target.closest('[data-step-view]');
      if(!ready||!button||pushPullDrag)return;
      setView(button.dataset.stepView);viewMenu.open=false;canvas.focus({preventScroll:true});
    });
    frame.addEventListener('pointerdown',function(event){
      if(!zoomMenu.contains(event.target))zoomMenu.open=false;
      if(!viewMenu.contains(event.target))viewMenu.open=false;
      if(!shadingPie.contains(event.target))closeShadingPie();
    });
    for(var menu of [zoomMenu,viewMenu])menu.addEventListener('keydown',function(event){
      var current=event.currentTarget;
      if(event.key!=='Escape'||!current.open)return;
      event.preventDefault();current.open=false;current.querySelector('summary').focus();
    });
    function fallBack(){
      ready=false;placing=false;finishControlPointer(false);setControlHover(undefined);cancelPushPull();showPushPull();showPushPullAction();
      if(distanceOverlay)distanceOverlay.element.hidden=true;
      if(surfaceGuide?.picking)surfaceGuide.onCancel(false);
      showImage(true);toolbar.hidden=true;context.hidden=true;zoomMenu.open=viewMenu.open=false;closeShadingPie();canvas.hidden=true;outline.hidden=true;showPlacement();
      if(active())notifySize();
    }
    canvas.addEventListener('webglcontextlost',function(event){event.preventDefault();if(active())fallBack();});
    canvas.addEventListener('webglcontextrestored',function(){
      if(!active())return;
      try{var restored=createStepRenderer(canvas,outline);if(restored){engine=restored;load();}}catch{fallBack();}
    });
    async function load(){
      if(loading||!active())return;
      loading=true;
      if(!verifiedBytes&&mesh.data===undefined){status.hidden=false;status.textContent='正在加载可旋转视图…';notifySize();}
      try{
        verifiedBytes=verifiedBytes || await viewportBytes(mesh,active,authored?.readPage || (offset=>readStepViewportPage(mesh,sourceUri,offset)));
        if(!verifiedBytes||!active())return;
        engine.upload(verifiedBytes,mesh);
        status.hidden=true;canvas.hidden=false;toolbar.hidden=false;context.hidden=false;showImage(false);ready=true;
        markView(camera.view??'isometric');
        if(!setShading(camera.wireframe===true))setShading(false);
        uploadEdges();
        if(!observer&&typeof ResizeObserver==='function'){
          var size=canvas.getBoundingClientRect();
          observer=new ResizeObserver(function(entries){
            var next=entries[0]?.contentRect;
            if(next&&(Math.abs(next.width-size.width)>.1||Math.abs(next.height-size.height)>.1)){
              if(pushPullDrag)cancelPushPull();
              finishControlPointer(false);setControlHover(undefined);
            }
            if(next)size=next;
            schedule();
          });observer.observe(canvas);
        }
        showPlacement();showPushPullAction();schedule();notifySize();
      }catch(problem){
        if(!active())return;
        fallBack();status.hidden=false;status.textContent='可旋转视图暂不可用。';
        if(canCall()&&(!authored||!problem?.expired)){
          var retry=document.createElement('button');retry.type='button';retry.className='file-preview-button';
          retry.textContent=problem?.expired?'重新打开模型':'重试旋转视图';
          retry.addEventListener('click',function(){if(problem?.expired)openImportedStep(retry,{uri:data.uri},false);else void load();});status.append(' ',retry);
        }
        notifySize();
      }finally{loading=false;}
    }
    void load();
    return {select:function(id){
      var changed=id!==selected;
      if(changed){
        finishControlPointer(false);setControlHover(undefined);
        placing=false;box=null;preview=null;profile=null;surfaceGuide=null;selectedFaces=[];neutralFace=referenceFace=undefined;edgeOverlay=[];
        measurement=null;if(distanceOverlay)distanceOverlay.element.hidden=true;
        canvas.removeAttribute('data-step-split-picking');
        canvas.removeAttribute('data-step-cylinder-range-picking');
        canvas.removeAttribute('data-step-normal-picking');
        canvas.removeAttribute('data-step-cylinder-split-picking');
        cancelPushPull();showPushPull();if(pushPullTarget?.bodyId!==id)pushPullTarget=null;
      }
      selected=id;focusButton.hidden=!id;syncFaceView();showPushPullAction();showPlacement();schedule();
      if(changed)uploadEdges();
    },setFacePicking:function(mode,faceNumbers,neutralFaceNumber,targetFace){
      facePicking=mode&&mesh.groups.some(group=>group.faceRanges?.length||mode==='all'&&group.curvedFaceRanges?.length)?mode:false;
      selectedFaces=facePicking?faceNumbers:[];neutralFace=facePicking?neutralFaceNumber:undefined;
      referenceFace=facePicking?targetFace:undefined;schedule();
    },setFaceView:function(target){
      faceView=target&&stepPushPullVector(target.outwardNormal)&&Math.abs(Math.hypot(...target.outwardNormal)-1)<=1e-8?target:null;
      syncFaceView();
    },setFacePushPullAction:function(action,groupAction){
      pushPullAction=canStartPushPull&&typeof action?.onStart==='function'?action:null;
      pushPullGroupAction=canStartPushPull&&typeof groupAction?.onStart==='function'&&typeof groupAction?.onModeChange==='function'?groupAction:null;
      if(pushPullBusy(pushPullTarget)||(pushPullTarget?.group&&!pushPullGroupAction?.active))cancelPushPull();
      pushPullHandle.disabled=pushPullBusy(pushPullTarget);
      showPushPullAction();schedule();
    },setFacePushPull:function(target){
      var body=target&&mesh.groups.find(group=>group.id===target.bodyId),next=null;
      if(canStartPushPull&&body&&!body.referenceSurface&&stepPushPullVector(body.centerMetres)
        &&validStepPushPullPlane(target)&&typeof target.onCommit==='function'){
        if(target.group===undefined){
          if(stepViewportFace(body,false,range=>range[0]===target.faceNumber))next=target;
        }else{
          var group=stepPushPullGroup(target);
          if(group)next={...target,group};
        }
      }
      var previous=pushPullTarget;
      var anchorChanged=next&&previous?next.bodyId!==previous.bodyId||next.faceNumber!==previous.faceNumber:next!==previous;
      var changed=anchorChanged||next&&(!sameStepPushPullPlane(next,previous)||!sameStepPushPullGroup(next.group,previous.group));
      if(changed||next?.busy)cancelPushPull();
      if(anchorChanged)showPushPull();
      pushPullTarget=next;pushPullHandle.disabled=pushPullBusy(next);
      showPushPullAction();schedule();
    },setEdgeOverlay:function(entries){
      edgeOverlay=validScale?entries:[];uploadEdges();schedule();
    },setFaceDistance:function(value){
      if(!distanceOverlay)return;
      var next=validScale&&value?.bodyId===selected?value:null;
      if(measurement===next)return;
      measurement=next;if(!measurement)distanceOverlay.element.hidden=true;
      schedule();
    },setProfileOutline:function(contours){
      profile=validScale?contours:null;schedule();
    },canPickFace:function(id,faceNumber,includeCurved=false){
      var group=mesh.groups.find(item=>item.id===id);
      return !!(validScale&&group&&stepPushPullVector(group.centerMetres)&&stepViewportFace(group,includeCurved,range=>range[0]===faceNumber));
    },setFaceSplitGuide:function(guide){
      setSurfaceGuide('split',guide);
    },setCylinderRangeGuide:function(guide){
      setSurfaceGuide('cylinder-range',guide);
    },setCylinderSplitGuide:function(guide){
      setSurfaceGuide('cylinder-split',guide);
    },setControlNetGuide:function(guide){
      setSurfaceGuide('control-net',guide);
    },setNormalPullGuide:function(guide){
      setSurfaceGuide('normal-pull',guide);
    },focus:function(){
      if(!ready)return false;
      canvas.scrollIntoView({block:'nearest'});
      canvas.focus({preventScroll:true});return true;
    },setCut:function(enabled,volume){
      cutEnabled=positionable&&enabled;
      if(!cutEnabled)placing=false;
      box=cutEnabled?volume:null;showPlacement();schedule();
    },previewMove:function(translation){
      var shift=selected&&validScale&&translation?translation.map(value=>value/mesh.radiusMetres):null;
      preview=shift&&Number.isFinite(Math.fround(Math.hypot(...shift)))?{shift}:null;
      moveStatus.textContent=authored?'位置预览 · 应用后生成修订':'位置预览 · 正在校验 STEP';
      showPlacement();schedule();
    },previewRotate:function(axis,angle,pivot,checking){
      preview=null;
      var body=positionable&&pivot&&mesh.groups.find(group=>group.id===selected);
      if(body){
        var u=(axis+1)%3,v=(axis+2)%3,radians=angle*Math.PI/180;
        var c=Math.cos(radians),s=Math.sin(radians);
        var matrix=[[1,0,0],[0,1,0],[0,0,1]];
        matrix[u][u]=matrix[v][v]=c;
        matrix[u][v]=s;matrix[v][u]=-s;
        var offset=body.centerMetres.map((value,i)=>(value-pivot[i])/mesh.radiusMetres);
        var shift=[0,0,0];
        shift[u]=(c-1)*offset[u]-s*offset[v];
        shift[v]=s*offset[u]+(c-1)*offset[v];
        if(Number.isFinite(Math.fround(Math.hypot(...shift))))preview={matrix,shift};
      }
      moveStatus.textContent=checking?'旋转预览 · 正在校验 STEP':'旋转预览';
      showPlacement();schedule();
    },dispose:function(){
      closed=true;ready=false;finishControlPointer(false);setControlHover(undefined);cancelPushPull();showPushPull();showPushPullAction();
      if(distanceOverlay)distanceOverlay.element.hidden=true;
      if(raf)cancelAnimationFrame(raf);observer?.disconnect();engine.destroy();
    }};
  }
  function cadModelRunResult(result){
    var response=drawingPreviewResult(result);
    return (response?.structuredContent || response)?.result;
  }
  function cadModelAsset(result){return cadModelRunResult(result)?.data;}
  function isCadModelAssetResult(result){
    var output=cadModelRunResult(result);
    return ['cad_modeling_image','cad_modeling_viewport','cad_modeling_viewport_chunk','cad_modeling_inspection'].includes(output?.data?.kind)
      || ['platform.cad.modeling.result.read.v1','platform.cad.modeling.source.result.read.v1',
        'platform.cad.modeling.result.inspect.v1','platform.cad.modeling.source.result.inspect.v1'].includes(output?.operation?.apiName);
  }
  function modelViewportRequest(data,meta,image,imageArgs){
    var descriptor=data?.componentViewport, local=descriptor?.arguments;
    if(!image || !local || local.modelId!==data.modelId || local.format!=='viewport'
      || descriptor.operation!==image.operation || local.expectedArtifactSha256!==image.arguments.expectedArtifactSha256)return null;
    var bound=meta?.arguments?.input || meta?.arguments;
    var args=meta?.operation===descriptor.operation && bound?.modelId===local.modelId && bound.format===local.format
      && bound.expectedArtifactSha256===local.expectedArtifactSha256 ? meta.arguments
      : imageArgs?.input ? {...imageArgs,input:local} : local;
    var focus=typeof descriptor.focusComponentId==='string' && /^[A-Za-z0-9_-]{1,64}$/u.test(descriptor.focusComponentId)?descriptor.focusComponentId:'';
    return {operation:descriptor.operation,arguments:args,modelId:data.modelId,requestDigest:data.requestDigest,meshSha256:local.expectedArtifactSha256,
      focusComponentId:focus,sourceEditable:descriptor.sourceEditable===true && descriptor.operation==='platform.cad.modeling.source.result.read.v1',
      assembly:data.parameters?.composition==='assembly' && descriptor.operation==='platform.cad.modeling.result.read.v1'};
  }
  function callModelViewport(view,append){
    var args=view.arguments;
    return callPanelTool(view.operation,args.input?{...args,input:{...args.input,...append}}:{...args,...append},workspaceReadTimeout);
  }
  function isPinnedModelAsset(data,view){
    return data?.modelId===view.modelId && data.requestDigest===view.requestDigest && data.meshSha256===view.meshSha256;
  }
  function selectedModelComponent(){
    var operation=state.cadRevision?.reference?.revise?.operation;
    return (operation==='platform.cad.modeling.result.revise.v1'
      || operation==='platform.cad.modeling.source.result.revise.v1' && state.cadModelViewport?.sourceEditable)
      && state.modelComponentIds?.includes(state.modelComponentId) ? state.modelComponentId:null;
  }
  function updateModelRevisionTarget(){
    var target=node('cad-model-revision-target'), id=selectedModelComponent();
    if(target){target.textContent=id?'已选组件 '+id:'';target.hidden=!id;}
  }
  function replaceCadPreviewOption(){
    var label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');
    label.className='cad-replace-preview';input.type='checkbox';input.dataset.replaceCadPreview='';input.checked=state.replaceCurrentModel===true;
    text.textContent='连续编辑，替换当前预览';label.append(input,text);
    input.onchange=function(){
      state.replaceCurrentModel=input.checked;
      node('content').querySelectorAll('[data-replace-cad-preview]').forEach(control=>control.checked=input.checked);
    };
    return label;
  }
  function cadModelRevisionProblem(reply,operation){
    var output=cadModelRunResult(reply),expected=operation||output?.operation?.apiName;
    if(!reply?.isError||!['platform.cad.modeling.result.revise.v1','platform.cad.modeling.source.result.revise.v1'].includes(expected))return '';
    var code=output?.error?.code || (reply.structuredContent || reply)?.failure?.code;
    if(code==='cad_modeling_capacity'){
      return state.replaceCurrentModel?'预览空间暂不足，请稍后重试。':
        '预览空间已满。要留档可先保存到项目，再勾选「连续编辑，替换当前预览」继续。';
    }
    if(code==='cad_modeling_revision_pending')return '当前预览的上一项操作仍在处理，请稍后重试。';
    return '';
  }
  function sourceModelParts(view,data){
    if(!view.sourceEditable||!Array.isArray(data.sourceComponents)||data.sourceComponents.length!==data.componentIds.length)return [];
    return data.sourceComponents.every((part,index)=>part?.componentId===data.componentIds[index]
      && typeof part.handle==='string' && part.handle.length>0 && part.handle.length<=256
      && Number.isFinite(part.height) && part.height>=0.001 && part.height<=100000
      && Number.isFinite(part.baseOffset) && Math.abs(part.baseOffset)<=100000
      && (part.thickness===undefined || Number.isFinite(part.thickness) && part.thickness>=0.001 && part.thickness<=100000))
      ?data.sourceComponents:[];
  }
  function pendingModelRevisionResult(result){
    var pending=state.modelRevisionRequest,output=cadModelRunResult(result),parent=output?.data?.parent;
    if(!pending)return false;
    return Boolean(parent?.modelId===pending.view.modelId&&parent.requestDigest===pending.view.requestDigest
      || output?.operation?.apiName===pending.operation&&(result?.isError||cadModelRevisionProblem(result)));
  }
  function modelRevisionTarget(view,kind){
    var entry=state.cadRevision?.reference?.[kind],args=entry?.arguments;
    return args?.modelId===view.modelId && args.expectedRequestDigest===view.requestDigest?entry:null;
  }
  async function submitModelComponent(view,operation,inputs,componentId,{select,action,submit,panel,fields}){
    if(state.cadModelViewport!==view||state.modelRevisionRequest||state.saveRequest)return;
    var args=view.arguments.input?{scope:view.arguments.scope,input:inputs}:inputs;
    var pending={view,operation:operation.operation,generation:state.generation};state.modelRevisionRequest=pending;
    var controls=[select,action,submit,...fields,...node('content').querySelectorAll('[data-replace-cad-preview]')];
    controls.forEach(control=>control.disabled=true);submit.textContent='正在生成预览…';panel.setAttribute('aria-busy','true');clearError();
    function active(){return !disposed&&pending.generation===state.generation&&state.cadModelViewport===view;}
    try{
      var reply=drawingPreviewResult(await callPanelTool(operation.operation,args,90000)),child=cadModelAsset(reply);
      if(!active())return;
      if(reply?.isError||child?.kind!=='cad_modeling_preview_receipt'||child.parent?.modelId!==view.modelId
        ||child.parent.requestDigest!==view.requestDigest||child.componentViewport?.focusComponentId!==componentId)
        throw new Error(cadModelRevisionProblem(reply,operation.operation)
          ||reply?.content?.find(item=>item.type==='text')?.text||'暂未收到所选组件的修订预览，请重试。');
      pending.generation=++state.generation;
      acceptCadFile(reply);
    }catch(problem){
      if(active())error(problem.message||'组件修改暂未完成，请重试。');
    }finally{
      if(state.modelRevisionRequest===pending)state.modelRevisionRequest=null;
      if(panel.isConnected){controls.forEach(control=>control.disabled=false);submit.textContent='生成修改预览';panel.removeAttribute('aria-busy');}
      if(!disposed)notifySize();
    }
  }
  function sourceDimensionEditor(view,parts,select){
    var action=document.createElement('button'),panel=document.createElement('div'),selected=null;
    action.type='button';action.className='file-preview-button';action.textContent='修改尺寸';action.hidden=true;
    action.setAttribute('aria-expanded','false');action.setAttribute('aria-controls','source-model-dimensions');
    panel.id='source-model-dimensions';panel.className='file-preview-handoff';panel.hidden=true;
    function close(){panel.hidden=true;action.setAttribute('aria-expanded','false');}
    function change(id){
      var part=parts.find(item=>item.componentId===id);
      if(part!==selected)close();
      selected=part;action.hidden=!part;
    }
    action.onclick=function(){
      if(!selected||state.modelRevisionRequest||state.cadModelViewport!==view)return;
      if(!panel.hidden){close();notifySize();return;}
      var part=selected,fields={},row=document.createElement('div'),caption=document.createElement('div'),submit=document.createElement('button');
      caption.textContent='图元 '+part.handle+' · '+part.componentId;
      row.className='source-model-fields';
      for(var [key,label] of [['height','高度（米）'],['thickness','厚度（米）'],['baseOffset','相对原图标高（米）']]){
        if(part[key]===undefined)continue;
        var wrapper=document.createElement('label'),input=document.createElement('input');
        wrapper.textContent=label;input.type='number';input.step='any';input.required=true;
        input.min=key==='baseOffset'?'-100000':'0.001';input.max='100000';input.value=String(part[key]);
        fields[key]=input;wrapper.append(input);row.append(wrapper);
      }
      var retention=replaceCadPreviewOption();
      submit.type='button';submit.className='file-preview-button';submit.textContent='生成修改预览';
      submit.onclick=function(){
        var operation=modelRevisionTarget(view,'revise');
        if(selected!==part||operation?.operation!=='platform.cad.modeling.source.result.revise.v1')return;
        var changes={};
        for(var name of Object.keys(fields)){
          var field=fields[name];if(!field.reportValidity())return;
          if(field.valueAsNumber!==part[name])changes[name]=field.valueAsNumber;
        }
        if(!Object.keys(changes).length){error('请调整至少一个尺寸。');return;}
        var inputs={...operation.arguments,componentId:part.componentId,changes,replaceOriginal:state.replaceCurrentModel===true};
        void submitModelComponent(view,operation,inputs,part.componentId,{select,action,submit,panel,fields:Object.values(fields)});
      };
      panel.replaceChildren(caption,row,retention,submit);panel.hidden=false;action.setAttribute('aria-expanded','true');
      fields.height.focus();notifySize();
    };
    return {action,panel,change};
  }
  function assemblyPartEditor(view,select){
    var action=document.createElement('button'),panel=document.createElement('div'),selected='',pending=null;
    action.type='button';action.className='file-preview-button';action.textContent='修改零件';action.hidden=true;
    action.setAttribute('aria-controls','assembly-part-editor');action.setAttribute('aria-expanded','false');
    panel.id='assembly-part-editor';panel.className='file-preview-handoff';panel.hidden=true;
    function close(){
      pending=null;panel.hidden=true;panel.removeAttribute('aria-busy');action.setAttribute('aria-expanded','false');
      if(state.cadModelViewport===view)state.stepViewport?.previewMove(null);
    }
    function change(id){
      if(id!==selected)close();
      selected=id;action.hidden=!id;
    }
    function render(part,recipeControls){
      var feature=part.assemblyFeature,owner=feature?.target||part.componentId;
      var data=part.parameters,transform=data.transform||{location:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
      var heading=document.createElement('div');heading.textContent=(feature?'特征工具 ':'零件 ')+part.componentId;
      var dimensions=document.createElement('div');dimensions.className='source-model-fields';
      function field(label,value,min,max,section){
        var wrapper=document.createElement('label'),input=document.createElement('input');
        wrapper.textContent=label;input.type='number';input.step='any';input.required=true;
        input.min=String(min);input.max=String(max);input.value=String(value);wrapper.append(input);section.append(wrapper);
        return input;
      }
      var fields={},originalNumbers={},labels={size:'边长',radius:'半径',radius2:'端部半径',minorRadius:'截面半径',height:'高度',width:'宽度',depth:'深度',thickness:'厚度'};
      for(var name of Object.keys(labels)){
        if(part.editableFields.includes(name)&&Number.isFinite(data[name])){
          originalNumbers[name]=data[name];
          fields[name]=field(labels[name]+'（米）',originalNumbers[name],name==='radius2'?0:.001,100000,dimensions);
        }
      }
      if(data.kind==='profile_revolution'&&part.editableFields.includes('angleDegrees')){
        originalNumbers.angleDegrees=data.angleDegrees??360;
        fields.angleDegrees=field('成型角度（°）',originalNumbers.angleDegrees,${CAD_REVOLUTION_MIN_DEGREES},360,dimensions);
      }
      function vector(label,values,min,max,parent){
        var group=document.createElement('fieldset'),legend=document.createElement('legend'),row=document.createElement('div');
        group.className='step-vector';row.className='source-model-fields';legend.textContent=label;
        group.append(legend,row);parent.append(group);
        return ['X','Y','Z'].map((axis,index)=>field(axis,values[index],min,max,row));
      }
      var position=document.createElement('div'),advanced=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent='旋转与缩放';advanced.append(summary);
      var toMillimetres=value=>Number((value*1000).toFixed(9));
      var locationScale=feature?1000:1,shownLocation=feature?transform.location.map(toMillimetres):transform.location;
      var location=vector(feature?'工具位置（毫米）':'位置（米）',shownLocation,-100000*locationScale,100000*locationScale,position);
      var rotation=vector('旋转（度）',transform.rotation,-100000,100000,advanced);
      var scale=vector('缩放倍数',transform.scale,.000001,10000,advanced);
      var submit=document.createElement('button');submit.type='button';submit.className='file-preview-button';submit.textContent='生成修改预览';
      var sweepEnd=data.kind==='profile_sweep'&&part.editableFields.includes('path')&&!data.path?.closed;
      var loftEnd=data.kind==='profile_loft'&&part.editableFields.includes('sections');
      var endpoint=sweepEnd?data.path?.points?.at(-1):loftEnd?data.sections?.at(-1)?.origin:null;
      var endMm=Array.isArray(endpoint)&&endpoint.length===3&&endpoint.every(Number.isFinite)?endpoint.map(toMillimetres):null;
      var terminalFields=endMm?vector(loftEnd?'末截面位置（毫米）':'路径终点（毫米）',endMm,-100000000,100000000,position):[];
      var transition=null,originalTransition=data.transition||'smooth';
      if(data.kind==='profile_loft'&&part.editableFields.includes('transition')){
        var transitionLabel=document.createElement('label');
        transitionLabel.textContent='截面过渡';
        transition=document.createElement('select');
        transition.append(new Option('平滑','smooth'),new Option('直纹','ruled'));
        if(originalTransition==='radial-faceted')transition.append(new Option('径向折面','radial-faceted'));
        transition.value=originalTransition;
        transitionLabel.append(transition);dimensions.append(transitionLabel);
      }
      var controls=[...Object.values(fields),...location,...rotation,...scale,...terminalFields,...(transition?[transition]:[])];
      var numbers=inputs=>inputs.map(input=>input.valueAsNumber);
      if(!feature)position.oninput=function(){
        var shift=location.every(input=>input.validity.valid)?numbers(location).map((value,axis)=>value-transform.location[axis]):null;
        state.stepViewport?.previewMove(shift?.some(value=>value!==0)?shift:null);
      };
      submit.onclick=function(){
        var operation=modelRevisionTarget(view,'revise');
        if(pending||selected!==owner||operation?.operation!=='platform.cad.modeling.result.revise.v1'
          ||!controls.every(input=>input.reportValidity()))return;
        var changes={};
        for(var name of Object.keys(fields))if(fields[name].valueAsNumber!==originalNumbers[name])changes[name]=fields[name].valueAsNumber;
        var proposed={location:numbers(location).map((value,axis)=>value===shownLocation[axis]?transform.location[axis]:value/locationScale),
          rotation:numbers(rotation),scale:numbers(scale)};
        if(Object.keys(proposed).some(key=>proposed[key].some((value,axis)=>value!==transform[key][axis])))changes.transform=proposed;
        if(terminalFields.some((input,index)=>input.valueAsNumber!==endMm[index])){
          var nextEnd=numbers(terminalFields).map((value,index)=>value===endMm[index]?endpoint[index]:value/1000);
          if(sweepEnd)changes.path={...data.path,points:[...data.path.points.slice(0,-1),nextEnd]};
          else changes.sections=[...data.sections.slice(0,-1),{...data.sections.at(-1),origin:nextEnd}];
        }
        if(transition&&transition.value!==originalTransition)changes.transition=transition.value;
        if(!Object.keys(changes).length){error('请先调整一项零件参数。');return;}
        var input={...operation.arguments,replaceOriginal:state.replaceCurrentModel===true,
          commands:[{op:'update',componentId:part.componentId,changes}]};
        var recipeFields=recipeControls?.querySelectorAll('select,button')||[];
        void submitModelComponent(view,operation,input,owner,{select,action,submit,panel,fields:[...controls,...recipeFields]});
      };
      panel.replaceChildren(...(recipeControls?[recipeControls]:[]),heading,dimensions,position,advanced,replaceCadPreviewOption(),submit);
      (recipeControls?.querySelector('select')||Object.values(fields)[0]||location[0]).focus();notifySize();
    }
    function editRecipe(id,first,load){
      var parts=new Map(first.components.map(row=>[row.componentId,row])),nextOffset=first.page.nextOffset;
      var part=parts.get(id);
      if(parts.size===1&&nextOffset===null){render(part);return;}
      var controls=document.createElement('div'),row=document.createElement('div'),label=document.createElement('label');
      var selector=document.createElement('select'),more=document.createElement('button');
      controls.className='cad-assembly-recipe';row.className='source-model-fields';
      label.textContent='编辑对象';label.append(selector);row.append(label);
      more.type='button';more.className='file-preview-button';more.textContent='加载更多特征';
      var operations={join:'合并',cut:'切削',imprint:'曲面分界'};
      function appendOptions(rows){
        for(var item of rows){
          var feature=item.assemblyFeature;
          selector.append(new Option(feature?'第 '+(feature.index+1)+' 步 · '+operations[feature.op]+' · '+item.componentId:'零件整体',item.componentId));
        }
      }
      appendOptions(first.components);
      controls.append(row,more);more.hidden=nextOffset===null;
      selector.onchange=function(){
        state.stepViewport?.previewMove(null);
        render(parts.get(selector.value),controls);
      };
      more.onclick=async function(){
        if(pending||nextOffset===null)return;
        more.disabled=true;
        try{
          var page=await load(nextOffset);
          if(!page)return;
          if(page.page.totalComponents!==first.page.totalComponents||page.components.some(item=>parts.has(item.componentId)))
            throw new Error('装配零件参数暂不可用，请重试。');
          for(var item of page.components)parts.set(item.componentId,item);
          appendOptions(page.components);
          nextOffset=page.page.nextOffset;more.hidden=nextOffset===null;
        }catch(problem){error(problem.message||'装配零件参数暂不可用，请重试。');}
        finally{more.disabled=false;}
      };
      render(part,controls);
    }
    action.onclick=async function(){
      if(!selected||state.modelRevisionRequest||state.cadModelViewport!==view)return;
      if(!panel.hidden){close();notifySize();return;}
      var operation=modelRevisionTarget(view,'inspect');
      if(operation?.operation!=='platform.cad.modeling.result.inspect.v1')return;
      var id=selected;
      panel.textContent='正在读取零件参数…';panel.hidden=false;action.setAttribute('aria-expanded','true');
      function current(){return !disposed&&!panel.hidden&&panel.isConnected&&selected===id&&state.cadModelViewport===view;}
      async function load(offset){
        var request={};pending=request;
        var input={...operation.arguments,partId:id,offset,limit:12},args=view.arguments.input?{scope:view.arguments.scope,input}:input;
        panel.setAttribute('aria-busy','true');clearError();notifySize();
        try{
          var reply=drawingPreviewResult(await callPanelTool(operation.operation,args,workspaceReadTimeout)),data=cadModelAsset(reply);
          if(pending!==request||!current())return null;
          var rows=data?.components,page=data?.page,end=offset+(rows?.length||0);
          if(reply?.isError||data?.kind!=='cad_modeling_inspection'||data.modelId!==view.modelId||data.requestDigest!==view.requestDigest
            ||data.origin!=='manual'||data.partId!==id||page?.offset!==offset||!Array.isArray(rows)||!rows.length||rows.length>input.limit
            ||page.returnedComponents!==rows.length||!Number.isSafeInteger(page.totalComponents)||page.totalComponents<end
            ||page.nextOffset!==(page.totalComponents>end?end:null)||new Set(rows.map(row=>row?.componentId)).size!==rows.length
            ||rows.some((row,index)=>!row||typeof row.componentId!=='string'||row.parameters?.id!==row.componentId
              ||!Array.isArray(row.editableFields)||!row.editableFields.includes('transform')
              ||(offset+index===0?(row.componentId!==id||row.assemblyFeature):(row.componentId===id||row.assemblyFeature?.target!==id
                ||!['join','cut','imprint'].includes(row.assemblyFeature.op)||!Number.isSafeInteger(row.assemblyFeature.index)||row.assemblyFeature.index<0))))
            throw new Error('装配零件参数暂不可用，请重试。');
          return data;
        }catch(problem){
          if(pending===request&&current())throw problem;
          return null;
        }finally{
          if(pending===request){panel.removeAttribute('aria-busy');pending=null;}
          if(!disposed)notifySize();
        }
      }
      try{
        var data=await load(0);
        if(data&&current())editRecipe(id,data,load);
      }catch(problem){
        if(current()){close();error(problem.message||'装配零件参数暂不可用，请重试。');}
      }
    };
    return {action,panel,change};
  }
  function modelComponentPicker(ids,view,parts){
    var picker=document.createElement('div');picker.className='cad-model-component-picker';
    var label=document.createElement('label');label.htmlFor='cad-model-component';
    label.textContent=state.cadRevision?.reference?.revise?.operation==='platform.cad.modeling.source.result.revise.v1'&&!view.sourceEditable?'查看组件':'修改部位';
    var select=document.createElement('select');select.id=label.htmlFor;
    var all=document.createElement('option');all.value='';all.textContent='整个模型';select.append(all);
    for(var id of ids){
      var option=document.createElement('option');option.value=id;option.textContent=id;select.append(option);
    }
    picker.append(label,select);
    var editor=canCall()?(view.assembly?assemblyPartEditor(view,select):parts.length?sourceDimensionEditor(view,parts,select):null):null;
    if(editor)picker.append(editor.action);
    function choose(value){
      if(state.cadModelViewport!==view||state.modelRevisionRequest?.view===view)return;
      state.modelComponentId=ids.includes(value)?value:'';
      select.value=state.modelComponentId;
      editor?.change(state.modelComponentId);
      state.stepViewport?.select(state.modelComponentId);
      updateModelRevisionTarget();
      if(editor)notifySize();
    }
    select.addEventListener('change',()=>choose(select.value));
    select.value=state.modelComponentId;
    editor?.change(state.modelComponentId);
    return {element:picker,choose,editor};
  }
  async function renderModelViewport(view,active,readImage){
    var transport=supportsStepViewportGzip()?{viewportEncoding:'${STEP_VIEWPORT_DELTA_ENCODING}'}:{};
    var reply=drawingPreviewResult(await callModelViewport(view,transport)),data=cadModelAsset(reply);
    if(!active())return true;
    var maxParts=view.assembly?${CAD_ASSEMBLY_COMPONENT_LIMIT}:${CAD_FUSED_COMPONENT_LIMIT};
    if(reply?.isError || !isPinnedModelAsset(data,view) || data.kind!=='cad_modeling_viewport'
      || !Array.isArray(data.componentIds) || !data.componentIds.length || data.componentIds.length>maxParts
      || data.componentIds.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/u.test(id))
      || new Set(data.componentIds).size!==data.componentIds.length)return false;

    var panel=document.createElement('section');panel.id='cad-model-viewport-panel';
    panel.setAttribute('aria-label','模型预览');
    state.modelComponentIds=data.componentIds;
    if(!data.componentIds.includes(state.modelComponentId))state.modelComponentId='';
    var picker=modelComponentPicker(data.componentIds,view,sourceModelParts(view,data));
    var image=document.createElement('img');image.id='cad-preview-image';image.alt='三维模型预览';image.hidden=true;
    var retry=document.createElement('button');retry.type='button';retry.className='file-preview-button';retry.hidden=true;
    retry.textContent='重试静态图';retry.addEventListener('click',()=>fallback(true));
    panel.append(image,picker.element,retry);
    if(picker.editor)panel.append(picker.editor.panel);
    node('content').insertBefore(panel,node('cad-revision-form'));
    updateModelRevisionTarget();
    var showingImage=false,loadingImage=null;
    async function fallback(show){
      showingImage=show;image.hidden=!show||!image.hasAttribute('src');
      retry.hidden=true;
      if(!show||!active()||image.hasAttribute('src'))return;
      loadingImage=loadingImage||readImage().then(function(picture){
        if(!active())return;
        if(picture){image.src='data:image/png;base64,'+picture.data;image.hidden=!showingImage;}
        else{retry.hidden=!showingImage;error('模型图暂未打开。可按组件名称选择部位。');}
        notifySize();
      }).finally(()=>{loadingImage=null;});
      await loadingImage;
    }
    var payload=reply?._meta?.['cedge/cadModelViewportPage'];
    var transfer=data.compressed?{compressed:{...data.compressed,data:payload}}:{firstPage:payload};
    var mesh=data.mesh&&{...data.mesh,pageBytes:data.pageBytes,...transfer};
    var controller=mountStepViewport(image,mesh,data,data.componentIds.map(id=>({id})),fallback,
      picker.choose,null,{active,readPage:async function(offset){
        var result=drawingPreviewResult(await callModelViewport(view,{offset,viewportSha256:mesh.sha256})),page=cadModelAsset(result);
        if(result?.isError || !isPinnedModelAsset(page,view) || page.kind!=='cad_modeling_viewport_chunk'
          || page.offset!==offset || page.viewportSha256!==mesh.sha256 || page.sizeBytes!==mesh.sizeBytes){
          var problem=new Error('组件预览数据暂不可用。');
          var status=(result?.structuredContent || result)?.failure?.status;
          problem.expired=status===404||status===409||status===410;throw problem;
        }
        return result?._meta?.['cedge/cadModelViewportPage'];
      }});
    state.stepViewport=controller;
    if(controller)controller.select(state.modelComponentId);
    else await fallback(true);
    return true;
  }
`;
