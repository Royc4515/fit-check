# Taste elicitation for the Fit Check engine - literature and practice review

Date: 2026-12-19. Scope: a side questionnaire plus a swipe / pairwise game over outfits generated from the owner's own wardrobe, feeding the engine's existing pair-weight taste term (`packages/engine/src/taste.ts`, `TASTE` and `FEEDBACK` in `packages/engine/src/config.ts`, taste = 0.3 of the fused score).

Evidence labels used below:
- **Strong** - several peer-reviewed studies or a theoretical result plus experiments agree.
- **Moderate** - one or two peer-reviewed studies, or a well-established practitioner guideline.
- **Weak** - a single small study, a thesis, or a company blog / press release (marked "industry").
- **Inference** - my reasoning from the sources to this app; not a finding of any source.

Method note: I read abstracts and summaries through web search; three pages were read in full (Stitch Fix "Understanding Latent Style", Stitch Fix men's style-profile UX post, Stitch Fix "10 billion interactions" newsroom post). Where only an abstract was seen, the claim is limited to what the abstract says. Direct fetches of stitchfix.com hosts and qz.com were blocked by the session's network rules, so those were read through Firecrawl (3 of the 15 allowed scrapes used).

---

## Summary (10 bullets)

1. **Use forced pairwise choice ("which would you wear on a weekday?") between two outfits built from his own wardrobe as the main format.** Comparisons are noisier per answer in theory but have lower per-sample noise and are faster than scores in practice (Shah et al.), and forced-choice formats beat Likert ratings on reliability in several head-to-head studies. Add a rare absolute anchor ("neither" / "both fine") because pairwise data alone says nothing about whether any outfit is acceptable.
2. **Do not copy the single-card Tinder swipe as the primary game.** Stitch Fix tested it for its men's style profile and chose a 2-column grid of outfits, which users found faster and easier. A thesis comparison found swipe had the best usability and completion but the least accurate profiles. Swipe is fine as a light, optional mode, with a per-session bias term to absorb "right on everything".
3. **Model: Bayesian Bradley-Terry, meaning Bayesian logistic regression on the feature difference of the two outfits, with the engine's current score as an offset.** This is Chu & Ghahramani's GP preference learning with a linear kernel. It is cheap and deterministic in pure TypeScript and gives an uncertainty for each weight. Matrix factorisation needs many users, so it does not fit one user. Online Elo is sensitive to the order of answers and has no uncertainty.
4. **It plugs straight into the existing pair weights.** If the features are "pair of garments", "pair of kinds" and a few attribute pairs (colour contrast, formality gap, pattern mix, style-family pair), each answer moves the winner-only pairs up and the loser-only pairs down by eta x (1 - p_win). That is the Bradley-Terry gradient step, a principled replacement for the fixed +0.05 / -0.1. Use different prior variances per level, which is the same shrinkage as `sum / (count + prior)`, but learned jointly.
5. **Pick the next duel by expected information gain (BALD) among valid engine candidates for a fixed context.** Prefer "minimal pairs" that differ in one garment so the answer is attributable. Keep about 20 to 30% of duels random or exploit-style: active learning loses its edge when preferences are noisy or the model is misspecified (Keswani et al.), and it biases the sample.
6. **How many answers.** Conjoint practice puts individual-level estimates at 6 minimum and 10+ for robust predictions, with about 8 to 15 tasks in a session. Respondents stay reliable up to about 20 tasks and show only small quality loss up to 30. GroupLens found the best algorithm beat simple baselines after 2 to 4 ratings. Plan a first session of about 20 duels and optional refreshers of 5 to 10. Prove with his own held-out answers that the learned taste beats the engine-only prior, instead of assuming it.
7. **Guard against known biases.** Randomise left/right and log it (side bias is common in 2AFC tasks). Cap sessions, because acceptance fell about 27% across a single dating-swipe session in Pronk & Denissen. Repeat about 1 duel in 10, mirrored, as a consistency check (users re-rate the same item differently; RMSE 0.56 to 0.82 in Amatriain et al.). Ask "would you wear", not "do you like" (Netflix's 5-star ratings were aspirational; behaviour diverged). Fix the context in every question.
8. **Industry practice converges on binary like/dislike on items and whole outfits, at huge scale, fed into a latent model.** Stitch Fix Style Shuffle (industry): thumbs up/down on items or outfits, real-time updates, dislikes as important as likes. A 24-outfit "which would you wear" grid in men's sign-up. A matrix-factorisation "latent style" with user and item bias terms. Pinterest uses a topic picker. Thread used a questionnaire plus stylist feedback. Few of them published numbers on accuracy per answer.
9. **Ask directly only what people can introspect and what is stable.** That covers hard "never" lists, fit, comfort vs look priority, pattern and colour boldness tolerance, dress codes per context, and optionally short validated scales (need for uniqueness, fashion innovativeness). Infer actual colour combinations, contrast and pairings from duels: individual colour preferences vary a lot from group averages, and self-report is weak there.
10. **Explicit quiz answers should decay and yield to behaviour.** Netflix moved to behaviour because "the implicit signal of your behavior is more important". Implicit and explicit signals complement each other (Jawaheer et al.), and preferences drift (Koren). Give quiz weights a confidence that halves over about 60 to 90 days (the config already has `learning_window_days: 90`) and that shrinks for a pair once he has worn or rejected that pair for real. Re-ask when quiz and behaviour disagree.

---

## Q1. Elicitation formats compared

### Findings

**Pairwise comparison vs scoring/rating.**
- Shah et al., "When is it better to compare than to score?": ordinal (pairwise) measurements carry less information per sample in theory. In their Mechanical Turk experiments, though, they had lower per-sample noise and were typically faster to elicit than cardinal scores. When ordinal noise is low enough, pairwise gives smaller estimation error. https://arxiv.org/abs/1406.6618
- Wolfert et al. (gesture evaluation): pairwise gave higher inter-rater reliability than rating and took about 6 s less per judgement (25 s vs 31 s for video stimuli). Users' format preference depended on task order; the authors call this tentative. https://arxiv.org/abs/2108.05709
- A 2026 arXiv paper says comparisons are less prone to rating inflation and saturation, that ratings suffer from inconsistent scales, and that combining both can outperform either alone. I saw only the abstract. https://arxiv.org/abs/2602.08033
- Graus & Willemsen (RecSys 2015): choice-based cold-start elicitation (10 choices from sets of 10) needed less effort and gave more satisfying recommendations than rating 15 items. Their own later slides attribute part of the gain to popularity bias. DOI 10.1145/2792838.2799681; https://dblp.org/rec/conf/recsys/GrausW15.html
- Live movie recommender study: combining ratings with pairwise preferences gave better recommendations than ratings alone. https://link.springer.com/chapter/10.1007/978-3-642-23014-1_16

**Best-worst scaling (BWS / MaxDiff).**
- Kiritchenko & Mohammad (ACL 2017): with the same number of annotations, BWS was significantly more reliable than a rating scale. One best+worst answer on a 4-tuple fixes 5 of the 6 pairwise orders, so it gives more information per screen than one pairwise answer. https://aclanthology.org/P17-2074/ ; https://saifmohammad.com/WebPages/BestWorst.html
- Burton et al. (2019, face impressions): BWS beat Likert at the individual participant level, both in predicting choices in a third task and in test-retest reliability. https://doi.org/10.1186/s41235-019-0183-2
- BWS also beat Likert for children's impressions. https://doi.org/10.3758/s13428-021-01566-w

**Likert ratings.**
- Likert ratings are exposed to response styles: acquiescence, extreme responding and midpoint responding (Baumgartner & Steenkamp 2001, JMR 38(2)). https://pure.psu.edu/en/publications/response-styles-in-marketing-research-a-cross-national-investigat/
- Netflix (industry): thumbs up/down got about 200% more ratings than 5 stars in a 2016 test with hundreds of thousands of members. Star ratings were aspirational: documentaries got 5 stars, but people kept watching the comedies they rated 3. https://about.netflix.com/en/news/goodbye-stars-hello-thumbs ; https://www.macrumors.com/2017/03/17/netflix-star-ratings-thumbs-up-down/

**Binary swipe.**
- Fink (TU Wien diploma thesis, 2025) compared Swipe, Rating, Two-Items and Four-Items onboarding in a mobile recommender. Swipe had the best usability and completion but the least accurate profiles. Rating was most accurate but slower. Four-Items was slowest and below Two-Items in accuracy. https://repositum.tuwien.at/handle/20.500.12708/216555
- Stitch Fix men's style profile (industry, 2016): they asked "which outfits would you wear" over 24 outfits. A Tinder-style single card was considered, but 12-participant usability tests preferred a 2-column grid. It felt faster, seeing several images helped decisions, and smaller images made people judge the outfit as a whole rather than details. Image order was randomised to avoid attention effects. https://multithreaded.stitchfix.com/blog/2016/11/30/us-design-capture-style-preferences-during-sign-up/

**Ranking.** Full ranking of more than about 4 items is slow and cognitively heavy. The Four-Items result above and the Sawtooth note that more options per task make the task harder point the same way. https://people.duke.edu/~jch8/bio/Papers/HowManyOptions%20Sawtooth%202016.pdf

### Evidence strength
- Forced choice (pairwise or BWS) is more reliable than Likert per unit of effort: **Strong** (several independent domains, plus theory).
- Swipe is the most usable but least accurate: **Weak** (one thesis), consistent with Stitch Fix's UX finding (**Weak**, industry).
- Information per answer: a binary or pairwise answer carries at most 1 bit, and is most informative when the model is near 50/50. A best-worst answer on 4 items fixes 5 of 6 pairwise orders. **Moderate** (the BWS property is from the source; the bit bound is standard information theory).

### Sources
Listed inline above.

---

## Q2. Models for learning from the answers

### Findings
- **Bradley-Terry / Thurstone.** Bradley-Terry is logistic regression on the difference of item indicators. Covariate-adjusted versions add a regression on item features. Elo ratings are the coefficients of the same logistic model. Fitting in batch is more robust than online Elo, which depends on the order of the comparisons. https://en.wikipedia.org/wiki/Bradley%E2%80%93Terry_model ; https://arxiv.org/abs/2507.22472 ; https://arxiv.org/abs/2507.01001 ; survey: https://arxiv.org/abs/2601.14727
- **Elo in practice.** Tinder dropped its Elo "desirability" score in 2019 for a system that continuously factors in likes, nopes and profile content (industry). https://www.help.tinder.com/hc/en-us/articles/7606685697037-Powering-Tinder-The-Method-Behind-Our-Matching
- **Gaussian-process preference learning.** Chu & Ghahramani (ICML 2005) give a Bayesian likelihood for preference pairs over a latent utility function with a GP prior. DOI 10.1145/1102351.1102369; https://mlg.eng.cam.ac.uk/zoubin/papers/icml05chuwei-pl.pdf. Houlsby et al. recast binary preference learning as GP classification and derive the BALD active-learning criterion for it. https://arxiv.org/abs/1112.5745. Their collaborative GP extends this across many users. https://proceedings.nips.cc/paper_files/paper/2012/file/afdec7005cc9f14302cd0474fd0f3c96-Paper.pdf
- **Active preference learning with discrete choice** (Brochu, de Freitas, Ghosh, NIPS 2007) learns a continuous valuation from pairwise picks in a 2-image gallery for material design. It shows the best-predicted image next to the image with the highest expected improvement. https://proceedings.nips.cc/paper_files/paper/2007/file/b6a1085a27ab7bff7550f8a3bd017df8-Paper.pdf ; poster https://haikufactory.com/files/siggraph07poster.pdf
- **Matrix factorisation.** Stitch Fix "Latent Style" (industry blog) predicts r_ui = w_u + w_i + v_u . v_i, trained with L2 and SGD, and validated with a user-conditioned AUC so the model cannot score well on user bias alone. Learned axes are interpretable, such as boho vs preppy, and correlate with brands. Item and user features are suggested for cold start. https://multithreaded.stitchfix.com/blog/2018/06/28/latent-style/. GroupLens: on new users, Funk SVD needed about 4 ratings and user-user CF about 9 to beat baselines, and item-item needed 13+. https://grouplens.org/blog/recommending-for-new-users-is-surprisingly-difficult/
- **Implicit-feedback MF** (Hu, Koren, Volinsky, ICDM 2008) turns implicit counts into a binary preference plus a confidence c = 1 + a·r. DOI 10.1109/ICDM.2008.22. A 2025 study found the benefit of such weighting depends on context. https://arxiv.org/abs/2510.10440
- **Outfit compatibility models** learn per-type-pair projections, because one shared space forces "improper triangles" (Vasileva et al., ECCV 2018). https://arxiv.org/abs/1803.09196. Personalised outfit models add a user code on top (Lu et al., CVPR 2019). https://openaccess.thecvf.com/content_CVPR_2019/html/Lu_Learning_Binary_Code_for_Personalized_Fashion_Recommendation_CVPR_2019_paper.html. Factorization machines in a pairing model, then outfit templates (Stitch Fix Shop Your Looks, via press). https://venturebeat.com/business/how-stitch-fix-used-ai-to-personalize-its-online-shopping-experience

### Which fits one user, about 108 items, and a feature-rich engine
- **Matrix factorisation: no.** It learns from many users' co-ratings, and with one user there is nothing to factorise. **Inference** from how MF is defined, plus the Latent Style formalism.
- **Elo: only as a toy.** It is order-sensitive, has no uncertainty (so it cannot drive active questioning) and has no feature sharing. **Moderate** (SciArena note, Tinder's retirement of Elo).
- **Recommended: Bayesian logistic Bradley-Terry with features and the engine score as an offset.**
  - P(A beats B) = sigmoid( beta·(S_engine(A) - S_engine(B)) + w·(phi(A) - phi(B)) + b_left·[A shown left] ).
  - With a Gaussian prior on w and a Laplace or assumed-density-filtering update, this is Chu & Ghahramani with a linear kernel. It runs in milliseconds over a few hundred features in pure TS, keeps `packages/engine` deterministic, and makes no AI call (money rule).
  - A full GP with an RBF kernel over garment embeddings is the upgrade path once embeddings exist (the CLAUDE.md note on `gemini-embedding-2`). **Inference.**
- **Features phi(outfit)**, as sums over the outfit's garment pairs, at three levels that mirror `taste.ts`:
  1. exact garment pair (about 108·107/2 possible; sparse);
  2. kind pair (`subcategory` x `subcategory`; the code already uses this);
  3. attribute pairs from the existing tags and the style-vector dimensions: colour-family pair, light/dark contrast, formality gap bucket, pattern + pattern, style-family pair (7x7 = 28), material pair.
  - A prior variance per level (small for exact pairs, larger for attribute pairs) is ridge shrinkage. It does what `sum / (count + prior)` does now, but all levels are fitted together, so a pair's evidence is explained by the coarsest level that can explain it. **Inference**, grounded in the Vasileva type-pair result and standard hierarchical shrinkage.

### Evidence strength
- BT = logistic regression = Elo-as-coefficients: **Strong** (textbook).
- GP preference learning and BALD: **Strong** (peer-reviewed, widely reused).
- The fit to this app: **Inference**.

---

## Q3. Active learning: what to show next, and how many answers

### Findings
- **Information-theoretic selection.** BALD picks the query on which posterior samples disagree most, and it extends directly to GP preference learning (Houlsby et al. 2011). https://arxiv.org/abs/1112.5745. Paired-comparison search that picks the pair maximising mutual information with the user's preference point (Canal et al.). https://arxiv.org/abs/1905.04363. Approximate message passing makes expected information gain cheap (ASAP). https://arxiv.org/abs/2004.05691
- **Conjoint: adaptive and D-optimal designs.** Polyhedral adaptive choice questions shrink the feasible part-worth region with each answer (Toubia, Hauser, Simester; 354 web respondents). https://dspace.mit.edu/handle/1721.1/1832. Individually adapted sequential Bayesian D-optimal designs gave better individual part-worths than benchmarks in simulation (Yu, Goos, Vandebroek, IJRM 2011). Building on Kessels et al., they note that computing speed matters because respondents cannot be made to wait. https://ideas.repec.org/a/eee/ijrema/v28y2011i4p378-388.html ; https://ideas.repec.org/a/eee/transb/v60y2014icp1-15.html
- **Recommender cold start.** Rashid et al. (IUI 2002) compared item-selection strategies (popularity, entropy, balanced, personalised) on 300+ new MovieLens users. The strategy significantly changed both user effort and accuracy. DOI 10.1145/502716.502737; https://files.grouplens.org/papers/voi-final.pdf. Golbandi, Koren, Lempel (WSDM 2011) use adaptive decision-tree interviews, where the next question depends on the previous answers. DOI 10.1145/1935826.1935910. Survey: Elahi, Ricci, Rubens, Computer Science Review 2016. DOI 10.1016/j.cosrev.2016.05.002
- **Thompson sampling and dueling bandits.** Double Thompson Sampling chooses both arms of a duel by posterior sampling (Wu & Liu, NIPS 2016). https://papers.nips.cc/paper_files/paper/2016/file/9de6d14fff9806d4bcd1ef555be766cd-Paper.pdf. A GP version is in Burdick & Yue. https://arxiv.org/abs/1705.00253
- **When active learning stops paying.** Keswani et al. (AIES 2024): with large model misspecification, active and random queries perform alike. With preference noise, active learning beats random only when the noise is small. https://arxiv.org/abs/2407.18889

### How many answers
- Sawtooth CBC guidance: suggest 8 to 15 choice tasks. At least 6 give reasonable shares, and about 10+ are better for robust individual-level predictions. Responses after about the 10th task reveal little more about the choice process. https://sawtoothsoftware.com/help/lighthouse-studio/manual/cbc-number-of-attributes-levels-tasks.html ; https://legacy.sawtoothsoftware.com/help/lighthouse-studio/manual/hid_web_cbc_designs_4.html
- Johnson & Orme (Sawtooth 1996): respondents answered reliably up to at least 20 tasks (via the same Sawtooth manual). Over 30 risks fatigue (Sawtooth Discover). https://www.sawtoothsoftware.com/help/discover/manual/cbc_design.html
- Bansak, Hainmueller, Hopkins, Yamamoto (Political Analysis 2018): up to 30 tasks gave "detectable but quite limited" increases in satisficing. https://dspace.mit.edu/handle/1721.1/118642
- GroupLens: about 2 to 4 ratings for the best algorithm to beat average baselines. MovieLens asked for 15 ratings at sign-up. https://grouplens.org/blog/recommending-for-new-users-is-surprisingly-difficult/ ; https://grouplens.org/blog/onboarding-new-users-in-recommender-systems/
- Human-in-the-loop preferential Bayesian optimisation for photo tone (Koyama et al., SIGGRAPH 2017): about 15 iterations per photo for 6 parameters. This comes from a secondary seminar deck. https://www.airc.aist.go.jp/seminar_detail/docs/6498bd256331104ea4348b5b699d48f56161c56d.pdf ; project https://koyama.xyz/project/sequential_line_search/
- Stitch Fix (industry): 24 outfit images at men's sign-up did not feel tedious in a 2-column grid. https://multithreaded.stitchfix.com/blog/2016/11/30/us-design-capture-style-preferences-during-sign-up/

### Evidence strength
- Expected-information-gain / BALD selection is more sample-efficient than random when the model is right and noise is low: **Strong**. The caveat that the edge vanishes with noise or misspecification: **Moderate** (one peer-reviewed study, consistent with theory).
- 10 to 20 choice tasks per person is the sweet spot for individual-level estimates, with fatigue mild up to 30: **Moderate to Strong** (practitioner guideline plus one controlled study).
- "Learned taste beats the generic prior after N answers" for THIS app: **no direct evidence**. It must be measured on his data (see the recommended design).

---

## Q4. Biases and pitfalls

### Findings
- **Position (side) bias.** Side-choice biases are highly prevalent in symmetric two-alternative tasks (humans and mice). They shrink when options are easy to tell apart. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7372118/. People favour the left option when both are attractive and the right one when both are unattractive (word-order study). https://link.springer.com/content/pdf/10.3758/s13414-013-0453-x.pdf. Forcing a choice when undecided distorts estimates. https://pmc.ncbi.nlm.nih.gov/articles/PMC4139453. Stitch Fix randomised image order for the same reason (industry, link above).
- **Acquiescence and response styles** contaminate rating data (Baumgartner & Steenkamp 2001, link above). Matrix factorisation absorbs this with a per-user bias term, and Stitch Fix validates with a user-conditioned AUC so the model cannot win on bias alone (Latent Style post).
- **Fatigue and rejection drift.** In Tinder-like tasks of 45 or 90 photos, acceptance fell over the session (about 27% on average) along with rising pessimism and dissatisfaction (Pronk & Denissen, SPPS 2020). https://research.tilburguniversity.edu/en/publications/a-rejection-mind-set-choice-overload-in-online-dating/. Conjoint fatigue is mild up to about 30 tasks (Bansak et al.).
- **Inconsistency and noise.** Users re-rating the same items disagree with themselves, RMSE 0.557 to 0.816 (Amatriain, Pujol, Oliver, UMAP 2009). DOI 10.1007/978-3-642-02247-0_24. Test-retest and circular triads (A>B, B>C, C>A) are the standard consistency checks. Kendall's consistency coefficient is computed from those triads. Systematic intransitivity can occur when items differ on several aspects. https://arxiv.org/abs/1210.1016 ; https://pages.ucsd.edu/~mckenzie/Regenwetteretal2011PsychReview.pdf
- **"Like how it looks" vs "would wear".** Netflix's star ratings were aspirational, and behaviour diverged (links in Q1). Clothing research separates liking from owning as its own construct (UAL studies). https://ualresearchonline.arts.ac.uk/id/eprint/23436/1/Manuscript%20-%20accepted%20version.pdf ; https://ualresearchonline.arts.ac.uk/id/eprint/19440/1/Can%20fashion%20aesthetics%20be%20studied%20empirically.pdf. Stitch Fix's men's question was worded "which outfits would you **wear**".
- **Familiarity and novelty.** The mere-exposure effect raises liking with familiarity, r about 0.26 across a 1968-1987 meta-analysis (Bornstein 1989, Psych Bull 106(2)). It follows an inverted U with many exposures (Montoya et al. 2017). https://en.wikipedia.org/wiki/Mere-exposure_effect ; https://www.pubmed.gov/28263645/. Outfits from his own wardrobe mix familiar garments in unfamiliar pairings. "Already worn together" is then a confound to control for. **Inference.**
- **Popularity / selection bias.** Choice-based elicitation's satisfaction gain came partly from users picking popular items (Graus & Willemsen slides, link in Q1). The analogue here: if duels are drawn only from top engine candidates, the model never learns about the rest of the wardrobe and confirms the engine's own prior. **Inference.**
- **Context dependence.** Context can enter by pre-filtering (choose data by context), post-filtering, or contextual modelling. No method dominates uniformly, but contextual modelling is a reliable "best bet" (Adomavicius & Tuzhilin; Panniello et al.). https://archive.nyu.edu/handle/2451/31636 ; DOI 10.1007/978-1-4899-7637-6_6
- **Swipe interfaces trade accuracy for ease** (Fink thesis). Scrolling beat swiping on search accuracy in a 276-person MTurk study. https://www.ideals.illinois.edu/items/124626/bitstreams/409624/data.pdf?dl=1

### Evidence strength
- Side bias in 2AFC: **Strong**.
- Within-session rejection drift: **Moderate** (three lab studies, dating domain).
- Rating noise when users re-rate: **Moderate**.
- Like vs would-wear gap: **Moderate** for media (Netflix, industry); **Weak** for clothing specifically.
- Context modelling over pre-filtering: **Moderate**.

---

## Q5. Industry practice

| Company | What they ask | Format | Scale / outcome | Source type |
|---|---|---|---|---|
| Stitch Fix Style Shuffle | Thumbs up/down on an **item or an outfit** | One image at a time in an app game | Launched March 2018. 10B interactions by Aug 2022, about 4.5M a day. Updates "personal style preferences" in real time through Latent Style. Dislikes "just as important" as likes. Ratings filter inventory before stylists choose. "Clients who play Style Shuffle are overall more satisfied with their Fixes" (no numbers). | Industry newsroom: https://newsroom.stitchfix.com/blog/10-billion-interactions-and-counting-on-style-shuffle-the-data-powering-your-personalized-shopping-experience/ |
| Stitch Fix Latent Style | Model behind it | MF with user and item biases, PCA for interpretable axes, Procrustes rotation to keep axes stable over time | Axes such as boho vs preppy. Brands correlate with axes. | Industry blog: https://multithreaded.stitchfix.com/blog/2018/06/28/latent-style/ |
| Stitch Fix men's sign-up | "Which of these outfits would you wear?" over 24 outfits covering style genres. Also fit, budget, colours worn most and "never" items. Up to 5 of 7 men's style types in the profile. | 2-column grid preferred over Tinder cards (12-user test); randomised order | Users enjoyed it; image diversity mattered | Industry blog (link in Q1); https://www.stitchfix.com/men/style ; review https://themanual.com/fashion/stitch-fix-review |
| Stitch Fix Shop Your Looks | Outfits built around kept items | Pairing model (factorization machines), then outfit templates | Not published | Press: https://venturebeat.com/business/how-stitch-fix-used-ai-to-personalize-its-online-shopping-experience |
| Thread (UK menswear) | Short questionnaire plus photos, then stylist and algorithm; feedback on each item and outfit | Like / unlike products (via H&M Sorted, built with Thread) | "Over 50 elements of style" (2015). "100M data points over eight years" (2021). No model details published. | Press: https://techcrunch.com/2015/08/28/suits-you-sir ; https://fashionunited.uk/news/fashion/h-m-launches-styling-and-shopping-app-for-men/2021031754500 |
| Pinterest | Pick topics at sign-up ("follow 5 topics") | Topic grid | Localising the topic picker raised new-user activation and retention 5-10%. Timing of signal collection matters; onboarding was kept short because users dropped off. | Engineering blog: https://medium.com/pinterest-engineering/personalizing-pinterests-new-user-experience-abroad-60f8f55177ac ; https://medium.com/@Pinterest_Engineering/exploring-effective-user-signals-585507d8e926 |
| Pinterest / UCSD Complete the Look | Not elicitation: scene-to-product compatibility | - | - | Peer-reviewed: https://arxiv.org/abs/1812.01748 |
| Amazon StyleSnap | Photo in, similar items out; ranking uses brand, price, reviews | - | No compatibility or elicitation model published | Industry: https://www.aboutamazon.com/shopping/stylesnap-will-change-the-way-you-shop-forever |
| Netflix | Thumbs instead of stars | Binary | +200% ratings; "the implicit signal of your behavior is more important" | Industry: https://about.netflix.com/en/news/goodbye-stars-hello-thumbs |
| Tinder | Like / nope | Single-card swipe | Elo retired in 2019 for a dynamic system | Industry: help-center link in Q2 |

Evidence strength: **Weak to Moderate**. Mostly company-reported, with no published per-answer accuracy curves. The consistent pattern: binary judgments on whole looks, at scale, feeding a latent model with bias terms, with dislikes treated as first-class.

---

## Q6. Questionnaire content for style identity (men)

### Findings
- **Validated scales that fit a short side quiz:**
  - Consumers' Need for Uniqueness (Tian, Bearden, Hunter, JCR 2001): 31 items, 5-point, three subscales (creative choice counterconformity, unpopular choice counterconformity, avoidance of similarity). A shorter form exists because the full scale is a burden (Ruvio et al. 2008). DOI 10.1086/321947; https://dlab.sauder.ubc.ca/sjdm/dmidi/Consumers%27%20Need%20for%20Uniqueness.html
  - Domain-Specific Innovativeness (Goldsmith & Hofacker, JAMS 1991): 6 items, unidimensional, reliable, applied to fashionable clothing by Goldsmith & Flynn 1992. One validation found it free of acquiescent responding. DOI 10.1007/BF02726497
  - Clothing interest (Gurel-Creekmore, revised by Borsari 1978): dimensions include aesthetics, modesty, interest, social approval, comfort, special attention and psychological dependence. https://vtechworks.lib.vt.edu/items/957ca2d8-fdc6-49aa-9e92-d44c64e3418c/full
  - Everyday Clothing Preference Factors (Hur, Etcoff, Silva, Empirical Studies of the Arts, 2022; n = 500 UK, 191 men): essential (suits, jackets), comfortable (hoodies, sweatpants), trendy, feminine. Preferences relate to colour preferences and personality. A later 6-factor version held across the UK and USA. DOI 10.1177/02762374221143727; https://www.massgeneral.org/news/press-release/researchers-uncover-novel-preference-structure-to-explain-aesthetics-clothing-choice
- **Colour self-report is weak at the individual level.** In a Leeds study of clothing colour choice, individual answers correlated poorly with group rank orders, so individual colour preferences vary considerably from group averages. https://eprints.whiterose.ac.uk/id/eprint/154705/. A Korean survey of 546 men in their 20s and 30s found a preference for neutrals and blue that varied with age, personality and skin colour. https://koreascience.kr/article/JAKO200111920819711.pdf
- **Industry quizzes (men)** ask about fit (jeans fit; arms, legs, torso), budget, colours worn most, items "you'd never touch", and an image-based style-genre question with 24 outfits (Stitch Fix, links in Q5). Brands are a style signal: latent style axes correlate with brands (Stitch Fix Latent Style).

### What to ask directly vs infer (Inference, built on the above)
Ask directly: these are introspectable, stable, often hard constraints.
- Never lists: kinds, colours or patterns he will not wear. These are hard filters, not taste weights.
- Fit preference per category (slim / regular / relaxed). The engine has no fit tag today; this is only useful if it gets one.
- Comfort vs appearance priority, per context (weekday, Shabbat, date, work).
- Colour boldness tolerance: all neutrals / one accent piece / bold combinations. Pattern tolerance: none / one patterned piece / mixing patterns.
- Dress-code floor and ceiling per context. These map to the formality band the engine already uses.
- Optional short scales: 3 to 4 avoidance-of-similarity items from CNFU and the 6 DSI items. These set an "exploration appetite" that tells the engine how much to favour unusual combinations.
- An image grid of archetype outfits, built from his own wardrobe, one per style family (preppy, smart_casual, streetwear, outdoor, sport, formal, resort). "Which would you wear?", multi-select, like Stitch Fix's style sphere. This seeds the style-family weights.

Infer from duels:
- Actual colour pairings, contrast level, tonal vs contrasting looks, layering, specific garment pairings, and how far he deviates from the engine's colour-harmony rules.

### Evidence strength
- Scales are validated: **Moderate** (validated, but not on Israeli religious men or for this purpose).
- Colour self-report weak at the individual level: **Weak to Moderate**.
- The ask-vs-infer split: **Inference**.

---

## Q7. Combining explicit quiz signals with ongoing implicit feedback

### Findings
- Netflix (industry): "We made ratings less important because the implicit signal of your behavior is more important." https://www.macrumors.com/2017/03/17/netflix-star-ratings-thumbs-up-down/
- Jawaheer, Szomszor, Kostkova (HetRec 2010, Last.fm): implicit and explicit positive feedback complement each other and perform similarly. The TiiS 2014 framework classifies the properties of each. https://discovery-pp.ucl.ac.uk/id/eprint/10088957 ; DOI 10.1145/2512208
- Hu, Koren, Volinsky (ICDM 2008): treat implicit signals as preference plus confidence that grows with evidence (c = 1 + a·r). DOI 10.1109/ICDM.2008.22
- Koren (KDD 2009): preferences drift over time. Simple down-weighting of old data was not enough on Netflix data, so the model uses time-dependent user biases plus single-day effects. DOI 10.1145/1557019.1557072; https://faculty.cc.gatech.edu/~zha/CSE8801/CF/kdd-fp074-koren.pdf
- Ding & Li (CIKM 2005): time weights that decrease with the age of the data improved item-based CF precision. DOI 10.1145/1099554.1099689
- Stitch Fix (industry): the Latent Style model updates as clients keep rating. Procrustes rotation keeps the meaning of the axes stable across refits (Latent Style post).

### Recommended weighting (Inference)
- Keep two sources of pair evidence: **implicit** (wears, saves, favourites, dislikes: the existing `pair_weights`) and **elicited** (duels and quiz).
- Effective pair weight = implicit + lambda · elicited, where lambda = 2^(-age_days / H) · 1 / (1 + n_implicit(pair) / k).
  - H = 60 to 90 days, in line with `FEEDBACK.learning_window_days: 90`.
  - k = about 3: after 3 real events on a pair, the quiz counts at most half.
  - Behaviour wins where it exists; the quiz fills the gaps and fades.
- Hard "never" answers do not decay: they are constraints, not taste.
- When implicit and elicited disagree on a pair or kind pair (opposite signs, both beyond a threshold), schedule that comparison in the next refresher. Disagreement is the most informative thing to ask about.

### Evidence strength
- Implicit is more predictive of behaviour than explicit ratings: **Moderate** (industry plus one study).
- Signals are complementary: **Moderate**. Drift exists: **Strong**.
- The decay formula: **Inference**.

---

## Recommended design for this app

### 1. Format
- **Main game: "Duel".** Two full outfits side by side, both built by the engine from his wardrobe for the same explicitly stated context ("Weekday, 18 degrees"). Question: "Which would you wear?" (in Hebrew).
- Answers: left / right; a small "neither" (absolute negative for both); "both fine" (tie, scored 0.5); and "skip".
- Same rendering for both outfits (flat-lay cutouts), same size. Stitch Fix found that smaller multi-image layouts made people judge the whole look.
- **Seed screen (once, about 1 minute):** the style-sphere grid. 12 to 14 outfits from his wardrobe, 2 per style family, 2 columns, random order, multi-select "would wear". Each selected outfit counts as a win against every unselected one in the same context; this seeds the style-family weights.
- **Side questionnaire (once, editable later):** never lists, colour boldness, pattern tolerance, comfort vs look per context, and optionally the short CNFU and DSI items (Q6). Two to three minutes.
- **Optional quick mode: "Swipe"** on single outfits, kept for fun and engagement. Model each swipe with a per-session bias term so acquiescence washes out. It does not replace Duel.
- **Not BWS at launch.** It is more informative per screen, but four outfits on a phone is the slowest and least accurate format in the one mobile comparison found (Four-Items, Fink thesis). Reconsider it if Duel proves too slow.

### 2. Model
- Bayesian Bradley-Terry, as in Q2. Utility(o) = S_engine(o) (offset, fixed) + w·phi(o).
- phi has three levels: exact garment pair, kind pair, and attribute pair (style-family pair, colour light/dark contrast, colour-family pair, formality-gap bucket, pattern combo, material pair). Prior variance per level, small to large: sigma_pair < sigma_kind < sigma_attr.
- Add nuisance terms: b_left (side bias), a per-session bias for Swipe mode, and optionally context x attribute interactions for the contexts where he says taste differs (Shabbat, date).
- Update online with Laplace / assumed-density filtering (closed-form per answer). Refit in batch from all stored answers whenever config changes, so the result does not depend on answer order. This avoids Elo's order sensitivity and keeps the engine pure: answers and time come in as arguments.
- **Into the existing taste term:** expose the posterior mean as an "elicited" PairWeights-like map at all three levels. `pairTaste` becomes exact implicit pair, else elicited exact pair, else kind (implicit + elicited), else items. Weighting follows Q7.
  - Simpler first slice, no new model: convert each duel into pair deltas. For pairs only in the winner, + eta·(1 - p_win); for pairs only in the loser, - eta·(1 - p_win); pairs in both are untouched. p_win comes from the current taste term. This is exactly the BT gradient on pair-indicator features, and it reuses `feedbackUpdates`/`applyPairUpdates` and the bounds. Store it in a separate column or table so it can decay and be told apart from wears.
- **Tuning:** the leave-one-out tuning on 23 outfits is too little to set new priors. Hold out every 5th duel and tune sigma_* and eta on predictive log-loss over the held-out duels plus his real wear choices.

### 3. Question selection
- Candidate pool: valid outfits from `candidates.ts` for a sampled context (hard filters applied), drawn from across the score range, not only the top 8. That avoids the popularity / feedback-loop trap.
- Score candidate pairs by expected information gain / BALD under the posterior. Restrict to |p - 0.5| < 0.2 and prefer **minimal pairs** that differ in exactly one slot (same top and shoes, different trousers). Like a conjoint profile, the answer then attributes cleanly to one garment pair or attribute pair.
- Mix per session of 20: about 13 info-gain duels, 3 exploit duels (current top suggestion vs a strong challenger, which doubles as validation of the engine), 2 random duels (protects against misspecification, Keswani et al.), and 2 consistency repeats (a previous duel with sides swapped).
- Coverage rule: every garment appears in at least one duel within its first 3 sessions.
- Compute the next duel while the user looks at the current one; Yu et al. note that respondents cannot be made to wait.

### 4. Number of answers
- First session: about 20 duels plus the seed grid. Conjoint evidence says 10+ for individual estimates and that quality holds to about 20 to 30.
- Then optional refreshers of 5 to 10 duels, offered when the model's uncertainty is high or implicit and elicited signals disagree. Never more than about 30 in a sitting.
- Success criterion, measured rather than assumed: on held-out duels and on his next real wears, the model with elicited taste beats the engine-only score on log-loss or accuracy. Plot this after each session. Stop offering sessions when the curve is flat (Sawtooth: little more after about 10 tasks per topic).

### 5. Pitfalls to guard against, and how
- **Side bias:** randomise sides, log the side, fit b_left, and alert if it exceeds about 0.3 logits.
- **Acquiescence in Swipe:** per-session bias term. Validate with a user-conditioned metric, as Stitch Fix does.
- **Fatigue / rejection drift:** session cap of 20 to 25. Log response latency. Down-weight answers faster than about 600 ms as possible speeding (**Inference**; threshold to calibrate on his data). Watch "neither" rates rising within a session.
- **Consistency:** about 10% mirrored repeats. Report the agreement rate. If it falls below about 70%, the session's answers get lower weight (**Inference**; expect imperfect agreement given rating-noise results).
- **Like vs wear:** always ask "would wear", always with a context; later, check duel winners against what he actually wears.
- **Familiarity confound:** include "has been worn together" as a feature, so the model does not mistake habit for taste.
- **Context:** fix the context per duel and learn context interactions only where he says taste differs. Keep Shabbat hard rules as rules.
- **Feedback loop:** sample duel candidates across the score range; keep the random share.
- **Drift:** decay elicited weights (Q7), re-ask on disagreement, and keep raw answers so the model can be refit.

### 6. Fit with project rules (Inference, from CLAUDE.md)
- Zero AI calls and zero money: everything is pure engine math plus UI.
- Storing raw duel answers needs a new table (with `user_id` and RLS) and a migration, which is a schema change that needs Roy's go under the workflow rule.
- New weights (sigma_*, eta, H, k) go in `config.ts`, not inline.

---

## Open questions
1. Does he prefer Duel or a grid on his phone? This is a 5-minute A/B on himself. Stitch Fix's men's test favoured a grid for yes/no; nothing found compares grid vs duel directly.
2. Flat-lay cutouts vs on-figure render. A render may judge "would wear" better, but try-on is paid (Nano Banana, money rule) and slow. Is flat-lay enough? No study found on this for outfit elicitation.
3. Should "neither" be a dislike (moves pair weights down) or only a tie for ranking? Pairwise models handle it as a separate absolute signal; the weight is unknown.
4. Which contexts actually change his taste (weekday vs Shabbat vs date)? Ask once in the questionnaire, then test whether context x attribute terms improve held-out accuracy.
5. Is there an embedding (gemini-embedding-2, TASKS.md 5.5) on the roadmap? If so, a GP with a kernel on embeddings could generalise to new garments better than kind pairs.
6. Target numbers. Is the 0.3 fusion weight for taste still right once taste is learned from many more answers? Re-tune it on held-out wears after the first 50 to 100 duels.
7. Not verified in this review: the exact per-answer accuracy curves of Stitch Fix or Thread (unpublished), Brochu's and Koyama's exact iteration counts (only secondary figures seen), and the full text of the Fink thesis (only its summary).
