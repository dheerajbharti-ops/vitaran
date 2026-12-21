// ============================================================================
// CUSTOM APPLE HIG ROLE AVATAR SVG ICONS (3 SELECTABLE PRESETS PER ROLE)
// Inline vector art — zero external CDNs, budget-Android friendly, role-specific.
// ============================================================================

export const ROLE_ICON_PRESETS = {
  ACCOUNTS: [
    {
      id: 'accounts_books',
      label: 'Rupee & Account Books',
      bg: '#dcfce7',
      fg: '#15803d',
      svgInner: '<path d="M9 19h12a3 3 0 0 1 3 3v15H11a2 2 0 0 1-2-2V19zm30 0H27a3 3 0 0 0-3 3v15h13a2 2 0 0 0 2-2V19z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M13 25h6M13 30h6M29 25h6M29 30h6M20 8h8M20 11h8M21.5 8a2.2 2.2 0 0 1 0 4.5H20l5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    {
      id: 'accounts_ledger',
      label: 'Ledger & Checkmark',
      bg: '#dcfce7',
      fg: '#15803d',
      svgInner: '<rect x="11" y="9" width="20" height="29" rx="3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M16 9v29M20 16h7M20 21h7M20 26h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="33" cy="32" r="7" fill="#ffffff" stroke="currentColor" stroke-width="2"/><path d="M30 32l2 2 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    {
      id: 'accounts_calc',
      label: 'Rupee Coin & Calculator',
      bg: '#dcfce7',
      fg: '#15803d',
      svgInner: '<rect x="9" y="10" width="18" height="28" rx="3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><rect x="12" y="13" width="12" height="6" rx="1" fill="#ffffff" stroke="currentColor" stroke-width="1.6"/><path d="M13 24h2M18 24h2M23 24h1M13 29h2M18 29h2M13 34h2M18 34h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="33" cy="29" r="8" fill="#ffffff" stroke="currentColor" stroke-width="2"/><path d="M30 26h6M30 28.5h6M31.2 26a1.8 1.8 0 0 1 0 3.8H30l4 3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
    }
  ],
  SHIFT_SUPERVISOR: [
    {
      id: 'sup_desk_clip',
      label: 'Office Desk & Clipboard',
      bg: '#e8f0f8',
      fg: '#0f2942',
      svgInner: '<rect x="16" y="10" width="16" height="19" rx="2.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><rect x="20" y="8" width="8" height="4" rx="1" fill="#ffffff" stroke="currentColor" stroke-width="1.8"/><path d="M20 17h8M20 22h6M8 31h32M12 31v7M36 31v7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    {
      id: 'sup_rack_stamp',
      label: 'File Rack & Stamp',
      bg: '#e8f0f8',
      fg: '#0f2942',
      svgInner: '<rect x="9" y="11" width="16" height="26" rx="2" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M9 20h16M9 28h16M13 15.5h7M13 24h8M13 32.5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M30 16a4 4 0 0 1 8 0v2l-2 5h-4l-2-5v-2z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><rect x="28" y="27" width="12" height="4" rx="1" fill="#ffffff" stroke="currentColor" stroke-width="2"/><path d="M28 36h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    {
      id: 'sup_reg_shield',
      label: 'Station Register & Shield',
      bg: '#e8f0f8',
      fg: '#0f2942',
      svgInner: '<rect x="9" y="11" width="18" height="26" rx="2.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M14 11v26M18 18h5M18 23h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M33 17l7 3v6c0 5-3 8.5-7 10-4-1.5-7-5-7-10v-6l7-3z" fill="#ffffff" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M30.5 26l2 2 3.5-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    }
  ],
  BILLING_CLERK: [
    {
      id: 'billing_reg_cust',
      label: 'Billing Register & Customers',
      bg: '#eff6ff',
      fg: '#1d4ed8',
      svgInner: '<rect x="9" y="12" width="16" height="24" rx="2.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M13 18h8M13 23h8M13 28h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="17" r="3.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M27 30a5 5 0 0 1 10 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="38" cy="21" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M36 32a4 4 0 0 1 4 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
    },
    {
      id: 'billing_pos_qr',
      label: 'Cashless POS & QR Receipt',
      bg: '#eff6ff',
      fg: '#1d4ed8',
      svgInner: '<rect x="10" y="9" width="17" height="29" rx="3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><rect x="13" y="12" width="11" height="8" rx="1" fill="#ffffff" stroke="currentColor" stroke-width="1.6"/><path d="M14 25h2M18 25h2M22 25h2M14 30h2M18 30h2M22 30h2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><rect x="28" y="17" width="11" height="15" rx="1.5" fill="#ffffff" stroke="currentColor" stroke-width="2"/><path d="M31 20h1.5v1.5H31zm4 0h1.5v1.5H35zm-4 5h1.5v1.5H31zm4 0h1.5v1.5H35z" fill="currentColor"/>'
    },
    {
      id: 'billing_counter',
      label: 'Customer Service Counter',
      bg: '#eff6ff',
      fg: '#1d4ed8',
      svgInner: '<path d="M10 29V15a2 2 0 0 1 2-2h24a2 2 0 0 1 2 2v14" fill="none" stroke="currentColor" stroke-width="2"/><rect x="8" y="29" width="32" height="8" rx="2" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><circle cx="19" cy="19" r="3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M14 29a5 5 0 0 1 10 0" fill="none" stroke="currentColor" stroke-width="2"/><rect x="27" y="19" width="7" height="7" rx="1" fill="#ffffff" stroke="currentColor" stroke-width="1.8"/>'
    }
  ],
  DRIVER: [
    {
      id: 'driver_auto',
      label: '3-Wheeler Auto & Driver',
      bg: '#fff3eb',
      fg: '#c2410c',
      svgInner: '<path d="M11 29V18a3 3 0 0 1 3-3h12l6 8v6H11z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M23 15l4 6h5M9 29h29" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="19" cy="20" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 26a3 3 0 0 1 6 0" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="14" cy="32" r="4" fill="#ffffff" stroke="currentColor" stroke-width="2"/><circle cx="33" cy="32" r="4" fill="#ffffff" stroke="currentColor" stroke-width="2"/>'
    },
    {
      id: 'driver_carrier',
      label: '3-Wheeler LPG Carrier',
      bg: '#fff3eb',
      fg: '#c2410c',
      svgInner: '<path d="M26 17h6l5 7v5H26V17z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><rect x="10" y="16" width="6.5" height="11" rx="2" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/><rect x="18" y="16" width="6.5" height="11" rx="2" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/><path d="M11.5 14h3.5M19.5 14h3.5M9 29h29" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="14" cy="32" r="4" fill="#ffffff" stroke="currentColor" stroke-width="2"/><circle cx="33" cy="32" r="4" fill="#ffffff" stroke="currentColor" stroke-width="2"/>'
    },
    {
      id: 'driver_handle_cyl',
      label: 'Handlebar & Cylinder',
      bg: '#fff3eb',
      fg: '#c2410c',
      svgInner: '<path d="M10 13l6 3h16l6-3M24 19v4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><rect x="19" y="13" width="10" height="6" rx="2" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><rect x="18" y="24" width="12" height="15" rx="4" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M21 21.5h6M18 31h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    }
  ],
  CO_DRIVER: [
    {
      id: 'codriver_helper',
      label: 'Delivery Helper & Cylinder',
      bg: '#fef3c7',
      fg: '#92400e',
      svgInner: '<circle cx="16" cy="14" r="3.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M10 29a6 6 0 0 1 12 0v7H10v-7zm11-5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><rect x="27" y="19" width="11" height="17" rx="4" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M30 16h5M32.5 16v3M27 27h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    {
      id: 'codriver_trolley',
      label: 'Cylinder Hand-Trolley',
      bg: '#fef3c7',
      fg: '#92400e',
      svgInner: '<path d="M13 10h4l7 21h11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><rect x="20" y="13" width="11" height="16" rx="3.5" transform="rotate(-16 25 21)" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M19 22l10-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="23" cy="34" r="4" fill="#ffffff" stroke="currentColor" stroke-width="2"/>'
    },
    {
      id: 'codriver_doorstep',
      label: 'Doorstep Delivery Emblem',
      bg: '#fef3c7',
      fg: '#92400e',
      svgInner: '<path d="M10 21l14-10 14 10v16H10V21z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M14 37V25h8v12" fill="#ffffff" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><rect x="26" y="23" width="9" height="14" rx="3" fill="#ffffff" stroke="currentColor" stroke-width="2"/><path d="M28.5 20.5h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    }
  ],
  GODOWN_KEEPER: [
    {
      id: 'godown_stacks',
      label: 'Store Keeper & Cylinder Stacks',
      bg: '#f2f2f7',
      fg: '#1d1d1f',
      svgInner: '<circle cx="14" cy="14" r="3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M9 28a5 5 0 0 1 10 0v8H9v-8z" fill="none" stroke="currentColor" stroke-width="2"/><rect x="22" y="23" width="7" height="13" rx="2.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/><rect x="31" y="23" width="7" height="13" rx="2.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/><rect x="26.5" y="10" width="7" height="12" rx="2.5" fill="#ffffff" stroke="currentColor" stroke-width="1.8"/>'
    },
    {
      id: 'godown_sqc',
      label: 'Weighing Scale (SQC) & Cylinder',
      bg: '#f2f2f7',
      fg: '#1d1d1f',
      svgInner: '<rect x="10" y="34" width="28" height="4" rx="1.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M34 34V14h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="26" cy="14" r="4" fill="#ffffff" stroke="currentColor" stroke-width="2"/><path d="M26 14l2-2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="13" y="18" width="11" height="16" rx="3.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M16 15h5M18.5 15v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    {
      id: 'godown_safety',
      label: 'Godown Safety Bay & Fire Shield',
      bg: '#f2f2f7',
      fg: '#1d1d1f',
      svgInner: '<path d="M8 17l16-8 16 8M11 17v20M37 17v20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 17l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6l8-3z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M24 22c2 2.2 3 3.8 3 5.2a3 3 0 0 1-6 0c0-1.4 1-3 3-5.2z" fill="currentColor"/>'
    }
  ],
  MECHANIC: [
    {
      id: 'mechanic_spanner_reg',
      label: 'Spanner & LPG Regulator',
      bg: '#fee2e2',
      fg: '#b91c1c',
      svgInner: '<path d="M12 13a4.5 4.5 0 0 1 6 5l9 9a3.5 3.5 0 0 1-5 5l-9-9a4.5 4.5 0 0 1-1-10z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="32" cy="17" r="6" fill="#ffffff" stroke="currentColor" stroke-width="2"/><path d="M32 17l2.5-2.5M32 23v5M27 28h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    {
      id: 'mechanic_1906_flame',
      label: '1906 Safety Flame Check',
      bg: '#fee2e2',
      fg: '#b91c1c',
      svgInner: '<path d="M24 9c4.5 4.8 7 8.4 7 12.2a7 7 0 0 1-14 0C17 17.4 19.5 13.8 24 9z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M24 17.5c1.5 1.8 2.3 3.1 2.3 4.4a2.3 2.3 0 0 1-4.6 0c0-1.3.8-2.6 2.3-4.4z" fill="currentColor"/><rect x="11" y="30" width="26" height="9" rx="4.5" fill="#ffffff" stroke="currentColor" stroke-width="2"/><text x="24" y="37" text-anchor="middle" font-size="7.2" font-weight="800" fill="currentColor" font-family="system-ui,sans-serif">1906</text>'
    },
    {
      id: 'mechanic_toolbox',
      label: 'Tool Box & Suraksha Hose',
      bg: '#fee2e2',
      fg: '#b91c1c',
      svgInner: '<rect x="9" y="16" width="22" height="17" rx="3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M16 16v-3a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3M9 23h22M18 23v3h4v-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M31 28c5 0 7-5 7-11a3 3 0 0 0-3-3h-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
    }
  ],
  OPS_MANAGER: [
    {
      id: 'mgr_control_board',
      label: 'Operations Control Board',
      bg: '#e8f0f8',
      fg: '#0f2942',
      svgInner: '<rect x="9" y="10" width="30" height="22" rx="3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M9 16h30M14 21h9M14 26h13M20 32l-2 6M28 32l2 6M15 38h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="33" cy="21" r="1.5" fill="currentColor"/><circle cx="33" cy="26" r="1.5" fill="currentColor"/>'
    },
    {
      id: 'mgr_dispatch_hub',
      label: 'Dispatch & Attendance Hub',
      bg: '#e8f0f8',
      fg: '#0f2942',
      svgInner: '<circle cx="24" cy="24" r="5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="2"/><path d="M24 19v-5M24 29v5M19 24h-5M29 24h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="11" r="2.5" fill="#ffffff" stroke="currentColor" stroke-width="2"/><circle cx="24" cy="37" r="2.5" fill="#ffffff" stroke="currentColor" stroke-width="2"/><circle cx="11" cy="24" r="2.5" fill="#ffffff" stroke="currentColor" stroke-width="2"/><circle cx="37" cy="24" r="2.5" fill="#ffffff" stroke="currentColor" stroke-width="2"/>'
    },
    {
      id: 'mgr_desk_star',
      label: 'Supervisor Desk & Star',
      bg: '#e8f0f8',
      fg: '#0f2942',
      svgInner: '<path d="M24 8l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><rect x="14" y="21" width="20" height="10" rx="2" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><path d="M8 31h32M12 31v7M36 31v7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    }
  ],
  AGENCY_HEAD: [
    {
      id: 'head_wings_shield',
      label: 'Command Wings & Shield',
      bg: '#e8f0f8',
      fg: '#0a1d32',
      svgInner: '<path d="M8 18l9 3-1.5 4-5.5-1zm32 0l-9 3 1.5 4 5.5-1z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M24 10l8 3.5v8c0 6-3.5 10.5-8 12.5-4.5-2-8-6.5-8-12.5v-8L24 10z" fill="#ffffff" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M20 21l4 3 4-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    {
      id: 'head_star_crest',
      label: 'Officer Command Star Crest',
      bg: '#e8f0f8',
      fg: '#0a1d32',
      svgInner: '<circle cx="24" cy="24" r="14" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2"/><circle cx="24" cy="24" r="10" fill="#ffffff" stroke="currentColor" stroke-width="1.5"/><path d="M24 16l2.1 4.4 4.9.7-3.5 3.4.8 4.9-4.3-2.3-4.3 2.3.8-4.9-3.5-3.4 4.9-.7z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'
    },
    {
      id: 'head_station_emblem',
      label: 'Station Command Emblem',
      bg: '#e8f0f8',
      fg: '#0a1d32',
      svgInner: '<path d="M24 9l12 5.5v10c0 7-5 12-12 14-7-2-12-7-12-14v-10L24 9z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M24 15l7 11-7-2.5-7 2.5z" fill="currentColor"/><path d="M18 30h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    }
  ],
  EXECUTIVE_DIRECTOR: [
    {
      id: 'exec_laurel',
      label: 'Executive Laurel Crest',
      bg: '#f3e8ff',
      fg: '#6b21a8',
      svgInner: '<path d="M18 34c-6-3-9-9-8-16 1-4 3-6.5 5-8M30 34c6-3 9-9 8-16-1-4-3-6.5-5-8M20 36h8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="24" cy="21" r="5.5" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="2"/><path d="M24 18v6M21 21h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
    },
    {
      id: 'exec_eagle',
      label: 'Command Eagle Medallion',
      bg: '#f3e8ff',
      fg: '#6b21a8',
      svgInner: '<circle cx="24" cy="24" r="14" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="2"/><path d="M12 21c4-2 8-1 12 2 4-3 8-4 12-2l-3 5-9-1-9 1-3-5z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M24 15v16M20 31l4 3 4-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    {
      id: 'exec_crown',
      label: 'Executive Oversight Crown',
      bg: '#f3e8ff',
      fg: '#6b21a8',
      svgInner: '<path d="M10 30l3-13 6 5.5 5-9.5 5 9.5 6-5.5 3 13H10z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><rect x="10" y="30" width="28" height="5" rx="2" fill="#ffffff" stroke="currentColor" stroke-width="2"/><circle cx="24" cy="10" r="1.5" fill="currentColor"/><circle cx="13" cy="14" r="1.3" fill="currentColor"/><circle cx="35" cy="14" r="1.3" fill="currentColor"/>'
    }
  ],
  BOARD_CHAIR: [
    {
      id: 'chairman_gavel',
      label: 'Board Chair Gavel & Laurel',
      bg: '#fff3eb',
      fg: '#9a3412',
      svgInner: '<rect x="19" y="10" width="12" height="7" rx="2" transform="rotate(-35 25 13.5)" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="2"/><path d="M22 17l-9 9M23 34h14v3H23zM11 28c2 5 6.5 8 13 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    {
      id: 'chairman_crest',
      label: 'Executive Governance Crest',
      bg: '#fff3eb',
      fg: '#9a3412',
      svgInner: '<path d="M24 10l11 4v9c0 6.5-4.5 11.5-11 14-6.5-2.5-11-7.5-11-14v-9l11-4z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M19 20v9M24 18v11M29 20v9M17 29h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    {
      id: 'chairman_star',
      label: 'Committee Oversight Star',
      bg: '#fff3eb',
      fg: '#9a3412',
      svgInner: '<path d="M24 9l4 4h6v6l4 5-4 5v6h-6l-4 4-4-4h-6v-6l-4-5 4-5v-6h6z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M24 17l2 4.2 4.6.7-3.3 3.2.8 4.6-4.1-2.2-4.1 2.2.8-4.6-3.3-3.2 4.6-.7z" fill="#ffffff" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'
    }
  ],
  SUPERADMIN: [
    {
      id: 'superadmin_key',
      label: 'System Admin Master Key',
      bg: '#eef2ff',
      fg: '#312e81',
      svgInner: '<circle cx="17" cy="24" r="6.5" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="24" r="2" fill="currentColor"/><path d="M23.5 24H39M32 24v5M37 24v6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
    },
    {
      id: 'superadmin_hex',
      label: 'Architect Hexagon Crest',
      bg: '#eef2ff',
      fg: '#312e81',
      svgInner: '<path d="M24 9l13 7.5v15L24 39 11 31.5v-15L24 9z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M24 9v15m0 0l13-7.5M24 24L11 16.5M24 24v15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    },
    {
      id: 'superadmin_shield',
      label: 'System Admin Sovereign Shield',
      bg: '#eef2ff',
      fg: '#312e81',
      svgInner: '<path d="M24 9l12 4.5v9.5c0 7.5-5 13-12 15.5-7-2.5-12-8-12-15.5v-9.5L24 9z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M17 19l3 8 4-5 4 5 3-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="31" r="1.6" fill="currentColor"/>'
    }
  ]
};

export function getRoleIconPresets(role) {
  return ROLE_ICON_PRESETS[role] || ROLE_ICON_PRESETS.DRIVER;
}

export function renderRoleIconSvg(role, iconId, size = 40) {
  const presets = getRoleIconPresets(role);
  const chosen = presets.find((p) => p.id === iconId) || presets[0];
  const svgSize = Math.round(size * 0.78);
  return `
    <span class="staff-avatar-fallback role-icon-avatar"
          title="${chosen.label}"
          style="width:${size}px;height:${size}px;background:${chosen.bg};color:${chosen.fg};display:inline-flex;align-items:center;justify-content:center;border-radius:50%;border:1.5px solid rgba(15,41,66,0.12);overflow:hidden;flex-shrink:0;">
      <svg width="${svgSize}" height="${svgSize}" viewBox="0 0 48 48" aria-hidden="true">${chosen.svgInner}</svg>
    </span>
  `;
}
