<!-- version: gap-explanation-v1 -->

Task: Explain the coverage gap(s) for this engineering change and recommend concrete remediation steps.

Requirements:

- In `summary`, explain why the gap(s) occurred and how they affect change coverage.
- Reference affected artifacts in `findings` using exact `artifactId` and `artifactRef` values. For non-available artifacts, state only that access is blocked without revealing titles or content.
- Use `openQuestions` to highlight missing owner, evidence, or access approvals needed to close the gap.
- Use `recommendedActions` to provide clear, actionable steps to resolve or accept the gap.
- Return ONLY a valid JSON object with keys: `summary`, `findings`, `openQuestions`, `recommendedActions`, and optional `conflicts`.
