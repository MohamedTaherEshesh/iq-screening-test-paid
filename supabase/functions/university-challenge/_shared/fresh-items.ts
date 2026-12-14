type BankItem = {
  legacy_id: string;
  idea_fingerprint?: string | null;
  prompt_en?: string | null;
  prompt_ar?: string | null;
};

export function itemKeys(item: BankItem): string[] {
  const keys = ['id:' + item.legacy_id];
  const fingerprint = item.idea_fingerprint?.trim();
  if (fingerprint) keys.push('idea:' + fingerprint);
  for (const lang of ['en', 'ar'] as const) {
    const prompt = item['prompt_' + lang as 'prompt_en' | 'prompt_ar']
      ?.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim();
    if (prompt) keys.push(lang + ':' + prompt);
  }
  return keys;
}

export function takeFreshItems<T extends BankItem>(
  pool: T[], count: number, usedKeys: Set<string>,
): T[] {
  const result: T[] = [];
  for (const item of pool) {
    if (result.length === count) break;
    const keys = itemKeys(item);
    if (keys.some((key) => usedKeys.has(key))) continue;
    for (const key of keys) usedKeys.add(key);
    result.push(item);
  }
  return result;
}
