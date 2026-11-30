import { z } from 'zod';

/**
 * Health check accepts no fields (rejects unknown or spoofed identity keys).
 */
export const HealthInputSchema = z.object({}).strict().default({});

export const HealthOutputSchema = z.object({
  status: z.literal('ok'),
  version: z.string().min(1),
  timestamp: z.string().min(1),
});

export type HealthInput = z.infer<typeof HealthInputSchema>;
export type HealthOutput = z.infer<typeof HealthOutputSchema>;
