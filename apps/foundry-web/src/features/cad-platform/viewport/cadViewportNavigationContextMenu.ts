type NavigationScope={active:boolean};
const scopes=new WeakMap<HTMLElement,Set<NavigationScope>>();
const origins=new WeakMap<Event,{element:HTMLElement;scope:NavigationScope}>();

/** True only for a live navigation owner's observed false-to-true default flag.
 * No Three imports and no private controls fields are required. */
export function cadIsNavigationContextMenu(event:Event):boolean{
 const origin=origins.get(event);
 return Boolean(origin?.scope.active&&origin.element===event.target);
}

/** Sandwich only the synchronous navigation constructor's event registrations.
 * Consumers keep native default prevention, while distinguishing that default
 * policy from explicit modal/cursor capture consumption. */
export function cadWithNavigationContextMenu<T extends {dispose():void}>(element:HTMLElement,create:()=>T):T{
 const scope:NavigationScope={active:true},eligible=new WeakSet<Event>();
 let registry=scopes.get(element);
 if(!registry){registry=new Set();scopes.set(element,registry);}
 registry.add(scope);
 const before=(event:Event)=>{
  // Multiple independent controls on one element must not erase provenance
  // already produced earlier in this same event's listener sequence.
  if(registry.values().next().value===scope)origins.delete(event);
  eligible.delete(event);
  if(!event.defaultPrevented)eligible.add(event);
 };
 const after=(event:Event)=>{
  const wasEligible=eligible.has(event);eligible.delete(event);
  if(scope.active&&wasEligible&&event.defaultPrevented)origins.set(event,{element,scope});
 };
 const cleanup=()=>{
  if(!scope.active)return;scope.active=false;
  element.removeEventListener('contextmenu',before);element.removeEventListener('contextmenu',after);
  registry.delete(scope);if(registry.size===0)scopes.delete(element);
 };
 element.addEventListener('contextmenu',before);
 let owner:T;
 try{owner=create();}catch(cause){cleanup();throw cause;}
 element.addEventListener('contextmenu',after);
 const dispose=owner.dispose;
 owner.dispose=()=>{cleanup();dispose.call(owner);};
 return owner;
}
