import { z } from 'zod';

/**
 * Zod schemas for Jira Cloud REST v3 responses.
 * Specs: FEAT-002, FEAT-008, architecture.md, NFR-020.
 */

export const JiraProjectSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  projectTypeKey: z.string().optional(),
  simplified: z.boolean().optional(),
});

export const JiraPagedProjectsSchema = z.object({
  startAt: z.number().int().nonnegative(),
  maxResults: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  isLast: z.boolean(),
  values: z.array(JiraProjectSchema),
});

export const JiraIssueTypeSchema = z.object({
  id: z.string(),
  name: z.string(),
  subtask: z.boolean().optional(),
  description: z.string().optional(),
});

export const JiraIssueTypesArraySchema = z.array(JiraIssueTypeSchema);

const JiraLinkedIssueRefSchema = z.object({
  id: z.string(),
  key: z.string(),
  self: z.string().optional(),
  fields: z
    .object({
      summary: z.string().optional(),
      issuetype: z.object({ name: z.string() }).optional(),
      status: z.object({ name: z.string() }).optional(),
    })
    .optional(),
});

export const JiraIssueLinkSchema = z.object({
  id: z.string(),
  type: z.object({
    id: z.string(),
    name: z.string(),
    inward: z.string(),
    outward: z.string(),
  }),
  inwardIssue: JiraLinkedIssueRefSchema.optional(),
  outwardIssue: JiraLinkedIssueRefSchema.optional(),
});

export const JiraIssueSchema = z.object({
  id: z.string(),
  key: z.string(),
  self: z.string().optional(),
  fields: z.object({
    summary: z.string(),
    description: z.unknown().optional(),
    issuetype: z.object({
      id: z.string(),
      name: z.string(),
    }),
    project: z.object({
      id: z.string(),
      key: z.string(),
      name: z.string().optional(),
    }),
    status: z.object({ name: z.string() }).optional(),
    assignee: z.object({ accountId: z.string() }).nullable().optional(),
    updated: z.string().optional(),
    issuelinks: z.array(JiraIssueLinkSchema).optional(),
  }),
});

/**
 * Metadata-only probe schema for app-context existence checks (NFR-017, NFR-034).
 * Deliberately excludes summary, description, comments, and attachments.
 */
export const JiraMetadataProbeSchema = z.object({
  id: z.string(),
  key: z.string(),
});

export const JiraRemoteLinkSchema = z.object({
  id: z.union([z.number(), z.string()]),
  globalId: z.string().optional(),
  relationship: z.string().optional(),
  object: z.object({
    url: z.string(),
    title: z.string().optional(),
  }),
});

export const JiraRemoteLinksArraySchema = z.array(JiraRemoteLinkSchema);

export const JiraBulkUsersSchema = z.object({
  values: z.array(
    z.object({
      accountId: z.string(),
      displayName: z.string().optional(),
      active: z.boolean().optional(),
    }),
  ),
});

export const JiraSearchUsersSchema = z.array(
  z.object({
    accountId: z.string(),
    displayName: z.string().optional(),
    active: z.boolean().optional(),
    accountType: z.string().optional(),
  }),
);

export const JiraIssuePickerSchema = z.object({
  sections: z
    .array(
      z.object({
        issues: z
          .array(
            z.object({
              id: z.union([z.string(), z.number()]).transform(String),
              key: z.string(),
              summaryText: z.string().optional(),
              summary: z.string().optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});

/**
 * Global-permission probe for the acting user (NFR-017, NFR-024).
 * Only `havePermission` is read; an absent entry is treated as a denial.
 */
export const JiraMyPermissionsSchema = z.object({
  permissions: z.record(
    z.string(),
    z.object({
      havePermission: z.boolean().optional(),
    }),
  ),
});

export const JiraSearchJqlSchema = z.object({
  issues: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      fields: z
        .object({
          summary: z.string().optional(),
        })
        .optional(),
    }),
  ),
});

export type RawJiraProject = z.infer<typeof JiraProjectSchema>;
export type RawJiraPagedProjects = z.infer<typeof JiraPagedProjectsSchema>;
export type RawJiraIssueType = z.infer<typeof JiraIssueTypeSchema>;
export type RawJiraIssue = z.infer<typeof JiraIssueSchema>;
export type RawJiraIssueLink = z.infer<typeof JiraIssueLinkSchema>;
export type RawJiraMetadataProbe = z.infer<typeof JiraMetadataProbeSchema>;
export type RawJiraMyPermissions = z.infer<typeof JiraMyPermissionsSchema>;
export type RawJiraRemoteLink = z.infer<typeof JiraRemoteLinkSchema>;
