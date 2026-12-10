export { ontologyScopedResourceKey as ontologyValidationResourceKey } from "#shared/ontology";

export function legacyValidationMessageMentionsResource(message: string, identifier: string): boolean {
  if (!identifier) return false;
  const identifierCharacter = /[\p{L}\p{N}_.:-]/u;
  let offset = message.indexOf(identifier);
  while (offset >= 0) {
    const before = message.charAt(offset - 1);
    const after = message.charAt(offset + identifier.length);
    if (!identifierCharacter.test(before) && !identifierCharacter.test(after)) return true;
    offset = message.indexOf(identifier, offset + identifier.length);
  }
  return false;
}

// These messages were stored as warnings by older validators for valid configurations.
export function isLegacyOntologyConfigurationNotice(message: string): boolean {
  return message === "object type has no lifecycleStates"
    || message === "object type is not mapped to tools yet"
    || /^Object type [^\r\n]+ already exists and will be promoted as an overlay patch\.$/.test(message);
}
