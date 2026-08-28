import { apiBlob, apiGet } from "../../../../shared/api";
import { withProjectIdQuery } from "../../../../shared/project-query";

export type MapMediaItemReference = {
  mediaSourceRid: string;
  mediaId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
};

type MediaSetItemsResponse = {
  ok: true;
  kind: "media_set_items";
  mediaSourceRid: string;
  projectId: string;
  items: MapMediaItemReference[];
};

export async function loadMapMediaItems(
  mediaSourceRid: string,
  projectId: string,
  signal?: AbortSignal
): Promise<MapMediaItemReference[]> {
  const path = withProjectIdQuery(
    `/api/media-sets/${encodeURIComponent(mediaSourceRid)}/items`,
    projectId
  );
  const response = await apiGet<MediaSetItemsResponse>(path, { signal });
  return response.items.filter((item) => item.contentType.toLowerCase().startsWith("image/"));
}

export async function loadMapMediaImage(
  mediaSourceRid: string,
  mediaId: string,
  projectId: string,
  signal?: AbortSignal
): Promise<Blob> {
  const path = withProjectIdQuery(
    `/api/media-sets/${encodeURIComponent(mediaSourceRid)}/items/${encodeURIComponent(mediaId)}/content`,
    projectId
  );
  const blob = await apiBlob(path, { signal });
  if (!blob.type.toLowerCase().startsWith("image/")) {
    throw new Error(`Media item ${mediaId} is not an image`);
  }
  return blob;
}
