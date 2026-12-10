import {cadReviewMeasurements, type CadReviewDocument} from "#shared/applications";
const encoder=new TextEncoder();
type CadWorkbookProfile="cad_building_full";
const workbookLimits=(profile?:CadWorkbookProfile)=>{
  if(profile!==undefined&&profile!=="cad_building_full")throw new Error("Invalid workbook export profile.");
  return profile==="cad_building_full"
    ? {sheets:32,rows:50000,cells:1_000_000,characters:32_000_000,bytes:96*1024*1024}
    : {sheets:8,rows:10000,cells:60000,characters:2_000_000,bytes:16*1024*1024};
};
const xml=(value:unknown)=>String(value??"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu,"").replace(/[&<>"']/gu,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[c]!).replace(/\r/gu,"&#13;");
function crc32(bytes:Uint8Array){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^(crc&1 ? 0xedb88320 : 0);}return (crc^0xffffffff)>>>0;}
function concat(parts:Uint8Array[]):Uint8Array<ArrayBuffer>{const result=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));let offset=0;for(const part of parts){result.set(part,offset);offset+=part.length;}return result;}
/** Uncompressed OOXML ZIP. Small review workbooks need no additional client dependency or compression worker. */
function zip(files:Array<{name:string;content:string}>,byteLimit:number){const chunks:Uint8Array[]=[],directory:Uint8Array[]=[];let offset=0;
  for(const file of files){const name=encoder.encode(file.name),data=encoder.encode(file.content);
    if(offset+data.length+name.length*2+76+directory.reduce((sum,part)=>sum+part.length,0)+22>byteLimit)throw new Error("Workbook exceeds export limits.");
    const crc=crc32(data),header=new Uint8Array(30+name.length),view=new DataView(header.buffer);
    view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x800,true);view.setUint32(14,crc,true);view.setUint32(18,data.length,true);view.setUint32(22,data.length,true);view.setUint16(26,name.length,true);header.set(name,30);
    const central=new Uint8Array(46+name.length),cv=new DataView(central.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);central.set(name,46);
    chunks.push(header,data);directory.push(central);offset+=header.length+data.length;
  }
  const central=concat(directory),end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,central.length,true);ev.setUint32(16,offset,true);
  return concat([...chunks,central,end]);
}
export function cadReviewWorkbook(sheets:Array<{name:string;rows:Array<Array<string|number|null>>;readableTable?:boolean}>,exportProfile?:CadWorkbookProfile):Uint8Array<ArrayBuffer>{
  const limits=workbookLimits(exportProfile);
  const names=new Set<string>();
  if(!sheets.length||sheets.length>limits.sheets||sheets.some(sheet=>{
    const name=sheet.name.toLowerCase(),duplicate=names.has(name);names.add(name);
    return !sheet.name.trim()||sheet.name.length>31||/[\\/*?:[\]\u0000-\u001f]/u.test(sheet.name)||sheet.name.startsWith("'")||sheet.name.endsWith("'")||duplicate||sheet.rows.length>limits.rows
      ||sheet.rows.some(row=>row.length>16384||row.some(cell=>typeof cell==="string"&&cell.length>32767||typeof cell==="number"&&!Number.isFinite(cell)));
  })
    ||sheets.reduce((total,sheet)=>total+sheet.rows.reduce((sum,row)=>sum+row.length,0),0)>limits.cells)throw new Error("Workbook exceeds export limits.");
  if(exportProfile){
    // Charge escaped UTF-8 and a conservative OOXML/ZIP overhead before
    // constructing worksheet XML or running CRC over large byte arrays.
    let estimate=65536;
    for(const sheet of sheets){
      estimate+=32768+128*Math.max(0,...sheet.rows.map(row=>row.length))+64*sheet.rows.length;
      for(const row of sheet.rows)for(const cell of row){
        estimate+=128+encoder.encode(xml(cell)).byteLength;
        if(estimate>limits.bytes)throw new Error("Workbook exceeds export limits.");
      }
    }
  }
  const readable=sheets.some(sheet=>sheet.readableTable===true);
  const files=[{name:"[Content_Types].xml",content:`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}${readable?'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>':""}</Types>`},
    {name:"_rels/.rels",content:'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
    {name:"xl/workbook.xml",content:`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet,i)=>`<sheet name="${xml(sheet.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`},
    {name:"xl/_rels/workbook.xml.rels",content:`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")}${readable?'<Relationship Id="rIdStyle" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>':""}</Relationships>`}];
  if(readable)files.push({name:"xl/styles.xml",content:'<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.######"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF174A73"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'});
  const column=(index:number)=>{let result="",n=index+1;while(n){n--;result=String.fromCharCode(65+n%26)+result;n=Math.floor(n/26);}return result;};
  sheets.forEach((sheet,i)=>{
    const styled=sheet.readableTable===true,count=Math.max(0,...sheet.rows.map(row=>row.length)),sample=sheet.rows.slice(0,101);
    const widths=styled?Array.from({length:count},(_,c)=>Math.max(10,Math.min(50,2+Math.max(0,...sample.map(row=>[...String(row[c]??"").slice(0,100)].reduce((n,char)=>n+(char.codePointAt(0)!>255?2:1),0)))))):[];
    const frozen=Math.min(3,Math.max(1,count-1)),topLeft=column(frozen)+"2";
    const layout=styled?`<sheetViews><sheetView workbookViewId="0"><pane xSplit="${frozen}" ySplit="1" topLeftCell="${topLeft}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((width,c)=>`<col min="${c+1}" max="${c+1}" width="${width}" customWidth="1"/>`).join("")}</cols>`:"";
    files.push({name:`xl/worksheets/sheet${i+1}.xml`,content:`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${layout}<sheetData>${sheet.rows.map((row,r)=>`<row r="${r+1}"${styled&&r===0?' ht="32" customHeight="1"':""}>${row.map((value,c)=>{
      const numeric=typeof value==="number"&&Number.isFinite(value),style=styled?(r===0?' s="1"':numeric?' s="2"':""):"";
      return value===null?`<c r="${column(c)}${r+1}"/>`:numeric?`<c r="${column(c)}${r+1}"${style}><v>${value}</v></c>`:`<c r="${column(c)}${r+1}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join("")}</row>`).join("")}</sheetData></worksheet>`});
  });
  const bytes=zip(files,limits.bytes);if(bytes.byteLength>limits.bytes)throw new Error("Workbook exceeds export limits.");return bytes;
}
export function cadReviewWorkbookRows(doc:CadReviewDocument):Array<Array<string|number|null>>{return [["mark_id","category","kind","review_quantity","review_unit","quantity_basis","quantity_eligible","hidden","text","tags","source_sha256","basis","native_quantity","native_unit","source_result_id","source_result_sha256","source_row_id","source_handle","geometry_result_id","geometry_result_sha256","geometry_row_id","page_number","page_fingerprint","source_fingerprint"],
  ...cadReviewMeasurements(doc).map(row=>[row.markId,row.categoryName,row.kind,row.quantity,row.unit,row.quantityBasis,String(row.quantityEligible),String(row.hidden),row.text,row.tags.join("; "),row.sourceSha256,row.basis,
    row.source?.nativeQuantity??null,row.source?.nativeUnit??"",row.source?.resultId??"",row.source?.resultSha256??"",row.source?.rowId??"",row.source?.handle??"",row.source?.geometryResultId??"",row.source?.geometryResultSha256??"",row.source?.geometryRowId??"",doc.coordinateFrame?.pageNumber??null,doc.coordinateFrame?.pageFingerprint??"",row.sourceFingerprint])];}
/** Complete review table, including hidden marks and exact immutable native quantities; CSV formula protection is explicit. */
export function cadReviewCsv(doc:CadReviewDocument):string{return "\uFEFF"+cadReviewWorkbookRows(doc).map(row=>row.map(value=>{const text=String(value??"");return '"'+(/^[=+@\-]/u.test(text) ? "'" : "")+text.replace(/"/gu,'""')+'"';}).join(",")).join("\r\n");}
/** The bridge accepts exact source CSV or explicitly typed cells; text is never inferred as a number or formula. */
export function cadReviewWorkbookRequest(value:unknown):{fileName:string;sheets:Array<{name:string;rows:Array<Array<string|number|null>>;readableTable?:true}>;exportProfile?:CadWorkbookProfile}{
  const fail=():never=>{throw new Error("Invalid workbook export.");};
  const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==="object"&&!Array.isArray(v);
  if(!object(value)||!Object.hasOwn(value,"fileName")||!Object.hasOwn(value,"sheets"))return fail();
  const exportProfile=value.exportProfile;
  if(exportProfile!==undefined&&exportProfile!=="cad_building_full"||Object.keys(value).length!==(Object.hasOwn(value,"exportProfile")?3:2))return fail();
  const limits=workbookLimits(exportProfile);
  const fileName=value.fileName;
  if(typeof fileName!=="string"||fileName.length>120||!/^[^/\\<>:"|?*\u0000-\u001f]+\.xlsx$/u.test(fileName)
    ||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:[. ]|$)/iu.test(fileName)
    ||!Array.isArray(value.sheets)||!value.sheets.length||value.sheets.length>limits.sheets)return fail();
  let serialized:string|undefined;try{serialized=JSON.stringify(value);}catch{return fail();}
  if(!serialized||serialized.length>limits.characters)return fail();
  let cells=0;
  const sheets=Array.from(value.sheets,(sheet:unknown)=>{
    if(!object(sheet)||Object.keys(sheet).length!==2||!Object.hasOwn(sheet,"name")||typeof sheet.name!=="string")return fail();
    const hasCsv=Object.hasOwn(sheet,"csv"),hasRows=Object.hasOwn(sheet,"rows");
    if(hasCsv===hasRows||exportProfile!==undefined&&hasCsv)return fail();
    let rows:Array<Array<string|number|null>>;
    if(hasCsv){if(typeof sheet.csv!=="string")return fail();rows=cadCsvRows(sheet.csv);}
    else{
      if(!Array.isArray(sheet.rows)||sheet.rows.length>limits.rows)return fail();
      rows=Array.from(sheet.rows,(row:unknown)=>{
        if(!Array.isArray(row))return fail();
        return Array.from(row,(cell:unknown)=>{
          if(cell===null||typeof cell==="string"&&cell.length<=32767||typeof cell==="number"&&Number.isFinite(cell))return cell;
          return fail();
        });
      });
    }
    if(rows.length>limits.rows||rows.some(row=>row.length>16384)||(cells+=rows.reduce((sum,row)=>sum+row.length,0))>limits.cells)return fail();
    return{name:sheet.name,rows,...(!hasCsv?{readableTable:true as const}:{})};
  });
  return{fileName,sheets,...(exportProfile?{exportProfile}:{})};
}
export function cadCsvRows(csv:string):string[][]{const rows:string[][]=[];let row:string[]=[],cell="",quoted=false;const value=csv.replace(/^\uFEFF/u,"");
  for(let i=0;i<value.length;i++){const c=value[i]!;if(c==='"'){if(quoted&&value[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===","&&!quoted){row.push(cell);cell="";}else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&value[i+1]==="\n")i++;row.push(cell);rows.push(row);row=[];cell="";}else cell+=c;}
  if(quoted)throw new Error("Invalid CSV table.");if(cell||row.length){row.push(cell);rows.push(row);}return rows;}
/** One-page annotated viewport PDF. The embedded JPEG is generated from the actual CAD canvas and overlays. */
export function cadReviewPdf(jpeg:Uint8Array,width:number,height:number,sourceSha256:string):Uint8Array<ArrayBuffer>{
  if(jpeg.length<3||jpeg[0]!==0xff||jpeg[1]!==0xd8||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0
    ||width>8192||height>8192||!(/^[a-f0-9]{64}$/u.test(sourceSha256)))throw new Error("Invalid drawing PDF image.");
  const w=842,h=595,ratio=Math.min((w-40)/width,(h-60)/height),dw=width*ratio,dh=height*ratio;
  const stream=`q ${dw.toFixed(4)} 0 0 ${dh.toFixed(4)} ${((w-dw)/2).toFixed(4)} ${((h-dh)/2+10).toFixed(4)} cm /Image1 Do Q\nBT /F1 8 Tf 20 18 Td (Cedge CAD review - current viewport - source SHA256 ${sourceSha256}) Tj ET`;
  const parts:Uint8Array[]=[encoder.encode("%PDF-1.4\n% Cedge CAD annotated review\n")],offsets=[0];let offset=parts[0]!.length;
  const add=(id:number,partsForObject:Uint8Array[])=>{offsets[id]=offset;const bytes=concat([encoder.encode(`${id} 0 obj\n`),...partsForObject,encoder.encode("\nendobj\n")]);parts.push(bytes);offset+=bytes.length;};
  add(1,[encoder.encode("<< /Type /Catalog /Pages 2 0 R >>")]);add(2,[encoder.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")]);
  add(3,[encoder.encode(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Image1 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R >>`)]);
  add(4,[encoder.encode(`<< /Type /XObject /Subtype /Image /Width ${Math.round(width)} /Height ${Math.round(height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),jpeg,encoder.encode("\nendstream")]);
  add(5,[encoder.encode(`<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}\nendstream`)]);add(6,[encoder.encode("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")]);
  parts.push(encoder.encode(`xref\n0 7\n0000000000 65535 f \n${offsets.slice(1).map(value=>String(value).padStart(10,"0")+" 00000 n \n").join("")}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`));return concat(parts);
}
export function cadReviewDownload(bytes:Uint8Array<ArrayBuffer>,fileName:string,mimeType:string):{url:string;fileName:string}{
  const url=URL.createObjectURL(new Blob([bytes],{type:mimeType})),anchor=document.createElement("a");anchor.href=url;anchor.download=fileName;anchor.hidden=true;document.body.append(anchor);anchor.click();anchor.remove();return {url,fileName};
}
export async function cadReviewCapture(stage:HTMLElement,canvas:HTMLCanvasElement,view:{x:number;y:number;scale:number},rendered:{x:number;y:number;scale:number},sourceSha256:string):Promise<Uint8Array<ArrayBuffer>>{
  if(canvas.dataset.renderStatus!=="settled")throw new Error("Wait for the drawing to finish rendering before exporting.");
  const width=stage.clientWidth,height=stage.clientHeight;if(width<=0||height<=0||width>4096||height>4096)throw new Error("Invalid drawing export viewport.");
  const result=document.createElement("canvas");result.width=width*2;result.height=height*2;const context=result.getContext("2d");if(!context)throw new Error("Drawing export is unavailable.");
  context.scale(2,2);context.fillStyle="#fff";context.fillRect(0,0,width,height);
  const paddingX=Number(canvas.dataset.bufferPaddingX??0),paddingY=Number(canvas.dataset.bufferPaddingY??0),paintedWidth=Number(canvas.dataset.viewportWidth??width)+paddingX*2,paintedHeight=Number(canvas.dataset.viewportHeight??height)+paddingY*2;
  const scale=view.scale/rendered.scale,x=view.x-rendered.x*scale,y=view.y-rendered.y*scale;
  context.save();context.translate(x,y);context.scale(scale,scale);context.drawImage(canvas,-paddingX,-paddingY,paintedWidth,paintedHeight);context.restore();
  const overlays=[...stage.querySelectorAll<SVGSVGElement>(".agent-studio-editor__cad-annotation-paths,.cad-review-overlay")].map(svg=>{const copy=svg.cloneNode(true) as SVGSVGElement;copy.querySelectorAll('[data-review-transient="true"]').forEach(node=>node.remove());copy.setAttribute("xmlns","http://www.w3.org/2000/svg");copy.setAttribute("width",String(width));copy.setAttribute("height",String(height));return new XMLSerializer().serializeToString(copy);});
  for(const svg of overlays){const url=URL.createObjectURL(new Blob([svg],{type:"image/svg+xml"}));try{const image=new Image();await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error("Annotation export failed."));image.src=url;});context.drawImage(image,0,0,width,height);}finally{URL.revokeObjectURL(url);}}
  const jpeg=await new Promise<Blob>((resolve,reject)=>result.toBlob(blob=>blob ? resolve(blob) : reject(new Error("Drawing export failed.")),"image/jpeg",.94));
  return cadReviewPdf(new Uint8Array(await jpeg.arrayBuffer()),result.width,result.height,sourceSha256);
}
