// ============================================================================
// /superadmin — RACHATIA GOVERNANCE CONSOLE (CALM PROGRESSIVE DISCLOSURE)
// ============================================================================
import { api } from '../lib/api.js';
import { DEFAULT_HEAD_CAPABILITIES, DEFAULT_RESET_PASSWORD, HEAD_CAPABILITY_META, ROLE_META, VALID_LOGO_IDS, canPrintOrDownload, getUserActiveRoles, setActiveViewRole, userHasRole } from '../data/areas.js';
import { downloadCsv, escapeHtml, formatIstDateTime } from '../lib/crypto.js';
import { openModal, showToast } from '../components/layout.js';
import { icon } from '../components/icons.js';
import { bindFocusHub, renderDisclosure, renderDrilldownBar, renderMetricRow, renderPageHeader, renderRoleFocusHub, renderSubSegmentBar, resolveFocusState } from '../components/flowKit.js';
import { bindResetRequestsCard, openResetPinModal, openStaffOnboardingModal, renderResetRequestsCardHtml, showOneTimeTempPasswordModal } from '../components/staffOnboarding.js';
import { openAgencyConfigEditorModal } from '../components/templateEditor.js';

export async function renderSuperadminView(root, user, onNavigate) {
  const initialSaFocus = resolveFocusState('vitaran_sa_tab', ['exec', 'controls', 'users', 'governance']);
  let viewMode = initialSaFocus.mode; // 'hub' | 'drill'
  let activeTab = initialSaFocus.activeTab || 'exec';
  let userSub = sessionStorage.getItem('vitaran_sa_usub') || 'directory';
  if (!['directory', 'logins'].includes(userSub)) userSub = 'directory';
  let ctrlSub = sessionStorage.getItem('vitaran_sa_csub') || 'head_caps';
  if (!['head_caps', 'roles'].includes(ctrlSub)) ctrlSub = 'head_caps';
  let userSearch = '';
  let auditSearch = '';

  const loadAll = async () => {
    const [staff, vehicles, config, auditLogs, pendingResetReqs] = await Promise.all([
      api.listStaff(),
      api.listVehicles(),
      api.getConfig(),
      api.listAuditLogs(),
      api.listPendingResetRequests().catch(() => []),
    ]);

    const caps = { ...DEFAULT_HEAD_CAPABILITIES, ...(config?.headCapabilities || {}) };
    const disabledRoles = new Set(config?.disabledRoles || []);
    const execUsers = staff.filter((s) => userHasRole(s, ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER']));
    const enabledCapCount = HEAD_CAPABILITY_META.filter((m) => caps[m.key] !== false).length;

    const loginEvents = (auditLogs || []).filter((a) => ['LOGIN', 'OTP_LOGIN', 'PASSWORD_CHANGED_FIRST_LOGIN'].includes(a.action_type));
    const lastLoginByUser = new Map();
    const recordBest = (key, at, dev) => {
      if (!key || !at) return;
      const ts = Date.parse(at);
      if (Number.isNaN(ts)) return;
      const cur = lastLoginByUser.get(key);
      if (!cur || ts > cur.ts) {
        lastLoginByUser.set(key, { ts, at, device: dev || cur?.device || '—' });
      }
    };
    (staff || []).forEach((s) => {
      recordBest(s.user_id, s.last_login_at, s.last_login_device);
      recordBest(s.mobile_no, s.last_login_at, s.last_login_device);
    });
    loginEvents.forEach((a) => {
      if (['LOGIN', 'OTP_LOGIN'].includes(a.action_type)) {
        const dev = a.metadata_json?.device || a.ip_or_device || '—';
        recordBest(a.user_id, a.created_at, dev);
        recordBest(a.mobile_no, a.created_at, dev);
      }
    });
    const getLastLoginInfo = (u) => lastLoginByUser.get(u.user_id) || lastLoginByUser.get(u.mobile_no) || null;

    const inactiveUsersCount = staff.filter((s) => !s.is_active).length;
    const unloggedExecs = execUsers.filter((u) => u.is_active && !getLastLoginInfo(u));

    const focusItems = [];
    if (pendingResetReqs.length > 0) {
      focusItems.push({
        id: 'sa-f-resets',
        severity: 'warn',
        label: `${pendingResetReqs.length} pending password reset request(s) awaiting approval`,
        meta: pendingResetReqs.map((r) => r.target_name).slice(0, 3).join(', '),
        cta: 'Review Requests →',
      });
    }
    if (disabledRoles.size > 0) {
      focusItems.push({
        id: 'sa-focus-disabled-roles',
        severity: 'critical',
        label: `${disabledRoles.size} role(s) currently suspended`,
        meta: 'Review Role Access Gates if temporary suspension is finished.',
        cta: 'Review Roles →',
      });
    }
    if (enabledCapCount === 0) {
      focusItems.push({
        id: 'sa-focus-head-caps',
        severity: 'warn',
        label: 'Agency Head restricted to Operational Necessity Only (0/9 infra switches)',
        meta: 'Infrastructure/admin capabilities are locked by Platform Admin.',
        cta: 'Manage Switches →',
      });
    }
    if (unloggedExecs.length > 0) {
      focusItems.push({
        id: 'sa-focus-unlogged-exec',
        severity: 'info',
        label: `${unloggedExecs.length} Leadership/Agency Head account(s) have never signed in`,
        meta: unloggedExecs.map((e) => e.full_name).join(', '),
        cta: 'Check Credentials →',
      });
    }

    const emptyActions = [
      ...(userHasRole(user, ['AGENCY_HEAD']) ? [{ id: 'sa-go-head', label: 'Switch to Agency Head View →', primary: true }] : []),
    ];

    const renderDirectoryRows = (qRaw) => {
      const q = String(qRaw || '').trim().toLowerCase();
      const rows = staff.filter((s) => {
        if (!q) return true;
        return (
          s.full_name?.toLowerCase().includes(q) ||
          s.mobile_no?.includes(q) ||
          s.role?.toLowerCase().includes(q) ||
          ROLE_META[s.role]?.short?.toLowerCase().includes(q)
        );
      });
      if (!rows.length) {
        return `<tr><td colspan="5" style="color:var(--slate-500);">No staff matching "${escapeHtml(q)}".</td></tr>`;
      }
      return rows
        .map((u) => {
          const rDis = disabledRoles.has(u.role);
          const lastLog = getLastLoginInfo(u);
          const uActiveRoles = getUserActiveRoles(u);
          const uRoleLabel = uActiveRoles
            .map((r) => (r === 'SUPERADMIN' ? 'Platform Admin' : ROLE_META[r]?.short || r))
            .join(' + ');
          const displayName = uActiveRoles.length === 1 && uActiveRoles[0] === 'SUPERADMIN' ? 'Platform Admin' : u.full_name;
          return `
            <tr>
              <td>
                <strong>${escapeHtml(displayName)}</strong>
                <span class="badge badge-slate" style="margin-left:4px;">${escapeHtml(uRoleLabel)}</span>
                ${u.is_app_owner ? ' <span class="badge badge-navy">OWNER</span>' : ''}
                ${u.designation ? `<div style="font-size:11px;color:var(--slate-500);">${escapeHtml(u.designation)}</div>` : ''}
              </td>
              <td style="white-space:nowrap;">${escapeHtml(u.mobile_no)}</td>
              <td style="font-size:11.5px;white-space:nowrap;">
                ${
                  lastLog
                    ? `<strong>${escapeHtml(formatIstDateTime(lastLog.at))}</strong><div style="color:var(--slate-500);">${escapeHtml(String(lastLog.device || '—'))}</div>`
                    : `<span style="color:var(--slate-500);">Never</span>`
                }
              </td>
              <td>
                ${
                  rDis
                    ? '<span class="badge badge-red">Role Off</span>'
                    : u.is_active
                    ? '<span class="badge badge-green">Active</span>'
                    : '<span class="badge badge-red">User Off</span>'
                }
              </td>
              <td>
                ${
                  u.is_app_owner
                    ? '<span style="font-size:12px;color:var(--slate-500);">Protected</span>'
                    : `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-sm ${u.is_active ? 'btn-outline' : 'btn-success'}" data-sa-toggle-user="${escapeHtml(u.user_id)}" data-next-active="${!u.is_active}">
                          ${u.is_active ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" class="btn btn-sm btn-outline" data-sa-edit-user="${escapeHtml(u.user_id)}">Edit</button>
                        <button type="button" class="btn btn-sm btn-outline" data-sa-reset-pw="${escapeHtml(u.user_id)}">Password</button>
                      </div>`
                }
              </td>
            </tr>
          `;
        })
        .join('');
    };

    const renderAuditRows = (qRaw) => {
      const q = String(qRaw || '').trim().toLowerCase();
      const rows = auditLogs.filter((a) => {
        if (!q) return true;
        return `${a.full_name || ''} ${a.role || ''} ${a.action_type || ''} ${a.ip_or_device || ''}`.toLowerCase().includes(q);
      });
      if (!rows.length) {
        return `<tr><td colspan="4" style="color:var(--slate-500);">No matching audit records.</td></tr>`;
      }
      return rows
        .slice(0, 50)
        .map(
          (a) => `
          <tr>
            <td style="white-space:nowrap;">${formatIstDateTime(a.created_at)}</td>
            <td><strong>${escapeHtml(a.full_name)}</strong> <span class="badge badge-slate">${escapeHtml(ROLE_META[a.role]?.short || a.role)}</span></td>
            <td><span class="badge badge-slate">${escapeHtml(a.action_type)}</span></td>
            <td style="font-size:11.5px;color:var(--slate-500);">${escapeHtml(a.ip_or_device || '—')}</td>
          </tr>
        `
        )
        .join('');
    };

    const SA_HEAD_TITLES = {
      exec: 'Leadership & Agency Head Credentials',
      users: `Users & Logins (${staff.length})`,
      controls: 'Controls & Role Gates',
      governance: 'Agency Name, Icon & Audit',
    };

    if (viewMode === 'hub') {
      root.innerHTML = renderRoleFocusHub({
        id: 'sa-focus-hub',
        roleTitle: 'Platform Admin Governance',
        meta: `${staff.filter((s) => s.is_active).length}/${staff.length} active users · ${enabledCapCount}/${HEAD_CAPABILITY_META.length} Agency Head switches enabled`,
        doNowTitle: 'Needs Attention',
        doNowItems: focusItems,
        emptyText: 'All system controls, role gates, and credentials are healthy.',
        heads: [
          {
            key: 'exec',
            title: 'Leadership & Agency Head',
            ico: 'shield',
            badgeText: `${execUsers.filter((e) => e.is_active).length}/${execUsers.length}`,
            badgeClass: 'badge-slate',
            meta: 'Executive Director, Board Chair, Agency Head & Manager credentials',
          },
          {
            key: 'users',
            title: 'Users & Logins',
            ico: 'users',
            badgeText: inactiveUsersCount ? `${inactiveUsersCount} Off` : `${staff.length} Total`,
            badgeClass: inactiveUsersCount ? 'badge-red' : 'badge-slate',
            meta: 'Directory, password resets & last login history',
          },
          {
            key: 'controls',
            title: 'Controls & Gates',
            ico: 'settings',
            badgeText: disabledRoles.size ? `${disabledRoles.size} Suspended` : `${enabledCapCount}/${HEAD_CAPABILITY_META.length}`,
            badgeClass: disabledRoles.size ? 'badge-red' : 'badge-slate',
            meta: 'Agency Head capability kill-switches & onboarding delegation',
          },
          {
            key: 'governance',
            title: 'Agency Name, Icon & Audit',
            ico: 'fileText',
            meta: 'Agency name, emblem/icon, reset password & audit log',
          },
        ],
      });

      bindFocusHub(root, {
        onNowClick: (id) => {
          viewMode = 'drill';
          if (id === 'sa-focus-disabled-roles' || id === 'sa-focus-head-caps') activeTab = 'controls';
          else activeTab = 'exec';
          sessionStorage.setItem('vitaran_sa_tab', activeTab);
          loadAll();
        },
        onHeadClick: (headKey) => {
          viewMode = 'drill';
          activeTab = headKey;
          sessionStorage.setItem('vitaran_sa_tab', activeTab);
          loadAll();
        },
      });
      return;
    }

    root.innerHTML = `
      ${renderDrilldownBar({
        backLabel: 'All Governance Areas',
        activeTitle: SA_HEAD_TITLES[activeTab] || 'Platform Admin Governance',
        actionsHtml: `<button type="button" class="btn btn-sm btn-primary" id="sa-open-provision-modal">${icon('userPlus', 14)} <span>Onboard Agency Head / Manager</span></button>`,
      })}

      ${
        activeTab === 'exec'
          ? `${renderResetRequestsCardHtml(pendingResetReqs)}
            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title">${icon('shield', 17)} <span>Leadership, Agency Head &amp; Manager Credentials</span></h3>
                  <p class="card-subtitle">Manage Executive Director, Board Chair, Agency Head, and Manager passwords &amp; access.</p>
                </div>
              </div>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Name &amp; Role</th>
                      <th>Mobile</th>
                      <th>Last Login (IST)</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${execUsers
                      .map((acc) => {
                        const roleDisabled = disabledRoles.has(acc.role);
                        const isViewer = ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(acc.role);
                        const lastLog = getLastLoginInfo(acc);
                        const execRoleLabel = userHasRole(acc, ['AGENCY_HEAD']) ? 'Agency Head' : ROLE_META[acc.role]?.short || acc.role;
                        const defaultDesig = isViewer
                          ? 'Read-Only Executive View'
                          : acc.role === 'OPS_MANAGER'
                          ? 'Daily Operations (/manager)'
                          : 'Operational Head (/head)';
                        return `
                          <tr>
                            <td>
                              <strong>${escapeHtml(acc.full_name)}</strong>
                              <span class="badge ${isViewer ? 'badge-navy' : 'badge-amber'}" style="margin-left:4px;">${escapeHtml(execRoleLabel)}</span>
                              <div style="font-size:11.5px;color:var(--slate-500);">${escapeHtml(acc.designation || defaultDesig)}</div>
                            </td>
                            <td style="white-space:nowrap;"><strong>${escapeHtml(acc.mobile_no)}</strong></td>
                            <td style="font-size:11.5px;white-space:nowrap;">
                              ${
                                lastLog
                                  ? `<strong>${escapeHtml(formatIstDateTime(lastLog.at))}</strong><div style="color:var(--slate-500);">${escapeHtml(String(lastLog.device || '—'))}</div>`
                                  : `<span style="color:var(--slate-500);">Never</span>`
                              }
                            </td>
                            <td>
                              ${
                                roleDisabled
                                  ? '<span class="badge badge-red">Role Off</span>'
                                  : acc.is_active
                                  ? '<span class="badge badge-green">Active</span>'
                                  : '<span class="badge badge-red">Disabled</span>'
                              }
                            </td>
                            <td>
                              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="btn btn-sm ${acc.is_active ? 'btn-outline' : 'btn-success'}" data-sa-toggle-user="${escapeHtml(acc.user_id)}" data-next-active="${!acc.is_active}">
                                  ${acc.is_active ? 'Disable' : 'Enable'}
                                </button>
                                <button type="button" class="btn btn-sm btn-outline" data-sa-reset-pw="${escapeHtml(acc.user_id)}">Password</button>
                                <button type="button" class="btn btn-sm btn-outline" data-sa-edit-user="${escapeHtml(acc.user_id)}">Edit</button>
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>`
          : ''
      }

      ${
        activeTab === 'users'
          ? `${renderSubSegmentBar({
              activeKey: userSub,
              dataAttr: 'data-sa-usub',
              items: [
                { key: 'directory', label: 'Staff Directory', badgeText: staff.length },
                { key: 'logins', label: 'Recent Sign-Ins', badgeText: Math.min(20, loginEvents.length), badgeClass: 'badge-navy' },
              ],
            })}
            ${
              userSub === 'directory'
                ? `<div class="card">
                    <div class="card-header" style="flex-wrap:wrap;gap:10px;">
                      <div>
                        <h3 class="card-title">${icon('users', 17)} <span>All-Role User Directory</span></h3>
                        <p class="card-subtitle">Enable/disable user access, edit details, or issue temporary password resets.</p>
                      </div>
                      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                        <input class="input" id="sa-user-search" value="${escapeHtml(userSearch)}" placeholder="Search name, mobile, role..." style="max-width:220px;min-height:36px;" />
                        <button type="button" class="btn btn-sm btn-primary" id="sa-onboard-any-btn">${icon('userPlus', 14)} <span>+ Onboard User</span></button>
                      </div>
                    </div>
                    <div class="table-wrap">
                      <table class="table">
                        <thead>
                          <tr>
                            <th>User &amp; Role</th>
                            <th>Mobile</th>
                            <th>Last Login (IST)</th>
                            <th>Access</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody id="sa-user-dir-tbody">
                          ${renderDirectoryRows(userSearch)}
                        </tbody>
                      </table>
                    </div>
                  </div>`
                : `<div class="card">
                    <div class="card-header">
                      <div>
                        <h3 class="card-title">${icon('clock', 17)} <span>Recent Sign-Ins Activity (Everyone)</span></h3>
                        <p class="card-subtitle">Latest 20 recorded logins, password resets, and first-login password updates.</p>
                      </div>
                    </div>
                    <div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>Timestamp (IST)</th><th>User &amp; Role</th><th>Event</th><th>Device</th></tr></thead>
                        <tbody>
                          ${
                            loginEvents.length
                              ? loginEvents
                                  .slice(0, 20)
                                  .map(
                                    (a) => `<tr>
                                      <td style="white-space:nowrap;">${formatIstDateTime(a.created_at)}</td>
                                      <td><strong>${escapeHtml(a.full_name || '—')}</strong> <span class="badge badge-slate">${escapeHtml(ROLE_META[a.role]?.short || a.role)}</span><div style="font-size:11px;color:var(--slate-500);">${escapeHtml(a.mobile_no || '')}</div></td>
                                      <td><span class="badge ${a.action_type === 'PASSWORD_CHANGED_FIRST_LOGIN' ? 'badge-navy' : 'badge-green'}">${escapeHtml(a.action_type)}</span></td>
                                      <td style="font-size:11.5px;color:var(--slate-500);">${escapeHtml(a.metadata_json?.device || a.ip_or_device || '—')}</td>
                                    </tr>`
                                  )
                                  .join('')
                              : `<tr><td colspan="4" style="color:var(--slate-500);">No recorded sign-in events yet.</td></tr>`
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>`
            }`
          : ''
      }

      ${
        activeTab === 'controls'
          ? `${renderSubSegmentBar({
              activeKey: ctrlSub,
              dataAttr: 'data-sa-csub',
              items: [
                { key: 'head_caps', label: 'Agency Head Kill-Switches', badgeText: `${enabledCapCount}/${HEAD_CAPABILITY_META.length}`, badgeClass: enabledCapCount === 0 ? 'badge-amber' : 'badge-green' },
                { key: 'roles', label: 'Role Access & Delegation', badgeText: `${Object.keys(ROLE_META).length} Roles` },
              ],
            })}
            ${
              ctrlSub === 'head_caps'
                ? `<div class="card">
                    <div class="card-header" style="flex-wrap:wrap;gap:10px;">
                      <div>
                        <h3 class="card-title">${icon('shield', 17)} <span>Agency Head Operational vs. Infra Switchboard</span></h3>
                        <p class="card-subtitle">Core ops (EOD countersign, directives, reports, alerts, inspection pack) remain locked ON for Agency Head.</p>
                      </div>
                      <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-sm btn-danger" id="sa-restrict-head-btn">Restrict to Ops Only</button>
                        <button type="button" class="btn btn-sm btn-success" id="sa-restore-head-btn">Restore All Defaults</button>
                      </div>
                    </div>
                    <div class="calm-switch-list">
                      ${HEAD_CAPABILITY_META.map((item) => {
                        const isOn = caps[item.key] !== false;
                        return `
                          <div class="calm-switch-row">
                            <div class="calm-switch-meta">
                              <strong>${escapeHtml(item.label)}</strong>
                              <span>${escapeHtml(item.desc)}</span>
                            </div>
                            <button type="button" class="btn btn-sm ${isOn ? 'btn-primary' : 'btn-outline'}" data-cap-toggle="${escapeHtml(item.key)}" data-next-val="${!isOn}" style="min-width:86px;">
                              ${isOn ? 'ON ✓' : 'OFF'}
                            </button>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  </div>`
                : `<div class="card">
                    <div class="card-header">
                      <div>
                        <h3 class="card-title">${icon('users', 17)} <span>Delegation &amp; Role Access Gates</span></h3>
                        <p class="card-subtitle">Control onboarding delegation, App Ideas visibility, and individual role login access.</p>
                      </div>
                    </div>
                    <div class="grid-2" style="margin-bottom:14px;">
                      <div class="info-strip" style="margin-bottom:0;">
                        <div style="flex:1;min-width:180px;">
                          <strong>Delegate Functionary Onboarding</strong>
                          <div style="font-size:11px;color:var(--slate-500);">Allow Manager + Supervisor to onboard frontline staff</div>
                        </div>
                        <button type="button" class="btn btn-sm ${caps.delegate_staff_onboarding_to_mgr_sup ? 'btn-success' : 'btn-danger'}" id="sa-toggle-deleg-btn">
                          ${caps.delegate_staff_onboarding_to_mgr_sup ? 'ON (Mgr + Sup)' : 'OFF (Agency Head Only)'}
                        </button>
                      </div>
                      <div class="info-strip" style="margin-bottom:0;">
                        <div style="flex:1;min-width:180px;">
                          <strong>App Improvement Ideas Menu</strong>
                          <div style="font-size:11px;color:var(--slate-500);">Show append-only suggestions log in Settings</div>
                        </div>
                        <button type="button" class="btn btn-sm ${config?.appImprovementIdeasEnabled !== false ? 'btn-success' : 'btn-outline'}" id="sa-toggle-ideas-btn">
                          ${config?.appImprovementIdeasEnabled !== false ? 'ON ✓' : 'OFF'}
                        </button>
                      </div>
                    </div>
                    <div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>Role</th><th>Staff</th><th>State</th><th>Switch</th></tr></thead>
                        <tbody>
                          ${Object.entries(ROLE_META)
                            .map(([roleKey, meta]) => {
                              const count = staff.filter((s) => s.role === roleKey).length;
                              const isProtected = roleKey === 'SUPERADMIN';
                              const isDisabled = disabledRoles.has(roleKey);
                              return `
                                <tr>
                                  <td><strong>${escapeHtml(meta.label)}</strong></td>
                                  <td>${count}</td>
                                  <td>${isProtected ? '<span class="badge badge-navy">PROTECTED</span>' : isDisabled ? '<span class="badge badge-red">DISABLED</span>' : '<span class="badge badge-green">ENABLED</span>'}</td>
                                  <td>
                                    ${
                                      isProtected
                                        ? '<span style="font-size:12px;color:var(--slate-500);">Protected</span>'
                                        : `<button type="button" class="btn btn-sm ${isDisabled ? 'btn-success' : 'btn-outline'}" data-role-toggle="${escapeHtml(roleKey)}" data-next-enabled="${isDisabled}">
                                            ${isDisabled ? 'Enable Role' : 'Disable Role'}
                                          </button>`
                                    }
                                  </td>
                                </tr>
                              `;
                            })
                            .join('')}
                        </tbody>
                      </table>
                    </div>
                  </div>`
            }`
          : ''
      }

      ${
        activeTab === 'governance'
          ? (() => {
              const safeSelectedLogo = VALID_LOGO_IDS.includes(config?.selectedLogo) ? config.selectedLogo : 'concept-1';
              return `<div class="card">
              <div class="card-header" style="flex-wrap:wrap;gap:10px;">
                <div>
                  <h3 class="card-title">${icon('settings', 17)} <span>Agency Name &amp; Icon (Platform Admin Only)</span></h3>
                  <p class="card-subtitle">${
                    api.isDemoMode()
                      ? 'Demo Sandbox enforces strong password change (8+ chars) on first login.'
                      : 'Only Platform Admin can update Agency Name, Icon/Emblem, or Default Reset Password. Delivery Areas are configured by Agency Head &amp; Manager.'
                  }</p>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                  <button type="button" class="btn btn-sm btn-outline" id="sa-open-setup-wizard">${icon('settings', 14)} <span>Re-run First-Deploy Setup Wizard</span></button>
                  <button type="button" class="btn btn-sm btn-outline" id="sa-open-master-cfg">${icon('settings', 14)} <span>Anti-Fraud &amp; Policy Controls</span></button>
                  ${
                    canPrintOrDownload(user)
                      ? `<button type="button" class="btn btn-sm btn-outline" id="sa-export-audit-btn">${icon('download', 14)} <span>Export CSV</span></button>`
                      : `<span class="badge badge-slate">CSV Export: Supervisor / Manager</span>`
                  }
                </div>
              </div>
              <form id="sa-agency-identity-form" class="info-strip" style="margin-bottom:14px;flex-direction:column;align-items:stretch;gap:12px;">
                <div class="grid-3">
                  <div>
                    <label class="form-label" for="sa-agency-name">Agency Name (Platform Admin Only)</label>
                    <input class="input" id="sa-agency-name" name="agencyName" value="${escapeHtml(config?.agencyName || '')}" required maxlength="140" />
                  </div>
                  <div>
                    <label class="form-label" for="sa-sap-code">SAP Code</label>
                    <input class="input" id="sa-sap-code" name="sapCode" value="${escapeHtml(config?.sapCode || '')}" maxlength="40" />
                  </div>
                  <div>
                    <label class="form-label" for="sa-active-consumers">Active Consumer Holding</label>
                    <input class="input" id="sa-active-consumers" type="number" min="0" max="1000000" name="activeConsumers" value="${escapeHtml(config?.activeConsumers ?? 4000)}" />
                  </div>
                </div>
                <div>
                  <div class="form-label" style="margin-bottom:6px;">Agency Icon / Emblem (Platform Admin Only)</div>
                  <div class="grid-3">
                    ${[
                      ['concept-1', 'Emblem 1: Circular Crest', '/logos/emblem-1.svg'],
                      ['concept-2', 'Emblem 2: Shield Mark', '/logos/emblem-2.svg'],
                      ['concept-3', 'Emblem 3: Modern Flame', '/logos/emblem-3.svg'],
                    ]
                      .filter(([id]) => VALID_LOGO_IDS.includes(id))
                      .map(
                        ([id, lbl, imgSrc]) => `
                      <label class="logo-pick-card ${safeSelectedLogo === id ? 'selected' : ''}">
                        <img src="${escapeHtml(imgSrc || '/vitaran-logo.svg')}" alt="${escapeHtml(lbl)}" />
                        <div style="font-size:11.5px;font-weight:700;"><input type="radio" name="selectedLogo" value="${escapeHtml(id)}" ${safeSelectedLogo === id ? 'checked' : ''} /> ${escapeHtml(lbl)}</div>
                      </label>
                    `
                      )
                      .join('')}
                  </div>
                </div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="submit" class="btn btn-sm btn-primary">Save Agency Name &amp; Icon</button>
                </div>
              </form>
              <form id="sa-default-reset-pw-form" class="info-strip" style="margin-bottom:14px;align-items:flex-end;gap:10px;flex-wrap:wrap;">
                <div style="flex:1;min-width:220px;">
                  <label class="form-label" for="sa-def-reset-pw" style="margin-bottom:4px;">Agency Default Reset Password (Platform Admin Only)</label>
                  <input class="input" id="sa-def-reset-pw" name="defaultResetPassword" value="${escapeHtml(config?.defaultResetPassword || DEFAULT_RESET_PASSWORD)}" required minlength="8" autocomplete="off" />
                  <div class="calm-muted" style="margin-top:4px;">Used by Manager / Agency Head / Platform Admin on all Reset-to-Default actions (initial default: <code>${escapeHtml(DEFAULT_RESET_PASSWORD)}</code>). Strong 8+ chars (A-Z, a-z, 0-9).</div>
                </div>
                <button type="submit" class="btn btn-sm btn-primary">Save Default Reset Password</button>
              </form>
            </div>
            ${renderDisclosure({
              id: 'sa-audit-disclosure',
              summary: 'Immutable Security Audit Log',
              count: `${Math.min(50, auditLogs.length)} / ${auditLogs.length}`,
              badgeClass: 'badge-slate',
              open: false,
              bodyHtml: `<div class="calm-between" style="margin-bottom:10px;">
                <span class="calm-muted">Latest ${Math.min(50, auditLogs.length)} of ${auditLogs.length} immutable records</span>
                <input class="input" id="sa-audit-search" value="${escapeHtml(auditSearch)}" placeholder="Filter audit actor, action, device..." style="max-width:250px;" />
              </div>
              <div class="table-wrap">
                <table class="table">
                  <thead><tr><th>Timestamp</th><th>Actor &amp; Role</th><th>Action</th><th>Device</th></tr></thead>
                  <tbody id="sa-audit-tbody">
                    ${renderAuditRows(auditSearch)}
                  </tbody>
                </table>
              </div>`,
            })}`;
            })()
          : ''
      }
    `;

    const openProvisionModal = () => {
      openModal(
        'Provision Leadership / Staff Account',
        `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--slate-200);">
            <span style="font-size:12.5px;color:var(--slate-600);">Onboard Agency Head, Manager, Executive Director, or Board Chair below (Platform Admin Only for Agency Head &amp; Manager) — or open full staff form:</span>
            <button type="button" class="btn btn-sm btn-outline" id="sa-modal-onboard-op">${icon('userPlus', 14)} <span>Full Staff Onboarding</span></button>
          </div>
          <form id="sa-provision-exec-form">
            <div class="grid-2">
              <div class="form-row">
                <label class="form-label">Credential Role *</label>
                <select class="input" name="role" required>
                  <option value="AGENCY_HEAD">Agency Head (Operational Head)</option>
                  <option value="OPS_MANAGER">Manager (Daily Operations)</option>
                  <option value="EXECUTIVE_DIRECTOR">Executive Director (Overall View)</option>
                  <option value="BOARD_CHAIR">Board Chair (Overall View)</option>
                </select>
              </div>
              <div class="form-row">
                <label class="form-label">Full Name *</label>
                <input class="input" name="full_name" required placeholder="e.g. V. Rao" />
              </div>
              <div class="form-row">
                <label class="form-label">Official Designation</label>
                <input class="input" name="designation" placeholder="e.g. Executive Director · Central Distribution Hub" />
              </div>
              <div class="form-row">
                <label class="form-label">10-Digit Mobile (Login ID) *</label>
                <input class="input" name="mobile_no" required pattern="[6-9][0-9]{9}" maxlength="10" placeholder="9845XXXXXX" />
              </div>
            </div>
            <div class="form-row">
              <label class="form-label">Email (Optional)</label>
              <input class="input" type="email" name="email" placeholder="admin@agency.example" />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Provision Credential</button>
          </form>
        `,
        (mBody, close) => {
          mBody.querySelector('#sa-modal-onboard-op')?.addEventListener('click', () => {
            close();
            openStaffOnboardingModal(user, vehicles, null, () => loadAll());
          });
          mBody.querySelector('#sa-provision-exec-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
              const created = await api.provisionExecutiveCredential(Object.fromEntries(fd.entries()));
              const tempPw = created?._oneTimeTempPassword || created?.tempPassword;
              close();
              if (tempPw) {
                showOneTimeTempPasswordModal({
                  title: 'Account Onboarded — Share Login Guide',
                  fullName: created?.full_name || String(fd.get('full_name') || ''),
                  mobileNo: created?.mobile_no || String(fd.get('mobile_no') || ''),
                  tempPassword: tempPw,
                  role: created?.role || String(fd.get('role') || ''),
                  agencyName: config?.agencyName || '',
                  onDone: () => loadAll(),
                });
              } else {
                showToast('Executive / Agency Head credential provisioned with forced first-login password change.');
                await loadAll();
              }
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    };

    const bindDirectoryActions = () => {
      root.querySelectorAll('[data-sa-toggle-user]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = btn.getAttribute('data-sa-toggle-user');
          const nextVal = btn.getAttribute('data-next-active') === 'true';
          try {
            await api.toggleUserActive(uid, nextVal);
            showToast(nextVal ? 'User account enabled.' : 'User account disabled.');
            await loadAll();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-sa-edit-user]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = staff.find((s) => s.user_id === btn.getAttribute('data-sa-edit-user'));
          if (target) openStaffOnboardingModal(user, vehicles, target, () => loadAll());
        });
      });

      root.querySelectorAll('[data-sa-reset-pw]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = staff.find((s) => s.user_id === btn.getAttribute('data-sa-reset-pw'));
          if (target) openResetPinModal(target, () => loadAll());
        });
      });
    };

    root.querySelectorAll('[data-sa-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-sa-jump');
        sessionStorage.setItem('vitaran_sa_tab', activeTab);
        const csub = btn.getAttribute('data-sa-csub-jump');
        if (csub) {
          ctrlSub = csub;
          sessionStorage.setItem('vitaran_sa_csub', ctrlSub);
        }
        const usub = btn.getAttribute('data-sa-usub-jump');
        if (usub) {
          userSub = usub;
          sessionStorage.setItem('vitaran_sa_usub', userSub);
        }
        loadAll();
      });
    });

    root.querySelector('#sa-open-provision-modal')?.addEventListener('click', openProvisionModal);

    bindFocusHub(root, {
      onBack: () => {
        viewMode = 'hub';
        sessionStorage.removeItem('vitaran_sa_tab');
        loadAll();
      },
    });
    root.querySelectorAll('[data-sa-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-sa-tab');
        sessionStorage.setItem('vitaran_sa_tab', activeTab);
        loadAll();
      });
    });

    root.querySelectorAll('[data-sa-usub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        userSub = btn.getAttribute('data-sa-usub');
        sessionStorage.setItem('vitaran_sa_usub', userSub);
        loadAll();
      });
    });

    root.querySelectorAll('[data-sa-csub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctrlSub = btn.getAttribute('data-sa-csub');
        sessionStorage.setItem('vitaran_sa_csub', ctrlSub);
        loadAll();
      });
    });

    root.querySelector('#sa-user-search')?.addEventListener('input', (e) => {
      userSearch = e.target.value;
      const tbody = root.querySelector('#sa-user-dir-tbody');
      if (tbody) {
        tbody.innerHTML = renderDirectoryRows(userSearch);
        bindDirectoryActions();
      }
    });

    root.querySelector('#sa-audit-search')?.addEventListener('input', (e) => {
      auditSearch = e.target.value;
      const tbody = root.querySelector('#sa-audit-tbody');
      if (tbody) tbody.innerHTML = renderAuditRows(auditSearch);
    });

    root.querySelector('#sa-onboard-any-btn')?.addEventListener('click', () => {
      openStaffOnboardingModal(user, vehicles, null, () => loadAll());
    });

    bindDirectoryActions();

    root.querySelector('#sa-restrict-head-btn')?.addEventListener('click', async () => {
      try {
        await api.updateOicCapabilities({ restrictToOpNecessity: true });
        showToast('Agency Head restricted strictly to Operational Necessity aspects.', 'info');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelector('#sa-restore-head-btn')?.addEventListener('click', async () => {
      try {
        await api.updateOicCapabilities({ restoreDefaults: true });
        showToast('Default Agency Head infra & operational privileges restored.');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelectorAll('[data-cap-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.getAttribute('data-cap-toggle');
        const nextVal = btn.getAttribute('data-next-val') === 'true';
        try {
          await api.updateOicCapabilities({ [key]: nextVal });
          showToast(`Updated Agency Head capability: ${key} -> ${nextVal ? 'ON' : 'OFF'}`);
          await loadAll();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    });

    root.querySelector('#sa-toggle-deleg-btn')?.addEventListener('click', async () => {
      try {
        const nextVal = !caps.delegate_staff_onboarding_to_mgr_sup;
        await api.updateOicCapabilities({ delegate_staff_onboarding_to_mgr_sup: nextVal });
        showToast(
          nextVal
            ? 'Functionary onboarding delegated to Manager + Supervisor.'
            : 'Functionary onboarding restricted to Agency Head / System Admin.'
        );
        await loadAll();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelector('#sa-toggle-ideas-btn')?.addEventListener('click', async () => {
      try {
        const curVal = config?.appImprovementIdeasEnabled !== false;
        const nextVal = !curVal;
        await api.toggleAppImprovementIdeas(nextVal);
        showToast(
          nextVal
            ? 'App Improvement Ideas enabled in Settings for all users.'
            : 'App Improvement Ideas switched OFF (hidden from Settings).'
        );
        await loadAll();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelectorAll('[data-role-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const rKey = btn.getAttribute('data-role-toggle');
        const nextEnabled = btn.getAttribute('data-next-enabled') === 'true';
        try {
          await api.toggleRoleAccess(rKey, nextEnabled);
          showToast(`Role ${ROLE_META[rKey]?.short || rKey} is now ${nextEnabled ? 'ENABLED' : 'DISABLED'}.`);
          await loadAll();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    });

    root.querySelector('#sa-open-setup-wizard')?.addEventListener('click', () => {
      onNavigate('/setup');
    });

    root.querySelector('#sa-open-master-cfg')?.addEventListener('click', () => {
      openAgencyConfigEditorModal(config, () => onNavigate('/superadmin'));
    });

    root.querySelector('#sa-agency-identity-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const rawLogo = String(fd.get('selectedLogo') || config?.selectedLogo || 'concept-1');
      const nextLogo = VALID_LOGO_IDS.includes(rawLogo) ? rawLogo : 'concept-1';
      try {
        await api.updateConfig({
          agencyName: String(fd.get('agencyName') || '').trim(),
          sapCode: String(fd.get('sapCode') || '').trim(),
          activeConsumers: Number(fd.get('activeConsumers') || config?.activeConsumers || 4000),
          selectedLogo: nextLogo,
        });
        showToast('Agency Name & Icon updated!');
        onNavigate('/superadmin');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    bindResetRequestsCard(root, () => loadAll());

    root.querySelector('#sa-default-reset-pw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = String(root.querySelector('#sa-def-reset-pw')?.value || '').trim();
      try {
        await api.updateConfig({ defaultResetPassword: val });
        showToast('Agency Default Reset Password updated!');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelector('#sa-export-audit-btn')?.addEventListener('click', () => {
      downloadCsv(
        `vitaran_superadmin_audit_${new Date().toISOString().slice(0, 10)}.csv`,
        auditLogs.map((a) => ({
          log_id: a.log_id,
          created_at: a.created_at,
          full_name: a.full_name,
          mobile_no: a.mobile_no,
          role: a.role,
          action_type: a.action_type,
          metadata: JSON.stringify(a.metadata_json || {}),
          device: a.ip_or_device,
        }))
      );
      showToast('Full immutable audit log CSV downloaded.');
    });
  };

  await loadAll();
}
