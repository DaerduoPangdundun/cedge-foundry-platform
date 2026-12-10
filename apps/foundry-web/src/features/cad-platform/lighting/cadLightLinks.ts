export type CadLightLink = Readonly<{include: readonly string[]; exclude: readonly string[]}>;
export const cadFusedLightObject = '@cad-fused-model';
export const cadAuthoredLightLimit = 64;
export type CadLightMask = readonly [low:number, high:number];
export const cadEmptyLightMask: CadLightMask = Object.freeze([0, 0]);
export type CadLightLinkField = 'receivers' | 'blockers';
type LinkedLight = Readonly<Partial<Record<CadLightLinkField, CadLightLink>>>;
type Membership = Readonly<{include: ReadonlySet<string>; exclude: ReadonlySet<string>}>;

const maxMembers = 10000;

export function cadReadLightLink(value: unknown): CadLightLink | null | undefined {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const {include, exclude} = value as Record<string, unknown>;
  if (!Array.isArray(include) || !Array.isArray(exclude) || include.length + exclude.length > maxMembers) return null;
  const ids = [...include, ...exclude];
  if (ids.some(id => typeof id !== 'string' || !id.length || id.length > 160 || /[\x00-\x1f\x7f]/u.test(id))
    || new Set(ids).size !== ids.length) return null;
  if (ids.length) return {include: [...include], exclude: [...exclude]};
}

export function cadEditLightLink(previous: CadLightLink | undefined, ids: readonly string[], mode: 'include' | 'exclude' | 'remove') {
  const targets = new Set(ids);
  const include = previous?.include.filter(id => !targets.has(id)) ?? [];
  const exclude = previous?.exclude.filter(id => !targets.has(id)) ?? [];
  if (mode === 'include') include.push(...targets);
  if (mode === 'exclude') exclude.push(...targets);
  return include.length || exclude.length ? {include, exclude} : undefined;
}

const membership = (rule: CadLightLink | undefined): Membership | undefined =>
  rule && {include: new Set(rule.include), exclude: new Set(rule.exclude)};

const denied = (rule: Membership | undefined, id: string) =>
  Boolean(rule && (rule.exclude.has(id) || (rule.include.size && !rule.include.has(id))));

const lightBits: readonly CadLightMask[] = Array.from({length:cadAuthoredLightLimit}, (_,index) => {
  const bit=(1 << (index % 32)) >>> 0;
  return index < 32 ? [bit,0] : [0,bit];
});

export const cadLightBit = (index:number):CadLightMask => lightBits[index] ?? cadEmptyLightMask;
export const cadLightMaskHasBits = (mask:CadLightMask) => mask[0] !== 0 || mask[1] !== 0;
export const cadLightMasksOverlap = (mask:CadLightMask, bit:CadLightMask) =>
  (mask[0] & bit[0]) !== 0 || (mask[1] & bit[1]) !== 0;

export type CadLightLinkMasks = Readonly<{receivers: CadLightMask; blockers: CadLightMask}>;
export type CadLightLinkIndex = Readonly<{
  key: string;
  blockerBits: CadLightMask;
  masks: (objectId: string) => CadLightLinkMasks;
}>;

/** Each authored lamp owns one bit. Renderer-only studio lights stay out of the index. */
export function cadIndexLightLinks(lights: readonly LinkedLight[]): CadLightLinkIndex | undefined {
  const rules = lights.slice(0,cadAuthoredLightLimit).flatMap(({receivers, blockers}, index) =>
    receivers || blockers ? [{index, receivers, blockers}] : []);
  if (!rules.length) return;
  const compiled = rules.map(({index, receivers, blockers}) => ({
    word:index<32?0:1, bit:1 << (index % 32), receivers:membership(receivers), blockers:membership(blockers),
  } as const));
  const blockerWords:[number,number]=[0,0];
  for (const rule of compiled) if (rule.blockers) blockerWords[rule.word] |= rule.bit;
  const blockerBits:CadLightMask = [blockerWords[0]>>>0,blockerWords[1]>>>0];
  const cache=new Map<string,CadLightLinkMasks>();
  return {
    key: JSON.stringify(rules),
    blockerBits,
    masks(objectId) {
      const prior=cache.get(objectId);
      if(prior)return prior;
      const receivers:[number,number]=[0,0], blockers:[number,number]=[0,0];
      for (const rule of compiled) {
        if (denied(rule.receivers, objectId)) receivers[rule.word] |= rule.bit;
        if (denied(rule.blockers, objectId)) blockers[rule.word] |= rule.bit;
      }
      const resolved:CadLightLinkMasks={receivers:[receivers[0]>>>0,receivers[1]>>>0],blockers:[blockers[0]>>>0,blockers[1]>>>0]};
      cache.set(objectId,resolved);
      return resolved;
    },
  };
}
