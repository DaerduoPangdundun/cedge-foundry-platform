import {useLayoutEffect, useMemo, useRef} from 'react';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import {cadClearObjectTransforms, type CadClearTransformChannel} from '../modeling/cadClearObjectTransforms';
import type {CadObjectGroupMember} from '../modeling/cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from '../modeling/cadObjectGroupTransformContracts';

type Options = {
  ownerKey: string;
  enabled: boolean;
  canEdit: boolean;
  members: readonly CadObjectGroupMember[];
  activeId: string;
  isCurrent: () => boolean;
  commit: (items: readonly CadObjectGroupTransformItem[]) => boolean | Promise<boolean>;
};

/** Owns command dispatch. The controller owns publication after confirmation. */
export function useCadClearObjectTransforms(options: Options) {
  const owner = useMemo(() => ({}), [options.ownerKey]);
  const location = cadClearObjectTransforms(options.members, options.activeId, 'location');
  const baseline = location.valid
    ? JSON.stringify([options.activeId, location.items.map(item => [item.id, item.originalTransform])])
    : 'invalid';
  const activationOwner = useMemo(() => ({}), [owner, options.enabled, options.canEdit, baseline]);
  const {token, isCurrent} = useCadDraftActivation(activationOwner);
  const live = useRef<(Options & {token: object; baseline: string})>();
  const pending = useRef<{owner: object}>();

  useLayoutEffect(() => {
    const next = {...options, token, baseline};
    live.current = next;
    return () => {if (live.current === next) live.current = undefined;};
  });

  const current = () => {
    const value = live.current;
    return value?.token === token && isCurrent(token) && value.enabled && value.isCurrent()
      ? value : null;
  };
  const isPending = () => pending.current?.owner === owner;
  const can = (channel: CadClearTransformChannel) => {
    if (!options.enabled || !options.canEdit) return false;
    const result = channel === 'location' ? location : cadClearObjectTransforms(options.members, options.activeId, channel);
    return result.valid && result.changed;
  };
  const clear = async (channel: CadClearTransformChannel): Promise<boolean> => {
    const value = current();
    if (!value?.canEdit || isPending()) return false;
    const result = cadClearObjectTransforms(value.members, value.activeId, channel);
    if (!result.valid || current() !== value) return false;
    if (JSON.stringify([value.activeId, result.items.map(item => [item.id, item.originalTransform])]) !== value.baseline) return false;
    if (!result.changed) return true;

    const submission = {owner};
    pending.current = submission;
    try {
      return await value.commit(result.items) === true;
    } catch {
      return false;
    } finally {
      if (pending.current === submission) pending.current = undefined;
    }
  };

  return {
    canClear: {location: can('location'), rotation: can('rotation'), scale: can('scale')},
    clear,
    isCurrent: () => Boolean(current()),
    isPending,
  };
}
