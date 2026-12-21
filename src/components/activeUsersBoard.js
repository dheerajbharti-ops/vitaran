// ============================================================================
// ACTIVE STAFF BOARD + LIVE CAMERA PROFILE PHOTO + RECORDED ARCHIVE GATE
// Manager sees Manager & Operational Staff only; Agency Head sees All Operational Designations.
// ============================================================================
import { api } from '../lib/api.js';
import {
  ARCHIVE_REASONS,
  ROLE_META,
  computeEmployeeLeaveStatus,
  getActiveViewRole,
  getUserActiveRoles,
  getUserAssignedRoles,
  getUserPayRole,
  requiresSecurityPass,
  userHasRole,
} from '../data/areas.js';
import { daysUntil, escapeHtml, formatIstDate, formatIstDateTime, getIstToday } from '../lib/crypto.js';
import { openModal, showToast } from './layout.js';
import { icon } from './icons.js';
import { avatarBadgeHtml, canUploadProfilePhoto, openProfileCameraModal } from './profileCameraModal.js';
import { confirmDestructiveAction } from './confirmDestructive.js';

export function openManageRolesModal(currentUser, targetStaff, onRefresh) {
  const viewRole = getActiveViewRole(currentUser);
  const canEditRoles = ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole);
  if (!canEditRoles) {
    showToast('Only Manager or Agency Head can assign multi-role duties.', 'err');
    return;
  }
  const curAssigned = getUserAssignedRoles(targetStaff);
  const curActive = getUserActiveRoles(targetStaff);
  const curPay = getUserPayRole(targetStaff);
  const roleChoices = Object.entries(ROLE_META).filter(([k, m]) => {
    if (k === 'SUPERADMIN' || m.rank === 0) return false;
    if (['AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole)) return m.rank >= 2;
    return m.rank === 3;
  });

  openModal(
    `Multi-Role & Single-Pay Assignment — ${targetStaff.full_name}`,
    `
      <form id="manage-roles-form" style="display:flex;flex-direction:column;gap:12px;">
        <div class="alert-banner INFO" style="font-size:12px;">
          <div>
            <strong>Same-Day Dual Role &amp; Single-Pay Policy:</strong>
            Assign 1 or more operational roles, select which roles are <strong>Active Today</strong> on the same day, and choose strictly <strong>ONE designated Pay Role</strong> (staff draw pay of ONE role only per day).
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:8px;">
          ${roleChoices
            .map(([k, v]) => {
              const isA = curAssigned.includes(k);
              const isAct = curActive.includes(k);
              return `
                <div class="drawer-card" style="padding:8px 10px;">
                  <label style="display:flex;align-items:center;gap:6px;font-weight:700;font-size:12.5px;cursor:pointer;">
                    <input type="checkbox" data-mr-asgn="${k}" ${isA ? 'checked' : ''} />
                    <span>${escapeHtml(v.label)}</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--green-700);margin-top:4px;cursor:pointer;">
                    <input type="checkbox" data-mr-act="${k}" ${isAct ? 'checked' : ''} />
                    <span>Active Today</span>
                  </label>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="form-row" style="margin-bottom:0;">
          <label class="form-label" for="mr-pay-sel">Designated Pay Role (Pay of ONE Role Only) *</label>
          <select class="input" id="mr-pay-sel">
            ${roleChoices
              .map(([k, v]) => `<option value="${k}" ${k === curPay ? 'selected' : ''}>${escapeHtml(v.label)}</option>`)
              .join('')}
          </select>
        </div>
        <button type="submit" class="btn btn-primary btn-block">${icon('check', 15)} <span>Save Active Roles &amp; Single Pay Role</span></button>
      </form>
    `,
    (mBody, close) => {
      mBody.querySelector('#manage-roles-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const assigned = [...mBody.querySelectorAll('[data-mr-asgn]:checked')].map((el) => el.getAttribute('data-mr-asgn'));
        if (!assigned.length) {
          showToast('Select at least 1 assigned role.', 'err');
          return;
        }
        const active = [...mBody.querySelectorAll('[data-mr-act]:checked')]
          .map((el) => el.getAttribute('data-mr-act'))
          .filter((r) => assigned.includes(r));
        const payVal = mBody.querySelector('#mr-pay-sel')?.value || assigned[0];
        if (!assigned.includes(payVal)) {
          showToast('Designated Pay Role must be one of the assigned roles.', 'err');
          return;
        }
        try {
          await api.updateStaffActiveRoles(targetStaff.user_id, {
            assigned_roles: assigned,
            active_roles: active.length ? active : [assigned[0]],
            pay_role: payVal,
          });
          showToast(`Updated roles & Pay Role for ${targetStaff.full_name}.`);
          close();
          if (onRefresh) onRefresh();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  );
}

export function renderActiveUsersBoard(container, currentUser, staffList, onRefresh, onEditStaff, onResetPin) {
  const viewRole = getActiveViewRole(currentUser);
  const today = getIstToday();
  const visibleStaff = staffList.filter((s) => {
    const activeRoles = getUserActiveRoles(s);
    if (viewRole === 'SUPERADMIN') return true;
    if (viewRole === 'OPS_MANAGER') {
      return activeRoles.some((r) => (ROLE_META[r]?.rank ?? 3) >= 2);
    }
    return activeRoles.some((r) => r !== 'SUPERADMIN' && (ROLE_META[r]?.rank ?? 3) >= 1);
  });
  const activeStaff = visibleStaff.filter((s) => s.is_active);
  const archivedStaff = visibleStaff.filter((s) => !s.is_active);

  const isLoggedInToday = (s) => {
    if (!s.last_login_at) return false;
    const istDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(s.last_login_at));
    return istDate === today;
  };

  const visibleRoles = Object.keys(ROLE_META).filter((roleKey) => {
    if (viewRole !== 'SUPERADMIN' && (roleKey === 'SUPERADMIN' || ROLE_META[roleKey].rank === 0)) return false;
    if (viewRole === 'OPS_MANAGER' && ROLE_META[roleKey].rank < 2) return false;
    return activeStaff.some((s) => getUserActiveRoles(s).includes(roleKey));
  });

  const groupsHtml = visibleRoles
    .map((roleKey) => {
      const members = activeStaff.filter((s) => getUserActiveRoles(s).includes(roleKey));
      const onlineCount = members.filter((m) => isLoggedInToday(m)).length;
      const roleInfo = ROLE_META[roleKey];

      return `
        <div class="card" style="margin-bottom:10px;padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <div>
              <strong style="color:var(--slate-900);">${escapeHtml(roleInfo.label)}</strong>
            </div>
            <div style="display:flex;gap:6px;">
              <span class="badge badge-green">Active: ${members.length}</span>
              <span class="badge badge-amber">Online Today: ${onlineCount}/${members.length}</span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Assigned Vehicle / Bay</th>
                  <th>Today's Login (IST)</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${members
                  .map((m) => {
                    const online = isLoggedInToday(m);
                    const memberRank = ROLE_META[roleKey]?.rank ?? m.role_rank;
                    const rawAssignedList = getUserAssignedRoles(m);
                    const rawActiveList = getUserActiveRoles(m);
                    const isSelf = m.user_id === currentUser.user_id;
                    const canManage =
                      !m.is_app_owner &&
                      (viewRole === 'SUPERADMIN' ||
                        (viewRole === 'AGENCY_HEAD' && memberRank >= 1) ||
                        (viewRole === 'OPS_MANAGER' && memberRank >= 3) ||
                        (viewRole === 'SHIFT_SUPERVISOR' &&
                          !isSelf &&
                          memberRank === 3 &&
                          rawAssignedList.length > 0 &&
                          rawAssignedList.every((r) =>
                            ['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'].includes(r)
                          )));
                    const canArchive =
                      canManage && !isSelf && m.role_rank >= 2 && viewRole !== 'SHIFT_SUPERVISOR';
                    const canManageRoles =
                      !m.is_app_owner &&
                      ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole) &&
                      (viewRole === 'SUPERADMIN' ||
                        (viewRole === 'AGENCY_HEAD' && memberRank >= 2) ||
                        (viewRole === 'OPS_MANAGER' && memberRank === 3));
                    const canResetPw =
                      !m.is_app_owner &&
                      ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole) &&
                      (viewRole === 'SUPERADMIN' ||
                        (viewRole === 'AGENCY_HEAD' && memberRank >= 2) ||
                        (viewRole === 'OPS_MANAGER' && memberRank > 2));
                    const isLocked = Boolean(m.account_locked_at);
                    const lastResetMs = m.last_password_reset_at ? new Date(m.last_password_reset_at).getTime() : 0;
                    const resetWeekUsed = lastResetMs > 0 && Date.now() - lastResetMs < 7 * 86400000;
                    const assignedList = viewRole === 'SUPERADMIN' ? rawAssignedList : rawAssignedList.filter((r) => r !== 'SUPERADMIN');
                    const activeList = viewRole === 'SUPERADMIN' ? rawActiveList : rawActiveList.filter((r) => r !== 'SUPERADMIN');
                    const payRoleKey = getUserPayRole(m);
                    const photoTapAllowed = canManage && canUploadProfilePhoto(m.role);
                    const isDriverMember = activeList.includes('DRIVER') || m.role === 'DRIVER';
                    const isCompMember = activeList.some((r) => ['BILLING_CLERK', 'ACCOUNTS'].includes(r)) || ['BILLING_CLERK', 'ACCOUNTS'].includes(m.role);
                    const isBillingMember = activeList.includes('BILLING_CLERK') || m.role === 'BILLING_CLERK';
                    const leaveStat = requiresSecurityPass(payRoleKey) ? computeEmployeeLeaveStatus(m, 0, today) : null;
                    let secPassBadge = '';
                    if (requiresSecurityPass(m.role)) {
                      if (m.security_pass_no && m.security_pass_valid_till) {
                        const rem = daysUntil(m.security_pass_valid_till);
                        const cls = rem === null ? 'badge-amber' : rem < 0 ? 'badge-red' : rem <= 15 ? 'badge-amber' : 'badge-green';
                        const lbl =
                          rem === null
                            ? 'Invalid Pass Date'
                            : rem < 0
                            ? 'Pass Expired'
                            : rem <= 15
                            ? `Pass Exp ${rem}d`
                            : `Pass Valid till ${formatIstDate(m.security_pass_valid_till)}`;
                        secPassBadge = `<div style="font-size:11px;margin-top:3px;"><span class="badge ${cls}">${escapeHtml(lbl)}</span> <span style="color:var(--slate-600);">${escapeHtml(m.security_pass_no)}${m.security_pass_issued_by ? ` • ${escapeHtml(m.security_pass_issued_by)}` : ''}</span></div>`;
                      } else {
                        secPassBadge = `<div style="font-size:11px;margin-top:3px;"><span class="badge badge-slate">${m.security_pass_available ? 'Security Pass: Yes' : 'Security Pass: No'}</span></div>`;
                      }
                    }
                    const hrDetailsHtml = leaveStat
                      ? `<details style="margin-top:4px;font-size:11px;color:var(--slate-600);">
                          <summary style="cursor:pointer;font-weight:600;color:var(--navy-800);">
                            ${escapeHtml(leaveStat.category)} · ${leaveStat.probationComplete ? 'Leave: 20/yr' : escapeHtml(leaveStat.statusLabel)} ▾
                          </summary>
                          <div style="margin-top:4px;padding:6px 8px;background:var(--slate-100);border-radius:8px;display:flex;flex-direction:column;gap:3px;">
                            <div>Employed Since: <strong>${escapeHtml(leaveStat.employedSince || 'Not set')}</strong>${leaveStat.category === 'NPF' ? ` · NPF Since: <strong>${escapeHtml(leaveStat.npfSince || 'Not set')}</strong>` : ''}</div>
                            <div data-leave-uid="${escapeHtml(m.user_id)}">${
                              leaveStat.probationComplete
                                ? `NPF Leave: <strong>20/yr</strong> · Loading Parade State…`
                                : leaveStat.category === 'NPF'
                                ? `NPF Probation (1 yr): Eligible ${escapeHtml(leaveStat.probationEndsOn || 'after NPF date set')}`
                                : 'Casual Staff (Leave 20/yr applies after 1 yr NPF)'
                            }</div>
                            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:2px;">
                              <span class="badge ${m.id_proof_on_file ? 'badge-green' : 'badge-slate'}" style="font-size:10px;">ID Proof: ${m.id_proof_on_file ? 'Yes' : 'No'}</span>
                              <span class="badge ${m.police_verification_available ? 'badge-green' : 'badge-slate'}" style="font-size:10px;">Police Verif: ${m.police_verification_available ? 'Yes' : 'No'}</span>
                              <span class="badge ${m.security_pass_available ? 'badge-green' : 'badge-slate'}" style="font-size:10px;">Sec Pass: ${m.security_pass_available ? 'Yes' : 'No'}</span>
                            </div>
                          </div>
                        </details>`
                      : '';
                    return `
                      <tr>
                        <td>
                          <div style="display:flex;align-items:center;gap:10px;">
                            ${
                              photoTapAllowed
                                ? `<button type="button" data-cam-staff="${escapeHtml(m.user_id)}" title="Tap avatar to capture live photo" style="background:none;border:none;padding:0;cursor:pointer;display:inline-flex;flex-shrink:0;">${avatarBadgeHtml(m, 36)}</button>`
                                : avatarBadgeHtml(m, 36)
                            }
                            <div>
                              <strong>${escapeHtml(m.full_name)}</strong>
                              <div style="font-size:12px;color:var(--slate-600);">${escapeHtml(m.designation || ROLE_META[m.role]?.label || m.role)} • ${escapeHtml(m.mobile_no)}</div>
                              ${
                                assignedList.length > 1 || activeList.length > 1
                                  ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:3px;">
                                      <span class="badge badge-navy" style="font-size:10px;">Active: ${escapeHtml(activeList.map((r) => ROLE_META[r]?.short || r).join(' + '))}</span>
                                      <span class="badge badge-amber" style="font-size:10px;">Pay: ${escapeHtml(ROLE_META[payRoleKey]?.short || payRoleKey)} (1 Pay)</span>
                                    </div>`
                                  : ''
                              }
                              ${isDriverMember && m.dl_number ? `<div style="font-size:11px;color:var(--slate-600);">DL: ${escapeHtml(m.dl_number)}</div>` : ''}
                              ${secPassBadge}
                              ${hrDetailsHtml}
                            </div>
                          </div>
                        </td>
                        <td>
                          ${
                            isDriverMember
                              ? escapeHtml(m.assigned_vehicle_reg || m.assigned_bay || '—')
                              : isCompMember
                              ? `${m.computer_serial_no ? `PC S/N: <strong>${escapeHtml(m.computer_serial_no)}</strong>` : escapeHtml(m.assigned_bay || '—')}${isBillingMember && m.assigned_pos_id ? `<div style="font-size:11px;">POS: ${escapeHtml(m.assigned_pos_id)}</div>` : ''}`
                              : escapeHtml(m.assigned_bay || '—')
                          }
                        </td>
                        <td>${m.last_login_at ? formatIstDateTime(m.last_login_at) : '<span style="color:var(--slate-500);">Never</span>'}</td>
                        <td>
                          ${isLocked ? '<span class="badge badge-red">LOCKED (3 FAILED LOGINS)</span><br/>' : ''}
                          ${online ? '<span class="badge badge-green">ONLINE</span>' : '<span class="badge badge-slate">OFFLINE</span>'}
                          ${resetWeekUsed ? '<div style="margin-top:3px;"><span class="badge badge-amber" style="font-size:10px;">1/Wk Reset Used</span></div>' : ''}
                        </td>
                        <td>
                          <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            ${canManage ? `<button type="button" class="btn btn-sm btn-outline" data-edit-staff="${escapeHtml(m.user_id)}">Edit</button>` : ''}
                            ${canManageRoles ? `<button type="button" class="btn btn-sm btn-outline" data-manage-roles="${escapeHtml(m.user_id)}">Roles</button>` : ''}
                            ${canResetPw ? `<button type="button" class="btn btn-sm ${isLocked ? 'btn-danger' : 'btn-outline'}" data-reset-pin="${escapeHtml(m.user_id)}">${isLocked ? 'Unlock &amp; Reset PW' : 'Password'}</button>` : ''}
                            ${canArchive ? `<button type="button" class="btn btn-sm btn-outline" style="color:var(--red-700);border-color:rgba(220,38,38,0.4);" data-archive-staff="${escapeHtml(m.user_id)}">Archive</button>` : ''}
                          </div>
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    })
    .join('');

  const archivedHtml = `
    <div class="card" style="background:var(--slate-100);padding:14px;margin-top:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="color:var(--slate-700);">Archived Employees (${archivedStaff.length}) — Access Revoked</strong>
      </div>
      ${
        archivedStaff.length
          ? `<div class="table-wrap">
              <table class="table">
                <thead><tr><th>Employee & Mobile</th><th>Role</th><th>Archive Reason</th><th>Archived At & Notes</th></tr></thead>
                <tbody>
                  ${archivedStaff
                    .map(
                      (a) => `
                    <tr>
                      <td><strong>${escapeHtml(a.full_name)}</strong><br/><span style="font-size:11px;">${escapeHtml(a.mobile_no)}</span></td>
                      <td>${escapeHtml(ROLE_META[a.role]?.label || a.role)}</td>
                      <td><span class="badge badge-red">${escapeHtml(a.archive_reason || 'Relieved')}</span></td>
                      <td style="font-size:12px;">${formatIstDateTime(a.archived_at)}<br/>${escapeHtml(a.archive_notes || '')}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<p style="font-size:12.5px;color:var(--slate-600);margin:0;">No archived employees yet.</p>`
      }
    </div>
  `;

  container.innerHTML = (groupsHtml || '<p>No active staff visible in your scope.</p>') + archivedHtml;

  container.querySelectorAll('[data-cam-staff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = staffList.find((s) => s.user_id === btn.getAttribute('data-cam-staff'));
      if (target) openProfileCameraModal(target, target.user_id === currentUser.user_id, onRefresh);
    });
  });

  container.querySelectorAll('[data-archive-staff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-archive-staff');
      const target = staffList.find((s) => s.user_id === uid);
      if (!target) return;

      openModal(
        `Archive Inactive Employee — ${target.full_name}`,
        `
        <form id="archive-staff-form">
          <p style="font-size:13px;color:var(--slate-600);margin-top:0;">
            Archiving immediately revokes portal access and records the separation reason permanently in the audit trail.
          </p>
          <div class="form-row">
            <label class="form-label">Mandatory Separation / Archive Reason *</label>
            <select class="input" name="reason" required>
              <option value="">— Select Reason —</option>
              ${ARCHIVE_REASONS.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('')}
            </select>
          </div>
          <div class="form-row">
            <label class="form-label">Handover / Exit Notes (Optional)</label>
            <input class="input" name="notes" id="arch-notes-in" placeholder="e.g. Agency ID & uniform returned" />
            <div class="quick-chips">
              <button type="button" class="chip-btn" data-arch-note="Agency ID, uniform & POS handed over">ID & uniform handed over</button>
              <button type="button" class="chip-btn" data-arch-note="Completed tenure & final dues settled">Dues settled</button>
            </div>
          </div>
          <button type="submit" class="btn btn-danger btn-block">Review & Archive Employee</button>
        </form>
      `,
        (mBody, close) => {
          mBody.querySelectorAll('[data-arch-note]').forEach((c) => {
            c.addEventListener('click', () => {
              mBody.querySelector('#arch-notes-in').value = c.getAttribute('data-arch-note');
            });
          });
          mBody.querySelector('#archive-staff-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const reason = fd.get('reason');
            const notes = fd.get('notes');
            const confirmed = await confirmDestructiveAction({
              title: `Confirm Permanent Archiving: ${target.full_name}`,
              warningText: `${target.full_name} (${ROLE_META[target.role]?.label || target.role}) will immediately lose portal login access under Reason: "${reason}".`,
              confirmLabel: 'Confirm & Record Archive',
              actionCode: 'ARCHIVE_STAFF_CONFIRMED',
              targetSummary: { target_name: target.full_name, mobile: target.mobile_no, reason },
            });
            if (!confirmed) return;
            try {
              await api.archiveStaff(target.user_id, reason, notes);
              showToast(`${target.full_name} archived (${reason}). Access revoked & logged.`);
              close();
              onRefresh();
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    });
  });

  container.querySelectorAll('[data-edit-staff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-edit-staff');
      const staff = staffList.find((s) => s.user_id === uid);
      if (staff && onEditStaff) onEditStaff(staff);
    });
  });

  container.querySelectorAll('[data-reset-pin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-reset-pin');
      const staff = staffList.find((s) => s.user_id === uid);
      if (staff && onResetPin) onResetPin(staff);
    });
  });

  container.querySelectorAll('[data-manage-roles]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-manage-roles');
      const staff = staffList.find((s) => s.user_id === uid);
      if (staff) openManageRolesModal(currentUser, staff, onRefresh);
    });
  });

  if (container.querySelector('[data-leave-uid]')) {
    api
      .listYearLeaveUsageMap()
      .then((usageMap) => {
        const todayStr = getIstToday();
        container.querySelectorAll('[data-leave-uid]').forEach((el) => {
          const uid = el.getAttribute('data-leave-uid');
          const st = staffList.find((s) => s.user_id === uid);
          if (!st) return;
          const info = computeEmployeeLeaveStatus(st, usageMap?.[uid] || 0, todayStr);
          el.textContent = info.probationComplete
            ? `NPF Leave: ${info.annualEntitlement}/yr · Availed ${info.availed} · Balance ${info.balance}`
            : info.category === 'NPF'
            ? `NPF Probation (1 yr): Eligible ${info.probationEndsOn || 'after NPF date set'} (Absent YTD: ${info.availed})`
            : `Casual Staff (Leave 20/yr after 1 yr NPF · Absent YTD: ${info.availed})`;
        });
      })
      .catch(() => {});
  }
}
