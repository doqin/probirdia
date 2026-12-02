<script lang="ts">
  import { onMount } from 'svelte';
  import type { Session } from '@supabase/supabase-js';
  import SceneEditor from './SceneEditor.svelte';
  import ProverbPanel from './ProverbPanel.svelte';
  import DesignPanel from './DesignPanel.svelte';
  import StylePanel from './StylePanel.svelte';
  import WordsPanel from './WordsPanel.svelte';
  import ScenePreview from './ScenePreview.svelte';
  import { supabase, supabaseConfigured } from '../lib/supabase';
  import type { Lang, Presentation } from '../lib/types';
  import { emptyPresentation, sceneLook, withSceneLook, type SceneLook } from '../lib/look';
  import {
    amAnEditor,
    attachProverb,
    createGame,
    deleteScene,
    deleteWord,
    fetchWordList,
    detachProverb,
    fetchEditorData,
    fetchEditorGames,
    saveGameOrder,
    saveProverb,
    sortGameRows,
    savePresentation,
    saveScene,
    saveScenePositions,
    saveWhyItFits,
    setGameStatus,
    signInWithEmail,
    signOut,
    slugById,
    toGame,
    updateGame,
    uploadArt,
    proverbSlug,
    type EditorData,
    type GameRow,
    type ProverbRow,
    type SceneRow,
  } from '../lib/remote';
  import { validateGame } from '../lib/validate-game';
  import { slugify } from '../lib/slug';
  import { withBase } from '../lib/url';
  import { canRequire } from '../lib/progress';
  import { NO_CHAPTER, filterScenes, groupByChapter, orderScenes, positionBetween, reorderScene } from '../lib/scene-list';

  let session = $state<Session | null>(null);
  let checking = $state(true);
  let isEditor = $state(false);
  let email = $state('');
  let linkSent = $state(false);
  let error = $state('');
  let busy = $state(false);
  let thumbField = $state<HTMLInputElement | null>(null);
  /** Address shown under the thumbnail field; follows typing and uploads. */
  let thumbShown = $state('');
  let thumbUploading = $state(false);

  async function uploadThumb(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !data) return;
    thumbUploading = true;
    error = '';
    try {
      const url = await uploadArt(file, data.game.slug);
      await updateGame(data.game.id, { thumbnail: url });
      data.game.thumbnail = url;
      if (thumbField) thumbField.value = url;
      thumbShown = url;
      say('Thumbnail uploaded and saved.');
    } catch (e) {
      error = (e as Error).message;
    } finally {
      thumbUploading = false;
      input.value = '';
    }
  }

  let games = $state<GameRow[]>([]);
  let data = $state<EditorData | null>(null);
  /** The hard-word list belongs to the whole site, so it is edited outside any one game. */
  let view = $state<'game' | 'words'>('game');
  let words = $state<ProverbRow[]>([]);
  let tab = $state<'story' | 'design' | 'style' | 'proverbs' | 'settings' | 'check'>('story');
  let sceneId = $state<string | null>(null);
  /** The selected screen as it is being edited (unsaved); the stage preview draws from it. */
  let liveDraft = $state<{ row: SceneRow; look: SceneLook } | null>(null);
  let previewLang = $state<Lang>('en');
  let notice = $state('');
  let search = $state('');
  let bulkText = $state('');
  let bulkChapter = $state('');
  let bulkPhase = $state<'preview' | 'game' | 'review'>('game');

  let newSlug = $state('');
  let newTitle = $state('');

  const game = $derived(data ? toGame(data.game, data.scenes, slugById(data.proverbs)) : null);
  const known = $derived(new Set((data?.proverbs ?? []).map((p) => proverbSlug(p.term))));
  const problems = $derived(game ? validateGame(game, known) : []);
  const scene = $derived(
    data ? (data.scenes.find((s) => s.id === sceneId) ?? data.scenes[0] ?? null) : null,
  );
  const counts = $derived({
    preview: data?.scenes.filter((s) => s.phase === 'preview').length ?? 0,
    game: data?.scenes.filter((s) => s.phase === 'game').length ?? 0,
    review: data?.scenes.filter((s) => s.phase === 'review').length ?? 0,
  });

  /** Screens in playing order. */
  const ordered = $derived(orderScenes(data?.scenes ?? []));

  /** Chapter names, in the order they first appear. */
  const chapters = $derived([
    ...new Set(
      ordered.map((s) => s.chapter?.trim()).filter((name): name is string => Boolean(name)),
    ),
  ]);

  const visibleScenes = $derived(filterScenes(ordered, search));

  /** The game's stage and character vocabulary, for the per-screen pickers. */
  const stageKeys = $derived(Object.keys(data?.game.presentation?.stages ?? {}));
  const characterKeys = $derived(Object.keys(data?.game.presentation?.characters ?? {}));
  const musicKeys = $derived(Object.keys(data?.game.presentation?.music ?? {}));
  const currentLook = $derived(sceneLook(data?.game.presentation ?? null, scene?.key ?? ''));

  /** The scene list, grouped by chapter, in playing order. */
  const groups = $derived(groupByChapter(visibleScenes));

  const go = (next: typeof tab) => {
    view = 'game';
    tab = next;
  };

  const liveRow = $derived(liveDraft && liveDraft.row.id === scene?.id ? liveDraft.row : null);
  const dirty = $derived(
    !!liveDraft &&
      liveDraft.row.id === scene?.id &&
      (JSON.stringify(liveDraft.row) !== JSON.stringify($state.snapshot(scene)) ||
        JSON.stringify(liveDraft.look) !== JSON.stringify(currentLook)),
  );

  const hasStep = (direction: -1 | 1) => {
    const index = ordered.findIndex((s) => s.id === scene?.id);
    return index >= 0 && !!ordered[index + direction];
  };
  const step = (direction: -1 | 1) => {
    const index = ordered.findIndex((s) => s.id === scene?.id);
    const target = ordered[index + direction];
    if (target) sceneId = target.id;
  };

  /** Where this screen sends the player, for the shortcuts under the stage. */
  const leadsTo = $derived.by(() => {
    const row = liveRow ?? scene;
    if (!row || !data) return [];
    const byKey = new Map(data.scenes.map((s) => [s.key, s]));
    const out: { key: string; label: string; row?: SceneRow }[] = [];
    const add = (key: string | null | undefined, label: string) => {
      const k = key?.trim();
      if (k && !out.some((o) => o.key === k && o.label === label)) out.push({ key: k, label, row: byKey.get(k) });
    };
    add(row.next_key, '');
    for (const c of row.choices ?? []) {
      const proverb = c.proverb_id ? data.proverbs.find((p) => p.id === c.proverb_id)?.term : '';
      add(c.next_key, (c.label || proverb || '').slice(0, 24));
    }
    for (const r of row.routes ?? []) add(r.next, r.if ? `if ${r.if}`.slice(0, 24) : 'otherwise');
    return out;
  });

  const nextPosition = () => (ordered.length ? Math.max(...ordered.map((s) => s.position)) + 1 : 0);

  const uniqueKey = (base: string) => {
    const clean = base || 'screen';
    const taken = new Set(ordered.map((s) => s.key));
    if (!taken.has(clean)) return clean;
    let n = 2;
    while (taken.has(`${clean}-${n}`)) n++;
    return `${clean}-${n}`;
  };

  /** Every game in the order /games shows them (drafts included, so they can be placed before publishing). */
  const arranged = $derived(sortGameRows(games));
  /** Games this one may require: not itself and nothing that would loop back to it. */
  const requirable = $derived.by(() => {
    if (!data) return [];
    const ok = new Set(canRequire(data.game.slug, games));
    return arranged.filter((g) => ok.has(g.slug));
  });

  async function moveGame(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= arranged.length) return;
    const ids = arranged.map((g) => g.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await guard(async () => {
      await saveGameOrder(ids);
      games = await fetchEditorGames();
      say('Order saved.');
    });
  }

  const say = (message: string) => {
    notice = message;
    setTimeout(() => (notice = ''), 4000);
  };

  async function loadGames() {
    games = await fetchEditorGames();
    words = await fetchWordList();
    if (!data && games.length) await openGame(games[0].id);
  }

  async function openGame(id: string) {
    busy = true;
    try {
      data = await fetchEditorData(id);
      liveDraft = null;
      sceneId = data.scenes[0]?.id ?? null;
      tab = 'story';
      view = 'game';
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }

  async function refresh() {
    if (data) {
      const key = scene?.key;
      data = await fetchEditorData(data.game.id);
      sceneId = data.scenes.find((s) => s.key === key)?.id ?? data.scenes[0]?.id ?? null;
    }
    games = await fetchEditorGames();
  }

  async function guard(action: () => Promise<void>) {
    busy = true;
    error = '';
    try {
      await action();
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }

  async function saveSceneRow(row: SceneRow, look?: SceneLook) {
    await guard(async () => {
      await saveScene(row);
      if (look && data) {
        const presentation: Presentation = data.game.presentation ?? { stages: {}, characters: {}, props: {}, items: {}, scenes: [] };
        await savePresentation(data.game.id, withSceneLook(presentation, row.key, look));
      }
      await refresh();
      say('Screen saved.');
    });
  }

  async function removeSceneRow(row: SceneRow) {
    if (!confirm(`Delete the screen "${row.key}"? Any screen pointing to it will need a new target.`)) return;
    await guard(async () => {
      await deleteScene(row.id);
      sceneId = null;
      await refresh();
      say('Screen deleted.');
    });
  }

  async function addScene(chapter = '') {
    if (!data) return;
    const key = uniqueKey(chapter ? slugify(chapter).slice(0, 24) : 'screen');
    const position = nextPosition();
    await guard(async () => {
      const created = await saveScene({
        game_id: data!.game.id,
        key,
        phase: 'game',
        position,
        chapter: chapter.trim() || null,
        chapter_vi: null,
        heading: null,
        heading_vi: null,
        text: '',
        text_vi: null,
        note: null,
        note_vi: null,
        note_simple: null,
        note_simple_vi: null,
        image: null,
        image_alt: null,
        gives: [],
        status: [],
        clears: [],
        next_key: null,
        choices: [],
        routes: [],
      });
      await refresh();
      sceneId = created.id;
      tab = 'story';
      say('Screen added — give it some text and a picture.');
    });
  }

  /** Copies a screen, placing the copy directly after it in the list. */
  async function duplicateScene(row: SceneRow) {
    const list = ordered;
    const index = list.findIndex((s) => s.id === row.id);
    const position = positionBetween(row.position, list[index + 1]?.position);
    await guard(async () => {
      const { id: _id, ...rest } = $state.snapshot(row);
      const created = await saveScene({ ...rest, key: uniqueKey(`${row.key}-copy`), position });
      await refresh();
      sceneId = created.id;
      say('Screen duplicated.');
    });
  }

  /** Moves a screen one place up or down within the group the list shows, so the arrow always does what it looks like. */
  let moveQueue: Promise<void> = Promise.resolve();
  function moveScene(row: SceneRow, direction: -1 | 1) {
    if (!data) return;
    const group = groups.find((g) => g.scenes.some((s) => s.id === row.id));
    const index = group ? group.scenes.findIndex((s) => s.id === row.id) : -1;
    const neighbour = group?.scenes[index + direction];
    if (!neighbour) return;
    const updates = reorderScene(ordered, row.id, neighbour.id, direction === -1 ? 'before' : 'after');
    if (!updates.length) return;

    // Show the new order at once; the writes follow in click order.
    const positions = new Map(updates.map((u) => [u.id, u.position]));
    data.scenes = data.scenes.map((s) => (positions.has(s.id) ? { ...s, position: positions.get(s.id)! } : s));

    moveQueue = moveQueue.then(async () => {
      try {
        await saveScenePositions(updates);
      } catch (e) {
        error = (e as Error).message;
        await refresh();
      }
    });
  }

  /**
   * Bulk authoring: one line per screen. A line may be written as
   * "Minh: I can't find the campus" to set the speaker.
   * The screens are created in order and chained with Continue buttons.
   */
  async function bulkAdd() {
    if (!data) return;
    const lines = bulkText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) return;

    await guard(async () => {
      const used = new Set(ordered.map((s) => s.key));
      const created: SceneRow[] = [];
      const startPosition = nextPosition();

      for (const [index, line] of lines.entries()) {
        const match = line.match(/^([A-Z][^:]{0,30}):\s*(.+)$/);
        const heading = match ? match[1].trim() : null;
        const body = match ? match[2].trim() : line;

        const base = slugify(body).split('-').slice(0, 5).join('-') || `screen-${index + 1}`;
        let key = base;
        let n = 2;
        while (used.has(key)) key = `${base}-${n++}`;
        used.add(key);

        created.push(
          await saveScene({
            game_id: data!.game.id,
            key,
            phase: bulkPhase,
            position: startPosition + index,
            chapter: bulkChapter.trim() || null,
            chapter_vi: null,
            heading,
            heading_vi: null,
            text: body,
            text_vi: null,
            note: null,
            note_vi: null,
            note_simple: null,
            note_simple_vi: null,
            image: null,
            image_alt: null,
            gives: [],
            status: [],
            clears: [],
            next_key: null,
            choices: [],
            routes: [],
          }),
        );
      }

      // Chain them: each screen continues to the next, the last one ends.
      for (let i = 0; i < created.length - 1; i++) {
        await saveScene({ ...created[i], next_key: created[i + 1].key });
      }

      await refresh();
      sceneId = created[0]?.id ?? sceneId;
      bulkText = '';
      say(`${created.length} screens added to ${bulkChapter || 'no chapter'}.`);
    });
  }

  async function publish() {
    if (!data) return;
    if (problems.length) {
      tab = 'check';
      say('Fix the problems first — publishing is blocked while they exist.');
      return;
    }
    await guard(async () => {
      await setGameStatus(data!.game.id, data!.game.status === 'published' ? 'draft' : 'published');
      await refresh();
      say(data!.game.status === 'published' ? 'Unpublished — players no longer see it.' : 'Published — players see it now.');
    });
  }

  async function makeGame() {
    if (!newSlug.trim() || !newTitle.trim()) return;
    await guard(async () => {
      const created = await createGame(newSlug.trim(), newTitle.trim());
      newSlug = newTitle = '';
      await loadGames();
      await openGame(created.id);
    });
  }

  onMount(() => {
    if (!supabase) {
      checking = false;
      return;
    }
    supabase.auth.onAuthStateChange(async (_event, next) => {
      session = next;
      if (next) {
        try {
          isEditor = await amAnEditor();
          if (isEditor) await loadGames();
        } catch (e) {
          error = (e as Error).message;
        }
      } else {
        isEditor = false;
        data = null;
      }
      checking = false;
    });
    supabase.auth.getSession().then(async ({ data: current }) => {
      session = current.session;
      if (current.session) {
        try {
          isEditor = await amAnEditor();
          if (isEditor) await loadGames();
        } catch (e) {
          error = (e as Error).message;
        }
      }
      checking = false;
    });
  });

  const sendLink = async () => {
    error = '';
    try {
      await signInWithEmail(email.trim());
      linkSent = true;
    } catch (e) {
      error = (e as Error).message;
    }
  };
</script>

<section class="editor">
  {#if !supabaseConfigured}
    <div class="panel">
      <h1 class="page-title">Content studio</h1>
      <p>The content database is not connected yet. Once it is, this page is where the team writes games:</p>
      <ol>
        <li>Create a project at <a href="https://supabase.com" target="_blank" rel="noreferrer">supabase.com</a>.</li>
        <li>Open <strong>SQL Editor</strong> and run <code>supabase/migrations/0001_init.sql</code>, then <code>0002_scene_chapter_and_art.sql</code>.</li>
        <li>Copy <code>Project URL</code> and the <code>publishable</code> key (formerly <code>anon</code>) from Settings → API keys into <code>.env</code>.</li>
        <li>Reload this page, sign in with your email, then add yourself to the <code>editor</code> table (SQL is at the bottom of the migration).</li>
      </ol>
    </div>
  {:else if checking}
    <p>Checking your session…</p>
  {:else if !session}
    <div class="panel login">
      <h1 class="page-title">Content studio</h1>
      {#if linkSent}
        <p>Check your email — the sign-in link is on its way.</p>
      {:else}
        <p>Sign in with the email your team lead added to the editor list.</p>
        <label>
          <span>Email</span>
          <input type="email" bind:value={email} placeholder="you@example.com" onkeydown={(e) => e.key === 'Enter' && sendLink()} />
        </label>
        <button class="btn" onclick={sendLink} disabled={!email.includes('@')}>Email me a sign-in link</button>
      {/if}
      {#if error}<p class="error">{error}</p>{/if}
    </div>
  {:else if !isEditor}
    <div class="panel">
      <p>You are signed in as {session.user.email}, but this account is not on the editor list yet.</p>
      <p>Ask whoever set up the content database to run the “make somebody an editor” SQL at the bottom of the migration.</p>
      <button class="btn secondary" onclick={() => signOut()}>Sign out</button>
    </div>
  {:else}
    <header class="bar">
      <div class="brand">
        <h1>Content studio</h1>
        <p class="who">{session.user.email} · <button class="link" onclick={() => signOut()}>sign out</button></p>
      </div>

      <div class="game-pick">
        <label>
          <span class="sr">Game</span>
          <select value={data?.game.id ?? ''} onchange={(e) => e.currentTarget.value && openGame(e.currentTarget.value)}>
            {#if !data}<option value="">Pick a game…</option>{/if}
            {#each games as row (row.id)}
              <option value={row.id}>{row.title || row.slug} ({row.status === 'published' ? 'live' : 'draft'})</option>
            {/each}
          </select>
        </label>
        <details class="new-game">
          <summary class="btn secondary small">+ New game</summary>
          <div class="new-game-form">
            <input bind:value={newTitle} placeholder="New game title" />
            <input bind:value={newSlug} placeholder="web-address (lowercase-dashes)" />
            <button class="btn small" onclick={makeGame} disabled={!newTitle.trim() || !newSlug.trim()}>Create</button>
          </div>
        </details>
      </div>

      <nav class="modes" aria-label="Editor sections">
        {#if data}
          <button class:on={view === 'game' && tab === 'story'} onclick={() => go('story')}>Screens <small>{counts.game}</small></button>
          <button class:on={view === 'game' && tab === 'design'} onclick={() => go('design')}>Look</button>
          <button class:on={view === 'game' && tab === 'style'} onclick={() => go('style')}>Style</button>
          <button class:on={view === 'game' && tab === 'proverbs'} onclick={() => go('proverbs')}>Proverbs <small>{data.used.length}</small></button>
          <button class:on={view === 'game' && tab === 'settings'} onclick={() => go('settings')}>Settings</button>
          <button class:on={view === 'game' && tab === 'check'} onclick={() => go('check')}>
            Check {problems.length ? `(${problems.length})` : '✓'}
          </button>
        {/if}
        <button class="shared" class:on={view === 'words'} onclick={() => (view = 'words')}>Hard words <small>{words.length}</small></button>
      </nav>

      <div class="top-actions">
        {#if data}
          <span class="badge" class:live={data.game.status === 'published'}>
            {data.game.status === 'published' ? 'Live' : 'Draft'}
          </span>
          <a class="btn secondary small" href={`./play/?g=${data.game.slug}&draft=1`} target="_blank" rel="noreferrer">Play draft</a>
          {#if data.game.status === 'published'}
            <a class="btn secondary small" href={`./play/?g=${data.game.slug}`} target="_blank" rel="noreferrer">Play</a>
          {/if}
          <button class="btn small" onclick={publish} disabled={busy}>
            {data.game.status === 'published' ? 'Unpublish' : 'Publish'}
          </button>
        {/if}
      </div>
    </header>

    {#if notice}<p class="notice">{notice}</p>{/if}
    {#if error}<p class="error">{error}</p>{/if}

    {#if view === 'words'}
      <div class="pane">
        <WordsPanel
          {words}
          {busy}
          onCreate={async (v) => {
            await guard(async () => {
              await saveProverb({
                kind: 'word',
                term: v.term,
                meaning: v.meaning,
                meaning_vi: v.meaning_vi || null,
                example: v.example || null,
                forms: v.forms,
              });
              words = await fetchWordList();
              say('Word added.');
            });
          }}
          onUpdate={async (id, patch) => {
            await guard(async () => {
              await saveProverb({ id, ...patch });
              words = await fetchWordList();
              say('Word saved.');
            });
          }}
          onDelete={async (w) => {
            await guard(async () => {
              await deleteWord(w.id);
              words = await fetchWordList();
              say('Word deleted.');
            });
          }}
        />
      </div>
    {:else if !data}
      <div class="pane"><p>Pick a game, or create one.</p></div>
    {:else if tab === 'story'}
      <div class="workbench">
        <aside class="outline" aria-label="Screens">
          <input class="find" bind:value={search} placeholder={`Find a screen (${ordered.length})`} />
          <div class="outline-list">
            {#each groups as group (group.chapter)}
              <h3>
                <span>{group.chapter} · {group.scenes.length}</span>
                <button class="link" onclick={() => addScene(group.chapter === NO_CHAPTER ? '' : group.chapter)}>+ screen</button>
              </h3>
              <ol>
                {#each group.scenes as row (row.id)}
                  <li class:chosen={row.id === scene?.id}>
                    <button class="scene-link" class:active={row.id === scene?.id} onclick={() => (sceneId = row.id)}>
                      <span class="key">{row.key}</span>
                      <span class="preview">{row.text || row.heading || '(empty)'}</span>
                      {#if row.phase !== 'game'}<span class="tag">{row.phase}</span>{/if}
                    </button>
                    <span class="row-actions">
                      <button class="icon" title="Move up" onclick={() => moveScene(row, -1)}>↑</button>
                      <button class="icon" title="Move down" onclick={() => moveScene(row, 1)}>↓</button>
                      <button class="icon" title="Duplicate this screen" onclick={() => duplicateScene(row)}>⧉</button>
                    </span>
                  </li>
                {/each}
              </ol>
            {/each}
            {#if !visibleScenes.length}
              <p class="hint">No screens match “{search}”.</p>
            {/if}
          </div>
          <button class="btn secondary small" onclick={() => addScene()}>Add a screen</button>

          <details class="bulk">
            <summary>Paste a script</summary>
            <p class="hint">One screen per line. Write <code>Minh: …</code> to set who is speaking. The screens are chained with Continue buttons.</p>
            <textarea bind:value={bulkText} rows="6" placeholder="Minh: I applied to UFLS weeks ago…&#10;Minh: All my friends have received theirs…&#10;Minh: What do I do, Prof. Bird?"></textarea>
            <div class="bulk-row">
              <label>
                <span>Chapter</span>
                <input bind:value={bulkChapter} placeholder="Finding the Campus" />
              </label>
              <label>
                <span>Part</span>
                <select bind:value={bulkPhase}>
                  <option value="preview">Preview</option>
                  <option value="game">Game</option>
                  <option value="review">Review</option>
                </select>
              </label>
            </div>
            <button class="btn small" onclick={bulkAdd} disabled={!bulkText.trim() || busy}>
              Add {bulkText.split('\n').filter((line) => line.trim()).length} screens
            </button>
          </details>
        </aside>

        <section class="canvas" aria-label="Preview of the selected screen">
          {#if scene}
            <div class="canvas-bar">
              <button class="icon" title="Previous screen" onclick={() => step(-1)} disabled={!hasStep(-1)}>‹</button>
              <div class="where">
                <strong>{liveRow?.key ?? scene.key}</strong>
                <span>{liveRow?.chapter || NO_CHAPTER} · screen {ordered.findIndex((s) => s.id === scene.id) + 1} of {ordered.length}</span>
              </div>
              <button class="icon" title="Next screen" onclick={() => step(1)} disabled={!hasStep(1)}>›</button>
              <span class="spacer"></span>
              <div class="seg" role="group" aria-label="Preview language">
                <button class:on={previewLang === 'en'} onclick={() => (previewLang = 'en')}>EN</button>
                <button class:on={previewLang === 'vi'} onclick={() => (previewLang = 'vi')}>VI</button>
              </div>
            </div>
            <div class="stage game-world bare">
              <ScenePreview {data} sceneId={scene.id} draft={liveDraft} {words} lang={previewLang} />
            </div>
            <p class="canvas-note">
              Live preview — it follows what you type. Hover a highlighted word or proverb to check its popup.
              {#if dirty}<strong class="unsaved">Unsaved changes</strong>{/if}
            </p>
            {#if leadsTo.length}
              <div class="leads">
                <span>Leads to</span>
                {#each leadsTo as target, i (`${i}|${target.label}|${target.key}`)}
                  <button class="chip" class:missing={!target.row} onclick={() => target.row && (sceneId = target.row.id)} title={target.row ? 'Go to this screen' : 'No screen has this name'}>
                    {target.label ? `${target.label} → ` : ''}{target.key}
                  </button>
                {/each}
              </div>
            {:else}
              <div class="leads"><span>Ending — the story stops here and shows the recap.</span></div>
            {/if}
          {:else}
            <p class="hint">No screens yet. Add the first one.</p>
          {/if}
        </section>

        <aside class="inspector" aria-label="Screen settings">
          {#if scene}
            <SceneEditor
              scene={scene}
              scenes={data.scenes}
              proverbs={data.proverbs}
              chapters={chapters}
              stages={stageKeys}
              characters={characterKeys}
              musics={musicKeys}
              look={currentLook}
              gameSlug={data.game.slug}
              saving={busy}
              onSave={saveSceneRow}
              onDelete={removeSceneRow}
              onDraft={(row, look) => (liveDraft = { row, look })}
            />
          {/if}
        </aside>
      </div>
    {:else}
      <div class="pane" class:wide={tab === 'style'}>
        {#if tab === 'style'}
          <StylePanel
            {data}
            {words}
            saving={busy}
            onSave={async (ui) => {
              await guard(async () => {
                const base = data!.game.presentation ?? emptyPresentation();
                await savePresentation(data!.game.id, { ...base, ui: Object.keys(ui).length ? ui : undefined });
                await refresh();
                say('Style saved.');
              });
            }}
          />
        {:else if tab === 'design'}
          <DesignPanel
            presentation={data.game.presentation}
            gameSlug={data.game.slug}
            saving={busy}
            onSave={async (next) => {
              await guard(async () => {
                await savePresentation(data!.game.id, next);
                await refresh();
                say('Design saved.');
              });
            }}
          />
        {:else if tab === 'proverbs'}
          <ProverbPanel
            proverbs={data.proverbs}
            used={data.used}
            onAttach={async (proverbId) => {
              await guard(async () => {
                await attachProverb(data!.game.id, proverbId, data!.used.length);
                await refresh();
              });
            }}
            onDetach={async (proverbId) => {
              await guard(async () => {
                await detachProverb(data!.game.id, proverbId);
                await refresh();
              });
            }}
            onUpdate={async (proverbId, patch) => {
              await guard(async () => {
                await saveProverb({ id: proverbId, ...patch });
                await refresh();
                say('Proverb saved.');
              });
            }}
            onSaveWhy={async (proverbId, why) => {
              await guard(async () => {
                await saveWhyItFits(data!.game.id, proverbId, why);
                await refresh();
                say('Explanation saved.');
              });
            }}
            onCreate={async (values) => {
              await guard(async () => {
                const created = await saveProverb({ ...values, kind: 'proverb', forms: [] });
                await attachProverb(data!.game.id, created.id, data!.used.length);
                await refresh();
                say('Proverb created and added.');
              });
            }}
          />
        {:else if tab === 'settings'}
          <form
            class="settings"
            onsubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget as HTMLFormElement);
              guard(async () => {
                await updateGame(data!.game.id, {
                  title: String(form.get('title') ?? ''),
                  title_vi: String(form.get('title_vi') ?? '') || null,
                  summary: String(form.get('summary') ?? ''),
                  description: String(form.get('description') ?? ''),
                  thumbnail: String(form.get('thumbnail') ?? '') || null,
                  start_key: String(form.get('start_key') ?? '') || null,
                  requires: String(form.get('requires') ?? '') || null,
                });
                await refresh();
                say('Settings saved.');
              });
            }}
          >
            <label><span>Title</span><input name="title" value={data.game.title} required /></label>
            <label><span>Title (Vietnamese)</span><input name="title_vi" value={data.game.title_vi ?? ''} /></label>
            <label><span>One-line summary</span><input name="summary" value={data.game.summary} /></label>
            <label><span>Description</span><textarea name="description" rows="3">{data.game.description}</textarea></label>
            <label>
              <span>Thumbnail address</span>
              <input
                name="thumbnail"
                bind:this={thumbField}
                value={data.game.thumbnail ?? ''}
                oninput={(e) => (thumbShown = e.currentTarget.value)}
                placeholder="/games/my-game/thumbnail.webp"
              />
            </label>
            <label class="upload">
              <span>…or upload a picture (saved right away)</span>
              <input type="file" accept="image/*" onchange={uploadThumb} disabled={thumbUploading} />
            </label>
            {#if thumbUploading}<p class="hint">Uploading…</p>{/if}
            {#if thumbShown || data.game.thumbnail}
              <img class="thumb-preview" src={withBase(thumbShown || data.game.thumbnail || '')} alt="Thumbnail preview" />
            {/if}
            <label>
              <span>First screen</span>
              <select name="start_key">
                <option value="">(the top of the list)</option>
                {#each data.scenes as s (s.id)}
                  <option value={s.key} selected={s.key === data.game.start_key}>{s.key}</option>
                {/each}
              </select>
            </label>
            <label>
              <span>Players must beat this game first</span>
              <select name="requires">
                <option value="">(nothing: open from the start)</option>
                {#each requirable as g (g.id)}
                  <option value={g.slug} selected={g.slug === data.game.requires}>{g.title}{g.status === 'draft' ? ' (draft)' : ''}</option>
                {/each}
              </select>
              <small class="hint">Beaten = reached the ending without losing all hearts, in that browser. Locked games still show on /games, greyed out.</small>
            </label>
            <button class="btn" type="submit" disabled={busy}>Save settings</button>
          </form>

          <section class="order" aria-label="Order on the games page">
            <h3>Order on /games</h3>
            <p class="hint">First = top left. Moves are saved right away.</p>
            <ol>
              {#each arranged as g, i (g.id)}
                <li class:current={g.id === data.game.id}>
                  <span class="order-title">{g.title}</span>
                  {#if g.status === 'draft'}<span class="order-draft">draft</span>{/if}
                  <button type="button" class="btn secondary" onclick={() => moveGame(i, -1)} disabled={busy || i === 0} aria-label={`Move ${g.title} up`}>↑</button>
                  <button type="button" class="btn secondary" onclick={() => moveGame(i, 1)} disabled={busy || i === arranged.length - 1} aria-label={`Move ${g.title} down`}>↓</button>
                </li>
              {/each}
            </ol>
          </section>
        {:else}
          <div class="check">
            {#if problems.length}
              <p class="hint">Publishing is blocked until these are fixed:</p>
              <ul>
                {#each problems as problem, i (i)}<li>{problem}</li>{/each}
              </ul>
            {:else}
              <p class="ok">No problems found. This game is ready to publish.</p>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</section>

<style>
  .editor { display: grid; gap: .6rem; }
  .panel { max-width: 40rem; margin: 2rem auto; display: grid; gap: .8rem; }
  .login label { display: grid; gap: .25rem; font-weight: 600; }
  .login input { font: inherit; width: 100%; padding: .5rem .6rem; border: 2px solid var(--brown); border-radius: .5rem; background: var(--cream); color: var(--ink); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  /* ---- top bar: the game, the sections, and what to do with it ---- */
  .bar { display: flex; align-items: center; gap: .8rem 1.2rem; flex-wrap: wrap; padding: .5rem .8rem; border: 2px solid var(--brown); border-radius: .8rem; background: var(--cream); }
  .brand h1 { font-size: 1.05rem; text-align: left; margin: 0; letter-spacing: .04em; }
  .who { margin: 0; font-size: .72rem; opacity: .75; line-height: 1.2; }
  .game-pick { display: flex; gap: .4rem; align-items: center; position: relative; }
  .game-pick select { font: inherit; font-size: .95rem; padding: .3rem .5rem; border: 2px solid var(--brown); border-radius: .5rem; background: #fff; color: var(--ink); max-width: 16rem; }
  .new-game > summary { list-style: none; cursor: pointer; }
  .new-game > summary::-webkit-details-marker { display: none; }
  .new-game-form { position: absolute; z-index: 20; top: calc(100% + .4rem); left: 0; width: 18rem; display: grid; gap: .4rem; padding: .7rem; border: 2px solid var(--brown); border-radius: .6rem; background: var(--cream); box-shadow: 0 .4rem 1rem rgba(0,0,0,.2); }
  .new-game-form input { font: inherit; min-width: 0; width: 100%; padding: .35rem .45rem; border: 2px solid var(--brown); border-radius: .4rem; background: #fff; color: var(--ink); }
  .modes { display: flex; gap: .25rem; flex: 1 1 auto; flex-wrap: wrap; }
  .modes button { font: inherit; font-size: .92rem; padding: .3rem .7rem; border-radius: .5rem; border: 2px solid transparent; background: none; color: var(--ink); cursor: pointer; }
  .modes button:hover { background: rgba(0,0,0,.06); }
  .modes button.on { background: var(--brown); color: var(--cream); }
  .modes button.shared { margin-left: auto; border-color: var(--brown); border-style: dashed; }
  .modes small { opacity: .75; font-size: .75rem; }
  .top-actions { display: flex; gap: .4rem; align-items: center; }
  .badge { font-size: .75rem; font-weight: 700; text-transform: uppercase; padding: .2rem .5rem; border-radius: 999px; background: var(--pill); }
  .badge.live { background: var(--hill); color: var(--ink); }

  /* ---- the workbench: screens | stage | inspector ---- */
  .workbench {
    --chrome: 11.6rem;
    display: grid;
    grid-template-columns: minmax(13rem, 17rem) minmax(0, 1fr) minmax(22rem, 28rem);
    gap: .8rem;
    height: max(32rem, calc(100dvh - var(--chrome)));
    align-items: stretch;
  }
  .outline, .inspector, .canvas { min-height: 0; min-width: 0; }
  .outline { display: flex; flex-direction: column; gap: .5rem; border: 2px solid rgba(0,0,0,.14); border-radius: .8rem; padding: .6rem; background: rgba(255,255,255,.55); overflow: hidden; }
  .outline-list { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; min-height: 0; padding-right: .2rem; }
  .outline > button, .bulk { flex: 0 0 auto; }
  .inspector { font-size: .95rem; overflow-y: auto; overflow-x: hidden; border: 2px solid rgba(0,0,0,.14); border-radius: .8rem; padding: .7rem; background: rgba(255,255,255,.55); }
  .canvas { display: flex; flex-direction: column; gap: .6rem; overflow-y: auto; border: 2px solid rgba(0,0,0,.14); border-radius: .8rem; padding: .7rem; background: #e9e8f7; }
  .canvas-bar { display: flex; align-items: center; gap: .5rem; }
  .canvas-bar .icon { font-size: 1.3rem; padding: 0 .55rem; border-color: var(--brown); background: var(--cream); }
  .canvas-bar .icon:disabled { opacity: .35; cursor: default; }
  .where { display: grid; line-height: 1.2; min-width: 0; }
  .where strong { font-size: 1rem; }
  .where span { font-size: .78rem; opacity: .75; }
  .spacer { flex: 1; }
  .seg { display: inline-flex; border: 2px solid var(--brown); border-radius: .5rem; overflow: hidden; }
  .seg button { font: inherit; font-size: .8rem; font-weight: 700; padding: .15rem .6rem; border: 0; background: #fff; color: var(--ink); cursor: pointer; }
  .seg button.on { background: var(--brown); color: var(--cream); }
  /* the stage keeps the game's own look: a framed 16:9 screen */
  .stage { border: 3px solid #3b3953; border-radius: .5rem; overflow: hidden; background: #c8c6f2; box-shadow: 0 .3rem 0 rgba(59,57,83,.35); }
  .canvas-note { margin: 0; font-size: .8rem; opacity: .8; }
  .unsaved { color: var(--danger); margin-left: .4rem; }
  .leads { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; font-size: .82rem; }
  .leads > span { font-weight: 700; text-transform: uppercase; font-size: .72rem; letter-spacing: .05em; opacity: .75; }
  .chip { font: inherit; font-size: .8rem; padding: .1rem .55rem; border: 2px solid var(--brown); border-radius: 999px; background: #fff; color: var(--ink); cursor: pointer; }
  .chip:hover { background: var(--cream); }
  .chip.missing { border-style: dashed; color: var(--danger); cursor: default; }

  .pane { min-width: 0; max-width: 72rem; display: grid; gap: .8rem; align-content: start; }
  .pane.wide { max-width: none; }
  .find { font: inherit; min-width: 0; padding: .4rem .5rem; border: 2px solid var(--brown); border-radius: .45rem; background: #fff; color: var(--ink); }
  .outline h3 { font-size: .74rem; text-transform: uppercase; margin: .6rem 0 .2rem; opacity: .8; display: flex; justify-content: space-between; gap: .5rem; align-items: baseline; }
  .outline h3 .link { font-size: .78rem; }
  .outline ol { list-style: none; margin: 0; padding: 0; display: grid; gap: .15rem; }
  .scene-link { display: grid; text-align: left; width: 100%; min-width: 0; background: none; border: 2px solid transparent; border-radius: .45rem; padding: .25rem .45rem; font: inherit; cursor: pointer; }
  .scene-link:hover { background: rgba(0,0,0,.05); }
  .scene-link.active { border-color: var(--brown); background: var(--cream); }
  .outline li { display: flex; align-items: center; gap: .2rem; min-width: 0; }
  .outline li.chosen .row-actions { opacity: 1; }
  .row-actions { display: flex; gap: .1rem; opacity: 0; transition: opacity .1s; flex: 0 0 auto; }
  .outline li:hover .row-actions, .outline li:focus-within .row-actions { opacity: 1; }
  .icon { background: none; border: 2px solid transparent; border-radius: .35rem; padding: 0 .25rem; font-size: .85rem; cursor: pointer; color: inherit; line-height: 1.4; }
  .icon:hover:not(:disabled) { border-color: var(--brown); background: var(--cream); }
  .tag { font-size: .65rem; text-transform: uppercase; letter-spacing: .04em; opacity: .8; border: 1px solid currentColor; border-radius: 999px; padding: 0 .3rem; justify-self: start; }
  .bulk { border: 2px dashed var(--brown); border-radius: .6rem; padding: .5rem .6rem; display: grid; gap: .4rem; min-width: 0; max-height: 18rem; overflow-y: auto; }
  .bulk summary { cursor: pointer; font-weight: 700; font-size: .85rem; }
  .bulk textarea, .bulk input, .bulk select { font: inherit; min-width: 0; padding: .4rem .5rem; border: 2px solid var(--brown); border-radius: .45rem; background: #fff; color: var(--ink); width: 100%; }
  .bulk-row { display: flex; gap: .4rem; flex-wrap: wrap; }
  .bulk-row label { flex: 1 1 8rem; display: grid; gap: .2rem; font-size: .8rem; font-weight: 600; }
  .key { font-weight: 700; font-size: .82rem; }
  .preview { font-size: .76rem; opacity: .75; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .settings { display: grid; gap: .7rem; max-width: 34rem; }
  .settings label { display: grid; gap: .25rem; font-weight: 600; font-size: .85rem; }
  .order { max-width: 34rem; margin-top: 1.4rem; display: grid; gap: .5rem; }
  .order h3 { margin: 0; font-size: 1rem; }
  .order ol { list-style: none; margin: 0; padding: 0; display: grid; gap: .3rem; }
  .order li { display: flex; align-items: center; gap: .4rem; padding: .3rem .5rem; border: 2px solid var(--brown); border-radius: .5rem; background: var(--cream); }
  .order li.current { background: #fff; font-weight: 700; }
  .order-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .order-draft { font-size: .7rem; text-transform: uppercase; opacity: .7; }
  .thumb-preview { width: 12rem; aspect-ratio: 1; object-fit: cover; border-radius: .5rem; border: 2px solid var(--brown); }
  .settings .upload input { border: none; background: none; padding: 0; }
  .settings input, .settings textarea, .settings select { font: inherit; padding: .45rem .55rem; border: 2px solid var(--brown); border-radius: .5rem; background: var(--cream); color: var(--ink); }
  .check ul { margin: 0; padding-left: 1.2rem; display: grid; gap: .3rem; }
  .check li { font-size: .9rem; }
  .hint { opacity: .8; font-size: .85rem; margin: 0; }
  .ok { color: var(--hill); font-weight: 700; }
  .notice { margin: 0; padding: .4rem .8rem; border-radius: .5rem; background: var(--hill-light); color: var(--ink); }
  .error { margin: 0; padding: .4rem .8rem; border-radius: .5rem; background: #f3c9c0; color: var(--danger); }
  .link { background: none; border: none; padding: 0; font: inherit; text-decoration: underline; cursor: pointer; color: inherit; }
  .small { font-size: .85rem; padding: .35rem .7rem; }

  /* narrower windows: the stage first, then the settings, then the screen list */
  @media (max-width: 80rem) {
    .workbench { grid-template-columns: minmax(12rem, 15rem) minmax(0, 1fr); height: auto; }
    .inspector { grid-column: 1 / -1; overflow: visible; }
    .outline { max-height: 70dvh; }
    .canvas { overflow: visible; }
  }
  @media (max-width: 52rem) {
    .workbench { grid-template-columns: 1fr; }
    .canvas { order: -1; }
    .outline { max-height: 24rem; }
  }
</style>
