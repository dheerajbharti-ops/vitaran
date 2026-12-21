// ============================================================================
// /handover — BAY 07 CHARGE HANDOVER & TAKEOVER (SIGNAL WAYFINDING PROTOTYPE B)
// Guided 8-step charge continuity workflow across Manager, Supervisor & Agency Head levels,
// separate Next Higher Authority approval, formal onboarding, incoming point
// acknowledgement, immutable A4 certificates & append-only formal amendments.
// ============================================================================
import {
  handoverService,
  HANDOVER_LEVELS,
  HANDOVER_LEVEL_LABELS,
  HANDOVER_STATUSES,
  HANDOVER_STATUS_LABELS,
  HANDOVER_CATEGORIES,
  TRANSFER_GROUPS,
  AUTHORITY_ACTIONS,
  ONBOARDING_CHECKLIST_ITEMS,
} from '../lib/handoverService.js';
import { buildHandoverCertificatePrintHtml } from '../components/handoverPrint.js';
import { api } from '../lib/api.js';
import { compressUploadIfImage } from '../lib/imageCompress.js';
import {
  escapeHtml,
  formatIstDateTime,
  getIstToday,
  sanitizeImageSrc,
} from '../lib/crypto.js';
import { getActiveViewRole, ROLE_META, userHasRole } from '../data/areas.js';
import { setTopbarTitle } from '../components/flowKit.js';
import {
  openModal,
  closeModal,
  showToast,
  triggerPrint,
  printBtnLabel,
} from '../components/layout.js';
import {
  renderPageHeader,
  renderSummaryBar,
  renderAttentionStrip,
  bindAttentionStrip,
  renderSubSegmentBar,
} from '../components/flowKit.js';
import { icon } from '../components/icons.js';

const CATEGORY_LABEL_MAP = Array.isArray(HANDOVER_CATEGORIES)
  ? Object.fromEntries(HANDOVER_CATEGORIES.map((c) => [c.code, `${c.code}. ${c.label}`]))
  : HANDOVER_CATEGORIES;

const POINT_DISPOSITIONS = TRANSFER_GROUPS;
const HANDOVER_READONLY_ROLES = ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];
const INITIATOR_ROLES = ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN'];

const STEP_LABELS = [
  { num: 1, title: 'Initiate' },
  { num: 2, title: 'Select Points (A–J)' },
  { num: 3, title: 'Authorities' },
  { num: 4, title: 'Submit Review' },
  { num: 5, title: 'Agency Head Onboarding (if Agency Head)' },
  { num: 6, title: 'NHA Approval' },
  { num: 7, title: 'Incoming Ack' },
  { num: 8, title: 'Finalize & Print v1+' },
];

const AUTHORITY_ACTION_LABELS = {
  [AUTHORITY_ACTIONS.CONTINUE]: 'Continue Existing',
  [AUTHORITY_ACTIONS.MODIFY]: 'Modify Scope / Limit',
  [AUTHORITY_ACTIONS.WITHDRAW]: 'Withdraw Authority',
  [AUTHORITY_ACTIONS.ASSIGN_NEW]: 'Assign New Holder',
  [AUTHORITY_ACTIONS.RETAIN_PENDING]: 'Retain Pending',
};

const GROUP_LABELS = {
  [POINT_DISPOSITIONS.HANDOVER]: 'To be handed over',
  [POINT_DISPOSITIONS.RETAIN_OR_REASSIGN]: 'To be retained or reassigned separately',
  [POINT_DISPOSITIONS.OUTSTANDING]: 'Outstanding / requiring special attention',
};

function ensureHandoverStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('vitaran-ho-style')) return;
  const style = document.createElement('style');
  style.id = 'vitaran-ho-style';
  style.textContent = `
    .ho-root, .ho-root * { box-sizing: border-box; }
    .ho-root {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      overflow-x: clip;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .ho-readonly-banner {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 14px 16px;
      background: var(--v-warn-bg);
      color: var(--v-ink-primary);
      border: 1px solid var(--v-warn);
      border-left: 4px solid var(--v-warn);
      border-radius: var(--v-radius);
      font-size: 13.5px;
      line-height: 1.5;
    }
    .ho-notice-banner {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 12px 14px;
      border-radius: var(--v-radius);
      border: 1px solid var(--v-border);
      border-left: 4px solid var(--v-brand-navy);
      background: var(--v-brand-navy-tint);
      color: var(--v-ink-primary);
      font-size: 13px;
      line-height: 1.45;
    }
    .ho-notice-banner.is-warn {
      border-color: var(--v-warn);
      border-left-color: var(--v-warn);
      background: var(--v-warn-bg);
    }
    .ho-notice-banner.is-danger {
      border-color: var(--v-danger);
      border-left-color: var(--v-danger);
      background: var(--v-danger-bg);
    }
    .ho-notice-banner.is-ok {
      border-color: var(--v-ok);
      border-left-color: var(--v-ok);
      background: var(--v-ok-bg);
    }
    .ho-summary-5 .v-summary-bar {
      grid-template-columns: repeat(5, minmax(0, 1fr));
      margin-bottom: 0;
    }
    @media (max-width: 1023px) {
      .ho-summary-5 .v-summary-bar {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    @media (max-width: 639px) {
      .ho-summary-5 .v-summary-bar {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .ho-summary-5 .v-summary-cell {
        border-bottom: 1px solid var(--v-border);
      }
    }
    .ho-queue-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .ho-level-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .ho-case-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ho-case-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      background: var(--v-bg-surface);
      border: 1px solid var(--v-border);
      border-left: 4px solid var(--v-border-control);
      border-radius: var(--v-radius);
    }
    .ho-case-row.is-selected {
      border-color: var(--v-brand-navy);
      border-left: 4px solid var(--v-accent-lpg);
      background: var(--v-brand-navy-tint);
    }
    .ho-case-row-main {
      min-width: 0;
      flex: 1 1 320px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ho-case-row-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .ho-ref-code {
      font-family: var(--v-font-mono);
      font-size: 13px;
      font-weight: 800;
      padding: 3px 8px;
      border-radius: var(--v-radius);
      background: var(--v-bg-subtle);
      border: 1px solid var(--v-border-control);
      color: var(--v-ink-primary);
    }
    .ho-stepper {
      display: grid;
      grid-template-columns: repeat(8, minmax(0, 1fr));
      gap: 6px;
      margin-top: 8px;
    }
    @media (max-width: 1120px) {
      .ho-stepper { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
    @media (max-width: 639px) {
      .ho-stepper { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .ho-step {
      display: flex;
      align-items: center;
      gap: 7px;
      padding: 8px 9px;
      border: 1px solid var(--v-border);
      border-radius: var(--v-radius);
      background: var(--v-bg-subtle);
      color: var(--v-ink-secondary);
      font-size: 12px;
      font-weight: 600;
      min-width: 0;
    }
    .ho-step.is-done {
      border-color: var(--v-ok);
      background: var(--v-ok-bg);
      color: var(--v-ok-fg);
    }
    .ho-step.is-active {
      border-color: var(--v-accent-lpg);
      background: var(--v-accent-lpg-tint);
      color: var(--v-ink-primary);
      font-weight: 800;
    }
    .ho-step-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      flex-shrink: 0;
      border-radius: var(--v-radius);
      font-family: var(--v-font-mono);
      font-size: 11px;
      font-weight: 800;
      background: var(--v-bg-surface);
      border: 1px solid var(--v-border-control);
      color: var(--v-ink-primary);
    }
    .ho-step.is-done .ho-step-num {
      background: var(--v-ok);
      border-color: var(--v-ok);
      color: #FAF9F6;
    }
    .ho-step.is-active .ho-step-num {
      background: var(--v-accent-lpg-cta);
      border-color: var(--v-accent-lpg-cta);
      color: #FAF9F6;
    }
    .ho-step-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ho-filter-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin: 10px 0;
    }
    .ho-filter-bar .input,
    .ho-filter-bar select.input {
      width: auto;
      min-width: 190px;
      max-width: 100%;
      flex: 1 1 200px;
    }
    .ho-bulk-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      background: var(--v-bg-subtle);
      border: 1px solid var(--v-border);
      border-radius: var(--v-radius);
      margin-bottom: 12px;
    }
    .ho-point-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ho-point-card {
      border: 1px solid var(--v-border);
      border-left: 4px solid var(--v-brand-navy);
      border-radius: var(--v-radius);
      background: var(--v-bg-surface);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ho-point-card.is-excluded {
      border-left-color: var(--v-ink-muted);
      background: var(--v-bg-subtle);
    }
    .ho-point-card.is-outstanding,
    .ho-point-card.has-discrepancy {
      border-left-color: var(--v-danger);
    }
    .ho-point-meta-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px 14px;
      font-size: 12.5px;
      padding-top: 6px;
      border-top: 1px solid var(--v-border);
    }
    @media (max-width: 900px) {
      .ho-point-meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 599px) {
      .ho-point-meta-grid { grid-template-columns: 1fr; }
    }
    .ho-meta-item {
      min-width: 0;
      word-break: break-word;
    }
    .ho-meta-lbl {
      display: block;
      font-family: var(--v-font-mono);
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--v-ink-muted);
    }
    .ho-attach-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-top: 2px;
    }
    .ho-thumb-btn {
      padding: 0;
      border: 1px solid var(--v-border-control);
      border-radius: var(--v-radius);
      background: var(--v-bg-subtle);
      cursor: pointer;
      overflow: hidden;
      width: 54px;
      height: 54px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .ho-thumb-btn img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .ho-auth-card {
      border: 1px solid var(--v-border);
      border-radius: var(--v-radius);
      padding: 12px 14px;
      background: var(--v-bg-surface);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ho-form-grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    @media (max-width: 639px) {
      .ho-form-grid-2 { grid-template-columns: 1fr; }
      .ho-case-row-actions .btn,
      .ho-bulk-bar .btn { width: 100%; }
    }
    .ho-check-row {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--v-border);
      border-radius: var(--v-radius);
      background: var(--v-bg-surface);
      cursor: pointer;
      min-height: 44px;
    }
    .ho-check-row input[type="checkbox"] {
      width: 20px;
      height: 20px;
      margin-top: 2px;
      flex-shrink: 0;
      accent-color: var(--v-brand-navy);
    }
    .ho-ack-row {
      border: 1px solid var(--v-border);
      border-radius: var(--v-radius);
      padding: 12px 14px;
      background: var(--v-bg-surface);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ho-audit-item {
      padding: 10px 12px;
      border-left: 3px solid var(--v-brand-navy);
      background: var(--v-bg-subtle);
      border-radius: var(--v-radius);
      font-size: 13px;
    }
    .ho-cert-iframe {
      width: 100%;
      min-height: 70vh;
      border: 1px solid var(--v-border-control);
      border-radius: var(--v-radius);
      background: #ffffff;
    }
    .ho-file-input-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      pointer-events: none;
    }
    .ho-sha-box {
      font-family: var(--v-font-mono);
      font-size: 12px;
      word-break: break-all;
      padding: 8px 10px;
      background: var(--v-bg-subtle);
      border: 1px solid var(--v-border);
      border-radius: var(--v-radius);
    }
  `;
  document.head.appendChild(style);
}

function getRoleLabel(roleCode) {
  const code = String(roleCode || '').trim().toUpperCase();
  if (!code) return 'Staff';
  if (code === 'SUPERADMIN') return 'Platform Admin';
  return ROLE_META[code]?.short || ROLE_META[code]?.label || code;
}

function formatPartyName(name, roleHint = '') {
  const raw = String(name || '').trim();
  const r = String(roleHint || '').trim().toUpperCase();
  if (!raw) return r ? getRoleLabel(r) : '—';
  if (raw.toLowerCase() === 'system administrator' || r === 'SUPERADMIN') return 'Platform Admin';
  return raw;
}

function getStatusBadgeClass(status) {
  const s = String(status || '').toUpperCase();
  if (s === HANDOVER_STATUSES.COMPLETED || s === HANDOVER_STATUSES.APPROVED) return 'badge-green';
  if (s === HANDOVER_STATUSES.CANCELLED) return 'badge-red';
  if (
    s === HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION ||
    s === HANDOVER_STATUSES.AWAITING_REVIEW ||
    s === HANDOVER_STATUSES.AWAITING_APPROVAL ||
    s === HANDOVER_STATUSES.ONBOARDING_PENDING ||
    s === HANDOVER_STATUSES.AWAITING_INCOMING_ACK
  ) {
    return 'badge-amber';
  }
  return 'badge-slate';
}

function getStatusLabel(status) {
  const s = String(status || '').toUpperCase();
  return HANDOVER_STATUS_LABELS[s] || s.replace(/_/g, ' ') || 'Draft';
}

function getMatterBadgeClass(stateCode) {
  const s = String(stateCode || '').toUpperCase();
  if (s === 'UNRESOLVED' || s === 'CRITICAL' || s === 'OVERDUE') return 'badge-red';
  if (s === 'PENDING' || s === 'OPEN') return 'badge-amber';
  if (s === 'RETAINED') return 'badge-slate';
  return 'badge-green';
}

function toDatetimeLocalValue(isoVal) {
  try {
    const d = isoVal ? new Date(isoVal) : new Date();
    if (Number.isNaN(d.getTime())) return `${getIstToday()}T09:00`;
    const istMs = d.getTime() + 330 * 60000;
    const ist = new Date(istMs);
    return ist.toISOString().slice(0, 16);
  } catch {
    return `${getIstToday()}T09:00`;
  }
}

function fromDatetimeLocalToIso(localStr) {
  const raw = String(localStr || '').trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) {
    return `${raw.slice(0, 16)}:00+05:30`;
  }
  return raw;
}

function computeActiveStep(detail) {
  const c = detail?.caseRecord;
  if (!c) return 1;
  const s = String(c.status || '').toUpperCase();
  if (s === HANDOVER_STATUSES.COMPLETED || s === HANDOVER_STATUSES.APPROVED) return 8;
  if (s === HANDOVER_STATUSES.AWAITING_APPROVAL) return 8;
  if (s === HANDOVER_STATUSES.AWAITING_INCOMING_ACK) return 7;
  if (s === HANDOVER_STATUSES.ONBOARDING_PENDING) return 5;
  if (s === HANDOVER_STATUSES.AWAITING_REVIEW) return 6;
  if (s === HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION) return 2;
  const hasAuthProposals = (detail?.authorityTransfers || []).some(
    (a) => a.proposed_action && a.proposed_action !== AUTHORITY_ACTIONS.CONTINUE
  );
  if (hasAuthProposals) return 3;
  return 2;
}

function computeSummaryCounts(detail) {
  const pts = Array.isArray(detail?.points) ? detail.points : [];
  const s = detail?.summary || {};
  const totalCurrent = s.totalCurrent ?? s.totalPoints ?? pts.length;
  const selectedForHandover =
    s.selectedForHandover ??
    pts.filter((p) => p.transfer_group === POINT_DISPOSITIONS.HANDOVER).length;
  const excludedOrReassigned =
    s.excludedOrReassigned ??
    pts.filter(
      (p) => p.transfer_group === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN || p.transfer_group === 'EXCLUDED'
    ).length;
  const outstandingAttention =
    s.outstandingAttention ??
    s.outstandingMatters ??
    pts.filter(
      (p) =>
        p.transfer_group === POINT_DISPOSITIONS.OUTSTANDING ||
        p.matter_state === 'UNRESOLVED' ||
        Boolean(p.discrepancy_flag)
    ).length;
  const newlyAdded =
    s.newlyAdded ??
    s.newlyAddedPoints ??
    pts.filter((p) => Boolean(p.is_newly_added || p.source_origin === 'MANUAL')).length;
  return {
    totalCurrent,
    selectedForHandover,
    excludedOrReassigned,
    outstandingAttention,
    newlyAdded,
  };
}

function hasCaseDiscrepancies(detail) {
  const c = detail?.caseRecord;
  const pts = Array.isArray(detail?.points) ? detail.points : [];
  const acks = Array.isArray(detail?.acknowledgements) ? detail.acknowledgements : [];
  return Boolean(
    c?.has_discrepancies ||
      detail?.summary?.qualifiedDiscrepancyCount > 0 ||
      pts.some((p) => Boolean(p.discrepancy_flag)) ||
      acks.some((a) => a.ack_status === 'QUALIFIED_WITH_DISCREPANCY')
  );
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file attachment.'));
    reader.readAsDataURL(file);
  });
}

async function prepareAttachmentRecord(file) {
  if (!file) throw new Error('No file selected.');
  const { file: outFile, compressed, sizeKb, dataUrl } = await compressUploadIfImage(file, 'HANDOVER');
  const resolvedUrl = dataUrl || (await readFileAsDataUrl(outFile));
  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(outFile?.name || file.name || 'attachment').slice(0, 120),
    mime: String(outFile?.type || file.type || 'application/octet-stream'),
    size_kb: sizeKb || Math.max(1, Math.round((outFile?.size || file.size || 0) / 1024)),
    compressed: Boolean(compressed),
    data_url: resolvedUrl,
    uploaded_at: new Date().toISOString(),
  };
}

function matchesGroup(pt, groupKey) {
  if (groupKey === 'ALL') return true;
  if (groupKey === POINT_DISPOSITIONS.HANDOVER) {
    return pt.transfer_group === POINT_DISPOSITIONS.HANDOVER;
  }
  if (groupKey === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN) {
    return pt.transfer_group === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN || pt.transfer_group === 'EXCLUDED';
  }
  if (groupKey === POINT_DISPOSITIONS.OUTSTANDING) {
    return (
      pt.transfer_group === POINT_DISPOSITIONS.OUTSTANDING ||
      pt.matter_state === 'UNRESOLVED' ||
      Boolean(pt.discrepancy_flag)
    );
  }
  return pt.transfer_group === groupKey;
}

export async function renderHandoverView(root, user, onNavigate) {
  ensureHandoverStyles();

  const activeViewRole = String(getActiveViewRole(user) || user?.role || '').trim().toUpperCase();
  const isExecViewer =
    HANDOVER_READONLY_ROLES.includes(activeViewRole) ||
    Boolean(ROLE_META[activeViewRole]?.isExecutiveViewer);
  const canInitiate =
    !isExecViewer &&
    (INITIATOR_ROLES.includes(activeViewRole) || userHasRole(user, INITIATOR_ROLES));
  const myId = String(user?.user_id || '').trim();

  let defaultLevel = HANDOVER_LEVELS.MANAGER;
  if (activeViewRole === 'AGENCY_HEAD' || activeViewRole === 'SUPERADMIN') defaultLevel = HANDOVER_LEVELS.AGENCY_HEAD;
  else if (activeViewRole === 'SHIFT_SUPERVISOR') defaultLevel = HANDOVER_LEVELS.Supervisor;

  const state = {
    cases: [],
    activeCaseId: null,
    activeDetail: null,
    queueTab: 'action',
    levelFilter: 'ALL',
    groupFilter: 'ALL',
    categoryFilter: 'ALL',
    searchQuery: '',
    selectedPointIds: new Set(),
    participantsByLevel: {},
    config: null,
    authorityDrafts: {},
    onboardingDraft: {
      conductorRole: '',
      checked: {},
      notes: '',
    },
    ackDrafts: {},
    attachmentOverrides: {},
    pendingAttachPointId: null,
    defaultLevel,
    busy: false,
  };

  function isUserOutgoing(c) {
    return Boolean(myId && c?.outgoing_user_id && String(c.outgoing_user_id) === myId);
  }

  function isUserIncoming(c) {
    return Boolean(myId && c?.incoming_user_id && String(c.incoming_user_id) === myId);
  }

  function isEligibleNha(c) {
    if (!c || isExecViewer) return false;
    if (isUserOutgoing(c)) return false;
    const req = String(c.next_higher_authority_role || '').toUpperCase();
    if (!req) return false;
    return activeViewRole === req;
  }

  function canUserEditDraft(c) {
    if (!c || isExecViewer || c.locked_at) return false;
    const s = String(c.status || '').toUpperCase();
    if (s !== HANDOVER_STATUSES.DRAFT && s !== HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION) {
      return false;
    }
    return isUserOutgoing(c) || canInitiate;
  }

  function getAuthorizedConductorsForCase(c) {
    const lv = String(c?.handover_level || '').toUpperCase();
    if (lv === HANDOVER_LEVELS.AGENCY_HEAD) {
      const list = [];
      if (isUserOutgoing(c)) {
        list.push({ role: 'OUTGOING_HEAD', label: `${formatPartyName(c.outgoing_name)} (Outgoing Agency Head)` });
      }
      if (activeViewRole === 'SUPERADMIN') {
        list.push({ role: 'SUPERADMIN', label: 'Platform Admin (SUPERADMIN)' });
      }
      return list;
    }
    if (lv === HANDOVER_LEVELS.MANAGER) {
      const list = [];
      if (isUserOutgoing(c) || activeViewRole === 'SUPERADMIN') {
        list.push({ role: 'OUTGOING_MANAGER', label: `${formatPartyName(c.outgoing_name)} (Outgoing Manager)` });
      }
      if (activeViewRole === 'AGENCY_HEAD' || activeViewRole === 'SUPERADMIN') {
        list.push({ role: 'AGENCY_HEAD', label: 'Agency Head (Agency Head)' });
      }
      return list;
    }
    const list = [];
    if (isUserOutgoing(c) || activeViewRole === 'SUPERADMIN') {
      list.push({ role: 'OUTGOING_SUP', label: `${formatPartyName(c.outgoing_name)} (Outgoing Supervisor)` });
    }
    if (activeViewRole === 'OPS_MANAGER' || activeViewRole === 'SUPERADMIN') {
      list.push({ role: 'OPS_MANAGER', label: 'Manager (OPS_MANAGER)' });
    }
    if (activeViewRole === 'AGENCY_HEAD') {
      list.push({ role: 'AGENCY_HEAD', label: 'Agency Head (Agency Head)' });
    }
    return list;
  }

  function syncDraftsFromDetail(detail) {
    const c = detail?.caseRecord;
    state.authorityDrafts = {};
    (detail?.authorityTransfers || []).forEach((a) => {
      state.authorityDrafts[a.authority_transfer_id] = {
        proposed_action: a.proposed_action || AUTHORITY_ACTIONS.CONTINUE,
        proposed_receiver_user_id: a.proposed_receiver_user_id || c?.incoming_user_id || '',
        proposed_modification_note: a.proposed_modification_note || '',
        approved_action: a.approved_action || a.proposed_action || AUTHORITY_ACTIONS.CONTINUE,
        approved_receiver_user_id:
          a.approved_receiver_user_id || a.proposed_receiver_user_id || c?.incoming_user_id || '',
        nha_note: a.nha_note || '',
      };
    });

    state.ackDrafts = {};
    const ackMap = new Map((detail?.acknowledgements || []).map((a) => [a.point_id, a]));
    (detail?.points || []).forEach((p) => {
      const existing = p.acknowledgement || ackMap.get(p.point_id);
      state.ackDrafts[p.point_id] = {
        ack_status: existing?.ack_status === 'QUALIFIED_WITH_DISCREPANCY' ? 'QUALIFIED_WITH_DISCREPANCY' : 'ACCEPTED',
        qualification_note: existing?.qualification_note || '',
      };
    });

    const authorizedConductors = getAuthorizedConductorsForCase(c);
    const prevChecked = {};
    ONBOARDING_CHECKLIST_ITEMS.forEach((it) => {
      prevChecked[it.key] = false;
    });
    const latestOb = (detail?.onboardingRecords || [])[0] || null;
    if (latestOb?.checklist_json) {
      ONBOARDING_CHECKLIST_ITEMS.forEach((it) => {
        prevChecked[it.key] = Boolean(latestOb.checklist_json[it.key]);
      });
    }
    state.onboardingDraft = {
      conductorRole: authorizedConductors[0]?.role || '',
      checked: prevChecked,
      notes: latestOb?.session_notes || '',
    };
    state.selectedPointIds = new Set();
  }

  async function ensureParticipants(level) {
    const key = String(level || state.defaultLevel || HANDOVER_LEVELS.MANAGER).toUpperCase();
    if (state.participantsByLevel[key]) return state.participantsByLevel[key];
    const res = await handoverService.listEligibleParticipants(key);
    state.participantsByLevel[key] = res || {
      outgoingCandidates: [],
      incomingCandidates: [],
      onboardingConductors: [],
      nhaRole: 'AGENCY_HEAD',
      nhaUsers: [],
    };
    return state.participantsByLevel[key];
  }

  async function loadCaseDetail(handoverId) {
    if (!handoverId) {
      state.activeCaseId = null;
      state.activeDetail = null;
      return;
    }
    const detail = await handoverService.getHandoverCaseDetail(handoverId);
    state.activeCaseId = handoverId;
    state.activeDetail = detail;
    if (detail?.caseRecord?.handover_level) {
      await ensureParticipants(detail.caseRecord.handover_level).catch(() => null);
    }
    syncDraftsFromDetail(detail);
  }

  async function loadAll(preserveActive = true) {
    state.busy = true;
    try {
      const [cases, cfg] = await Promise.all([
        handoverService.listHandoverCases(),
        state.config ? Promise.resolve(state.config) : api.getConfig(user).catch(() => null),
      ]);
      state.cases = Array.isArray(cases) ? cases : [];
      if (cfg) state.config = cfg;

      if (preserveActive && state.activeCaseId && state.cases.some((c) => c.handover_id === state.activeCaseId)) {
        await loadCaseDetail(state.activeCaseId);
      } else if (state.cases.length && !state.activeCaseId) {
        const pick =
          state.cases.find((c) => c.status !== HANDOVER_STATUSES.COMPLETED && c.status !== HANDOVER_STATUSES.CANCELLED) ||
          state.cases[0];
        if (pick) await loadCaseDetail(pick.handover_id);
      } else if (!state.cases.length) {
        state.activeCaseId = null;
        state.activeDetail = null;
      }
    } catch (err) {
      showToast(err?.message || 'Failed to load handover cases.', 'err');
    } finally {
      state.busy = false;
    }
  }

  function getPointAttachments(pt) {
    const base = Array.isArray(pt?.attachments_json) ? pt.attachments_json : [];
    const extra = Array.isArray(state.attachmentOverrides[pt?.point_id])
      ? state.attachmentOverrides[pt.point_id]
      : [];
    const byId = new Map();
    [...base, ...extra].forEach((att, idx) => {
      const k = att?.id || `${att?.name || 'att'}-${idx}`;
      byId.set(k, att);
    });
    return Array.from(byId.values());
  }

  function getReceiverCandidatesForCase(c) {
    const lv = c?.handover_level || HANDOVER_LEVELS.MANAGER;
    const pData = state.participantsByLevel[lv] || {};
    const map = new Map();
    if (c?.incoming_user_id) {
      map.set(c.incoming_user_id, {
        user_id: c.incoming_user_id,
        full_name: c.incoming_name || 'Incoming Officer',
        role: c.incoming_role || '',
      });
    }
    [...(pData.incomingCandidates || []), ...(pData.outgoingCandidates || [])].forEach((s) => {
      if (s?.user_id && !map.has(s.user_id)) map.set(s.user_id, s);
    });
    return Array.from(map.values());
  }

  function buildAttentionItems() {
    if (isExecViewer) return [];
    const items = [];
    state.cases.forEach((c) => {
      if (c.status === HANDOVER_STATUSES.COMPLETED || c.status === HANDOVER_STATUSES.CANCELLED) return;
      if (
        (c.status === HANDOVER_STATUSES.AWAITING_REVIEW || c.status === HANDOVER_STATUSES.AWAITING_APPROVAL) &&
        isEligibleNha(c)
      ) {
        items.push({
          id: `open-${c.handover_id}`,
          severity: 'critical',
          label: `${c.case_code}: ${getStatusLabel(c.status)}`,
          meta: `${formatLevelLabel(c.handover_level)} · ${formatPartyName(c.outgoing_name)} → ${formatPartyName(c.incoming_name)}`,
          cta: 'Review Case',
          caseId: c.handover_id,
        });
      } else if (c.status === HANDOVER_STATUSES.AWAITING_INCOMING_ACK && isUserIncoming(c)) {
        items.push({
          id: `open-${c.handover_id}`,
          severity: 'warn',
          label: `${c.case_code}: Incoming Point Acknowledgement Due`,
          meta: `Acknowledge or qualify scoped points from ${formatPartyName(c.outgoing_name)}`,
          cta: 'Acknowledge',
          caseId: c.handover_id,
        });
      } else if (c.status === HANDOVER_STATUSES.ONBOARDING_PENDING && getAuthorizedConductorsForCase(c).length > 0) {
        items.push({
          id: `open-${c.handover_id}`,
          severity: 'warn',
          label: `${c.case_code}: Onboarding Familiarisation Pending`,
          meta: `Complete 6-item onboarding checklist for ${formatPartyName(c.incoming_name)}`,
          cta: 'Record Onboarding',
          caseId: c.handover_id,
        });
      } else if (c.status === HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION && (isUserOutgoing(c) || canInitiate)) {
        items.push({
          id: `open-${c.handover_id}`,
          severity: 'critical',
          label: `${c.case_code}: Returned for Clarification by NHA`,
          meta: c.nha_remarks || 'Review NHA directions and resubmit.',
          cta: 'Resolve & Resubmit',
          caseId: c.handover_id,
        });
      }
    });
    return items;
  }

  function formatLevelLabel(lv) {
    const k = String(lv || '').toUpperCase();
    return HANDOVER_LEVEL_LABELS[k] || `${k} Handover`;
  }

  function renderReadOnlyBanner() {
    if (!isExecViewer) return '';
    return `
      <div class="ho-readonly-banner no-print" role="status">
        <span>${icon('lock', 18)}</span>
        <div>
          <strong>Executive Governance View (Read-Only):</strong>
          You may inspect all handover cases, points, discrepancies, and printed certificates. Operational edits, onboarding sign-offs, and Agency Head/Manager/Supervisor approvals remain restricted.
        </div>
      </div>
    `;
  }

  function renderQueueSection() {
    const actionStatuses = new Set([
      HANDOVER_STATUSES.AWAITING_REVIEW,
      HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION,
      HANDOVER_STATUSES.ONBOARDING_PENDING,
      HANDOVER_STATUSES.AWAITING_INCOMING_ACK,
      HANDOVER_STATUSES.AWAITING_APPROVAL,
      HANDOVER_STATUSES.APPROVED,
    ]);

    const levelFiltered =
      state.levelFilter === 'ALL'
        ? state.cases
        : state.cases.filter((c) => String(c.handover_level).toUpperCase() === state.levelFilter);

    const actionCount = levelFiltered.filter((c) => actionStatuses.has(c.status)).length;
    const draftCount = levelFiltered.filter((c) => c.status === HANDOVER_STATUSES.DRAFT).length;
    const completedCount = levelFiltered.filter((c) => c.status === HANDOVER_STATUSES.COMPLETED).length;

    const visibleCases = levelFiltered.filter((c) => {
      if (state.queueTab === 'action') return actionStatuses.has(c.status);
      if (state.queueTab === 'drafts') return c.status === HANDOVER_STATUSES.DRAFT;
      if (state.queueTab === 'completed') return c.status === HANDOVER_STATUSES.COMPLETED;
      return true;
    });

    const subSegHtml = renderSubSegmentBar({
      activeKey: state.queueTab,
      dataAttr: 'data-ho-qtab',
      items: [
        { key: 'action', label: 'Action Required', badgeText: actionCount, badgeClass: actionCount ? 'badge-amber' : 'badge-slate' },
        { key: 'drafts', label: 'Drafts', badgeText: draftCount, badgeClass: 'badge-slate' },
        { key: 'completed', label: 'Completed Certificates', badgeText: completedCount, badgeClass: completedCount ? 'badge-green' : 'badge-slate' },
      ],
    });

    const levelChoices = ['ALL', HANDOVER_LEVELS.MANAGER, HANDOVER_LEVELS.Supervisor, HANDOVER_LEVELS.AGENCY_HEAD];

    return `
      <section class="v-panel" aria-label="Handover Case Queue">
        <div class="v-between" style="margin-bottom:10px;">
          <div>
            <h2 class="card-title" style="margin:0;">Handover Queue &amp; Certificates</h2>
            <p class="card-subtitle" style="margin:2px 0 0;">Filter by workflow stage and charge level across Manager, Supervisor &amp; Agency Head.</p>
          </div>
          <span class="badge badge-slate">${levelFiltered.length} Case(s)</span>
        </div>

        <div class="ho-queue-controls">
          ${subSegHtml}
          <div class="ho-level-pills" role="group" aria-label="Filter by Handover Level">
            ${levelChoices
              .map((lv) => {
                const active = state.levelFilter === lv;
                return `<button type="button" class="btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}" data-ho-lvl="${escapeHtml(lv)}">${escapeHtml(lv)}</button>`;
              })
              .join('')}
          </div>
        </div>

        <div class="ho-case-list" style="margin-top:12px;">
          ${
            visibleCases.length
              ? visibleCases
                  .map((c) => {
                    const isSel = c.handover_id === state.activeCaseId;
                    const refNo = c.ref_no || c.case_code || c.handover_id;
                    const verNo = Number(c.version_no || Math.max(1, Number(c.documents_count || 1)));
                    const nhaLabel =
                      c.next_higher_authority_name ||
                      getRoleLabel(c.next_higher_authority_role);
                    const hasDisc = Boolean(c.has_discrepancies || Number(c.outstanding_points_count || 0) > 0);
                    return `
                      <article class="ho-case-row ${isSel ? 'is-selected' : ''}">
                        <div class="ho-case-row-main">
                          <div class="v-row">
                            <span class="ho-ref-code">${escapeHtml(refNo)}</span>
                            <span class="badge badge-navy">${escapeHtml(c.handover_level)}</span>
                            <span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(getStatusLabel(c.status))}</span>
                            <span class="badge badge-slate">v${escapeHtml(String(verNo))}</span>
                            ${hasDisc ? '<span class="badge badge-red">Discrepancy / Attention</span>' : ''}
                          </div>
                          <div style="font-size:14px;font-weight:700;">
                            ${escapeHtml(formatPartyName(c.outgoing_name, c.outgoing_role))}
                            <span aria-hidden="true"> &rarr; </span>
                            ${escapeHtml(formatPartyName(c.incoming_name, c.incoming_role))}
                          </div>
                          <div style="font-size:12.5px;color:var(--v-ink-secondary);">
                            <span><strong>NHA:</strong> ${escapeHtml(nhaLabel)}</span>
                            &middot;
                            <span><strong>Effective:</strong> ${escapeHtml(c.effective_at ? formatIstDateTime(c.effective_at) : 'On Final Closure')}</span>
                            &middot;
                            <span><strong>Points:</strong> ${escapeHtml(String(c.points_count ?? 0))}</span>
                          </div>
                        </div>
                        <div class="ho-case-row-actions">
                          <button type="button" class="btn btn-sm ${isSel ? 'btn-primary' : 'btn-outline'}" data-ho-open="${escapeHtml(c.handover_id)}">
                            ${isSel ? 'Viewing Case' : 'Open Case'}
                          </button>
                          <button type="button" class="btn btn-sm btn-outline" data-ho-print-case="${escapeHtml(c.handover_id)}">
                            ${icon(isExecViewer ? 'eye' : 'printer', 14)}
                            <span>${escapeHtml(isExecViewer ? 'Inspect Cert' : 'Print A4')}</span>
                          </button>
                        </div>
                      </article>
                    `;
                  })
                  .join('')
              : `<div class="ho-notice-banner">
                  <span>${icon('fileText', 16)}</span>
                  <div>No handover cases in this queue view. ${canInitiate ? 'Use "+ Initiate Handover" above to compile a new charge handover.' : ''}</div>
                </div>`
          }
        </div>
      </section>
    `;
  }

  function renderCaseHeaderAndStepper(detail) {
    const c = detail.caseRecord;
    const activeStep = computeActiveStep(detail);
    const docs = Array.isArray(detail.documents) ? detail.documents : [];
    const latestVer = docs.length ? Number(docs[0].version_no || 1) : Number(c.version_no || 1);
    const isCancelled = c.status === HANDOVER_STATUSES.CANCELLED;

    return `
      <section class="v-panel" aria-label="Selected Case Overview and 8-Step Sequence">
        <div class="v-between">
          <div class="v-stack" style="gap:4px;">
            <div class="v-row">
              <span class="ho-ref-code">${escapeHtml(c.ref_no || c.case_code)}</span>
              <span class="badge badge-navy">${escapeHtml(formatLevelLabel(c.handover_level))}</span>
              <span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(getStatusLabel(c.status))}</span>
              <span class="badge badge-slate">v${escapeHtml(String(latestVer))}</span>
              ${c.locked_at ? '<span class="badge badge-green">Locked Record</span>' : ''}
            </div>
            <div style="font-size:15px;font-weight:700;">
              Outgoing: ${escapeHtml(formatPartyName(c.outgoing_name, c.outgoing_role))}
              &rarr;
              Incoming: ${escapeHtml(formatPartyName(c.incoming_name, c.incoming_role))}
            </div>
            <div style="font-size:12.5px;color:var(--v-ink-secondary);">
              Next Higher Authority: <strong>${escapeHtml(c.next_higher_authority_name || getRoleLabel(c.next_higher_authority_role))}</strong>
              &middot; Initiated: ${escapeHtml(formatIstDateTime(c.initiated_at || c.created_at))}
              ${c.effective_at ? `&middot; Effective: ${escapeHtml(formatIstDateTime(c.effective_at))}` : ''}
            </div>
            ${c.scope_summary ? `<div style="font-size:13px;color:var(--v-ink-secondary);">Scope Note: ${escapeHtml(c.scope_summary)}</div>` : ''}
          </div>
          <div class="v-row">
            <button type="button" class="btn btn-sm btn-outline" id="btn-ho-print-active">
              ${icon(isExecViewer ? 'eye' : 'printer', 15)}
              <span>${escapeHtml(isExecViewer ? 'Inspect A4 Certificate' : printBtnLabel(user, `Print A4 (v${latestVer})`, 'Send to Supervisor to Print'))}</span>
            </button>
          </div>
        </div>

        ${
          isCancelled
            ? `<div class="ho-notice-banner is-danger" style="margin-top:10px;">
                <span>${icon('alert', 16)}</span>
                <div><strong>Case Cancelled:</strong> ${escapeHtml(c.cancellation_reason || 'Cancelled prior to closure.')}</div>
              </div>`
            : ''
        }

        <div class="ho-stepper" aria-label="8-Step Handover Sequence">
          ${STEP_LABELS.map((st) => {
            const cls =
              st.num < activeStep || c.status === HANDOVER_STATUSES.COMPLETED
                ? 'is-done'
                : st.num === activeStep
                ? 'is-active'
                : '';
            return `
              <div class="ho-step ${cls}" title="${escapeHtml(`${st.num}. ${st.title}`)}">
                <span class="ho-step-num">${st.num < activeStep || c.status === HANDOVER_STATUSES.COMPLETED ? '✓' : st.num}</span>
                <span class="ho-step-title">${escapeHtml(st.title)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderFiveCounterSummary(detail) {
    const counts = computeSummaryCounts(detail);
    const bar4Html = renderSummaryBar([
      {
        id: 'ho-sum-total',
        label: 'Total Current',
        value: counts.totalCurrent,
        note: 'Auto + Manual (A–J)',
      },
      {
        id: 'ho-sum-handover',
        label: 'Selected for Handover',
        value: counts.selectedForHandover,
        note: 'Transferring to Incoming',
        tone: 'ok',
      },
      {
        id: 'ho-sum-excluded',
        label: 'Excluded / Reassigned',
        value: counts.excludedOrReassigned,
        note: 'Retained with reason',
        tone: counts.excludedOrReassigned > 0 ? 'warn' : 'neutral',
      },
      {
        id: 'ho-sum-outstanding',
        label: 'Outstanding / Attention',
        value: counts.outstandingAttention,
        note: 'Unresolved / Flagged',
        tone: counts.outstandingAttention > 0 ? 'danger' : 'ok',
      },
    ]);
    const fifthCellHtml = `
      <div id="ho-sum-manual" class="v-summary-cell">
        <div class="v-summary-head">
          <span class="v-summary-label">Newly Added Manual</span>
        </div>
        <span class="v-summary-val">${escapeHtml(String(counts.newlyAdded))}</span>
        <span class="v-summary-sub">Added during handover</span>
      </div>
    `;
    const mergedBar = bar4Html.replace('</section>', `${fifthCellHtml}</section>`);
    return `<div class="ho-summary-5">${mergedBar}</div>`;
  }

  function renderPointsSection(detail) {
    const c = detail.caseRecord;
    const points = Array.isArray(detail.points) ? detail.points : [];
    const editable = canUserEditDraft(c);

    const cntAll = points.length;
    const cntHandover = points.filter((p) => matchesGroup(p, POINT_DISPOSITIONS.HANDOVER)).length;
    const cntRetain = points.filter((p) => matchesGroup(p, POINT_DISPOSITIONS.RETAIN_OR_REASSIGN)).length;
    const cntOut = points.filter((p) => matchesGroup(p, POINT_DISPOSITIONS.OUTSTANDING)).length;

    const groupSegmented = renderSubSegmentBar({
      activeKey: state.groupFilter,
      dataAttr: 'data-ho-grp',
      items: [
        { key: 'ALL', label: 'All Groups', badgeText: cntAll, badgeClass: 'badge-slate' },
        { key: POINT_DISPOSITIONS.HANDOVER, label: 'To be handed over', badgeText: cntHandover, badgeClass: 'badge-green' },
        { key: POINT_DISPOSITIONS.RETAIN_OR_REASSIGN, label: 'To be retained or reassigned separately', badgeText: cntRetain, badgeClass: 'badge-slate' },
        { key: POINT_DISPOSITIONS.OUTSTANDING, label: 'Outstanding / requiring special attention', badgeText: cntOut, badgeClass: cntOut ? 'badge-red' : 'badge-slate' },
      ],
    });

    const groupScoped = points.filter((p) => matchesGroup(p, state.groupFilter));
    const catCountMap = new Map();
    groupScoped.forEach((p) => {
      const code = String(p.category_code || 'J').toUpperCase();
      catCountMap.set(code, (catCountMap.get(code) || 0) + 1);
    });
    const populatedCategories = Object.keys(CATEGORY_LABEL_MAP)
      .filter((code) => catCountMap.has(code))
      .map((code) => ({
        code,
        label: CATEGORY_LABEL_MAP[code],
        count: catCountMap.get(code),
      }));

    if (state.categoryFilter !== 'ALL' && !catCountMap.has(state.categoryFilter)) {
      state.categoryFilter = 'ALL';
    }

    const q = state.searchQuery.trim().toLowerCase();
    const visiblePoints = groupScoped.filter((p) => {
      if (state.categoryFilter !== 'ALL' && String(p.category_code).toUpperCase() !== state.categoryFilter) {
        return false;
      }
      if (!q) return true;
      const hay = `${p.point_ref_no || ''} ${p.title || ''} ${p.description || ''} ${p.pending_action || ''} ${p.proposed_receiver_name || ''}`.toLowerCase();
      return hay.includes(q);
    });

    const allVisibleSelected =
      visiblePoints.length > 0 && visiblePoints.every((p) => state.selectedPointIds.has(p.point_id));

    return `
      <section class="v-panel" aria-label="Handover Points Categories A to J">
        <div class="v-between" style="margin-bottom:8px;">
          <div>
            <h3 class="card-title" style="margin:0;">Scoped Handover Points (Categories A–J)</h3>
            <p class="card-subtitle" style="margin:2px 0 0;">Review each operational item, verify live drift against frozen snapshot, attach evidence, or assign disposition.</p>
          </div>
          ${
            editable
              ? `<button type="button" class="btn btn-sm btn-primary" id="btn-ho-add-manual">+ Add Manual Point</button>`
              : ''
          }
        </div>

        ${groupSegmented}

        <div class="ho-filter-bar">
          <select class="input" id="ho-cat-filter" aria-label="Filter by populated category A to J">
            <option value="ALL">All Categories (A–J) (${groupScoped.length})</option>
            ${populatedCategories
              .map(
                (cat) =>
                  `<option value="${escapeHtml(cat.code)}" ${state.categoryFilter === cat.code ? 'selected' : ''}>${escapeHtml(cat.label)} (${cat.count})</option>`
              )
              .join('')}
          </select>
          <input type="search" class="input" id="ho-pt-search" placeholder="Search title, ref, pending action..." value="${escapeHtml(state.searchQuery)}" aria-label="Search handover points" />
        </div>

        ${
          editable
            ? `<div class="ho-bulk-bar">
                <label class="v-row" style="cursor:pointer;font-size:13.5px;font-weight:600;">
                  <input type="checkbox" id="ho-bulk-select-all" ${allVisibleSelected ? 'checked' : ''} style="width:18px;height:18px;" />
                  <span>Select All Visible (${visiblePoints.length})</span>
                </label>
                <div class="v-row">
                  <select class="input" id="ho-bulk-group-sel" style="min-height:40px;width:auto;" aria-label="Bulk Move Target Group">
                    <option value="">Bulk Move to Group...</option>
                    <option value="${POINT_DISPOSITIONS.HANDOVER}">To be handed over</option>
                    <option value="${POINT_DISPOSITIONS.RETAIN_OR_REASSIGN}">Retain / Reassign separately (Reason required)</option>
                    <option value="${POINT_DISPOSITIONS.OUTSTANDING}">Outstanding / Special attention</option>
                  </select>
                  <button type="button" class="btn btn-sm btn-outline" id="btn-ho-bulk-apply">Apply Bulk Move (${state.selectedPointIds.size})</button>
                </div>
              </div>`
            : ''
        }

        <input type="file" id="ho-hidden-file-input" class="ho-file-input-hidden" accept="image/*,.pdf,.doc,.docx,.txt" />

        <div class="ho-point-list">
          ${
            visiblePoints.length
              ? visiblePoints
                  .map((pt, idx) => {
                    const refNo = pt.point_ref_no || `${pt.category_code || 'J'}-${String(idx + 1).padStart(2, '0')}`;
                    const driftObj = detail.liveDriftByPointId?.[pt.point_id];
                    const hasDrift = Boolean(driftObj?.drifted || pt.live_changed_since_snapshot);
                    const driftLabel = driftObj?.liveStatus || pt.live_current_status || 'Changed';
                    const isExcluded =
                      pt.transfer_group === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN ||
                      pt.transfer_group === 'EXCLUDED';
                    const isOut = pt.transfer_group === POINT_DISPOSITIONS.OUTSTANDING;
                    const cardCls = [
                      'ho-point-card',
                      isExcluded ? 'is-excluded' : '',
                      isOut ? 'is-outstanding' : '',
                      pt.discrepancy_flag ? 'has-discrepancy' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    const attachments = getPointAttachments(pt);
                    const ack = pt.acknowledgement;
                    const supportingRec = pt.source_table
                      ? `${pt.source_table}${pt.source_record_id ? ` #${pt.source_record_id}` : ''}`
                      : 'Manual Entry';
                    const responsible = pt.responsible_person || pt.added_by_name || c.outgoing_name || '—';

                    return `
                      <div class="${cardCls}">
                        <div class="v-between">
                          <div class="v-row">
                            ${
                              editable
                                ? `<input type="checkbox" class="ho-pt-chk" data-ho-pt-chk="${escapeHtml(pt.point_id)}" ${state.selectedPointIds.has(pt.point_id) ? 'checked' : ''} style="width:18px;height:18px;" aria-label="Select ${escapeHtml(refNo)}" />`
                                : ''
                            }
                            <span class="ho-ref-code">${escapeHtml(refNo)}</span>
                            <span class="badge badge-navy">Cat ${escapeHtml(pt.category_code || 'J')}</span>
                            <span class="badge ${getMatterBadgeClass(pt.matter_state)}">${escapeHtml(pt.matter_state || 'ACTIVE')}</span>
                            ${
                              hasDrift
                                ? `<span class="badge badge-amber" title="Live operational record changed since snapshot">Live Drift: ${escapeHtml(String(driftLabel))}</span>`
                                : ''
                            }
                            ${pt.discrepancy_flag ? '<span class="badge badge-red">Discrepancy Flagged</span>' : ''}
                            ${pt.is_newly_added ? '<span class="badge badge-slate">Newly Added Manual</span>' : ''}
                            ${
                              ack?.ack_status === 'ACCEPTED'
                                ? '<span class="badge badge-green">Incoming Ack: Clean</span>'
                                : ack?.ack_status === 'QUALIFIED_WITH_DISCREPANCY'
                                ? '<span class="badge badge-red">Incoming Ack: Qualified</span>'
                                : ''
                            }
                          </div>
                          <span class="badge badge-slate">${escapeHtml(GROUP_LABELS[pt.transfer_group] || pt.transfer_group)}</span>
                        </div>

                        <div>
                          <div style="font-size:14.5px;font-weight:700;">${escapeHtml(pt.title || 'Untitled Point')}</div>
                          ${pt.description ? `<div style="font-size:13px;color:var(--v-ink-secondary);margin-top:2px;">${escapeHtml(pt.description)}</div>` : ''}
                        </div>

                        <div class="ho-point-meta-grid">
                          <div class="ho-meta-item">
                            <span class="ho-meta-lbl">Last Updated</span>
                            <span>${escapeHtml(formatIstDateTime(pt.updated_at || pt.created_at))}</span>
                          </div>
                          <div class="ho-meta-item">
                            <span class="ho-meta-lbl">Responsible Person</span>
                            <span>${escapeHtml(responsible)}</span>
                          </div>
                          <div class="ho-meta-item">
                            <span class="ho-meta-lbl">Supporting Record</span>
                            <span class="mono">${escapeHtml(supportingRec)}</span>
                          </div>
                          <div class="ho-meta-item">
                            <span class="ho-meta-lbl">Pending Action</span>
                            <span>${escapeHtml(pt.pending_action || '—')}</span>
                          </div>
                          <div class="ho-meta-item">
                            <span class="ho-meta-lbl">Receiving Person</span>
                            <span>${escapeHtml(pt.proposed_receiver_name || c.incoming_name || '—')}</span>
                          </div>
                          <div class="ho-meta-item">
                            <span class="ho-meta-lbl">Remarks / Discrepancy</span>
                            <span>${escapeHtml(pt.discrepancy_note || ack?.qualification_note || pt.remarks || '—')}</span>
                          </div>
                          ${
                            isExcluded || pt.exclusion_reason
                              ? `<div class="ho-meta-item" style="grid-column:1 / -1;">
                                  <span class="ho-meta-lbl">Recorded Exclusion / Retain Reason</span>
                                  <span>${escapeHtml(pt.exclusion_reason || '—')}</span>
                                </div>`
                              : ''
                          }
                        </div>

                        ${
                          attachments.length
                            ? `<div class="ho-attach-row">
                                <span class="badge badge-slate">Attachments: ${attachments.length}</span>
                                ${attachments
                                  .map((att, ai) => {
                                    const safeImg = sanitizeImageSrc(att?.data_url || att?.url || '');
                                    if (safeImg) {
                                      return `<button type="button" class="ho-thumb-btn" data-ho-view-att="${escapeHtml(pt.point_id)}" data-ho-att-idx="${ai}" title="${escapeHtml(att?.name || 'Image attachment')}">
                                        <img src="${safeImg}" alt="${escapeHtml(att?.name || 'Attachment')}" />
                                      </button>`;
                                    }
                                    return `<span class="badge badge-slate">${escapeHtml(att?.name || 'Document')} (${escapeHtml(String(att?.size_kb || '?'))} KB)</span>`;
                                  })
                                  .join('')}
                              </div>`
                            : ''
                        }

                        ${
                          editable
                            ? `<div class="v-row" style="padding-top:4px;">
                                <button type="button" class="btn btn-sm btn-outline" data-ho-edit-pt="${escapeHtml(pt.point_id)}">Move Group / Edit</button>
                                <button type="button" class="btn btn-sm btn-outline" data-ho-flag-pt="${escapeHtml(pt.point_id)}">${pt.discrepancy_flag ? 'Edit Discrepancy' : 'Flag Discrepancy'}</button>
                                <button type="button" class="btn btn-sm btn-outline" data-ho-attach-pt="${escapeHtml(pt.point_id)}">Attach Compressed File</button>
                              </div>`
                            : ''
                        }
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="ho-notice-banner">
                  <span>${icon('check', 16)}</span>
                  <div>No points match the current group/category filter.</div>
                </div>`
          }
        </div>
      </section>
    `;
  }

  function renderAuthoritiesSection(detail) {
    const c = detail.caseRecord;
    const auths = Array.isArray(detail.authorityTransfers) ? detail.authorityTransfers : [];
    const editableDraft = canUserEditDraft(c);
    const nhaReviewing =
      (c.status === HANDOVER_STATUSES.AWAITING_REVIEW || c.status === HANDOVER_STATUSES.AWAITING_APPROVAL) &&
      isEligibleNha(c);
    const receivers = getReceiverCandidatesForCase(c);

    return `
      <section class="v-panel" aria-label="Separate Authority Transfer Review">
        <div class="v-between" style="margin-bottom:10px;">
          <div>
            <h3 class="card-title" style="margin:0;">Delegated Powers &amp; Authority Transfer Review</h3>
            <p class="card-subtitle" style="margin:2px 0 0;">Explicit governance ledger for capability switches, sanction limits, and onboarding delegation.</p>
          </div>
          <span class="badge badge-navy">${auths.length} Authority Item(s)</span>
        </div>

        <div class="ho-notice-banner is-warn" style="margin-bottom:12px;">
          <span>${icon('shield', 17)}</span>
          <div><strong>Governance Guardrail:</strong> Authorities require separate NHA approval and do not auto-transfer with points.</div>
        </div>

        <div class="v-stack">
          ${
            auths.length
              ? auths
                  .map((a) => {
                    const draft = state.authorityDrafts[a.authority_transfer_id] || {};
                    const aid = a.authority_transfer_id;
                    return `
                      <div class="ho-auth-card">
                        <div class="v-between">
                          <div>
                            <div style="font-size:14.5px;font-weight:700;">${escapeHtml(a.authority_title)}</div>
                            <div style="font-size:12.5px;color:var(--v-ink-secondary);">${escapeHtml(a.authority_scope || a.source_config_path || '')}</div>
                          </div>
                          <div class="v-row">
                            <span class="badge badge-slate">Current: ${escapeHtml(a.current_holder_name || '—')}</span>
                            <span class="badge ${a.approval_status === 'APPROVED' ? 'badge-green' : a.approval_status === 'RETURNED' ? 'badge-amber' : 'badge-slate'}">${escapeHtml(a.approval_status || 'PENDING')}</span>
                          </div>
                        </div>

                        <div style="font-size:13px;color:var(--v-ink-secondary);">
                          <strong>Outgoing Proposal:</strong> ${escapeHtml(AUTHORITY_ACTION_LABELS[a.proposed_action] || a.proposed_action || 'CONTINUE')}
                          ${a.proposed_receiver_name ? ` &rarr; ${escapeHtml(a.proposed_receiver_name)}` : ''}
                          ${a.proposed_modification_note ? ` (${escapeHtml(a.proposed_modification_note)})` : ''}
                          ${
                            a.approved_action
                              ? ` &middot; <strong>NHA Decision:</strong> ${escapeHtml(AUTHORITY_ACTION_LABELS[a.approved_action] || a.approved_action)}${a.nha_note ? ` — ${escapeHtml(a.nha_note)}` : ''}`
                              : ''
                          }
                        </div>

                        ${
                          editableDraft
                            ? `<div class="ho-form-grid-2" style="padding-top:6px;border-top:1px solid var(--v-border);">
                                <div>
                                  <label class="form-label" for="ho-auth-prop-${escapeHtml(aid)}">Proposed Action</label>
                                  <select class="input" id="ho-auth-prop-${escapeHtml(aid)}" data-ho-auth-prop-act="${escapeHtml(aid)}">
                                    ${Object.values(AUTHORITY_ACTIONS)
                                      .map(
                                        (act) =>
                                          `<option value="${escapeHtml(act)}" ${(draft.proposed_action || a.proposed_action) === act ? 'selected' : ''}>${escapeHtml(AUTHORITY_ACTION_LABELS[act] || act)}</option>`
                                      )
                                      .join('')}
                                  </select>
                                </div>
                                <div>
                                  <label class="form-label" for="ho-auth-rec-${escapeHtml(aid)}">Proposed Receiver</label>
                                  <select class="input" id="ho-auth-rec-${escapeHtml(aid)}" data-ho-auth-prop-rec="${escapeHtml(aid)}">
                                    <option value="">Default Incoming / None</option>
                                    ${receivers
                                      .map(
                                        (r) =>
                                          `<option value="${escapeHtml(r.user_id)}" ${(draft.proposed_receiver_user_id || '') === r.user_id ? 'selected' : ''}>${escapeHtml(formatPartyName(r.full_name, r.role))}</option>`
                                      )
                                      .join('')}
                                  </select>
                                </div>
                                <div style="grid-column:1 / -1;">
                                  <label class="form-label" for="ho-auth-note-${escapeHtml(aid)}">Scope / Modification Note</label>
                                  <div class="v-row">
                                    <input type="text" class="input" style="flex:1 1 240px;" id="ho-auth-note-${escapeHtml(aid)}" data-ho-auth-prop-note="${escapeHtml(aid)}" value="${escapeHtml(draft.proposed_modification_note || '')}" placeholder="Scope conditions or modification notes..." />
                                    <button type="button" class="btn btn-sm btn-outline" data-ho-save-auth="${escapeHtml(aid)}">Save Proposal</button>
                                  </div>
                                </div>
                              </div>`
                            : ''
                        }

                        ${
                          nhaReviewing
                            ? `<div class="ho-form-grid-2" style="padding-top:6px;border-top:1px dashed var(--v-border-control);">
                                <div>
                                  <label class="form-label" for="ho-nha-act-${escapeHtml(aid)}">NHA Explicit Decision</label>
                                  <select class="input" id="ho-nha-act-${escapeHtml(aid)}" data-ho-nha-act="${escapeHtml(aid)}">
                                    ${Object.values(AUTHORITY_ACTIONS)
                                      .map(
                                        (act) =>
                                          `<option value="${escapeHtml(act)}" ${(draft.approved_action || a.proposed_action) === act ? 'selected' : ''}>${escapeHtml(AUTHORITY_ACTION_LABELS[act] || act)}</option>`
                                      )
                                      .join('')}
                                  </select>
                                </div>
                                <div>
                                  <label class="form-label" for="ho-nha-note-${escapeHtml(aid)}">NHA Authority Note</label>
                                  <input type="text" class="input" id="ho-nha-note-${escapeHtml(aid)}" data-ho-nha-note="${escapeHtml(aid)}" value="${escapeHtml(draft.nha_note || '')}" placeholder="NHA condition or justification..." />
                                </div>
                              </div>`
                            : ''
                        }
                      </div>
                    `;
                  })
                  .join('')
              : '<div class="ho-notice-banner">No delegated authorities associated with this charge level.</div>'
          }
        </div>
      </section>
    `;
  }

  function renderWorkflowPanels(detail) {
    const c = detail.caseRecord;
    const status = String(c.status || '').toUpperCase();
    const blocks = [];

    // 1. DRAFT / RETURNED_FOR_CLARIFICATION -> Submit for Review
    if (
      !isExecViewer &&
      (status === HANDOVER_STATUSES.DRAFT || status === HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION) &&
      canUserEditDraft(c)
    ) {
      blocks.push(`
        <section class="v-panel" aria-label="Submit Handover for NHA Review">
          <h3 class="card-title" style="margin:0 0 6px;">Step 4 · Submit for Next Higher Authority Review</h3>
          ${
            status === HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION && c.nha_remarks
              ? `<div class="ho-notice-banner is-warn" style="margin-bottom:10px;">
                  <span>${icon('alert', 16)}</span>
                  <div><strong>Returned by NHA for Clarification:</strong> ${escapeHtml(c.nha_remarks)}</div>
                </div>`
              : ''
          }
          <div class="ho-form-grid-2">
            <div>
              <label class="form-label" for="ho-submit-effective">Proposed Effective Date / Time</label>
              <input type="datetime-local" class="input" id="ho-submit-effective" value="${escapeHtml(toDatetimeLocalValue(c.effective_at))}" />
            </div>
            <div>
              <label class="form-label" for="ho-submit-remarks">Outgoing Remarks</label>
              <input type="text" class="input" id="ho-submit-remarks" value="${escapeHtml(c.outgoing_remarks || '')}" placeholder="Summary statement by outgoing charge holder..." />
            </div>
          </div>
          <div class="v-row" style="margin-top:12px;">
            <button type="button" class="btn btn-primary" id="btn-ho-submit-nha">Submit for NHA Review</button>
            <button type="button" class="btn btn-danger" id="btn-ho-cancel-case">Cancel Handover</button>
          </div>
        </section>
      `);
    }

    // 2. AWAITING_REVIEW -> NHA Review Panel
    if (status === HANDOVER_STATUSES.AWAITING_REVIEW && !isExecViewer) {
      const nhaOk = isEligibleNha(c);
      const hasReqRoleInProfile = userHasRole(user, [c.next_higher_authority_role]);
      blocks.push(`
        <section class="v-panel" aria-label="Next Higher Authority Initial Review">
          <h3 class="card-title" style="margin:0 0 6px;">Step 6 · Next Higher Authority (NHA) Review</h3>
          ${
            isUserOutgoing(c)
              ? `<div class="ho-notice-banner is-danger">
                  <span>${icon('lock', 16)}</span>
                  <div><strong>Self-Approval Blocked:</strong> Outgoing officer cannot review or approve their own handover. Waiting for ${escapeHtml(getRoleLabel(c.next_higher_authority_role))}.</div>
                </div>`
              : !nhaOk
              ? `<div class="ho-notice-banner">
                  <span>${icon('clock', 16)}</span>
                  <div>Awaiting review by <strong>${escapeHtml(getRoleLabel(c.next_higher_authority_role))}</strong>. ${hasReqRoleInProfile ? `Switch active role in top bar to ${escapeHtml(getRoleLabel(c.next_higher_authority_role))} to review.` : ''}</div>
                </div>`
              : `<p class="card-subtitle" style="margin:0 0 10px;">Set explicit NHA authority decisions above, record review directions below, and approve to unlock Onboarding or return for clarification.</p>
                 <label class="form-label" for="ho-nha-review-dir">NHA Review Remarks / Directions</label>
                 <textarea class="input" id="ho-nha-review-dir" placeholder="Enter directions (mandatory >= 4 characters if returning)...">${escapeHtml(c.nha_remarks || '')}</textarea>
                 <div class="v-row" style="margin-top:12px;">
                   <button type="button" class="btn btn-success" id="btn-ho-nha-approve">Approve for Onboarding &amp; Incoming Ack</button>
                   <button type="button" class="btn btn-outline" id="btn-ho-nha-return">Return for Clarification</button>
                   <button type="button" class="btn btn-outline" id="btn-ho-nha-req-pts">Require Additional Points</button>
                   <button type="button" class="btn btn-danger" id="btn-ho-cancel-case">Cancel Handover</button>
                 </div>`
          }
        </section>
      `);
    }

    // 3. ONBOARDING_PENDING or completed onboarding record
    const latestOb = (detail.onboardingRecords || [])[0] || null;
    if (status === HANDOVER_STATUSES.ONBOARDING_PENDING || latestOb) {
      const authorizedConductors = getAuthorizedConductorsForCase(c);
      const isOicCase = c.handover_level === HANDOVER_LEVELS.AGENCY_HEAD;
      const authDesc = isOicCase
        ? 'Outgoing Agency Head OR Platform Admin (SUPERADMIN)'
        : c.handover_level === HANDOVER_LEVELS.MANAGER
        ? 'Outgoing Manager OR Agency Head'
        : 'Outgoing Supervisor OR Manager (OPS_MANAGER) / Agency Head';

      blocks.push(`
        <section class="v-panel" aria-label="Onboarding Familiarisation Panel">
          <div class="v-between" style="margin-bottom:8px;">
            <div>
              <h3 class="card-title" style="margin:0;">Step 5 · ${isOicCase ? 'Agency Head Mandatory Onboarding Familiarisation' : 'Charge Onboarding Familiarisation'}</h3>
              <p class="card-subtitle" style="margin:2px 0 0;">Authorized Conductor: <strong>${escapeHtml(authDesc)}</strong> · Onboarding alone does not approve charge.</p>
            </div>
            ${latestOb ? '<span class="badge badge-green">Onboarding Verified</span>' : '<span class="badge badge-amber">Pending Onboarding</span>'}
          </div>

          ${
            latestOb
              ? `<div class="ho-notice-banner is-ok">
                  <span>${icon('check', 17)}</span>
                  <div>
                    <strong>Verified by ${escapeHtml(formatPartyName(latestOb.conducted_by_name, latestOb.conducted_by_role))} (${escapeHtml(latestOb.conducted_by_role)})</strong>
                    at ${escapeHtml(formatIstDateTime(latestOb.conducted_at))}
                    ${latestOb.session_notes ? `<div style="margin-top:4px;">Notes: ${escapeHtml(latestOb.session_notes)}</div>` : ''}
                  </div>
                </div>`
              : status === HANDOVER_STATUSES.ONBOARDING_PENDING && !isExecViewer
              ? `
                <div class="ho-notice-banner is-warn" style="margin-bottom:10px;">
                  <span>${icon('shield', 16)}</span>
                  <div><strong>Onboarding Rule:</strong> ${escapeHtml(authDesc)} must walk through all 6 items with Incoming Officer (${escapeHtml(formatPartyName(c.incoming_name))}). Onboarding alone does not approve charge.</div>
                </div>
                ${
                  authorizedConductors.length
                    ? `<div style="margin-bottom:10px;">
                        <label class="form-label" for="ho-ob-conductor">Conducting Authority</label>
                        <select class="input" id="ho-ob-conductor">
                          ${authorizedConductors
                            .map(
                              (opt) =>
                                `<option value="${escapeHtml(opt.role)}" ${state.onboardingDraft.conductorRole === opt.role ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                            )
                            .join('')}
                        </select>
                      </div>`
                    : `<div class="ho-notice-banner" style="margin-bottom:10px;">
                        <span>${icon('lock', 16)}</span>
                        <div>Your active role is not an authorized onboarding conductor for this case (${escapeHtml(authDesc)}).</div>
                      </div>`
                }
                <div class="v-stack" style="gap:8px;margin-bottom:10px;">
                  ${ONBOARDING_CHECKLIST_ITEMS.map((item, idx) => {
                    const checked = Boolean(state.onboardingDraft.checked[item.key]);
                    return `
                      <label class="ho-check-row">
                        <input type="checkbox" data-ho-ob-chk="${escapeHtml(item.key)}" ${checked ? 'checked' : ''} ${authorizedConductors.length ? '' : 'disabled'} />
                        <span><strong>${idx + 1}.</strong> ${escapeHtml(item.label)}</span>
                      </label>
                    `;
                  }).join('')}
                </div>
                <label class="form-label" for="ho-ob-notes">Onboarding Session Notes</label>
                <textarea class="input" id="ho-ob-notes" ${authorizedConductors.length ? '' : 'disabled'} placeholder="Brief note on walkthrough, register verification, and queries resolved...">${escapeHtml(state.onboardingDraft.notes || '')}</textarea>
                <div class="v-row" style="margin-top:12px;">
                  <button type="button" class="btn btn-primary" id="btn-ho-complete-ob" ${authorizedConductors.length ? '' : 'disabled'}>Complete Onboarding Familiarisation</button>
                  <button type="button" class="btn btn-danger" id="btn-ho-cancel-case">Cancel Handover</button>
                </div>
              `
              : `<div class="ho-notice-banner">Onboarding not completed yet.</div>`
          }
        </section>
      `);
    }

    // 4. AWAITING_INCOMING_ACK -> Incoming Officer Point Acknowledgement
    if (status === HANDOVER_STATUSES.AWAITING_INCOMING_ACK && !isExecViewer) {
      const ackEligible = isUserIncoming(c) || activeViewRole === 'SUPERADMIN';
      const nonExcluded = (detail.points || []).filter(
        (p) => p.transfer_group === POINT_DISPOSITIONS.HANDOVER || p.transfer_group === POINT_DISPOSITIONS.OUTSTANDING
      );
      const ackDone = nonExcluded.filter((p) =>
        ['ACCEPTED', 'QUALIFIED_WITH_DISCREPANCY'].includes(p.acknowledgement?.ack_status)
      ).length;

      blocks.push(`
        <section class="v-panel" aria-label="Incoming Officer Point Acknowledgement">
          <div class="v-between" style="margin-bottom:10px;">
            <div>
              <h3 class="card-title" style="margin:0;">Step 7 · Incoming Officer Point Acknowledgement</h3>
              <p class="card-subtitle" style="margin:2px 0 0;">Designated Incoming: <strong>${escapeHtml(formatPartyName(c.incoming_name, c.incoming_role))}</strong> · ${ackDone}/${nonExcluded.length} point(s) saved.</p>
            </div>
            <span class="badge ${ackDone === nonExcluded.length ? 'badge-green' : 'badge-amber'}">${ackDone}/${nonExcluded.length} Saved</span>
          </div>

          ${
            !ackEligible
              ? `<div class="ho-notice-banner">
                  <span>${icon('clock', 16)}</span>
                  <div>Only the designated Incoming Officer (<strong>${escapeHtml(formatPartyName(c.incoming_name))}</strong>) can acknowledge or qualify handover points.</div>
                </div>`
              : `<div class="v-stack" style="gap:10px;">
                  ${nonExcluded
                    .map((p, idx) => {
                      const d = state.ackDrafts[p.point_id] || { ack_status: 'ACCEPTED', qualification_note: '' };
                      const savedStatus = p.acknowledgement?.ack_status;
                      return `
                        <div class="ho-ack-row">
                          <div class="v-between">
                            <div>
                              <strong>${escapeHtml(p.point_ref_no || `${p.category_code}-${idx + 1}`)} · ${escapeHtml(p.title)}</strong>
                              <div style="font-size:12.5px;color:var(--v-ink-secondary);">${escapeHtml(p.description || p.pending_action || '')}</div>
                            </div>
                            <span class="badge ${savedStatus === 'ACCEPTED' ? 'badge-green' : savedStatus === 'QUALIFIED_WITH_DISCREPANCY' ? 'badge-red' : 'badge-slate'}">${escapeHtml(savedStatus || 'NOT SAVED')}</span>
                          </div>
                          <div class="ho-form-grid-2">
                            <div>
                              <label class="form-label" for="ho-ack-sel-${escapeHtml(p.point_id)}">Acknowledgement Status</label>
                              <select class="input" id="ho-ack-sel-${escapeHtml(p.point_id)}" data-ho-ack-sel="${escapeHtml(p.point_id)}">
                                <option value="ACCEPTED" ${d.ack_status === 'ACCEPTED' ? 'selected' : ''}>Acknowledge Clean</option>
                                <option value="QUALIFIED_WITH_DISCREPANCY" ${d.ack_status === 'QUALIFIED_WITH_DISCREPANCY' ? 'selected' : ''}>Qualify with Discrepancy</option>
                              </select>
                            </div>
                            <div>
                              <label class="form-label" for="ho-ack-note-${escapeHtml(p.point_id)}">Qualification / Discrepancy Note ${d.ack_status === 'QUALIFIED_WITH_DISCREPANCY' ? '(Mandatory >= 4 chars)' : '(Optional)'}</label>
                              <input type="text" class="input" id="ho-ack-note-${escapeHtml(p.point_id)}" data-ho-ack-note="${escapeHtml(p.point_id)}" value="${escapeHtml(d.qualification_note || '')}" placeholder="Note any shortage, mismatch, or condition..." />
                            </div>
                          </div>
                          <div>
                            <button type="button" class="btn btn-sm btn-outline" data-ho-ack-save="${escapeHtml(p.point_id)}">Save Point Ack</button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
                <div style="margin-top:12px;">
                  <label class="form-label" for="ho-ack-overall">Overall Incoming Remarks</label>
                  <textarea class="input" id="ho-ack-overall" placeholder="Overall remarks on taking over charge...">${escapeHtml(c.incoming_remarks || '')}</textarea>
                </div>
                <div class="v-row" style="margin-top:12px;">
                  <button type="button" class="btn btn-primary" id="btn-ho-submit-ack">Submit Incoming Acknowledgement</button>
                  <button type="button" class="btn btn-danger" id="btn-ho-cancel-case">Cancel Handover</button>
                </div>`
          }
        </section>
      `);
    }

    // 5. AWAITING_APPROVAL / APPROVED -> Final NHA Closure Panel
    if (
      (status === HANDOVER_STATUSES.AWAITING_APPROVAL || status === HANDOVER_STATUSES.APPROVED) &&
      !isExecViewer
    ) {
      const nhaOk = isEligibleNha(c);
      const discPresent = hasCaseDiscrepancies(detail);
      blocks.push(`
        <section class="v-panel" aria-label="NHA Final Approval and Controlled Closure">
          <h3 class="card-title" style="margin:0 0 6px;">Step 8 · NHA Final Approval, Authority Application &amp; Certificate Lock</h3>
          ${
            isUserOutgoing(c)
              ? `<div class="ho-notice-banner is-danger">
                  <span>${icon('lock', 16)}</span>
                  <div><strong>Self-Approval Blocked:</strong> Outgoing charge holder cannot execute final closure.</div>
                </div>`
              : !nhaOk
              ? `<div class="ho-notice-banner">
                  <span>${icon('clock', 16)}</span>
                  <div>Awaiting final closure approval by <strong>${escapeHtml(getRoleLabel(c.next_higher_authority_role))}</strong>.</div>
                </div>`
              : `<div class="ho-form-grid-2">
                  <div>
                    <label class="form-label" for="ho-final-effective">Effective Date / Time of Transfer</label>
                    <input type="datetime-local" class="input" id="ho-final-effective" value="${escapeHtml(toDatetimeLocalValue(c.effective_at))}" />
                  </div>
                  <div>
                    <label class="form-label" for="ho-final-directions">Final NHA Directions</label>
                    <input type="text" class="input" id="ho-final-directions" value="${escapeHtml(c.nha_remarks || '')}" placeholder="Final closure directions or conditions..." />
                  </div>
                </div>
                ${
                  discPresent
                    ? `<label class="ho-check-row" style="margin-top:10px;border-color:var(--v-danger);background:var(--v-danger-bg);">
                        <input type="checkbox" id="ho-final-disc-confirm" />
                        <span><strong>Controlled Closure Confirmation:</strong> I have reviewed all flagged discrepancies / qualified remarks and authorize controlled closure</span>
                      </label>`
                    : ''
                }
                <div class="v-row" style="margin-top:12px;">
                  <button type="button" class="btn btn-success" id="btn-ho-finalize">Finalize, Apply Transfers &amp; Lock Certificate v1</button>
                  <button type="button" class="btn btn-danger" id="btn-ho-cancel-case">Cancel Handover</button>
                </div>`
          }
        </section>
      `);
    }

    // 6. COMPLETED -> Post-Closure Certificate, SHA-256 Digest & Formal Amendment
    if (status === HANDOVER_STATUSES.COMPLETED) {
      const docs = Array.isArray(detail.documents) ? detail.documents : [];
      const latestDoc = docs[0] || {};
      const latestVer = Number(latestDoc.version_no || 1);
      const canAmend =
        !isExecViewer &&
        (activeViewRole === 'SUPERADMIN' || (isEligibleNha(c) && !isUserOutgoing(c)));

      blocks.push(`
        <section class="v-panel" aria-label="Sealed Handover Certificate and Amendments">
          <div class="v-between" style="margin-bottom:10px;">
            <div>
              <h3 class="card-title" style="margin:0;">Sealed Handover Certificate &amp; Formal Amendments</h3>
              <p class="card-subtitle" style="margin:2px 0 0;">Locked at ${escapeHtml(formatIstDateTime(c.locked_at || c.completed_at))} · Immutable append-only document ledger.</p>
            </div>
            <span class="badge badge-green">Locked · v${escapeHtml(String(latestVer))}</span>
          </div>

          ${
            latestDoc.document_sha256
              ? `<div class="ho-sha-box" style="margin-bottom:10px;">
                  <strong>Latest SHA-256 Digest (v${escapeHtml(String(latestVer))}):</strong> ${escapeHtml(latestDoc.document_sha256)}
                </div>`
              : ''
          }

          <div class="v-row" style="margin-bottom:12px;">
            <button type="button" class="btn btn-primary" id="btn-ho-print-cert-sealed">
              ${icon(isExecViewer ? 'eye' : 'printer', 16)}
              <span>${escapeHtml(isExecViewer ? `Inspect A4 Certificate (v${latestVer})` : `Print A4 Certificate (v${latestVer})`)}</span>
            </button>
            ${
              canAmend
                ? `<button type="button" class="btn btn-outline" id="btn-ho-add-amendment">+ Add Formal Amendment (v${escapeHtml(String(latestVer + 1))})</button>`
                : ''
            }
          </div>

          ${
            docs.length
              ? `<div class="v-stack" style="gap:8px;">
                  ${docs
                    .map(
                      (d) => `
                        <div class="ho-audit-item">
                          <div class="v-between">
                            <strong>${escapeHtml(d.doc_title || `Certificate v${d.version_no}`)}</strong>
                            <span class="badge ${d.doc_type === 'AMENDMENT' ? 'badge-amber' : 'badge-green'}">v${escapeHtml(String(d.version_no))} · ${escapeHtml(d.doc_type || 'ORIGINAL')}</span>
                          </div>
                          <div style="font-size:12px;color:var(--v-ink-secondary);margin-top:2px;">
                            Generated by ${escapeHtml(d.generated_by_name || 'NHA')} at ${escapeHtml(formatIstDateTime(d.generated_at))}
                            ${d.amendment_reason ? ` · Reason: ${escapeHtml(d.amendment_reason)}` : ''}
                          </div>
                          <div class="mono" style="font-size:11px;color:var(--v-ink-muted);word-break:break-all;margin-top:3px;">
                            SHA-256: ${escapeHtml(d.document_sha256 || '—')}
                          </div>
                        </div>
                      `
                    )
                    .join('')}
                </div>`
              : ''
          }
        </section>
      `);
    }

    // 7. Audit Timeline Ledger (Always visible on selected case)
    const events = Array.isArray(detail.auditEvents) ? detail.auditEvents : [];
    blocks.push(`
      <section class="v-panel" aria-label="Handover Audit Timeline">
        <div class="v-between" style="margin-bottom:8px;">
          <h3 class="card-title" style="margin:0;">Audit Timeline Ledger</h3>
          <span class="badge badge-slate">${events.length} Event(s)</span>
        </div>
        <div class="v-stack" style="gap:8px;">
          ${
            events.length
              ? events
                  .map(
                    (ev) => `
                      <div class="ho-audit-item">
                        <div class="v-between">
                          <strong>${escapeHtml(ev.event_type || 'EVENT')}</strong>
                          <span style="font-size:12px;color:var(--v-ink-secondary);">${escapeHtml(formatIstDateTime(ev.created_at))}</span>
                        </div>
                        <div style="margin-top:2px;">${escapeHtml(ev.summary || '')}</div>
                        <div style="font-size:12px;color:var(--v-ink-muted);margin-top:2px;">
                          Actor: ${escapeHtml(ev.actor_name || 'System')} (${escapeHtml(getRoleLabel(ev.actor_role))})
                        </div>
                      </div>
                    `
                  )
                  .join('')
              : '<div style="color:var(--v-ink-muted);font-size:13px;">No audit events recorded yet.</div>'
          }
        </div>
      </section>
    `);

    return blocks.join('');
  }

  function openCertificatePreviewModal(htmlContent, title = 'Handing / Taking Over Certificate') {
    const printBtnHtml = !isExecViewer
      ? `<div class="v-row" style="justify-content:space-between;align-items:center;margin-bottom:10px;">
           <span style="font-size:12.5px;color:var(--v-ink-secondary);">Formal A4 B&amp;W Certificate Preview (Isolated Printable Format)</span>
           <button type="button" class="btn btn-primary btn-sm" id="btn-ho-cert-modal-print">Print / Save A4 PDF</button>
         </div>`
      : '';
    const body = `${printBtnHtml}<iframe id="ho-cert-preview-frame" class="ho-cert-iframe" title="${escapeHtml(title)}" sandbox="allow-same-origin"></iframe>`;
    openModal(title, body, (mBody) => {
      const iframe = mBody.querySelector('#ho-cert-preview-frame');
      if (iframe) iframe.srcdoc = String(htmlContent || '');
      const printBtn = mBody.querySelector('#btn-ho-cert-modal-print');
      if (printBtn) {
        printBtn.addEventListener('click', () => {
          triggerPrint(false, htmlContent, user, {
            directPrint: true,
            skipPreviewModal: true,
            doc_title: title,
          });
        });
      }
    });
  }

  async function printCaseCertificate(handoverId) {
    try {
      const detail =
        state.activeCaseId === handoverId && state.activeDetail
          ? state.activeDetail
          : await handoverService.getHandoverCaseDetail(handoverId);
      const cfg = state.config || (await api.getConfig(user).catch(() => ({})));
      const html = buildHandoverCertificatePrintHtml(detail, cfg || {});
      openCertificatePreviewModal(html, `Handing / Taking Over Certificate — ${detail?.caseRecord?.case_code || ''}`);
    } catch (err) {
      showToast(err?.message || 'Unable to generate certificate.', 'err');
    }
  }

  function openExclusionReasonModal(title, initialReason, onConfirm) {
    const html = `
      <form id="ho-excl-modal-form" class="v-stack">
        <p style="margin:0;font-size:13.5px;color:var(--v-ink-secondary);">
          Moving or excluding a point to <strong>Retained / Reassigned Separately</strong> requires a documented justification (minimum 4 characters).
        </p>
        <div>
          <label class="form-label" for="ho-excl-reason-fld">Mandatory Exclusion / Reassignment Reason</label>
          <textarea class="input" id="ho-excl-reason-fld" required placeholder="Specify who retains responsibility or why this item is excluded...">${escapeHtml(initialReason || '')}</textarea>
        </div>
        <div class="v-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" id="ho-excl-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">Confirm Reason</button>
        </div>
      </form>
    `;
    openModal(title, html, (mBody, close) => {
      mBody.querySelector('#ho-excl-cancel')?.addEventListener('click', close);
      mBody.querySelector('#ho-excl-modal-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const reason = String(mBody.querySelector('#ho-excl-reason-fld')?.value || '').trim();
        if (reason.length < 4) {
          showToast('Exclusion reason must be at least 4 characters.', 'err');
          return;
        }
        await onConfirm(reason, close);
      });
    });
  }

  async function openInitiateModal() {
    if (!canInitiate || isExecViewer) return;
    const allowedLevels = [HANDOVER_LEVELS.MANAGER, HANDOVER_LEVELS.Supervisor, HANDOVER_LEVELS.AGENCY_HEAD];
    let selectedLevel = state.defaultLevel;
    let pData = await ensureParticipants(selectedLevel).catch(() => ({
      outgoingCandidates: [],
      incomingCandidates: [],
      nhaRole: 'AGENCY_HEAD',
      nhaUsers: [],
    }));

    const buildBodyHtml = () => {
      const outList = pData.outgoingCandidates || [];
      const defaultOut =
        outList.find((s) => s.user_id === myId)?.user_id || outList[0]?.user_id || '';
      const inList = (pData.incomingCandidates || []).filter((s) => s.user_id !== defaultOut);
      const defaultIn = inList[0]?.user_id || '';
      const nhaDisplay =
        pData.nhaUsers?.length
          ? `${formatPartyName(pData.nhaUsers[0].full_name, pData.nhaRole)} (${getRoleLabel(pData.nhaRole)})`
          : getRoleLabel(pData.nhaRole);

      return `
        <form id="ho-init-form" class="v-stack">
          <div>
            <label class="form-label" for="ho-init-level">Handover Level</label>
            <select class="input" id="ho-init-level" name="level" required>
              ${allowedLevels
                .map(
                  (lv) =>
                    `<option value="${escapeHtml(lv)}" ${selectedLevel === lv ? 'selected' : ''}>${escapeHtml(formatLevelLabel(lv))}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="ho-form-grid-2">
            <div>
              <label class="form-label" for="ho-init-outgoing">Outgoing Officer / Holder</label>
              <select class="input" id="ho-init-outgoing" name="outgoing_user_id" required>
                ${
                  outList.length
                    ? outList
                        .map(
                          (s) =>
                            `<option value="${escapeHtml(s.user_id)}" ${s.user_id === defaultOut ? 'selected' : ''}>${escapeHtml(formatPartyName(s.full_name, s.role))} (${escapeHtml(getRoleLabel(s.role))})</option>`
                        )
                        .join('')
                    : '<option value="">No eligible outgoing staff</option>'
                }
              </select>
            </div>
            <div>
              <label class="form-label" for="ho-init-incoming">Incoming Officer / Replacement</label>
              <select class="input" id="ho-init-incoming" name="incoming_user_id" required>
                ${
                  inList.length
                    ? inList
                        .map(
                          (s) =>
                            `<option value="${escapeHtml(s.user_id)}" ${s.user_id === defaultIn ? 'selected' : ''}>${escapeHtml(formatPartyName(s.full_name, s.role))} (${escapeHtml(getRoleLabel(s.role))})</option>`
                        )
                        .join('')
                    : '<option value="">No eligible incoming staff</option>'
                }
              </select>
            </div>
          </div>

          <div class="ho-notice-banner" id="ho-init-nha-info">
            <span>${icon('shield', 16)}</span>
            <div><strong>Designated NHA:</strong> ${escapeHtml(nhaDisplay)}</div>
          </div>

          <div>
            <label class="form-label" for="ho-init-effective">Effective Date &amp; Time (IST)</label>
            <input type="datetime-local" class="input" id="ho-init-effective" name="effective_at" value="${escapeHtml(toDatetimeLocalValue())}" />
          </div>

          <div>
            <label class="form-label" for="ho-init-remarks">Initial Scope Remarks</label>
            <textarea class="input" id="ho-init-remarks" name="scope_summary" placeholder="Reason for handover, leave/transfer order, or special instructions..."></textarea>
          </div>

          <div class="v-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-outline" id="ho-init-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary" id="ho-init-submit">Compile &amp; Initiate Handover</button>
          </div>
        </form>
      `;
    };

    openModal('Initiate Handing / Taking Over', buildBodyHtml(), (mBody, close) => {
      const refreshIncomingOptions = () => {
        const outSel = mBody.querySelector('#ho-init-outgoing');
        const inSel = mBody.querySelector('#ho-init-incoming');
        if (!outSel || !inSel) return;
        const outId = outSel.value;
        const prevIn = inSel.value;
        const filtered = (pData.incomingCandidates || []).filter((s) => s.user_id !== outId);
        inSel.innerHTML = filtered.length
          ? filtered
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.user_id)}" ${s.user_id === prevIn ? 'selected' : ''}>${escapeHtml(formatPartyName(s.full_name, s.role))} (${escapeHtml(getRoleLabel(s.role))})</option>`
              )
              .join('')
          : '<option value="">No eligible incoming staff</option>';
      };

      const attachModalHandlers = () => {
        mBody.querySelector('#ho-init-cancel')?.addEventListener('click', close);
        mBody.querySelector('#ho-init-level')?.addEventListener('change', async (e) => {
          selectedLevel = e.target.value;
          pData = await ensureParticipants(selectedLevel).catch(() => pData);
          mBody.innerHTML = buildBodyHtml();
          attachModalHandlers();
        });
        mBody.querySelector('#ho-init-outgoing')?.addEventListener('change', refreshIncomingOptions);
        mBody.querySelector('#ho-init-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const outgoing_user_id = String(fd.get('outgoing_user_id') || '').trim();
          const incoming_user_id = String(fd.get('incoming_user_id') || '').trim();
          if (!outgoing_user_id || !incoming_user_id) {
            showToast('Select both outgoing and incoming officers.', 'err');
            return;
          }
          if (outgoing_user_id === incoming_user_id) {
            showToast('Outgoing and incoming officers must be distinct.', 'err');
            return;
          }
          const btn = mBody.querySelector('#ho-init-submit');
          if (btn) btn.disabled = true;
          try {
            const detail = await handoverService.initiateHandover({
              level: String(fd.get('level') || selectedLevel),
              outgoing_user_id,
              incoming_user_id,
              effective_at: fromDatetimeLocalToIso(fd.get('effective_at')),
              scope_summary: String(fd.get('scope_summary') || '').trim(),
            });
            close();
            state.queueTab = 'drafts';
            await loadAll(false);
            if (detail?.caseRecord?.handover_id) {
              await loadCaseDetail(detail.caseRecord.handover_id);
            }
            render();
            showToast(`Initiated ${detail?.caseRecord?.case_code || 'handover case'}.`);
          } catch (err) {
            showToast(err?.message || 'Failed to initiate handover.', 'err');
            if (btn) btn.disabled = false;
          }
        });
      };

      attachModalHandlers();
    });
  }

  function openEditPointModal(pt) {
    const c = state.activeDetail?.caseRecord;
    const receivers = getReceiverCandidatesForCase(c);
    const html = `
      <form id="ho-edit-pt-form" class="v-stack">
        <div>
          <label class="form-label" for="ho-ed-group">Disposition Group</label>
          <select class="input" id="ho-ed-group" name="transfer_group">
            <option value="${POINT_DISPOSITIONS.HANDOVER}" ${pt.transfer_group === POINT_DISPOSITIONS.HANDOVER ? 'selected' : ''}>To be handed over</option>
            <option value="${POINT_DISPOSITIONS.RETAIN_OR_REASSIGN}" ${pt.transfer_group === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN ? 'selected' : ''}>To be retained or reassigned separately</option>
            <option value="${POINT_DISPOSITIONS.OUTSTANDING}" ${pt.transfer_group === POINT_DISPOSITIONS.OUTSTANDING ? 'selected' : ''}>Outstanding / requiring special attention</option>
          </select>
        </div>
        <div id="ho-ed-excl-wrap" style="${pt.transfer_group === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN ? '' : 'display:none;'}">
          <label class="form-label" for="ho-ed-excl">Mandatory Exclusion / Reassignment Reason (&ge; 4 chars)</label>
          <textarea class="input" id="ho-ed-excl" name="exclusion_reason" placeholder="Reason for retaining or reassigning separately...">${escapeHtml(pt.exclusion_reason || '')}</textarea>
        </div>
        <div>
          <label class="form-label" for="ho-ed-rec">Proposed Receiving Person</label>
          <select class="input" id="ho-ed-rec" name="proposed_receiver_user_id">
            <option value="">Default Incoming (${escapeHtml(formatPartyName(c?.incoming_name))})</option>
            ${receivers
              .map(
                (r) =>
                  `<option value="${escapeHtml(r.user_id)}" ${pt.proposed_receiver_user_id === r.user_id ? 'selected' : ''}>${escapeHtml(formatPartyName(r.full_name, r.role))}</option>`
              )
              .join('')}
          </select>
        </div>
        <div>
          <label class="form-label" for="ho-ed-pending">Pending Action</label>
          <input type="text" class="input" id="ho-ed-pending" name="pending_action" value="${escapeHtml(pt.pending_action || '')}" placeholder="Action required by receiving person..." />
        </div>
        <div class="v-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" id="ho-ed-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">Save Point Update</button>
        </div>
      </form>
    `;

    openModal(`Edit Point — ${pt.title}`, html, (mBody, close) => {
      const grpSel = mBody.querySelector('#ho-ed-group');
      const exclWrap = mBody.querySelector('#ho-ed-excl-wrap');
      grpSel?.addEventListener('change', () => {
        if (exclWrap) {
          exclWrap.style.display = grpSel.value === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN ? '' : 'none';
        }
      });
      mBody.querySelector('#ho-ed-cancel')?.addEventListener('click', close);
      mBody.querySelector('#ho-edit-pt-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const transfer_group = String(fd.get('transfer_group') || POINT_DISPOSITIONS.HANDOVER);
        const exclusion_reason = String(fd.get('exclusion_reason') || '').trim();
        if (transfer_group === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN && exclusion_reason.length < 4) {
          showToast('Exclusion / reassignment reason (>= 4 characters) is mandatory.', 'err');
          return;
        }
        try {
          await handoverService.updatePointSelection(state.activeCaseId, pt.point_id, {
            transfer_group,
            exclusion_reason,
            proposed_receiver_user_id: String(fd.get('proposed_receiver_user_id') || '') || null,
            pending_action: String(fd.get('pending_action') || '').trim(),
          });
          close();
          await loadCaseDetail(state.activeCaseId);
          render();
          showToast('Handover point updated.');
        } catch (err) {
          showToast(err?.message || 'Failed to update point.', 'err');
        }
      });
    });
  }

  function openFlagDiscrepancyModal(pt) {
    const html = `
      <form id="ho-flag-form" class="v-stack">
        <label class="ho-check-row">
          <input type="checkbox" id="ho-flag-chk" ${pt.discrepancy_flag ? 'checked' : ''} />
          <span>Mark this handover point with an active Discrepancy / Attention flag</span>
        </label>
        <div>
          <label class="form-label" for="ho-flag-note">Discrepancy / Attention Note</label>
          <textarea class="input" id="ho-flag-note" placeholder="Describe shortage, mismatch, missing register, or discrepancy...">${escapeHtml(pt.discrepancy_note || '')}</textarea>
        </div>
        <div class="v-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" id="ho-flag-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">Save Discrepancy Status</button>
        </div>
      </form>
    `;
    openModal(`Flag Discrepancy — ${pt.title}`, html, (mBody, close) => {
      mBody.querySelector('#ho-flag-cancel')?.addEventListener('click', close);
      mBody.querySelector('#ho-flag-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const discrepancy_flag = Boolean(mBody.querySelector('#ho-flag-chk')?.checked);
        const discrepancy_note = String(mBody.querySelector('#ho-flag-note')?.value || '').trim();
        if (discrepancy_flag && discrepancy_note.length < 4) {
          showToast('Provide a discrepancy note (>= 4 characters).', 'err');
          return;
        }
        try {
          await handoverService.updatePointSelection(state.activeCaseId, pt.point_id, {
            discrepancy_flag,
            discrepancy_note,
            transfer_group: discrepancy_flag ? POINT_DISPOSITIONS.OUTSTANDING : pt.transfer_group,
          });
          close();
          await loadCaseDetail(state.activeCaseId);
          render();
          showToast(discrepancy_flag ? 'Discrepancy flagged.' : 'Discrepancy flag cleared.');
        } catch (err) {
          showToast(err?.message || 'Failed to update discrepancy.', 'err');
        }
      });
    });
  }

  function openAddManualPointModal() {
    const html = `
      <form id="ho-manual-pt-form" class="v-stack">
        <div class="ho-form-grid-2">
          <div>
            <label class="form-label" for="ho-mp-cat">Category (A–J)</label>
            <select class="input" id="ho-mp-cat" name="category_code" required>
              ${Object.entries(CATEGORY_LABEL_MAP)
                .map(([code, lbl]) => `<option value="${escapeHtml(code)}">${escapeHtml(lbl)}</option>`)
                .join('')}
            </select>
          </div>
          <div>
            <label class="form-label" for="ho-mp-grp">Transfer Group</label>
            <select class="input" id="ho-mp-grp" name="transfer_group">
              <option value="${POINT_DISPOSITIONS.HANDOVER}">To be handed over</option>
              <option value="${POINT_DISPOSITIONS.OUTSTANDING}">Outstanding / special attention</option>
              <option value="${POINT_DISPOSITIONS.RETAIN_OR_REASSIGN}">Retain / Reassign separately</option>
            </select>
          </div>
        </div>
        <div>
          <label class="form-label" for="ho-mp-title">Point Title (&ge; 3 chars)</label>
          <input type="text" class="input" id="ho-mp-title" name="title" required placeholder="e.g., Duplicate Godown Padlock Key Set #2" />
        </div>
        <div>
          <label class="form-label" for="ho-mp-desc">Description</label>
          <textarea class="input" id="ho-mp-desc" name="description" placeholder="Condition, count, register serial, or context..."></textarea>
        </div>
        <div>
          <label class="form-label" for="ho-mp-pending">Pending Action</label>
          <input type="text" class="input" id="ho-mp-pending" name="pending_action" placeholder="Immediate follow-up required..." />
        </div>
        <div id="ho-mp-excl-wrap" style="display:none;">
          <label class="form-label" for="ho-mp-excl">Mandatory Exclusion Reason (&ge; 4 chars)</label>
          <input type="text" class="input" id="ho-mp-excl" name="exclusion_reason" placeholder="Reason for retaining or reassigning separately..." />
        </div>
        <div>
          <label class="form-label" for="ho-mp-file">Optional Supporting Attachment (Images auto-compressed)</label>
          <input type="file" class="input" id="ho-mp-file" accept="image/*,.pdf,.doc,.docx,.txt" />
        </div>
        <div class="v-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" id="ho-mp-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="ho-mp-submit">Add Manual Point</button>
        </div>
      </form>
    `;

    openModal('Add Manual Handover Point', html, (mBody, close) => {
      const grpSel = mBody.querySelector('#ho-mp-grp');
      const exclWrap = mBody.querySelector('#ho-mp-excl-wrap');
      grpSel?.addEventListener('change', () => {
        if (exclWrap) exclWrap.style.display = grpSel.value === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN ? '' : 'none';
      });
      mBody.querySelector('#ho-mp-cancel')?.addEventListener('click', close);
      mBody.querySelector('#ho-manual-pt-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const title = String(fd.get('title') || '').trim();
        const transfer_group = String(fd.get('transfer_group') || POINT_DISPOSITIONS.HANDOVER);
        const exclusion_reason = String(fd.get('exclusion_reason') || '').trim();
        if (title.length < 3) {
          showToast('Point title must be at least 3 characters.', 'err');
          return;
        }
        if (transfer_group === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN && exclusion_reason.length < 4) {
          showToast('Exclusion reason (>= 4 characters) is mandatory.', 'err');
          return;
        }
        const btn = mBody.querySelector('#ho-mp-submit');
        if (btn) btn.disabled = true;
        try {
          const attachments_json = [];
          const fileInput = mBody.querySelector('#ho-mp-file');
          const file = fileInput?.files?.[0];
          if (file) {
            attachments_json.push(await prepareAttachmentRecord(file));
          }
          await handoverService.addManualPoint(state.activeCaseId, {
            category_code: String(fd.get('category_code') || 'J'),
            title,
            description: String(fd.get('description') || '').trim(),
            pending_action: String(fd.get('pending_action') || '').trim(),
            transfer_group,
            exclusion_reason,
            discrepancy_flag: transfer_group === POINT_DISPOSITIONS.OUTSTANDING,
            attachments_json,
          });
          close();
          await loadCaseDetail(state.activeCaseId);
          render();
          showToast('Manual handover point added.');
        } catch (err) {
          showToast(err?.message || 'Failed to add manual point.', 'err');
          if (btn) btn.disabled = false;
        }
      });
    });
  }

  function openAmendmentModal() {
    const docs = state.activeDetail?.documents || [];
    const nextVer = (docs.length ? Number(docs[0].version_no || 1) : 1) + 1;
    const html = `
      <form id="ho-amend-modal-form" class="v-stack">
        <div class="ho-notice-banner">
          <span>${icon('fileText', 16)}</span>
          <div>Original v1 certificate remains sealed and untouched. Appending <strong>v${escapeHtml(String(nextVer))} Formal Amendment</strong>.</div>
        </div>
        <div>
          <label class="form-label" for="ho-am-reason">Amendment Reason (&ge; 4 chars)</label>
          <input type="text" class="input" id="ho-am-reason" name="amendment_reason" required placeholder="e.g., Corrected cylinder deposit ledger serial..." />
        </div>
        <div>
          <label class="form-label" for="ho-am-details">Amendment Details</label>
          <textarea class="input" id="ho-am-details" name="details" placeholder="Specific additions, corrections, or authority clarifications..."></textarea>
        </div>
        <div class="v-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" id="ho-am-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="ho-am-submit">Issue Amendment v${escapeHtml(String(nextVer))}</button>
        </div>
      </form>
    `;

    openModal(`Add Formal Amendment (v${nextVer})`, html, (mBody, close) => {
      mBody.querySelector('#ho-am-cancel')?.addEventListener('click', close);
      mBody.querySelector('#ho-amend-modal-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const amendment_reason = String(fd.get('amendment_reason') || '').trim();
        if (amendment_reason.length < 4) {
          showToast('Amendment reason must be at least 4 characters.', 'err');
          return;
        }
        try {
          await handoverService.recordHandoverAmendment(state.activeCaseId, {
            amendment_reason,
            details: String(fd.get('details') || '').trim(),
          });
          close();
          await loadAll(true);
          render();
          showToast(`Formal Amendment v${nextVer} issued.`);
        } catch (err) {
          showToast(err?.message || 'Failed to record amendment.', 'err');
        }
      });
    });
  }

  function openCancelCaseModal() {
    const html = `
      <form id="ho-cancel-case-form" class="v-stack">
        <p style="margin:0;font-size:13.5px;color:var(--v-ink-secondary);">
          Cancelling stops this handover workflow permanently and writes an immutable cancellation event to the audit ledger.
        </p>
        <div>
          <label class="form-label" for="ho-cancel-reason">Cancellation Reason (&ge; 4 chars)</label>
          <textarea class="input" id="ho-cancel-reason" required placeholder="State why this handover is being cancelled..."></textarea>
        </div>
        <div class="v-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" id="ho-cancel-keep">Keep Case</button>
          <button type="submit" class="btn btn-danger">Confirm Cancellation</button>
        </div>
      </form>
    `;
    openModal('Cancel Handover Case', html, (mBody, close) => {
      mBody.querySelector('#ho-cancel-keep')?.addEventListener('click', close);
      mBody.querySelector('#ho-cancel-case-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const reason = String(mBody.querySelector('#ho-cancel-reason')?.value || '').trim();
        if (reason.length < 4) {
          showToast('Cancellation reason must be at least 4 characters.', 'err');
          return;
        }
        try {
          await handoverService.cancelHandover(state.activeCaseId, reason);
          close();
          await loadAll(true);
          render();
          showToast('Handover case cancelled.');
        } catch (err) {
          showToast(err?.message || 'Failed to cancel case.', 'err');
        }
      });
    });
  }

  function collectNhaAuthorityDecisions(detail) {
    return (detail?.authorityTransfers || []).map((a) => {
      const d = state.authorityDrafts[a.authority_transfer_id] || {};
      return {
        authority_transfer_id: a.authority_transfer_id,
        authority_key: a.authority_key,
        approved_action: d.approved_action || a.approved_action || a.proposed_action || AUTHORITY_ACTIONS.CONTINUE,
        approved_receiver_user_id:
          d.approved_receiver_user_id ?? a.approved_receiver_user_id ?? a.proposed_receiver_user_id ?? null,
        nha_note: d.nha_note || a.nha_note || '',
      };
    });
  }

  function bindEvents() {
    root.querySelector('#btn-ho-initiate')?.addEventListener('click', openInitiateModal);
    root.querySelector('#btn-ho-refresh')?.addEventListener('click', async () => {
      await loadAll(true);
      render();
      showToast('Handover workspace refreshed.');
    });

    const attnItems = buildAttentionItems();
    const attnMap = {};
    attnItems.forEach((it) => {
      attnMap[it.id] = async () => {
        await loadCaseDetail(it.caseId);
        render();
      };
    });
    bindAttentionStrip(root, attnMap);

    root.querySelectorAll('[data-ho-qtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.queueTab = btn.getAttribute('data-ho-qtab') || 'action';
        render();
      });
    });

    root.querySelectorAll('[data-ho-lvl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.levelFilter = btn.getAttribute('data-ho-lvl') || 'ALL';
        render();
      });
    });

    root.querySelectorAll('[data-ho-open]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cid = btn.getAttribute('data-ho-open');
        if (!cid) return;
        await loadCaseDetail(cid);
        render();
      });
    });

    root.querySelectorAll('[data-ho-print-case]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cid = btn.getAttribute('data-ho-print-case');
        if (cid) await printCaseCertificate(cid);
      });
    });

    root.querySelector('#btn-ho-print-active')?.addEventListener('click', async () => {
      if (state.activeCaseId) await printCaseCertificate(state.activeCaseId);
    });
    root.querySelector('#btn-ho-print-cert-sealed')?.addEventListener('click', async () => {
      if (state.activeCaseId) await printCaseCertificate(state.activeCaseId);
    });

    root.querySelectorAll('[data-ho-grp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.groupFilter = btn.getAttribute('data-ho-grp') || 'ALL';
        state.selectedPointIds.clear();
        render();
      });
    });

    root.querySelector('#ho-cat-filter')?.addEventListener('change', (e) => {
      state.categoryFilter = e.target.value || 'ALL';
      state.selectedPointIds.clear();
      render();
    });

    root.querySelector('#ho-pt-search')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value || '';
      const pos = e.target.selectionStart;
      render();
      const nextInput = root.querySelector('#ho-pt-search');
      if (nextInput) {
        nextInput.focus();
        if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
      }
    });

    root.querySelector('#ho-bulk-select-all')?.addEventListener('change', (e) => {
      const checked = Boolean(e.target.checked);
      root.querySelectorAll('[data-ho-pt-chk]').forEach((chk) => {
        const pid = chk.getAttribute('data-ho-pt-chk');
        if (!pid) return;
        if (checked) state.selectedPointIds.add(pid);
        else state.selectedPointIds.delete(pid);
      });
      render();
    });

    root.querySelectorAll('[data-ho-pt-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const pid = chk.getAttribute('data-ho-pt-chk');
        if (!pid) return;
        if (chk.checked) state.selectedPointIds.add(pid);
        else state.selectedPointIds.delete(pid);
        const applyBtn = root.querySelector('#btn-ho-bulk-apply');
        if (applyBtn) applyBtn.textContent = `Apply Bulk Move (${state.selectedPointIds.size})`;
      });
    });

    root.querySelector('#btn-ho-bulk-apply')?.addEventListener('click', async () => {
      const targetGroup = root.querySelector('#ho-bulk-group-sel')?.value || '';
      if (!targetGroup) {
        showToast('Choose a target disposition group for bulk move.', 'err');
        return;
      }
      const ids = Array.from(state.selectedPointIds);
      if (!ids.length && state.categoryFilter === 'ALL') {
        showToast('Select at least one point (or filter by a Category A–J) to bulk move.', 'err');
        return;
      }
      const execMove = async (reason = '', closeFn = null) => {
        try {
          if (ids.length) {
            for (const pid of ids) {
              await handoverService.updatePointSelection(state.activeCaseId, pid, {
                transfer_group: targetGroup,
                exclusion_reason: reason,
              });
            }
          } else {
            await handoverService.bulkSelectPoints(state.activeCaseId, {
              category_code: state.categoryFilter !== 'ALL' ? state.categoryFilter : null,
              transfer_group: targetGroup,
              exclusion_reason: reason,
            });
          }
          if (closeFn) closeFn();
          await loadCaseDetail(state.activeCaseId);
          render();
          showToast('Bulk disposition applied.');
        } catch (err) {
          showToast(err?.message || 'Bulk move failed.', 'err');
        }
      };

      if (targetGroup === POINT_DISPOSITIONS.RETAIN_OR_REASSIGN) {
        openExclusionReasonModal('Bulk Retain / Reassign Justification', '', async (reason, close) => {
          await execMove(reason, close);
        });
      } else {
        await execMove('');
      }
    });

    root.querySelector('#btn-ho-add-manual')?.addEventListener('click', openAddManualPointModal);

    root.querySelectorAll('[data-ho-edit-pt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-ho-edit-pt');
        const pt = (state.activeDetail?.points || []).find((p) => p.point_id === pid);
        if (pt) openEditPointModal(pt);
      });
    });

    root.querySelectorAll('[data-ho-flag-pt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-ho-flag-pt');
        const pt = (state.activeDetail?.points || []).find((p) => p.point_id === pid);
        if (pt) openFlagDiscrepancyModal(pt);
      });
    });

    const hiddenFileInput = root.querySelector('#ho-hidden-file-input');
    root.querySelectorAll('[data-ho-attach-pt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pendingAttachPointId = btn.getAttribute('data-ho-attach-pt');
        if (hiddenFileInput) {
          hiddenFileInput.value = '';
          hiddenFileInput.click();
        }
      });
    });

    hiddenFileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      const pid = state.pendingAttachPointId;
      state.pendingAttachPointId = null;
      if (!file || !pid || !state.activeCaseId) return;
      try {
        const att = await prepareAttachmentRecord(file);
        const pt = (state.activeDetail?.points || []).find((p) => p.point_id === pid);
        const nextList = [...getPointAttachments(pt), att];
        state.attachmentOverrides[pid] = nextList;
        await handoverService.updatePointSelection(state.activeCaseId, pid, {
          attachments_json: nextList,
        });
        await loadCaseDetail(state.activeCaseId);
        render();
        showToast(
          att.compressed
            ? `Compressed image attached (${att.size_kb} KB).`
            : `File attached (${att.name}).`
        );
      } catch (err) {
        showToast(err?.message || 'Failed to attach compressed file.', 'err');
      }
    });

    root.querySelectorAll('[data-ho-view-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-ho-view-att');
        const idx = Number(btn.getAttribute('data-ho-att-idx') || 0);
        const pt = (state.activeDetail?.points || []).find((p) => p.point_id === pid);
        const att = getPointAttachments(pt)[idx];
        const safeSrc = sanitizeImageSrc(att?.data_url || att?.url || '');
        if (!safeSrc) return;
        openModal(
          `Attachment — ${att?.name || 'Image'}`,
          `<div style="text-align:center;"><img src="${safeSrc}" alt="${escapeHtml(att?.name || 'Attachment')}" style="max-width:100%;max-height:72vh;border:1px solid var(--v-border);" /></div>`
        );
      });
    });

    // Authority Proposal Drafts & Save
    root.querySelectorAll('[data-ho-auth-prop-act]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const aid = sel.getAttribute('data-ho-auth-prop-act');
        if (!aid) return;
        state.authorityDrafts[aid] = state.authorityDrafts[aid] || {};
        state.authorityDrafts[aid].proposed_action = sel.value;
      });
    });
    root.querySelectorAll('[data-ho-auth-prop-rec]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const aid = sel.getAttribute('data-ho-auth-prop-rec');
        if (!aid) return;
        state.authorityDrafts[aid] = state.authorityDrafts[aid] || {};
        state.authorityDrafts[aid].proposed_receiver_user_id = sel.value;
      });
    });
    root.querySelectorAll('[data-ho-auth-prop-note]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const aid = inp.getAttribute('data-ho-auth-prop-note');
        if (!aid) return;
        state.authorityDrafts[aid] = state.authorityDrafts[aid] || {};
        state.authorityDrafts[aid].proposed_modification_note = inp.value;
      });
    });
    root.querySelectorAll('[data-ho-save-auth]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const aid = btn.getAttribute('data-ho-save-auth');
        if (!aid) return;
        const d = state.authorityDrafts[aid] || {};
        try {
          await handoverService.updateAuthorityProposal(state.activeCaseId, aid, {
            proposed_action: d.proposed_action || AUTHORITY_ACTIONS.CONTINUE,
            proposed_receiver_user_id: d.proposed_receiver_user_id || null,
            proposed_modification_note: d.proposed_modification_note || '',
          });
          await loadCaseDetail(state.activeCaseId);
          render();
          showToast('Authority proposal saved.');
        } catch (err) {
          showToast(err?.message || 'Failed to save authority proposal.', 'err');
        }
      });
    });

    // NHA per-authority decision inputs
    root.querySelectorAll('[data-ho-nha-act]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const aid = sel.getAttribute('data-ho-nha-act');
        if (!aid) return;
        state.authorityDrafts[aid] = state.authorityDrafts[aid] || {};
        state.authorityDrafts[aid].approved_action = sel.value;
      });
    });
    root.querySelectorAll('[data-ho-nha-note]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const aid = inp.getAttribute('data-ho-nha-note');
        if (!aid) return;
        state.authorityDrafts[aid] = state.authorityDrafts[aid] || {};
        state.authorityDrafts[aid].nha_note = inp.value;
      });
    });

    // Submit for NHA Review
    root.querySelector('#btn-ho-submit-nha')?.addEventListener('click', async () => {
      const effective_at = fromDatetimeLocalToIso(root.querySelector('#ho-submit-effective')?.value);
      const outgoing_remarks = String(root.querySelector('#ho-submit-remarks')?.value || '').trim();
      try {
        await handoverService.submitForNhaReview(state.activeCaseId, {
          outgoing_remarks,
          effective_at,
        });
        await loadAll(true);
        render();
        showToast('Submitted to Next Higher Authority for review.');
      } catch (err) {
        showToast(err?.message || 'Unable to submit for review.', 'err');
      }
    });

    // NHA Review Actions
    const runNhaDecision = async (decision) => {
      const directions = String(root.querySelector('#ho-nha-review-dir')?.value || '').trim();
      if (decision !== 'APPROVE' && directions.length < 4) {
        showToast('Provide clear NHA directions (>= 4 characters) when returning.', 'err');
        return;
      }
      try {
        await handoverService.reviewByNextHigherAuthority(state.activeCaseId, {
          decision,
          directions,
          authority_decisions: collectNhaAuthorityDecisions(state.activeDetail),
        });
        await loadAll(true);
        render();
        showToast(
          decision === 'APPROVE'
            ? 'NHA approved. Onboarding stage unlocked.'
            : 'Handover returned to Outgoing officer.'
        );
      } catch (err) {
        showToast(err?.message || 'NHA review action failed.', 'err');
      }
    };
    root.querySelector('#btn-ho-nha-approve')?.addEventListener('click', () => runNhaDecision('APPROVE'));
    root.querySelector('#btn-ho-nha-return')?.addEventListener('click', () =>
      runNhaDecision('RETURN_FOR_CLARIFICATION')
    );
    root.querySelector('#btn-ho-nha-req-pts')?.addEventListener('click', () =>
      runNhaDecision('REQUIRE_ADDITIONAL_POINTS')
    );

    // Onboarding Familiarisation
    root.querySelector('#ho-ob-conductor')?.addEventListener('change', (e) => {
      state.onboardingDraft.conductorRole = e.target.value;
    });
    root.querySelectorAll('[data-ho-ob-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const key = chk.getAttribute('data-ho-ob-chk');
        if (key) state.onboardingDraft.checked[key] = chk.checked;
      });
    });
    root.querySelector('#ho-ob-notes')?.addEventListener('input', (e) => {
      state.onboardingDraft.notes = e.target.value;
    });
    root.querySelector('#btn-ho-complete-ob')?.addEventListener('click', async () => {
      try {
        await handoverService.completeOnboarding(state.activeCaseId, {
          conducted_by_role: state.onboardingDraft.conductorRole,
          conducted_by_user_id: myId || null,
          checklist: { ...state.onboardingDraft.checked },
          session_notes: state.onboardingDraft.notes,
        });
        await loadAll(true);
        render();
        showToast('Onboarding familiarisation recorded. Incoming acknowledgement unlocked.');
      } catch (err) {
        showToast(err?.message || 'Failed to complete onboarding.', 'err');
      }
    });

    // Incoming Acknowledgement
    root.querySelectorAll('[data-ho-ack-sel]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const pid = sel.getAttribute('data-ho-ack-sel');
        if (!pid) return;
        state.ackDrafts[pid] = state.ackDrafts[pid] || {};
        state.ackDrafts[pid].ack_status = sel.value;
      });
    });
    root.querySelectorAll('[data-ho-ack-note]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const pid = inp.getAttribute('data-ho-ack-note');
        if (!pid) return;
        state.ackDrafts[pid] = state.ackDrafts[pid] || {};
        state.ackDrafts[pid].qualification_note = inp.value;
      });
    });
    root.querySelectorAll('[data-ho-ack-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = btn.getAttribute('data-ho-ack-save');
        if (!pid) return;
        const d = state.ackDrafts[pid] || { ack_status: 'ACCEPTED', qualification_note: '' };
        if (d.ack_status === 'QUALIFIED_WITH_DISCREPANCY' && String(d.qualification_note || '').trim().length < 4) {
          showToast('Qualification note (>= 4 characters) is mandatory when qualifying with discrepancy.', 'err');
          return;
        }
        try {
          await handoverService.recordIncomingPointAcknowledgement(state.activeCaseId, pid, {
            ack_status: d.ack_status,
            qualification_note: d.qualification_note || '',
          });
          await loadCaseDetail(state.activeCaseId);
          render();
          showToast('Point acknowledgement saved.');
        } catch (err) {
          showToast(err?.message || 'Failed to save acknowledgement.', 'err');
        }
      });
    });
    root.querySelector('#btn-ho-submit-ack')?.addEventListener('click', async () => {
      const overall_remarks = String(root.querySelector('#ho-ack-overall')?.value || '').trim();
      try {
        // Persist any unsaved point draft rows before submitting overall acknowledgement
        const nonExcluded = (state.activeDetail?.points || []).filter(
          (p) => p.transfer_group === POINT_DISPOSITIONS.HANDOVER || p.transfer_group === POINT_DISPOSITIONS.OUTSTANDING
        );
        for (const p of nonExcluded) {
          const d = state.ackDrafts[p.point_id] || { ack_status: 'ACCEPTED', qualification_note: '' };
          if (!p.acknowledgement || p.acknowledgement.ack_status !== d.ack_status || (p.acknowledgement.qualification_note || '') !== (d.qualification_note || '')) {
            await handoverService.recordIncomingPointAcknowledgement(state.activeCaseId, p.point_id, {
              ack_status: d.ack_status,
              qualification_note: d.qualification_note || '',
            });
          }
        }
        await handoverService.submitIncomingAcknowledgement(state.activeCaseId, { overall_remarks });
        await loadAll(true);
        render();
        showToast('Incoming acknowledgement submitted. Awaiting final NHA closure.');
      } catch (err) {
        showToast(err?.message || 'Failed to submit incoming acknowledgement.', 'err');
      }
    });

    // Finalize & Lock v1
    root.querySelector('#btn-ho-finalize')?.addEventListener('click', async () => {
      const detail = state.activeDetail;
      if (hasCaseDiscrepancies(detail)) {
        const confirmed = Boolean(root.querySelector('#ho-final-disc-confirm')?.checked);
        if (!confirmed) {
          showToast('Please confirm review of flagged discrepancies before finalizing controlled closure.', 'err');
          return;
        }
      }
      const effective_at = fromDatetimeLocalToIso(root.querySelector('#ho-final-effective')?.value);
      const final_directions = String(root.querySelector('#ho-final-directions')?.value || '').trim();
      try {
        await handoverService.finalApproveAndCloseHandover(state.activeCaseId, {
          effective_at,
          final_directions,
          acknowledgeDiscrepancies: hasCaseDiscrepancies(detail)
            ? Boolean(root.querySelector('#ho-final-disc-confirm')?.checked)
            : true,
          authority_decisions: collectNhaAuthorityDecisions(detail),
        });
        state.queueTab = 'completed';
        await loadAll(true);
        render();
        showToast('Handover finalized, authority transfers applied, and v1 certificate locked.');
      } catch (err) {
        showToast(err?.message || 'Final approval failed.', 'err');
      }
    });

    root.querySelector('#btn-ho-add-amendment')?.addEventListener('click', openAmendmentModal);
    root.querySelector('#btn-ho-cancel-case')?.addEventListener('click', openCancelCaseModal);
  }

  function render() {
    const roleLabel = getRoleLabel(activeViewRole);
    const primaryActionHtml =
      !isExecViewer && canInitiate
        ? `<button type="button" class="btn btn-primary" id="btn-ho-initiate">+ Initiate Handover</button>`
        : '';
    const secondaryActionsHtml = `<button type="button" class="btn btn-outline" id="btn-ho-refresh">Refresh</button>`;

    const headerHtml = renderPageHeader({
      id: 'ho-page-header',
      bayTag: 'BAY 07 · HANDING / TAKING OVER',
      title: 'Handing / Taking Over',
      subtitle: `Structured charge transfer across Manager, Supervisor & Agency Head with separate NHA approval, formal onboarding & immutable A4 certificates · Active Role: ${roleLabel}`,
      badges: [
        { text: roleLabel, cls: isExecViewer ? 'badge-amber' : 'badge-navy' },
        { text: `${state.cases.length} Case(s)`, cls: 'badge-slate' },
      ],
      primaryActionHtml,
      secondaryActionsHtml,
    });

    const attnItems = buildAttentionItems();
    const attentionHtml = attnItems.length
      ? renderAttentionStrip({
          id: 'ho-attention-strip',
          title: 'Handover Actions Requiring Your Role',
          items: attnItems,
        })
      : '';

    const detailHtml = state.activeDetail
      ? `
        ${renderCaseHeaderAndStepper(state.activeDetail)}
        ${renderFiveCounterSummary(state.activeDetail)}
        ${renderPointsSection(state.activeDetail)}
        ${renderAuthoritiesSection(state.activeDetail)}
        ${renderWorkflowPanels(state.activeDetail)}
      `
      : `
        <section class="v-panel">
          <div class="ho-notice-banner">
            <span>${icon('fileText', 17)}</span>
            <div>Select a handover case from the queue above${canInitiate ? ' or click "+ Initiate Handover" to compile a new charge handover' : ''}.</div>
          </div>
        </section>
      `;

    root.innerHTML = `
      <div class="ho-root">
        ${headerHtml}
        ${renderReadOnlyBanner()}
        ${attentionHtml}
        ${renderQueueSection()}
        ${detailHtml}
      </div>
    `;
    setTopbarTitle(
      state.activeDetail?.handover_ref_no
        ? `Handover · ${state.activeDetail.handover_ref_no}`
        : 'Handing / Taking Over'
    );
    bindEvents();
  }

  root.innerHTML = '<div class="v-panel">Loading Handing / Taking Over bay…</div>';
  await loadAll(false);
  render();
}
