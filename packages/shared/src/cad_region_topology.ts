import {CadRegionCurveError,cadRegionLoopArea,cadRegionLoopEdges} from './cad_region_curves.js';
import type {CadRegionBoundaryFragment,CadRegionContour,CadRegionEdge,CadRegionFrame,CadRegionGeometry,CadRegionLoop,CadRegionPoint,CadRegionPointState,CadRegionTopology,CadRegionWorkOptions} from './cad_region_types.js';

export class CadRegionTopologyError extends Error {
  constructor(readonly reason:'invalid_geometry'|'proper_crossing'|'duplicate_loop'|'self_contact'|'overlapping_interiors'|'numeric_range'|'work_budget',message:string){super(message);}
}
const MAXIMUM_WORK=4_000_000,MAXIMUM_BITS=8192;
const absolute=(value:bigint)=>value<0n?-value:value;

class Arithmetic {
  work=0;
  maximum=MAXIMUM_WORK;
  private readonly numbers=new Map<number,Fraction>();
  private readonly bits=new DataView(new ArrayBuffer(8));
  reset(options:CadRegionWorkOptions={}){
    const maximum=options.maximumWork??MAXIMUM_WORK;
    if(!Number.isSafeInteger(maximum)||maximum<1||maximum>MAXIMUM_WORK)throw new CadRegionTopologyError('work_budget','Invalid region topology work budget');
    this.work=0;this.maximum=maximum;
  }
  tick(){if(++this.work>this.maximum)throw new CadRegionTopologyError('work_budget','Region topology work budget exceeded');}
  fraction(n:bigint,d=1n):Fraction {
    this.tick();
    if(d===0n)throw new CadRegionTopologyError('numeric_range','A region predicate denominator is zero');
    if(d<0n){n=-n;d=-d;}
    const numeratorBits=absolute(n).toString(2),denominatorBits=d.toString(2);
    if(numeratorBits.length>65536||denominatorBits.length>65536||numeratorBits.replace(/0+$/u,'').length>MAXIMUM_BITS||denominatorBits.replace(/0+$/u,'').length>MAXIMUM_BITS)throw new CadRegionTopologyError('numeric_range','Region exact predicate precision budget exceeded');
    let a=absolute(n),b=d;
    while(b){this.tick();const next=a%b;a=b;b=next;}
    return new Fraction(n/a,d/a,this);
  }
  source(value:number,cache=false):Fraction {
    if(cache){const known=this.numbers.get(value);if(known)return known;}
    if(!Number.isFinite(value))throw new CadRegionTopologyError('invalid_geometry','Region predicates require finite coordinates');
    this.bits.setFloat64(0,value,false);
    const high=this.bits.getUint32(0,false),low=this.bits.getUint32(4,false),exponent=(high>>>20)&2047;
    let mantissa=(BigInt(high&1048575)<<32n)|BigInt(low);
    if(exponent)mantissa|=1n<<52n;
    if(high>>>31)mantissa=-mantissa;
    const power=exponent?exponent-1075:-1074;
    const result=power>=0?this.fraction(mantissa<<BigInt(power)):this.fraction(mantissa,1n<<BigInt(-power));
    if(cache)this.numbers.set(value,result);
    return result;
  }
}
class Fraction {
  constructor(readonly n:bigint,readonly d:bigint,readonly arithmetic:Arithmetic){}
  sign(){return this.n<0n?-1:this.n>0n?1:0;}
  add(other:Fraction){return this.arithmetic.fraction(this.n*other.d+other.n*this.d,this.d*other.d);}
  subtract(other:Fraction){return this.arithmetic.fraction(this.n*other.d-other.n*this.d,this.d*other.d);}
  multiply(other:Fraction){return this.arithmetic.fraction(this.n*other.n,this.d*other.d);}
  divide(other:Fraction){return this.arithmetic.fraction(this.n*other.d,this.d*other.n);}
  negate(){return new Fraction(-this.n,this.d,this.arithmetic);}
  compare(other:Fraction){this.arithmetic.tick();const difference=this.n*other.d-other.n*this.d;return difference<0n?-1:difference>0n?1:0;}
  equal(other:Fraction){return this.n===other.n&&this.d===other.d;}
  number(){
    if(this.n===0n)return 0;
    const numerator=absolute(this.n),shiftN=Math.max(0,numerator.toString(2).length-54),shiftD=Math.max(0,this.d.toString(2).length-54);
    const ratio=Number(numerator>>BigInt(shiftN))/Number(this.d>>BigInt(shiftD));
    const exponent=shiftN-shiftD;
    const result=exponent>1023?ratio*2**1023*2**(exponent-1023):exponent< -1022?ratio*2**-1022*2**(exponent+1022):ratio*2**exponent;
    return this.n<0n?-result:result;
  }
  key(){return `${this.n}/${this.d}`;}
}
type Point={x:Fraction;y:Fraction};
type Interval=readonly[Fraction,Fraction];
type ExactEdge={source:CadRegionEdge;loop:number;index:number;a:Point;b:Point;bulge:Fraction;weight:Fraction;q:Point;center?:Point;radius2?:Fraction;support:string;cuts:Map<string,Point>;bounds:{min:Point;max:Point};members?:ExactEdge[]};
type Ring={source:CadRegionLoop;edges:ExactEdge[];checking?:ExactEdge[];winding:number;zero:boolean;signedArea:number|null;area:number|null;areaError:number;areaValue:Fraction;areaErrorValue:Fraction;containers:number[]};
type Fragment={edge:ExactEdge;from:Fraction;to:Fraction;a:Point;b:Point;midpoint:Point;key:string};
type ExactTopology={arithmetic:Arithmetic;rings:Ring[];fragments:Fragment[];report:CadRegionTopology};
const cache=new WeakMap<readonly CadRegionLoop[],ExactTopology>();
const add=(a:Point,b:Point):Point=>({x:a.x.add(b.x),y:a.y.add(b.y)});
const subtract=(a:Point,b:Point):Point=>({x:a.x.subtract(b.x),y:a.y.subtract(b.y)});
const multiply=(point:Point,value:Fraction):Point=>({x:point.x.multiply(value),y:point.y.multiply(value)});
const divide=(point:Point,value:Fraction):Point=>({x:point.x.divide(value),y:point.y.divide(value)});
const dot=(a:Point,b:Point)=>a.x.multiply(b.x).add(a.y.multiply(b.y));
const cross=(a:Point,b:Point)=>a.x.multiply(b.y).subtract(a.y.multiply(b.x));
const normal=(point:Point):Point=>({x:point.y.negate(),y:point.x});
const same=(a:Point,b:Point)=>a.x.equal(b.x)&&a.y.equal(b.y);
const key=(point:Point)=>`${point.x.key()},${point.y.key()}`;
const min=(a:Fraction,b:Fraction)=>a.compare(b)<=0?a:b;
const max=(a:Fraction,b:Fraction)=>a.compare(b)>=0?a:b;
const abs=(value:Fraction)=>value.sign()<0?value.negate():value;

function exactEdge(source:CadRegionEdge,loop:number,index:number,ar:Arithmetic):ExactEdge {
  const point=(value:CadRegionPoint):Point=>({x:ar.source(value[0],true),y:ar.source(value[1],true)});
  const a=point(source.start),b=point(source.end),bulge=ar.source(source.bulge,true),one=ar.source(1,true),two=ar.source(2,true);
  const initialBounds={min:{x:min(a.x,b.x),y:min(a.y,b.y)},max:{x:max(a.x,b.x),y:max(a.y,b.y)}};
  if(source.bulge===0)return{source,loop,index,a,b,bulge,weight:one,q:{x:ar.source(0,true),y:ar.source(0,true)},support:`${source.support.kind}:${source.support.coefficients.join(',')}`,cuts:new Map([[key(a),a],[key(b),b]]),bounds:initialBounds};
  const square=bulge.multiply(bulge);
  const weight=one.subtract(square).divide(one.add(square)),chord=subtract(b,a);
  const q=subtract(multiply(chord,weight.divide(two)),multiply(normal(chord),bulge.divide(one.add(square))));
  let center:Point|undefined,radius2:Fraction|undefined;
  const bounds=initialBounds;
  if(source.support.kind==='circle'){
    const [qq,lx,ly,k]=source.support.coefficients,Q=ar.fraction(qq);
    center={x:ar.fraction(-lx,2n*qq),y:ar.fraction(-ly,2n*qq)};
    radius2=ar.fraction(lx*lx+ly*ly-4n*qq*k,4n*qq*qq);
    if(Q.sign()<=0||radius2.sign()<=0)throw new CadRegionTopologyError('invalid_geometry','Invalid exact region circle support');
    const radiusBound=abs(a.x.subtract(center.x)).add(abs(a.y.subtract(center.y)));
    bounds.min={x:center.x.subtract(radiusBound),y:center.y.subtract(radiusBound)};
    bounds.max={x:center.x.add(radiusBound),y:center.y.add(radiusBound)};
    // A positive-weight rational quadratic lies in its control triangle.
    // Intersect this finite-arc enclosure with the existing whole-circle box.
    if (weight.sign() > 0) {
      const control = add(a, divide(q, weight));
      bounds.min = {
        x: max(bounds.min.x, min(min(a.x, b.x), control.x)),
        y: max(bounds.min.y, min(min(a.y, b.y), control.y)),
      };
      bounds.max = {
        x: min(bounds.max.x, max(max(a.x, b.x), control.x)),
        y: min(bounds.max.y, max(max(a.y, b.y), control.y)),
      };
    }
  }
  return{source,loop,index,a,b,bulge,weight,q,center,radius2,support:`${source.support.kind}:${source.support.coefficients.join(',')}`,cuts:new Map([[key(a),a],[key(b),b]]),bounds};
}
function onEdge(edge:ExactEdge,point:Point):boolean {
  if(same(point,edge.a)||same(point,edge.b))return true;
  if(point.x.compare(edge.bounds.min.x)<0||point.x.compare(edge.bounds.max.x)>0||point.y.compare(edge.bounds.min.y)<0||point.y.compare(edge.bounds.max.y)>0)return false;
  const side=cross(subtract(edge.b,edge.a),subtract(point,edge.a));
  if(!edge.center)return side.sign()===0&&dot(subtract(point,edge.a),subtract(point,edge.b)).sign()<0;
  const offset=subtract(point,edge.center);
  return dot(offset,offset).equal(edge.radius2!)&&edge.bulge.multiply(side).sign()<0;
}
function at(edge:ExactEdge,t:Fraction):Point {
  const chord=subtract(edge.b,edge.a);
  if(!edge.center)return add(edge.a,multiply(chord,t));
  const one=t.arithmetic.source(1,true),two=t.arithmetic.source(2,true),u=one.subtract(t),denominator=u.multiply(u).add(two.multiply(edge.weight).multiply(t).multiply(u)).add(t.multiply(t));
  if(denominator.sign()<=0)throw new CadRegionTopologyError('numeric_range','Region arc parameter loses its positive denominator');
  return add(edge.a,divide(add(multiply(edge.q,two.multiply(t).multiply(u)),multiply(chord,t.multiply(t))),denominator));
}
function parameter(edge:ExactEdge,point:Point):Fraction {
  const ar=edge.bulge.arithmetic,zero=ar.source(0,true),one=ar.source(1,true);
  if(same(point,edge.a))return zero;
  if(same(point,edge.b))return one;
  const v=subtract(point,edge.a),chord=subtract(edge.b,edge.a);
  if(!edge.center)return dot(v,chord).divide(dot(chord,chord));
  const u=cross(v,edge.q).multiply(ar.source(-2,true)).divide(cross(v,chord));
  const t=u.divide(one.add(u));
  if(t.compare(zero)<=0||t.compare(one)>=0||!same(at(edge,t),point))throw new CadRegionTopologyError('numeric_range','An exact region arc cut cannot be parameterized');
  return t;
}
function tangent(edge:ExactEdge,point:Point):Point {
  return edge.center?multiply(normal(subtract(point,edge.center)),edge.bulge):subtract(edge.b,edge.a);
}
function clip(interval:Interval,constant:Fraction,slope:Fraction):Interval|null {
  let[left,right]=interval;
  if(slope.sign()>0)left=max(left,constant.negate().divide(slope));
  else if(slope.sign()<0)right=min(right,constant.negate().divide(slope));
  else if(constant.sign()<=0)return null;
  return left.compare(right)<0?[left,right]:null;
}
function clipArc(interval:Interval,edge:ExactEdge,origin:Point,direction:Point):Interval|null {
  const chord=subtract(edge.b,edge.a),factor=edge.bulge.negate();
  return clip(interval,factor.multiply(cross(chord,subtract(origin,edge.a))),factor.multiply(cross(chord,direction)));
}
function roots(a:Fraction,b:Fraction,c:Fraction,interval:Interval):{count:number;tangent?:Fraction} {
  const ar=a.arithmetic,two=ar.source(2,true),four=ar.source(4,true),discriminant=b.multiply(b).subtract(four.multiply(a).multiply(c));
  if(discriminant.sign()<0)return{count:0};
  const vertex=b.negate().divide(two.multiply(a)),[lower,upper]=interval;
  if(discriminant.sign()===0)return lower.compare(vertex)<0&&vertex.compare(upper)<0?{count:1,tangent:vertex}:{count:0};
  const polynomial=(t:Fraction)=>a.multiply(t).add(b).multiply(t).add(c),left=polynomial(lower),right=polynomial(upper);
  if(left.sign()===0){const other=b.negate().divide(a).subtract(lower);return{count:lower.compare(other)<0&&other.compare(upper)<0?1:0};}
  if(right.sign()===0){const other=b.negate().divide(a).subtract(upper);return{count:lower.compare(other)<0&&other.compare(upper)<0?1:0};}
  if(left.sign()*right.sign()<0)return{count:1};
  return{count:left.sign()>0&&right.sign()>0&&lower.compare(vertex)<0&&vertex.compare(upper)<0&&polynomial(vertex).sign()<0?2:0};
}

function contacts(a:ExactEdge,b:ExactEdge):Point[] {
  const result=new Map<string,Point>(),ar=a.bulge.arithmetic,zero=ar.source(0,true),one=ar.source(1,true),two=ar.source(2,true);
  for(const point of [a.a,a.b])if(onEdge(b,point))result.set(key(point),point);
  for(const point of [b.a,b.b])if(onEdge(a,point))result.set(key(point),point);
  const accept=(origin:Point,direction:Point,quadratic:Fraction,linear:Fraction,constant:Fraction,interval:Interval|null)=>{
    if(!interval)return;
    const intersection=roots(quadratic,linear,constant,interval);
    if(intersection.count&&!intersection.tangent)throw new CadRegionTopologyError('proper_crossing','Region boundaries cross through their interiors');
    if(intersection.tangent){const point=add(origin,multiply(direction,intersection.tangent));result.set(key(point),point);}
  };
  if(!a.center&&!b.center){
    const x=subtract(a.b,a.a),y=subtract(b.b,b.a),offset=subtract(b.a,a.a),denominator=cross(x,y);
    if(denominator.sign()!==0){
      const t=cross(offset,y).divide(denominator),u=cross(offset,x).divide(denominator);
      if(t.compare(zero)>0&&t.compare(one)<0&&u.compare(zero)>0&&u.compare(one)<0)throw new CadRegionTopologyError('proper_crossing','Region line boundaries cross');
    }
  }else if(!a.center||!b.center){
    const arc=a.center?a:b,line=a.center?b:a,direction=subtract(line.b,line.a),offset=subtract(line.a,arc.center!);
    accept(line.a,direction,dot(direction,direction),two.multiply(dot(offset,direction)),dot(offset,offset).subtract(arc.radius2!),clipArc([zero,one],arc,line.a,direction));
  }else if(!same(a.center,b.center)){
    const delta=subtract(b.center,a.center),k=a.radius2!.subtract(b.radius2!).add(dot(delta,delta)).divide(two);
    const local=delta.x.sign()!==0?{x:k.divide(delta.x),y:zero}:{x:zero,y:k.divide(delta.y)},origin=add(a.center,local),direction=normal(delta);
    const qa=dot(direction,direction),qb=two.multiply(dot(local,direction)),qc=dot(local,local).subtract(a.radius2!);
    const bound=one.add(max(abs(qb.divide(qa)),abs(qc.divide(qa))));
    const first=clipArc([bound.negate(),bound],a,origin,direction),interval=first?clipArc(first,b,origin,direction):null;
    accept(origin,direction,qa,qb,qc,interval);
  }
  return [...result.values()];
}

function winding(ring:Ring,point:Point):number|null {
  let result=0;
  const ar=point.x.arithmetic,zero=ar.source(0,true),one=ar.source(1,true);
  for(const edge of ring.checking??ring.edges){
    if(point.y.compare(edge.bounds.min.y)<0||point.y.compare(edge.bounds.max.y)>0||point.x.compare(edge.bounds.max.x)>0)continue;
    if(onEdge(edge,point))return null;
    if(!edge.center){
      const side=cross(subtract(edge.b,edge.a),subtract(point,edge.a));
      if(edge.a.y.compare(point.y)<=0&&point.y.compare(edge.b.y)<0&&side.sign()>0)result++;
      if(edge.b.y.compare(point.y)<=0&&point.y.compare(edge.a.y)<0&&side.sign()<0)result--;
      continue;
    }
    const delta=point.y.subtract(edge.center.y),constant=delta.multiply(delta).subtract(edge.radius2!),bound=one.add(abs(constant));
    for(const sign of [1,-1]){
      let interval=clip([bound.negate(),bound],edge.center.x.subtract(point.x),one);
      if(interval)interval=clipArc(interval,edge,{x:edge.center.x,y:point.y},{x:one,y:zero});
      if(interval)interval=clip(interval,zero,edge.bulge.multiply(ar.source(sign,true)));
      if(interval)result+=sign*roots(one,zero,constant,interval).count;
    }
    if(edge.a.y.equal(point.y)&&edge.a.x.compare(point.x)>0){
      const dy=edge.bulge.multiply(edge.a.x.subtract(edge.center.x));
      if(dy.sign()>0||dy.sign()===0&&edge.a.y.compare(edge.center.y)<0)result++;
    }
    if(edge.b.y.equal(point.y)&&edge.b.x.compare(point.x)>0){
      const dy=edge.bulge.multiply(edge.b.x.subtract(edge.center.x));
      if(dy.sign()<0||dy.sign()===0&&edge.b.y.compare(edge.center.y)<0)result--;
    }
  }
  return result;
}
function zeroWinding(edges:ExactEdge[]):boolean {
  if(edges.some(edge=>edge.center))return false;
  if(edges.every(edge=>edge.support===edges[0]?.support))return true;
  const counts=new Map<string,number>();
  for(const edge of edges){const a=key(edge.a),b=key(edge.b),forward=a<b,id=forward?`${a}|${b}`:`${b}|${a}`;counts.set(id,(counts.get(id)??0)+(forward?1:-1));}
  return [...counts.values()].every(count=>count===0);
}
function fragmentKey(edge:ExactEdge,a:Point,b:Point,midpoint:Point):string {
  const first=key(a),last=key(b),forward=first<last,start=forward?a:b,end=forward?b:a;
  const branch=edge.center?cross(subtract(end,start),subtract(midpoint,start)).sign():0;
  return`${edge.support}|${forward?first:last}|${forward?last:first}|${branch}`;
}
function curvedArea(source:CadRegionLoop,ar:Arithmetic):{areaValue:Fraction;areaErrorValue:Fraction} {
  const measure=(loop:CadRegionLoop)=>{
    const result=cadRegionLoopArea(loop);
    if(!Number.isFinite(result.signedArea)||result.area<=(result.errorEstimate??0))throw new CadRegionTopologyError('numeric_range','Region loop area is numerically uncertain');
    return result;
  };
  try{
    const result=measure(source);
    return{areaValue:ar.source(result.signedArea),areaErrorValue:ar.source(result.errorEstimate??0)};
  }catch(error){
    if(!(error instanceof CadRegionCurveError||error instanceof CadRegionTopologyError)||error.reason!=='numeric_range')throw error;
  }
  const origin=source.points[0]!,x=ar.source(origin[0],true),y=ar.source(origin[1],true);
  const relative=source.points.map(point=>({x:ar.source(point[0],true).subtract(x),y:ar.source(point[1],true).subtract(y)}));
  let maximum=ar.source(0,true);
  for(const point of relative)maximum=max(maximum,max(abs(point.x),abs(point.y)));
  if(maximum.sign()===0)throw new CadRegionTopologyError('invalid_geometry','A curved region loop has no extent');
  const exponent=absolute(maximum.n).toString(2).length-maximum.d.toString(2).length;
  const gauge=exponent>=0?ar.fraction(1n,1n<<BigInt(exponent)):ar.fraction(1n<<BigInt(-exponent));
  const points=relative.map(point=>{
    const a=point.x.multiply(gauge),b=point.y.multiply(gauge),u=a.number(),v=b.number();
    if(!Number.isFinite(u)||!Number.isFinite(v)||!ar.source(u).equal(a)||!ar.source(v).equal(b))throw new CadRegionTopologyError('numeric_range','A region area gauge cannot retain its original coordinates');
    return[u,v] as CadRegionPoint;
  });
  const result=measure({id:source.id,points,bulges:source.bulges}),scale=ar.source(1,true).divide(gauge.multiply(gauge));
  return{areaValue:ar.source(result.signedArea).multiply(scale),areaErrorValue:ar.source(result.errorEstimate??0).multiply(scale)};
}
function linearArea(edges:ExactEdge[],ar:Arithmetic):Fraction {
  let denominator=1n;
  for(const edge of edges){ar.tick();if(edge.a.x.d>denominator)denominator=edge.a.x.d;if(edge.a.y.d>denominator)denominator=edge.a.y.d;}
  if(!edges.length)return ar.source(0,true);
  const integer=(point:Point)=>({x:point.x.n*(denominator/point.x.d),y:point.y.n*(denominator/point.y.d)});
  const origin=integer(edges[0]!.a);let sum=0n;
  for(const edge of edges){ar.tick();const a=integer(edge.a),b=integer(edge.b);sum+=(a.x-origin.x)*(b.y-origin.y)-(a.y-origin.y)*(b.x-origin.x);}
  return ar.fraction(sum,2n*denominator*denominator);
}
function compress(edges:ExactEdge[]):ExactEdge[] {
  const result:ExactEdge[]=[];
  const forward=(a:ExactEdge,b:ExactEdge)=>{
    if(a.center||b.center||a.support!==b.support||!same(a.b,b.a))return false;
    const horizontal=a.source.start[0]!==a.source.end[0],axis=horizontal?0:1;
    return(a.source.end[axis]>a.source.start[axis])===(b.source.end[axis]>b.source.start[axis]);
  };
  const append=(a:ExactEdge,b:ExactEdge)=>{
    a.b=b.b;a.bounds={min:{x:min(a.bounds.min.x,b.bounds.min.x),y:min(a.bounds.min.y,b.bounds.min.y)},max:{x:max(a.bounds.max.x,b.bounds.max.x),y:max(a.bounds.max.y,b.bounds.max.y)}};
    for(const member of b.members??[b])a.members!.push(member);
    a.cuts=new Map([[key(a.a),a.a],[key(a.b),a.b]]);
  };
  for(const edge of edges){const previous=result.at(-1);if(previous&&forward(previous,edge))append(previous,edge);else result.push({...edge,cuts:new Map(edge.cuts),members:[edge]});}
  if(result.length>1&&forward(result.at(-1)!,result[0]!)){
    const last=result.pop()!,first=result[0]!;append(last,first);result[0]=last;
  }
  result.forEach((edge,index)=>{edge.index=index;});return result;
}
function distribute(edge:ExactEdge,points:Point[]){
  const members=edge.members??[edge];
  if(members.length===1){for(const point of points)if(onEdge(members[0]!,point))members[0]!.cuts.set(key(point),point);return;}
  const horizontal=edge.a.x.compare(edge.b.x)!==0,coordinate=(point:Point)=>horizontal?point.x:point.y;
  const ascending=coordinate(members[0]!.a).compare(coordinate(members[0]!.b))<0,ordered=ascending?members:members.slice().reverse();
  const cuts=points.slice().sort((a,b)=>coordinate(a).compare(coordinate(b)));let index=0;
  for(const point of cuts){
    const value=coordinate(point);
    while(index<ordered.length-1&&value.compare(max(coordinate(ordered[index]!.a),coordinate(ordered[index]!.b)))>0)index++;
    const current=ordered[index]!;
    if(onEdge(current,point))current.cuts.set(key(point),point);
    const next=ordered[index+1];if(next&&onEdge(next,point))next.cuts.set(key(point),point);
  }
}
function build(loops:readonly CadRegionLoop[],options:CadRegionWorkOptions={}):ExactTopology {
  const ar=new Arithmetic();ar.reset(options);
  const rings:Ring[]=loops.map((source,index)=>{
    const edges=cadRegionLoopEdges(source).map((edge,ordinal)=>exactEdge(edge,index,ordinal,ar)),zero=zeroWinding(edges);
    if(edges.every(edge=>!edge.center)){
      const exactArea=linearArea(edges,ar);
      const signedArea=exactArea.number(),represented=Number.isFinite(signedArea)&&(signedArea!==0||zero);
      return{source,edges,winding:exactArea.sign(),zero,signedArea:represented?signedArea:null,area:represented?Math.abs(signedArea):null,areaError:0,areaValue:exactArea,areaErrorValue:ar.source(0,true),containers:[]};
    }
    const measured=curvedArea(source,ar),signedArea=measured.areaValue.number(),represented=Number.isFinite(signedArea)&&signedArea!==0,error=measured.areaErrorValue.number();
    return{source,edges,winding:measured.areaValue.sign(),zero,signedArea:represented?signedArea:null,area:represented?Math.abs(signedArea):null,areaError:Number.isFinite(error)?error:0,...measured,containers:[]};
  });
  for(const ring of rings)ring.checking=ring.zero?[]:compress(ring.edges);
  const all=rings.flatMap(ring=>ring.zero?[]:ring.edges),ordered=rings.flatMap(ring=>ring.checking!).sort((a,b)=>a.bounds.min.x.compare(b.bounds.min.x)||a.loop-b.loop||a.index-b.index);
  const contactPairs=new Set<string>();
  for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
    const a=ordered[i]!,b=ordered[j]!;
    if(b.bounds.min.x.compare(a.bounds.max.x)>0)break;
    ar.tick();
    if(a.bounds.max.y.compare(b.bounds.min.y)<0||b.bounds.max.y.compare(a.bounds.min.y)<0)continue;
    let points=contacts(a,b);
    if(a.support===b.support&&points.length){
      const extra=new Map(points.map(point=>[key(point),point]));
      for(const member of a.members??[a])for(const point of [member.a,member.b])if(onEdge(b,point))extra.set(key(point),point);
      for(const member of b.members??[b])for(const point of [member.a,member.b])if(onEdge(a,point))extra.set(key(point),point);
      points=[...extra.values()];
    }
    if(a.loop===b.loop){
      const count=rings[a.loop]!.checking!.length,adjacent=(a.index+1)%count===b.index||(b.index+1)%count===a.index;
      const joins=[a.a,a.b].filter(point=>same(point,b.a)||same(point,b.b));
      if(points.some(point=>!adjacent||!joins.some(join=>same(join,point))))throw new CadRegionTopologyError('self_contact','A region loop touches itself away from an adjacent join');
    }else if(points.length)contactPairs.add(a.loop<b.loop?`${a.loop}:${b.loop}`:`${b.loop}:${a.loop}`);
    distribute(a,points);distribute(b,points);
  }
  const fragments:Fragment[]=[];
  for(const edge of all){
    const cuts=[...edge.cuts.values()].map(point=>({point,t:parameter(edge,point)})).sort((a,b)=>a.t.compare(b.t));
    for(let index=1;index<cuts.length;index++){
      const first=cuts[index-1]!,last=cuts[index]!;
      if(first.t.equal(last.t))continue;
      const midpoint=edge.center?at(edge,first.t.add(last.t).divide(ar.source(2,true))):divide(add(first.point,last.point),ar.source(2,true));
      const own=rings[edge.loop]!.edges;
      for(const other of [own[(edge.index+own.length-1)%own.length]!,own[(edge.index+1)%own.length]!])if(other!==edge&&other.support===edge.support&&onEdge(other,midpoint))throw new CadRegionTopologyError('self_contact','A region loop overlaps itself');
      fragments.push({edge,from:first.t,to:last.t,a:first.point,b:last.point,midpoint,key:fragmentKey(edge,first.point,last.point,midpoint)});
    }
  }
  const byRing=rings.map(()=>[] as Fragment[]);
  for(const fragment of fragments)byRing[fragment.edge.loop]!.push(fragment);
  for(let i=0;i<rings.length;i++)for(let j=i+1;j<rings.length;j++){
    const a=rings[i]!,b=rings[j]!;if(a.zero||b.zero)continue;
    const classify=(parts:Fragment[],host:Ring)=>{
      let inside=false,outside=false,boundary=false;
      for(const fragment of parts){const state=winding(host,fragment.midpoint);if(state===null)boundary=true;else if(state===0)outside=true;else inside=true;}
      if(inside&&outside)throw new CadRegionTopologyError('overlapping_interiors','Region loops partially overlap');
      return{inside,outside,boundary};
    };
    const ab=classify(byRing[i]!,b),ba=classify(byRing[j]!,a);
    if(ab.inside&&ba.inside)throw new CadRegionTopologyError('overlapping_interiors','Region loop interiors overlap ambiguously');
    if(!ab.inside&&!ab.outside&&!ba.inside&&!ba.outside)throw new CadRegionTopologyError('duplicate_loop','Duplicate region loops do not define distinct nested interiors');
    if(ab.inside)bypassSharedFragments(byRing[i]!,byRing[j]!,a,b,false);
    else if(ba.inside)bypassSharedFragments(byRing[i]!,byRing[j]!,a,b,false);
    else bypassSharedFragments(byRing[i]!,byRing[j]!,a,b,true);
    if(ab.inside)a.containers.push(j);
    if(ba.inside)b.containers.push(i);
  }
  const contours:CadRegionContour[]=rings.map((ring,index)=>{
    let parent:number|null=null,parentDepth=-1;
    for(const candidate of ring.containers){const depth=rings[candidate]!.containers.length;if(depth>parentDepth){parent=candidate;parentDepth=depth;}else if(depth===parentDepth)throw new CadRegionTopologyError('overlapping_interiors','Region nesting has ambiguous parents');}
    const depth=ring.containers.length;
    if(depth&&parentDepth!==depth-1)throw new CadRegionTopologyError('overlapping_interiors','Region nesting does not form a unique hierarchy');
    return Object.freeze({loopId:ring.source.id,parentLoopId:parent===null?null:rings[parent]!.source.id,depth,signedArea:ring.signedArea,area:ring.area,...(ring.areaError?{areaErrorEstimate:ring.areaError}:{}),...(ring.zero?{zeroWinding:true}:{})});
  });
  const report:CadRegionTopology=Object.freeze({contours:Object.freeze(contours),contactPairCount:contactPairs.size,method:'exact-local-line-circular-contact-v1'});
  return{arithmetic:ar,rings,fragments,report};
}
function bypassSharedFragments(a:Fragment[],b:Fragment[],first:Ring,second:Ring,separated:boolean){
  const right=new Map(b.map(fragment=>[fragment.key,fragment]));
  for(const fragment of a){const other=right.get(fragment.key);if(!other)continue;
    const direction=dot(tangent(fragment.edge,fragment.midpoint),tangent(other.edge,fragment.midpoint)).sign()*first.winding*second.winding;
    if(separated?direction>=0:direction<=0)throw new CadRegionTopologyError('overlapping_interiors','A shared region boundary places interiors on inconsistent sides');
  }
}
function get(loops:readonly CadRegionLoop[],options:CadRegionWorkOptions={}):ExactTopology {
  const existing=cache.get(loops);if(existing)return existing;
  const result=build(loops,options);
  if(Object.isFrozen(loops)&&loops.every(loop=>Object.isFrozen(loop)&&Object.isFrozen(loop.points)&&Object.isFrozen(loop.bulges)&&loop.points.every(Object.isFrozen)))cache.set(loops,result);
  return result;
}
export function cadRegionTopology(loops:readonly CadRegionLoop[],options:CadRegionWorkOptions={}):CadRegionTopology {return get(loops,options).report;}
const active=(depth:number,style:0|1|2)=>style===0||style===1&&depth<=1||style===2&&depth===0;
const exposedCache=new WeakMap<ExactTopology,Map<number,Fragment[]>>();
const queryBoundaryCache=new WeakMap<ExactTopology,Map<number,ExactEdge[]>>();
function activeFragments(topology:ExactTopology,style:0|1|2):Fragment[] {
  let cached=exposedCache.get(topology);
  if(!cached){cached=new Map();exposedCache.set(topology,cached);}
  const known=cached.get(style);if(known)return known;
  const groups=new Map<string,Fragment[]>();
  for(const fragment of topology.fragments){const row=topology.report.contours[fragment.edge.loop]!;if(row.zeroWinding||!active(row.depth,style))continue;const group=groups.get(fragment.key);if(group)group.push(fragment);else groups.set(fragment.key,[fragment]);}
  const result=[...groups.values()].filter(group=>group.length%2===1).map(group=>group[0]!);
  cached.set(style,result);return result;
}
export function cadRegionActiveLoopIds(loops:readonly CadRegionLoop[],style:0|1|2):readonly string[] {
  return get(loops).report.contours.filter(row=>!row.zeroWinding&&active(row.depth,style)).map(row=>row.loopId);
}
export function cadRegionBoundaryFragments(loops:readonly CadRegionLoop[],style:0|1|2):readonly CadRegionBoundaryFragment[] {
  return activeFragments(get(loops),style).map(fragment=>({loopId:loops[fragment.edge.loop]!.id,edgeIndex:fragment.edge.source.sourceIndex,from:fragment.from.number(),to:fragment.to.number()}));
}

export function cadRegionTopologyEdges(loops:readonly CadRegionLoop[]):readonly {loopId:string;edge:CadRegionEdge}[] {
  return get(loops).rings.flatMap(ring=>ring.edges.map(edge=>({loopId:ring.source.id,edge:edge.source})));
}
function determinant(ar:Arithmetic,frame:CadRegionFrame):Fraction {
  return ar.source(frame.xAxis[0]).multiply(ar.source(frame.yAxis[1])).subtract(ar.source(frame.xAxis[1]).multiply(ar.source(frame.yAxis[0])));
}
export function cadRegionCheckFrame(frame:CadRegionFrame):void {
  const ar=new Arithmetic();
  if(determinant(ar,frame).sign()===0)throw new CadRegionTopologyError('invalid_geometry','A region frame must be invertible');
}
export function cadRegionFilledArea(geometry:CadRegionGeometry):{value:number;errorEstimate:number} {
  const topology=get(geometry.loops),ar=topology.arithmetic;ar.reset();
  let area=ar.source(0,true),error=ar.source(0,true);
  for(let index=0;index<topology.rings.length;index++){
    const ring=topology.rings[index]!,row=topology.report.contours[index]!;
    if(ring.zero||!active(row.depth,geometry.hatchStyle))continue;
    const value=abs(ring.areaValue);
    area=row.depth%2?area.subtract(value):area.add(value);
    error=error.add(ring.areaErrorValue);
  }
  if(area.sign()<0)throw new CadRegionTopologyError('numeric_range','Region fill area is numerically inconsistent');
  const scale=abs(determinant(ar,geometry.frame));
  if(scale.sign()===0)throw new CadRegionTopologyError('invalid_geometry','A region frame must be invertible');
  const physical=area.multiply(scale),value=physical.number(),errorEstimate=error.multiply(scale).number();
  if(!Number.isFinite(value)||!Number.isFinite(errorEstimate)||value===0&&physical.sign()!==0||value>0&&value<=errorEstimate)throw new CadRegionTopologyError('numeric_range','Region fill area cannot be represented reliably');
  return{value,errorEstimate};
}
function trimmed(fragment:Fragment):ExactEdge {
  const edge=fragment.edge;
  if(!edge.center)return{...edge,a:fragment.a,b:fragment.b};
  const side=cross(subtract(fragment.b,fragment.a),subtract(fragment.midpoint,fragment.a)).sign();
  return{...edge,a:fragment.a,b:fragment.b,bulge:edge.bulge.arithmetic.source(-side,true)};
}
function queryBoundary(topology:ExactTopology,style:0|1|2):ExactEdge[] {
  let cached=queryBoundaryCache.get(topology);
  if(!cached){cached=new Map();queryBoundaryCache.set(topology,cached);}
  const known=cached.get(style);if(known)return known;
  const loops=new Map<number,ExactEdge[]>();
  for(const fragment of activeFragments(topology,style)){
    const edges=loops.get(fragment.edge.loop)??[];edges.push(trimmed(fragment));loops.set(fragment.edge.loop,edges);
  }
  const result=[...loops.values()].flatMap(compress);cached.set(style,result);return result;
}
function infinitesimalInside(ring:Ring,point:Point,direction:Point):boolean {
  const incident=ring.edges.filter(edge=>onEdge(edge,point));
  const interior=incident.find(edge=>!same(edge.a,point)&&!same(edge.b,point));
  if(interior)return cross(tangent(interior,point),direction).sign()*ring.winding>0;
  const incoming=incident.find(edge=>same(edge.b,point)),outgoing=incident.find(edge=>same(edge.a,point));
  if(!incoming||!outgoing)throw new CadRegionTopologyError('invalid_geometry','A region boundary vertex is disconnected');
  const a=tangent(incoming,point),b=tangent(outgoing,point),leftA=cross(a,direction).sign()*ring.winding>0,leftB=cross(b,direction).sign()*ring.winding>0;
  const turn=cross(a,b).sign()*ring.winding;
  return turn>0?leftA&&leftB:turn<0?leftA||leftB:leftA;
}
function pointStateAt(topology:ExactTopology,style:0|1|2,point:Point):CadRegionPointState {
  if(queryBoundary(topology,style).some(edge=>onEdge(edge,point)))return'boundary';
  let count=0;
  const boundary:Ring[]=[];
  for(let index=0;index<topology.rings.length;index++){
    const ring=topology.rings[index]!,row=topology.report.contours[index]!;
    if(ring.zero||!active(row.depth,style))continue;
    const state=winding(ring,point);
    if(state===null)boundary.push(ring);else if(state!==0)count++;
  }
  if(boundary.length){
    const ar=topology.arithmetic,one=ar.source(1,true),incident=boundary.flatMap(ring=>ring.edges.filter(edge=>onEdge(edge,point)));
    let direction:Point={x:one,y:ar.source(0,true)};
    for(let y=0;y<=incident.length;y++){
      direction={x:one,y:ar.source(y)};
      if(incident.every(edge=>cross(tangent(edge,point),direction).sign()!==0))break;
      if(y===incident.length)throw new CadRegionTopologyError('numeric_range','A region query direction cannot be separated from its tangents');
    }
    for(const ring of boundary)if(infinitesimalInside(ring,point,direction))count++;
  }
  return count%2?'inside':'outside';
}
function localPoint(ar:Arithmetic,frame:CadRegionFrame,world:CadRegionPoint):Point {
  const x=ar.source(world[0]).subtract(ar.source(frame.anchor[0])),y=ar.source(world[1]).subtract(ar.source(frame.anchor[1]));
  const det=determinant(ar,frame);
  if(det.sign()===0)throw new CadRegionTopologyError('invalid_geometry','A region frame must be invertible');
  return{
    x:ar.source(frame.origin[0]).add(x.multiply(ar.source(frame.yAxis[1])).subtract(y.multiply(ar.source(frame.yAxis[0]))).divide(det)),
    y:ar.source(frame.origin[1]).add(y.multiply(ar.source(frame.xAxis[0])).subtract(x.multiply(ar.source(frame.xAxis[1]))).divide(det))
  };
}
function worldPoint(ar:Arithmetic,frame:CadRegionFrame,point:Point):Point {
  const x=point.x.subtract(ar.source(frame.origin[0])),y=point.y.subtract(ar.source(frame.origin[1]));
  return{
    x:ar.source(frame.anchor[0]).add(x.multiply(ar.source(frame.xAxis[0]))).add(y.multiply(ar.source(frame.yAxis[0]))),
    y:ar.source(frame.anchor[1]).add(x.multiply(ar.source(frame.xAxis[1]))).add(y.multiply(ar.source(frame.yAxis[1])))
  };
}
export function cadRegionPointState(geometry:CadRegionGeometry,point:CadRegionPoint,options:CadRegionWorkOptions={}):CadRegionPointState {
  const topology=get(geometry.loops,options);topology.arithmetic.reset(options);
  return pointStateAt(topology,geometry.hatchStyle,localPoint(topology.arithmetic,geometry.frame,point));
}
function queryEdge(ar:Arithmetic,a:Point,b:Point):ExactEdge {
  const zero=ar.source(0,true),one=ar.source(1,true);
  return{source:{sourceIndex:0,start:[0,0],end:[1,0],bulge:0,support:{kind:'line',coefficients:[0n,1n,0n]}},loop:-1,index:-1,a,b,bulge:zero,weight:one,q:{x:zero,y:zero},support:'query',cuts:new Map(),bounds:{min:{x:min(a.x,b.x),y:min(a.y,b.y)},max:{x:max(a.x,b.x),y:max(a.y,b.y)}}};
}
function segmentIntersects(topology:ExactTopology,style:0|1|2,a:Point,b:Point):boolean {
  if(pointStateAt(topology,style,a)!=='outside'||pointStateAt(topology,style,b)!=='outside')return true;
  if(same(a,b))return false;
  const query=queryEdge(topology.arithmetic,a,b);
  for(const edge of queryBoundary(topology,style)){
    try{if(contacts(query,edge).length)return true;}
    catch(error){if(error instanceof CadRegionTopologyError&&error.reason==='proper_crossing')return true;throw error;}
  }
  return false;
}
export function cadRegionIntersectsSegment(geometry:CadRegionGeometry,a:CadRegionPoint,b:CadRegionPoint,options:CadRegionWorkOptions={}):boolean {
  const topology=get(geometry.loops,options),ar=topology.arithmetic;ar.reset(options);
  return segmentIntersects(topology,geometry.hatchStyle,localPoint(ar,geometry.frame,a),localPoint(ar,geometry.frame,b));
}
export function cadRegionIntersectsBox(geometry:CadRegionGeometry,minWorld:CadRegionPoint,maxWorld:CadRegionPoint,options:CadRegionWorkOptions={}):boolean {
  if(![...minWorld,...maxWorld].every(Number.isFinite)||minWorld[0]>maxWorld[0]||minWorld[1]>maxWorld[1])throw new CadRegionTopologyError('invalid_geometry','A region selection box requires ordered finite bounds');
  const topology=get(geometry.loops,options),ar=topology.arithmetic;ar.reset(options);
  const corners:CadRegionPoint[]=[minWorld,[maxWorld[0],minWorld[1]],maxWorld,[minWorld[0],maxWorld[1]]];
  const local=corners.map(point=>localPoint(ar,geometry.frame,point));
  for(let index=0;index<4;index++)if(segmentIntersects(topology,geometry.hatchStyle,local[index]!,local[(index+1)%4]!))return true;
  const lower={x:ar.source(minWorld[0]),y:ar.source(minWorld[1])},upper={x:ar.source(maxWorld[0]),y:ar.source(maxWorld[1])};
  return queryBoundary(topology,geometry.hatchStyle).some(edge=>{
    const point=worldPoint(ar,geometry.frame,edge.a);
    return point.x.compare(lower.x)>=0&&point.x.compare(upper.x)<=0&&point.y.compare(lower.y)>=0&&point.y.compare(upper.y)<=0;
  });
}

/** Exact implicit world conic for the canonical two-half-arc circle. */
export function cadRegionFullCircleWorldSupport(frame:CadRegionFrame,loop:CadRegionLoop):string|null {
  if(loop.points.length!==2||loop.bulges.length!==2||Math.abs(loop.bulges[0]!)!==1||loop.bulges[0]!==loop.bulges[1])return null;
  const source=cadRegionLoopEdges(loop)[0];if(!source||source.support.kind!=='circle')return null;
  const ar=new Arithmetic(),edge=exactEdge(source,0,0,ar),center=worldPoint(ar,frame,edge.center!);
  const a=ar.source(frame.xAxis[0]),b=ar.source(frame.xAxis[1]),c=ar.source(frame.yAxis[0]),d=ar.source(frame.yAxis[1]),two=ar.source(2,true);
  const n00=d.multiply(d).add(b.multiply(b)),n01=d.multiply(c).add(a.multiply(b)).negate(),n11=c.multiply(c).add(a.multiply(a)),det=determinant(ar,frame);
  if(n00.sign()<=0||det.sign()===0)throw new CadRegionTopologyError('invalid_geometry','A circular region world frame must be invertible');
  const lx=n00.multiply(center.x).add(n01.multiply(center.y)).multiply(two).negate();
  const ly=n01.multiply(center.x).add(n11.multiply(center.y)).multiply(two).negate();
  const constant=n00.multiply(center.x).multiply(center.x).add(two.multiply(n01).multiply(center.x).multiply(center.y)).add(n11.multiply(center.y).multiply(center.y)).subtract(edge.radius2!.multiply(det).multiply(det));
  return[n00,two.multiply(n01),n11,lx,ly,constant].map(value=>value.divide(n00).key()).join('|');
}
