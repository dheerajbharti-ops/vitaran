// ============================================================================
// HANDING / TAKING OVER CERTIFICATE — FORMAL B&W A4 INSTITUTIONAL PRINT BUILDER
// Pure string builder (no DOM/window dependencies, zero inline event handlers).
// Exports buildHandoverCertificatePrintHtml(detail, config) and backwards-compat
// buildHandoverCertificateHtml(detail, config, docMeta).
// ============================================================================
import { escapeHtml, formatIstDate, formatIstDateTime } from '../lib/crypto.js';
import { vitaranPrintEmblemSvg } from './icons.js';

const CATEGORY_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

const DEFAULT_ONBOARDING_ITEMS = [
  { key: 'station_layout_safety', label: 'Station Layout, Safety Perimeter & Emergency Shutoffs' },
  { key: 'godown_stock_registers', label: 'Godown Cylinder Stock, Physical Tally & Control Registers' },
  { key: 'sdms_iocl_portals', label: 'IOCL SDMS / Portal Access, Pending Indents & Reconciliation' },
  { key: 'cash_accounts_ledgers', label: 'Cash Custody, Bank Remittances, Digital Payments & Ledgers' },
  { key: 'fleet_delivery_roster', label: 'Delivery Vehicles, Driver Beat Allocation & Staff Attendance' },
  { key: 'pending_tasks_compliance', label: 'Pending Tasks, Statutory Licences & Escalated Matters' },
];

const OUTSTANDING_STATUSES = new Set([
  'PENDING',
  'OPEN',
  'OVERDUE',
  'OUTSTANDING',
  'CRITICAL',
  'ESCALATED',
  'IN_PROGRESS',
  'BLOCKED',
  'ACTION_REQUIRED',
]);

function safeText(val, fallback = '—') {
  if (val === null || val === undefined) return fallback;
  const s = String(val).trim();
  return s ? escapeHtml(s) : fallback;
}

function safeFormatDateTime(val, fallback = 'Pending') {
  if (!val) return fallback;
  const raw = String(val).trim();
  if (!raw) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return escapeHtml(formatIstDate(raw));
  }
  const d = typeof val === 'string' || typeof val === 'number' ? new Date(val) : val;
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) {
    return escapeHtml(raw);
  }
  return escapeHtml(formatIstDateTime(d));
}

function formatRoleDisplay(role) {
  const r = String(role || '').trim().toUpperCase();
  if (!r) return '';
  if (r === 'SUPERADMIN') return 'Platform Admin (System Admin)';
  if (r === 'AGENCY_HEAD' || r === 'OFFICER_IN_CHARGE') return 'Agency Head (Agency Head)';
  if (r === 'OPS_MANAGER' || r === 'MANAGER') return 'Manager (Manager IC)';
  if (r === 'SHIFT_SUPERVISOR' || r === 'Supervisor' || r === 'SUPERVISOR') return 'Supervisor IC / Supervisor';
  return String(role).trim();
}

function normalizeLevel(rawLevel) {
  const s = String(rawLevel || '').trim().toUpperCase();
  if (!s) return 'MANAGER';
  if (s === 'OPS_MANAGER' || s === 'MANAGER') return 'MANAGER';
  if (s === 'SHIFT_SUPERVISOR' || s === 'Supervisor' || s === 'SUPERVISOR') return 'Supervisor';
  if (s === 'AGENCY_HEAD' || s === 'OFFICER_IN_CHARGE') return 'AGENCY_HEAD';
  return s;
}

function formatPartyCell(name, role, fallback = 'Pending Designation') {
  const n = name ? String(name).trim() : '';
  const r = formatRoleDisplay(role);
  if (!n && !r) return escapeHtml(fallback);
  if (n && r) return `<strong>${escapeHtml(n)}</strong><br/><span class="ho-muted">${escapeHtml(r)}</span>`;
  return `<strong>${escapeHtml(n || r)}</strong>`;
}

function extractCategoryLetter(rawCat) {
  const s = String(rawCat || '').trim().toUpperCase();
  if (!s) return 'Z';
  if (CATEGORY_ORDER.includes(s)) return s;
  const m = s.match(/^([A-J])(?:[\s_.:-]|$)/);
  if (m) return m[1];
  return s;
}

function categorySortRank(rawCat) {
  const letter = extractCategoryLetter(rawCat);
  const idx = CATEGORY_ORDER.indexOf(letter);
  return idx >= 0 ? idx : 100;
}

function buildAckLookup(acknowledgements) {
  const map = new Map();
  if (!Array.isArray(acknowledgements)) return map;
  acknowledgements.forEach((ack) => {
    if (!ack || typeof ack !== 'object') return;
    const pid = ack.point_id || ack.handover_point_id;
    const pref = ack.point_ref || ack.ref_no;
    if (pid) map.set(`id:${String(pid)}`, ack);
    if (pref) map.set(`ref:${String(pref)}`, ack);
  });
  return map;
}

function normalizePoint(raw, idx, ackLookup) {
  const pt = raw && typeof raw === 'object' ? raw : {};
  const idKey = pt.id || pt.point_id ? `id:${String(pt.id || pt.point_id)}` : '';
  const refRaw = pt.point_ref || pt.ref_no || pt.ref || pt.code || `PT-${String(idx + 1).padStart(3, '0')}`;
  const ackRec = (idKey && ackLookup.get(idKey)) || ackLookup.get(`ref:${String(refRaw)}`) || null;

  const categoryCode = String(pt.category_code || pt.category || pt.cat_code || 'GENERAL').trim().toUpperCase();
  const categoryLetter = extractCategoryLetter(categoryCode);
  const title = String(pt.title || pt.point_title || pt.responsibility || pt.label || pt.name || 'Operational Responsibility').trim();
  const description = String(pt.description || pt.details || pt.scope_detail || '').trim();

  const currentStatus = String(
    pt.current_status ?? pt.live_status ?? pt.source_status ?? pt.snapshot_status ?? pt.status ?? 'OPEN'
  ).trim();
  const snapshotStatus = pt.source_status ?? pt.snapshot_status ?? null;
  const statusDrifted = Boolean(
    pt.status_drifted ||
      (snapshotStatus && String(snapshotStatus).trim().toUpperCase() !== currentStatus.toUpperCase())
  );

  const dispositionRaw = String(
    pt.disposition || pt.transfer_group || pt.transfer_action || pt.action || pt.selection_status || 'HANDOVER'
  )
    .trim()
    .toUpperCase();

  const isExcluded = Boolean(
    pt.is_excluded === true ||
      pt.excluded === true ||
      pt.is_selected === false ||
      pt.selected === false ||
      dispositionRaw === 'EXCLUDED' ||
      dispositionRaw === 'EXCLUDE' ||
      dispositionRaw === 'RETAIN_OR_REASSIGN' ||
      dispositionRaw === 'RETAIN_REASSIGN' ||
      dispositionRaw === 'REASSIGNED' ||
      dispositionRaw === 'RETAINED'
  );

  const isSelected = !isExcluded;

  const isManual = Boolean(
    pt.is_manual === true ||
      pt.is_new === true ||
      pt.is_newly_added === true ||
      pt.added_manually === true ||
      String(pt.origin || pt.source_type || '').trim().toUpperCase() === 'MANUAL'
  );

  const isOutstanding = Boolean(
    pt.is_outstanding === true ||
      pt.outstanding === true ||
      categoryLetter === 'C' ||
      dispositionRaw === 'OUTSTANDING' ||
      OUTSTANDING_STATUSES.has(currentStatus.toUpperCase())
  );

  const ackStatusRaw = String(
    pt.incoming_ack_status ||
      ackRec?.ack_status ||
      ackRec?.status ||
      pt.ack_status ||
      pt.incoming_ack ||
      pt.acknowledgement_status ||
      ''
  )
    .trim()
    .toUpperCase();

  const discrepancyFlagged = Boolean(
    pt.discrepancy_flagged === true ||
      pt.incoming_discrepancy_flagged === true ||
      pt.has_discrepancy === true ||
      pt.is_qualified === true ||
      ackRec?.discrepancy_flagged === true ||
      ackStatusRaw === 'QUALIFIED_WITH_DISCREPANCY' ||
      ackStatusRaw === 'QUALIFIED' ||
      ackStatusRaw === 'DISCREPANCY' ||
      ackStatusRaw === 'UNRESOLVED'
  );

  const isUnresolved = Boolean(
    ackStatusRaw === 'UNRESOLVED' ||
      String(pt.resolution_status || '').trim().toUpperCase() === 'UNRESOLVED' ||
      currentStatus.toUpperCase() === 'UNRESOLVED'
  );

  const discrepancyNote = String(
    pt.discrepancy_note ||
      pt.qualification_note ||
      ackRec?.qualification_note ||
      ackRec?.discrepancy_note ||
      pt.incoming_discrepancy ||
      ''
  ).trim();

  const incomingRemarks = String(
    pt.incoming_remarks || ackRec?.remarks || ackRec?.incoming_remarks || pt.ack_remarks || ''
  ).trim();

  const isAcknowledged = Boolean(
    !discrepancyFlagged &&
      !isExcluded &&
      (pt.incoming_acknowledged === true ||
        pt.acknowledged === true ||
        pt.is_acknowledged === true ||
        ackRec?.acknowledged === true ||
        ackStatusRaw === 'ACKNOWLEDGED' ||
        ackStatusRaw === 'ACCEPTED' ||
        ackStatusRaw === 'CONFIRMED')
  );

  const exclusionReason = String(
    pt.exclusion_reason || pt.excluded_reason || pt.reassignment_reason || ''
  ).trim();
  const recipient = String(
    pt.recipient_name || pt.reassigned_to || pt.reassigned_role || pt.recipient || ''
  ).trim();
  const actionRemarks = String(
    pt.action_remarks || pt.outgoing_remarks || pt.remarks || pt.notes || ''
  ).trim();

  return {
    origIdx: idx,
    pointRef: String(refRaw),
    categoryCode,
    categoryLetter,
    title,
    description,
    currentStatus,
    snapshotStatus: snapshotStatus ? String(snapshotStatus).trim() : null,
    statusDrifted,
    disposition: dispositionRaw,
    isExcluded,
    isSelected,
    isManual,
    isOutstanding,
    ackStatus: ackStatusRaw || (isAcknowledged ? 'ACKNOWLEDGED' : discrepancyFlagged ? 'QUALIFIED_WITH_DISCREPANCY' : 'PENDING'),
    discrepancyFlagged,
    isUnresolved,
    discrepancyNote,
    incomingRemarks,
    isAcknowledged,
    ackAt: pt.acknowledged_at || pt.ack_at || ackRec?.acknowledged_at || null,
    ackBy: pt.acknowledged_by_name || ackRec?.acknowledged_by_name || '',
    exclusionReason,
    recipient,
    actionRemarks,
    dueDate: pt.due_date || pt.target_date || null,
    quantity: pt.quantity ?? pt.qty ?? pt.book_balance ?? null,
    location: String(pt.location || pt.custodian || '').trim(),
  };
}

function sortPointsByCategory(points) {
  return [...points].sort((a, b) => {
    const ra = categorySortRank(a.categoryCode);
    const rb = categorySortRank(b.categoryCode);
    if (ra !== rb) return ra - rb;
    if (a.categoryCode !== b.categoryCode) return a.categoryCode.localeCompare(b.categoryCode);
    return a.origIdx - b.origIdx;
  });
}

function computeSummaryCounts(points, rawSummary) {
  const s = rawSummary && typeof rawSummary === 'object' ? rawSummary : {};
  const hasPts = points.length > 0;
  const pick = (computed, ...keys) => {
    if (hasPts) return computed;
    for (const k of keys) {
      if (s[k] !== undefined && s[k] !== null && !Number.isNaN(Number(s[k]))) {
        return Number(s[k]);
      }
    }
    return computed;
  };
  return {
    total: pick(points.length, 'total_points', 'totalPoints', 'total'),
    selected: pick(points.filter((p) => p.isSelected).length, 'selected_points', 'selectedCount', 'selected'),
    excluded: pick(points.filter((p) => p.isExcluded).length, 'excluded_points', 'excludedCount', 'excluded'),
    outstanding: pick(points.filter((p) => p.isOutstanding).length, 'outstanding_points', 'outstanding_matters', 'outstandingCount', 'outstanding'),
    manual: pick(points.filter((p) => p.isManual).length, 'manual_points', 'newly_added_points', 'newPointsCount', 'manual'),
    discrepancies: points.filter((p) => p.discrepancyFlagged || p.isUnresolved).length,
  };
}

function resolveParticipants(handover, participants, onboarding, approvals) {
  const p = participants && typeof participants === 'object' && !Array.isArray(participants) ? participants : {};
  const list = Array.isArray(participants) ? participants : [];
  const findRoleInList = (targets) =>
    list.find((item) => targets.includes(String(item?.participant_role || item?.role_in_handover || '').toUpperCase())) || null;

  const outObj = p.outgoing || findRoleInList(['OUTGOING', 'OUTGOING_OFFICER']) || {};
  const incObj = p.incoming || findRoleInList(['INCOMING', 'INCOMING_OFFICER']) || {};
  const nhaObj = p.nha || p.approver || findRoleInList(['NHA', 'APPROVER', 'NEXT_HIGHER_AUTHORITY']) || {};
  const condObj = p.conductor || findRoleInList(['CONDUCTOR', 'ONBOARDING_CONDUCTOR']) || {};

  const latestApproval = Array.isArray(approvals) && approvals.length ? approvals[approvals.length - 1] : {};

  return {
    outgoingName: handover.outgoing_name || handover.outgoing_officer_name || outObj.full_name || outObj.name || '',
    outgoingRole: handover.outgoing_role || handover.outgoing_designation || handover.outgoing_role_label || outObj.role || '',
    incomingName: handover.incoming_name || handover.incoming_officer_name || incObj.full_name || incObj.name || '',
    incomingRole: handover.incoming_role || handover.incoming_designation || handover.incoming_role_label || incObj.role || '',
    nhaName:
      handover.nha_name ||
      handover.approving_authority_name ||
      handover.approver_name ||
      nhaObj.full_name ||
      nhaObj.name ||
      latestApproval.approver_name ||
      latestApproval.decided_by_name ||
      '',
    nhaRole:
      handover.nha_role ||
      handover.approving_authority_role ||
      handover.approver_role ||
      nhaObj.role ||
      latestApproval.approver_role ||
      '',
    conductorName:
      onboarding?.conductor_name ||
      onboarding?.conducted_by_name ||
      handover.onboarding_conductor_name ||
      handover.conductor_name ||
      condObj.full_name ||
      condObj.name ||
      '',
    conductorRole:
      onboarding?.conductor_role ||
      onboarding?.conductor_type ||
      handover.onboarding_conductor_role ||
      handover.conductor_role ||
      condObj.role ||
      '',
    onboardingAt: onboarding?.completed_at || handover.onboarding_completed_at || handover.onboarding_at || null,
  };
}

function normalizeOnboardingChecklist(onboarding) {
  const ob = onboarding && typeof onboarding === 'object' ? onboarding : {};
  const rawArr =
    (Array.isArray(ob.items) && ob.items) ||
    (Array.isArray(ob.checklist) && ob.checklist) ||
    (Array.isArray(ob.verifications) && ob.verifications) ||
    null;

  if (rawArr && rawArr.length) {
    return rawArr.map((it, idx) => {
      const done = Boolean(
        it.verified === true ||
          it.checked === true ||
          it.is_verified === true ||
          String(it.status || '').toUpperCase() === 'VERIFIED' ||
          String(it.status || '').toUpperCase() === 'COMPLETED'
      );
      return {
        sNo: it.s_no || idx + 1,
        label: String(it.label || it.title || it.item || it.check_name || `Checklist Item ${idx + 1}`),
        status: done ? 'VERIFIED' : String(it.status || 'PENDING').toUpperCase(),
        remarks: String(it.remarks || it.notes || ''),
      };
    });
  }

  const checkMap =
    (ob.checklist_results && typeof ob.checklist_results === 'object' && ob.checklist_results) ||
    (ob.checks && typeof ob.checks === 'object' && ob.checks) ||
    null;

  if (checkMap && Object.keys(checkMap).length) {
    const entries = Object.entries(checkMap);
    return entries.map(([k, v], idx) => {
      const obj = v && typeof v === 'object' ? v : null;
      const done = obj ? Boolean(obj.verified ?? obj.checked ?? obj.done) : Boolean(v);
      const defaultMatch = DEFAULT_ONBOARDING_ITEMS.find((d) => d.key === k);
      const label =
        obj?.label ||
        defaultMatch?.label ||
        k.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
      return {
        sNo: idx + 1,
        label,
        status: done ? 'VERIFIED' : 'PENDING',
        remarks: String(obj?.remarks || ''),
      };
    });
  }

  return DEFAULT_ONBOARDING_ITEMS.map((item, idx) => ({
    sNo: idx + 1,
    label: item.label,
    status: 'PENDING',
    remarks: '',
  }));
}

function buildRepeatingStrip(agencyName, refNo, versionNo, level, sectionTitle) {
  return `
    <div class="ho-repeat-strip">
      <div><strong>${escapeHtml(agencyName)}</strong> &middot; ${escapeHtml(sectionTitle)}</div>
      <div class="ho-tabular">
        <strong>Ref:</strong> ${escapeHtml(refNo)} &middot;
        <strong>Version:</strong> v${escapeHtml(String(versionNo))} &middot;
        <strong>Level:</strong> ${escapeHtml(level)}
      </div>
    </div>
  `;
}

function buildPageFooter(refNo, versionNo, pageLabel, shaDigest) {
  return `
    <div class="ho-page-footer ho-tabular">
      <span>Ref: ${escapeHtml(refNo)} &middot; v${escapeHtml(String(versionNo))} &middot; ${escapeHtml(pageLabel)}</span>
      <span>SHA-256 Digest: <span class="ho-mono">${escapeHtml(shaDigest || 'PENDING_FINAL_LOCK')}</span></span>
    </div>
  `;
}

function renderAnnexureA(points) {
  const rows = points.filter(
    (p) => p.categoryLetter === 'C' || p.currentStatus.toUpperCase() === 'PENDING' || p.isOutstanding
  );
  return `
    <div class="ho-block ho-annexure">
      <h3 class="ho-sec-title">Annexure A &mdash; Pending Tasks &amp; Outstanding Actions (${rows.length})</h3>
      <table class="ho-table">
        <thead>
          <tr>
            <th style="width:38px;">S No.</th>
            <th style="width:100px;">Ref / Cat</th>
            <th>Task / Responsibility</th>
            <th style="width:90px;">Status</th>
            <th style="width:95px;">Due / Target</th>
            <th>Action / Remarks</th>
          </tr>
        </thead>
        <tbody>
          ${
            rows.length
              ? rows
                  .map(
                    (p, idx) => `
                  <tr>
                    <td class="ho-tabular">${idx + 1}</td>
                    <td><strong>${escapeHtml(p.pointRef)}</strong><br/><span class="ho-muted">Cat ${escapeHtml(p.categoryCode)}</span></td>
                    <td><strong>${escapeHtml(p.title)}</strong>${p.description ? `<br/><span class="ho-muted">${escapeHtml(p.description)}</span>` : ''}</td>
                    <td><strong>${escapeHtml(p.currentStatus.toUpperCase())}</strong></td>
                    <td class="ho-tabular">${p.dueDate ? safeFormatDateTime(p.dueDate, '—') : '—'}</td>
                    <td>${safeText(p.actionRemarks || (p.isExcluded ? p.exclusionReason : 'Transferred for follow-up & closure'))}</td>
                  </tr>
                `
                  )
                  .join('')
              : `<tr><td colspan="6" class="ho-empty-cell">No pending tasks or outstanding actions recorded.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
}

function renderAnnexureB(points, snapshots, detail) {
  const assetPoints = points.filter((p) => p.categoryLetter === 'F');
  const snapList = Array.isArray(snapshots) ? snapshots : [];
  const stockSummary = detail?.stockSummary && typeof detail.stockSummary === 'object' ? detail.stockSummary : null;

  const summaryItems = [];
  snapList.forEach((sn, idx) => {
    if (!sn || typeof sn !== 'object') return;
    const label = sn.snapshot_type || sn.category || sn.title || `Snapshot #${idx + 1}`;
    const capturedAt = sn.captured_at || sn.created_at || null;
    const count = sn.record_count ?? sn.item_count ?? sn.point_count ?? null;
    summaryItems.push(
      `${label}${count !== null && count !== undefined ? ` (${count} items)` : ''}${capturedAt ? ` at ${formatIstDateTime(capturedAt)}` : ''}`
    );
  });
  if (stockSummary) {
    Object.entries(stockSummary).forEach(([k, v]) => {
      if (v === null || v === undefined || typeof v === 'object') return;
      summaryItems.push(`${k.replace(/_/g, ' ').toUpperCase()}: ${v}`);
    });
  }

  return `
    <div class="ho-block ho-annexure">
      <h3 class="ho-sec-title">Annexure B &mdash; Assets, Equipment &amp; Records Under Charge (${assetPoints.length})</h3>
      <table class="ho-table">
        <thead>
          <tr>
            <th style="width:38px;">S No.</th>
            <th style="width:100px;">Ref / Cat</th>
            <th>Asset / Equipment / Register</th>
            <th style="width:90px;">Qty / Balance</th>
            <th style="width:90px;">Status</th>
            <th>Location / Remarks</th>
          </tr>
        </thead>
        <tbody>
          ${
            assetPoints.length
              ? assetPoints
                  .map(
                    (p, idx) => `
                  <tr>
                    <td class="ho-tabular">${idx + 1}</td>
                    <td><strong>${escapeHtml(p.pointRef)}</strong><br/><span class="ho-muted">Cat ${escapeHtml(p.categoryCode)}</span></td>
                    <td><strong>${escapeHtml(p.title)}</strong>${p.description ? `<br/><span class="ho-muted">${escapeHtml(p.description)}</span>` : ''}</td>
                    <td class="ho-tabular">${p.quantity !== null && p.quantity !== undefined ? escapeHtml(String(p.quantity)) : 'As on record'}</td>
                    <td><strong>${escapeHtml(p.currentStatus.toUpperCase())}</strong></td>
                    <td>${escapeHtml([p.location, p.actionRemarks].filter(Boolean).join(' · ') || '—')}</td>
                  </tr>
                `
                  )
                  .join('')
              : `<tr><td colspan="6" class="ho-empty-cell">No Category F asset, equipment, or record points listed.</td></tr>`
          }
        </tbody>
      </table>
      ${
        summaryItems.length
          ? `<div class="ho-note-box"><strong>Supporting Record &amp; Snapshot Summary:</strong> ${escapeHtml(summaryItems.join(' | '))}</div>`
          : ''
      }
    </div>
  `;
}

function renderAnnexureC(authorityTransfers) {
  const list = Array.isArray(authorityTransfers) ? authorityTransfers : [];
  return `
    <div class="ho-block ho-annexure">
      <h3 class="ho-sec-title">Annexure C &mdash; Delegated Powers &amp; Authority Transfer Schedule (${list.length})</h3>
      <table class="ho-table">
        <thead>
          <tr>
            <th style="width:38px;">S No.</th>
            <th>Authority</th>
            <th style="width:125px;">Current Holder</th>
            <th style="width:125px;">Outgoing Proposed Action</th>
            <th>NHA Approved Decision &amp; Scope Notes</th>
            <th style="width:140px;">Decided By / Timestamp</th>
          </tr>
        </thead>
        <tbody>
          ${
            list.length
              ? list
                  .map((a, idx) => {
                    const authTitle = a.authority_name || a.authority_title || a.existing_authority || a.title || a.name || 'Delegated Authority';
                    const authCode = a.authority_code || a.code || '';
                    const holder = a.current_holder_name || a.current_holder || a.holder_name || a.holder_role || '—';
                    const proposed = a.outgoing_proposed_action || a.proposed_action || a.outgoing_proposal || a.proposal || '—';
                    const decision = a.nha_decision || a.approved_action || a.decision || a.status || 'PENDING';
                    const scopeNotes = a.scope_notes || a.scope_and_limitations || a.scope || a.decision_remarks || a.nha_remarks || a.note || '';
                    const decidedBy = a.decided_by_name || a.approver_name || a.approved_by_name || a.nha_name || '—';
                    const decidedAt = a.decided_at || a.approved_at || a.effective_at || null;
                    return `
                      <tr>
                        <td class="ho-tabular">${idx + 1}</td>
                        <td><strong>${escapeHtml(String(authTitle))}</strong>${authCode ? `<br/><span class="ho-muted">${escapeHtml(String(authCode))}</span>` : ''}</td>
                        <td>${safeText(holder)}</td>
                        <td>${safeText(proposed)}</td>
                        <td><strong>${escapeHtml(String(decision).toUpperCase())}</strong>${scopeNotes ? `<br/><span class="ho-muted">${escapeHtml(String(scopeNotes))}</span>` : ''}</td>
                        <td class="ho-tabular">${safeText(decidedBy)}${decidedAt ? `<br/><span class="ho-muted">${safeFormatDateTime(decidedAt)}</span>` : ''}</td>
                      </tr>
                    `;
                  })
                  .join('')
              : `<tr><td colspan="6" class="ho-empty-cell">No delegated powers or authority transfers scheduled.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
}

function renderAnnexureD(points) {
  const excluded = points.filter(
    (p) =>
      p.disposition === 'EXCLUDED' ||
      p.disposition === 'RETAIN_OR_REASSIGN' ||
      p.disposition === 'RETAIN_REASSIGN' ||
      p.isExcluded
  );
  return `
    <div class="ho-block ho-annexure">
      <h3 class="ho-sec-title">Annexure D &mdash; Excluded / Separately Reassigned Points &amp; Recorded Reasons (${excluded.length})</h3>
      <table class="ho-table">
        <thead>
          <tr>
            <th style="width:38px;">S No.</th>
            <th style="width:100px;">Ref / Cat</th>
            <th>Point Title</th>
            <th style="width:120px;">Disposition / Recipient</th>
            <th>Mandatory Exclusion / Reassignment Reason</th>
          </tr>
        </thead>
        <tbody>
          ${
            excluded.length
              ? excluded
                  .map(
                    (p, idx) => `
                  <tr>
                    <td class="ho-tabular">${idx + 1}</td>
                    <td><strong>${escapeHtml(p.pointRef)}</strong><br/><span class="ho-muted">Cat ${escapeHtml(p.categoryCode)}</span></td>
                    <td><strong>${escapeHtml(p.title)}</strong></td>
                    <td><strong>${escapeHtml(p.disposition)}</strong>${p.recipient ? `<br/><span class="ho-muted">To: ${escapeHtml(p.recipient)}</span>` : ''}</td>
                    <td>${escapeHtml(p.exclusionReason || p.actionRemarks || 'Exclusion reason pending formal entry')}</td>
                  </tr>
                `
                  )
                  .join('')
              : `<tr><td colspan="5" class="ho-empty-cell">No points excluded or separately reassigned.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
}

function renderAnnexureE(points) {
  const flagged = points.filter(
    (p) =>
      p.discrepancyFlagged ||
      p.ackStatus === 'QUALIFIED_WITH_DISCREPANCY' ||
      p.isUnresolved
  );
  return `
    <div class="ho-block ho-annexure">
      <h3 class="ho-sec-title">Annexure E &mdash; Discrepancies &amp; Unresolved Matters Flagged (${flagged.length})</h3>
      <table class="ho-table">
        <thead>
          <tr>
            <th style="width:38px;">S No.</th>
            <th style="width:100px;">Ref / Cat</th>
            <th>Point / Matter</th>
            <th style="width:130px;">Flag / Ack Status</th>
            <th>Discrepancy &amp; Resolution Notes</th>
          </tr>
        </thead>
        <tbody>
          ${
            flagged.length
              ? flagged
                  .map(
                    (p, idx) => `
                  <tr>
                    <td class="ho-tabular">${idx + 1}</td>
                    <td><strong>${escapeHtml(p.pointRef)}</strong><br/><span class="ho-muted">Cat ${escapeHtml(p.categoryCode)}</span></td>
                    <td><strong>${escapeHtml(p.title)}</strong></td>
                    <td><strong>[DISCREPANCY FLAGGED]</strong><br/><span class="ho-muted">${escapeHtml(p.ackStatus)}</span></td>
                    <td>${escapeHtml(p.discrepancyNote || p.incomingRemarks || p.actionRemarks || 'Discrepancy flagged without additional notes.')}</td>
                  </tr>
                `
                  )
                  .join('')
              : `<tr><td colspan="5" class="ho-empty-cell">No discrepancies or unresolved matters flagged.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
}

function renderAnnexureF(handover, onboarding, documents, parties, level) {
  const checklist = normalizeOnboardingChecklist(onboarding);
  const obNotes = onboarding?.session_notes || onboarding?.notes || '';
  const isAgencyHead = level === 'AGENCY_HEAD';
  const amendmentDocs = (Array.isArray(documents) ? documents : []).filter((d) => {
    if (!d || typeof d !== 'object') return false;
    const dtype = String(d.doc_type || d.document_type || d.type || '').toUpperCase();
    const ver = Number(d.version_no || 1);
    return dtype === 'AMENDMENT_SUPPLEMENT' || dtype === 'AMENDMENT' || ver >= 2;
  });
  const specialDirections =
    handover.special_directions ||
    handover.nha_directions ||
    handover.approving_authority_directions ||
    handover.nha_remarks ||
    '';

  return `
    <div class="ho-block ho-annexure">
      <h3 class="ho-sec-title">Annexure F &mdash; Special Directions, Onboarding Record &amp; Formal Amendments</h3>

      ${
        specialDirections
          ? `<div class="ho-note-box"><strong>Next Higher Authority Special Directions:</strong> ${escapeHtml(specialDirections)}</div>`
          : ''
      }

      <div class="ho-sub-head">
        <strong>1. Formal Onboarding Familiarisation Checklist (6 Items)</strong>
        ${isAgencyHead ? ' <span class="ho-tag">[MANDATORY FOR Agency Head HANDOVER]</span>' : ''}
      </div>
      <div class="ho-meta-line">
        <strong>Conductor:</strong> ${parties.conductorName ? `${escapeHtml(parties.conductorName)}${parties.conductorRole ? ` (${escapeHtml(formatRoleDisplay(parties.conductorRole))})` : ''}` : 'Pending Assignment'}
        &middot; <strong>Completed:</strong> ${parties.onboardingAt ? safeFormatDateTime(parties.onboardingAt) : 'Pending'}
        &middot; <em>Onboarding verified separately; onboarding alone does not grant approval.</em>
      </div>

      <table class="ho-table" style="margin-bottom:10px;">
        <thead>
          <tr>
            <th style="width:38px;">S No.</th>
            <th>Familiarisation &amp; Verification Item</th>
            <th style="width:105px;">Status</th>
            <th>Remarks</th>
          </tr>
        </thead>
        <tbody>
          ${checklist
            .map(
              (item) => `
            <tr>
              <td class="ho-tabular">${escapeHtml(String(item.sNo))}</td>
              <td>${escapeHtml(item.label)}</td>
              <td><strong>${escapeHtml(item.status)}</strong></td>
              <td>${safeText(item.remarks)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${obNotes ? `<div class="ho-note-box"><strong>Onboarding Session Notes:</strong> ${escapeHtml(obNotes)}</div>` : ''}

      <div class="ho-sub-head" style="margin-top:8px;">
        <strong>2. Formal Amendments &amp; Supplements (${amendmentDocs.length})</strong>
      </div>
      <table class="ho-table">
        <thead>
          <tr>
            <th style="width:60px;">Version</th>
            <th>Reason &amp; Summary</th>
            <th style="width:170px;">Document Hash (SHA-256)</th>
            <th style="width:135px;">Timestamp (IST)</th>
          </tr>
        </thead>
        <tbody>
          ${
            amendmentDocs.length
              ? amendmentDocs
                  .map((doc, idx) => {
                    const ver = doc.version_no || idx + 2;
                    const reason = doc.amendment_reason || doc.reason || 'Formal Amendment';
                    const summary = doc.summary || doc.changes_summary || doc.title || '';
                    const hash = doc.certificate_sha256 || doc.document_sha256 || doc.sha256 || 'PENDING_FINAL_LOCK';
                    const ts = doc.generated_at || doc.amended_at || doc.created_at || null;
                    return `
                      <tr>
                        <td class="ho-tabular"><strong>v${escapeHtml(String(ver))}</strong></td>
                        <td><strong>${escapeHtml(String(reason))}</strong>${summary ? `<br/><span class="ho-muted">${escapeHtml(String(summary))}</span>` : ''}</td>
                        <td class="ho-mono" style="font-size:7.5pt;word-break:break-all;">${escapeHtml(String(hash))}</td>
                        <td class="ho-tabular">${ts ? safeFormatDateTime(ts) : '—'}</td>
                      </tr>
                    `;
                  })
                  .join('')
              : `<tr><td colspan="4" class="ho-empty-cell">No formal amendment supplements (v2+) recorded.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
}

/**
 * Builds a self-contained, escaped, B&W A4 multi-page HTML certificate
 * from handoverService.getHandoverDetail(handoverId) output.
 */
export function buildHandoverCertificatePrintHtml(detail, config = {}) {
  const safeDetail = detail && typeof detail === 'object' ? detail : {};
  const safeConfig = config && typeof config === 'object' ? config : {};
  const docMeta = safeDetail._docMeta && typeof safeDetail._docMeta === 'object' ? safeDetail._docMeta : {};

  const handover =
    safeDetail.handover || safeDetail.case || safeDetail.handoverCase || safeDetail.caseRecord || safeDetail;
  const documents = Array.isArray(safeDetail.documents)
    ? safeDetail.documents
    : Array.isArray(safeDetail.certificates)
      ? safeDetail.certificates
      : [];
  const latestDoc = documents.length ? documents[documents.length - 1] : {};

  const agencyName = String(safeConfig.agencyName || 'Vitaran LPG Agency (VITARAN)');
  const sapCode = String(safeConfig.sapCode || '').trim();
  const refNo = String(
    handover.ref_no || handover.handover_ref || handover.case_no || handover.reference_no || 'HO-PENDING'
  );
  const versionNo = Number(docMeta.version_no ?? latestDoc.version_no ?? handover.version_no ?? 1) || 1;
  const level = normalizeLevel(
    handover.level || handover.handover_level || handover.target_role || handover.role_level
  );
  const status = String(handover.status || handover.approval_status || 'DRAFT').trim().toUpperCase();
  const effectiveDisplay = safeFormatDateTime(
    handover.effective_at || handover.effective_datetime || handover.effective_date || handover.completed_at || handover.handover_date,
    'Pending'
  );
  const accessTransitionStatus = String(
    handover.access_transition_status ||
      handover.access_status ||
      (status === 'COMPLETED' ? 'TRANSFERRED & LOCKED' : 'PENDING HANDOVER COMPLETION')
  ).trim();

  const certificateSha256 = String(
    docMeta.certificate_sha256 ||
      docMeta.document_sha256 ||
      handover.certificate_sha256 ||
      latestDoc.certificate_sha256 ||
      latestDoc.document_sha256 ||
      handover.document_sha256 ||
      ''
  ).trim();
  const shaDisplay = certificateSha256 || 'PENDING_FINAL_LOCK';

  const ackLookup = buildAckLookup(safeDetail.acknowledgements);
  const rawPoints = Array.isArray(safeDetail.points)
    ? safeDetail.points
    : Array.isArray(safeDetail.handoverPoints)
      ? safeDetail.handoverPoints
      : Array.isArray(safeDetail.items)
        ? safeDetail.items
        : [];
  const sortedPoints = sortPointsByCategory(rawPoints.map((pt, idx) => normalizePoint(pt, idx, ackLookup)));
  const counts = computeSummaryCounts(sortedPoints, safeDetail.summary || safeDetail.totals);

  const authorityTransfers = Array.isArray(safeDetail.authorityTransfers)
    ? safeDetail.authorityTransfers
    : Array.isArray(safeDetail.authorities)
      ? safeDetail.authorities
      : Array.isArray(safeDetail.delegatedAuthorities)
        ? safeDetail.delegatedAuthorities
        : [];

  const parties = resolveParticipants(
    handover,
    safeDetail.participants,
    safeDetail.onboarding,
    safeDetail.approvals
  );

  const hasDiscrepancies = Boolean(
    handover.has_discrepancies || counts.discrepancies > 0
  );
  const overallRemarks = String(
    handover.overall_remarks || handover.outgoing_remarks || handover.remarks || handover.scope_summary || ''
  ).trim();
  const nhaRemarks = String(
    handover.nha_remarks || handover.final_nha_remarks || handover.nha_directions || handover.approving_authority_directions || ''
  ).trim();
  const incomingRemarks = String(handover.incoming_remarks || handover.ack_remarks || '').trim();
  const generatedAtIst = formatIstDateTime(docMeta.generated_at || new Date());

  return `
    <div class="print-sheet ho-cert-root">
      <style>
        @page { size: A4 portrait; margin: 14mm 12mm; }
        .ho-cert-root {
          background: #fff;
          color: #000;
          font-family: Arial, Helvetica, sans-serif;
          font-size: 9.5pt;
          line-height: 1.4;
          font-variant-numeric: tabular-nums;
        }
        .ho-cert-root * { box-sizing: border-box; color: #000; }
        .ho-tabular { font-variant-numeric: tabular-nums; }
        .ho-mono { font-family: "Courier New", Courier, monospace; }
        .ho-muted { font-size: 8pt; color: #111; }
        .ho-page-break { page-break-before: always; break-before: page; }
        .ho-block { break-inside: avoid; page-break-inside: avoid; margin-bottom: 10px; }
        .ho-masthead {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
          border-bottom: 2px solid #000;
          padding-bottom: 8px;
          margin-bottom: 10px;
        }
        .ho-masthead-left { display: flex; align-items: center; gap: 10px; }
        .ho-agency-line { font-size: 10pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
        .ho-sub-agency { font-size: 8.5pt; margin-top: 1px; }
        .ho-doc-title { margin: 3px 0 0; font-size: 13.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.03em; }
        .ho-ver-badge {
          display: inline-block;
          border: 1.5px solid #000;
          padding: 2px 7px;
          font-size: 9pt;
          font-weight: 800;
          text-transform: uppercase;
        }
        .ho-masthead-right { text-align: right; font-size: 8.8pt; line-height: 1.45; }
        .ho-sec-title {
          font-size: 10pt;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          border-bottom: 1.5px solid #111;
          padding-bottom: 3px;
          margin: 10px 0 6px;
        }
        .ho-sub-head { font-size: 9.2pt; margin: 6px 0 3px; }
        .ho-meta-line { font-size: 8.5pt; margin-bottom: 5px; }
        .ho-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 8.8pt;
          background: #fff;
        }
        .ho-table thead { display: table-header-group; }
        .ho-table tr { break-inside: avoid; page-break-inside: avoid; }
        .ho-table th,
        .ho-table td {
          border: 1px solid #111;
          padding: 5px 6px;
          vertical-align: top;
          text-align: left;
          background: #fff;
        }
        .ho-table th { font-weight: 800; text-transform: uppercase; font-size: 8pt; border-bottom: 1.5px solid #000; }
        .ho-empty-cell { text-align: center !important; padding: 8px !important; font-style: italic; }
        .ho-counter-grid {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          border: 1px solid #111;
          margin: 8px 0 10px;
        }
        .ho-counter-cell {
          border-right: 1px solid #111;
          padding: 6px 5px;
          text-align: center;
        }
        .ho-counter-cell:last-child { border-right: none; }
        .ho-counter-val { font-size: 13pt; font-weight: 800; line-height: 1.2; }
        .ho-counter-lbl { font-size: 7.5pt; font-weight: 700; text-transform: uppercase; margin-top: 3px; }
        .ho-note-box {
          border: 1px solid #111;
          padding: 6px 8px;
          margin: 6px 0;
          font-size: 8.8pt;
          background: #fff;
        }
        .ho-discrepancy-notice {
          border: 2px solid #000;
          padding: 7px 9px;
          margin: 8px 0;
          font-size: 9pt;
          background: #fff;
        }
        .ho-tag {
          display: inline-block;
          border: 1px solid #111;
          padding: 0 4px;
          font-size: 7.5pt;
          font-weight: 800;
          text-transform: uppercase;
        }
        .ho-repeat-strip {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1.5px solid #000;
          padding-bottom: 4px;
          margin-bottom: 8px;
          font-size: 8.5pt;
        }
        .ho-page-footer {
          display: flex;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 6px;
          border-top: 1px solid #111;
          padding-top: 5px;
          margin-top: 12px;
          font-size: 8pt;
        }
        .ho-sig-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
          margin-top: 10px;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .ho-sig-box {
          border: 1px solid #111;
          padding: 8px 10px;
          break-inside: avoid;
          page-break-inside: avoid;
          font-size: 8.6pt;
        }
        .ho-sig-title {
          font-weight: 800;
          text-transform: uppercase;
          border-bottom: 1px solid #111;
          padding-bottom: 3px;
          margin-bottom: 5px;
          font-size: 8.3pt;
        }
        .ho-sig-space { height: 76px; min-height: 72px; }
        .ho-sig-meta { border-top: 1px solid #111; padding-top: 4px; font-size: 8.2pt; line-height: 1.4; }
        .ho-final-footer {
          border: 1.5px solid #000;
          padding: 8px 10px;
          margin-top: 12px;
          font-size: 8.4pt;
          line-height: 1.5;
        }
      </style>

      <!-- ================================================================ -->
      <!-- PAGE 1 — EXECUTIVE CERTIFICATE SUMMARY                           -->
      <!-- ================================================================ -->
      <section class="ho-page-1">
        <div class="ho-masthead">
          <div class="ho-masthead-left">
            <div>${vitaranPrintEmblemSvg(40)}</div>
            <div>
              <div class="ho-agency-line">${escapeHtml(agencyName)}</div>
              <div class="ho-sub-agency">Central Distribution Hub &bull; Indane LPG Distributorship</div>
              <h1 class="ho-doc-title">HANDING / TAKING OVER CERTIFICATE</h1>
            </div>
          </div>
          <div class="ho-masthead-right ho-tabular">
            <span class="ho-ver-badge">v${escapeHtml(String(versionNo))}</span><br/>
            <strong>Ref No.:</strong> ${escapeHtml(refNo)}<br/>
            <strong>Level:</strong> ${escapeHtml(level)}<br/>
            <strong>Status:</strong> ${escapeHtml(status)}
          </div>
        </div>

        <table class="ho-table ho-block">
          <tbody>
            <tr>
              <th style="width:22%;">Ref No.</th>
              <td style="width:28%;" class="ho-tabular"><strong>${escapeHtml(refNo)}</strong></td>
              <th style="width:22%;">Handover Level</th>
              <td style="width:28%;"><strong>${escapeHtml(level)}</strong></td>
            </tr>
            <tr>
              <th>Certificate Status</th>
              <td><strong>${escapeHtml(status)}</strong></td>
              <th>Effective Date / Time</th>
              <td class="ho-tabular">${effectiveDisplay}</td>
            </tr>
            <tr>
              <th>Access Transition Status</th>
              <td colspan="3"><strong>${escapeHtml(accessTransitionStatus)}</strong></td>
            </tr>
          </tbody>
        </table>

        <h2 class="ho-sec-title">1. Parties &amp; Chain of Accountability</h2>
        <table class="ho-table ho-block">
          <thead>
            <tr>
              <th style="width:28%;">Capacity / Party</th>
              <th style="width:38%;">Name &amp; Role</th>
              <th>Verification / Command Note</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Outgoing Officer</strong></td>
              <td>${formatPartyCell(parties.outgoingName, parties.outgoingRole)}</td>
              <td>Handing over scoped charge, registers, and operational continuity.</td>
            </tr>
            <tr>
              <td><strong>Incoming Officer</strong></td>
              <td>${formatPartyCell(parties.incomingName, parties.incomingRole)}</td>
              <td>Taking over scoped charge subject to point-wise acknowledgements.</td>
            </tr>
            <tr>
              <td><strong>Approving Next Higher Authority</strong></td>
              <td>${formatPartyCell(parties.nhaName, parties.nhaRole)}</td>
              <td>Independent approval authority for scope, delegated powers &amp; final lock.</td>
            </tr>
            <tr>
              <td>
                <strong>Onboarding Conductor &amp; Timestamp</strong>
                ${level === 'AGENCY_HEAD' ? '<br/><span class="ho-tag">MANDATORY FOR Agency Head HANDOVER</span>' : ''}
              </td>
              <td>
                ${formatPartyCell(parties.conductorName, parties.conductorRole || (level === 'AGENCY_HEAD' ? 'Outgoing Agency Head / Platform Admin' : ''), 'Pending Onboarding')}
                <br/><span class="ho-muted ho-tabular">Timestamp: ${parties.onboardingAt ? safeFormatDateTime(parties.onboardingAt) : 'Pending'}</span>
              </td>
              <td>Onboarding verified separately; onboarding alone does not grant approval.</td>
            </tr>
          </tbody>
        </table>

        <h2 class="ho-sec-title">2. Handover Scope Counter Summary</h2>
        <div class="ho-counter-grid ho-block">
          <div class="ho-counter-cell">
            <div class="ho-counter-val">${counts.total}</div>
            <div class="ho-counter-lbl">Total Current Scoped Points</div>
          </div>
          <div class="ho-counter-cell">
            <div class="ho-counter-val">${counts.selected}</div>
            <div class="ho-counter-lbl">Selected for Handover</div>
          </div>
          <div class="ho-counter-cell">
            <div class="ho-counter-val">${counts.excluded}</div>
            <div class="ho-counter-lbl">Excluded / Reassigned Separately</div>
          </div>
          <div class="ho-counter-cell">
            <div class="ho-counter-val">${counts.outstanding}</div>
            <div class="ho-counter-lbl">Outstanding / Special Attention</div>
          </div>
          <div class="ho-counter-cell">
            <div class="ho-counter-val">${counts.manual}</div>
            <div class="ho-counter-lbl">Newly Added Manual Points</div>
          </div>
        </div>

        <h2 class="ho-sec-title">3. Formal Remarks &amp; Discrepancy Status</h2>
        <div class="ho-block">
          <div class="ho-note-box">
            <strong>Overall Remarks:</strong> ${safeText(overallRemarks, 'No overall remarks recorded.')}
          </div>
          <div class="ho-note-box">
            <strong>NHA Remarks:</strong> ${safeText(nhaRemarks, 'Pending or no additional NHA remarks.')}
          </div>
          <div class="ho-note-box">
            <strong>Incoming Remarks:</strong> ${safeText(incomingRemarks, 'Pending or no additional incoming remarks.')}
          </div>
          ${
            hasDiscrepancies
              ? `<div class="ho-discrepancy-notice">
                  <strong>DISCREPANCY NOTICE:</strong> ${counts.discrepancies} point(s) / matter(s) carry flagged discrepancies or qualified acknowledgements. Refer to the Detailed Handover Point Register and Annexure E for full recorded particulars.
                </div>`
              : ''
          }
        </div>

        ${buildPageFooter(refNo, versionNo, 'Page 1', shaDisplay)}
      </section>

      <!-- ================================================================ -->
      <!-- PAGE 2+ — DETAILED HANDOVER POINT REGISTER                       -->
      <!-- ================================================================ -->
      <div class="ho-page-break"></div>
      <section class="ho-page-register">
        ${buildRepeatingStrip(agencyName, refNo, versionNo, level, 'Detailed Handover Point Register')}
        <h2 class="ho-sec-title">4. Detailed Handover Point Register (${sortedPoints.length} Points)</h2>

        <table class="ho-table">
          <thead>
            <tr>
              <th style="width:40px;">S No.</th>
              <th style="width:32%;">Responsibility / Point (Cat, Ref, Title &amp; Description)</th>
              <th style="width:14%;">Current Status</th>
              <th style="width:26%;">Action / Remarks (Disposition, Recipient &amp; Note)</th>
              <th style="width:21%;">Incoming Acknowledgement</th>
            </tr>
          </thead>
          <tbody>
            ${
              sortedPoints.length
                ? sortedPoints
                    .map((p, idx) => {
                      const tags = [];
                      if (p.isManual) tags.push('(Manual)');
                      if (p.discrepancyFlagged) tags.push('[DISCREPANCY FLAGGED]');

                      const actionParts = [`<strong>${escapeHtml(p.disposition)}</strong>`];
                      if (p.recipient) actionParts.push(`Recipient: ${escapeHtml(p.recipient)}`);
                      if (p.exclusionReason) actionParts.push(`<strong>Exclusion Reason:</strong> ${escapeHtml(p.exclusionReason)}`);
                      if (p.actionRemarks) actionParts.push(`Note: ${escapeHtml(p.actionRemarks)}`);

                      let ackHtml = 'Pending Acknowledgement';
                      if (p.discrepancyFlagged) {
                        ackHtml = `<strong>[DISCREPANCY FLAGGED]</strong><br/><span class="ho-muted">${escapeHtml(p.ackStatus)}</span>${p.discrepancyNote ? `<br/>${escapeHtml(p.discrepancyNote)}` : ''}`;
                      } else if (p.isAcknowledged) {
                        ackHtml = `<strong>ACKNOWLEDGED</strong>${p.ackAt ? `<br/><span class="ho-muted ho-tabular">${safeFormatDateTime(p.ackAt)}</span>` : ''}${p.incomingRemarks ? `<br/><span class="ho-muted">${escapeHtml(p.incomingRemarks)}</span>` : ''}`;
                      } else if (p.isExcluded) {
                        ackHtml = 'Excluded / Not Transferred';
                      }

                      return `
                        <tr>
                          <td class="ho-tabular">${idx + 1}</td>
                          <td>
                            <div class="ho-muted"><strong>Cat ${escapeHtml(p.categoryCode)}</strong> &middot; <strong>${escapeHtml(p.pointRef)}</strong>${tags.length ? ` &middot; <strong>${escapeHtml(tags.join(' '))}</strong>` : ''}</div>
                            <div style="font-weight:700;margin-top:2px;">${escapeHtml(p.title)}</div>
                            ${p.description ? `<div class="ho-muted" style="margin-top:2px;">${escapeHtml(p.description)}</div>` : ''}
                          </td>
                          <td>
                            <strong>${escapeHtml(p.currentStatus.toUpperCase())}</strong>
                            ${p.statusDrifted && p.snapshotStatus ? `<br/><span class="ho-muted">Snapshot: ${escapeHtml(p.snapshotStatus)}</span>` : ''}
                          </td>
                          <td>${actionParts.join('<br/>')}</td>
                          <td>${ackHtml}</td>
                        </tr>
                      `;
                    })
                    .join('')
                : `<tr><td colspan="5" class="ho-empty-cell">No handover points recorded for this certificate.</td></tr>`
            }
          </tbody>
        </table>

        ${buildPageFooter(refNo, versionNo, 'Page 2+ (Register)', shaDisplay)}
      </section>

      <!-- ================================================================ -->
      <!-- ANNEXURES A–F                                                    -->
      <!-- ================================================================ -->
      <div class="ho-page-break"></div>
      <section class="ho-page-annexures">
        ${buildRepeatingStrip(agencyName, refNo, versionNo, level, 'Annexures A–F')}
        ${renderAnnexureA(sortedPoints)}
        ${renderAnnexureB(sortedPoints, safeDetail.snapshots, safeDetail)}
        ${renderAnnexureC(authorityTransfers)}
        ${renderAnnexureD(sortedPoints)}
        ${renderAnnexureE(sortedPoints)}
        ${renderAnnexureF(handover, safeDetail.onboarding, documents, parties, level)}
        ${buildPageFooter(refNo, versionNo, 'Annexures A–F', shaDisplay)}
      </section>

      <!-- ================================================================ -->
      <!-- FINAL SIGNATURE BLOCK & VERIFICATION FOOTER                      -->
      <!-- ================================================================ -->
      <div class="ho-page-break"></div>
      <section class="ho-page-signatures">
        ${buildRepeatingStrip(agencyName, refNo, versionNo, level, 'Certification & 4-Party Signatures')}
        <h2 class="ho-sec-title">5. Formal Certification &amp; Physical Signature Block</h2>

        <div class="ho-block ho-note-box">
          Certified that operational charge, scoped responsibilities, pending matters, delegated powers, and physical assets/records of <strong>${escapeHtml(agencyName)}</strong> at <strong>${escapeHtml(level)}</strong> level under Reference <strong>${escapeHtml(refNo)}</strong> (<strong>v${escapeHtml(String(versionNo))}</strong>) have been formally handed over and taken over as recorded in this certificate and Annexures A&ndash;F.
        </div>

        <div class="ho-sig-grid">
          <div class="ho-sig-box">
            <div class="ho-sig-title">1. Outgoing Officer (Handing Over Charge)</div>
            <div class="ho-sig-space"></div>
            <div class="ho-sig-meta">
              <strong>Name:</strong> ${safeText(parties.outgoingName, '______________________')}<br/>
              <strong>Role:</strong> ${safeText(formatRoleDisplay(parties.outgoingRole), 'Outgoing Officer')}<br/>
              <strong>Date / Time:</strong> ${handover.submitted_at ? safeFormatDateTime(handover.submitted_at) : '______________________'}
            </div>
          </div>

          <div class="ho-sig-box">
            <div class="ho-sig-title">2. Incoming Officer (Taking Over Charge)</div>
            <div class="ho-sig-space"></div>
            <div class="ho-sig-meta">
              <strong>Name:</strong> ${safeText(parties.incomingName, '______________________')}<br/>
              <strong>Role:</strong> ${safeText(formatRoleDisplay(parties.incomingRole), 'Incoming Officer')}<br/>
              <strong>Date / Time:</strong> ${handover.incoming_acknowledged_at ? safeFormatDateTime(handover.incoming_acknowledged_at) : '______________________'}
            </div>
          </div>

          <div class="ho-sig-box">
            <div class="ho-sig-title">3. Onboarding Conductor (Outgoing Agency Head / Platform Admin &mdash; when applicable)</div>
            <div class="ho-sig-space"></div>
            <div class="ho-sig-meta">
              <strong>Name:</strong> ${safeText(parties.conductorName, '______________________')}<br/>
              <strong>Role:</strong> ${safeText(formatRoleDisplay(parties.conductorRole), 'Outgoing Agency Head / Platform Admin')}<br/>
              <strong>Date / Time:</strong> ${parties.onboardingAt ? safeFormatDateTime(parties.onboardingAt) : '______________________'}
            </div>
          </div>

          <div class="ho-sig-box">
            <div class="ho-sig-title">4. Approving Next Higher Authority</div>
            <div class="ho-sig-space"></div>
            <div class="ho-sig-meta">
              <strong>Name:</strong> ${safeText(parties.nhaName, '______________________')}<br/>
              <strong>Role:</strong> ${safeText(formatRoleDisplay(parties.nhaRole), 'Next Higher Authority')}<br/>
              <strong>Date / Time:</strong> ${handover.completed_at || handover.approved_at ? safeFormatDateTime(handover.completed_at || handover.approved_at) : '______________________'}
            </div>
          </div>
        </div>

        <div class="ho-final-footer ho-block ho-tabular">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;border-bottom:1px solid #111;padding-bottom:4px;margin-bottom:4px;">
            <span><strong>Document Ref:</strong> ${escapeHtml(refNo)}</span>
            <span><strong>Version:</strong> v${escapeHtml(String(versionNo))}</span>
            <span><strong>Generated IST Timestamp:</strong> ${escapeHtml(generatedAtIst)}</span>
          </div>
          <div><strong>Certificate SHA-256:</strong> <span class="ho-mono" style="word-break:break-all;">${escapeHtml(shaDisplay)}</span></div>
          <div style="margin-top:4px;font-weight:800;text-align:center;border-top:1px solid #111;padding-top:4px;">
            End of Certificate &mdash; Page Final
          </div>
        </div>
      </section>
    </div>
  `;
}

export function buildHandoverCertificateHtml(detail = {}, config = {}, docMeta = {}) {
  const merged = detail && typeof detail === 'object' ? { ...detail, _docMeta: docMeta } : { _docMeta: docMeta };
  return buildHandoverCertificatePrintHtml(merged, config);
}
