/**
 * Vitaran 3D Operational Flow Twin & Improvement Feedback Data Contract
 * Canonical domain model for Indane LPG daily agency operations (08:00–18:30 IST).
 */

export const TIMELINE_PHASES = [
  {
    id: 'opening',
    timeLabel: '08:00 IST',
    shortTitle: '08:00 Opening',
    title: 'Opening Stock, Daily Attendance Muster & 6-Dept Zero-Vacancy Check',
    summary:
      'Godown I/C records physical opening cylinder counts (14.2kg / 19kg / 5kg) and daily safety checklist; Manager & Supervisor approve attendance muster and lock 6-department zero-vacancy coverage via primary roster, active handover, or forced secondary cover.',
    minuteOfDay: 480,
  },
  {
    id: 'morning_report',
    timeLabel: '10:30 IST',
    shortTitle: '10:30 AM Cutoff',
    title: 'Morning Report Cutoff -> Agency Head & Agency Head Reminder Buzz',
    summary:
      'Manager submits FM-MGR-AM only after the 6-Dept Zero-Vacancy Gate clears. If overdue past 10:30 IST, Agency Head triggers the Morning Reminder Buzz (?flow=morning) via WhatsApp + in-app 4-step pipeline.',
    minuteOfDay: 630,
  },
  {
    id: 'midday_ops',
    timeLabel: '12:30 IST',
    shortTitle: '12:30 Midday Ops',
    title: 'Billing Out -> Godown Load -> 3W/2W East/West Deliveries -> Gate In',
    summary:
      'Billing Desk issues Outbound Delivery Memos (Gate Pass); Godown Bay verifies Bay Out cylinder loading onto 3W/2W fleet; drivers service East & West delivery zones with 100% cashless collection (IOCL UPI / POS / Prepaid) and return for Gate In.',
    minuteOfDay: 750,
  },
  {
    id: 'evening_report',
    timeLabel: '17:30 IST',
    shortTitle: '17:30 PM Cutoff',
    title: '4-Way Trip Corroboration, 2-Page Cashless DSS & Evening Report -> Agency Head',
    summary:
      'Billing, Godown, Driver, and Manager timestamps reconcile in 4-way trip corroboration. Accounts finalizes the 2-Page 100% Cashless DSS (₹0 Cash), checks IOCL PAD Tank (< ₹3,00,000 alert) & LGS Credit (> 5d overdue), and submits FM-MGR-PM to Agency Head.',
    minuteOfDay: 1050,
  },
  {
    id: 'eod_lock',
    timeLabel: '18:30 IST',
    shortTitle: '18:30 EOD Lock',
    title: 'Blind Godown Physical Stock Lock & Supervisor PC/HDD Archive',
    summary:
      'Godown I/C enters blind physical closing stock without seeing system book tally; Manager authenticates the EOD stock lock (< 200 cylinder low-stock alert), Supervisor exports print queue + local PC/HDD archive, and Review Lead triages pinned campus feedback.',
    minuteOfDay: 1110,
  },
];

export const STATIONS = [
  {
    id: 'head_command',
    name: 'Agency Head Command Center',
    shortName: 'Agency Head Command',
    zone: 'Tier 2 Oversight',
    color: '#BE123C',
    pos: [-7.5, 0, -2.5],
    roleBand: 'Agency Head (Agency Head · Tier 2)',
    dueSummaryByPhase: {
      opening: 'Review overnight directives, PAD tank floor & active staff roster.',
      morning_report: 'Acknowledge AM Brief (10:30 cutoff) or fire Agency Head Morning Reminder Buzz (?flow=morning).',
      midday_ops: 'Monitor Indane RSP pricing, surprise checks & pending >₹5,000 expense sanctions.',
      evening_report: 'Acknowledge PM Brief (17:30 cutoff), trigger Evening Buzz (?flow=evening) if overdue.',
      eod_lock: 'Review Blind EOD Stock Lock variance, month-end countersigns & end-of-day review digest.',
    },
    reports: [
      {
        id: 'head_command_brief_ack',
        title: 'Agency Head Command Digest & AM/PM Brief Ack',
        cutoff: '10:45 / 17:45 IST',
        owner: 'AGENCY_HEAD',
        approver: 'Agency Head (Self-Signoff · Tier 2)',
        duePhases: ['morning_report', 'evening_report'],
        validations: [
          'Cannot acknowledge AM/PM Brief until Manager submits FM-MGR-AM or FM-MGR-PM.',
          'Displays absent staff names only (zero mobile_no leakage to Tier 3 Executive).',
          'Overdue AM (>10:30 IST) or PM (>17:30 IST) enables WhatsApp Agency Head Reminder Buzz (?flow=morning|evening).',
          'Highlights delegated tasks marked Done via Delegation before Agency Head final brief signoff.',
        ],
        format: {
          code: 'FM-HEAD-BRIEF',
          title: 'Agency Head Daily Command Digest & Brief Acknowledgement (A4)',
          sections: [
            {
              heading: '1. Shift Readiness & Attendance Exceptions',
              fields: [
                { key: 'brief_slot', label: 'Brief Slot', sample: 'MORNING (10:30 IST) / EVENING (17:30 IST)', required: true },
                { key: 'strength_summary', label: 'Agency Strength', sample: 'Present / Total (from Attendance Muster)', required: true },
                { key: 'zero_vacancy_token', label: '6-Dept Zero-Vacancy Status', sample: 'CLEARED / VACANT (6-Dept Gate)', required: true },
                { key: 'buzz_dispatched', label: 'Agency Head Reminder Buzz (?flow)', sample: 'On-Time / Reminder Buzz Sent', required: false },
              ],
            },
            {
              heading: '2. Stock, PAD & Cashless Sales Posture',
              fields: [
                { key: 'pad_balance_inr', label: 'IOCL PAD Tank Balance', sample: '₹ Balance (Alert if < ₹3,00,000)', required: true },
                { key: 'cashless_sales_inr', label: '100% Cashless Gross Sales', sample: '₹ Gross Sales (₹0 Cash Mandate)', required: true },
                { key: 'rsp_14kg_inr', label: 'Active Indane 14.2kg RSP', sample: '₹ Active Indane 14.2kg RSP (Agency Head Locked)', required: true },
              ],
            },
          ],
        },
      },
      {
        id: 'head_expense_sanction',
        title: 'Agency Head Expense Sanction & Month-End Countersign',
        cutoff: '18:00 IST / Month-End',
        owner: 'Accounts / Manager',
        approver: 'Agency Head (<=₹5k Sanction / >₹5k Recommend -> Board Chair)',
        duePhases: ['midday_ops', 'eod_lock'],
        validations: [
          'Expense > ₹5,000 sets status RECOMMENDED_BY_HEAD and surfaces in Board Chair Governance Strip.',
          'Indane Cylinder RSP Pricing changes strictly restricted to Agency Head role (locked for Platform Admin & Manager).',
          'Month-end Attendance & EOD Stock Countersign requires locked daily eod_stock_signoffs.',
        ],
        format: {
          code: 'FM-HEAD-SANCTION',
          title: 'Agency Head Expense Sanction, RSP & Month-End Countersign Register (A4)',
          sections: [
            {
              heading: '1. Expense Sanction Routing',
              fields: [
                { key: 'voucher_no', label: 'Voucher / Request ID', sample: 'EXP-YYYYMMDD-##', required: true },
                { key: 'expense_head', label: 'Expense Head', sample: 'Agency Maintenance / Operations Head', required: true },
                { key: 'amount_inr', label: 'Claim Amount (INR)', sample: '₹ Claim Amount (> ₹5,000 Escalated)', required: true },
                { key: 'head_status', label: 'Agency Head Action Status', sample: 'SANCTIONED / RECOMMENDED_BY_HEAD', required: true },
              ],
            },
            {
              heading: '2. Statutory RSP & Countersign',
              fields: [
                { key: 'rsp_effective_date', label: 'RSP Effective Date', sample: 'YYYY-MM-DD (14.2kg / 19kg / 5kg)', required: true },
                { key: 'eod_countersign', label: 'EOD Stock Countersign', sample: 'VERIFIED · Physical Stock Matched', required: true },
              ],
            },
          ],
        },
      },
    ],
  },
  {
    id: 'manager_supervisor',
    name: 'Manager & Supervisor Desk',
    shortName: 'Mgr & Sup',
    zone: 'Tier 1 Control Room',
    color: '#15803D',
    pos: [-4.5, 0, -2.5],
    roleBand: 'Operations Manager & Shift Supervisor',
    dueSummaryByPhase: {
      opening: 'Approve Attendance Muster (PRESENT / PRESENT_LATE / ABSENT) & verify 6-Dept Zero-Vacancy Gate.',
      morning_report: 'Submit Morning Report (FM-MGR-AM) by 10:30 IST after all 6 departments hold active cover.',
      midday_ops: 'Supervise afternoon tasking, monitor in-flight 3W/2W trips & resolve vehicle gate exceptions.',
      evening_report: 'Complete 4-Way Trip Corroboration & submit Evening Report (FM-MGR-PM) by 17:30 IST.',
      eod_lock: 'Authenticate Blind EOD Physical Stock Lock & trigger Supervisor Print Queue / PC HDD Archive.',
    },
    reports: [
      {
        id: 'mgr_6dept_vacancy_gate',
        title: '6-Dept Zero-Vacancy Coverage Gate',
        cutoff: '10:15 IST (Pre-AM Gate)',
        owner: 'Shift Supervisor & Operations Manager',
        approver: 'Operations Manager',
        duePhases: ['opening', 'morning_report'],
        validations: [
          'Hard gate blocking FM-MGR-AM & FM-MGR-PM submission if any of the 6 canonical departments is vacant.',
          'Canonical departments: Manager, Supervisor, Accounts, Billing, Godown, Driver/Delivery/Mechanic.',
          'Vacancy resolved only via Primary On-Duty, active Handover/Taken Over, or Forced Secondary Cover (assign_daily_role_override RPC).',
          'SHIFT_SUPERVISOR evaluates its 5 subordinate rank-3 departments without altering Manager row.',
        ],
        format: {
          code: 'FM-6DEPT',
          title: '6-Department Zero-Vacancy Daily Coverage Certificate (A4)',
          sections: [
            {
              heading: '1. Canonical 6-Department Coverage Matrix',
              fields: [
                { key: 'dept_manager', label: '1. Manager (Operations Manager)', sample: 'Assigned Staff · PRIMARY_ON_DUTY / HANDOVER / SECONDARY', required: true },
                { key: 'dept_supervisor', label: '2. Supervisor (Shift Supervisor)', sample: 'Assigned Staff · PRIMARY_ON_DUTY / HANDOVER / SECONDARY', required: true },
                { key: 'dept_accounts', label: '3. Accounts Desk', sample: 'Assigned Staff · PRIMARY_ON_DUTY / HANDOVER / SECONDARY', required: true },
                { key: 'dept_billing', label: '4. Billing / Memo Desk', sample: 'Assigned Staff · PRIMARY_ON_DUTY / HANDOVER / SECONDARY', required: true },
                { key: 'dept_godown', label: '5. Godown I/C', sample: 'Assigned Staff · PRIMARY_ON_DUTY / HANDOVER / SECONDARY', required: true },
                { key: 'dept_fleet', label: '6. Driver / Delivery / Mechanic', sample: 'Assigned Staff · PRIMARY_ON_DUTY / HANDOVER / SECONDARY', required: true },
              ],
            },
            {
              heading: '2. Attendance Muster Rollup',
              fields: [
                { key: 'present_count', label: 'PRESENT / PRESENT_LATE / ABSENT', sample: 'Count from Live Attendance Muster', required: true },
                { key: 'override_rpc_ref', label: 'Role Override RPC Audit ID', sample: 'Override Audit ID (if Secondary Cover used)', required: false },
              ],
            },
          ],
        },
      },
      {
        id: 'mgr_morning_report',
        title: 'Manager Morning Report (AM Cutoff)',
        cutoff: '10:30 IST',
        owner: 'Operations Manager',
        approver: 'AGENCY_HEAD',
        duePhases: ['morning_report'],
        validations: [
          'Blocked until FM-6DEPT Zero-Vacancy Gate passes and Godown Opening Stock is logged.',
          'Inserts manager_reports row with report_type = MORNING.',
          'Late submission beyond 10:30 IST flags morningOverdue in getManagerReportAlertStatus().',
        ],
        format: {
          code: 'FM-MGR-AM',
          title: 'Indane Agency Morning Operations Report — 10:30 IST (A4)',
          sections: [
            {
              heading: '1. Opening Stock & Fleet Dispatch Readiness',
              fields: [
                { key: 'opening_14kg', label: 'Opening Filled 14.2kg', sample: 'Count (14.2kg Filled)', required: true },
                { key: 'opening_19kg', label: 'Opening Filled 19kg', sample: 'Count (19kg Filled)', required: true },
                { key: 'opening_5kg', label: 'Opening Filled 5kg', sample: 'Count (5kg Filled)', required: true },
                { key: 'vehicles_ready', label: '3W/2W Vehicles Dispatched', sample: 'Active East / West Fleet Count', required: true },
              ],
            },
            {
              heading: '2. Supervisor Tasking & Safety Clearances',
              fields: [
                { key: 'safety_checklist_ref', label: 'Godown Safety Signoff', sample: 'godown_ic_at + sup_verified_at', required: true },
                { key: 'pad_opening_inr', label: 'Opening IOCL PAD Balance', sample: '₹ Balance (from PAD Ledger)', required: true },
              ],
            },
          ],
        },
      },
      {
        id: 'mgr_evening_report_archive',
        title: 'Manager Evening Report & Supervisor HDD Archive',
        cutoff: '17:30 / 18:30 IST',
        owner: 'Operations Manager & Shift Supervisor',
        approver: 'AGENCY_HEAD',
        duePhases: ['evening_report', 'eod_lock'],
        validations: [
          'Requires all daily trips closed via isTripClosed(t) and 4-Way Trip Corroboration complete.',
          'Submits manager_reports row with report_type = EVENING before 17:30 IST.',
          'Supervisor Print Queue bundles A4 PDFs + JSON snapshot to local PC/HDD EOD Archive.',
        ],
        format: {
          code: 'FM-MGR-PM',
          title: 'Manager Evening Summary & Supervisor EOD Archive Manifest (A4)',
          sections: [
            {
              heading: '1. 4-Way Trip & Cashless Settlement Totals',
              fields: [
                { key: 'trips_corroborated', label: 'Trips Corroborated (4-Way)', sample: 'Closed / Total Daily Trips', required: true },
                { key: 'gross_sales_inr', label: 'DSS Gross Sales (₹0 Cash)', sample: '₹ Amount (UPI + POS + Prepaid)', required: true },
                { key: 'delegated_done', label: 'Delegated Tasks Status', sample: 'Completed Tasking Summary -> Agency Head', required: true },
              ],
            },
            {
              heading: '2. Supervisor Print Queue & PC/HDD Backup',
              fields: [
                { key: 'print_bundle_count', label: 'A4 Print Queue PDFs', sample: 'Statutory Documents Printed Count', required: true },
                { key: 'hdd_archive_checksum', label: 'PC/HDD EOD Archive Bundle', sample: 'EOD_YYYYMMDD Archive Verified', required: true },
              ],
            },
          ],
        },
      },
    ],
  },
  {
    id: 'billing_accounts',
    name: 'Billing & Accounts Desk',
    shortName: 'Billing/Accts',
    zone: 'Front Office Ledger',
    color: '#0B57D0',
    pos: [-6.0, 0, 1.8],
    roleBand: 'Billing Clerk & Accounts Officer',
    dueSummaryByPhase: {
      opening: 'Verify prior-day LGS Credit aging (> 5d overdue flags) and IOCL PAD opening tank balance.',
      morning_report: 'Prepare morning consumer cashless memos and confirm zero pending physical cash carry-over.',
      midday_ops: 'Issue Outbound Delivery Memos (billing_out_at) & record Gate In cashless splits (billing_in_at).',
      evening_report: 'Compile 2-Page 100% Cashless DSS (₹0 Cash), check PAD (< ₹3,00,000 alert) & LGS > 5d overdue.',
      eod_lock: 'Lock daily_sales_summaries (sales_date, gross_sales_inr) & push DSS PDF to Supervisor Print Queue.',
    },
    reports: [
      {
        id: 'billing_delivery_memo',
        title: 'Outbound Delivery Memo (Gate Pass)',
        cutoff: '12:30 IST (Per Trip)',
        owner: 'Billing Desk',
        approver: 'Godown I/C & Driver',
        duePhases: ['midday_ops'],
        validations: [
          'Records billing_out_at on driver_vehicle_logs before Godown Bay Out load.',
          'Enforces cylinder break-up across filled_out_14kg, filled_out_19kg, filled_out_5kg.',
          'Pre-populates consumer UPI/Prepaid manifest; cash mode strictly disabled.',
        ],
        format: {
          code: 'FM-BILL-MEMO',
          title: 'Outbound Delivery Memo & Vehicle Gate Pass (A4)',
          sections: [
            {
              heading: '1. Dispatch & Cylinder Allocation',
              fields: [
                { key: 'memo_no', label: 'Delivery Memo / Gate Pass #', sample: 'DM-YYYYMMDD-##', required: true },
                { key: 'route_zone', label: 'Delivery Zone & Vehicle', sample: 'East / West Zone · Agency 3W / 2W Reg', required: true },
                { key: 'filled_out_14kg', label: '14.2kg Domestic Out', sample: 'Count (14.2kg Out)', required: true },
                { key: 'filled_out_19kg', label: '19kg Commercial Out', sample: 'Count (19kg Out)', required: true },
                { key: 'filled_out_5kg', label: '5kg FTL Out', sample: 'Count (5kg Out)', required: false },
              ],
            },
            {
              heading: '2. Billing Timestamp & Mode',
              fields: [
                { key: 'billing_out_at', label: 'Billing Out Timestamp', sample: 'YYYY-MM-DD HH:MM IST', required: true },
                { key: 'payment_policy', label: 'Settlement Mode', sample: '100% CASHLESS ONLY (UPI / POS / PREPAID)', required: true },
              ],
            },
          ],
        },
      },
      {
        id: 'accounts_cashless_dss',
        title: '2-Page 100% Cashless DSS (₹0 Cash)',
        cutoff: '17:30 IST',
        owner: 'Accounts Officer',
        approver: 'Operations Manager & Agency Head',
        duePhases: ['evening_report', 'eod_lock'],
        validations: [
          'Enforces Cash Collected = ₹0 across all trips (iocl_upi_inr + pos_machine_inr + prepaid_online_inr = gross_sales_inr).',
          'Uses canonical daily_sales_summaries.sales_date and gross_sales_inr fields.',
          'Requires billing_in_at & corroborated_at closed on every trip before DSS lock.',
        ],
        format: {
          code: 'FM-DSS-CASHLESS',
          title: 'Daily Sales Summary — 2-Page 100% Cashless Settlement (A4)',
          sections: [
            {
              heading: 'Page 1 · Cylinder Sales & Cashless Channel Split',
              fields: [
                { key: 'sales_date', label: 'DSS Sales Date', sample: 'YYYY-MM-DD (IST)', required: true },
                { key: 'iocl_upi_inr', label: 'IOCL UPI QR Collection', sample: '₹ Amount (from Live DSS)', required: true },
                { key: 'pos_machine_inr', label: 'POS Card / Tap Settlement', sample: '₹ Amount (from Live DSS)', required: true },
                { key: 'prepaid_online_inr', label: 'Indane Portal Prepaid Online', sample: '₹ Amount (from Live DSS)', required: true },
                { key: 'cash_collected_inr', label: 'Physical Cash Collected', sample: '₹0.00 (100% Cashless Enforced)', required: true },
                { key: 'gross_sales_inr', label: 'Gross Cashless Sales Total', sample: '₹ Amount (from Live DSS)', required: true },
              ],
            },
            {
              heading: 'Page 2 · Category Sales & Reconciliation Signoff',
              fields: [
                { key: 'delivered_count', label: 'Total Cylinders Delivered', sample: 'Delivered Sum (14.2kg / 19kg / 5kg)', required: true },
                { key: 'accounts_auth', label: 'Accounts + Manager Signoff', sample: 'Verified Timestamp (IST)', required: true },
              ],
            },
          ],
        },
      },
      {
        id: 'accounts_pad_lgs_ledger',
        title: 'IOCL PAD Tank & LGS Credit Ledger',
        cutoff: '17:15 IST',
        owner: 'Accounts Officer',
        approver: 'Operations Manager & Board Chair Strip (<₹3L)',
        duePhases: ['opening', 'evening_report'],
        validations: [
          'Triggers Red Alert & Board Chair Governance Strip escalation if IOCL PAD Tank drops below ₹3,00,000.',
          'Flags any LGS / commercial credit account exceeding 5 days (> 5d) overdue for Manager freeze.',
        ],
        format: {
          code: 'FM-PAD-LGS',
          title: 'IOCL PAD Tank Replenishment & LGS Overdue Ledger (A4)',
          sections: [
            {
              heading: '1. IOCL PAD Account Liquidity',
              fields: [
                { key: 'pad_opening_inr', label: 'PAD Opening Balance', sample: '₹ Balance (from Live PAD Ledger)', required: true },
                { key: 'pad_indent_debit_inr', label: 'Plant Indent Debits', sample: '₹ Indent Debit Total', required: true },
                { key: 'pad_closing_inr', label: 'PAD Closing Balance', sample: '₹ Balance (Alert if < ₹3,00,000)', required: true },
              ],
            },
            {
              heading: '2. LGS Credit Aging (> 5 Days Gate)',
              fields: [
                { key: 'lgs_overdue_accounts', label: 'Accounts > 5d Overdue', sample: 'Credit accounts > 5 days overdue (0 if clear)', required: true },
                { key: 'credit_hold_action', label: 'Supply Hold Applied', sample: 'Auto-Hold Until UPI Settlement', required: true },
              ],
            },
          ],
        },
      },
    ],
  },
  {
    id: 'godown_bay',
    name: 'Godown & Cylinder Bay',
    shortName: 'Godown Bay',
    zone: 'Storage & Safety Yard',
    color: '#6D28D9',
    pos: [6.2, 0, -1.5],
    roleBand: 'Godown In-Charge (Godown I/C)',
    dueSummaryByPhase: {
      opening: 'Log Opening Stock (14.2kg / 19kg / 5kg), Plant Truck Receipts & Daily Godown Safety Checklist.',
      morning_report: 'Confirm godown_ic_at safety signoff & opening stock snapshot for FM-MGR-AM clearance.',
      midday_ops: 'Verify Bay Out loading (godown_out_at) and Bay In empties/returns (godown_in_at) per trip.',
      evening_report: 'Reconcile defective/empty counts across all trips for 4-Way Trip Corroboration.',
      eod_lock: 'Submit Blind EOD Physical Stock Lock (hidden book stock; < 200 low-stock alert) for Manager auth.',
    },
    reports: [
      {
        id: 'godown_safety_receipts',
        title: 'Daily Godown Safety Checklist & Plant Receipts',
        cutoff: '08:45 IST',
        owner: 'Godown I/C',
        approver: 'Shift Supervisor & Operations Manager',
        duePhases: ['opening', 'morning_report'],
        validations: [
          'Follows canonical godown_safety_checklists timestamps: godown_ic_at -> sup_verified_at -> mgr_authenticated_at.',
          'Logs Opening Stock and Plant Truck Receipts using filled_14kg, filled_19kg, filled_5kg (OPENING_STOCK / PLANT_RECEIPT).',
          'Verifies fire extinguishers, flameproof switches, static earthing & ventilation louvers.',
        ],
        format: {
          code: 'FM-GDN-SAFE',
          title: 'Godown Daily Safety & Plant Truck Stock Receipt (A4)',
          sections: [
            {
              heading: '1. Statutory PESO Safety Inspection',
              fields: [
                { key: 'dcp_extinguishers', label: '10kg DCP Fire Extinguishers', sample: 'Pressure Green · Safety Pin Intact', required: true },
                { key: 'flameproof_electrical', label: 'Flameproof Lighting & Earthing', sample: 'Verified Dry · Zero Spark Hazard', required: true },
                { key: 'godown_ic_at', label: 'Godown I/C Signoff Timestamp', sample: 'YYYY-MM-DD HH:MM IST', required: true },
                { key: 'sup_verified_at', label: 'Supervisor Verification', sample: 'YYYY-MM-DD HH:MM IST', required: true },
              ],
            },
            {
              heading: '2. Opening & Plant Truck Receipt Entry',
              fields: [
                { key: 'entry_type', label: 'Stock Entry Mode', sample: 'OPENING_STOCK / PLANT_RECEIPT', required: true },
                { key: 'filled_14kg', label: 'Filled 14.2kg Added', sample: 'Count (14.2kg Filled)', required: true },
                { key: 'filled_19kg', label: 'Filled 19kg Added', sample: 'Count (19kg Filled)', required: true },
                { key: 'filled_5kg', label: 'Filled 5kg Added', sample: 'Count (5kg Filled)', required: true },
              ],
            },
          ],
        },
      },
      {
        id: 'godown_blind_eod_lock',
        title: 'Blind EOD Physical Stock Lock',
        cutoff: '18:30 IST',
        owner: 'Godown I/C',
        approver: 'Operations Manager (authenticated_at)',
        duePhases: ['eod_lock'],
        validations: [
          'Blind entry UI hides net_closing_stock book balance until physical_counted_total & breakdown_json are submitted.',
          'Triggers Low-Stock Alert if total closing filled stock < 200 cylinders.',
          'Lock state requires both is_locked = true and authenticated_at in eod_stock_signoffs.',
        ],
        format: {
          code: 'FM-GDN-LOCK',
          title: 'Blind EOD Physical Cylinder Stock Lock Certificate (A4)',
          sections: [
            {
              heading: '1. Blind Physical Count Entry (Godown I/C)',
              fields: [
                { key: 'stock_date', label: 'Stock Date', sample: 'YYYY-MM-DD (IST)', required: true },
                { key: 'physical_counted_total', label: 'Physical Counted Filled Total', sample: 'Blind Count Total (Alert if < 200)', required: true },
                { key: 'breakdown_json', label: 'SKU Breakdown (14.2 / 19 / 5kg)', sample: '{"14kg": #, "19kg": #, "5kg": #}', required: true },
                { key: 'empty_defective_count', label: 'Empty & Defective Stack', sample: 'Empty + Defective Physical Count', required: true },
              ],
            },
            {
              heading: '2. System Reconciliation & Lock State',
              fields: [
                { key: 'net_closing_stock', label: 'System Net Closing Book Stock', sample: 'Revealed Only After Lock', required: true },
                { key: 'lock_status', label: 'EOD Lock & Manager Auth', sample: 'is_locked + authenticated_at', required: true },
              ],
            },
          ],
        },
      },
    ],
  },
  {
    id: 'fleet_east_west',
    name: 'Fleet & East/West Delivery',
    shortName: 'Fleet E/W',
    zone: '3W/2W Route Operations',
    color: '#D97706',
    pos: [0.5, 0, 6.2],
    roleBand: 'Drivers, Delivery Staff & Mechanic',
    dueSummaryByPhase: {
      opening: 'Complete morning tyre/brake/fire-extinguisher pre-trip check & verify 6th Dept coverage.',
      morning_report: 'Stage 3W tempos & 2W mopeds at Bay Out for Batch-1 dispatch.',
      midday_ops: 'Execute Gate Out (driver_started_at), East & West deliveries, 100% cashless collection & Gate In.',
      evening_report: 'Submit driver_submitted_at trip tallies & close 7-Section Vehicle Logbook PDF.',
      eod_lock: 'Park fleet inside agency yard, log closing odometer/fuel & confirm zero in-flight trips.',
    },
    reports: [
      {
        id: 'fleet_trip_corroboration',
        title: 'East/West Cashless Trip & 4-Way Corroboration',
        cutoff: '17:00 IST',
        owner: 'Driver / Delivery Staff',
        approver: 'Godown + Billing + Manager',
        duePhases: ['midday_ops', 'evening_report'],
        validations: [
          'Trip has NO status column; lifecycle strictly follows timestamps (billing_out_at -> godown_out_at -> driver_started_at -> driver_submitted_at -> godown_in_at -> billing_in_at -> corroborated_at).',
          'Cashless collection sums iocl_upi_inr + pos_machine_inr + prepaid_online_inr with ₹0 cash.',
          'delivered_count checked explicitly !== null && !== undefined before SKU sum fallback.',
        ],
        format: {
          code: 'FM-TRIP-CORR',
          title: '4-Way Trip Corroboration & Cashless Delivery Sheet (A4)',
          sections: [
            {
              heading: '1. 4-Way Timestamp Chain',
              fields: [
                { key: 'trip_gate_chain', label: 'Billing Out -> Godown Out -> Driver Start', sample: 'HH:MM -> HH:MM -> HH:MM IST', required: true },
                { key: 'trip_return_chain', label: 'Driver Submit -> Godown In -> Billing In', sample: 'HH:MM -> HH:MM -> HH:MM IST', required: true },
                { key: 'corroborated_at', label: 'Manager Corroborated At', sample: 'YYYY-MM-DD HH:MM IST', required: true },
              ],
            },
            {
              heading: '2. Zone Delivery & Cashless Split',
              fields: [
                { key: 'zone_route', label: 'Zone & Fleet Class', sample: 'East / West Zone · 3W / 2W', required: true },
                { key: 'delivered_count', label: 'Delivered Cylinders', sample: 'Delivered / Outbound Count', required: true },
                { key: 'cashless_split', label: 'UPI / POS / Prepaid Split', sample: 'UPI + POS + Prepaid (₹0 Cash)', required: true },
              ],
            },
          ],
        },
      },
      {
        id: 'fleet_vehicle_logbook_7sec',
        title: '7-Section Vehicle Logbook PDF',
        cutoff: '18:00 IST',
        owner: 'Driver & Mechanic',
        approver: 'Shift Supervisor & Operations Manager',
        duePhases: ['evening_report', 'eod_lock'],
        validations: [
          'All 7 logbook sections must validate before generating A4 Vehicle Logbook PDF.',
          'Vehicle RC, Insurance, PUC, PESO Explosive Permit & Fitness expiry pulled via 60s signed URLs from vehicle-docs bucket.',
        ],
        format: {
          code: 'FM-VEH-LOG7',
          title: '7-Section Indane Fleet Vehicle Logbook (A4 PDF)',
          sections: [
            {
              heading: 'Sections 1–4 · Identity, Statutory Docs, Odometer & Fuel',
              fields: [
                { key: 'sec1_vehicle_reg', label: '1. Vehicle Reg & Driver ID', sample: 'Vehicle Reg & Assigned Driver', required: true },
                { key: 'sec2_statutory_docs', label: '2. RC / PUC / PESO / Insurance', sample: 'Statutory Expiry Dates Verified', required: true },
                { key: 'sec3_odometer', label: '3. Odometer Start / Close (km)', sample: 'Start km -> Close km (Trip Distance)', required: true },
                { key: 'sec4_fuel_cng', label: '4. CNG / Diesel Refill & Receipt', sample: 'Qty & Cashless Fleet Refill Receipt', required: true },
              ],
            },
            {
              heading: 'Sections 5–7 · Load Integrity, Defects & Signoff',
              fields: [
                { key: 'sec5_cylinder_carry', label: '5. Total Load & Empty Return', sample: 'Filled Out -> Delivered + Empty / Filled In', required: true },
                { key: 'sec6_mechanic_notes', label: '6. Pre/Post-Trip Safety & Mechanic Check', sample: 'Valve Caps, Spark Arrestor & Extinguisher Check', required: true },
                { key: 'sec7_supervisor_auth', label: '7. Supervisor & Manager Auth', sample: 'Supervisor + Manager Signoff (IST)', required: true },
              ],
            },
          ],
        },
      },
    ],
  },
  {
    id: 'cpo_hub',
    name: 'Improvement Review Hub',
    shortName: 'Review Hub',
    zone: 'Product & Build Governance',
    color: '#0F172A',
    pos: [0.2, 0, -6.5],
    roleBand: 'Improvement Review Lead + Human Build Clearance',
    dueSummaryByPhase: {
      opening: 'Ingest overnight staff format pins & workflow improvement requests from 3D campus.',
      morning_report: 'Tag morning cutoff friction pins (FM-MGR-AM / FM-6DEPT) for EOD specialist review.',
      midday_ops: 'Collect live Billing, Godown & East/West 3W/2W field UI/format pins without blocking ops.',
      evening_report: 'Deduplicate pins via quick-check filter and stage Evening DSS / Corroboration edits.',
      eod_lock: 'Run 4-Specialist Triage + lead synthesis and await mandatory Human Go/No-Go Build Clearance.',
    },
    reports: [
      {
        id: 'cpo_pin_queue',
        title: '3D Campus Pin & Format Feedback Queue',
        cutoff: 'Continuous -> 18:30 IST Batch',
        owner: 'Any Operational / Oversight Role (except Read-Only Tier 3)',
        approver: 'Improvement Review',
        duePhases: ['midday_ops', 'eod_lock'],
        validations: [
          'Every pin binds to a valid stationId, phaseId, and optional A4 formatRef (FM-*).',
          'Tier 3 Executive (EXECUTIVE_DIRECTOR / BOARD_CHAIR) remains strictly read-only with Improve App omitted.',
          'Duplicate/noise pre-filter runs on quick-check before invoking 3 parallel specialist checks.',
        ],
        format: {
          code: 'FM-CPO-QUEUE',
          title: 'Vitaran 3D Pin & Format Feedback Queue (A4)',
          sections: [
            {
              heading: '1. Pin Attribution & Campus Context',
              fields: [
                { key: 'pin_id', label: 'Queue Pin ID', sample: 'PIN-YYYYMMDD-##', required: true },
                { key: 'station_phase', label: 'Station & IST Phase', sample: 'station_id · phase_id (IST)', required: true },
                { key: 'format_ref', label: 'Target A4 Format Code', sample: 'FM-* Code (optional)', required: false },
                { key: 'submitted_role', label: 'Submitting Role', sample: 'Active Role Key', required: true },
              ],
            },
            {
              heading: '2. Requested Change & Guardrail Check',
              fields: [
                { key: 'change_summary', label: 'Change Specification', sample: 'Add UPI UTR batch reference & LGS >5d badge on Page 2', required: true },
                { key: 'dedup_status', label: 'quick-check Pre-Filter', sample: 'UNIQUE · VALIDATED_SCOPE', required: true },
              ],
            },
          ],
        },
      },
      {
        id: 'cpo_eod_clearance',
        title: 'EOD Improvement Review & Build Clearance Packet',
        cutoff: '18:45 IST (EOD Gate)',
        owner: 'Review Lead',
        approver: 'Human Engineering Owner (Platform Admin / Go-No-Go Gate)',
        duePhases: ['eod_lock'],
        validations: [
          'Review flow: quick-check dedup -> 3 parallel specialist checks (Ops, Security/RBAC, Schema) + UX quick-check -> lead verdict.',
          'Zero code edits, migrations, or deploys may execute until human grants explicit Build Clearance.',
          'Any suggestion violating ₹0 Cash, Agency Head-only RSP, or Tier 3 PII isolation is auto-classified DEFER.',
        ],
        format: {
          code: 'FM-CPO-TRIAGE',
          title: 'End-of-Day Improvement Review & Go/No-Go Clearance Sheet (A4)',
          sections: [
            {
              heading: '1. Review Panel Findings',
              fields: [
                { key: 'ops_lead_flash', label: 'LPG Ops Lead [specialist]', sample: 'SUPPORT · Cuts evening DSS audit by 12 mins', required: true },
                { key: 'sec_arch_flash', label: 'Security & RBAC Architect [specialist]', sample: 'PASS · Preserves ₹0 Cash & Tier 3 isolation', required: true },
                { key: 'ux_designer_lite', label: 'Mobile/UX Designer [quick-check]', sample: 'PASS · Fits 390x844 card stack without table overflow', required: true },
                { key: 'schema_eng_flash', label: 'Backend/Schema Engineer [specialist]', sample: 'PASS · Reuses daily_sales_summaries & driver_vehicle_logs', required: true },
              ],
            },
            {
              heading: '2. Lead Synthesis & Human Build Gate',
              fields: [
                { key: 'cpo_verdict', label: 'Lead Verdict', sample: 'ESSENTIAL (Confidence 93%)', required: true },
                { key: 'human_clearance', label: 'Human Go/No-Go Clearance', sample: 'PENDING HUMAN APPROVAL', required: true },
              ],
            },
          ],
        },
      },
    ],
  },
];

export const FLOW_ARCS = [
  {
    id: 'arc_opening_stock_safety',
    from: 'godown_bay',
    to: 'manager_supervisor',
    label: 'Opening Stock & Safety Signoff',
    reportRef: 'FM-GDN-SAFE',
    cutoff: '08:45 IST',
    color: '#6D28D9',
    activePhases: ['opening', 'morning_report'],
    validationGate: 'godown_ic_at + sup_verified_at + OPENING_STOCK (14.2/19/5kg)',
    description:
      'Godown I/C logs physical opening stock, plant truck receipts, and PESO safety checklist before Manager clears the morning dispatch gate.',
  },
  {
    id: 'arc_am_report_to_head',
    from: 'manager_supervisor',
    to: 'head_command',
    label: '6-Dept Gate & Morning Report',
    reportRef: 'FM-MGR-AM',
    cutoff: '10:30 IST',
    color: '#15803D',
    activePhases: ['morning_report'],
    validationGate: '6-Dept Zero-Vacancy Gate (FM-6DEPT) + report_type=MORNING',
    description:
      'Once all 6 canonical departments hold active primary, handover, or forced secondary cover, Manager submits the 10:30 AM Report to Agency Head.',
  },
  {
    id: 'arc_head_reminder_buzz',
    from: 'head_command',
    to: 'manager_supervisor',
    label: 'Agency Head Reminder Buzz (?flow)',
    reportRef: 'FM-HEAD-BRIEF',
    cutoff: '10:31 / 17:31 IST',
    color: '#BE123C',
    activePhases: ['morning_report', 'evening_report'],
    validationGate: 'HEAD_REPORT_REMINDER_BUZZ when morningOverdue or eveningOverdue',
    description:
      'Agency Head triggers EN/HI WhatsApp & in-app Reminder Buzz deep-linking directly to /manager?flow=morning|evening.',
  },
  {
    id: 'arc_billing_to_godown_memo',
    from: 'billing_accounts',
    to: 'godown_bay',
    label: 'Outbound Delivery Memo',
    reportRef: 'FM-BILL-MEMO',
    cutoff: '12:30 IST',
    color: '#0B57D0',
    activePhases: ['midday_ops'],
    validationGate: 'billing_out_at stamped + 100% Cashless customer manifest',
    description:
      'Billing issues Outbound Delivery Memo Gate Passes specifying 14.2kg/19kg/5kg loads for Godown Bay verification.',
  },
  {
    id: 'arc_godown_to_fleet_load',
    from: 'godown_bay',
    to: 'fleet_east_west',
    label: 'Bay Out Load & Fleet Dispatch',
    reportRef: 'FM-TRIP-CORR',
    cutoff: '12:45 IST',
    color: '#6D28D9',
    activePhases: ['midday_ops'],
    validationGate: 'godown_out_at -> driver_started_at on 3W/2W East & West routes',
    description:
      'Godown Bay verifies physical cylinder load out onto 3W tempos and 2W delivery mopeds serving East and West zones.',
  },
  {
    id: 'arc_fleet_to_billing_cashless',
    from: 'fleet_east_west',
    to: 'billing_accounts',
    label: 'Gate In & Cashless Settlement',
    reportRef: 'FM-DSS-CASHLESS',
    cutoff: '16:45 IST',
    color: '#D97706',
    activePhases: ['midday_ops', 'evening_report'],
    validationGate: 'driver_submitted_at -> billing_in_at with ₹0 Cash (UPI + POS + Prepaid)',
    description:
      'Returning drivers settle 100% cashless consumer payments (IOCL UPI, POS, Prepaid Online) at Billing/Accounts Gate In.',
  },
  {
    id: 'arc_fleet_to_godown_bay_in',
    from: 'fleet_east_west',
    to: 'godown_bay',
    label: 'Empty & Undelivered Bay In',
    reportRef: 'FM-VEH-LOG7',
    cutoff: '16:40 IST',
    color: '#D97706',
    activePhases: ['midday_ops', 'evening_report'],
    validationGate: 'godown_in_at matches delivered_count + empty/undelivered returns',
    description:
      'Godown Bay counts returning empty and undelivered filled cylinders and closes Sections 5–6 of the Vehicle Logbook.',
  },
  {
    id: 'arc_billing_dss_to_manager',
    from: 'billing_accounts',
    to: 'manager_supervisor',
    label: '2-Page Cashless DSS & PAD Alert',
    reportRef: 'FM-DSS-CASHLESS',
    cutoff: '17:20 IST',
    color: '#0B57D0',
    activePhases: ['evening_report'],
    validationGate: '₹0 Cash + PAD >= ₹3,00,000 check + LGS > 5d overdue flag',
    description:
      'Accounts hands over the reconciled 2-Page Cashless DSS, PAD tank status, and >5d LGS credit holds for Manager evening signoff.',
  },
  {
    id: 'arc_godown_eod_lock_to_mgr',
    from: 'godown_bay',
    to: 'manager_supervisor',
    label: 'Blind EOD Physical Stock Lock',
    reportRef: 'FM-GDN-LOCK',
    cutoff: '18:30 IST',
    color: '#6D28D9',
    activePhases: ['eod_lock'],
    validationGate: 'Blind physical_counted_total + is_locked & authenticated_at (< 200 alert)',
    description:
      'Godown I/C submits blind physical closing cylinder counts; Manager authenticates the EOD lock and checks low-stock alerts (< 200).',
  },
  {
    id: 'arc_mgr_pm_to_head',
    from: 'manager_supervisor',
    to: 'head_command',
    label: '4-Way Corroborated PM Report',
    reportRef: 'FM-MGR-PM',
    cutoff: '17:30 IST',
    color: '#15803D',
    activePhases: ['evening_report', 'eod_lock'],
    validationGate: 'isTripClosed(t) for all trips + report_type=EVENING + HDD archive',
    description:
      'Manager transmits the 17:30 IST Evening Report after 4-Way Trip Corroboration and Supervisor Print Queue / HDD archive staging.',
  },
  {
    id: 'arc_campus_pins_to_cpo',
    from: 'manager_supervisor',
    to: 'cpo_hub',
    label: 'Pinned Format & Flow Feedback',
    reportRef: 'FM-CPO-QUEUE',
    cutoff: '18:30 IST Batch',
    color: '#0F172A',
    activePhases: ['opening', 'morning_report', 'midday_ops', 'evening_report', 'eod_lock'],
    validationGate: 'quick-check dedup -> 3 specialist checks -> lead review + Human Clearance',
    description:
      'Any station pin submitted from the 3D twin flows into the Review Hub queue for EOD specialist triage and human Go/No-Go build clearance.',
  },
  {
    id: 'arc_cpo_digest_to_head',
    from: 'cpo_hub',
    to: 'head_command',
    label: 'End-of-Day Review & Clearance Digest',
    reportRef: 'FM-CPO-TRIAGE',
    cutoff: '18:45 IST',
    color: '#0F172A',
    activePhases: ['eod_lock'],
    validationGate: 'Mandatory Human Build Clearance before code edit or deploy',
    description:
      'Review Lead delivers ranked ESSENTIAL / NEXT_ITERATION / DEFER verdicts to leadership without mutating production code.',
  },
];

export const CAMERA_PRESETS = {
  overview: { pos: [0, 15, 20], target: [0, 0.5, 0] },
  office: { pos: [-11, 8, 9], target: [-6, 1.2, -0.5] },
  godown: { pos: [13, 8, 8], target: [6.2, 1.2, -1.5] },
  fleet: { pos: [0, 7, 15], target: [0.5, 0.5, 5.5] },
  top: { pos: [0, 26, 0.1], target: [0, 0, 0] },
};

export const INITIAL_SAMPLE_PINS = [
  {
    id: 'pin-seed-dss-utr',
    stationId: 'billing_accounts',
    phaseId: 'evening_report',
    category: 'format_edit',
    role: 'Accounts Officer',
    title: 'Add UPI UTR batch count & LGS >5d badge on Page 2 of Cashless DSS',
    details:
      'During 17:30 IST reconciliation, Accounts spends 10 minutes cross-checking IOCL UPI UTR settlements against bank SMS. Adding UTR batch count + >5d overdue LGS count box on FM-DSS-CASHLESS Page 2 keeps ₹0 Cash audit trail printable on A4.',
    formatRef: 'FM-DSS-CASHLESS',
    createdAt: '2026-12-09T11:45:00+05:30',
  },
  {
    id: 'pin-seed-gdn-defective',
    stationId: 'godown_bay',
    phaseId: 'eod_lock',
    category: 'compliance',
    role: 'Godown I/C',
    title: 'Separate 14.2kg vs 19kg defective cylinders inside Blind EOD Stock Lock',
    details:
      'On FM-GDN-LOCK, defective cylinders are currently summed into one single bucket. Splitting defective 14.2kg and 19kg counts inside breakdown_json before Manager authentication prevents plant return mismatches without revealing book stock.',
    formatRef: 'FM-GDN-LOCK',
    createdAt: '2026-12-09T12:10:00+05:30',
  },
];

/**
 * Deterministic End-of-Day Improvement Review Rubric.
 * Models the token-optimal hierarchy:
 *   quick-check (pre-filter & UX) + 3 specialist checks (Ops, Security/RBAC, Schema) -> lead verdict.
 * @param {object} pin
 * @returns {{ verdict: 'ESSENTIAL' | 'NEXT_ITERATION' | 'DEFER', verdictLabel: string, confidence: number, specialists: Array<{role: string, modelTier: string, stance: string, note: string}>, buildSummary: string }}
 */
export function simulateCpoTriage(pin = {}) {
  const title = String(pin.title || '').trim();
  const details = String(pin.details || '').trim();
  const combined = `${title} ${details}`.toLowerCase();
  const category = String(pin.category || 'workflow').toLowerCase();
  const stationId = String(pin.stationId || 'cpo_hub');
  const formatRef = String(pin.formatRef || 'UNSPECIFIED');
  const role = String(pin.role || 'Staff');

  // Guardrail violation checks aligned with Vitaran project invariants
  const violatesCashless =
    /\b(accept cash|allow cash|cash payment|cash mode|bypass cashless|collect cash)\b/.test(combined) &&
    !/₹0 cash|zero cash|cashless/.test(combined);
  const violatesRbacBoundary =
    /\b(bypass|skip|disable)\b.*\b(vacancy|gate|lock|blind|head|rbac|auth)\b/.test(combined) ||
    /\b(rsp|pricing)\b.*\b(manager|platform_admin|superadmin|billing)\b/.test(combined) ||
    /\b(mobile_no|phone number)\b.*\b(chairman|board chair|executive)\b/.test(combined);
  const isVagueOrNoise = title.length < 8 && details.length < 15;

  if (violatesCashless || violatesRbacBoundary || isVagueOrNoise) {
    const reason = violatesCashless
      ? 'Violates Vitaran 100% Cashless (₹0 Cash) mandate.'
      : violatesRbacBoundary
        ? 'Conflicts with Zero-Trust RBAC, Blind Stock Lock, 6-Dept Gate, or Tier 3 PII boundary.'
        : 'Insufficient specification detail for safe engineering scoping.';

    return {
      verdict: 'DEFER',
      verdictLabel: 'Defer · Guardrail / Scope Hold',
      confidence: violatesCashless || violatesRbacBoundary ? 96 : 82,
      specialists: [
        {
          role: 'LPG Ops Lead',
          modelTier: 'specialist',
          stance: violatesCashless || violatesRbacBoundary ? 'REJECT' : 'NEEDS_CLARITY',
          note: violatesCashless
            ? 'Indane agency policy mandates 100% cashless delivery settlement; cash re-entry introduces leakage.'
            : 'Requires concrete operational trigger, cutoff IST impact, and A4 field mapping before queueing.',
        },
        {
          role: 'Security & RBAC Architect',
          modelTier: 'specialist',
          stance: violatesCashless || violatesRbacBoundary ? 'BLOCK' : 'HOLD',
          note: reason,
        },
        {
          role: 'Mobile/UX Designer',
          modelTier: 'quick-check',
          stance: 'HOLD',
          note: 'UI surface cannot expose bypassed controls or unverified mobile inputs on 390x844 viewports.',
        },
        {
          role: 'Backend/Schema Engineer',
          modelTier: 'specialist',
          stance: 'BLOCK',
          note: 'No schema or RPC override permitted that weakens RLS parity between demoStore.js and Supabase.',
        },
      ],
      buildSummary: `Lead verdict: DEFER. ${reason} Flagged for submitter (${role}) clarification; zero code changes queued.`,
    };
  }

  const isEssentialTrigger =
    category === 'compliance' ||
    category === 'bug' ||
    category === 'safety' ||
    /\b(stock|blind|lock|cashless|dss|utr|pad|lgs|vacancy|6-dept|corroborat|safety|defective|14\.2|19kg|head|buzz|cutoff|10:30|17:30|18:30|audit|expiry)\b/.test(
      combined
    ) ||
    ['FM-6DEPT', 'FM-DSS-CASHLESS', 'FM-GDN-LOCK', 'FM-GDN-SAFE', 'FM-MGR-AM', 'FM-MGR-PM'].includes(formatRef);

  if (isEssentialTrigger) {
    const confidence = stationId === 'billing_accounts' || stationId === 'godown_bay' || stationId === 'manager_supervisor' ? 93 : 89;
    return {
      verdict: 'ESSENTIAL',
      verdictLabel: 'Go · Essential Today',
      confidence,
      specialists: [
        {
          role: 'LPG Ops Lead',
          modelTier: 'specialist',
          stance: 'APPROVE',
          note: `Directly strengthens ${stationId} compliance & reconciliation before cutoff (${formatRef}).`,
        },
        {
          role: 'Security & RBAC Architect',
          modelTier: 'specialist',
          stance: 'PASS',
          note: 'Preserves ₹0 Cash rule, strict CSP (escapeHtml), Demo↔Live RBAC parity, and Tier 3 read-only isolation.',
        },
        {
          role: 'Mobile/UX Designer',
          modelTier: 'quick-check',
          stance: 'APPROVE',
          note: 'Clean A4 print block + stacked 390x844 mobile card fit; zero horizontal table overflow.',
        },
        {
          role: 'Backend/Schema Engineer',
          modelTier: 'specialist',
          stance: 'APPROVE',
          note: 'Compatible with canonical Supabase tables (breakdown_json / daily_sales_summaries / driver_vehicle_logs) via additive migration.',
        },
      ],
      buildSummary: `Lead verdict: ESSENTIAL (${confidence}% confidence). Prioritized for tonight's build batch targeting ${formatRef} at ${stationId}; awaiting explicit Human Build Clearance before patching code.`,
    };
  }

  return {
    verdict: 'NEXT_ITERATION',
    verdictLabel: 'Schedule · Next Iteration',
    confidence: 86,
    specialists: [
      {
        role: 'LPG Ops Lead',
        modelTier: 'specialist',
        stance: 'SUPPORT',
        note: `Useful workflow ergonomics for ${role} at ${stationId}, but current daily cutoffs remain unblocked without it.`,
      },
      {
        role: 'Security & RBAC Architect',
        modelTier: 'specialist',
        stance: 'PASS',
        note: 'No privilege escalation or PII boundary impact detected.',
      },
      {
        role: 'Mobile/UX Designer',
        modelTier: 'quick-check',
        stance: 'APPROVE',
        note: 'Batch with next UI polish sprint to minimize frontline retraining churn.',
      },
      {
        role: 'Backend/Schema Engineer',
        modelTier: 'specialist',
        stance: 'PASS',
        note: 'Zero urgent DDL migration required; can bundle with scheduled release.',
      },
    ],
    buildSummary: `Lead verdict: NEXT_ITERATION (86% confidence). Valid enhancement for ${formatRef}; queued in cpo_change_requests backlog without interrupting tonight's critical EOD patch.`,
  };
}

export const PHASE_SCENE_STATE = {
  opening: {
    spotlights: ['manager_supervisor', 'godown_bay'],
    shutters: { office: 'OPEN', godown: 'OPEN' },
    spotlightNote: {
      manager_supervisor: 'Attendance Muster & 6-Dept Zero-Vacancy Gate',
      godown_bay: 'Opening Stock & Daily Safety Check',
    },
  },
  morning_report: {
    spotlights: ['manager_supervisor', 'head_command'],
    shutters: { office: 'OPEN', godown: 'OPEN' },
    spotlightNote: {
      manager_supervisor: '10:30 AM Morning Report Cutoff',
      head_command: 'Agency Head Review & Reminder Buzz',
    },
  },
  midday_ops: {
    spotlights: ['billing_accounts', 'godown_bay', 'fleet_east_west'],
    shutters: { office: 'OPEN', godown: 'OPEN' },
    spotlightNote: {
      billing_accounts: 'Outbound Delivery Memos',
      godown_bay: 'Bay Load Out / In Verification',
      fleet_east_west: 'East & West 3W Deliveries',
    },
  },
  evening_report: {
    spotlights: ['billing_accounts', 'manager_supervisor', 'head_command'],
    shutters: { office: 'OPEN', godown: 'OPEN' },
    spotlightNote: {
      billing_accounts: '2-Page Cashless DSS Reconciliation',
      manager_supervisor: '4-Way Corroboration & PM Report',
      head_command: 'Evening Brief Ack & Sanctions',
    },
  },
  eod_lock: {
    spotlights: ['godown_bay', 'cpo_hub'],
    shutters: { office: 'CLOSED', godown: 'CLOSED' },
    spotlightNote: {
      godown_bay: 'Blind Stock Lock — Shutters Sealed',
      cpo_hub: 'End-of-Day Review & Build Clearance',
    },
  },
};

export const PERSONNEL_ROSTER = [
  { id: 'p_mgr', name: 'Manager (Operations Manager)', roleLabel: 'Manager', roleKeys: ['OPS_MANAGER'], department: 'Manager', stationId: 'manager_supervisor', mainPos: [-4.2, 0, -0.2], color: '#15803D', defaultAbsent: false, secondaryCoverById: null, secondaryPos: null, archetype: 'office_manager', visualCue: 'Emerald Blazer, Tie & Report Clipboard', facingY: 0.05 },
  { id: 'p_sup', name: 'Supervisor (Shift Supervisor)', roleLabel: 'Supervisor (Shift Supervisor)', roleKeys: ['SHIFT_SUPERVISOR'], department: 'Supervisor', stationId: 'manager_supervisor', mainPos: [-3.0, 0, -0.2], color: '#047857', defaultAbsent: false, secondaryCoverById: null, secondaryPos: null, archetype: 'field_supervisor', visualCue: 'High-Vis Safety Vest, Cap & Walkie-Talkie', facingY: -0.2 },
  { id: 'p_acct', name: 'Accounts Clerk', roleLabel: 'Accounts Clerk', roleKeys: ['ACCOUNTS'], department: 'Accounts', stationId: 'billing_accounts', mainPos: [-7.3, 0, 3.6], color: '#0F766E', defaultAbsent: false, secondaryCoverById: null, secondaryPos: null, archetype: 'accounts_auditor', visualCue: 'Eyeglasses, Teal Waistcoat & Open Ledger', facingY: 0.22 },
  { id: 'p_bill', name: 'Billing Clerk', roleLabel: 'Billing Clerk', roleKeys: ['BILLING_CLERK'], department: 'Billing', stationId: 'billing_accounts', mainPos: [-4.9, 0, 3.6], color: '#0B57D0', defaultAbsent: false, secondaryCoverById: 'p_acct', secondaryPos: [-3.9, 0, 3.6], archetype: 'billing_clerk', visualCue: 'Royal Blue Saree, Hair Bun & POS Terminal', facingY: -0.14 },
  { id: 'p_gdn', name: 'Godown Keeper', roleLabel: 'Godown Keeper', roleKeys: ['GODOWN_KEEPER'], department: 'Godown', stationId: 'godown_bay', mainPos: [4.2, 0, 1.0], color: '#6D28D9', defaultAbsent: false, secondaryCoverById: 'p_sup', secondaryPos: [3.2, 0, 1.0], archetype: 'godown_keeper', visualCue: 'Yellow Hard Hat, Safety Harness & Mini LPG Cylinder', facingY: -0.35 },
  { id: 'p_drv', name: 'Driver / Delivery', roleLabel: 'Driver / Delivery', roleKeys: ['DRIVER', 'CO_DRIVER', 'MECHANIC'], department: 'Driver / Delivery / Mechanic', stationId: 'fleet_east_west', mainPos: [-1.4, 0, 5.4], color: '#D97706', defaultAbsent: false, secondaryCoverById: 'p_gdn', secondaryPos: [-2.4, 0, 5.4], archetype: 'fleet_driver', visualCue: 'Driver Visor Cap, Satchel & Steering Wheel', facingY: 0.24 },
];

export function getRoleFillRequirements(viewRole) {
  const role = String(viewRole || '').trim();
  const map = {
    BILLING_CLERK: {
      roleLabel: 'Billing Clerk',
      personSlotId: 'p_bill',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'bill_memo_out',
          phaseId: 'midday_ops',
          cutoff: '12:30 IST',
          stationId: 'billing_accounts',
          reportId: 'billing_delivery_memo',
          title: 'Issue Outbound Delivery Memo (Gate Pass)',
          actionHint: 'Log billing_out_at & 100% cashless manifest before fleet dispatch.',
          portalRoute: '/billing',
          portalLabel: 'Open Billing Desk',
        },
        {
          id: 'bill_gate_in',
          phaseId: 'evening_report',
          cutoff: '17:00 IST',
          stationId: 'billing_accounts',
          reportId: 'billing_delivery_memo',
          title: 'Record Return Billing & 100% Cashless Split',
          actionHint: 'Stamp billing_in_at with UPI / POS / Prepaid split (₹0 Cash).',
          portalRoute: '/billing',
          portalLabel: 'Open Billing Desk',
        },
      ],
    },
    ACCOUNTS: {
      roleLabel: 'Accounts',
      personSlotId: 'p_acct',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'acct_pad_check',
          phaseId: 'opening',
          cutoff: '08:30 IST',
          stationId: 'billing_accounts',
          reportId: 'accounts_pad_lgs_ledger',
          title: 'Check IOCL PAD Tank (<₹3L) & LGS >5d Aging',
          actionHint: 'Verify PAD balance floor & flag overdue commercial credit accounts.',
          portalRoute: '/accounts',
          portalLabel: 'Open Accounts Desk',
        },
        {
          id: 'acct_cashless_dss',
          phaseId: 'evening_report',
          cutoff: '17:30 IST',
          stationId: 'billing_accounts',
          reportId: 'accounts_cashless_dss',
          title: 'Submit 2-Page 100% Cashless DSS (₹0 Cash)',
          actionHint: 'Reconcile UPI, POS & Prepaid totals to gross_sales_inr.',
          portalRoute: '/accounts',
          portalLabel: 'Open Accounts Desk',
        },
        {
          id: 'acct_dss_lock',
          phaseId: 'eod_lock',
          cutoff: '18:30 IST',
          stationId: 'billing_accounts',
          reportId: 'accounts_cashless_dss',
          title: 'Verify Settlement & Push DSS PDF to Print Queue',
          actionHint: 'Lock daily_sales_summaries & stage A4 DSS PDF for Supervisor archive.',
          portalRoute: '/accounts',
          portalLabel: 'Open Accounts Desk',
        },
      ],
    },
    GODOWN_KEEPER: {
      roleLabel: 'Godown Keeper',
      personSlotId: 'p_gdn',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'gdn_opening_safety',
          phaseId: 'opening',
          cutoff: '08:45 IST',
          stationId: 'godown_bay',
          reportId: 'godown_safety_receipts',
          title: 'Log Opening Stock & PESO Safety Checklist',
          actionHint: 'Submit 14.2kg / 19kg / 5kg opening counts & godown_ic_at safety signoff.',
          portalRoute: '/godown',
          portalLabel: 'Open Godown Bay',
        },
        {
          id: 'gdn_bay_out_in',
          phaseId: 'midday_ops',
          cutoff: '12:30 IST',
          stationId: 'godown_bay',
          reportId: 'godown_safety_receipts',
          title: 'Verify Bay Out Loading & Bay In Empties',
          actionHint: 'Stamp godown_out_at on dispatch and godown_in_at on return.',
          portalRoute: '/godown',
          portalLabel: 'Open Godown Bay',
        },
        {
          id: 'gdn_blind_eod',
          phaseId: 'eod_lock',
          cutoff: '18:30 IST',
          stationId: 'godown_bay',
          reportId: 'godown_blind_eod_lock',
          title: 'Submit Blind EOD Physical Stock Count',
          actionHint: 'Enter physical closing counts before book tally reveal.',
          portalRoute: '/godown',
          portalLabel: 'Open Godown Bay',
        },
      ],
    },
    DRIVER: {
      roleLabel: 'Driver / Delivery',
      personSlotId: 'p_drv',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'drv_pretrip',
          phaseId: 'opening',
          cutoff: '08:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_trip_corroboration',
          title: 'Complete Morning Pre-Trip Check',
          actionHint: 'Check tyres, brakes, valve caps & extinguisher readiness.',
          portalRoute: '/driver',
          portalLabel: 'Open Driver Workbench',
        },
        {
          id: 'drv_deliveries',
          phaseId: 'midday_ops',
          cutoff: '12:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_trip_corroboration',
          title: 'Start Trip & Log 100% Cashless Deliveries',
          actionHint: 'Tap driver_started_at & collect UPI / POS / Prepaid only.',
          portalRoute: '/driver',
          portalLabel: 'Open Driver Workbench',
        },
        {
          id: 'drv_close_logbook',
          phaseId: 'evening_report',
          cutoff: '17:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_vehicle_logbook_7sec',
          title: 'Submit Trip Return & 7-Sec Vehicle Logbook',
          actionHint: 'Enter closing odometer, empty returns & logbook signoff.',
          portalRoute: '/logbook',
          portalLabel: 'Open Vehicle Logbook',
        },
      ],
    },
    CO_DRIVER: {
      roleLabel: 'Co-Driver / Delivery',
      personSlotId: 'p_drv',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'drv_pretrip',
          phaseId: 'opening',
          cutoff: '08:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_trip_corroboration',
          title: 'Complete Morning Pre-Trip Check',
          actionHint: 'Check tyres, brakes, valve caps & extinguisher readiness.',
          portalRoute: '/driver',
          portalLabel: 'Open Driver Workbench',
        },
        {
          id: 'drv_deliveries',
          phaseId: 'midday_ops',
          cutoff: '12:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_trip_corroboration',
          title: 'Start Trip & Log 100% Cashless Deliveries',
          actionHint: 'Record East/West consumer deliveries with ₹0 Cash.',
          portalRoute: '/driver',
          portalLabel: 'Open Driver Workbench',
        },
        {
          id: 'drv_close_logbook',
          phaseId: 'evening_report',
          cutoff: '17:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_vehicle_logbook_7sec',
          title: 'Submit Trip Return & 7-Sec Vehicle Logbook',
          actionHint: 'Enter closing odometer, empty returns & logbook signoff.',
          portalRoute: '/logbook',
          portalLabel: 'Open Vehicle Logbook',
        },
      ],
    },
    MECHANIC: {
      roleLabel: 'Mechanic',
      personSlotId: 'p_drv',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'mech_morning',
          phaseId: 'opening',
          cutoff: '08:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_vehicle_logbook_7sec',
          title: 'Verify Fleet Mechanical & Safety Readiness',
          actionHint: 'Inspect spark arrestors, hoses, tyres & safety gear.',
          portalRoute: '/forms',
          portalLabel: 'Open Fleet Forms',
        },
        {
          id: 'mech_defects',
          phaseId: 'evening_report',
          cutoff: '17:30 IST',
          stationId: 'fleet_east_west',
          reportId: 'fleet_vehicle_logbook_7sec',
          title: 'Log Vehicle Repairs & Post-Trip Defect Signoff',
          actionHint: 'Record fleet repairs & Section 6 mechanical clearance.',
          portalRoute: '/forms',
          portalLabel: 'Open Fleet Forms',
        },
      ],
    },
    SHIFT_SUPERVISOR: {
      roleLabel: 'Supervisor (Shift Supervisor)',
      personSlotId: 'p_sup',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'sup_attendance_tasking',
          phaseId: 'opening',
          cutoff: '08:45 IST',
          stationId: 'manager_supervisor',
          reportId: 'mgr_6dept_vacancy_gate',
          title: 'Mark Attendance Muster, Daily Tasking & Verify Godown Safety',
          actionHint: 'Lock morning attendance, issue tasking & stamp sup_verified_at.',
          portalRoute: '/forms',
          portalLabel: 'Open Supervisor Forms',
        },
        {
          id: 'sup_vacancy_check',
          phaseId: 'morning_report',
          cutoff: '10:15 IST',
          stationId: 'manager_supervisor',
          reportId: 'mgr_6dept_vacancy_gate',
          title: 'Ensure 5 Subordinate Depts Covered (No Vacancy)',
          actionHint: 'Assign secondary cover if any desk is absent before 10:30 cutoff.',
          portalRoute: '/forms',
          portalLabel: 'Open Supervisor Forms',
        },
        {
          id: 'sup_eod_archive',
          phaseId: 'eod_lock',
          cutoff: '18:30 IST',
          stationId: 'manager_supervisor',
          reportId: 'mgr_evening_report_archive',
          title: 'Clear A4 Print Queue & PC/HDD EOD Archive',
          actionHint: 'Confirm A4 print filing & upload EOD PC/HDD archive receipt.',
          portalRoute: '/forms',
          portalLabel: 'Open Print & Archive',
        },
      ],
    },
    OPS_MANAGER: {
      roleLabel: 'Manager (Operations Manager)',
      personSlotId: 'p_mgr',
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'mgr_vacancy_gate',
          phaseId: 'opening',
          cutoff: '10:15 IST',
          stationId: 'manager_supervisor',
          reportId: 'mgr_6dept_vacancy_gate',
          title: 'Clear 6-Dept Zero-Vacancy Gate & Attendance',
          actionHint: 'Verify all 6 departments hold primary, handover, or secondary cover.',
          portalRoute: '/manager',
          portalLabel: 'Open Manager Desk',
        },
        {
          id: 'mgr_am_report',
          phaseId: 'morning_report',
          cutoff: '10:30 IST',
          stationId: 'manager_supervisor',
          reportId: 'mgr_morning_report',
          title: 'Submit AM 10:30 Morning Report to Agency Head',
          actionHint: 'Send FM-MGR-AM once Godown opening & 6-Dept gate pass.',
          portalRoute: '/manager',
          portalLabel: 'Open Manager Desk',
        },
        {
          id: 'mgr_pm_report',
          phaseId: 'evening_report',
          cutoff: '17:30 IST',
          stationId: 'manager_supervisor',
          reportId: 'mgr_evening_report_archive',
          title: '4-Way Trip Corroboration & PM 17:30 Report',
          actionHint: 'Close all trips, verify DSS & submit FM-MGR-PM to Agency Head.',
          portalRoute: '/manager',
          portalLabel: 'Open Manager Desk',
        },
        {
          id: 'mgr_eod_auth',
          phaseId: 'eod_lock',
          cutoff: '18:30 IST',
          stationId: 'godown_bay',
          reportId: 'godown_blind_eod_lock',
          title: 'Authenticate Blind EOD Physical Stock Lock',
          actionHint: 'Review Godown blind physical count & authenticate EOD lock.',
          portalRoute: '/manager',
          portalLabel: 'Open Manager Desk',
        },
      ],
    },
    AGENCY_HEAD: {
      roleLabel: 'Agency Head (Agency Head)',
      personSlotId: null,
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'head_am_ack',
          phaseId: 'morning_report',
          cutoff: '10:45 IST',
          stationId: 'head_command',
          reportId: 'head_command_brief_ack',
          title: 'Acknowledge AM Brief or Send Reminder Buzz',
          actionHint: 'Review FM-MGR-AM digest or trigger WhatsApp buzz if overdue.',
          portalRoute: '/head',
          portalLabel: 'Open Agency Head Command',
        },
        {
          id: 'head_rsp_sanction',
          phaseId: 'midday_ops',
          cutoff: '12:30 IST',
          stationId: 'head_command',
          reportId: 'head_expense_sanction',
          title: 'Review Indane RSP & Pending >₹5k Sanctions',
          actionHint: 'Approve ≤₹5k claims, recommend >₹5k, and manage locked RSP rates.',
          portalRoute: '/head',
          portalLabel: 'Open Agency Head Command',
        },
        {
          id: 'head_pm_ack',
          phaseId: 'evening_report',
          cutoff: '17:45 IST',
          stationId: 'head_command',
          reportId: 'head_command_brief_ack',
          title: 'Acknowledge PM Brief & Delegated Outputs',
          actionHint: 'Verify evening reconciliation, delegated closures & PAD floor.',
          portalRoute: '/head',
          portalLabel: 'Open Agency Head Command',
        },
        {
          id: 'head_eod_clear',
          phaseId: 'eod_lock',
          cutoff: '18:30 IST',
          stationId: 'cpo_hub',
          reportId: 'cpo_eod_clearance',
          title: 'Review EOD Stock Lock & Review Build Clearance',
          actionHint: 'Countersign EOD stock & triage staff Review improvement requests.',
          portalRoute: '/head',
          portalLabel: 'Open Agency Head Command',
        },
      ],
    },
    SUPERADMIN: {
      roleLabel: 'Platform Admin (Superadmin)',
      personSlotId: null,
      isReadOnly: false,
      readOnlyNote: '',
      tasks: [
        {
          id: 'sa_agency_cfg',
          phaseId: 'opening',
          cutoff: '08:30 IST',
          stationId: 'head_command',
          reportId: 'head_command_brief_ack',
          title: 'Verify Agency Identity, Roles & Onboarding Setup',
          actionHint: 'Manage distributor name/emblem, active roles, and Agency Head/Manager onboarding.',
          portalRoute: '/superadmin',
          portalLabel: 'Open Platform Admin Setup',
        },
        {
          id: 'sa_cpo_clear',
          phaseId: 'eod_lock',
          cutoff: '18:30 IST',
          stationId: 'cpo_hub',
          reportId: 'cpo_eod_clearance',
          title: 'Run End-of-Day Review & Build Clearance',
          actionHint: 'Review queued campus pins & grant Go-Ahead clearance.',
          portalRoute: '/superadmin',
          portalLabel: 'Open Platform Admin Setup',
        },
      ],
    },
    BOARD_CHAIR: {
      roleLabel: 'Board Chair (Boardroom)',
      personSlotId: null,
      isReadOnly: true,
      readOnlyNote: 'Boardroom Read-Only — zero daily forms to fill; monitor >₹5k escalations & PAD alerts on /executive.',
      tasks: [],
    },
    EXECUTIVE_DIRECTOR: {
      roleLabel: 'Executive Director (Boardroom)',
      personSlotId: null,
      isReadOnly: true,
      readOnlyNote: 'Boardroom Read-Only — zero daily forms to fill; monitor live operational posture.',
      tasks: [],
    },
  };

  return (
    map[role] || {
      roleLabel: role || 'Staff',
      personSlotId: null,
      isReadOnly: true,
      readOnlyNote: 'Read-only operational overview.',
      tasks: [],
    }
  );
}

const ALL_FLOW_STATION_IDS = [
  'head_command',
  'manager_supervisor',
  'billing_accounts',
  'godown_bay',
  'fleet_east_west',
  'cpo_hub',
];

const ALL_STATIONS_WILDCARD = {
  head_command: '*',
  manager_supervisor: '*',
  billing_accounts: '*',
  godown_bay: '*',
  fleet_east_west: '*',
  cpo_hub: '*',
};

/**
 * Returns the RBAC flow scope, editable station/report allowlist, and primary
 * camera focus for a given active viewRole.
 * @param {string} viewRole
 */
export function getRoleFlowScope(viewRole) {
  const role = String(viewRole || '').trim();

  if (role === 'SUPERADMIN') {
    return {
      viewRole: role,
      canInspectAll: true,
      canTriageCpo: true,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: true,
      editableStations: [...ALL_FLOW_STATION_IDS],
      allowedReportIdsByStation: { ...ALL_STATIONS_WILDCARD },
      primaryStationId: 'head_command',
      primaryCameraPreset: 'overview',
    };
  }

  if (role === 'AGENCY_HEAD') {
    return {
      viewRole: role,
      canInspectAll: true,
      canTriageCpo: true,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: true,
      editableStations: [...ALL_FLOW_STATION_IDS],
      allowedReportIdsByStation: { ...ALL_STATIONS_WILDCARD },
      primaryStationId: 'head_command',
      primaryCameraPreset: 'office',
    };
  }

  if (role === 'OPS_MANAGER') {
    return {
      viewRole: role,
      canInspectAll: false,
      canTriageCpo: false,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: true,
      editableStations: ['manager_supervisor', 'billing_accounts', 'godown_bay', 'fleet_east_west'],
      allowedReportIdsByStation: {
        manager_supervisor: '*',
        billing_accounts: '*',
        godown_bay: '*',
        fleet_east_west: '*',
      },
      primaryStationId: 'manager_supervisor',
      primaryCameraPreset: 'office',
    };
  }

  if (role === 'SHIFT_SUPERVISOR') {
    return {
      viewRole: role,
      isExecutiveOverview: false,
      canInspectAll: false,
      canTriageCpo: false,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: false,
      editableStations: ['manager_supervisor'],
      allowedReportIdsByStation: {
        manager_supervisor: ['mgr_6dept_vacancy_gate', 'mgr_evening_report_archive'],
      },
      primaryStationId: 'manager_supervisor',
      primaryCameraPreset: 'office',
    };
  }

  if (role === 'BILLING_CLERK') {
    return {
      viewRole: role,
      canInspectAll: false,
      canTriageCpo: false,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: false,
      editableStations: ['billing_accounts'],
      allowedReportIdsByStation: {
        billing_accounts: ['billing_delivery_memo'],
      },
      primaryStationId: 'billing_accounts',
      primaryCameraPreset: 'office',
    };
  }

  if (role === 'ACCOUNTS') {
    return {
      viewRole: role,
      canInspectAll: false,
      canTriageCpo: false,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: false,
      editableStations: ['billing_accounts'],
      allowedReportIdsByStation: {
        billing_accounts: ['accounts_cashless_dss', 'accounts_pad_lgs_ledger'],
      },
      primaryStationId: 'billing_accounts',
      primaryCameraPreset: 'office',
    };
  }

  if (role === 'GODOWN_KEEPER') {
    return {
      viewRole: role,
      canInspectAll: false,
      canTriageCpo: false,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: false,
      editableStations: ['godown_bay'],
      allowedReportIdsByStation: {
        godown_bay: '*',
      },
      primaryStationId: 'godown_bay',
      primaryCameraPreset: 'godown',
    };
  }

  if (role === 'DRIVER' || role === 'CO_DRIVER' || role === 'MECHANIC') {
    return {
      viewRole: role,
      canInspectAll: false,
      canTriageCpo: false,
      canEditOwnDocs: true,
      canSubmitSuggestions: true,
      canSeeOtherStaffPii: false,
      editableStations: ['fleet_east_west'],
      allowedReportIdsByStation: {
        fleet_east_west: '*',
      },
      primaryStationId: 'fleet_east_west',
      primaryCameraPreset: 'fleet',
    };
  }

  if (role === 'EXECUTIVE_DIRECTOR' || role === 'BOARD_CHAIR') {
    return {
      viewRole: role,
      isExecutiveOverview: true,
      canInspectAll: false,
      canTriageCpo: false,
      canEditOwnDocs: false,
      canSubmitSuggestions: false,
      canSeeOtherStaffPii: false,
      editableStations: [],
      allowedReportIdsByStation: {},
      primaryStationId: 'head_command',
      primaryCameraPreset: 'overview',
    };
  }

  return {
    viewRole: role,
    isExecutiveOverview: false,
    canInspectAll: false,
    canTriageCpo: false,
    canEditOwnDocs: false,
    canSubmitSuggestions: false,
    canSeeOtherStaffPii: false,
    editableStations: [],
    allowedReportIdsByStation: {},
    primaryStationId: 'head_command',
    primaryCameraPreset: 'overview',
  };
}
