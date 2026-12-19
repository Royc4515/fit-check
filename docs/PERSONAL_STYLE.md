# Personal style: research and proposed design (2026-12-19)

Roy, 2026-12-19, asked for three things on top of the outfit engine:

1. **Real personal taste**, learned from a side game ("like dating apps, right and left") or a questionnaire over
   combinations from his own wardrobe.
2. **A diagnosis of the person**: what colours and combinations suit him and his look.
3. **A personal palette** of colours and combinations.

He asked for research first ("a learning process to do in depth before improvising"), and set the architecture: **a
universal part as the default base, with a personal layer on top that fits each user better.**

This document is that research, condensed, and the design it leads to. Nothing here is built yet. The full research,
with every source, evidence grade and formula, is in three files:

- `docs/research/personal-colouring.md`: skin, eyes, hair, contrast, seasonal colour analysis, measuring colour from
  a phone.
- `docs/research/taste-elicitation.md`: swipe, pairwise and other formats, the models that learn from them, which
  question to ask next, biases.
- `docs/research/aesthetics-and-style.md`: what is shared and what is personal in "looks good", style archetypes,
  body and proportion, personal palettes, Israeli and religious dress, how to test an engine for one user.

They extend `docs/STYLE_VECTORS.md`, which already covers garment-to-garment harmony.

## 1. What the research says

Evidence grades follow the research files: strong, moderate, weak, none.

### 1.1 Universal vs personal

- **Harmony and preference are different measurements** (Schloss & Palmer 2011; strong). Group-level harmony
  (similar hues, a lightness difference) is fairly stable across people and cultures. How much one person's
  preference follows that harmony varied from about 0 to +0.70 between people. The engine's Ou & Luo score measures
  harmony; "suits me" needs its own learned term.
- **For things people make, taste is mostly personal** (Vessel et al. 2018; moderate). Faces and landscapes show high
  agreement between people; architecture and art are mostly individual. No study measures this for outfits; clothes
  are artefacts, so expect a large personal share.
- **Every personalised outfit model in the literature is "shared compatibility plus a personal term"** (GP-BPR,
  Fashion Hash Net, personal capsule wardrobes; moderate). This is the architecture Roy asked for.
- **Moderate colour coordination is rated best** (Gray et al. 2014; moderate): neither fully matched nor high
  contrast. People who design their own product pick about four mostly similar colours and put the contrast on a
  small element (Deng et al. 2010). Supports the existing one-accent rule.
- **Colour-wheel schemes predict garments badly** (Huang et al. 2017; moderate): each classic scheme held in only
  53-58% of jacket-trouser pairs. Keep pairwise CIELAB scoring; do not add complementary or triadic templates.

### 1.2 Personal colouring

- **Seasonal colour analysis (4, 12, 16 seasons, Korean personal colour) has no evidence** (none to weak). No
  published study of whether two analysts agree, and no controlled test that "your season's colours" make men look
  better. The one controlled study with male targets (a 1994 thesis) found men rated better in their "wrong" colours.
- **Some colours do suit some faces, and observers agree on which** (Perrett & Sprengelmeyer 2021, Perrett 2023;
  moderate). What they agree on is not the season categories.
- **Eye colour drives it, not skin undertone** (Perrett 2023; moderate, but tested on White women's faces only).
  Darker eyes drew warmer, darker, more saturated clothing; lighter eyes drew cooler, lighter, less saturated clothing.
  Swapping the eyes moved the choice; darkening the skin did not.
- **Contrast between the skin and what is next to it makes skin look more even** (Russell 2019; moderate). One
  concrete rule follows: no garment close to skin colour next to the face.
- **Red on men reads as dominant or aggressive** (Wiedemann 2015); "red makes men more attractive" failed a
  pre-registered multi-site replication (Wagge 2019). Raters favour blues and reds on any face.
- **A phone photo measures skin colour badly** (raw error about ΔE 7-10; about 2.3 with a colour chart under
  controlled capture). Self-report is reliable for eye colour (κ 0.78), moderate for hair (0.46), poor for skin
  (0.12). The vein, jewellery and sun-reaction tests have no validation.
- **The Ou & Luo model must not judge skin against a garment**: general harmony models matched observers'
  skin-garment judgements only 53% of the time (Sirisayan 2022).
- Nothing specific to Israeli men's complexions was found.

### 1.3 Style and body

- **No style-archetype system for men has evidence** (Kibbe was built for women and has none; image-consultant
  "style personalities" are industry lore). What has data is 4 to 6 preference factors that held across UK and US
  samples (essential, trendy, formal, classic, sporty, unique). A person is better represented as weights over the
  engine's 7 style families plus a few continuous axes, learned from answers and wears.
- **Body and proportion: little survives testing.** Better fit improves first impressions; dark clothes slim a little;
  horizontal stripes do not widen. Trouser break, rise and shoulder rules are tailoring convention with no tests found.
  The `fit` tag (slim, regular, relaxed, oversized) exists on every garment and no engine file reads it.

### 1.4 Learning taste

- **Comparisons are less noisy per answer than ratings** (Shah et al.; forced choice beat Likert in several studies).
- **A single-card swipe is the most pleasant format and the least accurate one** in the one mobile comparison found
  (TU Wien thesis). Its known weaknesses: "right on everything" (acquiescence), fatigue (dating-app acceptance fell
  about 27% within one session, Pronk & Denissen), and it says nothing about which of two acceptable looks is better.
  Its strength: it says whether a look is acceptable at all, which a duel does not.
- **Stitch Fix tested single-card swiping for its men's style profile** and chose a grid of outfits instead (company
  report).
- **People are not fully consistent with themselves**: re-rating the same items gave an error of 0.56-0.82 against
  the first ratings (Amatriain et al.); rankings shift over two weeks (Pugach et al. 2017). His own consistency is the
  ceiling for any engine, so it must be measured.
- **Ask "would you wear it", with the occasion stated** (Netflix found stated ratings aspirational).
- **10 or more answers** give a usable individual estimate; quality holds to about 20-30 per sitting (conjoint
  practice). No study says when learned taste beats the generic engine for this app: it has to be measured.
- **Behaviour outweighs stated taste over time** (Netflix; Jawaheer et al.), and taste drifts (Koren 2009).

## 2. Proposed design

### 2.1 The universal base (what every user gets with zero answers)

The current engine stays the base: harmony, context and weather, 70% of the score (`FUSION_WEIGHTS`). Small,
evidence-backed changes to it:

- **U1. Area-weighted colour.** Three-colour harmony is roughly the area-weighted mean of its pairs (Ou et al.).
  Weight each colour pair by the visible area of the two slots.
- **U2. Skin separation near the face** (needs only a coarse skin band, see 2.3): a small penalty when the garment at
  the neck is within about ΔE00 12-15 of the skin. The threshold is a guess to tune.
- **U3. Use the `fit` tag**: two oversized volumes together are penalised unless the person's silhouette axis says
  relaxed.
- **U4. A guard**: skin colour is never passed to the Ou & Luo pair function.

### 2.2 The personal layer: parameters, not only pairs

Today the personal part (`taste.ts`, 30% of the score) learns about **specific garments and kinds** ("this shirt with
these trousers", "polo under a knit"). It cannot say "he likes tonal outfits" or "he does not wear olive", so a new
garment gains nothing from what is known about him, and a palette cannot be expressed.

The proposal: the personal layer learns at three levels, each with its own shrinkage toward zero:

1. exact garment pair (what exists today);
2. pair of kinds (exists today);
3. **attributes**: style-family weights, light-dark contrast between top and bottom (tonal or contrasting), chroma
   ceiling, accent rate, pattern tolerance, formality comfort, silhouette, and colour families near the face.

With no answers every personal weight is zero and the engine behaves as today. Each weight grows with the evidence
behind it, so the universal base decides wherever nothing is known about him.

### 2.3 The colouring profile ("diagnosis")

Three short self-report questions, no photo:

- eye colour depth: light, medium, dark;
- hair lightness (with a grey or beard flag);
- skin band from the 10-shade Monk scale picker, stored as a band and an approximate CIELAB.

They feed three soft priors on the garment at the neck only, all weights in `config.ts`:

- **R1** skin separation (U2 above).
- **R2** eye depth: dark eyes nudge toward warmer, deeper, more saturated colours near the face; light eyes toward
  cooler, lighter, softer ones. Small weight: untested on men.
- **R3** a small bonus for blues; red carries a context flag (no red bonus on interview days) instead of a beauty bonus.
- **R4** matching the outfit's contrast to the person's own contrast: industry advice only, behind a flag, as an
  experiment.

These are priors. The learned colour preference from 2.2 takes over as answers come in. The app's words must say so:
"colours that tend to suit dark-eyed faces, adjusted to your own answers", never "your scientific colours".

### 2.4 The taste game: two modes

Roy, 2026-12-19: two modes. The questionnaire is duels, as many as it needs; after it, a separate "train your style"
mode (אמן את הסטייל שלך) swipes right and left on generated looks. This matches the research: duels are the accurate
format, so they build the profile; the swipe is the pleasant one, so it is what he comes back to.

**Mode 1: the questionnaire (duels).**

- It opens with the few things people judge well about themselves, asked directly: things he never wears (hard
  filters, never faded), colour boldness, pattern tolerance, comfort vs look per occasion, and the three colouring
  questions of 2.3. About two minutes, editable later. They seed priors; they do not assign a type.
- Then duels: two whole looks from his own wardrobe for the same stated occasion and weather ("weekday, 18
  degrees"), "which would you wear?". Answers: left, right, "neither" (both unacceptable), "both fine", skip.
- **As many as it needs** means it stops when the model is sure enough, not at a fixed count: when the next duel's
  expected information gain falls below a threshold in `config.ts`. Because people stay reliable to about 20-30
  answers in one sitting, it also pauses at 30 and offers to continue later from where it stopped. The threshold is
  set by measuring, after the first sessions, how many duels his answers took to settle.
- Which duel comes next: the pair whose answer would teach the most (expected information gain), preferring two looks
  that differ in a single garment so the answer is attributable; about 20-30% random or exploit duels so the model
  does not only confirm itself; about 10% repeats with the sides swapped, to measure his own consistency. Candidates
  come from the engine's valid outfits across the score range, not only its top 8.

**Mode 2: "train your style" (swipe).**

- One generated look per card (flat-lay, as on Today), occasion and weather on the card, "would you wear it?". Right
  yes, left no.
- Right is positive, left is negative. Each answer moves the weights by how surprising it was: a right on a look the
  model already expected him to like moves little, a left on it moves a lot. Roy, 2026-12-19, asked why it should
  matter that a session was all rights; it does not change what a right means, only how much one teaches when nearly
  every answer is a right. So the first slice has no session term; the app logs his share of rights per session,
  and a per-session bias is added only if that share turns out high enough (about 80% or more) to flatten the weights.
- About 10% repeats, sessions of 20-25 cards, then it stops. The next card is chosen the same way as the next duel.
- Open at any time; offered as a nudge when the model is unsure about something or when what he wears disagrees with
  what he said.

**Shared by both modes.**

- **The model**: logistic / Bradley-Terry over the three feature levels of 2.2, with the engine score as a fixed
  offset; a duel is a comparison, a swipe an absolute yes or no. Side bias for duels. Pure
  TypeScript in `packages/engine`, no AI call, no cost.
- **First slice, smaller**: each answer becomes pair-weight updates through the existing `feedbackUpdates` path,
  sized by how surprising the answer was (the Bradley-Terry gradient), in place of the fixed +0.05 / -0.1. Stored
  apart from wears so it can decay.
- **Stated taste fades into behaviour**: answers lose weight with age (half-life about 60-90 days, the window
  `FEEDBACK.learning_window_days` already uses) and as real wears accumulate on the same pairs. "Never" answers do not
  fade.

### 2.5 The personal palette

Derived, not diagnosed: the CIELAB colours of his garments, weighted by visible area and by how often he wears them
and how he answered (owned-but-unworn colours count little), clustered into 3-5 core neutrals and 1-3 accents. Shown
as "your palette", used as a small in-palette bonus, and later for gap analysis ("a mid-grey trouser would add N
outfits", Hsiao & Grauman 2018). The colouring profile (2.3) only nudges it.

### 2.7 The try-on figure follows the profile

Roy, 2026-12-19: the "on a figure" image (DESIGN.md "שלב 5.3") should use the details he fills in. Today one fixed
figure serves every user: a faceless figure in the app's drawn style, made once and stored at
`tryon/figure/<FIGURE_VERSION>.png`. Proposal:

- The figure takes the skin band (Monk) and hair lightness from the colouring profile (2.3). Eye colour is left out: the
  figure has no facial features, so it would not show.
- Figures are made per **profile bucket**, not per user (10 skin bands by about 5 hair levels): two users in the same
  bucket share one figure, so most users pay nothing for theirs.
- This is the one place the skin colour is visible next to the clothes, so the figure lets him see R1 (a top too close
  to his skin) with his own eyes.
- Cost (Google credit, inside the existing cap): about $0.047 per new bucket figure, once. A profile change moves him
  to another bucket, so his cached outfit images no longer match and each is drawn again on demand at about $0.055.
  Needs Roy's go under the money rule, and DESIGN.md 5.3 item 5 ("no figure by measurements or photo") gets an edit:
  self-reported colours, no photo and no measurements.

### 2.6 How we will know it is better

- Measure his own consistency first (the repeats). Engine agreement is reported as a share of that ceiling.
- The existing AUC, on a time-based holdout (train before a date, test after), per occasion.
- Comparing two engine versions: blind duels of version A's best against version B's best, with a stopping rule set in
  advance. About 85 decided duels detect a 65% win rate, about 195 a 60% win rate (80% power, two-sided α 0.05).
  Fewer than that is "inconclusive", not "better".

## 3. What we will not build

- Season or 16-type colour diagnosis, from a selfie or a quiz.
- Hue blacklists per person ("winters avoid orange").
- Vein, jewellery or sun-reaction questions.
- A selfie colorimeter presented as precise.
- Archetype quizzes as a source of rules. If a label is wanted for fun, it is derived from the learned profile
  afterwards.
- Colour-wheel scheme scoring.
- Body measurements.
- A compatibility model trained on public outfit datasets (women-heavy, display-not-worn, and the explicit rules
  already capture most of what such models learn).

## 4. Decisions needed from Roy

- **Schema (needs Roy's go)**: a table for game answers (raw, so the model can be refit), a per-user profile
  (colouring answers, questionnaire, learned attribute weights), and later a per-user `fits_me` per garment. Each with
  `user_id` and RLS.
- **Money**: none, except the try-on figure (2.7): about $0.047 per new profile-bucket figure, from the Google credit
  inside the existing cap.
- **The game's format**: decided by Roy, 2026-12-19 (2.4): a duel questionnaire, then a separate swipe mode, "train
  your style".

## 5. Order of work, one pull request each

1. Taste game, first slice, in two pull requests: (a) the learning in `packages/engine/src/duel.ts` (duels from the
   day's looks, answers into pair weights, next duel, stopping rule, repeats); (b) the answers table, the screen and
   its spec; (c) Today and the MCP server score with what the answers taught. Built 2026-12-19: (a), (b) and (c) in
   review.
2. "Train your style": the swipe mode on the same model.
3. Attribute-level personal layer (2.2) and the evaluation harness (2.6).
4. Colouring profile questions and the face-zone priors R1-R3 (and U2, U4).
5. Personal palette view and gap analysis.
6. Universal tweaks U1 and U3, independent of the rest, at any point.
7. The try-on figure by profile bucket (2.7), after 4.

## 6. Open questions

- Do the eye-colour effects hold for men, and for Mediterranean and Middle-Eastern faces? Untested. A cheap check on
  Roy: the same outfit with only the colour at the neck changed per R2, in blind duels.
- How many answers until learned taste beats the engine alone? Measured after each session, not assumed.
- Is the 0.3 taste weight in `FUSION_WEIGHTS` still right once taste is learned from many answers? Re-tune on held-out
  wears after the first 50-100 answers.
- Flat-lay or a rendered figure for game cards? A figure may judge "would wear" better, but try-on is paid and slow.
- Which occasions really change his taste (weekday, Shabbat, date)? Asked once, then tested.
