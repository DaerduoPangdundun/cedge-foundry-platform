"""Source-pinned visual partitions. This worker never calculates installation quantities."""
import copy,json,math,sys,html,base64,hashlib
from shapely.geometry import Polygon,LineString,box,mapping,shape
from shapely.ops import polygonize,unary_union
from shapely.affinity import scale,translate
from cad_partition_topology import bbox,digest,wall_model,outline_components,partition_rooms,ownership
from cad_visual_geometry import geometry_paths
from shapely.strtree import STRtree

VERSION='cad-component-partition.v1'

def residual_components(rows,components,sha,transform):
    """Find unclaimed compound symbols by geometric connectivity, never by device-name templates."""
    covered={h for c in components for h in c['handles']+c['associatedContainedHandles']}
    entries=[]
    for r in rows:
        layer=r['layer'].upper()
        if r['handle'] in covered or any(w in layer for w in ['DIM','TEXT','ANNO','DEFPOINT','HATCH','GRID','AXIS','标注','標註']):continue
        try:
            paths=geometry_paths(r)
            lines=[LineString([transform(p)[:2] for p in path]) for path in paths if len(path)>=2]
            if lines:
                geometry=unary_union(lines)
                if not geometry.is_empty and all(math.isfinite(v) for v in geometry.bounds):
                    b=geometry.bounds
                    if max(b[2]-b[0],b[3]-b[1])<=8:entries.append((r,geometry))
        except (ValueError,KeyError,TypeError,IndexError):continue
    if not entries:return []
    tree=STRtree([g for _,g in entries]);parent=list(range(len(entries)))
    def find(i):
        while parent[i]!=i:parent[i]=parent[parent[i]];i=parent[i]
        return i
    for i,(_,g) in enumerate(entries):
        for j in tree.query(g,predicate='dwithin',distance=.01):
            a,b=find(i),find(int(j))
            if a!=b:parent[max(a,b)]=min(a,b)
    groups={}
    for i,entry in enumerate(entries):groups.setdefault(find(i),[]).append(entry)
    clusters=list(groups.values())
    # Disconnected equipment details may sit inside the envelope of a larger group.
    for big in sorted(clusters,key=len,reverse=True):
        if len(big)<32:continue
        envelope=box(*unary_union([g for _,g in big]).bounds)
        for small in clusters:
            if small is big or not small:continue
            bounds=box(*unary_union([g for _,g in small]).bounds)
            if bounds.area and envelope.intersection(bounds).area/bounds.area>.5:
                big.extend(small);small.clear()
    result=[]
    for group in clusters:
        kinds={r['entityType'] for r,_ in group}
        if len(group)<8 or len(group)>256 or not kinds.intersection({'ARC','CIRCLE','ELLIPSE','SPLINE'}):continue
        geometry=unary_union([g for _,g in group]);b=list(geometry.bounds)
        if max(b[2]-b[0],b[3]-b[1])>8 or min(b[2]-b[0],b[3]-b[1])<.08:continue
        handles=sorted(r['handle'] for r,_ in group)
        result.append({'id':'C-'+digest({'source':sha,'handles':handles,'kind':'compound_geometry_candidate'})[:16],
          'kind':'compound_geometry_candidate','bounds':b,'handles':handles,'associatedContainedHandles':[],
          'polygon':mapping(box(*b)),'classification':'unknown'})
    return result

def source_rows(request):
    sha=request['sourceSha256'];rows=request['entities']
    if len(sha)!=64 or any(c not in '0123456789abcdef' for c in sha) or not 1<=len(rows)<=12000:raise ValueError('source budget')
    if any(r.get('containerName')!='Model' or r.get('containerType')!='layout' for r in rows):raise ValueError('source model scope')
    if len({r['handle'] for r in rows})!=len(rows):raise ValueError('duplicate native handles')
    return sorted([r for r in rows if bbox(r)],key=lambda r:r['handle'])

def source_digest(rows):
    return digest([{k:r.get(k) for k in ['handle','entityType','layer','geometryJson']} for r in rows])

def build_plan(request):
    rows=source_rows(request);sha=request['sourceSha256'];bounds=[bbox(r) for r in rows]
    if not bounds:raise ValueError('no bounded native geometry')
    extent=[min(b[0] for b in bounds),min(b[1] for b in bounds),max(b[2] for b in bounds),max(b[3] for b in bounds)]
    span=max(extent[2]-extent[0],extent[3]-extent[1])
    if not math.isfinite(span) or span<=0:raise ValueError('native extent')
    # Normalize the review plane only; source measurements and coordinates stay intact.
    factor=24/span;left,bottom=extent[:2];normalized=[]
    def point(p):return [(p[0]-left)*factor,(p[1]-bottom)*factor,*p[2:]]
    for source in rows:
        r=copy.deepcopy(source);b=bbox(r)
        for key,value in zip(['bboxMinX','bboxMinY','bboxMaxX','bboxMaxY'],[(b[0]-left)*factor,(b[1]-bottom)*factor,(b[2]-left)*factor,(b[3]-bottom)*factor]):r[key]=value
        layer=r['layer'].upper()
        if 'FURNITURE' in layer or '家具' in layer:r['layer']='FURNITURE F 1 100'
        elif 'WALL' in layer or '墙' in layer or '牆' in layer:r['layer']='WALL 1 100'
        elif ('DOOR' in layer or '门' in layer or '門' in layer) and ('WINDOW' in layer or '窗' in layer):r['layer']='DOOR WINDOW 1 100'
        g=json.loads(r['geometryJson']);kind=r['entityType']
        if kind=='LINE':g['start']=point(g['start']);g['end']=point(g['end'])
        elif kind in ['LWPOLYLINE','POLYLINE']:
            g['points']=[{**p,'x':(p['x']-left)*factor,'y':(p['y']-bottom)*factor} if isinstance(p,dict) else point(p) for p in g['points']]
        elif kind=='ELLIPSE':g['center']=point(g['center']);g['majorAxis']=[v*factor for v in g['majorAxis']]
        r['geometryJson']=json.dumps(g);normalized.append(r)
    ne=[0,0,(extent[2]-left)*factor,(extent[3]-bottom)*factor]
    walls,faces=wall_model(normalized,ne);diagnostics=[]
    try:
        if not walls['pairedSpans'] or len(faces)<2:raise ValueError('no wall boundary evidence')
        regions,_=partition_rooms(normalized,ne,faces)
    except ValueError:
        regions=[{'id':'R01','kind':'component_context_no_verified_room_boundary','polygon':mapping(box(*ne)),'bounds':ne}]
        diagnostics.append('Wall-bounded rooms unresolved; review contexts are not asserted to be rooms.')
    if len(regions)>64:raise ValueError('region budget')
    components=outline_components(normalized,sha)
    components.extend(residual_components(rows,components,sha,point))
    for closed in walls['sourceGeometry']['closedOutlines']:
        r=next(r for r in normalized if r['handle']==closed['handle']);b=bbox(r)
        components.append({'id':'C-'+digest({'source':sha,'handle':r['handle'],'kind':'closed_structural_outline'})[:16],
          'kind':'closed_structural_outline','bounds':b,'handles':[r['handle']],'associatedContainedHandles':[],
          'polygon':mapping(box(*b)),'classification':'unknown'})
    if len(components)>256:raise ValueError('component budget')
    components.sort(key=lambda c:(c['bounds'][1],c['bounds'][0],c['id']))
    for i,c in enumerate(components,1):c['displayId']=f'C{i:03d}'
    owners,tracking=ownership(components,regions,normalized)
    by_handle={r['handle']:r for r in normalized}
    def world_bounds(b):return [b[0]/factor+left,b[1]/factor+bottom,b[2]/factor+left,b[3]/factor+bottom]
    plan_components=[]
    for c in components:
        loops=[]
        if c['kind']=='closed_furniture_outline':
            outer=shape(c['polygon']);lines=[]
            for h in c['associatedContainedHandles']:
                if h in c['handles'] or by_handle[h]['entityType']!='LINE':continue
                g=json.loads(by_handle[h]['geometryJson']);lines.append((h,LineString([g['start'][:2],g['end'][:2]])))
            for polygon in polygonize(unary_union([line for _,line in lines])):
                if outer.contains(polygon) and outer.boundary.distance(polygon)>1e-5:
                    handles=[h for h,line in lines if polygon.boundary.buffer(2e-6).covers(line)]
                    if len(handles)>=3:loops.append(sorted(handles))
        plan_components.append({'id':c['id'],'displayId':c['displayId'],'kind':c['kind'],'bounds':world_bounds(c['bounds']),
          'sourceHandles':c['handles'],'containedHandles':c['associatedContainedHandles'],'ownerRegionId':c['owner'],
          'touchedRegionIds':c['touchedRegions'],'nativeCues':{'closedInnerSymbolHandles':loops,'physicalUseConfirmed':False},
          'material':None,'specification':None,'engineeringQuantity':None,'quantityEligible':False})
    packets=[]
    for region in regions:
        owned=[c for c in plan_components if c['ownerRegionId']==region['id']]
        # A packet keeps complete components. Splitting never creates another quantity identity.
        for start in range(0,max(1,len(owned)),3):
            group=owned[start:start+3];rid=region['id'] if len(owned)<=3 else region['id']+'P'+str(start//3+1)
            base=world_bounds(region['bounds'])
            if len(owned)>3 and group:base=[min(c['bounds'][0] for c in group),min(c['bounds'][1] for c in group),max(c['bounds'][2] for c in group),max(c['bounds'][3] for c in group)]
            for c in group:
                b=c['bounds'];base=[min(base[0],b[0]),min(base[1],b[1]),max(base[2],b[2]),max(base[3],b[3])];c['ownerPacketId']=rid
            margin=span*.005;view=[base[0]-margin,base[1]-margin,base[2]+margin,base[3]+margin]
            packets.append({'id':rid,'baseRegionId':region['id'],'kind':region['kind'],'bounds':world_bounds(region['bounds']),
                            'viewBounds':view,'componentIds':[c['id'] for c in group]})
    if len(packets)>64:raise ValueError('packet budget')
    # Only native source measurements are exposed. Partition/closure geometry is not a quantity table.
    native_walls=[r for r in rows if 'WALL' in r['layer'].upper() or '墙' in r['layer'] or '牆' in r['layer']]
    plan={'version':VERSION,'sourceSha256':sha,'nativeGeometryDigest':source_digest(rows),'extent':extent,
          'regions':packets,'components':plan_components,'primitiveOwner':owners,'nativeGeometryRows':len(rows),
          'nativeWallSources':[{'handle':r['handle'],'entityType':r['entityType'],'nativeLength':r.get('length'),'nativeArea':r.get('area')} for r in native_walls],
          'virtualClosureQuantityIncluded':False,'roomBoundaryAuthority':'visual_partition_hypothesis',
          'wholeDrawingMaterialInventoryEstablished':False,'engineeringQuantityEligible':False,'diagnostics':diagnostics}
    plan['planDigest']=digest(plan)
    return plan

def packet(request):
    rows=source_rows(request);plan=request['plan'];rid=request['regionId']
    if plan.get('sourceSha256')!=request['sourceSha256'] or plan.get('nativeGeometryDigest')!=source_digest(rows):raise ValueError('foreign partition source')
    if plan.get('planDigest')!=digest({k:v for k,v in plan.items() if k!='planDigest'}):raise ValueError('partition digest changed')
    region=next((r for r in plan['regions'] if r['id']==rid),None)
    if region is None:raise ValueError('unknown partition')
    chosen=[c for c in plan['components'] if c['id'] in region['componentIds']]
    b=region['viewBounds'];width=1500/max(b[2]-b[0],1e-12);height=900/max(b[3]-b[1],1e-12);s=min(width,height)
    image_height=max(240,min(1000,math.ceil((b[3]-b[1])*s+100)))
    xy=lambda p:[50+(p[0]-b[0])*s,50+(b[3]-p[1])*s]
    image_width=max(240,min(1600,math.ceil((b[2]-b[0])*s+100)))
    svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{image_width}" height="{image_height}"><rect width="{image_width}" height="{image_height}" fill="white"/><defs><clipPath id="view"><rect x="49" y="49" width="{image_width-98}" height="{image_height-98}"/></clipPath></defs><g clip-path="url(#view)">']
    skipped=[];rendered=[]
    palette={'wall':'#547178','furniture':'#80613c','other':'#717e8a'}
    for r in rows:
        rb=bbox(r)
        if rb[2]<b[0] or rb[0]>b[2] or rb[3]<b[1] or rb[1]>b[3]:continue
        try:
            paths=geometry_paths(r);layer=r['layer'].upper();color=palette['wall' if 'WALL' in layer else 'furniture' if 'FURNITURE' in layer else 'other']
            for path in paths:
                points=' '.join(','.join(str(v) for v in xy(p)) for p in path)
                svg.append(f'<polyline points="{points}" fill="none" stroke="{color}" stroke-width="1"/>')
            rendered.append(r['handle'])
        except (KeyError,ValueError,TypeError,IndexError,OverflowError):skipped.append(r['handle'])
    svg.append('</g>');aliases=[];evidence_handles=set()
    for i,c in enumerate(chosen,1):
        local=f'K{i:02d}';cb=c['bounds'];x,y=xy([cb[0],cb[3]]);w,h=(cb[2]-cb[0])*s,(cb[3]-cb[1])*s
        if not b[0]<=cb[0]<=cb[2]<=b[2] or not b[1]<=cb[1]<=cb[3]<=b[3]:raise ValueError('partition clips owned component')
        svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="none" stroke="#942bbb" stroke-width="1.5"/><rect x="{x}" y="{y}" width="37" height="20" fill="white"/><text x="{x+2}" y="{y+15}" font-family="sans-serif" font-size="14" fill="#7c199e">{local}</text>')
        aliases.append({'id':local,'componentId':c['id'],'kind':c['kind'],'sourceHandles':c['sourceHandles'],'nativeCues':c['nativeCues'],'completeOutline':True})
        evidence_handles.update(c['sourceHandles']);evidence_handles.update(h for loop in c['nativeCues']['closedInnerSymbolHandles'] for h in loop)
    svg.append('</svg>')
    import fitz
    document=fitz.open(stream=''.join(svg).encode(),filetype='svg');png=document[0].get_pixmap(alpha=False).tobytes('png')
    evidence=[{k:r[k] for k in ['handle','entityType','layer','geometryJson','length','area'] if r.get(k) not in [None,'']} for r in rows if r['handle'] in evidence_handles]
    total_evidence=len(evidence)
    selected_handles=set()
    for c in chosen:
        if c['kind']!='compound_geometry_candidate':
            selected_handles.update(c['sourceHandles']);selected_handles.update(sum(c['nativeCues']['closedInnerSymbolHandles'],[]));continue
        groups={}
        for r in evidence:
            if r['handle'] in c['sourceHandles']:groups.setdefault(r['entityType'],[]).append(r['handle'])
        for index in range(8):
            for kind in sorted(groups):
                if index<len(groups[kind]) and len(selected_handles.intersection(c['sourceHandles']))<8:selected_handles.add(groups[kind][index])
    evidence=[r for r in evidence if r['handle'] in selected_handles]
    if len(json.dumps(evidence).encode())>28*1024:
        # Keep native outline cues for regular candidates and balanced witnesses for compound groups.
        required={h for c in chosen if c['kind']!='compound_geometry_candidate' for h in c['sourceHandles']+sum(c['nativeCues']['closedInnerSymbolHandles'],[])}
        evidence.sort(key=lambda r:(r['handle'] not in required,r['entityType'],r['handle']))
        selected=[];used=0
        for r in evidence:
            size=len(json.dumps(r).encode())
            if used+size<=28*1024:selected.append(r);used+=size
        evidence=selected
    if len(png)>2*1024*1024 or len(json.dumps(evidence).encode())>32*1024:raise ValueError('component packet budget')
    result={'sourceSha256':plan['sourceSha256'],'planDigest':plan['planDigest'],'regionId':rid,'candidates':aliases,
            'nativeEvidence':evidence,'nativeEvidenceComplete':len(evidence)==total_evidence,'nativeEvidenceTotalRows':total_evidence,
            'renderedSourceHandles':rendered,'skippedSourceHandles':skipped,
            'imageSha256':hashlib.sha256(png).hexdigest(),'pngBase64':base64.b64encode(png).decode(),
            'wholeDrawingInventoryEstablished':False,'quantityEligible':False}
    result['packetDigest']=digest({k:v for k,v in result.items() if k!='pngBase64'})
    return result

if __name__=='__main__':
    raw=sys.stdin.buffer.read(8*1024*1024+1)
    if len(raw)>8*1024*1024:raise ValueError('source input budget')
    request=json.loads(raw);operation=request.get('operation')
    value=build_plan(request) if operation=='plan' else packet(request) if operation=='packet' else None
    if value is None:raise ValueError('review operation')
    sys.stdout.write(json.dumps(value,ensure_ascii=False,separators=(',',':')))
