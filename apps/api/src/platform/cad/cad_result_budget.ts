// Leave room for the CAD response envelope inside the operation registry's
// unchanged 512 KiB / 20,000 node budget. Never trim evidence inside a row.
export function fitsCadResultBudget(value: unknown): boolean {
  return fitsBudget(value,480*1024);
}
/** Internal quantity snapshot pages never cross the public operation boundary. */
export function fitsCadWorkerQuantityPageBudget(value:unknown):boolean{
  return fitsBudget(value,2*1024*1024);
}
function fitsBudget(value:unknown,maxBytes:number):boolean{
  const pending = [{value, depth: 0}];
  let nodes = 0;
  while (pending.length) {
    const item = pending.pop()!;
    if (++nodes > 19_000 || item.depth > 36) return false;
    if (item.value !== null && typeof item.value === "object")
      for (const child of Object.values(item.value)) pending.push({value: child, depth: item.depth + 1});
  }
  return Buffer.byteLength(JSON.stringify(value)) <= maxBytes;
}
