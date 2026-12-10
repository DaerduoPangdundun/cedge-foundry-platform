/** Bounded decimal rationals: unit conversion is exact; round once on delivery. */
export type QuantityDecimal = {n: bigint; d: bigint};
export function quantityDecimal(value: string): QuantityDecimal {
  if (typeof value !== "string" || value.length > 80) throw new Error("Invalid quantity decimal");
  const match = /^([+-]?)(\d{1,32})(?:\.(\d{1,32}))?(?:[eE]([+-]?\d{1,2}))?$/u.exec(value);
  if (!match) throw new Error("Invalid quantity decimal");
  const power = (match[3]?.length ?? 0) - Number(match[4] ?? 0);
  if (Math.abs(power) > 48) throw new Error("Quantity decimal exceeds range");
  const n = BigInt((match[1] === "-" ? "-" : "") + match[2] + (match[3] ?? ""));
  return power >= 0 ? {n, d: 10n ** BigInt(power)} : {n: n * 10n ** BigInt(-power), d: 1n};
}
function gcd(a:bigint,b:bigint):bigint {a=a<0n?-a:a;while(b){[a,b]=[b,a%b];}return a||1n;}
function reduced(n:bigint,d:bigint):QuantityDecimal {const divisor=gcd(n,d);return {n:n/divisor,d:d/divisor};}
export const quantityAdd = (a:QuantityDecimal,b:QuantityDecimal) => reduced(a.n*b.d+b.n*a.d,a.d*b.d);
export const quantitySubtract = (a:QuantityDecimal,b:QuantityDecimal) => reduced(a.n*b.d-b.n*a.d,a.d*b.d);
export const quantityMultiply = (a:QuantityDecimal,b:QuantityDecimal) => reduced(a.n*b.n,a.d*b.d);
export function quantityFormat(value:QuantityDecimal,places=6):string {
  const sign=value.n<0n?"-":"",n=value.n<0n?-value.n:value.n,scale=10n**BigInt(places);
  let rounded=n*scale/value.d;if((n*scale%value.d)*2n>=value.d)rounded++;
  const digits=rounded.toString().padStart(places+1,"0");
  const result=places?digits.slice(0,-places)+"."+digits.slice(-places):digits;
  return (rounded?sign:"")+result.replace(/(\.\d*?[1-9])0+$|\.0+$/u,"$1");
}
