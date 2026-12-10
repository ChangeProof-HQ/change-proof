<!-- version: assessment-drafting-v1 -->

Task: Draft a structured engineering change impact assessment for human review.

Requirements:

- Summarize concisely (under 70 words) what the change touches based strictly on the provided change record, impact register, coverage gaps, and Confluence `excerpt` text. Use a short opening sentence plus newline-separated `- **Item:** ...` bullets when listing multiple items, and NEVER output raw UUIDs or internal field names (like `ownerAssigned: false`) in prose.
- Produce `findings` ONLY for unreviewed (`unknown` or `deferred`) artifacts (up to 6 highest-priority findings; skip any artifact whose `disposition` is already `affected` or `not_affected`), keeping each `rationale` under 18 words:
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
- List up to 3 concise `openQuestions` objects (`id`, `question`, `relatedArtifactRefs`, `blocking`, each under 20 words) for missing evidence, unassigned owners (`ownerAssigned: false`), unreadable artifacts, or unresolved gaps.
- List up to 3 concise `recommendedActions` objects (`id`, `action`, `priority`, optional `targetArtifactRef`, each under 20 words) for next steps (e.g. linking missing artifacts, resolving gaps, requesting access, assigning reviewers).
- If two or more artifacts present conflicting evidence (or a human disposition contradicts an SOP excerpt), record them in `conflicts` (`{ artifactRefs: [...], description }`) without picking a winner.
- Return ONLY a valid JSON object matching the schema in instructions (do NOT include extra keys).
