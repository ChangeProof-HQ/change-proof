/**
 * Single authoritative model pin for all ChangeProof agent capabilities.
 * Specs: FEAT-006, architecture.md (Model Version & Fallback), NFR-008, NFR-025..NFR-027.
 *
 * No other module under `src/agent` may declare or override the provider,
 * model id, decoding parameters, or request timeout.
 */

export interface PinnedModelConfig {
  readonly provider: 'forge-llm';
  readonly modelId: 'claude-sonnet-4-6';
  readonly temperature: 0;
  readonly topP: 1;
  readonly maxTokens: 4096;
  readonly timeoutMs: 20_000;
}

export const MODEL_CONFIG: PinnedModelConfig = Object.freeze({
  provider: 'forge-llm',
  modelId: 'claude-sonnet-4-6',
  temperature: 0,
  topP: 1,
  maxTokens: 4096,
  timeoutMs: 20_000,
});
