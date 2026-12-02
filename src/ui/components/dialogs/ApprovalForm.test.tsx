import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalForm } from './ApprovalForm';

describe('ApprovalForm (FEAT-005, 03-ccb-packet.md, NFR-031)', () => {
  it('validates missing role and comment on approval and submits when valid', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onCancel = vi.fn();

    render(<ApprovalForm open decision="approved" onSubmit={onSubmit} onCancel={onCancel} />);

    await user.click(screen.getByRole('button', { name: 'Record approval' }));
    expect(screen.getByText('Select your board role.')).toBeInTheDocument();
    expect(screen.getByText('Enter an approval comment.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByLabelText('Board role'));
    await user.click(screen.getByRole('option', { name: 'Quality' }));
    await user.type(screen.getByLabelText('Approval comment'), 'Verified all drawings.');
    await user.click(screen.getByRole('button', { name: 'Record approval' }));

    expect(onSubmit).toHaveBeenCalledWith({
      role: 'quality',
      decision: 'approved',
      comment: 'Verified all drawings.',
    });
  });

  it('requires rejection reason when decision is rejected and disables buttons while submitting', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    const { rerender } = render(
      <ApprovalForm
        open
        decision="rejected"
        initialRole="compliance"
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Record rejection' }));
    expect(screen.getByText('A rejection reason is required.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    rerender(
      <ApprovalForm
        open
        decision="rejected"
        initialRole="compliance"
        isSubmitting
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});
