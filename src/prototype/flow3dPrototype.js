import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  TIMELINE_PHASES,
  STATIONS,
  FLOW_ARCS,
  CAMERA_PRESETS,
  INITIAL_SAMPLE_PINS,
  simulateCpoTriage,
  PHASE_SCENE_STATE,
  PERSONNEL_ROSTER,
  getRoleFlowScope,
  getRoleFillRequirements,
} from './flow3dData.js';

const PINS_STORAGE_KEY = 'vitaran_3d_cpo_pins_v1';
const CLEARANCE_STORAGE_KEY = 'vitaran_3d_cpo_clearance_v1';

const MIN_MINUTE = 480; // 08:00 IST
const MAX_MINUTE = 1110; // 18:30 IST

const STATION_LIST = Array.isArray(STATIONS) ? STATIONS : Object.values(STATIONS);
const STATION_MAP = Array.isArray(STATIONS)
  ? Object.fromEntries(STATIONS.map((station) => [station.id, station]))
  : STATIONS;

// Preserve immutable baseline formats so diffs can be computed cleanly
const BASELINE_FORMATS = new Map();
for (const station of STATION_LIST) {
  for (const report of station.reports || []) {
    if (report.format) {
      BASELINE_FORMATS.set(report.id, structuredCloneCompat(report.format));
    }
  }
}

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------

function structuredCloneCompat(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMinuteIST(minuteOfDay) {
  const clamped = Math.max(MIN_MINUTE, Math.min(MAX_MINUTE, Math.round(minuteOfDay)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

function resolvePhaseForMinute(minuteOfDay) {
  let matched = TIMELINE_PHASES[0];
  for (const phase of TIMELINE_PHASES) {
    if (minuteOfDay >= phase.minuteOfDay) {
      matched = phase;
    }
  }
  return matched;
}

function loadJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/storage errors in restricted contexts
  }
}

function loadInitialStandalonePins() {
  const stored = loadJsonStorage(PINS_STORAGE_KEY, null);
  if (Array.isArray(stored)) {
    return stored;
  }
  const seeded = structuredCloneCompat(INITIAL_SAMPLE_PINS);
  saveJsonStorage(PINS_STORAGE_KEY, seeded);
  return seeded;
}

function buildEmbeddedShellMarkup(initialTheme = 'light') {
  const themeAttr = initialTheme === 'dark' ? 'dark' : 'light';
  return `
    <div class="flow3d-shell is-embedded" data-theme="${escapeHtml(themeAttr)}">
      <div id="canvas-stage" class="canvas-stage">
        <canvas id="webgl-canvas" class="webgl-canvas" aria-label="Vitaran 3D Operational Twin Diorama"></canvas>
      </div>

      <div id="station-labels-layer" class="station-labels-layer" aria-label="3D Station Badges"></div>

      <div id="webgl-error-banner" class="webgl-error-banner hidden" role="alert">
        <div class="webgl-error-card">
          <h2>WebGL Renderer Unavailable</h2>
          <p id="webgl-error-message">
            Unable to initialize the 3D WebGL context in this browser. Please enable hardware acceleration or use a WebGL-capable browser.
          </p>
        </div>
      </div>

      <header id="hud-topbar" class="hud-topbar">
        <div class="topbar-brand">
          <span class="brand-dot" aria-hidden="true"></span>
          <div class="brand-text">
            <h2 class="brand-title">Vitaran 3D Operational Twin</h2>
            <span id="topbar-live-meta" class="brand-subtitle">08:00 IST • Agency Opening</span>
          </div>
        </div>

        <div class="topbar-controls">
          <div class="control-group" role="group" aria-label="Simulation Playback">
            <button id="btn-play-pause" type="button" class="hud-btn hud-btn-primary" title="Play or Pause simulation (Space)">
              <span id="play-pause-icon" aria-hidden="true">&#9208;</span>
              <span id="play-pause-label">Pause</span>
            </button>
            <div class="speed-group" role="group" aria-label="Playback Speed">
              <button type="button" class="hud-btn hud-btn-chip speed-btn" data-speed="0.5">0.5&times;</button>
              <button type="button" class="hud-btn hud-btn-chip speed-btn is-active" data-speed="1">1&times;</button>
              <button type="button" class="hud-btn hud-btn-chip speed-btn" data-speed="2">2&times;</button>
            </div>
          </div>

          <div class="control-group" role="group" aria-label="Camera Presets">
            <button type="button" class="hud-btn hud-btn-chip preset-btn is-active" data-preset="overview">Overview</button>
            <button type="button" class="hud-btn hud-btn-chip preset-btn" data-preset="office">Office</button>
            <button type="button" class="hud-btn hud-btn-chip preset-btn" data-preset="godown">Godown</button>
            <button type="button" class="hud-btn hud-btn-chip preset-btn" data-preset="fleet">Fleet</button>
            <button type="button" class="hud-btn hud-btn-chip preset-btn" data-preset="top">Top</button>
          </div>

          <div class="control-group" role="group" aria-label="Scene Operations">
            <button id="btn-shutters-mode" type="button" class="hud-btn hud-btn-chip" title="Toggle Rolling Shutters Auto (by IST phase) or Forced Closed">
              Shutters: Auto
            </button>
            <button id="btn-toggle-absent" type="button" class="hud-btn hud-btn-chip" title="Simulate Secondary Cover Ghost for Billing &amp; Godown desks">
              <span>Simulate Cover</span>
              <span id="absent-status-pill" class="inline-status-pill">All On</span>
            </button>
          </div>

          <div class="control-group" role="group" aria-label="View Density &amp; Mode">
            <button id="btn-labels-mode" type="button" class="hud-btn hud-btn-chip" title="Cycle floating station boxes: Compact, Hidden, or Full">
              Boxes: Compact
            </button>
            <button id="btn-hud-compress" type="button" class="hud-btn hud-btn-chip" title="Compress or Expand overlay panels for an unobstructed 3D view">
              Compress
            </button>
            <button id="btn-theme-toggle" type="button" class="hud-btn" title="Toggle Light or Dark 3D Scene">
              <span id="theme-toggle-label">Dark Mode</span>
            </button>
            <button id="btn-cpo-modal" type="button" class="hud-btn hud-btn-accent">
              <span id="cpo-modal-btn-label">Review Queue</span>
              <span id="cpo-queue-count" class="queue-pill">0</span>
            </button>
            <div class="flow3d-mode-switch" role="group" aria-label="Live Activity vs Demo Walkthrough">
              <button id="btn-mode-live" type="button" class="mode-pill-btn" title="Show current live activity right now">● LIVE</button>
              <button id="btn-mode-demo" type="button" class="mode-pill-btn is-active" title="Interactive day-long demo walkthrough">▶ DEMO</button>
            </div>
          </div>
        </div>
      </header>

      <div id="hud-hint-chip" class="hud-hint-chip">
        <span>Drag to orbit &bull; Scroll to zoom &bull; Click stations, vehicles, or flow arcs &bull; Space to Play/Pause</span>
      </div>

      <aside id="inspector-drawer" class="inspector-drawer" aria-label="Station and Flow Inspector" aria-hidden="true">
        <div class="drawer-header">
          <div class="drawer-title-wrap">
            <div id="drawer-station-pill" class="drawer-station-pill">Station</div>
            <h2 id="drawer-title" class="drawer-title">Select a Station</h2>
            <p id="drawer-subtitle" class="drawer-subtitle">Click any 3D building, vehicle, or flow arc to inspect operations.</p>
          </div>
          <button id="btn-close-drawer" type="button" class="hud-btn hud-btn-icon" aria-label="Close Inspector Drawer">&times;</button>
        </div>

        <nav id="drawer-tabs" class="drawer-tabs" role="tablist" aria-label="Inspector Tabs"></nav>

        <div id="drawer-body" class="drawer-body"></div>
      </aside>

      <section id="hud-bottom-timeline" class="hud-bottom-timeline" aria-label="Operational Timeline Scrubber">
        <div id="phase-pills-row" class="phase-pills-row" role="tablist" aria-label="IST Operational Phases"></div>

        <div class="scrubber-row">
          <label for="timeline-scrubber" class="scrubber-time-label">
            <span id="scrubber-time-readout">08:00 IST</span>
          </label>
          <input
            id="timeline-scrubber"
            class="timeline-scrubber"
            type="range"
            min="480"
            max="1110"
            step="1"
            value="480"
            aria-label="Scrub operational time of day"
          />
          <button id="btn-live-now" type="button" class="hud-btn hud-btn-chip hidden" title="Jump to current IST operational stage">Live Now</button>
          <span class="scrubber-bounds">08:00 &ndash; 18:30</span>
        </div>

        <div id="live-pulse-strip" class="live-pulse-strip hidden" aria-label="Current Agency Status"></div>

        <div id="role-fill-strip" class="role-fill-strip" aria-label="Where You Must Fill"></div>

        <div id="phase-summary-banner" class="phase-summary-banner">
          <strong id="phase-summary-title">Opening</strong>
          <span id="phase-summary-text">Loading operational timeline...</span>
        </div>
      </section>

      <div id="cpo-modal-backdrop" class="cpo-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="cpo-modal-title">
        <div id="cpo-modal" class="cpo-modal">
          <div class="modal-header">
            <div>
              <span id="cpo-modal-eyebrow" class="modal-eyebrow">Improvement Review</span>
              <h2 id="cpo-modal-title" class="modal-title">Improvement Review &amp; Build Clearance</h2>
            </div>
            <button id="btn-close-modal" type="button" class="hud-btn hud-btn-icon" aria-label="Close review">&times;</button>
          </div>

          <div id="cpo-modal-actions" class="modal-actions">
            <button id="btn-run-triage" type="button" class="hud-btn hud-btn-primary">
              Run End-of-Day Improvement Review
            </button>
            <button id="btn-approve-build" type="button" class="hud-btn hud-btn-ok">
              Approve EOD Build Go-Ahead
            </button>
            <button id="btn-export-json" type="button" class="hud-btn">
              Export Review JSON
            </button>
            <button id="btn-reset-pins" type="button" class="hud-btn hud-btn-danger-ghost">
              Reset Sample Pins
            </button>
          </div>

          <div id="cpo-summary-strip" class="cpo-summary-strip"></div>
          <div id="cpo-clearance-banner" class="cpo-clearance-banner hidden"></div>
          <div id="cpo-queue-list" class="cpo-queue-list"></div>
        </div>
      </div>

      <div id="person-tooltip" class="person-tooltip hidden" role="status" aria-live="off"></div>

      <div id="toast-region" class="toast-region" aria-live="polite"></div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Mountable 3D Operational Twin Instance
// ---------------------------------------------------------------------------

/**
 * Mounts the Vitaran 3D Operational Twin inside `container` (standalone or embedded).
 * Returns `{ destroy() }` to cleanly cancel animation frames, remove listeners, and dispose WebGL resources.
 */
export async function mountFlow3dTwin(container, options = {}) {
  const opts = {
    embedded: false,
    user: null,
    viewRole: 'SUPERADMIN',
    scope: null,
    pins: null,
    personnel: null,
    liveFieldValues: null,
    liveFillStatus: null,
    livePulse: null,
    onSubmitPin: null,
    onUpdatePin: null,
    onStartPractice: null,
    onNavigate: null,
    ...options,
  };

  const formatStorageKey = opts.embedded ? 'vitaran_flow3d_formats_live_v2' : 'vitaran_flow3d_formats_proto_v2';
  const activeRoster =
    Array.isArray(opts.personnel) && opts.personnel.length > 0 ? opts.personnel : PERSONNEL_ROSTER;
  const liveAbsentSnapshot = Object.fromEntries(
    activeRoster.map((p) => [p.id, Boolean(opts.embedded ? p.liveAbsent : p.liveAbsent ?? p.defaultAbsent)])
  );

  if (!container) {
    throw new Error('mountFlow3dTwin requires a valid DOM container.');
  }

  let shellRoot = null;
  if (opts.embedded) {
    const docTheme =
      typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
        ? 'dark'
        : 'light';
    container.innerHTML = buildEmbeddedShellMarkup(docTheme);
    shellRoot = container.querySelector('.flow3d-shell');
  } else {
    shellRoot = container.classList?.contains('flow3d-shell')
      ? container
      : container.querySelector('.flow3d-shell') || container;
  }

  const q = (sel) => shellRoot.querySelector(sel);
  const qa = (sel) => Array.from(shellRoot.querySelectorAll(sel));

  // Role-scoping helpers
  const isRoleScoped = Boolean(opts.embedded && opts.scope);
  const isExecOverview = Boolean(isRoleScoped && opts.scope?.isExecutiveOverview);
  const canTriageCpo = !isRoleScoped || Boolean(opts.scope.canTriageCpo);
  const showQueueControl = !isExecOverview;
  const showAbsentSim =
    !opts.embedded ||
    (!isExecOverview && (Boolean(opts.scope?.canSeeOtherStaffPii) || opts.viewRole === 'SHIFT_SUPERVISOR'));
  const showShuttersSim =
    !opts.embedded ||
    (!isExecOverview && (Boolean(opts.scope?.canSeeOtherStaffPii) || opts.viewRole === 'SHIFT_SUPERVISOR'));

  const isStationEditable = (stationId) => {
    if (!isRoleScoped) return true;
    return Array.isArray(opts.scope.editableStations) && opts.scope.editableStations.includes(stationId);
  };

  const getScopedReportsForStation = (station) => {
    const allReports = station?.reports || [];
    if (!isRoleScoped) return allReports;
    if (!isStationEditable(station.id)) return [];
    const rule = opts.scope.allowedReportIdsByStation?.[station.id];
    if (rule === '*') return allReports;
    if (Array.isArray(rule)) {
      const allowed = new Set(rule);
      return allReports.filter((r) => allowed.has(r.id));
    }
    return [];
  };

  const initialPreset =
    opts.embedded && opts.scope?.primaryCameraPreset && CAMERA_PRESETS[opts.scope.primaryCameraPreset]
      ? opts.scope.primaryCameraPreset
      : 'overview';

  const initialTheme =
    opts.embedded && typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : shellRoot.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : 'light';

  const initialPins = Array.isArray(opts.pins)
    ? structuredCloneCompat(opts.pins)
    : loadInitialStandalonePins();

  const startMinute =
    opts.embedded && typeof opts.livePulse?.currentMinuteIst === 'number'
      ? opts.livePulse.currentMinuteIst
      : TIMELINE_PHASES[0]?.minuteOfDay ?? MIN_MINUTE;
  const startPhase = resolvePhaseForMinute(startMinute);

  const fallbackLiveMinute = (() => {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date());
      const hh = Number(parts.find((p) => p.type === 'hour')?.value || 12);
      const mm = Number(parts.find((p) => p.type === 'minute')?.value || 30);
      return Math.max(MIN_MINUTE, Math.min(MAX_MINUTE, hh * 60 + mm));
    } catch {
      return 750;
    }
  })();
  const fallbackLivePhase = resolvePhaseForMinute(fallbackLiveMinute);
  const effectiveLivePulse = opts.livePulse || {
    currentMinuteIst: fallbackLiveMinute,
    livePhaseId: fallbackLivePhase.id,
    stageLabel: `${fallbackLivePhase.timeLabel} — ${fallbackLivePhase.shortTitle}`,
    activityHeadline: 'Current IST Stage • Fleet In Motion • Pending Checks Spotlighted',
    activeStations: PHASE_SCENE_STATE[fallbackLivePhase.id]?.spotlights || ['billing_accounts', 'godown_bay', 'fleet_east_west'],
    activeArcIds: FLOW_ARCS.filter((a) => (a.activePhases || []).includes(fallbackLivePhase.id)).map((a) => a.id),
    spotlightNotes: PHASE_SCENE_STATE[fallbackLivePhase.id]?.spotlightNote || {},
    inFlightTripsCount: fallbackLivePhase.id === 'eod_lock' ? 0 : 2,
    shuttersClosedLive: fallbackLivePhase.id === 'eod_lock',
    items: [
      { label: 'IST Stage', value: fallbackLivePhase.shortTitle, tone: 'info' },
      { label: 'Godown Shutters', value: fallbackLivePhase.id === 'eod_lock' ? 'Sealed' : 'Open', tone: fallbackLivePhase.id === 'eod_lock' ? 'ok' : 'muted' },
    ],
  };

  const state = {
    theme: initialTheme,
    viewMode: opts.embedded && opts.livePulse ? 'LIVE' : 'DEMO',
    activeFillRole: opts.embedded ? opts.viewRole || 'AGENCY_HEAD' : 'AGENCY_HEAD',
    labelsMode: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'hidden' : 'compact', // 'compact' | 'hidden' | 'full'
    hudCompressed: false,
    isPlaying: true,
    speed: 1,
    minuteOfDay: startMinute,
    currentPhaseId: startPhase.id,
    activePreset: initialPreset,
    selectedStationId: null,
    selectedArcId: null,
    drawerOpen: false,
    activeTab: 'reports',
    selectedFormatReportId: null,
    shutterOverride: 'AUTO',
    absentById: { ...liveAbsentSnapshot },
    absentCycleIndex: 0,
    pins: initialPins,
    formatOverrides: loadJsonStorage(formatStorageKey, {}),
    triageByPinId: {},
    approvalByPinId: {},
    clearanceReceipt: opts.embedded ? null : loadJsonStorage(CLEARANCE_STORAGE_KEY, null),
  };

  const getCurrentRoleFillGuide = () => getRoleFillRequirements(state.activeFillRole);

  function isArcActiveNow(arc) {
    if (!arc) return false;
    if (state.viewMode === 'LIVE') {
      const liveArcs = Array.isArray(effectiveLivePulse?.activeArcIds)
        ? effectiveLivePulse.activeArcIds
        : [];
      return liveArcs.includes(arc.id);
    }
    return (arc.activePhases || []).includes(state.currentPhaseId);
  }

  for (const pin of state.pins) {
    if (pin.cpoTriage && typeof pin.cpoTriage === 'object') {
      state.triageByPinId[pin.id] = pin.cpoTriage;
    }
    state.approvalByPinId[pin.id] = pin.clearanceStatus !== 'HELD';
  }

  if (opts.embedded) {
    const approvedPins = state.pins.filter((p) => p.clearanceStatus === 'APPROVED_GO_AHEAD');
    if (approvedPins.length > 0) {
      state.clearanceReceipt = {
        approvedAt: approvedPins[0].clearedAt || approvedPins[0].createdAt || new Date().toISOString(),
        phaseId: state.currentPhaseId,
        totalPins: state.pins.length,
        includedIds: approvedPins.map((p) => p.id),
      };
    }
  }

  const dom = {
    appShell: shellRoot,
    canvas: q('#webgl-canvas') || q('.webgl-canvas'),
    labelsLayer: q('#station-labels-layer'),
    webglErrorBanner: q('#webgl-error-banner'),
    webglErrorMessage: q('#webgl-error-message'),
    topbarMeta: q('#topbar-live-meta'),
    btnPlayPause: q('#btn-play-pause'),
    playPauseIcon: q('#play-pause-icon'),
    playPauseLabel: q('#play-pause-label'),
    speedButtons: qa('.speed-btn'),
    presetButtons: qa('.preset-btn'),
    btnShuttersMode: q('#btn-shutters-mode'),
    btnToggleAbsent: q('#btn-toggle-absent'),
    absentStatusPill: q('#absent-status-pill'),
    btnThemeToggle: q('#btn-theme-toggle'),
    themeToggleLabel: q('#theme-toggle-label'),
    btnLabelsMode: q('#btn-labels-mode'),
    btnHudCompress: q('#btn-hud-compress'),
    selectDemoRole: q('#select-demo-role'),
    btnModeLive: q('#btn-mode-live'),
    btnModeDemo: q('#btn-mode-demo'),
    btnCpoModal: q('#btn-cpo-modal'),
    cpoModalBtnLabel: q('#cpo-modal-btn-label'),
    cpoQueueCount: q('#cpo-queue-count'),
    drawer: q('#inspector-drawer'),
    drawerStationPill: q('#drawer-station-pill'),
    drawerTitle: q('#drawer-title'),
    drawerSubtitle: q('#drawer-subtitle'),
    btnCloseDrawer: q('#btn-close-drawer'),
    drawerTabsHost: q('#drawer-tabs') || q('.drawer-tabs'),
    drawerBody: q('#drawer-body'),
    phasePillsRow: q('#phase-pills-row'),
    scrubber: q('#timeline-scrubber'),
    btnLiveNow: q('#btn-live-now'),
    livePulseStrip: q('#live-pulse-strip'),
    roleFillStrip: q('#role-fill-strip'),
    scrubberReadout: q('#scrubber-time-readout'),
    phaseSummaryTitle: q('#phase-summary-title'),
    phaseSummaryText: q('#phase-summary-text'),
    cpoModalBackdrop: q('#cpo-modal-backdrop'),
    cpoModalEyebrow: q('#cpo-modal-eyebrow') || q('.modal-eyebrow'),
    cpoModalTitle: q('#cpo-modal-title'),
    cpoModalActions: q('#cpo-modal-actions') || q('.modal-actions'),
    btnCloseModal: q('#btn-close-modal'),
    btnRunTriage: q('#btn-run-triage'),
    btnApproveBuild: q('#btn-approve-build'),
    btnExportJson: q('#btn-export-json'),
    btnResetPins: q('#btn-reset-pins'),
    cpoSummaryStrip: q('#cpo-summary-strip'),
    cpoClearanceBanner: q('#cpo-clearance-banner'),
    cpoQueueList: q('#cpo-queue-list'),
    personTooltip: q('#person-tooltip'),
    toastRegion: q('#toast-region'),
  };

  function getVisibleQueuePins() {
    if (canTriageCpo) return state.pins;
    const myUserId = opts.user?.user_id ? String(opts.user.user_id) : '';
    const myRole = String(opts.viewRole || '').trim();
    return state.pins.filter((p) => {
      if (myUserId && p.submittedByUserId) {
        return String(p.submittedByUserId) === myUserId;
      }
      if (myRole && p.submittedByRole) {
        return String(p.submittedByRole) === myRole;
      }
      return false;
    });
  }

  function showToast(message) {
    if (!dom.toastRegion) return;
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = message;
    dom.toastRegion.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 3000);
  }

  function getViewportSize() {
    if (opts.embedded && dom.appShell) {
      const w = dom.appShell.clientWidth || container.clientWidth || window.innerWidth;
      const h = dom.appShell.clientHeight || container.clientHeight || 600;
      return { width: Math.max(320, w), height: Math.max(320, h) };
    }
    return { width: window.innerWidth, height: window.innerHeight };
  }

  // -------------------------------------------------------------------------
  // Format Override Helpers
  // -------------------------------------------------------------------------

  function getWorkingFormat(report) {
    if (!report || !report.format) return null;
    const override = state.formatOverrides[report.id];
    if (override) {
      return override;
    }
    return structuredCloneCompat(report.format);
  }

  function saveWorkingFormat(reportId, formatObj) {
    state.formatOverrides[reportId] = formatObj;
    saveJsonStorage(formatStorageKey, state.formatOverrides);
  }

  function computeFormatDiff(reportId) {
    const baseline = BASELINE_FORMATS.get(reportId);
    const current = state.formatOverrides[reportId];
    if (!baseline || !current) return { modified: [], added: [] };

    const baseFieldMap = new Map();
    for (const sec of baseline.sections || []) {
      for (const field of sec.fields || []) {
        baseFieldMap.set(field.key, field);
      }
    }

    const modified = [];
    const added = [];

    for (const sec of current.sections || []) {
      for (const field of sec.fields || []) {
        const orig = baseFieldMap.get(field.key);
        if (!orig) {
          added.push({ section: sec.heading, field });
        } else if (
          orig.label !== field.label ||
          orig.sample !== field.sample ||
          Boolean(orig.required) !== Boolean(field.required)
        ) {
          modified.push({ section: sec.heading, from: orig, to: field });
        }
      }
    }

    return { modified, added };
  }

  // -------------------------------------------------------------------------
  // Three.js Scene Context
  // -------------------------------------------------------------------------

  const threeCtx = {
    initialized: false,
    disposed: false,
    renderer: null,
    scene: null,
    camera: null,
    controls: null,
    hemiLight: null,
    sunLight: null,
    fillLight: null,
    islandMat: null,
    apronMat: null,
    gridHelper: null,
    stationGroups: new Map(),
    stationAnchors: new Map(),
    stationRoofStrips: new Map(),
    windowMaterials: [],
    interactiveMeshes: [],
    personMeshes: [],
    shutterRigs: [],
    spotlightRigs: new Map(),
    personRigs: [],
    userFillBeacon: null,
    userFillDiamond: null,
    arcObjects: [],
    fleetVehicles: [],
    fleetCurve: null,
    cpoPrismGroup: null,
    pinBeaconGroup: null,
    pinBeaconMeshes: [],
    stationBadgeNodes: new Map(),
    raycaster: new THREE.Raycaster(),
    pointerNdc: new THREE.Vector2(),
    pointerDownPos: { x: 0, y: 0 },
    hoveredTarget: null,
    cameraLerp: {
      active: false,
      targetPos: new THREE.Vector3(),
      targetLookAt: new THREE.Vector3(),
    },
    rafId: 0,
    lastTimestamp: 0,
    elapsedAnim: 0,
    resizeObserver: null,
  };

  function showWebglError(error) {
    const msg =
      error && error.message
        ? `WebGL initialization failed (${error.message}). The 2D operational drawer and queue remain available.`
        : 'WebGL initialization failed in this browser.';
    if (dom.webglErrorMessage) dom.webglErrorMessage.textContent = msg;
    if (dom.webglErrorBanner) dom.webglErrorBanner.classList.remove('hidden');
  }

  function makeCanvasTexture(drawFn, width = 512, height = 256) {
    const cvs = document.createElement('canvas');
    cvs.width = width;
    cvs.height = height;
    const ctx = cvs.getContext('2d');
    drawFn(ctx, width, height);
    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function tagInteractive(root, meta) {
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.userData = { ...obj.userData, ...meta };
        obj.castShadow = obj.userData.noShadow ? false : true;
        obj.receiveShadow = true;
        threeCtx.interactiveMeshes.push(obj);
      }
    });
  }

  function buildCampusGround(scene) {
    const islandGroup = new THREE.Group();

    const lowerPlinthGeo = new THREE.CylinderGeometry(17.6, 18.6, 1.1, 8);
    const lowerPlinthMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.85,
      metalness: 0.08,
    });
    const lowerPlinth = new THREE.Mesh(lowerPlinthGeo, lowerPlinthMat);
    lowerPlinth.position.y = -0.78;
    lowerPlinth.receiveShadow = true;
    islandGroup.add(lowerPlinth);

    const topDeckGeo = new THREE.BoxGeometry(27.5, 0.42, 21.5);
    threeCtx.islandMat = new THREE.MeshStandardMaterial({
      color: 0xe6e2d8,
      roughness: 0.9,
      metalness: 0.03,
    });
    const topDeck = new THREE.Mesh(topDeckGeo, threeCtx.islandMat);
    topDeck.position.y = -0.21;
    topDeck.receiveShadow = true;
    islandGroup.add(topDeck);

    threeCtx.apronMat = new THREE.MeshStandardMaterial({
      color: 0xd5d0c4,
      roughness: 0.88,
      metalness: 0.04,
    });
    const apron = new THREE.Mesh(new THREE.BoxGeometry(24.5, 0.05, 18.5), threeCtx.apronMat);
    apron.position.y = 0.01;
    apron.receiveShadow = true;
    islandGroup.add(apron);

    const grid = new THREE.GridHelper(26, 26, 0x94a3b8, 0xcbd5e1);
    grid.position.y = 0.045;
    grid.material.transparent = true;
    grid.material.opacity = 0.28;
    threeCtx.gridHelper = grid;
    islandGroup.add(grid);

    const padDefs = [
      { x: -9.6, z: 5.5, color: 0x0e4749, label: 'WEST DELIVERY PAD' },
      { x: 9.4, z: 5.5, color: 0xd9531e, label: 'EAST DELIVERY PAD' },
    ];
    for (const pad of padDefs) {
      const padMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
      const padMesh = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.07, 3.2), padMat);
      padMesh.position.set(pad.x, 0.04, pad.z);
      padMesh.receiveShadow = true;
      islandGroup.add(padMesh);

      const borderMat = new THREE.MeshStandardMaterial({
        color: pad.color,
        emissive: pad.color,
        emissiveIntensity: 0.22,
        roughness: 0.5,
      });
      const borderStrip = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.08, 0.14), borderMat);
      borderStrip.position.set(pad.x, 0.045, pad.z - 1.55);
      islandGroup.add(borderStrip);

      const padTex = makeCanvasTexture((ctx, w, h) => {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 8;
        ctx.strokeRect(12, 12, w - 24, h - 24);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 34px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pad.label, w / 2, h / 2);
      }, 512, 128);
      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 0.95),
        new THREE.MeshBasicMaterial({ map: padTex })
      );
      decal.rotation.x = -Math.PI / 2;
      decal.position.set(pad.x, 0.085, pad.z);
      islandGroup.add(decal);
    }

    const fleetAnchor = STATION_MAP.fleet_east_west?.pos || [0, 0, 5.8];
    const godownAnchor = STATION_MAP.godown_bay?.pos || [6.2, 0, -1.5];
    const roadPoints = [
      new THREE.Vector3(-9.6, 0.055, 5.5),
      new THREE.Vector3(fleetAnchor[0] - 2.4, 0.055, Math.max(4.8, fleetAnchor[2])),
      new THREE.Vector3(fleetAnchor[0] + 2.6, 0.055, Math.max(4.8, fleetAnchor[2])),
      new THREE.Vector3(9.4, 0.055, 5.5),
      new THREE.Vector3(godownAnchor[0] + 3.2, 0.055, 1.6),
      new THREE.Vector3(godownAnchor[0] - 2.8, 0.055, 1.8),
      new THREE.Vector3(-1.5, 0.055, 2.5),
      new THREE.Vector3(-9.2, 0.055, 2.2),
    ];
    const fleetCurve = new THREE.CatmullRomCurve3(roadPoints, true, 'catmullrom', 0.38);
    threeCtx.fleetCurve = fleetCurve;

    const roadGeo = new THREE.TubeGeometry(fleetCurve, 120, 0.72, 8, true);
    roadGeo.scale(1, 0.08, 1);
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x26303d, roughness: 0.9, metalness: 0.05 });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.position.y = 0.03;
    roadMesh.receiveShadow = true;
    islandGroup.add(roadMesh);

    const dashCount = 46;
    const dashGeo = new THREE.BoxGeometry(0.45, 0.02, 0.08);
    const dashMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xfacc15,
      emissiveIntensity: 0.15,
      roughness: 0.5,
    });
    for (let i = 0; i < dashCount; i++) {
      const t = i / dashCount;
      const pt = fleetCurve.getPointAt(t);
      const tangent = fleetCurve.getTangentAt(t);
      const dash = new THREE.Mesh(dashGeo, dashMat);
      dash.position.set(pt.x, 0.095, pt.z);
      dash.rotation.y = Math.atan2(tangent.x, tangent.z) + Math.PI / 2;
      islandGroup.add(dash);
    }

    scene.add(islandGroup);
  }

  function applyShutterRigTransform(rig, forceBadge = false) {
    const effectiveScale = 0.05 + 0.95 * rig.progress;
    rig.curtainMesh.scale.y = effectiveScale;
    rig.curtainMesh.position.y = rig.topY - (rig.fullHeight * effectiveScale) / 2;
    rig.curtainTex.repeat.set(1, effectiveScale);
    rig.curtainTex.offset.set(0, 1 - effectiveScale);
    rig.bottomBar.position.y = rig.topY - rig.fullHeight * effectiveScale;

    const shouldShowClosed = rig.progress >= 0.45;
    if (forceBadge || shouldShowClosed !== rig.isClosedShown) {
      rig.isClosedShown = shouldShowClosed;
      const ledHex = shouldShowClosed ? 0xef4444 : 0x22c55e;
      rig.ledBarMat.color.setHex(ledHex);
      rig.ledBarMat.emissive.setHex(ledHex);
      const tex = shouldShowClosed ? rig.closedTex : rig.openTex;
      rig.statusBadgeMat.map = tex;
      rig.statusBadgeMat.emissiveMap = tex;
      rig.statusBadgeMat.needsUpdate = true;
    }
  }

  function createRollingShutterRig({
    buildingKey,
    stationId,
    parentGroup,
    width,
    fullHeight,
    topY,
    zPos,
  }) {
    const shutterGroup = new THREE.Group();
    shutterGroup.position.set(0, 0, zPos);

    const curtainTex = makeCanvasTexture((ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#64748b');
      grad.addColorStop(0.5, '#94a3b8');
      grad.addColorStop(1, '#64748b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const slats = 18;
      const slatH = h / slats;
      for (let i = 0; i < slats; i++) {
        const y = i * slatH;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(0, y + 1, w, slatH * 0.32);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
        ctx.fillRect(0, y + slatH - 3, w, 3);
      }

      ctx.fillStyle = '#eab308';
      ctx.fillRect(0, h - 18, w, 18);
      ctx.fillStyle = '#0f172a';
      for (let x = -20; x < w + 20; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + 14, h);
        ctx.lineTo(x + 24, h - 18);
        ctx.lineTo(x + 10, h - 18);
        ctx.closePath();
        ctx.fill();
      }
    }, 256, 256);
    curtainTex.wrapS = THREE.ClampToEdgeWrapping;
    curtainTex.wrapT = THREE.RepeatWrapping;

    const openTex = makeCanvasTexture((ctx, w, h) => {
      ctx.fillStyle = '#052e16';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('OPEN', w / 2, h / 2);
    }, 256, 56);

    const closedTex = makeCanvasTexture((ctx, w, h) => {
      ctx.fillStyle = '#450a0a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CLOSED / SEALED', w / 2, h / 2);
    }, 256, 56);

    const headerBox = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.22, 0.24, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.45 })
    );
    headerBox.position.set(0, topY + 0.12, 0.02);
    shutterGroup.add(headerBox);

    const railMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, fullHeight, 0.11), railMat);
      rail.position.set(side * (width / 2 + 0.03), topY - fullHeight / 2, 0);
      shutterGroup.add(rail);
    }

    const ledBarMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 1.0,
      roughness: 0.2,
    });
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(Math.min(width * 0.62, 1.35), 0.09, 0.09), ledBarMat);
    ledBar.position.set(-0.36, topY + 0.28, 0.09);
    shutterGroup.add(ledBar);

    const statusBadgeMat = new THREE.MeshStandardMaterial({
      map: openTex,
      emissive: 0xffffff,
      emissiveMap: openTex,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const statusBadge = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.22, 0.06), statusBadgeMat);
    statusBadge.position.set(0.45, topY + 0.28, 0.10);
    shutterGroup.add(statusBadge);

    const curtainMat = new THREE.MeshStandardMaterial({
      map: curtainTex,
      roughness: 0.38,
      metalness: 0.58,
    });
    const curtainMesh = new THREE.Mesh(new THREE.BoxGeometry(width, fullHeight, 0.055), curtainMat);
    shutterGroup.add(curtainMesh);

    const bottomBar = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, 0.065, 0.09),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 })
    );
    shutterGroup.add(bottomBar);

    parentGroup.add(shutterGroup);

    const liveSealedNow =
      Boolean(opts.livePulse?.shuttersClosedLive) &&
      typeof opts.livePulse?.currentMinuteIst === 'number' &&
      Math.abs(state.minuteOfDay - opts.livePulse.currentMinuteIst) <= 45;
    const initialClosed =
      state.shutterOverride === 'CLOSED' ||
      liveSealedNow ||
      PHASE_SCENE_STATE[state.currentPhaseId]?.shutters?.[buildingKey] === 'CLOSED';
    const initialProgress = initialClosed ? 1 : 0;

    const rig = {
      buildingKey,
      stationId,
      curtainMesh,
      curtainTex,
      bottomBar,
      ledBarMat,
      statusBadgeMat,
      openTex,
      closedTex,
      topY,
      fullHeight,
      progress: initialProgress,
      isClosedShown: initialClosed,
    };
    applyShutterRigTransform(rig, true);
    threeCtx.shutterRigs.push(rig);
  }

  function buildOfficeComplex(scene) {
    const officeIds = ['head_command', 'manager_supervisor', 'billing_accounts'];
    const officePositions = officeIds
      .map((id) => STATION_MAP[id])
      .filter(Boolean)
      .map((s) => s.pos);

    if (officePositions.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const pos of officePositions) {
        minX = Math.min(minX, pos[0]);
        maxX = Math.max(maxX, pos[0]);
        minZ = Math.min(minZ, pos[2]);
        maxZ = Math.max(maxZ, pos[2]);
      }
      const padX = Math.max(4.8, maxX - minX + 3.4);
      const padZ = Math.max(4.0, maxZ - minZ + 3.2);
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      const basePlinth = new THREE.Mesh(
        new THREE.BoxGeometry(padX, 0.22, padZ),
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 })
      );
      basePlinth.position.set(cx, 0.11, cz);
      basePlinth.receiveShadow = true;
      scene.add(basePlinth);
    }

    const wingConfigs = {
      head_command: {
        w: 2.8,
        h: 3.4,
        d: 2.6,
        bodyColor: 0xf1f5f9,
        accentHex: '#BE123C',
        hasMast: true,
        hasCanopy: false,
      },
      manager_supervisor: {
        w: 2.8,
        h: 2.5,
        d: 2.5,
        bodyColor: 0xf8fafc,
        accentHex: '#15803D',
        hasMast: false,
        hasCanopy: false,
      },
      billing_accounts: {
        w: 3.1,
        h: 1.9,
        d: 2.3,
        bodyColor: 0xffffff,
        accentHex: '#0B57D0',
        hasMast: false,
        hasCanopy: true,
      },
    };

    for (const id of officeIds) {
      const station = STATION_MAP[id];
      if (!station) continue;
      const cfg = wingConfigs[id];
      const accentColor = new THREE.Color(station.color || cfg.accentHex);

      const group = new THREE.Group();
      const [sx, sy, sz] = station.pos;
      const wingHeight = Math.max(cfg.h, sy + 2.0);
      group.position.set(sx, 0.2, sz);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.w, wingHeight, cfg.d),
        new THREE.MeshStandardMaterial({ color: cfg.bodyColor, roughness: 0.55, metalness: 0.08 })
      );
      body.position.y = wingHeight / 2;
      group.add(body);

      const windowMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.32,
        roughness: 0.2,
        metalness: 0.4,
      });
      threeCtx.windowMaterials.push(windowMat);

      const floors = id === 'head_command' ? 3 : id === 'manager_supervisor' ? 2 : 1;
      for (let f = 0; f < floors; f++) {
        const wy = 0.72 + f * 0.85;
        const stripFront = new THREE.Mesh(new THREE.BoxGeometry(cfg.w * 0.84, 0.34, cfg.d + 0.06), windowMat);
        stripFront.position.y = wy;
        group.add(stripFront);

        const stripSide = new THREE.Mesh(new THREE.BoxGeometry(cfg.w + 0.06, 0.34, cfg.d * 0.78), windowMat);
        stripSide.position.y = wy;
        group.add(stripSide);
      }

      // Role-colored roof status strip
      const roofStripMat = new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.48,
        roughness: 0.35,
      });
      const roofStrip = new THREE.Mesh(new THREE.BoxGeometry(cfg.w + 0.16, 0.26, cfg.d + 0.16), roofStripMat);
      roofStrip.position.y = wingHeight + 0.13;
      group.add(roofStrip);
      threeCtx.stationRoofStrips.set(id, roofStripMat);

      const roofCap = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.w * 0.76, 0.16, cfg.d * 0.76),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 })
      );
      roofCap.position.y = wingHeight + 0.32;
      group.add(roofCap);

      if (cfg.hasMast) {
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.07, 1.1, 8),
          new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.3 })
        );
        mast.position.set(0.6, wingHeight + 0.85, -0.4);
        group.add(mast);

        const beaconOrb = new THREE.Mesh(
          new THREE.SphereGeometry(0.12, 12, 12),
          new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.9 })
        );
        beaconOrb.position.set(0.6, wingHeight + 1.42, -0.4);
        group.add(beaconOrb);
      }

      if (cfg.hasCanopy) {
        const canopy = new THREE.Mesh(
          new THREE.BoxGeometry(cfg.w * 0.74, 0.12, 1.1),
          new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.4, metalness: 0.2 })
        );
        canopy.position.set(0, 1.18, cfg.d / 2 + 0.52);
        group.add(canopy);

        for (const px of [-cfg.w * 0.3, cfg.w * 0.3]) {
          const pillar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.06, 0.06, 1.15, 8),
            new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.4 })
          );
          pillar.position.set(px, 0.58, cfg.d / 2 + 0.95);
          group.add(pillar);
        }
      }

      createRollingShutterRig({
        buildingKey: 'office',
        stationId: id,
        parentGroup: group,
        width: id === 'billing_accounts' ? cfg.w * 0.56 : cfg.w * 0.76,
        fullHeight: id === 'billing_accounts' ? 1.06 : 1.46,
        topY: id === 'billing_accounts' ? 1.10 : 1.50,
        zPos: cfg.d / 2 + 0.05,
      });

      tagInteractive(group, { stationId: id });
      scene.add(group);
      threeCtx.stationGroups.set(id, group);
      threeCtx.stationAnchors.set(id, new THREE.Vector3(sx, wingHeight + 1.2, sz));
    }
  }

  function createLpgCylinderMesh(colorHex, scaleY = 1, radius = 0.16) {
    const cylGroup = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.38,
      metalness: 0.28,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.48 * scaleY, 12), bodyMat);
    body.position.y = 0.24 * scaleY;
    cylGroup.add(body);

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.55, 0.025, 6, 12),
      bodyMat
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.52 * scaleY;
    cylGroup.add(collar);

    return cylGroup;
  }

  function buildGodownAndTruck(scene) {
    const station = STATION_MAP.godown_bay;
    const pos = station?.pos || [6.2, 0, -1.5];
    const accentColor = new THREE.Color(station?.color || '#6D28D9');

    const group = new THREE.Group();
    group.position.set(pos[0], 0.04, pos[2]);

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.22, 4.4),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 })
    );
    floor.position.y = 0.11;
    group.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(5.1, 2.7, 0.2), wallMat);
    backWall.position.set(0, 1.55, -2.05);
    group.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.7, 4.3), wallMat);
    leftWall.position.set(-2.45, 1.55, 0);
    group.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.7, 4.3), wallMat);
    rightWall.position.set(2.45, 1.55, 0);
    group.add(rightWall);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 0.24, 4.7),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.25 })
    );
    roof.position.y = 3.02;
    group.add(roof);

    const roofStripMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 0.5,
      roughness: 0.35,
    });
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(5.58, 0.24, 0.2), roofStripMat);
    fascia.position.set(0, 2.95, 2.34);
    group.add(fascia);
    threeCtx.stationRoofStrips.set('godown_bay', roofStripMat);

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        for (let stack = 0; stack < 2; stack++) {
          const cyl = createLpgCylinderMesh(0xdc2626, 1.0, 0.15);
          cyl.position.set(-1.75 + col * 0.42, 0.22 + stack * 0.56, -0.95 + row * 0.55);
          group.add(cyl);
        }
      }
    }

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const isMini = row === 1;
        const cyl = createLpgCylinderMesh(0x2563eb, isMini ? 0.72 : 1.18, isMini ? 0.13 : 0.17);
        cyl.position.set(0.35 + col * 0.44, 0.22, -0.95 + row * 0.62);
        group.add(cyl);
      }
    }

    const boardTex = makeCanvasTexture((ctx, w, h) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, 0, w, 46);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText('GODOWN SAFETY & STOCK', 18, 32);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '20px monospace';
      ctx.fillText('14.2 KG DOM : ACTIVE BAY', 18, 92);
      ctx.fillText('19.0 KG COM : VERIFIED', 18, 128);
      ctx.fillStyle = '#4ade80';
      ctx.fillText('NO SMOKING • PESO COMPLIANT', 18, 174);
    }, 420, 210);
    const safetyBoard = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.7, 0.08),
      new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.5 })
    );
    safetyBoard.position.set(-1.55, 1.95, 2.15);
    group.add(safetyBoard);

    const truck = new THREE.Group();
    truck.position.set(4.15, 0.04, 0.25);

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.28, 4.1),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
    );
    chassis.position.y = 0.42;
    truck.add(chassis);

    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 1.28, 1.18),
      new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.4, metalness: 0.2 })
    );
    cab.position.set(0, 1.14, 1.42);
    truck.add(cab);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 0.52, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.25 })
    );
    windshield.position.set(0, 1.32, 2.02);
    truck.add(windshield);

    const cargoBed = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 1.4, 2.75),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 })
    );
    cargoBed.position.set(0, 1.26, -0.62);
    truck.add(cargoBed);

    const ioclStripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.28, 2.77),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.22 })
    );
    ioclStripe.position.set(0, 1.15, -0.62);
    truck.add(ioclStripe);

    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    for (const wz of [-1.45, -0.45, 1.4]) {
      for (const wx of [-0.76, 0.76]) {
        const wheel = new THREE.Mesh(wheelGeo, wheelMat);
        wheel.position.set(wx, 0.32, wz);
        truck.add(wheel);
      }
    }
    group.add(truck);

    createRollingShutterRig({
      buildingKey: 'godown',
      stationId: 'godown_bay',
      parentGroup: group,
      width: 4.7,
      fullHeight: 2.52,
      topY: 2.74,
      zPos: 2.18,
    });

    tagInteractive(group, { stationId: 'godown_bay' });
    scene.add(group);
    threeCtx.stationGroups.set('godown_bay', group);
    threeCtx.stationAnchors.set('godown_bay', new THREE.Vector3(pos[0], 4.0, pos[2]));
  }

  function buildCpoHub(scene) {
    const station = STATION_MAP.cpo_hub;
    const pos = station?.pos || [0.2, 0, -6.5];
    const color = new THREE.Color(station?.color || '#0F172A');

    const group = new THREE.Group();
    group.position.set(pos[0], 0.04, pos[2]);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.65, 0.45, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.3 })
    );
    pedestal.position.y = 0.22;
    group.add(pedestal);

    const glowRingMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    });
    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.07, 10, 32), glowRingMat);
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = 0.48;
    group.add(glowRing);
    threeCtx.stationRoofStrips.set('cpo_hub', glowRingMat);

    const prismGroup = new THREE.Group();
    prismGroup.position.y = 2.05;

    const corePrism = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshStandardMaterial({
        color: 0x2dd4bf,
        emissive: color,
        emissiveIntensity: 0.65,
        transparent: true,
        opacity: 0.85,
        roughness: 0.15,
        metalness: 0.3,
      })
    );
    prismGroup.add(corePrism);

    const wirePrism = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.06, 0),
      new THREE.MeshBasicMaterial({ color: 0x5eead4, wireframe: true })
    );
    prismGroup.add(wirePrism);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.035, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0x99f6e4 })
    );
    halo.rotation.x = Math.PI / 2.6;
    prismGroup.add(halo);

    group.add(prismGroup);
    threeCtx.cpoPrismGroup = prismGroup;

    tagInteractive(group, { stationId: 'cpo_hub' });
    scene.add(group);
    threeCtx.stationGroups.set('cpo_hub', group);
    threeCtx.stationAnchors.set('cpo_hub', new THREE.Vector3(pos[0], 3.7, pos[2]));
  }

  function createDeliveryThreeWheeler(bodyColorHex) {
    const vehicle = new THREE.Group();

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.16, 1.38),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
    );
    chassis.position.y = 0.24;
    vehicle.add(chassis);

    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.62, 0.56),
      new THREE.MeshStandardMaterial({ color: bodyColorHex, roughness: 0.4, metalness: 0.18 })
    );
    cab.position.set(0, 0.6, 0.38);
    vehicle.add(cab);

    const headlight = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.9 })
    );
    headlight.position.set(0, 0.44, 0.69);
    vehicle.add(headlight);

    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.22, 0.72),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 })
    );
    tray.position.set(0, 0.42, -0.28);
    vehicle.add(tray);

    for (const cx of [-0.16, 0.16]) {
      for (const cz of [-0.42, -0.14]) {
        const miniCyl = createLpgCylinderMesh(cx < 0 ? 0xdc2626 : 0x2563eb, 0.75, 0.1);
        miniCyl.position.set(cx, 0.52, cz);
        vehicle.add(miniCyl);
      }
    }

    const wheelGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.1, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    const wheelPositions = [
      [0, 0.15, 0.52],
      [-0.34, 0.15, -0.4],
      [0.34, 0.15, -0.4],
    ];
    for (const [wx, wy, wz] of wheelPositions) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, wy, wz);
      vehicle.add(w);
    }

    return vehicle;
  }

  function buildDeliveryFleet(scene) {
    const fleetStation = STATION_MAP.fleet_east_west;
    const fPos = fleetStation?.pos || [0, 0, 5.8];
    const fleetColor = new THREE.Color(fleetStation?.color || '#D97706');

    const kioskGroup = new THREE.Group();
    kioskGroup.position.set(fPos[0], 0.06, fPos[2]);

    const kioskPad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.25, 0.14, 16),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })
    );
    kioskPad.position.y = 0.07;
    kioskGroup.add(kioskPad);

    const roofStripMat = new THREE.MeshStandardMaterial({
      color: fleetColor,
      emissive: fleetColor,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.5, 0.55), roofStripMat);
    pylon.position.y = 0.85;
    kioskGroup.add(pylon);
    threeCtx.stationRoofStrips.set('fleet_east_west', roofStripMat);

    tagInteractive(kioskGroup, { stationId: 'fleet_east_west' });
    scene.add(kioskGroup);
    threeCtx.stationGroups.set('fleet_east_west', kioskGroup);
    threeCtx.stationAnchors.set('fleet_east_west', new THREE.Vector3(fPos[0], 2.5, fPos[2]));

    const vehicleColors = [0xd97706, 0x0e7490, 0xea580c, 0x15803d];
    for (let i = 0; i < vehicleColors.length; i++) {
      const mesh = createDeliveryThreeWheeler(vehicleColors[i]);
      tagInteractive(mesh, { stationId: 'fleet_east_west' });
      scene.add(mesh);
      threeCtx.fleetVehicles.push({
        mesh,
        offset: i / vehicleColors.length,
      });
    }
  }

  function buildFlowArcs(scene) {
    const pairSeenCount = new Map();

    for (const arc of FLOW_ARCS) {
      const fromStation = STATION_MAP[arc.from];
      const toStation = STATION_MAP[arc.to];
      if (!fromStation || !toStation) continue;

      const start = (threeCtx.stationAnchors.get(arc.from) || new THREE.Vector3(...fromStation.pos)).clone();
      const end = (threeCtx.stationAnchors.get(arc.to) || new THREE.Vector3(...toStation.pos)).clone();
      start.y = Math.max(1.8, start.y - 0.3);
      end.y = Math.max(1.8, end.y - 0.3);

      const pairKey = [arc.from, arc.to].sort().join('::');
      const seen = pairSeenCount.get(pairKey) || 0;
      pairSeenCount.set(pairKey, seen + 1);

      const dir = new THREE.Vector3().subVectors(end, start);
      const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      const lateralSign = seen % 2 === 0 ? 1 : -1;
      const lateralOffset = seen === 0 ? 0.35 : Math.ceil(seen / 2) * 0.9 * lateralSign;

      const mid = new THREE.Vector3()
        .addVectors(start, end)
        .multiplyScalar(0.5)
        .addScaledVector(perp, lateralOffset);
      mid.y = Math.max(start.y, end.y) + 2.35 + seen * 0.45;

      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const tubeGeo = new THREE.TubeGeometry(curve, 40, 0.068, 8, false);
      const arcColor = new THREE.Color(arc.color || '#38bdf8');
      const tubeMat = new THREE.MeshStandardMaterial({
        color: arcColor,
        emissive: arcColor,
        emissiveIntensity: 0.65,
        transparent: true,
        opacity: 0.85,
        roughness: 0.25,
      });

      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      tubeMesh.userData = { arcId: arc.id, noShadow: true };
      threeCtx.interactiveMeshes.push(tubeMesh);
      scene.add(tubeMesh);

      const packets = [];
      const packetGeo = new THREE.SphereGeometry(0.145, 12, 12);
      const packetMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      for (let p = 0; p < 2; p++) {
        const pkt = new THREE.Mesh(packetGeo, packetMat);
        pkt.visible = false;
        scene.add(pkt);
        packets.push({ mesh: pkt, phaseOffset: p * 0.5 });
      }

      threeCtx.arcObjects.push({
        arc,
        curve,
        tubeMesh,
        tubeMat,
        packets,
      });
    }
  }

  function rebuildPinBeacons() {
    if (!threeCtx.scene) return;
    if (!threeCtx.pinBeaconGroup) {
      threeCtx.pinBeaconGroup = new THREE.Group();
      threeCtx.scene.add(threeCtx.pinBeaconGroup);
    }

    for (const item of threeCtx.pinBeaconMeshes) {
      threeCtx.pinBeaconGroup.remove(item.group);
      item.group.traverse((child) => {
        if (child.isMesh) {
          const idx = threeCtx.interactiveMeshes.indexOf(child);
          if (idx >= 0) threeCtx.interactiveMeshes.splice(idx, 1);
          child.geometry.dispose();
          child.material.dispose();
        }
      });
    }
    threeCtx.pinBeaconMeshes = [];

    const visiblePins = getVisibleQueuePins();
    const counts = new Map();
    for (const pin of visiblePins) {
      counts.set(pin.stationId, (counts.get(pin.stationId) || 0) + 1);
    }

    for (const [stationId, count] of counts.entries()) {
      if (count <= 0) continue;
      const anchor = threeCtx.stationAnchors.get(stationId);
      if (!anchor) continue;

      const beaconGroup = new THREE.Group();
      const baseY = anchor.y + 0.9;
      beaconGroup.position.set(anchor.x, baseY, anchor.z);

      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshStandardMaterial({
          color: 0xf97316,
          emissive: 0xf97316,
          emissiveIntensity: 0.75,
          roughness: 0.2,
        })
      );
      beaconGroup.add(diamond);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.46, 0.035, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xfdba74 })
      );
      ring.rotation.x = Math.PI / 2;
      beaconGroup.add(ring);

      tagInteractive(beaconGroup, { stationId, noShadow: true });
      threeCtx.pinBeaconGroup.add(beaconGroup);
      threeCtx.pinBeaconMeshes.push({ group: beaconGroup, baseY, phase: count });
    }
  }

  /**
   * Part A: Uniform golden-yellow volumetric spotlight cones, high-contrast yellow
   * ground circles with subtle dark charcoal outer border rings, and overhead
   * golden-yellow point illumination across all 6 stations.
   */
  function buildStationSpotlights(scene) {
    const configs = {
      head_command: { radius: 2.15, height: 6.2, ringY: 0.27 },
      manager_supervisor: { radius: 2.15, height: 5.3, ringY: 0.27 },
      billing_accounts: { radius: 2.25, height: 4.8, ringY: 0.27 },
      godown_bay: { radius: 3.35, height: 5.7, ringY: 0.29 },
      fleet_east_west: { radius: 2.5, height: 4.8, ringY: 0.27 },
      cpo_hub: { radius: 2.1, height: 5.4, ringY: 0.27 },
    };

    let idx = 0;
    for (const station of STATION_LIST) {
      const cfg = configs[station.id] || { radius: 2.2, height: 5.2, ringY: 0.27 };
      const [sx, , sz] = station.pos || [0, 0, 0];

      const group = new THREE.Group();
      group.position.set(sx, 0, sz);

      // Volumetric golden-yellow spotlight cone beam (0xfacc15)
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.2,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const coneMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(cfg.radius * 0.34, cfg.radius * 0.96, cfg.height, 32, 1, true),
        coneMat
      );
      coneMesh.position.y = cfg.ringY + cfg.height / 2;
      coneMesh.userData = { stationId: station.id, isSpotlight: true, noShadow: true };
      threeCtx.interactiveMeshes.push(coneMesh);
      group.add(coneMesh);

      // High-contrast golden-yellow ground circle (0xfacc15 / 0xeab308)
      const poolMat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.3,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const poolMesh = new THREE.Mesh(new THREE.CircleGeometry(cfg.radius * 0.96, 40), poolMat);
      poolMesh.rotation.x = -Math.PI / 2;
      poolMesh.position.y = cfg.ringY;
      poolMesh.userData = { stationId: station.id, isSpotlight: true, noShadow: true };
      threeCtx.interactiveMeshes.push(poolMesh);
      group.add(poolMesh);

      // Pulsing golden-yellow ground halo ring (0xeab308)
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xeab308,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(cfg.radius * 0.86, cfg.radius * 1.07, 48),
        ringMat
      );
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = cfg.ringY + 0.015;
      ringMesh.userData = { stationId: station.id, isSpotlight: true, noShadow: true };
      threeCtx.interactiveMeshes.push(ringMesh);
      group.add(ringMesh);

      // Subtle dark charcoal outer border ring so the yellow ground circle stands out in both Light & Dark themes
      const borderRingMat = new THREE.MeshBasicMaterial({
        color: 0x1e293b,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const borderRingMesh = new THREE.Mesh(
        new THREE.RingGeometry(cfg.radius * 1.07, cfg.radius * 1.15, 48),
        borderRingMat
      );
      borderRingMesh.rotation.x = -Math.PI / 2;
      borderRingMesh.position.y = cfg.ringY + 0.012;
      borderRingMesh.userData = { stationId: station.id, isSpotlight: true, noShadow: true };
      group.add(borderRingMesh);

      // Overhead golden-yellow emitter cap
      const emitterCap = new THREE.Mesh(
        new THREE.CylinderGeometry(cfg.radius * 0.32, cfg.radius * 0.38, 0.14, 24),
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.86,
          depthWrite: false,
        })
      );
      emitterCap.position.y = cfg.ringY + cfg.height + 0.04;
      group.add(emitterCap);

      // Overhead golden-yellow spotlight illumination
      const spotPointLight = new THREE.PointLight(0xfacc15, 1.4, cfg.radius * 3.4, 1.5);
      spotPointLight.position.set(0, cfg.ringY + cfg.height * 0.72, 0);
      group.add(spotPointLight);

      scene.add(group);
      threeCtx.spotlightRigs.set(station.id, {
        group,
        coneMesh,
        coneMat,
        poolMesh,
        poolMat,
        ringMesh,
        ringMat,
        borderRingMesh,
        borderRingMat,
        spotPointLight,
        phaseOffset: idx * 0.85,
      });
      idx += 1;
    }
  }

  function createDashedGroundRing(radius, colorHex) {
    const segments = 40;
    const pts = [];
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(theta) * radius, 0.03, Math.sin(theta) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({
      color: colorHex,
      dashSize: 0.13,
      gapSize: 0.08,
      transparent: true,
      opacity: 0.9,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    return line;
  }

  function buildCharacterParts(archetype, baseColorHex) {
    const primaryHex = new THREE.Color(baseColorHex || '#0B57D0').getHex();
    const parts = [];
    const add = (geo, pos, opts = {}) => {
      parts.push({
        geo,
        pos,
        rot: opts.rot || null,
        color: opts.color ?? primaryHex,
        emissive: opts.emissive ?? null,
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        roughness: opts.roughness ?? 0.45,
        metalness: opts.metalness ?? 0.12,
        edgeThreshold: opts.edgeThreshold ?? 24,
      });
    };

    const addPedestal = () => {
      add(new THREE.CylinderGeometry(0.26, 0.29, 0.05, 16), [0, 0.025, 0], {
        color: 0x1e293b,
        roughness: 0.65,
        metalness: 0.15,
      });
    };

    const addBootsAndLegs = (legColor = 0x1e293b, bootColor = 0x0f172a, radius = 0.062) => {
      for (const lx of [-0.085, 0.085]) {
        add(new THREE.BoxGeometry(0.105, 0.075, 0.16), [lx, 0.088, 0.02], {
          color: bootColor,
          roughness: 0.72,
        });
        add(new THREE.CylinderGeometry(radius, radius * 0.92, 0.36, 10), [lx, 0.29, 0], {
          color: legColor,
          roughness: 0.65,
        });
      }
    };

    const addStandardArms = (sleeveColor, handColor = 0xe8b896, spread = 0.21) => {
      add(new THREE.CylinderGeometry(0.044, 0.038, 0.34, 10), [-spread, 0.69, 0.02], {
        rot: [0.15, 0, 0.22],
        color: sleeveColor,
      });
      add(new THREE.SphereGeometry(0.042, 8, 8), [-spread - 0.03, 0.52, 0.06], {
        color: handColor,
        roughness: 0.55,
      });
      add(new THREE.CylinderGeometry(0.044, 0.038, 0.34, 10), [spread, 0.69, 0.04], {
        rot: [-0.4, 0, -0.18],
        color: sleeveColor,
      });
      add(new THREE.SphereGeometry(0.042, 8, 8), [spread + 0.02, 0.56, 0.15], {
        color: handColor,
        roughness: 0.55,
      });
    };

    addPedestal();

    switch (archetype) {
      case 'head_commander': {
        addBootsAndLegs(0x172554, 0x0f172a, 0.065);
        // Slate-navy officer tunic + crimson command sash + collar
        add(new THREE.CylinderGeometry(0.175, 0.155, 0.46, 16), [0, 0.69, 0], {
          color: 0x1e3a5f,
          roughness: 0.4,
          metalness: 0.18,
        });
        add(new THREE.BoxGeometry(0.075, 0.46, 0.03), [0.02, 0.69, 0.155], {
          rot: [0, 0, 0.42],
          color: primaryHex,
          emissive: primaryHex,
          emissiveIntensity: 0.18,
        });
        // White collar + gold medal bar
        add(new THREE.CylinderGeometry(0.11, 0.125, 0.065, 14), [0, 0.93, 0], {
          color: 0xf8fafc,
          roughness: 0.3,
        });
        add(new THREE.BoxGeometry(0.11, 0.04, 0.025), [-0.065, 0.79, 0.172], {
          color: 0xfacc15,
          metalness: 0.55,
          roughness: 0.25,
        });
        // Gold shoulder epaulettes
        for (const ex of [-0.215, 0.215]) {
          add(new THREE.BoxGeometry(0.105, 0.036, 0.095), [ex, 0.895, 0], {
            rot: [0, 0, ex < 0 ? 0.18 : -0.18],
            color: 0xfacc15,
            emissive: 0xeab308,
            emissiveIntensity: 0.25,
            metalness: 0.55,
            roughness: 0.25,
          });
        }
        // Arms holding glowing Command Tablet (left) & Command Baton (right)
        add(new THREE.CylinderGeometry(0.046, 0.04, 0.34, 10), [-0.22, 0.72, 0.07], {
          rot: [-0.55, 0, 0.16],
          color: 0x1e3a5f,
        });
        add(new THREE.CylinderGeometry(0.046, 0.04, 0.34, 10), [0.22, 0.71, 0.06], {
          rot: [-0.42, 0, -0.18],
          color: 0x1e3a5f,
        });
        // Command tablet
        add(new THREE.BoxGeometry(0.22, 0.16, 0.028), [-0.21, 0.73, 0.24], {
          rot: [-0.45, 0.28, 0],
          color: 0x0f172a,
          metalness: 0.35,
        });
        add(new THREE.BoxGeometry(0.18, 0.12, 0.012), [-0.21, 0.738, 0.254], {
          rot: [-0.45, 0.28, 0],
          color: 0x38bdf8,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.75,
        });
        // Command baton
        add(new THREE.CylinderGeometry(0.016, 0.013, 0.36, 8), [0.26, 0.62, 0.17], {
          rot: [0.95, 0, -0.15],
          color: 0x0f172a,
          metalness: 0.4,
        });
        add(new THREE.CylinderGeometry(0.02, 0.02, 0.065, 8), [0.28, 0.71, 0.31], {
          rot: [0.95, 0, -0.15],
          color: 0xfacc15,
          metalness: 0.6,
        });
        // Head + Officer Peak Cap with gold crest
        add(new THREE.SphereGeometry(0.15, 16, 14), [0, 1.07, 0], {
          color: 0xe8b896,
          roughness: 0.55,
        });
        add(new THREE.CylinderGeometry(0.205, 0.155, 0.085, 16), [0, 1.22, -0.01], {
          rot: [-0.08, 0, 0],
          color: 0xf8fafc,
          roughness: 0.3,
        });
        add(new THREE.CylinderGeometry(0.162, 0.162, 0.042, 16), [0, 1.175, 0], {
          color: 0x0f172a,
          roughness: 0.5,
        });
        add(new THREE.BoxGeometry(0.21, 0.022, 0.13), [0, 1.155, 0.155], {
          rot: [0.24, 0, 0],
          color: 0x0f172a,
          roughness: 0.25,
          metalness: 0.25,
        });
        add(new THREE.BoxGeometry(0.06, 0.055, 0.025), [0, 1.21, 0.165], {
          color: 0xfacc15,
          emissive: 0xeab308,
          emissiveIntensity: 0.3,
          metalness: 0.6,
        });
        break;
      }

      case 'office_manager': {
        addBootsAndLegs(0x334155, 0x0f172a, 0.06);
        // Emerald blazer torso + white shirt V + crimson tie
        add(new THREE.CylinderGeometry(0.16, 0.15, 0.44, 16), [0, 0.68, 0], {
          color: primaryHex,
          emissive: primaryHex,
          emissiveIntensity: 0.1,
        });
        add(new THREE.BoxGeometry(0.12, 0.26, 0.03), [0, 0.77, 0.145], {
          color: 0xf8fafc,
          roughness: 0.35,
        });
        add(new THREE.BoxGeometry(0.045, 0.28, 0.022), [0, 0.70, 0.165], {
          color: 0xbe123c,
          roughness: 0.4,
        });
        // Arms holding Report Clipboard
        add(new THREE.CylinderGeometry(0.043, 0.038, 0.32, 10), [-0.20, 0.69, 0.06], {
          rot: [-0.45, 0, 0.2],
          color: primaryHex,
        });
        add(new THREE.CylinderGeometry(0.043, 0.038, 0.32, 10), [0.20, 0.70, 0.09], {
          rot: [-0.65, 0, -0.18],
          color: primaryHex,
        });
        // Clipboard board + clip + crisp white report sheet
        add(new THREE.BoxGeometry(0.22, 0.28, 0.028), [0.14, 0.74, 0.25], {
          rot: [-0.55, -0.18, 0],
          color: 0x92400e,
          roughness: 0.55,
        });
        add(new THREE.BoxGeometry(0.17, 0.22, 0.014), [0.14, 0.73, 0.265], {
          rot: [-0.55, -0.18, 0],
          color: 0xf8fafc,
          roughness: 0.3,
        });
        add(new THREE.BoxGeometry(0.08, 0.035, 0.032), [0.14, 0.85, 0.195], {
          rot: [-0.55, -0.18, 0],
          color: 0xcbd5e1,
          metalness: 0.7,
        });
        // Head + neat combed dark hair
        add(new THREE.SphereGeometry(0.145, 16, 14), [0, 1.04, 0], {
          color: 0xe8b896,
          roughness: 0.55,
        });
        add(new THREE.SphereGeometry(0.152, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), [0, 1.06, -0.015], {
          rot: [-0.22, 0, 0],
          color: 0x1e293b,
          roughness: 0.7,
        });
        break;
      }

      case 'field_supervisor': {
        addBootsAndLegs(0x1f2937, 0x0f172a, 0.062);
        // Emerald shirt + bright High-Vis Yellow Safety Vest + reflective silver stripes
        add(new THREE.CylinderGeometry(0.15, 0.145, 0.44, 16), [0, 0.68, 0], {
          color: primaryHex,
        });
        add(new THREE.CylinderGeometry(0.168, 0.172, 0.36, 16), [0, 0.67, 0], {
          color: 0xeab308,
          emissive: 0xfacc15,
          emissiveIntensity: 0.15,
          roughness: 0.4,
        });
        for (const sy of [0.58, 0.72]) {
          add(new THREE.CylinderGeometry(0.175, 0.175, 0.036, 16), [0, sy, 0], {
            color: 0xf8fafc,
            emissive: 0xe2e8f0,
            emissiveIntensity: 0.25,
            roughness: 0.2,
          });
        }
        // Left arm down, right arm raised holding Walkie-Talkie with tall antenna
        add(new THREE.CylinderGeometry(0.043, 0.038, 0.32, 10), [-0.21, 0.68, 0.02], {
          rot: [0.1, 0, 0.22],
          color: primaryHex,
        });
        add(new THREE.CylinderGeometry(0.043, 0.038, 0.28, 10), [0.22, 0.74, 0.08], {
          rot: [-0.72, 0, -0.2],
          color: primaryHex,
        });
        add(new THREE.BoxGeometry(0.085, 0.16, 0.055), [0.26, 0.85, 0.17], {
          color: 0x0f172a,
          roughness: 0.5,
        });
        add(new THREE.SphereGeometry(0.018, 8, 8), [0.26, 0.90, 0.20], {
          color: 0x22c55e,
          emissive: 0x22c55e,
          emissiveIntensity: 0.95,
        });
        add(new THREE.CylinderGeometry(0.009, 0.012, 0.36, 8), [0.28, 1.10, 0.17], {
          color: 0x0f172a,
        });
        // Head + Field Cap with prominent forward visor
        add(new THREE.SphereGeometry(0.145, 16, 14), [0, 1.04, 0], {
          color: 0xe8b896,
          roughness: 0.55,
        });
        add(new THREE.SphereGeometry(0.155, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), [0, 1.07, -0.01], {
          color: primaryHex,
          roughness: 0.45,
        });
        add(new THREE.CylinderGeometry(0.155, 0.155, 0.025, 14, 1, false, -0.8, 1.6), [0, 1.07, 0.06], {
          rot: [0.18, 0, 0],
          color: 0x064e3b,
        });
        add(new THREE.BoxGeometry(0.18, 0.02, 0.12), [0, 1.08, 0.145], {
          rot: [0.2, 0, 0],
          color: 0x064e3b,
        });
        break;
      }

      case 'accounts_auditor': {
        addBootsAndLegs(0x334155, 0x0f172a, 0.058);
        // White shirt + Teal Waistcoat + Bowtie
        add(new THREE.CylinderGeometry(0.155, 0.148, 0.44, 16), [0, 0.68, 0], {
          color: primaryHex,
          emissive: primaryHex,
          emissiveIntensity: 0.12,
        });
        add(new THREE.CylinderGeometry(0.11, 0.12, 0.055, 14), [0, 0.90, 0], {
          color: 0xf8fafc,
        });
        add(new THREE.BoxGeometry(0.08, 0.036, 0.025), [0, 0.87, 0.145], {
          color: 0x0f172a,
        });
        // White shirt sleeves angled forward holding Open Two-Page Ledger Book
        add(new THREE.CylinderGeometry(0.041, 0.036, 0.30, 10), [-0.19, 0.70, 0.08], {
          rot: [-0.65, 0, 0.18],
          color: 0xf8fafc,
        });
        add(new THREE.CylinderGeometry(0.041, 0.036, 0.30, 10), [0.19, 0.70, 0.08], {
          rot: [-0.65, 0, -0.18],
          color: 0xf8fafc,
        });
        // Open Ledger Book (dark spine + left & right cream pages)
        add(new THREE.BoxGeometry(0.32, 0.22, 0.025), [0, 0.71, 0.26], {
          rot: [-0.85, 0, 0],
          color: 0x134e4a,
        });
        add(new THREE.BoxGeometry(0.14, 0.20, 0.022), [-0.075, 0.725, 0.272], {
          rot: [-0.85, 0.22, 0],
          color: 0xfefce8,
        });
        add(new THREE.BoxGeometry(0.14, 0.20, 0.022), [0.075, 0.725, 0.272], {
          rot: [-0.85, -0.22, 0],
          color: 0xfefce8,
        });
        // Head + hair + Eyeglasses
        add(new THREE.SphereGeometry(0.142, 16, 14), [0, 1.03, 0], {
          color: 0xe8b896,
          roughness: 0.55,
        });
        add(new THREE.SphereGeometry(0.148, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), [0, 1.06, -0.02], {
          rot: [-0.25, 0, 0],
          color: 0x334155,
        });
        for (const gx of [-0.052, 0.052]) {
          add(new THREE.TorusGeometry(0.038, 0.009, 6, 14), [gx, 1.035, 0.142], {
            color: 0x0f172a,
            metalness: 0.5,
          });
        }
        add(new THREE.BoxGeometry(0.03, 0.012, 0.012), [0, 1.04, 0.145], {
          color: 0x0f172a,
        });
        break;
      }

      case 'billing_clerk': {
        // Distinct Female Silhouette: Royal Blue Saree Skirt + Golden Hem + Blouse + Diagonal Pallu
        add(new THREE.CylinderGeometry(0.115, 0.235, 0.48, 16), [0, 0.29, 0], {
          color: primaryHex,
          emissive: primaryHex,
          emissiveIntensity: 0.12,
        });
        add(new THREE.CylinderGeometry(0.215, 0.238, 0.06, 16), [0, 0.08, 0], {
          color: 0xfacc15,
          metalness: 0.35,
          roughness: 0.3,
        });
        add(new THREE.CylinderGeometry(0.135, 0.115, 0.36, 16), [0, 0.69, 0], {
          color: 0x1d4ed8,
        });
        // Diagonal Saree Pallu drape + gold border
        add(new THREE.BoxGeometry(0.095, 0.54, 0.04), [0.01, 0.64, 0.135], {
          rot: [0, 0, 0.48],
          color: primaryHex,
        });
        add(new THREE.BoxGeometry(0.028, 0.54, 0.044), [0.045, 0.63, 0.14], {
          rot: [0, 0, 0.48],
          color: 0xfacc15,
          metalness: 0.35,
        });
        addStandardArms(0x1d4ed8, 0xe8b896, 0.18);
        // POS Handheld Terminal with glowing screen + protruding white receipt strip
        add(new THREE.BoxGeometry(0.11, 0.17, 0.04), [0.21, 0.72, 0.23], {
          rot: [-0.55, -0.25, 0],
          color: 0x0f172a,
        });
        add(new THREE.BoxGeometry(0.08, 0.085, 0.012), [0.21, 0.73, 0.248], {
          rot: [-0.55, -0.25, 0],
          color: 0x38bdf8,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.8,
        });
        add(new THREE.BoxGeometry(0.065, 0.095, 0.01), [0.21, 0.82, 0.18], {
          rot: [-0.55, -0.25, 0],
          color: 0xf8fafc,
        });
        // Head + Dark Hair + Distinct Traditional Hair Bun + White Gajra Ring
        add(new THREE.SphereGeometry(0.138, 16, 14), [0, 1.02, 0], {
          color: 0xe8b896,
          roughness: 0.55,
        });
        add(new THREE.SphereGeometry(0.146, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), [0, 1.04, -0.02], {
          rot: [-0.35, 0, 0],
          color: 0x0f172a,
          roughness: 0.75,
        });
        add(new THREE.SphereGeometry(0.082, 12, 10), [0, 1.01, -0.17], {
          color: 0x0f172a,
          roughness: 0.75,
        });
        add(new THREE.TorusGeometry(0.072, 0.017, 6, 14), [0, 1.01, -0.145], {
          color: 0xf8fafc,
          roughness: 0.35,
        });
        break;
      }

      case 'godown_keeper': {
        addBootsAndLegs(0x4c1d95, 0x0f172a, 0.068);
        // Sturdy Deep-Violet Coveralls + Bright Orange/Yellow Reflective Harness
        add(new THREE.CylinderGeometry(0.175, 0.17, 0.46, 16), [0, 0.68, 0], {
          color: primaryHex,
          emissive: primaryHex,
          emissiveIntensity: 0.12,
        });
        add(new THREE.CylinderGeometry(0.182, 0.182, 0.055, 16), [0, 0.51, 0], {
          color: 0xfacc15,
          roughness: 0.35,
        });
        for (const sx of [-0.07, 0.07]) {
          add(new THREE.BoxGeometry(0.045, 0.38, 0.33), [sx, 0.70, 0], {
            color: 0xf97316,
            emissive: 0xea580c,
            emissiveIntensity: 0.15,
          });
        }
        // Arms holding Miniature Red LPG Cylinder
        add(new THREE.CylinderGeometry(0.046, 0.042, 0.32, 10), [-0.22, 0.69, 0.02], {
          rot: [0.12, 0, 0.2],
          color: primaryHex,
        });
        add(new THREE.CylinderGeometry(0.046, 0.042, 0.32, 10), [0.23, 0.67, 0.09], {
          rot: [-0.5, 0, -0.14],
          color: primaryHex,
        });
        // Mini Red LPG Cylinder + metallic collar & valve
        add(new THREE.CylinderGeometry(0.095, 0.095, 0.25, 14), [0.28, 0.64, 0.16], {
          color: 0xdc2626,
          emissive: 0x991b1b,
          emissiveIntensity: 0.15,
          roughness: 0.35,
          metalness: 0.25,
        });
        add(new THREE.CylinderGeometry(0.058, 0.068, 0.05, 12), [0.28, 0.79, 0.16], {
          color: 0xe2e8f0,
          metalness: 0.65,
        });
        add(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 8), [0.28, 0.80, 0.16], {
          color: 0xfacc15,
          metalness: 0.6,
        });
        // Head + Iconic Bright Safety-Yellow Hard Hat Helmet
        add(new THREE.SphereGeometry(0.145, 16, 14), [0, 1.04, 0], {
          color: 0xe8b896,
          roughness: 0.55,
        });
        add(new THREE.SphereGeometry(0.172, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), [0, 1.06, 0], {
          color: 0xfacc15,
          emissive: 0xeab308,
          emissiveIntensity: 0.2,
          roughness: 0.25,
        });
        add(new THREE.CylinderGeometry(0.215, 0.225, 0.026, 18), [0, 1.07, 0.025], {
          color: 0xfacc15,
          roughness: 0.25,
        });
        add(new THREE.BoxGeometry(0.055, 0.05, 0.24), [0, 1.21, 0], {
          color: 0xeab308,
          roughness: 0.25,
        });
        break;
      }

      case 'fleet_driver':
      default: {
        addBootsAndLegs(0x1e293b, 0x0f172a, 0.062);
        // Amber/Ochre Delivery Uniform + dark belt + cross-body brown satchel
        add(new THREE.CylinderGeometry(0.16, 0.155, 0.44, 16), [0, 0.68, 0], {
          color: primaryHex,
          emissive: primaryHex,
          emissiveIntensity: 0.12,
        });
        add(new THREE.CylinderGeometry(0.162, 0.162, 0.05, 16), [0, 0.49, 0], {
          color: 0x0f172a,
        });
        // Brown delivery satchel at left hip + strap
        add(new THREE.BoxGeometry(0.11, 0.19, 0.16), [-0.22, 0.52, 0.04], {
          color: 0x78350f,
          roughness: 0.65,
        });
        add(new THREE.BoxGeometry(0.035, 0.46, 0.31), [-0.05, 0.70, 0], {
          rot: [0, 0, -0.52],
          color: 0x451a03,
        });
        // Arms holding Circular Steering Wheel
        add(new THREE.CylinderGeometry(0.043, 0.038, 0.31, 10), [-0.19, 0.69, 0.06], {
          rot: [-0.45, 0, 0.22],
          color: primaryHex,
        });
        add(new THREE.CylinderGeometry(0.043, 0.038, 0.31, 10), [0.21, 0.72, 0.10], {
          rot: [-0.72, 0, -0.15],
          color: primaryHex,
        });
        // Distinct Circular Black Steering Wheel (rim + hub + 3 spokes)
        add(new THREE.TorusGeometry(0.145, 0.022, 8, 18), [0.18, 0.74, 0.26], {
          rot: [-0.35, -0.2, 0],
          color: 0x0f172a,
          roughness: 0.45,
        });
        add(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 12), [0.18, 0.74, 0.26], {
          rot: [Math.PI / 2 - 0.35, 0, 0.2],
          color: 0xfacc15,
          metalness: 0.45,
        });
        add(new THREE.BoxGeometry(0.26, 0.022, 0.018), [0.18, 0.74, 0.26], {
          rot: [-0.35, -0.2, 0],
          color: 0x334155,
        });
        add(new THREE.BoxGeometry(0.022, 0.14, 0.018), [0.18, 0.68, 0.24], {
          rot: [-0.35, -0.2, 0],
          color: 0x334155,
        });
        // Head + Driver's Visor Cap
        add(new THREE.SphereGeometry(0.145, 16, 14), [0, 1.04, 0], {
          color: 0xe8b896,
          roughness: 0.55,
        });
        add(new THREE.SphereGeometry(0.156, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), [0, 1.07, -0.01], {
          color: 0xb45309,
          roughness: 0.45,
        });
        add(new THREE.BoxGeometry(0.19, 0.022, 0.13), [0, 1.08, 0.145], {
          rot: [0.22, 0, 0],
          color: 0x0f172a,
        });
        break;
      }
    }

    return parts;
  }

  function buildHumanoidGroup({ colorHex, mode, personId, stationId, archetype }) {
    const group = new THREE.Group();
    const hitMeshes = [];
    const baseColor = new THREE.Color(colorHex || '#0B57D0');
    const parts = buildCharacterParts(archetype, colorHex);

    if (mode === 'present') {
      const matCache = new Map();
      const getMat = (spec) => {
        const key = `${spec.color}|${spec.emissive ?? 'none'}|${spec.emissiveIntensity}|${spec.roughness}|${spec.metalness}`;
        if (!matCache.has(key)) {
          matCache.set(
            key,
            new THREE.MeshStandardMaterial({
              color: spec.color,
              emissive: spec.emissive ?? 0x000000,
              emissiveIntensity: spec.emissive ? spec.emissiveIntensity : 0,
              roughness: spec.roughness,
              metalness: spec.metalness,
            })
          );
        }
        return matCache.get(key);
      };

      for (const spec of parts) {
        const mesh = new THREE.Mesh(spec.geo, getMat(spec));
        mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        if (spec.rot) mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
        group.add(mesh);
        hitMeshes.push(mesh);
      }

      const rimMesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.275, 0.022, 8, 24),
        new THREE.MeshBasicMaterial({ color: baseColor })
      );
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.position.y = 0.04;
      group.add(rimMesh);
    } else if (mode === 'absent') {
      const ghostGreyMat = new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      });
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.92,
      });

      for (const spec of parts) {
        const mesh = new THREE.Mesh(spec.geo, ghostGreyMat);
        mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        if (spec.rot) mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
        group.add(mesh);
        hitMeshes.push(mesh);

        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(spec.geo, spec.edgeThreshold ?? 24),
          edgeMat
        );
        edges.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        if (spec.rot) edges.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
        group.add(edges);
      }

      group.add(createDashedGroundRing(0.38, 0x94a3b8));
    } else {
      const ghostMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.45,
        roughness: 0.25,
        depthWrite: false,
      });
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.74,
      });

      for (const spec of parts) {
        const mesh = new THREE.Mesh(spec.geo, ghostMat);
        mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        if (spec.rot) mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
        group.add(mesh);
        hitMeshes.push(mesh);

        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(spec.geo, spec.edgeThreshold ?? 24),
          edgeMat
        );
        edges.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        if (spec.rot) edges.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
        group.add(edges);
      }

      const haloRing = new THREE.Mesh(
        new THREE.RingGeometry(0.28, 0.38, 28),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.58,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      haloRing.rotation.x = -Math.PI / 2;
      haloRing.position.y = 0.02;
      group.add(haloRing);
    }

    for (const mesh of hitMeshes) {
      mesh.userData = {
        personId,
        personRole: mode,
        stationId,
        noShadow: mode !== 'present',
      };
      mesh.castShadow = mode === 'present';
      mesh.receiveShadow = mode === 'present';
      threeCtx.personMeshes.push(mesh);
    }

    return group;
  }

  function syncPersonnelVisibility() {
    for (const rig of threeCtx.personRigs) {
      const isAbsent = Boolean(state.absentById[rig.person.id]);
      rig.presentGroup.visible = !isAbsent;
      rig.absentGroup.visible = isAbsent;
      if (rig.ghostGroup) rig.ghostGroup.visible = isAbsent;
      if (rig.tetherGroup) rig.tetherGroup.visible = isAbsent;
    }

    if (dom.absentStatusPill) {
      const billAbsent = Boolean(state.absentById.p_bill);
      const gdnAbsent = Boolean(state.absentById.p_gdn);
      let label = 'All On';
      if (billAbsent && gdnAbsent) label = '2 Off';
      else if (billAbsent) label = 'Billing Off';
      else if (gdnAbsent) label = 'Godown Off';
      dom.absentStatusPill.textContent = label;
    }
  }

  function buildUserFillBeacon(scene) {
    const group = new THREE.Group();

    const coneGeo = new THREE.ConeGeometry(0.18, 0.34, 4);
    coneGeo.rotateX(Math.PI);
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.2,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = 1.66;
    group.add(cone);

    const haloRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.42, 28),
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    haloRing.rotation.x = -Math.PI / 2;
    haloRing.position.y = 0.04;
    group.add(haloRing);

    scene.add(group);
    threeCtx.userFillBeacon = group;
    threeCtx.userFillDiamond = cone;
  }

  function syncUserFillBeacon() {
    if (!threeCtx.userFillBeacon) return;
    const guide = getCurrentRoleFillGuide();
    const slotId = guide?.personSlotId;
    const person = slotId ? activeRoster.find((p) => p.id === slotId) : null;
    if (!person || guide?.isReadOnly) {
      threeCtx.userFillBeacon.visible = false;
      return;
    }
    const [mx, my, mz] = person.mainPos || [0, 0, 0];
    threeCtx.userFillBeacon.position.set(mx, my + 0.25, mz);
    threeCtx.userFillBeacon.visible = true;
  }

  function buildPersonnelRoster(scene) {
    const rosterById = new Map(activeRoster.map((p) => [p.id, p]));
    const groundOffsetY = 0.25;

    for (const person of activeRoster) {
      const [mx, my, mz] = person.mainPos || [0, 0, 0];
      const facingY = person.facingY || 0;

      const presentGroup = buildHumanoidGroup({
        colorHex: person.color,
        mode: 'present',
        personId: person.id,
        stationId: person.stationId,
        archetype: person.archetype,
      });
      presentGroup.position.set(mx, my + groundOffsetY, mz);
      presentGroup.rotation.y = facingY;
      scene.add(presentGroup);

      const absentGroup = buildHumanoidGroup({
        colorHex: person.color,
        mode: 'absent',
        personId: person.id,
        stationId: person.stationId,
        archetype: person.archetype,
      });
      absentGroup.position.set(mx, my + groundOffsetY, mz);
      absentGroup.rotation.y = facingY;
      scene.add(absentGroup);

      let ghostGroup = null;
      let tetherGroup = null;
      let tetherCurve = null;
      const tetherBeads = [];
      const ghostBaseY = (person.secondaryPos?.[1] ?? 0) + groundOffsetY + 0.06;

      if (person.secondaryCoverById && Array.isArray(person.secondaryPos)) {
        const [sx, , sz] = person.secondaryPos;
        const coverPerson = rosterById.get(person.secondaryCoverById);
        ghostGroup = buildHumanoidGroup({
          colorHex: '#38BDF8',
          mode: 'ghost',
          personId: person.id,
          stationId: person.stationId,
          archetype: coverPerson?.archetype || person.archetype,
        });
        ghostGroup.position.set(sx, ghostBaseY, sz);
        ghostGroup.rotation.y = facingY;
        scene.add(ghostGroup);

        if (coverPerson) {
          const [cx, cy, cz] = coverPerson.mainPos;
          const start = new THREE.Vector3(cx, cy + groundOffsetY + 0.88, cz);
          const end = new THREE.Vector3(sx, ghostBaseY + 0.88, sz);
          const mid = start.clone().lerp(end, 0.5);
          mid.y += Math.max(0.95, start.distanceTo(end) * 0.34);

          tetherCurve = new THREE.QuadraticBezierCurve3(start, mid, end);
          tetherGroup = new THREE.Group();

          const tubeMesh = new THREE.Mesh(
            new THREE.TubeGeometry(tetherCurve, 30, 0.032, 8, false),
            new THREE.MeshStandardMaterial({
              color: 0x38bdf8,
              emissive: 0x38bdf8,
              emissiveIntensity: 0.95,
              transparent: true,
              opacity: 0.74,
              depthWrite: false,
            })
          );
          tetherGroup.add(tubeMesh);

          const beadGeo = new THREE.SphereGeometry(0.065, 10, 10);
          const beadMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
          for (let b = 0; b < 2; b++) {
            const bead = new THREE.Mesh(beadGeo, beadMat);
            tetherGroup.add(bead);
            tetherBeads.push({ mesh: bead, offset: b * 0.5 });
          }
          scene.add(tetherGroup);
        }
      }

      threeCtx.personRigs.push({
        person,
        presentGroup,
        absentGroup,
        ghostGroup,
        tetherGroup,
        tetherCurve,
        tetherBeads,
        ghostBaseY,
        phaseOffset: threeCtx.personRigs.length * 0.9,
      });
    }

    syncPersonnelVisibility();
  }

  function applySceneTheme(theme) {
    state.theme = theme;
    const isDark = theme === 'dark';
    dom.appShell.setAttribute('data-theme', theme);
    if (!opts.embedded) {
      document.documentElement.setAttribute('data-theme', theme);
    }
    if (dom.themeToggleLabel) {
      dom.themeToggleLabel.textContent = isDark ? 'Light Mode' : 'Dark Mode';
    }

    if (!threeCtx.initialized) return;

    const skyColor = new THREE.Color(isDark ? 0x0b1220 : 0xdce6f0);
    threeCtx.scene.background = skyColor;
    threeCtx.scene.fog = new THREE.FogExp2(skyColor.getHex(), isDark ? 0.017 : 0.012);

    threeCtx.hemiLight.intensity = isDark ? 0.65 : 1.05;
    threeCtx.hemiLight.color.setHex(isDark ? 0x64748b : 0xeef6ff);
    threeCtx.hemiLight.groundColor.setHex(isDark ? 0x0f172a : 0x94a3b8);

    threeCtx.sunLight.intensity = isDark ? 1.15 : 2.1;
    threeCtx.sunLight.color.setHex(isDark ? 0x9ec5ff : 0xfff7e6);

    threeCtx.islandMat.color.setHex(isDark ? 0x1e293b : 0xe6e2d8);
    threeCtx.apronMat.color.setHex(isDark ? 0x162032 : 0xd5d0c4);

    for (const wMat of threeCtx.windowMaterials) {
      wMat.emissiveIntensity = isDark ? 0.95 : 0.3;
    }
  }

  function handleContextLost(event) {
    event.preventDefault();
    showWebglError(new Error('WebGL context was lost'));
  }

  function initThreeScene() {
    try {
      const { width, height } = getViewportSize();
      const renderer = new THREE.WebGLRenderer({
        canvas: dom.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;

      const scene = new THREE.Scene();

      const startPreset = CAMERA_PRESETS[state.activePreset] || CAMERA_PRESETS.overview || { pos: [14, 12, 17], target: [0, 1, 0] };
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 140);
      camera.position.set(...startPreset.pos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(...startPreset.target);
      controls.enableDamping = true;
      controls.dampingFactor = 0.075;
      controls.maxPolarAngle = Math.PI / 2 - 0.05;
      controls.minDistance = 6;
      controls.maxDistance = 42;
      controls.update();

      controls.addEventListener('start', () => {
        threeCtx.cameraLerp.active = false;
      });

      const hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x94a3b8, 1.05);
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight(0xfff7e6, 2.1);
      sunLight.position.set(14, 22, 12);
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(2048, 2048);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 60;
      sunLight.shadow.camera.left = -19;
      sunLight.shadow.camera.right = 19;
      sunLight.shadow.camera.top = 19;
      sunLight.shadow.camera.bottom = -19;
      sunLight.shadow.bias = -0.0005;
      scene.add(sunLight);

      const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
      fillLight.position.set(-14, 10, -12);
      scene.add(fillLight);

      threeCtx.renderer = renderer;
      threeCtx.scene = scene;
      threeCtx.camera = camera;
      threeCtx.controls = controls;
      threeCtx.hemiLight = hemiLight;
      threeCtx.sunLight = sunLight;
      threeCtx.fillLight = fillLight;
      threeCtx.initialized = true;

      buildCampusGround(scene);
      buildOfficeComplex(scene);
      buildGodownAndTruck(scene);
      buildCpoHub(scene);
      buildDeliveryFleet(scene);
      buildFlowArcs(scene);
      buildStationSpotlights(scene);
      buildPersonnelRoster(scene);
      buildUserFillBeacon(scene);
      syncUserFillBeacon();
      rebuildPinBeacons();
      applySceneTheme(state.theme);

      dom.canvas.addEventListener('webglcontextlost', handleContextLost);
      dom.canvas.addEventListener('pointerdown', handleCanvasPointerDown);
      dom.canvas.addEventListener('pointerup', handleCanvasPointerUp);
      dom.canvas.addEventListener('pointermove', handleCanvasPointerMove);
      dom.canvas.addEventListener('pointerleave', handleCanvasPointerLeave);
    } catch (err) {
      showWebglError(err);
    }
  }

  // -------------------------------------------------------------------------
  // Floating 3D Station Badges
  // -------------------------------------------------------------------------

  function buildStationBadgesDom() {
    if (!dom.labelsLayer) return;
    dom.labelsLayer.innerHTML = '';
    threeCtx.stationBadgeNodes.clear();

    for (const station of STATION_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'station-badge-3d';
      btn.dataset.stationId = station.id;
      btn.style.setProperty('--station-color', station.color || '#0e4749');

      btn.innerHTML = `
        <div class="station-badge-top">
          <span class="station-badge-name">
            <span class="station-color-dot"></span>
            <span>${escapeHtml(station.shortName || station.name)}</span>
          </span>
          <span class="station-pin-pill hidden" data-role="pin-count">0</span>
        </div>
        <div class="station-due-text" data-role="due-text"></div>
        <span class="station-fill-pill hidden" data-role="fill-tag"></span>
      `;

      btn.addEventListener('click', () => {
        selectStation(station.id, true);
      });

      dom.labelsLayer.appendChild(btn);
      threeCtx.stationBadgeNodes.set(station.id, btn);
    }
  }

  function refreshStationBadgesContent() {
    const visiblePins = getVisibleQueuePins();
    const pinCounts = new Map();
    for (const pin of visiblePins) {
      pinCounts.set(pin.stationId, (pinCounts.get(pin.stationId) || 0) + 1);
    }

    const fillGuide = getCurrentRoleFillGuide();
    const fillTasks = Array.isArray(fillGuide?.tasks) ? fillGuide.tasks : [];

    for (const station of STATION_LIST) {
      const el = threeCtx.stationBadgeNodes.get(station.id);
      if (!el) continue;

      const dueText =
        (station.dueSummaryByPhase && station.dueSummaryByPhase[state.currentPhaseId]) ||
        station.zone ||
        'Active';
      const dueEl = el.querySelector('[data-role="due-text"]');
      if (dueEl) dueEl.textContent = dueText;

      const pinCount = pinCounts.get(station.id) || 0;
      const pinEl = el.querySelector('[data-role="pin-count"]');
      if (pinEl) {
        if (pinCount > 0) {
          pinEl.textContent = `📌 ${pinCount}`;
          pinEl.classList.remove('hidden');
        } else {
          pinEl.classList.add('hidden');
        }
      }

      const stationTasks = fillTasks.filter((t) => t.stationId === station.id);
      const hasAnyFillTask = !fillGuide?.isReadOnly && stationTasks.length > 0;
      const dueNowHere = stationTasks.some((t) => t.phaseId === state.currentPhaseId);
      const allDoneLive =
        state.viewMode === 'LIVE' &&
        opts.liveFillStatus &&
        hasAnyFillTask &&
        stationTasks.every((t) => opts.liveFillStatus[t.id] === 'DONE');

      el.classList.toggle('is-role-fill-station', hasAnyFillTask);
      const fillEl = el.querySelector('[data-role="fill-tag"]');
      if (fillEl) {
        if (hasAnyFillTask) {
          fillEl.textContent = allDoneLive
            ? '✓ Filled Today'
            : dueNowHere
            ? '✎ Fill Now'
            : '✎ Your Fill Desk';
          fillEl.classList.toggle('is-due-now', !allDoneLive && dueNowHere);
          fillEl.classList.remove('hidden');
        } else {
          fillEl.classList.add('hidden');
        }
      }

      el.classList.toggle('is-selected', state.selectedStationId === station.id);
    }
  }

  const projVec = new THREE.Vector3();
  function updateStationBadgePositions() {
    if (!threeCtx.initialized) return;
    const { width: w, height: h } = getViewportSize();

    for (const station of STATION_LIST) {
      const el = threeCtx.stationBadgeNodes.get(station.id);
      const anchor = threeCtx.stationAnchors.get(station.id);
      if (!el || !anchor) continue;

      projVec.copy(anchor);
      projVec.project(threeCtx.camera);

      if (projVec.z > 1) {
        el.classList.add('hidden');
        continue;
      }

      const x = (projVec.x * 0.5 + 0.5) * w;
      const y = (-projVec.y * 0.5 + 0.5) * h;

      if (x < -120 || x > w + 120 || y < -80 || y > h + 80) {
        el.classList.add('hidden');
        continue;
      }

      el.classList.remove('hidden');
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  // -------------------------------------------------------------------------
  // Picking, Hover Tooltip & Camera Preset Lerp
  // -------------------------------------------------------------------------

  function syncPresetButtonsUI() {
    for (const btn of dom.presetButtons) {
      btn.classList.toggle('is-active', btn.dataset.preset === state.activePreset);
    }
  }

  function flyToCameraPreset(presetName) {
    const preset = CAMERA_PRESETS[presetName];
    if (!preset || !threeCtx.initialized) return;

    state.activePreset = presetName;
    syncPresetButtonsUI();

    threeCtx.cameraLerp.targetPos.set(...preset.pos);
    threeCtx.cameraLerp.targetLookAt.set(...preset.target);
    threeCtx.cameraLerp.active = true;
  }

  function updatePointerNdc(event) {
    const rect = dom.canvas.getBoundingClientRect();
    threeCtx.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    threeCtx.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function handleCanvasPointerDown(event) {
    threeCtx.pointerDownPos.x = event.clientX;
    threeCtx.pointerDownPos.y = event.clientY;
  }

  function isObjectVisibleInScene(obj) {
    let curr = obj;
    while (curr) {
      if (!curr.visible) return false;
      curr = curr.parent;
    }
    return true;
  }

  function hidePersonTooltip() {
    if (dom.personTooltip) {
      dom.personTooltip.classList.add('hidden');
    }
  }

  function formatPersonTooltipHtml(meta) {
    const person = activeRoster.find((p) => p.id === meta.personId);
    if (!person) return '';

    const hidePii = Boolean(
      isRoleScoped && !opts.scope.canSeeOtherStaffPii && !isStationEditable(person.stationId)
    );

    const rosterById = new Map(activeRoster.map((p) => [p.id, p]));
    const ghostCoverPerson = meta.personRole === 'ghost' && person.secondaryCoverById
      ? rosterById.get(person.secondaryCoverById)
      : null;
    const cueText = ghostCoverPerson?.visualCue || person.visualCue || '';
    const cueHtml = cueText
      ? `<div class="person-tooltip-sub">Look: ${escapeHtml(cueText)}</div>`
      : '';

    if (hidePii) {
      const status =
        meta.personRole === 'ghost'
          ? 'Secondary Cover Active'
          : meta.personRole === 'absent'
          ? 'Absent (Secondary Cover)'
          : 'Present (Active)';
      const dotClass =
        meta.personRole === 'ghost'
          ? 'is-ghost'
          : meta.personRole === 'absent'
          ? 'is-absent'
          : 'is-present';
      return `
        <div class="person-tooltip-line">
          <span class="person-tooltip-dot ${dotClass}" ${
            meta.personRole === 'present' ? `data-dot-color="${escapeHtml(person.color)}"` : ''
          }></span>
          <span>${escapeHtml(person.department)} Role &middot; ${escapeHtml(status)}</span>
        </div>
        ${cueHtml}
      `;
    }

    if (meta.personRole === 'ghost') {
      const coverPerson = ghostCoverPerson;
      const coverName = coverPerson ? coverPerson.name : 'Secondary Cover';
      const mainJob = coverPerson ? coverPerson.roleLabel : 'Primary Duty';
      return `
        <div class="person-tooltip-line">
          <span class="person-tooltip-dot is-ghost"></span>
          <span>${escapeHtml(coverName)} &mdash; GHOST (Secondary Cover for ${escapeHtml(person.department)}) &middot; Main Job: ${escapeHtml(mainJob)}</span>
        </div>
        ${cueHtml}
      `;
    }

    if (meta.personRole === 'absent') {
      const coverPerson = person.secondaryCoverById ? rosterById.get(person.secondaryCoverById) : null;
      const coverSuffix = coverPerson
        ? ` &middot; Secondary Cover: ${escapeHtml(coverPerson.name)} (Ghost)`
        : '';
      return `
        <div class="person-tooltip-line">
          <span class="person-tooltip-dot is-absent"></span>
          <span>${escapeHtml(person.name)} &mdash; ${escapeHtml(person.roleLabel)} &middot; ABSENT (Grey Outline)${coverSuffix}</span>
        </div>
        ${cueHtml}
      `;
    }

    const coveringAbsent = activeRoster.filter(
      (other) => other.secondaryCoverById === person.id && Boolean(state.absentById[other.id])
    );
    const coverNote =
      coveringAbsent.length > 0
        ? ` <div class="person-tooltip-sub">&bull; Also covering ${escapeHtml(coveringAbsent.map((c) => c.department).join(', '))} as Secondary (Ghost)</div>`
        : '';

    return `
      <div class="person-tooltip-line">
        <span class="person-tooltip-dot is-present" data-dot-color="${escapeHtml(person.color)}"></span>
        <span>${escapeHtml(person.name)} &mdash; ${escapeHtml(person.roleLabel)} &middot; Present (Main Job)</span>
      </div>
      ${cueHtml}
      ${coverNote}
    `;
  }

  function updatePersonTooltip(event, meta) {
    if (!dom.personTooltip) return;
    const html = formatPersonTooltipHtml(meta);
    if (!html) {
      hidePersonTooltip();
      return;
    }
    dom.personTooltip.innerHTML = html;
    dom.personTooltip.querySelectorAll('[data-dot-color]').forEach((dot) => {
      const col = dot.getAttribute('data-dot-color');
      if (col) {
        dot.style.backgroundColor = col;
        dot.style.color = col;
      }
    });
    dom.personTooltip.classList.remove('hidden');

    const pad = 14;
    const tipRect = dom.personTooltip.getBoundingClientRect();
    const maxLeft = Math.max(pad, window.innerWidth - tipRect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - tipRect.height - pad);
    const left = Math.min(maxLeft, event.clientX + 14);
    const top = Math.min(maxTop, event.clientY + 14);
    dom.personTooltip.style.transform = `translate3d(${left.toFixed(0)}px, ${top.toFixed(0)}px, 0)`;
  }

  function pickBestInteractiveHit() {
    const visiblePeople = threeCtx.personMeshes.filter(isObjectVisibleInScene);
    if (visiblePeople.length > 0) {
      const personHits = threeCtx.raycaster.intersectObjects(visiblePeople, false);
      if (personHits.length > 0) {
        return { hit: personHits[0].object, isPerson: true };
      }
    }

    const visibleObjects = threeCtx.interactiveMeshes.filter(isObjectVisibleInScene);
    if (visibleObjects.length > 0) {
      const hits = threeCtx.raycaster.intersectObjects(visibleObjects, false);
      if (hits.length > 0) {
        const nonSpotlight = hits.find((h) => !h.object.userData?.isSpotlight);
        const chosen = nonSpotlight || hits[0];
        return { hit: chosen.object, isPerson: false };
      }
    }

    return { hit: null, isPerson: false };
  }

  function handleCanvasPointerLeave() {
    threeCtx.hoveredTarget = null;
    dom.canvas.classList.remove('is-hovering');
    hidePersonTooltip();
  }

  function handleCanvasPointerMove(event) {
    if (!threeCtx.initialized) return;
    updatePointerNdc(event);
    threeCtx.raycaster.setFromCamera(threeCtx.pointerNdc, threeCtx.camera);

    const { hit, isPerson } = pickBestInteractiveHit();
    threeCtx.hoveredTarget = hit ? hit.userData : null;
    dom.canvas.classList.toggle('is-hovering', Boolean(hit));

    if (isPerson && hit) {
      updatePersonTooltip(event, hit.userData);
    } else {
      hidePersonTooltip();
    }
  }

  function handleCanvasPointerUp(event) {
    if (!threeCtx.initialized) return;
    const dx = event.clientX - threeCtx.pointerDownPos.x;
    const dy = event.clientY - threeCtx.pointerDownPos.y;
    if (Math.hypot(dx, dy) > 6) return;

    updatePointerNdc(event);
    threeCtx.raycaster.setFromCamera(threeCtx.pointerNdc, threeCtx.camera);
    const { hit } = pickBestInteractiveHit();
    if (!hit) return;

    const { stationId, arcId, isSpotlight } = hit.userData || {};
    if (arcId) {
      selectArc(arcId);
    } else if (stationId) {
      if (isSpotlight) {
        state.activeTab = 'reports';
      }
      selectStation(stationId, true);
    }
  }

  // -------------------------------------------------------------------------
  // Animation Loop
  // -------------------------------------------------------------------------

  let eodDwellSec = 0;

  function updateDynamic3DVisuals(dt) {
    if (!threeCtx.initialized) return;

    const isLiveMode = state.viewMode === 'LIVE';

    if (isLiveMode) {
      threeCtx.elapsedAnim += dt * 0.65;
      if (Math.abs(state.minuteOfDay - effectiveLivePulse.currentMinuteIst) > 0.5) {
        state.minuteOfDay = effectiveLivePulse.currentMinuteIst;
        syncTimelineUI();
      }
    } else if (state.isPlaying) {
      threeCtx.elapsedAnim += dt * state.speed;
      if (state.minuteOfDay >= MAX_MINUTE) {
        eodDwellSec += dt;
        if (eodDwellSec >= 3.0) {
          eodDwellSec = 0;
          state.minuteOfDay = MIN_MINUTE;
        }
      } else {
        eodDwellSec = 0;
        state.minuteOfDay = Math.min(MAX_MINUTE, state.minuteOfDay + dt * 14 * state.speed);
      }
      syncTimelineUI();
    }

    if (threeCtx.cameraLerp.active) {
      const alpha = Math.min(1, dt * 5.2);
      threeCtx.camera.position.lerp(threeCtx.cameraLerp.targetPos, alpha);
      threeCtx.controls.target.lerp(threeCtx.cameraLerp.targetLookAt, alpha);
      if (
        threeCtx.camera.position.distanceTo(threeCtx.cameraLerp.targetPos) < 0.05 &&
        threeCtx.controls.target.distanceTo(threeCtx.cameraLerp.targetLookAt) < 0.05
      ) {
        threeCtx.cameraLerp.active = false;
      }
    }

    if (threeCtx.fleetCurve) {
      const liveInFlight = Math.max(0, Number(effectiveLivePulse.inFlightTripsCount || 0));
      const liveTrucksVisible = Math.min(threeCtx.fleetVehicles.length, liveInFlight);
      const liveCruising = isLiveMode ? liveInFlight > 0 : state.isPlaying;
      const fleetBaseT = isLiveMode
        ? liveCruising
          ? threeCtx.elapsedAnim * 0.055
          : 0.02
        : ((state.minuteOfDay - MIN_MINUTE) / (MAX_MINUTE - MIN_MINUTE)) * 3.0;
      const tmpPos = new THREE.Vector3();
      const tmpTan = new THREE.Vector3();

      threeCtx.fleetVehicles.forEach((item, vIdx) => {
        const shouldShowTruck = !isLiveMode || vIdx < liveTrucksVisible;
        item.mesh.visible = shouldShowTruck;
        if (!shouldShowTruck) return;
        const t = (((fleetBaseT + item.offset) % 1) + 1) % 1;
        threeCtx.fleetCurve.getPointAt(t, tmpPos);
        threeCtx.fleetCurve.getTangentAt(t, tmpTan);
        item.mesh.position.set(tmpPos.x, 0.06, tmpPos.z);
        item.mesh.rotation.y = Math.atan2(tmpTan.x, tmpTan.z);
      });
    }

    if (threeCtx.cpoPrismGroup) {
      threeCtx.cpoPrismGroup.rotation.y += dt * (state.isPlaying ? 0.9 * state.speed : 0.35);
      threeCtx.cpoPrismGroup.position.y = 2.05 + Math.sin(performance.now() * 0.0022) * 0.14;
    }

    const nowSec = performance.now() * 0.0024;
    for (const beacon of threeCtx.pinBeaconMeshes) {
      beacon.group.rotation.y += dt * 1.4;
      beacon.group.position.y = beacon.baseY + Math.sin(nowSec + beacon.phase) * 0.14;
    }

    const packetClock = (isLiveMode || state.isPlaying) ? threeCtx.elapsedAnim * 0.45 : performance.now() * 0.00022;
    const pktPos = new THREE.Vector3();

    for (const arcObj of threeCtx.arcObjects) {
      const isActive = isArcActiveNow(arcObj.arc);
      const isSelected = state.selectedArcId === arcObj.arc.id;
      const isHovered = threeCtx.hoveredTarget?.arcId === arcObj.arc.id;
      const shouldShow = isActive || isSelected;

      arcObj.tubeMesh.visible = shouldShow;
      if (shouldShow) {
        if (isSelected) {
          arcObj.tubeMat.opacity = 0.98;
          arcObj.tubeMat.emissiveIntensity = 1.2;
        } else {
          arcObj.tubeMat.opacity = isHovered ? 0.96 : 0.85;
          arcObj.tubeMat.emissiveIntensity = isHovered ? 1.08 : 0.74;
        }
        arcObj.tubeMesh.scale.setScalar(1.0);
        for (const pkt of arcObj.packets) {
          pkt.mesh.visible = true;
          const t = (((packetClock + pkt.phaseOffset) % 1) + 1) % 1;
          arcObj.curve.getPointAt(t, pktPos);
          pkt.mesh.position.copy(pktPos);
        }
      } else {
        for (const pkt of arcObj.packets) {
          pkt.mesh.visible = false;
        }
      }
    }

    for (const [stationId, mat] of threeCtx.stationRoofStrips.entries()) {
      const isSelected = state.selectedStationId === stationId;
      const isHovered = threeCtx.hoveredTarget?.stationId === stationId;
      mat.emissiveIntensity = isSelected ? 1.15 : isHovered ? 0.85 : 0.48;
    }

    const sceneState = PHASE_SCENE_STATE[state.currentPhaseId] || PHASE_SCENE_STATE.opening;
    const isLiveNow = state.viewMode === 'LIVE';
    const liveSealedNow =
      Boolean(effectiveLivePulse?.shuttersClosedLive) &&
      (isLiveNow || Math.abs(state.minuteOfDay - effectiveLivePulse.currentMinuteIst) <= 45);
    const shutterStep = Math.min(1, dt * 6.5);
    for (const rig of threeCtx.shutterRigs) {
      const isClosedTarget =
        state.shutterOverride === 'CLOSED' ||
        liveSealedNow ||
        (!isLiveNow && sceneState?.shutters?.[rig.buildingKey] === 'CLOSED');
      const targetProgress = isClosedTarget ? 1 : 0;
      if (Math.abs(targetProgress - rig.progress) > 0.002) {
        rig.progress += (targetProgress - rig.progress) * shutterStep;
        applyShutterRigTransform(rig, false);
      } else if (rig.progress !== targetProgress) {
        rig.progress = targetProgress;
        applyShutterRigTransform(rig, false);
      }
    }

    const activeSpotlights = new Set(
      isLiveNow ? effectiveLivePulse.activeStations || [] : sceneState?.spotlights || []
    );
    if (!isLiveNow) {
      const roleGuide = getCurrentRoleFillGuide();
      for (const task of roleGuide?.tasks || []) {
        if (task.phaseId === state.currentPhaseId && task.stationId) {
          activeSpotlights.add(task.stationId);
        }
      }
    }
    const isDark = state.theme === 'dark';
    for (const [stationId, rig] of threeCtx.spotlightRigs.entries()) {
      const isActive = activeSpotlights.has(stationId);
      rig.group.visible = isActive;
      if (!isActive) continue;

      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 1.45 + rig.phaseOffset);
      rig.coneMat.opacity = (isDark ? 0.16 : 0.2) + pulse * 0.09;
      rig.poolMat.opacity = (isDark ? 0.24 : 0.3) + pulse * 0.12;
      rig.ringMat.opacity = 0.72 + pulse * 0.26;
      const ringScale = 1.0 + pulse * 0.055;
      rig.ringMesh.scale.setScalar(ringScale);
      if (rig.borderRingMesh) {
        rig.borderRingMesh.scale.setScalar(ringScale);
      }
      if (rig.spotPointLight) {
        rig.spotPointLight.intensity = (isDark ? 1.9 : 1.35) + pulse * 0.6;
      }
    }

    const tetherPos = new THREE.Vector3();
    const tetherClock = performance.now() * 0.00055;
    for (const rig of threeCtx.personRigs) {
      if (rig.ghostGroup && rig.ghostGroup.visible) {
        rig.ghostGroup.position.y = rig.ghostBaseY + Math.sin(nowSec * 1.3 + rig.phaseOffset) * 0.075;
      }
      if (rig.tetherGroup && rig.tetherGroup.visible && rig.tetherCurve) {
        for (const bead of rig.tetherBeads) {
          const t = (((tetherClock + bead.offset) % 1) + 1) % 1;
          rig.tetherCurve.getPointAt(t, tetherPos);
          bead.mesh.position.copy(tetherPos);
        }
      }
    }

    if (threeCtx.userFillDiamond && threeCtx.userFillBeacon?.visible) {
      threeCtx.userFillDiamond.position.y = 1.66 + Math.sin(nowSec * 1.9) * 0.09;
      threeCtx.userFillDiamond.rotation.y += dt * 1.5;
    }
  }

  function animate(timestamp) {
    if (threeCtx.disposed) return;
    threeCtx.rafId = window.requestAnimationFrame(animate);

    const dt = threeCtx.lastTimestamp ? Math.min(0.08, (timestamp - threeCtx.lastTimestamp) / 1000) : 0.016;
    threeCtx.lastTimestamp = timestamp;

    updateDynamic3DVisuals(dt);
    threeCtx.controls.update();
    threeCtx.renderer.render(threeCtx.scene, threeCtx.camera);
    updateStationBadgePositions();
  }

  // -------------------------------------------------------------------------
  // Selection, Timeline & Inspector Drawer Rendering
  // -------------------------------------------------------------------------

  function selectStation(stationId, clearArc = false) {
    const station = STATION_MAP[stationId];
    if (!station) return;
    state.selectedStationId = stationId;
    if (clearArc) {
      state.selectedArcId = null;
    }
    if (!isStationEditable(stationId)) {
      state.activeTab = 'reports';
      state.selectedFormatReportId = null;
    } else {
      const scopedReports = getScopedReportsForStation(station);
      state.selectedFormatReportId = scopedReports[0]?.id || null;
    }
    state.drawerOpen = true;
    refreshStationBadgesContent();
    renderInspectorDrawer();
  }

  function selectArc(arcId) {
    const arc = FLOW_ARCS.find((a) => a.id === arcId);
    if (!arc) return;
    state.selectedArcId = arcId;
    state.selectedStationId = arc.from;
    state.activeTab = 'reports';
    state.drawerOpen = true;
    refreshStationBadgesContent();
    renderInspectorDrawer();
  }

  function closeDrawer() {
    state.drawerOpen = false;
    if (dom.drawer) {
      dom.drawer.classList.remove('is-open');
      dom.drawer.setAttribute('aria-hidden', 'true');
    }
  }

  function syncTimelineUI() {
    const prevPhaseId = state.currentPhaseId;
    const phase = resolvePhaseForMinute(state.minuteOfDay);
    state.currentPhaseId = phase.id;

    const formattedTime = formatMinuteIST(state.minuteOfDay);
    if (dom.scrubber) dom.scrubber.value = String(Math.round(state.minuteOfDay));
    if (dom.scrubberReadout) dom.scrubberReadout.textContent = formattedTime;
    if (dom.topbarMeta) {
      dom.topbarMeta.textContent =
        state.viewMode === 'LIVE'
          ? `● LIVE · ${formattedTime} · ${effectiveLivePulse.activityHeadline || phase.shortTitle}`
          : `▶ DEMO · ${formattedTime} • ${phase.shortTitle}`;
    }
    if (dom.phaseSummaryTitle) dom.phaseSummaryTitle.textContent = `${phase.timeLabel} — ${phase.title}`;
    if (dom.phaseSummaryText) dom.phaseSummaryText.textContent = phase.summary;

    const pills = dom.phasePillsRow ? dom.phasePillsRow.querySelectorAll('.phase-pill') : [];
    for (const pill of pills) {
      pill.classList.toggle('is-active', pill.dataset.phaseId === phase.id);
    }

    if (prevPhaseId !== phase.id) {
      refreshStationBadgesContent();
      renderRoleFillStrip();
      if (state.drawerOpen) {
        renderInspectorDrawer();
      }
    }
  }

  function renderPhasePills() {
    if (!dom.phasePillsRow) return;
    dom.phasePillsRow.innerHTML = '';
    const guide = getCurrentRoleFillGuide();
    const tasks = Array.isArray(guide?.tasks) ? guide.tasks : [];

    for (const phase of TIMELINE_PHASES) {
      const phaseTasks = tasks.filter((t) => t.phaseId === phase.id);
      const hasFill = !guide?.isReadOnly && phaseTasks.length > 0;
      const allDone =
        hasFill &&
        state.viewMode === 'LIVE' &&
        opts.liveFillStatus &&
        phaseTasks.every((t) => opts.liveFillStatus[t.id] === 'DONE');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `phase-pill${phase.id === state.currentPhaseId ? ' is-active' : ''}`;
      btn.dataset.phaseId = phase.id;
      btn.innerHTML = `
        <span class="phase-pill-time">${escapeHtml(phase.timeLabel)}</span>
        <span class="phase-pill-title">${escapeHtml(phase.shortTitle)}</span>
        ${
          hasFill
            ? `<span class="phase-pill-fill-tag">${allDone ? '&#10003; Filled' : '&#9998; Your Fill'}</span>`
            : ''
        }
      `;
      btn.addEventListener('click', () => {
        state.minuteOfDay = phase.minuteOfDay;
        syncTimelineUI();
      });
      dom.phasePillsRow.appendChild(btn);
    }
  }

  function presetForStationId(stationId) {
    if (stationId === 'godown_bay') return 'godown';
    if (stationId === 'fleet_east_west') return 'fleet';
    if (stationId === 'head_command' || stationId === 'manager_supervisor' || stationId === 'billing_accounts') {
      return 'office';
    }
    return 'overview';
  }

  function renderRoleFillStrip() {
    if (!dom.roleFillStrip) return;
    const guide = getCurrentRoleFillGuide();
    const roleLabel = guide?.roleLabel || state.activeFillRole;
    const tasks = Array.isArray(guide?.tasks) ? guide.tasks : [];

    if (guide?.isReadOnly || tasks.length === 0) {
      dom.roleFillStrip.innerHTML = `
        <span class="role-fill-strip-label">Where You Must Fill (${escapeHtml(roleLabel)}):</span>
        <span class="role-fill-readonly-note">${escapeHtml(
          guide?.readOnlyNote || 'Read-only oversight view — zero daily forms to fill.'
        )}</span>
      `;
      return;
    }

    const chipsHtml = tasks
      .map((task) => {
        const isCurrentPhase = task.phaseId === state.currentPhaseId;
        const liveStat = state.viewMode === 'LIVE' && opts.liveFillStatus ? opts.liveFillStatus[task.id] : null;
        const isDone = liveStat === 'DONE';
        const icon = isDone ? '&#10003;' : '&#9998;';
        const cls = isDone ? 'is-done' : isCurrentPhase ? 'is-current-phase' : '';
        return `
          <button type="button" class="role-fill-chip ${cls}" data-fill-task-id="${escapeHtml(task.id)}" title="${escapeHtml(
          task.actionHint
        )}">
            <span>${icon}</span>
            <span>${escapeHtml(task.cutoff)} &middot; ${escapeHtml(task.title)}</span>
          </button>
        `;
      })
      .join('');

    const practiceBtnHtml =
      typeof opts.onStartPractice === 'function'
        ? `<button type="button" class="role-fill-practice-btn" id="btn-start-role-practice" title="Open highlighted Menu Overlay &amp; run safe dummy-data fill walkthrough">&#9654; Practice Fill via Menu</button>`
        : '';

    dom.roleFillStrip.innerHTML = `
      <span class="role-fill-strip-label">Where You Must Fill (${escapeHtml(roleLabel)}):</span>
      ${chipsHtml}
      ${practiceBtnHtml}
    `;

    dom.roleFillStrip.querySelector('#btn-start-role-practice')?.addEventListener('click', () => {
      if (typeof opts.onStartPractice === 'function') {
        opts.onStartPractice(null);
      }
    });

    for (const chip of dom.roleFillStrip.querySelectorAll('[data-fill-task-id]')) {
      chip.addEventListener('click', () => {
        const task = tasks.find((t) => t.id === chip.dataset.fillTaskId);
        if (!task) return;
        const targetPhase = TIMELINE_PHASES.find((p) => p.id === task.phaseId);
        if (targetPhase && state.viewMode === 'LIVE') {
          state.viewMode = 'DEMO';
          syncViewModeUI();
        }
        if (targetPhase) {
          state.isPlaying = false;
          syncPlayPauseUI();
          state.minuteOfDay = targetPhase.minuteOfDay;
          syncTimelineUI();
        }
        flyToCameraPreset(presetForStationId(task.stationId));
        state.activeTab = 'reports';
        selectStation(task.stationId, true);
      });
    }
  }

  function renderDrawerTabs(editable) {
    if (!dom.drawerTabsHost) return;
    if (!editable) {
      state.activeTab = 'reports';
      dom.drawerTabsHost.classList.add('is-single-tab');
      dom.drawerTabsHost.innerHTML = `
        <button type="button" class="drawer-tab is-active" role="tab" aria-selected="true" data-tab="reports">
          ${isExecOverview ? 'Executive Overview' : 'Flow-Only View'}
        </button>
      `;
    } else {
      dom.drawerTabsHost.classList.remove('is-single-tab');
      dom.drawerTabsHost.innerHTML = `
        <button type="button" class="drawer-tab ${state.activeTab === 'reports' ? 'is-active' : ''}" role="tab" aria-selected="${state.activeTab === 'reports' ? 'true' : 'false'}" data-tab="reports">
          Reports &amp; Validations
        </button>
        <button type="button" class="drawer-tab ${state.activeTab === 'formats' ? 'is-active' : ''}" role="tab" aria-selected="${state.activeTab === 'formats' ? 'true' : 'false'}" data-tab="formats">
          Detailed Formats &amp; Input
        </button>
        <button type="button" class="drawer-tab ${state.activeTab === 'suggest' ? 'is-active' : ''}" role="tab" aria-selected="${state.activeTab === 'suggest' ? 'true' : 'false'}" data-tab="suggest">
          Insert Suggestion / Change
        </button>
      `;
    }

    for (const tabBtn of dom.drawerTabsHost.querySelectorAll('.drawer-tab')) {
      tabBtn.addEventListener('click', () => {
        const targetTab = tabBtn.dataset.tab;
        if (!editable && targetTab !== 'reports') return;
        state.activeTab = targetTab;
        renderInspectorDrawer();
      });
    }
  }

  function renderInspectorDrawer() {
    if (!state.drawerOpen || !state.selectedStationId) {
      closeDrawer();
      return;
    }

    const station = STATION_MAP[state.selectedStationId];
    if (!station) return;

    const editable = isStationEditable(station.id);

    dom.drawer.classList.add('is-open');
    dom.drawer.setAttribute('aria-hidden', 'false');
    dom.drawerStationPill.style.setProperty('--station-color', station.color || '#0e4749');
    dom.drawerStationPill.textContent = `${station.zone || 'Station'} • ${station.roleBand || ''}`;
    dom.drawerTitle.textContent = station.name;
    dom.drawerSubtitle.textContent =
      (station.dueSummaryByPhase && station.dueSummaryByPhase[state.currentPhaseId]) ||
      'Active operational node';

    renderDrawerTabs(editable);

    if (!editable || state.activeTab === 'reports') {
      renderReportsTab(station, editable);
    } else if (state.activeTab === 'formats') {
      renderFormatsTab(station);
    } else {
      renderSuggestionTab(station);
    }
  }

  function renderConnectedArcsSection(parts, station, showGate) {
    const connectedArcs = FLOW_ARCS.filter((a) => a.from === station.id || a.to === station.id);
    parts.push('<h4 class="section-heading">Incoming &amp; Outgoing Flow Arcs</h4>');
    if (connectedArcs.length === 0) {
      parts.push('<div class="drawer-card"><p class="cpo-pin-details">No flow arcs connected.</p></div>');
      return;
    }
    parts.push('<div class="arc-chip-list">');
    for (const arc of connectedArcs) {
      const direction = arc.from === station.id ? 'OUTGOING' : 'INCOMING';
      const peerId = arc.from === station.id ? arc.to : arc.from;
      const peerName = STATION_MAP[peerId]?.shortName || peerId;
      const isActive = isArcActiveNow(arc);
      const subText = showGate
        ? `Peer: ${peerName} • Gate: ${arc.validationGate}`
        : `Peer: ${peerName} • Cutoff: ${arc.cutoff}`;
      parts.push(`
        <button type="button" class="arc-link-btn" data-select-arc="${escapeHtml(arc.id)}">
          <span class="arc-link-top">
            <span>${escapeHtml(direction)} &bull; ${escapeHtml(arc.label)}</span>
            <span class="badge ${isActive ? 'badge-ok' : 'badge-muted'}">${isActive ? 'ACTIVE' : state.viewMode === 'LIVE' ? 'IDLE NOW' : escapeHtml(arc.cutoff)}</span>
          </span>
          <span class="arc-link-sub">${escapeHtml(subText)}</span>
        </button>
      `);
    }
    parts.push('</div>');
  }

  function renderReportsTab(station, editable = true) {
    const parts = [];
    const sceneState = PHASE_SCENE_STATE[state.currentPhaseId];
    const isLiveNow = state.viewMode === 'LIVE';
    const isSpotlighted = isLiveNow
      ? Boolean(effectiveLivePulse.activeStations?.includes(station.id))
      : Boolean(sceneState?.spotlights?.includes(station.id));
    const spotlightNote = isLiveNow
      ? effectiveLivePulse.spotlightNotes?.[station.id] || sceneState?.spotlightNote?.[station.id]
      : sceneState?.spotlightNote?.[station.id];

    if (isSpotlighted && spotlightNote) {
      parts.push(`
        <div class="spotlight-note-banner">
          <span><strong>Spotlight Focus:</strong> ${escapeHtml(spotlightNote)}</span>
          <span class="badge badge-active-now">ACTIVE NOW</span>
        </div>
      `);
    }

    if (state.selectedArcId) {
      const arc = FLOW_ARCS.find((a) => a.id === state.selectedArcId);
      if (arc) {
        const isActive = isArcActiveNow(arc);
        const fromName = STATION_MAP[arc.from]?.shortName || arc.from;
        const toName = STATION_MAP[arc.to]?.shortName || arc.to;
        parts.push(`
          <div class="drawer-card is-arc-highlight">
            <div class="card-head">
              <h3 class="card-title">Selected Flow Arc: ${escapeHtml(arc.label)}</h3>
              <span class="badge ${isActive ? 'badge-ok' : 'badge-muted'}">${isActive ? 'ACTIVE NOW' : 'STANDBY'}</span>
            </div>
            <div class="card-meta-row">
              <span><strong>Route:</strong> ${escapeHtml(fromName)} &rarr; ${escapeHtml(toName)}</span>
              <span><strong>Cutoff:</strong> ${escapeHtml(arc.cutoff)}</span>
            </div>
            ${editable ? `<p class="cpo-pin-details">${escapeHtml(arc.description)}</p>` : ''}
            <div class="card-meta-row">
              <button type="button" class="hud-btn hud-btn-chip" data-jump-station="${escapeHtml(arc.from)}">Inspect ${escapeHtml(fromName)}</button>
              <button type="button" class="hud-btn hud-btn-chip" data-jump-station="${escapeHtml(arc.to)}">Inspect ${escapeHtml(toName)}</button>
            </div>
          </div>
        `);
      }
    }

    if (!editable) {
      const publicSummary =
        (station.dueSummaryByPhase && station.dueSummaryByPhase[state.currentPhaseId]) ||
        station.zone ||
        'Operational Flow Node';
      const primaryStationId = !isExecOverview ? opts.scope?.primaryStationId : null;
      const jumpBtnHtml = primaryStationId
        ? `<div class="card-meta-row"><button type="button" class="hud-btn hud-btn-primary" id="btn-jump-primary-desk">Open My Assigned Desk &rarr;</button></div>`
        : '';

      if (isExecOverview && opts.livePulse) {
        const liveStatusRows = (opts.livePulse.items || [])
          .map(
            (item) =>
              `<span class="badge ${item.tone === 'ok' ? 'badge-ok' : item.tone === 'warn' ? 'badge-warn' : 'badge-muted'}">${escapeHtml(item.label)}: ${escapeHtml(item.value)}</span>`
          )
          .join('');
        parts.push(`
          <div class="drawer-card flow-only-card">
            <div class="card-head">
              <h3 class="card-title">Where Operations Stand Now</h3>
              <span class="badge badge-muted">EXECUTIVE READ-ONLY</span>
            </div>
            <div class="card-meta-row">
              <span><strong>Live Stage:</strong> ${escapeHtml(opts.livePulse.stageLabel)}</span>
            </div>
            <div class="card-meta-row">${liveStatusRows}</div>
            <div class="card-meta-row">
              <span><strong>Node Activity (${escapeHtml(state.currentPhaseId.replace('_', ' ').toUpperCase())}):</strong> ${escapeHtml(publicSummary)}</span>
            </div>
            <p class="flow-only-notice">Boardroom visibility only — zero PII, zero edit controls, zero action forms.</p>
          </div>
        `);
      } else {
        parts.push(`
          <div class="drawer-card flow-only-card">
            <div class="card-head">
              <h3 class="card-title">Flow-Only View for ${escapeHtml(station.name)}</h3>
              <span class="badge badge-warn">READ-ONLY FLOW</span>
            </div>
            <div class="card-meta-row">
              <span><strong>Phase Focus:</strong> ${escapeHtml(publicSummary)}</span>
            </div>
            <p class="flow-only-notice">Editable documents &amp; suggestions are strictly scoped to your role</p>
            ${jumpBtnHtml}
          </div>
        `);
      }

      renderConnectedArcsSection(parts, station, false);
      dom.drawerBody.innerHTML = parts.join('');

      dom.drawerBody.querySelector('#btn-jump-primary-desk')?.addEventListener('click', () => {
        if (primaryStationId) {
          selectStation(primaryStationId, true);
        }
      });
    } else {
      const roleGuide = getCurrentRoleFillGuide();
      const fillTasksHere = (roleGuide?.tasks || []).filter((t) => t.stationId === station.id);
      if (!roleGuide?.isReadOnly && fillTasksHere.length > 0) {
        const rowsHtml = fillTasksHere
          .map((task) => {
            const liveStat = opts.liveFillStatus ? opts.liveFillStatus[task.id] : null;
            const isDuePhase = task.phaseId === state.currentPhaseId;
            const statusText =
              liveStat === 'DONE'
                ? 'Filled Today ✓'
                : liveStat === 'DUE' || isDuePhase
                ? 'Fill Required'
                : task.cutoff;
            const badgeCls =
              liveStat === 'DONE' ? 'badge-ok' : isDuePhase || liveStat === 'DUE' ? 'badge-warn' : 'badge-muted';
            const navBtn =
              typeof opts.onNavigate === 'function' && task.portalRoute
                ? `<button type="button" class="hud-btn hud-btn-primary" data-nav-route="${escapeHtml(
                    task.portalRoute
                  )}">${escapeHtml(task.portalLabel || 'Open & Fill')} &rarr;</button>`
                : '';
            const practiceTaskBtn =
              typeof opts.onStartPractice === 'function'
                ? `<button type="button" class="hud-btn hud-btn-chip role-fill-practice-btn" data-practice-task-id="${escapeHtml(
                    task.id
                  )}">&#9654; Practice via Menu</button>`
                : '';
            return `
              <div class="role-fill-task-row">
                <div class="role-fill-task-main">
                  <span class="role-fill-task-title">${escapeHtml(task.title)}</span>
                  <span class="role-fill-task-hint">${escapeHtml(task.actionHint)}</span>
                </div>
                <span class="badge ${badgeCls}">${escapeHtml(statusText)}</span>
                ${practiceTaskBtn}
                ${navBtn}
              </div>
            `;
          })
          .join('');
        parts.push(`
          <div class="drawer-card role-fill-cta-card">
            <div class="card-head">
              <h3 class="card-title">&#9998; Where You Must Fill (${escapeHtml(roleGuide.roleLabel)})</h3>
              <span class="badge badge-ok">${fillTasksHere.length} Step${fillTasksHere.length > 1 ? 's' : ''}</span>
            </div>
            ${rowsHtml}
          </div>
        `);
      }

      parts.push('<h4 class="section-heading">Station Reports &amp; Validation Gates</h4>');
      const reports = getScopedReportsForStation(station);
      if (reports.length === 0) {
        parts.push('<div class="drawer-card"><p class="cpo-pin-details">No scheduled reports scoped to your role at this station.</p></div>');
      } else {
        for (const report of reports) {
          const isDue = (report.duePhases || []).includes(state.currentPhaseId);
          const validationsHtml = (report.validations || [])
            .map(
              (rule) => `
              <li class="validation-item">
                <span class="validation-check">&#10003;</span>
                <span>${escapeHtml(rule)}</span>
              </li>`
            )
            .join('');

          parts.push(`
            <div class="drawer-card ${isDue ? 'is-due' : ''}">
              <div class="card-head">
                <h3 class="card-title">${escapeHtml(report.title)}</h3>
                <span class="badge ${isDue ? 'badge-active-now' : 'badge-muted'}">${isDue ? 'ACTIVE NOW' : escapeHtml(report.cutoff)}</span>
              </div>
              <div class="card-meta-row">
                <span><strong>Cutoff:</strong> ${escapeHtml(report.cutoff)}</span>
                <span><strong>Owner:</strong> ${escapeHtml(report.owner)}</span>
                <span><strong>Approver:</strong> ${escapeHtml(report.approver)}</span>
              </div>
              <ul class="validation-list">${validationsHtml}</ul>
            </div>
          `);
        }
      }

      renderConnectedArcsSection(parts, station, true);
      dom.drawerBody.innerHTML = parts.join('');
    }

    for (const btn of dom.drawerBody.querySelectorAll('[data-practice-task-id]')) {
      btn.addEventListener('click', () => {
        if (typeof opts.onStartPractice !== 'function') return;
        const roleGuide = getCurrentRoleFillGuide();
        const foundTask = (roleGuide?.tasks || []).find((t) => t.id === btn.dataset.practiceTaskId) || null;
        opts.onStartPractice(foundTask);
      });
    }

    for (const btn of dom.drawerBody.querySelectorAll('[data-nav-route]')) {
      btn.addEventListener('click', () => {
        const route = btn.dataset.navRoute;
        if (route && typeof opts.onNavigate === 'function') {
          opts.onNavigate(route);
        }
      });
    }

    for (const btn of dom.drawerBody.querySelectorAll('[data-jump-station]')) {
      btn.addEventListener('click', () => {
        selectStation(btn.dataset.jumpStation, false);
      });
    }
    for (const btn of dom.drawerBody.querySelectorAll('[data-select-arc]')) {
      btn.addEventListener('click', () => {
        selectArc(btn.dataset.selectArc);
      });
    }
  }

  function updatePinDiffButtonLabel(reportId) {
    const btn = dom.drawerBody.querySelector('#btn-pin-format-diff');
    if (!btn) return;
    const diff = computeFormatDiff(reportId);
    const total = diff.modified.length + diff.added.length;
    btn.textContent = `Pin Format Edit → Review Queue (${total} changes)`;
  }

  function renderFormatsTab(station) {
    if (!isStationEditable(station.id)) {
      renderReportsTab(station, false);
      return;
    }
    const reportsWithFormats = getScopedReportsForStation(station).filter((r) => r.format);
    if (reportsWithFormats.length === 0) {
      dom.drawerBody.innerHTML = `
        <div class="drawer-card">
          <h3 class="card-title">No Input Formats Configured</h3>
          <p class="cpo-pin-details">No role-scoped input formats are bound here. Switch to Insert Suggestion / Change to propose one.</p>
        </div>
      `;
      return;
    }

    if (
      !state.selectedFormatReportId ||
      !reportsWithFormats.some((r) => r.id === state.selectedFormatReportId)
    ) {
      state.selectedFormatReportId = reportsWithFormats[0].id;
    }

    const activeReport = reportsWithFormats.find((r) => r.id === state.selectedFormatReportId);
    const workingFormat = getWorkingFormat(activeReport);
    const diff = computeFormatDiff(activeReport.id);
    const modifiedKeys = new Set(diff.modified.map((m) => m.to.key));
    const addedKeys = new Set(diff.added.map((a) => a.field.key));

    const optionsHtml = reportsWithFormats
      .map(
        (r) =>
          `<option value="${escapeHtml(r.id)}" ${r.id === activeReport.id ? 'selected' : ''}>${escapeHtml(
            `${r.format.code} — ${r.title}`
          )}</option>`
      )
      .join('');

    const sectionsHtml = (workingFormat.sections || [])
      .map((section, sIdx) => {
        const fieldsHtml = (section.fields || [])
          .map((field, fIdx) => {
            const isMod = modifiedKeys.has(field.key) || addedKeys.has(field.key);
            const hasLiveVal =
              opts.embedded &&
              opts.liveFieldValues &&
              Object.prototype.hasOwnProperty.call(opts.liveFieldValues, field.key);
            const liveValText = hasLiveVal ? opts.liveFieldValues[field.key] : null;
            return `
              <div class="format-field-row ${isMod ? 'is-modified' : ''}">
                <div class="format-field-head">
                  <span class="badge badge-muted">${escapeHtml(field.key)}</span>
                  ${
                    liveValText
                      ? `<span class="live-value-pill">Live Today: ${escapeHtml(liveValText)}</span>`
                      : opts.embedded
                      ? '<span class="badge badge-muted">Live Today: Not logged yet</span>'
                      : ''
                  }
                  <label class="inline-check-label">
                    <input type="checkbox" class="fmt-req-toggle" data-sec="${sIdx}" data-fld="${fIdx}" ${
                      field.required ? 'checked' : ''
                    } />
                    <span>Required</span>
                  </label>
                </div>
                <div class="format-grid-2">
                  <label class="form-field">
                    <span class="form-label">Field Label</span>
                    <input type="text" class="form-input fmt-label-input" data-sec="${sIdx}" data-fld="${fIdx}" value="${escapeHtml(
                      field.label
                    )}" />
                  </label>
                  <label class="form-field">
                    <span class="form-label">Format Placeholder</span>
                    <input type="text" class="form-input form-input-mono fmt-sample-input" data-sec="${sIdx}" data-fld="${fIdx}" value="${escapeHtml(
                      field.sample
                    )}" />
                  </label>
                </div>
              </div>
            `;
          })
          .join('');

        return `
          <div class="drawer-card">
            <div class="card-head">
              <h4 class="card-title">${escapeHtml(section.heading)}</h4>
              <span class="badge badge-info">${(section.fields || []).length} fields</span>
            </div>
            ${fieldsHtml}
          </div>
        `;
      })
      .join('');

    const sectionOptionsHtml = (workingFormat.sections || [])
      .map((sec, idx) => `<option value="${idx}">${escapeHtml(sec.heading)}</option>`)
      .join('');

    const diffCount = diff.modified.length + diff.added.length;

    dom.drawerBody.innerHTML = `
      <div class="drawer-card">
        <label class="form-field">
          <span class="form-label">Select Report Format</span>
          <select id="format-report-select" class="form-select">${optionsHtml}</select>
        </label>
        <div class="card-meta-row">
          <span class="badge badge-info">${escapeHtml(workingFormat.code)}</span>
          <span>${escapeHtml(workingFormat.title)}</span>
        </div>
        <div class="card-meta-row">
          <button id="btn-pin-format-diff" type="button" class="hud-btn hud-btn-accent">
            Pin Format Edit &rarr; Review Queue (${diffCount} changes)
          </button>
        </div>
      </div>

      ${sectionsHtml}

      <form id="add-format-field-form" class="drawer-card">
        <h4 class="card-title">+ Add New Field</h4>
        <label class="form-field">
          <span class="form-label">Target Section</span>
          <select id="new-field-section" class="form-select">${sectionOptionsHtml}</select>
        </label>
        <div class="format-grid-2">
          <label class="form-field">
            <span class="form-label">Field Key</span>
            <input id="new-field-key" type="text" class="form-input form-input-mono" placeholder="e.g. seal_serial_no" required />
          </label>
          <label class="form-field">
            <span class="form-label">Label</span>
            <input id="new-field-label" type="text" class="form-input" placeholder="e.g. Tamper Seal #" required />
          </label>
        </div>
        <div class="format-grid-2">
          <label class="form-field">
            <span class="form-label">Format Placeholder</span>
            <input id="new-field-sample" type="text" class="form-input form-input-mono" placeholder="e.g. SL-90218" required />
          </label>
          <div class="form-field">
            <span class="form-label">Constraint</span>
            <label class="inline-check-label">
              <input id="new-field-required" type="checkbox" checked />
              <span>Required field</span>
            </label>
          </div>
        </div>
        <button type="submit" class="hud-btn hud-btn-primary">+ Add Field to Format</button>
      </form>
    `;

    const reportSelect = dom.drawerBody.querySelector('#format-report-select');
    reportSelect?.addEventListener('change', () => {
      state.selectedFormatReportId = reportSelect.value;
      renderFormatsTab(station);
    });

    const persistLiveEdits = () => {
      saveWorkingFormat(activeReport.id, workingFormat);
    };

    for (const input of dom.drawerBody.querySelectorAll('.fmt-label-input')) {
      input.addEventListener('input', () => {
        const sIdx = Number(input.dataset.sec);
        const fIdx = Number(input.dataset.fld);
        workingFormat.sections[sIdx].fields[fIdx].label = input.value;
        persistLiveEdits();
        updatePinDiffButtonLabel(activeReport.id);
      });
    }

    for (const input of dom.drawerBody.querySelectorAll('.fmt-sample-input')) {
      input.addEventListener('input', () => {
        const sIdx = Number(input.dataset.sec);
        const fIdx = Number(input.dataset.fld);
        workingFormat.sections[sIdx].fields[fIdx].sample = input.value;
        persistLiveEdits();
        updatePinDiffButtonLabel(activeReport.id);
      });
    }

    for (const toggle of dom.drawerBody.querySelectorAll('.fmt-req-toggle')) {
      toggle.addEventListener('change', () => {
        const sIdx = Number(toggle.dataset.sec);
        const fIdx = Number(toggle.dataset.fld);
        workingFormat.sections[sIdx].fields[fIdx].required = toggle.checked;
        persistLiveEdits();
        updatePinDiffButtonLabel(activeReport.id);
      });
    }

    const addForm = dom.drawerBody.querySelector('#add-format-field-form');
    addForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const sIdx = Number(dom.drawerBody.querySelector('#new-field-section').value);
      const keyVal = dom.drawerBody.querySelector('#new-field-key').value.trim();
      const labelVal = dom.drawerBody.querySelector('#new-field-label').value.trim();
      const sampleVal = dom.drawerBody.querySelector('#new-field-sample').value.trim();
      const reqVal = dom.drawerBody.querySelector('#new-field-required').checked;

      if (!keyVal || !labelVal) return;

      workingFormat.sections[sIdx].fields.push({
        key: keyVal,
        label: labelVal,
        sample: sampleVal || '—',
        required: reqVal,
      });
      saveWorkingFormat(activeReport.id, workingFormat);
      showToast(`Added field "${keyVal}" to ${workingFormat.code}`);
      renderFormatsTab(station);
    });

    dom.drawerBody.querySelector('#btn-pin-format-diff')?.addEventListener('click', async () => {
      const currentDiff = computeFormatDiff(activeReport.id);
      const total = currentDiff.modified.length + currentDiff.added.length;
      if (total === 0) {
        showToast('Edit a field or add a new field first to capture a format diff.');
        return;
      }

      const lines = [];
      for (const m of currentDiff.modified) {
        lines.push(
          `Modified [${m.to.key}] in "${m.section}": label="${m.to.label}", sample="${m.to.sample}", required=${Boolean(
            m.to.required
          )}`
        );
      }
      for (const a of currentDiff.added) {
        lines.push(
          `Added [${a.field.key}] in "${a.section}": label="${a.field.label}", sample="${a.field.sample}", required=${Boolean(
            a.field.required
          )}`
        );
      }

      await addNewPin({
        stationId: station.id,
        phaseId: state.currentPhaseId,
        category: 'Format Edit',
        role: opts.embedded ? opts.viewRole : activeReport.owner || station.roleBand || 'Operator',
        title: `Format Diff: ${workingFormat.code} (${total} field change${total > 1 ? 's' : ''})`,
        details: lines.join(' | '),
        formatRef: workingFormat.code,
        formatDiffJson: currentDiff,
      });
    });
  }

  function renderSuggestionTab(station) {
    if (!isStationEditable(station.id)) {
      renderReportsTab(station, false);
      return;
    }
    const phase = TIMELINE_PHASES.find((p) => p.id === state.currentPhaseId) || TIMELINE_PHASES[0];
    const scopedReports = getScopedReportsForStation(station);
    const defaultFormatRef = scopedReports[0]?.format?.code || '';
    const defaultRoleValue = opts.embedded ? opts.viewRole : station.roleBand || 'Operations Lead';

    dom.drawerBody.innerHTML = `
      <form id="suggestion-pin-form" class="drawer-card">
        <div class="card-head">
          <h3 class="card-title">Pin Operational Change to Review Queue</h3>
        </div>
        <div class="card-meta-row">
          <span class="badge badge-info">Station: ${escapeHtml(station.shortName)}</span>
          <span class="badge badge-warn">Phase: ${escapeHtml(phase.timeLabel)} ${escapeHtml(phase.shortTitle)}</span>
        </div>

        <label class="form-field">
          <span class="form-label">Category</span>
          <select id="pin-category" class="form-select">
            <option value="Format Edit">Format Edit</option>
            <option value="Validation Rule">Validation Rule</option>
            <option value="Workflow / Speed">Workflow / Speed</option>
            <option value="New Feature">New Feature</option>
            <option value="Defect">Defect</option>
          </select>
        </label>

        <label class="form-field">
          <span class="form-label">Role</span>
          <input id="pin-role" type="text" class="form-input" value="${escapeHtml(defaultRoleValue)}" required />
        </label>

        <label class="form-field">
          <span class="form-label">Format / Report Reference (optional)</span>
          <input id="pin-format-ref" type="text" class="form-input form-input-mono" value="${escapeHtml(
            defaultFormatRef
          )}" placeholder="e.g. FMT-BILL-01" />
        </label>

        <label class="form-field">
          <span class="form-label">Suggestion / Defect Title</span>
          <input id="pin-title" type="text" class="form-input" placeholder="Concise actionable change summary..." required />
        </label>

        <label class="form-field">
          <span class="form-label">Operational Details &amp; Acceptance Criteria</span>
          <textarea id="pin-details" class="form-textarea" placeholder="Describe the workflow friction, validation check, or field requirement..." required></textarea>
        </label>

        <button type="submit" id="btn-submit-pin" class="hud-btn hud-btn-accent">Save Pin &amp; Notify Review Hub</button>
      </form>
    `;

    dom.drawerBody.querySelector('#suggestion-pin-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const category = dom.drawerBody.querySelector('#pin-category').value;
      const role = dom.drawerBody.querySelector('#pin-role').value.trim();
      const formatRef = dom.drawerBody.querySelector('#pin-format-ref').value.trim();
      const title = dom.drawerBody.querySelector('#pin-title').value.trim();
      const details = dom.drawerBody.querySelector('#pin-details').value.trim();
      if (!title || !details) return;

      const submitBtn = dom.drawerBody.querySelector('#btn-submit-pin');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const ok = await addNewPin({
          stationId: station.id,
          phaseId: state.currentPhaseId,
          category,
          role: role || 'Operator',
          title,
          details,
          formatRef: formatRef || 'GENERAL',
        });
        if (ok) {
          dom.drawerBody.querySelector('#pin-title').value = '';
          dom.drawerBody.querySelector('#pin-details').value = '';
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  // -------------------------------------------------------------------------
  // Review Pin Queue, Improvement Review & Read-Only User Suggestions Modal
  // -------------------------------------------------------------------------

  async function addNewPin({
    stationId,
    phaseId,
    category,
    role,
    title,
    details,
    formatRef,
    formatDiffJson = {},
  }) {
    const draftPin = {
      id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stationId,
      phaseId,
      category,
      role,
      submittedByUserId: opts.user?.user_id || null,
      submittedByRole: opts.viewRole || role,
      title,
      details,
      formatRef,
      formatDiffJson,
      clearanceStatus: 'QUEUED',
      createdAt: new Date().toISOString(),
    };

    if (typeof opts.onSubmitPin === 'function') {
      try {
        const saved = await opts.onSubmitPin(draftPin);
        const finalPin = saved && typeof saved === 'object' ? { ...draftPin, ...saved } : draftPin;
        state.pins.unshift(finalPin);
        state.approvalByPinId[finalPin.id] = true;
        refreshQueueBadge();
        refreshStationBadgesContent();
        rebuildPinBeacons();
        showToast(
          canTriageCpo
            ? `Pinned to Review Queue (${state.pins.length})`
            : `Saved to My Suggestions (${getVisibleQueuePins().length})`
        );
        return true;
      } catch (err) {
        showToast(err?.message || 'Unable to save suggestion');
        return false;
      }
    }

    state.pins.unshift(draftPin);
    state.approvalByPinId[draftPin.id] = true;
    saveJsonStorage(PINS_STORAGE_KEY, state.pins);
    refreshQueueBadge();
    refreshStationBadgesContent();
    rebuildPinBeacons();
    showToast(`Pinned to Review Queue (${state.pins.length})`);
    return true;
  }

  function refreshQueueBadge() {
    const visible = getVisibleQueuePins();
    if (dom.cpoModalBtnLabel) {
      dom.cpoModalBtnLabel.textContent = canTriageCpo ? 'Review Queue' : 'My Suggestions';
    }
    if (dom.cpoQueueCount) {
      dom.cpoQueueCount.textContent = String(visible.length);
    }
  }

  function openCpoModal() {
    dom.cpoModalBackdrop?.classList.remove('hidden');
    renderCpoModal();
  }

  function closeCpoModal() {
    dom.cpoModalBackdrop?.classList.add('hidden');
  }

  function verdictBadgeClass(verdict) {
    if (verdict === 'ESSENTIAL') return 'badge-ok';
    if (verdict === 'NEXT_ITERATION') return 'badge-info';
    return 'badge-muted';
  }

  function renderCpoModal() {
    const visiblePins = getVisibleQueuePins();

    if (!canTriageCpo) {
      if (dom.cpoModalEyebrow) dom.cpoModalEyebrow.textContent = 'Role-Scoped Submissions';
      if (dom.cpoModalTitle) dom.cpoModalTitle.textContent = 'My Submitted Suggestions';
      if (dom.cpoModalActions) dom.cpoModalActions.classList.add('hidden');

      const triagedCount = visiblePins.filter((p) => Boolean(state.triageByPinId[p.id] || p.cpoVerdict)).length;
      dom.cpoSummaryStrip.innerHTML = `
        <span class="badge badge-info">My Submissions: ${visiblePins.length}</span>
        <span class="badge badge-ok">Reviewed: ${triagedCount}</span>
        <span class="badge badge-muted">Read-Only Queue (No Cross-Role Visibility)</span>
      `;
      dom.cpoClearanceBanner.classList.add('hidden');

      if (visiblePins.length === 0) {
        dom.cpoQueueList.innerHTML =
          '<div class="drawer-card"><p class="cpo-pin-details">You have not submitted any suggestions yet. Click your assigned station to submit a suggestion or format edit.</p></div>';
        return;
      }

      dom.cpoQueueList.innerHTML = visiblePins
        .map((pin) => {
          const station = STATION_MAP[pin.stationId];
          const phase = TIMELINE_PHASES.find((p) => p.id === pin.phaseId);
          const triage = state.triageByPinId[pin.id];
          const verdict = triage?.verdict || pin.cpoVerdict;
          const statusLabel = verdict
            ? `${verdict}${pin.clearanceStatus === 'APPROVED_GO_AHEAD' ? ' • Cleared' : ''}`
            : 'Pending end-of-day review';
          return `
            <article class="cpo-pin-card">
              <div class="cpo-pin-head">
                <div>
                  <div class="cpo-pin-badges">
                    <span class="badge badge-info">${escapeHtml(station?.shortName || pin.stationId)}</span>
                    <span class="badge badge-muted">${escapeHtml(phase?.timeLabel || pin.phaseId)}</span>
                    <span class="badge badge-warn">${escapeHtml(pin.category)}</span>
                    ${pin.formatRef ? `<span class="badge badge-muted">${escapeHtml(pin.formatRef)}</span>` : ''}
                  </div>
                  <h3 class="card-title">${escapeHtml(pin.title)}</h3>
                </div>
                <span class="badge ${verdict ? verdictBadgeClass(verdict) : 'badge-muted'}">${escapeHtml(statusLabel)}</span>
              </div>
              <p class="cpo-pin-details">${escapeHtml(pin.details)}</p>
            </article>
          `;
        })
        .join('');
      return;
    }

    // Full Improvement Review & Go-Ahead Clearance (Agency Head / SUPERADMIN)
    if (dom.cpoModalEyebrow) dom.cpoModalEyebrow.textContent = 'Improvement Review';
    if (dom.cpoModalTitle) dom.cpoModalTitle.textContent = 'Improvement Review & Build Clearance';
    if (dom.cpoModalActions) dom.cpoModalActions.classList.remove('hidden');
    if (dom.btnResetPins) dom.btnResetPins.classList.toggle('hidden', Boolean(opts.embedded));

    const counts = { ESSENTIAL: 0, NEXT_ITERATION: 0, DEFER: 0 };
    let triagedCount = 0;
    let includedCount = 0;

    for (const pin of visiblePins) {
      if (state.approvalByPinId[pin.id] !== false) includedCount += 1;
      const triage = state.triageByPinId[pin.id];
      if (triage) {
        triagedCount += 1;
        if (counts[triage.verdict] !== undefined) counts[triage.verdict] += 1;
      }
    }

    dom.cpoSummaryStrip.innerHTML = `
      <span class="badge badge-muted">Queued: ${visiblePins.length}</span>
      <span class="badge badge-info">Triaged: ${triagedCount}</span>
      <span class="badge badge-ok">ESSENTIAL: ${counts.ESSENTIAL}</span>
      <span class="badge badge-info">NEXT_ITERATION: ${counts.NEXT_ITERATION}</span>
      <span class="badge badge-muted">DEFER: ${counts.DEFER}</span>
      <span class="badge badge-warn">Approved for Build: ${includedCount}</span>
    `;

    if (state.clearanceReceipt) {
      dom.cpoClearanceBanner.classList.remove('hidden');
      dom.cpoClearanceBanner.textContent = `EOD Build Clearance APPROVED at ${state.clearanceReceipt.approvedAt} • ${state.clearanceReceipt.includedIds.length} item(s) cleared for Vitaran build.`;
    } else {
      dom.cpoClearanceBanner.classList.add('hidden');
    }

    if (visiblePins.length === 0) {
      dom.cpoQueueList.innerHTML =
        '<div class="drawer-card"><p class="cpo-pin-details">No pins in review queue. Click any 3D station to add a suggestion.</p></div>';
      return;
    }

    dom.cpoQueueList.innerHTML = visiblePins
      .map((pin) => {
        const station = STATION_MAP[pin.stationId];
        const phase = TIMELINE_PHASES.find((p) => p.id === pin.phaseId);
        const triage = state.triageByPinId[pin.id];
        const isIncluded = state.approvalByPinId[pin.id] !== false;

        let triageHtml = '';
        if (triage) {
          const specialistsHtml = (triage.specialists || [])
            .map(
              (sp) => `
              <div class="specialist-card">
                <div class="specialist-head">
                  <span>${escapeHtml(sp.role)}</span>
                  <span class="badge badge-muted">${escapeHtml(sp.modelTier)}</span>
                </div>
                <div class="card-meta-row">
                  <strong>Stance:</strong> <span>${escapeHtml(sp.stance)}</span>
                </div>
                <p class="cpo-pin-details">${escapeHtml(sp.note)}</p>
              </div>
            `
            )
            .join('');

          triageHtml = `
            <div class="cpo-triage-box">
              <div class="card-head">
                <div class="cpo-pin-badges">
                  <span class="badge ${verdictBadgeClass(triage.verdict)}">${escapeHtml(
                    triage.verdictLabel || triage.verdict
                  )}</span>
                  <span class="badge badge-muted">Confidence: ${escapeHtml(triage.confidence)}%</span>
                </div>
              </div>
              <p class="cpo-pin-details"><strong>Build Summary:</strong> ${escapeHtml(triage.buildSummary)}</p>
              <details class="specialists-details">
                <summary>Review Panel Notes (${(triage.specialists || []).length})</summary>
                <div class="specialists-grid">${specialistsHtml}</div>
              </details>
            </div>
          `;
        }

        return `
          <article class="cpo-pin-card">
            <div class="cpo-pin-head">
              <div>
                <div class="cpo-pin-badges">
                  <span class="badge badge-info">${escapeHtml(station?.shortName || pin.stationId)}</span>
                  <span class="badge badge-muted">${escapeHtml(phase?.timeLabel || pin.phaseId)}</span>
                  <span class="badge badge-warn">${escapeHtml(pin.category)}</span>
                  <span class="badge badge-muted">${escapeHtml(pin.role)}</span>
                  ${pin.formatRef ? `<span class="badge badge-muted">${escapeHtml(pin.formatRef)}</span>` : ''}
                </div>
                <h3 class="card-title">${escapeHtml(pin.title)}</h3>
              </div>
              <button type="button" class="hud-btn ${isIncluded ? 'hud-btn-ok' : 'hud-btn-chip'}" data-toggle-pin="${escapeHtml(
                pin.id
              )}">
                ${isIncluded ? 'Include in Build' : 'Hold'}
              </button>
            </div>
            <p class="cpo-pin-details">${escapeHtml(pin.details)}</p>
            ${triageHtml}
          </article>
        `;
      })
      .join('');

    for (const btn of dom.cpoQueueList.querySelectorAll('[data-toggle-pin]')) {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.togglePin;
        const nextIncluded = state.approvalByPinId[id] === false;
        state.approvalByPinId[id] = nextIncluded;
        if (typeof opts.onUpdatePin === 'function') {
          try {
            await opts.onUpdatePin(id, {
              clearance_status: nextIncluded ? 'INCLUDED_IN_BUILD' : 'HELD',
            });
          } catch (err) {
            showToast(err?.message || 'Failed to update pin status');
          }
        }
        renderCpoModal();
      });
    }
  }

  async function runEodTriage() {
    if (!canTriageCpo) return;
    for (const pin of state.pins) {
      const result = simulateCpoTriage(pin);
      state.triageByPinId[pin.id] = result;
      const included = result.verdict !== 'DEFER';
      state.approvalByPinId[pin.id] = included;
      if (typeof opts.onUpdatePin === 'function') {
        try {
          await opts.onUpdatePin(pin.id, {
            cpo_verdict: result.verdict,
            cpo_triage_json: result,
            clearance_status: included ? 'INCLUDED_IN_BUILD' : 'HELD',
          });
        } catch (err) {
          showToast(err?.message || 'Unable to persist triage update');
        }
      }
    }
    renderCpoModal();
    showToast(`Completed the improvement review for ${state.pins.length} pins`);
  }

  async function approveEodBuild() {
    if (!canTriageCpo) return;
    const includedIds = state.pins
      .filter((pin) => state.approvalByPinId[pin.id] !== false)
      .map((pin) => pin.id);

    if (typeof opts.onUpdatePin === 'function') {
      for (const pin of state.pins) {
        const isInc = state.approvalByPinId[pin.id] !== false;
        try {
          await opts.onUpdatePin(pin.id, {
            clearance_status: isInc ? 'APPROVED_GO_AHEAD' : 'HELD',
          });
        } catch (err) {
          showToast(err?.message || 'Unable to persist clearance status');
        }
      }
    }

    const receipt = {
      approvedAt: new Date().toISOString(),
      phaseId: state.currentPhaseId,
      totalPins: state.pins.length,
      includedIds,
    };

    state.clearanceReceipt = receipt;
    if (!opts.embedded) {
      saveJsonStorage(CLEARANCE_STORAGE_KEY, receipt);
    }
    renderCpoModal();
    showToast(
      opts.embedded
        ? 'EOD Build Clearance saved to portal database'
        : 'EOD Build Clearance recorded in localStorage'
    );
  }

  function exportCpoBriefJson() {
    if (!canTriageCpo) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      operationalTime: formatMinuteIST(state.minuteOfDay),
      phaseId: state.currentPhaseId,
      clearanceReceipt: state.clearanceReceipt,
      pins: state.pins.map((pin) => ({
        ...pin,
        includedInBuild: state.approvalByPinId[pin.id] !== false,
        triage: state.triageByPinId[pin.id] || null,
      })),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vitaran-cpo-eod-brief-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Exported Review Brief JSON');
  }

  function resetSamplePins() {
    if (opts.embedded) return;
    state.pins = structuredCloneCompat(INITIAL_SAMPLE_PINS);
    state.triageByPinId = {};
    state.approvalByPinId = {};
    for (const pin of state.pins) {
      state.approvalByPinId[pin.id] = true;
    }
    state.clearanceReceipt = null;
    saveJsonStorage(PINS_STORAGE_KEY, state.pins);
    try {
      window.localStorage.removeItem(CLEARANCE_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
    refreshQueueBadge();
    refreshStationBadgesContent();
    rebuildPinBeacons();
    renderCpoModal();
    showToast('Reset queue to sample operational pins');
  }

  // -------------------------------------------------------------------------
  // Playback, Events & Clean Disposal
  // -------------------------------------------------------------------------

  function syncPlayPauseUI() {
    if (dom.playPauseIcon) dom.playPauseIcon.textContent = state.isPlaying ? '⏸' : '▶';
    if (dom.playPauseLabel) dom.playPauseLabel.textContent = state.isPlaying ? 'Pause' : 'Play';
  }

  function togglePlayPause() {
    state.isPlaying = !state.isPlaying;
    if (state.isPlaying && state.minuteOfDay >= MAX_MINUTE) {
      state.minuteOfDay = MIN_MINUTE;
    }
    syncPlayPauseUI();
  }

  function syncViewModeUI() {
    const isLive = state.viewMode === 'LIVE';
    if (dom.appShell) {
      dom.appShell.classList.toggle('is-live-mode', isLive);
    }
    if (dom.btnModeLive) dom.btnModeLive.classList.toggle('is-active', isLive);
    if (dom.btnModeDemo) dom.btnModeDemo.classList.toggle('is-active', !isLive);
    if (isLive) {
      state.absentById = { ...liveAbsentSnapshot };
      state.absentCycleIndex = 0;
      syncPersonnelVisibility();
    }
    if (state.selectedArcId) {
      const selArc = FLOW_ARCS.find((a) => a.id === state.selectedArcId);
      if (!isArcActiveNow(selArc)) {
        state.selectedArcId = null;
      }
    }
    renderPhasePills();
    syncTimelineUI();
    renderRoleFillStrip();
    refreshStationBadgesContent();
    if (state.drawerOpen) renderInspectorDrawer();
  }

  function syncLabelsModeUI() {
    if (dom.appShell) {
      dom.appShell.classList.toggle('labels-compact', state.labelsMode === 'compact');
      dom.appShell.classList.toggle('labels-hidden', state.labelsMode === 'hidden');
    }
    if (dom.btnLabelsMode) {
      dom.btnLabelsMode.textContent =
        state.labelsMode === 'hidden'
          ? 'Boxes: Hidden'
          : state.labelsMode === 'full'
          ? 'Boxes: Full'
          : 'Boxes: Compact';
      dom.btnLabelsMode.classList.toggle('is-active', state.labelsMode !== 'full');
    }
  }

  function syncHudCompressUI() {
    if (dom.appShell) {
      dom.appShell.classList.toggle('is-hud-compressed', state.hudCompressed);
    }
    if (dom.btnHudCompress) {
      dom.btnHudCompress.textContent = state.hudCompressed ? 'Expand' : 'Compress';
      dom.btnHudCompress.classList.toggle('is-active', state.hudCompressed);
    }
    handleResize();
  }

  function syncShuttersModeUI() {
    if (!dom.btnShuttersMode) return;
    const isClosed = state.shutterOverride === 'CLOSED';
    dom.btnShuttersMode.textContent = isClosed ? 'Shutters: Closed' : 'Shutters: Auto';
    dom.btnShuttersMode.classList.toggle('hud-btn-shutter-closed', isClosed);
  }

  function toggleShuttersMode() {
    state.shutterOverride = state.shutterOverride === 'AUTO' ? 'CLOSED' : 'AUTO';
    syncShuttersModeUI();
    showToast(
      state.shutterOverride === 'CLOSED'
        ? 'Rolling shutters manually forced CLOSED / SEALED'
        : 'Rolling shutters returned to Auto (IST phase schedule)'
    );
  }

  const ABSENT_CYCLES = [
    { bill: false, gdn: false, toast: 'All personnel PRESENT (Primary Roster active)' },
    { bill: true, gdn: false, toast: 'Billing Desk ABSENT (Secondary Cover Ghost by Accounts active)' },
    { bill: false, gdn: true, toast: 'Godown Desk ABSENT (Secondary Cover Ghost by Supervisor active)' },
    { bill: true, gdn: true, toast: 'Billing & Godown ABSENT (Both Secondary Ghosts active)' },
  ];

  function cycleAbsentStaff() {
    if (state.viewMode === 'LIVE') return;
    state.absentCycleIndex = (state.absentCycleIndex + 1) % ABSENT_CYCLES.length;
    const step = ABSENT_CYCLES[state.absentCycleIndex];
    state.absentById.p_bill = step.bill;
    state.absentById.p_gdn = step.gdn;
    syncPersonnelVisibility();
    hidePersonTooltip();
    showToast(step.toast);
  }

  function handleResize() {
    if (!threeCtx.initialized || threeCtx.disposed) return;
    const { width, height } = getViewportSize();
    threeCtx.camera.aspect = width / height;
    threeCtx.camera.updateProjectionMatrix();
    threeCtx.renderer.setSize(width, height, false);
    threeCtx.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }

  function handleKeyDown(event) {
    if (threeCtx.disposed) return;
    const tag = event.target?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (isTyping) return;

    if (event.code === 'Space') {
      event.preventDefault();
      togglePlayPause();
    } else if (event.key === 'Escape') {
      if (dom.cpoModalBackdrop && !dom.cpoModalBackdrop.classList.contains('hidden')) {
        closeCpoModal();
      } else if (state.drawerOpen) {
        closeDrawer();
      }
    }
  }

  function destroy() {
    if (threeCtx.disposed) return;
    threeCtx.disposed = true;
    if (threeCtx.rafId) {
      window.cancelAnimationFrame(threeCtx.rafId);
      threeCtx.rafId = 0;
    }
    window.removeEventListener('resize', handleResize);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('beforeunload', destroy);

    if (threeCtx.resizeObserver) {
      threeCtx.resizeObserver.disconnect();
      threeCtx.resizeObserver = null;
    }

    if (threeCtx.initialized) {
      dom.canvas?.removeEventListener('webglcontextlost', handleContextLost);
      dom.canvas?.removeEventListener('pointerdown', handleCanvasPointerDown);
      dom.canvas?.removeEventListener('pointerup', handleCanvasPointerUp);
      dom.canvas?.removeEventListener('pointermove', handleCanvasPointerMove);
      dom.canvas?.removeEventListener('pointerleave', handleCanvasPointerLeave);
      threeCtx.controls?.dispose();
      threeCtx.scene?.traverse((obj) => {
        if (obj.isMesh || obj.isLine) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      threeCtx.renderer?.dispose();
      threeCtx.initialized = false;
    }

    if (opts.embedded && container) {
      container.replaceChildren();
    }
  }

  function bindUIEvents() {
    dom.btnPlayPause?.addEventListener('click', togglePlayPause);

    for (const btn of dom.speedButtons) {
      btn.addEventListener('click', () => {
        state.speed = Number(btn.dataset.speed) || 1;
        for (const b of dom.speedButtons) {
          b.classList.toggle('is-active', b === btn);
        }
      });
    }

    for (const btn of dom.presetButtons) {
      btn.addEventListener('click', () => {
        flyToCameraPreset(btn.dataset.preset);
      });
    }

    dom.btnThemeToggle?.addEventListener('click', () => {
      applySceneTheme(state.theme === 'light' ? 'dark' : 'light');
    });

    if (dom.btnShuttersMode) {
      if (!showShuttersSim) {
        dom.btnShuttersMode.classList.add('hidden');
      } else {
        dom.btnShuttersMode.classList.remove('hidden');
        dom.btnShuttersMode.addEventListener('click', toggleShuttersMode);
      }
    }

    if (dom.btnCpoModal) {
      if (!showQueueControl) {
        dom.btnCpoModal.classList.add('hidden');
      } else {
        dom.btnCpoModal.classList.remove('hidden');
      }
    }

    if (dom.btnLiveNow) {
      dom.btnLiveNow.classList.remove('hidden');
      dom.btnLiveNow.addEventListener('click', () => {
        state.viewMode = 'LIVE';
        state.minuteOfDay = effectiveLivePulse.currentMinuteIst;
        syncViewModeUI();
        showToast(`Switched to LIVE activity (${effectiveLivePulse.stageLabel})`);
      });
    }

    if (dom.btnModeLive) {
      dom.btnModeLive.addEventListener('click', () => {
        state.viewMode = 'LIVE';
        state.minuteOfDay = effectiveLivePulse.currentMinuteIst;
        syncViewModeUI();
        showToast(`LIVE Mode: ${effectiveLivePulse.activityHeadline}`);
      });
    }

    if (dom.btnModeDemo) {
      dom.btnModeDemo.addEventListener('click', () => {
        state.viewMode = 'DEMO';
        syncViewModeUI();
        showToast('DEMO Mode: interactive day-long simulation');
      });
    }

    if (dom.btnLabelsMode) {
      dom.btnLabelsMode.addEventListener('click', () => {
        state.labelsMode =
          state.labelsMode === 'compact'
            ? 'hidden'
            : state.labelsMode === 'hidden'
            ? 'full'
            : 'compact';
        syncLabelsModeUI();
      });
    }

    if (dom.btnHudCompress) {
      dom.btnHudCompress.addEventListener('click', () => {
        state.hudCompressed = !state.hudCompressed;
        syncHudCompressUI();
      });
    }

    if (dom.livePulseStrip) {
      const pillsHtml = (effectiveLivePulse.items || [])
        .map(
          (item) =>
            `<span class="live-pulse-pill tone-${escapeHtml(item.tone || 'muted')}">${escapeHtml(item.label)}: <strong>${escapeHtml(item.value)}</strong></span>`
        )
        .join('');
      dom.livePulseStrip.innerHTML = `<span class="live-pulse-stage">● LIVE &bull; ${escapeHtml(effectiveLivePulse.activityHeadline || effectiveLivePulse.stageLabel)}</span>${pillsHtml}`;
      dom.livePulseStrip.classList.remove('hidden');
    }

    if (dom.selectDemoRole) {
      if (opts.embedded) {
        dom.selectDemoRole.classList.add('hidden');
      } else {
        dom.selectDemoRole.value = state.activeFillRole;
        dom.selectDemoRole.addEventListener('change', () => {
          state.activeFillRole = dom.selectDemoRole.value || 'AGENCY_HEAD';
          renderPhasePills();
          renderRoleFillStrip();
          refreshStationBadgesContent();
          syncUserFillBeacon();
          const scopeForPreview = getRoleFlowScope(state.activeFillRole);
          if (scopeForPreview?.primaryCameraPreset) {
            flyToCameraPreset(scopeForPreview.primaryCameraPreset);
          }
          if (state.drawerOpen) renderInspectorDrawer();
          const guide = getCurrentRoleFillGuide();
          showToast(`Role Fill Perspective: ${guide?.roleLabel || state.activeFillRole}`);
        });
      }
    }

    if (dom.btnToggleAbsent) {
      if (!showAbsentSim) {
        dom.btnToggleAbsent.classList.add('hidden');
      } else {
        dom.btnToggleAbsent.classList.remove('hidden');
        dom.btnToggleAbsent.addEventListener('click', cycleAbsentStaff);
      }
    }

    dom.btnCloseDrawer?.addEventListener('click', closeDrawer);

    dom.scrubber?.addEventListener('input', () => {
      state.minuteOfDay = Number(dom.scrubber.value);
      syncTimelineUI();
    });

    dom.btnCpoModal?.addEventListener('click', openCpoModal);
    dom.btnCloseModal?.addEventListener('click', closeCpoModal);
    dom.cpoModalBackdrop?.addEventListener('click', (event) => {
      if (event.target === dom.cpoModalBackdrop) closeCpoModal();
    });

    dom.btnRunTriage?.addEventListener('click', runEodTriage);
    dom.btnApproveBuild?.addEventListener('click', approveEodBuild);
    dom.btnExportJson?.addEventListener('click', exportCpoBriefJson);
    dom.btnResetPins?.addEventListener('click', resetSamplePins);

    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeunload', destroy);

    if (typeof ResizeObserver !== 'undefined' && dom.appShell) {
      threeCtx.resizeObserver = new ResizeObserver(() => handleResize());
      threeCtx.resizeObserver.observe(dom.appShell);
    }
  }

  // Bootstrap instance
  renderPhasePills();
  renderRoleFillStrip();
  buildStationBadgesDom();
  bindUIEvents();
  syncPlayPauseUI();
  syncShuttersModeUI();
  syncPresetButtonsUI();
  syncLabelsModeUI();
  syncHudCompressUI();
  syncViewModeUI();
  initThreeScene();
  refreshQueueBadge();
  refreshStationBadgesContent();
  syncTimelineUI();

  if (threeCtx.initialized) {
    threeCtx.rafId = window.requestAnimationFrame(animate);
  }

  return { destroy };
}

// Auto-boot standalone ONLY when #canvas-stage already exists in the initial document
if (typeof document !== 'undefined' && document.getElementById('canvas-stage')) {
  const standaloneHost = document.getElementById('app-shell') || document.body;
  mountFlow3dTwin(standaloneHost, { embedded: false });
}
