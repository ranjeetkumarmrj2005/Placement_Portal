import { useState } from 'react';
import { Button } from '../components/ui/button.js';
import { broadcastAuthEvent, clearClientAuthState } from '../lib/auth-sync.js';

/**
 * Developer-only synthetic sign-in helper mounted exclusively inside
 * `import.meta.env.DEV` routes in `router.tsx`. Excluded completely from
 * production bundles (verified by `pnpm verify:artifacts`).
 */
export function DevSigninPage() {
  const [error, setError] = useState<string | null>(null);
  const [loadingCode, setLoadingCode] = useState<string | null>(null);

  async function signInAs(
    canonicalCode: string,
    role: 'STUDENT' | 'COORDINATOR' | 'ADMIN' = 'STUDENT',
    redirectTo = '/student/registration',
    key = `${canonicalCode}:${role}:${redirectTo}`,
  ) {
    setError(null);
    setLoadingCode(key);
    try {
      const res = await fetch('/api/auth/dev/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ canonicalCode, activeRoleContext: role }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setError(body.message || `Sign-in failed (HTTP ${res.status}).`);
        return;
      }
      clearClientAuthState();
      broadcastAuthEvent('ACCOUNT_CHANGED');
      window.location.assign(redirectTo);
    } catch {
      setError('Unable to reach the local API server on port 3001.');
    } finally {
      setLoadingCode(null);
    }
  }

  return (
    <div className="min-h-screen bg-civic-canvas px-4 py-12 text-civic-ink">
      <div className="mx-auto max-w-2xl rounded-lg border border-civic-border-soft bg-white p-6">
        <span className="inline-flex rounded bg-amber-300 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-950">
          Dev Only — Excluded from Production
        </span>
        <h1 className="mt-3 text-xl font-bold">Synthetic Local Sign-In</h1>
        <p className="mt-1 text-sm text-civic-muted">
          Choose a fictional account to test Season Registration, Academic Record Corrections, and
          Administrator review workflows against local <code className="font-mono text-xs">placemd_dev</code>.
        </p>

        {error ? (
          <div role="alert" className="mt-4 rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-sm text-status-danger-fg">
            {error}
          </div>
        ) : null}

        <div className="mt-5 space-y-2.5">
          <Button
            variant="primary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S01:/student/resumes'}
            onClick={() => void signInAs('USR-S01', 'STUDENT', '/student/resumes')}
          >
            <span>USR-S01 · 26DEMO001</span>
            <span className="text-xs font-normal opacity-90">Resume Links + History + Frozen App Snapshot</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S02:/student/resumes'}
            onClick={() => void signInAs('USR-S02', 'STUDENT', '/student/resumes')}
          >
            <span>USR-S02 · 26DEMO002</span>
            <span className="text-xs font-normal text-civic-subtle-text">Direct PDF Link + Pending Review</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S03:/student/resumes'}
            onClick={() => void signInAs('USR-S03', 'STUDENT', '/student/resumes')}
          >
            <span>USR-S03 · 26DEMO003</span>
            <span className="text-xs font-normal text-civic-subtle-text">Google Docs Link Format Warning</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S04:/student/resumes'}
            onClick={() => void signInAs('USR-S04', 'STUDENT', '/student/resumes')}
          >
            <span>USR-S04 · 26DEMO004</span>
            <span className="text-xs font-normal text-civic-subtle-text">Google Drive Folder Link Warning</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S15VF:/student/resumes'}
            onClick={() => void signInAs('USR-S15VF', 'STUDENT', '/student/resumes')}
          >
            <span>USR-S15VF · 26DEMO015 (Resumes)</span>
            <span className="text-xs font-normal text-civic-subtle-text">Empty Resume State (No Link Saved)</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S15VF:/student/registration'}
            onClick={() => void signInAs('USR-S15VF', 'STUDENT', '/student/registration')}
          >
            <span>USR-S15VF · 26DEMO015</span>
            <span className="text-xs font-normal text-civic-subtle-text">B.Tech Registration (Verified Record)</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S13MT:/student/registration'}
            onClick={() => void signInAs('USR-S13MT', 'STUDENT', '/student/registration')}
          >
            <span>USR-S13MT · 26MTDEMO13</span>
            <span className="text-xs font-normal text-civic-subtle-text">M.Tech Registration (Pending Verification)</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S14UN:/student/registration'}
            onClick={() => void signInAs('USR-S14UN', 'STUDENT', '/student/registration')}
          >
            <span>USR-S14UN · Unlisted Account</span>
            <span className="text-xs font-normal text-civic-subtle-text">Not Listed in Cohort Notice</span>
          </Button>
          <Button
            variant="teal"
            className="w-full justify-between"
            loading={loadingCode === 'USR-C02:COORDINATOR:/coordinator/drives'}
            onClick={() => void signInAs('USR-C02', 'COORDINATOR', '/coordinator/drives')}
          >
            <span>USR-C02 · T&amp;P Coordinator</span>
            <span className="text-xs font-normal opacity-90">Central Directory &amp; Assigned Drives</span>
          </Button>
          <Button
            variant="teal"
            className="w-full justify-between"
            loading={loadingCode === 'USR-C04:COORDINATOR:/coordinator/drives'}
            onClick={() => void signInAs('USR-C04', 'COORDINATOR', '/coordinator/drives')}
          >
            <span>USR-C04 · Equal Co-Manager</span>
            <span className="text-xs font-normal opacity-90">Equal Full Access (Horizon Labs)</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-C03:COORDINATOR:/coordinator/drives'}
            onClick={() => void signInAs('USR-C03', 'COORDINATOR', '/coordinator/drives')}
          >
            <span>USR-C03 · Coordinator (Legacy Read-Only)</span>
            <span className="text-xs font-normal text-civic-subtle-text">Legacy View-Only &amp; Unassigned Read</span>
          </Button>
          <Button
            variant="secondary"
            className="w-full justify-between"
            loading={loadingCode === 'USR-S11:COORDINATOR:/coordinator/drives'}
            onClick={() => void signInAs('USR-S11', 'COORDINATOR', '/coordinator/drives')}
          >
            <span>USR-S11 · Dual-Role Coordinator</span>
            <span className="text-xs font-normal text-civic-subtle-text">Cross-Drive Read-Only &amp; Self-Conflict View</span>
          </Button>
          <Button
            variant="teal"
            className="w-full justify-between"
            loading={loadingCode === 'USR-ADM01:ADMIN:/admin/drives'}
            onClick={() => void signInAs('USR-ADM01', 'ADMIN', '/admin/drives')}
          >
            <span>USR-ADM01 · Administrator (Drives)</span>
            <span className="text-xs font-normal opacity-90">Drive Oversight &amp; Coordinator Assignments</span>
          </Button>
          <Button
            variant="teal"
            className="w-full justify-between"
            loading={loadingCode === 'USR-ADM01:ADMIN:/admin/corrections'}
            onClick={() => void signInAs('USR-ADM01', 'ADMIN', '/admin/corrections')}
          >
            <span>USR-ADM01 · Administrator</span>
            <span className="text-xs font-normal opacity-90">Correction Queue &amp; Register Update</span>
          </Button>
        </div>

        <div className="mt-6 border-t border-civic-border-hairline pt-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-civic-subtle-text">
            UI Previews &amp; Local Tools (Dev Only)
          </p>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            <a
              href="/"
              className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs font-medium text-civic-ink hover:border-civic-border"
            >
              Production Framed Login (<code>/</code>)
            </a>
            <a
              href="/__dev/components?view=student"
              className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs font-medium text-civic-ink hover:border-civic-border"
            >
              Student Today Preview
            </a>
            <a
              href="/__dev/components?view=coordinator"
              className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs font-medium text-civic-ink hover:border-civic-border"
            >
              Coordinator Drive Workspace Preview
            </a>
            <a
              href="/__dev/components?view=admin"
              className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs font-medium text-civic-ink hover:border-civic-border"
            >
              Admin Governance Preview
            </a>
            <a
              href="/__dev/components?view=components"
              className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs font-medium text-civic-ink hover:border-civic-border"
            >
              Shared UI Gallery &amp; Inventory
            </a>
            <a
              href="http://127.0.0.1:8025"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs font-medium text-civic-ink hover:border-civic-border"
            >
              Mailpit Local Mail UI (<code>:8025</code>)
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
