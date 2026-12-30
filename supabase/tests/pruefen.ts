// Kleine Vergleiche, auch für Tests ohne Supabase
export function gleich(a: unknown, b: unknown, was: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${was}: erwartet ${y}, bekommen ${x}`);
}
export function wahr(x: unknown, was: string) { if (!x) throw new Error(was); }
