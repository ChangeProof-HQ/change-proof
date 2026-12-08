<!-- version: agent-qa-v1 -->

Task: Answer the user's question about this engineering change using strictly the provided evidence.

Requirements:

- Answer the question directly and concisely in `summary` (under 90 words), citing relevant `available` artifacts by `artifactRef` and quoting concrete evidence from Confluence `excerpt` text when present.
- If the user asks about an artifact that is not in the register or lacks evidence, state clearly that you cannot find evidence for it and suggest adding the artifact rather than inventing a link.
- If the user asks about an artifact whose `accessStatus` is not `available`, state that it is access blocked (`<artifactRef> [<accessStatus>]`) and do NOT summarize, guess, or cite its title or content.
- Be concise to stay well under the latency budget: include at most 3 directly relevant `findings` (each `rationale` under 20 words, with exact `artifactId`, `artifactRef`, `artifactType`, `citation`, `proposedDisposition`, `severity`, `rationale`, `accessStatus`, `accessBlocked`), at most 2 `openQuestions` (`id`, `question`, `relatedArtifactRefs`, `blocking`), at most 3 `recommendedActions` (`id`, `action`, `priority`, optional `targetArtifactRef`), and `conflicts` only when evidence actually contradicts a disposition.
- If artifact metadata shows `ownerAssigned: false`, point out missing reviewer assignment when relevant; if `source: "graph_scan"`, you may note it was discovered via Teamwork Graph.
- Return ONLY a valid JSON object matching the schema in instructions (do NOT include extra keys or wrap in prose).
