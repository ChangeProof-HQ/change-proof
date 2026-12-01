# ADR-003: Browse MCP replaces Playwright for browser verification

- Status: Accepted
- Date: 2026-12-01

## Context

ADR-001 pinned Playwright for end-to-end tests, and phase 0 and phase 1 shipped Playwright suites that
booted the Custom UI, walked the routes, and audited keyboard access. The suites assert what only a
rendered app shows: the app shell, the empty-workbench state, route navigation, console cleanliness,
and focus order.

The product is a desk-based Forge app with one declared device class, Desktop. Its rendered surfaces
are verified once per phase, not on every commit, and the verification needs judgement that a scripted
assertion cannot supply: whether the screen's declared Visual Focus owns the first view, whether
hierarchy and spacing read right, and whether a state looks designed rather than stubbed.

The Browse MCP browser drives a real Chrome session: navigate, snapshot the accessibility tree, click,
fill, press keys, read the console and network log, and capture screenshots. It runs wherever the agent
runs, against the Vite dev server, with the app's Atlassian context available.

## Decision

Playwright is removed from the stack and from CI. Browser verification runs through the Browse MCP
browser against the running app:

- Unit and integration behaviour stays in Vitest and Testing Library and runs in CI.
- Rendered verification runs at the phase gate and on any task that changes a screen: the verifier
  starts the app, drives every declared screen and state at Desktop through Browse MCP, exercises the
  keyboard path, reads the console and network log, and captures a screenshot per state.
- `npm run test:e2e`, `playwright.config.ts`, the `e2e/` suites, and the CI browser job are removed.

This supersedes the Tests row of ADR-001.

## Consequences

- CI no longer boots a browser. The build, lint, format, typecheck, unit, SQL, and migration checks
  remain; a green CI run is not evidence that a screen renders.
- A phase gate is not complete without Browse MCP evidence: the screen list, each state checked, the
  console and network results, and the screenshots.
- Verification requires a connected browser session. A verifier that cannot open the app reports the
  environment failure rather than passing the gate.
- The accessibility pass is manual and keyboard-driven in the same session; the automated WCAG run
  from the removed Playwright suite is not replaced by an equivalent script.
- The Playwright suites remain in git history if an automated browser gate is reintroduced later.
