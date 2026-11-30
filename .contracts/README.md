# Contracts

The frozen boundaries between parties: client and server, service and service, producer and consumer,
package and its consumers. `docs/ChangeProof/` owns the specification and its entities; this directory
owns the wire shape — methods, paths, auth, status codes, error payloads, and guarantees.

One interface, one file, named with its contract ID, a kebab-case slug, and the profile's extension.
The format is the profile for that surface. This directory carries only the surfaces this product
ships; a surface the product does not declare has no row, no folder, and no tooling here. `AGENTS.md`
carries the profile rules, the lifecycle, and the conformance commands for those surfaces.

| Surface | Profile | Files |
|---|---|---|
| MCP tools | Library | `lib/C-001-mcp-tools.md` |

`schemas/` holds the entity schemas emitted from `docs/ChangeProof/schema.md`. They are generated:
regenerate with `scaffold.mjs entities --emit` and never edit one by hand.

## Contract index

| ID | Interface | Boundary | Entities | File |
|---|---|---|---|---|
| C-001 | MCP impact tools | External MCP client and Rovo Studio agent to ChangeProof Agent and MCP Layer | ChangeRecord, ImpactArtifact, CoverageRun, CoverageGap | [lib/C-001-mcp-tools.md](lib/C-001-mcp-tools.md) |
