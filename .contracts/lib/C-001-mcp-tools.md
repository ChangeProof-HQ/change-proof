---
id: C-001
status: frozen
surface: MCP tools
entities: [ChangeRecord, ImpactArtifact, CoverageRun, CoverageGap]
---

# C-001 — MCP impact tools

**Surface:** MCP tools (read-only)
**Producer:** ChangeProof Agent and MCP Layer
**Consumers:** External MCP clients and Rovo Studio agents authorized by the customer
**Owning area:** `src/agent`
**Specification:** `docs/ChangeProof/features/FEAT-007.md`, `docs/ChangeProof/architecture.md`

## 1. Purpose

ChangeProof exposes the result of its impact scan to agents outside the app. This contract fixes the
tool names, the input and output shapes, the transport, the permission and redaction guarantees,
pagination, error and rate-limit behavior, and the read-only guarantee. It does not describe how the
tools are implemented.

Two tools cover the declared surface. `get_change_impact` returns one change and its impact register.
`get_coverage` returns the coverage statement for one change and its open gaps.

## 2. Parties and boundary

- **Producer:** the Agent and MCP Layer inside the ChangeProof Forge app.
- **Consumer:** any MCP client the customer authorizes, including Rovo Studio agents.
- **Boundary:** the MCP tool interface. Calls made inside the app between the client UI and Forge
  resolvers are not part of this contract.

## 3. Transport

- **Protocol:** MCP over JSON-RPC 2.0, exposed through the Forge `rovo:mcp` module.
- **Revision:** negotiated during `initialize`. The app follows the MCP revision supported by the
  deployed Forge module.
- **Capabilities:** the server advertises `tools` only, with no resources or prompts. It does not use
  client sampling, roots, or elicitation.
- **Methods:** `initialize`, `tools/list`, `tools/call`, and the standard `notifications/initialized`
  notification.
- **Session model:** stateless per call. No subscriptions, streaming, or server-initiated
  notifications.
- **Catalogue:** `tools/list` returns both tool definitions in one page. The catalogue is static for a
  deployed app version.
- **Success result:** one `content` text block carrying a short human-readable summary, plus the JSON
  payload in `structuredContent`. The summary carries counts and identifiers only; it never contains a
  withheld title or content.
- **Failure result:** `isError: true` with the error object in `structuredContent.error`, as specified
  in section 10.
- **Tool definitions:** each declares `inputSchema` with `additionalProperties: false`, and publishes
  `outputSchema` where the negotiated revision supports it. The output shape is the one specified here.
- **Annotations:** each tool declares `readOnlyHint: true`, `destructiveHint: false`,
  `idempotentHint: true`, and `openWorldHint: false`.

## 4. Authentication, enablement, and permissions

- **Identity.** Every call executes as the authenticated Atlassian user behind the MCP connection. The
  app holds no separate credentials and accepts none in tool arguments. An unauthenticated connection
  is refused before tool discovery.
- **Enablement.** External MCP exposure is off by default. A site administrator enables it through
  `AppConfig.mcpEnabled`. The tool catalogue remains listable so a client can display the disabled
  state; every call fails with the disabled error in section 10.
- **Graph consent.** Organization administrator consent for Teamwork Graph scopes is separate from
  tool authorization. Missing consent or a missing scope affects scan completeness, not whether a tool
  may run.
- **Authorization.** Deny by default. A caller may read a change only when the Atlassian identity can
  read the change's Jira issue. A caller without that access receives the permission error and no data.
- **Redaction is not permission.** The requesting user's access never widens an artifact row. Any
  artifact whose recorded `accessStatus` is not `available` is redacted for every caller, including
  site and organization administrators.
- **Caller readability.** A row is returned in full only when the recorded `accessStatus` is
  `available` and the requesting user can read the artifact. If the caller's readability is narrower
  than the record, the tool returns the redacted projection. The row shape, not the recorded status
  alone, is the signal that content was withheld.
- **No privileged consumer.** External MCP clients and Rovo Studio agents follow the same rules.

## 5. Tool: get_change_impact

### 5.1 Purpose

Return one change and the impact register recorded for it: every linked artifact, with its
relationships, access status, and disposition where the artifact is readable.

### 5.2 Input

| Argument | Required | Shape | Source |
|---|---|---|---|
| `changeKey` | yes | A Jira issue key, validated against `.contracts/schemas/ChangeRecord.json#/properties/jiraIssueKey`. The schema is authoritative for its type, pattern, and maximum length. | `ChangeRecord.jiraIssueKey` |
| `pageToken` | no | Opaque cursor returned as `pageInfo.nextPageToken` by an earlier call. | Transport-only |

An input object carrying a property other than these two is rejected as a protocol error; see section
10.2.

### 5.3 Output

| Field | Meaning |
|---|---|
| `change` | The complete `ChangeRecord` object defined by `.contracts/schemas/ChangeRecord.json`. |
| `artifacts` | The page of impact rows. An `available` row is the complete `ImpactArtifact` object defined by `.contracts/schemas/ImpactArtifact.json`; a row in any other access state is the redacted projection in section 7. |
| `citations` | One entry per row in this page. Each entry carries `id`, copied from the row's `id`, and `ref`, copied from the row's `artifactRef`. Transport-only envelope. |
| `partial` | Boolean. True when the data behind the response is incomplete; see section 9. |
| `partialReason` | Null, or a short content-free explanation when `partial` is true. Transport-only. |
| `pageInfo` | `returned` is the count of rows on the page; `nextPageToken` is the cursor for the next page, or null. Transport-only. |

### 5.4 Guarantees

- The change summary and the artifact page are returned together in one successful response.
- Every artifact recorded against the change appears on exactly one page for a fixed dataset, including
  artifacts in every non-available access state.
- The tool reads the stored register. It never starts, resumes, or advances a scan.
- The change summary is the permission-gated `ChangeRecord`. The artifact rows follow section 7
  regardless of the caller's access to the source system.

## 6. Tool: get_coverage

### 6.1 Purpose

Return the coverage statement for one change: the current coverage percentage, the required threshold,
the coverage status, the last scan time, the latest run, and the open gaps that weaken the statement.

### 6.2 Input

| Argument | Required | Shape | Source |
|---|---|---|---|
| `changeKey` | yes | A Jira issue key, validated against `.contracts/schemas/ChangeRecord.json#/properties/jiraIssueKey`. The schema is authoritative for its type, pattern, and maximum length. | `ChangeRecord.jiraIssueKey` |
| `pageToken` | no | Opaque cursor returned as `pageInfo.nextPageToken` by an earlier call. | Transport-only |

An input object carrying a property other than these two is rejected as a protocol error; see section
10.2.

### 6.3 Output

| Field | Meaning |
|---|---|
| `changeId` | `ChangeRecord.id`. |
| `changeKey` | `ChangeRecord.jiraIssueKey`. |
| `coveragePercent` | `ChangeRecord.coveragePercent`. Absent when no coverage has been computed for the change; never fabricated as zero. |
| `coverageThreshold` | `AppConfig.coverageThreshold` from `.contracts/schemas/AppConfig.json#/properties/coverageThreshold`. |
| `coverageStatus` | `ChangeRecord.coverageStatus`, with the states defined by that schema. |
| `lastScanAt` | `ChangeRecord.lastScanAt`. Absent when no scan has completed. |
| `latestRun` | The most recent `CoverageRun` for the change by `createdAt`, with `id` as the tie-break, as the complete object defined by `.contracts/schemas/CoverageRun.json`. Null when no run exists. |
| `gaps` | The page of `CoverageGap` objects for the change whose `status` is `open`, as defined by `.contracts/schemas/CoverageGap.json`. Gaps in any other status are outside this tool. |
| `citations` | One entry per gap on this page that carries an `artifactRef`. Each entry carries `id`, copied from the gap's `id`, and `ref`, copied from the gap's `artifactRef`. Transport-only envelope. |
| `partial` | Boolean. True when the data behind the response is incomplete; see section 9. |
| `partialReason` | Null, or a short content-free explanation when `partial` is true. Transport-only. |
| `pageInfo` | `returned` is the count of rows on the page; `nextPageToken` is the cursor for the next page, or null. Transport-only. |

### 6.4 Guarantees

- A change with no run at all is a success, not an error: `coverageStatus` is `not_started`,
  `latestRun` is null, `gaps` is empty, and `coveragePercent` and `lastScanAt` are absent.
- `coveragePercent` and the gap set are computed from stored records. Model output never changes them.
  The change record is authoritative for the current statement; `latestRun` carries run-level detail.
- Only artifacts with `accessStatus` equal to `available` and an explicit disposition can raise
  coverage. Non-available artifacts stay in the denominator and appear as gaps.
- The tool reads the latest stored run. It never starts a scan or generates a packet.

## 7. Impact artifact projection and redaction

An `available` artifact row is the complete `ImpactArtifact` object from
`.contracts/schemas/ImpactArtifact.json`, with every property unchanged, only when the requesting user
can read the artifact as well.

Every other case produces a redacted row. The projection keeps only the row identity, the reference,
and the access-status record, with exactly these properties:

- `id`
- `changeId`
- `artifactType`
- `artifactRef`
- `accessStatus`
- `accessStatusCheckedAt`
- `accessStatusSource`
- `accessStatusContext`

No other property is present on a redacted row. In particular, `title`, `relationships`,
`disposition`, `severity`, `ownerId`, `requiredAction`, `evidenceUrl`, `rationale`, `decidedBy`,
`decidedAt`, `lastVerifiedAt`, `source`, `createdAt`, and `updatedAt` are absent.

A row redacted only because the requesting user cannot read an otherwise `available` artifact keeps
the recorded `accessStatus`. The redacted shape is the withholding signal; clients do not infer
content from the recorded status alone.

The guarantee is absolute:

- Redaction happens before serialization and applies identically to `structuredContent` and to the
  `content` text summary.
- Only an `available` row that the requesting user can read is unredacted. Every other case, whether
  driven by the recorded status or by the caller's readability, takes the redacted projection.
- The `artifactRef` is returned because it is the reference the register already holds. No title,
  excerpt, body, label, or other content from Jira, Confluence, or an external source is ever attached
  to a redacted row.
- No caller role, elevation, or administrator flag lifts the rule.
- A citation for a redacted row carries the row reference only, never a title.
- Identity properties that do appear on an available row are returned as the Atlassian account IDs the
  schema defines. The tools never resolve an account ID to a display name, email address, or profile.

## 8. Pagination

- The page size is 100 rows for both artifacts and gaps. This matches the 100-artifact page measured in
  NFR-009.
- A request carries `pageToken` when continuing. A response carries the next cursor in
  `pageInfo.nextPageToken`, or null on the last page.
- A token is opaque, single-purpose, and bound to the tool and the change it was issued for. Reusing it
  with another tool or change is rejected.
- Rows use a stable ordering of `createdAt` ascending, then `id` ascending. A token is a cursor into
  that ordering, not a snapshot; a record written between calls may be missed or repeated.
- A token the server cannot resolve is rejected with JSON-RPC `-32602`; the client restarts without a
  token.
- The response never returns more than 100 rows in one page, and never truncates silently: a further
  page is always signalled by a non-null `nextPageToken`.

## 9. Partial results

- `partial` is false by default.
- It is true when the latest `CoverageRun` has status `partial`, or when a traversal needed to build
  the current response did not complete, for example a Teamwork Graph query missing a required scope.
- A partial response still returns the stored rows and any available coverage values. It never
  substitutes for an error and is never returned together with a rate-limit error.
- `partialReason` explains the incompleteness without artifact content, for example that a graph
  traversal did not complete.
- The coverage percentage and gap list are not adjusted by the flag. The consumer decides whether a
  partial assessment is usable.

## 10. Errors and rate limits

### 10.1 Two error layers

Protocol failures use a JSON-RPC error response and execute no tool. Expected failures inside a valid
tool call use a tool execution result with `isError: true`, a text block carrying the human message,
and the error object in `structuredContent.error`.

### 10.2 Protocol errors

| Condition | JSON-RPC code |
|---|---|
| Malformed request or invalid JSON-RPC envelope | `-32600` |
| Unknown method or undeclared tool name, including any write-shaped tool name | `-32601` |
| Undeclared argument, wrong argument type, unresolvable page token, or a value outside a referenced enum | `-32602` |
| Unexpected server fault before a tool result can be formed | `-32603` |

### 10.3 Tool errors

| Code | Equivalent status | Message | Extra fields |
|---|---|---|---|
| `mcp_disabled` | 403 | `Disabled by administrator.` | none |
| `invalid_change_key` | 400 | `Change key must be an uppercase Jira issue key in the form PROJECT-123.` | `field`, `expected` |
| `change_not_found` | 404 | `Change not found.` | none |
| `permission_denied` | 403 | `You do not have permission to view this change.` | none |
| `rate_limited` | 429 | `Rate limit exceeded. Retry after 30 seconds.` | `retryAfterSeconds` |
| `internal_error` | 500 | `ChangeProof could not complete the request.` | none |

Every error object also carries `correlationId`. The table lists only the code-specific fields.

The equivalent status is the semantic status used in logs and client display, for parity with
NFR-023's 429 requirement. MCP is JSON-RPC, so it is not an HTTP status on the wire.

- `invalid_change_key` carries `field` set to `changeKey` and `expected` set to the `pattern` value from
  `.contracts/schemas/ChangeRecord.json#/properties/jiraIssueKey`, so the client can show the accepted
  format without the contract restating it.
- `rate_limited` carries `retryAfterSeconds`, a positive integer. It carries no partial data.
- `internal_error` is the case where the correlation ID matters most. Every error carries
  `correlationId`, so a failed call can be matched to the app's structured logs.

A tool error result is shaped as follows. The message text and `error.message` are identical.

```json
{
  "content": [
    {
      "type": "text",
      "text": "Rate limit exceeded. Retry after 30 seconds."
    }
  ],
  "isError": true,
  "structuredContent": {
    "error": {
      "code": "rate_limited",
      "message": "Rate limit exceeded. Retry after 30 seconds.",
      "retryAfterSeconds": 30,
      "correlationId": "0f4c2a7e-5b1d-4f7a-9c2e-6d8b3a1f0c94"
    }
  }
}
```

### 10.4 No data on failure

On any tool error, `structuredContent` contains `error` only. No `change`, `artifacts`, `gaps`,
`citations`, `pageInfo`, `partial`, or `partialReason` accompanies an error. No cached or stale row is
attached to a failure.

### 10.5 Precedence

After transport authentication and request validation, the checks run in this order:

1. Installation enablement: disabled returns `mcp_disabled` for every tool call, even with an otherwise
   invalid change key.
2. Semantic input validation: an invalid change key returns `invalid_change_key`.
3. Rate limit: an exhausted limit returns `rate_limited`.
4. Change resolution: a key with no current change returns `change_not_found`.
5. Authorization: a change the caller cannot read returns `permission_denied`.

A deleted change is not a current change. A change whose Jira issue was deleted returns
`change_not_found` even when an app record remains for retention, and no stale artifact, gap, or
coverage data is returned.

### 10.6 Rate limits

- Limits apply per user and per installation, as NFR-023 requires for MCP calls.
- The threshold is installation configuration. This contract fixes the response shape, not a numeric
  limit.
- An upstream Atlassian throttle is retried inside the app with backoff. Only an exhausted limit
  surfaces to the caller, as `rate_limited`.
- A rate-limited call returns no partial result.

## 11. Read-only guarantee

- The surface publishes exactly two tools: `get_change_impact` and `get_coverage`.
- No tool creates, updates, deletes, resolves, accepts, approves, issues, generates, exports, or scans
  anything.
- No input property maps to a mutation. Every `inputSchema` sets `additionalProperties: false`.
- A `tools/call` naming any other tool, including a write-shaped name, returns JSON-RPC `-32601` and
  executes nothing. An undeclared argument returns `-32602` and executes nothing. Both rejections state
  that the surface is read-only.
- No tool changes a customer record or starts a scan. The MCP layer is not a write path to the
  register.
- The read-only annotations in section 3 restate the guarantee to the client.

## 12. Entity sources

Entity property names come from the generated schemas. Their types, enums, formats, and constraints
are not redefined here; the schemas are authoritative.

| Entity | Schema | Used by |
|---|---|---|
| `ChangeRecord` | `.contracts/schemas/ChangeRecord.json` | Both tools: change summary, key validation, coverage fields, change identity. |
| `ImpactArtifact` | `.contracts/schemas/ImpactArtifact.json` | `get_change_impact`: artifact rows and redacted projection. |
| `CoverageRun` | `.contracts/schemas/CoverageRun.json` | `get_coverage`: latest run and partial state. |
| `CoverageGap` | `.contracts/schemas/CoverageGap.json` | `get_coverage`: open gaps. |

The surface also reads two configuration scalars from the `AppConfig` singleton: `mcpEnabled` for
installation enablement in section 4, and `coverageThreshold` in
`.contracts/schemas/AppConfig.json#/properties/coverageThreshold` for the coverage response. Both are
values on the installation singleton, not records the tools project as rows.

## 13. FEAT-007 acceptance trace

| FEAT-007 criterion | Contract guarantee |
|---|---|
| A connected client calls the change impact tool with a change key and receives the change summary and the artifact list. | Section 5.3 returns `change` and `artifacts` in one response. |
| A coverage request returns coverage percent, threshold, gaps, and last scan time. | Section 6.3 returns `coveragePercent`, `coverageThreshold`, `gaps`, and `lastScanAt`. |
| A restricted or missing artifact returns its reference and `accessStatus` with no title or content. | Section 7 returns the redacted projection: reference, access state, identifiers, and check metadata only. |
| A user without access to the change receives a permission error and no data. | Section 10.3 `permission_denied`; section 10.4 removes all data fields. |
| An invalid change key returns a validation error with the expected format. | Section 10.3 `invalid_change_key` carries `field` and `expected`. |
| An administrator has disabled MCP, so every tool returns `Disabled by administrator.` | Section 10.3 `mcp_disabled` uses that exact message; section 10.5 gives it precedence. |
| A rate limit returns a retry-after value instead of a partial result. | Section 10.3 `rate_limited` carries `retryAfterSeconds`; section 10.4 returns no data; section 9 forbids a partial result. |
| Teamwork Graph unavailability returns partial results with a `partial` flag. | Section 9 sets `partial` and `partialReason` while still returning stored rows. |
| A register above 100 artifacts is paginated with a next-page token. | Section 8 fixes a 100-row page and `pageInfo.nextPageToken`. |
| A tool call that asks for write access is rejected because every tool is read-only. | Section 11 rejects undeclared tools and arguments and states the read-only guarantee. |
| A deleted change returns not found and no stale data. | Section 10.5 returns `change_not_found` with no stale rows. |
| A restricted artifact's title or content is never returned by a tool. | Section 7 withholds `title` and every content-bearing property. |
