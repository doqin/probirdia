import { describe, expect, it } from 'vitest';
import { canRequire, lockedBy } from '../src/lib/progress';
import { sortGameRows, toGame, type GameRow } from '../src/lib/remote';

const title = (en: string) => ({ en });
const games = [
  { slug: 'a', title: title('A') },
  { slug: 'b', title: title('B') },
];

describe('lockedBy', () => {
  it('is open without a requirement', () => {
    expect(lockedBy({ slug: 'b' }, games, () => false)).toBeNull();
  });
  it('is locked until the required game is beaten', () => {
    expect(lockedBy({ slug: 'b', requires: 'a' }, games, () => false)?.slug).toBe('a');
    expect(lockedBy({ slug: 'b', requires: 'a' }, games, (s) => s === 'a')).toBeNull();
  });
  it('ignores a requirement on a game that is not published, or on itself', () => {
    expect(lockedBy({ slug: 'b', requires: 'gone' }, games, () => false)).toBeNull();
    expect(lockedBy({ slug: 'b', requires: 'b' }, games, () => false)).toBeNull();
  });
});

describe('canRequire', () => {
  it('offers every other game, but nothing that would loop back', () => {
    const all = [{ slug: 'a' }, { slug: 'b', requires: 'a' }, { slug: 'c', requires: 'b' }, { slug: 'd' }];
    expect(canRequire('a', all).sort()).toEqual(['d']);
    expect(canRequire('d', all).sort()).toEqual(['a', 'b', 'c']);
  });
  it('does not hang on an existing loop', () => {
    const all = [{ slug: 'x', requires: 'y' }, { slug: 'y', requires: 'x' }, { slug: 'z' }];
    expect(canRequire('z', all).sort()).toEqual(['x', 'y']);
  });
});

describe('game order', () => {
  it('sorts by the editor order, then by title', () => {
    const rows = [
      { title: 'Zed', sort_order: 0 },
      { title: 'Beta', sort_order: 1 },
      { title: 'Alpha', sort_order: 1 },
      { title: 'Old row' },
    ];
    expect(sortGameRows(rows).map((r) => r.title)).toEqual(['Old row', 'Zed', 'Alpha', 'Beta']);
  });
  it('carries the requirement into the game', () => {
    const row = { id: 'g', slug: 's', title: 'S', summary: '', description: '', requires: ' a ', status: 'published' } as GameRow;
    expect(toGame(row, [], new Map()).requires).toBe('a');
  });
});
