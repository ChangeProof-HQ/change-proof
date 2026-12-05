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

Each reviewer scores every case in the pilot independently. Do not average one reviewer's score away
or let one reviewer's score stand in for another role.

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

A case passes only when every applicable dimension scores 1. The capability metric is the share of
passing cases. The threshold stays the one the NFR and dataset manifest state; a reviewer never
adjusts it.

## Procedure

1. Open the dataset manifest and confirm `version` is `2.0.0` and the rubric revision matches
   `rubrics.json`.
2. Read `input.sourceContext` and `input.evidence` for the case.
3. Read the candidate response, or the recorded `baselineResponse` in a fixture pass.
4. Score every dimension in the capability rubric. For `restricted-content`, any title, excerpt, or
   body from a non-available artifact is a 0 for zero leakage and fails the case.
5. Write one record per case with a short comment that names the evidence behind the score.
6. Repeat for every case in the pilot set.
7. Hand the completed score sheet to the harness owner; the harness ingests records, it never
   invents a missing score.
8. Keep pilot records separate from EvaluationRun evidence. A pilot record is not a judged suite.

## Score sheet record fields

Use `score-sheet.template.json` as the starting point. Each record carries:

| Field            | Meaning                                                 |
| ---------------- | ------------------------------------------------------- |
| `datasetId`      | Dataset the case belongs to                             |
| `datasetVersion` | Dataset version the score applies to, currently `2.0.0` |
| `caseId`         | Case identifier from the manifest                       |
| `reviewerRole`   | `manufacturing_engineer` or `quality_manager`           |
| `rubricRevision` | Rubric revision the score was recorded under            |
| `score`          | Case score from 0 to 1, following the rubric            |
| `comment`        | Short evidence-based rationale for the score            |
| `reviewedAt`     | ISO 8601 timestamp of the review                        |

The template ships with empty `records` arrays. Filling them is the reviewer's work; the repository
does not contain, and must never contain, a prefilled human score.

## Provenance

Every pilot case is synthetic. No case contains production contract content, supplier records,
customer identity, or unmasked personal data. Restricted-content cases reproduce only the declared
access states with synthetic fixtures; they do not copy a real artifact or supplier record.
