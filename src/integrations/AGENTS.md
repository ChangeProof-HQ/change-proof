# src/integrations

This file is authoritative for work in this directory and its subdirectories. Root
`AGENTS.md` is the coordinator's manual: read it for repository-wide workflow, dispatch,
and verification gates.

## Scope

`src/integrations` and every subdirectory beneath it. The issue's `Own` paths are binding; everything outside `Own` is read-only.

## Structure

```text
src/integrations/
  transport/          # shared HTTP layer: client factory, pagination, retry, errors, correlation
  jira/               # Jira Cloud REST v3 client, mappers, Zod schemas, fixtures
  confluence/         # Confluence Cloud REST v2 client, mappers, Zod schemas, fixtures
  teamwork-graph/     # Teamwork Graph query client, mappers, Zod schemas, fixtures
  readability/        # per-artifact readability probes and access-status classification
  adapter.ts          # the public adapter interface consumed by src/services
  index.ts            # the only import surface for other areas
```

`transport/` is the single implementation of cross-cutting HTTP behavior: request construction, pagination, retry with backoff and jitter, rate-limit handling, error normalization into typed errors, and correlation-id propagation. Product clients never call `fetch` or the Forge API client directly; they compose the transport layer and add only endpoint paths, query shapes, and response schemas.

Each product directory owns one Atlassian surface. A new endpoint client goes in the directory of the product it calls (`jira/`, `confluence/`, `teamwork-graph/`), as a function group beside the existing endpoints, never inside `transport/` and never in a new top-level directory. A new response or request shape is a Zod schema plus a mapper in that same product directory; the mapper converts the validated vendor payload into the domain model the services consume and is the only place vendor field names may appear. A new fixture is a recorded response file colocated with the client that consumes it, named for the endpoint and the scenario it represents (for example a paged success, a permission-denied response, or a rate-limited response), and imported by tests in the same directory.

`adapter.ts` declares the capabilities the domain services call — artifact reads, artifact writes, link discovery, graph traversal, and readability classification. Only `index.ts` is imported by `src/services`; endpoint functions, schemas, mappers, and fixtures stay private to this area so vendor shapes cannot leak into other areas.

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

- **User scope is the default for every user-scoped read.** Authenticate user-initiated Jira, Confluence, and graph traffic with `api.asUser()`; `api.asApp()` is reserved for scheduled and background work the specification assigns to the app, and for the metadata-only readability probe. A request that serves a user never silently falls back from user context to app context. Tests assert the chosen auth mode per call path, so a fallback is a failing test rather than a widened permission.

- **Readability is classified with two probes, never one.** For each artifact, read as the current user first; if that read fails, run a metadata-only probe as the app to separate `restricted` from `missing` and record the status defined in `schema.md`. A single 404 is ambiguous and never maps directly to restricted. Classification returns a status plus a reason, never a boolean, and this area — not the caller — owns the mapping from probe outcomes to status.

- **Titles and content are dropped at this boundary.** When an artifact's access status is anything other than the available status, the adapter returns the reference, the status, the relationship links, and nothing else: no title, no excerpt, no body, no attachment name, no comment text. The redaction happens where the vendor response is mapped, so an unreadable title cannot reach services, the UI, the agent, or MCP output. Tests assert the absence of those fields on every non-available fixture, not just the restricted one.

- **Graph reads are read-only, and an absent scope surfaces as a coverage gap.** The Teamwork Graph client exposes query operations only — no mutation is added, even for a future feature, without a specification change. A graph query whose traversal needs a scope the installation does not hold returns an explicit partial result carrying the missing scope and the affected object types; it never returns an empty success. Callers distinguish "no relationships" from "not looked", and a test covers each missing-scope fixture.

- **Pagination and retry are transport contracts, not per-call decisions.** Every paginated loop terminates on a next-token contract: it follows the documented token until the response returns none, and it stops at a hard page ceiling that raises a typed truncated-result error instead of looping indefinitely or returning a short page as complete. `429` and `5xx` responses retry with exponential backoff, jitter, and the `Retry-After` header when present; every other `4xx` fails immediately without retry. Writes carry an idempotency key so a retried call cannot duplicate an artifact or a page. Tests cover ceiling enforcement, token exhaustion, each retry class, and the no-retry path.

- **Every external response is schema-validated before it is mapped, and nothing sensitive is logged.** Responses and GraphQL payloads pass through their Zod schema; a validation failure becomes a typed integration error and never a partially mapped object. Mappers take only validated input. Logs and error payloads carry a correlation id, the operation, the status, and the attempt count — never access tokens, cookies, authorization headers, request bodies, or raw response bodies. Unit tests run against recorded fixtures with the network client stubbed, so no test reaches a live Atlassian API; a test that needs an unrecorded response fails rather than calling out.

## Checks

- `npm run test -- src/integrations` — runs the Vitest suite for this area against recorded fixtures, covering auth mode selection, two-probe classification, redaction of non-available artifacts, coverage-gap signalling, pagination ceilings, the retry matrix, and Zod rejection paths.
- `npm run lint` — enforces the ESLint 9 flat config across clients, transport, and fixtures, including the no-console and no-raw-payload logging rules.
- `npm run typecheck` — proves the strict TypeScript build resolves the public adapter interface without `any`, unchecked vendor field access, or unhandled error types.

## Definition of Done

- All unit tests in this directory pass.
- Checks run cleanly with no unresolved stubs or TODOs.

## Report

- Report the issue number, the files changed, and the commands run with their results.
