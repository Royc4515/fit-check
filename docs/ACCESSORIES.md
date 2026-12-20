# Accessories in the stylist: proposed design (2026-12-20)

Roy, 2026-12-20, asked for a plan to bring accessories into the stylist algorithm, inside the architecture
`docs/PERSONAL_STYLE.md` sets: **a universal base that every user gets, with a personal layer on top** (the duel
questionnaire and the "train your style" swipe mode). This is a plan only. Nothing here is built, no schema changes,
no AI call, no cost.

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
- With a tucked shirt the belt is part of the look; untucked, it is mostly hidden and its score weight drops (the
  same idea as `TOP_SHOWS_UNDER`). There is no `tucked` tag. Proposal: infer it, a `button_down` is tucked on
  `shabbat`, `holiday`, `interview` and any day with outfit formality 7+; a T-shirt or polo is untucked; a knit or
  sweatshirt covers the belt either way. This needs Roy's habit (question Q2).

What makes a good belt, strongest first:

1. **Leather matches leather** (convention): a leather belt takes its colour family from leather or suede shoes, brown
   with brown, black with black. A brown belt with black dress shoes is a strong penalty, not a filter, so the day
   never runs dry. With canvas, knit or white sneakers the rule falls away and the belt follows the bottom and shoes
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
- **Context decides whether at all**: no cap on `shabbat`, `holiday`, `interview` or `date` (formality 2 against
  bands of 5+). A beanie on Shabbat only if Roy says so (Q3).
- **The kippa**. PRD 7 says winter hats must suit the kippa. A cap or beanie is worn over it; the engine cannot see a
  kippa, so this is a rule per kind that Roy sets once (Q3), not a score.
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
- Shabbat: a watch is often not worn (or a dedicated one). A rule Roy sets (Q4), not inferred.

### 3.4 What the accessory score does to the outfit

Nothing to its rank, in the first version. The core score decides the candidates; the accessory stage then adds the
best belt, hat and watch to each. A bad best belt (say every belt is in the wash) never removes a good outfit. The
candidate carries `accessory_fit` in its breakdown so the stylist can say "a brown belt to match the shoes", and so
the evaluation (PERSONAL_STYLE 2.6) can measure whether letting it nudge the rank later would help.

One exception is worth a second version: **shoes chosen because no belt matches them**. If the brown dress shoes are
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

1. Look identity ignores accessories (engine only, with tests). No visible change.
2. Belt stage in the engine: `ACCESSORY` config, per-candidate belt pick with "none", tests on the fixture belts.
3. Schema and stylist: `accessories` on the candidate, the prompt line, `outfit_items` storage.
4. Today screen: the accessory row, swap and remove (with DESIGN.md edit and screenshots).
5. Hat stage, with the context and kippa rules from Q3.
6. Accessory taste: separate taste model, the questionnaire questions of 4.1, accessory duels.
7. Watch stage, when there is a watch to suggest.
8. v2: shoe pre-rank term for a matching belt; gap analysis ("a dark brown dress belt would match both dress shoes
   on N Shabbat looks", with PERSONAL_STYLE 2.5).

## 7. What we will not build

- New accessory kinds (sunglasses, bag, scarf, tie, jewellery) inside this plan: each is a frozen-schema change and a
  re-tag job, and needs Roy's go.
- An accessory as a hard slot that every outfit must fill.
- Any AI call to pick accessories: the choice is cheap, pure and testable in the engine.

## 8. Open questions for Roy

- **Q1. Scope**: start with belts only (7 of 11 accessories), then hats? Watches wait until there is one?
- **Q2. Belt habit**: belt with jeans and chinos always? With shorts? Do you tuck a button-down on weekdays, only on
  Shabbat, never?
- **Q3. Hats and the kippa**: do you wear a cap over the kippa? A beanie on Shabbat? Should the app ever suggest a
  cap, or only a beanie on cold days?
- **Q4. Watch on Shabbat**: if you add a watch, is there one for Shabbat, or none?
- **Q5. Leather matching**: is "brown with brown, black with black" a rule for you, or a nudge?
- **Q6. Rank**: should a good belt ever lift an outfit above another (v2), or only finish it (v1, proposed)?
- **Q7. Missing items**: should the app say when no belt fits a look well (gap analysis), or stay quiet?
