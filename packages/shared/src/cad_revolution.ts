import {z} from "zod";
import {cadModelProfileSchema,cadProfileVectorSchema as vector} from "./cad_profile.js";

export const CAD_REVOLUTION_MIN_DEGREES=.001;
export const cadRevolutionAngleSchema=z.number().min(CAD_REVOLUTION_MIN_DEGREES).max(360);
export const cadRevolutionProfileSchema=cadModelProfileSchema.refine(
  profile=>[profile,...(profile.holes??[])].every(loop=>loop.points.every(([radius])=>radius>=0)&&
    (loop.arcs??[]).every(arc=>arc.through[0]>=0)),
  "A revolved section radius cannot be negative.");

export const cadRevolutionAxisSchema=z.strictObject({origin:vector,direction:vector,radialDirection:vector})
  .refine(({direction,radialDirection})=>{
    const along=Math.hypot(...direction),across=Math.hypot(...radialDirection);
    const dot=direction.reduce((total,coordinate,index)=>total+coordinate*radialDirection[index]!,0);
    return along>=1e-9&&across>=1e-9&&Math.abs(dot)<=along*across*1e-9;
  },"Provide nonzero perpendicular axis and radial directions.");
