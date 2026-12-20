# 3 - Aesthetics and personal style: what is "good-looking" and what "suits me", beyond the pair level

Research date: 2026-12-19. Scope: evidence for building a personal style profile ("the look that is his") on top of the existing Fit Check engine (Ou & Luo 2006 pair harmony in CIELAB, menswear neutrals, one-accent rule, formality ladder, pattern loudness, layering, 7 style families with an affinity matrix). The earlier survey of 35 menswear blogs is not repeated.

Method and its limits, stated up front:
- Web searches (standard mode), PubMed metadata for two papers, one Firecrawl scrape (it returned only a thin summary). Direct page fetches were blocked by the session network for several academic hosts (pmc.ncbi.nlm.nih.gov, ualresearchonline.arts.ac.uk), so many claims below rest on abstracts, search snippets of the paper itself, or a secondary summary. Each such claim is marked "(abstract-level)" or "(secondary)".
- Every source below is one I saw a URL or DOI for. Blog, retailer and journalism sources are labelled "[industry]" or "[journalism]".
- What the repo already has (read, not researched): `packages/schema/src/item-tags.ts` already tags `fit` as `slim | regular | relaxed | oversized`, but no engine file reads `tags.fit`; `packages/engine/src/vector.ts` already gives each garment a weight vector over the 7 style families; `packages/engine/src/taste.ts` already learns pair, kind and item weights from worn / disliked / saved.

---

## Summary (10 bullets)

1. **Harmony and preference are different measurements.** Group-average harmony is fairly stable across people and cultures (hue similarity, lightness contrast); preference for a pair also tracks how much the person likes each colour, and individuals' preference-harmony correlations range from about 0 to +0.70 (Schloss & Palmer 2011). The engine's Ou-Luo score is a harmony score; "suits me" needs a separate learned preference term. Evidence: strong.
2. **For human-made things, shared taste is weaker than private taste.** Faces and landscapes show high agreement; architecture and art show mostly individual taste (Vessel et al. 2018). Clothing is an artefact, so expect a large personal share (inference). Even for faces, private and shared taste are about 50/50 (Hönekopp 2006). Evidence: moderate (no direct outfit study).
3. **Moderate coordination beats both full matching and high contrast** (inverted U, Gray et al. 2014, men's and women's outfit drawings), and people configuring their own product pick few, similar colours and put the contrast on a small element (Deng et al. 2010). This directly supports the existing one-accent rule and argues against maximising harmony. Evidence: moderate.
4. **Classical colour-wheel rules are weak predictors on garments**: each of five classic principles held in only 53-58% of jacket-trouser pairs (Huang et al. 2017); three-colour harmony is well approximated by the average of the three pair harmonies, weighted by area (Ou et al.). Keep pairwise CIELAB scoring, add area weights, drop any hue-template ideas. Evidence: moderate.
5. **Outfit-compatibility deep learning (Polyvore era) mostly confirms colour and category as the learnable signal**: a colour-only graph model nearly matches deep image features (Zhang et al. 2020), and benchmark gains are inflated by easy negatives (Vasileva et al. 2018). Personalised models (GP-BPR 2019, FHN 2019, PCW 2019) all use "general compatibility + personal residual", which is the architecture to copy. No study reports chance-corrected agreement between individual raters on outfits. Evidence: moderate.
6. **No style-archetype system for men has validation.** Kibbe has none and is built for women; image-consultant "style personalities" (e.g. Parsons' 7 types) are industry lore. What has data is a small number of preference factors (UK/US Everyday Clothing Preference Factors: 4 to 6 factors such as essential, comfortable, trendy, formal/elegant, classic, sporty, hip/unique). Represent the person as a weight vector over the app's existing 7 families plus 4 to 5 continuous axes, all learned from wears and pairwise answers, not from a quiz label. Evidence: weak for archetypes, moderate for low-dimensional preference structure.
7. **Body and proportion: little survives testing.** Supported: better fit/tailoring improves first impressions (one study, one model); dark clothing slims slightly; horizontal stripes do not widen (may even slim); legs near or slightly above average length look best, so avoid choices that visually shorten the leg (inference). Monochrome-looks-taller rests on one thesis. Trouser break, rise and shoulder rules are tailoring convention with no tests found. Evidence: weak to moderate.
8. **Seasonal colour analysis has no validation I could find.** The one controlled line of work (Perrett 2021, 2023) finds people choose warmer, darker, more saturated clothing for faces with darker eyes, and that eye colour drives choices more than skin colour; it measured choice, not attractiveness, on women's faces. A personal palette should come mainly from his wear-weighted wardrobe histogram plus his answers, with personal colouring as at most a weak prior. Evidence: weak.
9. **Israeli and religious-Zionist context**: informal business-casual culture with ties rare, especially in summer [industry/government guides]; Shabbat requires special clean, dignified clothes distinct from weekday ones (Shulchan Aruch OC 262), and white is a custom, not a code requirement. Treat "Shabbat" as a context with its own formality floor and a white/light-top prior, not as a style family. Evidence: moderate for halachic basis, weak for sociology of RZ men's dress.
10. **Validation for one user**: use blind pairwise choices (2AFC) by the owner, not 1-10 ratings (aesthetic rankings drift by at least one rank per item over two weeks; Pugach et al. 2017); repeat about 10% of pairs to measure his own consistency, which is the ceiling any engine can reach; compare engine versions by blind interleaving of their picks, and size the test honestly (about 85 decided pairs to detect a 65% vs 50% win rate, about 195 for 60%, at 80% power and two-sided alpha 0.05).

---

## Q1. Empirical aesthetics of colour combinations beyond Ou & Luo

### Findings

**Harmony vs preference vs figural preference (Schloss & Palmer 2011).** They separate three judgments of a colour pair: preference for the pair, harmony of the pair ("how well the colours go together"), and preference for the figure colour on its ground. Both harmony and pair preference rise as hue difference shrinks. Pair preference additionally depends on how much the person likes the component colours and on lightness contrast. At group level preference and harmony correlate about +0.79, but per person the correlation ranged from about -0.03 to +0.70, i.e. some people simply do not prefer harmonious pairs. People preferred lighter, warmer figures on darker, cooler grounds, but later commentary calls this asymmetry evidence weak (secondary). Preference for harmony peaked at moderate colour training (secondary). (abstract-level and secondary)
- Implication: Ou-Luo predicts the harmony axis well; it does not predict his preference. Lightness contrast is a preference driver distinct from hue harmony, which matches the menswear habit of light top / dark bottom.

**Palmer & Griscom 2013: "preference for harmony" is a trait.** Preference for harmonious stimuli formed one factor across four domains (colour among them), separate from training and common personality measures. (abstract-level) So one per-user parameter "how much does he like harmony vs contrast" is justified.

**Ecological valence theory (Palmer & Schloss 2010, PNAS).** Average single-colour preference is explained by the average liking of objects associated with that colour (blue: sky and clean water; brown: rot); weighted object valences predicted about 80% of the variance in average colour preference (SPIE paper). Preferences shift with sociocultural ties (liking a university raises liking of its colours; Schloss, Poggesi & Palmer 2011). Cross-culturally the object model fits US preferences better than Japanese (r = 0.89 vs 0.61 in a secondary Japanese grant report; Yokosawa et al. 2016). Implication: an individual's colour likes are associative and learnable, not derivable from first principles.

**Object context changes the dimension that matters.** Hue preferences for contextless squares generalise fairly well to imagined objects (walls, couches, T-shirts), but preferred saturation and lightness differ by object; for objects such as T-shirts people preferred darker colours than in the abstract (Schloss, Strauss & Palmer; a later study cited in the same results). Implication: do not import abstract-colour preference tables; clothing priors should lean darker and less saturated.

**Three or more colours.** Ou, Chong, Luo & Minchew ("Additivity of colour harmony", Color Res Appl, ~2011) model a three-colour set as its three pairs scored by the two-colour model; the average predicts overall harmony, validated on 6,545 three-colour wheels and interior images. A related Ou study with 420 three-colour combinations found area proportions can be used as weights. (abstract-level) Implication: the engine's mean over pairings is supported; weighting each pairing by the visible area of the two garments is the evidence-backed refinement.

**Large palette datasets (O'Donovan, Agarwala & Hertzmann 2011, SIGGRAPH / ACM TOG 30(4)).** Five-colour themes from Adobe Kuler, COLOURlovers and an MTurk study. The datasets disagree with each other in places (monochromatic themes popular on MTurk, less so on the two sites; Kuler's hue-template spike is an artefact of its interface). Theme preferences favour warm hues and cyans, unlike single-colour preference (purples and blues); more complex themes are less favoured. The paper's point is that hue templates (the colour-wheel "schemes") had never been rigorously tested, and it replaces them with a learned feature model. I could not verify the per-template fit numbers. (abstract-level plus Firecrawl summary)

**Individual variation in palettes (O'Donovan et al. 2014, "Collaborative filtering of color aesthetics").** Matrix factorisation over users and themes beats the average-aesthetic model that ignores personal variation; extensions predict ratings for unseen themes from features. (abstract-level) This is the direct precedent for "shared harmony model + per-user latent preference".

**Garment-specific colour studies.**
- Huang, Cui, Melgosa et al. 2017 (Color Res Appl, DOI 10.1002/col.22099): 59 Chinese observers, 300 jacket-trouser colour combinations in a twenties and a fifties style. Each of five traditional principles (complementary hues; equal lightness, chroma, tone, hue) held in only 53-58% of cases. Ratings differed by style, observer sex and age. (abstract-level)
- A shirt-trouser study (20 observers, 58 pairs) found swapping top and bottom colours changed harmony scores (correlation 0.53 between orientations). Source is only a search-result profile snippet; treat as weak.
- Gray, Schmitt, Strohminger & Kassam 2014 (PLOS ONE, "The Science of Style: In Fashion, Colors Should Match Only Moderately"): 239 MTurk raters, 30 combinations in each of four palettes, two men's and two women's; robust quadratic effect, maximum fashionableness at moderate coordination. Stimuli were drawings, raters were 69% women.
- Deng, Hui & Hutchinson 2010 (J Consumer Psychology 20(4)): 142 people designing NIKEiD shoes chose identical or similar colours for most parts, averaged about four colours, and put the most contrasting colour on the small signature element. A colour-coordination index predicted liking of Nike's own designs. Individuals differ in which colour they emphasise, then narrow around it.

**Cross-cultural stability.** Ou et al. 2004 (DRS, six countries): little cultural effect on colour harmony. Ou et al. 2012 (Color Res Appl): colour emotion for two-colour combinations across UK, Taiwan, France, Germany, Spain, Sweden, Argentina, Iran; like/dislike is the "reflective" level, warm/cool, heavy/light, active/passive the "reactive" level. Ou et al. 2018 ("Universal models of colour emotion and colour harmony", 12 regions plus UK): harmony model average r = 0.72; universal models are feasible, but emotion is more culture-independent than harmony; harmony principles (hue similarity, chroma similarity, lightness difference, high lightness) were only "partly agreed" within regions. (abstract-level)

### Evidence strength
- Group-level drivers of harmony (hue similarity, lightness difference, chroma similarity): **strong**.
- Harmony is reasonably cross-cultural; preference is less so: **moderate**.
- Individuals differ substantially in how much they prefer harmony, and in single-colour likes: **strong**.
- Moderate-coordination optimum for outfits: **moderate** (one well-designed study on drawings, plus consistent consumer data).
- Hue-template / colour-wheel schemes as predictors: **weak** (not supported where tested).

### Sources
- Schloss & Palmer 2011, Attention, Perception & Psychophysics 73: https://palmerlab.berkeley.edu/pdf/Schloss&Palmer(2011).pdf , https://pmc.ncbi.nlm.nih.gov/articles/PMC3037488 , https://link.springer.com/article/10.3758/s13414-010-0027-0
- Palmer & Griscom 2013: https://palmerlab.berkeley.edu/pdf/PalmerGriscom2013.pdf , https://link.springer.com/article/10.3758/s13423-012-0355-2/fulltext.html
- Palmer & Schloss 2010, PNAS 107(19): https://pubmed.ncbi.nlm.nih.gov/20421475/ ; SPIE variance figure: https://www.spiedigitallibrary.org/conference-proceedings-of-spie/7527/752718/Human-preference-for-individual-colors/10.1117/12.849110.full ; sociocultural extension: https://pmc.ncbi.nlm.nih.gov/articles/PMC3098359
- Yokosawa, Schloss, Asano & Palmer 2016, Cognitive Science 40(7): https://api.philpapers.org/rec/YOKEEI ; r values (secondary, Japanese): https://kaken.nii.ac.jp/en/file/KAKENHI-PROJECT-17K18695/17K18695seika.pdf
- Schloss, Strauss & Palmer (object colour preferences): https://palmerlab.berkeley.edu/pdf/Schloss Strauss Palmer.pdf ; object-context study: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4811414/
- Ou et al., Additivity of colour harmony (three-colour): https://zendy.io/title/10.1002/col.20624 ; Ou & Luo 2006 two-colour model cited at https://www.researching.cn/articles/OJ16e4c1a3ea1c7f01/referenceandcitations
- O'Donovan, Agarwala & Hertzmann 2011: https://dgp.toronto.edu/~donovan/color , https://www.dgp.toronto.edu/~donovan/color/colorcomp.pdf , supplemental https://www.dgp.toronto.edu/~donovan/color/supplemental.pdf , DOI 10.1145/2010324.1964958
- O'Donovan et al. 2014, Collaborative filtering of color aesthetics: https://www.dgp.toronto.edu/~donovan/cfcolor , https://diglib.eg.org/handle/10.2312/2630100
- Huang et al. 2017, Color harmony in two-piece garments: https://bohrium.dp.tech/paper/arxiv/53e99e45b7602d9702708bb1
- Shirt-trouser orientation snippet (weak): https://medicalimaging.spiedigitallibrary.org/profile/Sungging-Haryo.Wicaksono-7481
- Gray et al. 2014, PLOS ONE: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4102554/ , https://ideas.repec.org/a/plo/pone00/0102772.html ; [journalism] caveats: https://www.fastcompany.com/3033286/science-says-matching-isnt-fashionable
- Deng, Hui & Hutchinson 2010: https://econbiz.de/Record/consumer-preferences-for-color-combinations-an-empirical-analysis-of-similarity-based-color-relationships-deng-xiaoyan/10008728820 ; press release https://news.osu.edu/consumers-prefer-products-with-few-and-mostly-matching-colors/
- Ou et al. 2004 (six countries): https://dl.designresearchsociety.org/drs-conference-papers/drs2004/researchpapers/60 ; Ou et al. 2012 cross-cultural colour emotion: https://research.chalmers.se/en/publication/154421 ; Ou et al. 2018 universal models (abstract via author listing): https://scite.ai/authors/li-chen-ou-0GJbmL

---

## Q2. Fashion-compatibility research after 2018: what models learned, personalisation, shared vs personal

### Findings

**Datasets and what they really teach.**
- Han et al. 2017 (ACM MM, Bi-LSTM over Polyvore outfits treated as a top-to-bottom sequence) and Vasileva et al. 2018 (ECCV, type-aware embeddings; Polyvore Outfits, 68,306 outfits / 365,054 items in the arXiv version, a smaller variant in the ECCV text). Polyvore is defunct (acquired by SSENSE; image URLs dead), and its outfits were assembled by users of a styling community for display, not worn.
- Benchmark inflation: random negatives can be rejected using category alone (two shoes in one outfit), so FITB and compatibility AUC were overstated; Vasileva et al. switched to category-matched negatives, and later work added semi-hard and hard negatives. Random negatives are also not guaranteed to be truly incompatible.
- What is learnable: Zhang et al. 2020 ("Learning Color Compatibility in Fashion Outfits") built a graph model on colour only that performs about as well as earlier deep-feature methods. Another line argues compatibility needs colour-sensitive, shape-invariant features (self-supervised attribute learning, arXiv 2008.00348). Reading: most of the learnable "outfit works" signal on these datasets is colour plus category/type, which is exactly what the engine already scores with explicit rules.
- Zou et al. 2022 (CVPR, "How Good Is Aesthetic Ability of a Fashion Model?") built the A100 benchmark with two tests: LAT (crowd-consensus aesthetics) and AAT (expert fashion principles). The very split shows the field treats "what the crowd likes" and "what experts call correct" as different targets.

**Personalised compatibility.**
- Song et al. 2019, GP-BPR (ACM MM, DOI 10.1145/3343031.3350956): general compatibility (item-item) plus personal preference (user-item), trained jointly with Bayesian Personalized Ranking on IQON3000.
- Lu et al. 2019 (CVPR, Fashion Hash Net): personalised outfit recommendation with user labels (Polyvore-U), type-dependent binary codes.
- Dong et al. 2019 (ACM MM, personalised capsule wardrobe): starts from the user's existing wardrobe, adds and removes garments, scoring garment-garment and user-garment compatibility; the user side includes body shape.
- Review (arXiv 2202.02757): outfit scoring parameters "may be personalized to each style/user, and learned from user interaction data"; evaluation is usually FITB or compatibility AUC, i.e. not user-satisfaction.
- Pattern across all of them: score = shared compatibility + user-specific term. Same as Ren et al. 2017 for photos (generic model plus per-user residual learned from a few ratings, with active learning to choose what to ask; ICCV).

**How much of "good outfit" is shared vs personal.** I found no paper reporting chance-corrected agreement (kappa / ICC) between individual raters on outfits. The best proxies:
- Hirakawa et al. 2024 (ZOZO, GPT-4V fashion aesthetics): annotators split into two random groups, rankings from each group correlated Spearman 0.72, 0.82, 0.72 across three subject sets. This is agreement between group means of roughly 20 to 25 people each, which overstates agreement between two individuals (the same alpha-inflation point Hönekopp makes). The model "struggles with ranking outfits in similar colors".
- Hönekopp 2006 (faces): private and shared taste each about half of a rater's judgment; one-week retest 0.74.
- Vessel et al. 2018 (Cognition 179): faces and landscapes high shared taste; exterior and interior architecture and artworks dominated by individual differences, with no difference in reliability. Clothing combinations are human artefacts, so the prior is a large personal share (inference, not tested on clothes).
- Pugach, Leder & Graham 2017 (Front Hum Neurosci 11:289): even the most stable age group moved at least one rank per item over two weeks in a simple ranking task. A person also disagrees with himself.
- Schloss & Palmer 2011: individual preference-harmony correlation from about 0 to +0.70.

### Evidence strength
- "Colour plus type carries most learnable compatibility signal": **moderate**.
- "Shared + personal residual" as the working architecture: **moderate** (consistent across papers, not compared head to head in menswear).
- Quantified shared vs personal share for outfits: **none** directly; **moderate** by analogy (artefacts lean personal).

### Sources
- Han et al. 2017: https://arxiv.org/pdf/1707.05691 ; dataset status https://www.github.com/xthan/polyvore-dataset
- Vasileva et al. 2018: https://arxiv.org/abs/1803.09196 , https://openaccess.thecvf.com/content_ECCV_2018/html/Mariya_Vasileva_Learning_Type-Aware_Embeddings_ECCV_2018_paper.html
- Negative-sampling critiques: https://arxiv.org/pdf/1905.03703 , https://arxiv.org/pdf/2008.08189 , https://arxiv.org/pdf/1912.08967
- Zhang et al. 2020 colour compatibility: https://arxiv.org/abs/2007.02388 ; colour-sensitive features: https://ar5iv.labs.arxiv.org/html/2008.00348
- Zou et al. 2022: https://openaccess.thecvf.com/content/CVPR2022/html/Zou_How_Good_Is_Aesthetic_Ability_of_a_Fashion_Model_CVPR_2022_paper.html ; A100 description in https://arxiv.org/pdf/2509.23242
- GP-BPR 2019: https://unpaywall.org/10.1145%2F3343031.3350956 (DOI 10.1145/3343031.3350956)
- Lu et al. 2019: https://openaccess.thecvf.com/content_CVPR_2019/html/Lu_Learning_Binary_Code_for_Personalized_Fashion_Recommendation_CVPR_2019_paper.html , code https://www.github.com/lzcn/Fashion-Hash-Net
- Dong et al. 2019 PCW: https://xuemengsong.github.io/MM2019_CapsuleWardrobe.pdf
- Reviews: https://arxiv.org/pdf/2202.02757 , https://arxiv.org/pdf/2306.03395
- Ren et al. 2017 personalised image aesthetics: https://openaccess.thecvf.com/content_iccv_2017/html/Ren_Personalized_Image_Aesthetics_ICCV_2017_paper.html
- Hirakawa et al. 2024: https://arxiv.org/abs/2410.23730
- Hönekopp 2006: https://Www.Gwern.net/doc/psychology/2006-honekopp.pdf ; [journalism] APA Monitor https://www.apa.org/monitor/may06/beauty
- Vessel et al. 2018 (via PubMed, PMID 29936343): https://doi.org/10.1016/j.cognition.2018.06.009
- Pugach et al. 2017 (via PubMed, PMID 28620290): https://doi.org/10.3389/fnhum.2017.00289

---

## Q3. Style archetypes and personal style systems for men

### Findings

**Industry systems (no validation found).**
- Kibbe: 1980s image-consulting system for women (13 types, later 10; yin/yang of soft vs angular lines). Kibbe says it works for men, but there is no separate male system and no empirical test. Criticised for leaving out most body types and ethnicities. [journalism]
- Alyce Parsons, "Universal Style" (AICI image consultant): seven types, three classic (Traditional, Sporty, Elegant) and four non-classic (Dramatic, Romantic, Alluring, Creative); list seen only in a secondary blog. [industry]
- Kobayashi Colour Image Scale (Color Res Appl 1981, DOI 10.1002/col.5080060210): colours and three-colour combinations placed on warm-cool, soft-hard, clear-grayish axes and tied to image words (casual, natural, classic, dandy, modern, elegant). Built from semantic-differential data; widely used by Japanese colour planners, and used in a 2022 study to match palettes to fashion. Useful as a vocabulary for "colour mood", not as evidence about what suits a person.

**Empirical structure of clothing preference.**
- Everyday Clothing Preference Factors (UAL / Glasgow Caledonian group): UK, 500 adults, 34 everyday styles: four factors, essential, comfortable, feminine, trendy; liking and owning "essential" clothing linked to sociability, energy and emotional stability. UK/US follow-up (N = 402 + 400, gender balanced): five factors (Feminine/Pretty, Sporty/Trendy, Formal/Elegant, Classic, Sporty) or six (adding Hip/Unique), invariant across the two countries. (abstract-level; I could not open the manuscript, so factor loadings for men alone are unknown.)
- Personality: openness to experience predicts urban, sophisticated, individual dress over comfort and camouflage (Stolovy 2021, 792 Israeli women, convenience sample); extraversion linked to activewear (secondary). Effects are small and on women; do not build a personality quiz on this.
- A 2026 Waterloo poster on bottom-up dimensions of dress perception found clusters such as formal, casual, basic/plain, comfortable, with poor model fit (RMSEA 0.23). Preliminary. Korean men's-impression work (clothing type and hairstyle) found four factors: dignity, activity, individual character, sociability; shirt + trousers read more active and social than jacket + trousers. (abstract-level)

**Computer-vision style taxonomies.**
- Kiapour et al. 2014 (ECCV, Hipster Wars): five styles (hipster, bohemian, pinup, preppy, goth), scored by pairwise "which is more X" games because pairwise answers were more reliable than 1-10 ratings.
- Takagi et al. 2017 (ICCVW, FashionStyle14): 14 expert-labelled styles, women only.
- Hsiao & Grauman 2017 ("Learning the Latent Look"): an outfit is a mixture of latent styles (topic model), not one label. Simo-Serra & Ishikawa 2016: style as a 128-dimensional embedding.
- Reading: in the research that works, style is a continuous mixture, not a single archetype.

**Useful axes for a man's profile, and how they map onto what the app already tags.** None of these axes comes from a validated men's instrument; they are the dimensions that recur across the factor studies, Kobayashi and the menswear literature, chosen because each is computable from existing tags.

| Axis | Pole A | Pole B | Computable from |
|---|---|---|---|
| Formality centre and spread | casual | dressed | `formality` 1-10 of worn outfits (mean, sd) |
| Colour boldness | muted / neutral | saturated | CIELAB chroma, `neutral` share, accent count per outfit |
| Contrast | tonal | high light-dark contrast | lightness spread within outfits |
| Pattern tolerance | solids | patterns | `pattern` loudness per outfit |
| Silhouette | slim / structured | relaxed / oversized | `fit` enum (already tagged, unused) |
| Texture | smooth | textured | `material` proxy (linen, wool, suede, denim, melange) |
| Classic vs trendy | timeless | current | not computable from tags; leave out or ask |

Representation compatible with the existing engine:
- `family`: a 7-dimensional weight vector over the existing STYLE_TAGS (same space as each garment's `style` vector in `vector.ts`), computed as the wear-weighted and answer-weighted mean of garment style vectors, shrunk toward the wardrobe mean.
- `axes`: 5 to 6 scalars as in the table, each with a mean and a tolerance (sd).
- Score term: similarity of an outfit's family vector and axis values to the profile, weighted by tolerance; it never overrides hard rules (context, modesty, weather).

### Evidence strength
- Archetype systems (Kibbe, style personalities) for men: **none**.
- Clothing preference has a small stable factor structure (4 to 6 factors, cross-national UK/US): **moderate**.
- Style as a continuous mixture rather than one label: **moderate** (ML practice, not a psychology finding).

### Sources
- Kibbe [journalism]: https://melmagazine.com/en-us/story/the-enduring-cult-of-david-kibbes-body-types , https://m.scmp.com/lifestyle/fashion-beauty/article/3240502/why-have-kibbe-body-types-gone-viral-tiktok-gen-z-embracing-1980s-body-typing-system-even-though-it
- Parsons Universal Style [industry]: https://www.abebooks.com/Style-Create-Look-Build-Wardrobe-Universal/32396544508/bd , list via https://unefemme.net/?p=39697 ; AICI terms https://cdn.ymaws.com/www.aici.org/resource/resmgr/2022_04_01_Key_terms_by_Alph.pdf
- Kobayashi 1981: https://zendy.io/title/10.1002/col.5080060210 ; [industry] explainer https://www.artiencegroup.com/en/column/chromatics/basic/004.html ; fashion application https://link.springer.com/content/pdf/10.1007/s11042-022-14189-w.pdf
- ECPF: https://ualresearchonline.arts.ac.uk/id/eprint/22725/ , https://ualresearchonline.arts.ac.uk/id/eprint/23436/1/Manuscript%20-%20accepted%20version.pdf ; [journalism] https://phys.org/news/2023-02-uncover-aesthetics-everyday-choice.html
- Stolovy 2021: https://www.frontiersin.org/articles/10.3389/fpsyg.2021.719318
- Waterloo poster: https://uwaterloo.ca/psychology-discovery-conference/sites/default/files/uploads/documents/pdc2026_poster.pdf ; Korean men's impression study: https://koreascience.kr/article/JAKO200311921763690.pdf
- Kiapour et al. 2014: https://acberg.com/papers/hipster_eccv14.pdf
- Takagi et al. 2017: https://openaccess.thecvf.com/content_ICCV_2017_workshops/papers/w32/Takagi_What_Makes_a_ICCV_2017_paper.pdf
- Hsiao & Grauman 2017: https://ar5iv.arxiv.org/html/1707.03376 ; Simo-Serra 2016 supplemental: https://openaccess.thecvf.com/content_cvpr_2016/supplemental/Simo-Serra_Fashion_Style_in_2016_CVPR_supplemental.pdf

---

## Q4. Body and proportion for men: evidence vs folklore

### Findings

| Claim | Status | Evidence |
|---|---|---|
| Well-fitted / tailored clothes improve first impressions | Supported, thin | Howlett, Pine et al. 2013: 274 raters, faceless images of one man, bespoke suit rated higher on confidence, success, flexibility, salary; not trustworthiness. One model, one garment type. |
| Broad-shoulder / narrow-waist (low waist-to-chest ratio) is attractive in men | Supported for bodies | Maisey et al. 1999, Fan et al. 2004 (3D rotating bodies). A 2025 three-country study found adiposity dominates over shoulder-to-waist ratio. No study tested clothing that alters this ratio. |
| Legs near or slightly above average length look best | Supported, culture-variable | Sorokowski et al. 2011, 27 nations, 3,103 raters: very short and very long legs less attractive. Versluys & Skylark 2017: optimum close to or slightly above the mean, depends on figure type. |
| Dark clothing slims | Supported, small | Koutsoumpis, Economou & van der Burg 2021 (Perception 50(9)): lower luminance and horizontal stripes each have a small-to-moderate thinning effect, larger together and on darker backgrounds (female model). Martynov, Garimella & West 2020 (crowdsourced): dark clothes reduce perceived weight slightly but significantly. |
| Horizontal stripes make you wider | Not supported | Thompson & Mikellidou 2011: the Helmholtz illusion holds, horizontal stripes make figures look thinner/taller; 2013 follow-up: stronger for thin figures, may reverse for heavier figures, large individual variation. |
| Monochrome / low-contrast column makes you look taller | One thesis | Lee 2018 (Univ. of Kentucky MS thesis): monochromatic suits gave taller height estimates; lightness blocking and light vs dark had no effect on attractiveness or income ratings. Unreplicated. |
| Trouser break, rise, sleeve length, shoulder seam position | Tailoring convention | No empirical tests found. Treat as craft norms (already in the blog survey). |
| Kibbe-style body lines dictate silhouettes | No evidence | See Q3. |
| Red clothing makes men more attractive | Small / contested | Meta-analysis: small effects with publication bias, men's effect about half of women's; preregistered replications smaller or null. |

What can become rules with current tags:
- Light-dark split at the waist shortens the leg visually only in theory (inference from LBR work, not tested); the safer evidence-based rule is mild: when two bottoms tie, prefer the one whose lightness is closer to the shoes (continuous lower column).
- No rule should penalise horizontal stripes for "widening".
- Fit: the `fit` tag exists (slim, regular, relaxed, oversized) but the engine ignores it. Two usable rules: avoid stacking two oversized volumes (oversized top + relaxed/oversized bottom) unless his profile says relaxed; prefer the silhouette his worn outfits show (profile axis).

Tags or data that would be needed for anything more:
- Per garment: `length` for trousers (cropped / full), `rise` (low / mid / high), jacket `structure` (structured / unstructured), and an owner flag `fits_me` (good / tight / loose). The owner flag is more valuable than any body-type system because it is the only signal that fit is right on him; it is a tag schema change (frozen schema: migration plus re-tag job, per CLAUDE.md) or a separate per-user table.
- Per user (optional, never required): height band and build. Only useful once proportion rules exist; the evidence does not yet justify collecting it.

### Evidence strength
- Fit/tailoring matters for impressions: **moderate** in principle, **weak** for specifics.
- Dark slims, stripes do not widen: **moderate** (replicated, mostly on female figures).
- Height via monochrome, break/rise/shoulder rules: **weak / none**.

### Sources
- Howlett et al. 2013, J Fashion Marketing & Management: https://www.emeraldinsight.com/doi/abs/10.1108/13612021311305128 , https://openaccess.bilgi.edu.tr/items/dd8801df-cad8-4d2f-8f7e-750b21888f7a/full ; [journalism] https://phys.org/news/2011-09-made-to-measure-confident-successful.html
- Maisey / Fan / WCR: https://pmc.ncbi.nlm.nih.gov/articles/1634963/ , https://bura.brunel.ac.uk/bitstream/2438/11600/1/Fulltext.pdf ; [journalism] 2025 SWR study summary https://www.psychologytoday.com/gb/blog/finding-a-new-home/202507/what-makes-a-man-attractive-science-reveals-the-ideal-body
- Sorokowski 2011 and Versluys & Skylark 2017: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5666244/ , https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5990728/
- Koutsoumpis et al. 2021: https://research.vu.nl/en/publications/helmholtz-versus-haute-couture-how-horizontal-stripes-and-dark-cl/ , https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8438770/
- Martynov et al. 2020: https://arxiv.org/abs/2012.14274
- Thompson & Mikellidou 2011 and 2013: https://pmc.ncbi.nlm.nih.gov/articles/PMC3485773 , https://journals.sagepub.com/doi/10.1068/i0595rep
- Lee 2018 thesis: https://uknowledge.uky.edu/psychology_etds/134
- Red effect: https://en.wikipedia.org/wiki/Red_dress_effect , https://econtent.hogrefe.com/doi/10.1027/1864-9335/a000296 , https://bps.org.uk/research-digest/wardrobe-malfunction-three-failed-attempts-replicate-finding-red-increases

---

## Q5. Building a capsule / personal palette for a man

### Findings

**Personal colouring.**
- Seasonal colour analysis (4 or 12 seasons): no controlled validation found. Schools disagree with each other; ML work only tests whether algorithms can imitate experts, not whether seasons are real. [journalism / industry]
- Perrett & Sprengelmeyer 2021 (i-Perception): consistent clothing colour choices to match fair vs tanned skin. Perrett 2023 (Psychology of Aesthetics, Creativity, and the Arts): when skin and eye colour were manipulated independently, eye colour drove choices; warmer, more saturated, darker clothing was chosen for darker eyes; even participants told to match skin used eyes. White women's faces only; measures what raters choose, not how good the wearer looks. Author's conclusion: emphasis on skin colour may be misplaced.
- Batres & Russell: contrast between facial skin and its surroundings (background, hair) changes perceived skin evenness. Plausible mechanism for "this colour near the face looks better", not tested with clothing.
- One study found clothing colour linked to attractiveness ratings even when the colour was hidden or held constant, suggesting the wearer's own state matters as much as the colour itself.
- Net: a "personal colouring" module has at most one defensible input: overall contrast level and depth (dark hair/eyes vs light), mapped to a preference for deeper and warmer vs lighter colours near the face. Weak prior only.

**Capsule construction.**
- Hsiao & Grauman 2018 (CVPR): pick a minimal set that maximises mix-and-match outfits; pairwise compatibility alone is not enough, versatility (how many good outfits each item enables) must be modelled; solved with submodular greedy selection.
- Dong et al. 2019 (ACM MM): personalised capsule from the user's own wardrobe (add and remove), scoring garment-garment and user-garment compatibility.
- Deng et al. 2010: people self-select about four colours and mostly similar ones, with contrast on a small element. Supports "small palette + one accent".
- Retail guidance [industry]: 3 to 5 neutrals (navy, grey, black, white, beige) plus "a few" accents (Harry Rosen, John Lewis, COS, Fashionbeans). None gives an accent count; I found no research source for a specific number either. The "60-30-10" ratio is interior-design lore; I found no source tying it to clothing and do not recommend citing it.
- Wardrobe reality [industry surveys]: self-reported unworn shares cluster at a quarter to a third (WRAP 2022, Oxfam 2017), and the one survey that compared perception with household data claims people underestimate unworn items. So the owned-colour histogram overstates his palette; the worn histogram is the truth.

**Derivation algorithm (proposed, built only from the evidence above).**
1. For each garment: CIELAB of `color_hex` and `secondary_color_hex`; visible-area weight by slot (top / outer layer > bottom > shoes > accessory).
2. Weight each garment by wear count in the last N months plus positive answers (saved, liked pairs), minus disliked; unworn items get a small floor, not zero.
3. Cluster in CIELAB (k chosen by gap, typically 5 to 8). Split clusters into neutrals (low chroma or the existing `neutral` score) and accents (chroma above threshold).
4. Core neutrals = the 3 to 5 heaviest neutral clusters. Accents = the 1 to 3 heaviest accent clusters whose outfits he wore or rated well. Everything else is "occasional".
5. Profile parameters from the same data: his accent rate per outfit, his typical lightness contrast top-to-bottom, his chroma ceiling.
6. Use: (a) a soft bonus for outfits inside his palette, (b) gap analysis for shopping later ("a mid-grey trouser would add N outfits", the versatility measure from Hsiao & Grauman), (c) a weak personal-colouring prior only if he volunteers eye/hair depth.

### Evidence strength
- Seasonal analysis: **none**. Eye/skin-driven clothing choices: **weak** (two studies, women, choice not outcome).
- Small palettes with a contrasting small element: **moderate**.
- Versatility-based capsule selection: **moderate** (method paper with user studies against stylists).
- Accent count: **none** beyond retail convention.

### Sources
- [journalism / industry] colour analysis: https://Wikipedia.com/wiki/Color_analysis , https://www.highsnobiety.com/p/seasonal-color-analysis-tiktok-trend , https://www.aol.com/articles/am-summer-scam-learned-color-100032857.html ; ML thesis: https://theses.liacs.nl/pdf/2025-2026-DinhNNatascha.pdf
- Perrett 2023 and Perrett & Sprengelmeyer 2021: https://research-portal.st-andrews.ac.uk/en/publications/eye-color-is-more-important-than-skin-color-for-clothing-color-ae/ , https://doaj.org/article/f4ea8dda560a4f9f80c0434f047e6189 , [journalism] https://medicalxpress.com/news/2023-10-eye-plays-aesthetics.pdf
- Batres & Russell: https://psypost.org/the-color-of-your-hair-may-change-how-even-your-skin-looks-to-others , https://link.springer.com/doi/10.1007/s10508-021-02283-3
- Clothing colour and wearer: https://core.ac.uk/download/9834902.pdf
- Hsiao & Grauman 2018: https://openaccess.thecvf.com/content_cvpr_2018/html/Hsiao_Creating_Capsule_Wardrobes_CVPR_2018_paper.html
- Dong et al. 2019: https://xuemengsong.github.io/MM2019_CapsuleWardrobe.pdf
- [industry] capsule guides: https://www.harryrosen.com/en/editorial/how-to-build-a-capsule-wardrobe-for-men , https://johnlewis.com/content/fashion/men/how-to-build-a-capsule-wardrobe , https://www.fashionbeans.com/article/mens-wardrobe-essentials/ , https://cos.com/en/magazine/stories/menswear-capsule-wardrobe.html
- [industry] unworn clothing surveys: https://www.weforum.org/stories/2022/12/clothes-shopping-circular-sustainable-fast-fashion/ , https://fashionunited.com/news/fashion/people-do-not-wear-at-least-50-percent-of-their-wardrobes-says-study/2018081622868

---

## Q6. Context and culture: Israel, religious-Zionist dress (short)

### Findings
- Israeli menswear is informal: business casual is the norm in most industries; a dress shirt and trousers without suit or tie suit most meetings; ties are avoided most of the year and almost never in summer; jeans and a button-down are common even at upscale restaurants. Banking, law, government and religious settings are more formal. Climate and a flat, informal culture are the usual explanations. [industry / government guides, no academic source found]
- Shabbat clothing (halacha): Talmud Shabbat 113a and Shulchan Aruch OC 262 require special, clean clothes recognisable as Shabbat clothes; Mishnah Berurah 262:6 applies it even at home; the Arizal / Magen Avraham 262:2 prefer no weekday garments at all (Peninei Halakha applies this to outer garments); different shoes are ideal, undergarments not required. The Shulchan Aruch states no colour; white is a custom and some authorities say follow local custom.
- Religious-Zionist men: the older bourgeois model was suit, tie, pressed white shirt and homburg; young men in RZ youth movements largely adopted the dress of their secular peers (Bar-Ilan sociology paper, focused mainly on women). Kippah type signals affiliation: 63% of men with coloured or patterned knitted kippot say "Zionist" describes them very accurately (Pew 2016).
- Practical reading for the engine: Shabbat is a context, not a style family. It has a formality floor, a strong prior for white or light tops and dark or neutral trousers, leather shoes, and a rule that Shabbat garments should differ from what he wore on weekdays (the "not a weekday garment" idea, which the recency logic can use). Heat argues for linen and light colours in summer, which conflicts with "dark slims" (Q4) and should win.

### Evidence strength
- Halachic basis: **strong** (primary sources cited by multiple rabbinic sites). Israeli informality: **weak-moderate** (consistent guides, no study). RZ men's Shabbat practice specifically: **weak** (no study found).

### Sources
- [industry / government] https://www.tel-aviv.gov.il/en/WorkAndStudy/Pages/BusinessCultureinIsrael.aspx/1000 , https://culturalatlas.sbs.com.au/israeli-culture/business-culture , https://jpost.com/metro/israeli-attire-explained-412575 , https://talesmag.com/real-post-report-city-question-answers/133/33
- Halacha: https://ph.yhb.org.il/en/?p=7052 , https://outorah.org/p/211231 , https://jewishlink.news/the-central-importance-of-wearing-special-shabbat-clothes/ , https://www.chabad.org/library/article_cdo/aid/7323263/jewish/Why-Wear-Shabbat-Clothes-When-Alone.htm , https://jewishpress.com/is-it-proper-for-a-man-to-not-wear-a-white-shirt-on-shabbos/ , https://jewishpress.com/choosing-shabbat-clothes-black-or-white-or-other/
- Bar-Ilan sociology paper: https://sociology.biu.ac.il/files/sociology/shared/sp2009-3.pdf
- Pew 2016: https://www.pewresearch.org/fact-tank/2016/04/20/what-different-styles-of-head-coverings-say-about-israeli-jewish-men/

---

## Q7. How to validate "looks good" for one user

### Findings
- Pairwise beats ratings. Kiapour et al. 2014 chose pairwise "which is more X" because absolute 1-10 ratings were less reliable; Hirakawa et al. 2024 used pairwise choices aggregated with a skill-rating model (OpenSkill). Schloss & Palmer note preference ratings for colour pairs are more variable than harmony ratings.
- A person's own consistency is limited: one-week retest 0.74 for faces (Hönekopp 2006); rankings shift at least one rank per item over two weeks even in the most stable age group (Pugach et al. 2017). So no engine can exceed his own test-retest agreement; measure it.
- Comparing two engine versions: interleaving (mix both versions' picks into one list or one pair, count which version's picks he chooses) is far more sensitive than A/B splits; Chapelle et al. 2012 report A/B needing about 145 times more data in their search experiments (figure via secondary citation). With one user there is no population to split anyway, so interleaving or blind head-to-head pairs are the only sound option.
- LLM as judge: GPT-4V agreed fairly well with crowd rankings but struggled with outfits in similar colours (Hirakawa et al. 2024). An LLM can audit the shared "harmony" part; it cannot stand in for his preference.

### Proposed protocol (single user)
1. **Two targets, scored separately.** Harmony (shared): can be checked with fixtures, rules and an LLM audit. Preference (his): only his blind choices.
2. **Blind pairwise sessions.** Show two complete outfits from his own wardrobe, same context (weekday / Shabbat / weather), no engine labels, no scores. He picks one or "no difference". 15 to 20 pairs per session.
3. **Repeat about 10% of pairs** days apart (order and side swapped) to estimate his own consistency (percent same choice). Report engine agreement as a fraction of this ceiling.
4. **Engine A vs B by interleaving.** Each pair = A's best vs B's best for the same context; skip pairs where both pick the same outfit. Decision rule fixed in advance, e.g. a one-sided binomial test, or a Beta posterior on B's win rate with "ship if P(win rate > 0.5) > 0.95". Sample size for 80% power, two-sided alpha 0.05: about 85 decided pairs to detect 65% vs 50%, about 195 for 60% vs 50% (one-sided: about 67 and 152; normal approximation, computed here). Below that, say "inconclusive", not "better".
5. **Offline ranking metric** (the AUC already used): compute it on a time-based holdout (train on answers before date T, test after), never on random splits, so the profile is tested on future taste. Report per context.
6. **Behavioural check**: wear rate of the top suggestion and override rate, tracked over weeks; slow and confounded (weather, laundry), so supportive only.
7. **Active choice of pairs** (Ren et al. 2017 idea): ask about pairs where the current profile is most uncertain, not random ones, to learn faster from few answers.

### Evidence strength
- Pairwise over ratings: **moderate**. Interleaving sensitivity: **strong** in web search, **untested** for one-user styling. Own-consistency ceiling: **moderate**.

### Sources
- Kiapour et al. 2014: https://acberg.com/papers/hipster_eccv14.pdf
- Hirakawa et al. 2024: https://arxiv.org/abs/2410.23730
- Hönekopp 2006: https://Www.Gwern.net/doc/psychology/2006-honekopp.pdf
- Pugach et al. 2017: https://doi.org/10.3389/fnhum.2017.00289
- Chapelle, Joachims, Radlinski & Yue 2012 (ACM TOIS 30(1)): https://www.doi.org/10.1145/2094072.2094078 ; 145x figure via https://arxiv.org/pdf/2306.10023
- Ren et al. 2017: https://openaccess.thecvf.com/content_ICCV_2017/papers/Ren_Personalized_Image_Aesthetics_ICCV_2017_paper.pdf

---

## Implications for the engine

### Build
1. **Split the score into shared and personal.** `score = shared (current rules: Ou-Luo harmony, neutrals, accent, formality, pattern, layering, family affinity) + personal (profile match + existing taste.ts pair/kind/item weights)`. This is the structure every personalised model in Q2 uses and matches Schloss & Palmer's harmony vs preference split. Put the mix weight in `config.ts`, start with personal small and let it grow with the number of answers (shrinkage, as `taste.ts` already does).
2. **Style profile object** (no new tags needed): `family` = 7-weight vector in STYLE_TAGS order from wear- and answer-weighted garment style vectors; `axes` = formality mean and sd, chroma ceiling, accent rate, top-bottom lightness contrast, pattern tolerance, silhouette (from the existing `fit` tag), texture (from `material`). Each with mean and tolerance. Computed in the pure engine from wears and answers passed in as arguments.
3. **Personal harmony-vs-contrast parameter**: one learned scalar per user that tilts between "tonal" and "contrast" outfits (Palmer & Griscom's preference-for-harmony factor). Keep the Goldilocks prior (penalise both perfect matching and maximal contrast) as the default before data.
4. **Area-weighted pair averaging** in colour scoring (Ou's three-colour additivity with area weights): weight each pairing by the visible area of the two slots.
5. **Personal palette** from the wear-weighted CIELAB histogram (Q5 algorithm): 3 to 5 core neutrals, 1 to 3 accents, as a soft in-palette bonus and later as a gap analysis for shopping.
6. **Swipe / pairwise taste capture** as the main learning input: blind pairs of whole outfits from his wardrobe, chosen where the profile is most uncertain; each answer updates both the existing pair weights and the profile axes. This is better grounded than a questionnaire.
7. **Optional short questionnaire** only to seed priors (not to assign an archetype): formality comfort, how bold with colour, how fitted, tonal vs contrast, with images from his own wardrobe rather than words. Treat answers as a prior that answers and wears overwrite.
8. **Evaluation harness**: repeated-pair consistency, interleaved A/B with preset stopping rule, time-split AUC per context (Q7).
9. **Use the `fit` tag** that already exists: a rule against two oversized volumes together unless his silhouette axis is relaxed, plus the silhouette axis itself.

### Do not build
- Archetype quizzes (Kibbe, "style personality" types, seasonal colour analysis) as a source of rules. No evidence; they would add confident-sounding noise. If he wants a label for fun, derive it from the learned profile afterwards, never the other way round.
- Hue-template / colour-wheel scheme scoring (complementary, triadic). Weak predictors on garments.
- A rule that horizontal stripes widen. Wrong per the evidence.
- Body measurements collection. Evidence does not yet support rules that would use them.
- Any learned compatibility model trained on Polyvore-style public data: the explicit colour-and-type rules already capture most of what those models learn, and the data is women-heavy, display-not-worn and defunct.

### New tags or data needed (each is a schema migration plus re-tag job, or a separate per-user table, per CLAUDE.md)
- Per user per garment: `fits_me` (good / tight / loose / unsure). Highest value; better as a per-user table than a frozen tag because it is about him, not the garment.
- Per garment (only if proportion rules are wanted later): trouser `length` (cropped / full), `rise` (low / mid / high), jacket `structure` (structured / unstructured).
- Per user, optional: eye/hair depth (light / medium / dark) as a weak palette prior. Nothing about skin "season".
- Context: Shabbat garments should differ from that week's weekday garments (recency rule using existing wear log; no new tag).

### Open questions
- How fast does his profile converge? Unknown; measure answers-to-stable-profile on his own data before trusting the personal term.
- Does he prefer harmony or contrast? Unknown until about 30 to 50 pairwise answers; the default prior should be "moderate".
- What is his own retest consistency? This sets the ceiling for every engine comparison and should be measured first.
- Weight of shared vs personal: no outfit study quantifies it; by analogy (artefacts, faces at 50/50) the personal share is large, but the starting weight should be set conservatively and tuned on his data.
- Clothing-specific evidence on men is thin across the board (most perception studies use women or drawings). Any rule beyond colour, formality and context should be treated as a hypothesis and tested with the Q7 protocol before it becomes a weight in `config.ts`.
