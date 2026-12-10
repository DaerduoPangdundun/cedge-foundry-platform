import type {OntologyRegistryResponse,OntologyObjectTypeDefinition} from "#shared/ontology";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {ontologyPublicType,ontologyPublicLink,ontologyReadTypeVisible} from "../sources/ontology_read_metadata.js";
import {ontologyCodeDependencyUnavailable as fail} from "./ontology_code_dependencies.js";
import type {OntologyCodeDependencySelection} from "./ontology_code_dependencies.js";

/** Compiler read model only. Full published contracts/policies stay in the private native authority closure. */
export function ontologyCodeReadProjection(registry:OntologyRegistryResponse,access:PlatformObjectSetAccessRequest,selection:OntologyCodeDependencySelection):OntologyRegistryResponse {
 const visibleFields=new Map<string,Set<string>>();
 const objectTypes=registry.objectTypes.map((type):OntologyObjectTypeDefinition=>{
  if(!ontologyReadTypeVisible(type,access))return fail("Ontology dependency is unavailable to the current reader.");
  const publicType=ontologyPublicType(type,access),fields=new Map(publicType.properties.map(property=>[property.propertyId,property]));
  // A compiler cannot invent a published identity or default display field to bypass a denied schema member.
  if(!publicType.primaryKey||!publicType.displayField)return fail("Ontology dependency identity fields are unavailable to the current reader.");
  visibleFields.set(type.id,new Set(fields.keys()));
  return {id:type.id,...(type.rid?{rid:type.rid}:{}),...(type.apiName?{apiName:type.apiName}:{}),label:publicType.name,description:publicType.description,
   ...((type.projectId??type.projectBinding?.projectId)?{projectId:type.projectId??type.projectBinding?.projectId}:{}),
   category:type.category,primaryKey:publicType.primaryKey,displayField:publicType.displayField,dataSources:[],tools:[],
   properties:type.properties.filter(property=>fields.has(property.id)).map(property=>{const visible=fields.get(property.id)!;return {id:property.id,
    ...(property.apiName?{apiName:property.apiName}:{}),label:visible.name,type:property.type,required:visible.required,...(visible.description?{description:visible.description}:{})};}),
   ...(type.interfaces?{interfaces:[...type.interfaces]}:{})};
 });
 const ids=new Set(objectTypes.map(type=>type.id));
 const links=registry.links.map(link=>{
  if(!ids.has(link.from)||!ids.has(link.to))return fail("Ontology dependency relationship endpoint is unavailable.");
  const visible=ontologyPublicLink(link);
  const side=(value:NonNullable<typeof link.fromSide>)=>({objectTypeId:value.objectTypeId,displayName:value.displayName,...(value.pluralDisplayName?{pluralDisplayName:value.pluralDisplayName}:{}),apiName:value.apiName,visibility:value.visibility});
  return {id:link.id,...(link.rid?{rid:link.rid}:{}),...(link.apiName?{apiName:link.apiName}:{}),label:visible.name,description:visible.description,
   from:visible.fromObjectTypeId,to:visible.toObjectTypeId,cardinality:visible.cardinality,dataSources:[],resolverTools:[],implemented:link.implemented,
   ...(link.fromSide?{fromSide:side(link.fromSide)}:{}),...(link.toSide?{toSide:side(link.toSide)}:{})};
 });
 const interfaces=(registry.interfaces??[]).map(item=>{
  const implementations=item.implementations??[];
  const declared=[...new Set([...item.propertyIds,...(item.propertyRequirements??[]).map(property=>property.propertyId)])];
  const propertyIds=declared.filter(propertyId=>{
   const required=item.propertyRequirements?.find(property=>property.propertyId===propertyId)?.required===true;
   const implementers=[...new Set([...item.implementedBy,...implementations.map(implementation=>implementation.objectTypeId)])];
   const readable=implementers.every(id=>{const fields=visibleFields.get(id);if(!fields)return false;
    const mapped=implementations.find(implementation=>implementation.objectTypeId===id)?.propertyMappings.find(mapping=>mapping.interfacePropertyId===propertyId)?.objectPropertyId??propertyId;
    return fields.has(mapped);});
   if(!readable&&required)return fail("Required interface dependency field is unavailable to the current reader.");return readable;
  });
  return {id:item.id,...(item.rid?{rid:item.rid}:{}),...(item.apiName?{apiName:item.apiName}:{}),label:item.label,description:item.description,
   propertyIds,actionTypeIds:[],implementedBy:item.implementedBy.filter(id=>ids.has(id)),status:item.status};
 });
 const ontologyCodeRepositories=(registry.ontologyCodeRepositories??[]).filter(repository=>(repository.repositoryId===selection.repositoryId||repository.id===selection.repositoryId)&&(!repository.branch||repository.branch===selection.branch)).map(repository=>({id:repository.id,
  label:repository.label,description:repository.description,repositoryId:repository.repositoryId,branch:repository.branch,source:repository.source,filePaths:[],
  ...(repository.ontologyImports?{ontologyImports:structuredClone(repository.ontologyImports)}:{}),status:repository.status}));
 return {ok:registry.ok,kind:"ontology_registry",generatedAt:registry.generatedAt,version:registry.version,
  summary:{nodeTypes:objectTypes.length,linkTypes:links.length,dataSources:0,queryPatterns:0,implementedLinks:links.filter(link=>link.implemented).length,sampleNodes:0,interfaces:interfaces.length},
  objectTypes,links,interfaces,ontologyCodeRepositories,dataSources:[],sourceMappings:[],queryPatterns:[],sharedProperties:[],groups:[],valueTypes:[],
  configuration:{configured:registry.configuration.configured,root:"",mode:registry.configuration.mode,files:[],validation:{ok:registry.configuration.validation.ok,errors:[],warnings:[]}},
  governance:{configurable:registry.governance.configurable,graphDatabase:registry.governance.graphDatabase,versionedDefinitions:registry.governance.versionedDefinitions,approvalRequiredForChanges:registry.governance.approvalRequiredForChanges,notes:[]},gaps:[],nextActions:[]};
}
