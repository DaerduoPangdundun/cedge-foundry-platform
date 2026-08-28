import type {
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse
} from "#shared/ontology";
import { useRef, useState } from "react";
import { apiPost } from "../../../shared/api";

type UseCreateObjectTypeCreationPreviewStateArgs = {
  buildCreationPreviewRequest: (overrides?: Partial<OntologyObjectTypeCreationPreviewRequest>) => OntologyObjectTypeCreationPreviewRequest;
  creationPreviewEndpoint: string;
};

export function useCreateObjectTypeCreationPreviewState({
  buildCreationPreviewRequest,
  creationPreviewEndpoint
}: UseCreateObjectTypeCreationPreviewStateArgs) {
  const creationPreviewRequestSeqRef = useRef(0);
  const submitRequestSeqRef = useRef(0);
  const [creationPreview, setCreationPreview] = useState<OntologyObjectTypeCreationPreviewResponse | null>(null);

  function nextCreationPreviewRequestSeq(): number {
    creationPreviewRequestSeqRef.current += 1;
    return creationPreviewRequestSeqRef.current;
  }

  function invalidateCreationPreviewRequests(): void {
    creationPreviewRequestSeqRef.current += 1;
  }

  function isCurrentCreationPreviewRequest(requestSeq: number): boolean {
    return requestSeq === creationPreviewRequestSeqRef.current;
  }

  function nextSubmitRequestSeq(): number {
    submitRequestSeqRef.current += 1;
    return submitRequestSeqRef.current;
  }

  function invalidateSubmitRequests(): void {
    submitRequestSeqRef.current += 1;
  }

  function isCurrentSubmitRequest(requestSeq: number): boolean {
    return requestSeq === submitRequestSeqRef.current;
  }

  async function previewObjectTypeCreationRequest(
    request: OntologyObjectTypeCreationPreviewRequest,
    requestSeq = nextCreationPreviewRequestSeq()
  ): Promise<OntologyObjectTypeCreationPreviewResponse> {
    const preview = await apiPost<OntologyObjectTypeCreationPreviewResponse>(creationPreviewEndpoint, request);
    if (isCurrentCreationPreviewRequest(requestSeq)) setCreationPreview(preview);
    return preview;
  }

  function previewObjectTypeCreation(
    overrides: Partial<OntologyObjectTypeCreationPreviewRequest> = {},
    requestSeq = nextCreationPreviewRequestSeq()
  ): Promise<OntologyObjectTypeCreationPreviewResponse> {
    return previewObjectTypeCreationRequest(buildCreationPreviewRequest(overrides), requestSeq);
  }

  function submitCreationPreview(
    request: OntologyObjectTypeCreationPreviewRequest
  ): Promise<OntologyObjectTypeCreationPreviewResponse> {
    return apiPost<OntologyObjectTypeCreationPreviewResponse>(creationPreviewEndpoint, request);
  }

  return {
    creationPreview,
    invalidateCreationPreviewRequests,
    invalidateSubmitRequests,
    isCurrentCreationPreviewRequest,
    isCurrentSubmitRequest,
    nextCreationPreviewRequestSeq,
    nextSubmitRequestSeq,
    previewObjectTypeCreation,
    previewObjectTypeCreationRequest,
    setCreationPreview,
    submitCreationPreview
  };
}
