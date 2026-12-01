import type { Game, Localized, Scene } from './types';
import { evaluate, parseCondition } from './condition';

/** One proverb taken at a branch, and whether it was the one the situation wanted. */
export interface Pick {
  slug: string;
  correct: boolean;
  /** The proverb that did fit here, when the pick was wrong. */
  intended?: string;
}

/** What the reveal card shows right after a proverb is picked. */
export interface Reveal {
  proverb: string;
  next: string;
  correct: boolean;
  /** Why this pick does or does not fit, written for this branch. */
  why?: Localized;
  /** The proverb that would have fitted, when the pick was wrong. */
  intended?: string;
}

/** One line of the History panel: a screen the player passed through, or a proverb they picked. */
export type TrailEntry = { scene: string } | { pick: string; correct: boolean };

/** Everything needed to resume a game. Plain JSON so it can live in localStorage. */
export interface PlayState {
  sceneId: string;
  items: string[];
  status: string[];
  /** Proverb slugs the player picked, in order. */
  chosen: string[];
  /** The same picks with their verdict, used by the reveal card and the recap. */
  picks: Pick[];
  /** Set after picking a proverb choice: the proverb card shown before moving on. */
  reveal: Reveal | null;
  /** Confidence hearts left. Absent in saves that predate lives; those count as full. */
  lives?: number;
  /** True once the hearts ran out: the game-over screen shows until the player starts over. */
  lost?: boolean;
  /** The proverb-preview list was shown (and passed) for this run. */
  previewed?: boolean;
  /** Screens seen and proverbs picked so far, in order, for the History panel. */
  trail?: TrailEntry[];
  /** A lesson segment drawn instead of the story: the quiz before it, or the review after it. */
  segment?: 'preview' | 'review';
}

/** Two wrong proverbs and Minh gives up. */
export const MAX_LIVES = 2;

export const livesOf = (state: PlayState) => Math.max(0, state.lives ?? MAX_LIVES);

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];

export function currentScene(game: Game, state: PlayState): Scene {
  return game.scenes[state.sceneId];
}

const norm = (s: string) => s.trim().toLowerCase();

function pickRoute(state: PlayState, game: Game, scene: Scene): string {
  const facts = {
    items: state.items,
    status: state.status,
    relics: state.items.filter((i) => game.relics.some((r) => norm(r) === norm(i))).length,
  };
  for (const route of scene.routes ?? []) {
    if (!route.if || evaluate(parseCondition(route.if), facts)) return route.next;
  }
  throw new Error(`Route scene "${scene.id}" has no branch that fits (add a fallback with an empty condition).`);
}

/** Moves into a scene, applying what it gives; route scenes are passed straight through. */
function enter(state: PlayState, game: Game, id: string, hops = 0): PlayState {
  const scene = game.scenes[id];
  if (hops > 50) throw new Error(`Routes starting at "${id}" loop forever.`);
  const clears = scene.clears.map(norm);
  const next: PlayState = {
    ...state,
    sceneId: id,
    reveal: null,
    // route scenes show nothing, so they never reach the history
    trail: scene.routes ? state.trail : [...(state.trail ?? []), { scene: id }],
    items: union(state.items, scene.gives),
    status: union(
      state.status.filter((s) => !clears.includes(norm(s))),
      scene.status,
    ),
  };
  return scene.routes ? enter(next, game, pickRoute(next, game, scene), hops + 1) : next;
}

export function startState(game: Game): PlayState {
  return enter(
    { sceneId: game.start, items: [], status: [], chosen: [], picks: [], reveal: null, lives: MAX_LIVES },
    game,
    game.start,
  );
}

/** The proverb that fits this branch, if the scene says which one it is. */
function intendedOf(scene: Scene): string | undefined {
  return scene.choices.find((c) => c.proverb && c.correct)?.proverb;
}

export function choose(state: PlayState, game: Game, index: number): PlayState {
  const scene = currentScene(game, state);
  const choice = scene.choices[index];
  if (!choice || state.reveal) return state;
  if (choice.proverb) {
    const correct = choice.correct === true;
    const intended = correct ? undefined : intendedOf(scene);
    return {
      ...state,
      chosen: [...state.chosen, choice.proverb],
      picks: [...(state.picks ?? []), { slug: choice.proverb, correct, intended }],
      reveal: { proverb: choice.proverb, next: choice.next, correct, why: choice.why, intended },
      trail: [...(state.trail ?? []), { pick: choice.proverb, correct }],
      lives: correct ? livesOf(state) : livesOf(state) - 1,
    };
  }
  return enter(state, game, choice.next);
}

/** Splits the run's picks for the ending recap, so a wrong pick is never shown as learned. */
export function recapOf(state: PlayState): { well: string[]; revisit: Pick[] } {
  const picks = state.picks ?? [];
  if (!picks.length) return { well: [...new Set(state.chosen)], revisit: [] };
  const well = [...new Set(picks.filter((p) => p.correct).map((p) => p.slug))];
  const seen = new Set<string>();
  const revisit = picks.filter((p) => {
    if (p.correct || seen.has(p.slug)) return false;
    seen.add(p.slug);
    return true;
  });
  return { well, revisit };
}

/**
 * "Try again" after a game over: straight back to the first stage, skipping the title card and the
 * proverb preview the player has already been through.
 */
export function retryState(game: Game): PlayState {
  const fresh = startState(game);
  if (currentScene(game, fresh).phase !== 'title') return fresh;
  return advance({ ...fresh, previewed: true }, game);
}

/** Moves on from a plain scene or from a proverb reveal. */
export function advance(state: PlayState, game: Game): PlayState {
  if (state.reveal) {
    // the last heart went on this pick: the story stops here
    if (!state.reveal.correct && livesOf(state) <= 0) return giveUp(state, game);
    return enter(state, game, state.reveal.next);
  }
  const next = currentScene(game, state).next;
  return next ? enter(state, game, next) : state;
}

/** Out of hearts: moves to the game's game-over screen, if it has one, and ends the run. */
function giveUp(state: PlayState, game: Game): PlayState {
  const over = Object.values(game.scenes).find((s) => s.phase === 'gameover');
  return { ...state, reveal: null, lost: true, sceneId: over?.id ?? state.sceneId };
}

export function isEnd(game: Game, state: PlayState): boolean {
  const scene = currentScene(game, state);
  return !state.reveal && (!!state.lost || (!scene.next && scene.choices.length === 0));
}

/** The title card's PLAY: a game that teaches proverbs opens with the preview quiz first. */
export function begin(state: PlayState, game: Game, taught: number): PlayState {
  if (taught > 0 && !state.previewed) return { ...state, segment: 'preview' };
  return advance(state, game);
}

/** Leaves the preview quiz and starts the story. */
export function finishPreview(state: PlayState, game: Game): PlayState {
  return advance({ ...state, segment: undefined, previewed: true }, game);
}

export const openReview = (state: PlayState): PlayState => ({ ...state, segment: 'review' });
export const closeReview = (state: PlayState): PlayState => ({ ...state, segment: undefined });

/** Saved games can go stale when a teacher edits the sheet; discard them if they no longer fit. */
export function isValidState(game: Game, value: unknown): value is PlayState {
  const s = value as PlayState;
  return (
    !!s &&
    typeof s.sceneId === 'string' &&
    s.sceneId in game.scenes &&
    !game.scenes[s.sceneId].routes &&
    Array.isArray(s.items) &&
    Array.isArray(s.status) &&
    Array.isArray(s.chosen) &&
    // saves written before the reveal learned about verdicts have no picks yet
    (s.picks === undefined || Array.isArray(s.picks)) &&
    (s.lives == null || typeof s.lives === 'number') &&
    (s.trail == null || Array.isArray(s.trail)) &&
    (s.segment == null || s.segment === 'preview' || s.segment === 'review') &&
    (s.reveal === null || (typeof s.reveal === 'object' && s.reveal.next in game.scenes))
  );
}
