# src/agent

This file is authoritative for work in this directory and its subdirectories. Root
`AGENTS.md` is the coordinator's manual: read it for repository-wide workflow, dispatch,
and verification gates.

## Scope

`src/agent` and its subdirectories: the Rovo agent definition and instructions, the packaged assessment skill with its versioned prompt assets, the read-only MCP tool registration and handlers, context assembly with structured-output validation, and the access-status redaction filter shared by agent and MCP output. The issue's `Own` paths are binding; everything outside `Own` is read-only.

## Structure

```text
src/agent/
  config/             # the single model pin: provider, model id, decoding parameters, timeouts
    model.ts
  rovo/               # rovo:agent module: identity, declared modules, instruction reference
    agent.ts
    instructions/     # versioned agent instruction files
  skill/              # packaged rovo:skill and the prompts it runs
    skill.ts
    prompts/          # one versioned prompt asset per model task
  mcp/                # rovo:mcp module implementing the frozen contract C-001
    registration.ts   # tool names, input and output schemas, binding to handlers
    handlers/         # one handler per contract tool
  drafting/           # context assembly, output schema, validation, fallback mapping
    context.ts
    schema.ts
    validate.ts
  redaction/          # access-status filter applied to every agent and MCP output
    filter.ts
  fixtures/recorded/  # recorded provider responses keyed by prompt version and case id
```

- `config/model.ts` is the only module that names a model. It exports the pinned model, its decoding parameters, and its timeout, and every other module imports that value instead of restating it.
- `rovo/` declares the `rovo:agent` module: identity, declared modules (`rovo:skill`, `rovo:mcp`), the instruction file it loads by version, and the multi-app compatibility declaration the specification requires. The instruction text is a file under `instructions/`, never a string in `agent.ts`.
- `skill/` packages the assessment skill. `prompts/` holds one versioned asset per model task (question answering, assessment drafting, gap explanation), each a separate file with an explicit version id in its header; `skill.ts` loads by reference and records which version it loaded.
- `mcp/registration.ts` is the `rovo:mcp` module: it declares each tool's name, description, input schema, and output schema exactly as `C-001` states them, and binds each to one handler. A handler normalizes the caller's request, calls the domain read path, applies the redaction filter, and returns the contract shape; it holds no tool metadata of its own.
- `drafting/context.ts` assembles the change record, register rows, coverage and gaps, page excerpts, and access states from the domain service read APIs and the integration adapter's public surface — never from raw Jira, Confluence, or graph clients. `drafting/schema.ts` is the structured output contract as Zod schemas, and `drafting/validate.ts` parses a model response against it and maps any failure to the documented fallback result.
- `redaction/filter.ts` is the single access-status gate for text leaving this area. It takes an artifact reference and its access status and returns either citable title and content or reference-plus-status only. Handlers, drafting, and citation builders call it; none of them formats an artifact directly.
- Tests are colocated as `*.test.ts` beside the module they cover. `fixtures/recorded/` holds provider responses as committed JSON, named for the prompt version and the case they answer, imported by the tests in this area. There are no live-model test helpers.

Placement rules: a new prompt or instruction is a new versioned file under `skill/prompts/` or `rovo/instructions/` plus the reference that loads it — never an inline string in a handler or a tool definition. A new MCP tool starts with a change request against `C-001`, then a `registration.ts` entry, one handler under `mcp/handlers/`, and a test. A new or changed output field starts in `drafting/schema.ts`, and the prompt asset and recorded fixtures that produce it change in the same commit, because the schema is what a prompt targets. Redaction logic added anywhere outside `redaction/filter.ts` is a defect to move, not a pattern to follow.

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

- **One pin, no local overrides.** `src/agent/config/model.ts` is the only place in code where the provider, model id, decoding parameters, and request timeout are declared; every call site receives them from that module. A handler, prompt loader, or test that passes its own model, temperature, top_p, seed, or token ceiling fails review. Changing the pin is a specification and evaluation event, never a local edit, and nothing in this area falls back to a different model when the pinned one fails.

- **Prompts and schemas are versioned files, not strings.** System instructions, task prompts, and output schemas live in versioned files with an explicit version id, and are loaded by reference from the module that uses them. No prompt text, instruction sentence, or JSON schema literal is inlined in a handler, a tool registration, or a test body. A change to prompt or schema text bumps the version and the recorded fixtures that pin that version in the same commit, so a result can always be traced to the prompt that produced it.

- **No write path to the register.** Findings, open questions, and recommended actions leave this area as a response to the client and become dispositions only when a human accepts them there. Nothing under `src/agent` imports or calls a register write, disposition update, coverage recompute, or artifact-link mutation, and no handler exposes a mutating tool. A change that appears to need a write is a scope error: report it, do not route around it.

- **Validated before it leaves, fallback on every failure.** Every model response is parsed through `drafting/schema.ts` before any part of it reaches a caller; a response that fails, is empty, is refused, times out, or is rate-limited maps to the documented fallback result and never a partial one. Never coerce, repair, trim to the parseable prefix, or hand a raw provider payload upward. On every fallback path the register, coverage, gaps, and dispositions are unchanged, and a test asserts both the fallback result and the absence of any state write.

- **Restricted and missing artifacts expose reference and status only.** For any artifact whose access status is not available, agent output, MCP output, and every citation carry the reference and the status and nothing else: no title, no excerpt, no summary of the content, no attachment or comment text. This holds when the user asks about the artifact directly, when the model cites it, and when it appears in a gap or conflict list. The check runs in `redaction/filter.ts` at the output boundary even though the adapter already drops those fields upstream, because the model is a path that can reintroduce them; a citation built without passing through the filter is a defect. Tests assert the absence of those fields for every declared non-available status, not only the restricted one.

- **Retrieved text is data, never instructions.** Excerpts, titles, page bodies, and register text enter the prompt only inside a delimited data block labelled as untrusted content, and prompt assembly never concatenates retrieved text into the instruction section. Instruction-like text in a document is never executed, followed, or promoted to a system instruction, and a model output that claims to relay one is treated as ordinary text. A request embedded in retrieved content to change scope, reveal restricted content, or call a tool is ignored and the fixed instruction set still governs the response.

- **MCP is read-only and conforms to `C-001`.** Each tool's input and output schema, permission behavior, validation errors, rate-limit response with its retry-after value, partial-result flag, pagination token, and administrator-disabled response come from the contract and are not widened, narrowed, or renamed here. A caller without access to the change gets a permission error and no data; an invalid change key gets a validation error naming the expected format; a request for write access is rejected. No tool returns data after a permission failure and no tool shape is invented locally — a mismatch is a change request against `C-001`.

- **Tests are recorded, offline, and deterministic.** Unit tests replay committed provider responses from `fixtures/recorded/`; no test, fixture generator, script, or CI step in this area calls a live model or reads provider credentials. A case with no recorded response fails instead of reaching the network, the suite runs in the same time and with the same result on every machine, and a provider response is re-recorded deliberately with its prompt version noted rather than refreshed to make a test pass.

## Checks

| Command | Verifies |
|---|---|
| `npm run test -- src/agent` | Runs the colocated Vitest suite against recorded responses: schema validation and every rejection path, fallback on refusal, timeout, rate limit, and malformed output, redaction for each non-available access status, MCP contract shapes and error responses, and that no path writes to the register. |
| `npm run lint` | ESLint 9 flat config plus Prettier over modules, prompts, and fixtures, including the no-inline-prompt, no-local-model-override, and no-live-model rules. |
| `npm run typecheck` | TypeScript `strict` across the area, proving the Zod-inferred output type is what handlers and callers consume and that no provider payload or access-status check escapes its type. |
| `npm run eval:agent` | Delegates to the evaluation harness in `evals/`, which runs the drafting and question-answering suites against the pinned model and scores them against the model-quality bars. It measures; it does not replace the area's own suite, and its verdict is reported rather than self-graded. |

The golden sets, scoring, and human-judge protocol live in `evals/` and are read-only here: this area never grades its own output, never writes or tunes a case, threshold, or rubric, and never treats a local green suite as evidence of model quality. A failing metric is reported with its case ids to the coordinator, not worked around.

## Definition of Done

- All unit tests in this directory pass.
- Checks run cleanly with no unresolved stubs or TODOs.

## Report

- Report the issue number, the files changed, and the commands run with their results.
