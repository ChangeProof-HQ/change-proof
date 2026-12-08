import { z } from 'zod';

/**
 * Zod schemas for Atlassian Teamwork Graph read-only GraphQL responses (`/graphql/twg`).
 * Specs: FEAT-002, architecture.md, NFR-017.
 */

export const GraphScopeGapExtensionSchema = z.object({
  code: z.string().optional(),
  missingScope: z.string().optional(),
  missingScopes: z.array(z.string()).optional(),
  affectedObjectTypes: z.array(z.string()).optional(),
});

export const GraphErrorSchema = z.object({
  message: z.string(),
  path: z.array(z.union([z.string(), z.number()])).optional(),
  extensions: GraphScopeGapExtensionSchema.optional(),
});

export const TwgPageInfoSchema = z.object({
  hasNextPage: z.boolean(),
  endCursor: z.string().nullable().optional(),
});

export const TwgUserSchema = z.object({
  id: z.string(),
  name: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
});

export const TwgJiraWorkItemNodeSchema = z.object({
  __typename: z.string().optional(),
  id: z.string(),
  issueId: z.string().nullable().optional(),
  key: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  webUrl: z.string().nullable().optional(),
  assignee: TwgUserSchema.nullable().optional(),
});

export const TwgAtlassianGoalNodeSchema = z.object({
  __typename: z.string().optional(),
  id: z.string(),
  key: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  owner: TwgUserSchema.nullable().optional(),
});

export const TwgDevArtifactNodeSchema = z.object({
  __typename: z.string(),
  id: z.string(),
  title: z.string().nullable().optional(),
  displayName: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
  label: z.string().nullable().optional(),
  displayId: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  buildState: z.string().nullable().optional(),
  deploymentState: z.string().nullable().optional(),
  author: TwgUserSchema.nullable().optional(),
  createdBy: TwgUserSchema.nullable().optional(),
  owners: z.array(TwgUserSchema.nullable()).nullable().optional(),
});

export const TwgConfluencePageNodeSchema = z.object({
  __typename: z.string().optional(),
  id: z.string(),
  pageId: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  webUrl: z.string().nullable().optional(),
  owner: TwgUserSchema.nullable().optional(),
  author: TwgUserSchema.nullable().optional(),
});

function makeConnectionSchema<TNode extends z.ZodTypeAny>(nodeSchema: TNode) {
  return z.object({
    edges: z
      .array(
        z
          .object({
            cursor: z.string().nullable().optional(),
            node: nodeSchema.nullable(),
          })
          .nullable(),
      )
      .nullable()
      .optional(),
    pageInfo: TwgPageInfoSchema.nullable().optional(),
  });
}

export const TwgJiraHierarchyConnectionSchema = makeConnectionSchema(TwgJiraWorkItemNodeSchema);
export const TwgJiraGoalsConnectionSchema = makeConnectionSchema(TwgAtlassianGoalNodeSchema);
export const TwgJiraDevArtifactsConnectionSchema = makeConnectionSchema(TwgDevArtifactNodeSchema);
export const TwgJiraLinkedDesignsConnectionSchema = makeConnectionSchema(TwgDevArtifactNodeSchema);
export const TwgConfluenceLinkedPagesConnectionSchema = makeConnectionSchema(
  TwgConfluencePageNodeSchema,
);
export const TwgConfluenceOwnersConnectionSchema = makeConnectionSchema(TwgUserSchema);

export const TwgIssueContextResponseSchema = z.object({
  data: z
    .object({
      parentItems: TwgJiraHierarchyConnectionSchema.nullable().optional(),
      childItems: TwgJiraHierarchyConnectionSchema.nullable().optional(),
      blocksItems: TwgJiraHierarchyConnectionSchema.nullable().optional(),
      blockedByItems: TwgJiraHierarchyConnectionSchema.nullable().optional(),
      linkedItems: TwgJiraHierarchyConnectionSchema.nullable().optional(),
      goals: TwgJiraGoalsConnectionSchema.nullable().optional(),
      devArtifacts: TwgJiraDevArtifactsConnectionSchema.nullable().optional(),
      linkedDesigns: TwgJiraLinkedDesignsConnectionSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
  errors: z.array(GraphErrorSchema).nullable().optional(),
});

export const TwgConfluenceContextResponseSchema = z.object({
  data: z
    .object({
      linkedPages: TwgConfluenceLinkedPagesConnectionSchema.nullable().optional(),
      owners: TwgConfluenceOwnersConnectionSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
  errors: z.array(GraphErrorSchema).nullable().optional(),
});

// Legacy relationship-query schema preserved for backwards-compatibility with existing callers/fixtures.
export const TeamworkGraphEdgeSchema = z.object({
  cursor: z.string().optional(),
  relationshipType: z.string(),
  node: z.object({
    ari: z.string(),
    objectType: z.string(),
    title: z.string().optional(),
  }),
});

export const TeamworkGraphQueryResponseSchema = z.object({
  data: z
    .object({
      relationships: z
        .object({
          edges: z.array(TeamworkGraphEdgeSchema),
          pageInfo: z
            .object({
              hasNextPage: z.boolean(),
              endCursor: z.string().nullable().optional(),
            })
            .optional(),
          missingScopes: z
            .array(
              z.object({
                scope: z.string(),
                affectedObjectTypes: z.array(z.string()),
                reason: z.string().optional(),
              }),
            )
            .optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  errors: z.array(GraphErrorSchema).optional(),
});

export type RawTwgUser = z.infer<typeof TwgUserSchema>;
export type RawTwgJiraWorkItemNode = z.infer<typeof TwgJiraWorkItemNodeSchema>;
export type RawTwgAtlassianGoalNode = z.infer<typeof TwgAtlassianGoalNodeSchema>;
export type RawTwgDevArtifactNode = z.infer<typeof TwgDevArtifactNodeSchema>;
export type RawTwgConfluencePageNode = z.infer<typeof TwgConfluencePageNodeSchema>;
export type RawTwgIssueContextResponse = z.infer<typeof TwgIssueContextResponseSchema>;
export type RawTwgConfluenceContextResponse = z.infer<typeof TwgConfluenceContextResponseSchema>;
export type RawGraphError = z.infer<typeof GraphErrorSchema>;
export type RawTeamworkGraphResponse = z.infer<typeof TeamworkGraphQueryResponseSchema>;
export type RawTeamworkGraphEdge = z.infer<typeof TeamworkGraphEdgeSchema>;
