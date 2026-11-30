# ChangeProof

ChangeProof turns an engineering change into a traced impact assessment across affected documents,
tests, suppliers, and teams, and shows what the assessment did not cover. It is an Atlassian Forge
app for Jira Cloud and Confluence Cloud, with a Rovo impact agent and read-only MCP tools for external
engineering agents.

Phase and task state live in GitHub issues labeled `phase`.

## Repository layout

| Path | What it holds |
|---|---|
| `src/ui` | Custom UI client: screens, components, theme, bridge client |
| `src/resolvers` | Forge function layer: authentication, validation, routing, async dispatch |
| `src/services` | Domain services over Forge SQL: change and impact, coverage and packets, approvals and audit, configuration, notifications, analytics, scan |
| `src/integrations` | Jira, Confluence, Teamwork Graph, and readability probes |
| `src/agent` | Rovo agent, packaged skill, MCP tool implementations |
| `src/test` | Shared Vitest setup and Forge bridge mock |
| `migrations` | Forward-only Forge SQL migrations and their invariant suites |
| `evals` | Golden-set model quality harness |
| `tests` | Phase gate suites |
| `e2e` | Playwright end-to-end specs |
| `scripts` | Token generation and repository tooling |
| `.contracts` | Frozen MCP tool contract |
| `.assets` | Visual asset ledger and generated source assets |
| `.decisions` | Architecture decision records |
| `docs` | Private specification submodule |

## Documentation

- The specification lives in the private repository `ChangeProof-HQ/change-proof-docs`, mounted at
  `docs/`. Cloning this repository gives you the pointer; reading the specification requires access
  to that private repository.
- How work is planned, dispatched, and verified: [AGENTS.md](AGENTS.md).
- Why the stack and repository split look the way they do: [.decisions](.decisions).
- Interface contracts: [.contracts/README.md](.contracts/README.md).
- Visual asset ledger: [.assets/ASSETS.md](.assets/ASSETS.md).

## Running it

The commands are defined in [AGENTS.md](AGENTS.md#commands):

```bash
npm ci
npm run dev        # Forge tunnel plus the UI dev server
npm test
npm run lint
```

Deployment uses the Atlassian Forge CLI against a development site: `forge deploy` then
`forge install`.

## Contributing

Work on a short-lived branch, open a pull request against `main`, and link the GitHub issue and the
specification anchor the change implements. The full protocol is in [AGENTS.md](AGENTS.md).
