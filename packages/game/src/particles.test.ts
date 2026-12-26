import { describe, expect, it } from 'vitest';
import { Particles } from './particles';

describe('particle budget', () => {
  it('refuses to exceed its budget and recycles finished sprites', () => {
    const p = new Particles(5);
    for (let i = 0; i < 20; i++) p.spawn('dust', 0, 0, 100);
    expect(p.count).toBe(5);
    p.update(200);
    expect(p.count).toBe(0);
    for (let i = 0; i < 5; i++) p.spawn('smoke', 0, 0, 200);
    expect(p.container.children).toHaveLength(5);
  });
});
