# ChangeProof — build guide

This repository is built from its specification by whichever coding agent is working in it. The rules
live with the code: this file coordinates the build, and the nearest `AGENTS.md` in a folder governs
work in that folder.

## Source of truth

The specification lives at `docs/ChangeProof/` and is owned by the ChangeProof-HQ team. `docs/` is a
git submodule pointing at the private repository `ChangeProof-HQ/change-proof-docs`; a code task never
edits it. Specification changes commit in the docs repository, and this repository bumps the submodule
pointer in a separate pull request. A gap in the specification becomes a `doc-gap` issue, not an
assumption and not a silent change.

### Specification modifications & subagent isolation

The specification is modified only in these situations:
1. **Unsettled requirement (`doc-gap`):** An implementation or verification task discovers an unhandled
   edge case, missing data field, ambiguous behavior, or conflicting requirement. The worker pauses, logs
   the `doc-gap` issue, and halts implementation on that path.
2. **User-directed change:** The user requests a scope adjustment, new feature addition, or requirement revision.
3. **Architectural or platform shift:** Structural, scaling, or environmental changes require updating
   the documents the specification map names.

**Mandatory subagent isolation:** Spec modifications must **never** run inside an active coding or
debugging session. Mixing compiler logs, code diffs, and stack traces into specification writing
contaminates the product requirements. The coordinator dispatches a dedicated, isolated subagent
targeting `docs/` with a clean context window. That subagent loads `docs/AGENTS.md`, aligns with the
user, updates the specification under `docs/ChangeProof/`, and commits in the docs repository. The
implementation session resumes only after the specification is committed, reading the updated
documents as its single source of truth.

## Specification Map

**Specification:** `docs/ChangeProof/`
**Docs root:** `docs`
**Product:** ChangeProof
**Authoring:** `authoring-bprd`
**Validation:** `authoring-bprd/scripts/validate_bprd.py docs/ChangeProof`
**Anchors:** `FEAT-###, NFR-###`

| Purpose | Document | Read it for |
|---|---|---|
| scope | `docs/ChangeProof/overview.md` | Product definition, market validation, scope, and success metrics |
| users | `docs/ChangeProof/user-personas.md` | The four user personas and two stakeholder roles |
| design | `docs/ChangeProof/branding.md` | Brand identity, design character, colour, type, spacing, component tokens, and the asset style guide |
| behavior | `docs/ChangeProof/features.md` | Feature inventory, priorities, and dependency order |
| behavior | `docs/ChangeProof/features/` | One file per feature with its acceptance criteria |
| flow | `docs/ChangeProof/user-flow.md` | Assessment, approval, registry, audit, and configuration flows |
| screens | `docs/ChangeProof/screens.md` | Screen inventory, navigation map, shared assets, component library, and the assets each screen declares |
| screens | `docs/ChangeProof/screens/` | One file per screen with its Visual Focus, components, and states |
| roadmap | `docs/ChangeProof/roadmap.md` | Phase order and each phase's feature set |
| architecture | `docs/ChangeProof/architecture.md` | System components, data flow, integrations, deployment topology, and the Rovo and MCP boundary specified by `C-001` |
| data | `docs/ChangeProof/schema.md` | Entities, properties, relationships, and retention |
| quality | `docs/ChangeProof/nfr.md` | Performance, availability, security, model quality, and privacy targets |

## Where truth lives

| Question | Source | How to read it |
|---|---|---|
| What to build | the `## Specification Map` | the document its purpose row names |
| Current phase | Lowest open `phase` issue | `gh issue list --label phase --state open` |
| Task scope | Issue body | `gh issue view <n>` |
| Ready work | Blocked-by links | `gh issue list --state open`, then `gh issue view <n> --json blockedBy` |
| Task status | Issue state | `gh issue view <n> --json state` |
| In flight | Pull requests | `gh pr list --state open` |
| Why a choice | `.decisions/` | `ls .decisions/`, `git log -- .decisions/` |
| Interfaces | `.contracts/` | the `C-###` file and its index row |
| Asset paths | `.assets/ASSETS.md` | the `A-###` row |
| Area rules | nearest `AGENTS.md` | `git ls-files '*AGENTS.md'` |
| Done | this file | Definition of Done and Verification |

State that changes per task or phase lives in GitHub. Decisions that outlive a task live in this
repository. Never copy live state into a file.

## Stack

| Layer | Choice | Version / pin |
|---|---|---|
| Platform | Atlassian Forge app for Jira Cloud and Confluence Cloud; Runs on Atlassian target | Forge CLI current; Node 24 runtime |
| Language | TypeScript, `strict` | 5.x |
| Package manager | npm, single package at the repository root | npm 11, lockfile committed |
| Client | React with Custom UI and `@forge/bridge`; Vite build | React 18, Vite 6 |
| Routing | React Router | 7 |
| Server state | TanStack Query | 5 |
| Validation | Zod at every boundary | 4 |
| Styling | Atlassian design tokens as CSS custom properties generated from `docs/ChangeProof/branding.md`; Atlassian icons | tokens generated in Phase 0 |
| Server | Forge resolvers and functions; Forge SQL; Forge Key-Value Store; async events; scheduled triggers | platform |
| Agent | Rovo agent, packaged `rovo:skill`, `rovo:mcp` module; Forge LLM pinned to `claude-sonnet-4-6` | pinned in one config module |
| Tests | Vitest and Testing Library for unit and integration tests; the Browse MCP browser for rendered verification | current |
| Lint / format | ESLint 9 flat config; Prettier | current |
| CI | GitHub Actions | current |

Changing a stack choice is a decision: record it in `.decisions/` and update this table.

## Repository structure

```text
AGENTS.md                  # this coordinator manual
README.md                  # human entry point
manifest.yml               # Forge app manifest
package.json               # single-package root manifest
src/
  ui/                      # Custom UI client: screens, components, theme, bridge client
  resolvers/               # Forge function layer: auth, validation, routing, async dispatch
  services/                # domain services: change-impact, coverage-packet, approval-audit,
                           # config, notification, analytics, scan
  integrations/            # Jira, Confluence, Teamwork Graph, readability probes
  agent/                   # Rovo agent, skill, MCP tool implementations
  test/                    # shared Vitest setup and bridge mock
migrations/                # forward-only Forge SQL migrations and their invariant suites
evals/                     # golden-set model quality harness
tests/                     # phase gate suites (phase-0, phase-1, ...)
scripts/                   # token generation and repository tooling
.contracts/                # frozen interface contracts (MCP tools)
.assets/                   # visual asset ledger and generated source assets
.decisions/                # architecture decision records
.github/                   # issue and PR templates, CI workflows
docs/                      # private specification submodule (ChangeProof-HQ/change-proof-docs)
```

## Area rules

Area rules live in the nearest `AGENTS.md`: any coding agent working in the area loads them.
Read the nearest `AGENTS.md` at or above the issue's `Own` paths. List them with
`git ls-files '*AGENTS.md'` or `find . -name AGENTS.md`.

## Work classes

Every task is exactly one class:

- `implement` — writes product code, assets, and configuration under the issue's `Own` paths.
- `verify` — writes test files and test configuration only, under the phase gate.
- `spec` — writes only under `docs/ChangeProof/`, governed by `docs/AGENTS.md`. Always executed in an isolated subagent in the docs repository.
- `asset` — writes asset paths only, governed by `.assets/AGENTS.md` and `.assets/ASSETS.md`.

## Build workflow

1. **Read the specification.** Resolve the `## Specification Map` and read the documents it names at
   plan level: scope, users, design, behavior, flow, screens, roadmap, architecture, data, and quality.
   The docs are the authority; recall is not.
2. **Adopt the roadmap.** Take the phases in `roadmap.md`, in their order, as the build order. Do not
   re-sequence or re-group them. If the roadmap is silent on order, raise a doc gap.
3. **Phase 0: Foundation.** Before any roadmap feature phase is implemented, Phase 0 (Foundation) must
   be drafted, executed, and verified. Foundation sets up:
   - `package.json` and `package-lock.json`, `tsconfig.json`, `tsconfig.node.json`, `vite.config.ts`,
     `vitest.config.ts`, `eslint.config.js`, `.prettierrc`, `.env.example`, and `manifest.yml`;
   - Verified Git and GitHub infrastructure (remote repository configured, `phase` label created, `gh` CLI operational with sub-issues and blocked-by dependencies, and default branch protection enabled);
   - Verified commands (build, test, boot, lint in scripts);
   - CI/CD workflow (`.github/workflows/ci.yml`) ensuring clean build and test runs;
   - Base test harness and verification boot check;
   - The theme and design tokens generated from `branding.md`: every colour family and shade in both
     modes, the desktop type scale, spacing and sizing, radii, shadows, and component tokens; a token
     audit proves no screen inlines a value;
   - Base telemetry client and event dispatcher for the product events `architecture.md` declares;
   - Operational and data baseline: structured logging, the Forge SQL migration harness, and the
     manifest scopes and modules the specification declares;
   - Foundational assets: generate on disk any pending core brand assets (mark, app icon, favicon,
     lockup) defined in `.assets/ASSETS.md`;
   Roadmap feature phases (Phase 1..N) are strictly blocked by Phase 0.
4. **Confirm frozen contracts.** Verify that every `.contracts/` file a task cites is `frozen` before
   feature tasks dispatch. Any interface modification requires an approved `change-request` issue.
5. **Draft the dispatch plan.** One phase issue for Phase 0 (Foundation) and one phase issue per roadmap
   phase from the phase template, each parented with child task issues from the task template.
   - **Declare the Phase Specification Slice:** In each phase issue, record the complete slice the
     phase delivers: the feature files (`FEAT-###`), the screen files, the `schema.md` entities, the
     `C-###` contracts, the quantitative `nfr.md` targets, and the product events `architecture.md`
     declares.
   - **Decompose features across areas for parallel dispatch:** Slice features by area and frozen
     contract (`C-###`) so workers execute concurrently:
     - *Client & Presentation:* Tasks in `src/ui` map to the screen files (Visual Focus, components,
       states) and the tokens generated from `branding.md`, wired to `C-001`.
     - *Services & Data:* Tasks in `src/resolvers`, `src/services`, and `migrations` map to
       `schema.md`, the feature files, and the `nfr.md` targets.
     - *Model & Intelligence:* Tasks in `src/agent` and `evals` map to the feature files that declare
       model behavior and the `nfr.md` Model Quality bars.
     - *Platform & Integration:* Tasks in `src/integrations` map to `architecture.md` and the
       permission and privacy NFRs.
   Every task carries `Depends on` — the issue numbers that must close first, or `none`. Tasks in different areas
   bound to a frozen contract run concurrently. Present the tree — phases, tasks, edges — and create nothing yet.
6. **Create the plan on agreement.** After the user agrees, create the `phase` label if it is missing
   (`gh label create phase`), then the phase issues in order with `gh issue create --label phase`, then
   each task with `gh issue create --parent <phase>`, then every dependency with
   `gh issue edit <n> --add-blocked-by <dep>`. Change the draft when the user asks.
7. **Ask about dispatch.** With the issues in GitHub, ask once whether to dispatch subagents or work
   them in this session. Follow Dispatch below.
8. **Gate each phase.** The gate is a `verify` task, parented to the phase and blocked by every other
   task in it. When those tasks are closed, verify the deliverable against the phase's full Specification
   Slice (contracts, acceptance criteria, screen states, rendered screens, schema migrations, product
   events, and NFR budgets) and the full regression suite. Close the phase issue only when the gate passes.

## Dispatch

The user decides who does the work. Once the plan exists, ask once whether to dispatch subagents or
work the issues in this session. Either answer is valid, the answer holds for the plan, and the user
can stop it at any point.

- **Draft, approve, then create.** The phase issues, the task issues, and their dependencies are a
  draft. Create them only after the user agrees, and change the draft when they ask.
- **The graph is the schedule.** A task is ready when it is in the lowest open phase and every issue
  blocking it is closed. Tasks with no edge between them may run at the same time and in any order.
  The parent phase groups its tasks; it does not order them.
- **A frozen contract is a precondition.** An issue whose `C-###` is not `frozen` is not ready, even
  with its blockers closed.
- **Subagent dispatch prompt.** When dispatching a subagent for a task, the subagent prompt is strictly
  the issue identifier:
  ```
  Issue: #<number>
  ```
  Never restate the issue description, acceptance criteria, or boundaries in the dispatch prompt. The
  subagent runs `gh issue view <number>` to read the task contract (`Class`, `Own`, `Depends on`,
  `Contract`, `Specification`, `Criteria`).
- **Task execution.** A worker focuses on its assigned issue, reads the nearest `AGENTS.md` at or above its
  `Own` paths and the documents it names, stays within its owned paths, and reports back upon completion.
- **Tasks are leaves.** Only a phase issue has sub-issues. Never nest a task under a task.
- **A phase issue is never dispatched.** It groups its tasks and parents the gate.
- **The coordinating session works too.** When the user keeps the work here, do it under the same
  dependency rule.
- **Spec task isolation.** When dispatching a `spec` task or resolving a `doc-gap`, always run it in an
  isolated subagent targeting `docs/`, committing in the docs repository. Never execute spec tasks in an
  active implementation session.
- **The phase gate.** Verify the phase with a clean test and boot sweep against the criteria before
  closing the phase issue.

## In-flight feedback and defect triage

When the user points out a defect, missing behavior, or desired change in conversation—whether during an
active phase or after earlier tasks have closed—never jump directly into editing code. Impromptu edits bypass
verification, violate path boundaries, and create fragmented issue churn.

Follow this triage protocol:

1. **Inspect and trace first.** Before proposing a fix or opening an issue, inspect the relevant codebase,
   test suites, and specification. Identify the true root cause and trace all affected surfaces (client UI states,
   service endpoints, data models, contracts).
2. **Conduct a diagnostic interview.** Ask targeted, clarifying questions to establish complete intent:
   - Determine whether the feedback reflects an implementation bug against the existing specification or an
     intentional shift in product requirements.
   - Clarify edge-case behavior and inquire whether adjacent screens, commands, or workflows should follow
     the same pattern.
3. **Consolidate and propose the scope.** Synthesize the findings into a clear diagnosis. Present a single,
   comprehensive plan to the user rather than opening fragmented, symptom-by-symptom issues.
4. **Contract-first execution:**
   - For defects or implementation gaps against existing requirements: draft a `Class: fix` task parented
     to the active phase issue, establish exact `Own` boundaries, confirm with the user, create the issue,
     and dispatch.
   - For requirement shifts or new features: dispatch an isolated subagent under `docs/AGENTS.md` to update
     the specification under `docs/ChangeProof/` first, commit it separately, and then draft the
     implementation task(s).
   - For a boundary change: file a `change-request` issue for the `C-###` and update its contract file
     before the application code.
   - For a data model change: update `schema.md` through a `spec` task under `docs/AGENTS.md` first,
     regenerate `.contracts/schemas/`, then update any contract that selects the changed property.

## Task contract

Every task is an issue from `.github/ISSUE_TEMPLATE/task.md`, parented to its phase issue, with:

- `Class` — implement, fix, refactor, verify, spec, asset, or chore.
- `Own` — the paths the task may write; everything outside `Own` is read-only. The nearest `AGENTS.md` at or above `Own` governs the work.
- `Depends on` — the issue numbers that must close first, or `none`. The issue's blocked-by links
  mirror this line; when they disagree, the issue body is the record and the coordinator fixes the
  links.
- `Contract` — the `C-###` it implements, or `none`.
- `Specification` — the purposes and anchors the specification map declares for this task.
- `Criteria` — where the acceptance criteria live. A screen task's `Criteria` names the screen's
  declared Visual Focus, its declared states, and the design direction `branding.md` states.

A task closes when its PR merges and the issue closes. There is no route file and no separate
delivery board.

## Contracts

`.contracts/` holds one file per interface, `C-###-<slug>.<ext>`, with one index row in
`.contracts/README.md`. The file format is the profile for its surface, and only the surfaces this
product ships exist. ChangeProof declares one external surface: read-only MCP tools, specified by
`C-001` under `.contracts/lib/`. `.contracts/AGENTS.md` carries the profile table and the conformance
command for each.

A contract is a specification, not code: it states shape, transport, status codes, and guarantees, and
contains no behavior. Generated clients, stubs, types, and mocks are derived output that lives in the
consuming area. Entity properties come from `schema.md`; a contract never redefines one.

`frozen` means both sides agree; `implemented` means it shipped and conforms; `frozen-revision-N`
means it changed after freezing. A change after `frozen` is a `change-request` issue and a PR that
updates both sides. Never deviate silently.

## Assets

`.assets/ASSETS.md` is the ledger: one row per slot (`A-###`), plus one family block per family with
the canonical prompt, settings, palette, invariants, and variants. `.assets/AGENTS.md` is the asset
area's manual. The user is the sole authority on what exists and where; agents read the ledger and
never invent a missing asset. Asset work writes only the asset paths its issue owns.

## Definition of Done

A task is done when:

- its unit tests pass;
- it conforms to the frozen contract;
- only its owned paths changed;
- all states and specifications assigned to the task are fully implemented;
- when the task renders a visual interface, every declared screen and state was rendered and viewed at
  each declared device class, and the screen's declared Visual Focus owns the first view;
- no placeholder, stub, or `TODO` remains;
- the build and boot still work;
- user-facing copy reads as human-written.

A phase is done when its gate task passes and the phase issue closes.

## Verification

A phase is verified after all its tasks are done.

Inputs: the phase's tasks, `.contracts/`, the acceptance criteria those issues name, the parent phase's
Specification Slice, the quality bar in `nfr.md`, the nearest `AGENTS.md` for each area the phase
touched, and the commands in this file.

1. Build the deliverable the way it ships and boot it. A green suite is not proof it runs; the build
   and the boot are. On failure, report the log.
2. Run the full suite, not the slice.
3. Write the integration, end-to-end, and acceptance tests the criteria require. Unit tests belong to
   the implementers; do not duplicate them.
4. Verify behavior against the criteria and contracts.
5. Verify screen completeness: confirm that all declared screen states (empty, loading, filtered,
   error, submitting, success) are implemented and functional rather than stubbed.
6. Verify appearance through the Browse MCP browser: start `npm run dev:ui`, open the app, and walk
   every declared screen and state at Desktop. Snapshot the screen, exercise its primary action and
   keyboard path, and read the console and network log; a console error, failed request, trapped
   focus, or stubbed state fails the gate. Capture a screenshot per state and judge each against the
   screen's declared Visual Focus, the `src/ui` composition and craft rules, and the design character
   in `branding.md`. Report what reads wrong — hierarchy, spacing, type, colour, depth, overflow, or a
   missing state treatment — with the screen and state.
7. Verify telemetry: confirm that the product events `architecture.md` declares fire with schema-valid
   payloads during user flows.
8. Verify quantitative NFRs: test permission enforcement, rate limits, redaction, and latency budgets
   from `nfr.md`.
9. Run the golden set against the pinned model, compute each metric, and compare it to its `NFR-###`.
   Report the metric, sample size, pass rate, and failing cases.
10. Treat placeholders, stubs, `TODO`s, and "just for now" shortcuts as Definition-of-Done failures.
11. Report each failure with file/line and expected vs actual. Never fix it.

Write only test files and test configuration; feature code is read-only. Never tune a threshold or
the evaluation set to make a run pass. Never disable the build check to reach a green gate. If a
requirement has no acceptance criterion, report a doc gap; do not invent the test. Behaviour is
verified by tests; appearance is verified in the rendered app through Browse MCP, outside CI. Judge
appearance against the stated criteria, not taste. A verifier who cannot start the app or connect the
browser reports the environment failure and does not pass the gate.

## Git and GitHub

- `main` is protected. Work on a short-lived branch and open a PR.
- Branch naming: `<class>/<issue-number>-<slug>` where `<class>` matches the task class (`implement`, `fix`, `refactor`, `verify`, `spec`, `asset`, `chore`), `<issue-number>` is the GitHub issue number without `#`, and `<slug>` is a short kebab-case description or spec anchor (e.g. `implement/12-feat-001-auth`, `fix/45-session-ttl`, `verify/60-phase-0-gate`).
- Conventional Commits. Commits link the spec and the issue: cite the anchor the map defines (e.g.
  `Implements: FEAT-###`) and `Fixes #<n>`.
- Commit only the paths the issue owns. Never `git add -A`.
- A PR carries the issue number, the `C-###` it conforms to, and the checks run.
- A phase issue closes only after its gate task passes.
- Sub-issues and dependencies need GitHub CLI 2.94.0 or newer: `--parent`, `--add-sub-issue`, and
  `--blocked-by`.

## Decisions

`.decisions/ADR-###-<slug>.md`, one decision per file, append-only. A decision records the choice,
the reason, and the consequences. Supersede a decision with a new file; never rewrite an accepted
one.

## Commands

| Purpose | Command | Runner |
|---|---|---|
| Install dependencies | `npm ci` | npm |
| Dev (Forge tunnel + UI dev server) | `npm run dev` | Forge CLI + Vite |
| UI dev server only | `npm run dev:ui` | Vite |
| Build | `npm run build` | Vite + `tsc` |
| Typecheck | `npm run typecheck` | `tsc` |
| Unit tests | `npm test` | Vitest |
| Lint | `npm run lint` | ESLint |
| Format check | `npm run format:check` | Prettier |
| SQL lint | `npm run lint:sql` | SQL linter |
| Migration validation | `npm run validate:migrations` | Node |
| Model evaluation | `npm run eval` | Node harness in `evals/` |
| Deploy to a dev site | `forge deploy` | Forge CLI |
| Install on a site | `forge install` | Forge CLI |
| Upgrade an installation | `forge install --upgrade` | Forge CLI |

## Boundaries

- Never write under the specification path from an implementation task. `docs/` is a read-only submodule.
- Never invent a requirement. A missing answer is a doc gap.
- Never log or commit secrets, tokens, or unmasked identity.
- Never tune a test, threshold, or evaluation set to make a run pass.
- Never add a markdown document where inline documentation is enough.
- In durable code comments and tests, cite the spec anchors (`FEAT-###`, `NFR-###`) or `C-###`.
  Commits and PRs link the spec and the GitHub issue.
