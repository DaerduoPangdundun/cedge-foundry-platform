/** Streaming bounds avoid V8's function argument limit on large loaded source pages. */
export function cadSourcePreviewBounds(paths:Iterable<readonly (readonly number[])[]>){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const points of paths)for(const point of points){
  const [x,y]=point;if(!Number.isFinite(x)||!Number.isFinite(y))return;
  minX=Math.min(minX,x!);maxX=Math.max(maxX,x!);minY=Math.min(minY,y!);maxY=Math.max(maxY,y!);
 }
 if(![minX,minY,maxX,maxY].every(Number.isFinite))return;
 return {minX,minY,maxX,maxY};
}
