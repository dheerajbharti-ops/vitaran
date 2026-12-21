// ============================================================================
// COUNCIL-CORROBORATED SUPERVISED TRAINING PLAYLISTS (4 TRACKS • 20 MODULES)
// Content pipeline: Content Scout → Content Checker → List Compiler →
// Deputy Chief Trainer (consistency audit) → Chief Trainer (measurable outcomes).
// Video links are YouTube SEARCH links / channel hubs only (no fabricated IDs).
// Media pinning to exact vetted videos remains pending (Chief Trainer ruling #3).
// ============================================================================

const yt = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q).replace(/%20/g, '+')}`;

const SANDBOX_GUARDRAIL =
  'Training Sandbox / Offline Mock / Dummy Data ONLY — never create, edit, reverse or close real consumer SVs, TVs, cash memos, PO/ERVs or MI SRs on live sdms.indianoil.in, the IOCL Delivery App or the Indane Business App. Never enter real Aadhaar, mobile or bank details. Mock prices are illustrative — always verify live IOCL RSP.';

const FIELD_GUARDRAIL =
  'Physical drills only in the training bay with empty / dummy-tagged cylinders. Zero ignition sources, full PPE, Legal Metrology-stamped scales only. App steps in sandbox / mock mode only.';

export const SUPERVISED_TRAINING_STATUSES = {
  LOCKED: 'Locked',
  UNLOCKED: 'Ready to Start',
  IN_PROGRESS: 'In Progress',
  CLERK_CONFIRMED: 'Awaiting Supervisor Validation',
  SUPERVISOR_VALIDATED: 'Supervisor Validated ✓',
  REPRACTICE_REQUIRED: 'Re-practice Required',
};

export const TRAINING_PLAYLISTS = [
  {
    playlist_id: 'BILLING_SDMS_ONBOARDING',
    title: 'Indane SDMS Billing Clerk Onboarding',
    short_label: 'Billing Clerk SDMS',
    target_roles: ['BILLING_CLERK'],
    training_type: 'SOP_REFRESHER',
    pdf_url: '/guides/VITARAN-Billing-Clerk-SDMS-Guide-List.pdf',
    channels: [
      { label: '@SDMSIndNXT', url: 'https://www.youtube.com/@SDMSIndNXT' },
      { label: '@SdmsSolution', url: 'https://www.youtube.com/@SdmsSolution' },
      { label: '@SDMSHELP', url: 'https://www.youtube.com/@SDMSHELP' },
    ],
    guardrail: SANDBOX_GUARDRAIL,
    council_verification: {
      status: 'AUTHENTICATED',
      panel: 'VITARAN Training Corroboration Council (Scout · Checker · Compiler · Deputy CT · Chief Trainer)',
      verified_on: '2026-11-26',
      official_docs: [
        'VITARAN Billing Clerk SDMS Guide (Modules 1–8 & Transfer Cheat Box)',
        'IOCL Indane SDMS Portal & Data Integrity SOP (sdms.indianoil.in)',
        'IOCL DAC Circular & Digital Delivery SOP',
        'OMC Marketing Discipline Guidelines (MDG)',
        'IOCL LPG Control Order (Name Transfer limits)',
        'IOCL SDMS Equipment vs NFR SOP • BIS IS 9573',
        'VITARAN/OPS/GATE-PASS-03 • VITARAN/OISD-144/RCPT-05 • VITARAN/FIN/DSS-2P',
      ],
      notes: 'Sequence corrected by Deputy Chief Trainer (PO/ERV before DAC; Day-End Close as capstone). Accuracy fixes applied.',
      media_pinning_pending: true,
    },
    modules: [
      {
        module_key: 'BILL_M1_BULK_BILLING',
        order: 1,
        guide_ref: 'Guide Mod 1',
        title: 'Morning Bulk Billing & Cash Memos',
        video_links: [
          { label: 'SDMS bulk invoice generation (area-wise & date-wise)', url: yt('Indane SDMS bulk invoice generation area wise date wise') },
          { label: 'SDMS auto cash memo print & delivery boy allocation', url: yt('Indane SDMS cash memo print delivery boy allocation') },
        ],
        official_doc_ref: 'Guide Mod 1 • sdms.indianoil.in • VITARAN/OPS/GATE-PASS-03',
        key_checks: [
          'Filter open refill orders by Area Code (1–12) and booking date before batch generation.',
          'Map Delivery Man, vehicle and POS Terminal ID before enabling Auto Cash Memo.',
          'Check Print Status — zero duplicate cash memos; loaded counts match Godown Gate Out.',
        ],
        dummy_data_drill:
          'Mock batch: Area 1 (Sector 1) 28 × 14.2 kg and Area 8 (Green Park) 12 × 14.2 kg + 2 × 5 kg at illustrative RSP; assign POS-01, verify zero duplicate-print flags, print 1 consolidated Loading Sheet.',
        measurable_outcome: 'Batch generated with 0 duplicate prints; Loading Sheet equals Gate Out count.',
        est_mins: 10,
      },
      {
        module_key: 'BILL_M3_PO_ERV',
        order: 2,
        guide_ref: 'Guide Mod 3',
        title: 'Plant Load Receive (PO) & ERV',
        video_links: [
          { label: 'Receive plant Purchase Order (PO) in Indane SDMS', url: yt('Indane SDMS receive PO purchase order stock in') },
          { label: 'Create ERV for empties & defectives', url: yt('Indane SDMS create ERV equipment return voucher defective') },
        ],
        official_doc_ref: 'Guide Mod 3 • VITARAN/OISD-144/RCPT-05 • IOCL MDG',
        key_checks: [
          'Match Regional Bottling Plant invoice / truck challan and SAP quantity against the open PO before Receive.',
          'Post stock-in only after Godown Keeper Stage 1 physical count and 10% SQC sign-off.',
          'Raise ERV equal to sound empties + segregated defective / pin-leak cylinders endorsed on challan.',
        ],
        dummy_data_drill:
          'Receive mock challan PLT-2026-1142 (306 × 14.2 kg, 18 × 19 kg filled); log 2 × 14.2 kg pin-leak defectives and 304 sound empties into an ERV draft matching the Godown tally.',
        measurable_outcome: 'PO received and ERV draft equals Godown tally (304 empties + 2 defectives).',
        est_mins: 10,
      },
      {
        module_key: 'BILL_M2_DAC_REVERSAL',
        order: 3,
        guide_ref: 'Guide Mod 2',
        title: 'Delivery Confirmation (DAC) & Reversal',
        video_links: [
          { label: 'SDMS DAC delivery confirmation & OTP', url: yt('Indane SDMS DAC delivery confirmation OTP') },
          { label: 'Reverse / return open cash memo safely', url: yt('Indane SDMS reverse return open cash memo cancellation') },
        ],
        official_doc_ref: 'Guide Mod 2 • IOCL DAC Circular • IOCL Digital Delivery SOP',
        key_checks: [
          'Capture consumer DAC OTP for every refill (incl. Prepaid/UPI/POS); exception override only with proof per IOCL SOP.',
          'Return undelivered memos with the exact reason code (not at home, no response, door locked, payment issue, address mismatch).',
          'Confirm reversed memos show Open/Cancelled before evening tally — zero phantom sales in DSS Stage 1.',
        ],
        dummy_data_drill:
          'On a mock 40-memo batch: confirm 36 with simulated DAC codes, reverse 3 accidental closes back to Open, and return 1 "Door locked" memo for Area 3.',
        measurable_outcome: '36/40 confirmed with DAC, 3 reversals done, 1 return with correct reason code.',
        est_mins: 10,
      },
      {
        module_key: 'BILL_M4_NEW_CONN_SV',
        order: 4,
        guide_ref: 'Guide Mod 4',
        title: 'New Connection (KYC → e-KYC → SV)',
        video_links: [
          { label: 'SDMS new connection KYC, DEDUP & Aadhaar e-KYC', url: yt('Indane SDMS new connection KYC DEDUP Aadhaar eKYC') },
          { label: 'SDMS SV generation & print', url: yt('Indane SDMS SV generation new connection print') },
        ],
        official_doc_ref: 'Guide Mod 4 • sdms.indianoil.in • IOCL LPG Control Order',
        key_checks: [
          'Clear DEDUP / CLDP and bank seeding before Aadhaar e-KYC (biometric / OTP).',
          'Map the consumer to the correct VITARAN Service Area (1–12).',
          'Book cylinder + PR refundable deposits (per active IOCL SD tariff) separately from NFR items; collect 100% cashless; obtain signature on SV.',
        ],
        dummy_data_drill:
          'Mock applicant "R. Verma", House B-14, Area 5: run DEDUP, link dummy e-KYC, map Area 5, generate an SBC SV (1 cylinder + 1 PR as deposits) plus 1 Suraksha Hose as NFR, settled via mock Agency UPI.',
        measurable_outcome: 'Mock SV generated with deposits and NFR correctly separated; payment cashless.',
        est_mins: 15,
      },
      {
        module_key: 'BILL_M5_OUTGOING_TV_TTV',
        order: 5,
        guide_ref: 'Guide Mod 5',
        title: 'Outgoing Transfer (TV Out / TTV Out / Name Transfer)',
        video_links: [
          { label: 'Create Normal TV / TV Out (outstation)', url: yt('Indane SDMS create TV out transfer voucher') },
          { label: 'TTV Out (same city) & Name Transfer', url: yt('Indane SDMS TTV out same city transfer name transfer') },
        ],
        official_doc_ref: 'Guide Mod 5 & Transfer Cheat Box • IOCL MDG • IOCL LPG Control Order',
        key_checks: [
          'Clear all open refill orders and pending SRs first.',
          'TV Out (outstation): collect cylinder(s) + PR and refund the Security Deposit per SV.',
          'TTV Out (same city): consumer keeps cylinder + PR; deposit carries forward; mark Invoice Completed.',
          'Name Transfer only within immediate family / legal heir (consent + indemnity, or death certificate + legal heir / NOC) → e-KYC + new SV.',
        ],
        dummy_data_drill:
          'Mock (a) TV Out for a relocating consumer (Area 2) recovering 1 × 14.2 kg + 1 PR with deposit refund; (b) TTV Out to a same-city distributor (Area 11) with equipment retained; (c) verify a Name Transfer document set.',
        measurable_outcome: 'Correct TV vs TTV choice and deposit handling; Name Transfer documents verified.',
        est_mins: 15,
      },
      {
        module_key: 'BILL_M6_INCOMING_TV_TSV',
        order: 6,
        guide_ref: 'Guide Mod 6',
        title: 'Incoming Transfer (TV In / TSV)',
        video_links: [
          { label: 'SDMS TV In against outstation TV', url: yt('Indane SDMS TV in SV against TV') },
          { label: 'SDMS TSV against TTV (same-city incoming)', url: yt('Indane SDMS TSV against TTV incoming transfer') },
        ],
        official_doc_ref: 'Guide Mod 6 & Transfer Cheat Box • sdms.indianoil.in',
        key_checks: [
          'Search strictly by TV/TTV No. + origin distributor SAP code.',
          'Set Primary Address, map Service Area (1–12) and complete e-KYC.',
          'For TSV, enter PR Make / Serial / Month / Year from the retained regulator; for TV In, collect fresh deposits.',
        ],
        dummy_data_drill:
          'Mock TSV against TTV-88421 from SAP 140215: assign Area 4, enter PR Make VANAZ, Serial VZ-24-091842, 07/2024, generate TSV; also check deposit collection on a mock TV In.',
        measurable_outcome: 'TSV generated with correct area and PR details; TV In deposit check done.',
        est_mins: 10,
      },
      {
        module_key: 'BILL_M7_NFR_SALES',
        order: 7,
        guide_ref: 'Guide Mod 7',
        title: 'NFR Counter Sales (Suraksha Hose / Stove)',
        video_links: [
          { label: 'SDMS NFR secondary sales order (hose & stove)', url: yt('Indane SDMS NFR secondary sales order hose stove') },
          { label: 'SDMS NFR sales report', url: yt('Indane SDMS NFR secondary sales report') },
        ],
        official_doc_ref: 'Guide Mod 7 • IOCL SDMS Equipment vs NFR SOP • BIS IS 9573 • VITARAN/FIN/DSS-2P',
        key_checks: [
          'Bill Suraksha hose / hot plate via NFR Secondary Sales Order; record hose batch / expiry.',
          'PR replacement is a deposit / equipment transaction (SV modification), never an NFR sale.',
          '100% cashless (Agency UPI / POS); reconcile NFR report and PR deposit receipts in DSS Stage 1.',
        ],
        dummy_data_drill:
          'Mock NFR order for 3 × Suraksha Hose (₹570) and a separate 1 × PR replacement (₹250 deposit) via mock UPI UTR-6330192841; verify ₹570 in NFR report and ₹820 total in the counter tally.',
        measurable_outcome: '₹570 NFR and ₹250 PR deposit booked separately; ₹820 reconciles.',
        est_mins: 10,
      },
      {
        module_key: 'BILL_M8_MI_DAY_END',
        order: 8,
        guide_ref: 'Guide Mod 8',
        title: 'Mandatory Inspection & Day-End Close (Capstone)',
        video_links: [
          { label: 'SDMS MI due list & bulk MI entry', url: yt('Indane SDMS MI due list bulk entry mandatory inspection') },
          { label: 'Complete MI in IndianOil Business App', url: yt('How to Complete Mandatory Inspection In Indian Oil Business Apps SDMS') },
          { label: 'SDMS day-end close & sales tally', url: yt('Indane SDMS day end close sales report tally') },
        ],
        official_doc_ref: 'Guide Mod 8 • reports.px.indianoil.in • VITARAN/FIN/DSS-2P',
        key_checks: [
          'Pull MI Due List, assign SRs to the Mechanic, close completed SRs after Business App submission.',
          'Zero open / unreconciled memos; tally UPI + POS slip + Prepaid (₹0.00 variance, 0% cash).',
          'Check EOD physical stock and authenticate DSS Stage 1 for Accounts (maker-checker).',
        ],
        dummy_data_drill:
          'Close 5 mock MI SRs; reconcile mock evening: 48 × 14.2 kg ₹38,664.00 + NFR ₹570 + PR deposit ₹250 = ₹39,484.00 across UPI ₹21,400.00 + POS ₹12,445.50 + Prepaid ₹5,638.50; Cash ₹0.00; variance ₹0.00.',
        measurable_outcome: '5 MI SRs closed; DSS Stage 1 variance ₹0.00 and cash ₹0.00.',
        est_mins: 15,
      },
    ],
  },
  {
    playlist_id: 'DELIVERY_PDC_SAFETY',
    title: 'Delivery PDC, Cashless & 1906 Safety',
    short_label: 'Delivery PDC & Safety',
    target_roles: ['DRIVER', 'CO_DRIVER'],
    training_type: 'SAFETY_LEAKAGE',
    pdf_url: null,
    channels: [{ label: '@SDMSHELP', url: 'https://www.youtube.com/@SDMSHELP' }],
    guardrail: FIELD_GUARDRAIL,
    council_verification: {
      status: 'AUTHENTICATED',
      panel: 'VITARAN Training Corroboration Council (Scout · Checker · Compiler · Deputy CT · Chief Trainer)',
      verified_on: '2026-11-26',
      official_docs: [
        'OISD-STD-150 (LPG cylinder transport)',
        'CMVR Rules 9 / 129 / 137',
        'HSSC HYC/Q3201 (Delivery) & HYC/Q3301 (Driver)',
        'Legal Metrology (Packaged Commodities) Rules — Rule 18(8)',
        'IOCL MDG • IOCL/LPG-HR/UT-01 • VITARAN 100% Cashless Policy',
        'VITARAN/OISD-150/VEH-CHK-31',
      ],
      notes: 'Leak drill kept as exception capstone; cross-linked from doorstep PDC.',
      media_pinning_pending: true,
    },
    modules: [
      {
        module_key: 'DRV_M1_PRETRIP_STACKING',
        order: 1,
        title: '10-Point Pre-Trip Check & Upright Stacking',
        video_links: [
          { label: 'LPG delivery vehicle upright stacking safety', url: yt('LPG cylinder delivery vehicle upright stacking safety OISD') },
          { label: 'Spark arrestor, DCP extinguisher & PPE check', url: yt('LPG vehicle spark arrestor DCP fire extinguisher check') },
        ],
        official_doc_ref: 'OISD-STD-150 • CMVR 9/129/137 • VITARAN/OISD-150/VEH-CHK-31',
        key_checks: [
          'Vehicle & PPE: brakes, tyres, lights, horn; uniform, steel-toe shoes, ID; valid DL with CMVR Rule 9 endorsement where applicable.',
          'Extinguisher & signage: DCP gauge in green zone; 1906, NO SMOKING and UN 1075 markings visible.',
          'Stacking: strictly upright, chained, safety caps and seals intact.',
          'App & odometer: Delivery App and POS ready; Start Odo within ±2 km of previous close.',
        ],
        dummy_data_drill:
          'Walk-around on mock vehicle XX-01-DT-4812 with 30 × 14.2 kg upright: verify extinguisher and markings, spot 1 missing cap, log Start Odo 42,188 km against previous close 42,187 km.',
        measurable_outcome: 'All 10 items logged; missing cap caught; odometer within ±2 km.',
        est_mins: 15,
      },
      {
        module_key: 'DRV_M2_DOORSTEP_PDC',
        order: 2,
        title: 'Doorstep Pre-Delivery Check (PDC)',
        video_links: [
          { label: 'Indane doorstep PDC: seal, weight & leak test', url: yt('Indane LPG pre delivery check PDC seal weight leak test') },
          { label: 'HSSC HYC/Q3201 doorstep SOP', url: yt('HSSC HYC Q3201 LPG delivery safety check customer') },
        ],
        official_doc_ref: 'HSSC HYC/Q3201 • IOCL MDG • Legal Metrology Rule 18(8)',
        key_checks: [
          'Never roll or drop cylinders; carry upright with cap on.',
          '3-step PDC in front of consumer: intact seal; weight on stamped scale within MPE (±150 g for 14.2 kg); soap test on valve (never flame).',
          'Refit safety cap immediately after the soap test on any unconnected cylinder; if a leak is found, switch to the 1906 drill.',
        ],
        dummy_data_drill:
          'Mock PDC at Area 10: tare 15.6 kg, gross 29.8 kg → net 14.2 kg (pass); spot a cracked hose and log a Suraksha hose replacement advisory.',
        measurable_outcome: 'Seal, weight and soap test demonstrated; cap refitted; hose advisory logged.',
        est_mins: 12,
      },
      {
        module_key: 'DRV_M3_CASHLESS_DAC_APP',
        order: 3,
        title: '100% Cashless UPI/POS & DAC App',
        video_links: [
          { label: 'Indane delivery app DAC & digital payment', url: yt('Indane delivery boy app DAC OTP UPI payment') },
        ],
        official_doc_ref: 'IOCL/LPG-HR/UT-01 • IOCL Digital SOP • VITARAN 100% Cashless Policy',
        key_checks: [
          'Decline cash politely; never personal UPI. Accept only Agency UPI QR, Agency POS or Prepaid.',
          'Capture DAC OTP in the Delivery App before leaving the doorstep.',
          'EOD blind Close Trip with reason codes + live End Odometer photo.',
        ],
        dummy_data_drill:
          'Mock delivery of 2 × 14.2 kg at Area 12: refuse a cash offer, collect via mock UPI + POS-02, enter DAC, submit mock blind Close Trip (28 delivered, 2 door locked).',
        measurable_outcome: 'Cash refused; DAC captured; blind Close Trip submitted.',
        est_mins: 13,
      },
      {
        module_key: 'DRV_M4_1906_LEAK_DRILL',
        order: 4,
        title: '1906 Gas Leak Drill (Capstone)',
        video_links: [
          { label: 'LPG leak emergency response & 1906', url: yt('Indane LPG gas leak emergency 1906 safety drill') },
          { label: 'Capping a leaking valve safely', url: yt('leaking LPG cylinder safety cap dummy nut isolation') },
        ],
        official_doc_ref: 'IOCL MDG • OISD-STD-150 • IOCL/LPG-HR/UT-01 Cl. 4',
        key_checks: [
          'No flames or switches; shut DPR; refit dummy cap; ventilate; call 1906 / agency desk.',
          'Carry the leaking cylinder upright, away from exhaust, back to the Godown Defective Bay — never leave it at the consumer.',
        ],
        dummy_data_drill:
          'Role-play a valve-pin leak at Area 6 with a dummy cylinder: 4-step containment, tag LEAK-RET-01, record in Close Trip leak counter.',
        measurable_outcome: '4-step containment in the correct order; cylinder tagged and recorded.',
        est_mins: 10,
      },
    ],
  },
  {
    playlist_id: 'GODOWN_SQC_OISD144',
    title: 'Godown SQC, Gate Tally & OISD-144 Safety',
    short_label: 'Godown SQC & OISD-144',
    target_roles: ['GODOWN_KEEPER'],
    training_type: 'FIRE_MOCK_DRILL',
    pdf_url: null,
    channels: [{ label: '@SdmsSolution', url: 'https://www.youtube.com/@SdmsSolution' }],
    guardrail: FIELD_GUARDRAIL,
    council_verification: {
      status: 'AUTHENTICATED',
      panel: 'VITARAN Training Corroboration Council (Scout · Checker · Compiler · Deputy CT · Chief Trainer)',
      verified_on: '2026-11-26',
      official_docs: [
        'OISD-STD-144 (LPG godown safety)',
        'PESO Gas Cylinders Rules, 2016 • IS-2190',
        'Legal Metrology (Packaged Commodities) Rules',
        'IOCL MDG',
        'VITARAN/OISD-144/RCPT-05 • VITARAN/OPS/GATE-PASS-03 • VITARAN/EOD/REG-PACK-09',
      ],
      notes: 'Re-sequenced by Deputy Chief Trainer: morning opening safety check runs first.',
      media_pinning_pending: true,
    },
    modules: [
      {
        module_key: 'GDN_M3_OISD144_FIRE',
        order: 1,
        title: 'Morning Opening Safety, Stacking & DCP Drill',
        video_links: [
          { label: 'OISD-144 godown stacking, ventilation & electrical safety', url: yt('OISD 144 LPG godown safety stacking ventilation flameproof') },
          { label: 'DCP extinguisher PASS method & godown mock drill', url: yt('DCP fire extinguisher PASS method LPG godown mock drill') },
        ],
        official_doc_ref: 'OISD-STD-144 • PESO 2016 • IS-2190',
        key_checks: [
          'Separate Filled, Empty and Defective bays (dummy nuts on defectives).',
          'Max 1.5 m stack height for filled (2-high 14.2 kg), empties max 3-high where marked; 1 m gangways, 3 m perimeter; ventilators clear.',
          'Flameproof fittings intact; sand buckets; DCP extinguishers in green zone.',
        ],
        dummy_data_drill:
          'Run the 5-item opening check: inspect extinguisher FS-PT-02, verify stack heights and clearances, clear a simulated vent obstruction, move 1 dummy defective to the Defective Bay by trolley.',
        measurable_outcome: '5-item check passed; stacking and clearances verified; defective isolated.',
        est_mins: 15,
      },
      {
        module_key: 'GDN_M1_PLANT_SQC',
        order: 2,
        title: 'Plant Receipt & SQC Weight / Pin-Leak Check',
        video_links: [
          { label: 'Godown unloading safety & 10% SQC weighing', url: yt('LPG godown cylinder unloading SQC weight check OISD 144') },
          { label: 'Valve pin leak soap test & seal check', url: yt('LPG cylinder valve pin leak soap test PVC seal check') },
        ],
        official_doc_ref: 'VITARAN/OISD-144/RCPT-05 • Legal Metrology • IOCL MDG',
        key_checks: [
          'Truck: spark arrestor, battery OFF, chocks, extinguisher placed; unload upright by trolley — never roll or drop.',
          'Check hydro-test stamp (A/B/C/D-YY) and seal on 100%; zero-check scale; weigh at least 10% within MPE; soap-test valves.',
          'If 10% SQC finds an out-of-tolerance or leaking cylinder, escalate to a 100% lot check; segregate and endorse on challan.',
        ],
        dummy_data_drill:
          'Mock truck 300 × 14.2 kg: zero-check scale with 20 kg weight, weigh 32 samples, flag Cyl #14 (−300 g) and Cyl #22 (bubble at valve), endorse both on challan, route to Manager.',
        measurable_outcome: 'Scale zero-checked; ≥10% sampled; both faults segregated and endorsed.',
        est_mins: 15,
      },
      {
        module_key: 'GDN_M2_BLIND_GATE',
        order: 3,
        title: 'Blind Gate Out & Gate In Tally',
        video_links: [
          { label: 'Godown daily stock, gate out & gate in register', url: yt('Indane LPG godown daily stock register gate out gate in') },
        ],
        official_doc_ref: 'VITARAN/OPS/GATE-PASS-03 • VITARAN/EOD/REG-PACK-09 • IOCL MDG',
        key_checks: [
          'Record opening physical stock before dispatch.',
          'Gate Out: independent count against the Gate Pass.',
          'Gate In: strictly blind count of empties, undelivered filled and defectives — never copy driver figures.',
        ],
        dummy_data_drill:
          'Mock Gate Out 35 × 14.2 kg + 4 × 19 kg; blind Gate In 31 empties + 3 undelivered + 1 defective (14.2 kg) and 4 empties (19 kg); confirm zero missing.',
        measurable_outcome: 'Independent counts; 0 missing cylinders against 35 issued.',
        est_mins: 12,
      },
      {
        module_key: 'GDN_M4_ERV_RECON',
        order: 4,
        title: 'ERV & Stock Reconciliation (Capstone)',
        video_links: [
          { label: 'Physical vs book stock & ERV reconciliation', url: yt('Indane SDMS physical stock reconciliation ERV empty return') },
        ],
        official_doc_ref: 'VITARAN/EOD/REG-PACK-09 • VITARAN/MDG-11/INSP-REG • IOCL MDG',
        key_checks: [
          'Opening + Plant Receipt − Delivered = Closing Filled, for each pack size.',
          'Opening Empty + Gate-In Empties − Plant ERV = Closing Empty; Defective Bay equals pending ERV.',
          'Submit blind EOD bay count for Manager lock.',
        ],
        dummy_data_drill:
          'Mock 14.2 kg ledger: 420 + 300 − 245 = 475 filled; 110 + 244 − 304 = 50 empty (+1 defective = 51); verify variance 0 against bay count.',
        measurable_outcome: 'Filled and empty ledgers balance; variance 0.',
        est_mins: 13,
      },
    ],
  },
  {
    playlist_id: 'MECHANIC_SURAKSHA_1906',
    title: 'Mechanic 1906 Response, Suraksha & MI',
    short_label: 'Mechanic 1906 & Suraksha',
    target_roles: ['MECHANIC'],
    training_type: 'SAFETY_LEAKAGE',
    pdf_url: null,
    channels: [{ label: '@SDMSIndNXT', url: 'https://www.youtube.com/@SDMSIndNXT' }],
    guardrail: SANDBOX_GUARDRAIL,
    council_verification: {
      status: 'AUTHENTICATED',
      panel: 'VITARAN Training Corroboration Council (Scout · Checker · Compiler · Deputy CT · Chief Trainer)',
      verified_on: '2026-11-26',
      official_docs: [
        'HSSC HYC/Q3401 (LPG Mechanic)',
        'IOCL MDG & 1906 SOP (2-hr statutory max; VITARAN target 30 min)',
        'BIS IS 9573 (Suraksha hose 5-year replacement)',
        'IOCL Mandatory Inspection SOP',
        'VITARAN/MDG-11/INSP-REG',
      ],
      notes: 'Sandbox banner raised to track level. DPRs are IOCL-owned deposit equipment — replace only via agency PR Replacement.',
      media_pinning_pending: true,
    },
    modules: [
      {
        module_key: 'MECH_M1_1906_SOAP_TEST',
        order: 1,
        title: '1906 Emergency Leak Response & Soap-Bubble Test',
        video_links: [
          { label: '1906 leak response & soap-bubble inspection', url: yt('1906 LPG mechanic gas leak inspection soap bubble test') },
          { label: 'HSSC HYC/Q3401 leak troubleshooting', url: yt('HSSC HYC Q3401 LPG mechanic valve O ring leak test') },
        ],
        official_doc_ref: 'HSSC HYC/Q3401 • IOCL MDG 1906 SOP',
        key_checks: [
          'Reach 1906 calls within the 30-minute VITARAN target (IOCL max 2 hrs) with the full leak kit.',
          'Shut stove and DPR, ventilate, no switches or flames; locate leaks only with soap solution.',
          'Replace O-rings with BIS spares; a faulty DPR is swapped only through agency PR Replacement — never an open-market regulator.',
        ],
        dummy_data_drill:
          'Mock 1906 call at Area 3: log arrival +18 min, soap-test 4 joints, find a torn O-ring, fit a spare, confirm zero bubbles, close the log entry.',
        measurable_outcome: 'Arrival within 30 min; 4 joints tested; 0 bubbles on re-test.',
        est_mins: 13,
      },
      {
        module_key: 'MECH_M2_HOSE_PR_STOVE',
        order: 2,
        title: 'Suraksha Hose / PR / Stove Inspection',
        video_links: [
          { label: 'IS 9573 Suraksha hose expiry & regulator check', url: yt('IS 9573 Suraksha LPG hose expiry 5 year regulator check') },
          { label: 'Stove burner cleaning & blue flame', url: yt('LPG gas stove inspection blue flame yellow flame mechanic') },
        ],
        official_doc_ref: 'BIS IS 9573 • HSSC HYC/Q3401 • IOCL MDG',
        key_checks: [
          'IS 9573 hose: no cracks, tight clamps, within 5 years of manufacture.',
          'Stove on a raised non-combustible platform above the cylinder; steady blue flame; DPR lock engaged.',
        ],
        dummy_data_drill:
          'Mock kitchen at Area 7: spot a 2020-stamped hose and a stove on the floor; advise IS 9573 hose (NFR, cashless) and raised placement; test flame and joints.',
        measurable_outcome: 'Expired hose and unsafe stove placement identified; blue flame confirmed.',
        est_mins: 12,
      },
      {
        module_key: 'MECH_M3_MI_BUSINESS_APP',
        order: 3,
        title: 'Mandatory Inspection in Business App (Sandbox)',
        video_links: [
          { label: 'Complete MI in Indane Business App', url: yt('Indane Business App mandatory inspection MI complete SR') },
        ],
        official_doc_ref: 'Guide Mod 8 • IOCL Mandatory Inspection SOP',
        key_checks: [
          'Open the assigned MI SR before the visit; verify consumer ID and address.',
          'Record every checklist item (hose expiry, regulator, stove height, ventilation, photo, consumer confirmation).',
          'Sync completed SRs with the Billing Clerk so the MI Due List closes.',
        ],
        dummy_data_drill:
          'Mock SRs SR-MI-401 to 403 at Area 4: record a valid hose date on 401, trigger a hose replacement on 402, capture mock confirmation, check sync on the mock MI list.',
        measurable_outcome: '3 mock SRs completed and synced to the Billing MI list.',
        est_mins: 13,
      },
      {
        module_key: 'MECH_M4_SAFETY_CLINIC',
        order: 4,
        title: 'LPG Safety Clinic Conduct (Capstone)',
        video_links: [
          { label: 'Conducting an Indane consumer safety clinic', url: yt('Indane LPG consumer safety clinic awareness demonstration') },
        ],
        official_doc_ref: 'IOCL mandated monthly safety clinic • VITARAN/MDG-11/INSP-REG',
        key_checks: [
          'Demonstrate: stove above cylinder, hose 5-year check, DPR OFF after cooking, ventilation and soap-test action, 1906 helpline & cashless awareness.',
          'Collect signed attendance and clinic photos for the Manager audit.',
        ],
        dummy_data_drill:
          'Plan a mock 20-minute clinic for 25 families at Area 8: run the DPR + hose demo kit and fill a 25-row mock attendance sheet (Ref VITARAN/CLINIC/M-11).',
        measurable_outcome: '5-point demonstration done; 25-row attendance logged.',
        est_mins: 12,
      },
    ],
  },
];

export function getPlaylistById(playlistId) {
  return TRAINING_PLAYLISTS.find((p) => p.playlist_id === playlistId) || null;
}

export function getPlaylistsForRole(role) {
  return TRAINING_PLAYLISTS.filter((p) => p.target_roles.includes(role));
}

export function getPlaylistTotalMins(playlist) {
  return (playlist?.modules || []).reduce((s, m) => s + Number(m.est_mins || 0), 0);
}

export function formatDurationMmSs(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

export function buildWhatsappShareText(playlist, portalUrl = '') {
  if (!playlist) return '';
  const lines = [
    `Hello. VITARAN ${playlist.title} — mandatory supervised training.`,
    'Open each video, practise ONLY on dummy data, then confirm in the portal. The next module unlocks only after you confirm.',
    '',
  ];
  playlist.modules
    .slice()
    .sort((a, b) => a.order - b.order)
    .forEach((m) => {
      lines.push(`${m.order}. ${m.title}`);
      m.video_links.forEach((v) => lines.push(`   ${v.url}`));
    });
  if (playlist.channels?.length) {
    lines.push('', `Channels: ${playlist.channels.map((c) => c.url).join('  ')}`);
  }
  if (portalUrl) lines.push('', `Portal (Training tab): ${portalUrl}/training`);
  return lines.join('\n');
}
