import { z } from 'zod';

/**
 * Context query accepts no fields; identity and site are derived from Forge invocation context.
 */
export const ContextInputSchema = z.object({}).strict().default({});

export const ContextOutputSchema = z.object({
  correlationId: z.string().min(1),
  site: z.object({
    cloudId: z.string().min(1),
    siteUrl: z.string().optional(),
  }),
  account: z.object({
    accountId: z.string().min(1),
  }),
  product: z.enum(['jira', 'confluence', 'unknown']),
  project: z
    .object({
      id: z.string().optional(),
      key: z.string().optional(),
    })
    .optional(),
  space: z
    .object({
      id: z.string().optional(),
      key: z.string().optional(),
    })
    .optional(),
});

export type ContextInput = z.infer<typeof ContextInputSchema>;
export type ContextOutput = z.infer<typeof ContextOutputSchema>;
