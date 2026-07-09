import { describe, expect, it } from 'vitest';
import { levenshtein, maskWord, normalizeGuess } from '../src/game/text';

describe('normalizeGuess', () => {
  it('приводит регистр, ё и пробелы', () => {
    expect(normalizeGuess('  Ёжик  ')).toBe('ежик');
    expect(normalizeGuess('ВОЗДУШНЫЙ    ШАР')).toBe('воздушный шар');
  });
});

describe('maskWord', () => {
  it('прячет буквы, оставляя пробелы и дефисы', () => {
    expect(maskWord('кит', new Set())).toBe('_ _ _');
    expect(maskWord('воздушный шар', new Set())).toBe(
      '_ _ _ _ _ _ _ _ _   _ _ _',
    );
  });

  it('показывает открытые подсказкой буквы', () => {
    expect(maskWord('кит', new Set([0]))).toBe('к _ _');
  });
});

describe('levenshtein', () => {
  it('считает расстояние', () => {
    expect(levenshtein('кит', 'кит')).toBe(0);
    expect(levenshtein('кит', 'кот')).toBe(1);
    expect(levenshtein('слон', 'клоун')).toBe(2);
    expect(levenshtein('', 'аб')).toBe(2);
  });
});
