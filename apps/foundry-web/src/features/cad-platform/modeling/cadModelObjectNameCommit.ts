/** Opaque, document/row-owned name intent. Not a selection or authorization grant. */
declare const cadModelObjectNameIntent: unique symbol;
export type CadModelObjectNameIntent = Readonly<{
  [cadModelObjectNameIntent]: true;
  id: string;
  scopeId: string;
  navigationVersion: number;
  originalName: Readonly<{present: false} | {present: true; value: string}>;
  initialText: string;
}>;
export type CadModelObjectNameCommit = Readonly<{
  intent: CadModelObjectNameIntent;
  name: string;
  /** Caller-owned, committed permission/presentation lease; checked before publishing. */
  publishGuard: () => boolean;
}>;
