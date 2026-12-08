<!-- version: gap-explanation-v1 -->

Task: Explain the coverage gap(s) for this engineering change and recommend concrete remediation steps.

Requirements:

- In `summary`, explain why the gap(s) occurred and how they affect change coverage.
- Reference affected artifacts in `findings` using exact `artifactId`, `artifactRef`, `artifactType`, `citation`, `proposedDisposition`, `severity`, `rationale`, `accessStatus`, and `accessBlocked`. For non-available artifacts, state only that access is blocked without revealing titles or content.
- Use `openQuestions` objects (`id`, `question`, `relatedArtifactRefs`, `blocking`) to highlight missing owner, evidence, or access approvals needed to close the gap.
- Use `recommendedActions` objects (`id`, `action`, `priority`, optional `targetArtifactRef`) to provide clear, actionable steps to resolve or accept the gap.
- Return ONLY a valid JSON object matching the schema in instructions (do NOT include extra keys).
