# src/services

This file is authoritative for work in this directory and its subdirectories. Root
`AGENTS.md` is the coordinator's manual: read it for repository-wide workflow, dispatch,
and verification gates.

## Scope

`src/services` and its subdirectories. The issue's `Own` paths are binding; everything outside `Own` is read-only.

## Structure

One folder per domain service. Each is self-contained, and its `index.ts` is the only surface another
area may import:

```text
src/services/
  index.ts              # service registry; wiring only, no domain logic
  change-impact/        # change records, linked-artifact discovery, impact register, dispositions
  coverage-packet/      # coverage, gaps, packet versions, coverage statement, exports
  approval-audit/       # approvals, append-only audit events, audit search and export
  config/               # installation configuration, validation, cache
  notification/         # reminders, escalation, deduplication, channel preference
  analytics/            # privacy-safe product events, evaluation runs and results
  scan/                 # chunked scan orchestration, cursor, lease, resume
  repositories/         # shared Forge SQL access: client, transactions, scoping, row mappers
```

Every service folder has the same four parts: an `index.ts` entry that parses input and exposes the
service's public operations; `types.ts` for its domain types and typed errors; `schemas.ts` for its Zod
boundary schemas; and `repository.ts` for SQL access to the aggregates it owns. Tests are colocated
beside the module they exercise as `*.test.ts` and use fakes for SQL, KVS, Object Store, and integration
ports. Shared SQL plumbing — client creation, bound parameters, `withTransaction`, installation scoping,
row mapping, and SQL error normalization — lives only in `repositories/`; it contains no domain rules.

`scan/` holds orchestration only: deterministic candidate ordering, chunk boundaries, the KVS cursor and
lease, and resume behavior. It receives discovery and persistence through ports supplied by
`change-impact`; it never reaches into a service repository or writes register tables itself.

A new bounded domain gets a new kebab-case folder with the four parts, a colocated test file, and a
registration in `src/services/index.ts`; never grow an existing service to cover an unrelated domain. A
new repository for an owned aggregate goes in that service's folder. A new domain type goes in the
owning service's `types.ts`; vocabulary shared by two services is exported from the producer's
`index.ts` and imported from there, never copied. Cross-service reads go through the owning service's
exported interface — `coverage-packet` reads the register and thresholds through `change-impact` and
`config`, not through their tables. A service never imports another service's repository directly.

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

- **Coverage is computed, never generated.** `coverage-packet/coverage.ts` is a pure function of
  persisted register rows, gap rows, and configuration values. It imports no agent or model code, performs
  no network, clock, or random access, and emits gaps and statement lines through a canonical comparator,
  not discovery order. A row counts as covered only when its stored access status is available and its
  disposition is explicit; every register row stays in the denominator, and each non-available row emits
  an unreadable gap. Tests must prove identical input yields byte-identical output and that injecting
  model-shaped data cannot change the score.
- **Audit is append-only and gated.** `approval-audit` exposes append and read operations only; there is
  no mutator, and the migration rejects UPDATE and DELETE on the audit table. A privileged mutation opens
  `withTransaction`, writes its state change and its audit event together, and returns a typed
  `AuditUnavailable` failure with a rollback when the append fails. The operation never reports success
  without its event and never retries around the audit write. Tests must cover rollback, duplicate
  submission producing one record and one event, and a direct mutation attempt failing.
- **Access is a two-probe snapshot.** Classification comes only from the readability capability of the
  `src/integrations` adapter: first a read as the current user, then, when that fails, a metadata-only
  probe as the app. A single failed probe is never recorded as missing, and services store the returned
  status verbatim rather than re-deriving it. Status, check time, source, and probe identity are
  persisted atomically as one snapshot, and readers re-check authorization for the viewing user rather
  than trusting it. For any status other than available, persistence stores the artifact reference and
  status only; title and content stay null, and serializers return no title or content to packets, audit
  events, logs, analytics, or tool payloads. Tests must cover each status and a sentinel leak check.
- **Scans are chunked, idempotent, and resumable.** `scan/` orders candidates deterministically and
  processes one chunk per invocation. A chunk persists artifacts and run counters in one transaction;
  only after that commit does it advance the KVS checkpoint carrying cursor, run identifier, scanner
  version, and lease expiry. Resume acquires or reclaims the lease and continues from the cursor, and
  artifacts upsert on change plus artifact type plus artifact reference so a replayed chunk is a no-op.
  A missing or empty graph scope records the missing scope on the run and leaves the run Partial; it
  never completes. A failed re-scan leaves the previous register and coverage intact and marks only its
  own run failed. Tests must prove interruption and resume converge to the same register as an
  uninterrupted run.
- **Writes are transactional and SQL is scoped.** Every state change goes through `withTransaction`,
  including multi-row chunk writes, config saves, and packet version supersession. Configuration is parsed
  in full before the transaction starts, so a partial save leaves the previous configuration intact; the
  KVS cache is refreshed with a version key only after commit and is never the source of truth.
  Repositories bind every value as a parameter, take identifiers only from a closed allowlist, and filter
  every statement by the installation scope from Forge context. Tests must include an injection fixture
  and a cross-installation fixture that returns no rows.
- **Services own no outbound I/O.** No service imports `@forge/api`, calls `fetch`, or imports a Jira,
  Confluence, Teamwork Graph, or notification client. External effects go only through the adapter
  exported by `src/integrations` (imported through its `index.ts`); a missing capability is reported,
  never reached around from here.
  Services type that dependency as a local port and inject it, so tests use fakes. Every exported entry
  parses `unknown` input with its Zod schema before use and returns a discriminated
  `Result<T, ServiceError>`; thrown errors are normalized to a typed code and never carry raw SQL,
  integration responses, or input values.
- **No personal data leaves through telemetry.** The structured logger accepts only the allowlisted
  `ServiceLogFields` shape: correlation, installation, service, operation, outcome, error code, counts,
  and durations. Analytics events use strict Zod schemas with allowlisted properties and a pseudonymous
  subject; titles, content, comments, rationales, contact details, and free text are prohibited. Error
  messages map to codes rather than interpolating inputs. Tests seed sentinel personal data and assert it
  is absent from serialized logs, events, and errors.

## Checks

- `npm run test -- src/services` — Vitest unit tests for this directory: coverage determinism, gap
  ordering, scan chunk replay and resume, audit rollback, access-status classification and redaction,
  config atomicity, and telemetry allowlists. Runs offline against fakes.
- `npm run lint` — ESLint 9 flat config across the service sources and tests: enforces the restricted
  import boundary, flags raw SQL interpolation and direct `console` logging, and rejects `any` escapes.
- `npm run typecheck` — `tsc --noEmit` under strict mode: proves schemas and domain types agree, every
  result branch is handled, and no service references another service's internal repository types.

## Definition of Done

- All unit tests in this directory pass.
- Checks run cleanly with no unresolved stubs or TODOs.

## Report

- Report the issue number, the files changed, and the commands run with their results.
