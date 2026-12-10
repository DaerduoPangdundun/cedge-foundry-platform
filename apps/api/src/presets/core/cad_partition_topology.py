"""Source geometry partition for visual review only. Engineering quantities stay native."""
import collections,hashlib,json,math,re,struct
from shapely.geometry import LineString,Polygon,Point,box,mapping,shape
from shapely.ops import polygonize,unary_union
from cad_native_wall_evidence import wall_source_segments

def encoded(value):return json.dumps(value,ensure_ascii=False,separators=(",",":"),sort_keys=True)
def digest(value):
    # Hash typed values and IEEE-754 numbers, not Python/JavaScript JSON spellings.
    # In particular, a Node round trip changes 0.0 to 0 without changing geometry.
    def canonical(v):
        if v is None:return ['null']
        if isinstance(v,bool):return ['bool',v]
        if isinstance(v,(int,float)):
            number=float(v)
            if not math.isfinite(number):raise ValueError('non-finite review digest input')
            return ['number',struct.pack('>d',0. if number==0 else number).hex()]
        if isinstance(v,str):return ['string',v]
        if isinstance(v,list) or isinstance(v,tuple):return ['array',[canonical(x) for x in v]]
        if isinstance(v,dict):return ['object',[[str(k),canonical(x)] for k,x in sorted(v.items())]]
        raise ValueError('unsupported review digest input')
    return hashlib.sha256(encoded(canonical(value)).encode()).hexdigest()
def bbox(row):
    try:
        b=[float(row[k]) for k in ['bboxMinX','bboxMinY','bboxMaxX','bboxMaxY']]
        if all(math.isfinite(v) for v in b) and b[0]<=b[2] and b[1]<=b[3]:return b
    except (KeyError,TypeError,ValueError):pass
    return None


def union_intervals(intervals, tolerance=1e-7):
    result=[]
    for lo,hi in sorted(intervals):
        if not result or lo>result[-1][1]+tolerance:result.append([lo,hi])
        else:result[-1][1]=max(result[-1][1],hi)
    return result

def wall_model(rows, extent):
    span=extent[2]-extent[0];lines=[]
    native=wall_source_segments(rows)
    for r in native['segments']:
        a,b=r['start'],r['end']
        if abs(a[0]-b[0])<1e-6:axis,c,lo,hi='v',(a[0]+b[0])/2,min(a[1],b[1]),max(a[1],b[1])
        elif abs(a[1]-b[1])<1e-6:axis,c,lo,hi='h',(a[1]+b[1])/2,min(a[0],b[0]),max(a[0],b[0])
        else:
            native['unsupported'].append({'handle':r['handle'],'segmentId':r['id'],'reason':'diagonal_pairing_not_implemented'})
            continue
        lines.append({'axis':axis,'c':c,'lo':lo,'hi':hi,'handle':r['handle'],'segmentId':r['id']})
    pairs=[];support=collections.defaultdict(float)
    for i,a in enumerate(lines):
        for b in lines[i+1:]:
            distance=abs(a['c']-b['c']);lo=max(a['lo'],b['lo']);hi=min(a['hi'],b['hi'])
            if a['axis']!=b['axis'] or not span*.001<distance<span*.015 or hi-lo<span*.005:continue
            width=round(distance,3);support[width]+=hi-lo
            pairs.append({'axis':a['axis'],'c':(a['c']+b['c'])/2,'lo':lo,'hi':hi,'width':width,'handles':[a['handle'],b['handle']],
                          'segmentIds':[a['segmentId'],b['segmentId']]})
    modes=[w for w,_ in sorted(support.items(),key=lambda item:-item[1])[:2]]
    grouped=collections.defaultdict(list)
    for p in pairs:
        if p['width'] in modes:grouped[(p['axis'],round(p['c'],5))].append(p)
    walls=[];partition=[];closures=[]
    for (axis,c),group in sorted(grouped.items()):
        for lo,hi in union_intervals([(p['lo'],p['hi']) for p in group]):
            evidence=sorted({h for p in group if p['hi']>lo+1e-7 and p['lo']<hi-1e-7 for h in p['handles']})
            walls.append({'kind':'paired_wall_span_candidate','axis':axis,'coordinate':c,'range':[lo,hi],
                          'sourceLength':hi-lo,'handles':evidence,'widthModes':sorted({p['width'] for p in group}),
                          'segmentIds':sorted({s for p in group if p['hi']>lo+1e-7 and p['lo']<hi-1e-7 for s in p['segmentIds']}),
                          'quantityMeaning':'overlapping paired native wall-face centreline, source units; not complete installed wall length'})
        low=min(p['lo'] for p in group);high=max(p['hi'] for p in group)
        if high-low<span*.025:continue
        # Near-exterior wall faces are not extra room boundaries.
        exterior=(extent[0],extent[2]) if axis=='v' else (extent[1],extent[3])
        if min(abs(c-v) for v in exterior)<max(modes)*1.2:continue
        partition.append({'axis':axis,'c':c,'lo':low,'hi':high,'handles':sorted({h for p in group for h in p['handles']})})
    # Administrative closure only: extend interrupted collinear wall axes to
    # the next supported perpendicular boundary. Never add these to quantities.
    supports={'v':sorted([extent[0],extent[2]]+[p['c'] for p in partition if p['axis']=='v']),
              'h':sorted([extent[1],extent[3]]+[p['c'] for p in partition if p['axis']=='h'])}
    boundaries=[]
    for p in partition:
        candidates=supports['h' if p['axis']=='v' else 'v']
        near_low=[v for v in candidates if v<=p['lo']+max(modes) and abs(v-p['lo'])<span*.075]
        near_high=[v for v in candidates if v>=p['hi']-max(modes) and abs(v-p['hi'])<span*.075]
        lo=max(near_low) if near_low else p['lo'];hi=min(near_high) if near_high else p['hi']
        a,b=([p['c'],lo],[p['c'],hi]) if p['axis']=='v' else ([lo,p['c']],[hi,p['c']])
        boundaries.append(LineString([a,b]));closures.append({**p,'partitionRange':[lo,hi],'virtual':True,'quantityContribution':0})
    # Rounded endpoints stabilize the planar partition; native measurements are untouched.
    linework=[LineString([(round(x,5),round(y,5)) for x,y in line.coords]) for line in boundaries]
    linework+=list(box(*[round(v,5) for v in extent]).boundary.geoms) if hasattr(box(*extent).boundary,'geoms') else [box(*[round(v,5) for v in extent]).boundary]
    faces=[p for p in polygonize(unary_union(linework)) if p.area>(span*.02)**2]
    faces=sorted(faces,key=lambda p:(round(p.centroid.y,3),p.centroid.x))
    coverage=[]
    for edge in native['segments']:
        a,b=edge['start'],edge['end'];axis=1 if abs(a[0]-b[0])<1e-6 else 0
        paired=[]
        for wall in walls:
            if edge['id'] not in wall['segmentIds']:continue
            lo=max(min(a[axis],b[axis]),wall['range'][0]);hi=min(max(a[axis],b[axis]),wall['range'][1])
            if hi>lo:paired.append([lo,hi])
        length=math.fsum(hi-lo for lo,hi in union_intervals(paired))
        coverage.append({'segmentId':edge['id'],'handle':edge['handle'],'entityType':edge['entityType'],
                         'sourceLength':edge['sourceLength'],'pairedFaceLength':length,'unpairedSourceLength':max(0,edge['sourceLength']-length)})
    return {'wallThicknessModes':modes,'widthSupport':dict(support),'pairedSpans':walls,'partitionClosures':closures,
            'sourceGeometry':native,'faceCoverage':coverage},faces

def outline_components(rows, sha):
    lines=[];source=[]
    for r in rows:
        if 'FURNITURE' not in r['layer'].upper() or r['entityType']!='LINE':continue
        g=json.loads(r['geometryJson']);a,b=[tuple(round(v,7) for v in g[k][:2]) for k in ['start','end']]
        line=LineString([a,b]);lines.append(line);source.append((r,line))
    polygons=list(polygonize(unary_union(lines)));components=[]
    for p in polygons:
        outer=Polygon(p.exterior);bb=outer.bounds;area=outer.area
        oriented=outer.minimum_rotated_rectangle
        if area<.25 or area/max(oriented.area,1e-12)<.78:continue
        handles=sorted(r['handle'] for r,line in source if outer.boundary.buffer(2e-6).covers(line))
        if len(handles)<3:continue
        cid='C-'+digest({'source':sha,'handles':handles,'ring':list(outer.exterior.coords)})[:16]
        inside=[r['handle'] for r in rows if r['layer']=='FURNITURE F 1 100' and bbox(r) and outer.buffer(2e-6).covers(box(*bbox(r)))]
        components.append({'id':cid,'kind':'closed_furniture_outline','bounds':list(bb),'polygon':mapping(outer),
                           'handles':handles,'associatedContainedHandles':inside,'sourceOuterArea':area,
                           'shapeFamily':sorted(round(math.dist(a,b),4) for a,b in list(zip(oriented.exterior.coords,list(oriented.exterior.coords)[1:]))[:2]),'classification':'unknown'})
    for r in rows:
        if r['layer']!='DOOR WINDOW 1 100' or r['entityType']!='ELLIPSE':continue
        g=json.loads(r['geometryJson']);radius=math.sqrt(sum(v*v for v in g['majorAxis']));sweep=(g['endParam']-g['startParam'])%math.tau
        if radius<.4 or not .8<g['ratio']<=1.00001 or not 1.2<sweep<1.8:continue
        cid='C-'+digest({'source':sha,'handle':r['handle'],'geometry':g})[:16]
        components.append({'id':cid,'kind':'opening_arc_candidate','bounds':bbox(r),'handles':[r['handle']],
                           'associatedContainedHandles':[],'radius':radius,'sweep':sweep,'classification':'unknown'})
    components=sorted(components,key=lambda c:(c['bounds'][1],c['bounds'][0],c['id']))
    for i,c in enumerate(components,1):c['displayId']=f'C{i:03d}'
    return components

def center(b):return [(b[0]+b[2])/2,(b[1]+b[3])/2]

def ownership(components, regions, rows):
    region_shapes={r['id']:shape(r['polygon']) for r in regions};owners={};tracking=[]
    for c in components:
        cb=box(*c['bounds']);point=Point(center(c['bounds']))
        touched=[r for r,p in region_shapes.items() if p.intersection(cb).area>1e-7]
        if not touched:touched=[min(region_shapes,key=lambda k:region_shapes[k].distance(point))]
        owner=max(touched,key=lambda k:(region_shapes[k].intersection(cb).area,-regions.index(next(r for r in regions if r['id']==k))))
        c['owner']=owner;c['touchedRegions']=touched
        tracking.append({'componentId':c['id'],'displayId':c['displayId'],'owner':owner,'touchedRegions':touched,
                         'nativeHandles':c['handles'],'mergeKey':'sourceSha256 + stable component id; never shape/type alone'})
    # Closed outline ownership carries its interior annotations/parts together.
    candidates=sorted([c for c in components if c['kind']=='closed_furniture_outline'],key=lambda c:-c['sourceOuterArea'])
    membership={}
    for c in candidates:
        for h in c['handles']+c['associatedContainedHandles']:membership.setdefault(h,c['owner'])
    for c in components:
        for h in c['handles']:membership.setdefault(h,c['owner'])
    for r in rows:
        if r['handle'] in membership:owners[r['handle']]=membership[r['handle']];continue
        pt=Point(center(bbox(r)));hits=[k for k,p in region_shapes.items() if p.covers(pt)]
        owners[r['handle']]=sorted(hits)[0] if hits else min(region_shapes,key=lambda k:region_shapes[k].distance(pt))
    return owners,tracking

def partition_rooms(rows, extent, faces):
    if not faces:raise ValueError('No room hypotheses; do not fall back silently to a grid')
    # Long upper circulation face is split at gaps between furniture groups,
    # not through individual symbols. Other faces retain their wall boundaries.
    corridor=max(faces,key=lambda p:(p.bounds[2]-p.bounds[0])/(p.bounds[3]-p.bounds[1]))
    if (corridor.bounds[2]-corridor.bounds[0])<.8*(extent[2]-extent[0]):raise ValueError('No supported circulation band')
    if corridor.area/box(*corridor.bounds).area<.95:raise ValueError('Circulation face swallowed an adjacent room; inspect short wall-face evidence')
    intervals=[(bbox(r)[0],bbox(r)[2]) for r in rows if r['layer']=='FURNITURE F 1 100' and bbox(r) and corridor.covers(Point(center(bbox(r))))]
    groups=union_intervals(intervals,tolerance=(extent[2]-extent[0])*.0125)
    cuts=[extent[0]]+[(a[1]+b[0])/2 for a,b in zip(groups,groups[1:])]+[extent[2]]
    regular=sorted([p for p in faces if p!=corridor],key=lambda p:(p.centroid.x,p.centroid.y))
    regions=[]
    for p in regular:regions.append({'id':f'R{len(regions)+1:02d}','kind':'wall_bounded_space_candidate','polygon':mapping(p),'bounds':list(p.bounds)})
    for lo,hi in zip(cuts,cuts[1:]):
        p=corridor.intersection(box(lo,extent[1],hi,extent[3]))
        if p.is_empty:continue
        regions.append({'id':f'R{len(regions)+1:02d}','kind':'circulation_furniture_group','polygon':mapping(p),'bounds':list(p.bounds)})
    return regions,{'circulationPolygon':mapping(corridor),'furnitureProjectionGroups':groups,'cuts':cuts}
