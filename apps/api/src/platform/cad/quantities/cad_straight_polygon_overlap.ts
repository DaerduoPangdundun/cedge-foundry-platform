export type OutlinePoint={x:number;y:number};
export type OutlineRing=readonly OutlinePoint[];
type Point={x:bigint;y:bigint};
type Fraction={numerator:bigint;denominator:bigint};
type Edge=readonly [Point,Point];
const binary64=new DataView(new ArrayBuffer(8));

function dyadic(value:number){
  if(Number.isInteger(value))return {coefficient:BigInt(value),exponent:0};
  binary64.setFloat64(0,value);
  const bits=binary64.getBigUint64(0),rawExponent=Number((bits>>52n)&2047n);
  const fraction=bits&((1n<<52n)-1n);
  const coefficient=rawExponent?fraction+(1n<<52n):fraction;
  return {coefficient:bits>>63n?-coefficient:coefficient,exponent:rawExponent?rawExponent-1075:-1074};
}

function exactPoints(points:OutlineRing):Point[]{
  const coordinates=points.map(({x,y})=>({x:dyadic(x),y:dyadic(y)}));
  const exponent=Math.min(...coordinates.flatMap(({x,y})=>[x.exponent,y.exponent]));
  return coordinates.map(({x,y})=>({
    x:x.coefficient<<BigInt(x.exponent-exponent),y:y.coefficient<<BigInt(y.exponent-exponent),
  }));
}

const compare=(a:bigint,b:bigint)=>a<b?-1:a>b?1:0;
const compareFractions=(a:Fraction,b:Fraction)=>compare(a.numerator*b.denominator,b.numerator*a.denominator);
const orientation=(a:Point,b:Point,c:Point)=>compare((b.x-a.x)*(c.y-a.y),(b.y-a.y)*(c.x-a.x));
const outlineEdges=(points:Point[]):Edge[]=>points.map((point,index)=>[point,points[(index+1)%points.length]!]);
const within=(value:bigint,a:bigint,b:bigint)=>(a<=value&&value<=b)||(b<=value&&value<=a);
const onLineEdge=(p:Point,[a,b]:Edge)=>within(p.x,a.x,b.x)&&within(p.y,a.y,b.y)&&orientation(a,b,p)===0;

function boundariesMeet(left:Edge[],right:Edge[]){
  return left.some(([a,b])=>right.some(([c,d])=>onLineEdge(a,[c,d])||onLineEdge(b,[c,d])||
    onLineEdge(c,[a,b])||onLineEdge(d,[a,b])||
    orientation(a,b,c)*orientation(a,b,d)===-1&&orientation(c,d,a)*orientation(c,d,b)===-1));
}

export function straightRingStrictlyContains(outer:OutlineRing,inner:OutlineRing){
  const points=exactPoints([...outer,...inner]),left=outlineEdges(points.slice(0,outer.length)),right=outlineEdges(points.slice(outer.length));
  if(boundariesMeet(left,right))return false;
  const sample=points[outer.length]!;
  let inside=false;
  for(const [a,b] of left){
    if((a.y>sample.y)===(b.y>sample.y))continue;
    if(orientation(a,b,sample)===compare(b.y,a.y))inside=!inside;
  }
  return inside;
}

export function straightRingsSeparated(first:OutlineRing,second:OutlineRing){
  const points=exactPoints([...first,...second]);
  return !boundariesMeet(outlineEdges(points.slice(0,first.length)),outlineEdges(points.slice(first.length)))&&
    !straightRegionsShareArea([first],[second]);
}

function crossSection(edges:Edge[],twiceY:bigint){
  const crossings:Fraction[]=[];
  for(const [a,b] of edges){
    const [low,high]=a.y<=b.y?[a,b]:[b,a];
    if(twiceY<=2n*low.y||twiceY>=2n*high.y)continue;
    const denominator=2n*(high.y-low.y);
    crossings.push({numerator:low.x*denominator+(twiceY-2n*low.y)*(high.x-low.x),denominator});
  }
  return crossings.sort(compareFractions);
}

/**
 * Both inputs have certified straight exterior and interior rings. A proper edge
 * crossing shares positive area. Otherwise the order of edge intersections
 * can only change at vertex heights, so one exact slice per open band suffices.
 */
export function straightRegionsShareArea(first:readonly OutlineRing[],second:readonly OutlineRing[]){
  const points=exactPoints([...first.flat(),...second.flat()]);
  let start=0;
  const edges=(rings:readonly OutlineRing[])=>rings.flatMap(ring=>{
    const end=start+ring.length;
    const result=outlineEdges(points.slice(start,end));
    start=end;
    return result;
  });
  const left=edges(first),right=edges(second);
  for(const [a,b] of left)for(const [c,d] of right){
    if(orientation(a,b,c)*orientation(a,b,d)===-1&&orientation(c,d,a)*orientation(c,d,b)===-1)return true;
  }
  const elevations=[...new Set(points.map(point=>point.y))].sort(compare);
  for(let level=1;level<elevations.length;level++){
    const twiceY=elevations[level-1]!+elevations[level]!;
    const a=crossSection(left,twiceY),b=crossSection(right,twiceY);
    for(let i=0,j=0;i+1<a.length&&j+1<b.length;){
      const aEnd=a[i+1]!,bEnd=b[j+1]!;
      if(compareFractions(a[i]!,bEnd)<0&&compareFractions(b[j]!,aEnd)<0)return true;
      if(compareFractions(aEnd,bEnd)<0)i+=2;
      else j+=2;
    }
  }
  return false;
}
