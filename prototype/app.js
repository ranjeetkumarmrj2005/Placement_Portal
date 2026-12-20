(function () {
  const LOGO_SRC = 'assets/nitd-logo.png';
  const CAMPUS_PHOTO_SRC = 'assets/admin_block_building.png';

  const COHORT = [
    { roll: '26DEMO001', branch: 'CSE', cgpa: 8.62, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO001-a.pdf' },
    { roll: '26DEMO002', branch: 'CSE', cgpa: 8.40, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO002-a.pdf' },
    { roll: '26DEMO003', branch: 'IT', cgpa: 8.15, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO003-a.pdf' },
    { roll: '26DEMO004', branch: 'CSE', cgpa: 7.90, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO004-a.pdf' },
    { roll: '26DEMO005', branch: 'ECE', cgpa: 7.85, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO005-a.pdf' },
    { roll: '26DEMO006', branch: 'CSE', cgpa: 8.05, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO006-a.pdf' },
    { roll: '26DEMO007', branch: 'IT', cgpa: 7.65, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO007-a.pdf' },
    { roll: '26DEMO008', branch: 'ECE', cgpa: 7.55, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO008-a.pdf' },
    { roll: '26DEMO009', branch: 'CSE', cgpa: 7.70, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO009-a.pdf' },
    { roll: '26DEMO010', branch: 'IT', cgpa: 7.60, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO010-a.pdf' },
    { roll: '26DEMO011', branch: 'CSE', cgpa: 8.25, backlogs: false, resume: 'https://demo.invalid/resumes/26DEMO011-a.pdf' },
    { roll: '26DEMO012', branch: 'ME', cgpa: 6.80, backlogs: true, resume: 'https://demo.invalid/resumes/26DEMO012-a.pdf' }
  ];

  function createInitialState() {
    return {
      persona: 'coordinator', // 'login' | 'coordinator' | 'student' | 'admin'
      activeStudent: '26DEMO001',
      viewport: 'desktop',
      collapsed: false,
      coordTab: 'eligibility', // 'overview' | 'eligibility' | 'applications' | 'rounds' | 'messages'
      studentTab: 'today', // 'today' | 'opportunities' | 'apply' | 'progress' | 'inbox' | 'profile'
      clock: 'before', // 'before' | 'at_cutoff'
      importStage: 'bad', // 'none' | 'bad' | 'clean'
      rosterRevision: 0,
      eligibleSet: [],
      invitedSet: [],
      appeal26DEMO010: 'none', // 'none' | 'pending' | 'approved'
      applications: {}, // roll -> { version, frozenUrl, githubUrl, submittedAt }
      selectedApps: ['26DEMO001', '26DEMO002'],
      appSearch: '',
      r1Staged: false,
      r1Published: false,
      r1Results: {}, // roll -> 'QUALIFIED' | 'UNSUCCESSFUL' | 'PENDING'
      r2Participation: {}, // roll -> { status: 'AWAITING_REPLY'|'CONFIRMED'|'WITHDRAWN', reminded: bool }
      r2Published: false,
      r2Results: {}, // roll -> 'QUALIFIED_FINAL' | 'UNSUCCESSFUL'
      r3Participation: {}, // roll -> { status: 'AWAITING_REPLY'|'CONFIRMED', withdrawalLocked: true }
      inbox: {}, // roll -> [ { title, detail, kind, time } ]
      deliveryLog: [],
      confirmInviteChecked: false,
      confirmR1Checked: false,
      feedback: null, // { type: 'ok'|'err'|'warn'|'info', text }
      resumes: Object.fromEntries(COHORT.map(s => [s.roll, s.resume]))
    };
  }

  function createMidDriveState() {
    const s = createInitialState();
    s.importStage = 'clean';
    s.rosterRevision = 2;
    s.eligibleSet = COHORT.slice(0, 10).map(x => x.roll);
    s.invitedSet = [...s.eligibleSet];
    s.appeal26DEMO010 = 'approved';
    COHORT.slice(0, 8).forEach(st => {
      s.applications[st.roll] = {
        version: 1,
        frozenUrl: st.resume,
        githubUrl: `https://demo.invalid/github/${st.roll.toLowerCase()}`,
        submittedAt: '18 Oct 2026, 14:22 IST'
      };
    });
    s.resumes['26DEMO001'] = 'https://demo.invalid/resumes/26DEMO001-b.pdf';
    s.r1Staged = true;
    s.r1Published = true;
    ['26DEMO001', '26DEMO002', '26DEMO003'].forEach(r => { s.r1Results[r] = 'QUALIFIED'; });
    ['26DEMO004', '26DEMO005'].forEach(r => { s.r1Results[r] = 'UNSUCCESSFUL'; });
    ['26DEMO006', '26DEMO007', '26DEMO008'].forEach(r => { s.r1Results[r] = 'PENDING'; });
    s.r2Participation = {
      '26DEMO001': { status: 'CONFIRMED', reminded: false },
      '26DEMO002': { status: 'WITHDRAWN', reminded: false },
      '26DEMO003': { status: 'AWAITING_REPLY', reminded: true }
    };
    s.deliveryLog = [
      { roll: '26DEMO001', msg: 'Round 1 Qualified', inApp: 'Visible', email: 'Accepted by provider' },
      { roll: '26DEMO003', msg: 'Round 2 Reminder', inApp: 'Visible', email: 'Accepted (Attempt 2/3)' },
      { roll: '26DEMO002', msg: 'Round 1 Qualified', inApp: 'Visible', email: 'Uncertain — Reconcile' }
    ];
    s.inbox['26DEMO001'] = [{ title: 'Aster Labs: Qualified for Round 2', detail: 'Participation confirmed.', kind: 'Private Result', time: '12 Oct, 15:00 IST', read: false }];
    s.inbox['26DEMO003'] = [{ title: 'Reminder: Confirm Round 2 Participation', detail: 'Respond before 13 Oct, 18:00 IST.', kind: 'Action Required', time: '13 Oct, 09:00 IST', read: false }];
    s.inbox['26DEMO006'] = [{ title: 'Aster Labs: Invited to Apply', detail: 'Submitted application locked at cutoff.', kind: 'Private Invite', time: '01 Oct, 11:15 IST', read: false }];
    s.coordTab = 'rounds';
    return s;
  }

  let state = createInitialState();

  function logoHtml(cls) {
    return `<span class="logo-box-light ${cls}"><img src="${LOGO_SRC}" alt="NIT Delhi Institute Logo"/></span>`;
  }

  function addInbox(roll, title, detail, kind) {
    if (!state.inbox[roll]) state.inbox[roll] = [];
    state.inbox[roll].unshift({ title, detail, kind, time: state.clock === 'before' ? '18 Oct, 14:15 IST' : '20 Oct, 18:00 IST', read: false });
  }

  function getUnreadCount(roll) {
    return (state.inbox[roll] || []).filter(m => !m.read).length;
  }

  function renderLogin() {
    return `
      <div class="login-split">
        <div class="login-media">
          <img class="login-bg-photo" src="${CAMPUS_PHOTO_SRC}" alt="Administrative Building, National Institute of Technology Delhi" />
          <div class="login-scrim-a"></div>
          <div class="login-media-content">
            <div class="inst-lockup">
              ${logoHtml('logo-seal')}
              <div>
                <h1 class="inst-title-hero">National Institute of Technology Delhi</h1>
                <p class="inst-sub-hero">Training &amp; Placement Cell</p>
              </div>
            </div>
          </div>
          <div class="login-campus-caption">Administrative Building · NIT Delhi, New Delhi</div>
        </div>
        <div class="login-signin-col">
          <div class="login-signin-inner">
            <div class="login-accent-rule"></div>
            <div class="login-season-label">Placement Season 2026–27</div>
            <h2 class="login-heading">Placement Portal</h2>
            <p class="login-lead">Sign in with your NIT Delhi institutional account to view eligible opportunities, manage applications, and follow placement schedules.</p>
            <button type="button" class="login-cta-btn" data-action="login-student">Sign in with NIT Delhi Account</button>
            <div class="login-footnote">
              Authorized access for NIT Delhi students, placement coordinators, and Training &amp; Placement staff.
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderCoordinator() {
    const isAdmin = false;
    const navItems = [
      ['eligibility', 'EL', 'Eligibility & Appeals'],
      ['overview', 'OV', 'Drive Overview'],
      ['applications', 'AP', 'Applications'],
      ['rounds', 'RD', 'Recruitment Rounds'],
      ['messages', 'MS', 'Audience & Delivery']
    ];
    const navHtml = navItems.map(([id, ico, lbl]) =>
      `<button type="button" class="nav-item ${state.coordTab === id ? 'active' : ''}" data-coord-tab="${id}"><span class="nav-icon">${ico}</span><span class="nav-label">${lbl}</span></button>`
    ).join('');
    const tabsHtml = [
      ['overview', 'Overview'],
      ['eligibility', 'Eligibility'],
      ['applications', 'Applications'],
      ['rounds', 'Rounds'],
      ['messages', 'Messages']
    ].map(([id, lbl]) =>
      `<button type="button" class="subtab ${state.coordTab === id ? 'active' : ''}" data-coord-tab="${id}">${lbl}</button>`
    ).join('');

    const awaitingCount = Object.values(state.r2Participation).filter(p => p.status === 'AWAITING_REPLY').length;
    const urgentHtml = awaitingCount > 0
      ? `<div class="urgent-strip"><span><strong>Deadline Attention:</strong> Round 2 response cutoff today at 18:00 IST — ${awaitingCount} student awaiting reply.</span><button class="btn btn-outline btn-sm" data-coord-tab="rounds">View Rounds</button></div>`
      : '';

    const feedbackHtml = state.feedback
      ? `<div class="banner banner-${state.feedback.type}"><strong>${state.feedback.text}</strong></div>`
      : '';

    let body = '';
    if (state.coordTab === 'overview') {
      const appCount = Object.keys(state.applications).length;
      const pendR1 = Object.values(state.r1Results).filter(v => v === 'PENDING').length;
      body = `
        <div class="page-head">
          <div>
            <h2>Aster Labs — Drive Overview</h2>
            <p class="muted">Role: Software Engineer · Full-Time · Annual CTC ₹18,00,000 · Cutoff: 20 Oct 2026, 18:00 IST</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-outline" data-coord-tab="eligibility">Import Eligibility</button>
            <button class="btn btn-primary" data-coord-tab="messages">Preview &amp; Publish</button>
          </div>
        </div>
        <div class="kpi-grid">
          <div class="card"><div class="muted">Approved Eligible</div><div class="stat-num">${state.eligibleSet.length}</div><div class="small">${state.invitedSet.length} invited</div></div>
          <div class="card"><div class="muted">Applications</div><div class="stat-num">${appCount}</div><div class="small">${state.clock === 'before' ? 'Accepting < cutoff' : 'Closed at cutoff'}</div></div>
          <div class="card"><div class="muted">Round 1 Pending</div><div class="stat-num">${pendR1}</div><div class="small">Unreported results</div></div>
          <div class="card"><div class="muted">Appeals</div><div class="stat-num">${state.appeal26DEMO010 === 'pending' ? 1 : 0}</div><div class="small">${state.appeal26DEMO010 === 'approved' ? '26DEMO010 approved' : 'Private queue'}</div></div>
        </div>
        <div class="card">
          <div class="card-head"><strong>Quick Workflow Checklist</strong><span class="pill pill-ok">Assigned Drive</span></div>
          <div class="list-item"><div><strong>1. Import &amp; Recover Eligibility</strong><div class="muted">Validate Excel roll numbers and resolve errors before approving.</div></div><button class="btn btn-outline btn-sm" data-coord-tab="eligibility">Open Eligibility</button></div>
          <div class="list-item"><div><strong>2. Publish Targeted Invitations</strong><div class="muted">Preview exact recipient counts; importing never auto-sends messages.</div></div><button class="btn btn-outline btn-sm" data-coord-tab="messages">Open Messages</button></div>
          <div class="list-item"><div><strong>3. Stage &amp; Publish Partial Round Results</strong><div class="muted">Keep omitted applicants Pending without sending rejections.</div></div><button class="btn btn-outline btn-sm" data-coord-tab="rounds">Open Rounds</button></div>
        </div>
      `;
    } else if (state.coordTab === 'eligibility') {
      const hasBad = state.importStage === 'bad';
      const hasClean = state.importStage === 'clean';
      const rowsHtml = hasBad ? `
        <div class="banner banner-err"><strong>2 Blocking Errors Found (<span class="mono">aster-elig-bad.xlsx</span>):</strong> Approval is blocked and 0 notifications were sent.</div>
        <div class="desktop-only-table table-wrap" style="margin-bottom:10px;">
          <table>
            <thead><tr><th>Row</th><th>Roll Number</th><th>Staging Result</th><th>Resolution</th></tr></thead>
            <tbody>
              <tr><td>1–9</td><td class="mono">26DEMO001..009</td><td><span class="pill pill-ok">Valid Match (9)</span></td><td>Ready once errors are fixed</td></tr>
              <tr class="row-err"><td>10</td><td class="mono">26DEMO002</td><td><span class="pill pill-bad">Duplicate in File</span></td><td>Remove duplicate row (matches Row 2)</td></tr>
              <tr class="row-err"><td>11</td><td class="mono">26DEMO999</td><td><span class="pill pill-bad">Unknown Roll Number</span></td><td>Excluded; verify roll number</td></tr>
            </tbody>
          </table>
        </div>
        <div class="mobile-only-cards" style="margin-bottom:10px;">
          <div class="m-row-card"><div class="m-row-top"><strong>Rows 1–9 · <span class="mono">26DEMO001..009</span></strong><span class="pill pill-ok">Valid Match (9)</span></div><div class="small">Ready once errors are fixed</div></div>
          <div class="m-row-card err"><div class="m-row-top"><strong>Row 10 · <span class="mono">26DEMO002</span></strong><span class="pill pill-bad">Duplicate in File</span></div><div class="small">Remove duplicate row (matches Row 2)</div></div>
          <div class="m-row-card err"><div class="m-row-top"><strong>Row 11 · <span class="mono">26DEMO999</span></strong><span class="pill pill-bad">Unknown Roll Number</span></div><div class="small">Excluded; verify roll number</div></div>
        </div>
      ` : `
        <div class="banner banner-ok"><strong>Validation Passed (<span class="mono">aster-elig-clean.xlsx</span>):</strong> 9 valid matches, 0 blocking errors. Omitted students (26DEMO010–012) are not marked rejected.</div>
      `;
      const appealBlock = state.appeal26DEMO010 === 'pending' ? `
        <div class="card" style="border-left:4px solid #D97706;">
          <div class="card-head"><strong>Private Eligibility Appeal — 26DEMO010</strong><span class="pill pill-warn">Pending Review</span></div>
          <p class="muted" style="margin-bottom:8px;">Student reports CGPA updated to 7.60 (criteria >= 7.50). Verified in Academic Register.</p>
          <button class="btn btn-primary" data-action="approve-appeal">Approve 26DEMO010 (+1 Eligible)</button>
        </div>
      ` : state.appeal26DEMO010 === 'approved' ? `<div class="banner banner-info"><strong>Appeal Resolved:</strong> 26DEMO010 approved in Revision ${state.rosterRevision} (Total eligible: ${state.eligibleSet.length}).</div>` : '';

      const canApproveRoster = hasClean && state.rosterRevision === 0;
      const approveReason = state.rosterRevision > 0
        ? 'Current roster revision is already approved.'
        : hasBad
        ? 'Unavailable: Resolve 2 blocking errors above before approving this roster.'
        : '';

      body = `
        <div class="page-head">
          <div>
            <h2>Eligibility Import &amp; Recovery</h2>
            <p class="muted">Role: Software Engineer · Approved Roster Revision: ${state.rosterRevision} (${state.eligibleSet.length} eligible)</p>
          </div>
          <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-outline" data-action="load-bad-excel">Load Incorrect Excel</button>
              <button type="button" class="btn btn-outline" data-action="load-clean-excel">Load Corrected Excel</button>
              <button type="button" class="btn ${canApproveRoster ? 'btn-primary' : 'btn-disabled'}" ${canApproveRoster ? '' : 'disabled aria-disabled="true" aria-describedby="approveReason"'} data-action="approve-roster">${state.rosterRevision > 0 ? 'Roster Approved' : 'Approve Roster'}</button>
            </div>
            ${!canApproveRoster ? `<span id="approveReason" class="disabled-reason">${approveReason}</span>` : ''}
          </div>
        </div>
        ${rowsHtml}
        ${appealBlock}
        <div class="banner banner-info"><strong>Import Safety Rule:</strong> Approving a roster records eligible roll numbers only. Go to <strong>Messages</strong> to preview recipients and send invitations.</div>
      `;
    } else if (state.coordTab === 'applications') {
      const appList = Object.entries(state.applications).filter(([r]) => !state.appSearch || r.toLowerCase().includes(state.appSearch.toLowerCase()));
      const listHtml = appList.length === 0 ? `<div class="card"><p class="muted">No submitted applications match your search yet. Switch to a Student persona (e.g., 26DEMO001) to apply.</p></div>` : `
        <div class="desktop-only-table table-wrap">
          <table>
            <thead><tr><th>Select</th><th>Roll Number</th><th>Version</th><th>Round Status</th><th>Submitted Resume Link (Frozen)</th><th>Submitted At</th><th>Action</th></tr></thead>
            <tbody>
              ${appList.map(([r, a]) => {
                const r1 = state.r1Results[r];
                const r1Badge = r1 ? `<span class="pill ${r1 === 'QUALIFIED' ? 'pill-ok' : r1 === 'UNSUCCESSFUL' ? 'pill-bad' : 'pill-pending'}">${r1}</span>` : '<span class="pill pill-neutral">Submitted</span>';
                return `
                  <tr>
                    <td><input type="checkbox" aria-label="Select ${r}" ${state.selectedApps.includes(r) ? 'checked' : ''} data-toggle-app="${r}"/></td>
                    <td class="mono">${r}</td>
                    <td><span class="pill pill-ok">v${a.version}</span></td>
                    <td>${r1Badge}</td>
                    <td class="mono wrap-url">${a.frozenUrl}</td>
                    <td>${a.submittedAt}</td>
                    <td><button type="button" class="btn btn-outline btn-sm" data-preview-app="${r}">Inspect</button></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        <div class="mobile-only-cards" role="list" aria-label="Submitted applications">
          ${appList.map(([r, a]) => {
            const isSel = state.selectedApps.includes(r);
            const r1 = state.r1Results[r];
            const r1Badge = r1 ? `<span class="pill ${r1 === 'QUALIFIED' ? 'pill-ok' : r1 === 'UNSUCCESSFUL' ? 'pill-bad' : 'pill-pending'}">${r1}</span>` : '<span class="pill pill-neutral">Submitted</span>';
            return `
              <div class="m-row-card" role="listitem">
                <div class="m-row-top">
                  <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
                    <input type="checkbox" ${isSel ? 'checked' : ''} data-toggle-app="${r}"/>
                    <strong class="mono">${r}</strong>
                  </label>
                  <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                    <span class="pill pill-ok">v${a.version}</span>
                    ${r1Badge}
                  </div>
                </div>
                <div class="m-card-meta">
                  <div class="small mono wrap-url"><strong>Resume Snapshot:</strong> ${a.frozenUrl}</div>
                  ${a.githubUrl ? `<div class="small mono wrap-url"><strong>GitHub:</strong> ${a.githubUrl}</div>` : ''}
                  <div class="small"><strong>Submitted:</strong> ${a.submittedAt}</div>
                </div>
                <div class="m-card-actions">
                  <button type="button" class="btn btn-outline btn-sm" data-preview-app="${r}">Inspect Snapshot</button>
                  <button type="button" class="btn ${isSel ? 'btn-secondary' : 'btn-outline'} btn-sm" data-select-btn="${r}">${isSel ? 'Selected' : 'Select'}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
      body = `
        <div class="page-head">
          <div>
            <h2>Applications &amp; Safe Export</h2>
            <p class="muted">${Object.keys(state.applications).length} total submissions · Frozen links preserved per submission version</p>
          </div>
          <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
            <button type="button" class="btn ${appList.length === 0 ? 'btn-disabled' : 'btn-primary'}" data-action="export-preview" ${appList.length === 0 ? 'disabled aria-disabled="true" aria-describedby="exportReason"' : ''}>Preview &amp; Export (.xlsx)</button>
            ${appList.length === 0 ? `<span id="exportReason" class="disabled-reason">Unavailable until at least one matching application exists.</span>` : ''}
          </div>
        </div>
        <div style="display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
          <input class="input-sm" id="appSearchInput" aria-label="Search applications by roll number" placeholder="Search roll number..." value="${state.appSearch}" />
        </div>
        <div class="scope-banner">
          <span><strong>Selection Scope:</strong> ${state.selectedApps.length} selected (${appList.length} matching)</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-action="select-all-apps">Select All Matching</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="clear-apps">Clear</button>
          </div>
        </div>
        ${listHtml}
      `;
    } else if (state.coordTab === 'rounds') {
      const appRolls = Object.keys(state.applications);
      const qualCount = Object.values(state.r1Results).filter(v => v === 'QUALIFIED').length;
      const unsuccCount = Object.values(state.r1Results).filter(v => v === 'UNSUCCESSFUL').length;
      const pendCount = Object.values(state.r1Results).filter(v => v === 'PENDING').length;

      body = `
        <div class="page-head">
          <div>
            <h2>Recruitment Rounds</h2>
            <p class="muted">Stage partial results safely, send targeted reminders, and advance to the final round.</p>
          </div>
          <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn ${appRolls.length === 0 ? 'btn-disabled' : 'btn-outline'}" data-action="stage-r1-partial" ${appRolls.length === 0 ? 'disabled aria-disabled="true" aria-describedby="stageR1Reason"' : ''}>Stage Round 1 Partial Results</button>
              ${state.r1Published && pendCount > 0 ? `<button type="button" class="btn btn-secondary" data-action="upload-remaining-r1">Upload Remaining Results</button>` : ''}
              ${state.r1Published && !state.r2Published ? `<button type="button" class="btn btn-primary" data-action="publish-r2">Publish Round 2 Outcomes</button>` : ''}
            </div>
            ${appRolls.length === 0 ? `<span id="stageR1Reason" class="disabled-reason">Unavailable until at least one student submits an application.</span>` : ''}
          </div>
        </div>
        ${state.r1Staged ? `
          <div class="card">
            <div class="card-head"><strong>Round 1: Online Screening</strong><span class="pill ${state.r1Published ? 'pill-ok' : 'pill-warn'}">${state.r1Published ? 'Published' : 'Staged (Preview Only)'}</span></div>
            <div class="banner banner-warn"><strong>Counts:</strong> ${qualCount} Qualified · ${unsuccCount} Unsuccessful · <strong>${pendCount} Pending (Unreported — receive 0 rejection notices)</strong></div>
            ${!state.r1Published ? `
              <div class="confirm-box">
                <label style="display:flex; gap:8px; font-size:12px; margin-bottom:8px;">
                  <input type="checkbox" ${state.confirmR1Checked ? 'checked' : ''} data-action="toggle-r1-confirm"/>
                  <span>Confirm publishing to <strong>${qualCount + unsuccCount}</strong> recipients (${qualCount + unsuccCount} In-App + ${qualCount + unsuccCount} Email). <strong>${pendCount} pending</strong> applicants receive nothing.</span>
                </label>
                <button type="button" class="btn ${state.confirmR1Checked ? 'btn-primary' : 'btn-disabled'}" ${state.confirmR1Checked ? '' : 'disabled aria-disabled="true" aria-describedby="publishR1Reason"'} data-action="publish-r1">Confirm &amp; Publish Round 1</button>
                ${!state.confirmR1Checked ? `<span id="publishR1Reason" class="disabled-reason">Check the confirmation box above to enable publishing.</span>` : ''}
              </div>
            ` : ''}
          </div>
        ` : `<div class="banner banner-info">Submit at least one student application (or click <strong>Load Mid-Drive Demo</strong> in the top bar), then stage Round 1 results.</div>`}
        ${Object.keys(state.r2Participation).length > 0 ? `
          <div class="card">
            <div class="card-head"><strong>Round 2 (Intermediate): Participation Queue</strong><button class="btn btn-outline btn-sm" data-action="send-r2-reminder">Send Reminder to Unanswered</button></div>
            ${Object.entries(state.r2Participation).map(([r, p]) => `
              <div class="list-item">
                <div><strong class="mono">${r}</strong> · Status: <span class="pill ${p.status === 'CONFIRMED' ? 'pill-ok' : p.status === 'WITHDRAWN' ? 'pill-neutral' : 'pill-warn'}">${p.status}</span> ${p.reminded ? '<span class="small">(Reminder sent)</span>' : ''}</div>
                <span class="small">${state.r2Results[r] ? 'R2 Result: ' + state.r2Results[r] : ''}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      `;
    } else if (state.coordTab === 'messages') {
      const pendingInvites = state.eligibleSet.filter(r => !state.invitedSet.includes(r));
      body = `
        <div class="page-head">
          <div>
            <h2>Audience Preview &amp; Delivery History</h2>
            <p class="muted">Verify exact recipient counts before sending. Private invitations remain separate from general announcements.</p>
          </div>
        </div>
        <div class="two-col">
          <div class="card">
            <div class="card-head"><strong>Next Invitation Audience</strong><span class="pill pill-pending">${pendingInvites.length} Net-New</span></div>
            <p class="muted" style="margin-bottom:8px;">
              ${pendingInvites.length > 0
                ? `Recipients (${pendingInvites.length}): <span class="mono">${pendingInvites.join(', ')}</span> · Channels: ${pendingInvites.length} In-App + ${pendingInvites.length} Email`
                : 'No unsent invitations queued. Approve a roster or appeal first.'}
            </p>
            ${pendingInvites.length > 0 ? `
              <div class="confirm-box">
                <label style="display:flex; gap:8px; font-size:12px; margin-bottom:8px;">
                  <input type="checkbox" ${state.confirmInviteChecked ? 'checked' : ''} data-action="toggle-invite-confirm"/>
                  <span>I verified <strong>${pendingInvites.length}</strong> eligible recipients (${pendingInvites.length} In-App + ${pendingInvites.length} Email).</span>
                </label>
                <button type="button" class="btn ${state.confirmInviteChecked ? 'btn-primary' : 'btn-disabled'}" ${state.confirmInviteChecked ? '' : 'disabled aria-disabled="true" aria-describedby="publishInviteReason"'} data-action="publish-invites">Confirm &amp; Publish Invitations</button>
                ${!state.confirmInviteChecked ? `<span id="publishInviteReason" class="disabled-reason">Check the verification box above to confirm recipient counts before publishing.</span>` : ''}
              </div>
            ` : ''}
            <hr style="border:none; border-top:1px solid #CBD5E1; margin:12px 0;"/>
            <button type="button" class="btn btn-outline" data-action="send-general-notice">Send Separate General Criteria Notice</button>
          </div>
          <div class="card">
            <div class="card-head"><strong>Delivery History</strong><span class="pill pill-neutral">${state.deliveryLog.length} Logged</span></div>
            ${state.deliveryLog.length === 0 ? `<p class="muted">No invitations or round messages sent yet.</p>` : `
              <div class="desktop-only-table table-wrap">
                <table>
                  <thead><tr><th>Recipient</th><th>Notice</th><th>In-App</th><th>Email State</th></tr></thead>
                  <tbody>
                    ${state.deliveryLog.slice(0, 6).map(d => `
                      <tr><td class="mono">${d.roll}</td><td>${d.msg}</td><td><span class="pill pill-ok">${d.inApp}</span></td><td>${d.email}</td></tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
              <div class="mobile-only-cards">
                ${state.deliveryLog.slice(0, 6).map(d => `
                  <div class="m-row-card">
                    <div class="m-row-top"><strong class="mono">${d.roll}</strong><span class="pill pill-ok">${d.inApp}</span></div>
                    <div class="small"><strong>Notice:</strong> ${d.msg}</div>
                    <div class="small"><strong>Email:</strong> ${d.email}</div>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      `;
    }

    return `
      <div class="app-shell ${state.collapsed ? 'collapsed' : ''}">
        <aside class="sidebar">
          <div>
            <div class="brand-row">
              <div style="display:flex; align-items:center; gap:8px;">
                ${logoHtml('logo-compact')}
                <div class="brand-text">NIT Delhi<br/>T&amp;P Cell</div>
              </div>
              <button type="button" class="collapse-btn" data-action="toggle-collapse" title="Toggle sidebar">⟪</button>
            </div>
            <nav>${navHtml}</nav>
          </div>
          <div class="sidebar-foot">
            <div class="sidebar-foot-text"><strong>Coordinator Context</strong><br/>Assigned Drives Only</div>
          </div>
        </aside>
        <div class="main-col">
          <div class="m-header">
            <div style="display:flex; align-items:center; gap:8px;">${logoHtml('logo-compact')}<span>NIT Delhi Coordinator</span></div>
            <span class="small" style="color:#E2E8F0;">Aster Labs</span>
          </div>
          <header class="topbar">
            <div><strong>Season 2026–27</strong> · Aster Labs — Software Engineer</div>
            <div class="small">T&amp;P Coordinator · ${state.clock === 'before' ? '18 Oct, 14:15 IST' : '20 Oct, 18:00:00 IST'}</div>
          </header>
          <nav class="subtabs">${tabsHtml}</nav>
          ${urgentHtml}
          <main class="content">${feedbackHtml}${body}</main>
          <nav class="m-bottom-nav" aria-label="Coordinator mobile navigation">
            <button type="button" class="m-tab ${state.coordTab === 'overview' ? 'active' : ''}" data-coord-tab="overview">Overview</button>
            <button type="button" class="m-tab ${state.coordTab === 'eligibility' ? 'active' : ''}" data-coord-tab="eligibility">Elig.</button>
            <button type="button" class="m-tab ${state.coordTab === 'applications' ? 'active' : ''}" data-coord-tab="applications">Apps</button>
            <button type="button" class="m-tab ${state.coordTab === 'rounds' ? 'active' : ''}" data-coord-tab="rounds">Rounds</button>
            <button type="button" class="m-tab ${state.coordTab === 'messages' ? 'active' : ''}" data-coord-tab="messages">Messages</button>
          </nav>
        </div>
      </div>
    `;
  }

  function renderStudent() {
    const roll = state.activeStudent;
    const student = COHORT.find(s => s.roll === roll);
    const isInvited = state.invitedSet.includes(roll);
    const app = state.applications[roll];
    const r1 = state.r1Results[roll];
    const r2p = state.r2Participation[roll];
    const r2r = state.r2Results[roll];
    const r3p = state.r3Participation[roll];
    const msgs = state.inbox[roll] || [];
    const unreadCount = getUnreadCount(roll);

    const navItems = [
      ['today', 'TD', 'Today', 0],
      ['opportunities', 'OP', 'Opportunities', 0],
      ['apply', 'AP', 'Application', 0],
      ['progress', 'PR', 'Progress', 0],
      ['inbox', 'IN', 'Inbox', unreadCount],
      ['profile', 'PF', 'Profile', 0]
    ];
    const navHtml = navItems.map(([id, ico, lbl, badge]) =>
      `<button type="button" class="nav-item ${state.studentTab === id ? 'active' : ''}" data-student-tab="${id}" ${badge > 0 ? `aria-label="${lbl}, ${badge} unread"` : ''}><span class="nav-icon">${ico}</span><span class="nav-label">${lbl}</span>${badge > 0 ? `<span class="unread-badge">${badge}</span>` : ''}</button>`
    ).join('');

    const urgentHtml = r3p && r3p.status === 'AWAITING_REPLY'
      ? `<div class="urgent-strip" role="region" aria-label="Action required deadline"><span><strong>Action Required:</strong> Confirm Round 3 (Final) participation before 16 Oct 2026, 18:00 IST.</span><button type="button" class="btn btn-primary btn-sm" data-student-tab="progress">Confirm Final Round</button></div>`
      : r2p && r2p.status === 'AWAITING_REPLY'
      ? `<div class="urgent-strip" role="region" aria-label="Action required deadline"><span><strong>Action Required:</strong> Confirm or withdraw from Round 2 before 13 Oct 2026, 18:00 IST.</span><button type="button" class="btn btn-primary btn-sm" data-student-tab="progress">Respond Now</button></div>`
      : isInvited && !app && state.clock === 'before'
      ? `<div class="urgent-strip" role="region" aria-label="Action required deadline"><span><strong>Action Required:</strong> Aster Labs application closes on 20 Oct 2026, 18:00:00 IST.</span><button type="button" class="btn btn-primary btn-sm" data-student-tab="apply">Review &amp; Apply</button></div>`
      : '';

    const feedbackHtml = state.feedback
      ? `<div class="banner banner-${state.feedback.type}"><strong>${state.feedback.text}</strong></div>`
      : '';

    let body = '';
    if (state.studentTab === 'today') {
      body = `
        <div class="page-head">
          <div><h2>Today — ${roll}</h2><p class="muted">Branch: ${student.branch} · Verified CGPA: ${student.cgpa} · Active Backlogs: ${student.backlogs ? 'Yes' : 'No'}</p></div>
          <span class="pill pill-ok">Registration Verified</span>
        </div>
        <div class="card">
          <div class="card-head"><strong>Aster Labs — Software Engineer</strong><span class="pill ${isInvited ? 'pill-ok' : 'pill-neutral'}">${isInvited ? 'Eligible & Invited' : 'Not on Eligible List'}</span></div>
          <p class="muted" style="margin-bottom:10px;">Cutoff: 20 Oct 2026, 18:00:00 IST · ${app ? `Submitted (Receipt v${app.version})` : isInvited ? 'Not yet applied' : 'See General Announcement to request review'}</p>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${isInvited ? `<button class="btn btn-primary" data-student-tab="apply">${app ? 'View / Amend Application' : 'Review &amp; Apply'}</button>` : `<button class="btn btn-outline" data-student-tab="opportunities">View Criteria &amp; Appeal</button>`}
            <button class="btn btn-outline" data-student-tab="progress">Track Progress</button>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'opportunities') {
      body = `
        <div class="page-head"><div><h2>Opportunities</h2><p class="muted">Matched to verified roll number ${roll}</p></div></div>
        <div class="banner banner-info">
          <strong>General Batch Announcement:</strong> Aster Labs criteria published (CGPA &ge; 7.50, 0 backlogs). Think you were omitted?
          ${!isInvited && roll === '26DEMO010' && state.appeal26DEMO010 === 'none' ? `<button class="btn btn-outline btn-sm" style="margin-left:8px;" data-action="submit-appeal-s10">Submit Private Eligibility Appeal</button>` : ''}
          ${!isInvited && roll === '26DEMO010' && state.appeal26DEMO010 === 'pending' ? `<span class="pill pill-warn" style="margin-left:8px;">Appeal Pending Coordinator Review</span>` : ''}
        </div>
        <div class="card">
          <div class="card-head"><strong>Software Engineer — Aster Labs</strong><span class="pill pill-pending">Annual CTC: ₹18,00,000</span></div>
          <p class="muted" style="margin-bottom:10px;">Eligibility Status: <strong>${isInvited ? 'Eligible (Invited)' : 'Not on Eligible List'}</strong> · Cutoff: 20 Oct 2026, 18:00:00 IST</p>
          ${isInvited ? `<button class="btn btn-primary" data-student-tab="apply">${app ? 'Open Application' : 'Apply Now'}</button>` : `<span class="small">Absence from a list does not imply rejection.</span>`}
        </div>
      `;
    } else if (state.studentTab === 'apply') {
      const closed = state.clock === 'at_cutoff';
      body = !isInvited ? `<div class="banner banner-warn"><strong>Not Eligible to Apply:</strong> You are not currently on the approved roster for this role.</div>` : `
        <div class="page-head">
          <div><h2>Aster Labs — Application</h2><p class="muted">Cutoff: 20 Oct 2026, 18:00:00 IST · Clock: ${closed ? 'At Exact Cutoff (Closed)' : 'Before Cutoff (Open)'}</p></div>
          <span class="pill ${closed ? 'pill-bad' : 'pill-ok'}">${closed ? 'Closed at Cutoff' : 'Open'}</span>
        </div>
        <div class="card">
          <label class="small" style="font-weight:700;">Selected Resume Link (Frozen upon submit)</label>
          <input class="input-field mono" value="${state.resumes[roll]}" readonly style="margin:4px 0 8px 0;"/>
          <label class="small" style="font-weight:700;">GitHub Profile URL (Optional)</label>
          <input class="input-field" id="githubInput" value="${app ? app.githubUrl : `https://demo.invalid/github/${roll.toLowerCase()}`}" style="margin:4px 0 10px 0;"/>
          ${app ? `<div class="banner banner-ok"><strong>Submitted (v${app.version}):</strong> Frozen Resume Link: <span class="mono">${app.frozenUrl}</span> (Profile currently: <span class="mono">${state.resumes[roll]}</span>)</div>` : ''}
          <button type="button" class="btn ${closed ? 'btn-disabled' : 'btn-primary'}" ${closed ? 'disabled aria-disabled="true" aria-describedby="cutoffExplain"' : ''} data-action="submit-app">${app ? 'Amend Application Before Cutoff' : 'Submit Application'}</button>
          ${closed ? `<span id="cutoffExplain" class="disabled-reason"><strong>Unavailable:</strong> Applications closed at the exact cutoff (20 Oct 2026, 18:00:00 IST). New submissions and amendments are no longer accepted.</span>` : ''}
        </div>
      `;
    } else if (state.studentTab === 'progress') {
      body = `
        <div class="page-head"><div><h2>Recruitment Progress — Aster Labs</h2><p class="muted">Round-by-round outcomes and participation state</p></div></div>
        <div class="card">
          <div class="list-item"><div><strong>Application</strong><div class="muted">${app ? `Submitted v${app.version} · Frozen Link: ${app.frozenUrl}` : 'Not submitted'}</div></div><span class="pill ${app ? 'pill-ok' : 'pill-neutral'}">${app ? 'Submitted' : 'None'}</span></div>
          <div class="list-item"><div><strong>Round 1: Screening</strong><div class="muted">${r1 === 'PENDING' ? 'Result not yet reported by recruiter (Pending)' : r1 || 'Not staged yet'}</div></div><span class="pill ${r1 === 'QUALIFIED' ? 'pill-ok' : r1 === 'UNSUCCESSFUL' ? 'pill-bad' : r1 === 'PENDING' ? 'pill-pending' : 'pill-neutral'}">${r1 || 'Not Staged'}</span></div>
          ${r2p ? `
            <div class="list-item">
              <div><strong>Round 2 (Intermediate): Participation</strong><div class="muted">${r2r ? `Result: ${r2r}` : 'Pre-final round (withdrawal allowed)'}</div></div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <span class="pill ${r2p.status === 'CONFIRMED' ? 'pill-ok' : r2p.status === 'WITHDRAWN' ? 'pill-neutral' : 'pill-warn'}">${r2p.status}</span>
                ${r2p.status === 'AWAITING_REPLY' ? `<button class="btn btn-primary btn-sm" data-action="r2-confirm">Confirm</button><button class="btn btn-outline btn-sm" data-action="r2-withdraw">Withdraw</button>` : ''}
                ${r2p.status === 'CONFIRMED' && !r2r ? `<button class="btn btn-outline btn-sm" data-action="r2-withdraw">Withdraw</button>` : ''}
              </div>
            </div>
          ` : ''}
          ${r3p ? `
            <div class="list-item">
              <div><strong>Round 3 (Final): Participation</strong><div class="muted" id="r3LockExplain">Withdrawal is locked upon qualifying for the final round.</div></div>
              <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <span class="pill ${r3p.status === 'CONFIRMED' ? 'pill-ok' : 'pill-warn'}">${r3p.status}</span>
                ${r3p.status === 'AWAITING_REPLY' ? `<button type="button" class="btn btn-primary btn-sm" data-action="r3-confirm">Confirm Final Round</button>` : ''}
                <button type="button" class="btn btn-disabled btn-sm" disabled aria-disabled="true" aria-describedby="r3LockExplain" data-action="r3-withdraw-blocked">Withdraw Locked</button>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    } else if (state.studentTab === 'inbox') {
      body = `
        <div class="page-head">
          <div><h2>Notifications Inbox</h2><p class="muted">Private decisions and announcements${unreadCount > 0 ? ` · ${unreadCount} unread` : ' · All caught up'}</p></div>
          ${unreadCount > 0 ? `<button type="button" class="btn btn-outline btn-sm" data-action="mark-inbox-read">Mark All Read</button>` : ''}
        </div>
        <div class="card">
          ${msgs.length === 0 ? `<p class="muted">No messages yet. Ask Coordinator to publish invitations or round outcomes.</p>` : msgs.map(m => `
            <div class="list-item ${!m.read ? 'inbox-item-unread' : ''}">
              <div>
                ${!m.read ? '<span class="pill pill-bad" style="margin-right:4px;">New</span>' : ''}
                <span class="pill pill-pending">${m.kind}</span>
                <strong>${m.title}</strong>
                <div class="muted">${m.detail}</div>
              </div>
              <span class="small">${m.time}</span>
            </div>
          `).join('')}
        </div>
      `;
    } else if (state.studentTab === 'profile') {
      body = `
        <div class="page-head"><div><h2>Student Profile (${roll})</h2><p class="muted">Verified academics are read-only; Resume Link is routinely editable.</p></div></div>
        <div class="two-col">
          <div class="card">
            <h3>Verified Academic Register</h3>
            <p class="muted">Roll: <span class="mono">${roll}</span> · ${student.branch} · CGPA: <strong>${student.cgpa}</strong> · Active Backlogs: <strong>${student.backlogs ? 'Yes' : 'No'}</strong></p>
            <div class="banner banner-info" style="margin-top:8px; margin-bottom:0;">Bonafide Status: <strong>Verified</strong></div>
          </div>
          <div class="card">
            <h3>Active Resume Link</h3>
            <input class="input-field mono" id="profileResumeInput" value="${state.resumes[roll]}" style="margin-bottom:8px;"/>
            <button class="btn btn-primary" data-action="save-profile-resume">Update Profile Resume to v2 (-b.pdf)</button>
            <p class="small" style="margin-top:6px;">Updating this changes future submissions only; prior applications keep their captured URL.</p>
          </div>
        </div>
      `;
    }

    return `
      <div class="app-shell ${state.collapsed ? 'collapsed' : ''}">
        <aside class="sidebar">
          <div>
            <div class="brand-row">
              <div style="display:flex; align-items:center; gap:8px;">
                ${logoHtml('logo-compact')}
                <div class="brand-text">NIT Delhi<br/>Student Portal</div>
              </div>
              <button type="button" class="collapse-btn" data-action="toggle-collapse" title="Toggle sidebar">⟪</button>
            </div>
            <nav>${navHtml}</nav>
          </div>
          <div class="sidebar-foot"><div class="sidebar-foot-text"><strong class="mono">${roll}</strong><br/>${student.branch} · Verified</div></div>
        </aside>
        <div class="main-col">
          <div class="m-header">
            <div style="display:flex; align-items:center; gap:8px;">${logoHtml('logo-compact')}<span>NIT Delhi Student</span></div>
            <button type="button" class="m-inbox-btn" data-student-tab="inbox" aria-label="Open Inbox${unreadCount > 0 ? `, ${unreadCount} unread` : ''}">Inbox${unreadCount > 0 ? ` <span class="unread-badge">${unreadCount}</span>` : ''}</button>
          </div>
          <header class="topbar">
            <div><strong>Season 2026–27</strong> · Student Portal</div>
            <div class="small mono">${roll} · ${state.clock === 'before' ? '18 Oct, 14:15 IST' : '20 Oct, 18:00:00 IST'}</div>
          </header>
          ${urgentHtml}
          <main class="content">${feedbackHtml}${body}</main>
          <nav class="m-bottom-nav" aria-label="Student mobile navigation">
            <button type="button" class="m-tab ${state.studentTab === 'today' ? 'active' : ''}" data-student-tab="today">Today</button>
            <button type="button" class="m-tab ${state.studentTab === 'opportunities' ? 'active' : ''}" data-student-tab="opportunities">Jobs</button>
            <button type="button" class="m-tab ${state.studentTab === 'progress' ? 'active' : ''}" data-student-tab="progress">Progress</button>
            <button type="button" class="m-tab ${state.studentTab === 'inbox' ? 'active' : ''}" data-student-tab="inbox" ${unreadCount > 0 ? `aria-label="Inbox, ${unreadCount} unread"` : ''}><span class="m-tab-inner">Inbox${unreadCount > 0 ? `<span class="unread-badge">${unreadCount}</span>` : ''}</span></button>
            <button type="button" class="m-tab ${state.studentTab === 'profile' ? 'active' : ''}" data-student-tab="profile">Profile</button>
          </nav>
        </div>
      </div>
    `;
  }

  function renderAdmin() {
    return `
      <div class="app-shell admin-role ${state.collapsed ? 'collapsed' : ''}">
        <aside class="sidebar">
          <div>
            <div class="brand-row">
              <div style="display:flex; align-items:center; gap:8px;">
                ${logoHtml('logo-compact')}
                <div class="brand-text">NIT Delhi<br/>Governance</div>
              </div>
              <button type="button" class="collapse-btn" data-action="toggle-collapse" title="Toggle sidebar">⟪</button>
            </div>
            <nav><button type="button" class="nav-item active"><span class="nav-icon">OV</span><span class="nav-label">Governance Queue</span></button></nav>
          </div>
          <div class="sidebar-foot"><div class="sidebar-foot-text"><strong>Administrator</strong><br/>Restricted Oversight</div></div>
        </aside>
        <div class="main-col">
          <div class="m-header">
            <div style="display:flex; align-items:center; gap:8px;">${logoHtml('logo-compact')}<span>NIT Delhi Admin</span></div>
            <span class="small" style="color:#E2E8F0;">Governance</span>
          </div>
          <header class="topbar"><div><strong>Season 2026–27</strong> · Administrator Oversight</div><div class="small">Restricted Institutional Role</div></header>
          <main class="content">
            <div class="page-head"><div><h2>Administrator Queue</h2><p class="muted">Coordinator conflict referrals, academic updates, and register acknowledgements.</p></div></div>
            <div class="card">
              <div class="list-item"><div><span class="pill pill-warn">Conflict Referral</span> <strong>Student Coordinator Participation (26DEMO011)</strong><div class="muted">Coordinator participates in drive; management restricted to independent coordinator.</div></div><span class="pill pill-ok">Protected</span></div>
              <div class="list-item"><div><span class="pill pill-pending">Writeback Pending</span> <strong>Verified Offer Reconciliation (Aster Labs FTE)</strong><div class="muted">Awaiting confirmation receipt from authoritative placement register.</div></div><span class="pill pill-neutral">Tracked</span></div>
            </div>
          </main>
        </div>
      </div>
    `;
  }

  function render() {
    const frame = document.getElementById('portalFrame');
    frame.className = 'portal-frame' + (state.viewport === 'mobile' ? ' mobile-mode' : state.viewport === 'tablet' ? ' tablet-mode' : '');
    document.getElementById('btnDesktop').classList.toggle('active', state.viewport === 'desktop');
    const tabletBtn = document.getElementById('btnTablet');
    if (tabletBtn) tabletBtn.classList.toggle('active', state.viewport === 'tablet');
    document.getElementById('btnMobile').classList.toggle('active', state.viewport === 'mobile');
    document.getElementById('clockSelect').value = state.clock;
    document.getElementById('personaSelect').value = state.persona === 'student' ? `student:${state.activeStudent}` : state.persona;
    document.querySelectorAll('[data-quick-persona]').forEach(btn => {
      const target = btn.dataset.quickPersona;
      const isMatch = (target === 'student:26DEMO001' && state.persona === 'student') || target === state.persona;
      btn.classList.toggle('active', isMatch);
    });

    if (state.persona === 'login') frame.innerHTML = renderLogin();
    else if (state.persona === 'coordinator') frame.innerHTML = renderCoordinator();
    else if (state.persona === 'student') frame.innerHTML = renderStudent();
    else frame.innerHTML = renderAdmin();
  }

  document.addEventListener('click', (e) => {
    const quick = e.target.closest('[data-quick-persona]');
    if (quick) {
      const val = quick.dataset.quickPersona;
      if (val.startsWith('student:')) { state.persona = 'student'; state.activeStudent = val.split(':')[1]; state.studentTab = 'today'; }
      else state.persona = val;
      state.feedback = null;
      render();
      return;
    }
    const prevBtn = e.target.closest('[data-preview-app]');
    if (prevBtn) {
      const r = prevBtn.dataset.previewApp;
      const a = state.applications[r];
      if (a) {
        state.feedback = { type: 'info', text: `Snapshot ${r} (v${a.version}): Resume ${a.frozenUrl} · GitHub ${a.githubUrl || 'None'} · Submitted ${a.submittedAt}` };
        render();
      }
      return;
    }
    const selBtn = e.target.closest('[data-select-btn]');
    if (selBtn) {
      const r = selBtn.dataset.selectBtn;
      if (state.selectedApps.includes(r)) state.selectedApps = state.selectedApps.filter(x => x !== r);
      else state.selectedApps.push(r);
      render();
      return;
    }
    const t = e.target.closest('[data-action],[data-coord-tab],[data-student-tab]');
    if (!t) return;
    if (t.dataset.coordTab) { state.coordTab = t.dataset.coordTab; state.feedback = null; render(); return; }
    if (t.dataset.studentTab) { state.studentTab = t.dataset.studentTab; state.feedback = null; render(); return; }
    const act = t.dataset.action;
    if (act === 'toggle-collapse') { state.collapsed = !state.collapsed; render(); }
    else if (act === 'login-student') { state.persona = 'student'; state.activeStudent = '26DEMO001'; state.studentTab = 'today'; render(); }
    else if (act === 'login-coord') { state.persona = 'coordinator'; state.coordTab = 'eligibility'; render(); }
    else if (act === 'login-admin') { state.persona = 'admin'; render(); }
    else if (act === 'load-bad-excel') { state.importStage = 'bad'; state.feedback = { type: 'err', text: 'Import blocked: 2 validation errors found. Zero invitations sent.' }; render(); }
    else if (act === 'load-clean-excel') { state.importStage = 'clean'; state.feedback = { type: 'info', text: 'Clean Excel loaded (9 valid matches). Click Approve Roster to save.' }; render(); }
    else if (act === 'approve-roster') {
      state.rosterRevision = 1;
      state.eligibleSet = COHORT.slice(0, 9).map(x => x.roll);
      state.feedback = { type: 'ok', text: 'Roster Revision 1 approved (9 eligible). Open Messages to preview and publish invitations.' };
      render();
    } else if (act === 'approve-appeal') {
      state.appeal26DEMO010 = 'approved';
      state.rosterRevision = 2;
      if (!state.eligibleSet.includes('26DEMO010')) state.eligibleSet.push('26DEMO010');
      state.feedback = { type: 'ok', text: '26DEMO010 approved (10 total eligible). Open Messages to invite only 26DEMO010.' };
      render();
    } else if (act === 'toggle-invite-confirm') { state.confirmInviteChecked = !state.confirmInviteChecked; render(); }
    else if (act === 'publish-invites') {
      const netNew = state.eligibleSet.filter(r => !state.invitedSet.includes(r));
      netNew.forEach(r => {
        state.invitedSet.push(r);
        addInbox(r, 'Aster Labs: Invited to Apply', 'Cutoff: 20 Oct 2026, 18:00:00 IST.', 'Private Invite');
        state.deliveryLog.unshift({ roll: r, msg: 'Invitation', inApp: 'Visible', email: 'Accepted by provider' });
      });
      state.confirmInviteChecked = false;
      state.feedback = { type: 'ok', text: `Published invitations to ${netNew.length} recipients (${netNew.length} In-App + ${netNew.length} Email). Switch persona to Student to apply.` };
      render();
    } else if (act === 'send-general-notice') {
      state.deliveryLog.unshift({ roll: 'Batch (All)', msg: 'General Criteria Notice', inApp: 'Visible', email: 'Accepted (0 personal statuses)' });
      state.feedback = { type: 'info', text: 'General batch announcement sent with criteria and private review link only.' };
      render();
    } else if (act === 'select-all-apps') { state.selectedApps = Object.keys(state.applications); render(); }
    else if (act === 'clear-apps') { state.selectedApps = []; render(); }
    else if (act === 'export-preview') { state.feedback = { type: 'ok', text: `Export ready for ${state.selectedApps.length || Object.keys(state.applications).length} applicants with Roll Numbers preserved as text and Frozen Resume Links.` }; render(); }
    else if (act === 'submit-appeal-s10') {
      state.appeal26DEMO010 = 'pending';
      state.feedback = { type: 'ok', text: 'Private eligibility appeal submitted. Switch to Coordinator -> Eligibility to review.' };
      render();
    } else if (act === 'submit-app') {
      if (state.clock === 'at_cutoff') {
        state.feedback = { type: 'err', text: 'Submission Rejected: Applications closed at exact cutoff (20 Oct 2026, 18:00:00 IST).' };
        render(); return;
      }
      const r = state.activeStudent;
      const prev = state.applications[r];
      const gh = document.getElementById('githubInput')?.value || '';
      state.applications[r] = { version: prev ? prev.version + 1 : 1, frozenUrl: state.resumes[r], githubUrl: gh, submittedAt: '18 Oct 2026, 14:22 IST' };
      state.feedback = { type: 'ok', text: `Application ${prev ? 'amended' : 'submitted'} (v${state.applications[r].version}). Frozen URL: ${state.resumes[r]}` };
      render();
    } else if (act === 'save-profile-resume') {
      const r = state.activeStudent;
      state.resumes[r] = `https://demo.invalid/resumes/${r}-b.pdf`;
      state.feedback = { type: 'ok', text: `Profile resume updated to ${state.resumes[r]}. Existing submitted applications retain their captured link.` };
      render();
    } else if (act === 'stage-r1-partial') {
      state.r1Staged = true;
      const rolls = Object.keys(state.applications);
      rolls.forEach((r, idx) => {
        if (idx < 3) state.r1Results[r] = 'QUALIFIED';
        else if (idx < 5) state.r1Results[r] = 'UNSUCCESSFUL';
        else state.r1Results[r] = 'PENDING';
      });
      state.feedback = { type: 'info', text: 'Round 1 partial results staged. Omitted applicants remain Pending.' };
      render();
    } else if (act === 'toggle-r1-confirm') { state.confirmR1Checked = !state.confirmR1Checked; render(); }
    else if (act === 'publish-r1') {
      state.r1Published = true;
      Object.entries(state.r1Results).forEach(([r, res]) => {
        if (res === 'QUALIFIED') {
          state.r2Participation[r] = { status: 'AWAITING_REPLY', reminded: false };
          addInbox(r, 'Aster Labs: Qualified for Round 2', 'Confirm participation before 13 Oct, 18:00 IST.', 'Private Result');
          state.deliveryLog.unshift({ roll: r, msg: 'R1 Qualified', inApp: 'Visible', email: 'Accepted by provider' });
        } else if (res === 'UNSUCCESSFUL') {
          addInbox(r, 'Aster Labs: Round 1 Update', 'Not shortlisted for Round 2.', 'Private Result');
          state.deliveryLog.unshift({ roll: r, msg: 'R1 Unsuccessful', inApp: 'Visible', email: 'Accepted by provider' });
        }
      });
      state.confirmR1Checked = false;
      state.feedback = { type: 'ok', text: 'Round 1 published. Pending students received zero rejection notices.' };
      render();
    } else if (act === 'upload-remaining-r1') {
      let updated = 0;
      Object.entries(state.r1Results).forEach(([r, res]) => {
        if (res === 'PENDING') {
          state.r1Results[r] = 'UNSUCCESSFUL';
          addInbox(r, 'Aster Labs: Round 1 Update', 'Remaining outcome resolved: Not shortlisted.', 'Private Result');
          state.deliveryLog.unshift({ roll: r, msg: 'R1 Remaining Result', inApp: 'Visible', email: 'Accepted by provider' });
          updated++;
        }
      });
      state.feedback = { type: 'ok', text: `Uploaded remaining results for ${updated} pending applicants. Previously notified students were not re-sent.` };
      render();
    } else if (act === 'send-r2-reminder') {
      let count = 0;
      Object.entries(state.r2Participation).forEach(([r, p]) => {
        if (p.status === 'AWAITING_REPLY') {
          p.reminded = true;
          addInbox(r, 'Reminder: Confirm Round 2 Participation', 'Please confirm or withdraw before 13 Oct, 18:00 IST.', 'Action Required');
          state.deliveryLog.unshift({ roll: r, msg: 'R2 Reminder', inApp: 'Visible', email: 'Accepted by provider' });
          count++;
        }
      });
      state.feedback = { type: 'ok', text: `Sent targeted reminder to ${count} unanswered student(s) only.` };
      render();
    } else if (act === 'publish-r2') {
      state.r2Published = true;
      Object.entries(state.r2Participation).forEach(([r, p]) => {
        if (p.status === 'CONFIRMED') {
          if (r === '26DEMO001') {
            state.r2Results[r] = 'QUALIFIED_FINAL';
            state.r3Participation[r] = { status: 'AWAITING_REPLY', withdrawalLocked: true };
            addInbox(r, 'Aster Labs: Qualified for Final Round', 'Withdrawal is locked upon qualifying for the final round.', 'Action Required');
          } else {
            state.r2Results[r] = 'UNSUCCESSFUL';
            addInbox(r, 'Aster Labs: Round 2 Update', 'Completed Round 2 — Not shortlisted for Final.', 'Private Result');
          }
        }
      });
      state.feedback = { type: 'ok', text: 'Round 2 outcomes published. 26DEMO001 advanced to Final Round with withdrawal locked.' };
      render();
    } else if (act === 'r2-confirm') {
      state.r2Participation[state.activeStudent].status = 'CONFIRMED';
      state.feedback = { type: 'ok', text: 'Round 2 participation confirmed.' };
      render();
    } else if (act === 'r2-withdraw') {
      state.r2Participation[state.activeStudent].status = 'WITHDRAWN';
      state.feedback = { type: 'info', text: 'Withdrew from Round 2 prior to final round lock.' };
      render();
    } else if (act === 'r3-confirm') {
      state.r3Participation[state.activeStudent].status = 'CONFIRMED';
      state.feedback = { type: 'ok', text: 'Final round participation confirmed (withdrawal remains locked).' };
      render();
    } else if (act === 'mark-inbox-read') {
      (state.inbox[state.activeStudent] || []).forEach(m => { m.read = true; });
      state.feedback = { type: 'ok', text: 'All notifications marked as read.' };
      render();
    } else if (act === 'r3-withdraw-blocked') {
      state.feedback = { type: 'err', text: 'Action Blocked: Student withdrawal is locked upon qualifying for the final round.' };
      render();
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'personaSelect') {
      const val = e.target.value;
      if (val.startsWith('student:')) {
        state.persona = 'student';
        state.activeStudent = val.split(':')[1];
        state.studentTab = 'today';
      } else {
        state.persona = val;
      }
      state.feedback = null;
      render();
    } else if (e.target.id === 'clockSelect') {
      state.clock = e.target.value;
      state.feedback = null;
      render();
    } else if (e.target.dataset.toggleApp) {
      const r = e.target.dataset.toggleApp;
      if (e.target.checked && !state.selectedApps.includes(r)) state.selectedApps.push(r);
      else state.selectedApps = state.selectedApps.filter(x => x !== r);
      render();
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'appSearchInput') { state.appSearch = e.target.value; render(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '[' && document.activeElement.tagName !== 'INPUT') {
      state.collapsed = !state.collapsed;
      render();
    }
  });

  document.getElementById('btnDesktop').addEventListener('click', () => { state.viewport = 'desktop'; render(); });
  document.getElementById('btnTablet').addEventListener('click', () => { state.viewport = 'tablet'; render(); });
  document.getElementById('btnMobile').addEventListener('click', () => { state.viewport = 'mobile'; render(); });
  document.getElementById('btnReset').addEventListener('click', () => { state = createInitialState(); render(); });
  document.getElementById('btnPresetDemo').addEventListener('click', () => { state = createMidDriveState(); render(); });

  // Support URL query params for deterministic inspection/screenshots
  const q = new URLSearchParams(location.search);
  if (q.get('preset') === 'mid') state = createMidDriveState();
  if (q.get('persona')) {
    const p = q.get('persona');
    if (p.startsWith('student:')) { state.persona = 'student'; state.activeStudent = p.split(':')[1]; }
    else state.persona = p;
  }
  if (q.get('ctab')) state.coordTab = q.get('ctab');
  if (q.get('stab')) state.studentTab = q.get('stab');
  if (q.get('viewport') === 'mobile') state.viewport = 'mobile';
  if (q.get('viewport') === 'tablet') state.viewport = 'tablet';
  if (q.get('collapsed') === '1') state.collapsed = true;

  render();
})();
