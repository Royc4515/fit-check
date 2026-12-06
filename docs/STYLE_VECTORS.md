# Style vectors: how the engine judges an outfit (TASKS 5.4, 2026-12-06)

Roy, 2026-12-06: the matches "are not good enough". He asked for real infrastructure: each garment and each outfit as
vectors, a formality floor and ceiling, a weather threshold, compatibility between garments, fused by a weighting the
lead decides, and built on how styling is actually done. This file is the research, the design, the numbers and
their limits. The values live in `packages/engine/src/config.ts`; the code in `color.ts`, `vector.ts`, `pairing.ts`,
`taste.ts`, `scoring.ts`.

## 1. What was wrong (measured, not felt)

Measured on Roy's real wardrobe (108 items) and his 23 rated outfits (worn or saved = liked, skipped or disliked =
rejected), plus a defect checker over 7 day scenarios x 8 candidates (56 outfits):

| | Old engine | New engine |
| --- | --- | --- |
| AUC, liked vs rejected, before any learning (0.5 = coin) | 0.189 | 0.705 |
| AUC with taste learned, leave-one-out (each answer scored without itself) | not measured | 0.886 |
| Outfits with a styling defect, of 56 | 30 | 11 (most are checker false alarms, section 6) |
| Distinct tops in a day's 8 candidates | 4-6 | 8 |

The old engine ranked Roy's rejected outfits above his liked ones more often than not (AUC 0.189 is worse than
chance). Four causes:

1. Colour by hue distance on HSL: navy and olive read as colours and were "clashing" with everything, and two loud
   colours 180 degrees apart read as "complementary, good".
2. `context_fit` scored the distance from the centre of the day's band, so the dressiest outfit inside a weekday
   band lost to a dull one exactly in the middle. The band is a floor and a ceiling, not a target.
3. No notion of which garment goes over which: a knit over a polo, a sweatshirt over a button-down, hiking trousers
   with a dress shirt all scored as fine.
4. Diversity was MMR on the whole score: the same top in six of eight candidates.

## 2. Research

### 2.1 Papers

- Ou, L.-C. and Luo, M. R. (2006). *A colour harmony model for two-colour combinations.* Color Research and
  Application 31(3). Fitted on 1,431 two-colour pairs rated by observers; works in CIELAB. Used as is (the four
  terms below). <https://www.semanticscholar.org/paper/74308f7ab442ba260c14175b5cfc79b23ab2c92d>
- Vasileva, M. et al. (2018). *Learning Type-Aware Embeddings for Fashion Compatibility.* ECCV.
  <https://arxiv.org/abs/1803.09196>. Compatibility depends on the pair of types (a shirt with shoes is judged
  differently from a shirt with trousers) and is not transitive. Used as: weights per slot pair.
- *Learning Color Compatibility in Fashion Outfits* (2020). <https://arxiv.org/abs/2007.02388>. Colour alone
  predicts outfit compatibility well. Used as: colour is the largest single dimension.
- *Loom: Hybrid Retrieval-Scoring Outfit Recommendation with Semantic Material Compatibility and Occasion-Aware
  Embedding Priors* (2026). <https://arxiv.org/abs/2605.09830>. Embeddings for retrieval, explicit rules for scoring;
  penalises too many non-neutral colours, formality gaps, layer weight. Used as: the overall shape (rules plus a
  learned part), and the accent-colour penalty.

### 2.2 Styling practice (menswear sources)

A research pass over 35 menswear sources (permanent style, put this on, die workwear, gentleman's gazette, the rake,
articles of style and others; list in section 8). What they agree on, and what the engine does with it:

| Rule from the sources | Sources | In the engine |
| --- | --- | --- |
| Navy, grey, white, beige, brown, olive, denim act as neutrals | S1 S4 S12 S31 | `NEUTRAL_COLORS`, `DENIM_NEUTRALITY` |
| One accent colour; two saturated colours at once is the classic mistake | S1 S8 S29 S31 | `COLOUR_FIT.accent_*` |
| Lightness contrast between top and trousers reads as intentional | S12 S28 S31 | Ou & Luo lightness-difference term |
| A formality ladder exists; the high-low mix (sneakers with tailoring) is accepted | S5 S10 S17 S25 | `FORMALITY_GAP_FIT`, `SHOE_FORMALITY_LEEWAY` |
| A polo under a crew-neck knit needs a stiff collar; a T-shirt under an overshirt works; thin inside, thick outside | S18 S19 S26 S27 | `LAYER_OVER_TOP` |
| One statement pattern; vary scale and type | S2 S3 S4 | `PATTERN_FIT` |
| Rain: no suede, no canvas, no pale trousers, no leather soles | S11 S24 | `WET_BY_MATERIAL`, the rain gate |
| One aesthetic per outfit (outdoor technical pieces do not mix with preppy) | S16 S21 | `STYLE_AFFINITY` |

Where the sources disagree (jacket darker than trousers or the reverse; brown in black outfits; how far the high-low
mix goes) the engine does not take a side: those weights are left to Roy's answers (taste, section 3.5).

## 3. Design

### 3.1 A garment as a vector (`vector.ts`)

Each garment becomes, from its existing tags (no new field, no migration):

| Component | From | Range |
| --- | --- | --- |
| `lab` (L, a, b, chroma, hue) | `color_hex`, sRGB to CIELAB D65 | |
| `neutral` | max of: the colour name (`NEUTRAL_COLORS`), denim, low chroma (8 to 30) | 0..1 |
| `formality` | the tag | 1..10 |
| `warmth` | middle of `temp_min_c..temp_max_c` on a 30-to-8 degree scale | 0..1 |
| `loudness`, `pattern` | the pattern tag (`PATTERN_LOUDNESS`) | 0..1 |
| `style` | `style_tags`, else a prior by kind (`STYLE_PRIOR`), normalised | a vector over 7 families |
| `wet` (shoes, pale trousers) | material, open shoes | 0..1 |

### 3.2 Two garments (`pairing.ts`)

A pair is compared on six dimensions, each 0..1: colour (Ou & Luo, with a neutral path), formality (gap table),
style (the two style vectors through the `STYLE_AFFINITY` matrix, a bilinear form), structure (which layer goes over
which top, which shoes under which trousers), pattern, season. They are fused by a **weighted geometric mean** with
weights that depend on the two slots (`PAIR_DIMENSION_WEIGHTS`): a geometric mean so that one dimension near 0 sinks
the pair (a knit over a polo is not saved by matching colours); weights per slot pair because a layer and the top
under it are mostly a structure question, trousers and shoes mostly formality.

Ou & Luo, as implemented (`color.ts`): CH = H_C + H_L + H_H, with
H_C = 0.04 + 0.53 tanh(0.8 - 0.045 dC), dC = sqrt(dH^2 + (dC*/1.46)^2);
H_L = H_Lsum + H_dL, H_Lsum = 0.28 + 0.54 tanh(-3.88 + 0.029 Lsum), H_dL = 0.14 + 0.15 tanh(-2 + 0.2 dL);
H_H = H_SY1 + H_SY2, H_SY = E_C (H_S + E_Y). For a pair with a neutral, only the lightness difference matters
(`flat_floor` up to 1); two real colours use the full model mapped to 0..1.

### 3.3 An outfit (`scoring.ts`)

- Harmony = 0.65 x the importance-weighted mean of its pairs + 0.35 x its weakest pair (`WEAKEST_PAIR_SHARE`), times
  an accent penalty for a second and third colour family. The top's pairs with trousers and shoes count less when a
  layer covers it (`TOP_SHOWS_UNDER`).
- Context (the formality floor and ceiling): flat 1 inside the day's band, falling to 0 over 3 x the tolerance
  outside it. Inside the band, harmony and taste decide.
- Weather: comfort of each piece's range against the forecast (a soft edge on both sides), times rain fitness when
  rain is likely.
- Taste: the owner's answers. Exact learned pair weights first; a pair never answered borrows from its kinds
  (polo + chinos) and from each garment's own record, shrunk towards 0 by how few answers stand behind it
  (`TASTE`). Then tanh, so that ten good answers do not swamp everything.

**Fusion** (`FUSION_WEIGHTS`): harmony 0.46, taste 0.30, weather 0.14, context 0.10, plus the existing recency
penalty and Shabbat colour terms. Harmony carries the most because it is what the sources agree on; taste is second
and grows with every answer; context is small because the band is already a hard filter and the soft part only
breaks ties near its edges.

### 3.4 Hard thresholds (`filters.ts`)

Unchanged: temperature range, season, the context's formality band, modesty, availability. New: the **rain gate**.
When rain is 60% or more, shoes that cannot take water (`wet` 0.15 or less: suede, canvas, open shoes) are removed,
unless no shoe would remain (then the soft rain score still ranks them last).

### 3.5 Diversity (`candidates.ts`)

Instead of MMR on the whole score: each candidate pays 0.12 per earlier use of each of its garments (weighted by
slot: a repeated top costs more than repeated shoes), a slot's garment appears at most 2 to 4 times in the 8, and no
two candidates share both top and trousers. Only candidates within 0.12 of the best are eligible while others
remain, so variety never buys a much worse outfit; the limits are relaxed in that order when the wardrobe is small.

## 4. How the numbers were set

1. Literature values where they exist (Ou & Luo's coefficients, the neutral list, the layering table).
2. The remaining weights by hand against the defect checker on the real wardrobe, then against the AUC on Roy's 23
   answers. The taste constants by leave-one-out on the same answers (each answer scored by a model built without
   it), so the 0.886 is not a score on the training data.
3. The answers are in the repo, anonymised: `packages/engine/__fixtures__/rated-outfits.json` (garment names reduced
   to colour and kind, no brands). `style-vectors.test.ts` fails if the prior AUC drops below 0.65 or the
   leave-one-out AUC below 0.8, so a later weight change that undoes this shows up in `pnpm test`.

## 5. What it costs

Nothing. No AI call, no new provider, no embeddings, no migration. The vectors are computed from the existing tags in
the engine, in the app and in the Edge Functions alike (the engine bundle is rebuilt).

## 6. Limits, said plainly

- 23 answers is a small set. An AUC of 0.705 before learning means the engine now agrees with Roy about 7 times in
  10 when comparing one liked outfit with one rejected one; it is not a promise about every outfit.
- Of the 11 flagged outfits left, most are the checker's own strictness (accepted high-low mixes it calls a
  formality clash). Two are real and come from tags, not the model: "Asics Cream Grey Suede Mesh" is tagged
  material `mixed`, so the rain rule cannot see the suede (retag to `suede`), and the Quechua hiking trousers still
  appear in outdoor-style looks, which is right for the style vector but may not be what Roy wants on a weekday.
- No outerwear slot: coats are outside the outfit. Adding one is a schema change and needs Roy's go.
- Embeddings (TASKS 5.5) would add visual similarity; the vector design leaves room for them as one more dimension.
  They need Roy's go on the provider (money rule).

## 7. Spec

PRD section 5, step 2, describes this model; the old four-line formula is replaced.

## 8. Styling sources

S1 sartorialab.co.uk, colours in an outfit; S2 sartorialab.co.uk, combining patterns; S3 articlesofstyle.com,
pattern mixing; S4 rampleyandco.com, colour, pattern and texture; S5 gentlemansgazette.com, the formality scale;
S6 permanentstyle.com 2016-12, sartorial principles in casual clothing; S7 permanentstyle.com 2016-05, colour from
casual to formal; S8 permanentstyle.com 2013-12, how to wear colour; S9 permanentstyle.com 2025-10, shoes lighter
than trousers; S10 permanentstyle.com 2017-12, high-low dressing; S11 permanentstyle.com 2020-04, shoes in wet
weather; S12 dieworkwear.com 2018-06, colour outside the lines; S13 permanentstyle.com 2020-01, wearing black;
S14 permanentstyle.com 2024-11, double denim and rough with smooth; S15 mrporter.com, double denim; S16 mrporter.com,
technical performancewear; S17 putthison.com, business casual; S18 petermanningnyc.com, layers; S19 therake.com, the
art of layering; S20 labeld.co.uk, proportions; S21 putthison.com, a man who can do both; S22 articlesofstyle.com,
four-season fabrics; S23 articlesofstyle.com, fabric pairings; S24 gentlemansgazette.com, rain gear; S25
thesecondbutton.com, sneakers with tailoring; S26 permanentstyle.com 2019-11, the polo under knitwear; S27
realmenrealstyle.com, sweater and shirt; S28 putthison.com, dark tonal dressing; S29 permanentstyle.com 2024-01,
colour theory and clothing; S30 realmenrealstyle.com, the colour wheel; S31 effortlessgent.com, matching colours;
S32 gentlemansgazette.com, essential fabrics; S33 whetherwear.com, what to wear by temperature; S34 putthison.com,
how slim should trousers be; S35 realmenrealstyle.com, shoes for your age.
