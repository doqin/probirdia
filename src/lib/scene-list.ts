import type { SceneRow } from './remote';

/**
 * The scene list in the editor: playing order, a search filter, and chapters.
 * Pure so it can be tested without a database.
 */

export const NO_CHAPTER = 'No chapter';

export function orderScenes(scenes: SceneRow[]): SceneRow[] {
  return [...scenes].sort((a, b) => a.position - b.position);
}

export function filterScenes(scenes: SceneRow[], query: string): SceneRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return scenes;
  return scenes.filter((scene) =>
    `${scene.key} ${scene.chapter ?? ''} ${scene.heading ?? ''} ${scene.text} ${scene.note_simple ?? ''}`
      .toLowerCase()
      .includes(q),
  );
}

export interface SceneGroup {
  chapter: string;
  scenes: SceneRow[];
}

/** Groups in the order the chapters first appear, which is playing order. */
export function groupByChapter(scenes: SceneRow[]): SceneGroup[] {
  const map = new Map<string, SceneRow[]>();
  for (const scene of scenes) {
    const chapter = scene.chapter?.trim() || NO_CHAPTER;
    map.set(chapter, [...(map.get(chapter) ?? []), scene]);
  }
  return [...map.entries()].map(([chapter, list]) => ({ chapter, scenes: list }));
}

/** A position that sits between two neighbours, so lists never need renumbering. */
export function positionBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return 0;
  if (before === undefined) return after! - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

export interface PositionUpdate {
  id: string;
  position: number;
}

/**
 * Moves `id` to just before/after `targetId` in playing order and returns the
 * position writes needed. Usually one (a half-way value); when neighbours share
 * a position (CSV imports, duplicates) a half-way value would not move anything,
 * so the list is renumbered instead.
 */
export function reorderScene(
  ordered: SceneRow[],
  id: string,
  targetId: string,
  side: 'before' | 'after',
): PositionUpdate[] {
  const moving = ordered.find((s) => s.id === id);
  if (!moving || id === targetId) return [];
  const rest = ordered.filter((s) => s.id !== id);
  const at = rest.findIndex((s) => s.id === targetId);
  if (at < 0) return [];
  const slot = side === 'before' ? at : at + 1;
  const next = [...rest.slice(0, slot), moving, ...rest.slice(slot)];

  const before = next[slot - 1]?.position;
  const after = next[slot + 1]?.position;
  const position = positionBetween(before, after);
  const fits = (before === undefined || position > before) && (after === undefined || position < after);
  if (fits && Number.isFinite(position)) return [{ id, position }];

  return next
    .map((s, index) => ({ id: s.id, position: index }))
    .filter((u) => u.position !== ordered.find((s) => s.id === u.id)?.position);
}
