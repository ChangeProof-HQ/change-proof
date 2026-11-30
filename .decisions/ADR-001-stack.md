# ADR-001: Technology stack and platform choices

- Status: Accepted
- Date: 2026-11-30

## Context

The specification defines ChangeProof as a Forge app for Jira Cloud and Confluence Cloud that runs
inside the customer's Atlassian site, stores records in Forge SQL, traverses the Teamwork Graph, and
exposes a Rovo agent and read-only MCP tools. The stack had to satisfy `architecture.md`, `nfr.md`,
and the product's dense, keyboard-driven review screens without introducing a second hosting surface.

## Decision

The following stack and platform choices are adopted:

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
| Tests | Vitest and Testing Library for units; Playwright for end-to-end | current |
| Lint / format | ESLint 9 flat config; Prettier | current |
| CI | GitHub Actions | current |

Custom UI is chosen over Forge UI Kit because the impact register is a dense, 20-column table with
arrow-key row navigation, a custom coverage bar, and branding tokens that the UI Kit cannot express
without fighting its abstractions. The app still consumes Atlassian design tokens and host context,
so it stays visually native inside Jira and Confluence.

A single root package keeps the Forge manifest, resolvers, UI, and migrations in one deployment unit,
which is what `forge deploy` expects. The model evaluation harness lives in the same repository but
runs outside the Forge runtime.

## Consequences

- Toolchains and package manifests are bootstrapped and pinned during Phase 0 (Foundation).
- Commands defined for build, test, and verification are wired into package scripts and CI.
- Code written in subsequent roadmap phases must conform to these platform choices.
- The Forge runtime constrains function duration and memory; long scans and packet builds must be
  asynchronous and chunked, as `architecture.md` requires.
- Forge SQL migrations are applied on deploy and are forward-only; a correction is a new migration.
- The app cannot use arbitrary npm packages that exceed the Forge bundle or runtime limits; Phase 0
  validates the bundle and the deployment.
