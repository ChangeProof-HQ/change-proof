import { z } from 'zod';
import { ProductEventSchema } from '../../services/analytics';

/**
 * Telemetry resolver boundary schemas.
 * Specs: architecture.md (Product Events: consent gate, catalog validation),
 *        NFR-033, NFR-024.
 */

export const TrackEventRequestSchema = z
  .object({
    eventId: z.string().trim().min(1).max(160).optional(),
    event: ProductEventSchema,
  })
  .strict();

export const TrackEventOutputSchema = z
  .object({
    accepted: z.boolean(),
    reason: z.enum(['consent_disabled', 'consent_unavailable']).optional(),
  })
  .strict();

export const EraseSubjectRequestSchema = z
  .object({
    subjectAccountId: z.string().trim().min(1).max(256),
  })
  .strict();

export const EraseSubjectOutputSchema = z
  .object({
    strippedRows: z.number().int().nonnegative(),
  })
  .strict();

export type TrackEventRequest = z.infer<typeof TrackEventRequestSchema>;
export type TrackEventOutput = z.infer<typeof TrackEventOutputSchema>;
export type EraseSubjectRequest = z.infer<typeof EraseSubjectRequestSchema>;
export type EraseSubjectOutput = z.infer<typeof EraseSubjectOutputSchema>;
