import {cadSourceGeometryIssue,cadSourceGeometryIssueLabel} from './cadSourceGeometryIssue';
import type {CadSourceLine} from './cadModelingContracts';

/** Selection preflight only; the source-bound native compiler remains authoritative. */
export function cadSourceEntityRestriction(line:CadSourceLine,locale='en-US'):string|undefined{
 const zh=locale.startsWith('zh'),profile=line.sourceProfile;
 if(line.entityType==='CIRCLE'&&line.sourceCircle?.horizontal!==true)return zh?'圆形所在平面倾斜':'Tilted source circle plane';
 if(line.sourceGeometry?.type==='LINE'&&line.sourceGeometry.start[2]!==line.sourceGeometry.end[2]){
  const delta=Number((line.sourceGeometry.end[2]-line.sourceGeometry.start[2]).toPrecision(8));
  return zh?`两端标高不同（ΔZ = ${delta} 原图单位；当前竖直墙轴线要求同标高）`:`Different endpoint elevations (delta Z = ${delta} source units; horizontal wall axis required)`;
 }
 if(!profile){const issue=cadSourceGeometryIssue(line);return issue?cadSourceGeometryIssueLabel(issue,locale):undefined;}
 if(!profile.closed)return zh?'轮廓未闭合':'Open boundary';
 if(profile.vertexCount<3||profile.vertexCount>256)return zh?'轮廓需要 3 至 256 个顶点':'Requires 3 to 256 vertices';
 if(profile.curved)return zh?'轮廓含圆弧边':'Curved boundary';
 if(profile.hasWidth)return zh?'轮廓带有线宽':'Nonzero boundary width';
 if(!profile.horizontal)return zh?'轮廓所在平面倾斜':'Tilted source plane';
 const issue=cadSourceGeometryIssue(line);if(issue)return cadSourceGeometryIssueLabel(issue,locale);
}
