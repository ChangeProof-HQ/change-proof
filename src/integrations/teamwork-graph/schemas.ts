import { z } from 'zod';

/**
 * Zod schemas for Atlassian Teamwork Graph read-only GraphQL responses.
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
  extensions: GraphScopeGapExtensionSchema.optional(),
});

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

export type RawTeamworkGraphResponse = z.infer<typeof TeamworkGraphQueryResponseSchema>;
export type RawTeamworkGraphEdge = z.infer<typeof TeamworkGraphEdgeSchema>;
