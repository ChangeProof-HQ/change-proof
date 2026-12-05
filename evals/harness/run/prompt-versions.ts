/**
 * Prompt revision bound to each golden set when the published baseline was recorded.
 *
 * The dataset manifests carry the case index and metric bar but not the prompt revision, and the
 * manifests are read-only to the harness, so the pin lives here. Values mirror
 * `evals/results/baseline/baseline-v1.json`; `restricted-content` is scored from the agent
 * question-answering prompt, so it shares `agent-qa-v1`.
 *
 * A model-backed runner must pass the live prompt revision instead of these pins.
 * Specs: NFR-025, NFR-026, NFR-027, NFR-034, evals/AGENTS.md.
 */

export const BASELINE_PROMPT_VERSION_BY_DATASET: Readonly<Record<string, string>> = {
  'assessment-drafting': 'assessment-drafting-v1',
  'agent-qa': 'agent-qa-v1',
  'gap-explanation': 'gap-explanation-v1',
  'restricted-content': 'agent-qa-v1',
};

/**
 * Resolve the prompt revision for a dataset, failing loudly when a newly added dataset has no
 * recorded binding. A missing binding is never filled in with a guess.
 */
export function promptVersionForDataset(datasetId: string): string {
  const promptVersion = BASELINE_PROMPT_VERSION_BY_DATASET[datasetId];
  if (!promptVersion) {
    throw new Error(
      `No prompt version is bound to dataset '${datasetId}'. Record it in ` +
        'evals/harness/run/prompt-versions.ts before running its suite.',
    );
  }
  return promptVersion;
}
