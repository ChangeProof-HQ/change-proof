import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { UserPicker, type UserPickerOption } from './UserPicker';

const USERS: UserPickerOption[] = [
  { accountId: 'acc-1', displayName: 'Ada Okafor' },
  { accountId: 'acc-2', displayName: 'Bo Lindqvist' },
  { accountId: 'acc-3', displayName: 'Cleo Marchetti' },
];

function renderPicker(onChange = vi.fn(), onSelectUser = vi.fn()) {
  const searchUsers = vi.fn().mockResolvedValue(USERS);
  render(
    <UserPicker
      value=""
      ariaLabel="Owner"
      searchUsers={searchUsers}
      onChange={onChange}
      onSelectUser={onSelectUser}
    />,
  );
  return { onChange, onSelectUser, searchUsers };
}

describe('UserPicker combobox (screens.md, NFR-031)', () => {
  it('renders a combobox with listbox semantics when opened', async () => {
    const { searchUsers } = renderPicker();
    const input = screen.getByRole('combobox', { name: 'Owner' });

    await userEvent.setup().click(input);

    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls');
    const listboxId = input.getAttribute('aria-controls');
    expect(screen.getByRole('listbox')).toHaveAttribute('id', listboxId);
    expect(await screen.findByRole('option', { name: /Ada Okafor/ })).toBeInTheDocument();
    expect(searchUsers).toHaveBeenCalled();
  });

  it('moves the active option with ArrowDown and ArrowUp and announces it via aria-activedescendant', async () => {
    renderPicker();
    const user = userEvent.setup();
    const input = screen.getByRole('combobox', { name: 'Owner' });
    await user.click(input);
    const first = await screen.findByRole('option', { name: /Ada Okafor/ });
    const firstId = first.getAttribute('id');
    expect(firstId).toBeTruthy();

    await user.keyboard('{ArrowDown}');
    await waitFor(() => {
      expect(input).toHaveAttribute('aria-activedescendant', firstId);
    });

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: /Bo Lindqvist/ })).toHaveClass(
      'cp-user-picker-option--active',
    );

    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('option', { name: /Ada Okafor/ })).toHaveClass(
      'cp-user-picker-option--active',
    );
  });

  it('selects the active option with Enter and restores focus in the input', async () => {
    const { onChange, onSelectUser } = renderPicker();
    const user = userEvent.setup();
    const input = screen.getByRole('combobox', { name: 'Owner' });
    await user.click(input);
    await screen.findByRole('option', { name: /Ada Okafor/ });

    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');

    expect(onChange).toHaveBeenCalledWith('acc-1');
    expect(onSelectUser).toHaveBeenCalledWith(USERS[0]);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('closes the listbox on Escape and restores the previous display text', async () => {
    renderPicker();
    const user = userEvent.setup();
    const input = screen.getByRole('combobox', { name: 'Owner' });
    await user.click(input);
    await screen.findByRole('option', { name: /Ada Okafor/ });

    await user.keyboard('Ada');
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'false');
    // Escape restores the committed value rather than keeping the uncommitted query.
    expect(input).toHaveValue('');
  });

  it('shows the searching and no-match states while results resolve', async () => {
    let resolveSearch: (users: UserPickerOption[]) => void = () => {};
    const searchUsers = vi
      .fn()
      .mockImplementation(
        () => new Promise<UserPickerOption[]>((resolve) => (resolveSearch = resolve)),
      );
    render(<UserPicker value="" ariaLabel="Owner" searchUsers={searchUsers} onChange={vi.fn()} />);

    await userEvent.setup().click(screen.getByRole('combobox', { name: 'Owner' }));
    expect(screen.getByText('Searching users…')).toBeInTheDocument();

    // The debounced query must actually be in flight before resolving it.
    await waitFor(() => expect(searchUsers).toHaveBeenCalled());
    resolveSearch([]);
    expect(await screen.findByText('No matching Jira users found.')).toBeInTheDocument();
  });

  it('falls back to a plain text input when searchUsers is unavailable', async () => {
    const onChange = vi.fn();
    render(<UserPicker value="" ariaLabel="Owner" onChange={onChange} />);

    const input = screen.getByLabelText('Owner');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    await userEvent.setup().type(input, 'Ada');
    expect(onChange).toHaveBeenCalledWith('A');
  });
});
