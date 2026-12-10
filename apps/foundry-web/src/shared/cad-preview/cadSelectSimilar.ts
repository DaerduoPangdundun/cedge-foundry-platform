export function cadSelectSimilar<T>(items: Iterable<T>, samples: readonly T[], properties: (item: T) => readonly [layer:string|number, type:string]): T[] {
  const key=(item:T)=>JSON.stringify(properties(item));
  const sampleKeys=new Set(samples.map(key));
  return Array.from(items).filter(item=>sampleKeys.has(key(item)));
}
