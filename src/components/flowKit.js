// ============================================================================
// VITARAN GUIDED FLOW KIT — Shared Deep-Link, Focus Strip & Sub-Segment Helpers
// Pure CSP-safe HTML helpers (no inline handlers, all dynamic text escaped).
// ============================================================================
import { setActiveViewRole } from '../data/areas.js';
import { escapeHtml } from '../lib/crypto.js';
import { icon } from './icons.js';

export function deepLinkTo(onNavigate, opts = {}) {
  const { path, tabKey, tab, subKey, sub, anchorId, switchRole, user } = opts || {};
  if (switchRole && user) {
    setActiveViewRole(user, switchRole);
  }
  if (tabKey && tab) {
    sessionStorage.setItem(tabKey, String(tab));
  }
  if (subKey && sub) {
    sessionStorage.setItem(subKey, String(sub));
  }
  if (anchorId) {
    sessionStorage.setItem('vitaran_pending_anchor', String(anchorId));
  }
  if (path && typeof onNavigate === 'function') {
    onNavigate(path);
  }
}

export function consumePendingAnchor(root) {
  const anchorId = sessionStorage.getItem('vitaran_pending_anchor');
  if (!anchorId) return;
  sessionStorage.removeItem('vitaran_pending_anchor');

  const esc = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(anchorId)
    : anchorId.replace(/[^a-zA-Z0-9_-]/g, '');
  const target = (root && esc && root.querySelector(`#${esc}`)) || document.getElementById(anchorId);
  if (!target) return;

  let cur = target;
  while (cur) {
    if (cur.tagName === 'DETAILS') {
      cur.open = true;
    }
    cur = cur.parentElement;
  }

  try {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch {
    target.scrollIntoView();
  }
  target.classList.add('vitaran-focus-pulse');
  setTimeout(() => target.classList.remove('vitaran-focus-pulse'), 1800);
}

export function renderFocusStrip({
  title = 'What Needs You Now',
  items = [],
  emptyText = 'All caught up for today.',
  emptyActions = [],
} = {}) {
  const capped = (items || []).slice(0, 3);
  if (!capped.length) {
    const acts = (emptyActions || []).slice(0, 2);
    return `
      <div class="focus-strip focus-strip--clear no-print">
        <div class="focus-strip-clear-msg">
          <span class="focus-check-dot" aria-hidden="true">${icon('check', 13)}</span>
          <span>${escapeHtml(emptyText)}</span>
        </div>
        ${
          acts.length
            ? `<div class="focus-strip-clear-actions">
                ${acts
                  .map(
                    (a) =>
                      `<button type="button" class="btn btn-sm ${a.primary ? 'btn-primary' : 'btn-outline'}" data-focus-act="${escapeHtml(a.id)}">${escapeHtml(a.label)}</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>
    `;
  }

  return `
    <div class="focus-strip no-print">
      <div class="focus-strip-head">
        <span class="focus-strip-title">${escapeHtml(title)}</span>
        <span class="badge ${capped.some((i) => i.severity === 'critical') ? 'badge-red' : 'badge-amber'}">${capped.length} ${capped.length === 1 ? 'Priority' : 'Priorities'}</span>
      </div>
      <div class="focus-strip-list">
        ${capped
          .map((item) => {
            const sev = item.severity === 'critical' ? 'critical' : item.severity === 'warn' ? 'warn' : 'info';
            const btnCls = sev === 'critical' ? 'btn-danger' : sev === 'warn' ? 'btn-primary' : 'btn-outline';
            return `
              <div class="focus-strip-row">
                <div class="focus-strip-row-main">
                  <span class="focus-dot focus-dot--${sev}" aria-hidden="true"></span>
                  <div class="focus-strip-row-txt">
                    <strong>${escapeHtml(item.label)}</strong>
                    ${item.meta ? `<span class="focus-strip-meta">${escapeHtml(item.meta)}</span>` : ''}
                  </div>
                </div>
                <button type="button" class="btn btn-sm ${btnCls}" data-focus-act="${escapeHtml(item.id)}">${escapeHtml(String(item.cta || 'Open').replace(/\s*→\s*$/, ''))}</button>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

export function bindFocusStrip(root, handlersMap = {}) {
  if (!root) return;
  root.querySelectorAll('[data-focus-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-focus-act');
      const fn = handlersMap?.[id];
      if (typeof fn === 'function') fn();
    });
  });
}

export function renderSubSegmentBar({ items = [], activeKey = '', dataAttr = 'data-sub' } = {}) {
  if (!items.length) return '';
  const safeAttr = /^data-[a-z0-9-]+$/i.test(String(dataAttr || '')) ? String(dataAttr) : 'data-sub';
  return `
    <div class="pill-group sub-seg-bar no-print">
      ${items
        .map((it) => {
          const badgeHtml =
            it.badgeText !== undefined && it.badgeText !== null && it.badgeText !== ''
              ? `<span class="sub-seg-badge badge ${escapeHtml(it.badgeClass || 'badge-slate')}">${escapeHtml(String(it.badgeText))}</span>`
              : '';
          return `
            <button type="button" class="tap-pill ${it.key === activeKey ? 'selected' : ''}" ${safeAttr}="${escapeHtml(it.key)}">
              <span>${escapeHtml(it.label)}</span>
              ${badgeHtml}
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 5 DESIGN-SYSTEM CALM WORKSPACE PRIMITIVES (CSP-SAFE, ESCAPED, NO-PRINT SHELL)
// ----------------------------------------------------------------------------

export function renderPageHeader({
  id = '',
  bayTag = '',
  title = '',
  subtitle = '',
  meta = '',
  badges = [],
  primaryActionHtml = '',
  secondaryActionsHtml = '',
} = {}) {
  const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
  const badgesHtml = (badges || [])
    .filter((b) => b && b.text)
    .map((b) => `<span class="badge ${escapeHtml(b.cls || 'badge-slate')}">${escapeHtml(b.text)}</span>`)
    .join('');
  return `
    <header${idAttr} class="calm-page-header no-print">
      <div class="calm-page-header-main">
        ${bayTag ? `<div class="sig-bay-tag">${escapeHtml(bayTag)}</div>` : ''}
        <div class="calm-page-title-row">
          <h1>${escapeHtml(title)}</h1>
          ${badgesHtml}
        </div>
        ${subtitle ? `<p class="calm-page-subtitle">${escapeHtml(subtitle)}</p>` : ''}
        ${meta ? `<div class="calm-muted" style="margin-top:4px;">${escapeHtml(meta)}</div>` : ''}
      </div>
      ${
        secondaryActionsHtml || primaryActionHtml
          ? `<div class="page-header-actions">${secondaryActionsHtml || ''}${primaryActionHtml || ''}</div>`
          : ''
      }
    </header>
  `;
}

export function renderMetricRow(items = []) {
  const clean = (items || []).filter(Boolean).slice(0, 5);
  if (!clean.length) return '';
  return `
    <div class="calm-metric-row no-print">
      ${clean
        .map((m) => {
          const tone = ['ok', 'warn', 'danger'].includes(m.tone) ? ` calm-metric-item--${m.tone}` : '';
          const idAttr = m.id ? ` id="${escapeHtml(m.id)}"` : '';
          const clickAttr =
            m.actionKey && /^data-[a-z0-9-]+$/i.test(String(m.actionAttr || 'data-metric-act'))
              ? ` ${m.actionAttr || 'data-metric-act'}="${escapeHtml(m.actionKey)}"`
              : '';
          const tagOpen = clickAttr
            ? `<button type="button"${idAttr} class="calm-metric-item${tone}"${clickAttr}>`
            : `<div${idAttr} class="calm-metric-item${tone}">`;
          const tagClose = clickAttr ? `</button>` : `</div>`;
          return `
            ${tagOpen}
              <div class="calm-metric-label">${escapeHtml(m.label || '')}</div>
              <div class="calm-metric-value">${escapeHtml(String(m.value ?? '—'))}</div>
              ${m.note ? `<div class="calm-metric-note">${escapeHtml(m.note)}</div>` : ''}
            ${tagClose}
          `;
        })
        .join('')}
    </div>
  `;
}

export function renderWorkbench({
  id = 'vitaran-workbench',
  title = '',
  stepLabel = '',
  items = [],
  activeId = '',
  itemAttr = 'data-wb-item',
  emptyHtml = '',
  bodyHtml = '',
  footerHtml = '',
} = {}) {
  const safeId = escapeHtml(id || 'vitaran-workbench');
  const safeAttr = /^data-[a-z0-9-]+$/i.test(String(itemAttr || '')) ? String(itemAttr) : 'data-wb-item';
  if (!items.length) {
    return `
      <section class="calm-workbench" id="${safeId}">
        ${
          title
            ? `<div class="calm-wb-head"><h3 class="calm-wb-title">${escapeHtml(title)}</h3>${stepLabel ? `<span class="badge badge-slate">${escapeHtml(stepLabel)}</span>` : ''}</div>`
            : ''
        }
        <div class="calm-wb-stage">${emptyHtml || '<p class="calm-muted">Nothing pending right now.</p>'}</div>
      </section>
    `;
  }
  const idx = Math.max(0, items.findIndex((it) => String(it.id) === String(activeId)));
  const currentItem = items[idx] || items[0];
  const currentKey = String(currentItem.id);
  const prevKey = idx > 0 ? String(items[idx - 1].id) : '';
  const nextKey = idx < items.length - 1 ? String(items[idx + 1].id) : '';

  return `
    <section class="calm-workbench" id="${safeId}" data-wb-root="${safeId}">
      <div class="calm-wb-head">
        <div class="calm-row">
          ${title ? `<h3 class="calm-wb-title">${escapeHtml(title)}</h3>` : ''}
          ${stepLabel ? `<span class="badge badge-slate">${escapeHtml(stepLabel)}</span>` : ''}
        </div>
        ${
          items.length > 1
            ? `<div class="calm-wb-pager no-print">
                <button type="button" class="btn btn-sm btn-outline" data-wb-nav="${safeId}" data-wb-target="${escapeHtml(prevKey)}" ${prevKey ? '' : 'disabled'}>${icon('chevronLeft', 14)} <span>Prev</span></button>
                <span>${idx + 1} of ${items.length}</span>
                <button type="button" class="btn btn-sm btn-outline" data-wb-nav="${safeId}" data-wb-target="${escapeHtml(nextKey)}" ${nextKey ? '' : 'disabled'}><span>Next</span> ${icon('chevronRight', 14)}</button>
              </div>`
            : `<span class="calm-muted">1 of 1</span>`
        }
      </div>
      ${
        items.length > 1
          ? `<div class="calm-wb-rail no-print" role="tablist" aria-label="${escapeHtml(title || 'Task queue')}">
              ${items
                .map((it) => {
                  const tone = ['danger', 'warn', 'ok'].includes(it.tone) ? ` calm-dot--${it.tone}` : '';
                  const isActive = String(it.id) === currentKey;
                  return `
                    <button type="button" class="calm-wb-pill ${isActive ? 'is-active' : ''}" role="tab" aria-selected="${isActive ? 'true' : 'false'}" data-wb-select="${safeId}" ${safeAttr}="${escapeHtml(String(it.id))}">
                      <span class="calm-dot${tone}" aria-hidden="true"></span>
                      <span>${escapeHtml(it.label || String(it.id))}</span>
                      ${it.meta ? `<span class="calm-muted">${escapeHtml(it.meta)}</span>` : ''}
                    </button>
                  `;
                })
                .join('')}
            </div>`
          : ''
      }
      <div class="calm-wb-stage">${bodyHtml}</div>
      ${footerHtml ? `<div class="calm-wb-footer">${footerHtml}</div>` : ''}
    </section>
  `;
}

export function bindWorkbench(root, workbenchId, onSelect, itemAttr = 'data-wb-item') {
  if (!root || typeof onSelect !== 'function') return;
  const safeAttr = /^data-[a-z0-9-]+$/i.test(String(itemAttr || '')) ? String(itemAttr) : 'data-wb-item';
  const escId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(workbenchId) : workbenchId;
  const wb = root.querySelector(`#${escId}`) || root;
  wb.querySelectorAll(`[data-wb-select="${workbenchId}"]`).forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextId = btn.getAttribute(safeAttr);
      if (nextId !== null) onSelect(nextId);
    });
  });
  wb.querySelectorAll(`[data-wb-nav="${workbenchId}"]`).forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextId = btn.getAttribute('data-wb-target');
      if (nextId) onSelect(nextId);
    });
  });
}

export function renderActionCard({
  id = '',
  title = '',
  subtitle = '',
  meta = '',
  badgeHtml = '',
  bodyHtml = '',
  actionHtml = '',
  tone = 'neutral',
} = {}) {
  const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
  const toneCls = ['warn', 'critical'].includes(tone) ? ` calm-action-card--${tone}` : '';
  return `
    <div${idAttr} class="calm-action-card${toneCls}">
      <div class="calm-action-card-main">
        <div class="calm-action-card-title">
          <span>${escapeHtml(title)}</span>
          ${badgeHtml || ''}
        </div>
        ${subtitle ? `<div class="calm-action-card-sub">${escapeHtml(subtitle)}</div>` : ''}
        ${meta ? `<div class="calm-action-card-meta">${escapeHtml(meta)}</div>` : ''}
        ${bodyHtml ? `<div style="margin-top:8px;">${bodyHtml}</div>` : ''}
      </div>
      ${actionHtml ? `<div class="calm-action-card-cta no-print">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function renderDisclosure({
  id = '',
  summary = '',
  count = null,
  badgeClass = 'badge-slate',
  open = false,
  bodyHtml = '',
} = {}) {
  const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
  const openAttr = open ? ' open' : '';
  const countHtml =
    count !== null && count !== undefined && count !== ''
      ? `<span class="badge ${escapeHtml(badgeClass)}">${escapeHtml(String(count))}</span>`
      : '';
  return `
    <details${idAttr} class="calm-disclosure"${openAttr}>
      <summary class="calm-disclosure-summary no-print">
        <span>${escapeHtml(summary)}</span>
        <span class="calm-row">${countHtml}<span class="calm-muted" aria-hidden="true">${icon('chevronDown', 15)}</span></span>
      </summary>
      <div class="calm-disclosure-body">${bodyHtml}</div>
    </details>
  `;
}

const APPOINTMENT_BAR_SPECS = [
  { role: 'SHIFT_SUPERVISOR', label: 'Supervisor' },
  { role: 'GODOWN_KEEPER', label: 'Godown Keeper' },
  { role: 'DRIVER', label: 'Driver' },
  { role: 'CO_DRIVER', label: 'Co-Driver' },
  { role: 'BILLING_CLERK', label: 'Billing Clerk' },
  { role: 'ACCOUNTS', label: 'Accounts' },
  { role: 'MECHANIC', label: 'Mechanic' },
];

export function renderSummaryBar(items = []) {
  const clean = (items || []).filter(Boolean).slice(0, 4);
  if (!clean.length) return '';
  return `
    <section class="v-summary-bar no-print" aria-label="Today Summary">
      ${clean
        .map((m) => {
          const valCls = ['ok', 'warn', 'danger'].includes(m.tone) ? ` v-summary-val--${m.tone}` : '';
          const cellToneCls = m.tone === 'danger' ? ' is-danger' : m.tone === 'warn' ? ' is-warn' : '';
          const idAttr = m.id ? ` id="${escapeHtml(m.id)}"` : '';
          const safeAttr = /^data-[a-z0-9-]+$/i.test(String(m.actionAttr || 'data-summary-act')) ? String(m.actionAttr || 'data-summary-act') : 'data-summary-act';
          const clickAttr = m.actionKey ? ` ${safeAttr}="${escapeHtml(m.actionKey)}"` : '';
          const openTag = clickAttr ? `<button type="button"${idAttr} class="v-summary-cell${cellToneCls}"${clickAttr}>` : `<div${idAttr} class="v-summary-cell${cellToneCls}">`;
          const closeTag = clickAttr ? `</button>` : `</div>`;
          return `
            ${openTag}
              <div class="v-summary-head">
                <span class="v-summary-label">${escapeHtml(m.label || '')}</span>
                ${clickAttr ? `<span class="v-summary-arrow" aria-hidden="true">${icon('chevronRight', 14)}</span>` : ''}
              </div>
              <span class="v-summary-val${valCls}">${escapeHtml(String(m.value ?? '—'))}</span>
              ${m.note ? `<span class="v-summary-sub">${escapeHtml(m.note)}</span>` : ''}
            ${closeTag}
          `;
        })
        .join('')}
    </section>
  `;
}

export function renderAttentionStrip({
  id = 'v-attention-strip',
  title = 'Needs Attention Today',
  items = [],
} = {}) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return '';
  const hasCritical = list.some((i) => i.severity === 'critical');
  const top3 = list.slice(0, 3);
  const rest = list.slice(3);
  const renderRow = (item) => {
    const isCrit = item.severity === 'critical';
    const isWarn = item.severity === 'warn';
    const badgeCls = isCrit ? 'badge-red' : isWarn ? 'badge-amber' : 'badge-navy';
    const badgeTxt = isCrit ? 'Urgent' : isWarn ? 'Action Due' : 'Review';
    const btnCls = isCrit ? 'btn-danger' : isWarn ? 'btn-primary' : 'btn-outline';
    return `
      <div class="v-attention-row">
        <div class="v-attention-main">
          <span class="badge ${badgeCls}">${badgeTxt}</span>
          <div>
            <strong>${escapeHtml(item.label || '')}</strong>
            ${item.meta ? `<div class="v-summary-sub">${escapeHtml(item.meta)}</div>` : ''}
          </div>
        </div>
        ${item.cta ? `<button type="button" class="btn btn-sm ${btnCls}" data-attn-act="${escapeHtml(item.id)}">${escapeHtml(item.cta)}</button>` : ''}
      </div>
    `;
  };
  return `
    <section id="${escapeHtml(id)}" class="v-attention-strip${hasCritical ? ' is-critical' : ''} no-print" role="region" aria-label="${escapeHtml(title)}">
      <div class="v-attention-head">
        <span>${icon(hasCritical ? 'alert' : 'bell', 15)} <span>${escapeHtml(title)}</span></span>
        <span class="badge ${hasCritical ? 'badge-red' : 'badge-amber'}">${list.length} Pending</span>
      </div>
      ${top3.map(renderRow).join('')}
      ${
        rest.length
          ? renderDisclosure({
              summary: `View ${rest.length} more pending item(s)`,
              count: rest.length,
              badgeClass: 'badge-slate',
              bodyHtml: rest.map(renderRow).join(''),
            })
          : ''
      }
    </section>
  `;
}

export function bindAttentionStrip(root, handlersMap = {}) {
  if (!root) return;
  root.querySelectorAll('[data-attn-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fn = handlersMap?.[btn.getAttribute('data-attn-act')];
      if (typeof fn === 'function') fn();
    });
  });
}

export function renderAppointmentLifeBar({
  attendanceSummary = [],
  staff = [],
  title = 'Daily Appointment Strength (Appointments Only)',
} = {}) {
  const sumByUid = new Map((attendanceSummary || []).map((r) => [r.user_id, r]));
  const activeOps = (staff || []).filter((s) => s.is_active && APPOINTMENT_BAR_SPECS.some((sp) => sp.role === (s.pay_role || s.role)));

  const rowsHtml = APPOINTMENT_BAR_SPECS.map((sp) => {
    const members = activeOps.filter((s) => (s.pay_role || s.role) === sp.role);
    if (!members.length) return '';
    let presentCount = 0;
    const segs = members
      .map((m) => {
        const rec = sumByUid.get(m.user_id);
        const st = rec?.statusOnDate || null;
        if (st === 'PRESENT' || st === 'PRESENT_LATE') presentCount += 1;
        const cls = st === 'PRESENT' ? 'is-present' : st === 'PRESENT_LATE' ? 'is-late' : 'is-absent';
        const glyph = st === 'PRESENT' ? 'P' : st === 'PRESENT_LATE' ? 'L' : st === 'ABSENT' ? 'A' : '-';
        const tip = `${sp.label}: ${st === 'PRESENT' ? 'Present (P)' : st === 'PRESENT_LATE' ? 'Present Late (L)' : st === 'ABSENT' ? 'Absent (A)' : 'Not Marked'}`;
        return `<span class="life-bar-seg ${cls}" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">${glyph}</span>`;
      })
      .join('');
    return `
      <div class="life-bar-row">
        <div class="life-bar-head">
          <span>${escapeHtml(sp.label)}</span>
          <span class="mono">${presentCount}/${members.length}</span>
        </div>
        <div class="life-bar-track">${segs}</div>
      </div>`;
  })
    .filter(Boolean)
    .join('');

  const absentRows = (attendanceSummary || []).filter((r) => r.statusOnDate === 'ABSENT');
  const unmarkedRows = (attendanceSummary || []).filter((r) => !r.statusOnDate);

  return `
    <section class="v-panel" id="vitaran-appointment-life-bar">
      <div class="v-between" style="margin-bottom:10px;">
        <div>
          <h3 class="card-title">${escapeHtml(title)}</h3>
          <p class="card-subtitle">P = Present (Solid Green) · L = Late (Amber Border) · A / - = Absent or Unmarked (Dashed)</p>
        </div>
        <span class="badge ${absentRows.length ? 'badge-red' : 'badge-green'}">${absentRows.length} Absent Today</span>
      </div>
      ${rowsHtml ? `<div class="life-bar-grid">${rowsHtml}</div>` : `<div class="calm-muted">No active appointment roster loaded.</div>`}
      <div class="life-absent-summary">
        <div>
          <strong>Absent Today (Fed by Manager):</strong>
          ${
            absentRows.length
              ? absentRows
                  .map((r) => `<span class="badge badge-red">${escapeHtml(r.full_name)} (${escapeHtml(r.pay_role_label || r.role_label)})</span>`)
                  .join(' ')
              : `<span class="badge badge-green">None — All marked present</span>`
          }
        </div>
        ${unmarkedRows.length ? `<span class="badge badge-amber">${unmarkedRows.length} Unmarked</span>` : '<span class="badge badge-slate">All Marked</span>'}
      </div>
    </section>
  `;
}

/**
 * Shared Fleet Cost, Fuel & Maintenance Data Analysis Dashboard
 * Rendered in both /logbook (Analytics tab) and /head (Analytics tab).
 */
export function renderFleetAnalyticsDashboard({
  vehicles = [],
  trips = [],
  repairs = [],
  title = 'Fleet Cost, Fuel & Maintenance Data Analysis',
  periodLabel = 'All Recorded Operations',
} = {}) {
  const fmtRs = (n) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
  const vehStats = (vehicles || []).map((v) => {
    const vTrips = (trips || []).filter((t) => t.vehicle_reg_no === v.vehicle_reg_no);
    const vRepairs = (repairs || []).filter((r) => r.vehicle_reg_no === v.vehicle_reg_no);
    const kms = vTrips.reduce(
      (s, t) => s + (Number(t.end_odometer_km || 0) > Number(t.start_odometer_km || 0) ? Number(t.end_odometer_km) - Number(t.start_odometer_km) : 0),
      0
    );
    const fuelL = vTrips.reduce((s, t) => s + Number(t.fuel_filled_litres || 0), 0);
    const fuelCost = vTrips.reduce((s, t) => s + Number(t.fuel_cost_inr || 0), 0);
    const maintCost = vRepairs.reduce((s, r) => s + Number(r.cost_inr || 0), 0);
    const delivered = vTrips.reduce((s, t) => s + Number(t.delivered_count || 0), 0);
    const totalCost = fuelCost + maintCost;
    const kmPerLitre = fuelL > 0 && kms > 0 ? (kms / fuelL).toFixed(1) : '—';
    const costPerKm = kms > 0 ? (totalCost / kms).toFixed(2) : '—';
    const costPerCyl = delivered > 0 ? (totalCost / delivered).toFixed(2) : '—';
    return {
      regNo: v.vehicle_reg_no,
      type: v.vehicle_type || '3-Wheeler',
      tripsCount: vTrips.length,
      kms,
      fuelL,
      fuelCost,
      maintCost,
      totalCost,
      delivered,
      kmPerLitre,
      costPerKm,
      costPerCyl,
    };
  });

  const totKms = vehStats.reduce((s, x) => s + x.kms, 0);
  const totFuelL = vehStats.reduce((s, x) => s + x.fuelL, 0);
  const totFuelCost = vehStats.reduce((s, x) => s + x.fuelCost, 0);
  const totMaintCost = vehStats.reduce((s, x) => s + x.maintCost, 0);
  const totDelivered = vehStats.reduce((s, x) => s + x.delivered, 0);
  const totSpend = totFuelCost + totMaintCost;
  const maxVehCost = Math.max(1, ...vehStats.map((x) => x.totalCost));
  const avgKmL = totFuelL > 0 && totKms > 0 ? (totKms / totFuelL).toFixed(1) : '—';
  const fleetCostKm = totKms > 0 ? (totSpend / totKms).toFixed(2) : '—';
  const fleetCostCyl = totDelivered > 0 ? (totSpend / totDelivered).toFixed(2) : '—';

  const catTotals = {};
  (repairs || []).forEach((r) => {
    const k = String(r.category || 'GENERAL').replace(/_/g, ' ');
    catTotals[k] = (catTotals[k] || 0) + Number(r.cost_inr || 0);
  });
  const catRows = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);

  return `
    <section class="card" id="fleet-cost-analytics-dashboard">
      <div class="card-header">
        <div>
          <h3 class="card-title">${escapeHtml(title)}</h3>
          <p class="card-subtitle">${escapeHtml(periodLabel)} · Fuel vs Maintenance breakdown, efficiency (km/L), &amp; cost per cylinder/km (routed to Accounts)</p>
        </div>
        <span class="badge badge-navy">${vehStats.length} Vehicle(s)</span>
      </div>

      <div class="kpi-grid" style="margin-bottom:14px;">
        <div class="kpi-card">
          <div class="kpi-label">Total Fleet Spend</div>
          <div class="kpi-value">${fmtRs(totSpend)}</div>
          <div class="kpi-foot">${fmtRs(totFuelCost)} fuel · ${fmtRs(totMaintCost)} maint.</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Fuel Efficiency</div>
          <div class="kpi-value">${avgKmL} km/L</div>
          <div class="kpi-foot">${totKms.toLocaleString('en-IN')} km across ${totFuelL.toFixed(1)} L</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Cost / KM Run</div>
          <div class="kpi-value">₹${fleetCostKm}</div>
          <div class="kpi-foot">Fuel + Maintenance combined</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Cost / Delivered Cyl</div>
          <div class="kpi-value">₹${fleetCostCyl}</div>
          <div class="kpi-foot">${totDelivered.toLocaleString('en-IN')} cylinders delivered</div>
        </div>
      </div>

      <h4 style="margin:6px 0 8px;font-size:13px;color:var(--slate-700);">Vehicle-Wise Operating Cost Comparison (Fuel vs Maintenance)</h4>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
        ${
          vehStats.length
            ? vehStats
                .map((v) => {
                  const fuelW = Math.round((v.fuelCost / maxVehCost) * 100);
                  const maintW = Math.round((v.maintCost / maxVehCost) * 100);
                  return `<div style="border:1px solid var(--v-border);border-radius:var(--v-radius);padding:10px;">
                    <div class="v-between" style="font-size:13px;margin-bottom:6px;">
                      <span><strong>${escapeHtml(v.regNo)}</strong> <span class="calm-muted">(${escapeHtml(v.type)} · ${v.tripsCount} trips · ${v.kms} km · ${v.kmPerLitre} km/L)</span></span>
                      <span class="mono"><strong>${fmtRs(v.totalCost)}</strong> <span class="calm-muted">(₹${v.costPerKm}/km · ₹${v.costPerCyl}/cyl)</span></span>
                    </div>
                    <div style="height:10px;border-radius:4px;background:var(--v-bg-subtle);overflow:hidden;display:flex;">
                      <div style="width:${fuelW}%;background:var(--v-brand-navy);height:100%;" title="Fuel: ${fmtRs(v.fuelCost)}"></div>
                      <div style="width:${maintW}%;background:var(--v-accent-lpg);height:100%;" title="Maintenance: ${fmtRs(v.maintCost)}"></div>
                    </div>
                    <div class="v-row" style="font-size:12px;color:var(--v-ink-secondary);margin-top:4px;">
                      <span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--v-brand-navy);margin-right:4px;"></span>Fuel: ${fmtRs(v.fuelCost)} (${v.fuelL.toFixed(1)} L)</span>
                      <span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--v-accent-lpg);margin-right:4px;"></span>Maintenance: ${fmtRs(v.maintCost)}</span>
                    </div>
                  </div>`;
                })
                .join('')
            : '<div class="calm-muted">No vehicles configured.</div>'
        }
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Vehicle</th>
              <th>Distance</th>
              <th>Fuel (L / ₹)</th>
              <th>Maintenance (₹)</th>
              <th>Mileage (km/L)</th>
              <th>₹/KM · ₹/Cyl</th>
            </tr>
          </thead>
          <tbody>
            ${vehStats
              .map(
                (v) => `<tr>
                  <td><strong>${escapeHtml(v.regNo)}</strong><div class="calm-muted">${v.delivered} cyl delivered</div></td>
                  <td class="mono">${v.kms} km</td>
                  <td class="mono">${v.fuelL.toFixed(1)} L<br/>${fmtRs(v.fuelCost)}</td>
                  <td class="mono">${fmtRs(v.maintCost)}</td>
                  <td class="mono">${v.kmPerLitre}</td>
                  <td class="mono">₹${v.costPerKm} · ₹${v.costPerCyl}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      ${
        catRows.length
          ? `<div style="margin-top:10px;font-size:12px;color:var(--slate-600);">
              <strong>Maintenance Spend by Category:</strong>
              ${catRows.map(([cat, amt]) => `<span class="badge badge-amber" style="margin-left:4px;">${escapeHtml(cat)}: ${fmtRs(amt)}</span>`).join('')}
            </div>`
          : ''
      }
    </section>
  `;
}

// ----------------------------------------------------------------------------
// PROGRESSIVE-FOCUS HUB & DRILL-DOWN PRIMITIVES (MOBILE-FIRST, ALL ROLES)
// Hub Mode: Compact header + 1 Active "Now" panel (1-2 items) + Large Head Buttons
// Drill Mode: Sticky "<- Back to Overview" bar + single active workflow body
// ----------------------------------------------------------------------------

export function resolveFocusState(tabKey, validTabs = [], legacyMap = {}) {
  let raw = '';
  try {
    raw = sessionStorage.getItem(tabKey) || '';
  } catch {
    raw = '';
  }
  if (!raw) return { mode: 'hub', activeTab: null };
  const mapped = legacyMap[raw] || raw;
  if (validTabs.includes(mapped)) return { mode: 'drill', activeTab: mapped };
  return { mode: 'hub', activeTab: null };
}

export function setTopbarTitle(title) {
  const clean = String(title || '').trim();
  if (typeof document === 'undefined' || !clean) return;
  const el =
    typeof document.querySelector === 'function'
      ? document.querySelector('.topbar-route-title')
      : null;
  if (el) el.textContent = clean;
  const agencyName =
    document.documentElement?.getAttribute?.('data-agency-name') || 'Vitaran';
  document.title = `${clean} — ${agencyName}`;
}

export function renderRoleFocusHub({
  id = 'vitaran-role-focus-hub',
  roleTitle = '',
  meta = '',
  scoresheetHtml = '',
  doNowTitle = 'Active Now',
  doNowItems = [],
  emptyText = 'All caught up right now.',
  heads = [],
  quickActionsHtml = '',
} = {}) {
  if (roleTitle) setTopbarTitle(roleTitle);
  const topNow = (doNowItems || []).filter(Boolean).slice(0, 2);
  const headList = (heads || []).filter(Boolean);

  const nowHtml = topNow.length
    ? `
      <section class="v-now-panel no-print" aria-label="${escapeHtml(doNowTitle)}">
        <div class="v-now-head">
          <span class="v-now-title">${escapeHtml(doNowTitle)}</span>
          <span class="badge ${topNow.some((i) => i.severity === 'critical') ? 'badge-red' : 'badge-amber'}">${topNow.length}</span>
        </div>
        <div class="v-now-list">
          ${topNow
            .map((item) => {
              const isCrit = item.severity === 'critical';
              return `
                <button type="button" class="v-now-row" data-hub-now="${escapeHtml(item.id)}">
                  <span class="v-now-dot ${isCrit ? 'is-immediate' : 'is-later'}" aria-hidden="true"></span>
                  <span class="v-now-body">
                    <span class="v-now-label">${escapeHtml(item.label || '')}</span>
                    ${item.meta ? `<span class="v-now-meta">${escapeHtml(item.meta)}</span>` : ''}
                  </span>
                  <span class="v-now-arrow" aria-hidden="true">${icon('chevronRight', 18)}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      </section>
    `
    : `
      <div class="v-now-clear no-print" role="status">
        <span class="v-now-clear-ico" aria-hidden="true">${icon('check', 15)}</span>
        <span>${escapeHtml(emptyText)}</span>
      </div>
    `;

  return `
    <section class="v-focus-hub" id="${escapeHtml(id)}" aria-label="${escapeHtml(roleTitle)} Overview">
      <header class="v-focus-hub-head">
        <div>
          <h2 class="v-focus-hub-title">${escapeHtml(roleTitle)}</h2>
          ${meta ? `<p class="v-focus-hub-meta">${escapeHtml(meta)}</p>` : ''}
        </div>
        ${quickActionsHtml ? `<div class="v-focus-hub-actions">${quickActionsHtml}</div>` : ''}
      </header>

      ${scoresheetHtml || ''}

      ${nowHtml}

      <div class="v-head-grid" role="list" aria-label="Workflow Areas">
        ${headList
          .map((h) => {
            const badgeHtml =
              h.badgeText !== undefined && h.badgeText !== null && h.badgeText !== ''
                ? `<span class="badge ${escapeHtml(h.badgeClass || 'badge-slate')}">${escapeHtml(String(h.badgeText))}</span>`
                : '';
            return `
              <button type="button" class="v-head-btn" role="listitem" data-hub-head="${escapeHtml(h.key)}">
                <span class="v-head-ico" aria-hidden="true">${icon(h.ico || 'dashboard', 22)}</span>
                <span class="v-head-body">
                  <span class="v-head-title-row">
                    <span class="v-head-title">${escapeHtml(h.title || '')}</span>
                    ${badgeHtml}
                  </span>
                  ${h.meta ? `<span class="v-head-meta">${escapeHtml(h.meta)}</span>` : ''}
                </span>
                <span class="v-head-arrow" aria-hidden="true">${icon('chevronRight', 18)}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

export function renderDrilldownBar({
  backLabel = 'All Areas',
  activeTitle = '',
  actionsHtml = '',
} = {}) {
  if (activeTitle) setTopbarTitle(activeTitle);
  return `
    <div class="v-drill-bar no-print">
      <div class="v-drill-bar-left">
        <button type="button" class="v-drill-back" data-hub-back="1">
          ${icon('arrowLeft', 16)}
          <span>${escapeHtml(backLabel)}</span>
        </button>
        ${activeTitle ? `<h2 class="v-drill-title">${escapeHtml(activeTitle)}</h2>` : ''}
      </div>
      ${actionsHtml ? `<div class="v-drill-actions">${actionsHtml}</div>` : ''}
    </div>
  `;
}

export function bindFocusHub(root, { onNowClick, onHeadClick, onBack } = {}) {
  if (!root) return;
  if (typeof onNowClick === 'function') {
    root.querySelectorAll('[data-hub-now]').forEach((btn) => {
      btn.addEventListener('click', () => onNowClick(btn.getAttribute('data-hub-now')));
    });
  }
  if (typeof onHeadClick === 'function') {
    root.querySelectorAll('[data-hub-head]').forEach((btn) => {
      btn.addEventListener('click', () => onHeadClick(btn.getAttribute('data-hub-head')));
    });
  }
  if (typeof onBack === 'function') {
    root.querySelectorAll('[data-hub-back]').forEach((btn) => {
      btn.addEventListener('click', () => onBack());
    });
  }
}

// ----------------------------------------------------------------------------
// EXECUTIVE & Agency Head "TODAY'S 3-CARD FORECAST + SECTION TASKS" (MOBILE-FIRST)
// 1. Top Card: Attendance Sheet (Employee Payroll · Present Green / Absent Red)
// 2. Card 2: Vehicles Out Today (Vehicle #, Reg No, Driver, Carrying, Time Out)
// 3. Card 3: Yesterday's Sales & Morning Stock Levels
// 4. Clickable "Section Tasks Today" (Routine vs Additional Agency Head/Manager Tasks)
// ----------------------------------------------------------------------------

function formatIstTimeOnly(isoStr) {
  if (!isoStr) return '';
  try {
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
  } catch {
    return '';
  }
}

export function getIstGreeting() {
  try {
    const hr = Number(
      new Date().toLocaleString('en-GB', {
        hour: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      })
    );
    if (hr < 12) return 'Good Morning';
    if (hr < 17) return 'Good Afternoon';
    return 'Good Evening';
  } catch {
    return 'Good Morning';
  }
}

export function renderTodayScoresheet({
  today = '',
  displayName = '',
  roleTitle = 'AGENCY_HEAD',
  staff = [],
  vehicles = [],
  areas = [],
  attendanceSummary = [],
  todayTrips = [],
  yesterdaySalesInr = 0,
  yesterdaySold14kg = 0,
  morningOpening14kg = 0,
  currentAvail14kg = 0,
  currentAvail5kg = 0,
  lowStockThreshold = 150,
  todayIoclDemand = null,
  padState = null,
  otherIssues = [],
  directives = [],
  tasks = [],
  formatInrFn = (n) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`,
  formatDateFn = (d) => String(d || ''),
  roleLabelFn = (r) => String(r || ''),
} = {}) {
  // 1. Attendance Table (S.No | Name | Role | Present / Absent — Absent sorted FIRST)
  const attMap = new Map((attendanceSummary || []).map((r) => [r.user_id, r]));
  const opsStaff = (staff || []).filter((s) => s.is_active && Number(s.role_rank ?? 3) >= 2);
  const attRows = opsStaff.map((s) => {
    const rec = attMap.get(s.user_id);
    const st = rec?.statusOnDate || null;
    const isAbsent = st === 'ABSENT';
    const isLate = st === 'PRESENT_LATE';
    const isPresent = st === 'PRESENT';
    const order = isAbsent ? 0 : isLate ? 1 : isPresent ? 2 : 3;
    return {
      name: s.full_name || 'Staff',
      payRole: roleLabelFn(s.pay_role || s.role),
      statusText: isAbsent ? 'Absent' : isLate ? 'Late' : isPresent ? 'Present' : 'Unmarked',
      badgeCls: isAbsent ? 'badge-red' : isLate ? 'badge-amber' : isPresent ? 'badge-green' : 'badge-slate',
      rowCls: isAbsent ? 'is-absent' : isPresent ? 'is-present' : isLate ? 'is-late' : '',
      order,
      isAbsent,
      isPresent,
      isLate,
    };
  });
  attRows.sort((a, b) => a.order - b.order);

  const presentCnt = attRows.filter((r) => r.isPresent).length;
  const lateCnt = attRows.filter((r) => r.isLate).length;
  const absentCnt = attRows.filter((r) => r.isAbsent).length;

  // 2. Currently -> Vehicles (Reg | Driver | In/Out | To: East/West | Carrying XX cyl)
  const areaWingByCode = new Map(
    (areas || []).map((a) => [String(a.code), String(a.wing || a.side || '').trim()])
  );
  const deriveDestination = (codes) => {
    if (!Array.isArray(codes) || !codes.length) return '';
    const wings = new Set();
    codes.forEach((c) => {
      const w = areaWingByCode.get(String(c));
      if (w) wings.add(w);
      else wings.add(Number(c) <= 8 ? 'East' : 'West');
    });
    const wingLabel = Array.from(wings).join('/');
    return wingLabel ? `${wingLabel} (${codes.slice(0, 2).join(', ')})` : codes.slice(0, 2).join(', ');
  };

  const tripByVeh = new Map();
  (todayTrips || []).forEach((tr) => {
    if (tr?.vehicle_reg_no) tripByVeh.set(tr.vehicle_reg_no, tr);
  });
  const allVehicleRegs = Array.from(
    new Set([
      ...(todayTrips || []).map((tr) => tr.vehicle_reg_no).filter(Boolean),
      ...(vehicles || []).map((v) => v.vehicle_reg_no).filter(Boolean),
    ])
  );

  const vehicleRows = allVehicleRegs.map((regNo) => {
    const tr = tripByVeh.get(regNo) || null;
    const carrying14 = tr ? Number(tr.filled_out_14kg ?? tr.invoice_issued_14kg ?? 0) : 0;
    const isOut = Boolean(tr && (tr.driver_started_at || tr.godown_out_at) && !tr.driver_submitted_at);
    const isReturned = Boolean(tr && tr.driver_submitted_at);
    const timeOutStr = tr ? formatIstTimeOnly(tr.driver_started_at || tr.godown_out_at) : '';
    const dest = tr ? deriveDestination(tr.driver_areas_covered?.length ? tr.driver_areas_covered : tr.area_codes) : '';
    return {
      regNo,
      driver: tr?.driver_name || 'Standby',
      state: isOut ? 'Out' : 'In',
      stateCls: isOut ? 'v-pill-out' : 'v-pill-in',
      dest: isOut ? dest : isReturned ? 'Returned ✓' : 'At Godown',
      carrying14,
      timeOutStr,
    };
  });

  // 3. Currently -> Godown Stock (14.2 kg OK/LOW + 5 kg + Low Stock Demand Chain)
  const isLowStock = Number(currentAvail14kg || 0) < Number(lowStockThreshold || 150);
  const padOkText = !padState?.initiated
    ? 'PAD not initiated'
    : padState?.isLow
    ? `PAD Low (${formatInrFn(padState.currentBalanceInr)})`
    : `PAD OK (${formatInrFn(padState.currentBalanceInr)})`;

  // 4. Section Tasks Summary
  const openTasks = (tasks || []).filter((tItem) => tItem.status !== 'REPORTED_TO_HEAD' && tItem.status !== 'COMPLETED');
  const openDirectives = (directives || []).filter(
    (d) => d.directive_type !== 'POLICY_ONLY' && d.status !== 'REPORTED_TO_HEAD' && d.status !== 'CLOSED'
  );
  const totalSectionTasks = openTasks.length + openDirectives.length;

  const greeting = getIstGreeting();

  return `
    <div class="v-brief-wrap no-print" id="vitaran-today-scoresheet" aria-label="Daily Command Brief">
      ${
        displayName
          ? `<header class="v-brief-greet">
              <div>
                <h2 class="v-brief-greet-title">${escapeHtml(greeting)}, <span>${escapeHtml(displayName)}</span></h2>
                <div class="v-brief-greet-sub">(${escapeHtml(roleTitle)} · ${escapeHtml(formatDateFn(today))})</div>
              </div>
              <button type="button" class="btn btn-sm btn-outline v-brief-tasks-btn" data-score-jump="section_tasks">
                ${icon('checkSquare', 14)}
                <span>Section Tasks</span>
                <span class="badge ${totalSectionTasks > 0 ? 'badge-amber' : 'badge-green'}">${totalSectionTasks > 0 ? `${totalSectionTasks}` : 'Routine'}</span>
              </button>
            </header>`
          : ''
      }

      <!-- SECTION 1: TODAY · ATTENDANCE (S.No | Name | Role | Present/Absent) -->
      <section class="v-brief-card" aria-label="Today Attendance Sheet">
        <div class="v-brief-head">
          <div class="v-brief-head-left">
            <span class="v-brief-kicker">Today</span>
            <h3 class="v-brief-title">Attendance</h3>
          </div>
          <button type="button" class="v-brief-link-btn" data-score-jump="attendance">
            ${absentCnt > 0 ? `<span class="badge badge-red">${absentCnt} Absent</span>` : ''}
            ${lateCnt > 0 ? `<span class="badge badge-amber">${lateCnt} Late</span>` : ''}
            <span class="badge badge-green">${presentCnt}/${attRows.length} Present</span>
            ${icon('chevronRight', 15)}
          </button>
        </div>

        <div class="v-brief-table-wrap">
          <table class="v-brief-att-table">
            <thead>
              <tr>
                <th style="width:46px;">S.No</th>
                <th>Name</th>
                <th>Role</th>
                <th style="text-align:right;">Status</th>
              </tr>
            </thead>
            <tbody>
              ${
                attRows.length
                  ? attRows
                      .map(
                        (r, i) => `
                  <tr class="${r.rowCls}">
                    <td class="mono">${i + 1}.</td>
                    <td><strong>${escapeHtml(r.name)}</strong></td>
                    <td class="v-brief-muted">${escapeHtml(r.payRole)}</td>
                    <td style="text-align:right;"><span class="v-att-pill ${r.badgeCls}">${escapeHtml(r.statusText)}</span></td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="4" class="v-brief-muted" style="text-align:center;padding:12px;">No active payroll staff loaded.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>

      <!-- SECTION 2: CURRENTLY (VEHICLES / GODOWN STOCK / OTHER ISSUES) -->
      <section class="v-brief-card" aria-label="Currently Live Status">
        <div class="v-brief-head">
          <div class="v-brief-head-left">
            <span class="v-brief-kicker">Currently</span>
            <h3 class="v-brief-title">Live Operations</h3>
          </div>
          <span class="v-brief-muted" style="font-size:12px;">Yesterday: <strong>${escapeHtml(formatInrFn(yesterdaySalesInr))}</strong>${yesterdaySold14kg > 0 ? ` (${yesterdaySold14kg} cyl)` : ''}</span>
        </div>

        <div class="v-currently-tree">
          <!-- BRANCH 1: VEHICLES -->
          <div class="v-tree-branch">
            <div class="v-tree-label-row">
              <span class="v-tree-label">Vehicles</span>
              <button type="button" class="v-tree-jump" data-score-jump="sales">Fleet View →</button>
            </div>
            <div class="v-tree-body">
              ${
                vehicleRows.length
                  ? vehicleRows
                      .map(
                        (v) => `
                  <div class="v-curr-veh-row">
                    <div class="v-curr-veh-id">
                      <span class="v-veh-plate-chip">${escapeHtml(v.regNo)}</span>
                      <span class="v-brief-muted">Dvr: <strong>${escapeHtml(v.driver)}</strong></span>
                    </div>
                    <div class="v-curr-veh-pills">
                      <span class="v-state-pill ${v.stateCls}">${escapeHtml(v.state)}</span>
                      ${v.dest ? `<span class="v-dest-pill">To: ${escapeHtml(v.dest)}</span>` : ''}
                      ${v.carrying14 > 0 ? `<span class="v-carry-pill">Carrying <strong>${v.carrying14} cyl</strong>${v.timeOutStr ? ` · ${escapeHtml(v.timeOutStr)}` : ''}</span>` : ''}
                    </div>
                  </div>`
                      )
                      .join('')
                  : `<div class="v-brief-muted">No vehicles configured yet.</div>`
              }
            </div>
          </div>

          <!-- BRANCH 2: GODOWN STOCK -->
          <div class="v-tree-branch">
            <div class="v-tree-label-row">
              <span class="v-tree-label">Godown Stock</span>
              <button type="button" class="v-tree-jump" data-score-jump="stock">Stock Register →</button>
            </div>
            <div class="v-tree-body">
              <div class="v-curr-stock-row">
                <div class="v-curr-stock-item">
                  <span class="v-stock-size">14.2 kg</span>
                  <strong class="v-stock-qty mono">${currentAvail14kg} cyl</strong>
                  <span class="v-att-pill ${isLowStock ? 'badge-red' : 'badge-green'}">${isLowStock ? 'LOW' : 'OK'}</span>
                  <span class="v-brief-muted" style="font-size:11.5px;">(Open: ${morningOpening14kg})</span>
                </div>
                <div class="v-curr-stock-item">
                  <span class="v-stock-size">5 kg</span>
                  <strong class="v-stock-qty mono">${currentAvail5kg} cyl</strong>
                </div>
              </div>
              ${
                isLowStock || todayIoclDemand
                  ? `<div class="v-low-stock-chain">
                      <div class="v-low-chain-step">
                        <span aria-hidden="true">↳</span>
                        <span>${
                          todayIoclDemand
                            ? `<strong>Sent to Mgr for demand</strong> (${escapeHtml(todayIoclDemand.demand_ref || 'IOCL Demand')} · ${escapeHtml(todayIoclDemand.status || 'RAISED')})`
                            : `<strong>Send to Mgr for demand</strong> — stock below ${lowStockThreshold} cyl threshold`
                        }</span>
                        ${
                          !todayIoclDemand && !['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(roleTitle) && !/Executive Director|Board Chair/i.test(String(roleTitle || ''))
                            ? `<button type="button" class="btn btn-sm btn-danger" data-score-jump="raise_demand">Send to Mgr →</button>`
                            : `<span class="badge ${todayIoclDemand ? 'badge-green' : 'badge-red'}">${todayIoclDemand ? 'Sent ✓' : 'Low Stock Alert'}</span>`
                        }
                      </div>
                      <div class="v-low-chain-step">
                        <span aria-hidden="true">↳</span>
                        <span><strong>Accts for check after demand:</strong> ${escapeHtml(padOkText)}</span>
                      </div>
                    </div>`
                  : ''
              }
            </div>
          </div>

          <!-- BRANCH 3: OTHER ISSUES -->
          <div class="v-tree-branch">
            <div class="v-tree-label-row">
              <span class="v-tree-label">Other Issues</span>
              <span class="badge ${(otherIssues || []).length ? 'badge-amber' : 'badge-green'}">${(otherIssues || []).length ? `${otherIssues.length} Open` : 'Clear ✓'}</span>
            </div>
            <div class="v-tree-body">
              ${
                (otherIssues || []).length
                  ? `<div class="v-brief-table-wrap">
                      <table class="v-brief-issues-table">
                        <thead>
                          <tr>
                            <th>Issue</th>
                            <th>Started</th>
                            <th>Last Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${otherIssues
                            .slice(0, 6)
                            .map(
                              (iss) => `
                            <tr>
                              <td><strong>${escapeHtml(iss.title)}</strong></td>
                              <td class="mono v-brief-muted" style="white-space:nowrap;">${escapeHtml(iss.startedAt || 'Today')}</td>
                              <td><span class="badge ${iss.tone === 'critical' ? 'badge-red' : 'badge-amber'}">${escapeHtml(iss.statusText)}</span></td>
                            </tr>`
                            )
                            .join('')}
                        </tbody>
                      </table>
                    </div>`
                  : `<div class="v-brief-muted" style="color:var(--v-success);">All clear — no unresolved operational or compliance issues today ✓</div>`
              }
            </div>
          </div>
        </div>
      </section>
    </div>
  `;
}

export function buildSectionTasksModalHtml({
  staff = [],
  tasks = [],
  directives = [],
  formatDateFn = (d) => String(d || ''),
} = {}) {
  const sections = [
    { key: 'MANAGER', label: 'Manager Desk', roles: ['OPS_MANAGER'] },
    { key: 'SUPERVISOR', label: 'Supervisor Desk', roles: ['SHIFT_SUPERVISOR'] },
    { key: 'GODOWN', label: 'Godown & Stock', roles: ['GODOWN_KEEPER'] },
    { key: 'BILLING', label: 'Billing Desk', roles: ['BILLING_CLERK'] },
    { key: 'ACCOUNTS', label: 'Accounts Desk', roles: ['ACCOUNTS'] },
    { key: 'DELIVERY', label: 'Delivery & Fleet', roles: ['DRIVER', 'CO_DRIVER'] },
    { key: 'MECHANIC', label: 'Mechanic & 1906', roles: ['MECHANIC'] },
  ];

  const openTasks = (tasks || []).filter((tItem) => tItem.status !== 'REPORTED_TO_HEAD' && tItem.status !== 'COMPLETED');
  const openDirectives = (directives || []).filter(
    (d) => d.directive_type !== 'POLICY_ONLY' && d.status !== 'REPORTED_TO_HEAD' && d.status !== 'CLOSED'
  );
  const staffById = new Map((staff || []).map((s) => [s.user_id, s]));

  return `
    <div class="v-sec-tasks-modal">
      ${sections
        .map((sec) => {
          const secTasks = [];
          if (sec.key === 'MANAGER') {
            openDirectives.forEach((d) => {
              secTasks.push({
                title: d.title || 'Agency Head Directive',
                tag: 'Agency Head Task',
                tagCls: 'badge-navy',
                meta: `${d.due_date ? `Due ${formatDateFn(d.due_date)}` : 'Active'} · ${d.status || 'OPEN'}`,
              });
            });
          }
          openTasks.forEach((tk) => {
            const person = staffById.get(tk.assigned_to_user_id);
            const role = person?.pay_role || person?.role || '';
            if (sec.roles.includes(role)) {
              secTasks.push({
                title: tk.title || 'Assigned Task',
                tag: tk.directive_id ? 'Agency Head Priority' : 'Manager Task',
                tagCls: Number(tk.snooze_count || 0) >= 3 ? 'badge-red' : 'badge-amber',
                meta: `${tk.assigned_to_name || person?.full_name || 'Staff'}${tk.due_date ? ` · Due ${formatDateFn(tk.due_date)}` : ''} · ${String(tk.status || 'PENDING').replace(/_/g, ' ')}`,
              });
            }
          });

          return `
            <div class="v-sec-task-card">
              <div class="v-sec-task-head">
                <strong>${escapeHtml(sec.label)}</strong>
                <span class="badge ${secTasks.length ? 'badge-amber' : 'badge-green'}">${secTasks.length ? `${secTasks.length} Task(s)` : 'Routine'}</span>
              </div>
              ${
                secTasks.length
                  ? secTasks
                      .map(
                        (st) => `
                    <div class="v-sec-task-item">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                        <span>${escapeHtml(st.title)}</span>
                        <span class="badge ${st.tagCls}">${escapeHtml(st.tag)}</span>
                      </div>
                      <div class="v-score-task-meta">${escapeHtml(st.meta)}</div>
                    </div>
                  `
                      )
                      .join('')
                  : `<div class="v-sec-task-routine">Routine operations — no additional task given by Agency Head.</div>`
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}
