type Point = readonly [number, number];
type Pair = (code: number, value: string | number) => string;

export type CadDraftAlignedDimension = { start: Point; end: Point; offset: number };
const finitePoint = (point: unknown): point is Point => Array.isArray(point) && point.length === 2
  && point.every(value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=100000)
  && Object.hasOwn(point,0)&&Object.hasOwn(point,1);

export function cadSameAlignedDimension(a:CadDraftAlignedDimension,b:CadDraftAlignedDimension){
  return a.offset===b.offset&&a.start.every((value,axis)=>value===b.start[axis])&&
    a.end.every((value,axis)=>value===b.end[axis]);
}

export function cadAlignedDimensionGeometry({start,end,offset}: CadDraftAlignedDimension) {
  if (!finitePoint(start)||!finitePoint(end)||!Number.isFinite(offset)||offset===0||Math.abs(offset)>100000) throw Error('Invalid aligned dimension');
  const dx=end[0]-start[0], dy=end[1]-start[1], length=Math.hypot(dx,dy);
  if (length<1e-9) throw Error('Aligned dimension requires distinct endpoints');
  const normal: Point=[-dy/length,dx/length];
  const shift = (p: Point, amount: number): Point => [p[0]+normal[0]*amount,p[1]+normal[1]*amount];
  const a=shift(start,offset), b=shift(end,offset);
  const height=Math.min(.25,Math.abs(offset)/4,length/5);
  const midpoint=shift([(a[0]+b[0])/2,(a[1]+b[1])/2],height*.5);
  if (![a,b,midpoint].every(finitePoint)) throw Error('Dimension coordinates exceed supported bounds');
  return {a,b,height,midpoint,length,angle:Math.atan2(dy,dx)*180/Math.PI};
}

export function cadValidateAlignedDimensions(value: unknown): CadDraftAlignedDimension[] {
  if (!Array.isArray(value)||value.length>1000) throw Error('Invalid drawing dimensions');
  return Array.from(value,(item:unknown)=>{
    if (!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).length!==3) throw Error('Invalid aligned dimension');
    const {start,end,offset}=item as Record<string,unknown>;
    if (!finitePoint(start)||!finitePoint(end)||typeof offset!=='number') throw Error('Invalid aligned dimension');
    const dimension: CadDraftAlignedDimension={start:[...start],end:[...end],offset};
    cadAlignedDimensionGeometry(dimension);
    return dimension;
  });
}

export function cadDraftDxfDimensions(dimensions: readonly CadDraftAlignedDimension[], pair: Pair, firstEntity: number) {
  const accepted=cadValidateAlignedDimensions(dimensions);
  const entities: string[] = [], blocks: string[] = [], blockRecords: string[] = [];
  const handle = (value: number) => value.toString(16).toUpperCase();
  const point = (code: number, value: Point) => {
    if (!finitePoint(value)) throw Error('Dimension coordinates exceed supported bounds');
    return pair(code,value[0])+pair(code+10,value[1])+pair(code+20,0);
  };
  const entity = (kind: string, id: string, owner: string, layer: string) =>
    pair(0,kind)+pair(5,id)+pair(330,owner)+pair(100,'AcDbEntity')+pair(8,layer);
  const record = (name: string, id: string) => pair(0,'BLOCK_RECORD')+pair(5,id)+pair(330,'30')
    +pair(100,'AcDbSymbolTableRecord')+pair(100,'AcDbBlockTableRecord')+pair(2,name);
  const block = (name: string, owner: string, base: number, flags: number, contents = '') =>
    entity('BLOCK',handle(base),owner,'0')+pair(100,'AcDbBlockBegin')+pair(2,name)+pair(70,flags)+point(10,[0,0])+pair(3,name)+pair(1,'')
    +contents+entity('ENDBLK',handle(base+1),owner,'0')+pair(100,'AcDbBlockEnd');
  if (!dimensions.length) return { entities, tables: '', blocks: '' };
  blockRecords.push(record('*Model_Space','31'),record('*Paper_Space','32'));
  blocks.push(block('*Model_Space','31',0x33,0),block('*Paper_Space','32',0x35,0));
  for (const [index, dimension] of accepted.entries()) {
    const { start, end } = dimension;
    const { a,b,height,midpoint,length,angle }=cadAlignedDimensionGeometry(dimension);
    const rotation=angle>90?angle-180:angle<-90?angle+180:angle;
    const name='*D'+(index+1), blockBase=0x200000+index*8, owner=handle(blockBase);
    blockRecords.push(record(name,owner));
    const line = (n: number, from: Point, to: Point) => entity('LINE',handle(blockBase+n),owner,'0')+pair(100,'AcDbLine')+point(10,from)+point(11,to);
    const label=String(Number(length.toPrecision(12)));
    const text=entity('TEXT',handle(blockBase+6),owner,'0')+pair(100,'AcDbText')+point(10,midpoint)
      +pair(40,height)+pair(1,label)+pair(50,rotation)+pair(72,1)+point(11,midpoint)+pair(100,'AcDbText')+pair(73,0);
    blocks.push(block(name,owner,blockBase+1,1,line(3,start,a)+line(4,end,b)+line(5,a,b)+text));
    // A linear dimension rotated onto the segment lets readers independently
    // recover its length from the endpoints and the explicit measurement axis.
    entities.push(entity('DIMENSION',handle(firstEntity+index),'31','CEDGE_DRAFT')+pair(100,'AcDbDimension')+pair(2,name)
      +point(10,b)+point(11,midpoint)+pair(70,32)+pair(1,'<>')+pair(3,'STANDARD')+pair(42,length)
      +pair(100,'AcDbAlignedDimension')+point(13,start)+point(14,end)+pair(50,angle)+pair(100,'AcDbRotatedDimension'));
  }
  const tables=pair(0,'TABLE')+pair(2,'BLOCK_RECORD')+pair(5,'30')+pair(100,'AcDbSymbolTable')+pair(70,blockRecords.length)+blockRecords.join('')+pair(0,'ENDTAB');
  return { entities,tables,blocks:pair(0,'SECTION')+pair(2,'BLOCKS')+blocks.join('')+pair(0,'ENDSEC') };
}
