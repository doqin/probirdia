import type { Game } from './types';

/**
 * Which games this browser has beaten. A game counts as beaten once the player reaches its
 * ending without running out of hearts. It lives in localStorage like the save file, so it is
 * per browser, not per account.
 */
const beatenKey = (slug: string) => `probirdia:beaten:${slug}`;

export function hasBeaten(slug: string): boolean {
  try {
    return localStorage.getItem(beatenKey(slug)) === '1';
  } catch {
    return false;
  }
}

export function markBeaten(slug: string): void {
  try {
    localStorage.setItem(beatenKey(slug), '1');
  } catch {
    /* private mode: the game stays locked next time, nothing else breaks */
  }
}

/**
 * The game the player still has to beat before `game` opens, or null when it is open.
 * A requirement that points at a game that is not published (deleted, back to draft) is ignored,
 * so a game can never be locked behind something nobody can play.
 */
export function lockedBy(
  game: Pick<Game, 'slug' | 'requires'>,
  all: Pick<Game, 'slug' | 'title'>[],
  beaten: (slug: string) => boolean = hasBeaten,
): Pick<Game, 'slug' | 'title'> | null {
  const slug = game.requires?.trim();
  if (!slug || slug === game.slug) return null;
  const needed = all.find((g) => g.slug === slug);
  return needed && !beaten(slug) ? needed : null;
}

/** Games that `slug` could require without making a loop (nothing that already requires it, directly or not). */
export function canRequire(slug: string, all: { slug: string; requires?: string | null }[]): string[] {
  const requires = new Map(all.map((g) => [g.slug, g.requires?.trim() || null]));
  const loops = (from: string) => {
    const seen = new Set<string>();
    for (let at: string | null | undefined = from; at && !seen.has(at); at = requires.get(at)) {
      if (at === slug) return true;
      seen.add(at);
    }
    return false;
  };
  return all.filter((g) => g.slug !== slug && !loops(g.slug)).map((g) => g.slug);
}
