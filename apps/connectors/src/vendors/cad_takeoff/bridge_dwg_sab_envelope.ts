export const CAD_DWG_SAB_END_HEX=Object.freeze([
  "0E03456E640E026F660E0341534D0D0464617461",
  "0E03456E640E026F660E04414349530D0464617461"
]);
const signatures=[Buffer.from("ACIS BinaryFile"),Buffer.from("ASM BinaryFile4")];
const ends=CAD_DWG_SAB_END_HEX.map(hex=>Buffer.from(hex,"hex"));
/** Envelope only; native decoding still validates the full typed record graph. */
export function validCadDwgSabEnvelope(bytes:Buffer):boolean {
  return signatures.some(prefix=>bytes.length>=prefix.length&&bytes.subarray(0,prefix.length).equals(prefix))&&
    ends.some(end=>bytes.length>=15+end.length&&bytes.subarray(bytes.length-end.length).equals(end));
}
