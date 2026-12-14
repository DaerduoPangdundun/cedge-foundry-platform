import {CAD_IMPORTED_STEP_MAX_REFERENCE_SURFACES} from "../../cad/modeling/cad_modeling_contract.js";
import {CAD_STEP_MULTI_FACE_OFFSET_LIMIT} from "#shared/cad-profile";
import {STEP_VIEWPORT_COMPRESSED_BYTES,STEP_VIEWPORT_DELTA_ENCODING,STEP_VIEWPORT_FACE_RANGE_LIMIT,STEP_VIEWPORT_CURVED_RANGE_LIMIT} from "../platform_mcp_step_viewport.js";
import {STEP_VIEWPORT_COLOR_RANGE_LIMIT} from "../../cad/cad_step_display_colors.js";

// Validate the STEP mesh and selection bounds before decoding and verifying streamed pages.
export const stepViewportMeshScript=String.raw`  function isStepAssetResult(result){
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
  }`;
