export function decimal(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value !== "string" || !/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(value.trim())) return NaN;
  return Number(value.trim().replace(",", "."));
}
export function validPh(value) { const n=decimal(value); return Number.isFinite(n) && n>=0 && n<=14; }
export function validValues(values) { return values.filter(validPh).map(decimal).sort((a,b)=>a-b); }
export function median(values) { const a=validValues(values), n=a.length, m=Math.floor(n/2); return n ? n%2?a[m]:(a[m-1]+a[m])/2 : null; }
export function mean(values) { const a=validValues(values); return a.length?a.reduce((s,v)=>s+v,0)/a.length:null; }
export function stddev(values) { const a=validValues(values), avg=mean(a); return a.length?Math.sqrt(a.reduce((s,v)=>s+(v-avg)**2,0)/a.length):null; }
export function summarize(values) { const a=validValues(values); return {count:a.length,median:median(a),mean:mean(a),stddev:stddev(a),min:a[0]??null,max:a.at(-1)??null}; }
