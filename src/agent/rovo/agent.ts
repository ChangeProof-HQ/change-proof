import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_CONFIG } from '../config/model';

/**
 * Rovo agent module declaration (`rovo:agent`).
 * Specs: FEAT-006, architecture.md (Agent and MCP Layer).
 */

export const AGENT_INSTRUCTION_VERSION = '1.0.0' as const;

function resolveInstructionPath(): string {
  if (import.meta.url.startsWith('file:')) {
    return resolve(dirname(fileURLToPath(import.meta.url)), 'instructions/v1.md');
  }
  return resolve(process.cwd(), 'src/agent/rovo/instructions/v1.md');
}

export function loadAgentInstructions(): { version: string; content: string } {
  const content = readFileSync(resolveInstructionPath(), 'utf8').trim();
  return {
    version: AGENT_INSTRUCTION_VERSION,
    content,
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
    'Answers questions about engineering changes, explains coverage gaps, and drafts grounded impact assessments with NFR-034 redaction.',
  modelId: MODEL_CONFIG.modelId,
  instructionVersion: AGENT_INSTRUCTION_VERSION,
  compatibleApps: ['jira', 'confluence'] as const,
  modules: {
    skill: 'changeproof-assessment-skill',
    mcp: 'changeproof-mcp-server',
  } as const,
});
