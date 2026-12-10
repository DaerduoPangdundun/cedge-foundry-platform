import {Button, Popover} from '@blueprintjs/core';
import {useRef, useState, type ReactNode} from 'react';
import './CadSourceDisplayNotices.css';

export interface CadSourceDisplayNotice {
  readonly id: string;
  readonly version: string;
  readonly label: string;
  readonly intent: 'primary' | 'warning';
  readonly details: ReactNode;
}

export interface CadSourceDisplayNoticesProps {
  readonly scope: object;
  readonly notices: readonly CadSourceDisplayNotice[];
  readonly dismissLabel: string;
  readonly restoreLabel: string;
}

export function CadSourceDisplayNotices(props: CadSourceDisplayNoticesProps) {
  const [owner, setOwner] = useState({scope: props.scope, generation: 0});
  // Remount the owned bar, including portal transitions, when its source changes.
  if (owner.scope !== props.scope) {
    setOwner({scope: props.scope, generation: owner.generation + 1});
    return null;
  }
  return <NoticeBar key={owner.generation} {...props} />;
}

function NoticeBar({notices, dismissLabel, restoreLabel}: CadSourceDisplayNoticesProps) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [open, setOpen] = useState<{id: string; version: string} | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const visible = notices.filter(notice => !hidden.has(JSON.stringify([notice.id, notice.version])));
  const hiddenCount = notices.length - visible.length;

  if (open && !visible.some(notice => notice.id === open.id && notice.version === open.version)) {
    setOpen(null);
  }

  function returnFocus(index: number) {
    requestAnimationFrame(() => {
      const node = bar.current;
      if (node && (document.activeElement === document.body || node.contains(document.activeElement))) {
        const target = node.querySelector<HTMLButtonElement>(`[data-notice-index="${index}"]`)
          ?? node.querySelector<HTMLButtonElement>('[data-testid="cad-source-notice-restore"]');
        target?.focus();
      }
    });
  }

  function dismiss(notice: CadSourceDisplayNotice, index: number) {
    setHidden(previous => new Set(previous).add(JSON.stringify([notice.id, notice.version])));
    setOpen(null);
    // Keep keyboard focus near the removed tag, or on Restore when none remain.
    returnFocus(Math.min(index, visible.length - 2));
  }

  if (notices.length === 0) return null;

  return (
    <div
      className="cad-source-display-notices"
      data-testid="cad-source-notices"
      ref={bar}
      onKeyDown={event => event.stopPropagation()}
    >
      <div className="cad-source-display-notices-scroll">
        {visible.map((notice, index) => {
          const isOpen = open?.id === notice.id && open.version === notice.version;
          return (
            <div className="cad-source-display-notice" key={JSON.stringify([notice.id, notice.version])}>
              <Popover
                isOpen={isOpen}
                onInteraction={next => setOpen(previous => {
                  if (next) return {id: notice.id, version: notice.version};
                  return previous?.id === notice.id && previous.version === notice.version ? null : previous;
                })}
                placement="bottom-start"
                minimal
                transitionDuration={0}
                autoFocus={false}
                enforceFocus={false}
                shouldReturnFocusOnClose={false}
                content={isOpen ? (
                  <div
                    className="cad-source-display-notice-details"
                    data-testid="cad-source-notice-details"
                    onPointerDown={event => event.stopPropagation()}
                    onKeyDown={event => {
                      event.stopPropagation();
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setOpen(null);
                        returnFocus(index);
                      }
                    }}
                  >
                    {notice.details}
                  </div>
                ) : undefined}
              >
                <Button
                  small
                  minimal
                  data-testid={`cad-source-notice-${notice.id}`}
                  intent={notice.intent}
                  text={notice.label}
                  aria-expanded={isOpen}
                  data-notice-index={index}
                  onKeyDown={event => {
                    event.stopPropagation();
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setOpen(null);
                    }
                  }}
                />
              </Popover>
              <Button
                small
                minimal
                data-testid={`cad-source-notice-dismiss-${notice.id}`}
                icon="cross"
                intent={notice.intent}
                aria-label={dismissLabel.replace('{notice}', notice.label)}
                onClick={event => {
                  event.stopPropagation();
                  dismiss(notice, index);
                }}
              />
            </div>
          );
        })}
      </div>
      {hiddenCount > 0 ? (
        <Button
          small
          minimal
          className="cad-source-display-notices-restore"
          data-testid="cad-source-notice-restore"
          icon="eye-open"
          aria-label={restoreLabel}
          title={restoreLabel}
          onClick={() => setHidden(new Set())}
        />
      ) : null}
    </div>
  );
}

export default CadSourceDisplayNotices;
