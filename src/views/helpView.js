// ============================================================================
// /help & EMBEDDABLE VISUAL HELP WIDGET (TRILINGUAL: EN | हिंदी | ಕನ್ನಡ)
// Zero-trust role scoping:
//   - Manager, Agency Head, Supervisor, Exec/Superadmin -> switch all roles
//   - Multi-role Operational Staff -> switch only between their assigned active roles
//   - Single-role Operational Staff -> strictly locked to their own role workflow
// Always uses "Supervisor" / "सुपरवाइजर" / "ಸೂಪರ್‌ವೈಸರ್" for SHIFT_SUPERVISOR.
// ============================================================================
import { VISUAL_HELP_SPEC, HELP_UI_LABELS, normalizeHelpLang, resolveHelpRoleKey } from '../data/visualHelpData.js';
import {
  renderStreamOverviewSvg,
  renderRoleFlowSvg,
  renderRulesStripHtml,
  buildVisualHelpPrintHtml,
  renderVisualHelpIcon,
} from '../components/visualHelpSvg.js';
import { canSendToSupervisorPrint, getUserActiveRoles, userHasRole } from '../data/areas.js';
import { escapeHtml } from '../lib/crypto.js';
import { getLang, setLang } from '../lib/i18n.js';
import { openAppImprovementIdeasModal, printBtnLabel, triggerPrint } from '../components/layout.js';
import { startGuidedTour } from '../components/guidedTour.js';
import { setTopbarTitle } from '../components/flowKit.js';
import { icon } from '../components/icons.js';
import { api } from '../lib/api.js';

const ALL_HELP_ROLES = Object.keys(VISUAL_HELP_SPEC.roles);
const COMMAND_OR_OVERSIGHT_ROLES = [
  'OPS_MANAGER',
  'AGENCY_HEAD',
  'SUPERADMIN',
  'SHIFT_SUPERVISOR',
  'EXECUTIVE_DIRECTOR',
  'BOARD_CHAIR',
];

const WIDGET_SCOPED_CSS = `
  <style>
    .vh-wrap { display: flex; flex-direction: column; gap: 14px; }
    .vh-head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .vh-role-pills { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .vh-role-pill {
      min-height: 34px; padding: 5px 12px; border-radius: 999px;
      border: 1.5px solid var(--slate-200); background: var(--surface-solid);
      color: var(--slate-700); font-size: 12.5px; font-weight: 700;
      font-family: inherit; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
    }
    .vh-role-pill.active {
      background: var(--apple-blue); border-color: var(--apple-blue); color: #fff;
    }
    .vh-mobile-steps { display: none; }
    @media (max-width: 560px) {
      .vh-mobile-steps {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(136px, 1fr));
        gap: 8px;
        margin-top: 10px;
      }
    }
    @media print {
      .vh-mobile-steps { display: none !important; }
    }
  </style>
`;

function computeAllowedHelpRoles(user, requestedRoleKey) {
  if (!user) {
    if (requestedRoleKey && VISUAL_HELP_SPEC.roles[resolveHelpRoleKey(requestedRoleKey)]) {
      return [resolveHelpRoleKey(requestedRoleKey)];
    }
    return ALL_HELP_ROLES;
  }

  if (userHasRole(user, COMMAND_OR_OVERSIGHT_ROLES)) {
    return ALL_HELP_ROLES;
  }

  const active = getUserActiveRoles(user);
  const mapped = Array.from(new Set(active.map((r) => resolveHelpRoleKey(r)).filter((r) => Boolean(VISUAL_HELP_SPEC.roles[r]))));
  return mapped.length ? mapped : ['DRIVER'];
}

function resolveInitialRole(user, requestedRoleKey, allowedRoles) {
  if (requestedRoleKey) {
    const reqResolved = resolveHelpRoleKey(requestedRoleKey);
    if (allowedRoles.includes(reqResolved)) return reqResolved;
  }
  if (user?.role) {
    const userResolved = resolveHelpRoleKey(user.role);
    if (allowedRoles.includes(userResolved)) return userResolved;
  }
  return allowedRoles[0] || 'DRIVER';
}

function renderMobileOverviewSupplement(lang) {
  const ov = VISUAL_HELP_SPEC.overview;
  const lanes = [
    { lane: ov.streamA, border: 'var(--amber-500)', fg: 'var(--amber-800)', bg: 'var(--amber-100)' },
    { lane: ov.streamB, border: 'var(--apple-blue)', fg: 'var(--apple-blue)', bg: 'var(--navy-100)' },
    { lane: ov.signOff, border: 'var(--green-600)', fg: 'var(--green-700)', bg: 'var(--green-100)' },
  ];
  return `
    <div class="vh-mobile-steps no-print" style="grid-template-columns:1fr;">
      ${lanes
        .map(({ lane, border, fg, bg }) => {
          const title = lane.title[lang] || lane.title.en;
          const chips = (lane.steps || [])
            .map((st, idx) => {
              const lbl = st.label[lang] || st.label.en;
              const badge = st.badge ? st.badge[lang] || st.badge.en : '';
              return `
                <span style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:8px;background:var(--surface-solid);border:1px solid ${escapeHtml(border)};font-size:12px;font-weight:700;color:var(--slate-900);">
                  ${renderVisualHelpIcon(st.icon, 14, fg)}
                  <span>${escapeHtml(lbl)}</span>
                  ${badge ? `<span style="padding:1px 5px;border-radius:999px;background:#dc2626;color:#fff;font-size:10.5px;">${escapeHtml(badge)}</span>` : ''}
                  ${idx < lane.steps.length - 1 ? `<span style="color:${escapeHtml(fg)};font-weight:900;">→</span>` : ''}
                </span>
              `;
            })
            .join('');
          return `
            <div style="padding:8px 10px;border-radius:10px;border:1.5px solid ${escapeHtml(border)};background:var(--surface-solid);">
              <div style="display:inline-block;padding:2px 8px;border-radius:999px;background:${escapeHtml(bg)};color:${escapeHtml(fg)};font-size:12px;font-weight:800;margin-bottom:6px;">${escapeHtml(title)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;">${chips}</div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

/**
 * Embeddable Trilingual Visual Help Widget for /training ("Authorized Job Guide") or /help.
 * Returns { html, bind(container) }.
 */
export function renderVisualHelpWidget({
  user = null,
  roleKey = null,
  lang = null,
  compact = false,
  config = null,
  onNavigate = null,
} = {}) {
  const allowedRoles = computeAllowedHelpRoles(user, roleKey);
  const canSwitchRoles = allowedRoles.length > 1;

  const state = {
    lang: normalizeHelpLang(lang || getLang()),
    role: resolveInitialRole(user, roleKey, allowedRoles),
    tab: 'role',
    config,
  };

  const renderLangPills = () => {
    const langs = [
      ['en', 'EN'],
      ['hi', 'हिंदी'],
      ['kn', 'ಕನ್ನಡ'],
    ];
    return `
      <div class="lang-switch" role="group" aria-label="Language">
        ${langs
          .map(
            ([code, label]) =>
              `<button type="button" class="lang-pill ${state.lang === code ? 'active' : ''}" data-vh-lang="${escapeHtml(code)}">${escapeHtml(label)}</button>`
          )
          .join('')}
      </div>
    `;
  };

  const renderMarkup = () => {
    const l = normalizeHelpLang(state.lang);
    const ui = HELP_UI_LABELS[l] || HELP_UI_LABELS.en;
    const roleSpec = VISUAL_HELP_SPEC.roles[state.role] || VISUAL_HELP_SPEC.roles.DRIVER;
    const roleLabel = roleSpec.label[l] || roleSpec.label.en;
    if (!compact) {
      setTopbarTitle(
        state.tab === 'overview'
          ? 'Quick Help · End-to-End Stream'
          : `Quick Help · ${roleLabel}`
      );
    }

    const roleSelectorHtml = canSwitchRoles
      ? `
        <div class="vh-role-pills" role="group" aria-label="${escapeHtml(ui.roleSwitchLabel)}">
          <span style="font-size:12px;font-weight:700;color:var(--slate-600);margin-right:2px;">${escapeHtml(ui.roleSwitchLabel)}:</span>
          ${allowedRoles
            .map((rk) => {
              const rSpec = VISUAL_HELP_SPEC.roles[rk];
              if (!rSpec) return '';
              const rLbl = rSpec.label[l] || rSpec.label.en;
              return `<button type="button" class="vh-role-pill ${state.role === rk ? 'active' : ''}" data-vh-role="${escapeHtml(rk)}">${escapeHtml(rLbl)}</button>`;
            })
            .join('')}
        </div>
      `
      : `
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="badge badge-navy">${escapeHtml(roleLabel)}</span>
          <span style="font-size:12px;color:var(--slate-600);">${escapeHtml(ui.scopeLockedNote)}</span>
        </div>
      `;

    const outerTagOpen = compact ? '<div class="drawer-card vh-wrap">' : '<div class="card vh-wrap">';
    const outerTagClose = '</div>';

    return `
      ${WIDGET_SCOPED_CSS}
      ${outerTagOpen}
        <div class="card-header" style="margin-bottom:2px;">
          <div>
            <h2 class="card-title" style="${compact ? 'font-size:15px;' : ''}">
              ${icon('book', compact ? 17 : 19)}
              <span>${escapeHtml(ui.title)}</span>
            </h2>
            <p class="card-subtitle">${escapeHtml(ui.subtitle)}</p>
          </div>
          <div class="vh-head-actions no-print">
            ${renderLangPills()}
            ${
              user && typeof onNavigate === 'function'
                ? `<button type="button" class="btn btn-primary btn-sm" id="btn-help-start-tour">
                    ${icon('helpCircle', 15)} <span>How does this work?</span>
                  </button>
                  ${
                    !userHasRole(user, ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'])
                      ? `<button type="button" class="btn btn-outline btn-sm" id="btn-help-open-flow3d">
                          ${icon('globe', 15)} <span>3D Operations Flow</span>
                        </button>`
                      : ''
                  }
                  <button type="button" class="btn btn-outline btn-sm" id="btn-help-feedback">
                    ${icon('mic', 15)} <span>Improve App: Give Feedback</span>
                  </button>`
                : ''
            }
            ${
              canSendToSupervisorPrint(user)
                ? `<button type="button" class="btn btn-outline btn-sm" id="btn-help-print-a4">
                    ${icon('printer', 15)} <span>${escapeHtml(printBtnLabel(user, ui.printBtn, 'Send Guide to Supervisor Print'))}</span>
                  </button>`
                : ''
            }
            ${
              compact && typeof onNavigate === 'function'
                ? `<button type="button" class="btn btn-primary btn-sm" data-vh-open-full="1">
                    ${icon('eye', 15)} <span>${escapeHtml(ui.openFullHelp)}</span>
                  </button>`
                : ''
            }
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div class="tabs no-print" role="tablist">
            <button type="button" role="tab" aria-selected="${state.tab === 'role' ? 'true' : 'false'}" class="tab-btn ${state.tab === 'role' ? 'active' : ''}" data-vh-tab="role">
              ${icon('user', 15)} <span>${escapeHtml(ui.myRoleTab)}</span>
            </button>
            <button type="button" role="tab" aria-selected="${state.tab === 'overview' ? 'true' : 'false'}" class="tab-btn ${state.tab === 'overview' ? 'active' : ''}" data-vh-tab="overview">
              ${icon('dashboard', 15)} <span>${escapeHtml(ui.streamOverviewTab)}</span>
            </button>
          </div>
          ${state.tab === 'role' ? roleSelectorHtml : ''}
        </div>

        <div>
          ${
            state.tab === 'role'
              ? renderRoleFlowSvg(state.role, l)
              : `${renderStreamOverviewSvg(l)}${renderMobileOverviewSupplement(l)}`
          }
        </div>

        <div style="padding-top:4px;border-top:1px solid var(--slate-200);">
          <div style="font-size:13.5px;font-weight:800;color:var(--slate-900);margin-bottom:8px;display:flex;align-items:center;gap:6px;">
            ${icon('shield', 16)} <span>${escapeHtml(ui.rulesHeading)}</span>
          </div>
          ${renderRulesStripHtml(l)}
        </div>
      ${outerTagClose}
    `;
  };

  const bind = (container) => {
    if (!container) return;

    container.querySelectorAll('[data-vh-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLang = normalizeHelpLang(btn.getAttribute('data-vh-lang'));
        setLang(nextLang);
        state.lang = nextLang;
        document.querySelectorAll('.lang-pill[data-set-lang]').forEach((el) => {
          el.classList.toggle('active', el.getAttribute('data-set-lang') === nextLang);
        });
        container.innerHTML = renderMarkup();
        bind(container);
      });
    });

    container.querySelectorAll('[data-vh-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-vh-tab');
        state.tab = nextTab === 'overview' ? 'overview' : 'role';
        container.innerHTML = renderMarkup();
        bind(container);
      });
    });

    container.querySelectorAll('[data-vh-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRole = btn.getAttribute('data-vh-role');
        if (!allowedRoles.includes(nextRole)) return;
        state.role = nextRole;
        container.innerHTML = renderMarkup();
        bind(container);
      });
    });

    container.querySelector('#btn-help-start-tour')?.addEventListener('click', () => {
      if (user && typeof onNavigate === 'function') {
        startGuidedTour(user, onNavigate, { force: true });
      }
    });

    container.querySelector('#btn-help-open-flow3d')?.addEventListener('click', () => {
      if (typeof onNavigate === 'function') {
        onNavigate('/flow-3d');
      }
    });

    container.querySelector('#btn-help-feedback')?.addEventListener('click', () => {
      if (user) openAppImprovementIdeasModal(user);
    });

    container.querySelector('#btn-help-print-a4')?.addEventListener('click', async () => {
      if (!state.config) {
        state.config = await api.getConfig().catch(() => null);
      }
      const printHtml = buildVisualHelpPrintHtml(state.config, state.role, state.lang);
      triggerPrint(false, printHtml, user, {
        doc_key: `VISUAL_HELP:${state.role}:${state.lang}`,
        doc_type: 'TRAINING_GUIDE',
        doc_title: `Visual Quick-Help Guide (${state.role} • ${state.lang.toUpperCase()})`,
        folder_ref: 'Staff Quick-Reference Binder',
      });
    });

    container.querySelector('[data-vh-open-full]')?.addEventListener('click', () => {
      if (typeof onNavigate === 'function') {
        onNavigate('/help');
      }
    });
  };

  return {
    html: renderMarkup(),
    bind,
  };
}

/**
 * Full-page Visual Quick-Help Guide view (/help).
 */
export async function renderHelpView(root, user, onNavigate) {
  const config = await api.getConfig().catch(() => null);
  const widget = renderVisualHelpWidget({
    user,
    lang: getLang(),
    compact: false,
    config,
    onNavigate,
  });
  root.innerHTML = widget.html;
  widget.bind(root);
}
