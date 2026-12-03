import { describe, expect, it } from 'vitest';
import { emptyPresentation, sceneLook, withSceneLook } from '../src/lib/look';
import { resolveScene } from '../src/lib/presentation';
import { DEFAULT_OPTIONS } from '../src/lib/types';

describe('answer card position', () => {
  it('defaults to the usual place', () => {
    expect(resolveScene(emptyPresentation(), 'a').options).toEqual(DEFAULT_OPTIONS);
  });

  it('round-trips through a screen rule and overrides only what is set', () => {
    const look = { ...sceneLook(null, 'a'), options: { x: 50, width: 40 } };
    const p = withSceneLook(emptyPresentation(), 'a', look);
    expect(sceneLook(p, 'a').options).toEqual({ x: 50, width: 40 });
    expect(resolveScene(p, 'a').options).toEqual({ x: 50, y: DEFAULT_OPTIONS.y, width: 40 });
    expect(resolveScene(p, 'b').options).toEqual(DEFAULT_OPTIONS);
  });
});

describe('name tag position', () => {
  it('is not moved by default', () => {
    expect(resolveScene(emptyPresentation(), 'a').nametag).toEqual({ x: 0, y: 0 });
  });

  it('round-trips through a screen rule and moves only that screen', () => {
    const look = { ...sceneLook(null, 'a'), nametag: { x: 12 } };
    const p = withSceneLook(emptyPresentation(), 'a', look);
    expect(sceneLook(p, 'a').nametag).toEqual({ x: 12 });
    expect(resolveScene(p, 'a').nametag).toEqual({ x: 12, y: 0 });
    expect(resolveScene(p, 'b').nametag).toEqual({ x: 0, y: 0 });
  });

  it('drops an emptied shift when saving', () => {
    const p = withSceneLook(emptyPresentation(), 'a', { ...sceneLook(null, 'a'), nametag: { x: Number.NaN } });
    expect(p.scenes[0].nametag).toEqual({});
  });
});

describe('scene start sound', () => {
  const base = { ...emptyPresentation(), music: { ding: { file: '/a.mp3' } } };

  it('round-trips through a screen rule and applies only to that screen', () => {
    const p = withSceneLook(base, 'a', { ...sceneLook(base, 'a'), sfx: 'ding' });
    expect(sceneLook(p, 'a').sfx).toBe('ding');
    expect(resolveScene(p, 'a').sfx).toBe('ding');
    expect(resolveScene(p, 'b').sfx).toBeUndefined();
  });

  it('is left out of the rule when empty', () => {
    const p = withSceneLook(base, 'a', sceneLook(base, 'a'));
    expect(p.scenes[0].sfx).toBeUndefined();
  });
});
