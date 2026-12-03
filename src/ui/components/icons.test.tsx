import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SemanticIcon, type SemanticIconName } from './icons';

const ALL_NAMES: SemanticIconName[] = [
  'impact',
  'disposition',
  'coverage',
  'gap',
  'settings',
  'search',
  'filter',
  'download',
  'external-link',
  'chevron-down',
  'close',
  'clock',
  'table',
  'person',
  'shield',
  'check-mark',
  'cross-circle',
  'lock',
  'question',
  'info',
  'warning',
  'risk-low',
  'risk-medium',
  'risk-high',
  'risk-critical',
];

describe('SemanticIcon (Discipline 1: icons come from the Atlassian set)', () => {
  it.each(ALL_NAMES)('renders the %s name as an Atlassian glyph svg', (name) => {
    const { container } = render(<SemanticIcon name={name} />);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('keeps sizing token-driven through the cp-icon classes, with no inline dimensions', () => {
    const { container, rerender } = render(<SemanticIcon name="impact" />);
    const wrapper = container.querySelector('.cp-icon:not(.cp-icon--md)');
    expect(wrapper).toBeInTheDocument();
    expect(wrapper?.querySelector('svg')).toBeInTheDocument();
    expect(wrapper?.getAttribute('style')).toBeNull();
    expect(wrapper?.getAttribute('width')).toBeNull();

    rerender(<SemanticIcon name="impact" size="md" />);
    expect(container.querySelector('.cp-icon--md')).toBeInTheDocument();
  });
});
