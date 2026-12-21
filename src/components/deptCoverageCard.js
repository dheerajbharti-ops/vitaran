// ============================================================================
// 6-DEPARTMENT ZERO-VACANCY COVERAGE CARD & FORCED SECONDARY ASSIGNMENT
// Departments: Manager, Supervisor, Accounts, Billing, Godown, Driver/Delivery/Mechanic
// ============================================================================
import { api } from '../lib/api.js';
import {
  AGENCY_DEPARTMENTS,
  ROLE_META,
  getActiveViewRole,
  userHasRole,
} from '../data/areas.js';
import { escapeHtml } from '../lib/crypto.js';
import { showToast } from './layout.js';
import { icon } from './icons.js';
import { openStaffOnboardingModal } from './staffOnboarding.js';

const SUP_ONBOARDABLE_DEPTS = new Set(['ACCOUNTS', 'BILLING', 'GODOWN', 'DELIVERY']);
const MANAGER_ONBOARDABLE_DEPTS = new Set(['SUPERVISOR', 'ACCOUNTS', 'BILLING', 'GODOWN', 'DELIVERY']);

export function canUserOnboardDept(user, deptKey) {
  const vr = getActiveViewRole(user);
  if (vr === 'SUPERADMIN') return true;
  if (vr === 'AGENCY_HEAD') return deptKey !== 'MANAGER';
  if (vr === 'OPS_MANAGER') return MANAGER_ONBOARDABLE_DEPTS.has(deptKey);
  if (vr === 'SHIFT_SUPERVISOR') return SUP_ONBOARDABLE_DEPTS.has(deptKey);
  return false;
}

export function canUserForceSecondaryDept(user, deptKey) {
  const vr = getActiveViewRole(user);
  if (['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER'].includes(vr)) return true;
  if (vr === 'SHIFT_SUPERVISOR') return ['SUPERVISOR', 'ACCOUNTS', 'BILLING', 'GODOWN', 'DELIVERY'].includes(deptKey);
  return false;
}

export function renderDepartmentCoverageCardHtml({
  deptEval,
  staff = [],
  attendanceSummary = [],
  staffState = null,
  user = null,
  secondaryAssignments = {},
  mode = 'desk', // 'desk' | 'report'
  id = 'dept-coverage-card',
} = {}) {
  const depts = deptEval?.departments || [];
  const vacantCount = (deptEval?.vacantDepartments || []).length;
  const activeOps = (staff || []).filter(
    (s) => s && s.is_active !== false && s.active !== false && !['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD'].includes(s.role)
  );

  // Determine absent user IDs so only ON-DUTY active staff can be forced into Secondary Cover
  const absentSet = new Set();
  if (Array.isArray(staffState)) {
    staffState.forEach((r) => {
      if (r?.userId && String(r.status || '').toUpperCase().includes('ABSENT')) absentSet.add(r.userId);
    });
  } else {
    (attendanceSummary || []).forEach((r) => {
      if (r?.user_id && String(r.statusOnDate || '').toUpperCase() === 'ABSENT') absentSet.add(r.user_id);
    });
  }
  const onDutyPool = activeOps.filter((s) => !absentSet.has(s.user_id));

  const rowsHtml = depts
    .map((d) => {
      const canOnboard = canUserOnboardDept(user, d.key);
      const canForce = canUserForceSecondaryDept(user, d.key);
      const showActionControls = (d.isVacant || d.hasSecondary) && (canForce || canOnboard);
      const curForcedUid = secondaryAssignments?.[d.key]?.userId || '';

      const coverPills = d.coveredBy.length
        ? d.coveredBy
            .map((c) => {
              const tag =
                c.mode === 'HANDOVER'
                  ? `Handed Over / Taken Over${c.refNo ? ` (${c.refNo})` : ''}`
                  : c.mode === 'SECONDARY'
                  ? 'Secondary Cover'
                  : 'Primary On-Duty';
              return `<span class="badge ${c.mode === 'SECONDARY' ? 'badge-amber' : 'badge-green'}">${escapeHtml(c.name)} · ${escapeHtml(tag)}</span>`;
            })
            .join(' ')
        : `<span class="badge badge-red">VACANT — ${d.primaryStaff.length === 0 ? 'No Primary Staff' : 'Primary Absent'}</span>`;

      const candidateOptions = onDutyPool
        .filter((cand) => !d.onDutyPrimary.some((p) => p.user_id === cand.user_id))
        .map(
          (cand) =>
            `<option value="${escapeHtml(cand.user_id)}" ${curForcedUid === cand.user_id ? 'selected' : ''}>${escapeHtml(cand.full_name)} (${escapeHtml(ROLE_META[cand.pay_role || cand.role]?.short || cand.role)})</option>`
        )
        .join('');

      return `
        <div class="v-panel" style="padding:10px 12px;border-left:4px solid ${d.isVacant ? '#DC2626' : escapeHtml(d.color)};background:${d.isVacant ? 'rgba(220, 38, 38, 0.06)' : 'var(--v-bg-surface)'};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:13px;">${escapeHtml(d.label)}</strong>
              <span style="font-size:11.5px;color:var(--v-ink-secondary);margin-left:6px;">(${d.onDutyPrimary.length}/${d.primaryStaff.length} Primary On-Duty)</span>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
              ${coverPills}
            </div>
          </div>
          ${
            showActionControls
              ? `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;padding-top:8px;border-top:1px dashed var(--v-border);">
                  ${
                    canForce
                      ? `<label style="font-size:11.5px;font-weight:700;color:${d.isVacant ? '#B91C1C' : 'var(--v-ink-secondary)'};">
                          ${d.isVacant ? 'Force Secondary Cover *:' : 'Acting Secondary Cover:'}
                        </label>
                        <select class="input" data-dept-sec-assign="${escapeHtml(d.key)}" data-dept-role-key="${escapeHtml(d.defaultOnboardRole)}" style="min-height:34px;padding:4px 8px;font-size:12px;max-width:240px;">
                          <option value="">— Select On-Duty Staff as Secondary —</option>
                          ${candidateOptions}
                        </select>
                        ${
                          mode === 'desk'
                            ? `<button type="button" class="btn btn-sm ${d.isVacant ? 'btn-danger' : 'btn-outline'}" data-dept-sec-save="${escapeHtml(d.key)}" data-dept-role-key="${escapeHtml(d.defaultOnboardRole)}">Assign Cover</button>`
                            : ''
                        }`
                      : ''
                  }
                  ${
                    canOnboard
                      ? `<button type="button" class="btn btn-sm btn-outline" data-dept-onboard="${escapeHtml(d.key)}" data-dept-role-key="${escapeHtml(d.defaultOnboardRole)}">${icon('plus', 13)} <span>Onboard ${escapeHtml(d.short)}</span></button>`
                      : d.key === 'MANAGER'
                      ? `<span class="badge badge-slate">New Manager: Platform Admin Onboards</span>`
                      : ''
                  }
                </div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  return `
    <div class="drawer-card" id="${escapeHtml(id)}" style="border-left:4px solid ${vacantCount > 0 ? '#DC2626' : '#15803D'};">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <div>
          <strong style="font-size:13px;">Zero-Vacancy 6-Department Coverage &amp; Handover Gate</strong>
          <div style="font-size:11.5px;color:var(--slate-600);">
            Every department (Manager, Supervisor, Accounts, Billing, Godown, Driver/Delivery/Mechanic) must show at least 1 handed-over / on-duty or forced secondary assignee before report dispatch.
          </div>
        </div>
        <span class="badge ${vacantCount > 0 ? 'badge-red' : 'badge-green'}">
          ${vacantCount > 0 ? `${vacantCount} Department(s) Vacant — Blocked` : `${deptEval?.coveredCount || AGENCY_DEPARTMENTS.length}/6 Covered ✓`}
        </span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:8px;">
        ${rowsHtml}
      </div>
    </div>
  `;
}

export function bindDepartmentCoverageCard(container, { user, vehicles = [], staff = [], onUpdated } = {}) {
  if (!container) return;

  container.querySelectorAll('[data-dept-sec-save]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deptKey = btn.getAttribute('data-dept-sec-save');
      const sel = container.querySelector(`[data-dept-sec-assign="${deptKey}"]`);
      const targetUserId = sel?.value || '';
      const roleKey = btn.getAttribute('data-dept-role-key') || sel?.getAttribute('data-dept-role-key') || '';
      if (!targetUserId || !roleKey) {
        showToast('Select an on-duty staff member to assign as Secondary Cover.', 'err');
        return;
      }
      try {
        btn.disabled = true;
        const target = (staff || []).find((s) => s.user_id === targetUserId);
        await api.assignDailyRoleOverride(
          targetUserId,
          roleKey,
          `Forced secondary department cover (${deptKey})`
        );
        showToast(`Assigned ${target?.full_name || 'staff'} as Secondary Cover for ${ROLE_META[roleKey]?.short || deptKey} ✓`);
        if (typeof onUpdated === 'function') await onUpdated();
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'err');
      }
    });
  });

  container.querySelectorAll('[data-dept-onboard]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const defaultRole = btn.getAttribute('data-dept-role-key') || 'DRIVER';
      openStaffOnboardingModal(user, vehicles || [], null, () => {
        if (typeof onUpdated === 'function') onUpdated();
      }, { defaultRole });
    });
  });
}
