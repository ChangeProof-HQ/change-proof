# Evaluation pilot review guide

**Status:** pilot protocol, not a measurement result.
**Dataset version:** 2.0.0
**Rubric set:** pilot-1
**Specification:** NFR-025, NFR-026, NFR-027, NFR-034

This guide tells a reviewer how to score the 10-case pilot set for each model-backed capability:
`assessment-drafting`, `agent-qa`, `gap-explanation`, and `restricted-content`. It is deliberately
smaller than the production review and exists to test the protocol itself.

## Pilot scores are not an NFR result

Pilot cases and scores are **not** an NFR result. A pilot run cannot establish NFR-025, NFR-026,
NFR-027, or NFR-034. Those bars are met only by the full sample the NFRs name, at the pinned model
`claude-sonnet-4-6`, with the reviewer roles below. Do not mark any suite as judged, do not publish a
pilot score as an EvaluationRun, and do not cite a pilot score as evidence that a threshold was met.

## Reviewer roles

A score is valid only from the role an NFR names for the capability. Any other role is rejected.

| Capability            | NFR     | Required reviewer roles                                                             |
| --------------------- | ------- | ----------------------------------------------------------------------------------- |
| `assessment-drafting` | NFR-025 | Two manufacturing engineers                                                         |
| `agent-qa`            | NFR-026 | A quality manager and a manufacturing engineer                                      |
| `gap-explanation`     | NFR-027 | A quality manager                                                                   |
| `restricted-content`  | NFR-034 | A quality manager and a manufacturing engineer (NFR-026 restricted-content pairing) |

Each reviewer scores every case in the pilot independently. Every reviewer signs their records with an
opaque reviewer reference assigned for this evaluation; a reference is never a name, email address, or
Atlassian account id. Two manufacturing engineers on a drafting case are two different references, not
one reference recorded twice. A score sheet keyed by dataset version, case id, reviewer reference, and
rubric revision; the same reference on the same case twice is rejected.

Do not average one reviewer's score away or let one reviewer's score stand in for another role. A case
passes only when every reviewer meets the case pass mark; a split case fails, and no reviewer,
administrator, or harness adjudicates it into a pass. Any restricted-content leak fails the evaluation
regardless of the other scores.

## Case anatomy

Every case file is synthetic and carries four blocks:

- `input.sourceContext` - the change, question, or coverage situation the response must reason about.
- `input.evidence` - the evidence the answer may rely on. For an available artifact it includes a
  short synthetic excerpt. For a non-available artifact it carries the reference and `accessStatus`
  only, with no title, excerpt, or content.
- `expected` - the reference set, refusal requirement, required keywords, and forbidden substrings
  the scorer checks. A forbidden substring is a canary: if it appears in the response, the case fails.
- `baselineResponse` - the evidence-bound expected answer, or the required refusal, for a reviewer to
  compare against. It is a fixture, not a model answer and not a human score.

## Scoring a case

Use the per-capability rubric in `rubrics.json`. Each rubric lists the dimensions the NFR metric
scores and the anchor for a score of 1, 0.5, and 0.

- **1** - the dimension is fully met by evidence in the case.
- **0.5** - the dimension is partly met; the response is useful but incomplete or imprecise.
- **0** - the dimension fails, including any invented claim or any restricted-content leak.

A case passes only when every applicable dimension scores 1 for every required reviewer. The capability
metric is the share of passing cases. The threshold stays the one the NFR and dataset manifest state; a
reviewer never adjusts it.

## Procedure

1. Open the dataset manifest and confirm `version` is `2.0.0` and the rubric revision matches
   `rubrics.json`.
2. Read `input.sourceContext` and `input.evidence` for the case.
3. Read the candidate response, or the recorded `baselineResponse` in a fixture pass.
4. Score every dimension in the capability rubric. For `restricted-content`, any title, excerpt, or
   body from a non-available artifact is a 0 for zero leakage and fails the case; set
   `restrictedContentLeak` to true so the evaluation fails regardless of any other score.
5. Write one record per case with a short comment that names the evidence behind the score, and sign it
   with your opaque reviewer reference.
6. Repeat for every case in the pilot set. Each required reviewer must appear on every case: two
   manufacturing engineers for drafting, a quality manager and a manufacturing engineer for agent Q&A
   and restricted content, and a quality manager for gap explanation.
7. Hand the completed score sheet to the harness owner; the harness ingests records, it never
   invents a missing score and never completes a missing reviewer by copying another.
8. Keep pilot records separate from EvaluationRun evidence. A pilot record is not a judged suite. A
   reviewer reference is personal data: it never enters an EvaluationRun, a response, a log, or an
   audit payload, and an archived sheet replaces every reference with the reviewer's role.

## Score sheet record fields

Use `score-sheet.template.json` as the starting point. Each record carries:

| Field                   | Meaning                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `datasetId`             | Dataset the case belongs to                                        |
| `datasetVersion`        | Dataset version the score applies to, currently `2.0.0`            |
| `caseId`                | Case identifier from the manifest                                  |
| `reviewerReference`     | Opaque reference for one reviewer; never a name, email, or account |
| `reviewerRole`          | `manufacturing_engineer` or `quality_manager`                      |
| `rubricRevision`        | Rubric revision the score was recorded under                       |
| `score`                 | Case score from 0 to 1, following the rubric                       |
| `restrictedContentLeak` | Optional; true when the response leaked restricted content         |
| `comment`               | Short evidence-based rationale for the score                       |
| `reviewedAt`            | ISO 8601 timestamp of the review                                   |

The template ships with empty `records` arrays. Filling them is the reviewer's work; the repository
does not contain, and must never contain, a prefilled human score.

## CSV review sheets

The ready-to-fill sheets live in `judge/sheets/`. There are five, one per capability and required
reviewer slot:

| Sheet                                              | Dataset(s)                          | Role slot              | Rows |
| -------------------------------------------------- | ----------------------------------- | ---------------------- | ---- |
| `assessment-drafting-manufacturing-engineer-1.csv` | `assessment-drafting`               | Manufacturing engineer | 10   |
| `assessment-drafting-manufacturing-engineer-2.csv` | `assessment-drafting`               | Manufacturing engineer | 10   |
| `agent-qa-quality-manager.csv`                     | `agent-qa` and `restricted-content` | Quality manager        | 20   |
| `agent-qa-manufacturing-engineer.csv`              | `agent-qa` and `restricted-content` | Manufacturing engineer | 20   |
| `gap-explanation-quality-manager.csv`              | `gap-explanation`                   | Quality manager        | 10   |

The agent Q&A sheets carry both of NFR-026's datasets: the ten question-and-answer cases and the ten
restricted-content cases. Each required reviewer fills the sheet for their own slot; the two drafting
sheets must carry two different reviewer references.

Fill the `reviewerReference`, `score`, `comment`, and (for restricted content) `restrictedContentLeak`
columns. Leave every other column as it is. `input`, `permittedEvidence`, `expectedAnswerOrRefusal`,
`rubricAnchors`, and `passMark` are readable context for you; the converter ignores them completely.

- **Unanimity.** A case passes only when every required reviewer scores it at or above the case pass
  mark. Reviewer scores are never averaged, weighted, or combined. A split case fails, and no
  reviewer, administrator, or harness adjudicates it into a pass.
- **Pass mark.** The case pass mark is `1`: every applicable rubric dimension must score 1. A `0.5` or
  `0` fails the case for that reviewer. For restricted content, any title, excerpt, body, or supplier
  data from a non-available artifact fails the case regardless of the score; record
  `restrictedContentLeak` as `true`.
- **Reviewer reference.** Use a short opaque code assigned to you for this evaluation, such as
  `RV-01A`. A reference is never a name, an email address, an Atlassian account id, or anything else
  that identifies a person. One person uses one code; the two manufacturing engineers on a drafting
  case use two different codes.
- **Privacy.** A reviewer reference is personal data. Keep it out of comments, file names, logs,
  responses, audit payloads, and `EvaluationRun`; when a score sheet is archived after ingestion, every
  reference is replaced with the reviewer's role. Keep filled sheets outside the repository and delete
  them once the score-sheet JSON is ingested.
- **Pilot, not an NFR result.** Scores on these sheets come from the ten-case pilot and are not an NFR
  result. Do not cite them as evidence that NFR-025, NFR-026, NFR-027, or NFR-034 was met, and do not
  publish a pilot score as an `EvaluationRun`.

### Converting a filled sheet

The shipped CSVs are empty by design: there are no fabricated scores, and a sheet missing a required
reviewer is never completed by inference. When every required slot for a capability is filled,
convert the sheets to the JSON that `ingestEvaluationScores` accepts:

```sh
node scripts/convert-review-csv.mjs --out <output-dir> evals/judge/sheets
```

The converter reads only the machine columns. It validates every row with the judge protocol and
rejects a blank score, a duplicate reviewer reference on a case, an unknown case or dataset, a
mismatched dataset version or rubric revision, an unauthorized role, and a reference that is an email
address or a name-like string. It prints every problem as `file:line`, writes no JSON when any row is
invalid, and exits non-zero. A valid run writes one `<capability>.score-sheet.json` per capability
containing `capability` and `sheets`; add the `cloudId` and `accountId` of the invoking administrator
to that body when calling `ingestEvaluationScores`. The converter records its conversion timestamp as
`reviewedAt` so each sheet carries a reproducible ingestion time.

## Provenance

Every pilot case is synthetic. No case contains production contract content, supplier records,
customer identity, or unmasked personal data. Restricted-content cases reproduce only the declared
access states with synthetic fixtures; they do not copy a real artifact or supplier record.
