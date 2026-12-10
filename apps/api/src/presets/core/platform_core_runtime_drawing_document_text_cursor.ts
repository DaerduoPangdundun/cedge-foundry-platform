import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {DrawingDocumentTextMatchError,PDF_TEXT_MATCH_LIMITS,type DrawingDocumentTextCursorPosition} from "./platform_core_runtime_drawing_document_text_contract.js";

const epochKey=randomBytes(32),namespace="native-text-matches";
function key():Buffer {
  const configured=process.env.PLATFORM_IDENTITY_SESSION_SECRET;
  return configured&&Buffer.byteLength(configured)>=32?createHmac("sha256",configured).update("pdf-native-text-matches-key.v1").digest():epochKey;
}
const validSha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const signature=(bindingSha256:string,body:string)=>{
  if(!validSha(bindingSha256))throw new DrawingDocumentTextMatchError("cursor_invalid","Native match cursor requires a server-owned exact binding.");
  return createHmac("sha256",key()).update(`${namespace}\0${bindingSha256}\0${body}`).digest();
};
const validPosition=(p:unknown):p is DrawingDocumentTextCursorPosition=>{
  if(!p||typeof p!=="object"||Array.isArray(p))return false;
  const o=p as Record<string,unknown>,names=Object.keys(o).sort().join(",");
  const prefix=o.prefix as Record<string,unknown>|undefined;
  return ["matchOrdinal,prefix,recordOrdinal","lineValueSha256,matchOrdinal,prefix,recordOrdinal"].includes(names)
    &&Number.isSafeInteger(o.recordOrdinal)&&Number(o.recordOrdinal)>=0&&Number.isSafeInteger(o.matchOrdinal)&&Number(o.matchOrdinal)>=0
    &&Number(o.matchOrdinal)<=PDF_TEXT_MATCH_LIMITS.decomposedCodePoints&&(o.lineValueSha256===undefined||validSha(o.lineValueSha256))
    &&(Number(o.matchOrdinal)===0||validSha(o.lineValueSha256))&&!!prefix&&Object.keys(prefix).sort().join(",")==="otherRecords,textCodePoints,textRecords"
    &&Object.values(prefix).every(v=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=10000000)
    &&Number(prefix.textRecords)+Number(prefix.otherRecords)===Number(o.recordOrdinal);
};
export function sealDrawingDocumentTextMatchCursor(bindingSha256:string,position:DrawingDocumentTextCursorPosition):string {
  if(!validPosition(position))throw new DrawingDocumentTextMatchError("cursor_invalid","Invalid bounded native-match continuation.");
  const body=Buffer.from(JSON.stringify({version:1,position})).toString("base64url");
  const token=Buffer.from(JSON.stringify({version:1,namespace,body,mac:signature(bindingSha256,body).toString("hex")})).toString("base64url");
  if(token.length>PDF_TEXT_MATCH_LIMITS.cursorBytes)throw new DrawingDocumentTextMatchError("cursor_invalid","Native match cursor exceeds its bounded metadata policy.");
  return token;
}
export function openDrawingDocumentTextMatchCursor(bindingSha256:string,token:string):DrawingDocumentTextCursorPosition {
  try {
    if(!token||token.length>PDF_TEXT_MATCH_LIMITS.cursorBytes||!/^[A-Za-z0-9_-]+$/u.test(token))throw new Error();
    const envelope=JSON.parse(Buffer.from(token,"base64url").toString("utf8")) as Record<string,unknown>;
    if(!envelope||Object.keys(envelope).sort().join(",")!=="body,mac,namespace,version"||envelope.version!==1||envelope.namespace!==namespace
      ||typeof envelope.body!=="string"||!/^[A-Za-z0-9_-]+$/u.test(envelope.body)||!validSha(envelope.mac))throw new Error();
    if(!timingSafeEqual(signature(bindingSha256,envelope.body),Buffer.from(envelope.mac,"hex")))throw new Error();
    const payload=JSON.parse(Buffer.from(envelope.body,"base64url").toString("utf8")) as Record<string,unknown>;
    if(!payload||Object.keys(payload).sort().join(",")!=="position,version"||payload.version!==1||!validPosition(payload.position))throw new Error();
    return payload.position;
  } catch {throw new DrawingDocumentTextMatchError("cursor_invalid","Invalid or expired native-text-matches cursor; restart against the same authorized index.");}
}
