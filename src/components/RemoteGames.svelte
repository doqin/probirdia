<script lang="ts">
  import { onMount } from 'svelte';
  import { fetchPublishedGames } from '../lib/remote';
  import type { Game } from '../lib/types';
  import { withBase } from '../lib/url';
  import { hasBeaten, lockedBy } from '../lib/progress';

  /** Every published game, straight from the content database. */
  let games = $state<Game[]>([]);
  let failed = $state(false);
  let loaded = $state(false);
  /** Per game: the game to beat first, or null when it is open. Read after mount (progress is in localStorage). */
  let locks = $state<Record<string, string | null>>({});

  onMount(async () => {
    try {
      games = await fetchPublishedGames();
      locks = Object.fromEntries(games.map((g) => [g.slug, lockedBy(g, games, hasBeaten)?.title.en ?? null]));
    } catch {
      failed = true;
    } finally {
      loaded = true;
    }
  });
</script>

{#if games.length}
  {#each games as game (game.slug)}
    {@const style = game.thumbnail ? `background-image: url(${withBase(game.thumbnail)})` : undefined}
    <li>
      {#if locks[game.slug]}
        <div class="game-card locked" role="group" aria-label={`${game.title.en} (locked)`}>
          <span class="thumb landscape" {style}></span>
          <span class="gtitle">{game.title.en}</span>
          <span class="gnote">Beat “{locks[game.slug]}” to unlock</span>
        </div>
      {:else}
        <a class="game-card" href={withBase(`/play/?g=${game.slug}`)}>
          <span class="thumb landscape" {style}>
            <span class="play-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></span>
          </span>
          <span class="gtitle">{game.title.en}</span>
        </a>
      {/if}
    </li>
  {/each}
{:else if failed}
  <li class="notice">Could not load the online games right now.</li>
{:else if loaded}
  <li class="notice">No games are published yet.</li>
{/if}

<style>
  .notice { font-size: .9rem; opacity: .75; }
</style>
