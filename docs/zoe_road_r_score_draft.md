# Zoe Road: R Score onboarding questions (DRAFT 1)

**Status: AI draft for Rahul to evaluate. Not approved. Not a validated psychometric instrument.**

Source of the R Score definition: `docs/PRD_zoe_road.md`, Section 6. R Score = (M + A + C) / 3, shown 0–100.

## 1. What I found (published, free to view)

"MAC" here is Gardner & Moore's Mindfulness-Acceptance-Commitment approach ([Gardner & Moore, 2004](https://thehubedu-production.s3.amazonaws.com/uploads/4835/311af33f-7f26-410b-9364-96e838a22435/3.pdf)). I found no scored questionnaire made for MAC itself. Their "Performance Values Form" is a worksheet with a 0–10 consistency rating per value area ([MAC-6 form](https://dreddieoconnor.com/wp-content/uploads/2020/07/MAC-6-Performance-Values.pdf)). So I used sister scales.

| Instrument | Measures | Items / scale | Licence, as stated by the source |
|---|---|---|---|
| [MAAS](https://case.edu/medicine/wellness-pathway/sites/default/files/2018-05/MAAS%20trait%20research-ready%20%2B%20intro.pdf) (Brown & Ryan, 2003) | Mindfulness (attention to the present) | 15 / 6-pt frequency, almost always → almost never | Author letter: public domain for research or clinical use. The [SDT site](https://selfdeterminationtheory.org/questionnaires/) says its scales are copyrighted and need written permission for commercial use. Commercial: unclear. |
| [AAQ-II](https://contextualscience.org/acceptance_action_questionnaire_aaq_aaqii) (Bond et al., 2011) | Acceptance (psychological flexibility) | 7 / 7-pt, never true → always true | Free for research and with clients. Authors ask for permission for any "money making enterprise". |
| [AMQ](https://pmc.ncbi.nlm.nih.gov/articles/PMC6189008/) (Zhang et al., 2016) | Sport mindfulness: attention, awareness, acceptance | 16 / 5-pt, never true → always true | Article is CC BY-NC-ND 4.0 (non-commercial, no changes). No separate scale terms found. |
| [MIS](https://researchonline.jcu.edu.au/61592/) (Thienot et al., 2014) | Sport mindfulness: awareness, non-judgment, refocusing | 15 / 6-pt, not at all → very much | © Elsevier. No use terms stated: unclear. |
| [PFSS](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2020.00110/full) (Johles et al., 2020) | Acceptance in sport (AAQ-II adapted) | 7 / 7-pt, never true → always true | Not checked: unclear. |
| [CompACT](https://contextualscience.org/comprehensive_assessment_acceptance_commitment_therapy_processes_compact) (Francis et al., 2016) | Openness, behavioural awareness, valued action | 23 / 7-pt, 0–6 | "Free to use for clinical and research purposes." Commercial: unclear. |
| [VLQ](https://societyofclinicalpsychology.org/wp-content/uploads/2025/09/Valued-Living-Questionnaire.pdf) (Wilson et al., 2010) | Values (importance, and consistency of action) | 10 domains x 2 ratings / 1–10 | "Reproduce and use at will for treatment and research." No distribution without written consent. Commercial: unclear. |

None of these clearly allows commercial use. That is why the questions below are original.

## 2. The questions

Scale for all four, scored 1–5: **Never / Rarely / Sometimes / Often / Almost always**.

| Key | Question | Feeds | Reverse |
|---|---|---|---|
| `refocus_mid_run` | When your mind drifts during a hard run or race, how often do you notice it and bring your focus back? | Mindfulness | No |
| `hard_feelings_stay` | When a run feels hard, or you feel nervous before a race, how often can you let those feelings be there and keep going? | Acceptance | No |
| `do_the_work` | How often do you do the training your goals need, even on days you don't feel like it? | Commitment | No |
| `after_bad_race` | After a bad run or race, how often do you look at what happened calmly instead of being hard on yourself? | Mindfulness + Acceptance | No |

Modeled on (constructs only, no item text copied):
- `refocus_mid_run`: the MIS "refocusing" idea and the MAAS / AMQ idea of noticing a wandering mind.
- `hard_feelings_stay`: willingness to feel discomfort and still act, from AAQ-II / PFSS and AMQ acceptance. Worded positively, with no distress words.
- `do_the_work`: "valued action" in CompACT and the VLQ "consistency" rating (acting in line with what matters).
- `after_bad_race`: the MIS "non-judgmental" idea, worded positively, plus AMQ self-acceptance.

No item is reverse-scored. The AMQ authors found athletes were confused by reverse-worded items. Commitment has one question. That is the only thin spot.

## 3. Formula

1. Missing or invalid answer → 3 (Sometimes).
2. For each part, take the questions that feed it. Mindfulness: `refocus_mid_run`, `after_bad_race`. Acceptance: `hard_feelings_stay`, `after_bad_race`. Commitment: `do_the_work`.
3. Add their values. Let n = number of questions (2, 2, 1).
4. Part score = the table below. It equals 10 + 50 x (sum − n) / (4n), rounded half up.
5. R Score = round((M + A + C) / 3). Half up. Ties cannot happen, because the sum is a whole number divided by 3.

**Band: each part 10–60. R Score 10–60.** The floor of 10 keeps a ring from looking empty and discouraging a new runner. The ceiling of 60 leaves 40 points to earn, so nobody starts "finished". Today's default is 20, which is close to answering mostly "Rarely". All "Sometimes" gives 35.

| Sum (n = 2) | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|
| Part score | 10 | 16 | 23 | 29 | 35 | 41 | 48 | 54 | 60 |

| Value (n = 1) | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Part score | 10 | 23 | 35 | 48 | 60 |

Worked examples (order: `refocus_mid_run`, `hard_feelings_stay`, `do_the_work`, `after_bad_race`):

| | Answers | M | A | C | R Score |
|---|---|---|---|---|---|
| Low | 2, 2, 2, 1 | 3 → 16 | 3 → 16 | 2 → 23 | round(55 / 3) = **18** |
| Middle | 3, 3, 3, 2 | 5 → 29 | 5 → 29 | 3 → 35 | round(93 / 3) = **31** |
| High | 5, 4, 5, 4 | 9 → 54 | 8 → 48 | 5 → 60 | round(162 / 3) = **54** |

## 4. Implementation spec

```json
{
  "version": "draft-1",
  "questions": [
    {
      "key": "refocus_mid_run",
      "text": "When your mind drifts during a hard run or race, how often do you notice it and bring your focus back?",
      "options": [
        { "value": 1, "label": "Never" },
        { "value": 2, "label": "Rarely" },
        { "value": 3, "label": "Sometimes" },
        { "value": 4, "label": "Often" },
        { "value": 5, "label": "Almost always" }
      ],
      "feeds": ["mindfulness"],
      "reverse": false
    },
    {
      "key": "hard_feelings_stay",
      "text": "When a run feels hard, or you feel nervous before a race, how often can you let those feelings be there and keep going?",
      "options": [
        { "value": 1, "label": "Never" },
        { "value": 2, "label": "Rarely" },
        { "value": 3, "label": "Sometimes" },
        { "value": 4, "label": "Often" },
        { "value": 5, "label": "Almost always" }
      ],
      "feeds": ["acceptance"],
      "reverse": false
    },
    {
      "key": "do_the_work",
      "text": "How often do you do the training your goals need, even on days you don't feel like it?",
      "options": [
        { "value": 1, "label": "Never" },
        { "value": 2, "label": "Rarely" },
        { "value": 3, "label": "Sometimes" },
        { "value": 4, "label": "Often" },
        { "value": 5, "label": "Almost always" }
      ],
      "feeds": ["commitment"],
      "reverse": false
    },
    {
      "key": "after_bad_race",
      "text": "After a bad run or race, how often do you look at what happened calmly instead of being hard on yourself?",
      "options": [
        { "value": 1, "label": "Never" },
        { "value": 2, "label": "Rarely" },
        { "value": 3, "label": "Sometimes" },
        { "value": 4, "label": "Often" },
        { "value": 5, "label": "Almost always" }
      ],
      "feeds": ["mindfulness", "acceptance"],
      "reverse": false
    }
  ],
  "scoring": {
    "value_min": 1,
    "value_max": 5,
    "missing_value": 3,
    "invalid_value_rule": "A value that is not an integer from 1 to 5, or a missing key, is replaced by missing_value. Unknown keys are ignored.",
    "reverse_rule": "If reverse is true, use (value_min + value_max - value). No question is reversed in draft-1.",
    "band": { "min": 10, "max": 60 },
    "part_rule": "For each part, collect every question whose feeds includes that part. n = how many. sum = sum of their (reverse-adjusted) values. Look up part_lookup[n][sum]. Equals round_half_up(band.min + (band.max - band.min) * (sum - n) / (4 * n)).",
    "part_lookup": {
      "1": { "1": 10, "2": 23, "3": 35, "4": 48, "5": 60 },
      "2": { "2": 10, "3": 16, "4": 23, "5": 29, "6": 35, "7": 41, "8": 48, "9": 54, "10": 60 }
    },
    "r_score_rule": "r_score = Math.round((mindfulness + acceptance + commitment) / 3). The sum is a whole number, so the result is never exactly .5.",
    "output": ["mindfulness", "acceptance", "commitment", "r_score"],
    "expected_examples": [
      { "answers": { "refocus_mid_run": 2, "hard_feelings_stay": 2, "do_the_work": 2, "after_bad_race": 1 }, "result": { "mindfulness": 16, "acceptance": 16, "commitment": 23, "r_score": 18 } },
      { "answers": { "refocus_mid_run": 3, "hard_feelings_stay": 3, "do_the_work": 3, "after_bad_race": 2 }, "result": { "mindfulness": 29, "acceptance": 29, "commitment": 35, "r_score": 31 } },
      { "answers": { "refocus_mid_run": 5, "hard_feelings_stay": 4, "do_the_work": 5, "after_bad_race": 4 }, "result": { "mindfulness": 54, "acceptance": 48, "commitment": 60, "r_score": 54 } },
      { "answers": {}, "result": { "mindfulness": 35, "acceptance": 35, "commitment": 35, "r_score": 35 } }
    ]
  }
}
```

## 5. For Rahul to decide

- **Wording.** Approve or edit the four question texts and the five labels. Zoe may want her own voice.
- **Band.** Is 10–60 right? Today's start is 20. This draft starts the typical runner at about 35.
- **Commitment has one question.** Add a second, or accept the thin spot?
- **Commercial use.** Only needed if you want to use or adapt published item text later. These questions are original, but ask a lawyer if you want certainty.
- **Minors.** Confirm these are fine for under-18 users, and whether a parent-consent step changes anything.

*This is not a validated psychometric instrument. It sets a friendly starting number, not a measurement of any athlete.*
