const sha=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const fields=['kind','layout','profileIdentity','configurationSha256','wrapperSha256','producerSha256'];
/** Loaded provider identity only; no client DTO can select a producer. */
export function isSupportedCadReleaseIdentity(identity:Record<string,unknown>):boolean{
  if(!sha(identity.dwgreadSha256)||!sha(identity.dwg2dxfSha256))return false;
  if(identity.identityVersion===2)return identity.ac1018ProducerProfile===undefined;
  if(identity.identityVersion!==3)return false;
  const value=identity.ac1018ProducerProfile;
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const profile=value as Record<string,unknown>;
  return Object.keys(profile).length===fields.length&&fields.every(field=>Object.hasOwn(profile,field))
    &&profile.kind==='cad-ac1018-inline-producer.v1'&&profile.layout==='linux.fixed-producer-reader.v1'
    &&profile.profileIdentity==='f41d393690b7408183d1bcf1c0f40eec312fa1141271132457269690f5a87ec5'
    &&profile.wrapperSha256==='3f7ab2799ba19f29cac44d549b4a8bbc53248d3d4d3a89f986962384cc5bd1e6'
    &&profile.producerSha256==='c576c1a81b9f86899c5392b5c4ce20fa12ac90e10c343aa2524dc8daff99cf4b'
    &&sha(profile.configurationSha256);
}
