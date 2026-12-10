import {Menu, MenuDivider, MenuItem} from '@blueprintjs/core';
import type {Dispatch, SetStateAction} from 'react';
import {cadViewportNavigationCopy} from '../i18n/cadViewportNavigationCopy';
import {CadViewerMenuPopover} from './CadViewerMenuPopover';
import {CadStablePopoverButton} from './CadStablePopoverButton';
import type {CadViewportFocusLease} from './useCadViewportFocusTarget';
import type {CadViewportNavigationPreferences} from './cadViewportNavigationPreferences';

export interface CadViewportNavigationMenuProps {
  readonly locale: string;
  readonly preferences: CadViewportNavigationPreferences;
  readonly onChange: Dispatch<SetStateAction<CadViewportNavigationPreferences>>;
  readonly beginFocusLease?: () => CadViewportFocusLease | null;
  readonly isFocusOwnerCurrent?: () => boolean;
  readonly popoverClassName?: string;
}

const noFocusLease = () => null;
const currentOwner = () => true;

export function CadViewportNavigationMenu({locale, preferences, onChange, beginFocusLease = noFocusLease,
  isFocusOwnerCurrent = currentOwner, popoverClassName}: CadViewportNavigationMenuProps) {
  const copy = cadViewportNavigationCopy(locale);
  return (
    <CadViewerMenuPopover
      captureFocusLease={beginFocusLease}
      isFocusOwnerCurrent={isFocusOwnerCurrent}
      placement="bottom-end"
      popoverClassName={popoverClassName}
      renderTarget={targetProps => <CadStablePopoverButton targetProps={targetProps} buttonProps={{
        small: true, minimal: true, icon: 'cog', title: copy.title, 'aria-label': copy.title, 'aria-haspopup': 'menu',
      }} />}
      renderContent={run => (
        <Menu>
          <MenuDivider title={copy.orbitStyle} />
          {(['turntable', 'trackball'] as const).map(orbitStyle => (
            <MenuItem
              key={orbitStyle}
              text={copy[orbitStyle]}
              role="menuitemradio"
              aria-checked={preferences.orbitStyle === orbitStyle}
              active={preferences.orbitStyle === orbitStyle}
              onClick={() => run({run: () => onChange(previous => ({...previous, orbitStyle})), focusAfterClose: true})}
            />
          ))}
          <MenuDivider title={copy.initialAxisMode} />
          {(['relative', 'absolute'] as const).map(initialAxisMode => (
            <MenuItem
              key={initialAxisMode}
              text={copy[initialAxisMode]}
              role="menuitemradio"
              aria-checked={preferences.initialAxisMode === initialAxisMode}
              active={preferences.initialAxisMode === initialAxisMode}
              onClick={() => run({run: () => onChange(previous => ({...previous, initialAxisMode})), focusAfterClose: true})}
            />
          ))}
          <MenuDivider />
          <MenuItem
            text={copy.autoPerspective}
            role="menuitemcheckbox"
            aria-checked={preferences.autoPerspective}
            icon={preferences.autoPerspective ? 'tick' : undefined}
            onClick={() => run({run: () => onChange(previous => ({...previous, autoPerspective: !previous.autoPerspective})), focusAfterClose: true})}
          />
          <MenuItem
            text={copy.orbitAroundSelection}
            role="menuitemcheckbox"
            aria-checked={preferences.orbitAroundSelection ?? false}
            icon={preferences.orbitAroundSelection ? 'tick' : undefined}
            onClick={() => run({run: () => onChange(previous => ({...previous, orbitAroundSelection: !previous.orbitAroundSelection})), focusAfterClose: true})}
          />
          <MenuItem
            text={copy.zoomToMousePosition}
            role="menuitemcheckbox"
            aria-checked={preferences.zoomToMousePosition ?? false}
            icon={preferences.zoomToMousePosition ? 'tick' : undefined}
            onClick={() => run({run: () => onChange(previous => ({...previous, zoomToMousePosition: !previous.zoomToMousePosition})), focusAfterClose: true})}
          />
        </Menu>
      )}
    />
  );
}
