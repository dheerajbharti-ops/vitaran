// ============================================================================
// HANDING / TAKING OVER CHARGE SERVICE (Agency Head / MANAGER / Supervisor)
// Dual-Mode: Demo Sandbox (localStorage) + Live Supabase PostgreSQL
// Enforces Maker-Checker, Anti-Self-Approval, Immutable Snapshots & Audit Trail
// ============================================================================
import { IS_DEMO_MODE, supabase } from './supabase.js';
import { api } from './api.js';
import {
  loadDb,
  saveDb,
  getDemoSessionUser,
  appendDemoAudit,
  syncSha256Hex,
  sanitizeStaffRecord,
} from './demoStore.js';
import {
  DEFAULT_AGENCY_CONFIG,
  DEFAULT_HEAD_CAPABILITIES,
  DEFAULT_ONBOARDING_DELEGATION,
  HEAD_CAPABILITY_META,
  HEAD_SANCTION_LIMIT_INR,
  ROLE_META,
  getActiveViewRole,
  getUserActiveRoles,
  userHasRole,
} from '../data/areas.js';
import { daysUntil, getIstToday, sha256Hex } from './crypto.js';
import { buildHandoverCertificateHtml } from '../components/handoverPrint.js';

export const HANDOVER_LEVELS = {
  MANAGER: 'MANAGER',
  Supervisor: 'Supervisor',
  AGENCY_HEAD: 'AGENCY_HEAD',
};

export const HANDOVER_LEVEL_LABELS = {
  MANAGER: 'Manager Handing / Taking Over',
  Supervisor: 'Supervisor Handing / Taking Over',
  AGENCY_HEAD: 'Agency Head Handing / Taking Over',
};

export const HANDOVER_STATUSES = {
  DRAFT: 'DRAFT',
  AWAITING_REVIEW: 'AWAITING_REVIEW',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  RETURNED_FOR_CLARIFICATION: 'RETURNED_FOR_CLARIFICATION',
  ONBOARDING_PENDING: 'ONBOARDING_PENDING',
  AWAITING_INCOMING_ACK: 'AWAITING_INCOMING_ACK',
  APPROVED: 'APPROVED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

const HS = {
  DRAFT: 'DRAFT',
  AWAITING_REVIEW: 'AWAITING_REVIEW',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  RETURNED_FOR_CLARIFICATION: 'RETURNED_FOR_CLARIFICATION',
  ONBOARDING_PENDING: 'ONBOARDING_PENDING',
  AWAITING_INCOMING_ACK: 'AWAITING_INCOMING_ACK',
  APPROVED: 'APPROVED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

export const HANDOVER_STATUS_LABELS = {
  DRAFT: 'Draft',
  AWAITING_REVIEW: 'Awaiting review',
  AWAITING_APPROVAL: 'Awaiting approval',
  RETURNED_FOR_CLARIFICATION: 'Returned for clarification',
  ONBOARDING_PENDING: 'Onboarding pending',
  AWAITING_INCOMING_ACK: 'Awaiting incoming acknowledgement',
  APPROVED: 'Approved',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const HANDOVER_CATEGORIES = [
  { code: 'A', label: 'Responsibilities and duties' },
  { code: 'B', label: 'Ongoing operational activities' },
  { code: 'C', label: 'Pending tasks and actions' },
  { code: 'D', label: 'Outstanding correspondence and instructions' },
  { code: 'E', label: 'Personnel-related responsibilities' },
  { code: 'F', label: 'Assets, equipment and records under charge' },
  { code: 'G', label: 'Financial or administrative responsibilities' },
  { code: 'H', label: 'Delegated powers and authorities' },
  { code: 'I', label: 'Approvals pending' },
  { code: 'J', label: 'Issues, exceptions and unresolved matters' },
];

export const POINT_DISPOSITIONS = ['HANDOVER', 'RETAIN_OR_REASSIGN', 'OUTSTANDING', 'EXCLUDED'];

export const POINT_STATUSES = ['ACTIVE', 'PENDING', 'UNRESOLVED'];

export const TRANSFER_GROUPS = {
  HANDOVER: 'HANDOVER',
  RETAIN_OR_REASSIGN: 'RETAIN_OR_REASSIGN',
  OUTSTANDING: 'OUTSTANDING',
};

export const AUTHORITY_ACTIONS = {
  CONTINUE: 'CONTINUE',
  MODIFY: 'MODIFY',
  WITHDRAW: 'WITHDRAW',
  ASSIGN_NEW: 'ASSIGN_NEW',
  RETAIN_PENDING: 'RETAIN_PENDING',
};

export const ONBOARDING_CHECKLIST_ITEMS = [
  { key: 'responsibilities', label: 'Role responsibilities, standing duties & command boundaries explained' },
  { key: 'operational_points', label: 'All scoped handover points (Categories A–J) reviewed together' },
  { key: 'pending_matters', label: 'Pending tasks, approvals, open correspondence & SLAs walked through' },
  { key: 'records_registers', label: 'Physical folders, statutory registers, keys & digital vaults verified' },
  { key: 'delegated_authority', label: 'Delegated powers, capability switches & sanction limits clarified' },
  { key: 'immediate_attention', label: 'Issues, discrepancies & immediate attention items flagged' },
];

export const HANDOVER_ALLOWED_ROLES = [
  'SUPERADMIN',
  'EXECUTIVE_DIRECTOR',
  'BOARD_CHAIR',
  'AGENCY_HEAD',
  'OPS_MANAGER',
  'SHIFT_SUPERVISOR',
];

export const HANDOVER_READONLY_ROLES = ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];

const CATEGORY_LABEL_MAP = Object.fromEntries(HANDOVER_CATEGORIES.map((c) => [c.code, c.label]));
const INITIATOR_ROLES = ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN'];
const EXEC_ROLES = HANDOVER_READONLY_ROLES;
const VALID_CATEGORIES = HANDOVER_CATEGORIES.map((c) => c.code);
const VALID_TRANSFER_GROUPS = ['HANDOVER', 'RETAIN_OR_REASSIGN', 'RETAIN_REASSIGN', 'OUTSTANDING', 'EXCLUDED'];
const VALID_AUTHORITY_ACTIONS = Object.values(AUTHORITY_ACTIONS);
const EDITABLE_DRAFT_STATUSES = [HS.DRAFT, HS.RETURNED_FOR_CLARIFICATION];

function normalizeTransferGroup(rawGroup) {
  const g = String(rawGroup || '').trim().toUpperCase();
  if (g === 'RETAIN_REASSIGN') return 'RETAIN_OR_REASSIGN';
  return g;
}

function newUuid() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function staffHasAnyRole(staff, roles) {
  if (!staff || !Array.isArray(roles) || !roles.length) return false;
  const pool = new Set([
    staff.role,
    ...(Array.isArray(staff.active_roles) ? staff.active_roles : []),
    ...(Array.isArray(staff.assigned_roles) ? staff.assigned_roles : []),
  ].filter(Boolean));
  return roles.some((r) => pool.has(r));
}

function isStaffExecOnly(staff) {
  return staffHasAnyRole(staff, EXEC_ROLES) && !staffHasAnyRole(staff, ['SUPERADMIN']);
}

async function resolveAuthenticatedActor() {
  if (IS_DEMO_MODE) {
    const user = getDemoSessionUser();
    if (!user) throw new Error('ACCESS REVOKED: Active demo session required for handover operations.');
    return user;
  }
  if (!IS_DEMO_MODE && supabase) {
    const { data: authData, error: authErr } = await supabase.auth.getUser();
    if (authErr || !authData?.user?.id) {
      throw new Error('ACCESS REVOKED: Valid authenticated session required for handover operations.');
    }
    const { data: profile, error: profErr } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('user_id', authData.user.id)
      .maybeSingle();
    if (profErr || !profile) {
      throw new Error('ACCESS REVOKED: Staff profile not found for authenticated user.');
    }
    return sanitizeStaffRecord(profile);
  }
  const fallback = await api.getCurrentUser();
  if (!fallback) throw new Error('ACCESS REVOKED: Authenticated session required.');
  return fallback;
}

function getActorContext(user, { participantCase = null } = {}) {
  if (!user || !user.is_active || user.account_locked_at) {
    throw new Error('ACCESS REVOKED: Active, unlocked account required for handover operations.');
  }
  const activeRoles = getUserActiveRoles(user);
  const viewRole = String(getActiveViewRole(user) || user.role || activeRoles[0] || '').trim();
  const isCaseParticipant = Boolean(
    participantCase &&
      (String(user.user_id) === String(participantCase.incoming_user_id) ||
        String(user.user_id) === String(participantCase.outgoing_user_id))
  );
  const hasAllowedRole =
    isCaseParticipant ||
    HANDOVER_ALLOWED_ROLES.includes(viewRole) ||
    userHasRole(user, HANDOVER_ALLOWED_ROLES) ||
    staffHasAnyRole(user, HANDOVER_ALLOWED_ROLES);
  if (!hasAllowedRole) {
    const denyReason = 'Role is not permitted to access Handing / Taking Over workflows.';
    const nowIso = new Date().toISOString();
    const metadata = {
      action: 'ROLE_ACCESS',
      reason: denyReason,
      handover_id: participantCase?.handover_id || null,
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.handoverAuditEvents = db.handoverAuditEvents || [];
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: null,
        event_type: 'UNAUTHORIZED_ACTION_BLOCKED',
        actor_user_id: user?.user_id || null,
        actor_name: String(user?.full_name || 'Unknown'),
        actor_role: viewRole || '',
        summary: `Blocked unauthorized handover access (${viewRole || 'NONE'}): ${denyReason}`,
        metadata_json: metadata,
        created_at: nowIso,
      });
      appendDemoAudit(db, user, 'UNAUTHORIZED_ACTION_BLOCKED', metadata);
      saveDb(db);
    } else if (supabase) {
      Promise.resolve(
        supabase.from('login_audit_logs').insert({
          user_id: user?.user_id || null,
          full_name: String(user?.full_name || 'Unknown'),
          mobile_no: user?.mobile_no || '',
          role: viewRole || '',
          action_type: 'UNAUTHORIZED_ACTION_BLOCKED',
          metadata_json: metadata,
          ip_or_device: 'WEB-APP',
        })
      ).catch(() => {});
    }
    throw new Error(`ACCESS DENIED: ${denyReason}`);
  }
  const isSuper = viewRole === 'SUPERADMIN' || (userHasRole(user, ['SUPERADMIN']) && viewRole === 'SUPERADMIN');
  const isExec =
    HANDOVER_READONLY_ROLES.includes(viewRole) ||
    (userHasRole(user, HANDOVER_READONLY_ROLES) && !userHasRole(user, ['SUPERADMIN']));
  return {
    user,
    viewRole,
    activeRoles,
    isSuper,
    isExec,
    displayName: viewRole === 'SUPERADMIN' ? 'Platform Admin' : String(user.full_name || 'Staff'),
  };
}

async function logUnauthorizedMutationBlocked(handoverId, ctx, actionName, reason) {
  const nowIso = new Date().toISOString();
  const metadata = { action: actionName, reason, handover_id: handoverId || null };
  if (IS_DEMO_MODE) {
    const db = loadDb();
    db.handoverAuditEvents = db.handoverAuditEvents || [];
    db.handoverAuditEvents.unshift({
      event_id: newUuid(),
      handover_id: handoverId || null,
      event_type: 'UNAUTHORIZED_ACTION_BLOCKED',
      actor_user_id: ctx?.user?.user_id || null,
      actor_name: ctx?.displayName || 'Unknown',
      actor_role: ctx?.viewRole || '',
      summary: `Blocked unauthorized handover mutation (${actionName}): ${reason}`,
      metadata_json: metadata,
      created_at: nowIso,
    });
    appendDemoAudit(db, ctx?.user, 'UNAUTHORIZED_ACTION_BLOCKED', metadata);
    saveDb(db);
    return;
  }
  if (supabase) {
    if (handoverId) {
      try {
        await supabase.from('handover_audit_events').insert({
          event_id: newUuid(),
          handover_id: handoverId,
          event_type: 'UNAUTHORIZED_ACTION_BLOCKED',
          actor_user_id: ctx?.user?.user_id || null,
          actor_name: ctx?.displayName || 'Unknown',
          actor_role: ctx?.viewRole || '',
          summary: `Blocked unauthorized handover mutation (${actionName}): ${reason}`,
          metadata_json: metadata,
        });
      } catch {
        // non-fatal
      }
    }
    try {
      await supabase.from('login_audit_logs').insert({
        user_id: ctx?.user?.user_id || null,
        full_name: ctx?.displayName || 'Unknown',
        mobile_no: ctx?.user?.mobile_no || '',
        role: ctx?.viewRole || '',
        action_type: 'UNAUTHORIZED_ACTION_BLOCKED',
        metadata_json: metadata,
        ip_or_device: 'WEB-APP',
      });
    } catch {
      // non-fatal
    }
  }
}

async function assertNotExecViewer(ctx, handoverId = null, actionName = 'MUTATION') {
  if (ctx.isExec) {
    const msg = 'ACCESS DENIED (READ-ONLY EXECUTIVE): Board Chair / Executive Director executive view is strictly read-only.';
    await logUnauthorizedMutationBlocked(handoverId, ctx, actionName, msg);
    throw new Error(msg);
  }
}

async function assertNotLocked(caseRecord, ctx, actionName = 'MUTATION') {
  if (caseRecord?.locked_at || caseRecord?.status === HS.COMPLETED) {
    const msg = 'This handover record is locked after finalization. Use Add Formal Amendment instead.';
    await logUnauthorizedMutationBlocked(caseRecord?.handover_id || null, ctx, actionName, msg);
    throw new Error(msg);
  }
}

async function assertCanInitiateOrEditDraft(ctx, handoverId = null, actionName = 'EDIT_DRAFT') {
  await assertNotExecViewer(ctx, handoverId, actionName);
  if (!INITIATOR_ROLES.includes(ctx.viewRole)) {
    const msg = 'ACCESS DENIED: Only Agency Head, Manager, Supervisor (SHIFT_SUPERVISOR), or Platform Admin (SUPERADMIN) can initiate or edit handover drafts.';
    await logUnauthorizedMutationBlocked(handoverId, ctx, actionName, msg);
    throw new Error(msg);
  }
}

async function assertIsNhaForCase(ctx, caseRecord, actionName = 'NHA_ACTION') {
  await assertNotExecViewer(ctx, caseRecord?.handover_id || null, actionName);
  if (ctx.user.user_id === caseRecord.outgoing_user_id) {
    const msg = 'SELF_APPROVAL_FORBIDDEN: Outgoing charge holder cannot review, approve, or amend their own handover.';
    await logUnauthorizedMutationBlocked(caseRecord.handover_id, ctx, actionName, msg);
    throw new Error(msg);
  }
  const requiredRole = caseRecord.next_higher_authority_role;
  if (caseRecord.handover_level === HANDOVER_LEVELS.AGENCY_HEAD || requiredRole === 'SUPERADMIN') {
    if (!(userHasRole(ctx.user, ['SUPERADMIN']) && ctx.viewRole === 'SUPERADMIN')) {
      const msg = 'ACCESS DENIED: Approving Next Higher Authority for Agency Head handover is strictly Platform Admin (SUPERADMIN) only.';
      await logUnauthorizedMutationBlocked(caseRecord.handover_id, ctx, actionName, msg);
      throw new Error(msg);
    }
    return;
  }
  if (ctx.viewRole !== requiredRole) {
    const label = ROLE_META[requiredRole]?.label || requiredRole;
    const msg = `ACCESS DENIED: Next Higher Authority for this handover is ${label} (${requiredRole}).`;
    await logUnauthorizedMutationBlocked(caseRecord.handover_id, ctx, actionName, msg);
    throw new Error(msg);
  }
}

async function assertCanCancel(ctx, caseRecord) {
  await assertNotExecViewer(ctx, caseRecord?.handover_id || null, 'CANCEL_HANDOVER');
  await assertNotLocked(caseRecord, ctx, 'CANCEL_HANDOVER');
  const isParticipantInitiator = INITIATOR_ROLES.includes(ctx.viewRole);
  if (!isParticipantInitiator) {
    const msg = 'ACCESS DENIED: Insufficient privileges to cancel handover case.';
    await logUnauthorizedMutationBlocked(caseRecord?.handover_id || null, ctx, 'CANCEL_HANDOVER', msg);
    throw new Error(msg);
  }
  if ([HS.APPROVED, HS.COMPLETED].includes(caseRecord.status)) {
    const msg = 'IMMUTABILITY_ERROR: Approved or completed handover cases are locked and cannot be cancelled.';
    await logUnauthorizedMutationBlocked(caseRecord?.handover_id || null, ctx, 'CANCEL_HANDOVER', msg);
    throw new Error(msg);
  }
  if (caseRecord.status === HS.CANCELLED) {
    throw new Error('Handover case is already cancelled.');
  }
}

function validateHandoverLevel(level) {
  const clean = String(level || '').trim().toUpperCase();
  if (!Object.values(HANDOVER_LEVELS).includes(clean)) {
    throw new Error('Invalid handover level (expected MANAGER, Supervisor, or Agency Head).');
  }
  return clean;
}

function levelPrimaryRole(level) {
  if (level === HANDOVER_LEVELS.AGENCY_HEAD) return 'AGENCY_HEAD';
  if (level === HANDOVER_LEVELS.MANAGER) return 'OPS_MANAGER';
  return 'SHIFT_SUPERVISOR';
}

function computeHierarchyForLevel(level, activeStaff) {
  if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
    const nhaUsers = activeStaff.filter((s) => staffHasAnyRole(s, ['SUPERADMIN']));
    return {
      nhaRole: 'SUPERADMIN',
      nhaUsers,
      onboardingConductors: [
        { code: 'OUTGOING_HEAD', role: 'OUTGOING_HEAD', label: 'Outgoing Agency Head' },
        { code: 'SUPERADMIN', role: 'SUPERADMIN', label: 'Platform Admin (System Administration)' },
      ],
    };
  }
  if (level === HANDOVER_LEVELS.MANAGER) {
    const oicUsers = activeStaff.filter((s) => staffHasAnyRole(s, ['AGENCY_HEAD']));
    if (oicUsers.length > 0) {
      return {
        nhaRole: 'AGENCY_HEAD',
        nhaUsers: oicUsers,
        onboardingConductors: [
          { code: 'OUTGOING_MANAGER', role: 'OUTGOING_MANAGER', label: 'Outgoing Manager' },
          { code: 'AGENCY_HEAD', role: 'AGENCY_HEAD', label: 'Agency Head (NHA)' },
        ],
      };
    }
    const superUsers = activeStaff.filter((s) => staffHasAnyRole(s, ['SUPERADMIN']));
    return {
      nhaRole: 'SUPERADMIN',
      nhaUsers: superUsers,
      onboardingConductors: [
        { code: 'OUTGOING_MANAGER', role: 'OUTGOING_MANAGER', label: 'Outgoing Manager' },
        { code: 'SUPERADMIN', role: 'SUPERADMIN', label: 'Platform Admin (NHA Fallback)' },
      ],
    };
  }
  // Supervisor level: NHA is OPS_MANAGER, fallback to Agency Head if no active Manager exists (or SUPERADMIN if neither)
  const mgrUsers = activeStaff.filter((s) => staffHasAnyRole(s, ['OPS_MANAGER']));
  if (mgrUsers.length > 0) {
    return {
      nhaRole: 'OPS_MANAGER',
      nhaUsers: mgrUsers,
      onboardingConductors: [
        { code: 'OUTGOING_SUP', role: 'OUTGOING_SUP', label: 'Outgoing Supervisor' },
        { code: 'OPS_MANAGER', role: 'OPS_MANAGER', label: 'Manager (NHA)' },
      ],
    };
  }
  const oicUsers = activeStaff.filter((s) => staffHasAnyRole(s, ['AGENCY_HEAD']));
  if (oicUsers.length > 0) {
    return {
      nhaRole: 'AGENCY_HEAD',
      nhaUsers: oicUsers,
      onboardingConductors: [
        { code: 'OUTGOING_SUP', role: 'OUTGOING_SUP', label: 'Outgoing Supervisor' },
        { code: 'AGENCY_HEAD', role: 'AGENCY_HEAD', label: 'Agency Head (NHA Fallback)' },
      ],
    };
  }
  const superUsers = activeStaff.filter((s) => staffHasAnyRole(s, ['SUPERADMIN']));
  return {
    nhaRole: 'SUPERADMIN',
    nhaUsers: superUsers,
    onboardingConductors: [
      { code: 'OUTGOING_SUP', role: 'OUTGOING_SUP', label: 'Outgoing Supervisor' },
      { code: 'SUPERADMIN', role: 'SUPERADMIN', label: 'Platform Admin (NHA Fallback)' },
    ],
  };
}

async function fetchActiveStaffList() {
  if (IS_DEMO_MODE) {
    const db = loadDb();
    return (db.staff || [])
      .filter((s) => s.is_active && !s.account_locked_at)
      .map((s) => sanitizeStaffRecord(s));
  }
  const { data, error } = await supabase
    .from('staff_profiles')
    .select('*')
    .eq('is_active', true)
    .is('account_locked_at', null)
    .order('role_rank', { ascending: true })
    .order('full_name', { ascending: true });
  if (error) throw error;
  return (data || []).map((s) => sanitizeStaffRecord(s));
}

async function safeSelect(table, orderCol = null) {
  try {
    let q = supabase.from(table).select('*');
    if (orderCol) q = q.order(orderCol, { ascending: false });
    const { data, error } = await q;
    if (error) return [];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function loadOperationalBundle(callerUser = null) {
  if (IS_DEMO_MODE) {
    const db = loadDb();
    return {
      staff: (db.staff || []).map((s) => sanitizeStaffRecord(s)),
      config: db.config || DEFAULT_AGENCY_CONFIG,
      oicDirectives: db.oicDirectives || [],
      delegatedTasks: db.delegatedTasks || [],
      alerts: db.alerts || [],
      criticalMismatches: db.criticalMismatches || [],
      agencyExpenses: db.agencyExpenses || [],
      cashAdvanceDrawals: db.cashAdvanceDrawals || [],
      cashAdvanceRequisitions: db.cashAdvanceRequisitions || [],
      creditSales: db.creditSales || [],
      vehicles: db.vehicles || [],
      complianceDocs: db.complianceDocs || [],
      fireEquipment: db.fireEquipment || [],
      ioclAuditSchedules: db.ioclAuditSchedules || [],
      complaints: db.complaints || [],
      documentPrintRequests: db.documentPrintRequests || [],
      dailySurpriseChecks: db.dailySurpriseChecks || [],
      employeeTrainingRecords: db.employeeTrainingRecords || [],
      itSecurityLogs: db.itSecurityLogs || [],
      reportSnoozeRequests: db.reportSnoozeRequests || [],
      managerReports: db.managerReports || [],
      godownChecklists: db.godownChecklists || [],
      eodSignoffs: db.eodSignoffs || [],
      dssRecords: db.dssRecords || [],
      trips: db.trips || [],
      stockEntries: db.stockEntries || [],
      monthlyAttendanceSignoffs: db.monthlyAttendanceSignoffs || [],
      passwordResetRequests: db.passwordResetRequests || [],
      agencyPrintFormats: db.agencyPrintFormats || {},
      repairs: db.repairs || [],
      fireAudits: db.fireAudits || [],
      outcampusPending: db.outcampusPending || [],
    };
  }

  const [
    staff,
    config,
    oicDirectives,
    delegatedTasks,
    alerts,
    criticalMismatches,
    agencyExpenses,
    cashAdvanceDrawals,
    cashAdvanceRequisitions,
    creditSales,
    vehicles,
    complianceDocs,
    fireEquipment,
    ioclAuditSchedules,
    complaints,
    documentPrintRequests,
    dailySurpriseChecks,
    employeeTrainingRecords,
    itSecurityLogs,
    reportSnoozeRequests,
    managerReports,
    godownChecklists,
    eodSignoffs,
    dssRecords,
    trips,
    stockEntries,
    monthlyAttendanceSignoffs,
    passwordResetRequests,
    printFormatsArr,
    repairs,
    fireAudits,
    outcampusPending,
  ] = await Promise.all([
    safeSelect('staff_profiles', 'role_rank'),
    api.getConfig(callerUser),
    safeSelect('head_directives', 'created_at'),
    safeSelect('delegated_tasks', 'created_at'),
    safeSelect('operational_alerts', 'created_at'),
    safeSelect('critical_data_mismatches', 'logged_at'),
    safeSelect('agency_expenses', 'created_at'),
    safeSelect('cash_advance_drawals', 'created_at'),
    safeSelect('cash_advance_requisitions', 'created_at'),
    safeSelect('credit_sales', 'logged_at'),
    safeSelect('vehicle_compliance'),
    safeSelect('agency_compliance_docs'),
    safeSelect('fire_safety_equipment'),
    safeSelect('iocl_audit_schedules'),
    safeSelect('complaints_1906_log', 'received_at'),
    safeSelect('document_print_requests', 'requested_at'),
    safeSelect('daily_surprise_checks', 'check_date'),
    safeSelect('employee_training_records', 'training_date'),
    safeSelect('it_security_logs', 'log_date'),
    safeSelect('report_snooze_requests', 'requested_at'),
    safeSelect('manager_daily_reports', 'submitted_at'),
    safeSelect('godown_safety_checklists', 'check_date'),
    safeSelect('eod_stock_signoffs', 'stock_date'),
    safeSelect('daily_sales_summaries', 'sales_date'),
    safeSelect('driver_vehicle_logs', 'trip_date'),
    safeSelect('godown_stock_entries', 'created_at'),
    safeSelect('monthly_attendance_signoffs'),
    safeSelect('password_reset_requests', 'requested_at'),
    safeSelect('agency_print_formats'),
    safeSelect('vehicle_repairs_log', 'repair_date'),
    safeSelect('fire_safety_audits', 'audit_date'),
    safeSelect('outcampus_pending', 'report_date'),
  ]);

  const agencyPrintFormats = {};
  (printFormatsArr || []).forEach((f) => {
    if (f?.format_key) agencyPrintFormats[f.format_key] = f;
  });

  return {
    staff: (staff || []).map((s) => sanitizeStaffRecord(s)),
    config: config || DEFAULT_AGENCY_CONFIG,
    oicDirectives,
    delegatedTasks,
    alerts,
    criticalMismatches,
    agencyExpenses,
    cashAdvanceDrawals,
    cashAdvanceRequisitions,
    creditSales,
    vehicles,
    complianceDocs,
    fireEquipment,
    ioclAuditSchedules,
    complaints,
    documentPrintRequests,
    dailySurpriseChecks,
    employeeTrainingRecords,
    itSecurityLogs,
    reportSnoozeRequests,
    managerReports,
    godownChecklists,
    eodSignoffs,
    dssRecords,
    trips,
    stockEntries,
    monthlyAttendanceSignoffs,
    passwordResetRequests,
    agencyPrintFormats,
    repairs,
    fireAudits,
    outcampusPending,
  };
}

function extractLiveRecordStatus(sourceTable, rec) {
  if (!sourceTable || !rec) {
    return {
      status_code: 'RECORD_MISSING',
      status_label: 'Record no longer found in live table',
      fingerprint: 'MISSING',
    };
  }
  switch (sourceTable) {
    case 'head_directives': {
      const code = String(rec.status || 'OPEN');
      return {
        status_code: code,
        status_label: `${code}${rec.reported_eod_date ? ` (EOD ${rec.reported_eod_date})` : ''}`,
        fingerprint: `${code}|${rec.reported_eod_date || ''}`,
      };
    }
    case 'delegated_tasks': {
      const code = String(rec.status || 'PENDING');
      return {
        status_code: code,
        status_label: `${code}${rec.manager_ok_at ? ' (Mgr OK)' : rec.sup_auth_at ? ' (Supervisor Auth)' : ''}`,
        fingerprint: `${code}|${rec.assigned_to_user_id || ''}|${rec.created_by || ''}|${rec.manager_ok_at || ''}`,
      };
    }
    case 'operational_alerts': {
      const resolved = Boolean(rec.acknowledged_at);
      return {
        status_code: resolved ? 'ACKNOWLEDGED' : 'UNACKNOWLEDGED',
        status_label: resolved ? `Acknowledged by ${rec.acknowledged_name || 'Staff'}` : `${rec.severity || 'WARNING'} — Unacknowledged`,
        fingerprint: `${resolved}|${rec.acknowledged_at || ''}|${rec.snoozed_until || ''}`,
      };
    }
    case 'critical_data_mismatches': {
      const resolved = Boolean(rec.resolved_at);
      return {
        status_code: resolved ? 'RESOLVED' : 'OPEN',
        status_label: resolved ? `Resolved by ${rec.resolved_by_name || 'Manager'}` : 'Open Mismatch',
        fingerprint: `${resolved}|${rec.resolved_at || ''}`,
      };
    }
    case 'agency_expenses': {
      const code = String(rec.status || 'PENDING_ACCOUNTS');
      return {
        status_code: code,
        status_label: `${code}${rec.head_decision ? ` (${rec.head_decision})` : ''}`,
        fingerprint: `${code}|${rec.head_decision || ''}|${rec.head_action_at || ''}`,
      };
    }
    case 'cash_advance_drawals': {
      const code = String(rec.status || 'ACTIVE');
      return {
        status_code: code,
        status_label: `${code} (Holder: ${rec.holder_name || '—'})`,
        fingerprint: `${code}|${rec.holder_user_id || ''}|${rec.closed_at || ''}`,
      };
    }
    case 'cash_advance_requisitions': {
      const code = String(rec.status || 'PENDING_ACCOUNTS');
      return {
        status_code: code,
        status_label: code,
        fingerprint: `${code}|${rec.reviewed_at || ''}`,
      };
    }
    case 'credit_sales': {
      const cleared = rec.status === 'CLEARED' || (rec.balance_due !== undefined && Number(rec.balance_due) <= 0);
      const code = cleared ? 'CLEARED' : String(rec.status || 'CREDIT_PENDING');
      return {
        status_code: code,
        status_label: cleared ? `Cleared (${rec.payment_ref || 'Settled'})` : `CREDIT_PENDING (Due ${rec.due_date || '—'})`,
        fingerprint: `${code}|${rec.balance_due ?? ''}|${rec.cleared_at || ''}`,
      };
    }
    case 'complaints_1906_log': {
      const code = String(rec.status || 'OPEN');
      return {
        status_code: code,
        status_label: `${code}${rec.resolved_at ? ' (Resolved)' : ''}`,
        fingerprint: `${code}|${rec.resolved_at || ''}`,
      };
    }
    case 'document_print_requests': {
      const code = String(rec.status || 'PENDING_PRINT');
      return {
        status_code: code,
        status_label: code === 'PRINTED_FILED' ? `Printed & Filed by ${rec.printed_by_name || 'Supervisor'}` : 'PENDING_PRINT',
        fingerprint: `${code}|${rec.printed_at || ''}`,
      };
    }
    case 'daily_surprise_checks': {
      const code = String(rec.status || 'ASSIGNED');
      return {
        status_code: code,
        status_label: `${code}${rec.outcome ? ` (${rec.outcome})` : ''}`,
        fingerprint: `${code}|${rec.head_reviewed_at || ''}|${rec.submitted_at || ''}`,
      };
    }
    case 'employee_training_records': {
      const acked = Boolean(rec.head_acknowledged_at);
      return {
        status_code: acked ? 'HEAD_ACKNOWLEDGED' : 'PENDING_HEAD_ACK',
        status_label: acked ? `Acknowledged by ${rec.head_acknowledged_name || 'AGENCY_HEAD'}` : 'Pending Agency Head Acknowledgement',
        fingerprint: `${acked}|${rec.head_acknowledged_at || ''}`,
      };
    }
    case 'it_security_logs': {
      const rev = Boolean(rec.head_reviewed_at);
      return {
        status_code: rev ? 'HEAD_REVIEWED' : 'PENDING_HEAD_REVIEW',
        status_label: rev ? `Reviewed by ${rec.head_reviewed_name || 'AGENCY_HEAD'}` : 'Pending Agency Head Review',
        fingerprint: `${rev}|${rec.head_reviewed_at || ''}`,
      };
    }
    case 'report_snooze_requests': {
      const code = String(rec.status || 'PENDING_HEAD');
      return {
        status_code: code,
        status_label: code,
        fingerprint: `${code}|${rec.head_at || ''}`,
      };
    }
    case 'manager_daily_reports': {
      const acked = Boolean(rec.head_acknowledged_at);
      return {
        status_code: acked ? 'HEAD_ACKNOWLEDGED' : 'PENDING_HEAD_ACK',
        status_label: acked ? `Acknowledged by ${rec.head_acknowledged_name || 'AGENCY_HEAD'}` : 'Pending Agency Head Acknowledgement',
        fingerprint: `${acked}|${rec.head_acknowledged_at || ''}`,
      };
    }
    case 'godown_safety_checklists': {
      const state = rec.is_locked ? 'LOCKED' : rec.sup_verified_at ? 'SUP_VERIFIED' : 'PENDING_SUP_VERIFY';
      return {
        status_code: state,
        status_label: state,
        fingerprint: `${rec.is_locked}|${rec.sup_verified_at || ''}|${rec.mgr_authenticated_at || ''}`,
      };
    }
    case 'eod_stock_signoffs': {
      const state = rec.head_countersigned_at ? 'HEAD_COUNTERSIGNED' : rec.is_locked ? 'MGR_LOCKED_PENDING_HEAD' : 'DRAFT';
      return {
        status_code: state,
        status_label: state,
        fingerprint: `${state}|${rec.head_countersigned_at || ''}`,
      };
    }
    case 'daily_sales_summaries': {
      const state = rec.is_locked ? 'LOCKED' : rec.accounts_verified_at ? 'ACCOUNTS_VERIFIED' : 'BILLING_PREPARED';
      return {
        status_code: state,
        status_label: `${state} (Recon: ${rec.payment_recon_status || 'PAID_CONFIRMED'})`,
        fingerprint: `${state}|${rec.is_locked}|${rec.manager_countersigned_at || ''}`,
      };
    }
    case 'driver_vehicle_logs': {
      const code = String(rec.corroboration_status || 'PENDING');
      return {
        status_code: code,
        status_label: code,
        fingerprint: `${code}|${rec.corroborated_at || ''}|${rec.forwarded_to_head}`,
      };
    }
    case 'godown_stock_entries': {
      const state = rec.manager_checks_completed_at ? 'MGR_STAGE2_DONE' : 'PENDING_MGR_STAGE2';
      return {
        status_code: state,
        status_label: state,
        fingerprint: `${state}|${rec.manager_checks_completed_at || ''}`,
      };
    }
    case 'vehicle_compliance': {
      const minDays = Math.min(
        ...[rec.puc_valid_upto, rec.insurance_valid_upto, rec.fire_extinguisher_due, rec.fitness_valid_upto]
          .filter(Boolean)
          .map((d) => daysUntil(d))
          .filter((n) => n !== null)
      );
      const label = Number.isFinite(minDays) ? `Nearest expiry in ${minDays}d` : 'Active';
      return {
        status_code: rec.is_active ? 'ACTIVE' : 'INACTIVE',
        status_label: label,
        fingerprint: `${rec.puc_valid_upto || ''}|${rec.insurance_valid_upto || ''}|${rec.fire_extinguisher_due || ''}|${rec.fitness_valid_upto || ''}`,
      };
    }
    case 'agency_compliance_docs': {
      return {
        status_code: 'ACTIVE',
        status_label: `Valid to ${rec.valid_to} (Next due ${rec.next_due_date})`,
        fingerprint: `${rec.valid_to || ''}|${rec.next_due_date || ''}`,
      };
    }
    case 'fire_safety_equipment': {
      return {
        status_code: rec.pressure_gauge_ok ? 'GAUGE_OK' : 'GAUGE_FAULT',
        status_label: `Valid upto ${rec.valid_upto}${rec.pressure_gauge_ok ? '' : ' (Gauge Fault)'}`,
        fingerprint: `${rec.valid_upto || ''}|${rec.pressure_gauge_ok}`,
      };
    }
    case 'iocl_audit_schedules': {
      const d = daysUntil(rec.next_due_date);
      return {
        status_code: d !== null && d < 0 ? 'OVERDUE' : 'DUE_SOON',
        status_label: `Next due ${rec.next_due_date}${d !== null ? ` (${d}d)` : ''}`,
        fingerprint: `${rec.last_action_date || ''}|${rec.next_due_date || ''}`,
      };
    }
    case 'vehicle_repairs_log': {
      const ver = Boolean(rec.verified_at);
      return {
        status_code: ver ? 'VERIFIED' : 'PENDING_VERIFY',
        status_label: ver ? `Verified by ${rec.verified_by_name || 'Manager'}` : 'Pending Verification',
        fingerprint: `${ver}|${rec.verified_at || ''}`,
      };
    }
    case 'monthly_attendance_signoffs': {
      const code = String(rec.status || 'MANAGER_AUTHENTICATED');
      return {
        status_code: code,
        status_label: code,
        fingerprint: `${code}|${rec.head_countersigned_at || ''}`,
      };
    }
    case 'password_reset_requests': {
      const code = String(rec.status || 'PENDING');
      return {
        status_code: code,
        status_label: code,
        fingerprint: `${code}|${rec.reviewed_at || ''}`,
      };
    }
    case 'agency_print_formats': {
      const code = String(rec.approval_status || 'APPROVED');
      return {
        status_code: code,
        status_label: code,
        fingerprint: `${code}|${rec.template_version || 1}`,
      };
    }
    case 'staff_profiles': {
      const state = !rec.is_active
        ? 'INACTIVE'
        : rec.account_locked_at
        ? 'LOCKED'
        : rec.must_change_password
        ? 'MUST_CHANGE_PW'
        : 'ACTIVE';
      return {
        status_code: state,
        status_label: state,
        fingerprint: `${state}|${rec.hssc_cert_no || ''}|${rec.security_pass_valid_till || ''}|${rec.safety_training_valid_upto || ''}`,
      };
    }
    case 'agency_config': {
      return {
        status_code: 'CONFIG',
        status_label: `Godown IC: ${rec.godownInchargeName || rec.godownInchargeUserId || '—'} | Areas Gov: ${rec.areasGovernance?.status || '—'}`,
        fingerprint: `${rec.godownInchargeUserId || ''}|${rec.areasGovernance?.status || ''}|${rec.version_no || 1}`,
      };
    }
    default:
      return {
        status_code: 'ACTIVE',
        status_label: 'Active',
        fingerprint: 'ACTIVE',
      };
  }
}

function findLiveRecordInBundle(bundle, sourceTable, sourceRecordId) {
  if (!sourceTable || !sourceRecordId) return null;
  if (sourceTable === 'agency_config') return bundle.config || null;
  if (sourceTable === 'agency_print_formats') return bundle.agencyPrintFormats?.[sourceRecordId] || null;
  const tableLookup = {
    head_directives: [bundle.oicDirectives, 'directive_id'],
    delegated_tasks: [bundle.delegatedTasks, 'task_id'],
    operational_alerts: [bundle.alerts, 'alert_id'],
    critical_data_mismatches: [bundle.criticalMismatches, 'mismatch_id'],
    agency_expenses: [bundle.agencyExpenses, 'expense_id'],
    cash_advance_drawals: [bundle.cashAdvanceDrawals, 'drawal_id'],
    cash_advance_requisitions: [bundle.cashAdvanceRequisitions, 'requisition_id'],
    credit_sales: [bundle.creditSales, 'credit_sale_id'],
    vehicle_compliance: [bundle.vehicles, 'vehicle_id'],
    agency_compliance_docs: [bundle.complianceDocs, 'doc_id'],
    fire_safety_equipment: [bundle.fireEquipment, 'equip_id'],
    iocl_audit_schedules: [bundle.ioclAuditSchedules, 'schedule_id'],
    complaints_1906_log: [bundle.complaints, 'complaint_id'],
    document_print_requests: [bundle.documentPrintRequests, 'request_id'],
    daily_surprise_checks: [bundle.dailySurpriseChecks, 'check_id'],
    employee_training_records: [bundle.employeeTrainingRecords, 'record_id'],
    it_security_logs: [bundle.itSecurityLogs, 'log_id'],
    report_snooze_requests: [bundle.reportSnoozeRequests, 'snooze_id'],
    manager_daily_reports: [bundle.managerReports, 'report_id'],
    godown_safety_checklists: [bundle.godownChecklists, 'checklist_id'],
    eod_stock_signoffs: [bundle.eodSignoffs, 'signoff_id'],
    daily_sales_summaries: [bundle.dssRecords, 'dss_id'],
    driver_vehicle_logs: [bundle.trips, 'trip_id'],
    godown_stock_entries: [bundle.stockEntries, 'entry_id'],
    monthly_attendance_signoffs: [bundle.monthlyAttendanceSignoffs, 'signoff_id'],
    password_reset_requests: [bundle.passwordResetRequests, 'request_id'],
    staff_profiles: [bundle.staff, 'user_id'],
    vehicle_repairs_log: [bundle.repairs || [], 'repair_id'],
    fire_safety_audits: [bundle.fireAudits || [], 'audit_id'],
    outcampus_pending: [bundle.outcampusPending || [], 'pending_id'],
  };
  const pair = tableLookup[sourceTable];
  if (!pair) return null;
  const [rows, idKey] = pair;
  return (rows || []).find((r) => String(r?.[idKey] || '') === String(sourceRecordId)) || null;
}

function compileLiveHandoverPoints({ level, outgoingUser, incomingUser, bundle }) {
  const points = [];
  const cfg = bundle.config || DEFAULT_AGENCY_CONFIG;
  const catCounters = {};
  const pushPoint = ({
    category_code,
    source_table,
    source_record_id,
    title,
    description,
    matter_state = 'ACTIVE',
    pending_action = '',
    transfer_group = null,
    discrepancy_flag = false,
    discrepancy_note = '',
    responsible_person = '',
    supporting_record = '',
    last_updated_at = null,
    liveRecord = null,
  }) => {
    const liveStatus = extractLiveRecordStatus(source_table, liveRecord);
    const seq = (catCounters[category_code] = (catCounters[category_code] || 0) + 1);
    const pointRefNo = `PT-${category_code}-${String(seq).padStart(3, '0')}`;
    const resolvedGroup = transfer_group || (matter_state === 'UNRESOLVED' ? TRANSFER_GROUPS.OUTSTANDING : TRANSFER_GROUPS.HANDOVER);
    const updatedAt =
      last_updated_at ||
      liveRecord?.updated_at ||
      liveRecord?.created_at ||
      liveRecord?.logged_at ||
      liveRecord?.requested_at ||
      new Date().toISOString();
    points.push({
      point_ref_no: pointRefNo,
      category_code,
      category_label: CATEGORY_LABEL_MAP[category_code] || category_code,
      source_origin: 'AUTO',
      source_table,
      source_record_id: String(source_record_id || ''),
      title: String(title || '').trim(),
      description: String(description || '').trim(),
      matter_state,
      point_status: matter_state,
      last_updated_at: updatedAt,
      responsible_person: String(responsible_person || outgoingUser?.full_name || '').trim(),
      supporting_record: String(supporting_record || `${source_table}${source_record_id ? `#${source_record_id}` : ''}`).trim(),
      pending_action: String(pending_action || '').trim(),
      transfer_group: resolvedGroup,
      disposition: resolvedGroup,
      proposed_receiver_user_id: incomingUser?.user_id || null,
      proposed_receiver_name: incomingUser?.full_name || '',
      receiving_user_id: incomingUser?.user_id || null,
      receiving_name: incomingUser?.full_name || '',
      exclusion_reason: '',
      discrepancy_flag: Boolean(discrepancy_flag),
      discrepancy_flagged: Boolean(discrepancy_flag),
      discrepancy_note: String(discrepancy_note || '').trim(),
      remarks: '',
      attachments_json: [],
      is_newly_added: false,
      is_manual: false,
      incoming_ack_status: null,
      incoming_ack_note: '',
      live_status_snapshot: liveStatus,
    });
  };

  // --- A. Responsibilities and duties ---
  if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
    pushPoint({
      category_code: 'A',
      source_table: 'agency_config',
      source_record_id: 'head_command_charter',
      title: `Agency Head Agency Command & Statutory Oversight (${cfg.agencyName || 'VITARAN'})`,
      description: `Overall command of SAP ${cfg.sapCode || '000000'}, ~${cfg.activeConsumers || 4000} active Indane consumers, month-end EOD/attendance reviews, and IOCL Area Office liaison (${cfg.fieldOfficerEmail || ''}).`,
      matter_state: 'ACTIVE',
      pending_action: 'Assume Agency Head command sign-off & monthly review cadence',
      liveRecord: cfg,
    });
  } else if (level === HANDOVER_LEVELS.MANAGER) {
    pushPoint({
      category_code: 'A',
      source_table: 'agency_config',
      source_record_id: 'manager_ops_charter',
      title: 'Manager Daily 6-Stage Corroboration, EOD Stock Lock & DSS Authentication',
      description: 'Daily Morning/Evening reports to Agency Head, 4-way trip corroboration, EOD physical stock lock, 2-Page DSS Stage-3 authentication, and staff roster/RPL oversight.',
      matter_state: 'ACTIVE',
      pending_action: 'Maintain daily EOD lock, 6-doc stack & DSS authentication',
      liveRecord: cfg,
    });
  } else {
    pushPoint({
      category_code: 'A',
      source_table: 'agency_config',
      source_record_id: 'sup_supervisor_charter',
      title: 'Supervisor Print Queue, Godown Safety Verification & IT Security Audits',
      description: 'Custodian of A4 Supervisor Print Queue, daily physical filing certification, Godown Safety Checklist Stage-2 verification, and PC/SDMS least-privilege logs.',
      matter_state: 'ACTIVE',
      pending_action: 'Clear pending print queue & verify daily godown safety checks',
      liveRecord: cfg,
    });
  }

  if (cfg.godownInchargeUserId && cfg.godownInchargeUserId === outgoingUser.user_id) {
    pushPoint({
      category_code: 'A',
      source_table: 'agency_config',
      source_record_id: 'godownInchargeUserId',
      title: `Designated Godown Incharge Responsibility (${cfg.godownInchargeName || outgoingUser.full_name})`,
      description: 'Active Godown Incharge designation controlling bay stock accountability, Gate In/Out, and Stage-1 plant receipt checks.',
      matter_state: 'ACTIVE',
      pending_action: 'Transfer Godown Incharge designation on final approval',
      liveRecord: cfg,
    });
  }

  if (level === HANDOVER_LEVELS.AGENCY_HEAD || level === HANDOVER_LEVELS.MANAGER) {
    (bundle.oicDirectives || [])
      .filter((d) => d.directive_type === 'POLICY_ONLY' && d.status === 'POLICY_ACTIVE')
      .forEach((d) => {
        pushPoint({
          category_code: 'A',
          source_table: 'head_directives',
          source_record_id: d.directive_id,
          title: `Standing Policy: ${d.title}`,
          description: d.discussion_notes || 'Active agency standing policy directive.',
          matter_state: 'ACTIVE',
          pending_action: 'Continue enforcement of active station policy',
          liveRecord: d,
        });
      });
  }

  // --- B. Ongoing operational activities ---
  if (level === HANDOVER_LEVELS.AGENCY_HEAD || level === HANDOVER_LEVELS.MANAGER) {
    (bundle.dssRecords || [])
      .filter((r) => !r.is_locked)
      .forEach((r) => {
        pushPoint({
          category_code: 'B',
          source_table: 'daily_sales_summaries',
          source_record_id: r.dss_id,
          title: `Open DSS ${r.dss_ref_no} (${r.sales_date}) — ₹${Number(r.gross_sales_inr || 0).toLocaleString('en-IN')}`,
          description: `Sold: 14.2kg=${r.sold_14kg}, 19kg=${r.sold_19kg}, 5kg=${r.sold_5kg}. Recon: ${r.payment_recon_status}, Bank: ${r.bank_settlement_status}.`,
          matter_state: 'PENDING',
          pending_action: r.accounts_verified_at ? 'Manager Stage-3 countersign & lock' : 'Complete Accounts Stage-2 verification & Manager lock',
          liveRecord: r,
        });
      });

    (bundle.trips || [])
      .filter((t) => !['AUTHENTICATED', 'AUTHENTICATED_WITH_VARIANCE'].includes(t.corroboration_status) && t.corroboration_status !== 'DISCREPANCY')
      .forEach((t) => {
        pushPoint({
          category_code: 'B',
          source_table: 'driver_vehicle_logs',
          source_record_id: t.trip_id,
          title: `Active Trip ${t.vehicle_reg_no} (${t.trip_date}) — ${t.driver_name || 'Driver'}`,
          description: `Status: ${t.corroboration_status}. Delivered ${t.delivered_count ?? 0}, Undelivered ${t.undelivered_count ?? 0}.`,
          matter_state: 'ACTIVE',
          pending_action: 'Complete 4-way corroboration & forward to Agency Head',
          liveRecord: t,
        });
      });

    (bundle.stockEntries || [])
      .filter((s) => s.entry_type === 'PLANT_RECEIPT' && !s.manager_checks_completed_at)
      .forEach((s) => {
        pushPoint({
          category_code: 'B',
          source_table: 'godown_stock_entries',
          source_record_id: s.entry_id,
          title: `Plant Receipt Stage-2 Pending: ${s.challan_no || s.plant_truck_no || s.entry_date}`,
          description: `Received 14.2kg=${s.filled_14kg}, 19kg=${s.filled_19kg}, 5kg=${s.filled_5kg}. Godown Stage-1 done by ${s.godown_checks_completed_name || s.entered_by_name}.`,
          matter_state: 'PENDING',
          pending_action: 'Complete Manager Step 1–5 plant receipt verification',
          liveRecord: s,
        });
      });
  }

  (bundle.godownChecklists || [])
    .filter((gc) => !gc.is_locked && (level !== HANDOVER_LEVELS.Supervisor || !gc.sup_verified_at))
    .forEach((gc) => {
      pushPoint({
        category_code: 'B',
        source_table: 'godown_safety_checklists',
        source_record_id: gc.checklist_id,
        title: `Godown ${gc.cadence} Safety Checklist (${gc.check_date}) — ${gc.overall_status}`,
        description: gc.remarks || `Submitted by ${gc.godown_ic_name}.`,
        matter_state: 'PENDING',
        pending_action: gc.sup_verified_at ? 'Manager authentication pending' : 'Supervisor (Supervisor) verification pending',
        liveRecord: gc,
      });
    });

  // --- C. Pending tasks and actions ---
  (bundle.delegatedTasks || [])
    .filter((t) => {
      if (t.status === 'REPORTED_TO_HEAD' || t.status === 'DONE') return false;
      if (level === HANDOVER_LEVELS.Supervisor) {
        return (
          t.status === 'AWAITING_SUP_AUTH' ||
          t.assigned_to_user_id === outgoingUser.user_id ||
          t.created_by === outgoingUser.user_id
        );
      }
      if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
        return t.status === 'MANAGER_OK_FOR_EOD' || Boolean(t.parent_directive_id);
      }
      return true;
    })
    .forEach((t) => {
      pushPoint({
        category_code: 'C',
        source_table: 'delegated_tasks',
        source_record_id: t.task_id,
        title: `Task [${t.status}]: ${t.title}`,
        description: `Assigned to ${t.assigned_to_name} (${t.assigned_to_role}), due ${t.due_date}. Created by ${t.created_by_name}.`,
        matter_state: 'PENDING',
        pending_action: `Follow through to completion & EOD reporting (current: ${t.status})`,
        liveRecord: t,
      });
    });

  (bundle.dailySurpriseChecks || [])
    .filter((sc) => {
      if (sc.status === 'REVIEWED_HEAD') return false;
      if (level === HANDOVER_LEVELS.Supervisor) return sc.target_domain === 'SUPERVISOR';
      if (level === HANDOVER_LEVELS.MANAGER) return sc.target_domain === 'MANAGER';
      return true;
    })
    .forEach((sc) => {
      pushPoint({
        category_code: 'C',
        source_table: 'daily_surprise_checks',
        source_record_id: sc.check_id,
        title: `Surprise Check (${sc.target_domain} · ${sc.check_date}): ${sc.selected_check_title}`,
        description: sc.selected_instructions || sc.head_note || 'Daily IOCL surprise check',
        matter_state: 'PENDING',
        pending_action: sc.status === 'ASSIGNED' ? 'Submit EOD inspection findings' : 'Agency Head final review pending',
        liveRecord: sc,
      });
    });

  // --- D. Outstanding correspondence and instructions ---
  if (level === HANDOVER_LEVELS.AGENCY_HEAD || level === HANDOVER_LEVELS.MANAGER) {
    (bundle.oicDirectives || [])
      .filter((d) => d.directive_type === 'TASK' && d.status !== 'REPORTED_TO_HEAD')
      .forEach((d) => {
        pushPoint({
          category_code: 'D',
          source_table: 'head_directives',
          source_record_id: d.directive_id,
          title: `Agency Head Directive [${d.status}]: ${d.title}`,
          description: d.discussion_notes || `Issued by ${d.created_by_name}${d.due_date ? `, due ${d.due_date}` : ''}.`,
          matter_state: 'PENDING',
          pending_action: 'Execute directive & report at EOD',
          liveRecord: d,
        });
      });

    (bundle.managerReports || [])
      .filter((r) => !r.head_acknowledged_at)
      .forEach((r) => {
        pushPoint({
          category_code: 'D',
          source_table: 'manager_daily_reports',
          source_record_id: r.report_id,
          title: `Manager ${r.report_type} Report (${r.report_date}): ${r.title}`,
          description: r.summary_notes || `Submitted by ${r.submitted_by_name}.`,
          matter_state: 'PENDING',
          pending_action: 'Agency Head acknowledgement pending',
          liveRecord: r,
        });
      });

    (bundle.outcampusPending || [])
      .filter((ocp) => !['CLOSED', 'SETTLED'].includes(String(ocp.status || '').toUpperCase()) && (Number(ocp.band_7_9_count || 0) > 0 || Number(ocp.band_gt_9_count || 0) > 0))
      .forEach((ocp) => {
        pushPoint({
          category_code: 'D',
          source_table: 'outcampus_pending',
          source_record_id: ocp.pending_id,
          title: `Outcampus Pending Delivery Follow-up (${ocp.report_date})`,
          description: `7-9d: ${ocp.band_7_9_count || 0} (${ocp.reason_7_9 || '—'}) | >9d: ${ocp.band_gt_9_count || 0} (${ocp.reason_gt_9 || '—'})`,
          matter_state: Number(ocp.band_gt_9_count || 0) > 0 ? 'UNRESOLVED' : 'PENDING',
          pending_action: 'Track delayed outcampus delivery closure',
          liveRecord: ocp,
        });
      });
  }

  (bundle.documentPrintRequests || [])
    .filter((p) => {
      if (p.status !== 'PENDING_PRINT') return false;
      if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
        const ageDays = Math.abs(daysUntil(String(p.doc_date || '').slice(0, 10)) ?? 0);
        return ageDays >= 2;
      }
      return true;
    })
    .forEach((p) => {
      pushPoint({
        category_code: 'D',
        source_table: 'document_print_requests',
        source_record_id: p.request_id,
        title: `Print Queue Pending: ${p.doc_title}`,
        description: `Folder: ${p.folder_ref}. Requested by ${p.requested_by_name} on ${p.doc_date}.`,
        matter_state: 'PENDING',
        pending_action: 'Print A4 copy and mark Printed & Filed',
        liveRecord: p,
      });
    });

  // --- E. Personnel-related responsibilities ---
  (bundle.staff || [])
    .filter((s) => s.is_active && !isStaffExecOnly(s) && s.role !== 'SUPERADMIN')
    .forEach((s) => {
      if (level === HANDOVER_LEVELS.Supervisor && !['GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'MECHANIC', 'SHIFT_SUPERVISOR'].includes(s.role)) {
        return;
      }
      const issues = [];
      if (s.account_locked_at) issues.push('Account locked');
      if (s.must_change_password) issues.push('First-login password change pending');
      const secDays = s.security_pass_valid_till ? daysUntil(s.security_pass_valid_till) : null;
      if (secDays !== null && secDays <= 30) issues.push(`Hub Security Pass expires in ${secDays}d (${s.security_pass_valid_till})`);
      const trnDays = s.safety_training_valid_upto ? daysUntil(s.safety_training_valid_upto) : null;
      if (trnDays !== null && trnDays <= 30) issues.push(`Safety training expires in ${trnDays}d`);
      if (['DRIVER', 'CO_DRIVER', 'MECHANIC'].includes(s.role) && !s.hssc_cert_no) {
        issues.push(`HSSC RPL certification missing (${s.hssc_qp_code || 'QP'})`);
      }
      if (issues.length > 0) {
        pushPoint({
          category_code: 'E',
          source_table: 'staff_profiles',
          source_record_id: s.user_id,
          title: `Staff Compliance: ${s.full_name} (${ROLE_META[s.role]?.short || s.role})`,
          description: issues.join(' · '),
          matter_state: s.account_locked_at ? 'UNRESOLVED' : 'PENDING',
          pending_action: 'Monitor closure of staff compliance / onboarding item',
          liveRecord: s,
        });
      }
    });

  if (level === HANDOVER_LEVELS.AGENCY_HEAD || level === HANDOVER_LEVELS.MANAGER) {
    (bundle.employeeTrainingRecords || [])
      .filter((tr) => !tr.head_acknowledged_at)
      .forEach((tr) => {
        pushPoint({
          category_code: 'E',
          source_table: 'employee_training_records',
          source_record_id: tr.record_id,
          title: `Training Drill Awaiting Agency Head Ack: ${tr.training_topic} (${tr.training_date})`,
          description: `Conducted by ${tr.trainer_name} (${tr.attendee_count} attendees, ${tr.duration_mins} mins).`,
          matter_state: 'PENDING',
          pending_action: 'Agency Head review & acknowledgement pending',
          liveRecord: tr,
        });
      });

    (bundle.monthlyAttendanceSignoffs || [])
      .filter((ms) => ms.status !== 'HEAD_COUNTERSIGNED')
      .forEach((ms) => {
        pushPoint({
          category_code: 'E',
          source_table: 'monthly_attendance_signoffs',
          source_record_id: ms.signoff_id,
          title: `Monthly Attendance Muster (${ms.month_key}) — ${ms.status}`,
          description: ms.remarks || 'Awaiting Agency Head countersignature.',
          matter_state: 'PENDING',
          pending_action: 'Countersign monthly attendance register',
          liveRecord: ms,
        });
      });
  }

  // --- F. Assets, equipment and records under charge ---
  (bundle.vehicles || [])
    .filter((v) => v.is_active)
    .forEach((v) => {
      const expiring = [];
      [
        ['PUC', v.puc_valid_upto],
        ['Insurance', v.insurance_valid_upto],
        ['Fire Extinguisher', v.fire_extinguisher_due],
        ['Fitness', v.fitness_valid_upto],
      ].forEach(([lbl, dt]) => {
        const d = dt ? daysUntil(dt) : null;
        if (d !== null && d <= 30) expiring.push(`${lbl} in ${d}d (${dt})`);
      });
      if (expiring.length > 0) {
        pushPoint({
          category_code: 'F',
          source_table: 'vehicle_compliance',
          source_record_id: v.vehicle_id,
          title: `Vehicle Statutory Renewal: ${v.vehicle_reg_no}`,
          description: `${v.vehicle_type} (Last Odo: ${v.last_odometer_km} km). Expiring: ${expiring.join('; ')}.`,
          matter_state: 'PENDING',
          pending_action: 'Renew vehicle certificate & upload PDF',
          liveRecord: v,
        });
      }
    });

  if (level === HANDOVER_LEVELS.AGENCY_HEAD || level === HANDOVER_LEVELS.MANAGER) {
    (bundle.complianceDocs || []).forEach((doc) => {
      const dValid = doc.valid_to ? daysUntil(doc.valid_to) : null;
      const dDue = doc.next_due_date ? daysUntil(doc.next_due_date) : null;
      if ((dValid !== null && dValid <= 45) || (dDue !== null && dDue <= 30)) {
        pushPoint({
          category_code: 'F',
          source_table: 'agency_compliance_docs',
          source_record_id: doc.doc_id,
          title: `Statutory Record Renewal: ${doc.doc_title}`,
          description: `Ref ${doc.doc_number} (${doc.physical_folder_ref}). Valid to ${doc.valid_to}, next due ${doc.next_due_date}.`,
          matter_state: 'PENDING',
          pending_action: 'Track renewal & file updated certificate in physical folder',
          liveRecord: doc,
        });
      }
    });

    (bundle.ioclAuditSchedules || []).forEach((aud) => {
      const d = aud.next_due_date ? daysUntil(aud.next_due_date) : null;
      if (d !== null && d <= Number(aud.remind_before_days || 15)) {
        pushPoint({
          category_code: 'F',
          source_table: 'iocl_audit_schedules',
          source_record_id: aud.schedule_id,
          title: `${d < 0 ? 'Overdue' : 'Due'} IOCL Audit: ${aud.audit_title}`,
          description: `Standard: ${aud.authority_standard} (${aud.periodicity_label}). Next due: ${aud.next_due_date}.`,
          matter_state: d < 0 ? 'UNRESOLVED' : 'PENDING',
          pending_action: 'Complete audit action & update schedule date',
          liveRecord: aud,
        });
      }
    });
  }

  (bundle.fireEquipment || []).forEach((fe) => {
    const d = fe.valid_upto ? daysUntil(fe.valid_upto) : null;
    if (!fe.pressure_gauge_ok || (d !== null && d <= 30)) {
      pushPoint({
        category_code: 'F',
        source_table: 'fire_safety_equipment',
        source_record_id: fe.equip_id,
        title: `Fire Point ${fe.point_code}: ${fe.location_name}`,
        description: `${fe.equipment_type} (${fe.serial_no}), valid upto ${fe.valid_upto}.`,
        matter_state: !fe.pressure_gauge_ok ? 'UNRESOLVED' : 'PENDING',
        pending_action: 'Inspect/refill DCP extinguisher & update tag',
        liveRecord: fe,
      });
    }
  });

  (bundle.fireAudits || [])
    .filter((fa) => {
      const d = fa.next_audit_due ? daysUntil(fa.next_audit_due) : null;
      return d !== null && d <= 30;
    })
    .forEach((fa) => {
      const d = daysUntil(fa.next_audit_due);
      pushPoint({
        category_code: 'F',
        source_table: 'fire_safety_audits',
        source_record_id: fa.audit_id,
        title: `${d < 0 ? 'Overdue' : 'Upcoming'} Station Fire Audit: ${fa.audited_by_section || 'Fire Section'}`,
        description: `Last audited ${fa.audit_date} by ${fa.auditor_name || 'Fire Inspector'}. Next due: ${fa.next_audit_due}.`,
        matter_state: d < 0 ? 'UNRESOLVED' : 'PENDING',
        pending_action: 'Coordinate Fire & Safety Section audit & update compliance file',
        liveRecord: fa,
      });
    });

  (bundle.repairs || [])
    .filter((r) => !r.verified_at && String(r.status || '').toUpperCase() !== 'COMPLETED')
    .forEach((r) => {
      pushPoint({
        category_code: 'F',
        source_table: 'vehicle_repairs_log',
        source_record_id: r.repair_id,
        title: `Unverified Vehicle Repair (${r.vehicle_reg_no}): ${r.category}`,
        description: `${r.description} (${r.workshop_name || 'Workshop'}, Bill ${r.bill_no || '—'}, ₹${Number(r.cost_inr || 0).toLocaleString('en-IN')}).`,
        matter_state: 'PENDING',
        pending_action: 'Verify repair bill & close entry',
        liveRecord: r,
      });
    });

  if (level === HANDOVER_LEVELS.Supervisor || level === HANDOVER_LEVELS.AGENCY_HEAD) {
    (bundle.itSecurityLogs || [])
      .filter((it) => !it.head_reviewed_at)
      .forEach((it) => {
        pushPoint({
          category_code: 'F',
          source_table: 'it_security_logs',
          source_record_id: it.log_id,
          title: `IT Security Log (${it.log_date}): ${it.workstation_name}`,
          description: `${it.profile_or_account} — ${it.summary}`,
          matter_state: 'PENDING',
          pending_action: 'Complete Agency Head review of least-privilege workstation log',
          liveRecord: it,
        });
      });
  }

  // --- G. Financial or administrative responsibilities ---
  if (level === HANDOVER_LEVELS.AGENCY_HEAD || level === HANDOVER_LEVELS.MANAGER) {
    (bundle.cashAdvanceDrawals || [])
      .filter((adv) => adv.status === 'ACTIVE')
      .forEach((adv) => {
        pushPoint({
          category_code: 'G',
          source_table: 'cash_advance_drawals',
          source_record_id: adv.drawal_id,
          title: `Active ₹5,000 Cash Advance Imprest: ${adv.drawal_code} (${adv.holder_name})`,
          description: `Available ₹${Number(adv.total_available_inr || 0).toLocaleString('en-IN')} (${adv.cheque_no}, ${adv.drawal_date}).`,
          matter_state: 'ACTIVE',
          pending_action: 'Verify physical petty cash / vouchers & hand over imprest custodian charge',
          liveRecord: adv,
        });
      });

    (bundle.creditSales || [])
      .filter((cs) => cs.status === 'CREDIT_PENDING' && (cs.balance_due === undefined || Number(cs.balance_due) > 0))
      .forEach((cs) => {
        const d = cs.due_date ? daysUntil(cs.due_date) : null;
        pushPoint({
          category_code: 'G',
          source_table: 'credit_sales',
          source_record_id: cs.credit_sale_id,
          title: `Pending Credit Sale (${d !== null && d < 0 ? 'OVERDUE' : 'Active SLA'}): ${cs.party_name} — ₹${Number(cs.amount_inr || 0).toLocaleString('en-IN')}`,
          description: `Sale date ${cs.sale_date}, due ${cs.due_date}. ${cs.remarks || ''}`,
          matter_state: d !== null && d < 0 ? 'UNRESOLVED' : 'PENDING',
          pending_action: 'Follow up RTGS/UTR settlement with Accounts & Billing',
          liveRecord: cs,
        });
      });

    (bundle.agencyExpenses || [])
      .filter((exp) => {
        if (['SANCTIONED_HEAD', 'REJECTED'].includes(exp.status)) return false;
        if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
          return ['PENDING_HEAD', 'RECOMMENDED_BY_HEAD'].includes(exp.status);
        }
        return true;
      })
      .forEach((exp) => {
        pushPoint({
          category_code: 'G',
          source_table: 'agency_expenses',
          source_record_id: exp.expense_id,
          title: `Open Expense [${exp.status}]: ₹${Number(exp.amount_inr || 0).toLocaleString('en-IN')} — ${exp.description}`,
          description: `Voucher ${exp.bill_voucher_no || '—'} (${exp.expense_date}). Logged by ${exp.logged_by_name}.`,
          matter_state: 'PENDING',
          pending_action: exp.status === 'PENDING_HEAD' ? 'Agency Head Sanction / Recommendation decision' : 'Advance through Accounts -> Manager -> Agency Head pipeline',
          liveRecord: exp,
        });
      });

    (bundle.cashAdvanceRequisitions || [])
      .filter((req) => req.status === 'PENDING_ACCOUNTS')
      .forEach((req) => {
        pushPoint({
          category_code: 'G',
          source_table: 'cash_advance_requisitions',
          source_record_id: req.requisition_id,
          title: `Imprest Requisition Pending Accounts: ₹${Number(req.requested_amount_inr || 0).toLocaleString('en-IN')}`,
          description: req.purpose_remarks || '',
          matter_state: 'PENDING',
          pending_action: 'Accounts review & cheque issue',
          liveRecord: req,
        });
      });
  }

  // --- H. Delegated powers and authorities ---
  if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
    const enabledCount = HEAD_CAPABILITY_META.filter((m) => cfg?.headCapabilities?.[m.key] !== false).length;
    pushPoint({
      category_code: 'H',
      source_table: 'agency_config',
      source_record_id: 'head_delegated_powers_summary',
      title: `Agency Head Capability Matrix (${enabledCount}/${HEAD_CAPABILITY_META.length} Active) & ₹${HEAD_SANCTION_LIMIT_INR.toLocaleString('en-IN')} Sanction Power`,
      description: 'Granular capability transfer decisions (Continue / Modify / Withdraw / Assign New / Retain Pending) are governed in the Authority Transfer Schedule below.',
      matter_state: 'ACTIVE',
      pending_action: 'Review and propose disposition for each Agency Head authority item',
      liveRecord: cfg,
    });
  } else if (level === HANDOVER_LEVELS.MANAGER) {
    pushPoint({
      category_code: 'H',
      source_table: 'agency_config',
      source_record_id: 'manager_delegated_powers_summary',
      title: 'Manager Operational Powers: Corroboration, EOD Lock, Staff Admin & Imprest Custody',
      description: 'Manager functional powers are itemized in the Authority Transfer Schedule for Agency Head approval.',
      matter_state: 'ACTIVE',
      pending_action: 'Confirm authority transfer proposals for incoming Manager',
      liveRecord: cfg,
    });
  } else {
    const delCfg = cfg?.onboardingDelegation || DEFAULT_ONBOARDING_DELEGATION;
    pushPoint({
      category_code: 'H',
      source_table: 'agency_config',
      source_record_id: 'sup_delegated_powers_summary',
      title: `Supervisor Delegated Powers (Onboarding Delegation: ${delCfg.enabled ? 'Enabled' : 'Disabled'})`,
      description: `Delegated roles: ${(delCfg.roles || []).join(', ') || 'None'}. Print Queue & Godown Safety verification powers tracked in Authority Transfers.`,
      matter_state: 'ACTIVE',
      pending_action: 'Confirm Supervisor delegated powers with NHA',
      liveRecord: cfg,
    });
  }

  // --- I. Approvals pending ---
  (bundle.agencyExpenses || [])
    .filter((exp) => exp.status === 'PENDING_HEAD' && level === HANDOVER_LEVELS.AGENCY_HEAD)
    .forEach((exp) => {
      pushPoint({
        category_code: 'I',
        source_table: 'agency_expenses',
        source_record_id: exp.expense_id,
        title: `Approval Pending (Agency Head): Expense ₹${Number(exp.amount_inr || 0).toLocaleString('en-IN')} — ${exp.bill_voucher_no || exp.expense_date}`,
        description: `${exp.description}. ${Number(exp.amount_inr) > HEAD_SANCTION_LIMIT_INR ? 'Exceeds ₹5,000 Agency Head limit (Recommendation required).' : 'Within ₹5,000 Agency Head sanction limit.'}`,
        matter_state: 'PENDING',
        pending_action: Number(exp.amount_inr) > HEAD_SANCTION_LIMIT_INR ? 'Recommend to Higher Authority' : 'Sanction under ₹5,000 Agency Head power',
        liveRecord: exp,
      });
    });

  Object.values(bundle.agencyPrintFormats || {})
    .filter((pf) => pf && pf.approval_status === 'PENDING_MANAGER_APPROVAL')
    .forEach((pf) => {
      pushPoint({
        category_code: 'I',
        source_table: 'agency_print_formats',
        source_record_id: pf.format_key,
        title: `Format Approval Pending: ${pf.format_title}`,
        description: `Code: ${pf.form_code} (v${pf.template_version || 1}).`,
        matter_state: 'PENDING',
        pending_action: 'Approve or reject station print format before 2-day expiry',
        liveRecord: pf,
      });
    });

  if (cfg?.areasGovernance?.status === 'PENDING_MANAGER_APPROVAL' && (level === HANDOVER_LEVELS.MANAGER || level === HANDOVER_LEVELS.AGENCY_HEAD)) {
    pushPoint({
      category_code: 'I',
      source_table: 'agency_config',
      source_record_id: 'areasGovernance',
      title: 'Delivery Pockets / Areas Master Change Awaiting Manager Approval',
      description: `Submitted by ${cfg.areasGovernance.submittedByName || 'Supervisor'}.`,
      matter_state: 'PENDING',
      pending_action: 'Review & approve updated East/West delivery areas',
      liveRecord: cfg,
    });
  }

  if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
    (bundle.eodSignoffs || [])
      .filter((e) => !e.head_countersigned_at)
      .forEach((e) => {
        pushPoint({
          category_code: 'I',
          source_table: 'eod_stock_signoffs',
          source_record_id: e.signoff_id,
          title: `EOD Stock Sign-Off Pending Agency Head Countersign (${e.stock_date})`,
          description: `Closing stock ${e.net_closing_stock}, physical ${e.physical_counted_total}, variance ${e.physical_variance}.`,
          matter_state: 'PENDING',
          pending_action: 'Countersign EOD Stock Certificate',
          liveRecord: e,
        });
      });

    (bundle.reportSnoozeRequests || [])
      .filter((r) => r.status === 'PENDING_HEAD')
      .forEach((r) => {
        pushPoint({
          category_code: 'I',
          source_table: 'report_snooze_requests',
          source_record_id: r.snooze_id,
          title: `Report Exemption Request (${r.report_type} · ${r.target_date})`,
          description: r.reason || '',
          matter_state: 'PENDING',
          pending_action: 'Approve or decline report snooze request',
          liveRecord: r,
        });
      });
  }

  (bundle.passwordResetRequests || [])
    .filter((pr) => pr.status === 'PENDING')
    .forEach((pr) => {
      pushPoint({
        category_code: 'I',
        source_table: 'password_reset_requests',
        source_record_id: pr.request_id,
        title: `Password Reset Approval Pending: ${pr.target_name} (${pr.target_role})`,
        description: `Mobile: ${pr.target_mobile}. Requested at ${pr.requested_at}.`,
        matter_state: 'PENDING',
        pending_action: 'Approve or reject default password reset request',
        liveRecord: pr,
      });
    });

  // --- J. Issues, exceptions and unresolved matters ---
  (bundle.criticalMismatches || [])
    .filter((m) => !m.resolved_at)
    .forEach((m) => {
      pushPoint({
        category_code: 'J',
        source_table: 'critical_data_mismatches',
        source_record_id: m.mismatch_id,
        title: `Unresolved ${m.domain} Mismatch: ${m.entity_ref}`,
        description: `Expected: ${m.expected_summary} | Entered: ${m.entered_summary} | Variance: ${m.variance_text}`,
        matter_state: 'UNRESOLVED',
        pending_action: 'Investigate variance & record Manager/Agency Head resolution',
        transfer_group: TRANSFER_GROUPS.OUTSTANDING,
        discrepancy_flag: true,
        discrepancy_note: m.variance_text || 'Unresolved data mismatch',
        liveRecord: m,
      });
    });

  (bundle.alerts || [])
    .filter((a) => !a.acknowledged_at)
    .forEach((a) => {
      pushPoint({
        category_code: 'J',
        source_table: 'operational_alerts',
        source_record_id: a.alert_id,
        title: `Active ${a.severity} Alert (${a.alert_type}): ${a.vehicle_reg_no || a.doc_type || 'Agency'}`,
        description: a.message,
        matter_state: 'UNRESOLVED',
        pending_action: 'Acknowledge & resolve alert condition',
        transfer_group: TRANSFER_GROUPS.OUTSTANDING,
        discrepancy_flag: a.severity === 'CRITICAL',
        discrepancy_note: a.severity === 'CRITICAL' ? a.message : '',
        liveRecord: a,
      });
    });

  (bundle.complaints || [])
    .filter((c) => !['RESOLVED', 'CLOSED'].includes(String(c.status || '').toUpperCase()))
    .forEach((c) => {
      pushPoint({
        category_code: 'J',
        source_table: 'complaints_1906_log',
        source_record_id: c.complaint_id,
        title: `Open Complaint [${c.source}]: ${c.complaint_type} — ${c.consumer_name_ref}`,
        description: `Assigned to ${c.assigned_staff_name}. Status: ${c.status}.`,
        matter_state: 'UNRESOLVED',
        pending_action: 'Resolve consumer complaint & log closure notes',
        transfer_group: TRANSFER_GROUPS.OUTSTANDING,
        discrepancy_flag: c.complaint_type === 'GAS_LEAK_EMERGENCY',
        liveRecord: c,
      });
    });

  (bundle.trips || [])
    .filter((t) => t.corroboration_status === 'DISCREPANCY')
    .forEach((t) => {
      pushPoint({
        category_code: 'J',
        source_table: 'driver_vehicle_logs',
        source_record_id: t.trip_id,
        title: `Trip Discrepancy: ${t.vehicle_reg_no} (${t.trip_date}) — ${t.driver_name || 'Driver'}`,
        description: `Driver empty=${t.driver_empty_returned ?? 0} vs Godown empty=${t.godown_empty_returned ?? 0}. ${t.discrepancy_notes || ''}`,
        matter_state: 'UNRESOLVED',
        pending_action: 'Reconcile cylinder/payment variance & record Manager corroboration note',
        transfer_group: TRANSFER_GROUPS.OUTSTANDING,
        discrepancy_flag: true,
        discrepancy_note: `Driver empty ${t.driver_empty_returned ?? 0} vs Godown ${t.godown_empty_returned ?? 0}`,
        liveRecord: t,
      });
    });

  (bundle.complianceDocs || [])
    .filter((doc) => {
      const dValid = doc.valid_to ? daysUntil(doc.valid_to) : null;
      return dValid !== null && dValid < 0;
    })
    .forEach((doc) => {
      pushPoint({
        category_code: 'J',
        source_table: 'agency_compliance_docs',
        source_record_id: doc.doc_id,
        title: `EXPIRED Statutory Document: ${doc.doc_title}`,
        description: `Ref ${doc.doc_number}. Expired on ${doc.valid_to}.`,
        matter_state: 'UNRESOLVED',
        pending_action: 'Immediate statutory renewal required',
        transfer_group: TRANSFER_GROUPS.OUTSTANDING,
        discrepancy_flag: true,
        discrepancy_note: `Expired on ${doc.valid_to}`,
        liveRecord: doc,
      });
    });

  return points.map((pt, idx) => ({ ...pt, sort_order: idx + 1 }));
}

function compileAuthorityTransfers({ level, outgoingUser, incomingUser, bundle }) {
  const cfg = bundle.config || DEFAULT_AGENCY_CONFIG;
  const items = [];
  const pushAuth = ({
    authority_key,
    authority_title,
    authority_scope,
    source_config_path,
    current_state_json,
  }) => {
    items.push({
      authority_key,
      authority_title,
      authority_scope,
      source_config_path,
      current_holder_user_id: outgoingUser.user_id,
      current_holder_name: outgoingUser.full_name,
      current_state_json: current_state_json || {},
      proposed_action: 'CONTINUE',
      proposed_receiver_user_id: incomingUser?.user_id || null,
      proposed_receiver_name: incomingUser?.full_name || '',
      proposed_modification_note: '',
      effective_date: getIstToday(),
      approved_action: null,
      approved_receiver_user_id: null,
      approved_receiver_name: null,
      approval_status: 'PENDING',
      nha_note: '',
      applied_at: null,
    });
  };

  if (level === HANDOVER_LEVELS.AGENCY_HEAD) {
    const caps = { ...DEFAULT_HEAD_CAPABILITIES, ...(cfg.headCapabilities || {}) };
    HEAD_CAPABILITY_META.forEach((meta) => {
      pushAuth({
        authority_key: meta.key,
        authority_title: meta.label,
        authority_scope: meta.desc,
        source_config_path: `config.headCapabilities.${meta.key}`,
        current_state_json: { enabled: caps[meta.key] !== false },
      });
    });
    pushAuth({
      authority_key: 'delegate_staff_onboarding_to_mgr_sup',
      authority_title: 'Delegate Staff Onboarding to Manager / Supervisor',
      authority_scope: 'Allow Agency Head to authorize Manager/Supervisor operational roster onboarding.',
      source_config_path: 'config.headCapabilities.delegate_staff_onboarding_to_mgr_sup',
      current_state_json: { enabled: caps.delegate_staff_onboarding_to_mgr_sup !== false },
    });
    pushAuth({
      authority_key: 'head_financial_sanction_5000',
      authority_title: `Agency Head Financial Sanction Power (Up to ₹${HEAD_SANCTION_LIMIT_INR.toLocaleString('en-IN')})`,
      authority_scope: `Sanction verified agency expenditure up to ₹${HEAD_SANCTION_LIMIT_INR.toLocaleString('en-IN')} per case and recommend higher amounts.`,
      source_config_path: 'constants.HEAD_SANCTION_LIMIT_INR',
      current_state_json: { enabled: true, limit_inr: HEAD_SANCTION_LIMIT_INR },
    });
    return items;
  }

  if (level === HANDOVER_LEVELS.MANAGER) {
    pushAuth({
      authority_key: 'mgr_corroboration_eod_lock',
      authority_title: 'Daily 4-Way Corroboration, EOD Stock Lock & DSS Authentication',
      authority_scope: 'Authenticate daily trips, lock EOD physical stock certificate, and countersign Stage-3 2-Page DSS.',
      source_config_path: 'role.OPS_MANAGER.eod_lock',
      current_state_json: { enabled: true },
    });
    pushAuth({
      authority_key: 'mgr_staff_lifecycle_rpl',
      authority_title: 'Operational Staff Lifecycle, Password Reset & HSSC RPL Supervision',
      authority_scope: 'Onboard operational staff, approve password resets, and oversee monthly attendance muster.',
      source_config_path: 'role.OPS_MANAGER.staff_admin',
      current_state_json: { enabled: true },
    });
    pushAuth({
      authority_key: 'mgr_cash_advance_holder',
      authority_title: '₹5,000 Cash Advance Imprest Custody & Expense Forwarding',
      authority_scope: 'Hold standing ₹5,000 petty cash advance and forward Accounts-verified expenses to Agency Head.',
      source_config_path: 'cash_advance_drawals.holder_user_id',
      current_state_json: {
        enabled: (bundle.cashAdvanceDrawals || []).some(
          (a) => a.status === 'ACTIVE' && a.holder_user_id === outgoingUser.user_id
        ),
      },
    });
    pushAuth({
      authority_key: 'mgr_godown_incharge_assign',
      authority_title: 'Godown Incharge Assignment & Plant Receipt Stage-2 Verification',
      authority_scope: 'Designate Godown Incharge and execute Step 1–5 IOCL Plant Stock Receipt verification.',
      source_config_path: 'config.godownInchargeUserId',
      current_state_json: { enabled: true, current_incharge_id: cfg.godownInchargeUserId || null },
    });
    pushAuth({
      authority_key: 'mgr_print_format_approval',
      authority_title: 'Station Print Format Approval & Supervisor Delegation Oversight',
      authority_scope: 'Approve or reject agency print format changes and manage Supervisor onboarding delegation.',
      source_config_path: 'role.OPS_MANAGER.format_approval',
      current_state_json: { enabled: true },
    });
    return items;
  }

  // Supervisor level
  const delCfg = cfg?.onboardingDelegation || DEFAULT_ONBOARDING_DELEGATION;
  pushAuth({
    authority_key: 'sup_staff_onboarding_delegation',
    authority_title: 'Delegated Operational Staff Onboarding (Driver / Co-Driver / Godown Keeper)',
    authority_scope: `Roles currently delegated: ${(delCfg.roles || []).join(', ') || 'None'}.`,
    source_config_path: 'config.onboardingDelegation',
    current_state_json: {
      enabled: delCfg.enabled !== false,
      roles: Array.isArray(delCfg.roles) ? [...delCfg.roles] : [],
    },
  });
  pushAuth({
    authority_key: 'sup_print_queue_custodian',
    authority_title: 'Supervisor A4 Print Queue & Physical Filing Certification',
    authority_scope: 'Direct browser printing from Supervisor Print Queue and filing confirmation across Folders 1–9.',
    source_config_path: 'role.SHIFT_SUPERVISOR.print_queue',
    current_state_json: { enabled: true },
  });
  pushAuth({
    authority_key: 'sup_godown_safety_verify',
    authority_title: 'Godown Safety Checklist Stage-2 Verification & IT Security Endorsement',
    authority_scope: 'Verify Godown Keeper safety checklists and endorse PC/SDMS least-privilege security logs.',
    source_config_path: 'role.SHIFT_SUPERVISOR.godown_it_verify',
    current_state_json: { enabled: true },
  });
  return items;
}

function buildSnapshotPayload(point) {
  return {
    point_id: point.point_id,
    category_code: point.category_code,
    source_origin: point.source_origin,
    source_table: point.source_table,
    source_record_id: point.source_record_id,
    title: point.title,
    description: point.description,
    matter_state: point.matter_state,
    pending_action: point.pending_action,
    live_status_snapshot: point.live_status_snapshot || {
      status_code: point.matter_state,
      status_label: point.matter_state,
      fingerprint: point.matter_state,
    },
  };
}

function buildChecklistNormalized(input) {
  const checkedMap = {};
  if (Array.isArray(input)) {
    input.forEach((k) => {
      if (k) checkedMap[String(k)] = true;
    });
  } else if (input && typeof input === 'object') {
    Object.entries(input).forEach(([k, v]) => {
      if (v === true || (v && typeof v === 'object' && v.checked === true)) {
        checkedMap[k] = true;
      }
    });
  }
  const normalized = {};
  const missing = [];
  ONBOARDING_CHECKLIST_ITEMS.forEach((item) => {
    const ok = Boolean(checkedMap[item.key]);
    normalized[item.key] = ok;
    if (!ok) missing.push(item.label);
  });
  return { normalized, allConfirmed: missing.length === 0, missing };
}

function decorateDetailAndSummary({
  caseRecord,
  participants,
  points,
  snapshots,
  authorityTransfers,
  onboardingRecords,
  approvals,
  acknowledgements,
  documents,
  auditEvents,
  bundle,
}) {
  const latestSnapByPoint = new Map();
  (snapshots || []).forEach((s) => {
    const prev = latestSnapByPoint.get(s.point_id);
    if (!prev || Number(s.snapshot_version || 1) > Number(prev.snapshot_version || 1)) {
      latestSnapByPoint.set(s.point_id, s);
    }
  });
  const ackByPoint = new Map();
  (acknowledgements || []).forEach((a) => {
    ackByPoint.set(a.point_id, a);
  });

  const liveDriftByPointId = {};
  const driftWarnings = [];

  const decoratedPoints = (points || [])
    .slice()
    .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
    .map((pt, idx) => {
      const snap = latestSnapByPoint.get(pt.point_id) || null;
      const snapPayload = snap?.immutable_payload_json || null;
      const ack = ackByPoint.get(pt.point_id) || null;

      let liveCurrentStatus = pt.matter_state || 'MANUAL';
      let liveChanged = false;
      if (pt.source_origin === 'AUTO' && pt.source_table && pt.source_record_id) {
        const liveRec = findLiveRecordInBundle(bundle, pt.source_table, pt.source_record_id);
        const currentLive = extractLiveRecordStatus(pt.source_table, liveRec);
        liveCurrentStatus = currentLive.status_label;
        const snapFp = snapPayload?.live_status_snapshot?.fingerprint;
        if (snapFp !== undefined && snapFp !== null) {
          liveChanged = currentLive.fingerprint !== snapFp;
        }
      }

      const snapStatusLabel = snapPayload?.live_status_snapshot?.status_label || pt.matter_state || 'ACTIVE';
      const pointRefNo = pt.point_ref_no || `PT-${pt.category_code || 'X'}-${String(idx + 1).padStart(3, '0')}`;
      liveDriftByPointId[pt.point_id] = {
        snapshotStatus: snapStatusLabel,
        liveStatus: liveCurrentStatus,
        drifted: liveChanged,
        point_ref_no: pointRefNo,
        title: pt.title,
      };
      if (liveChanged) {
        driftWarnings.push(`${pointRefNo} (${pt.title}): Snapshot "${snapStatusLabel}" -> Live "${liveCurrentStatus}"`);
      }

      const isManual = pt.source_origin === 'MANUAL' || Boolean(pt.is_newly_added || pt.is_manual);
      const isFlagged = Boolean(pt.discrepancy_flag || pt.discrepancy_flagged);
      const ackStatus = ack?.ack_status || pt.incoming_ack_status || null;
      const qualNote = ack?.qualification_note || pt.incoming_ack_note || pt.discrepancy_note || '';

      return {
        ...pt,
        id: pt.point_id,
        point_ref_no: pointRefNo,
        category_label: pt.category_label || CATEGORY_LABEL_MAP[pt.category_code] || pt.category_code,
        point_status: pt.point_status || pt.matter_state || 'ACTIVE',
        operational_status: pt.matter_state || 'ACTIVE',
        disposition: pt.disposition || pt.transfer_group || 'HANDOVER',
        proposed_receiver_id: pt.proposed_receiver_user_id || null,
        receiving_user_id: pt.receiving_user_id || pt.proposed_receiver_user_id || null,
        receiving_name: pt.receiving_name || pt.proposed_receiver_name || '',
        is_manual: isManual,
        has_discrepancy: isFlagged,
        discrepancy_flagged: isFlagged,
        remarks: pt.remarks || '',
        attachments: Array.isArray(pt.attachments_json) ? pt.attachments_json : [],
        last_updated_at: pt.last_updated_at || pt.updated_at || pt.created_at,
        snapshot_sha256: snap?.snapshot_sha256 || null,
        payload_sha256: snap?.payload_sha256 || snap?.snapshot_sha256 || null,
        snapshot_version: snap?.snapshot_version || 1,
        snapshot_captured_at: snap?.captured_at || null,
        snapshot_payload: snapPayload,
        snapshot_status: snapStatusLabel,
        source_status: snapStatusLabel,
        live_changed_since_snapshot: liveChanged,
        status_drifted: liveChanged,
        live_current_status: liveCurrentStatus,
        live_status: liveCurrentStatus,
        incoming_ack_status: ackStatus,
        incoming_ack_note: qualNote,
        incoming_acknowledged: ackStatus === 'ACCEPTED' || ackStatus === 'ACKNOWLEDGED',
        incoming_discrepancy_flagged: ackStatus === 'QUALIFIED_WITH_DISCREPANCY',
        incoming_qualification_note: qualNote,
        qualification_note: qualNote,
        acknowledged_at: ack?.acknowledged_at || null,
        acknowledgement: ack,
      };
    });

  const actionablePoints = decoratedPoints.filter(
    (p) => p.transfer_group === TRANSFER_GROUPS.HANDOVER || p.transfer_group === TRANSFER_GROUPS.OUTSTANDING
  );
  const totalCurrent = decoratedPoints.filter((p) => !p.is_manual).length;
  const selectedForHandover = decoratedPoints.filter(
    (p) => p.transfer_group === TRANSFER_GROUPS.HANDOVER || p.transfer_group === TRANSFER_GROUPS.OUTSTANDING
  ).length;
  const excludedOrReassigned = decoratedPoints.filter(
    (p) => p.transfer_group === TRANSFER_GROUPS.RETAIN_OR_REASSIGN || p.disposition === 'EXCLUDED'
  ).length;
  const outstandingAttention = decoratedPoints.filter(
    (p) => p.transfer_group === TRANSFER_GROUPS.OUTSTANDING || p.matter_state === 'UNRESOLVED' || Boolean(p.discrepancy_flag)
  ).length;
  const newlyAdded = decoratedPoints.filter((p) => Boolean(p.is_manual)).length;

  const summary = {
    totalCurrent,
    selectedForHandover,
    excludedOrReassigned,
    outstandingAttention,
    newlyAdded,
    totalAll: decoratedPoints.length,
    totalPoints: decoratedPoints.length,
    handoverOnlyCount: decoratedPoints.filter((p) => p.transfer_group === TRANSFER_GROUPS.HANDOVER).length,
    outstandingMatters: decoratedPoints.filter((p) => p.transfer_group === TRANSFER_GROUPS.OUTSTANDING).length,
    newlyAddedPoints: newlyAdded,
    acknowledgedCount: actionablePoints.filter((p) =>
      ['ACCEPTED', 'ACKNOWLEDGED', 'QUALIFIED_WITH_DISCREPANCY'].includes(p.acknowledgement?.ack_status)
    ).length,
    qualifiedDiscrepancyCount: decoratedPoints.filter(
      (p) => p.acknowledgement?.ack_status === 'QUALIFIED_WITH_DISCREPANCY' || Boolean(p.discrepancy_flag)
    ).length,
    pendingAckCount: actionablePoints.filter(
      (p) => !['ACCEPTED', 'ACKNOWLEDGED', 'QUALIFIED_WITH_DISCREPANCY'].includes(p.acknowledgement?.ack_status)
    ).length,
    authoritiesCount: (authorityTransfers || []).length,
    driftCount: driftWarnings.length,
  };

  const decoratedAuthorities = (authorityTransfers || []).map((a) => ({
    ...a,
    id: a.authority_transfer_id,
    authority_name: a.authority_title,
    scope_and_limitations: a.authority_scope,
    existing_approver_name: a.current_holder_name,
    proposed_receiver_id: a.proposed_receiver_user_id,
    proposed_decision: a.proposed_action,
    modification_note: a.proposed_modification_note,
    nha_decision: a.approved_action,
  }));

  const sortedDocs = (documents || []).slice().sort((a, b) => Number(b.version_no || 0) - Number(a.version_no || 0));
  const decoratedDocs = sortedDocs.map((d) => ({
    ...d,
    id: d.document_id,
    title: d.doc_title,
    document_hash: d.document_sha256,
    sha256: d.document_sha256,
    rendered_html_snapshot: d.html_content,
    version_label: Number(d.version_no || 1) === 1 ? 'v1 — Original Certificate' : `v${d.version_no} Amendment`,
  }));

  const latestOnboarding = Array.isArray(onboardingRecords) && onboardingRecords.length ? onboardingRecords[0] : null;
  const maxDocVer = decoratedDocs.reduce((mx, d) => Math.max(mx, Number(d.version_no || 0)), 1);
  const v1Doc = decoratedDocs.find((d) => Number(d.version_no) === 1);
  const snapHashChain = decoratedPoints.map((p) => p.snapshot_sha256 || '').filter(Boolean).join('|');
  const aggSnapHash = caseRecord.snapshot_hash || (snapHashChain ? syncSha256Hex(snapHashChain) : 'UNHASHED');

  const accessTransitionStatus =
    caseRecord.access_transition_status ||
    (caseRecord.completed_at
      ? caseRecord.effective_at && Date.parse(caseRecord.effective_at) > Date.now()
        ? 'SCHEDULED'
        : 'EFFECTIVE_APPLIED'
      : 'NONE');

  const enrichedCase = {
    ...caseRecord,
    id: caseRecord.handover_id,
    case_no: caseRecord.case_code,
    handover_ref: caseRecord.case_code,
    ref_no: caseRecord.case_code,
    level: caseRecord.handover_level,
    outgoing_staff_id: caseRecord.outgoing_user_id,
    incoming_staff_id: caseRecord.incoming_user_id,
    nha_staff_id: caseRecord.next_higher_authority_user_id,
    nha_name: caseRecord.approved_by_name || caseRecord.next_higher_authority_name || '',
    nha_role: caseRecord.next_higher_authority_role || '',
    approver_name: caseRecord.approved_by_name || '',
    scope_note: caseRecord.scope_summary || '',
    nha_directions: caseRecord.nha_remarks || '',
    final_nha_remarks: caseRecord.nha_remarks || '',
    snapshot_hash: aggSnapHash,
    scope_snapshot_hash: aggSnapHash,
    compiled_at: caseRecord.initiated_at || caseRecord.created_at,
    version_no: caseRecord.version_no || maxDocVer,
    certificate_sha256: caseRecord.certificate_sha256 || v1Doc?.document_sha256 || null,
    onboarding_required: caseRecord.handover_level === HANDOVER_LEVELS.AGENCY_HEAD || Boolean(caseRecord.onboarding_required),
    onboarding_completed: Boolean(caseRecord.onboarding_completed_at) || Boolean(latestOnboarding),
    has_discrepancies: summary.qualifiedDiscrepancyCount > 0,
    access_transition_status: accessTransitionStatus,
    onboarding_conductor_name: latestOnboarding?.conducted_by_name || '',
    onboarding_conductor_role: latestOnboarding?.conducted_by_role || '',
  };

  return {
    id: enrichedCase.handover_id,
    case: enrichedCase,
    caseRecord: enrichedCase,
    participants: participants || [],
    points: decoratedPoints,
    snapshots: snapshots || [],
    authorities: decoratedAuthorities,
    authorityTransfers: decoratedAuthorities,
    onboardingRecords: onboardingRecords || [],
    onboarding: latestOnboarding
      ? {
          ...latestOnboarding,
          conductor_staff_id: latestOnboarding.conducted_by_user_id,
          conductor_name: latestOnboarding.conducted_by_name,
          conductor_role: latestOnboarding.conducted_by_role,
          completed_at: latestOnboarding.conducted_at,
          checks: latestOnboarding.checklist_json,
          checklist_results: latestOnboarding.checklist_json,
        }
      : null,
    approvals: approvals || [],
    acknowledgements: acknowledgements || [],
    documents: decoratedDocs,
    auditEvents: (auditEvents || []).slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))),
    liveDriftByPointId,
    driftDetected: driftWarnings.length > 0,
    hasLiveDrift: driftWarnings.length > 0,
    driftWarnings,
    snapshot_hash: aggSnapHash,
    summary,
  };
}

function applyAuthorityDecisionsList(authorityRows, decisionsInput, actor, staffList, markApproved = false) {
  const decisionMap = new Map();
  if (Array.isArray(decisionsInput)) {
    decisionsInput.forEach((d) => {
      if (d?.authority_transfer_id) decisionMap.set(d.authority_transfer_id, d);
      if (d?.authority_id) decisionMap.set(d.authority_id, d);
      if (d?.id) decisionMap.set(d.id, d);
      if (d?.authority_key) decisionMap.set(d.authority_key, d);
    });
  } else if (decisionsInput && typeof decisionsInput === 'object') {
    Object.entries(decisionsInput).forEach(([k, v]) => {
      decisionMap.set(k, v);
    });
  }

  return authorityRows.map((row) => {
    const patch = decisionMap.get(row.authority_transfer_id) || decisionMap.get(row.authority_key) || null;
    const chosenAction = String(
      patch?.approved_action || patch?.action || patch?.decision || row.approved_action || row.proposed_action || 'CONTINUE'
    ).trim().toUpperCase();
    if (!VALID_AUTHORITY_ACTIONS.includes(chosenAction)) {
      throw new Error(`Invalid authority action "${chosenAction}" for ${row.authority_title}.`);
    }
    const receiverId =
      patch?.approved_receiver_user_id !== undefined
        ? patch.approved_receiver_user_id
        : row.approved_receiver_user_id ?? row.proposed_receiver_user_id ?? null;
    const receiverObj = receiverId ? staffList.find((s) => s.user_id === receiverId) : null;
    const receiverName =
      patch?.approved_receiver_name ||
      receiverObj?.full_name ||
      row.approved_receiver_name ||
      row.proposed_receiver_name ||
      null;
    const approvalStatus =
      chosenAction === 'RETAIN_PENDING'
        ? 'RETURNED'
        : markApproved
        ? 'APPROVED'
        : 'APPROVED';

    return {
      ...row,
      approved_action: chosenAction,
      approved_receiver_user_id: chosenAction === 'WITHDRAW' ? null : receiverId,
      approved_receiver_name: chosenAction === 'WITHDRAW' ? null : receiverName,
      approval_status: approvalStatus,
      nha_note: String(patch?.nha_note ?? patch?.note ?? row.nha_note ?? '').trim(),
    };
  });
}

function applyApprovedChangesToConfigAndTasks({
  caseRecord,
  authorityRows,
  points,
  config,
  delegatedTasks,
  cashAdvanceDrawals,
  staffList,
  actorName,
  actorUserId,
  nowIso,
}) {
  const nextConfig = JSON.parse(JSON.stringify(config || DEFAULT_AGENCY_CONFIG));
  nextConfig.headCapabilities = { ...DEFAULT_HEAD_CAPABILITIES, ...(nextConfig.headCapabilities || {}) };
  nextConfig.handoverAuthorityMeta = { ...(nextConfig.handoverAuthorityMeta || {}) };

  const incomingObj = staffList.find((s) => s.user_id === caseRecord.incoming_user_id) || {
    user_id: caseRecord.incoming_user_id,
    full_name: caseRecord.incoming_name,
    role: caseRecord.incoming_role,
  };

  let configChanged = false;
  const updatedAuthorityRows = authorityRows.map((auth) => {
    const action = auth.approved_action;
    if (!action || action === 'RETAIN_PENDING') {
      return auth;
    }
    const recId = auth.approved_receiver_user_id || caseRecord.incoming_user_id;
    const recUser = staffList.find((s) => s.user_id === recId) || incomingObj;

    if (auth.source_config_path.startsWith('config.headCapabilities.')) {
      const capKey = auth.source_config_path.slice('config.headCapabilities.'.length);
      if (action === 'WITHDRAW') {
        nextConfig.headCapabilities[capKey] = false;
      } else if (action === 'CONTINUE') {
        nextConfig.headCapabilities[capKey] = auth.current_state_json?.enabled !== false;
      } else if (action === 'ASSIGN_NEW' || action === 'MODIFY') {
        const modNote = String(auth.nha_note || auth.proposed_modification_note || '').toLowerCase();
        nextConfig.headCapabilities[capKey] = /\b(withdraw|disable|false|revoke)\b/.test(modNote) ? false : true;
      }
      configChanged = true;
    } else if (auth.authority_key === 'head_financial_sanction_5000') {
      nextConfig.handoverAuthorityMeta.head_financial_sanction_5000 = {
        action,
        holder_user_id: action === 'WITHDRAW' ? null : recUser.user_id,
        holder_name: action === 'WITHDRAW' ? null : recUser.full_name,
        limit_inr: action === 'WITHDRAW' ? 0 : HEAD_SANCTION_LIMIT_INR,
        handover_id: caseRecord.handover_id,
        updated_at: nowIso,
      };
      configChanged = true;
    } else if (auth.authority_key === 'sup_staff_onboarding_delegation') {
      const curDel = nextConfig.onboardingDelegation || { ...DEFAULT_ONBOARDING_DELEGATION };
      if (action === 'WITHDRAW') {
        nextConfig.onboardingDelegation = {
          ...curDel,
          enabled: false,
          roles: [],
          delegatedBy: actorUserId,
          delegatedByName: actorName,
          updatedAt: nowIso,
        };
      } else {
        const roles = Array.isArray(curDel.roles) && curDel.roles.length
          ? curDel.roles
          : ['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER'];
        nextConfig.onboardingDelegation = {
          ...curDel,
          enabled: true,
          roles,
          delegatedBy: actorUserId,
          delegatedByName: actorName,
          updatedAt: nowIso,
        };
      }
      configChanged = true;
    } else if (auth.authority_key === 'mgr_cash_advance_holder') {
      if (action !== 'WITHDRAW') {
        (cashAdvanceDrawals || []).forEach((adv) => {
          if (adv.status === 'ACTIVE' && adv.holder_user_id === caseRecord.outgoing_user_id) {
            adv.holder_user_id = recUser.user_id;
            adv.holder_name = recUser.full_name;
          }
        });
      }
      nextConfig.handoverAuthorityMeta.mgr_cash_advance_holder = {
        action,
        holder_user_id: action === 'WITHDRAW' ? null : recUser.user_id,
        holder_name: action === 'WITHDRAW' ? null : recUser.full_name,
        handover_id: caseRecord.handover_id,
        updated_at: nowIso,
      };
      configChanged = true;
    } else {
      nextConfig.handoverAuthorityMeta[auth.authority_key] = {
        action,
        holder_user_id: action === 'WITHDRAW' ? null : recUser.user_id,
        holder_name: action === 'WITHDRAW' ? null : recUser.full_name,
        handover_id: caseRecord.handover_id,
        updated_at: nowIso,
      };
      configChanged = true;
    }

    return {
      ...auth,
      applied_at: nowIso,
    };
  });

  // Transfer open delegated_tasks ONLY when associated selected HANDOVER / OUTSTANDING points exist
  const selectedHandoverPoints = (points || []).filter(
    (p) => p.transfer_group === TRANSFER_GROUPS.HANDOVER || p.transfer_group === TRANSFER_GROUPS.OUTSTANDING
  );
  const transferredTaskIds = [];
  selectedHandoverPoints
    .filter((p) => (p.source_table === 'delegated_tasks' || p.source_table === 'delegatedTasks') && p.source_record_id)
    .forEach((pt) => {
      const t = (delegatedTasks || []).find((x) => String(x.task_id) === String(pt.source_record_id));
      if (!t || t.status === 'REPORTED_TO_HEAD' || t.status === 'DONE') return;
      const receiverId = pt.proposed_receiver_user_id || pt.receiving_user_id || caseRecord.incoming_user_id;
      const receiver = staffList.find((s) => s.user_id === receiverId) || incomingObj;
      if (t.assigned_to_user_id === caseRecord.outgoing_user_id) {
        t.assigned_to_user_id = receiver.user_id;
        t.assigned_to_name = receiver.full_name;
        t.assigned_to_role = receiver.role || t.assigned_to_role;
        transferredTaskIds.push(t.task_id);
      } else if (t.created_by === caseRecord.outgoing_user_id) {
        t.created_by = receiver.user_id;
        t.created_by_name = receiver.full_name;
        transferredTaskIds.push(t.task_id);
      }
    });

  // Transfer godownInchargeUserId ONLY if associated selected HANDOVER point exists
  const godownPoint = selectedHandoverPoints.find(
    (p) => p.source_table === 'agency_config' && p.source_record_id === 'godownInchargeUserId'
  );
  let godownInchargeTransferred = false;
  if (godownPoint) {
    const receiverId = godownPoint.proposed_receiver_user_id || godownPoint.receiving_user_id || caseRecord.incoming_user_id;
    const receiver = staffList.find((s) => s.user_id === receiverId) || incomingObj;
    nextConfig.godownInchargeUserId = receiver.user_id;
    nextConfig.godownInchargeName = receiver.full_name;
    nextConfig.godownInchargeRole = receiver.role || 'GODOWN_KEEPER';
    nextConfig.godownInchargeAssignedBy = actorName;
    nextConfig.godownInchargeAssignedAt = nowIso;
    configChanged = true;
    godownInchargeTransferred = true;
  }

  return {
    nextConfig,
    configChanged,
    updatedAuthorityRows,
    transferredTaskIds,
    godownInchargeTransferred,
  };
}

async function fetchLiveCaseAggregate(handoverId) {
  const [
    { data: caseRecord, error: caseErr },
    { data: participants },
    { data: points },
    { data: snapshots },
    { data: authorityTransfers },
    { data: onboardingRecords },
    { data: approvals },
    { data: acknowledgements },
    { data: documents },
    { data: auditEvents },
  ] = await Promise.all([
    supabase.from('handover_cases').select('*').eq('handover_id', handoverId).maybeSingle(),
    supabase.from('handover_participants').select('*').eq('handover_id', handoverId),
    supabase.from('handover_points').select('*').eq('handover_id', handoverId).order('sort_order', { ascending: true }),
    supabase.from('handover_point_snapshots').select('*').eq('handover_id', handoverId),
    supabase.from('handover_authority_transfers').select('*').eq('handover_id', handoverId),
    supabase.from('handover_onboarding_records').select('*').eq('handover_id', handoverId).order('conducted_at', { ascending: false }),
    supabase.from('handover_approvals').select('*').eq('handover_id', handoverId).order('decided_at', { ascending: false }),
    supabase.from('handover_acknowledgements').select('*').eq('handover_id', handoverId),
    supabase.from('handover_documents').select('*').eq('handover_id', handoverId).order('version_no', { ascending: false }),
    supabase.from('handover_audit_events').select('*').eq('handover_id', handoverId).order('created_at', { ascending: false }),
  ]);
  if (caseErr) throw caseErr;
  if (!caseRecord) throw new Error('Handover case not found.');
  return {
    caseRecord,
    participants: participants || [],
    points: points || [],
    snapshots: snapshots || [],
    authorityTransfers: authorityTransfers || [],
    onboardingRecords: onboardingRecords || [],
    approvals: approvals || [],
    acknowledgements: acknowledgements || [],
    documents: documents || [],
    auditEvents: auditEvents || [],
  };
}

function getDemoCaseAggregate(db, handoverId) {
  const caseRecord = (db.handoverCases || []).find((c) => c.handover_id === handoverId);
  if (!caseRecord) throw new Error('Handover case not found.');
  return {
    caseRecord,
    participants: (db.handoverParticipants || []).filter((r) => r.handover_id === handoverId),
    points: (db.handoverPoints || []).filter((r) => r.handover_id === handoverId),
    snapshots: (db.handoverPointSnapshots || []).filter((r) => r.handover_id === handoverId),
    authorityTransfers: (db.handoverAuthorityTransfers || []).filter((r) => r.handover_id === handoverId),
    onboardingRecords: (db.handoverOnboardingRecords || []).filter((r) => r.handover_id === handoverId),
    approvals: (db.handoverApprovals || []).filter((r) => r.handover_id === handoverId),
    acknowledgements: (db.handoverAcknowledgements || []).filter((r) => r.handover_id === handoverId),
    documents: (db.handoverDocuments || []).filter((r) => r.handover_id === handoverId),
    auditEvents: (db.handoverAuditEvents || []).filter((r) => r.handover_id === handoverId),
  };
}

async function appendLiveHandoverAudit(handoverId, eventType, ctx, summary, metadata = {}) {
  await supabase.from('handover_audit_events').insert({
    event_id: newUuid(),
    handover_id: handoverId,
    event_type: eventType,
    actor_user_id: ctx.user.user_id,
    actor_name: ctx.displayName,
    actor_role: ctx.viewRole,
    summary,
    metadata_json: metadata,
  });
  try {
    await supabase.from('login_audit_logs').insert({
      user_id: ctx.user.user_id,
      full_name: ctx.displayName,
      mobile_no: ctx.user.mobile_no,
      role: ctx.viewRole,
      action_type: `HANDOVER_${eventType}`,
      metadata_json: { handover_id: handoverId, ...metadata },
      ip_or_device: 'WEB-APP',
    });
  } catch {
    // non-fatal secondary audit mirror
  }
}

export const handoverService = {
  /**
   * List eligible outgoing, incoming, onboarding conductor, and NHA candidates for a handover level.
   */
  async listEligibleParticipants(level) {
    const cleanLevel = validateHandoverLevel(level);
    const caller = await api.getCurrentUser();
    getActorContext(caller);
    const activeStaff = await fetchActiveStaffList();
    const primaryRole = levelPrimaryRole(cleanLevel);
    const hierarchy = computeHierarchyForLevel(cleanLevel, activeStaff);

    const nonExecOperational = activeStaff.filter(
      (s) => !isStaffExecOnly(s) && !staffHasAnyRole(s, ['SUPERADMIN']) && Number(s.role_rank ?? 3) <= 3
    );

    const exactRoleMatches = nonExecOperational.filter((s) => staffHasAnyRole(s, [primaryRole]));
    const outgoingCandidates = exactRoleMatches.length > 0 ? exactRoleMatches : nonExecOperational;

    // Incoming candidates: exact role matches first, then rank<=3 active operational replacements
    const incomingSet = new Map();
    exactRoleMatches.forEach((s) => incomingSet.set(s.user_id, s));
    nonExecOperational
      .slice()
      .sort((a, b) => Number(a.role_rank ?? 3) - Number(b.role_rank ?? 3))
      .forEach((s) => {
        if (!incomingSet.has(s.user_id)) incomingSet.set(s.user_id, s);
      });

    return {
      outgoingCandidates,
      incomingCandidates: Array.from(incomingSet.values()),
      onboardingConductors: hierarchy.onboardingConductors,
      nhaRole: hierarchy.nhaRole,
      nhaUsers: hierarchy.nhaUsers,
    };
  },

  /**
   * List all handover cases with quick counts.
   */
  async listHandoverCases() {
    const caller = await api.getCurrentUser();
    getActorContext(caller);
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const cases = (db.handoverCases || [])
        .slice()
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      return cases.map((c) => {
        const pts = (db.handoverPoints || []).filter((p) => p.handover_id === c.handover_id);
        const auths = (db.handoverAuthorityTransfers || []).filter((a) => a.handover_id === c.handover_id);
        const docs = (db.handoverDocuments || []).filter((d) => d.handover_id === c.handover_id);
        const acks = (db.handoverAcknowledgements || []).filter((a) => a.handover_id === c.handover_id);
        return {
          ...c,
          points_count: pts.length,
          handover_points_count: pts.filter((p) => p.transfer_group === TRANSFER_GROUPS.HANDOVER).length,
          outstanding_points_count: pts.filter((p) => p.transfer_group === TRANSFER_GROUPS.OUTSTANDING).length,
          authorities_count: auths.length,
          documents_count: docs.length,
          acknowledged_count: acks.filter((a) => ['ACCEPTED', 'QUALIFIED_WITH_DISCREPANCY'].includes(a.ack_status)).length,
        };
      });
    }

    const [{ data: cases, error }, pts, auths, docs, acks] = await Promise.all([
      supabase.from('handover_cases').select('*').order('created_at', { ascending: false }),
      safeSelect('handover_points'),
      safeSelect('handover_authority_transfers'),
      safeSelect('handover_documents'),
      safeSelect('handover_acknowledgements'),
    ]);
    if (error) throw error;
    return (cases || []).map((c) => {
      const cPts = pts.filter((p) => p.handover_id === c.handover_id);
      return {
        ...c,
        points_count: cPts.length,
        handover_points_count: cPts.filter((p) => p.transfer_group === TRANSFER_GROUPS.HANDOVER).length,
        outstanding_points_count: cPts.filter((p) => p.transfer_group === TRANSFER_GROUPS.OUTSTANDING).length,
        authorities_count: auths.filter((a) => a.handover_id === c.handover_id).length,
        documents_count: docs.filter((d) => d.handover_id === c.handover_id).length,
        acknowledged_count: acks.filter(
          (a) => a.handover_id === c.handover_id && ['ACCEPTED', 'QUALIFIED_WITH_DISCREPANCY'].includes(a.ack_status)
        ).length,
      };
    });
  },

  /**
   * Load full handover case detail, decorating each point with immutable snapshot SHA-256 and live drift status.
   */
  async getHandoverCaseDetail(handoverId) {
    const caller = await api.getCurrentUser();
    if (!handoverId) throw new Error('handoverId is required.');
    const agg = IS_DEMO_MODE
      ? getDemoCaseAggregate(loadDb(), handoverId)
      : await fetchLiveCaseAggregate(handoverId);
    getActorContext(caller, { participantCase: agg.caseRecord });
    const bundle = await loadOperationalBundle(caller);
    return decorateDetailAndSummary({ ...agg, bundle });
  },

  /**
   * Initiate a new handover case, compile live scoped points across A-J, freeze immutable snapshots, and compile authority transfers.
   */
  async initiateHandover({ level, outgoing_user_id, incoming_user_id, effective_at = null, scope_summary = '' } = {}) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertCanInitiateOrEditDraft(ctx, null, 'INITIATE_HANDOVER');

    const cleanLevel = validateHandoverLevel(level);
    if (!outgoing_user_id || !incoming_user_id) {
      throw new Error('Select both outgoing and incoming officers/staff.');
    }
    if (String(outgoing_user_id) === String(incoming_user_id)) {
      throw new Error('Outgoing and incoming personnel cannot be the same user.');
    }

    const activeStaff = await fetchActiveStaffList();
    const outgoingUser = activeStaff.find((s) => s.user_id === outgoing_user_id);
    const incomingUser = activeStaff.find((s) => s.user_id === incoming_user_id);
    if (!outgoingUser || !incomingUser) {
      throw new Error('Both outgoing and incoming users must be active, unlocked staff accounts.');
    }
    if (isStaffExecOnly(outgoingUser) || isStaffExecOnly(incomingUser)) {
      throw new Error('Executive viewer accounts (Executive Director / Board Chair) cannot hold operational handover charge.');
    }

    const hierarchy = computeHierarchyForLevel(cleanLevel, activeStaff);
    const nhaUser = hierarchy.nhaUsers[0] || null;
    const nowIso = new Date().toISOString();
    const handoverId = newUuid();
    const caseCode = `HND-${cleanLevel}-${getIstToday().replace(/-/g, '')}-${handoverId.slice(0, 6).toUpperCase()}`;

    const bundle = await loadOperationalBundle(caller);
    const compiledPoints = compileLiveHandoverPoints({
      level: cleanLevel,
      outgoingUser,
      incomingUser,
      bundle,
    });
    const compiledAuths = compileAuthorityTransfers({
      level: cleanLevel,
      outgoingUser,
      incomingUser,
      bundle,
    });

    const caseRecord = {
      handover_id: handoverId,
      case_code: caseCode,
      handover_level: cleanLevel,
      status: HANDOVER_STATUSES.DRAFT,
      outgoing_user_id: outgoingUser.user_id,
      outgoing_name: outgoingUser.full_name,
      outgoing_role: outgoingUser.role,
      incoming_user_id: incomingUser.user_id,
      incoming_name: incomingUser.full_name,
      incoming_role: incomingUser.role,
      next_higher_authority_role: hierarchy.nhaRole,
      next_higher_authority_user_id: nhaUser?.user_id || null,
      next_higher_authority_name: nhaUser ? (hierarchy.nhaRole === 'SUPERADMIN' ? 'Platform Admin' : nhaUser.full_name) : null,
      initiated_by: ctx.user.user_id,
      initiated_by_name: ctx.displayName,
      initiated_by_role: ctx.viewRole,
      initiated_at: nowIso,
      effective_at: effective_at || null,
      scope_summary: String(scope_summary || '').trim(),
      outgoing_remarks: '',
      incoming_remarks: '',
      nha_remarks: '',
      cancellation_reason: '',
      cancelled_by: null,
      cancelled_at: null,
      submitted_at: null,
      onboarding_completed_at: null,
      incoming_ack_submitted_at: null,
      approved_by: null,
      approved_by_name: null,
      approved_at: null,
      completed_at: null,
      locked_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const participants = [
      {
        participant_id: newUuid(),
        handover_id: handoverId,
        user_id: outgoingUser.user_id,
        full_name: outgoingUser.full_name,
        staff_role: outgoingUser.role,
        participant_role: 'OUTGOING',
        assigned_at: nowIso,
      },
      {
        participant_id: newUuid(),
        handover_id: handoverId,
        user_id: incomingUser.user_id,
        full_name: incomingUser.full_name,
        staff_role: incomingUser.role,
        participant_role: 'INCOMING',
        assigned_at: nowIso,
      },
    ];
    if (nhaUser) {
      participants.push({
        participant_id: newUuid(),
        handover_id: handoverId,
        user_id: nhaUser.user_id,
        full_name: hierarchy.nhaRole === 'SUPERADMIN' ? 'Platform Admin' : nhaUser.full_name,
        staff_role: hierarchy.nhaRole,
        participant_role: 'NEXT_HIGHER_AUTHORITY',
        assigned_at: nowIso,
      });
    }

    const pointRows = [];
    const snapshotRows = [];
    compiledPoints.forEach((pt) => {
      const pointId = newUuid();
      const { live_status_snapshot, ...cleanPt } = pt;
      const pointRow = {
        point_id: pointId,
        handover_id: handoverId,
        ...cleanPt,
        added_by: ctx.user.user_id,
        added_by_name: ctx.displayName,
        created_at: nowIso,
        updated_at: nowIso,
      };
      pointRows.push(pointRow);
      const payload = buildSnapshotPayload({ ...pointRow, live_status_snapshot });
      snapshotRows.push({
        snapshot_id: newUuid(),
        handover_id: handoverId,
        point_id: pointId,
        snapshot_version: 1,
        immutable_payload_json: payload,
        snapshot_sha256: syncSha256Hex(JSON.stringify(payload)),
        captured_by: ctx.user.user_id,
        captured_at: nowIso,
      });
    });

    const authRows = compiledAuths.map((a) => ({
      authority_transfer_id: newUuid(),
      handover_id: handoverId,
      ...a,
      created_at: nowIso,
      updated_at: nowIso,
    }));

    const initAudit = {
      event_id: newUuid(),
      handover_id: handoverId,
      event_type: 'INITIATED',
      actor_user_id: ctx.user.user_id,
      actor_name: ctx.displayName,
      actor_role: ctx.viewRole,
      summary: `Initiated ${cleanLevel} handover ${caseCode} from ${outgoingUser.full_name} to ${incomingUser.full_name} (${pointRows.length} scoped points, ${authRows.length} authority items).`,
      metadata_json: {
        level: cleanLevel,
        points_count: pointRows.length,
        authorities_count: authRows.length,
        nha_role: hierarchy.nhaRole,
      },
      created_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.handoverCases.unshift(caseRecord);
      db.handoverParticipants.push(...participants);
      db.handoverPoints.push(...pointRows);
      db.handoverPointSnapshots.push(...snapshotRows);
      db.handoverAuthorityTransfers.push(...authRows);
      db.handoverAuditEvents.unshift(initAudit);
      appendDemoAudit(db, ctx.user, 'HANDOVER_INITIATED', {
        handover_id: handoverId,
        case_code: caseCode,
        level: cleanLevel,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error: insCaseErr } = await supabase.from('handover_cases').insert(caseRecord);
    if (insCaseErr) throw insCaseErr;
    if (participants.length) {
      const { error: partErr } = await supabase.from('handover_participants').insert(participants);
      if (partErr) throw partErr;
    }
    if (pointRows.length) {
      const { error: ptErr } = await supabase.from('handover_points').insert(pointRows);
      if (ptErr) throw ptErr;
      const { error: snapErr } = await supabase.from('handover_point_snapshots').insert(snapshotRows);
      if (snapErr) throw snapErr;
    }
    if (authRows.length) {
      const { error: authErr } = await supabase.from('handover_authority_transfers').insert(authRows);
      if (authErr) throw authErr;
    }
    await appendLiveHandoverAudit(handoverId, 'INITIATED', ctx, initAudit.summary, initAudit.metadata_json);
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Update point transfer selection, proposed receiver, or exclusion justification (DRAFT / RETURNED_FOR_CLARIFICATION only).
   */
  async updatePointSelection(handoverId, pointId, patch = {}) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertCanInitiateOrEditDraft(ctx, handoverId);

    const activeStaff = await fetchActiveStaffList();
    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    await assertNotLocked(agg.caseRecord, ctx, 'UPDATE_POINT_SELECTION');
    if (!EDITABLE_DRAFT_STATUSES.includes(agg.caseRecord.status)) {
      throw new Error(`Points cannot be edited when handover status is ${agg.caseRecord.status}.`);
    }
    const targetPoint = agg.points.find((p) => p.point_id === pointId);
    if (!targetPoint) throw new Error('Handover point not found.');

    const nextGroup = patch.transfer_group ? String(patch.transfer_group).trim() : targetPoint.transfer_group;
    if (!VALID_TRANSFER_GROUPS.includes(nextGroup)) {
      throw new Error('Invalid transfer group.');
    }
    const nextReason =
      patch.exclusion_reason !== undefined ? String(patch.exclusion_reason || '').trim() : targetPoint.exclusion_reason;
    if (nextGroup === TRANSFER_GROUPS.RETAIN_OR_REASSIGN && nextReason.length < 4) {
      throw new Error('Exclusion / reassignment justification (>= 4 characters) is mandatory when selecting RETAIN_OR_REASSIGN.');
    }

    const nextReceiverId =
      patch.proposed_receiver_user_id !== undefined ? patch.proposed_receiver_user_id : targetPoint.proposed_receiver_user_id;
    const receiverObj = nextReceiverId ? activeStaff.find((s) => s.user_id === nextReceiverId) : null;
    const nowIso = new Date().toISOString();

    const updatedFields = {
      transfer_group: nextGroup,
      exclusion_reason: nextGroup === TRANSFER_GROUPS.RETAIN_OR_REASSIGN ? nextReason : String(nextReason || ''),
      proposed_receiver_user_id: nextReceiverId || null,
      proposed_receiver_name: receiverObj?.full_name || (nextReceiverId ? targetPoint.proposed_receiver_name : null),
      pending_action: patch.pending_action !== undefined ? String(patch.pending_action || '').trim() : targetPoint.pending_action,
      discrepancy_flag: patch.discrepancy_flag !== undefined ? Boolean(patch.discrepancy_flag) : targetPoint.discrepancy_flag,
      discrepancy_note: patch.discrepancy_note !== undefined ? String(patch.discrepancy_note || '').trim() : targetPoint.discrepancy_note,
      attachments_json: Array.isArray(patch.attachments_json)
        ? patch.attachments_json
        : Array.isArray(targetPoint.attachments_json)
          ? targetPoint.attachments_json
          : [],
      updated_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const pt = db.handoverPoints.find((p) => p.point_id === pointId && p.handover_id === handoverId);
      if (!pt) throw new Error('Handover point not found.');
      Object.assign(pt, updatedFields);
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'POINT_SELECTION_UPDATED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Updated point "${pt.title}" -> ${nextGroup}${nextGroup === TRANSFER_GROUPS.RETAIN_OR_REASSIGN ? ` (${updatedFields.exclusion_reason})` : ''}.`,
        metadata_json: { point_id: pointId, transfer_group: nextGroup },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error } = await supabase
      .from('handover_points')
      .update(updatedFields)
      .eq('point_id', pointId)
      .eq('handover_id', handoverId);
    if (error) throw error;
    await appendLiveHandoverAudit(
      handoverId,
      'POINT_SELECTION_UPDATED',
      ctx,
      `Updated point "${targetPoint.title}" -> ${nextGroup}.`,
      { point_id: pointId, transfer_group: nextGroup }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Bulk update transfer group for all points (or a specific category) in DRAFT / RETURNED_FOR_CLARIFICATION.
   */
  async bulkSelectPoints(handoverId, { category_code = null, transfer_group, proposed_receiver_user_id = null, exclusion_reason = '' } = {}) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertCanInitiateOrEditDraft(ctx, handoverId);

    const cleanGroup = String(transfer_group || '').trim();
    if (!VALID_TRANSFER_GROUPS.includes(cleanGroup)) {
      throw new Error('Invalid transfer group for bulk selection.');
    }
    const cleanReason = String(exclusion_reason || '').trim();
    if (cleanGroup === TRANSFER_GROUPS.RETAIN_OR_REASSIGN && cleanReason.length < 4) {
      throw new Error('Exclusion / reassignment justification (>= 4 characters) is required for bulk RETAIN_OR_REASSIGN.');
    }
    if (category_code && !VALID_CATEGORIES.includes(category_code)) {
      throw new Error('Invalid category_code.');
    }

    const activeStaff = await fetchActiveStaffList();
    const receiverObj = proposed_receiver_user_id ? activeStaff.find((s) => s.user_id === proposed_receiver_user_id) : null;
    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    if (!EDITABLE_DRAFT_STATUSES.includes(agg.caseRecord.status)) {
      throw new Error(`Bulk selection is not permitted when status is ${agg.caseRecord.status}.`);
    }

    const nowIso = new Date().toISOString();
    const targetIds = agg.points
      .filter((p) => !category_code || p.category_code === category_code)
      .map((p) => p.point_id);
    if (!targetIds.length) {
      return this.getHandoverCaseDetail(handoverId);
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.handoverPoints.forEach((p) => {
        if (p.handover_id === handoverId && targetIds.includes(p.point_id)) {
          p.transfer_group = cleanGroup;
          if (cleanGroup === TRANSFER_GROUPS.RETAIN_OR_REASSIGN) {
            p.exclusion_reason = cleanReason;
          }
          if (proposed_receiver_user_id !== undefined) {
            p.proposed_receiver_user_id = proposed_receiver_user_id || null;
            p.proposed_receiver_name = receiverObj?.full_name || null;
          }
          p.updated_at = nowIso;
        }
      });
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'POINTS_BULK_UPDATED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Bulk updated ${targetIds.length} points${category_code ? ` in Category ${category_code}` : ''} -> ${cleanGroup}.`,
        metadata_json: { category_code, transfer_group: cleanGroup, count: targetIds.length },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const patchObj = {
      transfer_group: cleanGroup,
      updated_at: nowIso,
    };
    if (cleanGroup === TRANSFER_GROUPS.RETAIN_OR_REASSIGN) patchObj.exclusion_reason = cleanReason;
    if (proposed_receiver_user_id !== undefined) {
      patchObj.proposed_receiver_user_id = proposed_receiver_user_id || null;
      patchObj.proposed_receiver_name = receiverObj?.full_name || null;
    }
    let q = supabase.from('handover_points').update(patchObj).eq('handover_id', handoverId);
    if (category_code) q = q.eq('category_code', category_code);
    const { error } = await q;
    if (error) throw error;

    await appendLiveHandoverAudit(
      handoverId,
      'POINTS_BULK_UPDATED',
      ctx,
      `Bulk updated ${targetIds.length} points -> ${cleanGroup}.`,
      { category_code, transfer_group: cleanGroup, count: targetIds.length }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Add a manual handover point with an immutable snapshot and audit entry.
   */
  async addManualPoint(
    handoverId,
    {
      category_code,
      title,
      description = '',
      pending_action = '',
      transfer_group = TRANSFER_GROUPS.HANDOVER,
      proposed_receiver_user_id = null,
      exclusion_reason = '',
      discrepancy_flag = false,
      discrepancy_note = '',
      attachments_json = [],
    } = {}
  ) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertCanInitiateOrEditDraft(ctx, handoverId);

    const cat = String(category_code || '').trim().toUpperCase();
    if (!VALID_CATEGORIES.includes(cat)) {
      throw new Error('Select a valid handover category (A–J).');
    }
    const cleanTitle = String(title || '').trim();
    if (cleanTitle.length < 3) {
      throw new Error('Point title must be at least 3 characters.');
    }
    const cleanGroup = String(transfer_group || TRANSFER_GROUPS.HANDOVER).trim();
    if (!VALID_TRANSFER_GROUPS.includes(cleanGroup)) {
      throw new Error('Invalid transfer group.');
    }
    const cleanExcl = String(exclusion_reason || '').trim();
    if (cleanGroup === TRANSFER_GROUPS.RETAIN_OR_REASSIGN && cleanExcl.length < 4) {
      throw new Error('Exclusion reason (>= 4 characters) is required for RETAIN_OR_REASSIGN.');
    }

    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    await assertNotLocked(agg.caseRecord, ctx, 'ADD_MANUAL_POINT');
    const allowReviewAdd =
      agg.caseRecord.status === HANDOVER_STATUSES.AWAITING_REVIEW &&
      ctx.viewRole === agg.caseRecord.next_higher_authority_role &&
      ctx.user.user_id !== agg.caseRecord.outgoing_user_id;
    if (!EDITABLE_DRAFT_STATUSES.includes(agg.caseRecord.status) && !allowReviewAdd) {
      throw new Error(`Manual points cannot be added in status ${agg.caseRecord.status}.`);
    }

    const activeStaff = await fetchActiveStaffList();
    const receiverId = proposed_receiver_user_id || agg.caseRecord.incoming_user_id;
    const receiverObj = receiverId ? activeStaff.find((s) => s.user_id === receiverId) : null;
    const nowIso = new Date().toISOString();
    const pointId = newUuid();
    const maxSort = agg.points.reduce((mx, p) => Math.max(mx, Number(p.sort_order || 0)), 0);

    const pointRow = {
      point_id: pointId,
      handover_id: handoverId,
      category_code: cat,
      source_origin: 'MANUAL',
      source_table: '',
      source_record_id: '',
      title: cleanTitle,
      description: String(description || '').trim(),
      matter_state: discrepancy_flag ? 'UNRESOLVED' : 'ACTIVE',
      pending_action: String(pending_action || '').trim(),
      transfer_group: cleanGroup,
      proposed_receiver_user_id: receiverId || null,
      proposed_receiver_name: receiverObj?.full_name || agg.caseRecord.incoming_name || null,
      exclusion_reason: cleanExcl,
      discrepancy_flag: Boolean(discrepancy_flag),
      discrepancy_note: String(discrepancy_note || '').trim(),
      attachments_json: Array.isArray(attachments_json) ? attachments_json : [],
      is_newly_added: true,
      added_by: ctx.user.user_id,
      added_by_name: ctx.displayName,
      sort_order: maxSort + 1,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const payload = buildSnapshotPayload({
      ...pointRow,
      live_status_snapshot: {
        status_code: pointRow.matter_state,
        status_label: pointRow.matter_state,
        fingerprint: pointRow.matter_state,
      },
    });
    const snapshotRow = {
      snapshot_id: newUuid(),
      handover_id: handoverId,
      point_id: pointId,
      snapshot_version: 1,
      immutable_payload_json: payload,
      snapshot_sha256: syncSha256Hex(JSON.stringify(payload)),
      captured_by: ctx.user.user_id,
      captured_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.handoverPoints.push(pointRow);
      db.handoverPointSnapshots.push(snapshotRow);
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'MANUAL_POINT_ADDED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Added manual point in Category ${cat}: "${cleanTitle}".`,
        metadata_json: { point_id: pointId, category_code: cat },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error: ptErr } = await supabase.from('handover_points').insert(pointRow);
    if (ptErr) throw ptErr;
    const { error: snapErr } = await supabase.from('handover_point_snapshots').insert(snapshotRow);
    if (snapErr) throw snapErr;
    await appendLiveHandoverAudit(
      handoverId,
      'MANUAL_POINT_ADDED',
      ctx,
      `Added manual point in Category ${cat}: "${cleanTitle}".`,
      { point_id: pointId, category_code: cat }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Update outgoing proposal for a delegated authority item (DRAFT / RETURNED_FOR_CLARIFICATION only).
   * Never sets approved_action or approval_status = 'APPROVED'.
   */
  async updateAuthorityProposal(
    handoverId,
    authorityTransferId,
    { proposed_action, proposed_receiver_user_id = null, proposed_modification_note = '', effective_date = null } = {}
  ) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertCanInitiateOrEditDraft(ctx, handoverId);

    const action = String(proposed_action || '').trim().toUpperCase();
    if (!VALID_AUTHORITY_ACTIONS.includes(action)) {
      throw new Error('Invalid authority transfer action.');
    }

    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    if (!EDITABLE_DRAFT_STATUSES.includes(agg.caseRecord.status)) {
      throw new Error(`Authority proposals are only editable in DRAFT or RETURNED_FOR_CLARIFICATION (current: ${agg.caseRecord.status}).`);
    }
    const targetAuth = agg.authorityTransfers.find((a) => a.authority_transfer_id === authorityTransferId);
    if (!targetAuth) throw new Error('Authority transfer record not found.');

    const activeStaff = await fetchActiveStaffList();
    const receiverId = action === AUTHORITY_ACTIONS.WITHDRAW ? null : (proposed_receiver_user_id || targetAuth.proposed_receiver_user_id);
    const receiverObj = receiverId ? activeStaff.find((s) => s.user_id === receiverId) : null;
    const nowIso = new Date().toISOString();

    const patchFields = {
      proposed_action: action,
      proposed_receiver_user_id: receiverId || null,
      proposed_receiver_name: receiverObj?.full_name || (receiverId ? targetAuth.proposed_receiver_name : null),
      proposed_modification_note: String(proposed_modification_note || '').trim(),
      effective_date: effective_date || targetAuth.effective_date || getIstToday(),
      updated_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const row = db.handoverAuthorityTransfers.find(
        (a) => a.authority_transfer_id === authorityTransferId && a.handover_id === handoverId
      );
      if (!row) throw new Error('Authority transfer record not found.');
      Object.assign(row, patchFields);
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'AUTHORITY_PROPOSAL_UPDATED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Updated authority proposal for "${row.authority_title}" -> ${action}.`,
        metadata_json: { authority_transfer_id: authorityTransferId, proposed_action: action },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error } = await supabase
      .from('handover_authority_transfers')
      .update(patchFields)
      .eq('authority_transfer_id', authorityTransferId)
      .eq('handover_id', handoverId);
    if (error) throw error;
    await appendLiveHandoverAudit(
      handoverId,
      'AUTHORITY_PROPOSAL_UPDATED',
      ctx,
      `Updated authority proposal for "${targetAuth.authority_title}" -> ${action}.`,
      { authority_transfer_id: authorityTransferId, proposed_action: action }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Submit handover draft to Next Higher Authority for initial review.
   */
  async submitForNhaReview(handoverId, { outgoing_remarks = '', effective_at = null } = {}) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertCanInitiateOrEditDraft(ctx, handoverId);

    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    if (!EDITABLE_DRAFT_STATUSES.includes(agg.caseRecord.status)) {
      throw new Error(`Cannot submit for review from status ${agg.caseRecord.status}.`);
    }
    const actionableCount = agg.points.filter(
      (p) => p.transfer_group === TRANSFER_GROUPS.HANDOVER || p.transfer_group === TRANSFER_GROUPS.OUTSTANDING
    ).length;
    if (actionableCount < 1) {
      throw new Error('At least 1 point must be in HANDOVER or OUTSTANDING before submitting for Next Higher Authority review.');
    }

    const nowIso = new Date().toISOString();
    const casePatch = {
      status: HANDOVER_STATUSES.AWAITING_REVIEW,
      submitted_at: nowIso,
      outgoing_remarks: String(outgoing_remarks || '').trim(),
      effective_at: effective_at || agg.caseRecord.effective_at || null,
      updated_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const c = db.handoverCases.find((x) => x.handover_id === handoverId);
      Object.assign(c, casePatch);
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'SUBMITTED_FOR_NHA_REVIEW',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Submitted ${c.case_code} to NHA (${c.next_higher_authority_role}) with ${actionableCount} handover/outstanding points.`,
        metadata_json: { actionableCount },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error } = await supabase.from('handover_cases').update(casePatch).eq('handover_id', handoverId);
    if (error) throw error;
    await appendLiveHandoverAudit(
      handoverId,
      'SUBMITTED_FOR_NHA_REVIEW',
      ctx,
      `Submitted ${agg.caseRecord.case_code} to NHA (${agg.caseRecord.next_higher_authority_role}).`,
      { actionableCount }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Next Higher Authority initial review (APPROVE -> ONBOARDING_PENDING, or RETURN_FOR_CLARIFICATION / REQUIRE_ADDITIONAL_POINTS).
   * Strictly enforces NHA role and blocks outgoing user self-approval.
   */
  async reviewByNextHigherAuthority(handoverId, { decision, directions = '', authority_decisions = [] } = {}) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    await assertIsNhaForCase(ctx, agg.caseRecord);

    if (agg.caseRecord.status !== HANDOVER_STATUSES.AWAITING_REVIEW) {
      throw new Error(`NHA initial review is only allowed in AWAITING_REVIEW (current: ${agg.caseRecord.status}).`);
    }

    const cleanDecision = String(decision || '').trim().toUpperCase();
    if (!['APPROVE', 'RETURN_FOR_CLARIFICATION', 'REQUIRE_ADDITIONAL_POINTS'].includes(cleanDecision)) {
      throw new Error('Invalid NHA review decision.');
    }
    const cleanDirections = String(directions || '').trim();
    if (cleanDecision !== 'APPROVE' && cleanDirections.length < 4) {
      throw new Error('Provide clear directions (>= 4 characters) when returning handover for clarification or additional points.');
    }

    const activeStaff = await fetchActiveStaffList();
    const nowIso = new Date().toISOString();
    const nextStatus =
      cleanDecision === 'APPROVE' ? HANDOVER_STATUSES.ONBOARDING_PENDING : HANDOVER_STATUSES.RETURNED_FOR_CLARIFICATION;

    const updatedAuthRows =
      cleanDecision === 'APPROVE'
        ? applyAuthorityDecisionsList(agg.authorityTransfers, authority_decisions, ctx, activeStaff, false)
        : agg.authorityTransfers;

    const approvalRow = {
      approval_id: newUuid(),
      handover_id: handoverId,
      stage: 'NHA_INITIAL_REVIEW',
      decision: cleanDecision,
      approver_user_id: ctx.user.user_id,
      approver_name: ctx.displayName,
      approver_role: ctx.viewRole,
      directions: cleanDirections,
      authority_decisions_json: Array.isArray(authority_decisions) ? authority_decisions : [],
      decided_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const c = db.handoverCases.find((x) => x.handover_id === handoverId);
      c.status = nextStatus;
      c.nha_remarks = cleanDirections || c.nha_remarks;
      c.updated_at = nowIso;
      if (cleanDecision === 'APPROVE') {
        updatedAuthRows.forEach((ua) => {
          const target = db.handoverAuthorityTransfers.find((x) => x.authority_transfer_id === ua.authority_transfer_id);
          if (target) Object.assign(target, ua, { updated_at: nowIso });
        });
      }
      db.handoverApprovals.unshift(approvalRow);
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'NHA_INITIAL_REVIEW',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `NHA (${ctx.viewRole}) decision: ${cleanDecision} -> ${nextStatus}.`,
        metadata_json: { decision: cleanDecision, nextStatus },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error: updErr } = await supabase
      .from('handover_cases')
      .update({
        status: nextStatus,
        nha_remarks: cleanDirections || agg.caseRecord.nha_remarks,
        updated_at: nowIso,
      })
      .eq('handover_id', handoverId);
    if (updErr) throw updErr;

    if (cleanDecision === 'APPROVE') {
      for (const ua of updatedAuthRows) {
        await supabase
          .from('handover_authority_transfers')
          .update({
            approved_action: ua.approved_action,
            approved_receiver_user_id: ua.approved_receiver_user_id,
            approved_receiver_name: ua.approved_receiver_name,
            approval_status: ua.approval_status,
            nha_note: ua.nha_note,
            updated_at: nowIso,
          })
          .eq('authority_transfer_id', ua.authority_transfer_id);
      }
    }

    const { error: appErr } = await supabase.from('handover_approvals').insert(approvalRow);
    if (appErr) throw appErr;
    await appendLiveHandoverAudit(
      handoverId,
      'NHA_INITIAL_REVIEW',
      ctx,
      `NHA (${ctx.viewRole}) decision: ${cleanDecision} -> ${nextStatus}.`,
      { decision: cleanDecision, nextStatus }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Record mandatory structured onboarding session & 6-item checklist (ONBOARDING_PENDING -> AWAITING_INCOMING_ACK).
   */
  async completeOnboarding(handoverId, { conducted_by_role, conducted_by_user_id = null, checklist, session_notes = '' } = {}) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertNotExecViewer(ctx, handoverId);

    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    const c = agg.caseRecord;
    if (c.status !== HANDOVER_STATUSES.ONBOARDING_PENDING) {
      throw new Error(`Onboarding can only be completed when status is ONBOARDING_PENDING (current: ${c.status}).`);
    }

    const conductorRole = String(conducted_by_role || '').trim().toUpperCase();
    if (c.handover_level === HANDOVER_LEVELS.AGENCY_HEAD) {
      if (!['OUTGOING_HEAD', 'SUPERADMIN'].includes(conductorRole)) {
        throw new Error('For Agency Head handover, onboarding conductor must be OUTGOING_HEAD or SUPERADMIN.');
      }
      if (conductorRole === 'OUTGOING_HEAD') {
        if (ctx.user.user_id !== c.outgoing_user_id) {
          throw new Error('OUTGOING_HEAD onboarding must be recorded by the outgoing Agency Head.');
        }
      } else if (conductorRole === 'SUPERADMIN' && !ctx.isSuper) {
        throw new Error('SUPERADMIN onboarding must be recorded by System Administration (SUPERADMIN).');
      }
    } else if (c.handover_level === HANDOVER_LEVELS.MANAGER) {
      if (!['OUTGOING_MANAGER', 'AGENCY_HEAD'].includes(conductorRole)) {
        throw new Error('For Manager handover, onboarding conductor must be OUTGOING_MANAGER or Agency Head.');
      }
      if (conductorRole === 'OUTGOING_MANAGER' && ctx.user.user_id !== c.outgoing_user_id && !ctx.isSuper) {
        throw new Error('OUTGOING_MANAGER onboarding must be recorded by the outgoing Manager.');
      }
      if (conductorRole === 'AGENCY_HEAD' && ctx.viewRole !== 'AGENCY_HEAD' && !ctx.isSuper) {
        throw new Error('Agency Head-conducted onboarding must be recorded in Agency Head role.');
      }
    } else {
      if (!['OUTGOING_SUP', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(conductorRole)) {
        throw new Error('For Supervisor handover, onboarding conductor must be OUTGOING_SUP or Manager/Agency Head.');
      }
      if (conductorRole === 'OUTGOING_SUP' && ctx.user.user_id !== c.outgoing_user_id && !ctx.isSuper) {
        throw new Error('OUTGOING_SUP onboarding must be recorded by the outgoing Supervisor.');
      }
      if (conductorRole === 'OPS_MANAGER' && ctx.viewRole !== 'OPS_MANAGER' && !ctx.isSuper) {
        throw new Error('Manager-conducted onboarding must be recorded in Manager role.');
      }
    }

    const { normalized, allConfirmed, missing } = buildChecklistNormalized(checklist);
    if (!allConfirmed) {
      throw new Error(`All 6 onboarding checklist items must be confirmed. Missing: ${missing.join(', ')}.`);
    }

    const nowIso = new Date().toISOString();
    const recordRow = {
      onboarding_id: newUuid(),
      handover_id: handoverId,
      conducted_by_role: conductorRole,
      conducted_by_user_id: conducted_by_user_id || ctx.user.user_id,
      conducted_by_name: ctx.displayName,
      incoming_user_id: c.incoming_user_id,
      incoming_name: c.incoming_name,
      checklist_json: normalized,
      all_items_confirmed: true,
      session_notes: String(session_notes || '').trim(),
      conducted_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const targetCase = db.handoverCases.find((x) => x.handover_id === handoverId);
      db.handoverOnboardingRecords.unshift(recordRow);
      targetCase.status = HANDOVER_STATUSES.AWAITING_INCOMING_ACK;
      targetCase.onboarding_completed_at = nowIso;
      targetCase.updated_at = nowIso;
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'ONBOARDING_COMPLETED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Onboarding completed for ${c.incoming_name} by ${ctx.displayName} (${conductorRole}); all 6 checklist items confirmed.`,
        metadata_json: { conducted_by_role: conductorRole, all_items_confirmed: true },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error: insErr } = await supabase.from('handover_onboarding_records').insert(recordRow);
    if (insErr) throw insErr;
    const { error: updErr } = await supabase
      .from('handover_cases')
      .update({
        status: HANDOVER_STATUSES.AWAITING_INCOMING_ACK,
        onboarding_completed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('handover_id', handoverId);
    if (updErr) throw updErr;

    await appendLiveHandoverAudit(
      handoverId,
      'ONBOARDING_COMPLETED',
      ctx,
      `Onboarding completed for ${c.incoming_name} by ${ctx.displayName} (${conductorRole}).`,
      { conducted_by_role: conductorRole, all_items_confirmed: true }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Record incoming officer's point-level acknowledgement (ACCEPTED or QUALIFIED_WITH_DISCREPANCY).
   */
  async recordIncomingPointAcknowledgement(handoverId, pointId, { ack_status, qualification_note = '' } = {}) {
    const caller = await api.getCurrentUser();
    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    const ctx = getActorContext(caller, { participantCase: agg.caseRecord });
    await assertNotExecViewer(ctx, handoverId);
    const c = agg.caseRecord;
    if (c.status !== HANDOVER_STATUSES.AWAITING_INCOMING_ACK) {
      throw new Error(`Incoming acknowledgement is only allowed in AWAITING_INCOMING_ACK (current: ${c.status}).`);
    }
    if (ctx.user.user_id !== c.incoming_user_id && !ctx.isSuper) {
      throw new Error('ACCESS DENIED: Only the designated incoming officer/staff can acknowledge handover points.');
    }

    const targetPoint = agg.points.find((p) => p.point_id === pointId);
    if (!targetPoint) throw new Error('Handover point not found.');

    const cleanStatus = String(ack_status || '').trim().toUpperCase();
    if (!['ACCEPTED', 'QUALIFIED_WITH_DISCREPANCY'].includes(cleanStatus)) {
      throw new Error('ack_status must be ACCEPTED or QUALIFIED_WITH_DISCREPANCY.');
    }
    const cleanNote = String(qualification_note || '').trim();
    if (cleanStatus === 'QUALIFIED_WITH_DISCREPANCY' && cleanNote.length < 4) {
      throw new Error('Qualification / discrepancy note (>= 4 characters) is mandatory when flagging QUALIFIED_WITH_DISCREPANCY.');
    }

    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      let ackRow = db.handoverAcknowledgements.find((a) => a.handover_id === handoverId && a.point_id === pointId);
      if (ackRow) {
        ackRow.ack_by_user_id = ctx.user.user_id;
        ackRow.ack_by_name = ctx.displayName;
        ackRow.ack_status = cleanStatus;
        ackRow.qualification_note = cleanNote;
        ackRow.acknowledged_at = nowIso;
      } else {
        ackRow = {
          ack_id: newUuid(),
          handover_id: handoverId,
          point_id: pointId,
          ack_by_user_id: ctx.user.user_id,
          ack_by_name: ctx.displayName,
          ack_status: cleanStatus,
          qualification_note: cleanNote,
          acknowledged_at: nowIso,
        };
        db.handoverAcknowledgements.push(ackRow);
      }
      if (cleanStatus === 'QUALIFIED_WITH_DISCREPANCY') {
        const pt = db.handoverPoints.find((p) => p.point_id === pointId && p.handover_id === handoverId);
        if (pt) {
          pt.discrepancy_flag = true;
          pt.discrepancy_note = cleanNote;
          pt.updated_at = nowIso;
        }
      }
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'INCOMING_POINT_ACKNOWLEDGED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Incoming acknowledged "${targetPoint.title}" as ${cleanStatus}.`,
        metadata_json: { point_id: pointId, ack_status: cleanStatus },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error: ackErr } = await supabase
      .from('handover_acknowledgements')
      .upsert(
        {
          handover_id: handoverId,
          point_id: pointId,
          ack_by_user_id: ctx.user.user_id,
          ack_by_name: ctx.displayName,
          ack_status: cleanStatus,
          qualification_note: cleanNote,
          acknowledged_at: nowIso,
        },
        { onConflict: 'handover_id,point_id' }
      );
    if (ackErr) throw ackErr;

    if (cleanStatus === 'QUALIFIED_WITH_DISCREPANCY') {
      await supabase
        .from('handover_points')
        .update({ discrepancy_flag: true, discrepancy_note: cleanNote, updated_at: nowIso })
        .eq('point_id', pointId)
        .eq('handover_id', handoverId);
    }
    await appendLiveHandoverAudit(
      handoverId,
      'INCOMING_POINT_ACKNOWLEDGED',
      ctx,
      `Incoming acknowledged "${targetPoint.title}" as ${cleanStatus}.`,
      { point_id: pointId, ack_status: cleanStatus }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Submit incoming acknowledgement after all HANDOVER and OUTSTANDING points are addressed (AWAITING_INCOMING_ACK -> AWAITING_APPROVAL).
   */
  async submitIncomingAcknowledgement(handoverId, { overall_remarks = '' } = {}) {
    const caller = await api.getCurrentUser();
    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    const ctx = getActorContext(caller, { participantCase: agg.caseRecord });
    await assertNotExecViewer(ctx, handoverId);
    const c = agg.caseRecord;
    if (c.status !== HANDOVER_STATUSES.AWAITING_INCOMING_ACK) {
      throw new Error(`Cannot submit incoming acknowledgement from status ${c.status}.`);
    }
    if (ctx.user.user_id !== c.incoming_user_id && !ctx.isSuper) {
      throw new Error('ACCESS DENIED: Only the designated incoming officer/staff can submit incoming acknowledgement.');
    }

    const ackMap = new Map(agg.acknowledgements.map((a) => [a.point_id, a]));
    const unaddressed = agg.points.filter(
      (p) =>
        (p.transfer_group === TRANSFER_GROUPS.HANDOVER || p.transfer_group === TRANSFER_GROUPS.OUTSTANDING) &&
        !['ACCEPTED', 'QUALIFIED_WITH_DISCREPANCY'].includes(ackMap.get(p.point_id)?.ack_status)
    );
    if (unaddressed.length > 0) {
      throw new Error(`Address all ${unaddressed.length} pending HANDOVER / OUTSTANDING point(s) before submitting acknowledgement.`);
    }

    const nowIso = new Date().toISOString();
    const remarksClean = String(overall_remarks || '').trim();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.handoverCases.find((x) => x.handover_id === handoverId);
      target.status = HANDOVER_STATUSES.AWAITING_APPROVAL;
      target.incoming_ack_submitted_at = nowIso;
      target.incoming_remarks = remarksClean;
      target.updated_at = nowIso;
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'INCOMING_ACKNOWLEDGEMENT_SUBMITTED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Incoming officer ${c.incoming_name} submitted acknowledgement; case awaiting final NHA approval.`,
        metadata_json: { overall_remarks: remarksClean },
        created_at: nowIso,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error } = await supabase
      .from('handover_cases')
      .update({
        status: HANDOVER_STATUSES.AWAITING_APPROVAL,
        incoming_ack_submitted_at: nowIso,
        incoming_remarks: remarksClean,
        updated_at: nowIso,
      })
      .eq('handover_id', handoverId);
    if (error) throw error;

    await appendLiveHandoverAudit(
      handoverId,
      'INCOMING_ACKNOWLEDGEMENT_SUBMITTED',
      ctx,
      `Incoming officer ${c.incoming_name} submitted acknowledgement; awaiting final NHA approval.`,
      { overall_remarks: remarksClean }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Final NHA approval & controlled handover closure: applies approved authority transfers, transfers scoped open items, locks case, and seals v1 HTML certificate.
   */
  async finalApproveAndCloseHandover(
    handoverId,
    { effective_at = null, final_directions = '', authority_decisions = [], acknowledgeDiscrepancies = false, acknowledge_discrepancies = false } = {}
  ) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    await assertIsNhaForCase(ctx, agg.caseRecord);
    await assertNotLocked(agg.caseRecord, ctx, 'FINAL_APPROVE_HANDOVER');

    if (agg.caseRecord.status !== HANDOVER_STATUSES.AWAITING_APPROVAL) {
      throw new Error(`Final approval is only allowed from AWAITING_APPROVAL (current: ${agg.caseRecord.status}). Cannot bypass onboarding or incoming acknowledgement.`);
    }

    const hasQualifiedDiscrepancies = agg.acknowledgements.some(
      (a) => a.ack_status === 'QUALIFIED_WITH_DISCREPANCY'
    );
    if (hasQualifiedDiscrepancies && !acknowledgeDiscrepancies && !acknowledge_discrepancies) {
      throw new Error(
        'Discrepancies or qualified incoming notes exist on this case. Explicit NHA acknowledgement (acknowledgeDiscrepancies: true) is required before final closure.'
      );
    }

    const activeStaff = await fetchActiveStaffList();
    const nowIso = new Date().toISOString();
    const effectiveTs = effective_at || agg.caseRecord.effective_at || nowIso;
    const cleanDirections = String(final_directions || '').trim();

    const finalizedAuthRows = applyAuthorityDecisionsList(
      agg.authorityTransfers,
      authority_decisions,
      ctx,
      activeStaff,
      true
    );

    const approvalRow = {
      approval_id: newUuid(),
      handover_id: handoverId,
      stage: 'NHA_FINAL_APPROVAL',
      decision: 'FINAL_APPROVED',
      approver_user_id: ctx.user.user_id,
      approver_name: ctx.displayName,
      approver_role: ctx.viewRole,
      directions: cleanDirections,
      authority_decisions_json: Array.isArray(authority_decisions) ? authority_decisions : [],
      decided_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const targetCase = db.handoverCases.find((x) => x.handover_id === handoverId);
      const {
        nextConfig,
        configChanged,
        updatedAuthorityRows,
        transferredTaskIds,
        godownInchargeTransferred,
      } = applyApprovedChangesToConfigAndTasks({
        caseRecord: targetCase,
        authorityRows: finalizedAuthRows,
        points: agg.points,
        config: db.config,
        delegatedTasks: db.delegatedTasks,
        cashAdvanceDrawals: db.cashAdvanceDrawals,
        staffList: activeStaff,
        actorName: ctx.displayName,
        actorUserId: ctx.user.user_id,
        nowIso,
      });

      if (configChanged) {
        db.config = nextConfig;
      }
      updatedAuthorityRows.forEach((ua) => {
        const row = db.handoverAuthorityTransfers.find((x) => x.authority_transfer_id === ua.authority_transfer_id);
        if (row) Object.assign(row, ua, { updated_at: nowIso });
      });

      targetCase.status = HANDOVER_STATUSES.COMPLETED;
      targetCase.effective_at = effectiveTs;
      targetCase.approved_by = ctx.user.user_id;
      targetCase.approved_by_name = ctx.displayName;
      targetCase.approved_at = nowIso;
      targetCase.completed_at = nowIso;
      targetCase.locked_at = nowIso;
      targetCase.nha_remarks = cleanDirections || targetCase.nha_remarks;
      targetCase.updated_at = nowIso;

      db.handoverApprovals.unshift(approvalRow);
      const auditEvent = {
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'HANDOVER_COMPLETED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Final NHA approval & closure of ${targetCase.case_code} by ${ctx.displayName}. Transferred tasks: ${transferredTaskIds.length}; Godown Incharge transferred: ${godownInchargeTransferred}.`,
        metadata_json: {
          transferredTaskIds,
          godownInchargeTransferred,
          effective_at: effectiveTs,
        },
        created_at: nowIso,
      };
      db.handoverAuditEvents.unshift(auditEvent);

      const bundle = await loadOperationalBundle(caller);
      const tempDetail = decorateDetailAndSummary({
        ...getDemoCaseAggregate(db, handoverId),
        bundle,
      });
      const docMeta = {
        doc_type: 'CERTIFICATE_ORIGINAL',
        version_no: 1,
        generated_at: nowIso,
        generated_by: ctx.user.user_id,
        generated_by_name: ctx.displayName,
        case_code: targetCase.case_code,
      };
      const htmlContent = buildHandoverCertificateHtml(tempDetail, nextConfig, docMeta);
      const docSha = syncSha256Hex(htmlContent);
      db.handoverDocuments.push({
        document_id: newUuid(),
        handover_id: handoverId,
        doc_type: 'CERTIFICATE_ORIGINAL',
        version_no: 1,
        doc_title: `Handing / Taking Over Certificate — ${targetCase.case_code} (v1)`,
        html_content: htmlContent,
        document_sha256: docSha,
        amendment_reason: '',
        metadata_json: docMeta,
        generated_by: ctx.user.user_id,
        generated_by_name: ctx.displayName,
        generated_at: nowIso,
      });

      appendDemoAudit(db, ctx.user, 'HANDOVER_COMPLETED', {
        handover_id: handoverId,
        case_code: targetCase.case_code,
        level: targetCase.handover_level,
        doc_sha256: docSha,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    // Live Supabase Mode
    const bundle = await loadOperationalBundle(caller);
    const {
      nextConfig,
      configChanged,
      updatedAuthorityRows,
      transferredTaskIds,
      godownInchargeTransferred,
    } = applyApprovedChangesToConfigAndTasks({
      caseRecord: agg.caseRecord,
      authorityRows: finalizedAuthRows,
      points: agg.points,
      config: bundle.config,
      delegatedTasks: bundle.delegatedTasks,
      cashAdvanceDrawals: bundle.cashAdvanceDrawals,
      staffList: activeStaff,
      actorName: ctx.displayName,
      actorUserId: ctx.user.user_id,
      nowIso,
    });

    if (configChanged) {
      await supabase
        .from('agency_config')
        .update({
          config_json: nextConfig,
          updated_by: ctx.user.user_id,
          updated_by_name: ctx.displayName,
          updated_at: nowIso,
        })
        .eq('config_key', 'main');
    }

    for (const tid of transferredTaskIds) {
      const updatedTask = bundle.delegatedTasks.find((t) => t.task_id === tid);
      if (updatedTask) {
        await supabase
          .from('delegated_tasks')
          .update({
            assigned_to_user_id: updatedTask.assigned_to_user_id,
            assigned_to_name: updatedTask.assigned_to_name,
            assigned_to_role: updatedTask.assigned_to_role,
            created_by: updatedTask.created_by,
            created_by_name: updatedTask.created_by_name,
          })
          .eq('task_id', tid);
      }
    }

    for (const adv of bundle.cashAdvanceDrawals || []) {
      if (adv.status === 'ACTIVE') {
        await supabase
          .from('cash_advance_drawals')
          .update({ holder_user_id: adv.holder_user_id, holder_name: adv.holder_name })
          .eq('drawal_id', adv.drawal_id);
      }
    }

    for (const ua of updatedAuthorityRows) {
      await supabase
        .from('handover_authority_transfers')
        .update({
          approved_action: ua.approved_action,
          approved_receiver_user_id: ua.approved_receiver_user_id,
          approved_receiver_name: ua.approved_receiver_name,
          approval_status: ua.approval_status,
          nha_note: ua.nha_note,
          applied_at: ua.applied_at,
          updated_at: nowIso,
        })
        .eq('authority_transfer_id', ua.authority_transfer_id);
    }

    const { error: caseErr } = await supabase
      .from('handover_cases')
      .update({
        status: HANDOVER_STATUSES.COMPLETED,
        effective_at: effectiveTs,
        approved_by: ctx.user.user_id,
        approved_by_name: ctx.displayName,
        approved_at: nowIso,
        completed_at: nowIso,
        locked_at: nowIso,
        nha_remarks: cleanDirections || agg.caseRecord.nha_remarks,
        updated_at: nowIso,
      })
      .eq('handover_id', handoverId);
    if (caseErr) throw caseErr;

    const { error: appErr } = await supabase.from('handover_approvals').insert(approvalRow);
    if (appErr) throw appErr;

    await appendLiveHandoverAudit(
      handoverId,
      'HANDOVER_COMPLETED',
      ctx,
      `Final NHA approval & closure of ${agg.caseRecord.case_code} by ${ctx.displayName}.`,
      { transferredTaskIds, godownInchargeTransferred, effective_at: effectiveTs }
    );

    const refreshedAgg = await fetchLiveCaseAggregate(handoverId);
    const detailForPrint = decorateDetailAndSummary({ ...refreshedAgg, bundle });
    const docMeta = {
      doc_type: 'CERTIFICATE_ORIGINAL',
      version_no: 1,
      generated_at: nowIso,
      generated_by: ctx.user.user_id,
      generated_by_name: ctx.displayName,
      case_code: agg.caseRecord.case_code,
    };
    const htmlContent = buildHandoverCertificateHtml(detailForPrint, nextConfig, docMeta);
    const docSha = syncSha256Hex(htmlContent);
    const { error: docErr } = await supabase.from('handover_documents').insert({
      document_id: newUuid(),
      handover_id: handoverId,
      doc_type: 'CERTIFICATE_ORIGINAL',
      version_no: 1,
      doc_title: `Handing / Taking Over Certificate — ${agg.caseRecord.case_code} (v1)`,
      html_content: htmlContent,
      document_sha256: docSha,
      amendment_reason: '',
      metadata_json: docMeta,
      generated_by: ctx.user.user_id,
      generated_by_name: ctx.displayName,
      generated_at: nowIso,
    });
    if (docErr) throw docErr;
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Append an immutable versioned amendment document (version_no = N+1) on a COMPLETED handover while preserving v1 untouched.
   */
  async recordHandoverAmendment(handoverId, { amendment_reason, details = '' } = {}) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    await assertNotExecViewer(ctx, handoverId);

    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    const c = agg.caseRecord;
    if (c.status !== HANDOVER_STATUSES.COMPLETED) {
      throw new Error('Amendments can only be recorded on a COMPLETED handover case.');
    }
    if (ctx.user.user_id === c.outgoing_user_id && !ctx.isSuper) {
      throw new Error('SELF_APPROVAL_FORBIDDEN: Outgoing officer cannot authorize amendments to their own handover.');
    }
    if (!ctx.isSuper && ctx.viewRole !== c.next_higher_authority_role) {
      throw new Error(`ACCESS DENIED: Only Next Higher Authority (${c.next_higher_authority_role}) or Platform Admin (SUPERADMIN) can record amendments.`);
    }

    const cleanReason = String(amendment_reason || '').trim();
    if (cleanReason.length < 4) {
      throw new Error('Amendment reason (>= 4 characters) is required.');
    }
    const cleanDetails = String(details || '').trim();
    const nowIso = new Date().toISOString();
    const maxVer = agg.documents.reduce((mx, d) => Math.max(mx, Number(d.version_no || 0)), 1);
    const nextVersion = maxVer + 1;

    const approvalRow = {
      approval_id: newUuid(),
      handover_id: handoverId,
      stage: 'AMENDMENT_AUTHORIZATION',
      decision: 'AMENDED',
      approver_user_id: ctx.user.user_id,
      approver_name: ctx.displayName,
      approver_role: ctx.viewRole,
      directions: `${cleanReason}${cleanDetails ? ` — ${cleanDetails}` : ''}`,
      authority_decisions_json: [],
      decided_at: nowIso,
    };

    const bundle = await loadOperationalBundle(caller);
    const detailForPrint = decorateDetailAndSummary({
      ...agg,
      approvals: [approvalRow, ...agg.approvals],
      bundle,
    });
    const docMeta = {
      doc_type: 'AMENDMENT',
      version_no: nextVersion,
      amendment_reason: cleanReason,
      details: cleanDetails,
      generated_at: nowIso,
      generated_by: ctx.user.user_id,
      generated_by_name: ctx.displayName,
      case_code: c.case_code,
    };
    const htmlContent = buildHandoverCertificateHtml(detailForPrint, bundle.config, docMeta);
    const docSha = syncSha256Hex(htmlContent);
    const docRow = {
      document_id: newUuid(),
      handover_id: handoverId,
      doc_type: 'AMENDMENT',
      version_no: nextVersion,
      doc_title: `Handover Amendment — ${c.case_code} (v${nextVersion})`,
      html_content: htmlContent,
      document_sha256: docSha,
      amendment_reason: cleanReason,
      metadata_json: docMeta,
      generated_by: ctx.user.user_id,
      generated_by_name: ctx.displayName,
      generated_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.handoverApprovals.unshift(approvalRow);
      db.handoverDocuments.push(docRow);
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'HANDOVER_AMENDED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Recorded amendment v${nextVersion} on ${c.case_code}: ${cleanReason}`,
        metadata_json: { version_no: nextVersion, amendment_reason: cleanReason, doc_sha256: docSha },
        created_at: nowIso,
      });
      appendDemoAudit(db, ctx.user, 'HANDOVER_AMENDED', {
        handover_id: handoverId,
        case_code: c.case_code,
        version_no: nextVersion,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error: appErr } = await supabase.from('handover_approvals').insert(approvalRow);
    if (appErr) throw appErr;
    const { error: docErr } = await supabase.from('handover_documents').insert(docRow);
    if (docErr) throw docErr;
    await appendLiveHandoverAudit(
      handoverId,
      'HANDOVER_AMENDED',
      ctx,
      `Recorded amendment v${nextVersion} on ${c.case_code}: ${cleanReason}`,
      { version_no: nextVersion, amendment_reason: cleanReason, doc_sha256: docSha }
    );
    return this.getHandoverCaseDetail(handoverId);
  },

  /**
   * Cancel an unlocked handover case prior to APPROVED / COMPLETED.
   */
  async cancelHandover(handoverId, reason) {
    const caller = await api.getCurrentUser();
    const ctx = getActorContext(caller);
    const agg = IS_DEMO_MODE ? getDemoCaseAggregate(loadDb(), handoverId) : await fetchLiveCaseAggregate(handoverId);
    await assertCanCancel(ctx, agg.caseRecord);

    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 4) {
      throw new Error('Cancellation reason (>= 4 characters) is required.');
    }

    const nowIso = new Date().toISOString();
    const patch = {
      status: HANDOVER_STATUSES.CANCELLED,
      cancellation_reason: cleanReason,
      cancelled_by: ctx.user.user_id,
      cancelled_at: nowIso,
      updated_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.handoverCases.find((x) => x.handover_id === handoverId);
      Object.assign(target, patch);
      db.handoverAuditEvents.unshift({
        event_id: newUuid(),
        handover_id: handoverId,
        event_type: 'HANDOVER_CANCELLED',
        actor_user_id: ctx.user.user_id,
        actor_name: ctx.displayName,
        actor_role: ctx.viewRole,
        summary: `Cancelled ${target.case_code}: ${cleanReason}`,
        metadata_json: { reason: cleanReason },
        created_at: nowIso,
      });
      appendDemoAudit(db, ctx.user, 'HANDOVER_CANCELLED', {
        handover_id: handoverId,
        case_code: target.case_code,
        reason: cleanReason,
      });
      saveDb(db);
      return this.getHandoverCaseDetail(handoverId);
    }

    const { error } = await supabase.from('handover_cases').update(patch).eq('handover_id', handoverId);
    if (error) throw error;
    await appendLiveHandoverAudit(
      handoverId,
      'HANDOVER_CANCELLED',
      ctx,
      `Cancelled ${agg.caseRecord.case_code}: ${cleanReason}`,
      { reason: cleanReason }
    );
    return this.getHandoverCaseDetail(handoverId);
  },
};
