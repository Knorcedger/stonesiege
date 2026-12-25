import { describe, expect, it } from 'vitest';
import { tooltipOpensOn } from './tooltip';

describe('tooltipOpensOn', () => {
  it('keeps a tap from opening a tip, but lets a hold ask for one', () => {
    expect(tooltipOpensOn('hover', 'touch')).toBe(false);
    expect(tooltipOpensOn('focus', 'touch', false)).toBe(false);
    expect(tooltipOpensOn('hold', 'touch')).toBe(true);
  });

  it('opens on mouse hover and keyboard focus, not on a mouse hold', () => {
    expect(tooltipOpensOn('hover', 'mouse')).toBe(true);
    expect(tooltipOpensOn('focus', '', true)).toBe(true);
    expect(tooltipOpensOn('hold', 'mouse')).toBe(false);
  });
});
