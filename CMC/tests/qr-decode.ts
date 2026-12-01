// Checks for the fixture verification QR, or its absence, on every matching PNG.
import jsQR from 'npm:jsqr@1.4.0';
import { PNG } from 'npm:pngjs@7.0.0';
import { Buffer } from 'node:buffer';
const dir = Deno.args[0];
const expectNoQr = Deno.args[1] === '--absent';
let fails = 0, n = 0;
for (const e of Deno.readDirSync(dir)) {
  if (!e.name.endsWith(".png") || !/(cert-.*-p1|report-.*-(p1|last))/.test(e.name)) continue;
  n++;
  const p = PNG.sync.read(Buffer.from(Deno.readFileSync(`${dir}/${e.name}`)));
  const r = jsQR(new Uint8ClampedArray(p.data), p.width, p.height);
  const good = expectNoQr ? !r : !!r && /^https:\/\/.+verify\.html\?c=MP-TEST-1234$/.test(r.data);
  console.log((good ? 'PASS ' : 'FAIL ') + `QR ${e.name}: ${r ? r.data : 'not decoded'}`); if (!good) fails++;
}
console.log(fails || !n ? `QR: ${fails} FAILED of ${n}` : `QR: ALL ${n} PASSED`); Deno.exit(fails || !n ? 1 : 0);
