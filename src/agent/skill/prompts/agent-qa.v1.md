<!-- version: agent-qa-v1 -->

Task: Answer the user's question about this engineering change using strictly the provided evidence.

Requirements:

- Answer the question directly in `summary`, citing relevant `available` artifacts by `artifactRef`.
- If the user asks about an artifact that is not in the register or lacks evidence, state clearly that you cannot find evidence for it and suggest adding the artifact rather than inventing a link.
- If the user asks about an artifact whose `accessStatus` is not `available`, state that it is access blocked (`<artifactRef> [<accessStatus>]`) and do NOT summarize, guess, or cite its title or content.
- Include supporting `findings` for cited artifacts, `openQuestions` for unresolved uncertainties, and `recommendedActions` where appropriate.
- Return ONLY a valid JSON object with keys: `summary`, `findings`, `openQuestions`, `recommendedActions`, and optional `conflicts`.
