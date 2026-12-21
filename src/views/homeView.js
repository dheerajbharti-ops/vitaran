// ============================================================================
// /home — DECLUTTERED WORKFLOW LAUNCHER HUB + PHOTO-INSPIRED MORNING BRIEF
// Agency Head & Executive get the full Morning Brief (Attendance table + Currently tree)
// right on landing; operational roles get a warm greeting + compact live strip
// above their workflow tiles.
// ============================================================================
import { api } from '../lib/api.js';
import {
  LOW_STOCK_REORDER_THRESHOLD,
  ROLE_META,
  getActiveViewRole,
  getDisplayNameForViewRole,
  getRoleWorkflowTiles,
} from '../data/areas.js';
import { escapeHtml, formatInr, formatIstDate, getIstDateOffset, getIstToday } from '../lib/crypto.js';
import { icon } from '../components/icons.js';
import { openModal } from '../components/layout.js';
import { openIoclDemandModal } from '../components/ioclDemandModal.js';
import {
  buildSectionTasksModalHtml,
  deepLinkTo,
  getIstGreeting,
  renderTodayScoresheet,
  setTopbarTitle,
} from '../components/flowKit.js';
import {
  bindAttendanceDonutBoard,
  bindVehicleFleetVisual,
  renderAttendanceDonutBoardHtml,
  renderVehicleFleetVisualHtml,
} from '../components/visualKit.js';

export async function renderHomeView(root, user, onNavigate) {
  if (!root || !user) return;
  const viewRole = getActiveViewRole(user);
  const displayName = getDisplayNameForViewRole(user, viewRole);
  const roleLabel = viewRole === 'SUPERADMIN' ? 'System Administration' : ROLE_META[viewRole]?.label || viewRole;
  const roleShort = viewRole === 'SUPERADMIN' ? 'Platform Admin' : ROLE_META[viewRole]?.short || roleLabel;
  setTopbarTitle(viewRole === 'SUPERADMIN' ? 'Platform Admin Home' : `${roleShort} Home`);
  const todayIso = getIstToday();
  const yesterdayIso = getIstDateOffset(-1);
  const todayFormatted = formatIstDate(todayIso);
  const greeting = getIstGreeting();
  const tiles = getRoleWorkflowTiles(viewRole);
  const isCommandBriefRole = ['AGENCY_HEAD', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(viewRole);

  // Fetch compact live operational pulse for the Morning Brief / Live Strip
  const [
    staff,
    vehicles,
    trips,
    stockEntries,
    attendanceData,
    config,
    directives,
    tasks,
    mismatches,
    ioclDemands,
    padState,
    printQueue,
    cashAdvanceState,
  ] = await Promise.all([
    api.listStaff().catch(() => []),
    api.listVehicles().catch(() => []),
    api.listTrips().catch(() => []),
    api.listStockEntries('ALL').catch(() => []),
    api.listAttendance(todayIso.slice(0, 7), todayIso).catch(() => null),
    api.getConfig().catch(() => ({})),
    isCommandBriefRole ? api.listDirectives().catch(() => []) : Promise.resolve([]),
    isCommandBriefRole ? api.listTasks().catch(() => []) : Promise.resolve([]),
    isCommandBriefRole ? api.listCriticalMismatches().catch(() => []) : Promise.resolve([]),
    isCommandBriefRole ? api.listIoclDemands().catch(() => []) : Promise.resolve([]),
    isCommandBriefRole ? api.getPadState().catch(() => null) : Promise.resolve(null),
    isCommandBriefRole ? api.listPrintFilingQueue(user).catch(() => null) : Promise.resolve(null),
    isCommandBriefRole ? api.listCashAdvanceState().catch(() => null) : Promise.resolve(null),
  ]);

  const todayTrips = (trips || []).filter((tr) => tr.trip_date === todayIso);
  const yestTrips = (trips || []).filter((tr) => tr.trip_date === yesterdayIso);
  const yestSalesInr = yestTrips.reduce(
    (s, tr) => s + Number(tr.iocl_upi_inr || 0) + Number(tr.pos_machine_inr || 0) + Number(tr.prepaid_online_inr || 0),
    0
  );
  const yestSold14 = yestTrips.reduce((s, tr) => s + Number(tr.delivered_count || 0), 0);

  const todayStock = (stockEntries || []).filter((s) => s.entry_date === todayIso);
  const openRec = todayStock.find((s) => s.entry_type === 'OPENING' || s.entry_type === 'OPENING_STOCK') || {
    filled_14kg: 260,
    filled_5kg: 28,
  };
  const plantRecs = todayStock.filter((s) => s.entry_type === 'PLANT_RECEIPT');
  const avail14 = Math.max(
    0,
    Number(openRec.filled_14kg || 0) +
      plantRecs.reduce((a, s) => a + Number(s.filled_14kg || 0), 0) -
      todayTrips.reduce((a, r) => a + Number(r.filled_out_14kg || 0), 0) +
      todayTrips.reduce((a, r) => a + Number(r.godown_undelivered_filled_returned || 0), 0)
  );
  const avail5 = Math.max(
    0,
    Number(openRec.filled_5kg || 0) +
      plantRecs.reduce((a, s) => a + Number(s.filled_5kg || 0), 0) -
      todayTrips.reduce((a, r) => a + Number(r.filled_out_5kg || 0), 0)
  );
  const lowThresh = Number(config?.lowStockThreshold || LOW_STOCK_REORDER_THRESHOLD);
  const isLow14 = avail14 < lowThresh;

  const attSummary = attendanceData?.monthlySummary || [];
  const presentCnt = attSummary.filter((r) => r.statusOnDate === 'PRESENT' || r.statusOnDate === 'PRESENT_LATE').length;
  const absentCnt = attSummary.filter((r) => r.statusOnDate === 'ABSENT').length;
  const vehiclesOutCnt = todayTrips.filter((tr) => (tr.driver_started_at || tr.godown_out_at) && !tr.driver_submitted_at).length;

  let commandBriefHtml = '';
  if (isCommandBriefRole) {
    const otherIssues = [];
    (mismatches || [])
      .filter((m) => !m.resolved_at)
      .slice(0, 3)
      .forEach((m) => {
        otherIssues.push({
          title: `Mismatch (${m.domain}): ${m.variance_text || 'Variance'}`,
          startedAt: formatIstDate(String(m.created_at || todayIso).slice(0, 10)),
          statusText: m.manager_reason ? 'Mgr noted' : 'Pending Mgr',
          tone: 'critical',
        });
      });
    if ((printQueue?.backlogGt3dCount || 0) > 0) {
      otherIssues.push({
        title: `${printQueue.backlogGt3dCount} document(s) unprinted/unfiled > 3 days`,
        startedAt: '3+ days ago',
        statusText: 'Pending Management',
        tone: 'critical',
      });
    }
    ((cashAdvanceState?.expenses || []).filter((e) => e.status === 'PENDING_HEAD') || [])
      .slice(0, 2)
      .forEach((ex) => {
        otherIssues.push({
          title: `Expense sanction: ${formatInr(ex.amount_inr)} (${ex.description || ex.category})`,
          startedAt: formatIstDate(ex.expense_date || todayIso),
          statusText: 'Pending Agency Head',
          tone: 'warn',
        });
      });
    const todayIoclDemand = (ioclDemands || []).find((d) => d.demand_date === todayIso) || null;

    commandBriefHtml = renderTodayScoresheet({
      today: todayIso,
      displayName,
      roleTitle: roleShort,
      staff,
      vehicles,
      areas: config?.areas || [],
      attendanceSummary: attSummary,
      todayTrips,
      yesterdaySalesInr: yestSalesInr,
      yesterdaySold14kg: yestSold14,
      morningOpening14kg: Number(openRec.filled_14kg || 0),
      currentAvail14kg: avail14,
      currentAvail5kg: avail5,
      lowStockThreshold: lowThresh,
      todayIoclDemand,
      padState,
      otherIssues,
      directives,
      tasks,
      formatInrFn: formatInr,
      formatDateFn: formatIstDate,
      roleLabelFn: (r) => ROLE_META[r]?.short || r,
    });
  }

  root.innerHTML = `
    <section class="taste-home-wrap" id="vitaran-home-launcher" aria-label="Workflow Launcher">
      ${
        ['AGENCY_HEAD', 'OPS_MANAGER'].includes(viewRole)
          ? `
            <header class="taste-home-head">
              <div class="taste-home-kicker">${escapeHtml(roleLabel)}</div>
              <h2 class="taste-home-title">${escapeHtml(greeting)}, ${escapeHtml(displayName)}</h2>
              <p class="taste-home-sub">${escapeHtml(todayFormatted)}</p>
            </header>
            ${renderAttendanceDonutBoardHtml({ staff, attendanceState: attendanceData || {}, today: todayIso, compact: true })}
            ${renderVehicleFleetVisualHtml({ vehicles, tripsToday: todayTrips, mode: 'head', stock14: avail14, stock5: avail5, lowThresh: lowThresh })}
          `
          : isCommandBriefRole
          ? commandBriefHtml
          : `
            <header class="taste-home-head">
              <div class="taste-home-kicker">${escapeHtml(roleLabel)}</div>
              <h2 class="taste-home-title">${escapeHtml(greeting)}, ${escapeHtml(displayName)}</h2>
              <p class="taste-home-sub">${escapeHtml(todayFormatted)}</p>
            </header>
            <div class="v-home-live-strip" aria-label="Live Today Snapshot">
              <span class="v-home-live-chip">
                ${icon('users', 14)}
                <span><strong>${presentCnt}</strong> Present${absentCnt > 0 ? ` · <span style="color:var(--v-danger);">${absentCnt} Absent</span>` : ''}</span>
              </span>
              <span class="v-home-live-chip">
                ${icon('truck', 14)}
                <span><strong>${vehiclesOutCnt} Out</strong> / ${Math.max(0, (vehicles || []).length - vehiclesOutCnt)} In</span>
              </span>
              <span class="v-home-live-chip">
                ${icon('warehouse', 14)}
                <span>14.2 kg: <strong>${avail14}</strong></span>
                <span class="badge ${isLow14 ? 'badge-red' : 'badge-green'}">${isLow14 ? 'LOW' : 'OK'}</span>
              </span>
            </div>
          `
      }

      <div class="taste-tile-grid" role="list">
        ${tiles
          .map(
            (tile) => `
          <button
            type="button"
            class="taste-tile"
            role="listitem"
            id="${escapeHtml(tile.id)}"
            data-home-tile-path="${escapeHtml(tile.path)}"
            data-home-tile-tab-key="${escapeHtml(tile.tabKey || '')}"
            data-home-tile-tab="${escapeHtml(tile.tab || '')}"
            data-home-tile-sub-key="${escapeHtml(tile.subKey || '')}"
            data-home-tile-sub="${escapeHtml(tile.sub || '')}"
            data-home-tile-anchor="${escapeHtml(tile.anchorId || '')}"
          >
            <span class="taste-tile-ico" aria-hidden="true">${icon(tile.ico || 'dashboard', 22)}</span>
            <span class="taste-tile-body">
              <span class="taste-tile-title">${escapeHtml(tile.title)}</span>
              <span class="taste-tile-desc">${escapeHtml(tile.desc)}</span>
            </span>
            <span class="taste-tile-arrow" aria-hidden="true">${icon('chevronRight', 18)}</span>
          </button>
        `
          )
          .join('')}
      </div>
    </section>
  `;

  bindAttendanceDonutBoard(root);
  bindVehicleFleetVisual(root);

  root.querySelectorAll('[data-score-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-score-jump');
      if (target === 'section_tasks') {
        openModal(
          'Section Tasks Today (Routine vs Assigned)',
          buildSectionTasksModalHtml({ staff, tasks, directives, formatDateFn: formatIstDate })
        );
        return;
      }
      if (target === 'raise_demand') {
        openIoclDemandModal({
          config,
          user,
          currentStock: { s14: avail14, s19: 0, s5: avail5, total: avail14 + avail5 },
          emptyRetToday: 0,
          today: todayIso,
          existingDemands: ioclDemands || [],
          onCreated: () => onNavigate('/home'),
        });
        return;
      }
      const destPath = viewRole === 'AGENCY_HEAD' ? '/head' : '/executive';
      if (target === 'attendance') {
        deepLinkTo(onNavigate, { path: destPath, tabKey: viewRole === 'AGENCY_HEAD' ? 'vitaran_head_tab' : 'vitaran_exec_tab', tab: viewRole === 'AGENCY_HEAD' ? 'monthend' : 'live' });
      } else if (target === 'stock') {
        deepLinkTo(onNavigate, { path: destPath, tabKey: viewRole === 'AGENCY_HEAD' ? 'vitaran_head_tab' : 'vitaran_exec_tab', tab: viewRole === 'AGENCY_HEAD' ? 'monthend' : 'reports' });
      } else if (target === 'sales') {
        deepLinkTo(onNavigate, { path: destPath, tabKey: viewRole === 'AGENCY_HEAD' ? 'vitaran_head_tab' : 'vitaran_exec_tab', tab: viewRole === 'AGENCY_HEAD' ? 'analytics' : 'workload' });
      }
    });
  });

  root.querySelectorAll('[data-home-tile-path]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deepLinkTo(onNavigate, {
        path: btn.getAttribute('data-home-tile-path'),
        tabKey: btn.getAttribute('data-home-tile-tab-key') || undefined,
        tab: btn.getAttribute('data-home-tile-tab') || undefined,
        subKey: btn.getAttribute('data-home-tile-sub-key') || undefined,
        sub: btn.getAttribute('data-home-tile-sub') || undefined,
        anchorId: btn.getAttribute('data-home-tile-anchor') || undefined,
      });
    });
  });
}
