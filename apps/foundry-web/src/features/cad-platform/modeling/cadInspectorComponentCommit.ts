import type {CadModelComponent, CadObjectTransform, CadModelResult} from './cadModelingContracts';
type Owner = {
  scopeId: string;
  navigationVersion: number;
  selectionEpoch: number;
  id: string;
  publishGuard: () => boolean;
};
export type CadInspectorNameBaseline = {present: false} | {present: true; value: string};

export type CadInspectorTransformAxisCommit = Owner & {
  kind: 'transform-axis';
  mode: 'delta' | 'copy';
  entryId: string;
  selectionRevision: number;
  /** Complete selected flags, independently of the active property owner. */
  selectedIds: readonly string[];
  /** Eligible visible selected objects. Active is always included separately. */
  targetIds: readonly string[];
  originalComponents: readonly CadModelComponent[];
  channel: keyof CadObjectTransform;
  axis: 0 | 1 | 2;
  value: number;
};

export type CadInspectorDimensionAxisCommit = Owner & {
  kind: 'dimensions-axis';
  entryId: string;
  acceptedResult: CadModelResult;
  originalComponent: CadModelComponent;
  axis: 0 | 1 | 2;
  value: number;
};

export type CadInspectorComponentCommit = CadInspectorDimensionAxisCommit | CadInspectorTransformAxisCommit | Owner & (
  | {
      kind: 'profile-points';
      originalPoints: readonly (readonly [number, number])[];
      points: readonly (readonly [number, number])[];
    }
  | {
      kind: 'name';
      originalName: CadInspectorNameBaseline;
      name: string;
    }
  | {
      kind: 'component';
      entryId: string;
      originalComponent: CadModelComponent;
      component: CadModelComponent;
    }
);
