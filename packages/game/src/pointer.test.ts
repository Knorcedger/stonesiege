import { describe, expect, it } from 'vitest';
import { isCoarsePointer } from './pointer';

const win = (coarse: boolean, search = '') => ({
  matchMedia: (query: string) => ({ matches: query === '(pointer: coarse)' && coarse }),
  location: { search },
});

describe('isCoarsePointer', () => {
  it('follows the main pointer of the device', () => {
    expect(isCoarsePointer(win(true), false)).toBe(true);
    expect(isCoarsePointer(win(false), false)).toBe(false);
    expect(isCoarsePointer(undefined, false)).toBe(false);
  });

  it('honours ?touch=1 in dev builds only', () => {
    expect(isCoarsePointer(win(false, '?touch=1'), true)).toBe(true);
    expect(isCoarsePointer(win(false, '?touch=1'), false)).toBe(false);
  });
});
