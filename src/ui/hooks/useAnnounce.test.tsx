import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useAnnounce } from './useAnnounce';

function AnnounceHarness() {
  const { message, announce, liveRegionProps } = useAnnounce();
  return (
    <div>
      <button type="button" onClick={() => announce('Impact scan started.')}>
        Announce
      </button>
      <button type="button" onClick={() => announce('Settings saved successfully.')}>
        Announce other
      </button>
      <div {...liveRegionProps} data-testid="live-region">
        {message}
      </div>
    </div>
  );
}

describe('useAnnounce', () => {
  it('exposes the announcement through an aria-live region', async () => {
    const user = userEvent.setup();
    render(<AnnounceHarness />);
    const region = screen.getByTestId('live-region');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'true');
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveTextContent('');

    await user.click(screen.getByRole('button', { name: 'Announce' }));
    expect(region).toHaveTextContent('Impact scan started.');
  });

  it('re-announces identical text instead of being ignored', async () => {
    const user = userEvent.setup();
    render(<AnnounceHarness />);
    const region = screen.getByTestId('live-region');
    await user.click(screen.getByRole('button', { name: 'Announce' }));
    expect(region).toHaveTextContent('Impact scan started.');

    await user.click(screen.getByRole('button', { name: 'Announce' }));
    // The region text still reads the same to a human; a zero-width marker forces the
    // screen reader to treat it as a change.
    expect(region.textContent).toBe('Impact scan started.\u200B');
  });

  it('swaps between messages without a marker', async () => {
    const user = userEvent.setup();
    render(<AnnounceHarness />);
    const region = screen.getByTestId('live-region');
    await user.click(screen.getByRole('button', { name: 'Announce' }));
    await user.click(screen.getByRole('button', { name: 'Announce other' }));
    expect(region.textContent).toBe('Settings saved successfully.');
  });

  it('starts with an empty message that announces nothing', () => {
    const { result } = renderHook(() => useAnnounce());
    expect(result.current.message).toBe('');
    act(() => result.current.announce('Coverage complete.'));
    expect(result.current.message).toBe('Coverage complete.');
  });
});
