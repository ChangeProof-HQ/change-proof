import { useRef, useState, type FormEvent } from 'react';
import { StatusBadge } from '../../components/StatusBadge';
import { ConfirmationDialog } from '../../components/dialogs/ConfirmationDialog';
import { useDialogFocus } from './useDialogFocus';
import {
  mapAccessStatusToBadge,
  mapDispositionToBadge,
  type AgentFinding,
  type AgentResponse,
} from '../../api/schemas';
import './DraftAssessmentDrawer.css';

export interface DraftAssessmentDrawerProps {
  open: boolean;
  isLoading: boolean;
  isError: boolean;
  isApplying: boolean;
  response?: AgentResponse;
  applyError?: string | null;
  onAskQuestion: (question: string) => void;
  onApplyFindings: (findings: AgentFinding[]) => void;
  onClose: () => void;
}

/**
 * Side drawer for Rovo Impact Agent draft assessment and Q&A (FEAT-006, 02-change-workspace.md, NFR-034).
 */
export function DraftAssessmentDrawer({
  open,
  isLoading,
  isError,
  isApplying,
  response,
  applyError,
  onAskQuestion,
  onApplyFindings,
  onClose,
}: DraftAssessmentDrawerProps) {
  const [question, setQuestion] = useState('');
  const [acceptedIds, setAcceptedIds] = useState<Record<string, boolean>>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const askInputRef = useRef<HTMLInputElement | null>(null);

  // Drawer focus behavior (NFR-031): focus the ask input on open, trap Tab inside the panel,
  // close on Escape, and restore focus to the Ask agent trigger on close. Escape and Tab are
  // suppressed while applying; a nested confirmation dialog handles its own events first.
  useDialogFocus(open, panelRef, {
    onClose: () => {
      if (!isConfirmOpen) {
        onClose();
      }
    },
    isBusy: isApplying,
    initialFocusRef: askInputRef,
  });

  if (!open) {
    return null;
  }

  const findings = response?.findings ?? [];
  const acceptedFindings = findings.filter((f) => acceptedIds[f.id] && !f.accessBlocked);
  const isFallback = isError || response?.status === 'fallback';

  function toggleFinding(id: string) {
    setValidationError(null);
    setAcceptedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function handleAskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) {
      return;
    }
    onAskQuestion(trimmed);
  }

  function handleConfirmOpen() {
    if (acceptedFindings.length === 0) {
      setValidationError('Select at least one finding to confirm.');
      return;
    }
    setValidationError(null);
    setIsConfirmOpen(true);
  }

  return (
    <div className="cp-agent-drawer-overlay">
      <div
        className="cp-agent-drawer-backdrop"
        aria-hidden="true"
        onClick={isApplying ? undefined : onClose}
      />
      <aside
        ref={panelRef}
        className="cp-agent-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Draft assessment"
      >
        <div className="cp-agent-drawer-header">
          <h2 className="cp-agent-drawer-title">Draft assessment</h2>
          <button
            type="button"
            className="cp-btn cp-btn-ghost"
            onClick={onClose}
            disabled={isApplying}
          >
            Close
          </button>
        </div>

        <form className="cp-agent-ask-form" onSubmit={handleAskSubmit}>
          <label htmlFor="agent-question-input" className="cp-sr-only">
            Ask agent a question
          </label>
          <input
            ref={askInputRef}
            id="agent-question-input"
            type="text"
            className="cp-agent-ask-input"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask what this change touches or explain a gap…"
            disabled={isApplying}
          />
          <button
            type="submit"
            className="cp-btn cp-btn-secondary"
            disabled={isLoading || isApplying || !question.trim()}
          >
            Ask
          </button>
        </form>

        {isLoading ? (
          <div aria-label="Drafting assessment" className="cp-change-workspace">
            <p className="cp-change-banner-text">Drafting assessment from impact register…</p>
            <div className="cp-agent-skeleton" />
            <div className="cp-agent-skeleton" />
          </div>
        ) : isFallback ? (
          <div className="cp-change-banner cp-change-banner--warning" role="alert">
            <div className="cp-change-banner-body">
              <p className="cp-change-banner-title">Draft unavailable. Continue manually.</p>
              <p className="cp-change-banner-text">
                The impact register and coverage summary are unchanged.
              </p>
            </div>
          </div>
        ) : response ? (
          <>
            <div className="cp-change-banner cp-change-banner--info">
              <div className="cp-change-banner-body">
                <p className="cp-change-banner-title">Summary</p>
                <p className="cp-change-banner-text">{response.summary}</p>
                {response.truncated && response.totalArtifactCount ? (
                  <p className="cp-agent-citation">
                    Showing highest-severity findings from {response.totalArtifactCount} artifacts.
                  </p>
                ) : null}
              </div>
            </div>

            {findings.length > 0 ? (
              <div>
                <h3 className="cp-agent-section-heading">Proposed findings ({findings.length})</h3>
                <ul className="cp-agent-finding-list">
                  {findings.map((finding) => (
                    <li key={finding.id} className="cp-agent-finding-item">
                      <div className="cp-agent-finding-header">
                        <label className="cp-agent-finding-check">
                          <input
                            type="checkbox"
                            checked={Boolean(acceptedIds[finding.id])}
                            disabled={finding.accessBlocked || isApplying}
                            onChange={() => toggleFinding(finding.id)}
                          />
                          <span>{finding.artifactRef}</span>
                        </label>
                        <div style={{ display: 'flex', gap: 'var(--space-xs)' }}>
                          {finding.accessBlocked ? (
                            <StatusBadge
                              status={mapAccessStatusToBadge(finding.accessStatus)}
                              label="Access blocked"
                            />
                          ) : null}
                          <StatusBadge
                            status={mapDispositionToBadge(finding.proposedDisposition)}
                          />
                        </div>
                      </div>
                      {/* NFR-034: a finding on a restricted or missing artifact carries only
                          its redacted citation notice — rationale and citation text are agent
                          content about unreadable content and never reach the DOM. */}
                      {!finding.accessBlocked ? (
                        <p className="cp-change-banner-text">{finding.rationale}</p>
                      ) : null}
                      <p className="cp-agent-citation">
                        {finding.accessBlocked
                          ? (finding.redactionNotice ??
                            'Access blocked: restricted or missing artifact content is not cited.')
                          : `Citation: ${finding.citation}`}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {response.openQuestions.length > 0 ? (
              <div>
                <h3 className="cp-agent-section-heading">Open questions</h3>
                <ul className="cp-agent-list">
                  {response.openQuestions.map((q) => (
                    <li key={q.id}>
                      {q.question} ({q.relatedArtifactRefs.join(', ')})
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {response.recommendedActions.length > 0 ? (
              <div>
                <h3 className="cp-agent-section-heading">Recommended actions</h3>
                <ul className="cp-agent-list">
                  {response.recommendedActions.map((act) => (
                    <li key={act.id}>{act.action}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {response.conflicts && response.conflicts.length > 0 ? (
              <div>
                <h3 className="cp-agent-section-heading">Conflicts detected</h3>
                <ul className="cp-agent-list">
                  {response.conflicts.map((conflict, idx) => (
                    <li key={idx}>
                      {conflict.artifactRefs.join(' vs ')}: {conflict.description}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}

        {validationError ? (
          <p className="cp-change-error-text" role="alert">
            {validationError}
          </p>
        ) : null}

        {applyError ? (
          <p className="cp-change-error-text" role="alert">
            {applyError}
          </p>
        ) : null}

        <div className="cp-agent-footer">
          <button
            type="button"
            className="cp-btn cp-btn-ghost"
            onClick={onClose}
            disabled={isApplying}
          >
            Close
          </button>
          {findings.length > 0 && !isFallback ? (
            <button
              type="button"
              className="cp-btn cp-btn-primary"
              onClick={handleConfirmOpen}
              disabled={isApplying || isLoading}
            >
              Confirm dispositions
            </button>
          ) : null}
        </div>

        <ConfirmationDialog
          open={isConfirmOpen}
          title="Confirm proposed dispositions"
          body={`Apply ${acceptedFindings.length} accepted finding(s) as artifact dispositions?`}
          confirmLabel="Apply dispositions"
          cancelLabel="Cancel"
          isSubmitting={isApplying}
          onConfirm={() => {
            setIsConfirmOpen(false);
            onApplyFindings(acceptedFindings);
          }}
          onCancel={() => setIsConfirmOpen(false)}
        />
      </aside>
    </div>
  );
}
