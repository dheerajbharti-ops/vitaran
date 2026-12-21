// ============================================================================
// VITARAN MASTER DOMAIN DATA, Agency Head DEFAULTS & COMPLIANCE STANDARDS
// Covers: Delivery Areas, 10-Pt Pre-Trip Check, 5 Rejections,
// Staggered Godown Checklists, HSSC QP Mapping, Default /forms Templates,
// and IOCL & HSSC Assessment Reference Directory.
// ============================================================================

export const DEFAULT_ONBOARDING_DELEGATION = {
  enabled: true,
  roles: ['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'BILLING_CLERK'],
  delegatedBy: null,
  delegatedByName: null,
  updatedAt: null,
};

export const ROLE_META = {
  SUPERADMIN: { label: 'System Administration', rank: 0, order: 0, home: '/superadmin', short: 'System Admin' },
  EXECUTIVE_DIRECTOR: { label: 'Executive Director', rank: 0, order: 1, home: '/executive', short: 'Executive Director', isExecutiveViewer: true },
  BOARD_CHAIR: { label: 'Board Chair', rank: 0, order: 2, home: '/executive', short: 'Board Chair', isExecutiveViewer: true },
  AGENCY_HEAD: { label: 'Agency Head', rank: 1, order: 3, home: '/head', short: 'Agency Head' },
  OPS_MANAGER: { label: 'Manager', rank: 2, order: 4, home: '/manager', short: 'Manager' },
  SHIFT_SUPERVISOR: { label: 'Supervisor', rank: 3, order: 5, home: '/godown', short: 'Supervisor' },
  GODOWN_KEEPER: { label: 'Godown Keeper', rank: 3, order: 6, home: '/godown', short: 'Godown Keeper' },
  DRIVER: { label: 'Driver', rank: 3, order: 7, home: '/driver', short: 'Driver' },
  CO_DRIVER: { label: 'Co-Driver / Deliveryman', rank: 3, order: 8, home: '/driver', short: 'Co-Driver' },
  BILLING_CLERK: { label: 'Billing Clerk', rank: 3, order: 9, home: '/billing', short: 'Billing Clerk' },
  ACCOUNTS: { label: 'Accounts', rank: 3, order: 10, home: '/accounts', short: 'Accounts' },
  MECHANIC: { label: 'Certified LPG Mechanic', rank: 3, order: 11, home: '/forms', short: 'Mechanic' },
};

export function getUserActiveRoles(user) {
  if (!user) return [];
  const raw = Array.isArray(user.active_roles) && user.active_roles.length ? user.active_roles : [user.role];
  return Array.from(new Set(raw.filter(Boolean)));
}

export function getUserAssignedRoles(user) {
  if (!user) return [];
  const raw = Array.isArray(user.assigned_roles) && user.assigned_roles.length ? user.assigned_roles : getUserActiveRoles(user);
  return Array.from(new Set(raw.filter(Boolean)));
}

export function getUserPayRole(user) {
  if (!user) return '';
  const pay = String(user.pay_role || '').trim();
  if (pay) return pay;
  return getUserActiveRoles(user)[0] || user.role || '';
}

export function userHasRole(user, allowedRoles = []) {
  if (!user || !Array.isArray(allowedRoles) || !allowedRoles.length) return false;
  const active = getUserActiveRoles(user);
  return active.some((r) => allowedRoles.includes(r));
}

export const ROLE_BAND_META = {
  SUPERADMIN: { theme: 'red', badge: 'PLATFORM ADMIN', subtitle: 'Platform Governance View' },
  AGENCY_HEAD: { theme: 'pastel-red', badge: 'Agency Head', subtitle: 'Agency Command View' },
  OPS_MANAGER: { theme: 'green', badge: 'MANAGER', subtitle: 'Daily Operations & Auth View' },
  SHIFT_SUPERVISOR: { theme: 'green', badge: 'SUPERVISOR', subtitle: 'Field Supervision & Print Desk' },
  ACCOUNTS: { theme: 'blue', badge: 'ACCOUNTS', subtitle: 'Finance Verification & Formats' },
  BILLING_CLERK: { theme: 'blue', badge: 'BILLING CLERK', subtitle: 'Invoices, Tally & DSS Stage 1' },
  GODOWN_KEEPER: { theme: 'purple', badge: 'GODOWN KEEPER', subtitle: 'Stock, Gate In/Out & Safety' },
  DRIVER: { theme: 'purple', badge: 'DRIVER', subtitle: 'Delivery Trip & Logbook' },
  CO_DRIVER: { theme: 'purple', badge: 'CO-DRIVER', subtitle: 'Delivery Assistance' },
  MECHANIC: { theme: 'purple', badge: 'MECHANIC', subtitle: '1906 & Inspection Compliance' },
  EXECUTIVE_DIRECTOR: { theme: 'maroon', badge: 'Executive Director', subtitle: 'Read-Only Executive View' },
  BOARD_CHAIR: { theme: 'maroon', badge: 'BOARD_CHAIR', subtitle: 'Read-Only Executive View' },
};

export function getRoleBandMeta(role) {
  const key = String(role || '').trim();
  return ROLE_BAND_META[key] || {
    theme: 'purple',
    badge: String(ROLE_META[key]?.short || key || 'STAFF').toUpperCase(),
    subtitle: ROLE_META[key]?.label || 'Operations View',
  };
}

const VIEW_ROLE_STORAGE_KEY = 'vitaran_active_view_role';

export function getActiveViewRole(user) {
  if (!user) return '';
  const active = getUserActiveRoles(user);
  const fallback = active.includes(user.role) ? user.role : active[0] || user.role || '';
  try {
    if (typeof sessionStorage !== 'undefined') {
      const saved = String(sessionStorage.getItem(VIEW_ROLE_STORAGE_KEY) || '').trim();
      if (saved && active.includes(saved)) return saved;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function setActiveViewRole(user, nextRole) {
  if (!user) return '';
  const active = getUserActiveRoles(user);
  const clean = String(nextRole || '').trim();
  if (!clean || !active.includes(clean)) return getActiveViewRole(user);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(VIEW_ROLE_STORAGE_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
  return clean;
}

export function clearActiveViewRole() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(VIEW_ROLE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getDisplayNameForViewRole(user, viewRole) {
  const role = String(viewRole || getActiveViewRole(user)).trim();
  if (role === 'SUPERADMIN') return 'Platform Admin';
  return String(user?.full_name || 'Staff');
}

const ROLE_SCOPED_PATHS = {
  SUPERADMIN: ['/home', '/superadmin', '/handover', '/flow-3d', '/help'],
  EXECUTIVE_DIRECTOR: ['/executive', '/flow-3d'],
  BOARD_CHAIR: ['/executive', '/flow-3d'],
  AGENCY_HEAD: ['/home', '/head', '/handover', '/flow-3d', '/help'],
  OPS_MANAGER: ['/home', '/manager', '/accounts', '/billing', '/handover', '/forms', '/logbook', '/training', '/flow-3d', '/help'],
  SHIFT_SUPERVISOR: ['/home', '/godown', '/handover', '/logbook', '/forms', '/training', '/flow-3d', '/help'],
  BILLING_CLERK: ['/home', '/billing', '/forms', '/training', '/flow-3d', '/help'],
  ACCOUNTS: ['/home', '/accounts', '/forms', '/training', '/flow-3d', '/help'],
  GODOWN_KEEPER: ['/home', '/godown', '/forms', '/training', '/flow-3d', '/help'],
  DRIVER: ['/home', '/driver', '/logbook', '/forms', '/training', '/flow-3d', '/help'],
  CO_DRIVER: ['/home', '/driver', '/logbook', '/forms', '/training', '/flow-3d', '/help'],
  MECHANIC: ['/home', '/forms', '/training', '/flow-3d', '/help'],
};

export function getRoleScopedPaths(viewRole) {
  return ROLE_SCOPED_PATHS[String(viewRole || '').trim()] || ['/home', '/forms', '/help'];
}

export const DEFAULT_RESET_PASSWORD = 'abcd123@EFG';

const ROLE_ALERT_ALLOWLIST = {
  EXECUTIVE_DIRECTOR: new Set([]),
  BOARD_CHAIR: new Set([]),
  AGENCY_HEAD: new Set([
    'EXPENSE_PENDING_HEAD',
    'PRINT_FILING_BACKLOG_3D',
    'CASH_ADVANCE_MISMATCH',
    'CREDIT_OVERDUE_5D',
    'LGS_CREDIT_DAILY_REMINDER',
    'PAD_BALANCE_LOW',
    'ESSENTIAL_DATA_DAY7_HEAD',
    'ESSENTIAL_DATA_HEAD_RETURN_3D',
    'IOCL_AUDIT_REMINDER',
    'STATUTORY_EXPIRY',
    'ACCOUNT_LOCKED_3_FAILURES',
    'PASSWORD_RESET_PENDING',
    'PRINT_FORMAT_PENDING_APPROVAL',
    'EOD_WEEKLY_HDD_OVERDUE',
    'EOD_ARCHIVE_FLAGGED',
    'EOD_ARCHIVE_MANAGER_REVIEW',
    'ATTENDANCE_PENDING_MANAGER',
    'FIRST_RUN_APPROVAL_PENDING',
    'GODOWN_LOW_STOCK',
    'GODOWN_SAFETY',
    'DELIVERED_MISMATCH',
    'ODO_GAP_FLAG',
    'MILEAGE_ANOMALY',
    'STOCK_MATCH',
    'STOCK_MISMATCH',
    'SDMS_TRAINING_TRACKING_INFO',
    'DEPT_VACANCY_CRITICAL',
    'HEAD_REPORT_REMINDER_BUZZ',
  ]),
  SHIFT_SUPERVISOR: new Set([
    'SUPERVISOR_PRINT_QUEUE',
    'SUPERVISOR_PRINT_OVERDUE_2D',
    'PRINT_FILING_BACKLOG_3D',
    'PRINT_FORMAT_PENDING_APPROVAL',
    'EOD_WEEKLY_HDD_OVERDUE',
    'EOD_ARCHIVE_FLAGGED',
    'FIRST_RUN_VET_PENDING',
    'DELIVERY_POCKETS_SETUP',
    'PASSWORD_RESET_PENDING',
    'LGS_CREDIT_DAILY_REMINDER',
    'ESSENTIAL_DATA_DAILY_FOLLOWUP',
    'ESSENTIAL_DATA_DAY5_MANAGER',
    'ESSENTIAL_DATA_REMINDER_ALL',
    'ESSENTIAL_DATA_DAY7_HEAD',
    'ESSENTIAL_DATA_FINAL_2D',
    'GODOWN_LOW_STOCK',
    'GODOWN_SAFETY',
    'GODOWN_UNVERIFIED_RETURN',
    'STATUTORY_EXPIRY',
    'SDMS_TRAINING_SUPERVISOR_TASK',
    'DEPT_VACANCY_CRITICAL',
    'HEAD_REPORT_REMINDER_BUZZ',
  ]),
  ACCOUNTS: new Set([
    'EXPENSE_PENDING_ACCOUNTS',
    'CASH_ADVANCE_MISMATCH',
    'CASH_ADVANCE_REQ_PENDING',
    'CREDIT_OVERDUE_5D',
    'LGS_CREDIT_DAILY_REMINDER',
    'PAD_INIT_REQUIRED',
    'PAD_BALANCE_LOW',
    'PAD_STOCK_DEBIT_NOTICE',
    'ESSENTIAL_DATA_ACTION_DUE',
    'ESSENTIAL_DATA_REMINDER_ALL',
    'ESSENTIAL_DATA_FINAL_2D',
    'PRINT_FORMAT_PENDING_APPROVAL',
  ]),
  BILLING_CLERK: new Set([
    'CREDIT_OVERDUE_5D',
    'PLANT_STOCK_IN_NOTICE',
    'ESSENTIAL_DATA_ACTION_DUE',
    'ESSENTIAL_DATA_REMINDER_ALL',
    'ESSENTIAL_DATA_FINAL_2D',
    'SDMS_TRAINING_CLERK_PENDING',
  ]),
  GODOWN_KEEPER: new Set([
    'GODOWN_LOW_STOCK',
    'GODOWN_SAFETY',
    'GODOWN_UNVERIFIED_RETURN',
    'DELIVERED_MISMATCH',
    'STOCK_MISMATCH',
    'ESSENTIAL_DATA_ACTION_DUE',
    'ESSENTIAL_DATA_REMINDER_ALL',
    'ESSENTIAL_DATA_FINAL_2D',
    'SDMS_TRAINING_CLERK_PENDING',
  ]),
  DRIVER: new Set([
    'STATUTORY_EXPIRY',
    'ODO_GAP_FLAG',
    'MILEAGE_ANOMALY',
    'ESSENTIAL_DATA_ACTION_DUE',
    'ESSENTIAL_DATA_REMINDER_ALL',
    'ESSENTIAL_DATA_FINAL_2D',
    'SDMS_TRAINING_CLERK_PENDING',
  ]),
  CO_DRIVER: new Set([
    'STATUTORY_EXPIRY',
    'ODO_GAP_FLAG',
    'MILEAGE_ANOMALY',
    'ESSENTIAL_DATA_ACTION_DUE',
    'ESSENTIAL_DATA_REMINDER_ALL',
    'ESSENTIAL_DATA_FINAL_2D',
    'SDMS_TRAINING_CLERK_PENDING',
  ]),
  MECHANIC: new Set(['STATUTORY_EXPIRY', 'GODOWN_SAFETY', 'SDMS_TRAINING_CLERK_PENDING']),
};

export function filterAlertsForViewRole(alerts = [], viewRole = '') {
  const role = String(viewRole || '').trim();
  const list = Array.isArray(alerts) ? alerts : [];
  if (['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(role)) return [];
  if (role === 'OPS_MANAGER') {
    return list.filter((a) => !['EXPENSE_PENDING_ACCOUNTS', 'EXPENSE_PENDING_HEAD'].includes(a?.alert_type));
  }
  const allow = ROLE_ALERT_ALLOWLIST[role];
  if (!allow) return [];
  return list.filter((a) => allow.has(a?.alert_type));
}

export function filterMismatchesForViewRole(mismatches = [], viewRole = '') {
  const role = String(viewRole || '').trim();
  const list = Array.isArray(mismatches) ? mismatches : [];
  if (['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'DRIVER', 'CO_DRIVER', 'MECHANIC'].includes(role)) return [];
  if (['AGENCY_HEAD', 'OPS_MANAGER'].includes(role)) return list;
  if (['ACCOUNTS', 'BILLING_CLERK'].includes(role)) return list.filter((m) => m?.domain === 'ACCOUNTS');
  if (['GODOWN_KEEPER', 'SHIFT_SUPERVISOR'].includes(role)) return list.filter((m) => m?.domain === 'GODOWN');
  return [];
}

const ROLE_FORM_TEMPLATES = {
  SHIFT_SUPERVISOR: ['monthly_checklist', 'trilingual_undertaking', 'manager_guidebook', 'iocl_visit_register', 'sqc_1906', 'godown_register_book', 'driver_logbook_page'],
  OPS_MANAGER: ['monthly_checklist', 'trilingual_undertaking', 'manager_guidebook', 'iocl_visit_register', 'sqc_1906', 'godown_register_book', 'driver_logbook_page'],
  AGENCY_HEAD: ['monthly_checklist', 'trilingual_undertaking', 'manager_guidebook', 'iocl_visit_register', 'sqc_1906', 'godown_register_book', 'driver_logbook_page'],
  DRIVER: ['monthly_checklist', 'trilingual_undertaking', 'driver_logbook_page'],
  CO_DRIVER: ['monthly_checklist', 'trilingual_undertaking', 'driver_logbook_page'],
  GODOWN_KEEPER: ['monthly_checklist', 'trilingual_undertaking', 'sqc_1906', 'godown_register_book'],
  BILLING_CLERK: ['trilingual_undertaking', 'sqc_1906'],
  ACCOUNTS: ['trilingual_undertaking'],
  MECHANIC: ['trilingual_undertaking', 'sqc_1906'],
};

export function getAllowedFormTemplatesForRole(viewRole = '') {
  const role = String(viewRole || '').trim();
  return ROLE_FORM_TEMPLATES[role] || ['trilingual_undertaking'];
}

// Strict policy: Supervisor (SHIFT_SUPERVISOR) prints all final documents; Manager (OPS_MANAGER) retains backup print/download & filing certification.
export function canPrintOrDownload(user) {
  return userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER']);
}

// Strict policy: Any operational staff clicking Print routes the finalized document to Supervisor Print Queue; Executive Viewers remain read-only.
export function canSendToSupervisorPrint(user) {
  return Boolean(user) && !userHasRole(user, ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);
}

// Strict policy: Only Supervisor directly invokes browser print dialog on normal print clicks (Manager can also direct-print from the Print Queue).
export function canDirectPrint(user) {
  return userHasRole(user, ['SHIFT_SUPERVISOR']);
}

// Strict policy: Print/Station Formats must be approved by Supervisor (SHIFT_SUPERVISOR) or Manager (OPS_MANAGER);
// unapproved format requests expire automatically after 2 days (48 hours).
export const FORMAT_APPROVAL_EXPIRY_DAYS = 2;
export const FORMAT_APPROVAL_EXPIRY_MS = FORMAT_APPROVAL_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

export function canApprovePrintFormats(user) {
  return userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER']);
}

export function formatUserRolesLabel(user, short = false) {
  const active = getUserActiveRoles(user);
  if (!active.length) return ROLE_META[user?.role]?.[short ? 'short' : 'label'] || user?.role || '';
  return active.map((r) => ROLE_META[r]?.[short ? 'short' : 'label'] || r).join(' + ');
}

export const EXPENSE_FUNDING_SOURCES = [
  { code: 'CASH_ADVANCE_5000', label: 'Against ₹5,000 Cash Advance' },
  { code: 'OTHER', label: 'Other' },
];

export function formatExpenseFundingLabel(exp) {
  if (!exp) return 'Other';
  const fType = exp.funding_source_type || (exp.paid_from_cash_advance ? 'CASH_ADVANCE_5000' : 'OTHER');
  if (fType === 'CASH_ADVANCE_5000' || exp.paid_from_cash_advance) {
    return 'Against ₹5,000 Cash Advance';
  }
  const extra = String(exp.other_funding_source || '').trim();
  return extra ? `Other (${extra})` : 'Other';
}

// Civilian agency employees require Hub Station Security Passes & salary attendance tracking.
// Agency Head (Agency Head), Manager, Supervisor, and Executive/Owner roles do NOT use agency security passes.
export const SECURITY_PASS_ROLES = [
  'GODOWN_KEEPER',
  'DRIVER',
  'CO_DRIVER',
  'BILLING_CLERK',
  'ACCOUNTS',
  'MECHANIC',
];

export function requiresSecurityPass(role) {
  return SECURITY_PASS_ROLES.includes(role);
}

export function computeEmployeeLeaveStatus(staff, availedCount = 0, todayStr = '') {
  const category = String(staff?.employment_category || 'CASUAL').toUpperCase() === 'NPF' ? 'NPF' : 'CASUAL';
  const employedSince = staff?.employed_since ? String(staff.employed_since).slice(0, 10) : '';
  const npfSince = category === 'NPF' ? (staff?.npf_since ? String(staff.npf_since).slice(0, 10) : employedSince) : '';
  const availed = Math.max(0, Number(availedCount || 0) || 0);
  const today = String(todayStr || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())).slice(0, 10);

  if (category !== 'NPF') {
    return {
      category: 'CASUAL',
      employedSince,
      npfSince: '',
      annualEntitlement: 0,
      probationComplete: false,
      probationEndsOn: '',
      availed,
      balance: 0,
      statusLabel: 'Casual (No NPF Leave)',
    };
  }

  let probationEndsOn = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(npfSince)) {
    const yr = Number(npfSince.slice(0, 4)) + 1;
    probationEndsOn = `${yr}${npfSince.slice(4)}`;
  }
  const probationComplete = Boolean(probationEndsOn) && today >= probationEndsOn;
  const annualEntitlement = probationComplete ? 20 : 0;
  return {
    category: 'NPF',
    employedSince,
    npfSince,
    annualEntitlement,
    probationComplete,
    probationEndsOn,
    availed,
    balance: probationComplete ? Math.max(0, annualEntitlement - availed) : 0,
    statusLabel: probationComplete ? 'NPF Eligible (20/yr)' : 'NPF Probation (<1 yr)',
  };
}

export const ARCHIVE_REASONS = [
  'Quit',
  'Relieved',
  'Transferred / Posted Out',
  'Terminated / Disciplinary',
  'Medical / Long Leave',
];

export const HSSC_ROLE_REQUIREMENTS = {
  DRIVER: {
    qpCode: 'HYC/Q3301 + HYC/Q3201',
    title: 'Tank Lorry / Delivery Driver & Delivery Ops',
    pathway: 'HSSC RPL + RTO CMVR Rule 9 Hazardous Goods',
    retestCycleMonths: 12,
    costEstimate: '₹0 (PMKVY RPL) / ₹1,500–₹3,500 (RTO Haz)',
  },
  CO_DRIVER: {
    qpCode: 'HYC/Q3201',
    title: 'LPG Delivery Personnel (NSQF L3/L4)',
    pathway: 'Agency On-Site Training + HSSC-NCVET RPL Assessment',
    retestCycleMonths: 12,
    costEstimate: '₹0 (PMKVY RPL) / ₹600–₹1,500 (Direct)',
  },
  MECHANIC: {
    qpCode: 'HYC/Q3401',
    title: 'LPG Mechanic (NSQF L3/L4)',
    pathway: 'Agency On-Site Training + HSSC-NCVET RPL Assessment',
    retestCycleMonths: 12,
    costEstimate: '₹0 (PMKVY RPL) / ₹600–₹1,500 (Direct)',
  },
  GODOWN_KEEPER: {
    qpCode: 'OISD-144/150',
    title: 'Godown Stacking, SQC Weight & Fire Safety',
    pathway: 'IOCL Area Office + Fire & Safety Mock Drill',
    retestCycleMonths: 12,
    costEstimate: '₹0 (Internal / Local Fire Authority)',
  },
  SHIFT_SUPERVISOR: {
    qpCode: 'OISD-144/150',
    title: 'Godown Safety Supervision & Audit Verification',
    pathway: 'IOCL Area Office + Fire & Safety Mock Drill',
    retestCycleMonths: 12,
    costEstimate: '₹0 (Internal / Local Fire Authority)',
  },
  BILLING_CLERK: {
    qpCode: 'IOCL-SDMS-MDG',
    title: 'SDMS Billing, Agency UPI/POS & 1906 Desk',
    pathway: 'IOCL Field Officer / Agency SOP Refresher',
    retestCycleMonths: 12,
    costEstimate: '₹0 (IOCL / Agency)',
  },
  ACCOUNTS: {
    qpCode: 'IOCL-FIN-MAKER-CHECKER',
    title: 'Settlement Verification & DSS Audit Compliance',
    pathway: 'Agency / IOCL Finance Guidelines',
    retestCycleMonths: 12,
    costEstimate: '₹0 (Agency)',
  },
  OPS_MANAGER: {
    qpCode: 'IOCL-MDG-OISD',
    title: 'Distributorship Manager MDG & Statutory Supervision',
    pathway: 'IOCL State/Area Office Workshop + Fire Section Audit',
    retestCycleMonths: 12,
    costEstimate: '₹0 (IOCL Area Office)',
  },
};

export const DEFAULT_HEAD_CAPABILITIES = {
  cap_agency_identity_branding: true,
  cap_rsp_rates: true,
  cap_delivery_areas: true,
  cap_antifraud_policy: true,
  cap_compliance_templates: true,
  cap_staff_lifecycle_admin: true,
  cap_compliance_training_config: true,
  cap_raw_audit_export: true,
  cap_phone_clash_resolution: true,
  delegate_staff_onboarding_to_mgr_sup: true,
};

export const HEAD_CAPABILITY_META = [
  { key: 'cap_agency_identity_branding', label: 'Agency Consumer Count, SAP & Contact', desc: 'Allow Agency Head to edit SAP code and consumer count (Agency Name & Icon remain Platform Admin-only).' },
  { key: 'cap_rsp_rates', label: 'Cylinder & Accessory RSP Pricing', desc: 'Allow Agency Head to change 14.2kg / 19kg / 5kg / PR / Hose official pricing.' },
  { key: 'cap_delivery_areas', label: 'Delivery Areas Master Dropdown', desc: 'Allow Agency Head & delegated supervisors to add/rename delivery sectors.' },
  { key: 'cap_antifraud_policy', label: 'Anti-Fraud & Session Policy', desc: 'Allow Agency Head to modify odometer tolerance, blind entry rules, and session timeouts.' },
  { key: 'cap_compliance_templates', label: 'Office Doc & Form Templates', desc: 'Allow Agency Head to customize/reset /forms checklists & statutory print templates.' },
  { key: 'cap_staff_lifecycle_admin', label: 'Staff Directory & Lifecycle Admin', desc: 'Allow Agency Head to onboard, edit, archive, or reset operational staff accounts.' },
  { key: 'cap_compliance_training_config', label: 'Compliance & Fire Safety Admin', desc: 'Allow Agency Head to edit PESO/Fire/Inspection suite records and renewal trackers.' },
  { key: 'cap_raw_audit_export', label: 'Raw Immutable Audit CSV Export', desc: 'Allow Agency Head to download full raw audit CSV (Inspection Pack print remains ON).' },
  { key: 'cap_phone_clash_resolution', label: 'Resolve Staff Phone Number Clashes', desc: 'Allow Agency Head to unblock duplicate/clash mobile disputes across operational ranks.' },
];

export const VALID_LOGO_IDS = ['concept-1', 'concept-2', 'concept-3'];

export const VALID_IDEA_CATEGORIES = [
  'Workflow / Speed',
  'Mobile UX',
  'Reports / PDF',
  'Safety / IOCL Compliance',
  'Other',
];

export const DELIVERY_POCKET_ZONES = {
  EAST: { code: 'EAST', label: 'Zone East', short: 'East Route' },
  WEST: { code: 'WEST', label: 'Zone West', short: 'West Route' },
};

export function inferPocketZone(area) {
  const z = String(area?.zone || '').trim().toUpperCase();
  if (z === 'EAST' || z === 'WEST') return z;
  const n = String(area?.name || '');
  if (/west|zone\s*b/i.test(n)) {
    return 'WEST';
  }
  return 'EAST';
}

export const DEFAULT_AGENCY_CONFIG = {
  setupCompleted: false,
  setupCompletedAt: null,
  agencyName: '',
  shortCode: '',
  distributorType: 'LPG Distributorship',
  sapCode: '',
  address: '',
  bottlingPlantName: '',
  emergencyHelpline: '1906',
  activeConsumers: 0,
  fieldOfficerEmail: '',
  eodArchiveEmail: '',
  eodArchiveCcEmail: '',
  eodArchiveFolder: '',
  externalHddLabel: '',
  zoneLabels: { EAST: 'Zone A', WEST: 'Zone B' },
  headCapabilities: { ...DEFAULT_HEAD_CAPABILITIES },
  defaultResetPassword: DEFAULT_RESET_PASSWORD,
  disabledRoles: [],
  appImprovementIdeasEnabled: true,
  accountsExpenseFormat: null,
  onboardingDelegation: { ...DEFAULT_ONBOARDING_DELEGATION },
  photoMandates: {
    mandate_godown_register_photo: false,
    mandate_driver_logbook_photo: false,
  },
  rspRates: {
    kg14: 805.5,
    kg19: 1732.0,
    kg5: 304.5,
    pr: 250.0,
    hose: 190.0,
  },
  areas: [],
  areasGovernance: {
    firstRunConfirmed: false,
    status: 'PENDING_FIRST_RUN', // 'PENDING_FIRST_RUN' | 'PENDING_MANAGER_APPROVAL' | 'APPROVED' | 'RETURNED'
    pendingAreas: null,
    submittedBy: null,
    submittedByName: null,
    submittedByRole: null,
    submittedAt: null,
    approvedBy: null,
    approvedByName: null,
    approvedByRole: null,
    approvedAt: null,
    remarks: '',
  },
  preTripChecklist: [
    { key: 'spark_arrestor', label: 'PESO-Approved Spark Arrestor fitted tightly on exhaust', std: 'PESO / OISD-150' },
    { key: 'fire_extinguisher', label: '2 kg / 5 kg DCP Fire Extinguisher gauge in Green Zone & valid', std: 'OISD-150 / CMVR' },
    { key: 'brakes_tyres_lights', label: 'Brakes, Tyres, Headlights, Indicators & Horn working OK', std: 'CMVR 129' },
    { key: 'upright_loading', label: 'All cylinders stacked strictly VERTICAL / UPRIGHT', std: 'OISD-150' },
    { key: 'chaining_locking', label: 'Side chains, safety belts & tail-gate locked securely', std: 'OISD-150' },
    { key: 'safety_caps_seals', label: 'Safety caps & tamper-evident IOCL seals checked intact', std: 'IOCL MDG' },
    { key: 'haz_signage_1906', label: '1906 Emergency & "INFLAMMABLE / NO SMOKING" boards visible', std: 'CMVR 137' },
    { key: 'uniform_ppe_id', label: 'Wearing VITARAN Uniform, Steel-Toe Safety Shoes & Agency ID', std: 'IOCL MDG' },
    { key: 'iocl_app_upi', label: 'Logged into IOCL Delivery App & accepting cashless UPI / POS only', std: 'IOCL Digital SOP' },
    { key: 'pos_machine', label: 'Carrying assigned POS Machine (Battery & Paper Roll OK)', std: 'Agency Finance SOP' },
  ],
  rejectionReasons: [
    { key: 'rej_not_at_home', label: 'Customer not at home' },
    { key: 'rej_no_phone_response', label: 'No response on phone' },
    { key: 'rej_door_locked', label: 'Door locked / Premise closed' },
    { key: 'rej_payment_issue', label: 'Digital Payment (UPI/POS) issue' },
    { key: 'rej_other_address', label: 'Other / Address mismatch' },
  ],
  antiFraud: {
    requireEodOdoPhoto: true,
    lockStartOdoToLastEnd: true,
    odoGapToleranceKm: 2,
    blindDualEntry: true,
    blindEodPhysicalCount: true,
    mileageAnomalyPct: 20,
    sessionMaxHours: 12,
    idleTimeoutMins: 30,
  },
  repairPresets: [
    'Rear tyre puncture & tube patch',
    'Engine oil & filter periodic service',
    'Brake shoe / liner adjustment',
    'PESO Spark arrestor clamp & mesh clean',
    'Headlight / Indicator bulb replacement',
    'Fire extinguisher DCP refill & hydro-test',
  ],
};

// Staggered Godown Safety Checklists (spread out so never crowded on Day 1)
export const STAGGERED_GODOWN_CHECKLISTS = [
  {
    cadence: 'DAILY',
    title: 'Daily Morning Opening & Storage Check (Mon–Sat)',
    scheduleHint: 'Every working day before dispatch (~30 sec)',
    items: [
      'Security gate lock & unauthorized entry control verified',
      'Full vs Empty cylinders segregated in marked bays & stacked within height limit',
      'Mercaptan smell / leak check done across all bays (zero leakage)',
      '3-meter clear zone & high/low ventilation louvers unobstructed',
      'DCP Fire Extinguishers accessible (Green Zone) & flameproof switches only (no loose cords)',
    ],
  },
  {
    cadence: 'WEEKLY',
    title: 'Weekly Saturday Fire, Valve & PPE Check',
    scheduleHint: 'Every Saturday morning (~45 sec)',
    items: [
      'External dry sand buckets filled, free-flowing, and unobstructed',
      'Random 10% bay spot-check: safety caps/dummy nuts intact; dented/rusted cylinders moved to Defective Bay',
      'Emergency contact display board (1906 / Fire Section / IOCL SO) clear & legible',
      'First-aid box stocked & godown handler safety shoes/gloves verified',
    ],
  },
  {
    cadence: 'MONTHLY_W1',
    title: 'Monthly Week-1 Check: Electrical & Earthing Continuity',
    scheduleHint: 'Window: 1st–7th of every month',
    items: [
      'Main DB, MCBs & ELCB trip-test working satisfactorily',
      'All flameproof light domes, junction boxes & switches intact without cracks',
      'Earthing pit strips intact & earth resistance reading < 4 Ohms',
    ],
  },
  {
    cadence: 'MONTHLY_W2',
    title: 'Monthly Week-2 Check: Civil Structure & Lightning Arrestor',
    scheduleHint: 'Window: 8th–14th of every month',
    items: [
      'Godown walls, flooring & roofing sheets free from cracks or water seepage',
      'Perimeter wire mesh, ventilators & sliding doors operational',
      'Lightning arrestor mast & down-conductor continuity verified',
    ],
  },
  {
    cadence: 'MONTHLY_W3',
    title: 'Monthly Week-3 Check: Weighing Scales & SQC Compliance',
    scheduleHint: 'Window: 15th–21st of every month',
    items: [
      'Showroom & Godown weighing scales verified against 10kg/20kg standard test weight',
      'Legal Metrology (Weights & Measures) lead seal & stamping certificate valid',
      'SQC/PDI daily truck spot-check register updated for all plant receipts',
    ],
  },
  {
    cadence: 'MONTHLY_W4',
    title: 'Monthly Week-4 Check: Statutory Display & Defective Bay',
    scheduleHint: 'Window: 22nd–28th of every month',
    items: [
      'PESO License & Hazardous Storage board prominently displayed at godown entrance',
      'Defective / pin-leak cylinders cleared and returned to IOCL bottling plant',
      'Monthly stock register physically reconciled with bay counts',
    ],
  },
  {
    cadence: 'QUARTERLY',
    title: 'Quarterly Fire Drill, Extinguisher Audit & OISD-144 Self-Audit',
    scheduleHint: 'Window: Feb 15, May 15, Aug 15, Nov 15',
    items: [
      'Physical weight & nozzle check of all DCP/CO2 extinguishers with certified tags',
      'Gas leak isolation & DCP extinguisher live mock drill conducted with all staff',
      'OISD-STD-144 / 150 compliance self-audit logged and pending observations closed',
    ],
  },
  {
    cadence: 'ANNUAL_Q1',
    title: 'Annual Audit (Jan): PESO License, Fire NOC & Police Verification',
    scheduleHint: 'Scheduled in January (avoids year-end rush)',
    items: [
      'PESO Storage License validity & renewal file verified',
      'All active staff Police Verification (PVC) & Commercial DL records audited',
    ],
  },
  {
    cadence: 'ANNUAL_Q2',
    title: 'Annual Audit (Apr): Earthing Pit Cert & HSSC Training Audit',
    scheduleHint: 'Scheduled in April',
    items: [
      'Annual electrical & earthing test certificate obtained & filed',
      'HSSC RPL certification (HYC/Q3201, HYC/Q3401) & annual safety refresher review completed',
    ],
  },
  {
    cadence: 'ANNUAL_Q3',
    title: 'Annual Audit (Jul): Monsoon Drainage & Roof Integrity',
    scheduleHint: 'Scheduled in July',
    items: [
      'Godown roof waterproofing, storm drains & perimeter bund checked for monsoon readiness',
      'Vehicle tarpaulins, wipers & monsoon braking safety verified',
    ],
  },
  {
    cadence: 'ANNUAL_Q4',
    title: 'Annual Audit (Oct): Fire & Safety Section Joint Audit & Refill Plan',
    scheduleHint: 'Scheduled in October',
    items: [
      'Joint Fire Audit completed with Local Fire & Safety Authority',
      'Annual extinguisher refilling & 5-year hydro-testing budget approved',
    ],
  },
];

export const DEFAULT_AGENCY_TEMPLATES = {
  monthly_checklist: {
    templateKey: 'monthly_checklist',
    title: '31-Day Monthly Delivery Vehicle Safety & Statutory Checklist',
    docRef: 'VITARAN/OISD-150/VEH-CHK-31',
    revisionNo: 'REV-03',
    effectiveDate: '2026-11-01',
    headerNote: 'Mandatory Daily Pre-Trip Check prior to Godown Gate Out — OISD-STD-150 & CMVR 129/137',
    items: [
      '1. PESO Spark Arrestor intact on exhaust pipe',
      '2. 2kg / 5kg DCP Fire Extinguisher (Green Zone & Valid)',
      '3. Service Brakes, Handbrake, Tyres & Headlights/Horn OK',
      '4. Vertical Upright Cylinder Stacking & Chaining Locked',
      '5. Safety Caps, O-Rings & Tamper-Evident Seals Verified',
      '6. 1906 Emergency & INFLAMMABLE Signage Clean & Visible',
      '7. VITARAN Uniform, Steel-Toe Safety Shoes & Agency ID Worn',
      '8. IOCL Delivery App, Cashless Digital Payment & POS Machine Carried',
    ],
    footerSignatories: ['Driver Signature', 'Godown Keeper Check', 'Manager Monthly Auth', 'Agency Head Inspection'],
  },
  trilingual_undertaking: {
    templateKey: 'trilingual_undertaking',
    title: 'Trilingual Staff Safety, Zero-Diversion & Digital Payment Undertaking',
    docRef: 'IOCL/LPG-HR/UT-01',
    revisionNo: 'REV-02',
    effectiveDate: '2026-11-01',
    clausesEn: [
      'I shall strictly adhere to OISD-STD-144/150 & PESO safety norms during loading, transport, and kitchen installation.',
      'I shall NEVER divert domestic (14.2 kg) cylinders, alter weights, break seals, or charge above official Indane RSP.',
      'I shall collect digital payments strictly through the Agency UPI / POS Terminal — NEVER to any personal account.',
      'I shall report any gas leakage immediately via 1906 / Agency Emergency Desk and carry my VITARAN ID & PPE at all times.',
    ],
    clausesHi: [
      'मैं सिलेंडर लोडिंग, परिवहन और उपभोक्ता रसोई में स्थापना के दौरान OISD-STD-144/150 एवं PESO सुरक्षा नियमों का पूर्ण पालन करूंगा।',
      'मैं कभी भी घरेलू (14.2 किग्रा) सिलेंडर का दुरुपयोग, कम वजन, सील से छेड़छाड़ या निर्धारित RSP से अधिक वसूली नहीं करूंगा।',
      'मैं डिजिटल भुगतान केवल एजेंसी UPI या POS मशीन से ही लूंगा — कभी भी व्यक्तिगत खाते का उपयोग नहीं करूंगा।',
      'गैस रिसाव की स्थिति में तुरंत 1906 / एजेंसी आपातकालीन डेस्क को सूचित करूंगा और हमेशा VITARAN पहचान पत्र व सुरक्षा जूते पहनूंगा।',
    ],
    clausesKn: [
      'ಸಿಲಿಂಡರ್ ಲೋಡಿಂಗ್, ಸಾಗಾಣಿಕೆ ಮತ್ತು ಗ್ರಾಹಕರ ಅಡುಗೆಮನೆಯಲ್ಲಿ ಜೋಡಿಸುವಾಗ OISD-STD-144/150 ಮತ್ತು PESO ಸುರಕ್ಷತಾ ನಿಯಮಗಳನ್ನು ಕಟ್ಟುನಿಟ್ಟಾಗಿ ಪಾಲಿಸುತ್ತೇನೆ.',
      'ಗೃಹಬಳಕೆ (14.2 ಕೆಜಿ) ಸಿಲಿಂಡರ್ ದುರುಪಯೋಗ, ತೂಕ ವ್ಯತ್ಯಾಸ, ಸೀಲ್ ಹಾನಿ ಅಥವಾ ನಿಗದಿತ RSP ಗಿಂತ ಹೆಚ್ಚಿನ ಹಣ ವಸೂಲಿಯನ್ನು ಎಂದಿಗೂ ಮಾಡುವುದಿಲ್ಲ.',
      'ಡಿಜಿಟಲ್ ಪಾವತಿಯನ್ನು ಕೇವಲ ಏಜೆನ್ಸಿ UPI ಅಥವಾ POS ಯಂತ್ರದ ಮೂಲಕ ಮಾತ್ರ ಸ್ವೀಕರಿಸುತ್ತೇನೆ — ವೈಯಕ್ತಿಕ ಖಾತೆ ಬಳಸುವುದಿಲ್ಲ.',
      'ಅನಿಲ ಸೋರಿಕೆ ಕಂಡುಬಂದಲ್ಲಿ ತಕ್ಷಣ 1906 / ಏಜೆನ್ಸಿ ತುರ್ತು ಕೇಂದ್ರಕ್ಕೆ ತಿಳಿಸುತ್ತೇನೆ ಮತ್ತು ಸದಾ VITARAN ಗುರುತಿನ ಚೀಟಿ ಹಾಗೂ ಸುರಕ್ಷತಾ ಬೂಟು ಧರಿಸುತ್ತೇನೆ.',
    ],
  },
  manager_guidebook: {
    templateKey: 'manager_guidebook',
    title: 'Manager Quick Reference Guidebook & IOCL Compliance Directory',
    docRef: 'VITARAN/MDG-11/SOP-MGR',
    revisionNo: 'REV-04',
    effectiveDate: '2026-11-01',
    sections: [
      {
        heading: '1. Daily 6-Stage Maker-Checker Sequence',
        body: 'Morning: Billing Clerk issues invoices & POS -> Godown Keeper Gate Out -> Driver 10-pt Pre-Trip + chained Start Odo. Evening: Driver blind Close Trip + live camera EOD Odo photo -> Godown blind Gate In -> Billing tally (100% Cashless: Digital UPI / POS / Prepaid only) -> Accounts verifies settlement -> Manager daily 4-way corroboration, EOD Physical Stock Lock & 2-Page DSS Authentication (Agency Head performs consolidated review at End of Month).',
      },
      {
        heading: '2. Mandatory Physical Folder + Digital Vault (PESO & Legal Metrology)',
        body: 'Maintain numbered Physical Compliance Folder at Manager desk mirroring uploaded PDFs: PESO Storage License, Legal Metrology Scale Stamping, Fire & Safety Section NOC, Trade License, and Vehicle PUC/Insurance/Fitness.',
      },
      {
        heading: '3. HSSC Certification, IOCL Area Office & RTO Compliance Contacts',
        body: 'Maintain current contact details for your jurisdictional IOCL State Office, Indane Area Office, and assigned Field Officer. HSSC RPL (HYC/Q3201 Delivery & HYC/Q3401 Mechanic): Empanelled agencies (Mercer Mettl / IQAG / Aspiring Minds / CII) conduct on-site assessment at ₹0 under PMKVY RPL Type-4 (or ₹600–₹1,500 direct). Driver Hazardous Goods (CMVR Rule 9): Complete renewal at your local RTO-approved training institute (₹1,500–₹3,500 + Parivahan Sarathi fee).',
      },
      {
        heading: '4. Anti-Overwhelm Godown Inspection Cadence',
        body: 'Execute only due micro-checks: Daily (5 items), Weekly Saturday (4 items), Monthly staggered across Weeks 1–4 (Electrical/Civil/Scales/Statutory), Quarterly Mock Drill, and Seasonal Annual Audits (Jan/Apr/Jul/Oct). Chain: Godown IC -> Supervisor Verify -> Manager Authenticate.',
      },
    ],
  },
  iocl_visit_register: {
    templateKey: 'iocl_visit_register',
    title: '2-Page IOCL Field Officer Inspection, QRC Audit & Staff Training Register',
    docRef: 'VITARAN/MDG-11/INSP-REG',
    revisionNo: 'REV-02',
    effectiveDate: '2026-11-01',
    inspectionChecklist: [
      'Physical vs Book Cylinder Stock Match (14.2 / 19 / 5 kg)',
      'PESO License, Legal Metrology Stamping & Fire Extinguishers Valid',
      'Delivery Vehicle Logbooks, PUC, Insurance, Spark Arrestor & Uniforms Verified',
      'SQC Random Weight Check & 1906 Complaint Register Updated',
      'HSSC Certifications (HYC/Q3201 / HYC/Q3401) & Customer Safety Clinics Logged',
    ],
  },
  dss_layout: {
    templateKey: 'dss_layout',
    title: 'Indane Daily Sales Summary (DSS) — 2-Page Certified Financial & Settlement Sheet',
    docRef: 'VITARAN/FIN/DSS-2P',
    revisionNo: 'REV-01',
    effectiveDate: '2026-11-01',
    oathText: 'Certified that cylinder sales, returned cancellations, Digital UPI, POS settlement and prepaid online receipts above (100% cashless operations — zero cash sales) are verified against bank/portal records and match physical godown dispatch.',
  },
};

// IOCL 2-Stage Plant Stock Receipt Inspection Checklists (OISD-144 / IOCL MDG)
// Stage 1: Godown Keeper inspects on Plant Truck arrival & unloading
export const IOCL_RECEIPT_GODOWN_CHECKS = [
  {
    key: 'gdn_truck_safety',
    step: 1,
    title: 'Plant Truck Safety & Earthing',
    desc: 'Spark arrestor fitted, master battery switch OFF, wheel chocks placed & 10 kg DCP fire extinguisher positioned before unloading.',
  },
  {
    key: 'gdn_invoice_challan',
    step: 2,
    title: 'Challan / ERV Physical Cylinder Count',
    desc: 'Full cylinders received (14.2 / 19 / 5 kg) & empty return cylinders physically counted and matched against IOCL Tax Invoice / Challan & ERV.',
  },
  {
    key: 'gdn_seal_cap',
    step: 3,
    title: '100% PVC Seal & Safety Cap Inspection',
    desc: 'Every unloaded cylinder visually checked for intact tamper-evident IOCL PVC seal, safety cap & valid statutory hydro-test due date.',
  },
  {
    key: 'gdn_sqc_weigh',
    step: 4,
    title: '10% SQC Weighing & Valve Leak Check',
    desc: 'Minimum 10% random SQC weighing on zero-checked calibrated electronic scale (Gross = Tare + Net ±150g) & soap-solution valve/O-ring leak test.',
  },
  {
    key: 'gdn_defective_bay',
    step: 5,
    title: 'Defective / Underweight Segregation',
    desc: 'Any underweight, leaky, or damaged cylinders segregated to Defective Bay & endorsed on IOCL Plant Truck Challan / ERV.',
  },
];

// Stage 2: Manager sequential verification strictly after Stage 1
export const IOCL_RECEIPT_MANAGER_CHECKS = [
  {
    key: 'mgr_challan_payment',
    step: 1,
    title: 'Verify IOCL Invoice, Load Qty & Payment/Credit Status',
    desc: 'Cross-check IOCL Tax Invoice / Challan No, SAP load quantity & payment status (PAID RTGS/Portal UTR or CREDIT 5-day settlement SLA).',
  },
  {
    key: 'mgr_sqc_audit',
    step: 2,
    title: 'Audit Godown Keeper 10% SQC & Scale Calibration',
    desc: 'Verify Godown Keeper SQC sample weight log, scale zero-error check & valid Legal Metrology verification sticker.',
  },
  {
    key: 'mgr_defective_claim',
    step: 3,
    title: 'Verify Defective Segregation & Short-Receipt / ERV Endorsement',
    desc: 'Physically inspect Defective Bay (if any) and confirm short-receipt / leaky cylinder endorsement on Plant Truck copy.',
  },
  {
    key: 'mgr_stacking_register',
    step: 4,
    title: 'Confirm OISD-144 Stacking & Stock Register Entry',
    desc: 'Confirm vertical bay stacking within OISD-144 limits, Stock Ledger update & Godown Daily Register page photo (if mandate ON).',
  },
  {
    key: 'mgr_labour_signoff',
    step: 5,
    title: 'Record Unloading Labour Charges & Authenticate IOCL Report',
    desc: 'Enter/verify unloading labour expenditure (₹) for Accounts & digitally sign off the printable IOCL Stock Receipt Inspection Report.',
  },
];

// IOCL / OISD-144 / PESO / Legal Metrology Mandated Fire & Safety Audit Periodicity Schedule
export const IOCL_MANDATED_AUDITS = [
  {
    audit_code: 'fire_mock_drill_quarterly',
    audit_title: 'Quarterly Fire Mock Drill & DCP Extinguisher Weight/Nozzle Check',
    authority_standard: 'OISD-144 / Fire & Safety Section',
    periodicity_label: 'Quarterly (90d)',
    periodicity_days: 90,
    remind_before_days: 15,
  },
  {
    audit_code: 'fire_safety_joint_audit',
    audit_title: 'Semi-Annual Fire & Safety Joint Audit',
    authority_standard: 'OISD-144 / Local Fire Authority',
    periodicity_label: 'Half-Yearly (180d)',
    periodicity_days: 180,
    remind_before_days: 21,
  },
  {
    audit_code: 'electrical_earthing_audit',
    audit_title: 'Annual Electrical Continuity & Earthing Pit Test (< 4 Ω)',
    authority_standard: 'PESO / IS-3043 / OISD-144',
    periodicity_label: 'Annual (365d)',
    periodicity_days: 365,
    remind_before_days: 30,
  },
  {
    audit_code: 'scale_legal_metrology_audit',
    audit_title: 'Annual Legal Metrology Weighing Scale Stamping & Calibration Audit',
    authority_standard: 'Legal Metrology Act / IOCL MDG',
    periodicity_label: 'Annual (365d)',
    periodicity_days: 365,
    remind_before_days: 30,
  },
  {
    audit_code: 'fire_extinguisher_refill_audit',
    audit_title: 'Annual DCP/CO2 Extinguisher Refilling & 5-Yr Hydro-Test Audit',
    authority_standard: 'IS-2190 / OISD-144',
    periodicity_label: 'Annual (365d)',
    periodicity_days: 365,
    remind_before_days: 30,
  },
  {
    audit_code: 'peso_godown_statutory_audit',
    audit_title: 'Annual PESO Godown License, OISD-144 Self-Audit & Fire NOC Review',
    authority_standard: 'PESO / IOCL MDG',
    periodicity_label: 'Annual (365d)',
    periodicity_days: 365,
    remind_before_days: 30,
  },
  {
    audit_code: 'consumer_safety_clinic_monthly',
    audit_title: 'Monthly LPG Consumer Safety Clinic & 1906 Readiness Audit',
    authority_standard: 'IOCL MDG / Safety Clinic SOP',
    periodicity_label: 'Monthly (30d)',
    periodicity_days: 30,
    remind_before_days: 7,
  },
  {
    audit_code: 'delivery_fleet_hssc_audit',
    audit_title: 'Half-Yearly Delivery Fleet (PUC/Insurance/Spark Arrestor) & HSSC Audit',
    authority_standard: 'OISD-150 / CMVR',
    periodicity_label: 'Half-Yearly (180d)',
    periodicity_days: 180,
    remind_before_days: 15,
  },
];

export const HEAD_SANCTION_LIMIT_INR = 5000;

export const EXPENSE_CATEGORIES = {
  UNLOADING_LABOUR: 'Unloading Labour Charges',
  STATIONERY_OFFICE: 'Office Stationery, Registers & Printing',
  GODOWN_MAINT: 'Godown Safety, Consumables & Maintenance',
  VEHICLE_PETTY: 'Delivery Vehicle Minor / Petty Upkeep',
  REFRESHMENT_MISC: 'Inspection / Consumer Clinic Refreshment',
  SAFETY_SUNDRIES: 'Fire / Electrical / First-Aid Sundries',
  OTHER: 'Other Essential Agency Expenditure',
};

export const DEFAULT_AGENCY_PRINT_FORMATS = {
  SANCTION_UPTO_5000: {
    format_key: 'SANCTION_UPTO_5000',
    format_title: 'Expenditure Sanction Order (Agency Head Powers Up to ₹5,000)',
    form_code: 'VITARAN/FIN/EXP-SANC-01',
    header_line_1: 'Vitaran LPG Agency — EXPENDITURE SANCTION VOUCHER',
    header_line_2: 'Competent Sanctioning Authority: Agency Head (Financial Power up to ₹5,000 per Case)',
    subject_prefix: 'SANCTION OF AGENCY EXPENDITURE (WITHIN ₹5,000 Agency Head POWERS)',
    authority_clause:
      'Sanctioned by Agency Head, VITARAN in exercise of delegated station financial powers up to ₹5,000 against verified vouchers/justification.',
    table_columns: ['Date', 'Voucher / Ref No', 'Expense Category & Particulars', 'Funding Source', 'Amount (₹)'],
    body_notes_format:
      '1. Certified that expenditure of {{AMOUNT}} under {{CATEGORY}} ({{DESCRIPTION}}) dated {{DATE}} has been initiated by Manager, cross-verified by Accounts Clerk, and forwarded via Manager against Voucher {{VOUCHER}}.\n2. Funding Source: {{FUNDING_SOURCE}}.\n3. Debited appropriately in agency cash book / petty imprest register under Sanction Order {{SANCTION_NO}}.',
    signatory_1_label: 'Initiated By — Manager',
    signatory_2_label: 'Cross-Verified — Accounts Clerk | Reviewed — Manager',
    signatory_3_label: 'Sanctioned & Approved — Agency Head (≤ ₹5,000)',
    signatory_4_label: '',
    footer_note: 'For Physical Filing in Agency Expenditure Sanction Guard File (Duplicate to Accounts).',
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
  RECOMMEND_ABOVE_5000: {
    format_key: 'RECOMMEND_ABOVE_5000',
    format_title: 'Expenditure Recommendation Proforma (Above ₹5,000 — Higher Authority Sanction)',
    form_code: 'VITARAN/FIN/EXP-REC-02',
    header_line_1: 'Vitaran LPG Agency — EXPENDITURE RECOMMENDATION PROFORMA',
    header_line_2: 'Amounts Exceeding ₹5,000 — Recommended by Agency Head to Higher Competent Authority',
    subject_prefix: 'RECOMMENDATION FOR EXPENDITURE SANCTION EXCEEDING ₹5,000',
    authority_clause:
      'As the proposed expenditure exceeds Agency Head financial sanction limit of ₹5,000, the case is scrutinized, cross-verified by Accounts, routed through Manager, and forwarded with Agency Head Recommendation to Higher Competent Authority.',
    table_columns: ['Date', 'Estimate / Bill Ref', 'Scope & Justification', 'Funding Head', 'Proposed Amount (₹)'],
    body_notes_format:
      '1. Proposed expenditure of {{AMOUNT}} for {{CATEGORY}} ({{DESCRIPTION}}) dated {{DATE}} exceeds Agency Head financial powers (₹5,000 limit).\n2. Vouchers/quotations Ref {{VOUCHER}} have been initiated by Manager, cross-verified by Accounts Clerk, and forwarded by Manager.\n3. Funding Route: {{FUNDING_SOURCE}} | Recommendation Ref: {{SANCTION_NO}}.\n4. Submitted for sympathetic consideration and financial sanction of Higher Competent Authority.',
    signatory_1_label: 'Initiated By — Manager',
    signatory_2_label: 'Cross-Verified By — Accounts Clerk',
    signatory_3_label: 'Recommended By — Agency Head (Above ₹5,000)',
    signatory_4_label: 'SANCTIONED / NOT SANCTIONED — Higher Competent Authority',
    footer_note: 'Put up in Physical File to Higher Competent Financial Authority.',
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
  DSS_2PAGE: {
    format_key: 'DSS_2PAGE',
    format_title: '2-Page Daily Sales Summary (DSS) Format',
    form_code: 'VITARAN/FIN/DSS-2P',
    header_line_1: 'Vitaran LPG Agency — DAILY SALES SUMMARY (100% CASHLESS)',
    header_line_2: 'Digital Verification Chain: Billing Clerk (Stage 1) -> Accounts Clerk (Stage 2) -> Manager (Stage 3)',
    subject_prefix: 'DAILY REFILL & NFR SALES RECONCILIATION',
    authority_clause: 'All agency collections strictly 100% cashless via Digital UPI, POS Machine, or SDMS Prepaid.',
    table_columns: ['Product Category', 'Sold Qty', 'RSP (₹)', 'Gross Amount (₹)'],
    body_notes_format:
      'Certified that 100% digital collections (Digital UPI + Agency POS Batch + SDMS Prepaid) match delivered cylinders and returned invoices. Authenticated daily by Manager; consolidated monthly review by Agency Head at End of Month.',
    signatory_1_label: 'Prepared By — Billing Clerk',
    signatory_2_label: 'Verified By — Accounts Clerk',
    signatory_3_label: 'Daily Authenticated — Manager',
    signatory_4_label: 'Month-End Review — Agency Head',
    footer_note: 'Print 2-Page DSS daily at EOD for Statutory & Indane Area Office Inspection File.',
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
  IOCL_RECEIPT_CHECK: {
    format_key: 'IOCL_RECEIPT_CHECK',
    format_title: 'IOCL Plant Stock Receipt Sequential Check Report',
    form_code: 'VITARAN/OISD-144/RCPT-05',
    header_line_1: 'Vitaran LPG Agency — IOCL PLANT STOCK RECEIPT INSPECTION & SQC REPORT',
    header_line_2: 'Sequential Dual-Verification: Stage 1 (Godown Keeper) -> Stage 2 (Manager Step 1..5) + Unloading Labour',
    subject_prefix: 'BULK LPG TRUCK UNLOADING, 10% SQC & LABOUR CERTIFICATION',
    authority_clause: 'Verified under OISD-STD-144 & IOCL Marketing Discipline Guidelines (MDG) prior to retail issue.',
    table_columns: ['Step', 'IOCL Safety / SQC / Seal Check Item', 'Status', 'Verified By & Timestamp'],
    body_notes_format:
      '1. Truck earth-bonding, DCP extinguishers, PVC seals, and 10% SQC weighment verified before unloading.\n2. Unloading labour expenditure and funding head (Cash Advance vs Direct) attested for Accounts booking.',
    signatory_1_label: 'Stage 1 — Godown Keeper (Unloading & SQC)',
    signatory_2_label: 'Labour Disbursed By — Supervisor / Manager',
    signatory_3_label: 'Stage 2 — Manager (Countersigned)',
    signatory_4_label: '',
    footer_note: 'File A4 print alongside IOCL Bottling Plant Tax Invoice / ERV Copy.',
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
  MONTHLY_ATTENDANCE: {
    format_key: 'MONTHLY_ATTENDANCE',
    format_title: 'Monthly Staff Attendance Register & Agency Head Matrix',
    form_code: 'VITARAN/HR/ATT-MAT-31',
    header_line_1: 'Vitaran LPG Agency — MONTHLY STAFF ATTENDANCE REGISTER',
    header_line_2: 'Staff Names Listed Top-to-Down x Calendar Days (P = Present, L = Late, A = Absent) • Single Pay Role Only',
    subject_prefix: 'MONTHLY ATTENDANCE MUSTER & PUNCTUALITY REVIEW',
    authority_clause: 'Employees clocking 3+ Late entries in a month are flagged to Manager & Agency Head. Performing 2 active roles on the same day draws pay for one designated Pay Role only.',
    table_columns: ['S.No', 'Staff Name & Pay Role', 'Days 1..31 (P/L/A)', 'Total P / L / A'],
    body_notes_format:
      'Certified that daily attendance entries above match duty shift attendance and biometric/gate timings (Single Pay per person per day).',
    signatory_1_label: 'Verified By — Supervisor / Timekeeper',
    signatory_2_label: 'Authenticated — Manager',
    signatory_3_label: 'Countersigned — Agency Head',
    signatory_4_label: '',
    footer_note: 'Retain signed A4 muster copy in Personnel & Admin File.',
    template_version: 1,
    approval_status: 'APPROVED',
    approval_history: [],
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
  DRIVER_GATE_PASS: {
    format_key: 'DRIVER_GATE_PASS',
    format_title: 'Driver Loading Sheet, Cylinder Issue Slip & Gate Pass',
    form_code: 'VITARAN/OPS/GATE-PASS-03',
    header_line_1: 'Vitaran LPG Agency — DRIVER LOADING & GATE PASS',
    header_line_2: 'Single-Entry Operational Slip: Billing Allocation -> Godown Issue -> Manager Approval -> Driver Receipt',
    subject_prefix: 'GODOWN OUTWARD CYLINDER ISSUE & DELIVERY VEHICLE GATE PASS',
    authority_clause: 'Valid only when Godown Incharge issue matches Pre-Trip 10/10 check & Driver acknowledged cylinder count.',
    table_columns: ['Vehicle & Area Codes', '14.2 kg Filled', '19 kg Filled', '5 kg Filled', 'POS ID / Expected ₹'],
    body_notes_format:
      '1. Issued {{DATE}} from VITARAN Godown for delivery Trip {{VOUCHER}}.\n2. Driver Receipt Acknowledgement & Gate Out Odometer verified; Return physical undelivered/empty cylinders to Godown Keeper at EOD.',
    signatory_1_label: 'Issued By — Godown Keeper',
    signatory_2_label: 'Approved / Supervised — Supervisor / Manager',
    signatory_3_label: 'Acknowledged Received — Assigned Driver',
    signatory_4_label: '',
    footer_note: 'File in Folder 2 & Folder 3 (Godown Outward & Driver Gate Passes) at EOD.',
    template_version: 1,
    approval_status: 'APPROVED',
    approval_history: [],
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
  DAILY_CLOSING_REGISTERS: {
    format_key: 'DAILY_CLOSING_REGISTERS',
    format_title: 'Consolidated Daily Closing Registers & 9-Folder Pack',
    form_code: 'VITARAN/EOD/REG-PACK-09',
    header_line_1: 'Vitaran LPG Agency — DAILY CLOSING REGISTERS PACK (STREAM A + STREAM B)',
    header_line_2: 'Auto-Generated Single-Entry Registers: Opening/Closing Stock, Outward/Inward, Billing/POS Recon & 9-Folder File Index',
    subject_prefix: 'END-OF-DAY CONSOLIDATED REGISTERS FOR MANAGER APPROVAL & Agency Head SIGN-OFF',
    authority_clause: 'Generated once from verified daily transactions; zero manual re-entry. Physical printouts filed in Folders 1–9.',
    table_columns: ['Folder #', 'Register / Return Title', 'Primary Source Role', 'Status / Key Figure'],
    body_notes_format:
      'Certified that Stream A (Godown-Delivery-Return) and Stream B (100% Cashless Website/POS Billing & Bank Recon) converge accurately for {{DATE}}.',
    signatory_1_label: 'Stream A (Godown & Return) — Godown Keeper / Supervisor',
    signatory_2_label: 'Stream B (Billing & Bank Recon) — Billing / Accounts',
    signatory_3_label: 'Verified & Approved — Manager',
    signatory_4_label: 'Perused & Authenticated — Agency Head',
    footer_note: 'Arrange physical A4 printouts sequentially across Standard Daily Folders 1–9.',
    template_version: 1,
    approval_status: 'APPROVED',
    approval_history: [],
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
  CUSTOM_AGENCY_FORM: {
    format_key: 'CUSTOM_AGENCY_FORM',
    format_title: 'Other / Custom Agency Printable Format',
    form_code: 'VITARAN/ADM/GEN-01',
    header_line_1: 'Vitaran LPG Agency — OFFICIAL REGISTER / PROFORMA',
    header_line_2: 'Custom Structured Template Input by Supervisor / Manager / Accounts',
    subject_prefix: 'STATION / AGENCY OFFICIAL FORMAT',
    authority_clause: 'Standardized printable proforma generated from station sample sheet.',
    table_columns: ['S.No', 'Date', 'Particulars / Description', 'Reference / Qty', 'Amount / Remarks'],
    body_notes_format:
      '1. Enter particulars clearly in ink or export prefilled.\n2. Attach supporting bills/challans before submitting to Competent Authority.',
    signatory_1_label: 'Prepared By — Supervisor / Initiator',
    signatory_2_label: 'Checked By — Accounts / Manager',
    signatory_3_label: 'Approved By — Agency Head',
    signatory_4_label: '',
    footer_note: 'Official Station Proforma — Vitaran LPG Agency.',
    template_version: 1,
    approval_status: 'APPROVED',
    approval_history: [],
    sample_photo_data_url: null,
    extraction_source: 'DEFAULT',
  },
};

export function getRoleSearchCatalog(viewRole) {
  const role = String(viewRole || '').trim();
  const baseByRole = {
    SUPERADMIN: [
      { id: 'sa-exec', label: 'Leadership, Agency Head & Manager Credentials', group: 'Platform Admin Governance', keywords: 'head manager executive director board chair credentials leadership onboard provision', path: '/superadmin', tabStorageKey: 'vitaran_sa_tab', tabValue: 'exec' },
      { id: 'sa-ctrl', label: 'Agency Head Kill-Switches (Capability Board)', group: 'Platform Admin Governance', keywords: 'kill switch restrict disable capability head', path: '/superadmin', tabStorageKey: 'vitaran_sa_tab', tabValue: 'controls', subStorageKey: 'vitaran_sa_csub', subValue: 'head_caps' },
      { id: 'sa-roles', label: 'Role Access Gates & Onboarding Delegation', group: 'Platform Admin Governance', keywords: 'disable enable role access delegation onboarding', path: '/superadmin', tabStorageKey: 'vitaran_sa_tab', tabValue: 'controls', subStorageKey: 'vitaran_sa_csub', subValue: 'roles' },
      { id: 'sa-users', label: 'All Users Directory (Enable / Disable)', group: 'Platform Admin Governance', keywords: 'staff users reset password disable enable archive directory', path: '/superadmin', tabStorageKey: 'vitaran_sa_tab', tabValue: 'users', subStorageKey: 'vitaran_sa_usub', subValue: 'directory' },
      { id: 'sa-logins', label: 'Last Logins of All Users', group: 'Platform Admin Governance', keywords: 'last login sign in activity history who logged in everyone', path: '/superadmin', tabStorageKey: 'vitaran_sa_tab', tabValue: 'users', subStorageKey: 'vitaran_sa_usub', subValue: 'logins' },
      { id: 'sa-gov', label: 'Agency Name, Icon & Audit Log', group: 'Platform Admin Governance', keywords: 'logo icon emblem agency name config audit csv', path: '/superadmin', tabStorageKey: 'vitaran_sa_tab', tabValue: 'governance' },
      { id: 'sa-help', label: 'Quick Help Guide', group: 'Reference', keywords: 'help guide flowchart hindi kannada', path: '/help' },
    ],
    AGENCY_HEAD: [
      { id: 'head-digest', label: 'Command Digest (Read-Only Summary)', group: 'Agency Head Command', keywords: 'today digest brief summary strength delivery stock sales reports', path: '/head', tabStorageKey: 'vitaran_head_tab', tabValue: 'digest' },
      { id: 'head-stats', label: 'Historical Stats & Load (East / West)', group: 'Agency Head Command', keywords: 'statistics attendance chart delivery east west historical sales month', path: '/head', tabStorageKey: 'vitaran_head_tab', tabValue: 'stats' },
      { id: 'head-exp-today', label: 'Expense Sanctions & Financial Approvals', group: 'Agency Head Decisions', keywords: 'expense sanction recommend pending imprest 5000', path: '/head', tabStorageKey: 'vitaran_head_tab', tabValue: 'decisions', subStorageKey: 'vitaran_head_dsub', subValue: 'expenses' },
      { id: 'head-dir', label: 'Issue Directive to Manager / Team', group: 'Agency Head Decisions', keywords: 'directive order instruction surprise check report snooze', path: '/head', tabStorageKey: 'vitaran_head_tab', tabValue: 'decisions', subStorageKey: 'vitaran_head_dsub', subValue: 'directives' },
      { id: 'head-att', label: 'Month-End Attendance & EOD Countersign', group: 'Agency Head Decisions', keywords: 'attendance late countersign month end muster eod stock cert', path: '/head', tabStorageKey: 'vitaran_head_tab', tabValue: 'decisions', subStorageKey: 'vitaran_head_dsub', subValue: 'monthend' },
      { id: 'head-pockets', label: 'Delivery Areas / Pockets (Zone A / Zone B)', group: 'Agency Head Decisions', keywords: 'pockets areas east west zone routes delivery', action: 'pockets' },
      { id: 'head-comp', label: 'Statutory Returns & Password Resets', group: 'Agency Head Decisions', keywords: 'essential data day 7 reset password staff approval audit pack', path: '/head', tabStorageKey: 'vitaran_head_tab', tabValue: 'decisions', subStorageKey: 'vitaran_head_dsub', subValue: 'governance' },
      { id: 'head-ho', label: 'Handing / Taking Over Charge', group: 'Reference', keywords: 'handover taking charge certificate', path: '/handover' },
      { id: 'head-help', label: 'Quick Help Guide', group: 'Reference', keywords: 'help guide flowchart', path: '/help' },
    ],
    OPS_MANAGER: [
      { id: 'mgr-reports', label: 'Morning (10:30) / Evening (17:30) Reports', group: 'Manager Desk', keywords: 'morning evening report additional submit head', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'stack', anchorId: 'mgr-formal-reports-card' },
      { id: 'mgr-trips', label: 'Trip-by-Trip 4-Way Corroboration', group: 'Manager Desk', keywords: 'trips corroborate forward head discrepancy', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'stack', subStorageKey: 'vitaran_mgr_ssub', subValue: 'trips' },
      { id: 'mgr-outcampus', label: 'Out-of-Campus Pending (Doc 6)', group: 'Manager Desk', keywords: 'outcampus out of campus pending age bands 0-6 7-9 >9', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'stack', subStorageKey: 'vitaran_mgr_ssub', subValue: 'outcampus', anchorId: 'outcampus-pending-card' },
      { id: 'mgr-stack', label: '6-Doc EOD Stack & Daily Registers', group: 'Manager Desk', keywords: 'eod stack 6 doc daily registers consolidate archive email backup pc hdd', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'stack', subStorageKey: 'vitaran_mgr_ssub', subValue: 'stack_summary' },
      { id: 'mgr-stock', label: 'EOD Physical Stock Lock & Certificate', group: 'Stock & Finance', keywords: 'eod physical stock lock closing oath', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'eod_dss', subStorageKey: 'vitaran_mgr_esub', subValue: 'stock' },
      { id: 'mgr-dss', label: '2-Page DSS Daily Countersignature', group: 'Stock & Finance', keywords: 'dss 2 page countersign bank cashless', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'eod_dss', subStorageKey: 'vitaran_mgr_esub', subValue: 'dss' },
      { id: 'mgr-rcpt', label: 'Plant Stock Receipts (Stage 2)', group: 'Stock & Finance', keywords: 'plant receipt iocl truck sqc labour', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'eod_dss', subStorageKey: 'vitaran_mgr_esub', subValue: 'receipts', anchorId: 'mgr-receipt-verify-card' },
      { id: 'mgr-cash', label: '₹5,000 Cash Advance & Expenses', group: 'Stock & Finance', keywords: 'cash advance imprest 5000 expense cheque forward head format', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'eod_dss', subStorageKey: 'vitaran_mgr_esub', subValue: 'cash_advance', anchorId: 'mgr-cash-advance-card' },
      { id: 'mgr-att', label: 'Daily Staff Attendance Register', group: 'Team & Compliance', keywords: 'attendance punctuality late muster present', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'team', subStorageKey: 'vitaran_mgr_tsub', subValue: 'attendance' },
      { id: 'mgr-tasks', label: 'Tasks & Agency Head Directives Delegation', group: 'Team & Compliance', keywords: 'tasks delegate snooze directives', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'team', subStorageKey: 'vitaran_mgr_tsub', subValue: 'tasks' },
      { id: 'mgr-staff', label: 'Staff Onboarding, Passwords & RPL', group: 'Team & Compliance', keywords: 'onboard staff password reset godown incharge rpl role history', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'team', subStorageKey: 'vitaran_mgr_tsub', subValue: 'staff' },
      { id: 'mgr-comp', label: 'Godown Safety, Statutory & IOCL Audits', group: 'Team & Compliance', keywords: 'godown safety fire peso 1906 iocl audit vehicle expiry', path: '/manager', tabStorageKey: 'vitaran_mgr_tab', tabValue: 'compliance' },
      { id: 'mgr-pockets', label: 'Delivery Pockets (Zone A / Zone B)', group: 'Setup', keywords: 'pockets areas east west zone routes', action: 'pockets' },
      { id: 'mgr-forms', label: 'Supervisor Print Queue & Compliance Forms', group: 'Vault', keywords: 'print queue overdue 2d backlog templates filing', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'queue' },
      { id: 'mgr-log', label: 'Vehicle Logbook PDF', group: 'Vault', keywords: 'logbook vehicle odometer puc insurance', path: '/logbook' },
      { id: 'mgr-train', label: 'Knowledge & SOP Check', group: 'Vault', keywords: 'training sop quiz', path: '/training' },
      { id: 'mgr-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    SHIFT_SUPERVISOR: [
      { id: 'sup-queue', label: 'Supervisor Print Queue & >3d Backlog', group: 'Supervisor Desk', keywords: 'print queue overdue 2d backlog filing mark filed archive email backup pc hdd eod', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'queue', anchorId: 'supervisor-print-queue-card' },
      { id: 'sup-office', label: 'Office Filing & Daily Pre-Auth', group: 'Supervisor Desk', keywords: 'office routine preauth filing register', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'office' },
      { id: 'sup-tpl', label: 'Blank A4 Compliance Templates', group: 'Supervisor Desk', keywords: 'blank templates a4 checklists format studio', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'templates' },
      { id: 'sup-pockets', label: 'Feed Delivery Pockets (Zone A / Zone B)', group: 'Setup', keywords: 'pockets areas east west zone routes', action: 'pockets' },
      { id: 'sup-gdn', label: 'Godown Gate Out / Gate In & Safety', group: 'Operations', keywords: 'godown gate stock sqc plant receipt', path: '/godown' },
      { id: 'sup-log', label: 'Vehicle Logbook PDF', group: 'Vault', keywords: 'logbook vehicle odometer', path: '/logbook' },
      { id: 'sup-train', label: 'Knowledge & SOP Check', group: 'Vault', keywords: 'training sop quiz', path: '/training' },
      { id: 'sup-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    ACCOUNTS: [
      { id: 'acct-dss', label: 'Daily Sales (DSS Stage 2 Verification)', group: 'Accounts', keywords: 'accounts dss verify bank settlement cashless trips', path: '/accounts', tabStorageKey: 'vitaran_acct_tab', tabValue: 'dss', anchorId: 'accounts-verify-dss-form' },
      { id: 'acct-credit', label: 'Credit 5-Day SLA (LGS & Plant)', group: 'Accounts', keywords: 'credit sale 5d overdue lgs plant intake settle', path: '/accounts', tabStorageKey: 'vitaran_acct_tab', tabValue: 'credits', anchorId: 'acct-credit-settlement-card' },
      { id: 'acct-exp', label: 'Expense Verification & Station Format', group: 'Accounts', keywords: 'expense approval format upload cross verify', path: '/accounts', tabStorageKey: 'vitaran_acct_tab', tabValue: 'expenses', anchorId: 'acct-expense-verify-card' },
      { id: 'acct-imp', label: '₹5,000 Imprest, Cheques & Labour Ledger', group: 'Accounts', keywords: 'cash advance imprest 5000 cheque requisition labour ledger', path: '/accounts', tabStorageKey: 'vitaran_acct_tab', tabValue: 'imprest', anchorId: 'acct-cash-advance-card' },
      { id: 'acct-forms', label: 'Undertakings & Accounts Forms', group: 'Vault', keywords: 'forms undertaking accounts template', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'templates' },
      { id: 'acct-train', label: 'Knowledge & SOP Check', group: 'Vault', keywords: 'training sop quiz', path: '/training' },
      { id: 'acct-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    BILLING_CLERK: [
      { id: 'bill-morn', label: 'Morning Dispatch Invoices', group: 'Billing', keywords: 'morning billing invoice dispatch vehicle load', path: '/billing', tabStorageKey: 'vitaran_bill_tab', tabValue: 'morning' },
      { id: 'bill-eve', label: 'Evening Tally & DSS Stage 1', group: 'Billing', keywords: 'evening tally trip dss upi pos prepaid recon', path: '/billing', tabStorageKey: 'vitaran_bill_tab', tabValue: 'evening' },
      { id: 'bill-cred', label: 'LGS Credit Sales (5-Day SLA)', group: 'Billing', keywords: 'lgs credit sale 5d corporate domestic', path: '/billing', tabStorageKey: 'vitaran_bill_tab', tabValue: 'credit', anchorId: 'credit-sale-lgs-card' },
      { id: 'bill-forms', label: 'Undertakings & Billing Forms', group: 'Vault', keywords: 'forms undertaking 1906 template', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'templates' },
      { id: 'bill-train', label: 'Knowledge & SOP Check', group: 'Vault', keywords: 'training sop quiz', path: '/training' },
      { id: 'bill-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    GODOWN_KEEPER: [
      { id: 'gdn-out', label: 'Gate Out Dispatch & Loading Pass', group: 'Godown', keywords: 'godown gate out dispatch load trip', path: '/godown', tabStorageKey: 'vitaran_gdn_tab', tabValue: 'out' },
      { id: 'gdn-in', label: 'Gate In Return Verification', group: 'Godown', keywords: 'godown gate in return empty filled defective', path: '/godown', tabStorageKey: 'vitaran_gdn_tab', tabValue: 'in' },
      { id: 'gdn-stk', label: 'Plant Stock Receipt & SQC Checks', group: 'Godown', keywords: 'stock sqc plant receipt truck labour opening', path: '/godown', tabStorageKey: 'vitaran_gdn_tab', tabValue: 'stock', subStorageKey: 'vitaran_gdn_ssub', subValue: 'receipt' },
      { id: 'gdn-eod', label: 'EOD Physical Stock Count Check', group: 'Godown', keywords: 'eod physical count mismatch closing stock', path: '/godown', tabStorageKey: 'vitaran_gdn_tab', tabValue: 'stock', subStorageKey: 'vitaran_gdn_ssub', subValue: 'verify' },
      { id: 'gdn-safe', label: 'Daily / Weekly Godown Safety Checks', group: 'Godown', keywords: 'safety checklist fire extinguishers leak bays', path: '/godown', tabStorageKey: 'vitaran_gdn_tab', tabValue: 'safety' },
      { id: 'gdn-forms', label: 'Godown Registers & SQC Forms', group: 'Vault', keywords: 'forms register sqc undertaking', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'templates' },
      { id: 'gdn-train', label: 'Knowledge & SOP Check', group: 'Vault', keywords: 'training sop quiz', path: '/training' },
      { id: 'gdn-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    DRIVER: [
      { id: 'drv-start', label: 'Pre-Trip 10-Point Check & Start Trip', group: 'Delivery', keywords: 'driver start trip pre-trip safety odometer diesel', path: '/driver', tabStorageKey: 'vitaran_drv_tab', tabValue: 'start' },
      { id: 'drv-close', label: 'Close Trip & Delivery Confirmation', group: 'Delivery', keywords: 'driver close trip odometer photo logbook ocr reject', path: '/driver', tabStorageKey: 'vitaran_drv_tab', tabValue: 'close' },
      { id: 'drv-rep', label: 'Log Vehicle Repair & Service', group: 'Delivery', keywords: 'vehicle repair service workshop bill', path: '/driver', tabStorageKey: 'vitaran_drv_tab', tabValue: 'repair' },
      { id: 'drv-log', label: 'Vehicle Logbook', group: 'Vault', keywords: 'logbook vehicle odometer puc', path: '/logbook' },
      { id: 'drv-forms', label: 'Driver Checklists & Undertakings', group: 'Vault', keywords: 'forms undertaking checklist logbook', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'templates' },
      { id: 'drv-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    CO_DRIVER: [
      { id: 'cdrv-home', label: 'Delivery Trip & Safety Check', group: 'Delivery', keywords: 'delivery trip co-driver safety', path: '/driver' },
      { id: 'cdrv-log', label: 'Vehicle Logbook', group: 'Vault', keywords: 'logbook vehicle', path: '/logbook' },
      { id: 'cdrv-forms', label: 'Driver Checklists & Undertakings', group: 'Vault', keywords: 'forms undertaking checklist', path: '/forms', tabStorageKey: 'vitaran_forms_tab', tabValue: 'templates' },
      { id: 'cdrv-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    MECHANIC: [
      { id: 'mech-forms', label: '1906 & SQC Compliance Forms', group: 'Compliance', keywords: 'forms 1906 sqc undertaking', path: '/forms' },
      { id: 'mech-train', label: 'Knowledge & SOP Check', group: 'Vault', keywords: 'training sop quiz', path: '/training' },
      { id: 'mech-help', label: 'Quick Help Guide', group: 'Vault', keywords: 'help guide flowchart', path: '/help' },
    ],
    EXECUTIVE_DIRECTOR: [
      { id: 'exec-home', label: 'Executive Agency Overview (Read-Only)', group: 'Executive', keywords: 'executive overview attendance stock analytics reports', path: '/executive' },
      { id: 'exec-help', label: 'Quick Help Guide', group: 'Reference', keywords: 'help guide flowchart', path: '/help' },
    ],
    BOARD_CHAIR: [
      { id: 'chr-home', label: 'Executive Agency Overview (Read-Only)', group: 'Executive', keywords: 'executive overview attendance stock analytics reports', path: '/executive' },
      { id: 'chr-help', label: 'Quick Help Guide', group: 'Reference', keywords: 'help guide flowchart', path: '/help' },
    ],
  };

  const common = [
    { id: 'act-tour', label: 'How does this work? (Role Runthrough)', group: 'Help', keywords: 'how does this work runthrough tour walkthrough guide onboarding steps tutorial', action: 'tour' },
    { id: 'act-ideas', label: 'Improve App: Give Feedback (Voice / Text)', group: 'Help', keywords: 'improve app give feedback voice typing mic ideas suggestions bug', action: 'ideas' },
    { id: 'act-profile', label: 'My Profile, Icon & Password', group: 'Account', keywords: 'profile password mobile icon camera', action: 'profile' },
    { id: 'act-settings', label: 'Settings & Language (EN / HI / KN)', group: 'Account', keywords: 'settings language hindi kannada theme dark light session', action: 'settings' },
  ];

  return [...(baseByRole[role] || [{ id: 'def-forms', label: 'Forms & Vault', group: 'Vault', keywords: 'forms', path: '/forms' }, { id: 'def-help', label: 'Quick Help Guide', group: 'Help', keywords: 'help', path: '/help' }]), ...common];
}

// ============================================================================
// DECLUTTERED WORKFLOW LAUNCHER TILES (PER ROLE)
// Landing shows only simple basic tiles guiding directly to the desired flow.
// ============================================================================
export function getRoleWorkflowTiles(viewRole) {
  const role = String(viewRole || '').trim();
  const byRole = {
    SUPERADMIN: [
      { id: 'tile-sa-exec', title: 'Leadership & Agency Head', desc: 'Provision Agency Head, Executive Director, and Board Chair credentials.', ico: 'shield', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'exec' },
      { id: 'tile-sa-ctrl', title: 'Controls & Gates', desc: 'Agency Head capability switches and role access gates.', ico: 'settings', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'controls' },
      { id: 'tile-sa-users', title: 'Users & Logins', desc: 'Staff directory, account status, and login history.', ico: 'users', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'users' },
      { id: 'tile-sa-gov', title: 'Agency Config & Audit', desc: 'Branding, rates, delivery areas, and audit log.', ico: 'fileText', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'governance' },
      { id: 'tile-sa-handover', title: 'Handing / Taking Over', desc: 'Formal charge transfer and handover records.', ico: 'checkSquare', path: '/handover' },
      { id: 'tile-sa-help', title: 'Quick Help', desc: 'Role workflows and operational reference.', ico: 'book', path: '/help' },
    ],
    EXECUTIVE_DIRECTOR: [
      { id: 'tile-exec-ov', title: 'Executive Overview', desc: 'Agency strength, stock, sales, and compliance summary.', ico: 'dashboard', path: '/executive' },
      { id: 'tile-exec-ho', title: 'Handing / Taking Over', desc: 'Review formal charge handover records.', ico: 'fileText', path: '/handover' },
      { id: 'tile-exec-help', title: 'Quick Help', desc: 'Portal guide and operational flowcharts.', ico: 'book', path: '/help' },
    ],
    BOARD_CHAIR: [
      { id: 'tile-chr-ov', title: 'Executive Overview', desc: 'Agency strength, stock, sales, and compliance summary.', ico: 'dashboard', path: '/executive' },
      { id: 'tile-chr-ho', title: 'Handing / Taking Over', desc: 'Review formal charge handover records.', ico: 'fileText', path: '/handover' },
      { id: 'tile-chr-help', title: 'Quick Help', desc: 'Portal guide and operational flowcharts.', ico: 'book', path: '/help' },
    ],
    AGENCY_HEAD: [
      { id: 'tile-head-digest', title: 'Command Digest', desc: 'Read-only strength, delivery, stock, and sales brief.', ico: 'shield', path: '/head', tabKey: 'vitaran_head_tab', tab: 'digest' },
      { id: 'tile-head-stats', title: 'Historical Stats', desc: 'Attendance curve, East/West load, and monthly sales.', ico: 'truck', path: '/head', tabKey: 'vitaran_head_tab', tab: 'stats' },
      { id: 'tile-head-exp', title: 'Expense Sanctions', desc: 'Sanction <=₹5,000 or recommend >₹5,000 to Board Chair.', ico: 'calculator', path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', subKey: 'vitaran_head_dsub', sub: 'expenses' },
      { id: 'tile-head-dir', title: 'Directives & Checks', desc: 'Issue Manager directives and log surprise checks.', ico: 'clipboard', path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', subKey: 'vitaran_head_dsub', sub: 'directives' },
      { id: 'tile-head-month', title: 'Month-End Countersign', desc: 'Attendance muster and EOD stock batch sign-offs.', ico: 'warehouse', path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', subKey: 'vitaran_head_dsub', sub: 'monthend' },
      { id: 'tile-head-ho', title: 'Handing / Taking Over', desc: 'Charge handover register and checklists.', ico: 'fileText', path: '/handover' },
    ],
    OPS_MANAGER: [
      { id: 'tile-mgr-reports', title: 'Daily Reports & Stack', desc: 'Morning/Evening reports and 6-doc EOD stack.', ico: 'fileText', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'stack', subKey: 'vitaran_mgr_ssub', sub: 'stack_summary' },
      { id: 'tile-mgr-trips', title: 'Trip Corroboration', desc: '4-way check across billing, godown, driver, and POS.', ico: 'truck', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'stack', subKey: 'vitaran_mgr_ssub', sub: 'trips' },
      { id: 'tile-mgr-eod', title: 'EOD Stock & DSS', desc: 'Physical stock lock, 2-page DSS, and expenses.', ico: 'calculator', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'eod_dss', subKey: 'vitaran_mgr_esub', sub: 'stock' },
      { id: 'tile-mgr-team', title: 'Team & Attendance', desc: 'Daily muster, task delegation, and staff onboarding.', ico: 'users', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'team', subKey: 'vitaran_mgr_tsub', sub: 'attendance' },
      { id: 'tile-mgr-comp', title: 'Safety & Audits', desc: 'Godown checks, statutory renewals, and IOCL audits.', ico: 'shield', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'compliance' },
      { id: 'tile-mgr-forms', title: 'Print Vault & Logbook', desc: 'Supervisor print queue, templates, and registers.', ico: 'folderCheck', path: '/forms' },
    ],
    SHIFT_SUPERVISOR: [
      { id: 'tile-sup-queue', title: 'Print & Filing Queue', desc: 'Print finalized registers and clear filing backlog.', ico: 'printer', path: '/forms', tabKey: 'vitaran_forms_tab', tab: 'queue' },
      { id: 'tile-sup-gdn', title: 'Godown Operations', desc: 'Gate Out, Gate In, plant receipts, and safety checks.', ico: 'warehouse', path: '/godown' },
      { id: 'tile-sup-log', title: 'Vehicle Logbook', desc: 'Odometer logs, fuel records, and vehicle compliance.', ico: 'truck', path: '/logbook' },
      { id: 'tile-sup-ho', title: 'Handing / Taking Over', desc: 'Charge handover register and checklists.', ico: 'fileText', path: '/handover' },
      { id: 'tile-sup-tpl', title: 'Blank A4 Forms', desc: 'Standard IOCL templates and format approvals.', ico: 'folderCheck', path: '/forms', tabKey: 'vitaran_forms_tab', tab: 'templates' },
      { id: 'tile-sup-trn', title: 'Training & SOP', desc: 'Supervised training checklists and knowledge checks.', ico: 'book', path: '/training' },
    ],
    BILLING_CLERK: [
      { id: 'tile-bill-morn', title: 'Morning Dispatch', desc: 'Create vehicle loads and issue delivery invoices.', ico: 'receipt', path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'morning' },
      { id: 'tile-bill-eve', title: 'Evening Tally & DSS', desc: 'Reconcile cashless UPI/POS and submit DSS Stage 1.', ico: 'calculator', path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'evening' },
      { id: 'tile-bill-cred', title: 'LGS Credit Sales', desc: 'Track corporate and domestic 5-day credit SLA.', ico: 'clock', path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'credit' },
      { id: 'tile-bill-forms', title: 'Forms & Training', desc: 'Undertakings, SOP guides, and SDMS training.', ico: 'folderCheck', path: '/forms' },
    ],
    ACCOUNTS: [
      { id: 'tile-acct-dss', title: 'Daily Sales (DSS)', desc: 'Verify Stage 2 sales and bank settlement.', ico: 'calculator', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'dss' },
      { id: 'tile-acct-pad', title: 'PAD Ledger', desc: 'Monitor IOCL advance balance and stock debits.', ico: 'zap', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'pad' },
      { id: 'tile-acct-cred', title: 'Credit 5-Day SLA', desc: 'Settle LGS and plant credit UTR entries.', ico: 'clock', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'credits' },
      { id: 'tile-acct-exp', title: 'Expenses & Imprest', desc: 'Cross-verify bills, cheques, and cash advance.', ico: 'receipt', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'expenses' },
      { id: 'tile-acct-forms', title: 'Accounts Forms', desc: 'Standard undertakings and compliance templates.', ico: 'folderCheck', path: '/forms' },
    ],
    GODOWN_KEEPER: [
      { id: 'tile-gdn-out', title: 'Gate Out Dispatch', desc: 'Issue filled cylinders and verify vehicle loading.', ico: 'godownOut', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'out' },
      { id: 'tile-gdn-in', title: 'Gate In Return', desc: 'Verify returning empty, filled, and defective cylinders.', ico: 'godownIn', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'in' },
      { id: 'tile-gdn-stk', title: 'Stock & Plant Receipt', desc: 'Log IOCL plant trucks, SQC, and EOD stock count.', ico: 'warehouse', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'stock' },
      { id: 'tile-gdn-safe', title: 'Safety Checklists', desc: 'Daily and weekly godown fire and leak checks.', ico: 'shield', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'safety' },
      { id: 'tile-gdn-forms', title: 'Godown Registers', desc: 'Printable stock registers and SQC forms.', ico: 'folderCheck', path: '/forms' },
    ],
    DRIVER: [
      { id: 'tile-drv-start', title: 'Start Trip', desc: 'Complete 10-point safety check and record start odo.', ico: 'truck', path: '/driver', tabKey: 'vitaran_drv_tab', tab: 'start' },
      { id: 'tile-drv-close', title: 'Close Trip', desc: 'Confirm deliveries, rejections, and closing odo.', ico: 'checkSquare', path: '/driver', tabKey: 'vitaran_drv_tab', tab: 'close' },
      { id: 'tile-drv-log', title: 'Vehicle Logbook', desc: 'View trip history, fuel entries, and PUC status.', ico: 'book', path: '/logbook' },
      { id: 'tile-drv-rep', title: 'Repairs & Forms', desc: 'Log vehicle service bills and driver checklists.', ico: 'wrench', path: '/driver', tabKey: 'vitaran_drv_tab', tab: 'repair' },
    ],
    CO_DRIVER: [
      { id: 'tile-cdrv-trip', title: 'Delivery Trip', desc: 'Start trip safety check and delivery updates.', ico: 'truck', path: '/driver' },
      { id: 'tile-cdrv-log', title: 'Vehicle Logbook', desc: 'Trip odometer history and vehicle status.', ico: 'book', path: '/logbook' },
      { id: 'tile-cdrv-forms', title: 'Checklists & Help', desc: 'Driver forms and quick delivery guide.', ico: 'folderCheck', path: '/forms' },
    ],
    MECHANIC: [
      { id: 'tile-mech-forms', title: '1906 & SQC Forms', desc: 'Leak response logs and safety compliance forms.', ico: 'wrench', path: '/forms' },
      { id: 'tile-mech-trn', title: 'Safety Training', desc: 'HSSC refresher and SOP knowledge checks.', ico: 'shield', path: '/training' },
      { id: 'tile-mech-help', title: 'Quick Help', desc: 'Operational reference and emergency procedures.', ico: 'book', path: '/help' },
    ],
  };
  return byRole[role] || [
    { id: 'tile-def-forms', title: 'Forms & Vault', desc: 'Access agency registers and templates.', ico: 'folderCheck', path: '/forms' },
    { id: 'tile-def-help', title: 'Quick Help', desc: 'Guides and workflow overview.', ico: 'book', path: '/help' },
  ];
}

// ============================================================================
// DAILY IOCL BEST-PRACTICE SURPRISE CHECKS (MANAGER & SUPERVISOR DOMAINS)
// Agency Head approves 1 of 3 daily auto-generated checks per domain; each sends EOD.
// ============================================================================
export const SURPRISE_CHECK_CATALOG = {
  MANAGER: {
    bucketA: [
      {
        code: 'MGR_LEAK_REG_SHOWROOM',
        domain: 'MANAGER',
        category: 'Leakage & Hose Safety',
        title: 'Showroom Regulator & Suraksha LPG Hose Valve Leak Sample Check',
        metricLabel: 'Assemblies Checked',
        instructions: 'Test sample DPRs & showroom demo assembly with soap solution and verify Suraksha rubber tube batch/expiry.',
      },
      {
        code: 'MGR_1906_LEAK_KIT',
        domain: 'MANAGER',
        category: 'Leakage & 1906 Readiness',
        title: '1906 Emergency Gas Leak Response Kit & Mechanic Readiness Check',
        metricLabel: 'Kits / Tools Checked',
        instructions: 'Inspect mechanic leak-attend tool bag, soap solution bottle, dummy cap, O-rings, and 1906 logbook readiness.',
      },
    ],
    bucketB: [
      {
        code: 'MGR_RANDOM_VEH_WEIGHT',
        domain: 'MANAGER',
        category: 'Random Weight & Seal',
        title: 'Random Delivery Vehicle Cylinder Weight (±150g) & PVC Seal Check',
        metricLabel: 'Cylinders Weighed',
        instructions: 'Pick any departing delivery 3-wheeler and verify random sample cylinders against Tare+Net ±150g & intact PVC seal.',
      },
      {
        code: 'MGR_SURAKSHA_TUBE_COUNT',
        domain: 'MANAGER',
        category: 'Rubber Tube Control',
        title: 'Count Suraksha Rubber Tubes & Verify 5-Year Replacement Slips',
        metricLabel: 'Rubber Tubes Counted',
        instructions: 'Count showroom physical Suraksha LPG rubber hose stock against ledger and check customer replacement tracking slips.',
      },
    ],
    bucketC: [
      {
        code: 'MGR_WEIGH_SCALE_ACCURACY',
        domain: 'MANAGER',
        category: 'Metrology Compliance',
        title: 'Portable Delivery Scale Zero-Error & Legal Metrology Stamp Check',
        metricLabel: 'Scales Verified',
        instructions: 'Check zero calibration with standard test weight on delivery vehicle hanging/portable scales & valid Legal Metrology seal.',
      },
      {
        code: 'MGR_CASHLESS_MEMO_SPOT',
        domain: 'MANAGER',
        category: 'IOCL Delivery Audit',
        title: 'Random 5 Cash Memos & Cashless UPI/POS Slip Cross-Check',
        metricLabel: 'Memos Audited',
        instructions: 'Pick 5 closed delivery memos at random and cross-verify exact rupee amount with POS/UPI batch & consumer signature.',
      },
    ],
  },
  SUPERVISOR: {
    bucketA: [
      {
        code: 'SUP_VALVE_ORING_LEAK',
        domain: 'SUPERVISOR',
        category: 'Godown Leakage Check',
        title: 'Godown Filled Bay Random 5-Cylinder Valve & O-Ring Soap Leak Check',
        metricLabel: 'Cylinders Leak-Tested',
        instructions: 'Soap-test neck valve pin and rubber O-ring on 5 random filled cylinders across stacks before morning loading.',
      },
      {
        code: 'SUP_DEFECTIVE_BAY_ISO',
        domain: 'SUPERVISOR',
        category: 'Leaky Cylinder Control',
        title: 'Defective / Leaky Cylinder Bay Segregation & Safety Cap Check',
        metricLabel: 'Defective Cyl Inspected',
        instructions: 'Verify all defective/leaking cylinders have tight safety caps, sit inside demarcated Defective Bay, and match ERV count.',
      },
    ],
    bucketB: [
      {
        code: 'SUP_RANDOM_CYL_WEIGHT',
        domain: 'SUPERVISOR',
        category: 'Random Weight Check',
        title: 'Godown Random 5-Cylinder Weight Check (14.2 / 19 / 5 kg on Platform Scale)',
        metricLabel: 'Cylinders Weighed',
        instructions: 'Select 5 random cylinders from filled lot, check platform scale zero, and record gross vs (tare + net) variance.',
      },
      {
        code: 'SUP_RUBBER_TUBE_STOCK',
        domain: 'SUPERVISOR',
        category: 'Rubber Tube Count',
        title: 'Count Rubber Tubes (Suraksha Hoses) & DPRs in Godown Store Bin',
        metricLabel: 'Rubber Tubes Counted',
        instructions: 'Physically count Suraksha rubber tubes & spare regulators in godown store bin and inspect packaging/expiry dates.',
      },
      {
        code: 'SUP_SPARK_EXTINGUISHER',
        domain: 'SUPERVISOR',
        category: 'OISD-144 Fire Safety',
        title: 'Delivery 3-Wheeler Spark Arrestor & DCP Fire Extinguisher Spot Check',
        metricLabel: 'Vehicles / DCP Checked',
        instructions: 'Inspect exhaust spark arrestors on bay vehicles plus pressure gauge (green zone) & nozzles on yard 9kg DCP extinguishers.',
      },
      {
        code: 'SUP_FLAMEPROOF_EARTHING',
        domain: 'SUPERVISOR',
        category: 'OISD-144 Electrical',
        title: 'Godown Flameproof Fittings, Earthing Strip & No-Ignition Perimeter Check',
        metricLabel: 'Points Inspected',
        instructions: 'Check clean earthing contacts, intact flameproof bulkhead glasses, ventilator clear air-flow, and zero dry grass/ignition risk.',
      },
    ],
    bucketC: [
      {
        code: 'SUP_IT_LEAST_PRIV_SDMS',
        domain: 'SUPERVISOR',
        category: 'IT Security & Least Privilege',
        title: 'IT Security: Billing/Sales PC User & IOCL/SDMS Lower-Privilege Profile Audit',
        metricLabel: 'PCs / Profiles Audited',
        instructions: 'Confirm billing/sales PCs use non-admin local user login & lower-privilege IOCL/SDMS profiles only (zero shared admin passwords; match PC serial no).',
      },
      {
        code: 'SUP_IT_PC_LOGS_USB',
        domain: 'SUPERVISOR',
        category: 'IT Security & Computer Logs',
        title: 'IT Security: Computer Event Logs, User Creation & Antivirus/USB Check',
        metricLabel: 'Computers Audited',
        instructions: 'Inspect Windows/PC login & local user-creation logs, verify zero rogue accounts, updated antivirus, screen lock, and blocked unauthorized USB drives.',
      },
      {
        code: 'SUP_CCTV_UPKEEP_RECORDING',
        domain: 'SUPERVISOR',
        category: 'CCTV Upkeep & Recording',
        title: 'CCTV Upkeep: Godown, Gate & Counter Live Feed, 30-Day DVR Retention & Night Vision',
        metricLabel: 'Cameras Verified',
        instructions: 'Verify all Godown, Gate, and Billing Counter CCTV feeds are online, lenses/angles clean, IR night-vision working, and DVR retains >= 30 days playback.',
      },
      {
        code: 'SUP_IT_CCTV_UPS_BACKUP',
        domain: 'SUPERVISOR',
        category: 'IT & CCTV Power/Backup',
        title: 'IT & CCTV Health: UPS Battery Backup Test, DVR Time Sync & Access Lock',
        metricLabel: 'Units Tested',
        instructions: 'Check DVR/NVR IST clock accuracy, UPS backup hold time for CCTV + billing PC, locked DVR cabinet, and surge protection.',
      },
    ],
  },
};

export function generateDailySurpriseCandidates(dateStr, domain) {
  const domKey = String(domain || 'MANAGER').toUpperCase() === 'SUPERVISOR' ? 'SUPERVISOR' : 'MANAGER';
  const pool = SURPRISE_CHECK_CATALOG[domKey];
  const digits = String(dateStr || '2026-01-01').replace(/\D+/g, '');
  let seed = 0;
  for (let i = 0; i < digits.length; i += 1) {
    seed = (seed * 31 + digits.charCodeAt(i) + (domKey === 'SUPERVISOR' ? 7 : 3)) >>> 0;
  }
  const pick = (arr, offset) => arr[(seed + offset) % arr.length];
  return [
    { ...pick(pool.bucketA, 0) },
    { ...pick(pool.bucketB, 1) },
    { ...pick(pool.bucketC, 2) },
  ];
}

export const EMPLOYEE_TRAINING_TYPES = {
  SAFETY_LEAKAGE: 'Leakage & Valve Safety Drill',
  FIRE_MOCK_DRILL: 'OISD-144 Fire Extinguisher Mock Drill',
  HSSC_RPL: 'HSSC / NCVET RPL Refresher',
  SOP_REFRESHER: 'IOCL MDG Delivery & Cashless SOP',
  DEFENSIVE_DRIVING: 'Defensive Driving & CMV Hazardous Rules',
};

export const EMPLOYEE_TRAINING_PRESETS = [
  'Suraksha Hose & Valve O-Ring Leak Test Drill',
  'Random Weight Scale & PVC Seal Verification',
  'OISD-144 Fire Extinguisher & 1906 Emergency Mock Drill',
  'Cashless Delivery, UPI/POS & Zero-Cash Variance SOP',
  'HSSC-NCVET RPL Pre-Assessment Refresher',
];

export const IT_SECURITY_LOG_TYPES = {
  PC_USER_CREATION: 'Computer Local User Creation (Non-Admin)',
  IOCL_SDMS_LOW_PRIV_PROFILE: 'IOCL / SDMS Lower-Privilege Billing/Sales Profile',
  COMPUTER_LOG_AUDIT: 'Computer Login & Event Log Inspection',
  USB_AV_HYGIENE: 'Antivirus, Password & USB Port Hygiene Check',
  ACCESS_REVOCATION: 'Transferred / Archived Staff Access Revocation',
};

export const LOW_STOCK_REORDER_THRESHOLD = 200;

export const AGENCY_DEPARTMENTS = [
  { key: 'MANAGER', label: 'Manager', short: 'Manager', roles: ['OPS_MANAGER'], color: '#15803D', defaultOnboardRole: 'OPS_MANAGER', handoverLevel: 'MANAGER' },
  { key: 'SUPERVISOR', label: 'Supervisor', short: 'Sup', roles: ['SHIFT_SUPERVISOR'], color: '#047857', defaultOnboardRole: 'SHIFT_SUPERVISOR', handoverLevel: 'Supervisor' },
  { key: 'ACCOUNTS', label: 'Accounts', short: 'Accts', roles: ['ACCOUNTS'], color: '#0F766E', defaultOnboardRole: 'ACCOUNTS', handoverLevel: null },
  { key: 'BILLING', label: 'Billing', short: 'Billing', roles: ['BILLING_CLERK'], color: '#0B57D0', defaultOnboardRole: 'BILLING_CLERK', handoverLevel: null },
  { key: 'GODOWN', label: 'Godown', short: 'Godown', roles: ['GODOWN_KEEPER'], color: '#6D28D9', defaultOnboardRole: 'GODOWN_KEEPER', handoverLevel: null },
  { key: 'DELIVERY', label: 'Driver / Delivery / Mechanic', short: 'Deliv/Mech', roles: ['DRIVER', 'CO_DRIVER', 'MECHANIC'], color: '#D97706', defaultOnboardRole: 'DRIVER', handoverLevel: null },
];

export function resolveDepartmentKeyForRole(role) {
  const clean = String(role || '').trim().toUpperCase();
  if (!clean) return null;
  for (const d of AGENCY_DEPARTMENTS) {
    if (d.roles.includes(clean)) return d.key;
  }
  return null;
}

export function evaluateDepartmentCoverage({
  staff = [],
  attendanceSummary = [],
  attendanceRecords = [],
  staffState = null,
  secondaryAssignments = {},
  handoverCases = [],
  today = '',
  viewerRole = '',
} = {}) {
  const todayStr = String(today || '').slice(0, 10) || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const activeOps = (staff || []).filter(
    (s) => s && s.is_active !== false && s.active !== false && !['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD'].includes(s.role)
  );

  // Determine absent user IDs for today
  const statusByUser = new Map();
  if (Array.isArray(staffState)) {
    staffState.forEach((row) => {
      if (!row?.userId) return;
      const st = String(row.status || '').toUpperCase();
      statusByUser.set(row.userId, st.includes('ABSENT') ? 'ABSENT' : st.includes('LATE') ? 'PRESENT_LATE' : st.includes('PRESENT') ? 'PRESENT' : 'UNMARKED');
    });
  } else {
    (attendanceRecords || []).forEach((r) => {
      const dt = String(r.attendance_date || '').slice(0, 10);
      if (r.user_id && (!todayStr || dt === todayStr)) {
        statusByUser.set(r.user_id, String(r.status || '').toUpperCase());
      }
    });
    (attendanceSummary || []).forEach((r) => {
      if (r?.user_id && r.statusOnDate && !statusByUser.has(r.user_id)) {
        statusByUser.set(r.user_id, String(r.statusOnDate).toUpperCase());
      }
    });
  }

  const isUserOnDuty = (u) => {
    if (!u || u.is_active === false || u.active === false) return false;
    return statusByUser.get(u.user_id) !== 'ABSENT';
  };

  // Build map of any active/completed handover cases by handover_level
  const activeHandoverByLevel = new Map();
  (handoverCases || []).forEach((hc) => {
    const lvl = String(hc?.handover_level || '').toUpperCase();
    if (!lvl) return;
    const st = String(hc?.status || '').toUpperCase();
    if (st === 'CANCELLED') return;
    if (!activeHandoverByLevel.has(lvl)) activeHandoverByLevel.set(lvl, hc);
  });

  const scopedDepts =
    String(viewerRole || '').toUpperCase() === 'SHIFT_SUPERVISOR'
      ? AGENCY_DEPARTMENTS.filter((d) => d.key !== 'MANAGER')
      : AGENCY_DEPARTMENTS;

  const departments = scopedDepts.map((dept) => {
    const primaryStaff = activeOps.filter((s) => dept.roles.includes(s.pay_role || s.role));
    const onDutyPrimary = primaryStaff.filter(isUserOnDuty);
    const absentPrimary = primaryStaff.filter((s) => !isUserOnDuty(s));

    const coveredMap = new Map();
    const pushCover = (u, mode, extra = {}) => {
      if (!u?.user_id || coveredMap.has(u.user_id)) return;
      coveredMap.set(u.user_id, {
        userId: u.user_id,
        name: u.full_name || 'Staff',
        role: u.pay_role || u.role,
        roleLabel: ROLE_META[u.pay_role || u.role]?.short || u.pay_role || u.role,
        mode,
        ...extra,
      });
    };

    onDutyPrimary.forEach((u) => pushCover(u, 'PRIMARY'));

    // Handover / Taken Over check for command/supervisory or explicitly handed-over posts
    let handedOverTakenOver = false;
    let handoverRef = null;
    if (dept.handoverLevel && activeHandoverByLevel.has(dept.handoverLevel)) {
      const hc = activeHandoverByLevel.get(dept.handoverLevel);
      handoverRef = hc.handover_ref_no || hc.case_id || null;
      const incoming = hc.incoming_user_id ? activeOps.find((s) => s.user_id === hc.incoming_user_id) : null;
      const outgoing = hc.outgoing_user_id ? activeOps.find((s) => s.user_id === hc.outgoing_user_id) : null;
      const activeHolder = (incoming && isUserOnDuty(incoming) ? incoming : null) || (outgoing && isUserOnDuty(outgoing) ? outgoing : null);
      if (activeHolder) {
        handedOverTakenOver = true;
        if (!coveredMap.has(activeHolder.user_id)) {
          pushCover(activeHolder, 'HANDOVER', { refNo: handoverRef });
        } else {
          const cur = coveredMap.get(activeHolder.user_id);
          cur.mode = 'HANDOVER';
          cur.refNo = handoverRef;
        }
      }
    }

    // Secondary assignments: forced UI selection, daily_role_override_role for today, active_roles multi-role, or staffState morning role assignment
    const forcedEntry = secondaryAssignments?.[dept.key];
    if (forcedEntry?.userId) {
      const u = activeOps.find((s) => s.user_id === forcedEntry.userId && isUserOnDuty(s));
      if (u) pushCover(u, 'SECONDARY', { assignedRoleKey: forcedEntry.roleKey || dept.defaultOnboardRole });
    }

    activeOps.forEach((s) => {
      if (!isUserOnDuty(s) || coveredMap.has(s.user_id)) return;
      const hasDailyOverride = s.daily_role_override_date === todayStr && dept.roles.includes(s.daily_role_override_role);
      const hasActiveMulti = Array.isArray(s.active_roles) && s.active_roles.some((r) => dept.roles.includes(r));
      const modalRow = Array.isArray(staffState) ? staffState.find((sr) => sr.userId === s.user_id) : null;
      const modalMappedDept = modalRow && modalRow.status !== 'Absent'
        ? resolveDepartmentKeyForRole(
            Object.keys(ROLE_META).find((rk) => ROLE_META[rk]?.label === modalRow.assignedRole || ROLE_META[rk]?.short === modalRow.assignedRole) ||
              (modalRow.assignedRole === 'Manager' ? 'OPS_MANAGER' : modalRow.assignedRole === 'Supervisor' ? 'SHIFT_SUPERVISOR' : '')
          )
        : null;
      if (hasDailyOverride || hasActiveMulti || modalMappedDept === dept.key) {
        pushCover(s, 'SECONDARY', { assignedRoleKey: s.daily_role_override_role || dept.defaultOnboardRole });
      }
    });

    const coveredBy = Array.from(coveredMap.values());
    const hasHandover = coveredBy.some((c) => c.mode === 'HANDOVER') || (handedOverTakenOver && coveredBy.length > 0);
    const hasSecondary = coveredBy.some((c) => c.mode === 'SECONDARY');
    const isVacant = coveredBy.length === 0;
    const status = isVacant
      ? primaryStaff.length === 0
        ? 'VACANT_NO_STAFF'
        : 'VACANT_PRIMARY_ABSENT'
      : hasHandover
      ? 'HANDOVER_COVERED'
      : onDutyPrimary.length > 0
      ? 'PRIMARY_ON_DUTY'
      : 'SECONDARY_COVERED';

    return {
      ...dept,
      primaryStaff,
      onDutyPrimary,
      absentPrimary,
      coveredBy,
      handedOverTakenOver,
      handoverRef,
      hasSecondary,
      isVacant,
      status,
    };
  });

  const vacantDepartments = departments.filter((d) => d.isVacant);
  return {
    departments,
    vacantDepartments,
    allCovered: vacantDepartments.length === 0,
    totalDepts: departments.length,
    coveredCount: departments.length - vacantDepartments.length,
  };
}
