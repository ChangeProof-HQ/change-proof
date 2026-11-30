import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmationDialog } from './ConfirmationDialog';

function DialogHarness({
  onConfirm,
  tone = 'primary',
}: {
  onConfirm: () => void;
  tone?: 'primary' | 'destructive';
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open confirmation
      </button>
      <ConfirmationDialog
        open={open}
        title="Remove project from scope"
        body="Existing change records remain readable, but new scans will be prevented."
        confirmLabel="Remove project"
        cancelLabel="Keep project"
        tone={tone}
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}

describe('ConfirmationDialog (screens.md, NFR-031)', () => {
  it('traps focus, supports Escape, and restores focus to trigger on close', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<DialogHarness onConfirm={onConfirm} tone="destructive" />);

    const trigger = screen.getByRole('button', { name: 'Open confirmation' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Remove project from scope' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    const cancelBtn = screen.getByRole('button', { name: 'Keep project' });
    const confirmBtn = screen.getByRole('button', { name: 'Remove project' });
    expect(cancelBtn).toHaveFocus();

    // Tab wraps between cancel and confirm inside the dialog
    await user.tab();
    expect(confirmBtn).toHaveFocus();
    await user.tab();
    expect(cancelBtn).toHaveFocus();

    // Escape closes and restores focus to trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('calls onConfirm when confirm button is clicked', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<DialogHarness onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Open confirmation' }));
    await user.click(screen.getByRole('button', { name: 'Remove project' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('disables actions while submitting', () => {
    render(
      <ConfirmationDialog
        open
        title="Confirm action"
        body="Are you sure?"
        isSubmitting
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled();
  });
});
