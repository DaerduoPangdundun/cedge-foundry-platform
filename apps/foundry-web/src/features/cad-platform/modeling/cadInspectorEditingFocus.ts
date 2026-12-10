/** Pure structural UI port. A focus lease is not modeling or document authority. */
export type CadInspectorFocusLease = Readonly<{target: HTMLElement; isCurrent: () => boolean}>;
export type CadInspectorEditingExitReason = 'confirm' | 'cancel';
export type CadInspectorEditingFocusPort = Readonly<{
  captureFocusLease: () => CadInspectorFocusLease | null;
  onEditingExit: (exit: Readonly<{
    lease: CadInspectorFocusLease;
    origin: HTMLInputElement;
    reason: CadInspectorEditingExitReason;
  }>) => void;
}>;
