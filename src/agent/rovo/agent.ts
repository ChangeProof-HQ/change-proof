import { MODEL_CONFIG } from '../config/model';
import { AGENT_INSTRUCTIONS_V1 } from './instructions/v1';

/**
 * Rovo agent module declaration (`rovo:agent`).
 * Specs: FEAT-006, architecture.md (Agent and MCP Layer).
 */

export const AGENT_INSTRUCTION_VERSION = '1.0.0' as const;

export function loadAgentInstructions(): { version: string; content: string } {
  return {
    version: AGENT_INSTRUCTION_VERSION,
    content: AGENT_INSTRUCTIONS_V1,
  };
}

export interface RovoAgentDefinition {
  key: 'changeproof-impact-agent';
  name: string;
  description: string;
  modelId: typeof MODEL_CONFIG.modelId;
  instructionVersion: string;
  compatibleApps: readonly ['jira', 'confluence'];
  modules: {
    skill: 'changeproof-assessment-skill';
    mcp: 'changeproof-mcp-server';
  };
}

export const ROVO_AGENT_DEFINITION: RovoAgentDefinition = Object.freeze({
  key: 'changeproof-impact-agent',
  name: 'ChangeProof Impact Agent',
  description:
    'Answers questions about engineering changes, explains coverage gaps, and drafts evidence-grounded impact assessments while respecting your access permissions.',
  modelId: MODEL_CONFIG.modelId,
  instructionVersion: AGENT_INSTRUCTION_VERSION,
  compatibleApps: ['jira', 'confluence'] as const,
  modules: {
    skill: 'changeproof-assessment-skill',
    mcp: 'changeproof-mcp-server',
  } as const,
});
