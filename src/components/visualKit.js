// ============================================================================
// VITARAN VISUAL DESIGN KIT — ICON-FIRST, MINIMAL-TEXT SVG COMPONENTS (CSP-SAFE)
// Zero external CDNs, zero inline handlers, zero trucks (3W/2W only),
// grayed-out #D1D5DB absent/blank attendance segments, role & vehicle visuals.
// ============================================================================
import { escapeHtml, formatInr } from '../lib/crypto.js';

export const DEPT_ORDER = ['MANAGER', 'SUPERVISOR', 'ACCOUNTS', 'BILLING', 'GODOWN', 'DELIVERY'];

export const DEPT_META = {
  MANAGER: {
    key: 'MANAGER',
    label: 'Manager',
    short: 'Manager',
    roles: ['OPS_MANAGER'],
    color: '#15803D',
  },
  SUPERVISOR: {
    key: 'SUPERVISOR',
    label: 'Supervisor',
    short: 'Sup',
    roles: ['SHIFT_SUPERVISOR'],
    color: '#047857',
  },
  ACCOUNTS: {
    key: 'ACCOUNTS',
    label: 'Accounts',
    short: 'Accts',
    roles: ['ACCOUNTS'],
    color: '#0F766E',
  },
  BILLING: {
    key: 'BILLING',
    label: 'Billing',
    short: 'Billing',
    roles: ['BILLING_CLERK'],
    color: '#0B57D0',
  },
  GODOWN: {
    key: 'GODOWN',
    label: 'Godown',
    short: 'Godown',
    roles: ['GODOWN_KEEPER'],
    color: '#6D28D9',
  },
  DELIVERY: {
    key: 'DELIVERY',
    label: 'Driver / Delivery / Mechanic',
    short: 'Deliv/Mech',
    roles: ['DRIVER', 'CO_DRIVER', 'MECHANIC'],
    color: '#D97706',
  },
};

export function deptIconSvg(key, size = 18) {
  const k = String(key || 'MANAGER').toUpperCase();
  const inner =
    k === 'MANAGER' || k === 'MANAGEMENT'
      ? // Managerial figure (person with collar/tie + briefing board mark)
        '<circle cx="12" cy="6.5" r="3.2"/><path d="M5.5 20.5v-2a5.5 5.5 0 0 1 13 0v2"/><path d="M12 12v5"/><path d="M10.5 13.5L12 12l1.5 1.5"/>'
      : k === 'SUPERVISOR'
      ? // Supervisor clipboard / verification check badge
        '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3h6v3H9z"/><path d="m9 13 2 2 4-4"/>'
      : k === 'DELIVERY'
      ? // Classic sloped-canopy 3-Wheeler carrier auto-rickshaw (NO trucks)
        '<path d="M4 16V11h9l1.5-5h4.5c2 0 3.2 2.2 3.2 5v5H4Z"/><path d="M15 8h4.5l1.3 3H14.5"/><circle cx="7.5" cy="17.5" r="2.2"/><circle cx="19" cy="17.5" r="2.2"/><path d="M2 16h20"/>'
      : k === 'GODOWN'
      ? // Man with cap (Godown keeper)
        '<path d="M7 9.5a5 5 0 0 1 10 0"/><path d="M6 9.5h13"/><circle cx="12" cy="11.5" r="3.2"/><path d="M5.5 21v-1.5a5.5 5.5 0 0 1 13 0V21"/>'
      : k === 'BILLING'
      ? // Bills / Receipts icon
        '<path d="M5 3v18l2-1.2 2 1.2 2-1.2 2 1.2 2-1.2 2 1.2 2-1.2V3l-2 1.2-2-1.2-2 1.2-2-1.2-2 1.2L5 3Z"/><path d="M8.5 8h7"/><path d="M8.5 12h7"/><path d="M8.5 16h4.5"/>'
      : k === 'ACCOUNTS'
      ? // Rupee emblem icon
        '<circle cx="12" cy="12" r="9"/><path d="M8.5 8h7"/><path d="M8.5 11h7"/><path d="M10 8a2.5 2.5 0 0 1 0 5H8.5l5.5 4.5"/>'
      : // Mechanic (wrench / safety)
        '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.5-3.5a5.5 5.5 0 0 1-7.4 7.4l-6.6 6.6a2 2 0 1 1-2.8-2.8l6.6-6.6a5.5 5.5 0 0 1 7.4-7.4l-3.7 3.3Z"/>';

  return `<svg class="vk-dept-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

/**
 * Builds an SVG ring donut where segments sum against `total`.
 * Absent / Blank wedges ALWAYS render in gray (#D1D5DB).
 */
export function buildDonutSvg({
  segments = [],
  total = 0,
  size = 120,
  strokeWidth = 15,
  centerTop = '',
  centerSub = '',
  trackColor = '#D1D5DB',
} = {}) {
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const denom = Math.max(1, Number(total || 0));
  let offset = 0;

  const arcs = segments
    .filter((seg) => Number(seg?.value || 0) > 0)
    .map((seg) => {
      const pct = Math.max(0, Number(seg.value) / denom);
      const dash = pct * circ;
      const arc = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${escapeHtml(seg.color)}" stroke-width="${strokeWidth}" stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" stroke-linecap="butt"/>`;
      offset += dash;
      return arc;
    })
    .join('');

  return `
    <svg class="vk-donut-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${escapeHtml(centerTop)} ${escapeHtml(centerSub)}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${escapeHtml(trackColor)}" stroke-width="${strokeWidth}"/>
      ${arcs}
      ${
        centerTop !== ''
          ? `<text x="${cx}" y="${centerSub ? cy - 2 : cy + 5}" text-anchor="middle" class="vk-donut-val">${escapeHtml(String(centerTop))}</text>`
          : ''
      }
      ${
        centerSub
          ? `<text x="${cx}" y="${cy + 14}" text-anchor="middle" class="vk-donut-sub">${escapeHtml(String(centerSub))}</text>`
          : ''
      }
    </svg>
  `;
}

export function resolveDeptKeyForRole(role) {
  const clean = String(role || '').toUpperCase();
  for (const k of DEPT_ORDER) {
    if (DEPT_META[k].roles.includes(clean)) return k;
  }
  return 'MANAGER';
}

export function computeDeptAttendance(staff = [], attendanceState = {}, today = '') {
  const todayStr = String(today || '').slice(0, 10);
  const opsStaff = (staff || []).filter(
    (s) => s && s.is_active !== false && s.active !== false && !['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD'].includes(s.role)
  );

  const recByUser = new Map();
  (attendanceState?.records || []).forEach((r) => {
    const dt = String(r.attendance_date || '').slice(0, 10);
    if (!todayStr || dt === todayStr) {
      if (r.user_id) recByUser.set(r.user_id, r.status);
    }
  });
  (attendanceState?.monthlySummary || []).forEach((r) => {
    if (r?.user_id && r.statusOnDate && !recByUser.has(r.user_id)) {
      recByUser.set(r.user_id, r.statusOnDate);
    }
  });

  const buckets = new Map();
  DEPT_ORDER.forEach((k) => {
    buckets.set(k, {
      ...DEPT_META[k],
      total: 0,
      present: 0,
      late: 0,
      absent: 0,
      blank: 0,
      secondaryCount: 0,
      members: [],
    });
  });

  const absentNames = [];
  let present = 0;
  let late = 0;
  let absent = 0;
  let blank = 0;

  opsStaff.forEach((p) => {
    const st = recByUser.get(p.user_id) || '';
    const dKey = resolveDeptKeyForRole(p.pay_role || p.role);
    const bucket = buckets.get(dKey) || buckets.get('MANAGER');
    bucket.total += 1;

    let norm = 'BLANK';
    if (st === 'PRESENT') {
      norm = 'PRESENT';
      present += 1;
      bucket.present += 1;
    } else if (st === 'PRESENT_LATE' || st === 'LATE') {
      norm = 'LATE';
      late += 1;
      bucket.late += 1;
    } else if (st === 'ABSENT') {
      norm = 'ABSENT';
      absent += 1;
      bucket.absent += 1;
      absentNames.push(p.full_name || 'Staff');
    } else {
      norm = 'BLANK';
      blank += 1;
      bucket.blank += 1;
    }

    bucket.members.push({
      name: p.full_name || 'Staff',
      role: p.pay_role || p.role,
      status: norm,
    });
  });

  // Evaluate Secondary Coverage (daily role override or multi-role active) for any non-absent active staff
  opsStaff.forEach((p) => {
    const st = recByUser.get(p.user_id) || '';
    if (st === 'ABSENT') return;
    const primaryDept = resolveDeptKeyForRole(p.pay_role || p.role);
    const extraRoles = new Set([
      ...(p.daily_role_override_date === todayStr && p.daily_role_override_role ? [p.daily_role_override_role] : []),
      ...(Array.isArray(p.active_roles) ? p.active_roles : []),
    ]);
    extraRoles.forEach((er) => {
      const secDept = resolveDeptKeyForRole(er);
      if (secDept && secDept !== primaryDept) {
        const b = buckets.get(secDept);
        if (b && !b.members.some((m) => m.name === (p.full_name || 'Staff') && m.secondary)) {
          b.secondaryCount += 1;
          b.members.push({
            name: `${p.full_name || 'Staff'} (2nd Cover)`,
            role: er,
            status: 'PRESENT',
            secondary: true,
          });
        }
      }
    });
  });

  const depts = DEPT_ORDER.map((k) => {
    const d = buckets.get(k);
    const activePrimary = d.total - d.absent;
    const isVacant = activePrimary <= 0 && d.secondaryCount <= 0;
    return { ...d, isVacant };
  });

  return {
    total: opsStaff.length,
    present,
    late,
    absent,
    blank,
    absentOrBlank: absent + blank,
    absentNames,
    depts,
  };
}

/**
 * Agency Head & Manager Attendance Donut + Department Mini-Pie Charts
 * Blank / Absent wedges are always grayed out (#D1D5DB).
 */
export function renderAttendanceDonutBoardHtml({
  id = 'vk-att-board',
  staff = [],
  attendanceState = {},
  today = '',
  compact = false,
} = {}) {
  const att = computeDeptAttendance(staff, attendanceState, today);
  const attended = att.present + att.late;
  const pct = att.total > 0 ? Math.round((attended / att.total) * 100) : 0;

  const mainDonut = buildDonutSvg({
    size: compact ? 104 : 122,
    strokeWidth: compact ? 14 : 16,
    total: Math.max(1, att.total),
    centerTop: att.total ? `${attended}/${att.total}` : '0',
    centerSub: `${pct}% On`,
    segments: [
      { value: att.present, color: '#15803D' },
      { value: att.late, color: '#D97706' },
      { value: att.absentOrBlank, color: '#D1D5DB' },
    ],
  });

  const miniCards = att.depts
    .map((d) => {
      const dOn = d.present + d.late + (d.secondaryCount || 0);
      const dTot = Math.max(d.total, dOn);
      const dGray = Math.max(0, dTot - dOn);
      const mini = buildDonutSvg({
        size: 52,
        strokeWidth: 7,
        total: Math.max(1, dTot),
        centerTop: dTot ? `${dOn}/${d.total || dOn}` : '0',
        segments: [
          { value: d.present + (d.secondaryCount || 0), color: '#15803D' },
          { value: d.late, color: '#D97706' },
          { value: dGray, color: '#D1D5DB' },
        ],
      });
      const detailChips = d.members.length
        ? d.members
            .map((m) => {
              const cls =
                m.status === 'PRESENT'
                  ? 'vk-chip-ok'
                  : m.status === 'LATE'
                  ? 'vk-chip-warn'
                  : 'vk-chip-gray';
              return `<span class="vk-dept-member ${cls}">${escapeHtml(m.name)}</span>`;
            })
            .join('')
        : '<span class="vk-dept-member vk-chip-vacant">VACANT — Assign Secondary Cover or Onboard</span>';

      return `
        <button type="button" class="vk-mini-dept-btn ${d.isVacant ? 'is-vacant' : ''}" data-vk-dept="${escapeHtml(d.key)}" data-vk-members="${escapeHtml(detailChips)}" title="${escapeHtml(d.label)}: ${dOn}/${d.total} Present">
          <div class="vk-mini-dept-top">
            <span class="vk-mini-ico" style="color:${escapeHtml(d.color)};">${deptIconSvg(d.key, 17)}</span>
            <span class="vk-mini-lbl">${escapeHtml(d.short || d.label)}</span>
          </div>
          <div class="vk-mini-ring">${mini}</div>
          <span class="vk-mini-sub">${
            d.isVacant
              ? '<strong style="color:#B91C1C;">VACANT!</strong>'
              : d.secondaryCount > 0 && d.present + d.late === 0
              ? '2nd Cover ✓'
              : dGray > 0
              ? `${dGray} Blank/Abs`
              : 'Full'
          }</span>
        </button>
      `;
    })
    .join('');

  return `
    <div class="v-panel vk-donut-board ${compact ? 'is-compact' : ''}" id="${escapeHtml(id)}">
      <div class="vk-board-head">
        <strong class="vk-board-title">Attendance by Department</strong>
        <div class="vk-legend-pills">
          <span class="vk-leg"><i style="background:#15803D;"></i>${att.present} On</span>
          ${att.late ? `<span class="vk-leg"><i style="background:#D97706;"></i>${att.late} Late</span>` : ''}
          <span class="vk-leg"><i style="background:#D1D5DB;"></i>${att.absentOrBlank} Abs/Blank</span>
        </div>
      </div>
      <div class="vk-board-body">
        <div class="vk-main-donut-col">
          ${mainDonut}
          ${
            att.total > 0 && att.present + att.late === att.total
              ? `<div class="vk-ok-tag">All present ✓</div>`
              : att.absentNames.length
              ? `<div class="vk-absent-chip-row">${att.absentNames.slice(0, 3).map((n) => `<span class="badge badge-slate">${escapeHtml(n)}</span>`).join('')}</div>`
              : `<span class="badge badge-slate">${att.blank} Unmarked</span>`
          }
        </div>
        <div class="vk-mini-col">
          <div class="vk-mini-grid">${miniCards}</div>
          <div class="vk-dept-drawer" data-vk-dept-panel="shared" hidden></div>
        </div>
      </div>
    </div>
  `;
}

export function bindAttendanceDonutBoard(container) {
  if (!container) return;
  container.querySelectorAll('[data-vk-dept]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-vk-dept');
      const board = btn.closest('.vk-donut-board');
      const sharedDrawer = board?.querySelector('[data-vk-dept-panel="shared"]');
      if (!board || !sharedDrawer) return;
      const wasActive = btn.classList.contains('is-selected');
      board.querySelectorAll('[data-vk-dept]').forEach((b) => b.classList.remove('is-selected'));
      if (wasActive) {
        sharedDrawer.hidden = true;
        sharedDrawer.innerHTML = '';
        return;
      }
      btn.classList.add('is-selected');
      sharedDrawer.innerHTML = btn.getAttribute('data-vk-members') || '';
      sharedDrawer.hidden = false;
    });
  });
}

/**
 * Tier 3 Executive Radial Attendance Hub (Executive Director & Board Chair)
 * Central large circle + 5 orbital dept icons (icon + count; hover/tap shows label)
 * + Yesterday's Sales clickable tile + Click-to-reveal Agency Head & Manager contacts.
 */
export function renderExecRadialAttendanceHtml({
  id = 'vk-exec-att',
  staff = [],
  attendanceState = {},
  today = '',
  yestSalesInr = 0,
  yestSold14 = 0,
  contacts = [],
  historyOpen = false,
} = {}) {
  const att = computeDeptAttendance(staff, attendanceState, today);
  const attended = att.present + att.late;
  const pct = att.total > 0 ? Math.round((attended / att.total) * 100) : 0;

  const centralDonut = buildDonutSvg({
    size: 184,
    strokeWidth: 20,
    total: Math.max(1, att.total),
    centerTop: `${attended}/${att.total}`,
    centerSub: `${pct}% Present`,
    segments: [
      { value: att.present, color: '#15803D' },
      { value: att.late, color: '#D97706' },
      { value: att.absentOrBlank, color: '#D1D5DB' },
    ],
  });

  const orbitOrder = ['MANAGER', 'SUPERVISOR', 'ACCOUNTS', 'BILLING', 'GODOWN', 'DELIVERY'];
  const orbitItems = orbitOrder
    .map((key, idx) => {
      const d = att.depts.find((x) => x.key === key) || { ...DEPT_META[key], present: 0, late: 0, secondaryCount: 0, total: 0, isVacant: true };
      const dOn = d.present + d.late + (d.secondaryCount || 0);
      return `
        <button type="button" class="vk-orbit-node vk-orbit-pos-${idx} ${d.isVacant ? 'is-vacant' : ''}" data-exec-orbit-tip="${escapeHtml(d.label)}" title="${escapeHtml(d.label)}: ${dOn}/${d.total} Present${d.isVacant ? ' (VACANT)' : ''}" aria-label="${escapeHtml(d.label)} ${dOn} of ${d.total}">
          <span class="vk-orbit-ico" style="color:${escapeHtml(d.color)};">${deptIconSvg(d.key, 20)}</span>
          <strong class="vk-orbit-cnt mono">${d.isVacant ? '0!' : `${dOn}/${d.total}`}</strong>
          <span class="vk-orbit-tip">${escapeHtml(d.short || d.label)}</span>
        </button>
      `;
    })
    .join('');

  const contactChips = (contacts || [])
    .map(
      (c, idx) => `
      <div class="vk-contact-wrap">
        <button type="button" class="btn btn-sm btn-outline vk-contact-toggle" data-exec-contact-idx="${idx}">
          ${deptIconSvg('MANAGEMENT', 14)}
          <span>${escapeHtml(c.roleLabel)}</span>
        </button>
        <div class="vk-contact-reveal" data-exec-contact-panel="${idx}" hidden>
          <strong>${escapeHtml(c.name)}</strong>
          ${c.mobile ? `<a class="vk-tel-link mono" href="tel:${escapeHtml(c.mobile)}">${escapeHtml(c.mobile)}</a>` : '<span class="calm-muted">No phone listed</span>'}
        </div>
      </div>
    `
    )
    .join('');

  return `
    <div class="v-panel vk-exec-hub-card" id="${escapeHtml(id)}">
      <div class="vk-exec-hub-grid">
        <div class="vk-exec-orbit-stage">
          ${orbitItems}
          <button type="button" class="vk-exec-center-btn ${historyOpen ? 'is-open' : ''}" data-exec-toggle-history="1" title="Click to toggle Historical Attendance & Sales">
            ${centralDonut}
            <span class="vk-exec-tap-hint">${historyOpen ? 'Hide History ▲' : 'History ▼'}</span>
          </button>
        </div>

        <div class="vk-exec-side-stack">
          <button type="button" class="vk-yest-sales-tile ${historyOpen ? 'is-open' : ''}" data-exec-toggle-history="1">
            <span class="vk-tile-kicker">Yesterday's Sale</span>
            <strong class="vk-yest-amt mono">${escapeHtml(formatInr(yestSalesInr))}</strong>
            <span class="vk-tile-sub mono">${yestSold14} cyl · ₹0 Cash</span>
            <span class="vk-tile-action">${historyOpen ? 'Hide Chart ▲' : 'View Historical ▼'}</span>
          </button>

          ${
            contacts.length
              ? `<div class="vk-contacts-card">
                  <span class="vk-tile-kicker">Direct Contacts (Tap to Reveal)</span>
                  <div class="vk-contacts-list">${contactChips}</div>
                </div>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export function bindExecRadialAttendance(container, { onToggleHistory } = {}) {
  if (!container) return;
  container.querySelectorAll('[data-exec-toggle-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (typeof onToggleHistory === 'function') onToggleHistory();
    });
  });
  container.querySelectorAll('[data-exec-orbit-tip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const was = btn.classList.contains('is-pinned');
      container.querySelectorAll('[data-exec-orbit-tip]').forEach((b) => b.classList.remove('is-pinned'));
      if (!was) btn.classList.add('is-pinned');
    });
  });
  container.querySelectorAll('[data-exec-contact-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = btn.getAttribute('data-exec-contact-idx');
      const panel = container.querySelector(`[data-exec-contact-panel="${idx}"]`);
      if (!panel) return;
      const willShow = panel.hidden;
      panel.hidden = !willShow;
      btn.classList.toggle('btn-primary', willShow);
      btn.classList.toggle('btn-outline', !willShow);
    });
  });
}

/**
 * 3-Wheeler ('3W') Auto-Carrier and 2-Wheeler ('2W') SVGs ONLY (ZERO trucks).
 * When isOut === true: cylinder load shown + traveling speed lines.
 * When isOut === false: empty low cargo bed + stationary.
 */
export function vehicleVisualSvg(type = '3W', isOut = false) {
  const speedLines = isOut
    ? '<line x1="2" y1="21" x2="10" y2="21" stroke="#15803D" stroke-width="2" stroke-linecap="round"/><line x1="4" y1="27" x2="12" y2="27" stroke="#15803D" stroke-width="2" stroke-linecap="round"/>'
    : '';
  const cargoFill = isOut
    ? '<rect x="13.5" y="13" width="5.8" height="13" rx="2" fill="#EA580C" stroke="#9A3412" stroke-width="1.2"/><rect x="20.5" y="13" width="5.8" height="13" rx="2" fill="#EA580C" stroke="#9A3412" stroke-width="1.2"/><rect x="27.5" y="13" width="5.8" height="13" rx="2" fill="#EA580C" stroke="#9A3412" stroke-width="1.2"/>'
    : '<line x1="13" y1="25" x2="34" y2="25" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="3 2"/>';

  if (String(type).toUpperCase() === '2W') {
    const rackLoad = isOut
      ? '<rect x="13" y="15" width="7" height="13" rx="2" fill="#EA580C" stroke="#9A3412" stroke-width="1.2"/><rect x="21" y="15" width="7" height="13" rx="2" fill="#EA580C" stroke="#9A3412" stroke-width="1.2"/>'
      : '<rect x="14" y="25" width="12" height="3.5" rx="1" fill="none" stroke="#94A3B8" stroke-width="1.4" stroke-dasharray="2 2"/>';
    return `
      <svg class="vk-veh-svg ${isOut ? 'is-moving' : 'is-idle'}" width="64" height="42" viewBox="0 0 64 42" fill="none" aria-hidden="true">
        ${speedLines}
        ${rackLoad}
        <path d="M12 29h24l5-10h6l3 10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M36 13h7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="17" cy="33" r="5" fill="#F8FAFC" stroke="currentColor" stroke-width="2.4"/>
        <circle cx="48" cy="33" r="5" fill="#F8FAFC" stroke="currentColor" stroke-width="2.4"/>
      </svg>
    `;
  }

  return `
    <svg class="vk-veh-svg ${isOut ? 'is-moving' : 'is-idle'}" width="72" height="42" viewBox="0 0 72 42" fill="none" aria-hidden="true">
      ${speedLines}
      <!-- Low rear carrier deck (clearly open 3-wheeler bed, never enclosed van/truck) -->
      <path d="M12 22v7h24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      ${cargoFill}
      <!-- Classic sloped Indian 3-wheeler auto front canopy & curved fender over single front wheel -->
      <path d="M36 29V14l2.5-6h9.5c4.2 0 7.5 3.8 8.5 9.5L59 25l-4 4H36Z" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
      <path d="M40 11h8c2.4 0 4.4 2.4 5 6H40v-6Z" fill="#BAE6FD" stroke="currentColor" stroke-width="1.3"/>
      <path d="M46 21h4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <path d="M49 27c2.8-2.8 7.5-2.8 10 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="21" cy="33" r="4.6" fill="#F8FAFC" stroke="currentColor" stroke-width="2.4"/>
      <circle cx="54" cy="33" r="4.6" fill="#F8FAFC" stroke="currentColor" stroke-width="2.4"/>
    </svg>
  `;
}

function classifyVehicleList(vehicles = [], tripsToday = []) {
  const tripByVeh = new Map();
  (tripsToday || []).forEach((tr) => {
    if (tr?.vehicle_reg_no) tripByVeh.set(tr.vehicle_reg_no, tr);
  });

  const regs = Array.from(
    new Set([
      ...(vehicles || []).map((v) => v.vehicle_reg_no).filter(Boolean),
      ...(tripsToday || []).map((tr) => tr.vehicle_reg_no).filter(Boolean),
    ])
  );

  return regs.map((reg) => {
    const vObj = (vehicles || []).find((v) => v.vehicle_reg_no === reg) || {};
    const tr = tripByVeh.get(reg) || null;
    const is2W = /2w|two|scooter|bike|moped/i.test(vObj.vehicle_type || '');
    const isOut = Boolean(
      tr &&
        (tr.driver_started_at || tr.godown_out_at || ['INVOICE_ISSUED', 'GATE_OUT'].includes(tr.status)) &&
        !tr.driver_submitted_at &&
        !String(tr.status || '').startsWith('CLOSED') &&
        tr.status !== 'CORROBORATED'
    );
    const cylLoad = tr
      ? Number(tr.filled_out_14kg ?? tr.invoice_issued_14kg ?? 0) +
        Number(tr.filled_out_19kg ?? tr.invoice_issued_19kg ?? 0) +
        Number(tr.filled_out_5kg ?? tr.invoice_issued_5kg ?? 0)
      : 0;
    const zone = Array.isArray(tr?.area_codes) && tr.area_codes.length
      ? `Pockets ${tr.area_codes.slice(0, 3).join(', ')}`
      : vObj.default_route_zone || 'At Godown';
    const timeRaw = tr?.driver_started_at || tr?.godown_out_at || '';
    let timeOut = '—';
    if (timeRaw) {
      try {
        timeOut = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }).format(new Date(timeRaw));
      } catch {
        timeOut = 'Out';
      }
    }
    return {
      reg,
      shortReg: reg.slice(-4),
      type: is2W ? '2W' : '3W',
      isOut,
      driver: tr?.driver_name || 'Standby',
      zone,
      cylLoad,
      timeOut,
    };
  });
}

/**
 * Individual Vehicle Fleet Status Visual:
 * - mode === 'executive': icon + Out/Idle ONLY (zero details)
 * - mode === 'head': icon + shortReg + Out/Idle, details hidden ab initio, click reveals full row
 */
export function renderVehicleFleetVisualHtml({
  id = 'vk-fleet-vis',
  vehicles = [],
  tripsToday = [],
  mode = 'head',
  stock14 = null,
  stock5 = 0,
  lowThresh = 150,
} = {}) {
  const list = classifyVehicleList(vehicles, tripsToday);
  const outCount = list.filter((v) => v.isOut).length;
  const isExec = mode === 'executive';
  const low14 = stock14 !== null && Number(stock14) < Number(lowThresh || 150);

  const cardsHtml = list.length
    ? list
        .map((v) =>
          isExec
            ? `<div class="vk-veh-card ${v.isOut ? 'is-out' : 'is-idle'}" title="${v.isOut ? 'Out for delivery' : 'Idle / Standby'}">
                ${vehicleVisualSvg(v.type, v.isOut)}
                <span class="vk-veh-pill ${v.isOut ? 'vk-pill-out' : 'vk-pill-idle'}">${v.isOut ? 'Out' : 'Idle'}</span>
              </div>`
            : `<button type="button" class="vk-veh-card vk-veh-btn ${v.isOut ? 'is-out' : 'is-idle'}" data-vk-head-veh="${escapeHtml(v.reg)}" data-vk-driver="${escapeHtml(v.driver)}" data-vk-zone="${escapeHtml(v.zone)}" data-vk-cyl="${v.cylLoad}" data-vk-time="${escapeHtml(v.timeOut)}" data-vk-out="${v.isOut ? '1' : '0'}">
                ${vehicleVisualSvg(v.type, v.isOut)}
                <span class="vk-veh-pill ${v.isOut ? 'vk-pill-out' : 'vk-pill-idle'}">${escapeHtml(v.shortReg)} · ${v.isOut ? 'Out' : 'Idle'}</span>
              </button>`
        )
        .join('')
    : '<span class="calm-muted">No vehicles registered.</span>';

  return `
    <div class="v-panel vk-fleet-panel" id="${escapeHtml(id)}">
      <div class="vk-board-head">
        <strong class="vk-board-title">${isExec ? 'Vehicles Today' : 'Live Fleet'}</strong>
        <span class="badge ${outCount > 0 ? 'badge-green' : 'badge-slate'}">${outCount} Out / ${Math.max(0, list.length - outCount)} Idle</span>
      </div>
      <div class="vk-veh-grid">${cardsHtml}</div>
      ${!isExec ? '<div class="vk-veh-detail" data-vk-head-detail="1" hidden></div>' : ''}
      ${
        stock14 !== null
          ? `<div class="vk-stock-bar">
              <span class="vk-stock-cyl-ico">${cylMiniIcon('#EA580C')}</span>
              <span>14.2 kg: <strong class="mono">${stock14} cyl</strong></span>
              <span class="badge ${low14 ? 'badge-red' : 'badge-green'}">${low14 ? 'LOW' : 'OK'}</span>
              <span class="calm-muted">5 kg: <strong class="mono">${Number(stock5 || 0)}</strong></span>
            </div>`
          : ''
      }
    </div>
  `;
}

export function bindVehicleFleetVisual(container) {
  if (!container) return;
  container.querySelectorAll('[data-vk-head-veh]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = btn.closest('.vk-fleet-panel');
      const detail = panel?.querySelector('[data-vk-head-detail]');
      if (!panel || !detail) return;
      const wasActive = btn.classList.contains('is-selected');
      panel.querySelectorAll('[data-vk-head-veh]').forEach((b) => b.classList.remove('is-selected'));
      if (wasActive) {
        detail.hidden = true;
        detail.innerHTML = '';
        return;
      }
      btn.classList.add('is-selected');
      const reg = btn.getAttribute('data-vk-head-veh') || '';
      const driver = btn.getAttribute('data-vk-driver') || 'Standby';
      const zone = btn.getAttribute('data-vk-zone') || 'At Godown';
      const cyl = Number(btn.getAttribute('data-vk-cyl') || 0);
      const time = btn.getAttribute('data-vk-time') || '—';
      const isOut = btn.getAttribute('data-vk-out') === '1';

      detail.innerHTML = `
        <div class="vk-veh-detail-row">
          <div><strong class="mono">${escapeHtml(reg)}</strong> · <span>${escapeHtml(driver)}</span> <span class="calm-muted">(${escapeHtml(zone)})</span></div>
          <div class="vk-veh-detail-tags">
            <span class="badge badge-amber">Load: ${cyl} cyl</span>
            <span class="badge ${isOut ? 'badge-green' : 'badge-slate'}">${isOut ? `Time Out: ${escapeHtml(time)}` : 'Standby'}</span>
          </div>
        </div>
      `;
      detail.hidden = false;
    });
  });
}

function cylMiniIcon(fill = '#EA580C', stroke = '#9A3412') {
  return `<svg width="16" height="22" viewBox="0 0 18 24" fill="none" aria-hidden="true"><rect x="3" y="6" width="12" height="16" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/><path d="M6 3.5h6M9 3.5V6M3 13h12" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round"/></svg>`;
}

function cylVisualStackHtml(count) {
  const n = Math.max(0, Math.round(Number(count || 0)));
  const iconsToShow = Math.min(20, Math.max(n > 0 ? 1 : 0, Math.ceil(n / 2)));
  return iconsToShow
    ? Array.from({ length: iconsToShow }, () => cylMiniIcon('#F97316', '#9A3412')).join('')
    : '<span class="calm-muted">Empty tray (0 cyl)</span>';
}

/**
 * Driver Lightweight 3-Wheeler Loader Visual (Start Load OR Close Delivered/Returned)
 */
export function renderDriverLoaderVisualHtml({
  id = 'vk-drv-loader',
  vehicleReg = '',
  totalCyl = 0,
  mode = 'load',
} = {}) {
  const n = Math.max(0, Number(totalCyl || 0));
  return `
    <div class="vk-loader-card" id="${escapeHtml(id)}">
      <div class="vk-loader-head">
        <div class="vk-loader-veh">
          ${vehicleVisualSvg('3W', n > 0)}
          <div>
            <strong class="mono">${escapeHtml(vehicleReg || '3-Wheeler')}</strong>
            <div class="calm-muted">${mode === 'close' ? 'Delivered & Returned' : 'Cylinders Loaded'}</div>
          </div>
        </div>
        <span class="badge badge-amber vk-loader-badge mono" data-vk-loader-count="1">${n} cyl</span>
      </div>
      <div class="vk-cyl-tray" data-vk-loader-tray="1">${cylVisualStackHtml(n)}</div>
    </div>
  `;
}

export function updateDriverLoaderVisual(container, nextTotal) {
  if (!container) return;
  const n = Math.max(0, Math.round(Number(nextTotal || 0)));
  const badge = container.querySelector('[data-vk-loader-count]');
  const tray = container.querySelector('[data-vk-loader-tray]');
  if (badge) badge.textContent = `${n} cyl`;
  if (tray) tray.innerHTML = cylVisualStackHtml(n);
}

/**
 * Godown Visual Bay -> 3-Wheeler Flow (Cylinders Going Out / Coming In)
 */
export function renderGodownBayVisualHtml({
  id = 'vk-gdn-bay',
  mode = 'out',
  opening = 0,
  outgoing = 0,
  vehicleReg = '',
} = {}) {
  const op = Math.max(0, Number(opening || 0));
  const out = Math.max(0, Number(outgoing || 0));
  const rem = mode === 'in' ? op + out : Math.max(0, op - out);

  return `
    <div class="vk-bay-flow" id="${escapeHtml(id)}">
      <div class="vk-bay-box">
        <span class="vk-bay-lbl">${mode === 'in' ? 'Godown Before' : 'In Bay'}</span>
        <strong class="mono vk-bay-val" data-vk-bay-open="1">${op}</strong>
        <span class="calm-muted">cyl</span>
      </div>
      <div class="vk-bay-arrow ${mode === 'in' ? 'is-in' : 'is-out'}">
        <span class="vk-arrow-dir">${mode === 'in' ? '← IN' : 'OUT →'}</span>
        <div class="vk-bay-cyl-row" data-vk-bay-cyls="1">${cylVisualStackHtml(Math.min(10, Math.ceil(out / 4)))}</div>
        <strong class="mono" data-vk-bay-move="1">${mode === 'in' ? `+${out}` : `-${out}`} cyl</strong>
      </div>
      <div class="vk-bay-box">
        ${vehicleVisualSvg('3W', out > 0)}
        <span class="vk-bay-lbl">${escapeHtml(vehicleReg || '3-Wheeler')}</span>
      </div>
      <div class="vk-bay-box is-rem">
        <span class="vk-bay-lbl">Remaining</span>
        <strong class="mono vk-bay-val" data-vk-bay-rem="1">${rem}</strong>
        <span class="calm-muted">in Godown</span>
      </div>
    </div>
  `;
}

export function updateGodownBayVisual(container, { opening, outgoing, mode = 'out' } = {}) {
  if (!container) return;
  const op = Math.max(0, Number(opening || 0));
  const out = Math.max(0, Number(outgoing || 0));
  const rem = mode === 'in' ? op + out : Math.max(0, op - out);
  const elOpen = container.querySelector('[data-vk-bay-open]');
  const elMove = container.querySelector('[data-vk-bay-move]');
  const elRem = container.querySelector('[data-vk-bay-rem]');
  const elCyls = container.querySelector('[data-vk-bay-cyls]');
  if (elOpen) elOpen.textContent = String(op);
  if (elMove) elMove.textContent = `${mode === 'in' ? '+' : '-'}${out} cyl`;
  if (elRem) elRem.textContent = String(rem);
  if (elCyls) elCyls.innerHTML = cylVisualStackHtml(Math.min(10, Math.ceil(out / 4)));
}

/**
 * Billing Visual Cash-Memo Pad & Cashless Bar
 */
export function renderBillingPadVisualHtml({
  id = 'vk-bill-pad',
  mode = 'morning',
  qty14 = 0,
  qty5 = 0,
  rsp14 = 0,
  rsp5 = 0,
  upi = 0,
  pos = 0,
  prepaid = 0,
} = {}) {
  if (mode === 'evening') {
    const tot = Math.max(0, Number(upi || 0) + Number(pos || 0) + Number(prepaid || 0));
    const uPct = tot > 0 ? Math.round((Number(upi) / tot) * 100) : 0;
    const pPct = tot > 0 ? Math.round((Number(pos) / tot) * 100) : 0;
    const oPct = Math.max(0, 100 - uPct - pPct);
    return `
      <div class="vk-visual-strip" id="${escapeHtml(id)}">
        <div class="vk-strip-top">
          <span>${deptIconSvg('BILLING', 18)} <strong>Evening Cashless Split</strong></span>
          <span class="badge badge-green">₹0 Cash · ${escapeHtml(formatInr(tot))}</span>
        </div>
        <div class="vk-split-bar">
          <span style="width:${uPct}%;background:#0B57D0;" title="UPI"></span>
          <span style="width:${pPct}%;background:#15803D;" title="POS"></span>
          <span style="width:${oPct}%;background:#D97706;" title="Prepaid"></span>
        </div>
        <div class="vk-legend-pills">
          <span class="vk-leg"><i style="background:#0B57D0;"></i>UPI ${escapeHtml(formatInr(upi))}</span>
          <span class="vk-leg"><i style="background:#15803D;"></i>POS ${escapeHtml(formatInr(pos))}</span>
          <span class="vk-leg"><i style="background:#D97706;"></i>Online ${escapeHtml(formatInr(prepaid))}</span>
        </div>
      </div>
    `;
  }

  const totalVal = Number(qty14 || 0) * Number(rsp14 || 0) + Number(qty5 || 0) * Number(rsp5 || 0);
  return `
    <div class="vk-visual-strip" id="${escapeHtml(id)}">
      <div class="vk-strip-top">
        <span>${deptIconSvg('BILLING', 18)} <strong>Memo Pad Preview</strong></span>
        <span class="badge badge-navy mono" data-vk-bill-total="1">${escapeHtml(formatInr(totalVal))}</span>
      </div>
      <div class="vk-bill-visual-row">
        <span class="badge badge-amber mono" data-vk-bill-q14="1">14.2 kg × ${Number(qty14 || 0)}</span>
        <span class="badge badge-slate mono" data-vk-bill-q5="1">5 kg × ${Number(qty5 || 0)}</span>
        <div class="vk-bill-cyl-mini" data-vk-bill-cyls="1">${cylVisualStackHtml(Math.min(12, Math.ceil(Number(qty14 || 0) / 4)))}</div>
      </div>
    </div>
  `;
}

/**
 * Accounts Cashless + PAD Gauge Visual Strip
 */
export function renderAccountsVisualStripHtml({
  id = 'vk-acct-vis',
  upi = 0,
  pos = 0,
  prepaid = 0,
  padBalance = 0,
  padMin = 300000,
  padInitiated = false,
} = {}) {
  const tot = Number(upi || 0) + Number(pos || 0) + Number(prepaid || 0);
  const padPct = padInitiated ? Math.min(100, Math.round((Number(padBalance || 0) / Math.max(1, padMin * 2)) * 100)) : 0;
  const isLow = !padInitiated || Number(padBalance || 0) < padMin;

  return `
    <div class="vk-visual-strip" id="${escapeHtml(id)}">
      <div class="vk-acct-vis-grid">
        <div class="vk-acct-vis-box">
          <div class="vk-strip-top">
            <span>${deptIconSvg('ACCOUNTS', 18)} <strong>100% Cashless DSS</strong></span>
            <span class="badge badge-green">₹0 Cash</span>
          </div>
          <strong class="mono vk-acct-big">${escapeHtml(formatInr(tot))}</strong>
          <div class="calm-muted">UPI ${escapeHtml(formatInr(upi))} · POS ${escapeHtml(formatInr(pos))} · Online ${escapeHtml(formatInr(prepaid))}</div>
        </div>
        <div class="vk-acct-vis-box">
          <div class="vk-strip-top">
            <strong>IOCL PAD Tank</strong>
            <span class="badge ${isLow ? 'badge-red' : 'badge-green'}">${padInitiated ? formatInr(padBalance) : 'Not Set'}</span>
          </div>
          <div class="vk-pad-gauge">
            <div class="vk-pad-fill ${isLow ? 'is-low' : 'is-ok'}" style="width:${padPct}%;"></div>
            <span class="vk-pad-tick" title="₹3L Threshold">₹3L Min</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Supervisor Diagrammatic Workflow Cues (replaces long prose checklist)
 */
export function renderSupervisorVisualCueHtml({
  id = 'vk-sup-cues',
  steps = [],
} = {}) {
  return `
    <div class="vk-sup-cues" id="${escapeHtml(id)}" aria-label="Supervisor Daily Flow">
      ${steps
        .map(
          (st, idx) => `
        <div class="vk-cue-node ${st.done ? 'is-done' : st.warn ? 'is-warn' : ''}">
          <span class="vk-cue-num mono">${idx + 1}</span>
          <span class="vk-cue-ico">${deptIconSvg(st.iconKey || 'MANAGEMENT', 18)}</span>
          <span class="vk-cue-label">${escapeHtml(st.label)}</span>
          <span class="vk-cue-dot">${st.done ? '✓' : '•'}</span>
        </div>
        ${idx < steps.length - 1 ? '<span class="vk-cue-arrow" aria-hidden="true">→</span>' : ''}
      `
        )
        .join('')}
    </div>
  `;
}

/**
 * Side Open-Register Book Visual for Bookers (/logbook and /forms)
 */
export function renderSideBookPreviewHtml({
  id = 'vk-side-book',
  title = 'Register Book',
  subtitle = 'Live Entries',
  rows = [],
} = {}) {
  const safeRows = (rows || []).slice(0, 7);
  return `
    <aside class="vk-book-card" id="${escapeHtml(id)}" aria-label="Register Book Visual">
      <div class="vk-book-spine"></div>
      <div class="vk-book-page">
        <div class="vk-book-head">
          <strong>${escapeHtml(title)}</strong>
          <span class="badge badge-slate">${escapeHtml(subtitle)}</span>
        </div>
        <div class="vk-book-lines">
          ${
            safeRows.length
              ? safeRows
                  .map(
                    (r, i) => `
                <div class="vk-book-row">
                  <span class="mono vk-book-idx">${i + 1}.</span>
                  <span class="vk-book-txt">${escapeHtml(r.label || '')}</span>
                  ${r.val ? `<strong class="mono vk-book-val">${escapeHtml(r.val)}</strong>` : ''}
                </div>`
                  )
                  .join('')
              : `<div class="vk-book-row"><span class="calm-muted">Ready for entry…</span></div>`
          }
        </div>
      </div>
    </aside>
  `;
}
