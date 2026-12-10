import {cadCopyTransform, cadValidTransform} from './cadObjectTransform';
import {cadObjectGroupPivot, type CadObjectGroupMember} from './cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from './cadObjectGroupTransformContracts';

export type CadClearTransformChannel = 'location' | 'rotation' | 'scale';
export type CadClearObjectTransformsResult =
  | {valid: true; items: readonly CadObjectGroupTransformItem[]; changed: boolean}
  | {valid: false; reason: 'invalid'};

const defaults = {
  location: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
} as const;

/** Builds one selected-object batch using native channels and independent snapshots. */
export function cadClearObjectTransforms(
  members: readonly CadObjectGroupMember[],
  _activeId: string,
  channel: CadClearTransformChannel,
): CadClearObjectTransformsResult {
  if (!['location', 'rotation', 'scale'].includes(channel)
    || !cadObjectGroupPivot(members, members?.[0]?.id??'', 'median')) {
    return {valid: false, reason: 'invalid'};
  }

  const items: CadObjectGroupTransformItem[] = [];
  let changed = false;
  for (let index = 0; index < members.length; index++) {
    if (!Object.hasOwn(members, index)) return {valid: false, reason: 'invalid'};
    const member = members[index]!;
    if (member.transform && [member.transform.location, member.transform.rotation, member.transform.scale]
      .some(vector => [0, 1, 2].some(axis => !Object.hasOwn(vector, axis)))) {
      return {valid: false, reason: 'invalid'};
    }
    const originalTransform = cadCopyTransform(member.transform);
    const nextTransform = cadCopyTransform(originalTransform);
    nextTransform[channel] = [...defaults[channel]];
    if (!cadValidTransform(nextTransform)) return {valid: false, reason: 'invalid'};
    changed = changed || originalTransform[channel].some((value, axis) => value !== nextTransform[channel][axis]);
    items.push({id: member.id, originalTransform, nextTransform});
  }
  return {valid: true, items, changed};
}
