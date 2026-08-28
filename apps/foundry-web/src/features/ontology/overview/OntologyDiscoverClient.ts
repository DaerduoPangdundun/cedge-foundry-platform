import type {
  OntologyDiscoverPreferences,
  OntologyDiscoverPreferencesResponse
} from "#shared/ontology";
import { apiGet, apiPost, apiPut } from "../../../shared/api";

export function loadOntologyDiscoverPreferences(
  projectId: string
): Promise<OntologyDiscoverPreferencesResponse> {
  return apiGet(`/api/ontology/discover?projectId=${encodeURIComponent(projectId)}`);
}

export function saveOntologyDiscoverPreferences(
  preferences: OntologyDiscoverPreferences
): Promise<OntologyDiscoverPreferencesResponse> {
  return apiPut(
    `/api/ontology/discover?projectId=${encodeURIComponent(preferences.projectId)}`,
    {
      projectId: preferences.projectId,
      favoriteObjectTypeIds: preferences.favoriteObjectTypeIds,
      favoriteGroupIds: preferences.favoriteGroupIds,
      sections: preferences.sections
    }
  );
}

export function rememberOntologyDiscoverObject(
  projectId: string,
  objectTypeId: string
): Promise<OntologyDiscoverPreferencesResponse> {
  return apiPost(
    `/api/ontology/discover/recent?projectId=${encodeURIComponent(projectId)}`,
    { projectId, objectTypeId }
  );
}
