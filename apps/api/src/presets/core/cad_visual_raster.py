"""Whole-source review raster. Native parser values remain the quantity authority."""
import sys,json,math,html,base64,hashlib
import fitz
from cad_visual_geometry import geometry_paths,point
raw=sys.stdin.buffer.read(8*1024*1024+1)
if len(raw)>8*1024*1024:raise ValueError('raster input budget')
request=json.loads(raw);entities=request['entities'];texts=request['texts']
if len(entities)>12000 or len(texts)>2000:raise ValueError('record budget')
parts=[];points=[];skipped=[];text_entities=0
text_handles={str(t.get('handle','')) for t in texts}
colors=['#263648','#257078','#8b6842','#64568b','#50835c']
layers=sorted({str(r.get('layer','')) for r in entities});palette={layer:colors[i%len(colors)] for i,layer in enumerate(layers)}
for entity in entities:
    try:
        if entity.get('entityType') in ['TEXT','MTEXT','ATTRIB','ATTDEF'] and str(entity.get('handle','')) in text_handles:
            text_entities+=1;continue
        paths=geometry_paths(entity)
        if not paths or not any(len(path)>1 for path in paths):raise ValueError('empty display path')
        parts.extend((path,palette[str(entity.get('layer',''))]) for path in paths if len(path)>1)
        points.extend(point(p) for path in paths for p in path)
    except (KeyError,ValueError,TypeError,IndexError,OverflowError):skipped.append(str(entity.get('handle','')))
if len(parts)<2:raise ValueError('insufficient native geometry for a review raster')
prepared_texts=[]
for t in texts:
    try:
        p=point([float(t['insertX']),float(t['insertY'])]);text=str(t.get('plainText') or t.get('text') or '')[:240]
        if text.strip():prepared_texts.append((p,text));points.append(p)
    except (KeyError,TypeError,ValueError):continue
xs=[p[0] for p in points];ys=[p[1] for p in points];left,right,bottom,top=min(xs),max(xs),min(ys),max(ys)
span=max(right-left,top-bottom)
if not math.isfinite(span) or span<=0:raise ValueError('source extent')
scale=min(1500/max(right-left,span*.01),900/max(top-bottom,span*.01));height=max(240,min(1000,math.ceil((top-bottom)*scale+100)))
def xy(p):return [50+(p[0]-left)*scale,50+(top-p[1])*scale]
svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="{height}"><rect width="1600" height="{height}" fill="white"/>']
for path,color in parts:svg.append('<polyline fill="none" stroke="'+color+'" stroke-width="1" points="'+' '.join(','.join(str(v) for v in xy(p)) for p in path)+'"/>')
drawn_text=0
for p,text in prepared_texts:
    x,y=xy(p);svg.append(f'<text x="{x}" y="{y}" font-family="sans-serif" font-size="11" fill="#071426">{html.escape(text)}</text>');drawn_text+=1
svg.append('</svg>');doc=fitz.open(stream=''.join(svg).encode(),filetype='svg');png=doc[0].get_pixmap(alpha=False).tobytes('png')
if len(png)>2*1024*1024:raise ValueError('raster byte budget')
sys.stdout.write(json.dumps({'ok':True,'pngBase64':base64.b64encode(png).decode(),'sha256':hashlib.sha256(png).hexdigest(),
 'width':1600,'height':height,'renderedEntities':len(entities)-len(skipped)-text_entities,'entityTextRows':text_entities,
 'skippedEntities':len(skipped),'skippedHandles':skipped,'renderedTexts':drawn_text,
 'completeDrawing':request.get('completeDrawing') is True and not skipped and drawn_text==len(texts),
 'skippedTextRows':len(texts)-drawn_text,'sourceExtent':[left,bottom,right,top],'renderer':'pymupdf:'+fitz.VersionBind}))
