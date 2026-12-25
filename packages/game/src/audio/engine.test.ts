import { describe, expect, it } from 'vitest';
import { contextNeedsResume } from './engine';

describe('contextNeedsResume', () => {
  it('wakes a context iOS interrupted for a phone call, not just a suspended one', () => {
    expect(contextNeedsResume('suspended')).toBe(true);
    expect(contextNeedsResume('interrupted')).toBe(true);
    expect(contextNeedsResume('running')).toBe(false);
    expect(contextNeedsResume('closed')).toBe(false);
  });
});
