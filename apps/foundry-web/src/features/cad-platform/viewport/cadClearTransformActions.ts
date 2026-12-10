import {cadClearTransformCopy} from '../i18n/cadClearTransformCopy';
import type {CadClearTransformChannel} from '../modeling/cadClearObjectTransforms';
import type {CadWorkbenchAction} from './CadViewportWorkbench';

export interface CadClearTransformActionPorts {
  canClear: Readonly<Record<CadClearTransformChannel, boolean>>;
  clear(channel: CadClearTransformChannel): boolean | Promise<boolean>;
  isCurrent(): boolean;
}

/** The deferred search action and direct menu command share the same authority. */
export function cadClearTransformActions(ports: CadClearTransformActionPorts, locale: string): CadWorkbenchAction[] {
  const copy = cadClearTransformCopy(locale);
  const rows = [['location', 'Alt G'], ['rotation', 'Alt R'], ['scale', 'Alt S']] as const;
  return rows.map(([channel, shortcut]) => ({
    id: `clear-${channel}`,
    label: copy[channel],
    group: copy.label,
    menu: 'object',
    icon: 'reset',
    shortcut,
    keywords: ['clear', 'transform', channel],
    disabled: !ports.canClear[channel],
    afterSearchClose: {isCurrent: ports.isCurrent},
    focusAfterClose: true,
    run: () => {
      if (!ports.canClear[channel] || !ports.isCurrent()) return;
      try {
        void Promise.resolve(ports.clear(channel)).catch(() => {});
      } catch {}
    },
  }));
}
