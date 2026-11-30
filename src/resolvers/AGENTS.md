# src/resolvers

This file is authoritative for work in this directory and its subdirectories. Root
`AGENTS.md` is the coordinator's manual: read it for repository-wide workflow, dispatch,
and verification gates.

## Scope

`src/resolvers` and its subdirectories: every Forge resolver and function entry point that the Custom UI reaches through `@forge/bridge`, plus the agent and MCP entry points. The issue's `Own` paths are binding; everything outside `Own` is read-only.

## Structure

`index.ts` is the resolver registry and the only module the Forge manifest and the client address by name. Capability resolvers are never invoked directly by the client; they are defined in `index.ts` against the capability's exported handler.

```text
src/resolvers/
  index.ts          resolver registry: resolver names, handler wiring, nothing else
  context.ts        request context: Atlassian user, installation, project/space permissions, correlation id
  errors.ts         typed error catalog and the single response-envelope mapper
  idempotency.ts    idempotency-key parsing, claim, and stored-result replay
  dispatch.ts       async dispatch: run records, event payloads, batch continuation between invocations
  changes/          resolver.ts + schema.ts: workspace list, detail, create, update
  scans/            resolver.ts + schema.ts: impact scan start and scan status
  dispositions/     resolver.ts + schema.ts: set and clear a row disposition
  coverage/         resolver.ts + schema.ts: coverage run, gaps, gap resolution
  packets/          resolver.ts + schema.ts: generate, issue, version, export
  approvals/        resolver.ts + schema.ts: record decision, list decisions
  audit/            resolver.ts + schema.ts: search and export the trail
  registry/         resolver.ts + schema.ts: part, supplier, and certification records
  settings/         resolver.ts + schema.ts: setup, configuration save, export
  notifications/    resolver.ts + schema.ts: preferences, in-app feed, acknowledgement
  agent/            resolver.ts + schema.ts: Rovo agent request and read-only MCP tool entry
```

One capability, one folder, one resolver module. A new capability gets a new folder with `resolver.ts` and `schema.ts`, a named export from that folder, and a registration line in `index.ts`; it does not get folded into an existing capability or mounted as an ad-hoc function.

Each `schema.ts` holds the Zod input and output schemas for that capability's payloads, including the mutation's `idempotencyKey`, and the inferred TypeScript types derived from them. A new field is added to the capability's schema first; no resolver accepts an untyped object, an `any`, or a hand-built type. `context.ts` owns the request-context derivation for every resolver, including the permission set and the correlation id; no capability re-derives identity or permissions from headers, `context` blobs, or client data.

`errors.ts` is the sole home of error codes and of the mapping from internal service failures to client-safe responses. A new failure mode is declared there once with a stable code, its retryability, and its client message; resolvers throw the typed error and never construct error envelopes, strings, or Forge error responses inline.

`idempotency.ts` owns key normalization, the storage claim, and replay of a completed result. `dispatch.ts` owns everything asynchronous: creating the run record, enqueueing the Forge async event, and re-enqueueing the next batch. Scan and packet resolvers call these modules instead of implementing retry or continuation logic themselves.

Handlers stay thin: parse, authorize, call one entry point in `src/services`, map the result. They contain no SQL, no Atlassian REST or Teamwork Graph calls, no LLM calls, and no business rules that belong to a service.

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

1. **Identity comes from the Forge request context, never from the payload.** Derive the acting user, installation, and correlation id in `context.ts` from the Forge invocation context. A client-supplied `accountId`, `user`, `tenant`, `installationId`, or `owner` is rejected by the Zod schema rather than ignored. Scheduled and MCP invocations resolve their principal the same way, and a handler that cannot establish an authenticated principal fails closed before reading data.

2. **Validate at the entry point with the capability's Zod schema.** Every payload is parsed with `schema.ts` before any other statement in the handler, with unknown keys rejected and size limits applied. The parsed, typed value is what flows onward; the raw event is never forwarded to a service, logged, or stored. Invalid input returns the validation error from `errors.ts` with the field path and expected shape, and never reaches permission checks or persistence.

3. **Authorize server-side against Jira and Confluence, deny by default.** Check the change's project and every linked artifact's space access for the context user before returning or mutating anything, and filter collections to what that user may read. Absence of an explicit allow is a denial, not an empty result presented as success. Artifacts whose access status is not available are returned as reference and status only, with no title, content, or citation. A denied read returns the permission error and no partial rows.

4. **Dispatch long work and return a run id.** Scan start, coverage over a large register, packet generation, export, and audit export write a run record, enqueue the work through `dispatch.ts`, and return the run id immediately; they never enumerate artifacts, build a PDF, or page an external API inside the resolver. Client polling reads `scans/` or `packets/` status and receives a Partial marker when a dependency was unavailable. A handler that would exceed a single function's limits is a defect, not a reason to raise a timeout.

5. **Every retryable mutation carries an idempotency key and is safe to replay.** Mutating schemas require `idempotencyKey`; `idempotency.ts` claims it before the service call and stores the completed result. A replay with the same key returns the original result and writes no second audit event, packet, approval, or disposition; a key reused with a different payload fails with the conflict error. Resolvers emit only typed errors from `errors.ts` — stable code, safe message, correlation id — with no stack traces, SQL, upstream bodies, or PII beyond an Atlassian account id.

6. **A resolver is a gate, not an implementation.** It calls `src/services` and nothing lower: no SQL, no Jira/Confluence/Teamwork Graph HTTP, no Forge LLM, no direct store access. A privileged action (approval, issue, override, configuration change, export) succeeds only when the service reports its audit event written; an audit failure surfaces as the audit-unavailable error and blocks the action, and no handler catches that failure and continues. Structured logs carry the correlation id and no document titles, content, or personal data.

## Checks

| Command | What it verifies |
|---|---|
| `npm run test -- src/resolvers` | Vitest unit suite for this area: schema rejection, identity sourcing, permission denial, redaction, idempotent replay and conflict, typed error envelopes, and dispatch returning a run id instead of doing the work. |
| `npm run typecheck` | `tsc` in strict mode over the workspace: resolver input/output types match the Zod schemas and the `src/services` call signatures they invoke. |
| `npm run lint` | ESLint 9 flat config: import boundaries (no `src/integrations`, `src/agent`, or migration modules from resolvers), no inline SQL, no raw `console`, no untyped payloads. |
| `npm run dev` | Forge tunnel plus UI dev server: resolvers register under the names `index.ts` declares and `@forge/bridge` invocations resolve against the dev installation. |

## Definition of Done

- All unit tests in this directory pass.
- Checks run cleanly with no unresolved stubs or TODOs.

## Report

- Report the issue number, the files changed, and the commands run with their results.
