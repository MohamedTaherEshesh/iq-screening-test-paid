// OMS-DEV-045 / OMS-MND-261130-34: @pdf-lib/fontkit sets up class inheritance with `subClass.__proto__ = superClass`.
// Deno 2.0-2.1 (the Supabase Edge runtime today) has no Object.prototype.__proto__ at all; newer Deno (seen on 2.9)
// has the property but its setter does nothing. Either way the Arabic shaper has no plan() and every Arabic PDF
// fails ("this.shaper.plan is not a function"). So we test whether the setter really works, not whether it exists,
// and only then install the standard accessor (the one Node and browsers have). Import this before fontkit.
function protoSetterWorks(): boolean {
  const parent = {};
  const probe: Record<string, unknown> = {};
  try { (probe as { __proto__: unknown }).__proto__ = parent; } catch { return false; }
  return Object.getPrototypeOf(probe) === parent;
}
if (!protoSetterWorks()) {
  Object.defineProperty(Object.prototype, '__proto__', {
    configurable: true,
    enumerable: false,
    get() { return Object.getPrototypeOf(this); },
    set(v: unknown) {
      if ((typeof v === 'object' || typeof v === 'function') && Object(this) === this) Object.setPrototypeOf(this, v as object | null);
    },
  });
}
export {};
