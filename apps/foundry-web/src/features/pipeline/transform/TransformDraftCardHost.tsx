import type { ComponentProps } from "react";
import { TransformAggregateDraftCard } from "./TransformAggregateDraftCard";
import { TransformArrayElementDraftCard } from "./TransformArrayElementDraftCard";
import { TransformArrayElementsToColumnsDraftCard } from "./TransformArrayElementsToColumnsDraftCard";
import { TransformCastTrimDraftCard } from "./TransformCastTrimDraftCard";
import { TransformConcatenateDraftCard } from "./TransformConcatenateDraftCard";
import { TransformDropColumnsDraftCard } from "./TransformDropColumnsDraftCard";
import { TransformExtractJsonRowsDraftCard } from "./TransformExtractJsonRowsDraftCard";
import { TransformExtractTextFromImageDraftCard } from "./TransformExtractTextFromImageDraftCard";
import { TransformFilterDraftCard } from "./TransformFilterDraftCard";
import { TransformFlattenDraftCard } from "./TransformFlattenDraftCard";
import { TransformImageEmbeddingDraftCard } from "./TransformImageEmbeddingDraftCard";
import { TransformOntologyGeoPointDraftCard } from "./TransformOntologyGeoPointDraftCard";
import { TransformSplitStringDraftCard } from "./TransformSplitStringDraftCard";
import type { TransformDraft } from "./pipelineTransformDraftModel";

type AggregateProps = ComponentProps<typeof TransformAggregateDraftCard>;
type ArrayElementProps = Omit<ComponentProps<typeof TransformArrayElementDraftCard>, "draft">;
type ArrayElementsToColumnsProps = Omit<ComponentProps<typeof TransformArrayElementsToColumnsDraftCard>, "draft">;
type CastTrimProps = Omit<ComponentProps<typeof TransformCastTrimDraftCard>, "draft">;
type ConcatenateProps = ComponentProps<typeof TransformConcatenateDraftCard>;
type DropColumnsProps = ComponentProps<typeof TransformDropColumnsDraftCard>;
type ExtractJsonRowsProps = ComponentProps<typeof TransformExtractJsonRowsDraftCard>;
type ExtractTextFromImageProps = ComponentProps<typeof TransformExtractTextFromImageDraftCard>;
type FilterProps = ComponentProps<typeof TransformFilterDraftCard>;
type FlattenProps = ComponentProps<typeof TransformFlattenDraftCard>;
type ImageEmbeddingProps = ComponentProps<typeof TransformImageEmbeddingDraftCard>;
type OntologyGeoPointProps = Omit<ComponentProps<typeof TransformOntologyGeoPointDraftCard>, "draft">;
type SplitStringProps = Omit<ComponentProps<typeof TransformSplitStringDraftCard>, "draft">;

export type TransformDraftCardHostProps = {
  aggregateProps: AggregateProps;
  arrayElementProps: ArrayElementProps;
  arrayElementsToColumnsProps: ArrayElementsToColumnsProps;
  castTrimProps: CastTrimProps;
  concatenateProps: ConcatenateProps;
  draft: TransformDraft | null;
  dropColumnsProps: DropColumnsProps;
  extractJsonRowsProps: ExtractJsonRowsProps;
  extractTextFromImageProps: ExtractTextFromImageProps;
  filterProps: FilterProps;
  flattenProps: FlattenProps;
  imageEmbeddingProps: ImageEmbeddingProps;
  ontologyGeoPointProps: OntologyGeoPointProps;
  splitStringProps: SplitStringProps;
};

export function TransformDraftCardHost({
  aggregateProps,
  arrayElementProps,
  arrayElementsToColumnsProps,
  castTrimProps,
  concatenateProps,
  draft,
  dropColumnsProps,
  extractJsonRowsProps,
  extractTextFromImageProps,
  filterProps,
  flattenProps,
  imageEmbeddingProps,
  ontologyGeoPointProps,
  splitStringProps
}: TransformDraftCardHostProps) {
  if (!draft) return null;
  if (draft.kind === "transformArrayElement") return <TransformArrayElementDraftCard {...arrayElementProps} draft={draft} />;
  if (draft.kind === "arrayElementsToColumns") return <TransformArrayElementsToColumnsDraftCard {...arrayElementsToColumnsProps} draft={draft} />;
  if (draft.kind === "filterRows") return <TransformFilterDraftCard {...filterProps} />;
  if (draft.kind === "flattenStruct") return <TransformFlattenDraftCard {...flattenProps} />;
  if (draft.kind === "concatenateStrings" || draft.kind === "multiplyNumbers") return <TransformConcatenateDraftCard {...concatenateProps} />;
  if (draft.kind === "aggregate") return <TransformAggregateDraftCard {...aggregateProps} />;
  if (draft.kind === "dropColumns" || draft.kind === "selectColumns" || draft.kind === "applyToMultipleColumns") return <TransformDropColumnsDraftCard {...dropColumnsProps} />;
  if (draft.kind === "extractJsonRows") return <TransformExtractJsonRowsDraftCard {...extractJsonRowsProps} />;
  if (draft.kind === "extractTextFromImage") return <TransformExtractTextFromImageDraftCard {...extractTextFromImageProps} />;
  if (draft.kind === "imageToEmbeddings") return <TransformImageEmbeddingDraftCard {...imageEmbeddingProps} />;
  if (draft.kind === "constructOntologyGeoPoint") return <TransformOntologyGeoPointDraftCard {...ontologyGeoPointProps} draft={draft} />;
  if (draft.kind === "splitString") return <TransformSplitStringDraftCard {...splitStringProps} draft={draft} />;
  return <TransformCastTrimDraftCard {...castTrimProps} draft={draft} />;
}
