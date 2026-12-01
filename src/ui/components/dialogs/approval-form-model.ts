import { z } from 'zod';

/** Approver roles available to the CCB approval form (screens.md Approval form). */
export const ApprovalRoleSchema = z.enum([
  'change_owner',
  'quality',
  'manufacturing_engineering',
  'supplier_quality',
  'document_control',
  'plant_operations',
  'compliance',
]);

export const ApprovalDecisionSchema = z.enum(['approved', 'rejected', 'abstained']);

export type ApprovalRole = z.infer<typeof ApprovalRoleSchema>;
export type ApprovalDecision = z.infer<typeof ApprovalDecisionSchema>;

export const APPROVAL_ROLE_OPTIONS: readonly { value: ApprovalRole; label: string }[] = [
  { value: 'change_owner', label: 'Change owner' },
  { value: 'quality', label: 'Quality' },
  { value: 'manufacturing_engineering', label: 'Manufacturing engineering' },
  { value: 'supplier_quality', label: 'Supplier quality' },
  { value: 'document_control', label: 'Document control' },
  { value: 'plant_operations', label: 'Plant operations' },
  { value: 'compliance', label: 'Compliance' },
];

export interface ApprovalFormValues {
  role: ApprovalRole;
  decision: ApprovalDecision;
  comment: string;
}
