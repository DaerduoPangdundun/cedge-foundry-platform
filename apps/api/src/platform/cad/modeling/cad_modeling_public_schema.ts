import {z} from "zod";

const schemaObject=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
function walkSchema(value:unknown,transform:(node:Record<string,unknown>)=>Record<string,unknown>):unknown{
  if(Array.isArray(value))return value.map(item=>walkSchema(item,transform));
  if(!schemaObject(value))return value;
  return transform(Object.fromEntries(Object.entries(value)
    .map(([key,item])=>[key,["const","enum","default","examples"].includes(key)?item:walkSchema(item,transform)])));
}

type ClosedBranch={type:"object";properties:Record<string,unknown>;required:string[];additionalProperties:false};
function closedBranch(value:unknown):value is ClosedBranch{
  return schemaObject(value)&&Object.keys(value).length===4&&value.type==="object"&&value.additionalProperties===false
    &&schemaObject(value.properties)&&Array.isArray(value.required)&&value.required.every(key=>typeof key==="string");
}

const sameRule=(left:unknown,right:unknown)=>JSON.stringify(left)===JSON.stringify(right);
const internalRef="#/$defs/";
function schemaRule(value:unknown,definitions:Record<string,unknown>):Record<string,unknown>|undefined{
  if(!schemaObject(value))return;
  if(typeof value.$ref!=="string")return value;
  if(!value.$ref.startsWith(internalRef)||Object.keys(value).some(key=>key!=="$ref"&&key!=="description"))return;
  const target=definitions[value.$ref.slice(internalRef.length)];
  return schemaObject(target)?target:undefined;
}

function taggedBranches(node:Record<string,unknown>|undefined,tag:string,definitions:Record<string,unknown>){
  const branches=node?.oneOf;
  if(!Array.isArray(branches)||branches.length<2||!branches.every(closedBranch))return;
  const tagged=new Map<string,ClosedBranch>();
  for(const branch of branches){
    const tagRule=schemaRule(branch.properties[tag],definitions),label=tagRule?.const;
    if(!tagRule||Object.keys(tagRule).some(key=>key!=="type"&&key!=="const"&&key!=="description")
      ||tagRule.type!==undefined&&tagRule.type!=="string")return;
    if(typeof label!=="string"||tagged.has(label)||!branch.required.includes(tag))return;
    tagged.set(label,branch);
  }
  return tagged;
}

/** Advertise each parameter once and keep the strict branch rules under its discriminator. */
function parameterVariants(cases:Map<string,ClosedBranch>,tag:string,shared:Record<string,unknown>={},reference?:Record<string,unknown>){
  const branches=[...cases.values()],options=new Map<string,unknown[]>();
  for(const branch of branches)for(const [key,rule] of Object.entries(branch.properties)){
    if(key===tag||Object.hasOwn(shared,key))continue;
    const rules=options.get(key)??[];
    if(!rules.some(item=>sameRule(item,rule)))rules.push(rule);
    options.set(key,rules);
  }
  const required=branches[0]!.required.filter(key=>branches.every(branch=>branch.required.includes(key)));
  const conditions=[...cases].map(([label,branch])=>{
    const specific=Object.entries(branch.properties).filter(([key])=>(options.get(key)?.length??0)>1);
    const local=branch.required.filter(key=>!required.includes(key));
    return {if:{properties:{[tag]:{const:label}}},then:{
      propertyNames:{enum:Object.keys(branch.properties)},...(local.length?{required:local}:{}),
      ...(specific.length?{properties:Object.fromEntries(specific)}:{}),
    }};
  });
  return {type:"object",properties:{[tag]:{type:"string",enum:[...cases.keys()]},
    ...Object.fromEntries([...options].map(([key,rules])=>[key,rules.length===1?rules[0]:{anyOf:rules}]))},
    required,...(reference?{allOf:[reference]}:{}),
    if:{required:[tag]},then:{allOf:conditions}};
}

function packInternalDefinitions(schema:Record<string,unknown>):Record<string,unknown>{
  const definitions=schema.$defs;
  if(!schemaObject(definitions))return schema;
  const {$defs:_definitions,...root}=schema;
  const counts=new Map<string,number>(),pending:string[]=[];
  let supported=true;
  const visit=(value:unknown)=>walkSchema(value,node=>{
    if(["$id","$anchor","$dynamicAnchor","$dynamicRef","$recursiveRef","$recursiveAnchor","$defs","definitions"].some(key=>Object.hasOwn(node,key)))
      supported=false;
    if(typeof node.$ref!=="string")return node;
    const key=node.$ref.startsWith(internalRef)?node.$ref.slice(internalRef.length):"";
    if(!/^[a-z0-9_]+$/u.test(key)||!schemaObject(definitions[key])){supported=false;return node;}
    if(!counts.has(key))pending.push(key);
    counts.set(key,(counts.get(key)??0)+(Object.keys(node).length===1?1:2));
    return node;
  });
  visit(root);
  for(let index=0;supported&&index<pending.length;index++)visit(definitions[pending[index]!]);
  if(!supported)return schema;
  // Each reachable reference cycle keeps its entry definition since it has
  // both an incoming reference and a reference from within the cycle.
  const merge=(value:unknown):unknown=>walkSchema(value,node=>{
    if(typeof node.$ref!=="string")return node;
    const key=node.$ref.slice(internalRef.length);
    return counts.get(key)===1?merge(definitions[key]) as Record<string,unknown>:node;
  });
  const retained=Object.fromEntries(pending.filter(key=>counts.get(key)!>1).map(key=>[key,merge(definitions[key])]));
  return {...merge(root) as Record<string,unknown>,...(Object.keys(retained).length?{$defs:retained}:{})};
}

function factorClosedTaggedUnions(schema:Record<string,unknown>,tag:string):Record<string,unknown>{
  const definitions=schemaObject(schema.$defs)?schema.$defs:{};
  return walkSchema(schema,node=>{
    if(Object.keys(node).some(key=>key!=="oneOf"&&key!=="description"))return node;
    const cases=taggedBranches(node,tag,definitions);
    if(!cases)return node;
    const branches=[...cases.values()],keys=new Set(branches.flatMap(branch=>Object.keys(branch.properties)));
    const shared=[...keys].flatMap(key=>{
      const uses=branches.filter(branch=>Object.hasOwn(branch.properties,key));
      const rule=uses[0]?.properties[key];
      return uses.length>1&&uses.every(branch=>sameRule(branch.properties[key],rule))?[[key,rule] as const]:[];
    });
    if(!shared.length)return node;
    const required=branches[0]!.required.filter(key=>branches.every(branch=>branch.required.includes(key)));
    const properties=Object.fromEntries(shared);
    // Keep shared fields visible once while each branch still admits only its own fields.
    return {...node,type:"object",properties,required,unevaluatedProperties:false,oneOf:branches.map(branch=>{
      const local=branch.required.filter(key=>!required.includes(key));
      const restrictNames=shared.some(([key])=>!Object.hasOwn(branch.properties,key));
      return {properties:Object.fromEntries(Object.entries(branch.properties).filter(([key])=>!Object.hasOwn(properties,key))),
        ...(restrictNames?{propertyNames:{enum:Object.keys(branch.properties)}}:{}),
        ...(local.length?{required:local}:{})};
    })};
  }) as Record<string,unknown>;
}

/** Collapse local definition aliases whose sibling rules are already enforced by the target. */
function compactModelingDefinitions(schema:Record<string,unknown>):Record<string,unknown>{
  const definitions=schema.$defs;if(!schemaObject(definitions))return schema;
  const refKey=(value:unknown):string|undefined=>{
    if(typeof value!=="string")return;
    const match=/^#\/\$defs\/([^/]+)$/u.exec(value);
    return match?.[1]?.replace(/~1/gu,"/").replace(/~0/gu,"~");
  };
  let supported=true;
  walkSchema(schema,node=>{if(typeof node.$ref==="string"&&node.$ref.startsWith("#/$defs/")&&!Object.hasOwn(definitions,refKey(node.$ref)??""))supported=false;return node;});
  if(!supported)return schema;
  const aliases=new Map<string,string>();
  for(const key of Object.keys(definitions)){
    let current=key,cycle=false;const visited=new Set<string>();
    for(;;){
      if(visited.has(current)){cycle=true;break;}visited.add(current);
      const value=definitions[current];if(!schemaObject(value))break;
      const target=refKey(value.$ref);if(target===undefined||!Object.hasOwn(definitions,target))break;
      const rules=definitions[target];
      if(!schemaObject(rules)||Object.entries(value).some(([key,rule])=>key!=="$ref"&&(!Object.hasOwn(rules,key)||!sameRule(rules[key],rule))))break;
      current=target;
    }
    if(current!==key&&!cycle)aliases.set(key,current);
  }
  const kept=Object.keys(definitions).filter(key=>!aliases.has(key)),names=new Map(kept.map((key,index)=>[key,index.toString(36)]));
  const rewrite=(value:unknown)=>walkSchema(value,node=>{
    const key=refKey(node.$ref),name=key===undefined?undefined:names.get(aliases.get(key)??key);
    return name===undefined?node:{...node,$ref:"#/$defs/"+name};
  });
  const {$defs:_definitions,...root}=schema;
  return {...rewrite(root) as Record<string,unknown>,$defs:Object.fromEntries(kept.map(key=>[names.get(key)!,rewrite(definitions[key])]))};
}
function factorClosedRootProperties(schema:Record<string,unknown>,keys:readonly string[]):Record<string,unknown>{
  const root=schema.properties,definitions=schema.$defs;
  const name="t";
  if(!schemaObject(root)||!schemaObject(definitions)||Object.hasOwn(definitions,name))return schema;
  const branches=keys.map(key=>root[key]);
  if(branches.length<2||!branches.every(closedBranch))return schema;
  const fields=new Set(branches.flatMap(branch=>Object.keys(branch.properties)));
  const shared=Object.fromEntries([...fields].map(field=>{
    const rules=branches.filter(branch=>Object.hasOwn(branch.properties,field)).map(branch=>branch.properties[field]);
    const first=rules[0];
    if(rules.every(rule=>sameRule(first,rule)))return [field,first];
    if(!schemaObject(first)||typeof first.maximum!=="number")return [field,{}];
    const {maximum,...base}=first;
    let widest=maximum;
    for(const rule of rules){
      if(!schemaObject(rule))return [field,{}];
      const {maximum:limit,...rest}=rule;
      if(typeof limit!=="number"||!sameRule(base,rest))return [field,{}];
      widest=Math.max(widest,limit);
    }
    return [field,{...base,maximum:widest}];
  }));
  const required=branches[0]!.required.filter(field=>branches.every(branch=>branch.required.includes(field)));
  const reference={$ref:internalRef+name},properties={...root};
  // Keep forbidden properties impossible after client schema normalization.
  const forbidden={oneOf:[{},{}]};
  for(const [index,branch] of branches.entries()){
    const ownRequired=branch.required.filter(field=>!required.includes(field));
    const ownRules=Object.fromEntries([...fields].flatMap(field=>{
      if(!Object.hasOwn(branch.properties,field))return [[field,forbidden]];
      return sameRule(branch.properties[field],shared[field])?[]:[[field,branch.properties[field]]];
    }));
    properties[keys[index]!] = {allOf:[reference],properties:ownRules,...(ownRequired.length?{required:ownRequired}:{})};
  }
  return {...schema,properties,$defs:{...definitions,[name]:{type:"object",properties:shared,required,additionalProperties:false}}};
}

/** Shared shapes keep strict modeling schemas below client compaction thresholds without flattening unions. */
export function modelingJsonSchema(schema:z.ZodType,sharedUnionTag?:string,sharedRootProperties?:readonly string[]):Record<string,unknown>{
  const json=z.toJSONSchema(schema,{reused:"ref",override:({zodSchema,jsonSchema})=>{
    if(zodSchema._zod.def.type!=="tuple"||zodSchema._zod.def.rest)return;
    const items=jsonSchema.prefixItems;
    if(!Array.isArray(items)||!items.length||!items.every(item=>JSON.stringify(item)===JSON.stringify(items[0])))return;
    // The Zod tuple is closed, even in Zod versions that omit its length from JSON Schema.
    delete jsonSchema.prefixItems;jsonSchema.items=items[0]!;jsonSchema.minItems=items.length;jsonSchema.maxItems=items.length;
  }}) as Record<string,unknown>;
  const compact=compactModelingDefinitions(json);
  const unions=sharedUnionTag?packInternalDefinitions(factorClosedTaggedUnions(compact,sharedUnionTag)):compact;
  return sharedRootProperties?factorClosedRootProperties(unions,sharedRootProperties):unions;
}

function publishTaggedParameterVariants(schema:Record<string,unknown>,tag:string):Record<string,unknown>{
  const definitions=schemaObject(schema.$defs)?schema.$defs:{};
  return walkSchema(schema,node=>{
    if(Object.keys(node).some(key=>key!=="oneOf"&&key!=="description"))return node;
    const cases=taggedBranches(node,tag,definitions);
    if(!cases)return node;
    const {oneOf:_previous,...rest}=node;
    return {...rest,...parameterVariants(cases,tag)};
  }) as Record<string,unknown>;
}

export function modelingAuthoringJsonSchema(model:z.ZodType):Record<string,unknown>{
  return packInternalDefinitions(publishTaggedParameterVariants(modelingJsonSchema(model),"kind"));
}

/** Keep every STEP operation and parameter discoverable while enforcing its exact rules by operation. */
export function modelingStepEditJsonSchema(model:z.ZodType):Record<string,unknown>{
  const variants=publishTaggedParameterVariants(modelingJsonSchema(model),"operation");
  return factorClosedRootProperties(packInternalDefinitions(variants),["inspectFaces","inspectEdges"]);
}

/** Use one set of parameter rules for both a new component and its later edits. */
export function modelingRevisionJsonSchema(model:z.ZodType):Record<string,unknown>{
  const schema=modelingJsonSchema(model);
  if(!schemaObject(schema.properties)||!schemaObject(schema.$defs))return schema;
  const root=schema.properties,definitions=schema.$defs;
  const resolve=(value:unknown)=>schemaRule(value,definitions);
  const commandSchema=resolve(resolve(root.commands)?.items);
  const commands=taggedBranches(commandSchema,"op",definitions);
  const update=commands?.get("update"),add=commands?.get("add"),remove=commands?.get("remove");
  const changes=resolve(update?.properties.changes),component=resolve(add?.properties.component);
  const kinds=taggedBranches(component,"kind",definitions);
  if(!commandSchema||!commands||commands.size!==3||!update||!add||!remove||!kinds?.size||!component||!changes
    ||Object.keys(component).some(key=>key!=="oneOf"&&key!=="description")||Object.hasOwn(changes,"allOf")
    ||!schemaObject(changes.properties)||changes.additionalProperties!==false||Object.hasOwn(definitions,"_p"))return schema;
  const entries=[...kinds.values()],updateRules=changes.properties;
  const shared=Object.fromEntries(Object.entries(updateRules).filter(([key,rule])=>{
    const uses=entries.filter(branch=>Object.hasOwn(branch.properties,key));
    return uses.length&&uses.every(branch=>sameRule(branch.properties[key],rule));
  }));
  if(!Object.keys(shared).length)return schema;
  const reference={$ref:"#/$defs/_p"},omit=(rules:Record<string,unknown>,keys:Record<string,unknown>)=>
    Object.fromEntries(Object.entries(rules).filter(([key])=>!Object.hasOwn(keys,key)));
  const separate=omit(updateRules,shared);
  const {additionalProperties:_closed,properties:_oldRules,...changeRules}=changes;
  const changeInput={...changeRules,allOf:[reference],...(Object.keys(separate).length?{properties:separate}:{}),unevaluatedProperties:false};
  const componentInput=parameterVariants(kinds,"kind",shared,reference);
  commands.set("update",{...update,properties:{...update.properties,changes:changeInput}});
  commands.set("add",{...add,properties:{...add.properties,component:componentInput}});
  definitions._p={type:"object",properties:shared};
  delete commandSchema.oneOf;
  Object.assign(commandSchema,parameterVariants(commands,"op"));
  // Operation-level instructions describe the controls without duplicating annotations in the wire schema.
  const structural=walkSchema(schema,({description:_description,...rules})=>rules) as Record<string,unknown>;
  const packed=packInternalDefinitions(publishTaggedParameterVariants(packInternalDefinitions(structural),"kind"));
  // Simple nested objects are already evaluated through their declared properties.
  // Keep them closed on the server without spending the client's schema budget on each closure.
  return walkSchema(packed,node=>{
    if(!closedBranch(node))return node;
    const {additionalProperties:_closed,...rules}=node;
    return {...rules,unevaluatedProperties:false};
  }) as Record<string,unknown>;
}
