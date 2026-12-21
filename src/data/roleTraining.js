// ============================================================================
// AUTHORIZED ROLE-SCOPED JOB READING (SOP) & KNOWLEDGE TEST MODULES
// Strictly scoped: each user ONLY accesses reading & quiz content authorized
// for their own role (Zero cross-role operational exposure).
// ============================================================================

export const ROLE_TRAINING_MODULES = {
  DRIVER: {
    role: 'DRIVER',
    title: 'Delivery Driver — Authorized Field Operations & Safety Guide',
    scopeBadge: 'Authorized for Driver Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Morning 10-Point Pre-Trip Check & Odometer Chain',
        points: [
          'Inspect PESO spark arrestor, green-zone DCP fire extinguisher, brakes, tyres, lights, vertical cylinder stacking, chains/gate lock, safety caps, 1906 danger signage, and full PPE.',
          'Your Start Odometer is locked to the previous evening’s verified closing reading (+2 km tolerance only). Log diesel fuel entries only when actually refuelled.',
        ],
      },
      {
        heading: '2. 100% Cashless Payments (Zero Cash Policy)',
        points: [
          'Vitaran LPG Agency operates strictly 100% cashless. Do NOT accept currency notes for cylinder deliveries.',
          'Collect payments ONLY via the Official Indane/IOCL UPI QR or Agency POS Terminal (or verified Prepaid/SDMS online orders). Never use any personal UPI QR.',
        ],
      },
      {
        heading: '3. Blind Evening Closing, Camera Odometer & 1906 Protocol',
        points: [
          'Submit your blind Close Trip count (Delivered, Undelivered with exact reason codes, Empty Returned, Leak/Defective) along with a live camera End Odometer photo.',
          'If any customer reports a gas leak smell, shut the regulator immediately, ventilate the room, avoid all electrical switches, and escalate on 1906 / Agency Emergency Desk.',
        ],
      },
    ],
    quiz: [
      {
        q: 'A consumer offers physical currency notes (cash) for a 14.2 kg refill delivery. What must the Driver do?',
        options: [
          'Collect cash temporarily and transfer from personal UPI later',
          'Decline cash politely and accept ONLY Agency UPI, POS Machine, or Prepaid/SDMS Online',
          'Leave the cylinder without recording payment',
          'Accept cash and hand it directly to Godown Keeper',
        ],
        answerIndex: 1,
        explanation: 'VITARAN is strictly 100% cashless with zero cash sales. Personal UPI and cash handling are prohibited.',
      },
      {
        q: 'Why must cylinders always be stacked strictly upright/vertical during delivery transport?',
        options: [
          'To keep LPG in liquid phase from entering the valve/PR and comply with OISD-STD-150',
          'Only to fit more cylinders inside the delivery vehicle',
          'Only required during monsoon days',
          'It is optional for 19 kg cylinders',
        ],
        answerIndex: 0,
        explanation: 'Upright stacking prevents liquid LPG valve impingement/leakage and is mandatory under OISD-STD-150.',
      },
      {
        q: 'If 3 cylinders return undelivered in the evening, what does Close Trip require?',
        options: [
          'Ignore reasons and enter only delivered count',
          'Classify all 3 undelivered cylinders into exact reason counters + attach a live camera End Odometer photo',
          'Carry them home overnight',
          'Mark all 3 as defective',
        ],
        answerIndex: 1,
        explanation: 'Every undelivered cylinder must match exact rejection reasons and be backed by a live End Odometer camera photo.',
      },
      {
        q: 'What is mandatory before submitting Start Trip in the morning?',
        options: [
          'Completing the 10-point vehicle safety check and confirming loaded filled cylinder count',
          'Asking Agency Head to unlock Billing DSS',
          'Filing office tax registers',
          'Clearing Godown bay monthly electrical audit',
        ],
        answerIndex: 0,
        explanation: 'Pre-trip 10-point OISD/CMVR verification and loaded cylinder count confirmation are mandatory before dispatch.',
      },
    ],
  },

  CO_DRIVER: {
    role: 'CO_DRIVER',
    title: 'Co-Driver / Deliveryman — Authorized Field Assistance & Kitchen Safety SOP',
    scopeBadge: 'Authorized for Co-Driver Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Safe Handling, PPE & Staircase Transit',
        points: [
          'Always carry VITARAN ID card and wear steel-toe safety shoes and agency uniform. Never roll or drop cylinders; use proper handling grip with safety cap intact.',
          'Check seal & weight integrity at consumer doorstep before connecting.',
        ],
      },
      {
        heading: '2. 100% Cashless Collection Discipline',
        points: [
          'Cash sales are strictly zero. Assist consumers in paying only through Agency UPI, Agency POS Machine, or verified Prepaid SDMS delivery code.',
        ],
      },
      {
        heading: '3. Consumer Kitchen Safety & Leak Response',
        points: [
          'Verify Suraksha LPG hose condition (replace every 5 years / immediately if cracked) and confirm zero leak using soap-bubble check.',
        ],
      },
    ],
    quiz: [
      {
        q: 'Which footwear is mandatory for LPG delivery personnel during loading and doorstep delivery?',
        options: [
          'Open rubber slippers for faster stairs',
          'Steel-toe safety shoes with VITARAN uniform and ID',
          'Barefoot inside consumer quarters',
          'Any sports sandals',
        ],
        answerIndex: 1,
        explanation: 'IOCL MDG & HSSC HYC/Q3201 require steel-toe safety shoes, uniform, and agency ID at all times.',
      },
      {
        q: 'How must payments be collected if a consumer does not have a Prepaid order?',
        options: [
          'Cash only',
          'Driver/Co-Driver personal GPay',
          'Strictly Agency UPI or Agency POS Terminal',
          'Credit IOUs without invoice',
        ],
        answerIndex: 2,
        explanation: '100% cashless policy allows only Agency UPI, POS Machine, or Prepaid SDMS.',
      },
      {
        q: 'If you smell mercaptan gas odour when removing a safety cap, what should you do?',
        options: [
          'Test with a matchstick',
          'Immediately refit dummy safety cap, isolate to Defective/Leak slot, and ensure zero ignition sources',
          'Install it inside the kitchen anyway',
          'Wash with hot water',
        ],
        answerIndex: 1,
        explanation: 'Never use flames. Cap and isolate any suspected valve pin leak safely for Defective Bay return.',
      },
      {
        q: 'When checking Suraksha hose at a customer kitchen, what action is safe?',
        options: [
          'Tape over small cracks with black insulation tape',
          'Advise replacement immediately through authorized channel if perished/expired',
          'Use plastic garden pipe temporarily',
          'Stretch hose behind the stove burner',
        ],
        answerIndex: 1,
        explanation: 'Cracked or expired hoses must be replaced immediately with BIS-certified Suraksha LPG hose.',
      },
    ],
  },

  GODOWN_KEEPER: {
    role: 'GODOWN_KEEPER',
    title: 'Godown Keeper — Authorized Storage, Gate Control & SQC SOP',
    scopeBadge: 'Authorized for Godown Keeper Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Opening Stock, Plant Receipt & Daily SQC Inspection',
        points: [
          'Record Opening Physical Stock before morning dispatch. On bottling plant receipt trucks, weigh Statistical Quality Control (SQC) samples on a Legal Metrology stamped scale and isolate any underweight/pin-leak cylinders.',
        ],
      },
      {
        heading: '2. Blind Morning Gate Out & Evening Gate In',
        points: [
          'Count physically loaded 14.2kg / 19kg / 5kg cylinders independently during Gate Out. In the evening, perform a strictly BLIND Gate In count of Empty Returned, Undelivered Filled, and Leak/Defective cylinders without copying driver figures.',
        ],
      },
      {
        heading: '3. OISD-STD-144 Fire Safety & Direct Escalation',
        points: [
          'Maintain 3-meter perimeter clearance, segregated Filled vs Empty vs Defective bays, Green-Zone DCP extinguishers, and dry sand buckets. Staggered Godown Safety Checklists route directly to Manager for lock.',
        ],
      },
    ],
    quiz: [
      {
        q: 'When recording Evening Gate In at the godown, how must Godown Keeper count returned empties and undelivered filled cylinders?',
        options: [
          'Copy whatever number the Driver verbally states',
          'Perform an independent BLIND physical count at the gate',
          'Wait until next morning',
          'Ask Billing Clerk to guess the count',
        ],
        answerIndex: 1,
        explanation: 'Independent blind dual entry prevents collusion and immediately surfaces 4-way variances to Manager.',
      },
      {
        q: 'Under OISD-STD-144, where must defective or leaking cylinders received from plant or field be placed?',
        options: [
          'Mixed with regular filled stock in Bay A',
          'Segregated inside the marked Defective / Evacuation Bay with dummy nut/safety cap fitted',
          'Behind the main entry gate outdoors in direct sun',
          'Inside the showroom desk area',
        ],
        answerIndex: 1,
        explanation: 'Defective/leaking cylinders must be capped and segregated in the marked Defective Bay for plant return.',
      },
      {
        q: 'Where do submitted Staggered Godown Safety Checklists route for verification and lock?',
        options: [
          'Billing Clerk',
          'Directly to Manager',
          'Driver team',
          'Accounts Desk',
        ],
        answerIndex: 1,
        explanation: 'Godown safety checklists route directly from Godown Incharge to Manager.',
      },
      {
        q: 'What weight verification rule applies to weighing scales inside the Godown?',
        options: [
          'Only annual guess check',
          'Checked daily against standard 10kg/20kg test weights with valid Legal Metrology stamping',
          'Calibration seal is not required',
          'Only used once a quarter',
        ],
        answerIndex: 1,
        explanation: 'Legal Metrology stamping and routine standard test weight checks ensure accurate SQC compliance.',
      },
    ],
  },

  SHIFT_SUPERVISOR: {
    role: 'SHIFT_SUPERVISOR',
    title: 'Supervisor — Authorized Office Documentation, Godown, Driver & Supervision SOP',
    scopeBadge: 'Authorized for Supervisor Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Office Documentation & Physical Filing (Primary Role)',
        points: [
          'Supervisor holds primary responsibility for organizing, auditing serial numbers, and certifying physical Office Documentation & Filing Registers in /forms (vehicle 31-day binders, training undertakings, PESO/LM folders, and compliance binders).',
        ],
      },
      {
        heading: '2. Subordinate Delegated Task Gatekeeper & Driver/Godown Oversight',
        points: [
          'Review completed tasks from Operational Staff carefully: Authorize accurate completions to Manager for Final OK, or Return incomplete work to the assignee without exposing Manager/Command origins. Monitor Godown Gate Out and Vehicle Logbook / Driver delivery aspects cleanly.',
        ],
      },
      {
        heading: '3. Godown Incharge Roster Flexibility',
        points: [
          'When formally assigned as Acting Godown Incharge by Manager (with info to Agency Head), Supervisor may operate Gate Out/In and Staggered Godown Safety Checklists cleanly.',
        ],
      },
    ],
    quiz: [
      {
        q: 'What is Supervisor’s primary functional responsibility regarding daily paperwork and registers?',
        options: [
          'Office Documentation, serial check & physical filing certification in /forms',
          'Handling cash deposits at the bank',
          'Changing Agency Head RSP pricing',
          'Driving commercial heavy trucks',
        ],
        answerIndex: 0,
        explanation: 'Supervisor is the primary custodian of Office Documentation & Filing Registers.',
      },
      {
        q: 'When a subordinate marks an assigned task as Done, what are Supervisor’s two lawful actions?',
        options: [
          'Delete the task permanently',
          'Authorize → Manager (if verified) OR Return to Staff (if incomplete)',
          'Forward directly to Agency Head bypassing Manager',
          'Reassign it to Billing Clerk without notes',
        ],
        answerIndex: 1,
        explanation: 'Supervisor acts as the verification gate before Manager gives Final OK for EOD consolidation.',
      },
      {
        q: 'Can Supervisor act as Godown Incharge when the regular Godown Keeper is away?',
        options: [
          'Never under any circumstances',
          'Yes, when formally assigned by Manager (which triggers an automatic Info alert to Agency Head)',
          'Only if approved by Accounts Desk',
          'By editing database config directly',
        ],
        answerIndex: 1,
        explanation: 'Manager assigns active Godown Incharge (including Supervisor), logging it to Agency Head.',
      },
      {
        q: 'Why must Supervisor keep Manager/Command origin details restricted from subordinate screens?',
        options: [
          'To preserve chain-of-command discipline and role-scoped visibility',
          'To save disk space',
          'Because drivers cannot read dates',
          'To delay tasks',
        ],
        answerIndex: 0,
        explanation: 'Operational Staff only see task title and completion due date; command discussions stay restricted to Command & Management.',
      },
    ],
  },

  BILLING_CLERK: {
    role: 'BILLING_CLERK',
    title: 'Billing Clerk — Authorized Invoicing, Digital Tally & DSS Stage 1 SOP',
    scopeBadge: 'Authorized for Billing Clerk Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Morning SDMS Invoice & POS Allocation',
        points: [
          'Select the delivery vehicle, verify assigned Driver/Co-Driver and POS Terminal ID, assign Area Codes (1–12), and issue exact filled counts across 14.2kg, 19kg, and 5kg FTL.',
        ],
      },
      {
        heading: '2. 100% Cashless Evening Tally (Zero Cash)',
        points: [
          'VITARAN accepts NO cash sales. Reconcile delivered invoices strictly across Agency UPI, POS Machine batch totals (attach live slip photo), and Prepaid / SDMS Online adjustments so variance equals ₹0.00.',
        ],
      },
      {
        heading: '3. DSS Stage 1 Authentication',
        points: [
          'Pull latest tallied trip figures (plus counter PR/Suraksha Hose issues) into Daily Sales Summary (DSS) and digitally authenticate Stage 1 for independent verification by Accounts.',
        ],
      },
    ],
    quiz: [
      {
        q: 'Which payment modes are permitted when tallying evening vehicle sales on /billing?',
        options: [
          'Cash, Cheque, and Personal UPI',
          'Strictly Agency UPI, POS Machine, and Prepaid / SDMS Online (0% Cash)',
          'Cash plus POS only',
          'Petty cash voucher',
        ],
        answerIndex: 1,
        explanation: 'VITARAN enforces a strict 100% cashless policy — zero cash sales exist anywhere in billing or DSS.',
      },
      {
        q: 'Can the Billing Clerk verify their own DSS Stage 1 submission on behalf of Accounts?',
        options: [
          'Yes, on Saturdays',
          'No — Maker-Checker segregation prohibits the same user from preparing Stage 1 and verifying Stage 2',
          'Yes, if variance is under ₹50',
          'Only after 18:00 hrs',
        ],
        answerIndex: 1,
        explanation: 'Strict Maker-Checker separation ensures Billing prepares Stage 1 and Accounts independently verifies Stage 2.',
      },
      {
        q: 'What should be done before clicking Authenticate DSS Stage 1?',
        options: [
          'Pull Latest Trips and verify Total Digital Collection (UPI + POS + Prepaid) balances Gross Sales (₹0 variance)',
          'Lock Manager EOD Physical Stock first',
          'Delete undelivered trips',
          'Skip returned invoice count',
        ],
        answerIndex: 0,
        explanation: 'DSS must reflect all tallied trips with returned invoices deducted and zero unverified variance.',
      },
      {
        q: 'Why should POS batch slip photos be attached during Evening Tally?',
        options: [
          'Provides immutable visual settlement evidence for Accounts & Manager review',
          'Optional decorative thumbnail only',
          'Replaces Godown stock count',
          'Required to unlock delivery vehicle odometer',
        ],
        answerIndex: 0,
        explanation: 'Attaching the POS settlement slip speeds Accounts Stage 2 verification and strengthens financial audit trail.',
      },
    ],
  },

  ACCOUNTS: {
    role: 'ACCOUNTS',
    title: 'Accounts Desk — Authorized Digital Settlement & DSS Stage 2 Verification SOP',
    scopeBadge: 'Authorized for Accounts Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Independent Maker-Checker Settlement Verification',
        points: [
          'Cross-verify every Billing-tallied trip against IOCL SDMS settlement reports, Agency UPI bank credits, POS batch slip photos, and Prepaid online adjustments.',
        ],
      },
      {
        heading: '2. 100% Cashless Audit Rule',
        points: [
          'Ensure zero cash figures exist. Flag any payment variance > ₹1 immediately with remarks and escalate before verifying DSS Stage 2.',
        ],
      },
      {
        heading: '3. Routing to Manager',
        points: [
          'Enter verified IOCL SDMS / Bank Settlement Reference No., tick the independent verification confirmation, and submit DSS Stage 2 to Manager for final 2-Page PDF countersignature.',
        ],
      },
    ],
    quiz: [
      {
        q: 'Before verifying DSS Stage 2, what must Accounts independently match against Billing Clerk entries?',
        options: [
          'IOCL SDMS / Bank Portal credits, Agency UPI, POS batch slips, and Prepaid online totals',
          'Driver fuel tank level',
          'Fire extinguisher pressure gauge',
          'Quarterly godown civil checklist',
        ],
        answerIndex: 0,
        explanation: 'Accounts independently validates digital banking/portal settlements against Billing Clerk totals.',
      },
      {
        q: 'If a non-zero cash amount were ever claimed by someone, what is Accounts’ finding under VITARAN policy?',
        options: [
          'Approve normally',
          'Violation of 100% Cashless Policy — zero cash sales are permitted at VITARAN',
          'Convert it into cylinder count',
          'Ignore variances under ₹5,000',
        ],
        answerIndex: 1,
        explanation: 'VITARAN operates 100% cashless; cash collection for refills is disallowed.',
      },
      {
        q: 'Who acts immediately after Accounts completes DSS Stage 2 verification?',
        options: [
          'Godown Keeper',
          'Manager (countersigns & locks the 2-Page DSS PDF with SHA-256 hash)',
          'Driver',
          'Supervisor files DSS first',
        ],
        answerIndex: 1,
        explanation: 'Manager receives Stage 2 DSS, countersigns as correct, and locks the 2-Page Certified PDF.',
      },
      {
        q: 'What mandatory reference identifier is captured during Stage 2 verification?',
        options: [
          'Vehicle Chassis Number',
          'IOCL SDMS / Bank Portal Settlement Ref No.',
          'Consumer Aadhar number',
          'Odometer start reading',
        ],
        answerIndex: 1,
        explanation: 'Entering the SDMS / Bank Settlement Reference ties digital books directly to IOCL bank settlement.',
      },
    ],
  },

  OPS_MANAGER: {
    role: 'OPS_MANAGER',
    title: 'Manager — Authorized Daily Operations, Reports & Compliance SOP',
    scopeBadge: 'Authorized for Manager Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Scheduled Morning (10:30 AM IST) & Evening (17:30 HR IST) Reports + Photos',
        points: [
          'Review and submit the Morning Agency Readiness Report to Agency Head by 10:30 AM IST (staff attendance/roles, drivers out & areas, Agency Head progress, action plan, stock) and the Evening Agency Operations Report by 17:30 HR IST (deliveries, 100% cashless sales, stock, Agency Head progress, Supervisor Auth + System Verification + Manager Done checklist). Overdue alerts persist across every screen until submitted. Attach optional inspection/incident photos whenever required.',
        ],
      },
      {
        heading: '2. Evening Out-of-Campus Pending Ageing Bands & Direct Godown Check',
        points: [
          'Log evening Out-of-Campus Pending cylinder counts across 0–6 days, 7–9 days, and > 9 days — entering mandatory exact reasons whenever 7–9 days > 0 or > 9 days > 0. Verify Staggered Godown Safety Checklists directly from Godown Incharge and assign Acting Godown Incharge (notifying Agency Head).',
        ],
      },
      {
        heading: '3. Independent 4-Way Corroboration, Staff Password Reset & EOD Lock',
        points: [
          'Authenticate 4-way trip corroboration (require >= 10 char resolution note on discrepancies), lock blind EOD Physical Stock with SHA-256, countersign 2-Page DSS, delegate max 2 tasks/day (max 5-day due), and reset passwords/PINs for Operational Staff below.',
        ],
      },
    ],
    quiz: [
      {
        q: 'What are the mandatory daily reporting cutoffs for Manager formal reports to Agency Head?',
        options: [
          'Morning by 10:30 AM IST and Evening by 17:30 HR IST (alerts persist until sent)',
          'Weekly Friday evening only',
          'Monthly on 1st of month',
          'Evening report only at 21:00 HR',
        ],
        answerIndex: 0,
        explanation: 'Morning report is due by 10:30 AM IST and Evening report by 17:30 HR IST; persistent alerts stay visible until submitted.',
      },
      {
        q: 'In the Evening Out-of-Campus Pending update, when are exact reasons mandatory?',
        options: [
          'Only if 0–6 days pending exceeds 20',
          'Whenever 7–9 days count > 0 or > 9 days count > 0 (exact reasons required for both bands)',
          'Never mandatory',
          'Only on Sundays',
        ],
        answerIndex: 1,
        explanation: 'Both ageing bands (7–9 days and > 9 days) require mandatory exact reasons whenever non-zero.',
      },
      {
        q: 'Who can Manager reset passwords/PINs for inside the Staff Board?',
        options: [
          'Agency Head and self',
          'All Operational Staff below Manager (Drivers, Co-Drivers, Godown Keeper, Supervisor, Billing, Accounts, Mechanic)',
          'Nobody — self-service only',
          'External vendors',
        ],
        answerIndex: 1,
        explanation: 'Manager can reset passwords for all Operational Staff below them (role isolation blocks Agency Head / Manager edits).',
      },
      {
        q: 'What happens automatically when Manager assigns a new active Godown Incharge (e.g. Supervisor)?',
        options: [
          'Billing Clerks lose login access',
          'An automatic Info notification is logged to Agency Head and displayed across the agency shell',
          'All trips are cleared',
          'Godown checks require Billing signature',
        ],
        answerIndex: 1,
        explanation: 'Reassigning Godown Incharge automatically alerts Agency Head and records an immutable audit event.',
      },
    ],
  },

  AGENCY_HEAD: {
    role: 'AGENCY_HEAD',
    title: 'Agency Head — Master Command, EOD Review & Station Oversight SOP',
    scopeBadge: 'Authorized for Agency Head Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Manager Morning/Evening Reports & 6-Document EOD Stack Review',
        points: [
          'Monitor Morning Agency Readiness (10:30 AM) and Evening Operations (17:30 HR) reports (including Routine Verification & Supervisor Auth + uploaded field photos) and Additional Reports in the Command Inbox. Review all 6 EOD Stack documents (Trips, Stock Cert, 2-Page Cashless DSS, Godown Checks, Directives/Tasks, Out-of-Campus Pending ageing bands) and countersign the EOD Physical Stock Certificate.',
        ],
      },
      {
        heading: '2. Role History Explorer & Personnel Oversight',
        points: [
          'Use the Role Assignment & Activity History Explorer to audit who performed any role across any date window, search individual histories with daily SVG activity graphs, oversee all Operational Designations, and reset any password or archive separated staff cleanly.',
        ],
      },
      {
        heading: '3. Governance, Directives & Immutable Audit Vault',
        points: [
          'Issue tracked Tasks or Policy-Only directives, manage RSP rates & agency logos (requiring Manager acknowledgement), export immutable audit CSV logs, and generate A4 IOCL Field Officer / QRC Inspection Packs.',
        ],
      },
    ],
    quiz: [
      {
        q: 'Can Frontline Operational Staff view confidential Agency Head directives or discussion notes?',
        options: [
          'Yes, under /forms',
          'Never — Role access controls hide command origin/discussion notes completely; subordinates see only their own task title and due date',
          'Yes, after 17:30 hrs',
          'Only Accounts can read them',
        ],
        answerIndex: 1,
        explanation: 'Strict tier isolation hides Agency Head directives from Operational Staff completely.',
      },
      {
        q: 'What audit proof guarantees EOD Stock and 2-Page DSS records have not been altered post-lock?',
        options: [
          'Browser cookie expiry',
          'Cryptographic SHA-256 verification hash + PostgreSQL immutability triggers blocking UPDATE/DELETE',
          'Manual highlighter mark',
          'File extension naming',
        ],
        answerIndex: 1,
        explanation: 'Locked EOD Stock and 2-Page DSS rows store SHA-256 hashes and are protected by append-only/trigger guards.',
      },
      {
        q: 'When Manager changes the active Godown Incharge, how is Agency Head informed?',
        options: [
          'Via an automatic INFO alert in the Agency Head command bar & topbar subtitle',
          'Not notified until month end',
          'Only via SMS externally',
          'Agency Head must check Billing tab',
        ],
        answerIndex: 0,
        explanation: 'Godown Incharge assignment immediately surfaces an INFO alert to Agency Head and logs the audit trail.',
      },
      {
        q: 'How can Agency Head audit who performed a specific role during a past date period?',
        options: [
          'Only by reading raw JSON console',
          'Using the Role Assignment & Activity History Explorer (Period Role Roster, Individual Search, and Daily SVG Graph)',
          'Asking each driver verbally',
          'Exporting delivery vehicle odometers only',
        ],
        answerIndex: 1,
        explanation: 'Role History Explorer provides period-based role rosters, individual timeline search, workload breakdown, and SVG trend graphs.',
      },
    ],
  },

  MECHANIC: {
    role: 'MECHANIC',
    title: 'Certified LPG Mechanic (HYC/Q3401) — Leak Emergency & Clinic SOP',
    scopeBadge: 'Authorized for Certified Mechanic Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. 1906 Emergency Gas Leak Response (30-Min SLA)',
        points: [
          'On receiving a 1906 leak call, prioritize immediate attendance: shut off appliance & DPR, check cylinder valve pin/O-ring with soap solution (never flame), inspect Suraksha hose date, and replace faulty rubber parts with approved spares.',
        ],
      },
      {
        heading: '2. Customer LPG Safety Clinics',
        points: [
          'Demonstrate hot-plate height above cylinder, green flame combustion, flameproof ventilation, and 1906 emergency helpline usage at residential quarters & housing blocks.',
        ],
      },
    ],
    quiz: [
      {
        q: 'What method must ALWAYS be used to locate a micro-leak on a regulator O-ring or Suraksha hose joint?',
        options: [
          'Matchstick flame sweep',
          'Soapy water / soap-bubble solution inspection',
          'Hot water pour',
          'Tapping with a wrench',
        ],
        answerIndex: 1,
        explanation: 'Only soap-bubble testing is safe; open flames must never be brought near LPG equipment.',
      },
      {
        q: 'At what position must a domestic gas stove (hot plate) be kept relative to the LPG cylinder?',
        options: [
          'Below cylinder height',
          'On a raised non-combustible platform above cylinder top level',
          'On the floor beside the cylinder',
          'Inside a closed cupboard',
        ],
        answerIndex: 1,
        explanation: 'LPG is heavier than air; keeping the stove above cylinder level prevents backflow hazard.',
      },
      {
        q: 'What is the emergency toll-free LPG leakage helpline across India?',
        options: ['108', '1906', '100', '1800-000'],
        answerIndex: 1,
        explanation: '1906 is the statutory 24x7 LPG Emergency Helpline.',
      },
      {
        q: 'What must be verified before certifying a kitchen Suraksha hose safe?',
        options: [
          'Valid BIS ISI mark, zero cracks/bulges, within replacement interval, and tight worm clamps',
          'Painted orange',
          'Length over 5 meters',
          'Clear plastic tubing',
        ],
        answerIndex: 0,
        explanation: 'BIS-approved Suraksha hose under 1.5m–2m standard length within replacement age must be free of cracks.',
      },
    ],
  },

  SUPERADMIN: {
    role: 'SUPERADMIN',
    title: 'System Administration — Governance & Kill-Switch Architecture',
    scopeBadge: 'Authorized for System Administration Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. System Governance Privileges vs Operational Command',
        points: [
          'System Administration oversees governance above Agency Head and provisions Executive Director, Board Chair, and Agency Head credentials.',
          'Operational necessity controls for Agency Head (EOD 6-doc countersign, directives, Morning/Evening acks, alerts, oversight inbox; printing & downloads remain strictly with Supervisor & Manager) always remain intact, while infra/admin controls can be shut off or restored anytime from /superadmin.',
        ],
      },
    ],
    quiz: [
      {
        q: 'Which controls remain locked ON as Operational Necessity even when Agency Head infra privileges are restricted?',
        options: [
          'EOD physical stock countersign, directives, daily report ack, mismatch oversight, and filing backlog monitoring (printing stays Supervisor/Manager only)',
          'Editing RSP pricing only',
          'Deleting immutable login audit logs',
          'Approving cash sales',
        ],
        answerIndex: 0,
        explanation: 'Core daily safety and IOCL statutory operational controls stay active so deliveries never stall.',
      },
    ],
  },

  EXECUTIVE_DIRECTOR: {
    role: 'EXECUTIVE_DIRECTOR',
    title: 'Executive Director — Executive Agency Oversight Guide',
    scopeBadge: 'Authorized for Executive Director Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Zero-Friction Executive Visibility (/executive)',
        points: [
          'The /executive overview automatically synthesizes Today Present staffing, Who’s Doing What, Reports SLA stats, Driver/Vehicle/Task Workload Analysis, 100% Cashless financial totals, Godown stock health, and Critical Mismatches with zero operational clutter.',
        ],
      },
    ],
    quiz: [
      {
        q: 'How does /executive derive Today Present and Who’s Doing What without adding extra forms for frontline teams?',
        options: [
          'It synthesizes Morning Readiness rosters, IST logins, driver/co-driver trip assignments, and desk stamps automatically',
          'Drivers must fill a separate attendance sheet twice daily',
          'By estimating randomly',
          'Only from manual phone calls',
        ],
        answerIndex: 0,
        explanation: 'Executive metrics derive automatically from live operational stamps and Morning Readiness reports.',
      },
    ],
  },

  BOARD_CHAIR: {
    role: 'BOARD_CHAIR',
    title: 'Board Chair — Executive Agency Oversight Guide',
    scopeBadge: 'Authorized for Board Chair Only',
    passPercent: 75,
    readingSections: [
      {
        heading: '1. Governance, Financial Integrity & Workload Balance',
        points: [
          'Board Chair reviews overall 100% Cashless financial reconciliation, critical Godown/Accounts mismatch resolution trails, 3-day RED escalated tasks, and equitable delivery workload distribution across 3-wheeler delivery vehicles and staff.',
        ],
      },
    ],
    quiz: [
      {
        q: 'What does a RED badge on a task or mismatch indicate on /executive?',
        options: [
          'A continuous 3-day snoozed task (locked from snoozing) or a stock/accounts record mismatch requiring Manager reason',
          'Normal completed task',
          'Deleted record',
          'Draft invoice',
        ],
        answerIndex: 0,
        explanation: 'RED highlights unresolved continuous 3-day delays and stock/financial discrepancies for leadership visibility.',
      },
    ],
  },
};
