import { lazy } from "react";

export const ContourCombineColumnsBoard = lazy(async () => {
  const module = await import("./ContourCombineColumnsBoard");
  return { default: module.ContourCombineColumnsBoard };
});

export const ContourDuplicateColumnBoard = lazy(async () => {
  const module = await import("./ContourDuplicateColumnBoard");
  return { default: module.ContourDuplicateColumnBoard };
});

export const ContourExportBoard = lazy(async () => {
  const module = await import("./ContourExportBoard");
  return { default: module.ContourExportBoard };
});

export const ContourExpressionBoard = lazy(async () => {
  const module = await import("./ContourExpressionBoard");
  return { default: module.ContourExpressionBoard };
});

export const ContourMacroBoard = lazy(async () => {
  const module = await import("./ContourMacroBoard");
  return { default: module.ContourMacroBoard };
});

export const ContourObfuscateBoard = lazy(async () => {
  const module = await import("./ContourObfuscateBoard");
  return { default: module.ContourObfuscateBoard };
});

export const ContourSplitColumnBoard = lazy(async () => {
  const module = await import("./ContourSplitColumnBoard");
  return { default: module.ContourSplitColumnBoard };
});

export const ContourUngroupRowsBoard = lazy(async () => {
  const module = await import("./ContourUngroupRowsBoard");
  return { default: module.ContourUngroupRowsBoard };
});

export const ContourUnionRowsBoard = lazy(async () => {
  const module = await import("./ContourUnionRowsBoard");
  return { default: module.ContourUnionRowsBoard };
});

export const ContourUnpivotColumnsBoard = lazy(async () => {
  const module = await import("./ContourUnpivotColumnsBoard");
  return { default: module.ContourUnpivotColumnsBoard };
});

export const ContourRemoveColumnsBoard = lazy(async () => {
  const module = await import("./ContourRemoveColumnsBoard");
  return { default: module.ContourRemoveColumnsBoard };
});

export const ContourRemoveDuplicatesBoard = lazy(async () => {
  const module = await import("./ContourRemoveDuplicatesBoard");
  return { default: module.ContourRemoveDuplicatesBoard };
});

export const ContourRenameColumnsBoard = lazy(async () => {
  const module = await import("./ContourRenameColumnsBoard");
  return { default: module.ContourRenameColumnsBoard };
});

export const ContourReorderColumnsBoard = lazy(async () => {
  const module = await import("./ContourReorderColumnsBoard");
  return { default: module.ContourReorderColumnsBoard };
});

export const ContourSortRowsBoard = lazy(async () => {
  const module = await import("./ContourSortRowsBoard");
  return { default: module.ContourSortRowsBoard };
});

export const ContourTextBoard = lazy(async () => {
  const module = await import("./ContourTextBoard");
  return { default: module.ContourTextBoard };
});
