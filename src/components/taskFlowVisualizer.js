// ============================================================================
// PROGRESSIVE CHEVRON ARROW WORKFLOW RENDERER + HIERARCHICAL COMMAND FLOW
// States: 'done' (Filled Green Arrow) | 'active' (Pulsating Dotted + Branch Role)
//         'upcoming' (Grayed-Out Shaded Arrow)
// Shows ONLY branch/role on arrows (Billing, Godown, Driver, Accts, etc.).
// ============================================================================
import { escapeHtml, formatIstDate } from '../lib/crypto.js';
import { t } from '../lib/i18n.js';

export function renderProgressiveArrows(steps = [], minWidthPx = 680) {
  return `
    <div class="wf-arrows-scroll">
      <div class="wf-arrows-track" style="min-width:${minWidthPx}px;">
        ${steps
          .map((st, idx) => {
            const stateCls = st.state === 'done' ? 'is-done' : st.state === 'active' ? 'is-active' : 'is-upcoming';
            const polyPoints =
              idx === 0
                ? '2,2 166,2 178,28 166,54 2,54'
                : '2,2 166,2 178,28 166,54 2,54 14,28';
            return `
              <div class="wf-arrow-step ${stateCls}" title="${escapeHtml(st.name)} — ${escapeHtml(st.branchRole || '')}">
                <svg class="wf-arrow-svg" viewBox="0 0 180 56" preserveAspectRatio="none" aria-hidden="true">
                  <polygon class="wf-arrow-poly" points="${polyPoints}" />
                </svg>
                <div class="wf-arrow-content">
                  <div class="wf-arrow-name">${escapeHtml(st.name)}${st.state === 'done' ? ' ✓' : ''}</div>
                  <div class="wf-arrow-role">
                    ${st.state === 'active' ? escapeHtml(st.activePrefix || 'Pending: ') : ''}${escapeHtml(st.branchRole || '')}
                  </div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

export function renderOicTaskFlow(container, directives = [], tasks = []) {
  const taskDirectives = directives.filter((d) => d.directive_type === 'TASK');
  const policyCount = directives.filter((d) => d.directive_type === 'POLICY_ONLY').length;
  const inManagerTriage = taskDirectives.filter((d) => d.status === 'OPEN').length;
  const staffExec = tasks.filter((t) => t.status === 'PENDING').length;
  const ncoAuth = tasks.filter((t) => t.status === 'AWAITING_SUP_AUTH').length;
  const mgrOkPending = tasks.filter((t) => t.status === 'AWAITING_MANAGER_OK').length;
  const eodConsolidated =
    tasks.filter((t) => t.status === 'REPORTED_TO_HEAD').length +
    taskDirectives.filter((d) => d.status === 'REPORTED_TO_HEAD').length;

  const activeStage =
    inManagerTriage > 0 ? 2 : staffExec > 0 ? 3 : ncoAuth > 0 ? 4 : mgrOkPending > 0 ? 5 : eodConsolidated > 0 ? 6 : 2;

  const branchSteps = [
    { name: `1. Directives (${directives.length})`, branchRole: `Agency Head (${policyCount} Policy)`, state: 'done' },
    {
      name: `2. Triage (${inManagerTriage})`,
      branchRole: 'Manager',
      state: activeStage > 2 ? 'done' : activeStage === 2 && inManagerTriage > 0 ? 'active' : 'upcoming',
      activePrefix: 'Pending: ',
    },
    {
      name: `3. Execute (${staffExec})`,
      branchRole: 'Branch Staff',
      state: staffExec > 0 ? 'active' : activeStage > 3 ? 'done' : 'upcoming',
      activePrefix: 'Doing: ',
    },
    {
      name: `4. Supervisor Auth (${ncoAuth})`,
      branchRole: 'Supervisor',
      state: ncoAuth > 0 ? 'active' : activeStage > 4 ? 'done' : 'upcoming',
      activePrefix: 'Pending: ',
    },
    {
      name: `5. Final OK (${mgrOkPending})`,
      branchRole: 'Manager',
      state: mgrOkPending > 0 ? 'active' : activeStage > 5 || eodConsolidated > 0 ? 'done' : 'upcoming',
      activePrefix: 'Pending: ',
    },
    {
      name: `6. EOD Report (${eodConsolidated})`,
      branchRole: 'Agency Head',
      state: eodConsolidated > 0 && staffExec + ncoAuth + mgrOkPending === 0 ? 'done' : 'upcoming',
    },
  ];

  const directiveRowsHtml = taskDirectives
    .slice(0, 6)
    .map((d) => {
      const linked = tasks.filter((t) => t.parent_directive_id === d.directive_id);
      let stage = 2;
      if (d.status === 'REPORTED_TO_HEAD') stage = 5;
      else if (d.status === 'READY_FOR_EOD' || linked.some((t) => t.status === 'MANAGER_OK_FOR_EOD')) stage = 4;
      else if (linked.some((t) => ['AWAITING_SUP_AUTH', 'AWAITING_MANAGER_OK'].includes(t.status))) stage = 4;
      else if (linked.length > 0 || d.status === 'IN_PROGRESS') stage = 3;

      const stageNames = ['Agency Head', 'Manager', 'Branch Staff', 'Supervisor / Manager OK', 'EOD → Agency Head'];
      const segs = [1, 2, 3, 4, 5]
        .map((n) => `<span class="dir-seg ${n < stage || (stage === 5 && n === 5) ? 'done' : n === stage ? 'active' : ''}"></span>`)
        .join('');

      return `
        <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--slate-200);">
          <div class="dir-prog" aria-label="Directive stage ${stage} of 5">${segs}</div>
          <div class="dir-meta">
            <span><strong>${escapeHtml(d.title)}</strong>${d.due_date ? ` • ${escapeHtml(t('due_label'))}: ${formatIstDate(d.due_date)}` : ''}</span>
            <span>${stage}/5 · ${escapeHtml(stageNames[stage - 1])} (${linked.length} sub-task${linked.length === 1 ? '' : 's'})</span>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <section class="df-panel no-print">
      <div class="df-head">
        <span class="df-title">Agency Head Command & Directive Flow (Branch Roles Only)</span>
        <span class="wf-live-pill">
          <span class="wf-dot"></span>
          ${ncoAuth + mgrOkPending + staffExec + inManagerTriage} Active In Pipeline
        </span>
      </div>
      ${renderProgressiveArrows(branchSteps, 720)}
      ${directiveRowsHtml}
    </section>
  `;
}

export function renderManagerTaskFlow(container, directives = [], tasks = []) {
  const incomingTasks = directives.filter((d) => d.directive_type === 'TASK' && d.status !== 'REPORTED_TO_HEAD').length;
  const subTaskedPending = tasks.filter((t) => t.status === 'PENDING').length;
  const ncoAuthQueue = tasks.filter((t) => t.status === 'AWAITING_SUP_AUTH').length;
  const mgrFinalQueue = tasks.filter((t) => t.status === 'AWAITING_MANAGER_OK').length;
  const readyForEod = tasks.filter((t) => t.status === 'MANAGER_OK_FOR_EOD' || t.status === 'REPORTED_TO_HEAD').length;

  const steps = [
    { name: `1. Directives (${incomingTasks})`, branchRole: 'Agency Head', state: incomingTasks > 0 ? 'done' : 'upcoming' },
    {
      name: `2. Assign & Do (${subTaskedPending})`,
      branchRole: 'Branch Staff',
      state: subTaskedPending > 0 ? 'active' : tasks.length > 0 ? 'done' : 'upcoming',
      activePrefix: 'Doing: ',
    },
    {
      name: `3. Supervisor Auth (${ncoAuthQueue})`,
      branchRole: 'Supervisor',
      state: ncoAuthQueue > 0 ? 'active' : mgrFinalQueue + readyForEod > 0 ? 'done' : 'upcoming',
      activePrefix: 'Pending: ',
    },
    {
      name: `4. Final OK (${mgrFinalQueue})`,
      branchRole: 'Manager',
      state: mgrFinalQueue > 0 ? 'active' : readyForEod > 0 ? 'done' : 'upcoming',
      activePrefix: 'Pending: ',
    },
    {
      name: `5. EOD Ready (${readyForEod})`,
      branchRole: 'Agency Head',
      state: readyForEod > 0 && mgrFinalQueue === 0 ? 'done' : 'upcoming',
    },
  ];

  container.innerHTML = `
    <section class="df-panel no-print" style="margin-bottom:14px;">
      <div class="df-head">
        <span class="df-title">Manager Delegation & 5-Stage Sign-Off Flow</span>
        <span class="df-privacy">Subordinates see Task & Due Date Only (Origin Hidden)</span>
      </div>
      ${renderProgressiveArrows(steps, 640)}
    </section>
  `;
}
