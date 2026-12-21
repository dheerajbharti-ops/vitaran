// ============================================================================
// INTERACTIVE ROLE-BASED GUIDED RUNTHROUGH ENGINE (TASTE-SKILL SPOTLIGHT)
// 4-panel darkout scrim (100% natively clickable cutout) + tooltip notification
// Triggers automatically on first login (per user + role) & via Help > Runthrough
// ============================================================================
import { ROLE_META, getActiveViewRole } from '../data/areas.js';
import { escapeHtml } from '../lib/crypto.js';
import { deepLinkTo } from './flowKit.js';
import { icon } from './icons.js';

const ACTIVE_SESSION_KEY = 'vitaran_tour_active_v1';
const SESSION_DISMISSED_KEY = 'vitaran_tour_dismissed_session_v1';
const SEEN_LOCAL_PREFIX = 'vitaran_tour_seen_v1:';

const ROLE_PRACTICE_FLOWS = {
  BILLING_CLERK: [
    {
      taskId: 'bill_memo_out',
      menuPath: '/billing',
      menuLabel: 'Billing',
      tabKey: 'vitaran_bill_tab',
      tab: 'morning',
      title: 'Step 1 · Log Morning SDMS Cash Memos',
      actionSummary: 'Click Billing in Menu → open Morning Dispatch → log 14.2 kg Cash Memos to unlock Godown Gate Out.',
      scenarioTitle: 'Dummy Scenario: East Pocket Batch-1 Dispatch',
      fields: [
        { label: 'Vehicle & Zone', dummyValue: 'Example: 3W Tempo · East Pocket A', hint: 'Assign route & pockets' },
        { label: '14.2kg SDMS Memos', dummyValue: 'Example: 28 Cylinders (Domestic)', hint: 'Auto-calculates gross value' },
        { label: 'Settlement Policy', dummyValue: '100% Cashless (₹0 Cash)', hint: 'UPI / POS / Prepaid only' },
      ],
      nextDeskFeed: 'Godown Bay Gate Out',
    },
    {
      taskId: 'bill_gate_in',
      menuPath: '/billing',
      menuLabel: 'Billing',
      tabKey: 'vitaran_bill_tab',
      tab: 'evening',
      title: 'Step 2 · Evening Tally & DSS Stage 1',
      actionSummary: 'After Driver closes trip, record Gate In payment split & push Cashless DSS Stage 1 to Accounts.',
      scenarioTitle: 'Dummy Scenario: Return Cashless Settlement',
      fields: [
        { label: 'IOCL UPI QR Total', dummyValue: 'Example: ₹14,500.00', hint: 'Match driver UPI scan log' },
        { label: 'POS Card + Prepaid', dummyValue: 'Example: POS ₹5,120 · Prepaid ₹4,264', hint: 'Zero physical cash accepted' },
        { label: 'Physical Cash Collected', dummyValue: '₹0.00 (Locked)', hint: 'Feeds Accounts DSS Stage 2' },
      ],
      nextDeskFeed: 'Accounts DSS Stage 2 Verification',
    },
  ],
  ACCOUNTS: [
    {
      taskId: 'acct_pad_check',
      menuPath: '/accounts',
      menuLabel: 'Accounts',
      tabKey: 'vitaran_acct_tab',
      tab: 'pad',
      title: 'Step 1 · IOCL PAD Floor & LGS Credit Check',
      actionSummary: 'Click Accounts in Menu → verify IOCL PAD balance stays >= ₹3,00,000 and check >5d LGS aging.',
      scenarioTitle: 'Dummy Scenario: Morning PAD & Credit Control',
      fields: [
        { label: 'PAD Tank Floor Rule', dummyValue: 'Alert triggers if < ₹3,00,000', hint: 'Escalates to Board Chair Strip' },
        { label: 'LGS Overdue Gate', dummyValue: 'Auto-flag unpaid > 5 days', hint: 'Manager supply hold until UPI' },
      ],
      nextDeskFeed: 'Manager & Board Chair Alert Strip',
    },
    {
      taskId: 'acct_cashless_dss',
      menuPath: '/accounts',
      menuLabel: 'Accounts',
      tabKey: 'vitaran_acct_tab',
      tab: 'dss',
      title: 'Step 2 · Verify 2-Page Cashless DSS (Stage 2)',
      actionSummary: 'Verify bank UPI, POS batch & SDMS prepaid against Billing Stage 1 and stamp Settlement Ref.',
      scenarioTitle: 'Dummy Scenario: EOD Bank & SDMS Match',
      fields: [
        { label: 'Bank UPI & POS Match', dummyValue: 'Example: Matched to Billing Stage 1', hint: 'Flag RED mismatch if off' },
        { label: 'Portal Settlement Ref', dummyValue: 'Example Ref: UTR-SAMPLE-01', hint: 'Mandatory bank reference' },
        { label: 'Physical Cash Audit', dummyValue: '₹0.00 Confirmed', hint: 'Unlocks Manager Countersign' },
      ],
      nextDeskFeed: 'Manager EOD Countersign & Print Queue',
    },
  ],
  GODOWN_KEEPER: [
    {
      taskId: 'gdn_opening_safety',
      menuPath: '/godown',
      menuLabel: 'Godown',
      tabKey: 'vitaran_gdn_tab',
      tab: 'safety',
      title: 'Step 1 · Daily PESO Safety Checklist & Opening Stock',
      actionSummary: 'Click Godown in Menu → complete PESO safety ticks & opening counts so Supervisor can verify.',
      scenarioTitle: 'Dummy Scenario: Morning Yard Safety & Opening',
      fields: [
        { label: 'Fire Extinguishers & Earthing', dummyValue: 'Green Pressure · Dry', hint: 'Stamps godown_ic_at' },
        { label: 'Opening 14.2 / 19 / 5kg', dummyValue: 'Verified Physical Stacks', hint: 'Unlocks morning dispatch' },
      ],
      nextDeskFeed: 'Supervisor Safety Verification',
    },
    {
      taskId: 'gdn_bay_out_in',
      menuPath: '/godown',
      menuLabel: 'Godown',
      tabKey: 'vitaran_gdn_tab',
      tab: 'out',
      title: 'Step 2 · Confirm Gate Out Cylinder Load',
      actionSummary: 'Select Billing’s queued vehicle memo, confirm 14.2kg loaded onto vehicle, and tap Confirm Gate Out.',
      scenarioTitle: 'Dummy Scenario: Bay Out Trip Dispatch',
      fields: [
        { label: 'Billing Linked Memo', dummyValue: 'Batch-1 Domestic 14.2kg', hint: 'Auto-queued from Billing' },
        { label: 'Physical Cylinders Loaded', dummyValue: '28 × 14.2kg Confirmed', hint: 'Stamps godown_out_at' },
      ],
      nextDeskFeed: 'Driver Start Trip Screen',
    },
    {
      taskId: 'gdn_blind_eod',
      menuPath: '/godown',
      menuLabel: 'Godown',
      tabKey: 'vitaran_gdn_tab',
      tab: 'in',
      title: 'Step 3 · Gate In Empties & Blind EOD Stock Count',
      actionSummary: 'Confirm returning empty/undelivered cylinders on Gate In, then enter Blind EOD physical stock.',
      scenarioTitle: 'Dummy Scenario: EOD Blind Physical Count',
      fields: [
        { label: 'Empties Returned at Bay', dummyValue: '28 Empty Cylinders Verified', hint: 'Stamps godown_in_at' },
        { label: 'Blind Physical Closing Count', dummyValue: 'Entered Blind (Book Hidden)', hint: 'Book revealed after Manager Auth' },
      ],
      nextDeskFeed: 'Manager EOD Stock Authentication',
    },
  ],
  DRIVER: [
    {
      taskId: 'drv_deliveries',
      menuPath: '/driver',
      menuLabel: 'Driver',
      tabKey: 'vitaran_drv_tab',
      tab: 'start',
      title: 'Step 1 · Start Trip & 10-Point Pre-Trip Check',
      actionSummary: 'Click Driver in Menu → confirm loaded 14.2kg count, tick pre-trip safety checks & log Start Odometer.',
      scenarioTitle: 'Dummy Scenario: Field Trip Dispatch Check',
      fields: [
        { label: '14.2kg Load Match', dummyValue: '28 Cylinders (Matches Bay)', hint: 'Must equal Godown load' },
        { label: 'Pre-Trip Safety & Odo', dummyValue: 'Brakes/Tyres OK · 12,450 km', hint: 'Stamps driver_started_at' },
        { label: 'Collection Rule', dummyValue: '100% Cashless (₹0 Cash)', hint: 'UPI / POS / Prepaid only' },
      ],
      nextDeskFeed: 'Live East/West Delivery Run',
    },
    {
      taskId: 'drv_close_logbook',
      menuPath: '/logbook',
      menuLabel: 'Logbook',
      tabKey: null,
      tab: null,
      title: 'Step 2 · Close Trip & 7-Section Vehicle Logbook',
      actionSummary: 'Click Logbook in Menu → close delivered/undelivered cylinder counts, closing odometer & 7-sec logbook.',
      scenarioTitle: 'Dummy Scenario: Trip Return & Logbook Close',
      fields: [
        { label: 'Delivered / Undelivered', dummyValue: '28 Delivered · 0 Undelivered', hint: 'Feeds Godown Gate In' },
        { label: 'Closing Odometer & Defects', dummyValue: '12,512 km · Zero Defects', hint: 'Generates A4 Logbook PDF' },
      ],
      nextDeskFeed: 'Godown Gate In & Billing Tally',
    },
  ],
  CO_DRIVER: [
    {
      taskId: 'drv_deliveries',
      menuPath: '/driver',
      menuLabel: 'Driver',
      tabKey: 'vitaran_drv_tab',
      tab: 'start',
      title: 'Step 1 · Assist Start Trip & Pre-Trip Safety Check',
      actionSummary: 'Click Driver in Menu → verify loaded 14.2kg cylinders & pre-trip safety ticks.',
      scenarioTitle: 'Dummy Scenario: Co-Driver Dispatch Check',
      fields: [
        { label: 'Load Verification', dummyValue: '28 × 14.2kg Matched', hint: 'Zero cash handling' },
        { label: 'Safety Ticks & Odo', dummyValue: 'All Pre-Trip Items Verified', hint: 'Unlocks field delivery' },
      ],
      nextDeskFeed: 'Active Delivery Run',
    },
    {
      taskId: 'drv_close_logbook',
      menuPath: '/logbook',
      menuLabel: 'Logbook',
      tabKey: null,
      tab: null,
      title: 'Step 2 · Return Empties & Close Vehicle Logbook',
      actionSummary: 'Click Logbook in Menu → confirm empty returns match delivered count & close 7-section logbook.',
      scenarioTitle: 'Dummy Scenario: Return Reconciliation',
      fields: [
        { label: 'Empty Cylinder Count', dummyValue: '28 Empties Verified', hint: 'Matches Godown Gate In' },
        { label: 'Route Mileage & Remarks', dummyValue: 'Completed Cashless Run', hint: 'Feeds 4-Way Corroboration' },
      ],
      nextDeskFeed: 'Godown Gate In & Billing Tally',
    },
  ],
  MECHANIC: [
    {
      taskId: 'mech_morning',
      menuPath: '/forms',
      menuLabel: 'Forms',
      tabKey: 'vitaran_forms_tab',
      tab: 'templates',
      title: 'Step 1 · Log 1906 Leak Register & SQC Fleet Checks',
      actionSummary: 'Click Forms in Menu → complete 1906 emergency response / SQC weight-check & vehicle defect logs.',
      scenarioTitle: 'Dummy Scenario: Fleet Safety & 1906 Log',
      fields: [
        { label: 'Spark Arrestor & Extinguisher', dummyValue: 'Checked & Serviceable', hint: 'PESO / IOCL safety rule' },
        { label: '1906 & SQC Template', dummyValue: 'Stage to Print Queue', hint: 'Feeds Supervisor archive' },
      ],
      nextDeskFeed: 'Supervisor Print Queue & Manager Compliance',
    },
  ],
  SHIFT_SUPERVISOR: [
    {
      taskId: 'sup_attendance_tasking',
      menuPath: '/forms',
      menuLabel: 'Forms',
      tabKey: 'vitaran_forms_tab',
      tab: 'office',
      title: 'Step 1 · Mark Attendance & 5-Dept Zero-Vacancy Cover',
      actionSummary: 'Click Forms in Menu → open Office Routine → mark staff muster & force secondary cover if anyone is absent.',
      scenarioTitle: 'Dummy Scenario: Morning Muster & Vacancy Check',
      fields: [
        { label: 'Daily Attendance Muster', dummyValue: 'PRESENT / LATE / ABSENT', hint: '1-tap toggle per staff' },
        { label: '5 Subordinate Depts', dummyValue: 'Assign Secondary if Vacant', hint: 'Unlocks Manager 10:30 AM Report' },
      ],
      nextDeskFeed: 'Manager 10:30 AM Report Gate',
    },
    {
      taskId: 'sup_vacancy_check',
      menuPath: '/godown',
      menuLabel: 'Godown',
      tabKey: 'vitaran_gdn_tab',
      tab: 'safety',
      title: 'Step 2 · Verify Godown Daily PESO Safety Checklist',
      actionSummary: 'Click Godown in Menu → inspect Godown I/C safety signoff & click Supervisor Verify.',
      scenarioTitle: 'Dummy Scenario: Supervisor Safety Countersign',
      fields: [
        { label: 'Godown I/C Signoff', dummyValue: 'godown_ic_at Logged', hint: 'Requires physical check' },
        { label: 'Supervisor Verification', dummyValue: 'Stamp sup_verified_at', hint: 'Ready for Manager Auth' },
      ],
      nextDeskFeed: 'Manager Safety Authentication',
    },
    {
      taskId: 'sup_eod_archive',
      menuPath: '/forms',
      menuLabel: 'Forms',
      tabKey: 'vitaran_forms_tab',
      tab: 'queue',
      title: 'Step 3 · Clear A4 Print Queue & PC/HDD EOD Archive',
      actionSummary: 'Click Forms in Menu → print all A4 statutory docs & upload PC/HDD EOD backup receipt.',
      scenarioTitle: 'Dummy Scenario: EOD Print & Archive Closure',
      fields: [
        { label: 'Print & Filing Queue', dummyValue: 'Mark A4 PDFs Printed & Filed', hint: 'Items >2d escalate to Manager' },
        { label: 'PC/HDD EOD Snapshot', dummyValue: 'Verify Daily Archive Hash', hint: 'Feeds 17:30 Evening Report' },
      ],
      nextDeskFeed: 'Manager 17:30 Evening Report -> Agency Head',
    },
  ],
  OPS_MANAGER: [
    {
      taskId: 'mgr_vacancy_gate',
      menuPath: '/manager',
      menuLabel: 'Manager',
      tabKey: 'vitaran_mgr_tab',
      tab: 'team',
      title: 'Step 1 · Clear 6-Dept Zero-Vacancy Gate & Attendance',
      actionSummary: 'Click Manager in Menu → verify all 6 departments hold primary, handover, or secondary cover before 10:30 AM.',
      scenarioTitle: 'Dummy Scenario: 6-Department Zero-Vacancy Gate',
      fields: [
        { label: 'Attendance Muster Approval', dummyValue: 'Approve Present / Late / Absent', hint: 'Locked prior to AM report' },
        { label: '6 Canonical Departments', dummyValue: 'Zero Vacant Slots Confirmed', hint: 'Force Secondary if needed' },
      ],
      nextDeskFeed: 'AM 10:30 Morning Report Unlock',
    },
    {
      taskId: 'mgr_am_report',
      menuPath: '/manager',
      menuLabel: 'Manager',
      tabKey: 'vitaran_mgr_tab',
      tab: 'stack',
      title: 'Step 2 · 4-Way Trip Tally & AM/PM Reports -> Agency Head',
      actionSummary: 'Reconcile Billing, Godown, Driver & Cashless UPI in Trip Tally and submit 10:30 AM / 17:30 PM reports to Agency Head.',
      scenarioTitle: 'Dummy Scenario: Daily Control Stack & Agency Head Report',
      fields: [
        { label: '4-Way Trip Corroboration', dummyValue: 'All Daily Trips Reconciled', hint: 'Zero in-flight trips at PM' },
        { label: 'Morning / Evening Report', dummyValue: 'Submit FM-MGR-AM / PM -> Agency Head', hint: 'Triggers Agency Head Command Brief' },
      ],
      nextDeskFeed: 'Agency Head Command Brief & Ack',
    },
    {
      taskId: 'mgr_eod_auth',
      menuPath: '/manager',
      menuLabel: 'Manager',
      tabKey: 'vitaran_mgr_tab',
      tab: 'eod_dss',
      title: 'Step 3 · Authenticate Blind EOD Stock & Cashless DSS',
      actionSummary: 'Verify Godown blind physical closing stock against book tally and countersign Accounts 100% Cashless DSS.',
      scenarioTitle: 'Dummy Scenario: EOD Stock Lock & DSS Countersign',
      fields: [
        { label: 'Blind Physical vs Book Stock', dummyValue: 'Authenticate EOD Lock', hint: 'Low-stock <200 alert if triggered' },
        { label: '100% Cashless DSS Signoff', dummyValue: 'Manager Countersigned (₹0 Cash)', hint: 'Unlocks Agency Head Countersign' },
      ],
      nextDeskFeed: 'Agency Head EOD & Month-End Countersign',
    },
  ],
};

export function hasPracticeFlowForRole(viewRole) {
  return Array.isArray(ROLE_PRACTICE_FLOWS[String(viewRole || '').trim()]);
}

export function getPracticeFlowStepsForRole(viewRole, startTaskId = null) {
  const role = String(viewRole || '').trim();
  const flows = ROLE_PRACTICE_FLOWS[role];
  if (!Array.isArray(flows) || flows.length === 0) return [];

  const steps = [];
  flows.forEach((f, idx) => {
    steps.push({
      id: `practice-menu-${f.taskId}-${idx}`,
      taskId: f.taskId,
      isMenuNavStep: true,
      highlightMenuPath: f.menuPath,
      menuBadgeText: `CLICK MENU: ${f.menuLabel}`,
      selector: `#vitaran-left-panel a[data-nav="${f.menuPath}"]`,
      fallbackSelector: `.mobile-nav-item[data-nav="${f.menuPath}"]`,
      targetRoute: f.menuPath,
      targetTabKey: f.tabKey || null,
      targetTab: f.tab || null,
      title: `Navigate Menu → ${f.menuLabel}`,
      body: `Tap "${f.menuLabel}" in the highlighted Navigation Menu to open ${f.title}.`,
      advanceOnClick: true,
      ctaHint: `Click the highlighted "${f.menuLabel}" menu item or tap "Click Menu & Open".`,
    });

    steps.push({
      id: `practice-fill-${f.taskId}-${idx}`,
      taskId: f.taskId,
      route: f.menuPath,
      tabKey: f.tabKey || null,
      tab: f.tab || null,
      selector: '#vitaran-page-content .card',
      fallbackSelector: '#vitaran-page-content',
      title: f.title,
      body: f.actionSummary,
      dummyScenario: {
        badge: 'PRACTICE DUMMY SCENARIO · NOT SAVED TO LIVE DB',
        scenarioTitle: f.scenarioTitle,
        fields: f.fields || [],
        nextDeskFeed: f.nextDeskFeed || 'Next Operational Desk',
      },
      advanceOnClick: false,
      ctaHint: 'Tap "Run Dummy Fill Step" to walk through filling this form cleanly.',
    });
  });

  if (startTaskId) {
    const foundIdx = steps.findIndex((s) => s.taskId === startTaskId);
    if (foundIdx > 0) {
      return [...steps.slice(foundIdx), ...steps.slice(0, foundIdx)];
    }
  }
  return steps;
}

const ROLE_RUNTHROUGH_CONFIG = {
  AGENCY_HEAD: {
    workflowChain: ['Morning Brief (Attendance · Vehicles · Stock)', 'Daily Approvals & Directives', 'Month-End Countersign (after Manager)'],
    workflowNote: 'Manager & clerks run daily desks; your inputs review, approve, direct, and countersign at month-end.',
    primaryTile: '#tile-head-today',
    primaryTileName: "Today's Approvals",
    primaryDesc: 'Links to Manager Reports Inbox, Expense Sanctions (≤ ₹5k / > ₹5k), Surprise Checks, and Directives.',
    formSelector: '#head-tab-body',
    whatToFill: [
      'Approvals & Inbox tab: Review Manager Morning/Evening reports and click Acknowledge or Sanction on pending vouchers.',
      'Surprise Checks tab: Pick 1 of 3 daily IOCL checks each for Manager and Supervisor.',
      'Directives & Strength tab: Click + Directive to task Manager (origin stays private from clerks).',
    ],
    hubRoute: '/head',
    hubTabKey: 'vitaran_head_tab',
    hubTab: 'today',
    hubSelector: '#vitaran-today-scoresheet',
    hubFallback: '#head-focus-hub',
    hubTitle: 'Your Morning Brief & Command Hub',
    hubBody: 'See Today’s Attendance (Absent in red), Vehicles (In/Out/Carrying), Godown Stock (OK/LOW → Demand chain), and Other Issues at a glance.',
    headsNote: 'Month-End Sign-Off unlocks automatically at month-end only after Manager signs first.',
  },
  OPS_MANAGER: {
    workflowChain: ['1. Approve Attendance & Gate Passes', '2. 10:30 Morning Report → Agency Head', '3. Trip Tally + EOD Stock & DSS Lock', '4. 17:30 Evening Report → Agency Head'],
    workflowNote: 'You link all daily clerks (Billing, Godown, Driver, Accounts) to Agency Head and can override any missed clerk entry.',
    primaryTile: '#tile-mgr-reports',
    primaryTileName: 'Daily Reports & Stack',
    primaryDesc: 'Links to 4 connected tabs: 1. Trip Tally, 2. Outside Refills, 3. Closing Stack, and 4. Reports & Checks.',
    formSelector: '#mgr-tab-body',
    whatToFill: [
      'Staff & Attendance: Use the 1-tap Present / Late / Absent toggle (or Mark All Present) before 10:30 AM.',
      '1. Trip Tally: Verify Billing vs Godown vs Driver vs Payment and click Approve.',
      '4. Reports & Checks: Submit Morning (10:30) and Evening (17:30) reports directly to Agency Head.',
    ],
    hubRoute: '/manager',
    hubTabKey: 'vitaran_mgr_tab',
    hubTab: 'stack',
    hubSelector: '.v-now-panel',
    hubFallback: '#mgr-focus-hub',
    hubTitle: 'Manager Hub: Live Priorities & All Desks',
    hubBody: 'Pending upstream items show at the top. Tap any Head button below for Trips, Stock & DSS, Staff & Attendance, Godown, or Compliance.',
    headsNote: 'If a clerk misses an entry, your override is automatically stamped "Recorded by Manager".',
  },
  SHIFT_SUPERVISOR: {
    workflowChain: ['1. Mark Attendance Muster → Manager', '2. Clear Print & Filing Queue', '3. Office Pre-Auth & IT Security → Evening Report'],
    workflowNote: 'Your Attendance feeds Manager’s 10:30 report; your Print Queue & Office Pre-Auth feed the 17:30 Evening Report.',
    primaryTile: '#tile-sup-queue',
    primaryTileName: 'Print & Filing Queue',
    primaryDesc: 'Links to staff A4 print requests, LGS credit follow-up, and EOD physical filing backlog.',
    formSelector: '#supervisor-print-queue-card',
    whatToFill: [
      'Print Queue: Click Print (A4) and Mark Printed & Filed (items >2d flag Manager automatically).',
      'Office Routine → 1. Attendance Muster: Flip Present / Late / Absent toggle for each staff member.',
      'Office Routine → 2. Pre-Auth & Filings: Tick the 3 statutory binder checks and click Authenticate.',
    ],
    hubRoute: '/forms',
    hubTabKey: 'vitaran_forms_tab',
    hubTab: 'queue',
    hubSelector: '.v-now-panel',
    hubFallback: '#forms-focus-hub',
    hubTitle: 'Supervisor Vault & Office Hub',
    hubBody: 'Switch cleanly between Print Queue, Blank A4 Forms, and Office Routine — or open Godown & Logbook from Menu.',
    headsNote: 'All secondary archive trackers stay tucked in disclosures until you need them.',
  },
  GODOWN_KEEPER: {
    workflowChain: ['1. Opening Stock & Plant Truck SQC', '2. Gate Out (14.2 kg Load → Driver)', '3. Gate In Returns & EOD Physical Count → Manager'],
    workflowNote: 'Billing’s Morning SDMS Memos unlock Gate Out; Driver’s Close Trip unlocks Gate In & EOD Stock.',
    primaryTile: '#tile-gdn-out',
    primaryTileName: 'Gate Out Dispatch',
    primaryDesc: 'Links to Morning 14.2 kg domestic loading per vehicle, which automatically feeds Driver’s Start Trip.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Select the departing vehicle pill (pre-linked to Billing’s SDMS Cash Memos).',
      'Confirm the 14.2 kg domestic cylinder count loaded onto the truck.',
      'Tap Confirm Gate Out — Driver can now start the trip and snap Start Odometer.',
    ],
    hubRoute: '/godown',
    hubTabKey: 'vitaran_gdn_tab',
    hubTab: 'out',
    hubSelector: '.v-now-panel',
    hubFallback: '#gdn-focus-hub',
    hubTitle: 'Godown Hub: Gate Out, Gate In & Stock',
    hubBody: 'Your active gate queue appears at the top. Use the Head buttons below for Gate Out, Blind Gate In, Plant Receipts, and Safety Checklists.',
    headsNote: 'Deliveries focus strictly on 14.2 kg domestic cylinders (zero commercial clutter).',
  },
  BILLING_CLERK: {
    workflowChain: ['1. Morning SDMS Cash Memos (14.2 kg) → Godown', '2. Evening Vehicle Payment Tally (UPI/POS)', '3. DSS Stage 1 → Accounts'],
    workflowNote: 'Your Morning SDMS Memos kick off Godown loading; your Evening Tally & DSS Stage 1 feed Accounts.',
    primaryTile: '#tile-bill-morn',
    primaryTileName: 'Morning Dispatch',
    primaryDesc: 'Links to the Morning SDMS Cash Memos form (14.2 kg domestic), creating today’s vehicle trip records.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Pick Vehicle & Delivery Areas (East/West pockets) for the morning run.',
      'Enter the 14.2 kg SDMS Cash Memo count printed (gross value auto-calculates).',
      'Click Log Morning SDMS Cash Memos — this immediately unlocks Godown Gate Out.',
    ],
    hubRoute: '/billing',
    hubTabKey: 'vitaran_bill_tab',
    hubTab: 'morning',
    hubSelector: '.v-now-panel',
    hubFallback: '#bill-focus-hub',
    hubTitle: 'Billing Hub: Morning Memos, Evening Tally & LGS',
    hubBody: 'Move cleanly from Morning SDMS Memos → Evening Step 1 Tally & Step 2 DSS Stage 1 → LGS 5-Day Credit Sales.',
    headsNote: '100% cashless workflow: UPI, POS, and Prepaid totals auto-pull into DSS Stage 1.',
  },
  ACCOUNTS: {
    workflowChain: ['1. Monitor PAD Balance (< ₹3L Alert)', '2. Verify DSS Stage 2 (after Billing Stage 1)', '3. Cross-Verify Expenses & 5-Day LGS Credits → Manager'],
    workflowNote: 'Billing’s DSS Stage 1 feeds your Stage 2 Bank Verification, which unlocks Manager’s EOD Countersign.',
    primaryTile: '#tile-acct-dss',
    primaryTileName: 'Daily Sales (DSS)',
    primaryDesc: 'Links to Stage 2 Bank & SDMS Settlement Verification against Billing’s Stage 1 figures.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Confirm Bank-verified IOCL UPI, POS Batch, and SDMS Prepaid totals against Billing.',
      'Enter the Portal Settlement Ref (or flag a RED mismatch if figures differ).',
      'Click Verify DSS Stage 2 — this unlocks Manager’s final EOD Countersignature.',
    ],
    hubRoute: '/accounts',
    hubTabKey: 'vitaran_acct_tab',
    hubTab: 'dss',
    hubSelector: '.v-now-panel',
    hubFallback: '#acct-focus-hub',
    hubTitle: 'Accounts Hub: DSS, PAD, Credits & Imprest',
    hubBody: 'Low PAD (< ₹3,00,000) or >5d LGS credit alerts surface right at the top. Tap any Head button for your focused ledger.',
    headsNote: 'PAD forms stay tucked in a disclosure once initiated so your ledger remains clean.',
  },
  DRIVER: {
    workflowChain: ['1. Start Trip (after Godown Gate Out)', '2. Deliver 14.2 kg (100% Cashless)', '3. Close Trip + End Odometer → Godown Gate In'],
    workflowNote: 'Godown’s Gate Out unlocks your Start Trip; your Close Trip unlocks Godown Gate In & Billing Tally.',
    primaryTile: '#tile-drv-start',
    primaryTileName: 'Start Trip',
    primaryDesc: 'Links to your 10-point vehicle safety check, cylinder load check, and Start Odometer photo.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Confirm the loaded 14.2 kg cylinder count matches what Godown loaded.',
      'Tick the pre-trip safety checks, enter Start Odometer km, and snap a photo.',
      'Tap Start Trip — in the evening, open Close Trip to log delivered/undelivered counts.',
    ],
    hubRoute: '/driver',
    hubTabKey: 'vitaran_drv_tab',
    hubTab: 'start',
    hubSelector: '.v-now-panel',
    hubFallback: '#drv-focus-hub',
    hubTitle: 'Driver Hub: Start Trip, Close Trip & Repairs',
    hubBody: 'Your active trip appears at the top with large touch buttons for mobile use. Zero cash handling.',
    headsNote: 'Use Repairs anytime to log punctures, servicing, or bills with 1-tap chips.',
  },
  CO_DRIVER: {
    workflowChain: ['1. Assist Start Trip & Safety Check', '2. Delivery Run (14.2 kg Domestic)', '3. Assist Close Trip & Return Empties'],
    workflowNote: 'Works hand-in-hand with Driver & Godown Gate Out / Gate In.',
    primaryTile: '#tile-cdrv-trip',
    primaryTileName: 'Delivery Trip',
    primaryDesc: 'Links to today’s active delivery trip, safety checks, and cylinder counts.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Check today’s assigned vehicle, delivery pockets, and loaded 14.2 kg count.',
      'Assist with pre-trip safety ticks and Start/End Odometer photos.',
      'Confirm returned empties match delivered cylinders at Close Trip.',
    ],
    hubRoute: '/driver',
    hubTabKey: 'vitaran_drv_tab',
    hubTab: 'start',
    hubSelector: '.v-now-panel',
    hubFallback: '#drv-focus-hub',
    hubTitle: 'Delivery Hub: Active Trip & Logbook',
    hubBody: 'Check your active trip status at the top and tap any Head button to assist with Start Trip, Close Trip, or Repairs.',
    headsNote: 'Use the bottom bar anytime to return to Home, Search, Alerts, or Menu.',
  },
  MECHANIC: {
    workflowChain: ['1. 1906 Emergency Leak Response', '2. SQC Cylinder Weight Checks', '3. Safety Training & Vehicle Checks'],
    workflowNote: 'Your 1906 & SQC records feed directly into Manager’s Compliance & IOCL Field Inspection pack.',
    primaryTile: '#tile-mech-forms',
    primaryTileName: '1906 & SQC Forms',
    primaryDesc: 'Links to printable 1906 emergency leak registers, SQC weight-check sheets, and checklists.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Select the 1906 or SQC form template from the list.',
      'Click Preview & Print to generate an A4 sheet or send to Supervisor Print Queue.',
      'Use Knowledge / Training from Home to complete HSSC safety refreshers.',
    ],
    hubRoute: '/forms',
    hubTabKey: 'vitaran_forms_tab',
    hubTab: 'templates',
    hubSelector: '#forms-focus-hub',
    hubFallback: '#vitaran-page-content',
    hubTitle: 'Compliance Forms & Safety Training',
    hubBody: 'Access printable 1906 registers, SQC weight-check sheets, and HSSC safety refreshers cleanly from here.',
    headsNote: 'Tap Home anytime to return to your simple workflow tiles.',
  },
  EXECUTIVE_DIRECTOR: {
    workflowChain: ['Morning Brief (Attendance · Vehicles · Stock · Issues)', 'Live Duty & Fleet Workload', 'Reports, Cashless & Compliance Audit (Read-Only)'],
    workflowNote: '100% read-only live station brief automatically synthesized from Manager, Agency Head, and clerk desks.',
    primaryTile: '#tile-exec-ov',
    primaryTileName: 'Executive Overview',
    primaryDesc: 'Links to live Today’s Duty & Presence, Fleet Workload, Daily Reports, and Immutable Audit Log.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Review Today’s Attendance (Absent highlighted in red) and Vehicles Out right on Home.',
      'Click Section Tasks to inspect Routine vs Agency Head/Manager assigned tasks per section.',
      'Drill into Reports & Cashless or Compliance & Audit to inspect or print the Executive Brief.',
    ],
    hubRoute: '/executive',
    hubTabKey: 'vitaran_exec_tab',
    hubTab: 'live',
    hubSelector: '#vitaran-today-scoresheet',
    hubFallback: '#exec-focus-hub',
    hubTitle: 'Executive Morning Brief & Overview',
    hubBody: 'Every figure updates live with zero double-entry. Tap any Head button below to drill into Duty, Workload, Reports, or Audit.',
    headsNote: 'Click Print Brief inside any drill-down for a clean A4 executive summary.',
  },
  BOARD_CHAIR: {
    workflowChain: ['Morning Brief (Attendance · Vehicles · Stock · Issues)', 'Live Duty & Fleet Workload', 'Reports, Cashless & Compliance Audit (Read-Only)'],
    workflowNote: '100% read-only live station brief automatically synthesized from Manager, Agency Head, and clerk desks.',
    primaryTile: '#tile-chr-ov',
    primaryTileName: 'Executive Overview',
    primaryDesc: 'Links to live Today’s Duty & Presence, Fleet Workload, Daily Reports, and Immutable Audit Log.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Review Today’s Attendance (Absent highlighted in red) and Vehicles Out right on Home.',
      'Click Section Tasks to inspect Routine vs Agency Head/Manager assigned tasks per section.',
      'Drill into Reports & Cashless or Compliance & Audit to inspect or print the Executive Brief.',
    ],
    hubRoute: '/executive',
    hubTabKey: 'vitaran_exec_tab',
    hubTab: 'live',
    hubSelector: '#vitaran-today-scoresheet',
    hubFallback: '#exec-focus-hub',
    hubTitle: 'Executive Morning Brief & Overview',
    hubBody: 'Every figure updates live with zero double-entry. Tap any Head button below to drill into Duty, Workload, Reports, or Audit.',
    headsNote: 'Click Print Brief inside any drill-down for a clean A4 executive summary.',
  },
  SUPERADMIN: {
    workflowChain: ['1. Leadership & Agency Head Credentials', '2. Users & Live Sign-In Audit', '3. Agency Head Capability Switches & Agency Config'],
    workflowNote: 'Full governance control over credentials, Agency Head feature switches, and immutable security audit logs.',
    primaryTile: '#tile-sa-exec',
    primaryTileName: 'Leadership & Agency Head',
    primaryDesc: 'Links to Executive Director, Board Chair, Agency Head, and Manager account management and PIN resets.',
    formSelector: '#vitaran-page-content .card',
    whatToFill: [
      'Leadership & Agency Head: Create, update, or reset PINs for senior leadership accounts.',
      'Agency Head Controls: Toggle Agency Head operational vs infrastructure capability gates.',
      'Use the topbar Agency Head | Platform Admin switcher anytime to preview the Agency Head experience.',
    ],
    hubRoute: '/superadmin',
    hubTabKey: 'vitaran_sa_tab',
    hubTab: 'exec',
    hubSelector: '.v-now-panel',
    hubFallback: '#sa-focus-hub',
    hubTitle: 'Platform Admin Governance Hub',
    hubBody: 'Review pending security items at the top and tap any Head button for Leadership, Users, Agency Head Controls, or Agency Config.',
    headsNote: 'Every governance change is logged automatically to the immutable audit trail.',
  },
};

export function getTourStepsForRole(viewRole) {
  const role = String(viewRole || '').trim();
  const cfg = ROLE_RUNTHROUGH_CONFIG[role] || ROLE_RUNTHROUGH_CONFIG.MECHANIC;
  const roleName = role === 'SUPERADMIN' ? 'Platform Admin' : ROLE_META[role]?.short || role || 'Staff';

  return [
    {
      id: 'workflow-map',
      route: '/home',
      selector: '#vitaran-home-launcher',
      title: `Your Daily Workflow (${roleName})`,
      body: cfg.workflowNote || 'Here is how your daily steps connect from start to finish.',
      workflowChain: cfg.workflowChain || [],
      advanceOnClick: false,
      ctaHint: 'Tap Next to see how each step links to its form.',
    },
    {
      id: 'click-primary-tile',
      route: '/home',
      selector: cfg.primaryTile,
      fallbackSelector: '.taste-tile',
      title: `Step 1 Link → "${cfg.primaryTileName}"`,
      body: cfg.primaryDesc,
      advanceOnClick: true,
      ctaHint: 'Click the highlighted tile to open the form (or tap Next).',
    },
    {
      id: 'inside-form-fill',
      route: cfg.hubRoute,
      tabKey: cfg.hubTabKey,
      tab: cfg.hubTab,
      selector: cfg.formSelector || '#vitaran-page-content .card',
      fallbackSelector: '#vitaran-page-content',
      title: `Inside "${cfg.primaryTileName}": What to Fill`,
      body: 'Follow these quick actions inside this form — submitting automatically feeds the next desk:',
      whatToFill: cfg.whatToFill || [],
      advanceOnClick: false,
      ctaHint: 'Tap Next to see how this links back to your other forms.',
    },
    {
      id: 'drilldown-back',
      route: cfg.hubRoute,
      tabKey: cfg.hubTabKey,
      tab: cfg.hubTab,
      selector: '[data-hub-back]',
      fallbackSelector: '#btn-topbar-home',
      title: 'Link to Your Other Forms',
      body: 'Each desk shows one focused form at a time. Click this Back button to switch to your next workflow step.',
      advanceOnClick: true,
      ctaHint: 'Click the Back button to view all your linked forms (or tap Next).',
    },
    {
      id: 'role-overview-hub',
      route: cfg.hubRoute,
      clearTabKey: cfg.hubTabKey,
      selector: cfg.hubSelector,
      fallbackSelector: cfg.hubFallback,
      title: cfg.hubTitle,
      body: cfg.hubBody,
      advanceOnClick: false,
      ctaHint: cfg.headsNote,
    },
    {
      id: 'alerts-search-replay',
      route: cfg.hubRoute,
      clearTabKey: cfg.hubTabKey,
      selector: '#vitaran-alerts-collapsible > summary',
      fallbackSelector: '#mobile-nav-alerts-btn',
      title: '2-Level Alerts, Search & Feedback',
      body: 'Red Alerts = Immediate Action, Yellow = Follow-Up. Use Search (/) to jump to any form, or open Menu → Help to replay this walkthrough or send Voice Feedback.',
      advanceOnClick: false,
      ctaHint: 'Tick "I have understood" below when ready, or tap Finish!',
    },
  ];
}

let _overlayRoot = null;
let _cleanupFns = [];
let _repositionRaf = null;
let _mountPollTimer = null;

function seenKey(userId, role) {
  return `${SEEN_LOCAL_PREFIX}${userId || 'anon'}:${role || 'DEFAULT'}`;
}

export function markTourSeen(userId, role) {
  try {
    localStorage.setItem(seenKey(userId, role), '1');
  } catch {
    // ignore storage error
  }
}

export function hasSeenTour(userId, role) {
  try {
    return localStorage.getItem(seenKey(userId, role)) === '1';
  } catch {
    return false;
  }
}

function readActiveState() {
  try {
    const raw = sessionStorage.getItem(ACTIVE_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeActiveState(st) {
  try {
    if (!st) sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    else sessionStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(st));
  } catch {
    // ignore storage error
  }
}

function clearBindings() {
  if (_repositionRaf) {
    cancelAnimationFrame(_repositionRaf);
    _repositionRaf = null;
  }
  if (_mountPollTimer) {
    clearTimeout(_mountPollTimer);
    _mountPollTimer = null;
  }
  _cleanupFns.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
  _cleanupFns = [];
}

function unmountOverlay() {
  clearBindings();
  if (_overlayRoot) {
    _overlayRoot.remove();
    _overlayRoot = null;
  }
  document.getElementById('vitaran-tour-root')?.remove();
}

export function stopGuidedTour(markPermanent = false) {
  const st = readActiveState();
  if (st) {
    if (markPermanent) {
      markTourSeen(st.userId, st.role);
    } else {
      try {
        sessionStorage.setItem(`${SESSION_DISMISSED_KEY}:${st.userId}:${st.role}`, '1');
      } catch {
        // ignore
      }
    }
  }
  writeActiveState(null);
  unmountOverlay();
}

function isElementVisible(el) {
  if (!el || !document.contains(el)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function findStepTarget(step) {
  if (!step) return null;
  const candidates = [step.selector, step.fallbackSelector].filter(Boolean);
  for (const sel of candidates) {
    const el = document.querySelector(sel);
    if (isElementVisible(el)) return el;
  }
  return null;
}

function positionSpotlightAndTooltip(rootEl, targetEl) {
  const topEl = rootEl.querySelector('.vt-scrim-top');
  const rightEl = rootEl.querySelector('.vt-scrim-right');
  const bottomEl = rootEl.querySelector('.vt-scrim-bottom');
  const leftEl = rootEl.querySelector('.vt-scrim-left');
  const ringEl = rootEl.querySelector('.vt-focus-ring');
  const tipEl = rootEl.querySelector('.vt-tooltip');
  if (!tipEl) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isMobile = vw < 640;

  if (!targetEl || !isElementVisible(targetEl)) {
    // Centered fallback scrim
    topEl.style.cssText = `top:0;left:0;width:100vw;height:100vh;`;
    rightEl.style.cssText = 'display:none;';
    bottomEl.style.cssText = 'display:none;';
    leftEl.style.cssText = 'display:none;';
    ringEl.style.display = 'none';
    tipEl.style.left = '50%';
    tipEl.style.top = '50%';
    tipEl.style.bottom = 'auto';
    tipEl.style.right = 'auto';
    tipEl.style.transform = 'translate(-50%, -50%)';
    return;
  }

  const pad = 6;
  const r = targetEl.getBoundingClientRect();
  const holeTop = Math.max(0, r.top - pad);
  const holeLeft = Math.max(0, r.left - pad);
  const holeRight = Math.min(vw, r.right + pad);
  const holeBottom = Math.min(vh, r.bottom + pad);
  const holeW = Math.max(0, holeRight - holeLeft);
  const holeH = Math.max(0, holeBottom - holeTop);

  // 4-panel darkout scrim framing the clickable cutout
  topEl.style.cssText = `top:0;left:0;width:${vw}px;height:${holeTop}px;`;
  bottomEl.style.cssText = `top:${holeBottom}px;left:0;width:${vw}px;height:${Math.max(0, vh - holeBottom)}px;`;
  leftEl.style.cssText = `top:${holeTop}px;left:0;width:${holeLeft}px;height:${holeH}px;`;
  rightEl.style.cssText = `top:${holeTop}px;left:${holeRight}px;width:${Math.max(0, vw - holeRight)}px;height:${holeH}px;`;

  ringEl.style.display = 'block';
  ringEl.style.top = `${holeTop}px`;
  ringEl.style.left = `${holeLeft}px`;
  ringEl.style.width = `${holeW}px`;
  ringEl.style.height = `${holeH}px`;

  tipEl.style.transform = 'none';
  if (isMobile) {
    tipEl.style.left = '12px';
    tipEl.style.right = '12px';
    tipEl.style.width = 'auto';
    const targetInLowerThird = holeTop > vh * 0.58;
    if (targetInLowerThird) {
      tipEl.style.top = '12px';
      tipEl.style.bottom = 'auto';
    } else {
      tipEl.style.top = 'auto';
      tipEl.style.bottom = '12px';
    }
    return;
  }

  // Desktop placement: below or above target, clamped to viewport
  const tipRect = tipEl.getBoundingClientRect();
  const tipW = Math.min(368, vw - 24);
  const tipH = tipRect.height || 210;
  tipEl.style.width = `${tipW}px`;
  tipEl.style.right = 'auto';
  tipEl.style.bottom = 'auto';

  let leftPos = holeLeft + holeW / 2 - tipW / 2;
  if (holeRight + tipW + 28 <= vw && holeLeft < vw * 0.35) {
    leftPos = holeRight + 16;
  }
  leftPos = Math.max(12, Math.min(vw - tipW - 12, leftPos));

  const spaceBelow = vh - holeBottom;
  const spaceAbove = holeTop;
  let topPos;
  if (holeRight + tipW + 28 <= vw && holeLeft < vw * 0.35) {
    topPos = Math.max(12, Math.min(vh - tipH - 12, holeTop - 8));
  } else if (spaceBelow >= tipH + 16) {
    topPos = holeBottom + 12;
  } else if (spaceAbove >= tipH + 16) {
    topPos = holeTop - tipH - 12;
  } else {
    topPos = Math.max(12, Math.min(vh - tipH - 12, vh - tipH - 16));
  }

  tipEl.style.left = `${leftPos}px`;
  tipEl.style.top = `${topPos}px`;
}

function ensureMenuVisibleForHighlight(step) {
  if (!step?.highlightMenuPath) return;
  const shellEl = document.querySelector('.app-shell');
  const leftPanel = document.getElementById('vitaran-left-panel');
  const backdrop = document.querySelector('.drawer-backdrop');
  const openDrawerBtn = document.getElementById('btn-open-drawer');
  const isDesktop = window.matchMedia?.('(min-width: 1024px)')?.matches;

  if (isDesktop) {
    shellEl?.classList.remove('sidebar-collapsed');
    leftPanel?.setAttribute('aria-hidden', 'false');
    openDrawerBtn?.setAttribute('aria-expanded', 'true');
  } else {
    leftPanel?.classList.add('open');
    backdrop?.classList.add('open');
    leftPanel?.setAttribute('aria-hidden', 'false');
    openDrawerBtn?.setAttribute('aria-expanded', 'true');
  }
}

function positionMenuClickBadge(rootEl, targetEl, step) {
  const badgeEl = rootEl?.querySelector('.vt-click-pointer-badge');
  if (!badgeEl) return;
  if (!step?.isMenuNavStep || !step?.highlightMenuPath || !targetEl || !isElementVisible(targetEl)) {
    badgeEl.classList.add('hidden');
    return;
  }
  const r = targetEl.getBoundingClientRect();
  badgeEl.classList.remove('hidden');
  const vw = window.innerWidth;
  const left = Math.max(8, Math.min(vw - 190, r.left));
  const top = r.top >= 40 ? r.top - 34 : Math.min(window.innerHeight - 36, r.bottom + 8);
  badgeEl.style.left = `${left}px`;
  badgeEl.style.top = `${top}px`;
}

function renderActiveStep(user, onNavigate) {
  const st = readActiveState();
  if (!st || !user) {
    unmountOverlay();
    return;
  }
  const viewRole = getActiveViewRole(user);
  if (st.role !== viewRole || st.userId !== user.user_id) {
    stopGuidedTour(false);
    return;
  }

  const isPracticeMode = st.mode === 'flow_practice';
  const steps = isPracticeMode
    ? getPracticeFlowStepsForRole(viewRole, st.startTaskId || null)
    : getTourStepsForRole(viewRole);
  const idx = Number(st.stepIndex || 0);
  if (idx < 0 || idx >= steps.length) {
    stopGuidedTour(!isPracticeMode);
    return;
  }

  const step = steps[idx];
  const currentPath = window.location.pathname || '/';

  // Ensure route / tab state matches the step before mounting spotlight
  if (step.clearTabKey) {
    try {
      const existing = sessionStorage.getItem(step.clearTabKey);
      if (existing) {
        sessionStorage.removeItem(step.clearTabKey);
        if (currentPath === step.route && typeof onNavigate === 'function') {
          onNavigate(step.route);
          return;
        }
      }
    } catch {
      // ignore
    }
  }

  if (step.tabKey && step.tab && step.route && typeof onNavigate === 'function') {
    let curTab = null;
    try {
      curTab = sessionStorage.getItem(step.tabKey);
    } catch {
      curTab = null;
    }
    if (currentPath !== step.route || curTab !== step.tab) {
      deepLinkTo(onNavigate, { path: step.route, tabKey: step.tabKey, tab: step.tab });
      return;
    }
  } else if (step.route && currentPath !== step.route && typeof onNavigate === 'function') {
    onNavigate(step.route);
    return;
  }

  let attempts = 0;
  const tryMount = () => {
    ensureMenuVisibleForHighlight(step);
    const targetEl = findStepTarget(step);
    if (!targetEl && attempts < 12) {
      attempts += 1;
      _mountPollTimer = setTimeout(tryMount, 60);
      return;
    }

    unmountOverlay();

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (targetEl) {
      try {
        targetEl.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
      } catch {
        // ignore
      }
    }

    const roleLabel = viewRole === 'SUPERADMIN' ? 'Platform Admin' : ROLE_META[viewRole]?.short || viewRole;
    const isFirst = idx === 0;
    const isLast = idx === steps.length - 1;
    const dummy = step.dummyScenario || null;

    const host = document.createElement('div');
    host.id = 'vitaran-tour-root';
    host.className = 'vt-tour-root no-print';
    const alreadyUnderstood = hasSeenTour(user.user_id, viewRole);
    host.innerHTML = `
      <div class="vt-scrim vt-scrim-top" aria-hidden="true"></div>
      <div class="vt-scrim vt-scrim-right" aria-hidden="true"></div>
      <div class="vt-scrim vt-scrim-bottom" aria-hidden="true"></div>
      <div class="vt-scrim vt-scrim-left" aria-hidden="true"></div>
      <div class="vt-focus-ring ${step.isMenuNavStep ? 'is-menu-click' : ''}" aria-hidden="true"></div>
      ${
        step.isMenuNavStep
          ? `<div class="vt-click-pointer-badge" aria-hidden="true">${escapeHtml(step.menuBadgeText || 'CLICK MENU')}</div>`
          : ''
      }
      <div class="vt-tooltip" role="dialog" aria-modal="false" aria-labelledby="vt-title" aria-describedby="vt-body">
        <div class="vt-tip-head">
          <span class="vt-step-pill">${isPracticeMode ? '3D Role Walkthrough' : 'How does this work?'} · ${idx + 1}/${steps.length}</span>
          <span class="vt-role-tag">${escapeHtml(roleLabel)}</span>
        </div>
        <h3 class="vt-title" id="vt-title">${escapeHtml(step.title)}</h3>
        <p class="vt-body" id="vt-body">${escapeHtml(step.body)}</p>
        ${
          Array.isArray(step.workflowChain) && step.workflowChain.length
            ? `<div class="vt-flow-chain" aria-label="Workflow steps">
                ${step.workflowChain
                  .map(
                    (item, i) =>
                      `<span class="vt-flow-step">${escapeHtml(item)}</span>${i < step.workflowChain.length - 1 ? '<span class="vt-flow-arrow" aria-hidden="true">→</span>' : ''}`
                  )
                  .join('')}
              </div>`
            : ''
        }
        ${
          Array.isArray(step.whatToFill) && step.whatToFill.length
            ? `<ul class="vt-fill-list">
                ${step.whatToFill.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
              </ul>`
            : ''
        }
        ${
          dummy
            ? `<div class="vt-dummy-box" id="vt-dummy-box">
                <div class="vt-dummy-badge">${escapeHtml(dummy.badge)}</div>
                <div class="vt-dummy-scenario-title">${escapeHtml(dummy.scenarioTitle)}</div>
                <div class="vt-dummy-rows">
                  ${(dummy.fields || [])
                    .map(
                      (f, fIdx) => `
                    <div class="vt-dummy-row" data-dummy-idx="${fIdx}">
                      <span class="vt-dummy-check" aria-hidden="true">&#9675;</span>
                      <div class="vt-dummy-text">
                        <strong>${escapeHtml(f.label)}:</strong> <span>${escapeHtml(f.dummyValue)}</span>
                        ${f.hint ? `<div class="vt-dummy-hint">${escapeHtml(f.hint)}</div>` : ''}
                      </div>
                    </div>`
                    )
                    .join('')}
                </div>
                <div class="vt-dummy-footer">
                  <button type="button" class="btn btn-sm btn-success" id="vt-btn-run-dummy">&#9654; Run Dummy Fill Step</button>
                  <span class="vt-dummy-status" id="vt-dummy-status">Practice mode &mdash; zero live DB changes</span>
                </div>
              </div>`
            : ''
        }
        ${step.ctaHint ? `<div class="vt-cue">${escapeHtml(step.ctaHint)}</div>` : ''}
        ${
          isPracticeMode
            ? ''
            : `<label class="vt-understood-row">
                <input type="checkbox" id="vt-chk-understood" ${alreadyUnderstood ? 'checked' : ''} />
                <span>I have understood. Do not show this again.</span>
              </label>`
        }
        <div class="vt-actions">
          <button type="button" class="btn btn-sm btn-ghost vt-skip-btn" id="vt-btn-skip">Close</button>
          <div class="vt-actions-right">
            ${
              !['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(viewRole)
                ? `<button type="button" class="btn btn-outline btn-sm" id="vt-open-flow3d">${
                    isPracticeMode ? '3D Flow Map' : '3D Flow View'
                  }</button>`
                : ''
            }
            ${!isFirst ? `<button type="button" class="btn btn-sm btn-outline" id="vt-btn-prev">Back</button>` : ''}
            <button type="button" class="btn btn-sm btn-primary" id="vt-btn-next">
              <span>${step.isMenuNavStep ? 'Click Menu & Open' : isLast ? 'Finish' : 'Next'}</span>
              ${!isLast ? icon('chevronRight', 14) : icon('check', 14)}
            </button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(host);
    _overlayRoot = host;

    const isUnderstoodChecked = () => Boolean(host.querySelector('#vt-chk-understood')?.checked);
    host.querySelector('#vt-chk-understood')?.addEventListener('change', (e) => {
      if (e.target.checked) {
        markTourSeen(user.user_id, viewRole);
      } else {
        try {
          localStorage.removeItem(seenKey(user.user_id, viewRole));
        } catch {
          // ignore
        }
      }
    });

    const reposition = () => {
      if (_repositionRaf) cancelAnimationFrame(_repositionRaf);
      _repositionRaf = requestAnimationFrame(() => {
        if (!_overlayRoot) return;
        const freshTarget = findStepTarget(step);
        positionSpotlightAndTooltip(_overlayRoot, freshTarget);
        positionMenuClickBadge(_overlayRoot, freshTarget, step);
      });
    };

    reposition();
    setTimeout(reposition, 180);

    const onWinChange = () => reposition();
    window.addEventListener('resize', onWinChange, { passive: true });
    window.addEventListener('scroll', onWinChange, { passive: true, capture: true });
    _cleanupFns.push(() => {
      window.removeEventListener('resize', onWinChange);
      window.removeEventListener('scroll', onWinChange, { capture: true });
    });

    const finishTour = (markSeen) => {
      stopGuidedTour(markSeen);
      try {
        window.dispatchEvent(new CustomEvent('vitaran:tour-ended'));
      } catch {
        // ignore
      }
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishTour(isUnderstoodChecked());
      }
    };
    document.addEventListener('keydown', onKey);
    _cleanupFns.push(() => document.removeEventListener('keydown', onKey));

    const advanceTo = (nextIdx) => {
      if (nextIdx >= steps.length) {
        finishTour(!isPracticeMode && isUnderstoodChecked());
        return;
      }
      if (nextIdx < 0) return;
      writeActiveState({ ...st, stepIndex: nextIdx });
      if (step.isMenuNavStep && step.targetRoute && typeof onNavigate === 'function') {
        targetEl?.classList.add('vt-click-ripple');
        setTimeout(() => {
          targetEl?.classList.remove('vt-click-ripple');
          if (step.targetTabKey && step.targetTab) {
            deepLinkTo(onNavigate, {
              path: step.targetRoute,
              tabKey: step.targetTabKey,
              tab: step.targetTab,
            });
          } else {
            onNavigate(step.targetRoute);
          }
        }, 160);
        return;
      }
      renderActiveStep(user, onNavigate);
    };

    let dummyTimerIds = [];
    _cleanupFns.push(() => {
      dummyTimerIds.forEach((tid) => clearTimeout(tid));
      dummyTimerIds = [];
      document.querySelectorAll('.vt-field-pulse').forEach((el) => el.classList.remove('vt-field-pulse'));
    });

    host.querySelector('#vt-btn-run-dummy')?.addEventListener('click', () => {
      const runBtn = host.querySelector('#vt-btn-run-dummy');
      const statusEl = host.querySelector('#vt-dummy-status');
      const rows = Array.from(host.querySelectorAll('.vt-dummy-row'));
      if (runBtn) runBtn.disabled = true;
      rows.forEach((row) => {
        row.classList.remove('is-filled');
        const chk = row.querySelector('.vt-dummy-check');
        if (chk) chk.innerHTML = '&#9675;';
      });
      const formInputs = Array.from(
        document.querySelectorAll('#vitaran-page-content .card input:not([type="hidden"]), #vitaran-page-content .card select, #vitaran-page-content .card button[type="submit"]')
      ).slice(0, rows.length + 1);

      rows.forEach((row, rIdx) => {
        const tid = setTimeout(() => {
          row.classList.add('is-filled');
          const chk = row.querySelector('.vt-dummy-check');
          if (chk) chk.innerHTML = '&#10003;';
          const inputEl = formInputs[rIdx];
          if (inputEl) {
            inputEl.classList.add('vt-field-pulse');
            setTimeout(() => inputEl.classList.remove('vt-field-pulse'), 650);
          }
          if (rIdx === rows.length - 1) {
            if (statusEl) {
              statusEl.textContent = `✓ Dummy Fill Verified — Feeds ${dummy?.nextDeskFeed || 'Next Desk'}`;
            }
            if (runBtn) {
              runBtn.disabled = false;
              runBtn.textContent = '↻ Replay Dummy Fill';
            }
          }
        }, 170 * (rIdx + 1));
        dummyTimerIds.push(tid);
      });
    });

    host.querySelector('#vt-btn-skip')?.addEventListener('click', () => finishTour(isUnderstoodChecked()));
    host.querySelector('#vt-open-flow3d')?.addEventListener('click', () => {
      finishTour(false);
      if (typeof onNavigate === 'function') {
        onNavigate('/flow-3d');
      }
    });
    host.querySelector('#vt-btn-prev')?.addEventListener('click', () => advanceTo(idx - 1));
    host.querySelector('#vt-btn-next')?.addEventListener('click', () => advanceTo(idx + 1));

    // Interactive click-to-advance when user clicks the actual highlighted UI element
    if (step.advanceOnClick && targetEl) {
      const onTargetClick = () => {
        const nextIdx = idx + 1;
        if (nextIdx >= steps.length) {
          stopGuidedTour(!isPracticeMode);
          return;
        }
        if (step.isMenuNavStep && step.targetTabKey && step.targetTab) {
          try {
            sessionStorage.setItem(step.targetTabKey, step.targetTab);
          } catch {
            // ignore
          }
        }
        // Persist next step BEFORE the element's click handler navigates/re-renders
        writeActiveState({ ...st, stepIndex: nextIdx });
        unmountOverlay();
        // If clicking didn't trigger a full route change (e.g. local in-view render), resume shortly
        setTimeout(() => {
          const cur = readActiveState();
          if (cur && cur.stepIndex === nextIdx && !document.getElementById('vitaran-tour-root')) {
            renderActiveStep(user, onNavigate);
          }
        }, 120);
      };
      targetEl.addEventListener('click', onTargetClick, { capture: true, once: true });
      _cleanupFns.push(() => targetEl.removeEventListener('click', onTargetClick, { capture: true }));
    }
  };

  tryMount();
}

export function startFlowPracticeWalkthrough(user, onNavigate, { taskId = null } = {}) {
  if (!user) return;
  const viewRole = getActiveViewRole(user);
  const steps = getPracticeFlowStepsForRole(viewRole, taskId);
  if (!steps.length) return;
  writeActiveState({
    mode: 'flow_practice',
    role: viewRole,
    userId: user.user_id,
    startTaskId: taskId || null,
    stepIndex: 0,
    startedAt: Date.now(),
  });
  renderActiveStep(user, onNavigate);
}

export function startGuidedTour(user, onNavigate, { force = false } = {}) {
  if (!user) return;
  const viewRole = getActiveViewRole(user);
  if (!force && hasSeenTour(user.user_id, viewRole)) return;
  writeActiveState({
    mode: 'tour',
    role: viewRole,
    userId: user.user_id,
    stepIndex: 0,
    startedAt: Date.now(),
  });
  renderActiveStep(user, onNavigate);
}

export function isGuidedTourActive() {
  return Boolean(readActiveState() || (typeof document !== 'undefined' && document.getElementById('vitaran-tour-root')));
}

export function resumeGuidedTourIfActive(user, onNavigate) {
  const st = readActiveState();
  if (!st || !user) {
    unmountOverlay();
    return false;
  }
  renderActiveStep(user, onNavigate);
  return true;
}

export function maybeAutoStartTour(user, onNavigate) {
  if (!user) return;
  if (document.getElementById('vitaran-modal-backdrop')) return;
  if (readActiveState()) {
    renderActiveStep(user, onNavigate);
    return;
  }
  const viewRole = getActiveViewRole(user);
  if (hasSeenTour(user.user_id, viewRole)) return;
  try {
    if (sessionStorage.getItem(`${SESSION_DISMISSED_KEY}:${user.user_id}:${viewRole}`) === '1') return;
  } catch {
    // ignore
  }
  // Delay slightly after first paint on /home so layout settles cleanly
  setTimeout(() => {
    if (window.location.pathname !== '/home') return;
    if (document.getElementById('vitaran-modal-backdrop')) return;
    startGuidedTour(user, onNavigate, { force: false });
  }, 260);
}
