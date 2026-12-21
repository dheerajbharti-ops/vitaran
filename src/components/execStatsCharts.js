// ============================================================================
// STATISTICAL CHARTS FOR Agency Head & EXECUTIVE / HIGH EXECUTIVE (STRICT CSP SAFE)
// 1. Monthly Attendance Fluctuation (Present / Late / Absent / % Present)
// 2. Daily Delivery Load by Area + Interactive East / West Zone Toggle
// 3. Monthly Cashless Sales Summary (Gross ₹, UPI / POS / Prepaid split, Cyl)
// Supports Historical Month browsing (YYYY-MM) with zero external CDNs or PII.
// ============================================================================
import { inferPocketZone } from '../data/areas.js';
import { daysUntil, escapeHtml, formatInr, formatIstDate, getIstToday } from '../lib/crypto.js';
import { icon } from './icons.js';

function shiftMonthKey(monthKey, deltaMonths) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ''));
  if (!m) return getIstToday().slice(0, 7);
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ''));
  if (!m) return String(monthKey || '');
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(dt);
}

export function computeAttendanceFluctuation(attendanceState = {}, monthKey = '') {
  const records = Array.isArray(attendanceState?.records) ? attendanceState.records : [];
  const summary = Array.isArray(attendanceState?.monthlySummary) ? attendanceState.monthlySummary : [];
  const mk = String(monthKey || attendanceState?.monthKey || getIstToday().slice(0, 7)).slice(0, 7);
  const byDate = new Map();

  records
    .filter((r) => String(r.attendance_date || '').startsWith(mk))
    .forEach((r) => {
      const dt = String(r.attendance_date).slice(0, 10);
      if (!byDate.has(dt)) byDate.set(dt, { date: dt, present: 0, late: 0, absent: 0, total: 0 });
      const row = byDate.get(dt);
      if (r.status === 'PRESENT') row.present += 1;
      else if (r.status === 'PRESENT_LATE') row.late += 1;
      else if (r.status === 'ABSENT') row.absent += 1;
      row.total += 1;
    });

  const series = Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const attended = d.present + d.late;
      const pct = d.total > 0 ? Math.round((attended / d.total) * 100) : 0;
      return { ...d, attended, pct };
    });

  const avgPct = series.length
    ? Math.round(series.reduce((s, d) => s + d.pct, 0) / series.length)
    : (() => {
        const totP = summary.reduce((s, r) => s + Number(r.payableDays || 0), 0);
        const totM = summary.reduce((s, r) => s + Number(r.totalMarkedDays || 0), 0);
        return totM > 0 ? Math.round((totP / totM) * 100) : 0;
      })();
  const peakPct = series.length ? Math.max(...series.map((d) => d.pct)) : avgPct;
  const minPct = series.length ? Math.min(...series.map((d) => d.pct)) : avgPct;
  const totalLateInstances = summary.reduce((s, r) => s + Number(r.lateCount || 0), 0);

  return { series, avgPct, peakPct, minPct, totalLateInstances, activeRosterCount: summary.length };
}

export function computeAreaDeliveryStats({ trips = [], config = {}, monthKey = '', zone = 'ALL' }) {
  const mk = String(monthKey || getIstToday().slice(0, 7)).slice(0, 7);
  const cleanZone = ['ALL', 'EAST', 'WEST'].includes(String(zone || '').toUpperCase()) ? String(zone).toUpperCase() : 'ALL';
  const areasList = Array.isArray(config?.areas) ? config.areas : [];
  const areaMeta = new Map();
  areasList.forEach((a) => {
    const code = Number(a.code);
    areaMeta.set(code, {
      code,
      name: a.name || `Pocket ${code}`,
      zone: inferPocketZone(a),
    });
  });

  const monthTrips = (trips || []).filter((tr) => String(tr.trip_date || '').startsWith(mk));
  let eastLoad = 0;
  let westLoad = 0;
  const byDayZone = new Map();
  const byAreaMap = new Map();

  monthTrips.forEach((tr) => {
    const dt = String(tr.trip_date || '').slice(0, 10);
    const codesRaw =
      Array.isArray(tr.driver_areas_covered) && tr.driver_areas_covered.length
        ? tr.driver_areas_covered
        : Array.isArray(tr.area_codes) && tr.area_codes.length
        ? tr.area_codes
        : [];
    const cylDelivered =
      tr.delivered_count !== null && tr.delivered_count !== undefined
        ? Number(tr.delivered_count)
        : Number(tr.filled_out_14kg || tr.invoice_issued_14kg || 0) +
          Number(tr.filled_out_19kg || tr.invoice_issued_19kg || 0) +
          Number(tr.filled_out_5kg || tr.invoice_issued_5kg || 0);
    if (!cylDelivered) return;

    const codes = codesRaw.length ? codesRaw.map(Number).filter(Number.isFinite) : [areasList[0]?.code || 1];
    const perCode = cylDelivered / codes.length;

    codes.forEach((code) => {
      const meta = areaMeta.get(code) || { code, name: `Pocket ${code}`, zone: code % 2 === 0 ? 'WEST' : 'EAST' };
      if (meta.zone === 'EAST') eastLoad += perCode;
      else westLoad += perCode;

      if (cleanZone !== 'ALL' && meta.zone !== cleanZone) return;

      if (!byDayZone.has(dt)) byDayZone.set(dt, { date: dt, cylinders: 0, trips: new Set() });
      const dayRec = byDayZone.get(dt);
      dayRec.cylinders += perCode;
      dayRec.trips.add(tr.trip_id || `${dt}-${tr.vehicle_reg_no}`);

      if (!byAreaMap.has(code)) {
        byAreaMap.set(code, { code, name: meta.name, zone: meta.zone, cylinders: 0, daysSet: new Set() });
      }
      const areaRec = byAreaMap.get(code);
      areaRec.cylinders += perCode;
      areaRec.daysSet.add(dt);
    });
  });

  const dailySeries = Array.from(byDayZone.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ date: d.date, cylinders: Math.round(d.cylinders), tripsCount: d.trips.size }));

  const areaRows = Array.from(byAreaMap.values())
    .map((a) => ({
      code: a.code,
      name: a.name,
      zone: a.zone,
      cylinders: Math.round(a.cylinders),
      daysActive: a.daysSet.size,
      dailyAvg: a.daysSet.size ? Math.round(a.cylinders / a.daysSet.size) : 0,
    }))
    .sort((a, b) => b.cylinders - a.cylinders);

  const totalEast = Math.round(eastLoad);
  const totalWest = Math.round(westLoad);
  const totalAll = totalEast + totalWest;
  const activeZoneTotal = cleanZone === 'EAST' ? totalEast : cleanZone === 'WEST' ? totalWest : totalAll;

  return {
    zone: cleanZone,
    totalEast,
    totalWest,
    totalAll,
    activeZoneTotal,
    eastSharePct: totalAll > 0 ? Math.round((totalEast / totalAll) * 100) : 0,
    westSharePct: totalAll > 0 ? Math.round((totalWest / totalAll) * 100) : 0,
    dailySeries,
    areaRows,
    tripCount: monthTrips.length,
  };
}

export function computeMonthlySalesSummary({ dssList = [], trips = [], config = {}, monthKey = '' }) {
  const mk = String(monthKey || getIstToday().slice(0, 7)).slice(0, 7);
  const byDate = new Map();

  (dssList || [])
    .filter((d) => String(d.sales_date || '').startsWith(mk))
    .forEach((d) => {
      const dt = String(d.sales_date).slice(0, 10);
      byDate.set(dt, {
        date: dt,
        gross: Number(d.gross_sales_inr || 0),
        upi: Number(d.iocl_upi_total_inr || 0),
        pos: Number(d.pos_total_inr || 0),
        prepaid: Number(d.prepaid_total_inr || 0),
        sold14: Number(d.sold_14kg || 0),
        sold19: Number(d.sold_19kg || 0),
        sold5: Number(d.sold_5kg || 0),
        source: d.is_locked ? 'DSS Locked' : 'DSS Stage 1',
      });
    });

  // Fallback for days in month with verified trips but no DSS record saved yet
  const r14 = Number(config?.rspRates?.kg14 || 805.5);
  const r19 = Number(config?.rspRates?.kg19 || 1732);
  const r5 = Number(config?.rspRates?.kg5 || 304.5);
  (trips || [])
    .filter((tr) => String(tr.trip_date || '').startsWith(mk))
    .forEach((tr) => {
      const dt = String(tr.trip_date).slice(0, 10);
      if (byDate.has(dt) && byDate.get(dt).gross > 0) return;
      const upi = Number(tr.iocl_upi_inr || 0);
      const pos = Number(tr.pos_machine_inr || 0);
      const pre = Number(tr.prepaid_online_inr || 0);
      const c14 = Number(tr.filled_out_14kg || tr.invoice_issued_14kg || 0);
      const c19 = Number(tr.filled_out_19kg || tr.invoice_issued_19kg || 0);
      const c5 = Number(tr.filled_out_5kg || tr.invoice_issued_5kg || 0);
      const est = upi + pos + pre > 0 ? upi + pos + pre : c14 * r14 + c19 * r19 + c5 * r5;
      const cur = byDate.get(dt) || { date: dt, gross: 0, upi: 0, pos: 0, prepaid: 0, sold14: 0, sold19: 0, sold5: 0, source: 'Live Trips' };
      cur.gross += est;
      cur.upi += upi;
      cur.pos += pos;
      cur.prepaid += pre;
      cur.sold14 += c14;
      cur.sold19 += c19;
      cur.sold5 += c5;
      byDate.set(dt, cur);
    });

  const series = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const totalGross = series.reduce((s, d) => s + d.gross, 0);
  const totalUpi = series.reduce((s, d) => s + d.upi, 0);
  const totalPos = series.reduce((s, d) => s + d.pos, 0);
  const totalPrepaid = series.reduce((s, d) => s + d.prepaid, 0);
  const totalCyl = series.reduce((s, d) => s + d.sold14 + d.sold19 + d.sold5, 0);
  const avgDaily = series.length ? totalGross / series.length : 0;
  const peakDay = series.length ? series.reduce((best, d) => (d.gross > best.gross ? d : best), series[0]) : null;

  return {
    series,
    totalGross,
    totalUpi,
    totalPos,
    totalPrepaid,
    totalCyl,
    avgDaily,
    peakDay,
  };
}

function buildFluctuationSvg(series = []) {
  if (!series.length) {
    return `<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--v-ink-muted);border:1px dashed var(--v-border);border-radius:8px;">No daily attendance logs recorded yet for this month.</div>`;
  }
  const W = 580;
  const H = 165;
  const padL = 34;
  const padR = 14;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = series.length;
  const stepX = n > 1 ? plotW / (n - 1) : plotW / 2;

  const points = series.map((d, idx) => {
    const x = n > 1 ? padL + idx * stepX : padL + plotW / 2;
    const y = padT + plotH - (Math.max(0, Math.min(100, d.pct)) / 100) * plotH;
    return { ...d, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });
  const poly = points.map((p) => `${p.x},${p.y}`).join(' ');
  const barW = Math.max(6, Math.min(20, Math.floor((plotW / Math.max(n, 1)) * 0.45)));

  return `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Monthly Attendance Fluctuation Chart">
      ${[0, 50, 100]
        .map((pct) => {
          const gy = Math.round((padT + plotH - (pct / 100) * plotH) * 10) / 10;
          return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--v-border)" stroke-dasharray="${pct === 50 ? '3 3' : '0'}" stroke-width="1" />
                  <text x="${padL - 5}" y="${gy + 4}" text-anchor="end" font-size="10" fill="var(--v-ink-muted)">${pct}%</text>`;
        })
        .join('')}
      ${points
        .map(
          (p) =>
            `<rect x="${p.x - barW / 2}" y="${p.y}" width="${barW}" height="${Math.max(2, padT + plotH - p.y)}" rx="3" fill="var(--v-brand-navy-tint, rgba(30,64,175,0.14))" />`
        )
        .join('')}
      ${n > 1 ? `<polyline fill="none" stroke="var(--v-brand-navy, #1e3a8a)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${poly}" />` : ''}
      ${points
        .map((p, idx) => {
          const showLbl = n <= 10 || idx === 0 || idx === n - 1 || idx % Math.ceil(n / 6) === 0;
          const color = p.pct >= 85 ? 'var(--v-ok, #15803d)' : p.pct >= 65 ? 'var(--v-warn, #d97706)' : 'var(--v-danger, #dc2626)';
          return `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${color}" stroke="#ffffff" stroke-width="1.5"><title>${escapeHtml(p.date)}: ${p.pct}% (${p.present}P, ${p.late}L, ${p.absent}A)</title></circle>
                  ${showLbl ? `<text x="${p.x}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--v-ink-muted)">${escapeHtml(p.date.slice(8))}</text>` : ''}`;
        })
        .join('')}
    </svg>
  `;
}

function buildBarChartSvg(items = [], { valueKey, labelKey, color = 'var(--v-brand-navy, #1e3a8a)', formatVal = (v) => String(v), ariaLabel = 'Chart' }) {
  if (!items.length) {
    return `<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--v-ink-muted);border:1px dashed var(--v-border);border-radius:8px;">No records recorded for this selection yet.</div>`;
  }
  const W = 580;
  const H = 160;
  const padL = 44;
  const padR = 12;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(1, ...items.map((d) => Number(d[valueKey] || 0)));
  const n = items.length;
  const slotW = plotW / n;
  const barW = Math.max(8, Math.min(34, Math.floor(slotW * 0.58)));

  return `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="${escapeHtml(ariaLabel)}">
      ${[0, 0.5, 1]
        .map((ratio) => {
          const gy = Math.round((padT + plotH - ratio * plotH) * 10) / 10;
          const lbl = formatVal(Math.round(maxVal * ratio));
          return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--v-border)" stroke-width="1" />
                  <text x="${padL - 5}" y="${gy + 4}" text-anchor="end" font-size="10" fill="var(--v-ink-muted)">${escapeHtml(lbl)}</text>`;
        })
        .join('')}
      ${items
        .map((d, idx) => {
          const v = Number(d[valueKey] || 0);
          const bh = Math.max(3, Math.round((v / maxVal) * plotH));
          const cx = padL + idx * slotW + slotW / 2;
          const bx = cx - barW / 2;
          const by = padT + plotH - bh;
          const showLbl = n <= 12 || idx === 0 || idx === n - 1 || idx % Math.ceil(n / 7) === 0;
          const lblText = String(d[labelKey] || '').slice(-2);
          return `<rect x="${bx}" y="${by}" width="${barW}" height="${bh}" rx="3" fill="${color}"><title>${escapeHtml(String(d[labelKey] || ''))}: ${escapeHtml(formatVal(v))}</title></rect>
                  ${showLbl ? `<text x="${cx}" y="${H - 7}" text-anchor="middle" font-size="10" fill="var(--v-ink-muted)">${escapeHtml(lblText)}</text>` : ''}`;
        })
        .join('')}
    </svg>
  `;
}

export function renderExecHeadStatsHtml({
  attendanceState = {},
  trips = [],
  dssList = [],
  config = {},
  monthKey = getIstToday().slice(0, 7),
  activeZone = 'ALL',
}) {
  const todayMonth = getIstToday().slice(0, 7);
  const mk = String(monthKey || todayMonth).slice(0, 7);
  const prevMk = shiftMonthKey(mk, -1);
  const zone = ['ALL', 'EAST', 'WEST'].includes(String(activeZone || '').toUpperCase()) ? String(activeZone).toUpperCase() : 'ALL';

  const attStats = computeAttendanceFluctuation(attendanceState, mk);
  const delStats = computeAreaDeliveryStats({ trips, config, monthKey: mk, zone });
  const salesStats = computeMonthlySalesSummary({ dssList, trips, config, monthKey: mk });

  const compactInr = (v) => (v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${Math.round(v)}`);
  const maxAreaCyl = Math.max(1, ...delStats.areaRows.map((a) => a.cylinders));

  return `
    <section class="exec-stats-suite" id="vitaran-stats-suite" style="display:flex;flex-direction:column;gap:14px;">
      <!-- Historical Month Header Bar -->
      <div class="v-panel" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <div>
          <strong style="font-size:14px;">Historical &amp; Monthly Operations Analytics</strong>
          <div class="calm-muted">Viewing: <strong>${escapeHtml(formatMonthLabel(mk))}</strong> (${escapeHtml(mk)}) · Attendance, Area Deliveries &amp; Cashless Sales</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-outline" data-stats-month-btn="${escapeHtml(prevMk)}">← ${escapeHtml(formatMonthLabel(prevMk))}</button>
          <input type="month" class="input" data-stats-month-picker value="${escapeHtml(mk)}" max="${escapeHtml(todayMonth)}" aria-label="Select historical month" style="min-height:38px;width:auto;padding:4px 10px;font-size:13px;" />
          ${mk !== todayMonth ? `<button type="button" class="btn btn-sm btn-primary" data-stats-month-btn="${escapeHtml(todayMonth)}">Current Month</button>` : ''}
        </div>
      </div>

      <!-- 1. Attendance Fluctuation Chart -->
      <div class="v-panel" id="stats-attendance-card" style="padding:14px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <div>
            <h3 class="card-title" style="font-size:14px;">${icon('users', 16)} <span>Attendance Fluctuation (${escapeHtml(formatMonthLabel(mk))})</span></h3>
            <p class="card-subtitle">Daily % attendance variation across operational muster days (zero staff PII).</p>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="badge badge-navy">Avg ${attStats.avgPct}%</span>
            <span class="badge badge-green">Peak ${attStats.peakPct}%</span>
            <span class="badge ${attStats.minPct < 75 ? 'badge-red' : 'badge-amber'}">Low ${attStats.minPct}%</span>
            <span class="badge badge-slate">${attStats.series.length} Day(s)</span>
          </div>
        </div>
        ${buildFluctuationSvg(attStats.series)}
      </div>

      <!-- 2. Delivery Statistics by Area + East / West Toggle -->
      <div class="v-panel" id="stats-delivery-area-card" style="padding:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
          <div>
            <h3 class="card-title" style="font-size:14px;">${icon('truck', 16)} <span>Daily Deliveries by Area &amp; East / West Load</span></h3>
            <p class="card-subtitle">Daily delivery load per pocket with East vs. West route filter.</p>
          </div>
          <div class="topbar-role-switcher" role="group" aria-label="Delivery Zone Filter">
            <button type="button" class="role-switch-pill ${zone === 'ALL' ? 'active' : ''}" data-stats-zone="ALL">All (${delStats.totalAll})</button>
            <button type="button" class="role-switch-pill ${zone === 'EAST' ? 'active' : ''}" data-stats-zone="EAST">East (${delStats.totalEast})</button>
            <button type="button" class="role-switch-pill ${zone === 'WEST' ? 'active' : ''}" data-stats-zone="WEST">West (${delStats.totalWest})</button>
          </div>
        </div>

        <!-- East vs West Split Bar -->
        <div style="margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:4px;">
            <span>Zone East: <span class="mono">${delStats.totalEast} cyl (${delStats.eastSharePct}%)</span></span>
            <span>Zone West: <span class="mono">${delStats.totalWest} cyl (${delStats.westSharePct}%)</span></span>
          </div>
          <div style="height:10px;border-radius:999px;overflow:hidden;display:flex;background:var(--v-bg-subtle);border:1px solid var(--v-border);">
            <div style="width:${delStats.eastSharePct}%;background:var(--v-brand-navy,#1e3a8a);"></div>
            <div style="width:${delStats.westSharePct}%;background:var(--v-accent-lpg,#d97706);"></div>
          </div>
        </div>

        ${buildBarChartSvg(delStats.dailySeries, {
          valueKey: 'cylinders',
          labelKey: 'date',
          color: zone === 'WEST' ? 'var(--v-accent-lpg, #d97706)' : 'var(--v-brand-navy, #1e3a8a)',
          formatVal: (v) => `${v}`,
          ariaLabel: 'Daily Cylinders Delivered Chart',
        })}

        <div style="margin-top:12px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:12px;font-weight:700;color:var(--v-ink-secondary);">Area Load Breakdown (${escapeHtml(zone)} · ${delStats.activeZoneTotal} cyl)</div>
          ${
            delStats.areaRows.length
              ? delStats.areaRows
                  .map((a) => {
                    const wPct = Math.max(6, Math.round((a.cylinders / maxAreaCyl) * 100));
                    return `
                  <div style="display:flex;flex-direction:column;gap:3px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12.5px;">
                      <span><strong>${escapeHtml(a.name)}</strong> <span class="badge ${a.zone === 'EAST' ? 'badge-navy' : 'badge-amber'}">${escapeHtml(a.zone)}</span></span>
                      <span class="mono"><strong>${a.cylinders} cyl</strong> · Avg ${a.dailyAvg}/day</span>
                    </div>
                    <div style="height:6px;border-radius:999px;background:var(--v-bg-subtle);overflow:hidden;">
                      <div style="height:100%;width:${wPct}%;background:${a.zone === 'EAST' ? 'var(--v-brand-navy,#1e3a8a)' : 'var(--v-accent-lpg,#d97706)'};"></div>
                    </div>
                  </div>`;
                  })
                  .join('')
              : `<div class="calm-muted">No area deliveries recorded for ${escapeHtml(zone)} in ${escapeHtml(formatMonthLabel(mk))}.</div>`
          }
        </div>
      </div>

      <!-- 3. Monthly Cashless Sales Summary -->
      <div class="v-panel" id="stats-sales-month-card" style="padding:14px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <div>
            <h3 class="card-title" style="font-size:14px;">${icon('calculator', 16)} <span>Monthly Sales Summary (${escapeHtml(formatMonthLabel(mk))})</span></h3>
            <p class="card-subtitle">100% Cashless gross turnover (₹0 Cash), daily trend &amp; cylinder volume.</p>
          </div>
          <span class="badge badge-green">100% Cashless · ₹0 Cash</span>
        </div>

        <div class="calm-metric-row" style="margin-bottom:12px;">
          <div class="calm-metric-item"><span class="calm-metric-label">Month Gross</span><strong class="calm-metric-value mono">${formatInr(salesStats.totalGross)}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Daily Avg</span><strong class="calm-metric-value mono">${formatInr(salesStats.avgDaily)}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Total Cylinders</span><strong class="calm-metric-value mono">${salesStats.totalCyl} cyl</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Peak Day</span><strong class="calm-metric-value mono">${salesStats.peakDay ? `${formatInr(salesStats.peakDay.gross)} (${formatIstDate(salesStats.peakDay.date).slice(0, 6)})` : '—'}</strong></div>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;margin-bottom:10px;">
          <span class="badge badge-navy">IOCL UPI: ${formatInr(salesStats.totalUpi)}</span>
          <span class="badge badge-slate">POS Machine: ${formatInr(salesStats.totalPos)}</span>
          <span class="badge badge-green">Prepaid Online: ${formatInr(salesStats.totalPrepaid)}</span>
        </div>

        ${buildBarChartSvg(salesStats.series, {
          valueKey: 'gross',
          labelKey: 'date',
          color: 'var(--v-ok, #15803d)',
          formatVal: compactInr,
          ariaLabel: 'Monthly Cashless Sales Trend Chart',
        })}
      </div>
    </section>
  `;
}

export function bindExecHeadStatsEvents(root, { onZoneChange, onMonthChange } = {}) {
  if (!root) return;
  root.querySelectorAll('[data-stats-zone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const z = btn.getAttribute('data-stats-zone') || 'ALL';
      if (typeof onZoneChange === 'function') onZoneChange(z);
    });
  });
  root.querySelector('[data-stats-month-picker]')?.addEventListener('change', (e) => {
    const mk = String(e.target.value || '').trim().slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk) && typeof onMonthChange === 'function') onMonthChange(mk);
  });
  root.querySelectorAll('[data-stats-month-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mk = String(btn.getAttribute('data-stats-month-btn') || '').trim().slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(mk) && typeof onMonthChange === 'function') onMonthChange(mk);
    });
  });
}

export function isTripClosed(t) {
  if (!t || typeof t !== 'object') return false;
  return Boolean(t.corroborated_at || t.forwarded_to_head || t.billing_in_at || (t.godown_in_at && t.driver_submitted_at));
}

export function isTripInFlight(t) {
  if (!t || typeof t !== 'object') return false;
  return !isTripClosed(t) && Boolean(t.godown_out_at || t.billing_out_at || t.created_at);
}

export function computeStockSnapshot(stockEntries = [], trips = [], eodSignoff = null, targetDate = getIstToday(), config = {}) {
  const sortedEntries = [...(Array.isArray(stockEntries) ? stockEntries : [])].sort((a, b) =>
    String(b.entry_date || b.created_at || '').localeCompare(String(a.entry_date || a.created_at || ''))
  );
  const targetDayEntries = sortedEntries.filter((s) => String(s.entry_date || '').slice(0, 10) === targetDate);
  const refDate = eodSignoff?.stock_date || (targetDayEntries.length ? targetDate : sortedEntries[0]?.entry_date?.slice(0, 10) || targetDate);
  const refEntries = sortedEntries.filter((s) => String(s.entry_date || '').slice(0, 10) === refDate);
  const refTrips = (Array.isArray(trips) ? trips : []).filter((t) => String(t.trip_date || '').slice(0, 10) === refDate);

  const bd = eodSignoff?.breakdown_json || null;
  const openRows = refEntries.filter((s) => s.entry_type === 'OPENING_STOCK');
  const plantRows = refEntries.filter((s) => s.entry_type === 'PLANT_RECEIPT');

  const op14 = bd?.opening14 !== undefined ? Number(bd.opening14) : openRows.reduce((s, r) => s + Number(r.filled_14kg || 0), 0);
  const op19 = bd?.opening19 !== undefined ? Number(bd.opening19) : openRows.reduce((s, r) => s + Number(r.filled_19kg || 0), 0);
  const op5 = bd?.opening5 !== undefined ? Number(bd.opening5) : openRows.reduce((s, r) => s + Number(r.filled_5kg || 0), 0);

  const pl14 = bd?.plant14 !== undefined ? Number(bd.plant14) : plantRows.reduce((s, r) => s + Number(r.filled_14kg || 0), 0);
  const pl19 = bd?.plant19 !== undefined ? Number(bd.plant19) : plantRows.reduce((s, r) => s + Number(r.filled_19kg || 0), 0);
  const pl5 = bd?.plant5 !== undefined ? Number(bd.plant5) : plantRows.reduce((s, r) => s + Number(r.filled_5kg || 0), 0);

  const out14 = refTrips.reduce((s, t) => s + Number(t.filled_out_14kg || 0), 0);
  const out19 = refTrips.reduce((s, t) => s + Number(t.filled_out_19kg || 0), 0);
  const out5 = refTrips.reduce((s, t) => s + Number(t.filled_out_5kg || 0), 0);

  const netDelivered =
    eodSignoff?.net_delivered_total !== undefined && eodSignoff?.net_delivered_total !== null
      ? Number(eodSignoff.net_delivered_total)
      : refTrips.reduce((s, t) => {
          if (t.delivered_count !== null && t.delivered_count !== undefined) return s + Number(t.delivered_count);
          const outT = Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0);
          return s + Math.max(0, outT - Number(t.godown_undelivered_filled_returned || 0));
        }, 0);

  const openingTotal = op14 + op19 + op5;
  const plantTotal = pl14 + pl19 + pl5;
  const computedNetClosing = Math.max(0, openingTotal + plantTotal - netDelivered);
  const netClosing = eodSignoff?.physical_counted_total ?? eodSignoff?.net_closing_stock ?? computedNetClosing;
  const hasData = Boolean(eodSignoff || refEntries.length > 0);

  const full14 = hasData ? Math.max(0, op14 + pl14 - out14) : null;
  const full19 = hasData ? Math.max(0, op19 + pl19 - out19) : null;
  const full5 = hasData ? Math.max(0, op5 + pl5 - out5) : null;

  const lowThreshold = Number(config?.lowStockThreshold ?? 20);
  const min14 = Number(config?.minStock14kg ?? 20);
  const isLow = hasData && (Number(netClosing) < lowThreshold || (full14 !== null && Number(full14) < min14));

  return {
    hasData,
    refDate,
    full14,
    full19,
    full5,
    netClosing: hasData ? Number(netClosing) : null,
    isLow,
  };
}

export function resolveOverdueComplianceDocs(complianceSuite) {
  const docs = Array.isArray(complianceSuite?.docs) ? complianceSuite.docs : Array.isArray(complianceSuite) ? complianceSuite : [];
  return docs.filter((c) => {
    const rem = c?.next_due_date ? daysUntil(c.next_due_date) : null;
    return (rem !== null && rem < 0) || c?.status === 'OVERDUE' || c?.status === 'FAILED';
  });
}

export function resolveNextIoclAudit(ioclAudits = []) {
  const dated = (Array.isArray(ioclAudits) ? ioclAudits : [])
    .filter((a) => a && a.next_due_date)
    .sort((a, b) => String(a.next_due_date).localeCompare(String(b.next_due_date)));
  const upcoming = dated.find((a) => {
    const d = daysUntil(a.next_due_date);
    return d === null || d >= 0;
  });
  return upcoming || dated[0] || null;
}
