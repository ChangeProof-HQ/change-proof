export {
  createIntegrationAdapter,
  type CreateIntegrationAdapterOptions,
  type IntegrationAdapter,
} from './adapter';
export {
  INTEGRATION_ERROR_CODES,
  IntegrationError,
  type AuthContext,
  type ForgeApiProvider,
  type ForgeProduct,
  type ForgeRequester,
  type IntegrationErrorCode,
  type IntegrationErrorDetail,
  type RequestContext,
  type RetryPolicy,
  type TransportHeaders,
  type TransportLogEntry,
  type TransportLogger,
  type TransportRequestInit,
  type TransportResponse,
} from './transport';
export type {
  IssueTypeValidationResult,
  JiraClient,
  JiraIssue,
  JiraIssueLink,
  JiraIssueType,
  JiraMetadataProbe,
  JiraProject,
  JiraRemoteLink,
  ProjectValidationResult,
} from './jira';
export type {
  ConfluenceChildPage,
  ConfluenceClient,
  ConfluenceLabel,
  ConfluenceMetadataProbe,
  ConfluencePage,
  ConfluenceVersionMetadata,
} from './confluence';
export type {
  GraphCoverageGap,
  GraphRelationship,
  QueryRelationshipsParams,
  TeamworkGraphClient,
  TeamworkGraphResult,
} from './teamwork-graph';
export {
  createAtlassianNotificationClient,
  type AtlassianNotificationClient,
  type AtlassianNotificationClientOptions,
  type EmailMessage,
  type NotificationType,
} from './notification';
export {
  extractConfluencePageId,
  redactNonAvailableArtifact,
  type AccessStatus,
  type AccessStatusContext,
  type AccessStatusSource,
  type ArtifactRelationship,
  type ArtifactType,
  type ReadabilityClassifier,
  type ReadabilityProbeInput,
  type ReadabilityProbeResult,
} from './readability';
