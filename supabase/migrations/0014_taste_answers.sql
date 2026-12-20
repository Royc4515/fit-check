-- 0014: the taste game's answers (docs/PERSONAL_STYLE.md 2.4; schema approved by Roy, 2026-12-19). Kept raw, one row per
-- answer, because what they teach is rebuilt from them each time (packages/engine/src/duel.ts `duelState`): answers fade
-- with age and the model can be refit, so nothing learned from them is written to pair_weights.
--
-- A duel row holds both looks and the engine score each had when shown; the answer's weight depends on that score
-- (how surprising it was), so it is stored, not recomputed against a wardrobe that has changed since. `look_a` is the
-- look shown on the start side, so a habit of picking one side can be measured.
-- `mode` already admits the swipe mode ("train your style", stage 2): one look, yes or no, `look_b` and `score_b` null.
-- Garment ids are an array without a foreign key (Postgres has none for arrays): a garment deleted later only leaves an
-- id that no outfit holds, which the engine ignores.
create table taste_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mode text not null check (mode in ('duel', 'swipe')),
  look_a uuid[] not null check (cardinality(look_a) between 2 and 6),
  look_b uuid[] null check (look_b is null or cardinality(look_b) between 2 and 6),
  score_a numeric(5, 4) not null check (score_a between 0 and 1),
  score_b numeric(5, 4) null check (score_b is null or score_b between 0 and 1),
  answer text not null check (answer in ('a', 'b', 'neither', 'both', 'skip', 'yes', 'no')),
  -- A repeat asks an earlier duel again with the sides swapped, to measure consistency; it teaches nothing. Cascade:
  -- with its original gone a repeat would read as a fresh answer and start teaching.
  repeat_of uuid null references taste_answers (id) on delete cascade,
  -- The occasion stated on the card ("weekday"), same type as outfits.context_type.
  context_type context_type not null,
  -- The owner's local date, for the fade (half-life in days).
  answered_on date not null,
  created_at timestamptz not null default now(),
  constraint taste_answers_shape check (
    (mode = 'duel' and look_b is not null and score_b is not null and answer in ('a', 'b', 'neither', 'both', 'skip'))
    or (mode = 'swipe' and look_b is null and score_b is null and answer in ('yes', 'no', 'skip'))
  )
);

-- The only read: all of one user's answers, oldest first (the replay order).
create index taste_answers_user_created_idx on taste_answers (user_id, created_at, id);

alter table taste_answers enable row level security;
create policy "own taste answers" on taste_answers for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
