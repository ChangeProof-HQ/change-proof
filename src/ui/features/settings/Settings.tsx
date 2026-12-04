import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '../../components/AppShell';
import { PHASE_2_NAV_ITEMS } from '../../components/app-shell-nav';
import { CoverageBar } from '../../components/CoverageBar';
import { Select } from '../../components/Select';
import { StatusBadge } from '../../components/StatusBadge';
import { Toast } from '../../components/Toast';
import { ConfirmationDialog } from '../../components/dialogs/ConfirmationDialog';
import { APPROVAL_ROLE_OPTIONS } from '../../components/dialogs/approval-form-model';
import type { NotificationApiClient } from '../../components/notifications/notification-client';
import { useForgeRuntimeContext } from '../../bootstrap/forgeContext';
import { createBridgeSettingsClient, type SettingsApiClient } from '../../api/client';
import { SETTINGS_QUERY_KEY } from '../../api/queries';
import {
  DEFAULT_APPROVAL_POLICY,
  DEFAULT_SETTINGS_DRAFT,
  getBrokenIssueTypeFields,
  ISSUE_TYPE_MAPPING_FIELDS,
  serializeConfigForExport,
  validateSettingsDraft,
  type AppConfig,
  type AppConfigInput,
  type ApprovalPolicy,
  type IssueTypeMappingField,
  type SettingsDraft,
  type SettingsMetadata,
} from '../../api/schemas';
import { formatDisplayError } from '../../lib/format';
import { NotificationPreferencePanel } from './NotificationPreferencePanel';
import './Settings.css';

export interface SettingsProps {
  apiClient?: SettingsApiClient;
  notificationClient?: NotificationApiClient;
  onExportJson?: (json: string) => void;
}

const SETUP_STEPS = [
  'Projects & Data Scopes',
  'Issue Type Mapping',
  'Thresholds & Integrations',
] as const;

function configToDraft(config: AppConfig | null): SettingsDraft {
  if (!config) {
    return { ...DEFAULT_SETTINGS_DRAFT };
  }
  return {
    projectIds: [...config.projectIds],
    changeIssueTypeId: config.changeIssueTypeId,
    partIssueTypeId: config.partIssueTypeId,
    supplierIssueTypeId: config.supplierIssueTypeId,
    certificationIssueTypeId: config.certificationIssueTypeId,
    coverageThreshold: config.coverageThreshold,
    staleDocumentDays: config.staleDocumentDays,
    notificationRecipients: [...config.notificationRecipients],
    agentEnabled: config.agentEnabled,
    mcpEnabled: config.mcpEnabled,
    analyticsEnabled: config.analyticsEnabled,
    dataRetentionDays: config.dataRetentionDays,
    ...(config.approvalPolicy ? { approvalPolicy: config.approvalPolicy } : {}),
  };
}

function toggleArrayItem(list: readonly string[], item: string): string[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item];
}

function triggerJsonDownload(json: string) {
  if (typeof URL.createObjectURL !== 'function') {
    return;
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'changeproof-config.json';
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Settings and guided first-run setup screen (/settings, FEAT-008, NFR-031).
 */
export function Settings({ apiClient, notificationClient, onExportJson }: SettingsProps) {
  const client = useMemo(() => apiClient ?? createBridgeSettingsClient(), [apiClient]);
  const { accountId } = useForgeRuntimeContext();
  const queryClient = useQueryClient();

  const [draftEdits, setDraftEdits] = useState<Partial<SettingsDraft> | null>(null);
  const [setupStep, setSetupStep] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [pendingConfirmSave, setPendingConfirmSave] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const thresholdId = useId();
  const thresholdErrorId = useId();
  const staleDaysId = useId();
  const staleDaysErrorId = useId();
  const projectIdsErrorId = useId();

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false);
    }
    function handleOffline() {
      setIsOffline(true);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const settingsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: () => client.getSettings(),
  });

  const baseDraft = useMemo(
    () => configToDraft(settingsQuery.data?.config ?? null),
    [settingsQuery.data?.config],
  );
  const draft = useMemo<SettingsDraft>(
    () => (draftEdits ? { ...baseDraft, ...draftEdits } : baseDraft),
    [baseDraft, draftEdits],
  );

  const saveMutation = useMutation({
    mutationFn: (input: AppConfigInput) => client.saveSettings(input),
    onSuccess: (savedConfig) => {
      queryClient.setQueryData(SETTINGS_QUERY_KEY, (prev: typeof settingsQuery.data) =>
        prev ? { ...prev, config: savedConfig } : prev,
      );
      setDraftEdits(null);
      setFieldErrors({});
      setPendingConfirmSave(false);
      setSaveSuccessMessage('Configuration saved.');
      setAnnouncement('Settings saved successfully.');
    },
    onError: () => {
      setPendingConfirmSave(false);
      setSaveSuccessMessage(null);
      setAnnouncement('Failed to save settings.');
    },
  });

  const savedConfig = settingsQuery.data?.config ?? null;
  const metadata: SettingsMetadata | null = settingsQuery.data?.metadata ?? null;
  const isSetupMode = Boolean(settingsQuery.data && savedConfig === null);
  const isReadOnly = Boolean(metadata && !metadata.isAdmin);
  const isSaving = saveMutation.isPending;

  const brokenIssueTypeFields = useMemo(
    () => (metadata ? getBrokenIssueTypeFields(draft, metadata.availableIssueTypes) : []),
    [draft, metadata],
  );

  const removedProjects = useMemo(() => {
    if (!savedConfig) {
      return [];
    }
    return savedConfig.projectIds.filter((id) => !draft.projectIds.includes(id));
  }, [savedConfig, draft.projectIds]);

  const thresholdChanged = Boolean(
    savedConfig && draft.coverageThreshold !== savedConfig.coverageThreshold,
  );

  const contextLine = useMemo(() => {
    if (settingsQuery.isPending) {
      return 'Loading configuration…';
    }
    if (!savedConfig) {
      return 'Setup required';
    }
    const count = savedConfig.projectIds.length;
    return count === 1 ? '1 project in scope' : `${count} projects in scope`;
  }, [settingsQuery.isPending, savedConfig]);

  function updateDraft<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    setSaveSuccessMessage(null);
    setFieldErrors((prev) => {
      if (!(key in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setDraftEdits((prev) => ({ ...(prev ?? {}), [key]: value }));
  }

  function handleNextStep() {
    if (!metadata) {
      return;
    }
    const allErrors = validateSettingsDraft(draft, metadata.availableIssueTypes);
    if (setupStep === 0 && allErrors.projectIds) {
      setFieldErrors({ projectIds: allErrors.projectIds });
      return;
    }
    if (setupStep === 1) {
      const stepErrors: Record<string, string> = {};
      for (const { field } of ISSUE_TYPE_MAPPING_FIELDS) {
        if (allErrors[field]) {
          stepErrors[field] = allErrors[field];
        }
      }
      if (Object.keys(stepErrors).length > 0) {
        setFieldErrors(stepErrors);
        return;
      }
    }
    setFieldErrors({});
    setSetupStep((step) => Math.min(SETUP_STEPS.length - 1, step + 1));
  }

  function executeSave() {
    if (isOffline || isReadOnly || isSaving) {
      return;
    }
    saveMutation.mutate({
      projectIds: draft.projectIds,
      changeIssueTypeId: draft.changeIssueTypeId,
      partIssueTypeId: draft.partIssueTypeId,
      supplierIssueTypeId: draft.supplierIssueTypeId,
      certificationIssueTypeId: draft.certificationIssueTypeId,
      coverageThreshold: draft.coverageThreshold,
      staleDocumentDays: draft.staleDocumentDays,
      notificationRecipients: draft.notificationRecipients,
      agentEnabled: draft.agentEnabled,
      mcpEnabled: draft.mcpEnabled,
      analyticsEnabled: draft.analyticsEnabled,
      dataRetentionDays: draft.dataRetentionDays,
    });
  }

  function handleSaveRequest() {
    if (!metadata || isOffline || isReadOnly || isSaving) {
      return;
    }
    const errors = validateSettingsDraft(draft, metadata.availableIssueTypes);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSaveSuccessMessage(null);
      setAnnouncement('Fix validation errors before saving.');
      return;
    }
    if (removedProjects.length > 0) {
      setPendingConfirmSave(true);
      return;
    }
    executeSave();
  }

  /**
   * Enter-key submission mirrors the visible primary action: advancing the
   * setup wizard while first-run setup is in progress, saving the
   * configuration otherwise (FEAT-008, 06-settings.md).
   */
  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSetupMode && setupStep < SETUP_STEPS.length - 1) {
      handleNextStep();
    } else {
      handleSaveRequest();
    }
  }

  function handleRepairMapping(field: IssueTypeMappingField) {
    const firstValid = metadata?.availableIssueTypes[0]?.id ?? '';
    updateDraft(field, firstValid);
  }

  function handleExportConfig() {
    if (!savedConfig) {
      return;
    }
    const json = serializeConfigForExport(savedConfig);
    if (onExportJson) {
      onExportJson(json);
    } else {
      triggerJsonDownload(json);
    }
    setAnnouncement('Configuration exported as JSON.');
  }

  return (
    <AppShell title="Settings" context={contextLine} navItems={PHASE_2_NAV_ITEMS}>
      <div className="cp-settings">
        <div className="cp-sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {isOffline ? (
          <div className="cp-settings-banner cp-settings-banner--warning" role="alert">
            <div className="cp-settings-banner-body">
              <p className="cp-settings-banner-title">You are offline</p>
              <p className="cp-settings-banner-text">
                Changes are kept locally, but saving configuration is disabled until connectivity
                returns.
              </p>
            </div>
          </div>
        ) : null}

        {settingsQuery.isPending ? (
          <section className="cp-settings-skeleton" aria-label="Loading settings" aria-busy="true">
            <div className="cp-settings-skeleton-block" />
            <div className="cp-settings-skeleton-block" />
            <div className="cp-settings-skeleton-block" />
          </section>
        ) : null}

        {settingsQuery.isError ? (
          <div className="cp-settings-banner cp-settings-banner--error" role="alert">
            <div className="cp-settings-banner-body">
              <p className="cp-settings-banner-title">Unable to load settings</p>
              <p className="cp-settings-banner-text">
                {formatDisplayError(
                  settingsQuery.error,
                  'An unexpected error occurred while loading configuration.',
                )}
              </p>
            </div>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => settingsQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : null}

        {!settingsQuery.isPending && !settingsQuery.isError && metadata ? (
          <>
            {metadata.availableProjects.length === 0 ? (
              <div className="cp-settings-banner cp-settings-banner--error" role="alert">
                <div className="cp-settings-banner-body">
                  <p className="cp-settings-banner-title">No eligible Jira projects found</p>
                  <p className="cp-settings-banner-text">
                    ChangeProof requires at least one Jira software or product project where you
                    hold administrator permissions.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {isReadOnly ? (
                  <div className="cp-settings-banner cp-settings-banner--info" role="status">
                    <div className="cp-settings-banner-body">
                      <p className="cp-settings-banner-title">Read-only view</p>
                      <p className="cp-settings-banner-text">
                        Only Atlassian administrators can modify ChangeProof configuration.
                      </p>
                    </div>
                  </div>
                ) : null}

                <Toast
                  title={saveMutation.isError ? 'Failed to save configuration' : undefined}
                  message={
                    saveMutation.isError
                      ? 'Your previous saved configuration remains intact. Review your changes and try again.'
                      : null
                  }
                  variant="error"
                  action={{
                    label: 'Retry',
                    onClick: executeSave,
                    disabled: isOffline || isSaving,
                  }}
                  onDismiss={() => saveMutation.reset()}
                />

                <Toast
                  message={saveSuccessMessage}
                  variant="success"
                  onDismiss={() => setSaveSuccessMessage(null)}
                />

                {thresholdChanged ? (
                  <div className="cp-settings-banner cp-settings-banner--warning" role="status">
                    <div className="cp-settings-banner-body">
                      <p className="cp-settings-banner-title">Coverage threshold changed</p>
                      <p className="cp-settings-banner-text">
                        New coverage calculations will use {draft.coverageThreshold}%, and existing
                        changes will display a threshold-change banner.
                      </p>
                    </div>
                  </div>
                ) : null}

                {isSetupMode ? (
                  <nav aria-label="Setup steps">
                    <ol className="cp-settings-stepper">
                      {SETUP_STEPS.map((label, index) => {
                        const stateClass =
                          index === setupStep
                            ? 'cp-settings-step cp-settings-step--active'
                            : index < setupStep
                              ? 'cp-settings-step cp-settings-step--done'
                              : 'cp-settings-step';
                        return (
                          <li
                            key={label}
                            className={stateClass}
                            aria-current={index === setupStep ? 'step' : undefined}
                          >
                            <span className="cp-settings-step-number" aria-hidden="true">
                              {index + 1}
                            </span>
                            <span className="cp-settings-step-label">{label}</span>
                          </li>
                        );
                      })}
                    </ol>
                  </nav>
                ) : null}

                <form
                  className="cp-settings-form"
                  aria-label="ChangeProof configuration"
                  onSubmit={handleFormSubmit}
                  noValidate
                >
                  {!isSetupMode || setupStep === 0 ? (
                    <section className="cp-settings-section" aria-labelledby="projects-heading">
                      <h2 id="projects-heading" className="cp-settings-section-title">
                        Projects &amp; Data Scopes
                      </h2>
                      {isSetupMode && metadata.requestedScopes.length > 0 ? (
                        <div>
                          <p className="cp-settings-section-desc">
                            ChangeProof requests the following Atlassian data scopes:
                          </p>
                          <ul className="cp-settings-scope-list">
                            {metadata.requestedScopes.map((scope) => (
                              <li key={scope}>{scope}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      <fieldset className="cp-settings-fieldset" disabled={isReadOnly || isSaving}>
                        <legend className="cp-settings-legend">Jira projects in scope</legend>
                        <div className="cp-settings-checkbox-list">
                          {metadata.availableProjects.map((project) => {
                            const checked = draft.projectIds.includes(project.id);
                            return (
                              <label key={project.id} className="cp-settings-checkbox-item">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  aria-invalid={Boolean(fieldErrors.projectIds)}
                                  aria-describedby={
                                    fieldErrors.projectIds ? projectIdsErrorId : undefined
                                  }
                                  onChange={() =>
                                    updateDraft(
                                      'projectIds',
                                      toggleArrayItem(draft.projectIds, project.id),
                                    )
                                  }
                                />
                                <span>
                                  {project.key} — {project.name}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                      {fieldErrors.projectIds ? (
                        <p id={projectIdsErrorId} className="cp-settings-error-text" role="alert">
                          {fieldErrors.projectIds}
                        </p>
                      ) : null}
                      {removedProjects.length > 0 ? (
                        <p className="cp-settings-help-text">
                          Removing a project keeps existing change records readable but prevents new
                          scans in that project.
                        </p>
                      ) : null}
                    </section>
                  ) : null}

                  {!isSetupMode || setupStep === 1 ? (
                    <section className="cp-settings-section" aria-labelledby="issue-types-heading">
                      <h2 id="issue-types-heading" className="cp-settings-section-title">
                        Issue Type Mapping
                      </h2>
                      <p className="cp-settings-section-desc">
                        Map your Jira issue types to ChangeProof change, part, supplier, and
                        certification records.
                      </p>

                      {brokenIssueTypeFields.length > 0 ? (
                        <div
                          className="cp-settings-banner cp-settings-banner--warning"
                          role="alert"
                        >
                          <div className="cp-settings-banner-body">
                            <p className="cp-settings-banner-title">Broken issue type mapping</p>
                            <p className="cp-settings-banner-text">
                              One or more mapped issue types were deleted in Jira. Use Repair
                              mapping to select a valid replacement.
                            </p>
                          </div>
                        </div>
                      ) : null}

                      {ISSUE_TYPE_MAPPING_FIELDS.map(({ field, label }) => {
                        const selectId = `settings-${field}`;
                        const isBroken = brokenIssueTypeFields.includes(field);
                        const errorMsg = fieldErrors[field];
                        return (
                          <div key={field} className="cp-settings-field">
                            <div className="cp-settings-field-row">
                              <label htmlFor={selectId} className="cp-settings-label">
                                {label}
                              </label>
                              {isBroken ? (
                                <StatusBadge status="missing" label="Broken mapping" />
                              ) : null}
                            </div>
                            <div className="cp-settings-field-row">
                              <Select
                                id={selectId}
                                value={isBroken ? '' : draft[field]}
                                placeholder="Select an issue type…"
                                options={[
                                  { value: '', label: 'Select an issue type…' },
                                  ...metadata.availableIssueTypes.map((issueType) => ({
                                    value: issueType.id,
                                    label: issueType.name,
                                  })),
                                ]}
                                disabled={isReadOnly || isSaving}
                                ariaLabel={label}
                                ariaInvalid={Boolean(errorMsg)}
                                ariaDescribedBy={errorMsg ? `${selectId}-error` : undefined}
                                onChange={(nextValue) => updateDraft(field, nextValue)}
                              />
                              {isBroken && !isReadOnly ? (
                                <button
                                  type="button"
                                  className="cp-btn cp-btn-secondary"
                                  onClick={() => handleRepairMapping(field)}
                                  disabled={isSaving}
                                >
                                  Repair mapping
                                </button>
                              ) : null}
                            </div>
                            {errorMsg ? (
                              <p
                                id={`${selectId}-error`}
                                className="cp-settings-error-text"
                                role="alert"
                              >
                                {errorMsg}
                              </p>
                            ) : null}
                          </div>
                        );
                      })}
                    </section>
                  ) : null}

                  {!isSetupMode || setupStep === 2 ? (
                    <section className="cp-settings-section" aria-labelledby="thresholds-heading">
                      <h2 id="thresholds-heading" className="cp-settings-section-title">
                        Thresholds, Notifications &amp; Integrations
                      </h2>

                      <div className="cp-settings-field">
                        <label htmlFor={thresholdId} className="cp-settings-label">
                          Coverage threshold (%)
                        </label>
                        <input
                          id={thresholdId}
                          type="number"
                          className={
                            fieldErrors.coverageThreshold
                              ? 'cp-settings-input cp-settings-input--error'
                              : 'cp-settings-input'
                          }
                          value={draft.coverageThreshold}
                          disabled={isReadOnly || isSaving}
                          aria-invalid={Boolean(fieldErrors.coverageThreshold)}
                          aria-describedby={
                            fieldErrors.coverageThreshold ? thresholdErrorId : undefined
                          }
                          onChange={(event) =>
                            updateDraft('coverageThreshold', Number(event.target.value))
                          }
                        />
                        <CoverageBar
                          value={draft.coverageThreshold}
                          threshold={draft.coverageThreshold}
                          ariaLabel="Configured coverage threshold preview"
                        />
                        {fieldErrors.coverageThreshold ? (
                          <p id={thresholdErrorId} className="cp-settings-error-text" role="alert">
                            {fieldErrors.coverageThreshold}
                          </p>
                        ) : null}
                      </div>

                      <div className="cp-settings-field">
                        <label htmlFor={staleDaysId} className="cp-settings-label">
                          Stale-document window (days)
                        </label>
                        <input
                          id={staleDaysId}
                          type="number"
                          className={
                            fieldErrors.staleDocumentDays
                              ? 'cp-settings-input cp-settings-input--error'
                              : 'cp-settings-input'
                          }
                          value={draft.staleDocumentDays}
                          disabled={isReadOnly || isSaving}
                          aria-invalid={Boolean(fieldErrors.staleDocumentDays)}
                          aria-describedby={
                            fieldErrors.staleDocumentDays ? staleDaysErrorId : undefined
                          }
                          onChange={(event) =>
                            updateDraft('staleDocumentDays', Number(event.target.value))
                          }
                        />
                        {fieldErrors.staleDocumentDays ? (
                          <p id={staleDaysErrorId} className="cp-settings-error-text" role="alert">
                            {fieldErrors.staleDocumentDays}
                          </p>
                        ) : null}
                      </div>

                      <fieldset className="cp-settings-fieldset" disabled={isReadOnly || isSaving}>
                        <legend className="cp-settings-legend">Notification recipients</legend>
                        <div className="cp-settings-checkbox-list">
                          {metadata.availableRecipients.map((recipient) => (
                            <label key={recipient.accountId} className="cp-settings-checkbox-item">
                              <input
                                type="checkbox"
                                checked={draft.notificationRecipients.includes(recipient.accountId)}
                                onChange={() =>
                                  updateDraft(
                                    'notificationRecipients',
                                    toggleArrayItem(
                                      draft.notificationRecipients,
                                      recipient.accountId,
                                    ),
                                  )
                                }
                              />
                              <span>{recipient.displayName}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>

                      <NotificationPreferencePanel
                        client={notificationClient}
                        accountId={accountId}
                        isOffline={isOffline}
                        onAnnounce={setAnnouncement}
                      />

                      <fieldset className="cp-settings-fieldset" disabled={isReadOnly || isSaving}>
                        <legend className="cp-settings-legend">CCB Approval Policy</legend>
                        <p className="cp-settings-help-text">
                          Define how many days board members have to vote and which roles are
                          required by change category and risk level.
                        </p>

                        <div className="cp-settings-field">
                          <label htmlFor="approval-voting-days" className="cp-settings-label">
                            Default voting deadline (days)
                          </label>
                          <input
                            id="approval-voting-days"
                            type="number"
                            min={1}
                            max={90}
                            className="cp-settings-input"
                            value={
                              (draft.approvalPolicy ?? DEFAULT_APPROVAL_POLICY).defaultVotingDays
                            }
                            onChange={(event) => {
                              const current = draft.approvalPolicy ?? DEFAULT_APPROVAL_POLICY;
                              const days = Math.max(
                                1,
                                Math.min(90, Number(event.target.value) || 3),
                              );
                              updateDraft('approvalPolicy', {
                                ...current,
                                defaultVotingDays: days,
                              });
                            }}
                          />
                        </div>

                        {(
                          [
                            {
                              groupLabel: 'Software / Process / Documentation',
                              types: ['software', 'process', 'documentation', 'other'],
                              sampleType: 'software',
                            },
                            {
                              groupLabel: 'Hardware (Design / Material / Supplier)',
                              types: ['design', 'material', 'supplier'],
                              sampleType: 'design',
                            },
                          ] as const
                        ).map((group) => (
                          <div key={group.sampleType} className="cp-settings-field">
                            <p className="cp-settings-label">{group.groupLabel}</p>
                            {(['low', 'medium', 'high'] as const).map((risk) => {
                              const currentPolicy: ApprovalPolicy =
                                draft.approvalPolicy ?? DEFAULT_APPROVAL_POLICY;
                              const activeRoles =
                                currentPolicy.rules[`${group.sampleType}:${risk}`] ?? [];
                              const selectableRoles = APPROVAL_ROLE_OPTIONS.filter((opt) =>
                                [
                                  'engineering',
                                  'quality',
                                  'manufacturing',
                                  'document_control',
                                  'supplier_quality',
                                ].includes(opt.value),
                              );
                              return (
                                <div key={risk} className="cp-settings-checkbox-list">
                                  <span className="cp-settings-help-text">
                                    {risk === 'high' ? 'High / Critical' : risk.toUpperCase()}:
                                  </span>
                                  {selectableRoles.map((roleOpt) => {
                                    const checked = activeRoles.includes(roleOpt.value);
                                    return (
                                      <label
                                        key={roleOpt.value}
                                        className="cp-settings-checkbox-item"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => {
                                            const nextForGroup = checked
                                              ? activeRoles.filter((r) => r !== roleOpt.value)
                                              : [...activeRoles, roleOpt.value];
                                            const nextRules = { ...currentPolicy.rules };
                                            for (const t of group.types) {
                                              if (risk === 'high') {
                                                nextRules[`${t}:high`] = nextForGroup;
                                                nextRules[`${t}:critical`] = nextForGroup;
                                              } else {
                                                nextRules[`${t}:${risk}`] = nextForGroup;
                                              }
                                            }
                                            updateDraft('approvalPolicy', {
                                              ...currentPolicy,
                                              rules: nextRules,
                                            });
                                          }}
                                        />
                                        <span>{roleOpt.label}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </fieldset>

                      <div>
                        <div className="cp-settings-toggle-row">
                          <div>
                            <label htmlFor="toggle-agent" className="cp-settings-label">
                              Enable Rovo agent and AI drafting
                            </label>
                            {!metadata.integrationsAvailability.agentAvailable ? (
                              <p className="cp-settings-help-text">
                                {metadata.integrationsAvailability.agentUnavailableReason ??
                                  'Rovo agent is unavailable in this environment.'}
                              </p>
                            ) : null}
                          </div>
                          <input
                            id="toggle-agent"
                            type="checkbox"
                            checked={draft.agentEnabled}
                            disabled={
                              isReadOnly ||
                              isSaving ||
                              !metadata.integrationsAvailability.agentAvailable
                            }
                            onChange={(event) => updateDraft('agentEnabled', event.target.checked)}
                          />
                        </div>

                        <div className="cp-settings-toggle-row">
                          <div>
                            <label htmlFor="toggle-mcp" className="cp-settings-label">
                              Enable read-only MCP tools
                            </label>
                            {!metadata.integrationsAvailability.mcpAvailable ? (
                              <p className="cp-settings-help-text">
                                {metadata.integrationsAvailability.mcpUnavailableReason ??
                                  'MCP tools are unavailable in this environment.'}
                              </p>
                            ) : null}
                          </div>
                          <input
                            id="toggle-mcp"
                            type="checkbox"
                            checked={draft.mcpEnabled}
                            disabled={
                              isReadOnly ||
                              isSaving ||
                              !metadata.integrationsAvailability.mcpAvailable
                            }
                            onChange={(event) => updateDraft('mcpEnabled', event.target.checked)}
                          />
                        </div>

                        <div className="cp-settings-toggle-row">
                          <div>
                            <label htmlFor="toggle-analytics" className="cp-settings-label">
                              Enable product analytics
                            </label>
                          </div>
                          <input
                            id="toggle-analytics"
                            type="checkbox"
                            checked={draft.analyticsEnabled}
                            disabled={isReadOnly || isSaving}
                            onChange={(event) =>
                              updateDraft('analyticsEnabled', event.target.checked)
                            }
                          />
                        </div>
                      </div>
                    </section>
                  ) : null}

                  <div className="cp-settings-actions">
                    <div className="cp-settings-actions-group">
                      {savedConfig ? (
                        <button
                          type="button"
                          className="cp-btn cp-btn-secondary"
                          onClick={handleExportConfig}
                          disabled={isSaving}
                        >
                          Export JSON
                        </button>
                      ) : null}
                    </div>

                    <div className="cp-settings-actions-group">
                      {isSetupMode && setupStep > 0 ? (
                        <button
                          type="button"
                          className="cp-btn cp-btn-ghost"
                          onClick={() => {
                            setFieldErrors({});
                            setSetupStep((step) => Math.max(0, step - 1));
                          }}
                          disabled={isSaving}
                        >
                          Back
                        </button>
                      ) : null}

                      {isSetupMode && setupStep < SETUP_STEPS.length - 1 ? (
                        <button
                          type="button"
                          className="cp-btn cp-btn-primary"
                          onClick={handleNextStep}
                          disabled={isReadOnly || isSaving}
                        >
                          Next
                        </button>
                      ) : (
                        <button
                          type="submit"
                          className="cp-btn cp-btn-primary"
                          disabled={isReadOnly || isSaving || isOffline}
                        >
                          {isSaving ? 'Saving…' : 'Save configuration'}
                        </button>
                      )}
                    </div>
                  </div>
                </form>
              </>
            )}
          </>
        ) : null}

        <ConfirmationDialog
          open={pendingConfirmSave}
          title="Remove project from scope"
          body="Removing a project keeps existing change records readable, but prevents new scans in that project."
          confirmLabel="Save changes"
          cancelLabel="Cancel"
          tone="destructive"
          isSubmitting={isSaving}
          onConfirm={executeSave}
          onCancel={() => setPendingConfirmSave(false)}
        />
      </div>
    </AppShell>
  );
}
