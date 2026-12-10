"""Native display paths. Sampled curves never authorize engineering measurements."""
import bisect,json,math

def point(value):
    if not isinstance(value,(list,tuple)) or len(value)<2:raise ValueError('source point')
    if any(isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or abs(v)>1e12 for v in value):raise ValueError('finite source point')
    return list(value[:2])

def geometry_paths(row):
    g=json.loads(row.get('geometryJson') or '{}');kind=g.get('type',row.get('entityType'))
    if kind=='LINE':return [[point(g['start']),point(g['end'])]]
    if kind in ['ARC','CIRCLE']:
        if g.get('extrusion',[0,0,1])!=[0,0,1]:raise ValueError('arc OCS projection required')
        c=point(g['center']);radius=g['radius']
        if not isinstance(radius,(int,float)) or not math.isfinite(radius) or not 0<radius<1e12:raise ValueError('source radius')
        start=math.radians(g.get('startAngle',0));sweep=math.radians((g['endAngle']-g.get('startAngle',0))%360) if kind=='ARC' else math.tau
        if not 0<sweep<=math.tau:raise ValueError('source arc sweep')
        return [[[c[0]+radius*math.cos(start+sweep*i/64),c[1]+radius*math.sin(start+sweep*i/64)] for i in range(65)]]
    if kind=='ELLIPSE':
        c=point(g['center']);a=g['majorAxis'];n=g.get('extrusion',[0,0,1]);ratio=g['ratio'];point(a);point(n)
        if len(a)!=3 or len(n)!=3 or not isinstance(ratio,(int,float)) or not math.isfinite(ratio) or not 0<ratio<=1:raise ValueError('ellipse axes')
        norm=math.sqrt(sum(v*v for v in n))
        if not norm:raise ValueError('ellipse normal')
        n=[v/norm for v in n];b=[(n[1]*a[2]-n[2]*a[1])*ratio,(n[2]*a[0]-n[0]*a[2])*ratio]
        start=g.get('startParam',0);end=g.get('endParam',math.tau)
        if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in [start,end]):raise ValueError('ellipse domain')
        sweep=end-start
        if sweep<=0:sweep+=math.tau
        if not 0<sweep<=math.tau+1e-8:raise ValueError('ellipse sweep')
        return [[[c[0]+a[0]*math.cos(start+sweep*i/64)+b[0]*math.sin(start+sweep*i/64),c[1]+a[1]*math.cos(start+sweep*i/64)+b[1]*math.sin(start+sweep*i/64)] for i in range(65)]]
    if kind in ['LWPOLYLINE','POLYLINE','LEADER']:
        if g.get('extrusion',[0,0,1])!=[0,0,1]:raise ValueError('polyline OCS projection required')
        pts=g['points']
        if not 2<=len(pts)<=4096:raise ValueError('polyline vertex budget')
        xy=lambda p:point([p['x'],p['y']]) if isinstance(p,dict) else point(p)
        count=len(pts) if g.get('closed') else len(pts)-1;result=[];bulges=g.get('bulges',[])
        for i in range(count):
            p,q=xy(pts[i]),xy(pts[(i+1)%len(pts)])
            bulge=pts[i].get('bulge',0) if isinstance(pts[i],dict) else bulges[i] if i<len(bulges) else 0
            if not isinstance(bulge,(int,float)) or not math.isfinite(bulge):raise ValueError('polyline bulge')
            if not bulge:result.append([p,q]);continue
            dx,dy=q[0]-p[0],q[1]-p[1];chord=math.hypot(dx,dy)
            if not chord:continue
            cx=(p[0]+q[0])/2-dy*(1-bulge*bulge)/(4*bulge);cy=(p[1]+q[1])/2+dx*(1-bulge*bulge)/(4*bulge)
            start=math.atan2(p[1]-cy,p[0]-cx);sweep=4*math.atan(bulge);radius=math.hypot(p[0]-cx,p[1]-cy)
            result.append([[cx+radius*math.cos(start+sweep*j/64),cy+radius*math.sin(start+sweep*j/64)] for j in range(65)])
        return result
    if kind=='SPLINE':
        degree=g['degree'];control=g['controlPoints'];knots=g['knots'];weights=g.get('weights') or [1.]*len(control)
        if not isinstance(degree,int) or not 1<=degree<=5 or not degree+1<=len(control)<=4096 or len(knots)!=len(control)+degree+1 or len(weights)!=len(control):raise ValueError('spline parameters')
        if any(not isinstance(v,(int,float)) or not math.isfinite(v) for v in [*knots,*weights]) or any(a>b for a,b in zip(knots,knots[1:])) or any(v<=0 for v in weights):raise ValueError('spline knots or weights')
        coeff=[[point(p)[0]*w,point(p)[1]*w,w] for p,w in zip(control,weights)];start,end=knots[degree],knots[-degree-1]
        if not start<end:raise ValueError('spline domain')
        path=[]
        for index in range(257):
            t=start+(end-start)*index/256;k=min(len(control)-1,max(degree,bisect.bisect_right(knots,t)-1));values=[list(coeff[k-degree+j]) for j in range(degree+1)]
            for level in range(1,degree+1):
                for j in range(degree,level-1,-1):
                    lo,hi=knots[k-degree+j],knots[k+1+j-level];fraction=(t-lo)/(hi-lo) if hi>lo else 0
                    values[j]=[(1-fraction)*a+fraction*b for a,b in zip(values[j-1],values[j])]
            x,y,w=values[degree]
            if abs(w)<1e-12:raise ValueError('spline denominator')
            path.append(point([x/w,y/w]))
        return [path]
    raise ValueError('unsupported display primitive')
