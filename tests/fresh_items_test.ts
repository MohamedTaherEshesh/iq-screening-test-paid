import { assertEquals } from 'jsr:@std/assert@1';
import { itemKeys, takeFreshItems } from '../supabase/functions/university-challenge/_shared/fresh-items.ts';

Deno.test('excludes previous and same-paper fingerprints and text in either language', () => {
  const used = new Set(itemKeys({ legacy_id: 'old', idea_fingerprint: 'prior', prompt_ar: 'ما العدد؟' }));
  const first = takeFreshItems([
    { legacy_id: 'prior-variant', idea_fingerprint: 'prior' },
    { legacy_id: 'arabic-copy', prompt_ar: 'ما   العدد' },
    { legacy_id: 'new', idea_fingerprint: 'new-family', prompt_en: 'Which shape?' },
    { legacy_id: 'new-variant', idea_fingerprint: 'new-family' },
  ], 2, used);
  assertEquals(first.map((item) => item.legacy_id), ['new']);
  const next = takeFreshItems([
    { legacy_id: 'new' },
    { legacy_id: 'other-domain-copy', prompt_en: 'WHICH SHAPE!' },
    { legacy_id: 'different', prompt_en: 'Which number?' },
  ], 1, used);
  assertEquals(next.map((item) => item.legacy_id), ['different']);
});
