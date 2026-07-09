/** Нормализация догадки: регистр, ё->е, лишние пробелы */
export function normalizeGuess(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

/** Маска слова: буквы -> «_», кроме открытых подсказкой; пробелы и дефисы видны */
export function maskWord(word: string, revealed: ReadonlySet<number>): string {
  return [...word]
    .map((ch, i) => (/[а-яёa-z]/i.test(ch) && !revealed.has(i) ? '_' : ch))
    .join(' ');
}

/** Расстояние Левенштейна — для подсказки «почти угадал» */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i, ...new Array<number>(n)];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[n];
}
