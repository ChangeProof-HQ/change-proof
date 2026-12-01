import type { SemanticIconName } from './icons';

export interface NavItem {
  label: string;
  to: string;
  icon?: SemanticIconName;
}

/**
 * Navigation sets exposed while the product ships increasingly complete screen coverage
 * (screens.md Navigation Map). `FULL_NAV_ITEMS` is the declared end state.
 */
export const PHASE_0_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
];

export const PHASE_1_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
  { label: 'Settings', to: '/settings', icon: 'gap' },
];

export const PHASE_2_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
  { label: 'Audit Trail', to: '/audit', icon: 'disposition' },
  { label: 'Settings', to: '/settings', icon: 'gap' },
];

export const FULL_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Workspace', to: '/', icon: 'impact' },
  { label: 'Registry', to: '/registry', icon: 'coverage' },
  { label: 'Audit Trail', to: '/audit', icon: 'disposition' },
  { label: 'Settings', to: '/settings', icon: 'gap' },
];
