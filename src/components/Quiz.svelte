<script lang="ts">
  import { pick, type GlossaryEntry, type Lang } from '../lib/types';
  import { PAGE_SIZE, blankOf, chunk, hintOf, isRightBlank, shuffled } from '../lib/review';
  import { t } from '../i18n/ui';

  /**
   * The lesson's two quiz segments, drawn over the stage:
   *  - preview (before the story): match each proverb to its definition;
   *  - review (after it): type the missing word of each proverb, with a hint bulb.
   * Nothing here costs a heart; it is practice, and wrong rows show the right answer.
   */
  let {
    mode,
    entries,
    lang = 'en',
    onDone,
    onPass,
  }: { mode: 'preview' | 'review'; entries: GlossaryEntry[]; lang?: Lang; onDone: () => void; onPass?: () => void } = $props();

  /** Review only: the rows still to be asked. Starts as every entry; each redo round shrinks to the ones missed. */
  let pool = $state<GlossaryEntry[] | null>(null);
  let missed = $state<GlossaryEntry[]>([]);
  let round = $state(0);
  const active = $derived(pool ?? entries);
  const pages = $derived(chunk(active, PAGE_SIZE));
  let page = $state(0);
  let checked = $state(false);
  /** preview: chosen definition slug per proverb; review: typed word per proverb. */
  let answers = $state<Record<string, string>>({});
  let openHint = $state<string | null>(null);
  let openRow = $state<string | null>(null);
  /** Which way the open list goes and how tall it may be, measured against the scrolling rows area. */
  let listUp = $state(false);
  let listMax = $state<number | undefined>(undefined);

  function toggleRow(ev: MouseEvent, slug: string) {
    if (openRow === slug) return (openRow = null);
    const btn = ev.currentTarget as HTMLElement;
    const area = btn.closest('.rows')?.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    if (area && window.matchMedia('(min-width: 40.01rem)').matches) {
      const below = area.bottom - b.bottom - 8;
      const above = b.top - area.top - 8;
      listUp = above > below;
      listMax = Math.max(120, Math.floor(listUp ? above : below));
    } else {
      listUp = false;
      listMax = undefined;
    }
    openRow = slug;
  }

  const rows = $derived(pages[page] ?? []);
  const last = $derived(page >= pages.length - 1);
  const options = $derived(shuffled(rows, `${mode}:${round}:${page}`));
  const heading = $derived(mode === 'preview' ? t('preview_title', lang) : round > 0 ? t('review_redo', lang) : t('review_title', lang));

  const right = (e: GlossaryEntry) =>
    mode === 'preview' ? (answers[e.slug] ?? '') === e.slug : isRightBlank(answers[e.slug] ?? '', e);
  const score = $derived(rows.filter(right).length);
  const complete = $derived(rows.every((e) => (answers[e.slug] ?? '').trim() !== ''));

  function check() {
    if (!complete) return;
    checked = true;
    if (mode === 'review') {
      // at least half right on this page earns the ding
      if (score * 2 >= rows.length) onPass?.();
      const slugs = new Set(missed.map((e) => e.slug));
      missed = [...missed, ...rows.filter((e) => !right(e) && !slugs.has(e.slug))];
    }
  }

  function next() {
    if (last) {
      // review: whatever was missed comes round again until every row is right
      if (mode === 'review' && missed.length) {
        for (const e of missed) delete answers[e.slug];
        pool = missed;
        missed = [];
        round += 1;
        page = 0;
        checked = false;
        openHint = null;
        openRow = null;
        return;
      }
      return onDone();
    }
    page += 1;
    checked = false;
    openHint = null;
    openRow = null;
  }
</script>

<svelte:window onkeydown={(ev) => { if (ev.key === 'Escape') openRow = null; }} />

<section class="quiz" aria-labelledby="quiz-title">
  <h2 id="quiz-title">{heading}</h2>
  <p class="count">{page + 1} / {pages.length}{#if round > 0} · {t('review_redo_note', lang)}{/if}</p>

  <ol class="rows" start={page * PAGE_SIZE + 1}>
    {#each rows as e, i (e.slug)}
      {@const ok = checked && right(e)}
      {@const bad = checked && !right(e)}
      <li class="row" class:review={mode === 'review'} class:ok class:bad>
        {#if mode === 'preview'}
          <div class="term">
            <strong>{e.term}</strong>
            {#if lang === 'en' && e.meaning.vi}<span class="vi-line">{e.meaning.vi}</span>{/if}
          </div>
          <div class="answer">
            <button
              type="button"
              class="pick"
              class:empty={!answers[e.slug]}
              aria-haspopup="listbox"
              aria-expanded={openRow === e.slug}
              aria-label={`${t('choose_definition', lang)}: ${e.term}`}
              disabled={checked}
              onclick={(ev) => toggleRow(ev, e.slug)}
            >
              <span>{answers[e.slug] ? pick(entries.find((x) => x.slug === answers[e.slug])!.meaning, lang) : t('choose_definition', lang)}</span>
              <span class="caret" aria-hidden="true">▼</span>
            </button>
            {#if openRow === e.slug}
              <ul class="options" class:up={listUp} style:max-height={listMax ? `${listMax}px` : undefined} role="listbox">
                {#each options as o (o.slug)}
                  <li role="option" aria-selected={answers[e.slug] === o.slug}>
                    <button type="button" onclick={() => { answers[e.slug] = o.slug; openRow = null; }}>{pick(o.meaning, lang)}</button>
                  </li>
                {/each}
              </ul>
            {/if}
            {#if bad}<p class="fix">{pick(e.meaning, lang)}</p>{/if}
          </div>
        {:else}
          {@const blank = blankOf(e)}
          {@const hint = hintOf(e, lang)}
          <div class="sentence">
            <span class="num">{page * PAGE_SIZE + i + 1}.</span>
            <span>
              {blank.before}<input
                class="gap"
                size={Math.max(blank.answer.length, 4)}
                aria-label={`${t('missing_word', lang)} ${page * PAGE_SIZE + i + 1}`}
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                bind:value={answers[e.slug]}
                disabled={checked}
              />{blank.after}
            </span>
          </div>
          <div class="hint">
            {#if bad}<span class="fix">{blank.answer}</span>{/if}
            <button
              type="button"
              class="bulb"
              aria-label={t('hint', lang)}
              aria-expanded={openHint === e.slug}
              onclick={() => (openHint = openHint === e.slug ? null : e.slug)}
              onmouseenter={() => (openHint = e.slug)}
              onmouseleave={() => (openHint = null)}
              onfocus={() => (openHint = e.slug)}
              onblur={() => (openHint = null)}
            >
              <svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
                <path fill="#ffd21f" d="M5 3h6v1h1v5h-1v1h-1v2H6v-2H5V9H4V4h1z" />
                <path fill="#f0a800" d="M10 4h1v5h-1v1H9V4zM6 12h4v1H6z" />
                <path fill="#8a6a1f" d="M7 4h2v4H7zM7 9h2v1H7z" />
                <path fill="#c9b9a0" d="M6 13h4v1H6z" />
              </svg>
            </button>
            {#if openHint === e.slug}<span class="tip" class:down={i < 2} role="tooltip">{hint}</span>{/if}
          </div>
        {/if}
        {#if checked}<span class="mark" aria-label={ok ? t('correct', lang) : t('incorrect', lang)}>{ok ? '✓' : '✗'}</span>{/if}
      </li>
    {/each}
  </ol>

  <div class="foot">
    {#if checked}<p class="score" role="status">{score} / {rows.length}</p>{/if}
    {#if !checked}
      <button class="btn go" disabled={!complete} onclick={check}>{t('check_answers', lang)}</button>
    {:else}
      <button class="btn go" onclick={next}>
        {last && mode === 'review' && missed.length ? t('redo_missed', lang) : last ? (mode === 'preview' ? t('start_story', lang) : t('finish_review', lang)) : t('continue', lang)}
      </button>
    {/if}
  </div>
</section>

<style>
  /* the deck's panel: a big white card with a sand border, floating over the blurred room */
  .quiz {
    position: absolute;
    z-index: 6;
    inset: 5% 5.5% 5% 5.5%;
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    padding: 1.6cqw 3cqw 1.4cqw;
    background: #fff;
    border: .55cqw solid #d6ccb5;
    border-radius: 3.6cqw;
    font-size: 1.9cqw;
    line-height: 1.15;
    color: var(--ink);
    box-shadow: 0 0 0 100vmax rgb(215 214 251 / .55);
    clip-path: inset(-100vmax);
  }
  h2 { margin: 0; text-align: center; font-size: calc(3.4cqw * var(--ui-quiz-title, 1)); letter-spacing: .03em; }
  .count { margin: 0 0 .6cqw; text-align: center; font-size: calc(1.4cqw * var(--ui-quiz-counter, 1)); opacity: .6; }
  /* long definitions scroll inside the panel; the button below never leaves it */
  .rows { list-style: none; margin: 0; padding: 0 .4cqw 0 0; display: grid; grid-auto-rows: max-content; align-content: space-evenly; gap: .6cqw; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  .row {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1.25fr;
    align-items: center;
    gap: 2cqw;
    padding: .5cqw 4.6cqw .5cqw 1cqw;
    border-radius: 1.4cqw;
  }
  .row.review { grid-template-columns: 1fr auto; }
  .row.ok { background: #e6f5e8; }
  .row.bad { background: #fbe9e5; }
  .term strong, .sentence { font-family: var(--display); font-weight: 600; }
  .term strong { font-size: calc(2.1cqw * var(--ui-quiz-proverb, 1)); }
  .sentence { display: flex; gap: .6em; font-size: calc(2.1cqw * var(--ui-quiz-sentence, 1)); }
  .num { flex: none; }
  .term { display: grid; gap: .3cqw; }
  .vi-line { font-size: 1.5cqw; font-weight: 500; line-height: 1.2; color: var(--vi-blue); }

  .gap {
    font-family: var(--display);
    font-weight: 600;
    color: var(--ink);
    background: #fff3cd;
    border: .35cqw solid #aaa;
    border-radius: 999px;
  }
  .answer { position: relative; }
  .pick {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1cqw;
    padding: .7cqw 1.6cqw;
    font-family: var(--display);
    font-weight: 600;
    font-size: calc(1.7cqw * var(--ui-quiz-answer, 1));
    line-height: 1.15;
    text-align: left;
    color: var(--ink);
    background: #fff3cd;
    border: .35cqw solid #aaa;
    border-radius: 999px;
    cursor: pointer;
  }
  .pick.empty { text-align: center; justify-content: space-between; }
  .pick:disabled { opacity: 1; cursor: default; }
  .caret { flex: none; font-size: 1.3cqw; }
  .options {
    position: absolute;
    z-index: 10;
    left: 0;
    right: 0;
    top: calc(100% + .4cqw);
    margin: 0;
    padding: .4cqw;
    list-style: none;
    background: #fff;
    border: .35cqw solid #aaa;
    border-radius: 1.6cqw;
    box-shadow: 0 .5cqw 0 rgb(59 57 83 / .35);
    overflow-y: auto;
  }
  .options.up { top: auto; bottom: calc(100% + .4cqw); }
  .options button {
    width: 100%;
    padding: .8cqw 1.2cqw;
    font-family: var(--display);
    font-weight: 600;
    font-size: calc(1.6cqw * var(--ui-quiz-options, 1));
    line-height: 1.2;
    text-align: left;
    white-space: normal;
    color: var(--ink);
    background: none;
    border: 0;
    border-radius: 1cqw;
    cursor: pointer;
  }
  .options button:hover, .options button:focus-visible { background: #fff3cd; }
  .options [aria-selected='true'] button { background: #e6f5e8; }
  .gap {
    padding: .1em .5em;
    margin: 0 .15em;
    font-size: inherit;
    text-align: center;
    border-radius: .6em;
    min-width: 4ch;
  }
    .gap:disabled { opacity: 1; }
  .fix { margin: .3cqw 0 0; font-size: 1.7cqw; font-weight: 700; color: var(--good); }
  .hint { position: relative; display: flex; align-items: center; justify-content: flex-end; gap: 1cqw; }
  .bulb { width: 4cqw; height: 4cqw; min-width: 2rem; min-height: 2rem; padding: 0; border: 0; background: none; cursor: help; }
  .bulb svg { width: 100%; height: 100%; display: block; }
  .tip {
    position: absolute;
    z-index: 2;
    right: 0;
    bottom: calc(100% - .4cqw);
    width: max-content;
    max-width: 26cqw;
    padding: .9cqw 1.6cqw;
    text-align: center;
    font-family: var(--display);
    font-weight: 600;
    font-size: calc(1.9cqw * var(--ui-quiz-hint, 1));
    background: #fff;
    border: .3cqw solid var(--ink);
    border-radius: 1.6cqw;
  }
  .tip.down { bottom: auto; top: calc(100% - .4cqw); }
  .mark { position: absolute; right: 1.2cqw; top: 50%; transform: translateY(-50%); font-size: 2.6cqw; font-weight: 700; }
  .ok .mark { color: var(--good); }
  .bad .mark { color: var(--bad); }
  .foot { display: flex; justify-content: flex-end; align-items: center; gap: 2cqw; padding-top: .8cqw; }
  .score { margin: 0; font-family: var(--display); font-weight: 600; }
  .btn.go {
    min-width: 28cqw;
    font-size: calc(2cqw * var(--ui-quiz-check, 1));
    background: #4a9a63;
    color: #fff;
    border: .3cqw solid var(--ink);
    border-radius: 999px;
    box-shadow: none;
  }
  .btn.go:hover { background: #3f8a57; }
  .btn.go:disabled { background: #9aa39c; cursor: not-allowed; }
  .btn.go:disabled:hover { background: #9aa39c; }

  @media (max-width: 40rem) {
    .quiz {
      position: static;
      inset: auto;
      margin: .75rem;
      padding: 1rem;
      border-width: 4px;
      border-radius: 1.2rem;
      font-size: 1rem;
      box-shadow: none;
      clip-path: none;
      display: block;
    }
    h2 { font-size: calc(1.6rem * var(--ui-quiz-title, 1)); }
    .count { font-size: calc(.85rem * var(--ui-quiz-counter, 1)); }
    .rows { gap: .6rem; overflow: visible; padding: 0; }
    .row { grid-template-columns: 1fr; gap: .4rem; padding: .6rem .5rem; }
    .term strong { font-size: calc(1.1rem * var(--ui-quiz-proverb, 1)); }
    .sentence { font-size: calc(1.1rem * var(--ui-quiz-sentence, 1)); }
    .vi-line { font-size: .95rem; }
    .pick { font-size: calc(1rem * var(--ui-quiz-answer, 1)); padding: .5rem 1rem; border-width: 2px; border-radius: 1.2rem; }
    .caret { font-size: .8rem; }
    .options { position: static; margin-top: .4rem; border-width: 2px; border-radius: 1rem; padding: .25rem; }
    .options button { font-size: calc(1rem * var(--ui-quiz-options, 1)); padding: .6rem .8rem; }
    .gap { border-width: 2px; }
    .fix { font-size: .95rem; }
    .hint { justify-content: flex-start; }
    .bulb { width: 2.2rem; height: 2.2rem; }
    .tip, .tip.down { position: static; margin: 0; font-size: calc(1rem * var(--ui-quiz-hint, 1)); border-width: 2px; border-radius: .8rem; }
    .mark { position: static; transform: none; font-size: 1.4rem; justify-self: end; }
    .foot { padding-top: 1rem; }
    .btn.go { min-width: 0; width: 100%; font-size: calc(1.05rem * var(--ui-quiz-check, 1)); }
  }
</style>
