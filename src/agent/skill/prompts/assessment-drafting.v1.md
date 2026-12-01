<!-- version: assessment-drafting-v1 -->

Task: Draft a structured engineering change impact assessment for human review.

Requirements:

- Summarize what the change touches based strictly on the provided change record, impact register, coverage gaps, and available excerpts.
- For each relevant artifact in the register, produce a finding with:
  - `id`: stable finding identifier (e.g. `finding-1`)
  - `artifactId`: exact `id` of the artifact from the register
  - `artifactRef`: exact `artifactRef` from the register
  - `artifactType`: exact `artifactType` from the register
  - `citation`: human-readable reference (for non-available artifacts, use only `<artifactRef> [<accessStatus>]`)
  - `proposedDisposition`: one of `affected`, `not_affected`, `unknown`, `deferred`
  - `severity`: one of `low`, `medium`, `high`, `critical`
  - `rationale`: concise evidence-based justification (for non-available artifacts, state only that access is blocked)
  - `accessStatus`: exact `accessStatus` from the register
  - `accessBlocked`: `true` if `accessStatus` is not `available`, otherwise `false`
- List `openQuestions` for any missing evidence, unreadable artifacts, or unresolved gaps.
- List `recommendedActions` for next steps (e.g. linking missing artifacts, resolving gaps, requesting access).
- If two or more artifacts present conflicting evidence, record them in `conflicts` without picking a winner.
- Return ONLY a valid JSON object with keys: `summary`, `findings`, `openQuestions`, `recommendedActions`, and optional `conflicts`.
