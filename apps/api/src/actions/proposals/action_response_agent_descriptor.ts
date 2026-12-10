import type {ActionTypeDefinition,ActionParameterDefinition} from "#shared/actions";

/** Preserve the exact historical projection for already-pinned response sagas. */
export function legacyActionResponseDescriptor(action:ActionTypeDefinition,definitionSha256:string):Record<string,unknown>{
  return structuredClone({actionTypeId:action.id,actionTypeVersion:action.version,definitionSha256,title:action.title,description:action.description,operation:action.operation,
    objectTypes:action.objectTypes,parameters:action.parameters.map(p=>{const value=p as unknown as Record<string,unknown>;return Object.fromEntries(
      ["id","name","type","required","label","description","enumValues","options","objectTypeId","objectTypeIds","format"].filter(key=>value[key]!==undefined).map(key=>[key,value[key]]));}),
    effectKinds:[...new Set(action.effects.map(e=>e.kind))],independentReviewRequired:true});
}

function parameterDescriptor(p:ActionParameterDefinition){
  // Defaults are resolved by the host. Never copy their static values, override
  // expressions, dropdown data sources, connector settings or secret contents.
  return {id:p.id,label:p.label,type:p.type,required:p.required,
    ...(p.description?{description:p.description}:{}),
    ...(p.secret?{secret:true}:{}),
    ...(p.objectType?{objectType:p.objectType}:{}),
    ...(p.interfaceId?{interfaceId:p.interfaceId}:{}),
    ...(p.allowedObjectTypeIds?{allowedObjectTypeIds:p.allowedObjectTypeIds}:{}),
    ...(p.inputMode?{inputMode:p.inputMode}:{}),
    ...(p.visibility?{visibility:p.visibility}:{}),
    ...(p.allowMultiple!==undefined?{allowMultiple:p.allowMultiple}:{}),
    ...(!p.secret&&p.enumValues?{enumValues:p.enumValues}:{}),
    ...(!p.secret&&p.constraints?{constraints:Object.fromEntries(
      ["min","max","minLength","maxLength","minItems","maxItems","pattern","allowedValues"].filter(key=>(p.constraints as Record<string,unknown>)[key]!==undefined)
        .map(key=>[key,(p.constraints as Record<string,unknown>)[key]]))}:{}),
    ...(p.typeClasses?{typeClasses:p.typeClasses.map(value=>({kind:value.kind,name:value.name}))}:{}),
    ...(p.defaultValue?{defaultValue:{kind:p.defaultValue.kind,
      ...(p.defaultValue.objectParameterId?{objectParameterId:p.defaultValue.objectParameterId}:{}),
      ...(p.defaultValue.propertyId?{propertyId:p.defaultValue.propertyId}:{})}}:{})};
}

/** Static authoring context only. A descriptor never grants execution authority. */
export function actionResponseAgentDescriptor(action:ActionTypeDefinition,definitionSha256:string):Record<string,unknown>{
  return structuredClone({descriptorVersion:2,actionTypeId:action.id,actionTypeVersion:action.version,definitionSha256,
    title:action.title,description:action.description,operation:action.operation,objectTypes:action.objectTypes,
    executionMode:action.executionMode,executor:action.executor?{name:action.executor.name,supported:action.executor.supported}:null,
    parameters:action.parameters.map(parameterDescriptor),effectKinds:[...new Set(action.effects.map(e=>e.kind))],
    preparationOnly:true,independentReviewRequired:true,
    executionAuthority:"The host rechecks current publication, target policy, principal access, approval, write gate and source concurrency at execution. This static descriptor does not establish readiness or successful effects."});
}
