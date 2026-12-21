// ============================================================================
// PERIOD ROLE ROSTER & INDIVIDUAL HISTORY EXPLORER + GRAPHS
// Available to Manager (Manager & Operational Staff only) & Agency Head (All Operational Designations)
// Answers: "Who did what role in any period?" + "One individual's history & graphs"
// ============================================================================
import { ROLE_META } from '../data/areas.js';
import { escapeHtml, formatIstDate, formatIstDateTime, getIstDateOffset, getIstToday } from '../lib/crypto.js';
import { avatarBadgeHtml } from './profileCameraModal.js';
import { icon } from './icons.js';

function isoToIstDate(isoStr) {
  if (!isoStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return isoStr;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(isoStr));
}

function collectIndividualTimeline(person, { trips, checklists, stockEntries, tasks, officeFilings, auditLogs, fromDate, toDate }) {
  const uid = person.user_id;
  const events = [];
  const inRange = (dStr) => {
    const d = isoToIstDate(dStr);
    return d && d >= fromDate && d <= toDate;
  };

  trips.forEach((tr) => {
    if (!inRange(tr.trip_date)) return;
    if (tr.billing_out_by === uid) {
      events.push({
        date: tr.trip_date,
        at: tr.billing_out_at,
        cat: 'Billing Desk',
        rolePerformed: 'Billing Clerk',
        detail: `Morning Invoices issued for ${tr.vehicle_reg_no} (${tr.invoice_issued_14kg}×14.2kg, ${tr.invoice_issued_19kg}×19kg)`,
      });
    }
    if (tr.godown_out_by === uid) {
      events.push({
        date: tr.trip_date,
        at: tr.godown_out_at,
        cat: 'Godown Gate',
        rolePerformed: 'Godown Incharge',
        detail: `Gate Out ${tr.vehicle_reg_no} → ${tr.driver_name} (${tr.filled_out_14kg + tr.filled_out_19kg + tr.filled_out_5kg} filled)`,
      });
    }
    if (tr.driver_id === uid || tr.co_driver_id === uid) {
      const rLbl = tr.driver_id === uid ? 'Driver' : 'Co-Driver';
      events.push({
        date: tr.trip_date,
        at: tr.driver_submitted_at || tr.driver_started_at || tr.trip_date,
        cat: 'Field Delivery',
        rolePerformed: rLbl,
        detail: `${tr.vehicle_reg_no}: Delivered ${tr.delivered_count ?? '—'}/${tr.driver_loaded_confirmed ?? '—'} (Areas: ${(tr.area_codes || []).join(', ') || '—'})`,
      });
    }
    if (tr.godown_in_by === uid) {
      events.push({
        date: tr.trip_date,
        at: tr.godown_in_at,
        cat: 'Godown Gate',
        rolePerformed: 'Godown Incharge',
        detail: `Gate In ${tr.vehicle_reg_no}: ${tr.godown_empty_returned}E + ${tr.godown_undelivered_filled_returned}F`,
      });
    }
    if (tr.billing_in_by === uid) {
      events.push({
        date: tr.trip_date,
        at: tr.billing_in_at,
        cat: 'Billing Desk',
        rolePerformed: 'Billing Clerk',
        detail: `Evening Tally ${tr.vehicle_reg_no}: IOCL UPI ₹${tr.iocl_upi_inr}, POS ₹${tr.pos_machine_inr}, Prepaid ₹${tr.prepaid_online_inr || 0}`,
      });
    }
    if (tr.corroborated_by === uid) {
      events.push({
        date: tr.trip_date,
        at: tr.corroborated_at,
        cat: 'Verification / Auth',
        rolePerformed: 'Manager',
        detail: `Corroborated trip ${tr.vehicle_reg_no} (${tr.corroboration_status})`,
      });
    }
  });

  stockEntries.forEach((s) => {
    if (!inRange(s.entry_date)) return;
    if (s.entered_by === uid) {
      events.push({
        date: s.entry_date,
        at: s.created_at,
        cat: 'Stock / SQC',
        rolePerformed: ROLE_META[person.role]?.short || 'Godown',
        detail: `${s.entry_type}: ${s.filled_14kg}×14.2kg (SQC weighed: ${s.sqc_cylinders_weighed})`,
      });
    }
  });

  checklists.forEach((c) => {
    if (!inRange(c.check_date)) return;
    if (c.godown_ic_by === uid) {
      events.push({
        date: c.check_date,
        at: c.godown_ic_at,
        cat: 'Safety Check',
        rolePerformed: 'Godown Incharge',
        detail: `Submitted ${c.cadence} Godown Safety Check (${c.overall_status})`,
      });
    }
    if (c.mgr_authenticated_by === uid) {
      events.push({
        date: c.check_date,
        at: c.mgr_authenticated_at,
        cat: 'Verification / Auth',
        rolePerformed: 'Manager',
        detail: `Checked & locked ${c.cadence} Godown Safety Check`,
      });
    }
  });

  officeFilings.forEach((f) => {
    if (!inRange(f.filing_date)) return;
    if (f.filed_by === uid) {
      events.push({
        date: f.filing_date,
        at: f.filed_at,
        cat: 'Office Docs',
        rolePerformed: ROLE_META[f.filed_by_role]?.short || 'Supervisor',
        detail: `Filed "${f.doc_name}" (${f.folder_ref})`,
      });
    }
  });

  tasks.forEach((tItem) => {
    const tDate = isoToIstDate(tItem.completed_at || tItem.created_at);
    if (!inRange(tDate)) return;
    if (tItem.assigned_to_user_id === uid) {
      events.push({
        date: tDate,
        at: tItem.completed_at || tItem.created_at,
        cat: 'Assigned Tasks',
        rolePerformed: ROLE_META[tItem.assigned_to_role]?.short || 'Staff',
        detail: `Task "${tItem.title}" — ${tItem.status}`,
      });
    }
    if (tItem.sup_auth_by === uid) {
      events.push({
        date: isoToIstDate(tItem.sup_auth_at),
        at: tItem.sup_auth_at,
        cat: 'Verification / Auth',
        rolePerformed: 'Supervisor',
        detail: `Authorized task "${tItem.title}" → Manager`,
      });
    }
    if (tItem.manager_ok_by === uid) {
      events.push({
        date: isoToIstDate(tItem.manager_ok_at),
        at: tItem.manager_ok_at,
        cat: 'Verification / Auth',
        rolePerformed: 'Manager',
        detail: `Final OK "${tItem.title}" (${tItem.manager_ok_remarks})`,
      });
    }
  });

  auditLogs.forEach((l) => {
    const ld = isoToIstDate(l.created_at);
    if (!inRange(ld)) return;
    if (l.user_id === uid) {
      events.push({
        date: ld,
        at: l.created_at,
        cat: 'Audit & Login',
        rolePerformed: ROLE_META[l.role]?.short || l.role,
        detail: `${l.action_type} (${JSON.stringify(l.metadata_json || {}).slice(0, 70)})`,
      });
    }
  });

  events.sort((a, b) => String(b.at || b.date).localeCompare(String(a.at || a.date)));
  return events;
}

export function renderRoleHistoryExplorer(container, data) {
  const { currentUser, staff, trips, checklists, stockEntries, tasks, officeFilings = [], auditLogs = [], config } = data;
  const visibleStaff = staff.filter((s) => s.role_rank >= 1 && !(currentUser.role_rank === 2 && s.role_rank < 2));

  const today = getIstToday();
  let fromDate = getIstDateOffset(-7);
  let toDate = today;
  let roleFilter = 'ALL';
  let searchQuery = '';
  let selectedPersonId = visibleStaff.find((s) => s.role === 'DRIVER')?.user_id || visibleStaff[0]?.user_id || '';

  const render = () => {
    // 1. Period Role Roster Summary ("Who did what role")
    const summaryRows = visibleStaff
      .filter((s) => roleFilter === 'ALL' || s.role === roleFilter || (roleFilter === 'ACTING_GODOWN_IC' && config?.godownInchargeUserId === s.user_id))
      .map((person) => {
        const events = collectIndividualTimeline(person, { trips, checklists, stockEntries, tasks, officeFilings, auditLogs, fromDate, toDate });
        const distinctRoles = [...new Set([ROLE_META[person.role]?.short || person.role, ...events.map((e) => e.rolePerformed)])];
        const delivTrips = trips.filter((tr) => tr.driver_id === person.user_id && tr.trip_date >= fromDate && tr.trip_date <= toDate);
        const delivCount = delivTrips.reduce((sum, tr) => sum + Number(tr.delivered_count || 0), 0);
        return { person, events, distinctRoles, delivCount };
      })
      .sort((a, b) => b.events.length - a.events.length);

    const maxWorkload = Math.max(1, ...summaryRows.map((r) => r.events.length));

    // 2. Individual History + Graphs
    const searchLower = searchQuery.trim().toLowerCase();
    const matchedStaff = visibleStaff.filter(
      (s) => !searchLower || s.full_name.toLowerCase().includes(searchLower) || s.mobile_no.includes(searchLower) || s.role.toLowerCase().includes(searchLower)
    );
    const chosenPerson =
      matchedStaff.find((s) => s.user_id === selectedPersonId) || matchedStaff[0] || visibleStaff[0];

    const personEvents = chosenPerson
      ? collectIndividualTimeline(chosenPerson, { trips, checklists, stockEntries, tasks, officeFilings, auditLogs, fromDate, toDate })
      : [];

    // Category distribution chart data
    const byCat = {};
    personEvents.forEach((ev) => {
      byCat[ev.cat] = (byCat[ev.cat] || 0) + 1;
    });
    const maxCatCount = Math.max(1, ...Object.values(byCat));

    // Daily trend bar chart SVG data (last 7 days up to toDate)
    const dayBuckets = [];
    for (let i = 6; i >= 0; i--) {
      const d = getIstDateOffset(-i);
      const cnt = personEvents.filter((ev) => ev.date === d).length;
      dayBuckets.push({ date: d, label: d.slice(5), count: cnt });
    }
    const maxDay = Math.max(1, ...dayBuckets.map((b) => b.count));

    const svgBars = dayBuckets
      .map((b, idx) => {
        const x = 18 + idx * 56;
        const barH = Math.round((b.count / maxDay) * 66);
        const y = 84 - barH;
        return `
          <rect x="${x}" y="${y}" width="32" height="${Math.max(3, barH)}" rx="5" fill="${b.count > 0 ? '#ea580c' : 'rgba(148,163,184,0.35)'}" />
          <text x="${x + 16}" y="${Math.max(12, y - 5)}" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">${b.count}</text>
          <text x="${x + 16}" y="102" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">${escapeHtml(b.label)}</text>
        `;
      })
      .join('');

    const actingGdnStint =
      chosenPerson && config?.godownInchargeUserId === chosenPerson.user_id
        ? `Acting Godown Incharge (Assigned by ${config.godownInchargeAssignedBy || 'Manager'})`
        : null;

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${icon('users', 18)} <span>Period Role Assignment Roster & Individual Activity Explorer</span></h3>
            <p class="card-subtitle">Check who performed each role in any period, or search any staff member's full history & performance graphs.</p>
          </div>
          <div class="quick-chips">
            <button type="button" class="chip-btn" data-rh-range="0">Today</button>
            <button type="button" class="chip-btn" data-rh-range="7">Last 7 Days</button>
            <button type="button" class="chip-btn" data-rh-range="30">Last 30 Days</button>
          </div>
        </div>

        <div class="grid-3" style="margin-bottom:12px;">
          <div class="form-row" style="margin-bottom:0;">
            <label class="form-label">From Date</label>
            <input class="input" type="date" id="rh-from" value="${escapeHtml(fromDate)}" />
          </div>
          <div class="form-row" style="margin-bottom:0;">
            <label class="form-label">To Date</label>
            <input class="input" type="date" id="rh-to" value="${escapeHtml(toDate)}" />
          </div>
          <div class="form-row" style="margin-bottom:0;">
            <label class="form-label">Filter Role</label>
            <select class="input" id="rh-role-sel">
              <option value="ALL" ${roleFilter === 'ALL' ? 'selected' : ''}>All Visible Roles</option>
              <option value="ACTING_GODOWN_IC" ${roleFilter === 'ACTING_GODOWN_IC' ? 'selected' : ''}>Assigned Godown Incharge</option>
              ${Object.entries(ROLE_META)
                .filter(([, m]) => m.rank >= 1 && !(currentUser.role_rank === 2 && m.rank < 2))
                .map(([k, m]) => `<option value="${k}" ${roleFilter === k ? 'selected' : ''}>${escapeHtml(m.label)}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <!-- 1. WHO WAS DOING WHAT ROLE TABLE + WORKLOAD GRAPH -->
        <div class="grid-2" style="margin-bottom:16px;">
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Employee</th><th>Roles Performed (${fromDate} → ${toDate})</th><th>Actions</th><th>Inspect</th></tr></thead>
              <tbody>
                ${summaryRows
                  .map(
                    ({ person, events, distinctRoles }) => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:8px;">
                        ${avatarBadgeHtml(person, 30)}
                        <div>
                          <strong>${escapeHtml(person.full_name)}</strong>
                          ${!person.is_active ? `<span class="badge badge-red">ARCHIVED</span>` : ''}
                          ${config?.godownInchargeUserId === person.user_id ? `<span class="badge badge-amber">Godown Incharge</span>` : ''}
                        </div>
                      </div>
                    </td>
                    <td style="font-size:12px;">${distinctRoles.map((r) => `<span class="badge badge-navy" style="margin:2px;">${escapeHtml(r)}</span>`).join('')}</td>
                    <td><strong>${events.length}</strong></td>
                    <td><button type="button" class="btn btn-sm btn-outline" data-pick-person="${escapeHtml(person.user_id)}">View History</button></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>

          <div class="kpi-box">
            <strong style="font-size:13px;display:block;margin-bottom:10px;">Staff Workload Distribution Graph (${fromDate} → ${toDate})</strong>
            ${summaryRows
              .slice(0, 8)
              .map(({ person, events }) => {
                const pct = Math.round((events.length / maxWorkload) * 100);
                return `
                  <div style="margin-bottom:8px;">
                    <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;">
                      <span>${escapeHtml(person.full_name)}</span>
                      <span>${events.length} ops</span>
                    </div>
                    <div class="bar-track"><div class="bar-fill saffron" style="width:${Math.max(4, pct)}%;"></div></div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <!-- 2. INDIVIDUAL SEARCH + ROLE HISTORY + ACTIVITY GRAPHS -->
        <div class="card" style="background:var(--slate-100);padding:14px;margin-bottom:0;">
          <div class="grid-2" style="margin-bottom:12px;">
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label">Search Employee History (Name / Mobile / Role)</label>
              <input class="input" id="rh-search-in" value="${escapeHtml(searchQuery)}" placeholder="e.g. Ramesh, Yadav, 9845..." />
            </div>
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label">Selected Individual</label>
              <select class="input" id="rh-person-sel">
                ${matchedStaff
                  .map(
                    (s) => `<option value="${escapeHtml(s.user_id)}" ${s.user_id === chosenPerson?.user_id ? 'selected' : ''}>
                      ${escapeHtml(s.full_name)} — ${escapeHtml(ROLE_META[s.role]?.short || s.role)} ${!s.is_active ? '(ARCHIVED)' : ''}
                    </option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          ${
            chosenPerson
              ? `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
              <div style="display:flex;align-items:center;gap:10px;">
                ${avatarBadgeHtml(chosenPerson, 44)}
                <div>
                  <strong style="font-size:15px;">${escapeHtml(chosenPerson.full_name)}</strong>
                  <div style="font-size:12px;color:var(--slate-600);">
                    Primary Role: <strong>${escapeHtml(ROLE_META[chosenPerson.role]?.label || chosenPerson.role)}</strong>
                    ${actingGdnStint ? ` • <span class="badge badge-amber">${escapeHtml(actingGdnStint)}</span>` : ''}
                    ${!chosenPerson.is_active ? ` • <span class="badge badge-red">Archived (${escapeHtml(chosenPerson.archive_reason || 'Relieved')})</span>` : ''}
                  </div>
                </div>
              </div>
              <span class="badge badge-navy">${personEvents.length} Actions Logged in Period</span>
            </div>

            <div class="grid-2" style="margin-bottom:12px;">
              <div class="card" style="padding:12px;margin-bottom:0;">
                <strong style="font-size:12.5px;display:block;margin-bottom:8px;">Daily Activity Trend Graph (Last 7 Days)</strong>
                <svg viewBox="0 0 420 112" width="100%" height="118" style="color:var(--slate-900);display:block;" aria-label="Daily activity trend graph">
                  <line x1="12" y1="84" x2="408" y2="84" stroke="currentColor" stroke-opacity="0.2" stroke-width="1" />
                  ${svgBars}
                </svg>
              </div>
              <div class="card" style="padding:12px;margin-bottom:0;">
                <strong style="font-size:12.5px;display:block;margin-bottom:8px;">Activity by Function Breakdown</strong>
                ${
                  Object.keys(byCat).length
                    ? Object.entries(byCat)
                        .map(([cat, cnt]) => {
                          const w = Math.round((cnt / maxCatCount) * 100);
                          return `<div style="margin-bottom:7px;">
                            <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;">
                              <span>${escapeHtml(cat)}</span><span>${cnt}</span>
                            </div>
                            <div class="bar-track"><div class="bar-fill green" style="width:${w}%;"></div></div>
                          </div>`;
                        })
                        .join('')
                    : `<p style="font-size:12px;color:var(--slate-600);margin:0;">No activity recorded in this date range.</p>`
                }
              </div>
            </div>

            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>IST Time / Date</th><th>Role Performed</th><th>Category</th><th>What Happened</th></tr></thead>
                <tbody>
                  ${
                    personEvents.length
                      ? personEvents
                          .slice(0, 35)
                          .map(
                            (ev) => `<tr>
                              <td style="font-size:11.5px;white-space:nowrap;">${ev.at && ev.at.includes('T') ? formatIstDateTime(ev.at) : formatIstDate(ev.date)}</td>
                              <td><span class="badge badge-navy">${escapeHtml(ev.rolePerformed)}</span></td>
                              <td><strong>${escapeHtml(ev.cat)}</strong></td>
                              <td style="font-size:12px;">${escapeHtml(ev.detail)}</td>
                            </tr>`
                          )
                          .join('')
                      : `<tr><td colspan="4" style="color:var(--slate-600);">No logged operations for ${escapeHtml(chosenPerson.full_name)} in this period.</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          `
              : ''
          }
        </div>
      </div>
    `;

    container.querySelectorAll('[data-rh-range]').forEach((b) => {
      b.addEventListener('click', () => {
        const d = Number(b.getAttribute('data-rh-range'));
        fromDate = getIstDateOffset(-d);
        toDate = today;
        render();
      });
    });
    container.querySelector('#rh-from')?.addEventListener('change', (e) => {
      fromDate = e.target.value || fromDate;
      render();
    });
    container.querySelector('#rh-to')?.addEventListener('change', (e) => {
      toDate = e.target.value || toDate;
      render();
    });
    container.querySelector('#rh-role-sel')?.addEventListener('change', (e) => {
      roleFilter = e.target.value;
      render();
    });
    container.querySelector('#rh-search-in')?.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      render();
    });
    container.querySelector('#rh-person-sel')?.addEventListener('change', (e) => {
      selectedPersonId = e.target.value;
      render();
    });
    container.querySelectorAll('[data-pick-person]').forEach((b) => {
      b.addEventListener('click', () => {
        selectedPersonId = b.getAttribute('data-pick-person');
        render();
        container.querySelector('#rh-person-sel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  };

  render();
}
