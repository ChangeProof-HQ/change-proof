import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBridgeRegistryClient, type RegistryApiClient } from '../../api/client';
import {
  csvImportPollOptions,
  invalidateRegistryWrites,
  registryCsvImportQueryKey,
} from '../../api/queries';
import type { CsvImportSummary, DuplicateStrategy, RegistryEntityType } from '../../api/schemas';
import { formatDisplayError, formatLabel } from '../../lib/format';
import { SemanticIcon } from '../../components/icons';
import { Field, RegistryModal } from './RegistryModal';
import {
  CSV_ENTITY_LABELS,
  CSV_HEADER_TEMPLATES,
  countCsvDataRows,
  duplicateRowErrors,
  hasDuplicateRowErrors,
  newRegistryIdempotencyKey,
  type RegistryTab,
} from './registry-model';

export interface ImportCsvModalProps {
  tab: RegistryTab;
  apiClient?: RegistryApiClient;
  onClose: () => void;
  onImported: (message: string) => void;
}

const BACKGROUND_IMPORT_THRESHOLD = 1000;

const TAB_ENTITY: Record<RegistryTab, RegistryEntityType> = {
  parts: 'part',
  suppliers: 'supplier',
  certifications: 'certification',
};

/**
 * CSV import modal (FEAT-009, 04-registry.md): validates row by row, offers merge or link
 * when duplicate keys are found, and polls a background import above 1,000 rows. The modal
 * stays open until the import resolves.
 */
export function ImportCsvModal({ tab, apiClient, onClose, onImported }: ImportCsvModalProps) {
  const client = useMemo(() => apiClient ?? createBridgeRegistryClient(), [apiClient]);
  const queryClient = useQueryClient();
  const entityType = TAB_ENTITY[tab];
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [summary, setSummary] = useState<CsvImportSummary | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicatesDismissed, setDuplicatesDismissed] = useState(false);
  const completedJobRef = useRef<string | null>(null);

  const estimatedRows = countCsvDataRows(csvText);
  const shouldPoll = Boolean(
    summary?.background && summary.stage !== 'completed' && summary.stage !== 'failed',
  );

  const statusQuery = useQuery({
    queryKey: registryCsvImportQueryKey(summary?.jobId ?? ''),
    queryFn: () => client.getCsvImportStatus(summary?.jobId ?? ''),
    enabled: shouldPoll,
    ...csvImportPollOptions,
  });

  const activeSummary = statusQuery.data ?? summary;
  const isPolling = Boolean(
    activeSummary?.background &&
    (activeSummary.stage === 'queued' || activeSummary.stage === 'running'),
  );

  useEffect(() => {
    if (!statusQuery.data) {
      return;
    }
    const { stage, jobId } = statusQuery.data;
    if ((stage === 'completed' || stage === 'failed') && completedJobRef.current !== jobId) {
      completedJobRef.current = jobId;
      void invalidateRegistryWrites(queryClient);
      if (stage === 'completed') {
        onImported(importSummaryMessage(statusQuery.data));
      }
    }
  }, [onImported, queryClient, statusQuery.data]);

  const mutation = useMutation({
    mutationFn: (strategy: DuplicateStrategy) =>
      client.startCsvImport({
        entityType,
        csvText,
        duplicateStrategy: strategy,
        idempotencyKey: newRegistryIdempotencyKey('csv-import'),
      }),
    onSuccess: async (result) => {
      setSubmitError(null);
      setSummary(result);
      setDuplicatesDismissed(false);
      if (!result.background) {
        await invalidateRegistryWrites(queryClient);
        onImported(importSummaryMessage(result));
      }
    },
    onError: (error) => {
      setSubmitError(formatDisplayError(error, 'Unable to import this CSV.'));
    },
  });

  async function handleFile(file: File | undefined) {
    setFileError(null);
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      setCsvText(text);
      setFileName(file.name);
      setSummary(null);
      setSubmitError(null);
    } catch {
      setFileError('This file could not be read. Paste its rows into the text area instead.');
    }
  }

  function runImport(strategy: DuplicateStrategy) {
    setSubmitError(null);
    setDuplicatesDismissed(false);
    mutation.mutate(strategy);
  }

  const busy = mutation.isPending || isPolling;
  const duplicates = duplicateRowErrors(activeSummary);
  const showDuplicatePrompt =
    hasDuplicateRowErrors(activeSummary) && duplicates.length > 0 && !duplicatesDismissed;
  const completed = activeSummary?.stage === 'completed';
  const failed = activeSummary?.stage === 'failed';

  return (
    <RegistryModal
      title={`Import ${CSV_ENTITY_LABELS[entityType]}`}
      description={`Upload a CSV of ${CSV_ENTITY_LABELS[entityType]}. Required headers: ${CSV_HEADER_TEMPLATES[entityType]}`}
      busy={busy}
      onClose={onClose}
      footer={
        completed ? (
          <button type="button" className="cp-btn cp-btn-primary" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="cp-btn cp-btn-primary"
              onClick={() => runImport('reject')}
              disabled={busy || !csvText.trim()}
            >
              {busy ? 'Importing…' : 'Import CSV'}
            </button>
          </>
        )
      }
    >
      {submitError ? (
        <div className="cp-registry-banner cp-registry-banner--error" role="alert">
          <p className="cp-registry-banner-text">{submitError}</p>
          <button
            type="button"
            className="cp-btn cp-btn-secondary"
            onClick={() => runImport('reject')}
            disabled={busy}
          >
            Retry
          </button>
        </div>
      ) : null}

      {failed ? (
        <div className="cp-registry-banner cp-registry-banner--error" role="alert">
          <p className="cp-registry-banner-text">
            The background import failed after {activeSummary?.processedRows ?? 0} of{' '}
            {activeSummary?.totalRows ?? 0} rows. Check the file and import again.
          </p>
        </div>
      ) : null}

      {!completed ? (
        <div className="cp-registry-form">
          <Field label="CSV file" htmlFor="registry-csv-file" error={fileError ?? undefined}>
            <input
              id="registry-csv-file"
              type="file"
              accept=".csv,text/csv"
              className="cp-registry-file"
              disabled={busy}
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
          </Field>
          {fileName ? <p className="cp-registry-hint">Selected file: {fileName}</p> : null}
          <Field
            label="CSV rows"
            htmlFor="registry-csv-text"
            hint="A header row is required. Paste rows here or choose a file above."
          >
            <textarea
              id="registry-csv-text"
              className="cp-registry-textarea"
              rows={6}
              value={csvText}
              disabled={busy}
              placeholder={CSV_HEADER_TEMPLATES[entityType]}
              onChange={(event) => {
                setCsvText(event.target.value);
                setSummary(null);
              }}
            />
          </Field>
          {estimatedRows > 0 ? (
            <p className="cp-registry-hint">
              {estimatedRows} data row{estimatedRows === 1 ? '' : 's'} detected.
              {estimatedRows > BACKGROUND_IMPORT_THRESHOLD
                ? ' Files above 1,000 rows import in the background with progress.'
                : ''}
            </p>
          ) : null}
        </div>
      ) : null}

      {activeSummary && (isPolling || activeSummary.background) ? (
        <section className="cp-registry-progress" aria-label="Import progress">
          <div className="cp-registry-progress-head">
            <span className="cp-registry-link-title">
              {completed
                ? 'Import complete'
                : failed
                  ? 'Import failed'
                  : `Importing ${activeSummary.processedRows} of ${activeSummary.totalRows} rows`}
            </span>
            <span className="cp-registry-link-meta">{formatLabel(activeSummary.stage)}</span>
          </div>
          <progress
            className="cp-registry-progress-bar"
            value={activeSummary.processedRows}
            max={Math.max(1, activeSummary.totalRows)}
          />
          <p className="cp-registry-hint" role="status">
            {activeSummary.created} created · {activeSummary.updated} updated ·{' '}
            {activeSummary.linked} linked · {activeSummary.rejected} rejected
          </p>
        </section>
      ) : null}

      {completed ? (
        <section className="cp-registry-import-summary" aria-label="Import summary">
          <div className="cp-registry-import-summary-head">
            <SemanticIcon name="disposition" size="md" />
            <p className="cp-registry-link-title">
              {activeSummary?.created ?? 0} created · {activeSummary?.updated ?? 0} updated ·{' '}
              {activeSummary?.linked ?? 0} linked · {activeSummary?.rejected ?? 0} rejected
            </p>
          </div>
          {activeSummary && activeSummary.errors.length > 0 ? (
            <div>
              <h3 className="cp-registry-section-heading">Rejected rows</h3>
              <ul className="cp-registry-row-errors">
                {activeSummary.errors.map((error) => (
                  <li key={`${error.row}-${error.message}`} className="cp-registry-row-error">
                    <span className="cp-registry-mono">Row {error.row}</span>
                    <span>{error.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="cp-registry-hint">Every row was imported.</p>
          )}
        </section>
      ) : null}

      {showDuplicatePrompt ? (
        <section className="cp-registry-duplicate-prompt" aria-label="Duplicate records">
          <h3 className="cp-registry-section-heading">Duplicate records found</h3>
          <p className="cp-registry-detail-copy">
            {duplicates.length} row{duplicates.length === 1 ? '' : 's'} reuse an existing key. Merge
            updates the existing record; link keeps it and links the row without overwriting it. No
            silent duplicate is created.
          </p>
          <ul className="cp-registry-row-errors">
            {duplicates.map((error) => (
              <li key={`${error.row}-${error.message}`} className="cp-registry-row-error">
                <span className="cp-registry-mono">Row {error.row}</span>
                <span>{error.message}</span>
              </li>
            ))}
          </ul>
          <div className="cp-registry-duplicate-actions">
            <button
              type="button"
              className="cp-btn cp-btn-primary"
              onClick={() => runImport('merge')}
              disabled={busy}
            >
              Merge duplicates
            </button>
            <button
              type="button"
              className="cp-btn cp-btn-secondary"
              onClick={() => runImport('link')}
              disabled={busy}
            >
              Link duplicates
            </button>
            <button
              type="button"
              className="cp-btn cp-btn-ghost"
              onClick={() => setDuplicatesDismissed(true)}
              disabled={busy}
            >
              Keep rejected rows
            </button>
          </div>
        </section>
      ) : null}
    </RegistryModal>
  );
}

function importSummaryMessage(summary: CsvImportSummary): string {
  return `Imported ${summary.created} new record(s), updated ${summary.updated}, linked ${summary.linked}; ${summary.rejected} row(s) rejected.`;
}
