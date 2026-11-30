// Reads a q2c_document JSON on stdin, writes the PDF to stdout (used by the local UI end-to-end harness).
import { q2cPdf } from '../../supabase/functions/corporate-q2c/q2c-pdf.ts';
const doc = JSON.parse(await new Response(Deno.stdin.readable).text());
await Deno.stdout.write(await q2cPdf(doc));
