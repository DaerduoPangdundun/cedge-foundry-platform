// Project world coordinates, face normals, measurements and editing guides into the same viewport.
export const stepViewportProjectionScript=String.raw`  function stepDot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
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
  }`;
