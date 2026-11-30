-- Order of the games on /games, and "beat this game first". Run after 0004.

-- Lower numbers come first; games with the same number are ordered by title.
alter table public.game
  add column if not exists sort_order int not null default 0;

-- Slug of a game the player must have finished (reached the ending without losing) before this one opens.
alter table public.game
  add column if not exists requires text;
