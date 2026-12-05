# evals

This file is authoritative for work in this directory and its subdirectories. Root
`AGENTS.md` is the coordinator's manual: read it for repository-wide workflow, dispatch,
and verification gates.

## Scope

`evals/` and its subdirectories: the dedicated Node evaluation harness, the golden datasets for
each model-backed capability (assessment drafting, agent question answering, gap explanation, and
restricted-content redaction), the generated result artifacts, and the human-judge protocol that
together establish and defend the model quality bar. The issue's `Own` paths are binding; everything
outside `Own` is read-only.

The product runtime (`src/agent`, `src/services`, prompts, and model configuration) is read-only
here. This area measures that code; it never ships inside it.

## Structure

```text
evals/
  datasets/<capability>/
    manifest.json
    seed.json
    cases/
  harness/
    run/
    scoring/
    reporting/
  results/
    baseline/
  judge/
```

- `datasets/<capability>/` — one directory per capability: `assessment-drafting/`, `agent-qa/`,
  `gap-explanation/`, and `restricted-content/`. Each holds `manifest.json` (dataset id, version,
  capability, reviewer role and rubric binding, case index), `seed.json` (the pinned deterministic
  seed and case order), and `cases/` (one fixture per case). Golden sets are data files; no runner
  or scoring logic lives here. A new dataset is a new capability directory with its own manifest and
  seed, created only when the specification assigns the capability. A new case is a fixture plus its
  entry in the manifest case index; no case exists outside the index.
- `harness/` — the dedicated Node runner, separate from the product runtime. `run/` loads a manifest
  and executes its suite against the pinned model; `scoring/` computes each capability's metric and
  compares it to the specified bar; `reporting/` writes the JSON result artifact to `results/`.
  Harness unit tests (Vitest) sit beside the modules they cover. A new scorer is a module under
  `harness/scoring/`, registered in the capability manifest; scoring logic never lives in a dataset,
  a case fixture, or product code.
- `results/` — generated run artifacts only, one JSON file per suite and run. The directory is
  git-ignored except `results/baseline/`, the published baseline that release decisions read.
  Artifacts are written by the harness and never edited.
- `judge/` — the human-review protocol for capabilities the specification assigns to manufacturing
  engineers, a quality manager, or both: review instructions, the per-capability rubric, and score
  sheets. A judge score enters only through a score sheet keyed to dataset version, case id,
  reviewer reference, and rubric revision, recording the reviewer's role. The harness ingests score
  sheets; it never invents a human score.

## Task rules

- Work only inside the issue's `Own` paths; everything outside `Own` is read-only.
- Code tasks never write under `docs/`. A doc gap becomes a `doc-gap` issue.
- Commit only your owned paths. Conventional Commits linking spec and issue: cite the anchor the specification map defines, and `Fixes #<n>`. Never `git add -A`.
- Branch from `main` with `<class>/<issue-number>-<slug>` (e.g. `implement/12-feat-001-auth`), open a PR, never push to `main`.
- In code and tests, cite the durable anchors the specification map defines (`FEAT-###, NFR-###`), or `C-###`. Commits and PRs link the spec and the GitHub issue.
- Implement all states, schemas, and events assigned to your area; never leave stubbed states or skip declared non-happy paths.
- Never log or commit secrets, tokens, or unmasked identity; credentials live in the secret store.
- Document code inline with docstrings and comments on non-obvious logic; skip trivial comments. Never create ad-hoc markdown documentation files.
- Write lean unit tests for the behavior your issue names.
- If a contract is wrong or incomplete, report a change request; never deviate.
- Execute strictly against the assigned issue contract. Never modify files outside your owned paths. If feedback or findings uncover defects outside your scope, report back to the coordinator for triage rather than performing out-of-scope edits.
- Do not reinvent the wheel: prefer established, battle-tested ecosystem packages over bespoke implementations. Research standard libraries and agree with the user before adding or changing external dependencies.
- Check the harness for capabilities that fit the task — installed skills, MCP servers, and tools — and use the ones that apply. They add capability and never replace these rules; when none applies, proceed from them.
- Packages and dependencies belong strictly in this area's manifest (package.json), never in `AGENTS.md`.
- If blocked, state the assumption or ask for clarification before proceeding.
- When a fact resists you, verify it with evidence before falling back on recall.
- User-facing copy reads as human-written.

## Discipline

- **Verifier separation.** Generation and evaluation share no import path: nothing under `src/`
  imports the harness, and the harness imports no product runtime module. Datasets, rubrics, and
  scorers are read-only to the model-backed area; a change that area needs is a separate issue
  against `evals`, never an edit made from inside generation work.
- **Dataset provenance.** Every case is synthetic or explicitly customer-approved, and no case
  contains production contract content, supplier records, customer identity, or unmasked personal
  data. Restricted-content cases are built from synthetic fixtures that reproduce the access states
  the specification declares without copying a real artifact.
- **Reproducibility record.** Every run persists the pinned model, prompt version, dataset version,
  seed, timestamp, and harness revision in its JSON artifact. A result without that record is not a
  result; the same recorded inputs reproduce the same artifact without reading ambient configuration.
- **Thresholds belong to the specification.** Each metric is compared to the bar the model-quality
  NFRs state. A threshold, case, fixture, or scorer is never adjusted to make a run pass, and a miss
  is reported with its failing case ids rather than deleted, reweighted, or excluded.
- **Model upgrade gate.** A model change runs every required suite against the candidate pin and
  rolls out only when every suite meets its bar at that pin. Any miss, skipped suite, or missing
  reproducibility record keeps the prior pinned model in place; a partial sweep is never a pass.
- **Reviewer coverage.** Assessment drafting requires two distinct manufacturing engineers on every
  case; agent question answering requires one quality manager and one manufacturing engineer on
  every case; gap explanation requires one quality manager on every case. A score sheet missing a
  required reviewer for any case is rejected, never completed by inference or by copying another
  reviewer's score.
- **Consensus aggregation.** A case passes only when every required reviewer scored it at or above
  the case pass mark. Reviewer scores are never averaged, weighted, or combined into a case score,
  and no reviewer score is discarded. A split case fails, and no reviewer, administrator, or harness
  adjudicates it into a pass.
- **Reviewer identity.** A reviewer reference is an opaque identifier assigned to one person for the
  evaluation and is personal data. A score sheet carries the reference and role only and is never
  written to `EvaluationRun`. When a score sheet is archived after its run is ingested, each
  reference is replaced with the reviewer's role, so retained records show which roles judged a case
  and not who judged it.
- **Immutable results and human judgment.** Judge scores keep the reviewer role and rubric revision
  they were recorded under, and the harness never infers, averages away, or upgrades a human score.
  A result artifact or published baseline is a read-only input to the release decision: corrected
  only by a new run, never by hand.

## Checks

| Command | Verifies |
|---|---|
| `npm run eval` | Runs every suite from its dataset manifest against the pinned model, records the reproducibility fields, writes JSON artifacts, and exits non-zero when any metric misses its specified bar. |
| `npm run eval:agent` | Runs the assessment-drafting and agent question-answering suites and their metrics; a subset run, not a substitute for the full sweep. |
| `npm run eval:gaps` | Runs the gap-explanation suite and its metric; a subset run, not a substitute for the full sweep. |
| `npm run lint` | ESLint 9 flat config over harness modules, dataset seed code, and judge tooling, including the no-product-import boundary. |
| `npm run typecheck` | TypeScript `strict` over the harness and typed dataset fixtures, with no `any` escape on result or manifest shapes. |

**Model-change gate.** A candidate model is releasable only when `npm run eval` has run every suite
the model-quality NFRs require at that pin, every metric meets its specified bar, and the run
artifacts are retained under `results/`. The gate reads committed artifacts and baselines; it never
re-scores or repairs a run by hand. The harness's own Vitest suite runs under the root `npm test`,
and a harness change is not done until that suite and the evaluation commands above are green.

## Definition of Done

- All unit tests in this directory pass.
- Checks run cleanly with no unresolved stubs or TODOs.

## Report

- Report the issue number, the files changed, and the commands run with their results.
