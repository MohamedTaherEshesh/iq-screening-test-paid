// OMS-DEV-045: Deno 2 removed Object.prototype.__proto__. @pdf-lib/fontkit sets up class inheritance
// with `subClass.__proto__ = superClass`, so without the accessor the Arabic shaper has no plan()
// and every Arabic PDF fails ("this.shaper.plan is not a function"). This restores the standard
// accessor (the same one Node and browsers have) before fontkit loads. Import it before fontkit.
if (!Object.getOwnPropertyDescriptor(Object.prototype, '__proto__')) {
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
