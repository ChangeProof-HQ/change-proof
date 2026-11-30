# ADR-002: Public application repository with a private specification submodule

- Status: Accepted
- Date: 2026-11-30

## Context

ChangeProof-HQ wants the application repository to be public while the product specification stays
private. The specification contains market analysis, personas, pricing assumptions, and regulatory
positioning that the team does not want to publish. The build workflow also requires every coding
agent to read the specification as its single source of truth.

## Decision

Two repositories under the `ChangeProof-HQ` organization:

- `change-proof` (public) holds the application, coordination files, contracts, assets, and decisions.
- `change-proof-docs` (private) holds the specification at its root, with `ChangeProof/` as the
  product folder. It is mounted at `docs/` in the application repository as a git submodule.

The application repository records the submodule pointer. A specification change commits in
`change-proof-docs`; the pointer bump is a separate pull request in `change-proof`.

## Consequences

- Public cloners can build the application but cannot fetch `docs/`; the submodule pointer is the
  privacy boundary.
- Specification reads and `spec` tasks require access to the private repository.
- CI that needs the specification must authenticate to the private repository; CI that only builds
  and tests the app does not need it.
- Coordination files in the application repository point at `docs/ChangeProof/` and never copy its
  content, so the private specification cannot leak through the public repository.
- A specification change and the code that follows it land as two commits in two repositories, linked
  by the issue and the pointer bump.
