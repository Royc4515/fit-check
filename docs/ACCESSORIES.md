# Accessories in the stylist: proposed design (2026-12-20)

Roy, 2026-12-20, asked for a plan to bring accessories into the stylist algorithm, inside the architecture
`docs/PERSONAL_STYLE.md` sets: **a universal base that every user gets, with a personal layer on top** (the duel
questionnaire and the "train your style" swipe mode). This is a plan only. Nothing here is built, no schema changes,
no AI call, no cost. Roy answered the open questions the same day; his answers are in section 8 and are folded into
the sections below.

## 1. Where things stand

### 1.1 The engine ignores accessories

- The tag schema has the category `accessory` with three kinds: `belt`, `watch`, `hat`
  (`packages/schema/src/item-tags.ts`). It is frozen: a new kind (sunglasses, bag, scarf) is a migration plus a
  re-tag job.
- `slotOf` returns `null` for an accessory (`packages/engine/src/filters.ts`), so `hardFilter` drops them,
  `generateCandidates` never combines them, `scoreOutfit` never pairs them, and an accessory anchor is ignored.
- `Slot` and `CandidateOutfit` (`packages/schema/src/stylist.ts`) know five slots and 3 to 5 items. The stylist LLM
  never sees an accessory.
- The try-on prompt forbids every accessory on purpose (`_shared/ai/tryon.ts`).
- The PRD rule "כיפה: כובעי חורף תואמים" (PRD 7, "תמיד") was never built.
- The wardrobe's "לשבת" filter holds accessories to the layer formality bound; the engine has no Shabbat rule for
  them (`docs/TASKS.md`, open items).

### 1.2 What is in the real wardrobe (2026-12-20)

| Kind | Count | Detail |
| --- | --- | --- |
| belt | 7 | brown: leather f6, leather f7, braided elastic f5. black: leather f5, leather f6, fabric f5, webbed f4 |
| hat | 4 | caps: navy f2, grey f2 (summer, transition). beanies: black f3, grey f2 (winter) |
| watch | 0 | none active or archived (the fixture's G-Shock and Swatch are from the old sheet) |

Shoes to match against: black leather dress shoe f9, brown leather dress shoe f9, brown suede dress shoe f8, white
leather sneaker, black, beige and cream sneakers, grey boot, two suede sandals.

Two things follow from the data:

- **No learned signal exists yet.** Of 134 pair weights none touches an accessory, and none of the 30 saved or worn
  outfits holds one. The sheet import's "match with belt 1201" notes produced no rows. Every accessory choice starts
  from the universal base.
- **Belts top out at formality 7, dress shoes start at 8.** On Shabbat the best belt is "the most formal one that
  matches", not one inside the 7-10 band. The belt's own formality must not be held to the day's band.

## 2. Principles

1. **Accessories finish an outfit; they do not choose it.** The core outfit (top, bottom, shoes, layer, coat) is
   built and ranked exactly as today. Accessories are picked afterwards, per finished candidate, the way a coat is
   picked per outfit after scoring (`OUTERWEAR_RESCORE`). Reasons: a fourth loop over 7 belts and 4 hats would
   multiply 20,160 combinations by up to 40; and a belt should never be the reason a shirt loses its place.
2. **"None" is always a valid choice** for every accessory kind, and it competes with the real ones. No hat is the
   normal state; a belt is skipped on shorts or a drawstring day if that is what fits.
3. **Accessories never change the identity of a look.** Two outfits that differ only by a belt are the same look for
   the date no-repeat rule, `isSameLook`, saved outfits, duels and rotation. See section 5; this is the one change
   that must land before anything else.
4. **Same split as the rest of the engine**: universal rules in `config.ts` (with their evidence grade, which for
   accessories is mostly "menswear convention, no studies"), a personal layer learned from his answers and wears that
   takes over as evidence grows.

## 3. The universal base, per kind

Each kind gets its own small score, 0..1, built from the same `GarmentVector` (colour in CIELAB, formality, style,
material) the core uses. Weights in a new `ACCESSORY` block in `config.ts`.

### 3.1 Belt

When a belt is offered at all:

- The bottom has belt loops: `jeans`, `chinos`, `trousers` yes; `shorts` optional (a belt or none compete).
- Roy wears a belt with jeans, chinos and shorts alike (Q2), so on every bottom with loops a belt is the default and
  "none" only wins when no belt fits at all.
- Roy does not tuck (Q2). An untucked top hides most of the belt, so the belt's colour against the top and the bottom
  counts little (the same idea as `TOP_SHOWS_UNDER`); what still counts is what shows at the hem and what is
  conventional: leather and formality against the shoes. No `tucked` tag is needed. If Roy later tucks for Shabbat,
  that is one context flag, not a new tag.

What makes a good belt, strongest first:

1. **Leather matches leather** (convention; Q5: a preference, not a rule, with the strength the stylist's convention
   gives it): a leather belt takes its colour family from leather or suede shoes, brown with brown, black with black.
   A brown belt with black dress shoes is a strong penalty, not a filter, so the day never runs dry. With canvas, knit or white sneakers the rule falls away and the belt follows the bottom and shoes
   by the ordinary colour score.
2. **Formality follows the shoes, not the band**: score by the gap between belt and shoes (the existing
   `FORMALITY_GAP_FIT` curve), with `SHOE_FORMALITY_LEEWAY`-style slack. A webbed f4 belt with f9 dress shoes loses;
   a f7 leather belt with them is the best this wardrobe can do and scores fine.
3. **Material and style**: leather with dress shoes; braided, fabric and webbed with sneakers, sandals, shorts.
   From the style tags via `STYLE_AFFINITY`.
4. **Colour against the bottom** through the existing pair colour score, low weight (a belt is a thin line).

Shabbat and holiday: leather only, the most formal matching one. Interview: same. Date: leather preferred.

### 3.2 Hat

A hat is the most optional accessory and the closest to the face.

- **Weather decides the kind**: a beanie only on a cold day (below the beanie's `temp_max_c`, about 12-15 C) and
  usually with a coat; a cap on a warm, dry day outdoors. Rain does not call for a cap (it is not a rain hat).
  There is no sun or UV field in `WeatherSchema`; the first version uses temperature and rain only.
- **Context decides whether at all**: no hat on `shabbat` or `holiday` (Q3: no beanie on Shabbat), and no cap on
  `interview` or `date` (formality 2 against bands of 5+).
- **The kippa**. PRD 7 says winter hats must suit the kippa. Roy does not wear a cap over the kippa (Q3), so for him
  caps are never suggested; a beanie on a cold weekday is. This is a per-user rule from the questionnaire ("I don't
  wear caps"), not a universal one: the universal base may still suggest a cap to a user who has not said so.
- **Colour near the face**: the hat sits next to the face, so the colouring-profile priors of
  `docs/PERSONAL_STYLE.md` 2.3 (R1 skin separation, R2 eye depth) apply to it as they apply to the top's collar,
  once those exist. Until then: the ordinary colour score against the top or coat, which is what shows next to it.
- **Default is no hat.** A hat is suggested only when its score beats "none" by a margin in `config.ts`, so the
  screen does not push a cap every warm morning.

### 3.3 Watch

Roy has none today. The design is here so the engine does not have to change when he adds one:

- One watch a day, worn on almost every day, so "none" scores low when a suitable watch exists.
- Formality and style against the outfit (a G-Shock with sport and outdoor, a leather-strap watch with smart casual
  and formal). The strap is the visible part: a leather strap follows the belt and shoes rule of 3.1.
- Shabbat: Roy would keep a dedicated Shabbat watch (Q4). So a watch carries a "for Shabbat" mark (by formality, or set
  by hand), and on `shabbat` and `holiday` only a marked watch is suggested. Built when there is a watch.

### 3.4 What the accessory score does to the outfit

A small preference, never a deciding one (Q6). In the first version the core score decides the candidates and the
accessory stage then adds the best belt, hat and watch to each. Then a bounded term: the candidate's score gains at
most `ACCESSORY.rank_share` (proposed 0.03, below one recently-worn item) times how well its best accessories fit, so
between two near-equal looks the one with a matching belt goes first, and a bad best belt (every belt in the wash)
never removes a good outfit. The
candidate carries `accessory_fit` in its breakdown so the stylist can say "a brown belt to match the shoes", and so
the evaluation (PERSONAL_STYLE 2.6) can measure whether letting it nudge the rank later would help.

The same reasoning covers **shoes chosen because no belt matches them**. If the brown dress shoes are
in the wash on Shabbat and only black belts remain, the core cannot know. Proposal for v2: a small term in the shoe
pre-rank for "a matching leather belt is available".

## 4. The personal layer

The same three levels as PERSONAL_STYLE 2.2, applied to accessories, kept apart from the core garments' taste.

### 4.1 What he tells us directly (questionnaire opening)

The questionnaire's first, direct part (PERSONAL_STYLE 2.4, mode 1) gains a few questions, each a hard rule or a
prior, editable later:

- "Do you wear a belt with jeans? with chinos? with shorts?" (always / sometimes / never)
- "Do you tuck in a button-down? on weekdays? on Shabbat?"
- "A hat: never / only in the cold / a cap in summer too"
- "Leather belt and shoes must match: yes / I don't care" (turns the 3.1 rule off for him)

"Never" answers are hard filters and never fade, like the other "never wears" answers.

### 4.2 What the games learn

- **Accessory duels.** The duel questionnaire already builds "the same look with one garment replaced"
  (`duelCandidates`). The natural accessory duel is the same look with a different belt (or hat vs no hat). Its
  answer is fully attributable to the accessory. Limit: at most one in six duels, and only after the core duels have
  settled for that day, because the core is what most of the score rides on.
- **Swipe cards** show the look with its accessories, as Today does. A left on a look with a belt it would otherwise
  get teaches little about the belt; the duels are where accessory taste is learned.
- **Wears**: a logged wear with its belt and hat teaches the accessory pairs, as worn outfits teach core pairs.

### 4.3 How it is stored and generalised

- Pair weights between an accessory and a core garment use the existing `pair_weights` rows (no migration), and the
  `taste_answers` looks are id arrays that can already hold an accessory.
- **They must not leak into the core's taste.** `buildTaste` averages every pair a garment is in to get the
  garment's own taste: a well-liked belt worn with a shirt would raise the shirt's score. Proposal: accessory pairs
  go into their own `TasteModel` (kinds like `belt|dress_shoes`, `hat|coat`), read only by the accessory stage.
- `feedbackUpdates` moves every pair of a worn outfit. With accessories in a wear, a dislike would also be read
  against the belt. Proposal: on "disliked", accessory pairs move only if he says it was the accessory (the dislike
  reason already exists as a field on `wears`).
- Attribute level (PERSONAL_STYLE 2.2, level 3): "hat rate by temperature", "belt with untucked tops", "leather match
  strictness". Learned from wears and duels, shrunk toward the universal base, as for the core.

## 5. Changes elsewhere that this needs

- **Look identity ignores accessories** (do first): `outfitId`, `noRepeatOutfits`, `isSameLook`, `lookKey` and
  `duelKey` in `duel.ts`, saved outfits (`saved.ts`) and the rest-in-days counter. Otherwise a belt makes the date
  no-repeat rule see a new outfit, a skipped look come back with another belt, and a hat-or-no-hat pair of the same
  look count as a duel between two looks.
- **Rotation and laundry**: accessories are exempt from `REST`, `RECENCY` and `LAUNDRY_AFTER_WEARS`; a belt worn every
  day is fine. Availability ("away") still applies.
- **Schema (zod only, no migration)**: `CandidateOutfit` gains `accessories: { id, kind, name, color_name }[]` (0 to
  3), apart from `items` so its 3-5 bound stays. `outfit_items.slot` is a text column, so `belt`, `hat`, `watch` can
  be stored as slots with no migration. `StylistOutput.swap_suggestion` may name an accessory.
- **Stylist prompt**: one line per accessory. A few tokens per call, inside the Anthropic cap; no new provider.
- **Today screen**: accessories as a small row under the flat-lay, each tappable to swap or remove, "none" included
  (DESIGN.md gets its spec edit in that pull request; Roy approves the screen).
- **Try-on** (stage 5.3): stays accessory-free in its first slice, as now. Adding a belt to the render is a later,
  separate ask.
- **Anchor**: "build around this belt" stays ignored in v1 (an anchor that only finishes the outfit would surprise);
  revisit if Roy wants it.

## 6. Order of work, one pull request each

Roy, 2026-12-20 (Q1): belts first; hats after; watches wait for a watch.

1. Look identity ignores accessories (engine only, with tests). No visible change.
2. Belt stage in the engine: `ACCESSORY` config, per-candidate belt pick with "none", the bounded rank term (3.4),
   tests on the fixture belts.
3. Schema and stylist: `accessories` on the candidate, the prompt line, `outfit_items` storage.
4. Today screen: the accessory row, swap and remove (with DESIGN.md edit and screenshots).
5. Hat stage: beanies on cold weekdays; no hat on Shabbat; caps only for users who have not ruled them out.
6. Accessory taste: separate taste model, the questionnaire questions of 4.1, accessory duels.
7. Watch stage, when there is a watch to suggest.
8. Gap analysis, approved (Q7): when no belt fits a look well the app says so ("a dark brown dress belt would match
   both dress shoes on N Shabbat looks"), with PERSONAL_STYLE 2.5. Also the shoe pre-rank term for a matching belt.

## 7. What we will not build

- New accessory kinds (sunglasses, bag, scarf, tie, jewellery) inside this plan: each is a frozen-schema change and a
  re-tag job, and needs Roy's go.
- An accessory as a hard slot that every outfit must fill.
- Any AI call to pick accessories: the choice is cheap, pure and testable in the engine.

## 8. Roy's answers (2026-12-20)

| # | Question | Answer | Where it went |
| --- | --- | --- | --- |
| Q1 | Start with belts only? | Yes | 6 |
| Q2 | Belt with jeans, chinos, shorts? Tuck a button-down? | Belt yes; does not tuck | 3.1 |
| Q3 | Cap over the kippa? Beanie on Shabbat? | No; no | 3.2 |
| Q4 | A watch for Shabbat, if there is a watch? | Yes | 3.3 |
| Q5 | Leather matching: rule or nudge? | "What the stylist says" | 3.1: the convention, as a strong preference |
| Q6 | Should a good belt lift an outfit in the rank? | A preference | 3.4: a small bounded term |
| Q7 | Say when no belt fits? | Yes | 6, item 8 |

Read as written; the reading of Q5 and Q6 (the two lines were short) is the lead's and is the one to correct if wrong.
Still open: does "does not tuck" hold on Shabbat too? Assumed yes.
