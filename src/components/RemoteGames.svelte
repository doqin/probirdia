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
        <div class="card landscape locked" {style} role="group" aria-label={`${game.title.en} (locked)`}>
          <span class="pill name">{game.title.en}</span>
          <span class="pill play">Beat “{locks[game.slug]}” to unlock</span>
        </div>
      {:else}
        <a class="card landscape" href={withBase(`/play/?g=${game.slug}`)} {style}>
          <span class="pill name">{game.title.en}</span>
          <span class="pill play">Play</span>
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
  .card { position: relative; display: block; aspect-ratio: 16 / 10; text-align: center; text-decoration: none; overflow: hidden; border-radius: .4rem; }
  .name { position: absolute; left: 50%; top: 38%; transform: translate(-50%, -50%); font-size: 1.4rem; white-space: nowrap; max-width: 92%; overflow: hidden; text-overflow: ellipsis; }
  .play { position: absolute; left: 50%; bottom: .6rem; transform: translateX(-50%); }
  .card:hover .name, .card:focus-visible .name { filter: brightness(1.08); }
  .card:hover .play { background: var(--brown); color: #fff6e6; }
  .locked { filter: grayscale(.85) brightness(.8); cursor: not-allowed; }
  .locked .play { max-width: 92%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .notice { font-size: .9rem; opacity: .75; }
</style>
