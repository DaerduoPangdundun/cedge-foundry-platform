import { Icons } from "@blueprintjs/icons/lib/esm/iconLoader";
import { IconSize, type IconPaths } from "@blueprintjs/icons/lib/esm/iconTypes";
import type { IconName } from "@blueprintjs/icons/lib/esm/iconNames";
import applications16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/applications";
import arrowRight16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/arrow-right";
import caretDown16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/caret-down";
import changes16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/changes";
import chat16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/chat";
import cog16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/cog";
import cube16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/cube";
import database16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/database";
import document16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/document";
import folderClose16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/folder-close";
import globe16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/globe";
import help16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/help";
import layers16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/layers";
import pageLayout16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/page-layout";
import search16 from "@blueprintjs/icons/lib/esm/generated/16px/paths/search";
import SmallCrossIcon from "@blueprintjs/icons/lib/esm/generated/components/small-cross";
import SmallTickIcon from "@blueprintjs/icons/lib/esm/generated/components/small-tick";
import TickIcon from "@blueprintjs/icons/lib/esm/generated/components/tick";
import WarningSignIcon from "@blueprintjs/icons/lib/esm/generated/components/warning-sign";
import {
  foundryInitialShellBlueprintIconNames,
  type FoundryInitialShellBlueprintIconName
} from "./blueprint-icon-runtime-config";

const initialShellPaths16ByName = {
  applications: applications16,
  "arrow-right": arrowRight16,
  "caret-down": caretDown16,
  changes: changes16,
  chat: chat16,
  cog: cog16,
  cube: cube16,
  database: database16,
  document: document16,
  "folder-close": folderClose16,
  globe: globe16,
  help: help16,
  layers: layers16,
  "page-layout": pageLayout16,
  search: search16
} satisfies Record<FoundryInitialShellBlueprintIconName, IconPaths>;

const initialShellPaths16 = new Map<IconName, IconPaths>(
  foundryInitialShellBlueprintIconNames.map((name) => [name, initialShellPaths16ByName[name]])
);

async function foundryIconPathsLoader(name: IconName, size: IconSize): Promise<IconPaths> {
  if (size < IconSize.LARGE) {
    const shellPaths = initialShellPaths16.get(name);
    if (shellPaths) return shellPaths;
  }

  const { splitPathsBySizeLoader } = await import("@blueprintjs/icons/lib/esm/paths-loaders/splitPathsBySizeLoader");
  // The workspace may contain a hoisted Blueprint copy while the web package is
  // being reinstalled. Its generated icon-name union is structurally the same
  // at runtime but can differ between patch releases, so keep that type identity
  // from leaking through this lazy-loader boundary.
  return splitPathsBySizeLoader(name as never, size as never);
}

export function configureFoundryBlueprintIcons(): void {
  Icons.setLoaderOptions({ loader: foundryIconPathsLoader });
}

// These four `*Icon` aliases were added after Blueprint 6.9. Keeping the
// aliases local lets the shim work with both the locked and nested patch-level
// declaration files without importing the package's generated barrel.
const SmallCross = SmallCrossIcon;
const SmallTick = SmallTickIcon;
const Tick = TickIcon;
const WarningSign = WarningSignIcon;

export { SmallCross, SmallCrossIcon, SmallTick, SmallTickIcon, Tick, TickIcon, WarningSign, WarningSignIcon };

export { Icons } from "@blueprintjs/icons/lib/esm/iconLoader";
export { IconNames } from "@blueprintjs/icons/lib/esm/iconNames";
export { IconSize } from "@blueprintjs/icons/lib/esm/iconTypes";
export { SVGIconContainer } from "@blueprintjs/icons/lib/esm/svgIconContainer";
export { Applications, default as ApplicationsIcon } from "@blueprintjs/icons/lib/esm/generated/components/applications";
export { ArrowDown, default as ArrowDownIcon } from "@blueprintjs/icons/lib/esm/generated/components/arrow-down";
export { ArrowLeft, default as ArrowLeftIcon } from "@blueprintjs/icons/lib/esm/generated/components/arrow-left";
export { ArrowRight, default as ArrowRightIcon } from "@blueprintjs/icons/lib/esm/generated/components/arrow-right";
export { ArrowUp, default as ArrowUpIcon } from "@blueprintjs/icons/lib/esm/generated/components/arrow-up";
export { CaretDown, default as CaretDownIcon } from "@blueprintjs/icons/lib/esm/generated/components/caret-down";
export { CaretRight, default as CaretRightIcon } from "@blueprintjs/icons/lib/esm/generated/components/caret-right";
export { ChevronDown, default as ChevronDownIcon } from "@blueprintjs/icons/lib/esm/generated/components/chevron-down";
export { ChevronRight, default as ChevronRightIcon } from "@blueprintjs/icons/lib/esm/generated/components/chevron-right";
export { ChevronUp, default as ChevronUpIcon } from "@blueprintjs/icons/lib/esm/generated/components/chevron-up";
export { Cross, default as CrossIcon } from "@blueprintjs/icons/lib/esm/generated/components/cross";
export { DoubleCaretVertical, default as DoubleCaretVerticalIcon } from "@blueprintjs/icons/lib/esm/generated/components/double-caret-vertical";
export { Error, default as ErrorIcon } from "@blueprintjs/icons/lib/esm/generated/components/error";
export { InfoSign, default as InfoSignIcon } from "@blueprintjs/icons/lib/esm/generated/components/info-sign";
export { KeyCommand, default as KeyCommandIcon } from "@blueprintjs/icons/lib/esm/generated/components/key-command";
export { KeyControl, default as KeyControlIcon } from "@blueprintjs/icons/lib/esm/generated/components/key-control";
export { KeyDelete, default as KeyDeleteIcon } from "@blueprintjs/icons/lib/esm/generated/components/key-delete";
export { KeyEnter, default as KeyEnterIcon } from "@blueprintjs/icons/lib/esm/generated/components/key-enter";
export { KeyOption, default as KeyOptionIcon } from "@blueprintjs/icons/lib/esm/generated/components/key-option";
export { KeyShift, default as KeyShiftIcon } from "@blueprintjs/icons/lib/esm/generated/components/key-shift";
export type { IconName } from "@blueprintjs/icons/lib/esm/iconNames";
