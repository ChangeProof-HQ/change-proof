import { z } from 'zod';

/**
 * Zod schemas for Confluence Cloud REST v2 responses.
 * Specs: FEAT-002, architecture.md, NFR-020, NFR-034.
 */

export const ConfluencePageSchema = z.object({
  id: z.string(),
  status: z.string(),
  title: z.string(),
  spaceId: z.string(),
  parentId: z.string().nullable().optional(),
  version: z.object({
    number: z.number().int().positive(),
    createdAt: z.string(),
    message: z.string().optional(),
    authorId: z.string().optional(),
  }),
  body: z
    .object({
      storage: z
        .object({
          value: z.string(),
        })
        .optional(),
    })
    .optional(),
  _links: z
    .object({
      webui: z.string().optional(),
    })
    .optional(),
});

/**
 * Metadata-only probe schema for app-context existence checks (NFR-017, NFR-034).
 * Deliberately excludes title and body content.
 */
export const ConfluenceMetadataProbeSchema = z.object({
  id: z.string(),
  status: z.string(),
  spaceId: z.string().optional(),
  version: z
    .object({
      number: z.number().int().positive(),
      createdAt: z.string(),
    })
    .optional(),
});

/**
 * Current-user probe expanded with `operations` (NFR-017, NFR-024).
 * A missing `administer`/`application` operation is a denial, not an allow.
 */
export const ConfluenceCurrentUserOperationsSchema = z.object({
  operations: z
    .array(
      z.object({
        operation: z.string(),
        targetType: z.string().optional(),
      }),
    )
    .optional(),
});

export const ConfluenceChildPageSchema = z.object({
  id: z.string(),
  status: z.string(),
  title: z.string(),
  spaceId: z.string().optional(),
});

export const ConfluencePagedChildPagesSchema = z.object({
  results: z.array(ConfluenceChildPageSchema),
  _links: z
    .object({
      next: z.string().optional(),
    })
    .optional(),
});

export const ConfluenceLabelSchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string().optional(),
});

export const ConfluencePagedLabelsSchema = z.object({
  results: z.array(ConfluenceLabelSchema),
  _links: z
    .object({
      next: z.string().optional(),
    })
    .optional(),
});

export type RawConfluencePage = z.infer<typeof ConfluencePageSchema>;
export type RawConfluenceMetadataProbe = z.infer<typeof ConfluenceMetadataProbeSchema>;
export type RawConfluenceCurrentUserOperations = z.infer<
  typeof ConfluenceCurrentUserOperationsSchema
>;
export type RawConfluenceChildPage = z.infer<typeof ConfluenceChildPageSchema>;
export type RawConfluenceLabel = z.infer<typeof ConfluenceLabelSchema>;
