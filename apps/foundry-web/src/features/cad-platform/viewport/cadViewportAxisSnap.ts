import * as THREE from 'three';
import type {CadModelView} from './cadViewportCamera';

export type CadViewportAxisRoll=0|1|2|3;
export type CadViewportAxisSnapResult=Readonly<{
  quaternion:THREE.Quaternion;
  directionMatched:boolean;
  designation:Exclude<CadModelView,'isometric'>|null;
  /** Blender axis-roll enum, corresponding to 0/90/180/270 source view degrees. */
  axisRoll?:CadViewportAxisRoll;
}>;

const limit=Math.PI/12,half=Math.SQRT1_2;
const directions:THREE.Vector3[]=[];
for(let x=-1;x<=1;x++){
  for(let y=-1;y<=1;y++){
    for(let z=-1;z<=1;z++){
      if(x||y||z){
        directions.push(new THREE.Vector3(x,y,z).normalize());
      }
    }
  }
}

// Pinned Blender 4.5 view3d_quat_axis table, in source WXYZ order.
const sourceFrames=[
  {designation:'front',values:[[half,-half,0,0],[.5,-.5,-.5,.5],[0,0,-half,half],[-.5,.5,-.5,.5]]},
  {designation:'back',values:[[0,0,-half,-half],[.5,.5,-.5,-.5],[half,half,0,0],[.5,.5,.5,.5]]},
  {designation:'left',values:[[.5,-.5,.5,.5],[0,-half,0,half],[-.5,-.5,-.5,.5],[-half,0,-half,0]]},
  {designation:'right',values:[[.5,-.5,-.5,-.5],[half,0,-half,0],[.5,.5,-.5,.5],[0,half,0,half]]},
  {designation:'top',values:[[1,0,0,0],[half,0,0,half],[0,0,0,1],[-half,0,0,half]]},
  {designation:'bottom',values:[[0,-1,0,0],[0,-half,-half,0],[0,0,-1,0],[0,half,-half,0]]},
] as const;
const canonical=sourceFrames.flatMap(frame=>frame.values.map(([w,x,y,z],axisRoll)=>({
  designation:frame.designation,axisRoll:axisRoll as CadViewportAxisRoll,
  quaternion:new THREE.Quaternion(-x,-y,-z,w).normalize(),
})));

/** Canonical named frame with the source axis-roll enum, returned independently. */
export function cadViewportAxisViewQuaternion(designation:Exclude<CadModelView,'isometric'>,axisRoll:CadViewportAxisRoll):THREE.Quaternion {
  const frame=canonical.find(candidate=>candidate.designation===designation&&candidate.axisRoll===axisRoll);
  if(!frame)throw new RangeError('Invalid canonical viewport axis or roll');
  return frame.quaternion.clone();
}

/** Display-only Blender direction/roll snap. The raw accumulator is never mutated. */
export function cadViewportAxisSnap(raw:THREE.Quaternion):CadViewportAxisSnapResult {
  const unchanged:CadViewportAxisSnapResult={quaternion:raw.clone(),directionMatched:false,designation:null};
  const length=raw.lengthSq();
  if(!raw.toArray().every(Number.isFinite)||!Number.isFinite(length)||length===0)return unchanged;
  const continuous=raw.clone().normalize();
  const backward=new THREE.Vector3(0,0,1).applyQuaternion(continuous).normalize();
  const direction=directions.find(candidate=>candidate.angleTo(backward)<limit);
  if(!direction)return unchanged;
  const aligned=continuous.clone().premultiply(new THREE.Quaternion().setFromUnitVectors(backward,direction)).normalize();
  const alignedRight=new THREE.Vector3(1,0,0).applyQuaternion(aligned);
  // Geometric vec_to_quat(NEGZ, POSY) reference. At the poles, the chosen
  // lattice origin differs only by complete 45-degree roll increments.
  const right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,0,1),direction);
  if(right.lengthSq()===0)right.set(1,0,0);else right.normalize();
  const up=new THREE.Vector3().crossVectors(direction,right).normalize();
  const reference=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right,up,direction));
  let bestAngle=limit,best:THREE.Quaternion|undefined;
  for(let roll=0;roll<8;roll++){
    const candidate=reference.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(direction,-roll*Math.PI/4)).normalize();
    const angle=alignedRight.angleTo(new THREE.Vector3(1,0,0).applyQuaternion(candidate));
    if(angle<=bestAngle){bestAngle=angle;best=candidate;}
  }
  if(!best)return {quaternion:aligned,directionMatched:true,designation:null};
  const snapped=best;
  const named=canonical.find(frame=>snapped.angleTo(frame.quaternion)<.01);
  return named?{quaternion:named.quaternion.clone(),directionMatched:true,designation:named.designation,axisRoll:named.axisRoll}
    :{quaternion:snapped,directionMatched:true,designation:null};
}
