import type {PlatformOntologyDefinitions} from "../promotion/platform_ontology_promotion_validation.js";
import type {PlatformObjectProviderRegistryScope} from "../../core/runtime/platform_runtime_services.js";
import {ontologyDefinitionVisibleInProject} from "./registry_route_model.js";
import {ontologySourceDigest} from "../sources/ontology_source_errors.js";
import {ontologyProjectDatasetDataSourceDefinition} from "./platform_ontology_dataset_sources.js";

/** Selection only: native repository imports and the current reader still determine the complete authorized closure. */
export interface OntologyCodeDependencySelection {repositoryId:string;branch:string;objectTypeRids:readonly string[];linkTypeRids:readonly string[]}
export const ontologyCodeDependencyUnavailable=(message="Ontology Code dependency is missing, hidden or ambiguous."):never=>{throw Object.assign(new Error(message),{status:409});};
const names=(value:{id:string;rid?:string;apiName?:string})=>[value.id,value.rid,value.apiName].filter(Boolean);

/** Runs on actual replayed definitions before validateOntologyDefinitions; never takes an already-invalid public registry as authority. */
export function selectOntologyCodeDependencies(source:PlatformOntologyDefinitions,selection:OntologyCodeDependencySelection,scope:PlatformObjectProviderRegistryScope|undefined):PlatformOntologyDefinitions {
 if(!scope?.projectId||!selection.repositoryId||!selection.branch||!Array.isArray(selection.objectTypeRids)||!Array.isArray(selection.linkTypeRids))return ontologyCodeDependencyUnavailable();
 const result:PlatformOntologyDefinitions={objectTypes:[],links:[],dataSources:[],sourceMappings:[],queryPatterns:[],sharedProperties:[],groups:[],interfaces:[],valueTypes:[],ontologyCodeRepositories:[]};
 const add=<K extends keyof PlatformOntologyDefinitions>(key:K,reference:string)=>{
  if(!reference)return ontologyCodeDependencyUnavailable();
  const list=source[key] as Array<{id:string;rid?:string;apiName?:string;dataSources?:string[];visibility?:string;projectId?:string;projectBinding?:{projectId:string}}>;
  const all=list.filter(value=>names(value).includes(reference));
  if(!all.length&&key==="dataSources"){const implicit=ontologyProjectDatasetDataSourceDefinition(reference);if(implicit)all.push(implicit);}
  let candidates=[...all];
  if(candidates.length>1&&!all.some(value=>value.rid===reference)){const local=candidates.filter(value=>ontologyDefinitionVisibleInProject(value,value.dataSources??[],{projectId:scope.projectId!}));if(local.length)candidates=local;}
  const distinct=[...new Map(candidates.map(value=>[ontologySourceDigest(value),value])).values()];
  if(distinct.length!==1)return ontologyCodeDependencyUnavailable();
  const target=result[key] as Array<{id:string}>;if(!target.some(value=>ontologySourceDigest(value)===ontologySourceDigest(distinct[0])))target.push(distinct[0]!);
 };
 const repositories=source.ontologyCodeRepositories.filter(repo=>(repo.repositoryId===selection.repositoryId||repo.id===selection.repositoryId)&&(!repo.branch||repo.branch===selection.branch));
 for(const repository of repositories)add("ontologyCodeRepositories",repository.id);
 for(const id of selection.objectTypeRids){
  const isInterface=source.interfaces.some(item=>item.rid===id);
  if(isInterface&&source.objectTypes.some(item=>item.rid===id))return ontologyCodeDependencyUnavailable();
  add(isInterface?"interfaces":"objectTypes",id);
 }for(const id of selection.linkTypeRids)add("links",id);
 for(const repo of result.ontologyCodeRepositories){for(const id of repo.ontologyImports?.objectTypeIds??[])add("objectTypes",id);for(const id of repo.ontologyImports?.linkTypeIds??[])add("links",id);for(const id of repo.ontologyImports?.interfaceIds??[])add("interfaces",id);}
 const properties=(items:readonly {sharedPropertyId?:string;valueTypeId?:string;structFields?:unknown[]}[])=>{for(const property of items){if(property.sharedPropertyId)add("sharedProperties",property.sharedPropertyId);if(property.valueTypeId)add("valueTypes",property.valueTypeId);if(property.structFields)properties(property.structFields as typeof items);}};
 let previous="";
 for(let iteration=0;iteration<1000;iteration++){
  const stamp=Object.values(result).map(list=>list?.length??0).join(":");if(stamp===previous)return result;previous=stamp;
  for(const type of result.objectTypes){for(const id of type.dataSources)add("dataSources",id);for(const id of type.interfaces??[])add("interfaces",id);for(const id of type.groups??[])add("groups",id);properties(type.properties);}
  for(const group of result.groups)for(const id of group.objectTypeIds)add("objectTypes",id);
  for(const link of result.links){add("objectTypes",link.from);add("objectTypes",link.to);for(const id of link.dataSources)add("dataSources",id);if(link.datasetJoin)add("dataSources",link.datasetJoin.dataSourceId);}
  for(const item of result.interfaces){for(const id of item.extendsInterfaceIds??[])add("interfaces",id);for(const id of item.implementedBy)add("objectTypes",id);properties(item.propertyRequirements??[]);
   for(const impl of item.implementations??[]){add("objectTypes",impl.objectTypeId);for(const mapping of impl.linkTypeMappings)add("links",mapping.linkTypeId);}
   for(const constraint of item.linkTypeConstraints??[]){add(constraint.targetKind==="interface"?"interfaces":"objectTypes",constraint.targetId);for(const id of constraint.fulfilledByLinkTypeIds)add("links",id);}}
  for(const property of result.sharedProperties)properties([property]);
  for(const valueType of result.valueTypes)for(const constraint of valueType.constraintDefinitions??[]){if(constraint.nestedValueTypeId)add("valueTypes",constraint.nestedValueTypeId);for(const id of Object.values(constraint.fieldValueTypeIds??{}))add("valueTypes",id);}
  const objectIds=new Set(result.objectTypes.flatMap(type=>names(type)));
  for(const mapping of source.sourceMappings??[])if(mapping.targetObjectTypeId&&objectIds.has(mapping.targetObjectTypeId)){add("sourceMappings",mapping.id);add("dataSources",mapping.dataSourceId);}
  for(const query of source.queryPatterns)if(query.startTypes.some(id=>objectIds.has(id))){add("queryPatterns",query.id);for(const id of query.startTypes)add("objectTypes",id);for(const id of query.traverses)add("links",id);}
 }
 return ontologyCodeDependencyUnavailable("Ontology Code dependency closure exceeds its bounded traversal.");
}
