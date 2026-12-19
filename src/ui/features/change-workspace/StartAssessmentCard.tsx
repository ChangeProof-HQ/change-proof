import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import emptyWorkbenchUrl from '../../../../.assets/illustrations/empty-workbench.svg';
import type { ImpactWorkspaceApiClient } from '../../api/client';
import {
  ChangeTypeSchema,
  DEFAULT_CHANGE_INTAKE_DRAFT,
  isPartRequiredForChangeType,
  isPastIsoDate,
  RiskLevelSchema,
  validateChangeIntakeDraft,
  type ChangeIntakeDraft,
  type ChangeRecord,
  type ChangeType,
  type CreateChangeInput,
  type PartRecord,
  type RiskLevel,
} from '../../api/schemas';
import { EmptyState } from '../../components/EmptyState';
import { FieldInfo } from '../../components/FieldInfo';
import { Select } from '../../components/Select';
import { UserPicker } from '../../components/UserPicker';
import { formatLabel } from '../../lib/format';

export interface ExtractedIntakeHints {
  partId?: string;
  implementationDate?: string;
  riskLevel?: RiskLevel;
  changeType?: ChangeType;
  reason?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts structured change intake fields (part number, implementation date, risk level,
 * change type, and reason) from a Jira issue's title and description (FEAT-001).
 */
export function extractIntakeHintsFromIssue(
  title: string,
  description: string,
  parts: readonly PartRecord[],
): ExtractedIntakeHints {
  const combined = `${title}\n${description}`;
  const hints: ExtractedIntakeHints = {};

  const sortedParts = [...parts].sort((a, b) => b.partNumber.length - a.partNumber.length);
  for (const part of sortedParts) {
    const pattern = new RegExp(
      `(?<![A-Za-z0-9-])${escapeRegExp(part.partNumber)}(?![A-Za-z0-9-])`,
      'i',
    );
    if (pattern.test(combined)) {
      hints.partId = part.partNumber;
      break;
    }
  }
  if (!hints.partId) {
    const partMatch =
      /\bPart(?:\s*(?:Number|No\.?|#))?\s*[:-]\s*([A-Za-z0-9][A-Za-z0-9._-]{1,49})/i.exec(combined);
    if (partMatch?.[1]) {
      hints.partId = partMatch[1].trim();
    }
  }

  const dateMatch = /\b(?:Target\s+)?Implementation\s+Date\s*[:-]\s*(\d{4}-\d{2}-\d{2})\b/i.exec(
    combined,
  );
  if (dateMatch?.[1]) {
    hints.implementationDate = dateMatch[1];
  }

  const riskMatch = /\bRisk(?:\s+Level)?\s*[:-]\s*(low|medium|high|critical)\b/i.exec(combined);
  if (riskMatch?.[1]) {
    const parsedRisk = RiskLevelSchema.safeParse(riskMatch[1].toLowerCase());
    if (parsedRisk.success) {
      hints.riskLevel = parsedRisk.data;
    }
  }

  const typeMatch =
    /\bChange\s+Type\s*[:-]\s*(design|material|process|supplier|software|documentation|other)\b/i.exec(
      combined,
    );
  if (typeMatch?.[1]) {
    const parsedType = ChangeTypeSchema.safeParse(typeMatch[1].toLowerCase());
    if (parsedType.success) {
      hints.changeType = parsedType.data;
    }
  }

  const reasonMatch =
    /\bReason(?:\s+for\s+Change)?\s*[:-]\s*([\s\S]+?)(?=(?:\s+(?:Target\s+)?Implementation\s+Date\s*[:-]|\s+Risk(?:\s+Level)?\s*[:-]|\s+Change\s+Type\s*[:-]|\s+Part(?:\s*(?:Number|No\.?|#))?\s*[:-]|\r?\n|$))/i.exec(
      description,
    );
  if (reasonMatch?.[1]?.trim()) {
    hints.reason = reasonMatch[1].trim();
  }

  return hints;
}

export interface StartAssessmentCardProps {
  issueKey: string;
  isOffline: boolean;
  parts: PartRecord[];
  intakeClient: Pick<ImpactWorkspaceApiClient, 'lookupJiraIssue' | 'createChange' | 'searchUsers'>;
  onCreated: (created: ChangeRecord) => Promise<void> | void;
}

/**
 * Renders the empty-state and prefilled intake form when ChangeWorkspace is opened for
 * a Jira issue (such as from the Jira Issue Panel) that does not yet have a ChangeRecord (FEAT-001).
 */
export function StartAssessmentCard({
  issueKey,
  isOffline,
  parts,
  intakeClient,
  onCreated,
}: StartAssessmentCardProps) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [autofillNotice, setAutofillNotice] = useState<string | null>(null);
  const [fetchedIssue, setFetchedIssue] = useState<{ title: string; description: string } | null>(
    null,
  );
  const [partTouched, setPartTouched] = useState(false);
  const [ownerDisplayName, setOwnerDisplayName] = useState<string | undefined>(undefined);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<ChangeIntakeDraft>(() => ({
    ...DEFAULT_CHANGE_INTAKE_DRAFT,
    jiraIssueKey: issueKey.trim().toUpperCase(),
  }));

  const createMutation = useMutation({
    mutationFn: (input: CreateChangeInput) => intakeClient.createChange(input),
    onSuccess: async (created) => {
      await onCreated(created);
    },
  });

  async function handleOpenForm() {
    setIsFormOpen(true);
    const normalizedKey = issueKey.trim().toUpperCase();
    if (!/^[A-Z0-9]+-\d+$/.test(normalizedKey)) {
      return;
    }
    setIsLookingUp(true);
    try {
      const issue = await intakeClient.lookupJiraIssue({ jiraIssueKey: normalizedKey });
      setFetchedIssue({ title: issue.title, description: issue.description });
      const hints = extractIntakeHintsFromIssue(issue.title, issue.description, parts);
      setDraft((prev) => ({
        ...prev,
        jiraIssueKey: normalizedKey,
        title: prev.title.trim() ? prev.title : issue.title,
        description: prev.description.trim() ? prev.description : issue.description,
        ownerId: prev.ownerId.trim() ? prev.ownerId : (issue.assigneeAccountId ?? prev.ownerId),
        partId: prev.partId.trim() ? prev.partId : (hints.partId ?? prev.partId),
        implementationDate: prev.implementationDate.trim()
          ? prev.implementationDate
          : (hints.implementationDate ?? prev.implementationDate),
        riskLevel:
          prev.riskLevel === DEFAULT_CHANGE_INTAKE_DRAFT.riskLevel && hints.riskLevel
            ? hints.riskLevel
            : prev.riskLevel,
        changeType:
          prev.changeType === DEFAULT_CHANGE_INTAKE_DRAFT.changeType && hints.changeType
            ? hints.changeType
            : prev.changeType,
        reason: prev.reason.trim() ? prev.reason : (hints.reason ?? prev.reason),
      }));
      setAutofillNotice(`Auto-filled from Jira: "${issue.title}"`);
    } catch {
      setAutofillNotice(null);
    } finally {
      setIsLookingUp(false);
    }
  }

  function updateDraft<K extends keyof ChangeIntakeDraft>(key: K, value: ChangeIntakeDraft[K]) {
    if (key === 'partId') {
      setPartTouched(true);
    }
    setDraft((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  const resolvedPartId =
    draft.partId.trim() || partTouched || !fetchedIssue
      ? draft.partId
      : (extractIntakeHintsFromIssue(fetchedIssue.title, fetchedIssue.description, parts).partId ??
        '');

  const effectiveDraft: ChangeIntakeDraft =
    resolvedPartId === draft.partId ? draft : { ...draft, partId: resolvedPartId };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isOffline || createMutation.isPending) {
      return;
    }

    const errors = validateChangeIntakeDraft(effectiveDraft);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const key = effectiveDraft.jiraIssueKey.trim().toUpperCase();
    const projectKey = key.split('-')[0] ?? '';

    createMutation.mutate({
      jiraIssueKey: key,
      projectId: projectKey || effectiveDraft.projectId.trim(),
      issueTypeId: effectiveDraft.issueTypeId.trim(),
      title: effectiveDraft.title.trim(),
      description: effectiveDraft.description,
      changeType: effectiveDraft.changeType,
      partId: effectiveDraft.partId.trim() || undefined,
      reason: effectiveDraft.reason.trim(),
      ownerId: effectiveDraft.ownerId.trim(),
      implementationDate: effectiveDraft.implementationDate.trim() || undefined,
      riskLevel: effectiveDraft.riskLevel,
    });
  }

  if (!isFormOpen) {
    return (
      <EmptyState
        illustrationSrc={emptyWorkbenchUrl}
        illustrationAlt="Clean workbench ready for a new engineering change impact assessment"
        headline={`No impact assessment for ${issueKey} yet`}
        body="Start an impact assessment from this Jira ticket to scan linked pages, Teamwork Graph dependencies, and supplier records."
        action={
          <button
            type="button"
            className="cp-btn cp-btn-primary"
            disabled={isOffline}
            onClick={() => {
              void handleOpenForm();
            }}
          >
            Start impact assessment
          </button>
        }
      />
    );
  }

  const showPastDateWarning = Boolean(
    draft.implementationDate.trim() && isPastIsoDate(draft.implementationDate.trim()),
  );

  return (
    <section
      className="cp-start-assessment-card"
      aria-label={`Start impact assessment for ${issueKey}`}
    >
      <div className="cp-start-assessment-header">
        <div>
          <h2 className="cp-start-assessment-title">Start impact assessment for {issueKey}</h2>
          <p className="cp-start-assessment-subtitle">
            {isLookingUp
              ? 'Loading ticket details from Jira…'
              : (autofillNotice ??
                'Confirm the change details to create and run the initial scan.')}
          </p>
        </div>
      </div>

      {createMutation.isError ? (
        <div className="cp-change-banner cp-change-banner--error" role="alert">
          <div className="cp-change-banner-body">
            <p className="cp-change-banner-title">Failed to start assessment</p>
            <p className="cp-change-banner-text">
              {createMutation.error instanceof Error
                ? createMutation.error.message
                : 'An unexpected error occurred while creating the change.'}
            </p>
          </div>
        </div>
      ) : null}

      <form className="cp-start-assessment-form" onSubmit={handleSubmit} noValidate>
        <div className="cp-start-assessment-field cp-start-assessment-field--full">
          <label className="cp-start-assessment-label" htmlFor="start-change-title">
            Title <span aria-hidden="true">*</span>
          </label>
          <input
            id="start-change-title"
            className={`cp-start-assessment-input${
              fieldErrors.title ? ' cp-start-assessment-input--error' : ''
            }`}
            type="text"
            value={draft.title}
            disabled={createMutation.isPending}
            onChange={(event) => updateDraft('title', event.target.value)}
          />
          {fieldErrors.title ? (
            <p className="cp-start-assessment-error" role="alert">
              {fieldErrors.title}
            </p>
          ) : null}
        </div>

        <div className="cp-start-assessment-field">
          <label className="cp-start-assessment-label" htmlFor="start-change-type">
            Change type <span aria-hidden="true">*</span>
            <FieldInfo
              label="Change type"
              description="Design, material, and supplier changes require a linked part number."
            />
          </label>
          <Select
            id="start-change-type"
            value={draft.changeType}
            disabled={createMutation.isPending}
            ariaLabel="Change type"
            options={ChangeTypeSchema.options.map((opt: ChangeType) => ({
              value: opt,
              label: formatLabel(opt),
            }))}
            onChange={(value) => updateDraft('changeType', value as ChangeType)}
          />
        </div>

        <div className="cp-start-assessment-field">
          <label className="cp-start-assessment-label" htmlFor="start-change-risk">
            Risk level <span aria-hidden="true">*</span>
          </label>
          <Select
            id="start-change-risk"
            value={draft.riskLevel}
            disabled={createMutation.isPending}
            ariaLabel="Risk level"
            options={RiskLevelSchema.options.map((opt: RiskLevel) => ({
              value: opt,
              label: formatLabel(opt),
            }))}
            onChange={(value) => updateDraft('riskLevel', value as RiskLevel)}
          />
        </div>

        <div className="cp-start-assessment-field">
          <label className="cp-start-assessment-label" htmlFor="start-change-part">
            Part number{' '}
            {isPartRequiredForChangeType(draft.changeType) ? (
              <span aria-hidden="true">*</span>
            ) : null}
          </label>
          <input
            id="start-change-part"
            className={`cp-start-assessment-input${
              fieldErrors.partId ? ' cp-start-assessment-input--error' : ''
            }`}
            type="text"
            list="start-assessment-part-options"
            placeholder="e.g. CHG-904"
            value={effectiveDraft.partId}
            disabled={createMutation.isPending}
            onChange={(event) => updateDraft('partId', event.target.value)}
          />
          <datalist id="start-assessment-part-options">
            {parts.map((part) => (
              <option key={part.id} value={part.partNumber}>
                {part.name}
              </option>
            ))}
          </datalist>
          {fieldErrors.partId ? (
            <p className="cp-start-assessment-error" role="alert">
              {fieldErrors.partId}
            </p>
          ) : null}
        </div>

        <div className="cp-start-assessment-field">
          <label className="cp-start-assessment-label" htmlFor="start-change-date">
            Target implementation date
          </label>
          <input
            id="start-change-date"
            className="cp-start-assessment-input"
            type="date"
            value={draft.implementationDate}
            disabled={createMutation.isPending}
            onChange={(event) => updateDraft('implementationDate', event.target.value)}
          />
          {showPastDateWarning ? (
            <p className="cp-start-assessment-hint">
              This date is in the past; supplier certifications may already be flagged as expired.
            </p>
          ) : null}
        </div>

        <div className="cp-start-assessment-field">
          <label className="cp-start-assessment-label" htmlFor="start-change-owner">
            Owner <span aria-hidden="true">*</span>
          </label>
          <UserPicker
            id="start-change-owner"
            className={
              fieldErrors.ownerId
                ? 'cp-start-assessment-input cp-start-assessment-input--error cp-user-picker-input'
                : 'cp-start-assessment-input cp-user-picker-input'
            }
            value={draft.ownerId}
            displayValue={ownerDisplayName}
            placeholder="Search Jira users…"
            disabled={createMutation.isPending}
            searchUsers={intakeClient.searchUsers}
            onChange={(accountId) => {
              if (!accountId) {
                setOwnerDisplayName(undefined);
              }
              updateDraft('ownerId', accountId);
            }}
            onSelectUser={(user) => setOwnerDisplayName(user.displayName)}
          />
          {fieldErrors.ownerId ? (
            <p className="cp-start-assessment-error" role="alert">
              {fieldErrors.ownerId}
            </p>
          ) : null}
        </div>

        <div className="cp-start-assessment-field cp-start-assessment-field--full">
          <label className="cp-start-assessment-label" htmlFor="start-change-reason">
            Reason for change <span aria-hidden="true">*</span>
          </label>
          <input
            id="start-change-reason"
            className={`cp-start-assessment-input${
              fieldErrors.reason ? ' cp-start-assessment-input--error' : ''
            }`}
            type="text"
            placeholder="Why is this engineering change needed?"
            value={draft.reason}
            disabled={createMutation.isPending}
            onChange={(event) => updateDraft('reason', event.target.value)}
          />
          {fieldErrors.reason ? (
            <p className="cp-start-assessment-error" role="alert">
              {fieldErrors.reason}
            </p>
          ) : null}
        </div>

        <div className="cp-start-assessment-field cp-start-assessment-field--full">
          <label className="cp-start-assessment-label" htmlFor="start-change-description">
            Description
          </label>
          <textarea
            id="start-change-description"
            className="cp-start-assessment-textarea"
            rows={3}
            value={draft.description}
            disabled={createMutation.isPending}
            onChange={(event) => updateDraft('description', event.target.value)}
          />
        </div>

        <div className="cp-start-assessment-actions">
          <button
            type="button"
            className="cp-btn cp-btn-secondary"
            disabled={createMutation.isPending}
            onClick={() => setIsFormOpen(false)}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="cp-btn cp-btn-primary"
            disabled={createMutation.isPending || isOffline}
          >
            {createMutation.isPending ? 'Starting…' : 'Start assessment & scan'}
          </button>
        </div>
      </form>
    </section>
  );
}
