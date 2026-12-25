import { describe, expect, it } from 'vitest';
import { backAction } from './backNavigation';

const nothing = { endScreen: false, help: false, paused: false, placing: false, armed: false };

describe('backAction', () => {
  it('undoes the topmost thing first', () => {
    const all = { endScreen: true, help: true, paused: true, placing: true, armed: true };
    expect(backAction(all)).toBe('endScreen');
    expect(backAction({ ...all, endScreen: false })).toBe('closeHelp');
    expect(backAction({ ...all, endScreen: false, help: false })).toBe('resume');
    expect(backAction({ ...nothing, placing: true, armed: true })).toBe('cancelPlacement');
    expect(backAction({ ...nothing, armed: true })).toBe('clearArmedVerb');
  });

  it('pauses a running match, and a second press resumes it', () => {
    expect(backAction(nothing)).toBe('pause');
    expect(backAction({ ...nothing, paused: true })).toBe('resume');
  });
});
