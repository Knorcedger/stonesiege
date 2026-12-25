import { describe, expect, it } from 'vitest';
import { controlsList, firstRunTipText, tooltipIntro } from './controlsHelp';
import { nextTrappedIndex } from './focusTrap';
import { minimapPixel } from './minimap';

const text = (coarse: boolean): string => [
  ...controlsList(coarse).map(({ how }) => how),
  tooltipIntro(coarse).lead,
  firstRunTipText('idleVillager', coarse),
  firstRunTipText('boxSelect', coarse),
].join(' ');

describe('how to control', () => {
  it('never tells a touch player to hover, click or press a key', () => {
    expect(text(true)).not.toMatch(/hover|click|shift|ctrl|\besc\b|press/i);
  });

  it('explains the touch gestures nothing on screen reveals', () => {
    expect(text(true)).toMatch(/hold a finger on the map until a ring appears, then drag a box/i);
    expect(text(true)).toMatch(/tap it twice/i);
    expect(text(true)).toMatch(/two fingers/i);
    expect(text(true)).toMatch(/badge/i);
  });

  it('gives mouse players their own list', () => {
    expect(text(false)).not.toMatch(/finger|pinch|\btap\b/i);
    expect(text(false)).toMatch(/right-click/i);
  });
});

describe('nextTrappedIndex', () => {
  it('wraps at both ends of the dialog and pulls stray focus back in', () => {
    expect(nextTrappedIndex(2, 3, false)).toBe(0);
    expect(nextTrappedIndex(0, 3, true)).toBe(2);
    expect(nextTrappedIndex(-1, 3, false)).toBe(0);
    expect(nextTrappedIndex(-1, 3, true)).toBe(2);
  });

  it('leaves ordinary moves to the browser', () => {
    expect(nextTrappedIndex(1, 3, false)).toBeNull();
    expect(nextTrappedIndex(-1, 0, false)).toBeNull();
  });
});

describe('minimapPixel', () => {
  it('maps the same spot to the same map pixel at every drawn size', () => {
    for (const size of [120, 168, 200]) {
      const at = minimapPixel(10 + size / 2, 20 + size / 4, { left: 10, top: 20, width: size, height: size });
      expect(at.x).toBeCloseTo(84);
      expect(at.y).toBeCloseTo(42);
    }
  });
});
