# src/ui

This file is authoritative for work in this directory and its subdirectories. Root
`AGENTS.md` is the coordinator's manual: read it for repository-wide workflow, dispatch,
and verification gates.

## Scope

`src/ui` and its subdirectories contain the ChangeProof Custom UI: the React client rendered inside
Jira and Confluence through `@forge/bridge`. It renders the screens specified under
`docs/ChangeProof/screens/`, consumes design tokens generated from `docs/ChangeProof/branding.md`,
and reaches the platform only through the Forge resolver layer. The issue's `Own` paths are binding;
everything outside `Own` is read-only.

## Structure

```text
src/ui/
  main.tsx                       # entry point: waits for the Forge view context, then mounts
  App.tsx                        # provider composition and route tree
  routes.tsx                     # the single route table; every screen route is declared here
  bootstrap/
    forge.ts                     # @forge/bridge bootstrap: view context, host theme, resize
    router.tsx                   # React Router v7 instance, isolated so tests can mount screens
  components/                    # shared UI, only when used by two or more features
    AppShell.tsx                 # navigation frame, product mark, page title, context line
    StatusBadge.tsx              # semantic tone plus label plus icon; never color alone
    CoverageBar.tsx              # track, fill, threshold marker, text label
    DataTableToolbar.tsx         # search, filter menu, export action
    EmptyState.tsx               # illustration, headline, body, single action
    icons.tsx                    # semantic icon map backed by Atlassian icons
    dialogs/
      ConfirmationDialog.tsx     # blocking confirmation with explicit confirm and cancel
      ApprovalForm.tsx           # role, comment, decision, submit and cancel
  features/
    impact-workspace/            # screen module, local components, local hooks, colocated tests
    change-workspace/
    ccb-packet/
    registry/
    audit-trail/
    settings/
  api/
    bridge.ts                    # the only module that calls @forge/bridge invoke
    client.ts                    # typed resolver endpoints; parses every response with Zod
    schemas.ts                   # request and response schemas with inferred types
    queries.ts                   # TanStack Query keys, options, and invalidation map
  hooks/
    useAppContext.ts             # host project, space, and user context
    useAnnounce.ts               # aria-live announcements for scan and async status
    useUrlFilters.ts             # read and write URL-owned search and filter state
  theme/
    tokens.css                   # generated from branding.md in Phase 0; read-only
    theme.ts                     # generated token names and typings; read-only
    ThemeProvider.tsx            # applies tokens and follows host theme changes
  lib/
    format.ts                    # dates, percentages, and issue keys, locale-aware
  test/
    setup.ts                     # Vitest and Testing Library setup, bridge mock
```

Routes mirror `docs/ChangeProof/screens.md`; that document owns each path, its components, and its
states. Never add, rename, or remove a route without a specification change.

| Route | Screen module |
|---|---|
| `/` | `features/impact-workspace/ImpactWorkspace.tsx` |
| `/changes/:issueKey` | `features/change-workspace/ChangeWorkspace.tsx` |
| `/changes/:issueKey/packet` | `features/ccb-packet/CcbPacket.tsx` |
| `/registry` | `features/registry/Registry.tsx` |
| `/audit` | `features/audit-trail/AuditTrail.tsx` |
| `/settings` | `features/settings/Settings.tsx` |

Every route renders inside `AppShell`. Components are `PascalCase.tsx`, hooks are `useThing.ts`, and
other modules are kebab-case. Tests sit beside the unit they cover as `*.test.tsx` or `*.test.ts`.

Placement rules:

- **New screen:** the screen doc exists first. Then add one folder under `features/` named for the
  screen, mount it in `routes.tsx`, and reuse the shared shell. Screen-specific components, hooks, and
  tests stay inside that folder.
- **New shared component:** promote to `components/` only when `screens.md` names it in the component
  library or a second feature needs it. Otherwise keep it local to the feature; never fork a shared
  component into a feature.
- **New token:** tokens are generated from `docs/ChangeProof/branding.md`, never authored here. Edit
  neither `theme/tokens.css` nor `theme/theme.ts`; a missing token is a doc gap, not a local value.
- **New endpoint:** add the Zod schema in `api/schemas.ts`, the typed call in `api/client.ts`, and the
  query or mutation options in `api/queries.ts`. Components never call `invoke` directly.
- **New cross-screen behavior:** a shared hook in `hooks/`; behavior used by one screen stays in that
  feature folder.

Server state belongs to TanStack Query; navigation and filter state belong to the URL; component
state is only ephemeral UI state such as an open drawer or an uncommitted input. Do not duplicate
server data into component state or a second store.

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

1. **Tokens are the only styling vocabulary.** Every color, space, type size, radius, shadow, and
   control size comes from the generated theme: CSS uses `var(--token-name)`, TypeScript reads token
   names from `theme/theme.ts`. No hex, `rgb()`, `hsl()`, pixel, rem, or duration literal appears at a
   call site, and no component defines a local token. Icons come from the Atlassian set through
   `components/icons.tsx`, never as glyph characters or inline SVG art. A value the theme lacks is a
   doc gap against `branding.md`, not an inline style.

2. **Every surface renders all six states.** Each screen, drawer, table, and modal implements its
   declared initial or empty, loading or skeleton, success, validation error, network or offline
   failure, and submitting or disabled branches exactly as its screen doc states. Each branch has a
   rendered path and a test; null-render fallbacks and unimplemented branches are defects, not open
   work. Offline blocks writes, keeps form state, and shows the banner; a failed request preserves the
   current view and offers Retry. Restricted or missing artifacts still render their access badge and
   gap link, never a blank row.

3. **Accessibility is a release gate.** WCAG 2.2 Level AA (NFR-031): every action is keyboard
   reachable and operable; the impact register supports arrow-key row navigation with a visible focus
   row; focus is visible on every interactive element and never moves without intent; dialogs trap
   focus and restore it to the trigger on close. Status is carried by label and icon as well as tone.
   Scan progress and asynchronous outcomes announce through the `aria-live` region, and tables expose
   row and column headers. A keyboard-only pass over each screen is part of review.

4. **The URL owns filter state.** Search terms and filters that screen docs or feature criteria require
   to survive reload, deep link, or back and forward are read from and written to the route with
   `useSearchParams`; no component-local mirror exists. Pasting the URL and using browser history
   reproduce the same filtered view, and clearing filters returns the unfiltered URL rather than an
   empty local state. Ephemeral state that the spec does not place in the URL stays local.

5. **One door to the platform; unreadable content never crosses it.** Components and hooks import
   neither `@forge/api` nor `@forge/sql` nor any Atlassian API client, and issue no direct network
   requests to Jira or Confluence. Reads and writes go through `api/client.ts` into `api/bridge.ts`;
   every response is parsed with its Zod schema before use, and permission outcomes are displayed, not
   decided, in the client. Artifacts whose access status is restricted or missing render their
   reference and badge only: title, content, excerpt, and evidence text never reach the DOM, a
   `title` attribute, a log, or a cache key (NFR-034, FEAT-002, FEAT-004).

6. **Writes are server-confirmed.** Disposition, severity, owner, gap resolution, approvals and
   rejections, and settings saves never update the visible record, coverage, gap list, or packet
   optimistically. The control enters its submitting or disabled state, the mutation waits for the
   resolver result, and only a confirmed response updates cache and view. On failure the previous
   value remains and the error renders inline with Retry. A packet or approval action that the screen
   doc marks blocking stays blocking until the platform confirms.

7. **Composition follows the screen's declared focus; a green build is not the bar.** The screen file
   states requirements, not a layout. Compose hierarchy, spacing, type, and colour so the screen's
   `Visual Focus` owns the first view and every other component is quieter; a stack of the Components
   table in order is not the screen. Apply the design character and device posture `branding.md`
   states and refuse what it rules out: one dominant element, space and type from the generated
   scales, elevation from the token shadows, fewer borders, and no element stretched to fill. Review
   craft on the rendered screen at its declared device class, and fix what reads weak — hierarchy,
   spacing, contrast, overflow, or a broken state treatment — before reporting complete.

## Checks

- `npm run dev:ui` — boots the Vite dev server and renders the Custom UI against a tunneled resolver;
  confirms entry bootstrap, route rendering, and host theme application.
- `npm run test -- src/ui` — Vitest and Testing Library over the colocated suite: every declared state
  branch, keyboard and focus behavior, restricted-artifact redaction, URL-owned filters, and bridge
  response parsing with Zod, including malformed and failed responses.
- `npm run lint` — ESLint 9 flat config over the tree; fails on unresolved imports, React hooks
  violations, and unused exports.
- `npm run typecheck` — TypeScript strict over the tree; fails on implicit `any`, mismatched bridge
  payload types, and props that disagree with their Zod-inferred types.
- Browse MCP against the running app — the rendered pass over the built UI: every route and declared
  state at Desktop, the keyboard-only path, restricted-artifact redaction, URL-owned filters, scan
  progress, and the offline write block, with a clean console and network log and a screenshot per
  state. This pass is the browser verification; it does not run in CI.

## Definition of Done

- All unit tests in this directory pass.
- Checks run cleanly with no unresolved stubs or TODOs.
- Every declared screen and state was rendered and viewed at its declared device class; the screen's
  `Visual Focus` owns the first view.

## Report

- Report the issue number, the files changed, and the commands run with their results.
