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
];

describe('SemanticIcon (Discipline 1: icons come from the Atlassian set)', () => {
  it.each(ALL_NAMES)('renders the %s name as an Atlassian glyph svg', (name) => {
    const { container } = render(<SemanticIcon name={name} />);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('sizes through the generated icon tokens via cp-icon classes', () => {
    const { container, rerender } = render(<SemanticIcon name="impact" />);
    expect(container.querySelector('.cp-icon:not(.cp-icon--md)')).toBeInTheDocument();

    rerender(<SemanticIcon name="impact" size="md" />);
    expect(container.querySelector('.cp-icon--md')).toBeInTheDocument();
  });
});
