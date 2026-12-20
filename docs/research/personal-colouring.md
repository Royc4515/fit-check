# Personal colouring: what suits a specific man, and what the evidence supports

Research note for the Fit Check stylist engine. Scope: colours and combinations that suit a specific person given skin, hair, eyes and contrast. Outfit-level harmony (Ou & Luo 2006, neutrals, accent penalty, Vasileva 2018 pair weights) is out of scope except where newer evidence bears on it. Compiled 2026-12-19.

Evidence labels: **strong** (replicated, controlled, generalises), **moderate** (controlled lab work, plausible transfer, few replications), **weak** (single small studies, theses, wrong population, or industry consensus), **none** (no study found). Peer-reviewed items with a DOI were checked through PubMed (metadata and abstracts retrieved from PubMed); items marked *thesis*, *preprint*, *industry* or *secondary* were read only through search snippets, an abstract page or a press release.

---

## Summary (10 bullets)

1. **Seasonal colour analysis (4/12/16 seasons, Korean 퍼스널컬러) has no published inter-rater reliability study that I could find, and no controlled test showing that "your season's colours" improve how men look.** The one controlled study with male targets found contradictory results, including men rated better in their "wrong" colours. Treat the season systems as industry practice with weak-to-no evidence.
2. **The idea that some clothing colours suit some faces better than others does hold up.** Observers agree well with each other about which clothing colour suits which face (Perrett & Sprengelmeyer 2021; Perrett 2023, about 200 raters). What they agree on does not match the season systems.
3. **The best-supported personal driver is eye colour, not skin undertone.** Dark eyes drew warmer, more saturated, darker clothing (brick red). Light eyes drew cooler, less saturated, lighter clothing (light blue). Swapping eyes moved the choice; tanning or lightening the skin did not (Perrett 2023). Caveat: all stimuli were White women.
4. **Population-level prior:** raters favoured reds and blues for faces in general, on top of the eye effect. Red on men reliably reads as more dominant, aggressive or angry (Wiedemann 2015). The claim that red makes men more attractive failed a pre-registered replication (Wagge 2019).
5. **Mechanism that is studied, and that is not about seasons: contrast at the skin's border.** More contrast between facial skin and adjacent surfaces makes skin look more even and less wrinkled (Russell 2019, J Vis). Surrounding context shifts perceived skin lightness (Brooks 2020). This supports one concrete rule: do not put a garment close to skin colour next to the face.
6. **Facial contrast is real and measurable**, meaning the luminance difference between eyes, brows, lips and skin. It is sexually dimorphic: men have lower eye and lip contrast and higher brow contrast. It falls with age and cues youth (Russell 2009; Jones 2015; Porcheron 2013, 2017). The menswear rule "match your outfit's contrast to your personal contrast" extrapolates from this and has no direct test. Label it industry.
7. **Measurable attributes that matter:** skin lightness L* (or ITA°), skin hue (b*, hue angle), eye darkness and hair lightness. Fitzpatrick measures sun reaction, not colour, and correlates poorly with ITA (Osto 2022). Monk Skin Tone (10 shades) is a perception scale built for annotation and fits a UI picker.
8. **Phone photos are poor colorimeters.** Raw smartphone error versus a DSLR reference is about ΔE 7-10. A colour-correction matrix with a chart gets this to about ΔE 2.3 under controlled conditions. Angle and distance alone shift L* and a*b*, and even lab instruments disagree on ITA. Self-report is reliable for eye colour (κ 0.78), moderate for hair (κ 0.46) and poor for skin (κ 0.12) (Cust 2015). The vein, jewellery and sun-reaction tests have no validation.
9. **Universal harmony models do not transfer to skin-garment pairs.** Ou & Luo-type models matched observers' skin-to-garment harmony judgements only 53% of the time (Sirisayan 2022, thesis). The engine's existing harmony model must not be reused as a "does this colour suit his skin" score.
10. **Israeli men (Ashkenazi, Sephardi, Mizrahi, Mediterranean range):** I found no colorimetric or personal-colour literature. The nearest data is a Kurdish sample in a calibrated skin-colour database (Xiao 2017). Across ethnic groups, skin differs most in yellowness (b*) and lightness, not redness, and the groups overlap heavily. Anything Israel-specific would be an assumption.

---

## Q1. Seasonal and personal colour analysis: does it work?

### Findings

**What the systems are (industry / secondary sources).**
- Lineage: Itten's Bauhaus-era seasonal colour groupings, then Bernice Kentner's *Color Me a Season* (1978) and Carole Jackson's *Color Me Beautiful* (1980), which made 4 seasons mainstream. Later systems split them into 12 or 16 types ([Wikipedia, Color analysis](https://Wikipedia.com/wiki/Color_analysis); [Carole Jackson](https://en.wikipedia.org/wiki/Carole_Jackson)).
- Korean 퍼스널컬러 adds warm/cool (웜톤/쿨톤) plus tone words (light, bright, mute, deep). These come partly from the Japanese PCCS tone system and partly from the Korean KS colour standard. Practitioners disagree on 12 vs 16 types, and the PCCS-origin claim rests on a user-edited wiki ([thewiki 쿨톤](https://thewiki.kr/w/쿨톤); [Asiae interview](https://www.asiae.co.kr/en/article/2020090108515623776); [Cathay Pacific Seoul guide](https://www.cathaypacific.com/cx/en_GB/inspiration/wellness/personal-colour-analysis-seoul.html)). A Korea Herald piece quotes a researcher warning that unqualified practitioners give inconsistent diagnoses ([Korea Herald](https://www.koreaherald.com/article/3016981)).
- Korean academic work itself calls the classification "qualitative ... a sensory test with no industry standard" and tries to build a quantitative model from colorimetry of 993 Korean women ([koreascience 2018](https://koreascience.or.kr/article/JAKO201810237886055.pdf)).

**Inter-rater agreement.**
- I found no study that reports kappa or ICC between two independent colour analysts classifying the same people. Searches in English and Korean found nothing. The closest evidence:
  - Self-diagnosis vs expert sensory evaluation, 354 Korean women in their 20s and 30s: apart from "spring", fewer than 20% correctly recognised their expert-assigned season (2021, *Journal of the Korean Society of Human Body Beauty Arts*, abstract only, [kyobobook](https://scholar.kyobobook.co.kr/article/detail/4010028747999)). This measures self-versus-expert agreement, not expert-versus-expert.
  - ML datasets label faces by practitioner protocol (Deep Armocromia, about 4,900 celebrity faces, 4 seasons x 12 subtypes, ECCV Workshops 2024, doi:10.1007/978-3-031-91569-7_22, [project page](https://lorenzo-stacchio.github.io/Deep-Armocromia)). The authors themselves stress how hard the classification is. A community RandomForest model reports 93% at 4 seasons but about 61% at sub-season, with adjacent sub-seasons the hard part ([Hugging Face, unvalidated](https://huggingface.co/mr4/personal-color-ai)). Accuracy against labels whose own reliability is unknown says little about validity.

**Does wearing "your colours" improve appearance?**
- Radeloff 1990, *Perceptual and Motor Skills* 71:151-160 (secondary, full text not reachable from this session): six models, a recommended and a non-recommended polo shirt for each, judged by about 270 raters. Raters agreed with the experts' "looks better" choice in 5 of 6 sets, and colour drove "looks better" more than facial expression or garment style ([PDF link](https://Www.Gwern.net/doc/design/visualization/1990-radeloff.pdf)). Very small stimulus set.
- St Bernard 1994, Michigan State PhD thesis, *The Effects of Color Harmony on Person Perception*: the hypothesis held for female targets in both studies. For **male** targets it showed only a weak trend in Study 1, and in Study 2 **both men were rated more positively in their "wrong" colours**. The author suspects the specific colours chosen, not a true sex difference ([MSU ETD 24277](https://d.lib.msu.edu/etd/24277)).
- Perrett & Sprengelmeyer 2021, *i-Perception*: 12 White women's faces (6 fair, 6 tanned), N = 96 and 75 observers adjusting simulated clothing colour. Raters strongly preferred red and blue hues overall, cool blues for fair skin and warm orange/red for tanned skin. The paper states that stylist categories "are not defined scientifically, and advised colours are inconsistent" ([DOI](https://doi.org/10.1177/20416695211053361)).
- Perrett 2023, *Psychology of Aesthetics, Creativity, and the Arts*, doi:10.1037/aca0000626 (via [St Andrews release](https://news.st-andrews.ac.uk/archive/the-eyes-have-it-2/)). Two experiments, 100 raters each:
  - Experiment 1: skin was digitally tanned or lightened and **preferences did not move**.
  - Experiment 2: eyes were transplanted between faces and **preferences followed the eyes**.
  - Overall: dark eyes drew warmer, more saturated, darker clothing (brick red was the most frequent pick); light eyes drew cooler, less saturated, lighter clothing (light blue). "Hair and skin colour had little influence." The release itself notes there are no male or non-White stimuli yet.
- Sirisayan 2022, Chulalongkorn MSc thesis, doi:10.58837/CHULA.THE.2022.191: 15 Pantone SkinTone samples (warm, cool, neutral) paired on screen with 128 colours.
  - **Skin lightness mattered as well as undertone.** Warm undertones at all lightness levels harmonised best with autumn (warm) colours. Light cool skin went best with winter colours, medium-to-dark cool skin with summer colours, and neutral undertones with all seasons.
  - **Universal colour-harmony models agreed with the visual results only 53% of the time** ([abstract](https://digital.car.chula.ac.th/chulaetd/5902)).
  - Limitation: these were skin patches, not faces.

### Evidence strength
- That a season system classifies people reliably: **none** (no inter-rater study found).
- That season-recommended colours improve men's appearance: **weak, and contradictory for men** (Radeloff small; St Bernard reversed for men).
- That observers agree on which clothing colour suits a given face: **moderate** (two controlled experiments with large rater samples, same lab, White women only).
- That the agreed choice depends on skin undertone: **weak** (Perrett 2023 shows skin manipulation had no effect; the skin-patch thesis says it does, but without a face).

---

## Q2. Face-clothing interactions that are actually studied

### Findings

**Facial contrast (luminance and colour difference between features and skin).**
- Female faces have greater eye and lip luminance contrast than male faces. Raising contrast makes an androgynous face look female, and lowering it makes the face look male ([Russell 2009, Perception](https://doi.org/10.1068/p6331)). Men have *higher* brow contrast and *lower* eye contrast than women. Red-green and yellow-blue contrasts did not differ consistently by sex ([Jones, Russell & Ward 2015](https://doi.org/10.1177/147470491501300113)).
- Facial contrast falls with age and higher contrast looks younger. This holds across Caucasian, Chinese, Latin American and Black South African women, with French and Chinese raters ([Porcheron 2013](https://doi.org/10.1371/journal.pone.0057985); [Porcheron 2017](https://doi.org/10.3389/fpsyg.2017.01208)). Tested on women only.
- In a Cameroonian sample the sex difference in eye and brow contrast held but the lip difference vanished. The authors read facial contrast partly as a by-product of skin colour differences ([Pokorný & Kleisner 2021](https://doi.org/10.1007/s10508-021-01942-9)).

**Clothing or adjacent surfaces changing how skin looks.**
- **Contrast gain control** ([Russell, Batres, Jones & Porcheron 2019, J Vis](https://doi.org/10.1167/19.13.11)):
  - Four experiments found that more contrast between facial skin and adjacent image regions made skin look **more even and less wrinkled**.
  - The effect also held with inverted faces and with no facial features, so it is not face-specific.
  - The authors draw the clothing implication themselves: "contrast between skin and any adjacent surface should affect skin appearance ... makeup, hair coloring, clothing, and jewelry".
  - This is the strongest mechanistic link between clothing and face that I found. It was demonstrated with image regions, not with actual garments.
- **Lightness contrast from surroundings:** faces surrounded by White faces looked darker-skinned than the same faces surrounded by Black faces, especially at intermediate lightness ([Brooks, Sturman & Gwinn 2020](https://doi.org/10.3389/fpsyg.2020.604617)). This is a surround effect on perceived skin lightness, though the surround was other faces, not clothing.
- **Within the face it is assimilation, not contrast:** redder lips made the complexion look lighter, darker lips made it darker, and the effect comes from holistic face processing ([Kobayashi, Matsushita & Morikawa 2017](https://doi.org/10.1177/2041669517717500)).
- The direction for clothing (contrast or assimilation, lightness or hue) has **not** been measured. I found no controlled study, in English or Korean, of whether a worn garment shifts perceived facial skin hue. Korean work measures image ratings by garment colour, not perceived skin colour ([koreascience search results, e.g. 2012](https://koreascience.kr/article/JAKO201214338812050.pdf)).

**Skin colour and perceived health.**
- People make faces look healthier by raising skin redness (a*), yellowness (b*) and lightness (L*) ([Stephen et al. 2009](https://doi.org/10.1007/s10764-009-9380-z)). The yellowness and redness come from diet-linked carotenoids and are perceptible within 6 weeks ([Whitehead et al. 2012, PLoS ONE](https://doi.org/10.1371/journal.pone.0032988); [review](https://doi.org/10.1177/147470491201000507)).
- In African men, yellower and lighter "carotenoid" skin was rated healthier and more attractive ([Phalane et al. 2017](https://doi.org/10.1038/s41598-017-08015-9)).
- Implication for clothing: a face-zone garment should not make skin read as less yellow-red (greyer, "washed out"). In which direction a given garment does that is untested (see above).

**Red and other clothing colours on men.**
- Elliot et al. 2010 reported that women find men in red more attractive, mediated by status ([DOI](https://doi.org/10.1037/a0019689)). A pre-registered multi-site replication found **no effect**: mean difference -0.07, 95% CI [-0.31, 0.16] ([Wagge et al. 2019, Collabra](https://doi.org/10.1525/collabra.177); [FLoRA record](https://forrt.org/flora-replication-atlas/doi/10.1037/a0019689/)). The 2018 meta-analysis flagged publication bias ([metadat entry](https://search.r-project.org/CRAN/refmans/metadat/html/dat.lehmann2018.html); [BPS digest](https://bps.org.uk/research-digest/wardrobe-malfunction-three-failed-attempts-replicate-finding-red-increases)).
- Men in red were rated **more aggressive and dominant**, and their faces were more often categorised as angry, than in blue or grey ([Wiedemann et al. 2015, Biology Letters](https://doi.org/10.1098/rsbl.2015.0166)).
- Black and red bodies were rated slimmer and more attractive, green and grey least, with skin tone moderating the effect. This was women rating women's avatars, so it transfers weakly to men ([Sidhu et al. 2021](https://doi.org/10.1016/j.actpsy.2021.103338)).

### Generalisable rules for men that follow
1. **Separate the face-zone garment from the skin.** Avoid a collar-area colour close to skin in both lightness and hue (beige, camel or tan shirts on similar skin). This follows from contrast gain control. Moderate for direction; there is no data on how much separation is enough.
2. **Do not promise "red makes you attractive."** Red is a dominance and aggression signal; treat it as context-dependent (fine for social settings, questionable for an interview), not as a beauty boost.
3. **Contrast falls with age, and greying hair and beard lower it further.** Industry advice to shift towards lower-contrast outfits with age is consistent with this but untested.
4. **Do not drain colour from the face.** Healthy-looking skin reads redder, yellower and lighter. A rule about which garment hues do that has no direct evidence.

### Evidence strength
- Facial contrast as a sex and age cue: **strong** (replicated across populations, for women; partly for men).
- Adjacent-surface contrast improving skin appearance: **moderate** (one multi-experiment J Vis paper, mechanism-level).
- Garment colour changing perceived skin hue: **none** (predicted, not measured).
- Skin redness and yellowness as health cues: **strong** for the perception; **none** for how clothing modulates it.
- Red increases men's attractiveness: **weak to null**. Red increases perceived dominance and aggression: **moderate** (one controlled study, consistent with sports literature cited there).

---

## Q3. Which personal attributes matter and can be measured

### Findings
- **Skin lightness (L\*)** and **ITA°** = arctan((L* - 50) / b*) x 180/π. Six bands are widely used: >55 very light, 41-55 light, 28-41 intermediate, 10-28 tan, -30 to 10 brown, < -30 dark. The bands are attributed to Chardon 1991; I saw them only via secondary sources ([arXiv 2504.04494](https://arxiv.org/html/2504.04494v2)).
- **Skin hue** (b*, hue angle h_ab = atan2(b*, a*)): across Caucasian, Chinese, Kurdish and Thai samples the main ethnic differences lie in **yellowness (b\*)**. **Redness (a\*) is invariant across ethnicities and varies by body site** (forehead reddest). Lightness is idiosyncratic and sun-driven ([Xiao et al. 2017](https://doi.org/10.1111/srt.12295)). "Undertone" (warm/cool/neutral) is not a standard colorimetric quantity; the nearest measurable stand-in is skin hue angle or the b*/a* balance measured on the cheek.
- **Fitzpatrick** classifies sun reactivity (burn/tan), not colour, and correlates poorly with ITA ([Osto et al. 2022](https://doi.org/10.1111/php.13562)). It is wrong for clothing advice.
- **Monk Skin Tone scale**: 10 perceptual shades. Trained annotators can match expert labels even under difficult lighting, but perception varies with the annotator's region and lived experience ([Schumann et al. 2023, arXiv 2305.09073](https://arxiv.org/html/2305.09073v3); [Google Research blog](https://research.google/blog/consensus-and-subjectivity-of-skin-tone-annotation-for-ml-fairness/)). Good for a picker UI; not a colorimetric value.
- **Eye darkness**: the only attribute with direct evidence for driving clothing-colour suitability (Perrett 2023).
- **Hair lightness and personal value contrast** (hair L* minus skin L*, and brows): central to industry contrast advice ([Real Men Real Style](https://www.realmenrealstyle.com/men-color-contrast/); [The Rake](https://therake.com/default/stories/skintone); [Effortless Gent](https://effortlessgent.com/contrast-clothing-combinations/)). The underlying facial-contrast construct is well measured (Q2), but its link to clothing is not tested.

### Which fits clothing advice
- For lightness use **L\*** (or ITA as a convenience band).
- For "warmth" use **skin hue angle / b\***, with low weight (Q1: skin barely moved preferences in faces).
- Record **eye darkness** as a first-class attribute.
- Use **hair L\*** for a contrast level.
- Skip Fitzpatrick.
- Monk is fine as the user-facing picker, mapped to an approximate L*.

### Evidence strength
- Measurability of L*, b*, ITA: **strong** (instrumental colorimetry). Relevance to clothing choice: **weak** for skin, **moderate** for eyes.
- Fitzpatrick as a colour scale: **none** (it is not one).

---

## Q4. Measuring from a phone photo, and questionnaire fallbacks

### Findings
- Phone images versus a colorimeter: the coefficient of variation of L*, a*, b* was 14.9x, 8.1x and 4.4x the colorimeter's, even with a face-alignment guide in the app. The smallest detectable change was ΔE about 1.9 under controlled capture ([Hashimoto & Kaneda 2024](https://doi.org/10.1111/srt.13824)).
- Camera angle changes L*, a* and b*; distance changes L*. Flash did not reliably help. RAW (DNG) was less variable than JPEG ([Cronin et al. 2023](https://doi.org/10.1002/jbio.202200381)).
- About 43,000 images of 965 Korean subjects: raw smartphone error versus a DSLR was ΔE about 7-10 (v1 and v2 of the preprint report different numbers). Linear colour-correction-matrix normalisation brought it to about ΔE 2.3, yet anatomical variance outweighed device variance ([Kang, arXiv 2512.21988, preprint](https://arxiv.org/html/2512.21988v1)).
- Even dedicated devices disagree on ITA for the same forehead, and there is no ground truth method ([Sooriyaarachchi et al. 2026](https://doi.org/10.3390/bioengineering13080919)).
- A selfie-plus-ColorChecker foundation-matching pipeline exists ([arXiv 2407.05553](https://arxiv.org/html/2407.05553v1)). A face-plus-wrist-vein classifier reports "up to 80%" tone accuracy against its own labels ([arXiv 2505.14931](https://arxiv.org/abs/2505.14931)). Neither is validated against colorimetry for this use.
- **Self-report** ([Cust et al. 2015](https://doi.org/10.1158/1055-9965.EPI-14-1203), 994 young adults): eye colour κ = 0.78 (strong), hair colour κ = 0.46 (moderate), skin colour versus spectrophotometer κ = 0.12 (poor), and men under-reported their skin colour. A 2025 systematic review finds self-versus-expert agreement on pigmentation traits "highly heterogeneous ... predominantly weaker" ([Kopplin & Kaiser 2025](https://doi.org/10.1016/j.canep.2025.102954)).
- **Vein test**: no validation study exists. Veins look blue because of light transport in skin (red penetrates deeper than blue) plus perception, not because of skin "undertone" ([Kienle et al. 1996, Applied Optics](https://doi.org/10.1364/AO.35.001151)). Beauty-industry writers debunk it too ([Well+Good](https://www.wellandgood.com/skin-undertones-for-foundation); [Sterling Style Academy](https://online.sterlingstyleacademy.com/blog/are-blue-veins-warm-or-cool-lets-debunk-the-vein-test)).
- **Jewellery (gold vs silver) test**: no study found. **Sun reaction**: this is Fitzpatrick, and it does not map to colour (Osto 2022).

### Mitigations that the evidence supports
- A reference target in frame (grey card or printed patch) plus a colour-correction matrix. This is the single biggest gain (about 70% error reduction in Kang's data).
- Daylight from in front, fixed distance and frontal angle (Cronin), several photos with the median taken, and sampling a cheek region rather than the whole face (forehead is reddest; Xiao).
- Even then, treat the photo-derived skin value as a band (Monk or ITA class), not a precise L*a*b*.
- For eye colour, **ask** rather than measure: self-report is reliable, and an iris crop from a selfie adds noise for no gain.

### Evidence strength
- Phone-photo skin colorimetry, uncalibrated: **poor reliability (strong evidence that it is poor)**. With a chart under controlled capture: **moderate**.
- Self-reported eye colour: **strong**. Hair: **moderate**. Skin: **poor**.
- Vein, jewellery and sun-reaction tests as undertone measures: **none**.

---

## Q5. Turning a personal palette into scoring rules

Key distinction: the existing engine scores garment-to-garment harmony. A personal term scores **garment-to-person**, and should act on the **face-zone garment** only: the top, or the layer or outerwear whose collar sits at the neck. Everything below is meant as small terms in `packages/engine/src/config.ts`, default-off or low-weight until tested.

### Supported enough to build (as soft priors)

**R1. Skin separation (moderate direction, threshold is a guess).**
- Rule: penalise a face-zone garment whose colour is too close to the skin.
- Formula: `sep = ΔE00(garment_lab, skin_lab)`, then `penalty = w_sep * max(0, (T - sep) / T)` with T around 12-15.
- Basis: Russell 2019 contrast gain control. The value of T is mine, not from a study; tune it.
- Needs only a coarse skin estimate (a Monk band mapped to Lab is enough).

**R2. Eye-depth prior (moderate in White women, untested in men).**
- Inputs: `eye_depth` in {light, medium, dark} (self-report).
- For the face-zone garment's Lab, compute a target direction:
  - dark eyes: warmer hue (h_ab roughly 20-70°, the reds, rusts and browns), higher C*, lower L*;
  - light eyes: cooler hue (h_ab roughly 200-280°), lower C*, higher L*;
  - medium eyes: no pull.
- Score: `w_eye * (0.5 * warmth_match + 0.25 * chroma_match + 0.25 * lightness_match)`, each term 0..1.
- Basis: Perrett 2023. The hue bands are my translation of "brick red" and "light blue", not values from the paper.
- Expected effect: most Israeli men have dark eyes, so this nudges towards warm, deeper face-zone colours. Keep the weight small.

**R3. Population prior for red and blue (moderate).**
- Raters favoured reds and blues on every face (Perrett 2021, 2023). A tiny bonus for blue-family face-zone garments is defensible.
- Red should carry a **context flag** (dominance and aggression signal, Wiedemann 2015), not a beauty bonus. For example, no red bonus on `interview` context days.

### Industry rule, build only as an experiment

**R4. Contrast matching (weak, industry only).**
- `person_contrast = |L*_hair - L*_skin|`, bucketed low, medium or high (hair from self-report mapped to an approximate L*; beard and grey hair push it lower).
- `outfit_contrast = max |ΔL*|` between the face-zone garment and its vertical neighbour (bottom, or the top under the layer).
- Score: `w_contrast * (1 - |norm(outfit_contrast) - norm(person_contrast)|)`.
- No study tests this. It extrapolates from the facial-contrast literature and is the core of the menswear "contrast" advice (Real Men Real Style, The Rake).
- Note the tension: R1 rewards separation from the skin, while R4 for a low-contrast man discourages stark garment-to-garment contrast. They act on different pairs (garment-skin vs garment-garment), so both can hold.

### Do NOT build
- **Season classification** (4/12/16, or Korean 16-type) from a selfie or a quiz. It has no reliability evidence, and the controlled data say the categories do not track what observers actually prefer.
- **Hue blacklists per person** ("winters must avoid orange"). No evidence supports them. Perrett 2023 shows skin-based exclusions are the wrong axis, and simultaneous contrast theory and stylist lore do not even agree on the direction of the skin shift.
- **Reusing Ou & Luo for skin-garment harmony.** Universal harmony models agreed with skin-colour harmony judgements only 53% of the time (Sirisayan 2022).
- **Vein, jewellery or Fitzpatrick sun questions** as undertone inputs.
- **Any copy claiming scientifically "your colours."** The honest framing is "colours that tend to suit dark-eyed faces, adjusted to your own ratings".

### The part that actually personalises
Since the science gives only weak priors, the real personal palette must be **learned from the user's own judgements** (swipes or ratings), with R1-R4 as priors whose weight decays as data accumulates. The engine already has `taste.ts` and `feedback.ts`. A per-user colour-preference model over face-zone (L*, C*, h_ab) bins, updated from feedback, is the evidence-consistent design. The research says the population agrees, but leaves most of the individual variance unexplained.

### Open questions
- Do the Perrett eye effects hold for **men**, and for **Mediterranean or Middle-Eastern** faces? This is untested. A cheap within-subject test: show Roy, or a few raters, the same outfit rendered with only the face-zone colour changed per R2, and check whether the predicted version wins above chance.
- What separation threshold T makes R1 matter in practice?
- Does seasonal **tanning** (strong in Israel) matter? Perrett 2023 suggests preferences are stable under skin darkening, which argues for a skin-light, eye-heavy profile that does not need re-measuring each summer.
- Profile storage needs a schema change (a new table or columns). Under CLAUDE.md that needs Roy's go before building.

---

## Q6. Israeli complexions (Ashkenazi, Sephardi, Mizrahi, Mediterranean)

### Findings
- I found **no** colorimetric skin survey and **no** personal-colour or clothing-colour study on Israeli, Levantine or broader Middle-Eastern populations.
- The nearest calibrated data is a **Kurdish** sample in the Leeds-Liverpool skin colour database. Across groups, distributions **overlap heavily**, differ mainly in **yellowness** and lightness, and redness is constant across ethnicities ([Xiao et al. 2017](https://doi.org/10.1111/srt.12295)). The database's other versions use different group labels (Caucasian, Chinese, South Asian, African) ([LLSC thesis](https://etheses.whiterose.ac.uk/id/eprint/19342/)).
- Israeli literature touching pigmentation is medical or sociological: a melanoma case-control study in kibbutzim used light skin, eyes and hair as risk factors ([PubMed 10731323](https://pubmed.ncbi.nlm.nih.gov/10731323/)), and oral pigmentation differed by origin group in children ([TAU record](https://cris.tau.ac.il/en/publications/physiologic-pigmentation-of-the-oral-mucosa-in-israeli-children/)). Neither gives usable skin colour distributions.
- Practical consequences (inference, not finding):
  - Israeli men span a wide lightness range within one country, so the engine cannot assume one default profile.
  - Dark eyes are likely the majority, which makes the R2 prior mostly "warm, deeper, more saturated near the face".
  - Strong seasonal tanning argues against any skin-L*-dependent rule with a high weight.

### Evidence strength
**None** specific to Israel. **Weak** indirect (Kurdish sample, general cross-ethnic findings).

---

## Implications for the engine (short form)

**Build**
1. A light profile:
   - `eye_depth` (self-report, 3 levels);
   - `hair_lightness` (self-report, 4-5 levels, plus a grey/beard flag);
   - `skin_band` (Monk picker, optionally refined by a calibrated photo with a grey card, stored as a band and approximate Lab).
2. A face-zone resolver (which garment touches the neck).
3. Three soft terms: skin separation (R1), eye-depth prior (R2), red/blue population prior with a context flag on red (R3). All weights live in `config.ts`.
4. Contrast matching (R4) behind a flag, as an experiment.
5. A learned per-user face-zone colour preference that takes over from the priors as feedback grows.

**Do not build**
- Season or 16-type diagnosis.
- Hue blacklists.
- A vein, jewellery or sun quiz.
- An uncalibrated selfie colorimeter presented as precise.
- Reusing Ou & Luo for skin-garment fit.
- "Science-backed palette" copy.

**Effect on the existing harmony model:** none for outfit-level scoring. The one change is a guard: never feed skin Lab into the Ou & Luo pair function.

**Open:**
- male validity of the eye effect;
- the R1 threshold;
- whether R4 helps at all;
- the schema change for the profile (needs Roy's go).
