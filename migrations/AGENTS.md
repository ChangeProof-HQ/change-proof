# migrations

This file is authoritative for work in this directory and its subdirectories. Root
`AGENTS.md` is the coordinator's manual: read it for repository-wide workflow, dispatch,
and verification gates.

## Scope

This area owns the Forge SQL schema as shipped: numbered migration files that create and evolve the
relational store, the schema-invariant test suites and fixtures that verify their effect, and the
migration tooling configuration wired in root `package.json`. It does not own domain queries, services,
resolvers, the Forge manifest, or the specification — those are read-only here. The issue's `Own` paths
are binding; everything outside `Own` is read-only.

## Structure

```text
migrations/
  0001_<slug>.sql            # one concern per file, applied in numeric order
  0002_<slug>.sql
  tests/                     # Vitest suites for SQL-adjacent invariants
    fixtures/                # seeded rows and expected-shape fixtures
```

- Files are named `NNNN_<slug>.sql`, numbered contiguously from `0001` with no gaps and no reuse of a
  retired number. Numeric order is apply order; the same order is registered in `manifest.yml` under
  `permissions.sql`, and that registration ships in the same change as the file.
- One concern per file: one table, one index set, or one backfill step. Never bundle a new table with an
  unrelated constraint change.
- Every file opens with a header comment stating the concern, the spec anchor it serves, and a rollback
  note. Forge SQL migrations are forward-only: the rollback note describes the compensating forward
  migration (for example, "rollback: `0007_drop_<column>`, not an edit of this file"), never an `undo`
  script.
- A new migration is added as the next unused number at the top level of this directory, with its test
  or fixture under `tests/`. A migration that has been merged or applied to a deployed site is never
  edited, renamed, reordered, or deleted; corrections arrive as a new numbered file.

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

- **Forward-only and immutable after merge.** A file that exists on `main` or has been applied by
  `forge deploy` is frozen: no edit, rename, renumber, or delete. Every correction, including a typo in a
  column name, ships as the next numbered file that alters or recreates the object. `validate:migrations`
  fails on a gap, a duplicate number, or a file absent from `manifest.yml` — never "fix" that by editing
  history.
- **The specification is the schema.** Every table corresponds to an entity in `docs/ChangeProof/schema.md`
  and every column to a published property, with that property's declared type, nullability implied by
  `required`, and enum members copied exactly; timestamps are stored UTC and date-only fields stay
  date-only. A column an entity does not declare is a doc gap: stop and raise it, never add a silent extra
  column. The only permitted non-entity columns are enumerated infrastructure columns declared in the
  file header — the installation scope key and mechanical bookkeeping such as a schema version row.
- **The audit table is append-only.** No migration may introduce an UPDATE or DELETE path against it,
  no grant, trigger, cascade, or application query may target it, and a correction is a compensating row
  appended with its own actor, reason, and correlation. It carries indexes serving its named queries —
  actor, target, and occurrence time — so audit search, target history, and retention/export scans stay
  indexed. The file header names the query path each index serves.
- **Tenant scope is mandatory and queries are parameterized.** Every table in the relational store
  carries the installation/site scope column, and it leads every unique and lookup index so a row can
  never be read across installations. No SQL written for this schema concatenates values into a statement:
  every path binds parameters, and any dynamic identifier is chosen from a fixed allowlist rather than
  interpolated.
- **Destructive change is a sequence, never a shortcut.** Dropping, renaming, or retyping a column,
  narrowing a constraint, or tightening nullability ships as expand (add the new shape) → backfill (its
  own file, re-runnable and bounded) → contract (remove the old shape) across separate migrations. A
  destructive or backfill step is never combined with a feature change and never lands in the same deploy
  as the code that stops writing the old shape.
- **Indexes are earned, not decorative.** Every index is added only with a named query that needs it:
  record the query's file path and access pattern in the migration header and confirm the index covers
  its filter and ordering. An index with no named query, or one duplicating an existing leading key, is
  rejected in review.

## Checks

| Command | Verifies |
|---|---|
| `npm run lint:sql` | Every `.sql` file parses under the configured dialect and style rules; no UPDATE, DELETE, or `ON DELETE CASCADE` reaches the audit table. |
| `npm run validate:migrations` | File names match `NNNN_<slug>.sql`, numbering is contiguous from `0001`, apply order matches the `manifest.yml` `permissions.sql` registration, and every entity and property in `docs/ChangeProof/schema.md` is covered or tracked as a doc gap. |
| `npm test` | Vitest suites in `migrations/tests/` assert schema invariants against fixtures: constraints and nullability, enum membership, UTC timestamp handling, installation scope on every table, index presence for named queries, and audit rows surviving append-only checks. |
| `forge deploy` | Applies pending migrations in numeric order to the dev site; confirm the applied set matches the files and that a re-deploy applies nothing twice. |

## Definition of Done

- All unit tests in this directory pass.
- Checks run cleanly with no unresolved stubs or TODOs.

## Report

- Report the issue number, the files changed, and the commands run with their results.
