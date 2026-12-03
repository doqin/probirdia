import { DEFAULT_NAMETAG, DEFAULT_OPTIONS } from './types';
import type { NametagShift, OptionsBox, CharacterDef, TextKind, DialoguePosition, Presentation, PropDef, Slot, StageDef } from './types';

export const SLOT_X: Record<Slot, number> = { left: 14, center: 50, right: 86 };

export interface ResolvedScene {
  stage?: StageDef;
  dialogue: DialoguePosition;
  characters: { slot: Slot; id: string; def: CharacterDef }[];
  props: { id: string; def: PropDef }[];
  noteOn?: string;
  headingInArt: boolean;
  music?: string;
  /** Sound played once when the scene starts (a key of the game's `music`). */
  sfx?: string;
  /** Multipliers on the default text size (1 = default). */
  size: Record<TextKind, number>;
  /** Where the answer cards sit (percent of the stage). */
  options: Required<OptionsBox>;
  /** How far the name tag is moved (percent of the stage width). */
  nametag: Required<NametagShift>;
}

/** Merges every matching rule, in file order, into what one scene should look like. */
export function resolveScene(presentation: Presentation | undefined, sceneId: string): ResolvedScene {
  const out: ResolvedScene = { dialogue: 'bottom', characters: [], props: [], headingInArt: false, size: { heading: 1, text: 1, note: 1 }, options: { ...DEFAULT_OPTIONS }, nametag: { ...DEFAULT_NAMETAG } };
  if (!presentation) return out;

  let stageId: string | undefined;
  let dialogue: DialoguePosition | undefined;
  let slots: Partial<Record<Slot, string | null>> = {};
  let props: string[] = [];

  for (const rule of presentation.scenes) {
    if (rule.ids !== '*' && !rule.ids.includes(sceneId)) continue;
    if (rule.stage !== undefined) stageId = rule.stage;
    if (rule.dialogue !== undefined) dialogue = rule.dialogue;
    if (rule.characters !== undefined) slots = { ...slots, ...rule.characters };
    if (rule.props !== undefined) props = rule.props;
    if (rule.noteOn !== undefined) out.noteOn = rule.noteOn;
    if (rule.headingInArt !== undefined) out.headingInArt = rule.headingInArt;
    if (rule.music !== undefined) out.music = rule.music;
    if (rule.sfx !== undefined) out.sfx = rule.sfx;
    for (const k of ['x', 'y', 'width'] as const) {
      const v = rule.options?.[k];
      if (typeof v === 'number' && Number.isFinite(v)) out.options[k] = v;
    }
    for (const k of ['x', 'y'] as const) {
      const v = rule.nametag?.[k];
      if (typeof v === 'number' && Number.isFinite(v)) out.nametag[k] = v;
    }
    for (const [kind, pct] of Object.entries(rule.size ?? {}) as [TextKind, number | undefined][]) {
      if (pct && pct > 0) out.size[kind] = pct / 100;
    }
  }

  out.stage = stageId ? presentation.stages[stageId] : undefined;
  out.dialogue = dialogue ?? out.stage?.dialogue ?? 'bottom';
  for (const slot of Object.keys(slots) as Slot[]) {
    const id = slots[slot];
    if (id) out.characters.push({ slot, id, def: presentation.characters[id] });
  }
  out.props = props.map((id) => ({ id, def: presentation.props[id] }));
  return out;
}