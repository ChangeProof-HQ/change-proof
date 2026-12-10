import { useEffect, useRef, useState, type FormEvent } from 'react';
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

export type AgentChatMessage =
  | {
      id: string;
      role: 'user';
      text: string;
    }
  | {
      id: string;
      role: 'assistant';
      response?: AgentResponse;
      isError?: boolean;
    };

export interface DraftAssessmentDrawerProps {
  open: boolean;
  isLoading: boolean;
  isApplying: boolean;
  messages: AgentChatMessage[];
  applyError?: string | null;
  onDraftAssessment: () => void;
  onAskQuestion: (question: string) => void;
  onClearChat: () => void;
  onApplyFindings: (findings: AgentFinding[]) => void;
  onClose: () => void;
}

const STARTER_PROMPTS = [
  { label: 'Analyze impact with AI', kind: 'draft' as const },
  {
    label: 'Check SOP conflicts',
    kind: 'question' as const,
    question: 'Do any linked Confluence pages contradict our current dispositions?',
  },
  {
    label: 'Why is coverage incomplete?',
    kind: 'question' as const,
    question: 'Why is coverage incomplete and what is blocking CCB approval?',
  },
  {
    label: "Who's unassigned?",
    kind: 'question' as const,
    question: 'Which artifacts still have no reviewer assigned?',
  },
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return part;
  });
}

function FormattedAgentText({ text }: { text: string }) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const blocks: Array<{ type: 'p'; text: string } | { type: 'ul'; items: string[] }> = [];
  for (const line of lines) {
    if (line.startsWith('- ') || line.startsWith('* ')) {
      const itemText = line.slice(2).trim();
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'ul') {
        last.items.push(itemText);
      } else {
        blocks.push({ type: 'ul', items: [itemText] });
      }
    } else {
      blocks.push({ type: 'p', text: line });
    }
  }

  return (
    <>
      {blocks.map((block, idx) =>
        block.type === 'ul' ? (
          <ul key={idx} className="cp-agent-summary-list">
            {block.items.map((item, itemIdx) => (
              <li key={itemIdx}>{renderInlineBold(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={idx} className="cp-agent-summary-text">
            {renderInlineBold(block.text)}
          </p>
        ),
      )}
    </>
  );
}

function findingSelectionKey(messageId: string, findingId: string): string {
  return `${messageId}::${findingId}`;
}

/**
 * Multi-turn chat drawer for Rovo Impact Agent drafting & Q&A (FEAT-006, 02-change-workspace.md, NFR-034).
 */
export function DraftAssessmentDrawer({
  open,
  isLoading,
  isApplying,
  messages,
  applyError,
  onDraftAssessment,
  onAskQuestion,
  onClearChat,
  onApplyFindings,
  onClose,
}: DraftAssessmentDrawerProps) {
  const [question, setQuestion] = useState('');
  const [acceptedKeys, setAcceptedKeys] = useState<Record<string, boolean>>({});
  const [appliedKeys, setAppliedKeys] = useState<Record<string, boolean>>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const prevIsApplyingRef = useRef(isApplying);
  const panelRef = useRef<HTMLElement | null>(null);
  const askInputRef = useRef<HTMLInputElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useDialogFocus(open, panelRef, {
    onClose: () => {
      if (!isConfirmOpen) {
        onClose();
      }
    },
    isBusy: isApplying,
    initialFocusRef: askInputRef,
  });

  useEffect(() => {
    const wasApplying = prevIsApplyingRef.current;
    prevIsApplyingRef.current = isApplying;
    if (wasApplying && !isApplying && !applyError) {
      setAppliedKeys((prevApplied) => {
        const nextApplied = { ...prevApplied };
        for (const [key, isChecked] of Object.entries(acceptedKeys)) {
          if (isChecked) {
            nextApplied[key] = true;
          }
        }
        return nextApplied;
      });
      setAcceptedKeys({});
    }
  }, [isApplying, applyError, acceptedKeys]);

  useEffect(() => {
    if (open && threadEndRef.current && typeof threadEndRef.current.scrollIntoView === 'function') {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, messages.length, isLoading]);

  if (!open) {
    return null;
  }

  const allSelectableFindings: Array<{ key: string; finding: AgentFinding }> = [];
  for (const msg of messages) {
    if (msg.role === 'assistant' && msg.response && msg.response.status !== 'fallback') {
      for (const finding of msg.response.findings) {
        const key = findingSelectionKey(msg.id, finding.id);
        if (!appliedKeys[key] && !finding.accessBlocked) {
          allSelectableFindings.push({
            key,
            finding,
          });
        }
      }
    }
  }

  // Deduplicate by artifactId when confirming (latest checked finding wins if same artifact appeared twice).
  const acceptedByArtifactId = new Map<string, AgentFinding>();
  for (const { key, finding } of allSelectableFindings) {
    if (acceptedKeys[key] && !finding.accessBlocked) {
      acceptedByArtifactId.set(finding.artifactId, finding);
    }
  }
  const acceptedFindings = Array.from(acceptedByArtifactId.values());

  function toggleFinding(key: string) {
    setValidationError(null);
    setAcceptedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleAskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || isLoading || isApplying) {
      return;
    }
    setQuestion('');
    setValidationError(null);
    onAskQuestion(trimmed);
  }

  function handleClear() {
    setAcceptedKeys({});
    setAppliedKeys({});
    setValidationError(null);
    onClearChat();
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
        aria-label="Analyze impact with AI"
      >
        <div className="cp-agent-drawer-header">
          <h2 className="cp-agent-drawer-title">Analyze impact with AI</h2>
          <div className="cp-agent-drawer-header-actions">
            {messages.length > 0 ? (
              <button
                type="button"
                className="cp-btn cp-btn-ghost"
                onClick={handleClear}
                disabled={isLoading || isApplying}
              >
                New chat
              </button>
            ) : null}
            <button
              type="button"
              className="cp-btn cp-btn-ghost"
              onClick={onClose}
              disabled={isApplying}
            >
              Close
            </button>
          </div>
        </div>

        <div className="cp-agent-thread" aria-live="polite">
          {messages.length === 0 && !isLoading ? (
            <div className="cp-agent-welcome">
              <p className="cp-change-banner-title">Ask about this change</p>
              <p className="cp-change-banner-text">
                Ask any follow-up question across Jira, Teamwork Graph, Confluence SOPs, and Supply
                Chain Registry, or start with a quick action:
              </p>
              <div className="cp-agent-starter-grid">
                {STARTER_PROMPTS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    className="cp-agent-starter-chip"
                    disabled={isLoading || isApplying}
                    onClick={() => {
                      setValidationError(null);
                      if (starter.kind === 'draft') {
                        onDraftAssessment();
                      } else {
                        onAskQuestion(starter.question);
                      }
                    }}
                  >
                    {starter.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="cp-agent-msg-user">
                  {msg.text}
                </div>
              );
            }

            const resp = msg.response;
            const isFallback = msg.isError || resp?.status === 'fallback';
            if (isFallback || !resp) {
              return (
                <div key={msg.id} className="cp-agent-msg-assistant">
                  <div className="cp-change-banner cp-change-banner--warning" role="alert">
                    <div className="cp-change-banner-body">
                      <p className="cp-change-banner-title">
                        Draft unavailable. Continue manually.
                      </p>
                      <p className="cp-change-banner-text">
                        The impact register and coverage summary are unchanged.
                      </p>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="cp-agent-msg-assistant">
                <div className="cp-agent-summary-card">
                  <FormattedAgentText text={resp.summary} />
                  {resp.truncated && resp.totalArtifactCount ? (
                    <p className="cp-agent-citation">
                      Showing highest-severity findings from {resp.totalArtifactCount} artifacts.
                    </p>
                  ) : null}
                </div>

                {resp.findings.length > 0 ? (
                  <div>
                    <h3 className="cp-agent-section-heading">
                      Proposed findings ({resp.findings.length})
                    </h3>
                    <ul className="cp-agent-finding-list">
                      {resp.findings.map((finding) => {
                        const key = findingSelectionKey(msg.id, finding.id);
                        const isApplied = Boolean(appliedKeys[key]);
                        return (
                          <li key={key} className="cp-agent-finding-item">
                            <div className="cp-agent-finding-header">
                              <label className="cp-agent-finding-check">
                                <input
                                  type="checkbox"
                                  checked={Boolean(acceptedKeys[key])}
                                  disabled={finding.accessBlocked || isApplied || isApplying}
                                  onChange={() => toggleFinding(key)}
                                />
                                <span>{finding.artifactRef}</span>
                              </label>
                              <div style={{ display: 'flex', gap: 'var(--space-xs)' }}>
                                {isApplied ? (
                                  <StatusBadge status="complete" label="Applied" />
                                ) : null}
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
                            {/* NFR-034: restricted/missing findings omit rationale and cite only redaction notice. */}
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
                        );
                      })}
                    </ul>
                  </div>
                ) : null}

                {resp.openQuestions.length > 0 ? (
                  <details className="cp-agent-details">
                    <summary className="cp-agent-details-summary">
                      Open questions ({resp.openQuestions.length})
                    </summary>
                    <ul className="cp-agent-list">
                      {resp.openQuestions.map((q) => {
                        const readableRefs = q.relatedArtifactRefs.filter(
                          (ref) => !UUID_REGEX.test(ref),
                        );
                        return (
                          <li key={q.id}>
                            {renderInlineBold(q.question)}
                            {readableRefs.length > 0 ? ` (${readableRefs.join(', ')})` : ''}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                ) : null}

                {resp.recommendedActions.length > 0 ? (
                  <details className="cp-agent-details">
                    <summary className="cp-agent-details-summary">
                      Recommended actions ({resp.recommendedActions.length})
                    </summary>
                    <ul className="cp-agent-list">
                      {resp.recommendedActions.map((act) => (
                        <li key={act.id}>{act.action}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}

                {resp.conflicts && resp.conflicts.length > 0 ? (
                  <div>
                    <h3 className="cp-agent-section-heading">Conflicts detected</h3>
                    <ul className="cp-agent-list">
                      {resp.conflicts.map((conflict, idx) => (
                        <li key={idx}>
                          {conflict.artifactRefs.join(' vs ')}: {conflict.description}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            );
          })}

          {isLoading ? (
            <div aria-label="Analyzing impact" className="cp-agent-msg-assistant">
              <p className="cp-change-banner-text">Analyzing impact register…</p>
              <div className="cp-agent-skeleton" />
              <div className="cp-agent-skeleton" />
            </div>
          ) : null}
          <div ref={threadEndRef} />
        </div>

        <div className="cp-agent-composer">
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
              placeholder="Ask a question or follow up…"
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

          {allSelectableFindings.length > 0 ? (
            <div className="cp-agent-footer">
              <span className="cp-agent-citation">{acceptedFindings.length} selected to apply</span>
              <button
                type="button"
                className="cp-btn cp-btn-primary"
                onClick={handleConfirmOpen}
                disabled={isApplying || isLoading}
              >
                Confirm dispositions
              </button>
            </div>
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
