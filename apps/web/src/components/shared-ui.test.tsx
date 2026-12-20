import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Inbox, LayoutDashboard } from 'lucide-react';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PortalShell } from './layout/portal-shell.js';
import { ComponentShowcase } from '../dev/component-showcase.js';
import { LoginPage } from '../pages/login-page.js';
import {
  Button,
  ConfirmDialog,
  DataTable,
  FormField,
  Input,
} from './ui/index.js';

interface TestRow {
  id: string;
  roll: string;
  name: string;
}

const TEST_ROWS: TestRow[] = [
  { id: '1', roll: '26DEMO001', name: 'Aarav Kulkarni' },
  { id: '2', roll: '26DEMO002', name: 'Diya Nair' },
  { id: '3', roll: '26DEMO003', name: 'Kabir Sharma' },
];

describe('Shared Civic Clarity+ UI components', () => {
  it('renders approved Variation A Login without dev controls, task IDs, or fake auth', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);

    expect(screen.getByText('Administrative Building · NIT Delhi, New Delhi')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Placement Portal' })).toBeInTheDocument();
    expect(screen.queryByText(/Q01|Q13|Task 3\.4|Dev Preview/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Sign in/i })).toHaveLength(1);

    const cta = screen.getByRole('button', { name: /Sign in with NIT Delhi Account/i });
    await user.click(cta);
    expect(screen.getByRole('status')).toHaveTextContent(/No account session has been created/i);

    // Accessible help popover opens, closes on Escape, and restores focus to trigger
    const helpBtn = screen.getByRole('button', { name: 'Need help signing in?' });
    expect(helpBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(helpBtn);
    expect(helpBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Sign-in assistance' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Sign-in assistance' })).not.toBeInTheDocument();
    expect(helpBtn).toHaveFocus();
  });

  it('enforces native disabled and loading semantics on Button', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(
      <Button disabled onClick={onClick}>
        Approve Roster
      </Button>,
    );

    const btn = screen.getByRole('button', { name: 'Approve Roster' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    await user.click(btn);
    expect(onClick).not.toHaveBeenCalled();

    rerender(
      <Button loading onClick={onClick}>
        Saving
      </Button>,
    );
    const busyBtn = screen.getByRole('button', { name: 'Saving' });
    expect(busyBtn).toBeDisabled();
    expect(busyBtn).toHaveAttribute('aria-busy', 'true');
  });

  it('links FormField label, hint, and inline error via aria attributes', () => {
    render(
      <FormField
        id="resume-input"
        label="Resume URL"
        required
        hint="HTTPS URL only."
        error="Must begin with https://"
      >
        <Input />
      </FormField>,
    );

    const input = screen.getByLabelText(/Resume URL/i);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'resume-input-error resume-input-hint');
    expect(screen.getByRole('alert')).toHaveTextContent('Must begin with https://');
  });

  it('guards ConfirmDialog behind acknowledgment checkbox and restores focus to trigger on Escape', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    function Wrapper() {
      const [open, setOpen] = useState(false);
      const triggerRef = useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button
            type="button"
            ref={triggerRef}
            onClick={() => setOpen(true)}
          >
            Open Publish Dialog
          </button>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            returnFocusRef={triggerRef}
            title="Publish round results"
            description="Verify recipient counts before sending."
            confirmLabel="Confirm & Publish"
            requireAcknowledgmentLabel="I verified all counts."
            disabledReason="Check the box first."
            onConfirm={onConfirm}
          />
        </div>
      );
    }

    render(<Wrapper />);
    const trigger = screen.getByRole('button', { name: 'Open Publish Dialog' });
    await user.click(trigger);

    const confirmBtn = screen.getByRole('button', { name: 'Confirm & Publish' });
    expect(confirmBtn).toBeDisabled();
    expect(confirmBtn).toHaveAttribute('aria-describedby');

    // Escape closes dialog and restores focus directly to the trigger button
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Re-open, acknowledge, and confirm
    await user.click(trigger);
    await user.click(screen.getByRole('checkbox', { name: /I verified all counts/i }));
    const reopenedConfirm = screen.getByRole('button', { name: 'Confirm & Publish' });
    expect(reopenedConfirm).toBeEnabled();
    await user.click(reopenedConfirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('supports DataTable search id/name, density toggle, sorting, selection scope, singular/plural counts, and filter-aware reset', async () => {
    const user = userEvent.setup();
    const onBulk = vi.fn();
    const onResetFilters = vi.fn();

    const { rerender } = render(
      <DataTable
        data={TEST_ROWS}
        totalCount={3}
        caption="Test applicants"
        enableRowSelection
        columns={[
          { accessorKey: 'roll', header: 'Roll Number' },
          { accessorKey: 'name', header: 'Student' },
        ]}
        bulkActions={(selected) => (
          <Button size="sm" onClick={() => onBulk(selected.map((s) => s.roll))}>
            Export Selected
          </Button>
        )}
        renderMobileCard={(row) => <div>{row.roll}</div>}
      />,
    );

    const search = screen.getByRole('searchbox', { name: /Search table records/i });
    expect(search).toHaveAttribute('id');
    expect(search).toHaveAttribute('name');

    // Density toggle switches cleanly
    const compactBtn = screen.getByRole('button', { name: 'compact' });
    expect(compactBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(compactBtn);
    expect(compactBtn).toHaveAttribute('aria-pressed', 'true');

    // Select one row -> shows "Select all 3 matching" scope button
    await user.click(screen.getByRole('checkbox', { name: 'Select row 1' }));
    const bulkRegion = screen.getByRole('region', { name: /Selected rows bulk actions/i });
    expect(within(bulkRegion).getByText('1 record selected')).toBeInTheDocument();
    await user.click(within(bulkRegion).getByRole('button', { name: 'Select all 3 matching' }));
    expect(within(bulkRegion).getByText('3 records selected')).toBeInTheDocument();

    await user.click(within(bulkRegion).getByRole('button', { name: 'Export Selected' }));
    expect(onBulk).toHaveBeenCalledWith(['26DEMO001', '26DEMO002', '26DEMO003']);

    await user.click(within(bulkRegion).getByRole('button', { name: 'Clear Selection' }));
    expect(screen.queryByRole('region', { name: /Selected rows bulk actions/i })).not.toBeInTheDocument();

    // Sort by Roll Number
    const sortBtn = screen.getByRole('button', { name: 'Roll Number' });
    await user.click(sortBtn);
    expect(sortBtn.closest('th')).toHaveAttribute('aria-sort', 'ascending');

    // Search -> empty state -> reset
    await user.type(search, 'NONEXISTENT');
    expect(screen.getByText('No matching records')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset Search' }));
    expect(screen.getByText('Showing 3 of 3 records')).toBeInTheDocument();

    // Singular count & filter-aware empty reset when external filters yield zero rows
    rerender(
      <DataTable
        data={[]}
        totalCount={1}
        activeFiltersCount={1}
        onResetAllFilters={onResetFilters}
        caption="Test applicants"
        columns={[{ accessorKey: 'roll', header: 'Roll Number' }]}
        renderMobileCard={(row: TestRow) => <div>{row.roll}</div>}
      />,
    );
    expect(screen.getByText('Showing 0 of 1 record')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear Filters & Search' }));
    expect(onResetFilters).toHaveBeenCalledTimes(1);
  });

  it('removes global bare [ shortcut, respects role-specific badge labels, and hides absent urgent strip', async () => {
    const user = userEvent.setup();
    render(
      <PortalShell
        role="admin"
        roleLabel="Administrator"
        userName="Dr. Rajesh Kumar"
        userSubtitle="T&P Office"
        navItems={[
          { id: 'queue', label: 'Governance Queue', icon: LayoutDashboard, badgeCount: 4, badgeLabel: 'pending' },
          { id: 'inbox', label: 'Inbox', icon: Inbox, badgeCount: 2, badgeLabel: 'unread' },
        ]}
        activeNavId="queue"
        onSelectNav={vi.fn()}
        unreadInboxCount={2}
        onOpenInbox={vi.fn()}
        pageTitle="Governance Queue"
        urgentAction={null}
      >
        <button type="button">Outside focus target</button>
      </PortalShell>,
    );

    expect(screen.queryByRole('region', { name: /Action required deadline/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open inbox, 2 unread/i })).toBeInTheDocument();
    const sidebar = screen.getByRole('complementary', { name: /Administrator navigation/i });
    expect(within(sidebar).getByRole('button', { name: /Governance Queue/i })).toHaveTextContent('4 pending');
    expect(within(sidebar).getByRole('button', { name: /Inbox/i })).toHaveTextContent('2 unread');

    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // Bare `[` even outside text inputs MUST NOT collapse sidebar
    await user.click(screen.getByRole('button', { name: 'Outside focus target' }));
    await user.keyboard('[[');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // Clicking button collapses cleanly
    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('keeps dev controls out of Student header, separates Coordinator global nav, and avoids technical jargon', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/__dev/components?view=coordinator');
    render(<ComponentShowcase />);

    // Coordinator global nav is distinct from drive-scoped tabs & has distinct inner nav landmark
    const nav = screen.getByRole('complementary', { name: /T&P Coordinator navigation/i });
    expect(within(nav).getByRole('navigation', { name: /T&P Coordinator primary menu/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Dashboard' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Assigned Drives' })).toBeInTheDocument();
    expect(within(nav).queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByText(/Writeback Missing Ack|reconcile relay log|Delivery Uncertain|\bFlagged\b/i)).not.toBeInTheDocument();

    // Clickable compact summary strip filters actual rows cleanly
    const filterStrip = screen.getByRole('group', { name: /Filter applicants by round status/i });
    await user.click(within(filterStrip).getByRole('button', { name: /Pending Review/i }));
    expect(screen.getByText('Showing 1 of 10 records')).toBeInTheDocument();
    await user.click(within(filterStrip).getByRole('button', { name: /Total/i }));
    expect(screen.getByText('Showing 10 of 10 records')).toBeInTheDocument();

    // Switch to Student via dev bar -> Hide Urgent Strip lives in dev bar, NOT inside main/header
    const devBar = screen.getByRole('region', { name: /Developer component preview bar/i });
    await user.click(within(devBar).getByRole('button', { name: 'student' }));
    expect(within(devBar).getByRole('button', { name: 'Hide Urgent Strip' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByRole('button', { name: /Urgent Strip/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Seminar Hall B/i)).toBeInTheDocument();

    // Switch to Admin -> plain institutional terminology & priority-and-age default order
    await user.click(within(devBar).getByRole('button', { name: 'admin' }));
    const adminTable = screen.getByRole('table', { name: /Administrator governance queue/i });
    expect(within(adminTable).getByText('Pending Acknowledgement')).toBeInTheDocument();
    expect(within(adminTable).getByText('Delivery Needs Verification')).toBeInTheDocument();
    const adminBodyRows = within(adminTable).getAllByRole('row').slice(1);
    expect(adminBodyRows[0]).toHaveTextContent('26DEMO003');
    expect(adminBodyRows[1]).toHaveTextContent('26DEMO011');
    expect(adminBodyRows[2]).toHaveTextContent('26DEMO010');
    expect(adminBodyRows[3]).toHaveTextContent('26DEMO001');
    expect(screen.queryByText(/Writeback Missing Ack|reconcile relay log|Delivery Uncertain|\bFlagged\b/i)).not.toBeInTheDocument();
  });
});
