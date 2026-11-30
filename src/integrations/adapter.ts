import { createConfluenceClient, type ConfluenceClient } from './confluence';
import { createJiraClient, type JiraClient } from './jira';
import { createReadabilityClassifier, type ReadabilityClassifier } from './readability';
import { createTeamworkGraphClient, type TeamworkGraphClient } from './teamwork-graph';
import {
  createTransportClient,
  type ForgeApiProvider,
  type RetryPolicy,
  type TransportLogger,
} from './transport';

export interface IntegrationAdapter {
  jira: JiraClient;
  confluence: ConfluenceClient;
  teamworkGraph: TeamworkGraphClient;
  readability: ReadabilityClassifier;
}

export interface CreateIntegrationAdapterOptions {
  api: ForgeApiProvider;
  logger?: TransportLogger;
  retryPolicy?: Partial<RetryPolicy>;
  defaultMaxPages?: number;
  now?: () => string;
}

/**
 * Public integration adapter composing transport, Jira v3, Confluence v2,
 * Teamwork Graph read-only client, and two-step readability probes.
 * Specs: FEAT-002, FEAT-008, architecture.md, NFR-017, NFR-020, NFR-034.
 */
export function createIntegrationAdapter(
  options: CreateIntegrationAdapterOptions,
): IntegrationAdapter {
  const transport = createTransportClient({
    api: options.api,
    logger: options.logger,
    retryPolicy: options.retryPolicy,
    defaultMaxPages: options.defaultMaxPages,
  });

  const jira = createJiraClient(transport);
  const confluence = createConfluenceClient(transport);
  const teamworkGraph = createTeamworkGraphClient(transport);
  const readability = createReadabilityClassifier({
    jira,
    confluence,
    now: options.now,
  });

  return {
    jira,
    confluence,
    teamworkGraph,
    readability,
  };
}
