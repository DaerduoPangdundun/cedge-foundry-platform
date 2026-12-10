import type {
  OntologyDiscoverPreferences,
  OntologyDiscoverPreferencesResponse,
  OntologyObjectTypeReference
} from "#shared/ontology";
import { apiGet, apiPost, apiPut } from "../../../shared/api";

export function loadOntologyDiscoverPreferences(
  projectId: string,
  signal?: AbortSignal
): Promise<OntologyDiscoverPreferencesResponse> {
  return apiGet(`/api/ontology/discover?projectId=${encodeURIComponent(projectId)}`, { signal });
}

export function saveOntologyDiscoverPreferences(
  preferences: OntologyDiscoverPreferences
): Promise<OntologyDiscoverPreferencesResponse> {
  return apiPut(
    `/api/ontology/discover?projectId=${encodeURIComponent(preferences.projectId)}`,
    {
      projectId: preferences.projectId,
      favoriteObjectTypeIds: preferences.favoriteObjectTypeIds,
      favoriteObjectTypes: preferences.favoriteObjectTypes,
      favoriteGroupIds: preferences.favoriteGroupIds,
      sections: preferences.sections
    }
  );
}

export function setOntologyDiscoverFavorite(
  projectId: string,
  objectType: OntologyObjectTypeReference,
  favorite: boolean
): Promise<OntologyDiscoverPreferencesResponse> {
  return apiPut(`/api/ontology/discover?projectId=${encodeURIComponent(projectId)}`, { projectId, objectType, favorite });
}

export function rememberOntologyDiscoverObject(
  projectId: string,
  objectType: OntologyObjectTypeReference
): Promise<OntologyDiscoverPreferencesResponse> {
  return apiPost(
    `/api/ontology/discover/recent?projectId=${encodeURIComponent(projectId)}`,
    { projectId, objectType }
  );
}
