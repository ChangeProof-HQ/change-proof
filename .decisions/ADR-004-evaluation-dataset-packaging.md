# ADR-004: Package canonical evaluation datasets for the Forge evaluation runner

- Status: Accepted
- Date: 2026-12-05

## Context

`evals/AGENTS.md` makes `evals/datasets/` the canonical home of the golden sets, and it draws a hard
boundary between the evaluation harness and the product runtime. The Forge Analytics and Evaluation
Service must run the same cases against the pinned Forge LLM at `claude-sonnet-4-6`, but a Forge
function bundle cannot read an arbitrary Node source tree and `src/` must never import the harness.

Keeping only the Node harness would leave NFR-025, NFR-026, and NFR-027 unevaluable against the
shipped model. Copying cases into the service by hand would let the two copies drift, which is worse
than the gap because a stale copy would silently grade the wrong suite.

## Decision

The canonical cases stay under `evals/datasets/`, exactly where `evals/AGENTS.md` places them. A
generator, `evals/datasets/generate-analytics-datasets.mjs`, reads every dataset manifest, seed, and
case fixture and emits a derived module at
`src/services/analytics/evaluation/datasets.generated.ts`.

- The generated module carries the manifest metadata the service needs (dataset id, version,
  capability, NFR id, metric name, threshold, optional refusal threshold, reviewer roles, rubric
  revision), the pinned seed and case order, and each case's id, description, input, and expected
  result. It contains no runner or scoring logic.
- The generated module is committed. A parity test in the analytics service rebuilds the expected
  data from `evals/datasets/` and fails when the committed module differs.
- Nothing under `src/` imports `evals/harness/`, and the parity test also fails if a source import of
  the harness appears. The dependency direction is one way: the generator reads the canonical
  datasets, and the service consumes generated data.
- The admin-only `runEvaluation` operation records candidate responses and structured validation
  results only. It writes no `EvaluationRun` and makes no NFR claim. NFR status enters only through
  `ingestEvaluationScores`, which validates named human score sheets keyed by dataset version, case
  id, reviewer role, and rubric revision.

## Consequences

- Bumping a dataset version or case requires re-running the generator and committing the generated
  module in the same change; otherwise the parity test fails.
- The service can evaluate the pinned model in Forge without a filesystem dependency on `evals/`.
- Dataset edits remain an `evals` task. A service change that needs a case, threshold, or rubric
  change is a separate `evals` issue, never an edit made from product code.
- The generated module is derived output: reviewers correct the canonical dataset and regenerate,
  never hand-edit the generated file.
