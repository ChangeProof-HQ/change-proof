import type { ComponentType } from 'react';
import type { NewCoreIconProps } from '@atlaskit/icon/types';
import AddIcon from '@atlaskit/icon/core/add';
import ChartBarIcon from '@atlaskit/icon/core/chart-bar';
import CheckCircleIcon from '@atlaskit/icon/core/check-circle';
import ChevronDownIcon from '@atlaskit/icon/core/chevron-down';
import CheckMarkIcon from '@atlaskit/icon/core/check-mark';
import ClockIcon from '@atlaskit/icon/core/clock';
import CloseIcon from '@atlaskit/icon/core/close';
import CrossCircleIcon from '@atlaskit/icon/core/cross-circle';
import DataFlowIcon from '@atlaskit/icon/core/data-flow';
import DownloadIcon from '@atlaskit/icon/core/download';
import FilterIcon from '@atlaskit/icon/core/filter';
import LinkExternalIcon from '@atlaskit/icon/core/link-external';
import LinkBrokenIcon from '@atlaskit/icon/core/link-broken';
import LockLockedIcon from '@atlaskit/icon/core/lock-locked';
import NotificationIcon from '@atlaskit/icon/core/notification';
import PersonIcon from '@atlaskit/icon/core/person';
import PriorityCriticalIcon from '@atlaskit/icon/core/priority-critical';
import PriorityHighIcon from '@atlaskit/icon/core/priority-high';
import PriorityLowIcon from '@atlaskit/icon/core/priority-low';
import PriorityMediumIcon from '@atlaskit/icon/core/priority-medium';
import QuestionCircleIcon from '@atlaskit/icon/core/question-circle';
import SearchIcon from '@atlaskit/icon/core/search';
import SettingsIcon from '@atlaskit/icon/core/settings';
import ShieldIcon from '@atlaskit/icon/core/shield';
import StatusInformationIcon from '@atlaskit/icon/core/status-information';
import TableIcon from '@atlaskit/icon/core/table';
import UploadIcon from '@atlaskit/icon/core/upload';
import WarningIcon from '@atlaskit/icon/core/warning';
import './icons.css';

export type SemanticIconName =
  | 'impact'
  | 'disposition'
  | 'coverage'
  | 'gap'
  | 'settings'
  | 'search'
  | 'filter'
  | 'add'
  | 'upload'
  | 'download'
  | 'external-link'
  | 'chevron-down'
  | 'close'
  | 'clock'
  | 'table'
  | 'person'
  | 'shield'
  | 'check-mark'
  | 'cross-circle'
  | 'lock'
  | 'notification'
  | 'question'
  | 'info'
  | 'warning'
  | 'risk-low'
  | 'risk-medium'
  | 'risk-high'
  | 'risk-critical';

/**
 * Semantic product names mapped onto Atlassian core glyphs (Discipline 1: icons come from the
 * Atlassian set, never glyph characters or inline SVG art). Each entry picks the glyph whose
 * meaning matches the product concept it stands for:
 *
 * - `impact` — change propagation across linked artifacts (data-flow diagram).
 * - `disposition` — a recorded disposition decision (check circle).
 * - `coverage` — the covered share of a range (bar chart).
 * - `gap` — a break in an otherwise connected chain (broken link).
 * - `external-link` — a reference that opens outside the app (link with outgoing arrow).
 */
const ICON_GLYPHS: Record<SemanticIconName, ComponentType<NewCoreIconProps>> = {
  impact: DataFlowIcon,
  disposition: CheckCircleIcon,
  coverage: ChartBarIcon,
  gap: LinkBrokenIcon,
  settings: SettingsIcon,
  search: SearchIcon,
  filter: FilterIcon,
  add: AddIcon,
  upload: UploadIcon,
  download: DownloadIcon,
  'external-link': LinkExternalIcon,
  'chevron-down': ChevronDownIcon,
  close: CloseIcon,
  clock: ClockIcon,
  table: TableIcon,
  person: PersonIcon,
  shield: ShieldIcon,
  'check-mark': CheckMarkIcon,
  'cross-circle': CrossCircleIcon,
  lock: LockLockedIcon,
  notification: NotificationIcon,
  question: QuestionCircleIcon,
  info: StatusInformationIcon,
  warning: WarningIcon,
  'risk-low': PriorityLowIcon,
  'risk-medium': PriorityMediumIcon,
  'risk-high': PriorityHighIcon,
  'risk-critical': PriorityCriticalIcon,
};

export interface SemanticIconProps {
  name: SemanticIconName;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Renders a semantic ChangeProof icon as an Atlassian glyph, sized through the generated
 * `--icon-sm`/`--icon-md` tokens and marked presentation-only (screen text carries the meaning).
 */
export function SemanticIcon({ name, size = 'sm', className }: SemanticIconProps) {
  const Glyph = ICON_GLYPHS[name];
  const classes = ['cp-icon', size === 'md' ? 'cp-icon--md' : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes}>
      {/* label="" marks the glyph presentation-only: adjacent text carries the meaning (NFR-031). */}
      <Glyph label="" size="medium" />
    </span>
  );
}
