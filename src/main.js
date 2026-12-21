// ============================================================================
// VITARAN SPA ROUTER & ZERO-TRUST ROLE GUARD
// Routes: /, /billing, /godown, /driver, /accounts, /manager, /logbook, /head, /forms
// ============================================================================
import { api } from './lib/api.js';
import './styles/print.css';
import { initTheme } from './lib/theme.js';
import { ROLE_META, getActiveViewRole, getRoleScopedPaths, userHasRole } from './data/areas.js';

initTheme();
import { renderShell, showToast } from './components/layout.js';
import { consumePendingAnchor } from './components/flowKit.js';
import { maybeAutoStartTour, resumeGuidedTourIfActive, stopGuidedTour } from './components/guidedTour.js';
import { maybeShowTimeRelevantPrompt } from './components/timePromptEngine.js';
import {
  initLiveVersionWatcher,
  isWhatsNewOpen,
  maybeShowWhatsNewPopup,
} from './components/whatsNewModal.js';
import { renderLoginView } from './views/loginView.js';
import { renderHomeView } from './views/homeView.js';
import { renderBillingView } from './views/billingView.js';
import { renderGodownView } from './views/godownView.js';
import { renderDriverView } from './views/driverView.js';
import { renderAccountsView } from './views/accountsView.js';
import { renderManagerView } from './views/managerView.js';
import { renderLogbookView } from './views/logbookView.js';
import { renderAgencyHeadView } from './views/agencyHeadView.js';
import { renderFormsView } from './views/formsView.js';
import { renderTrainingView } from './views/trainingView.js';
import { renderHelpView } from './views/helpView.js';
import { renderExecutiveView } from './views/executiveView.js';
import { renderSuperadminView } from './views/superadminView.js';
import { renderHandoverView } from './views/handoverView.js';
import {
  renderFirstLoginStaffOnboardingView,
  renderForcePasswordChangeView,
} from './views/firstLoginGateView.js';
import {
  renderFirstDeploySetupWizardView,
  renderSetupPendingLockoutView,
} from './views/firstDeploySetupView.js';
import {
  renderAccountsFormatOnboardingView,
  renderDriverVehicleOnboardingView,
  renderGodownStockOnboardingView,
} from './components/firstRunOnboarding.js';

const ROUTE_ACL = {
  '/home': ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'],
  '/superadmin': ['SUPERADMIN'],
  '/setup': ['SUPERADMIN'],
  '/executive': ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'],
  '/head': ['SUPERADMIN', 'AGENCY_HEAD'],
  '/manager': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER'],
  '/handover': ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'],
  '/billing': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'BILLING_CLERK'],
  '/godown': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'GODOWN_KEEPER', 'SHIFT_SUPERVISOR'],
  '/driver': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'DRIVER', 'CO_DRIVER'],
  '/accounts': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'ACCOUNTS'],
  '/logbook': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'DRIVER', 'CO_DRIVER'],
  '/forms': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'],
  '/training': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'],
  '/flow-3d': ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'],
  '/help': ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'],
};

const ROUTE_RENDERERS = {
  '/home': renderHomeView,
  '/superadmin': renderSuperadminView,
  '/setup': async (_root, user, nav) => {
    const cfg = await api.getConfig(user).catch(() => null);
    await renderFirstDeploySetupWizardView(user, cfg, nav);
  },
  '/executive': renderExecutiveView,
  '/head': renderAgencyHeadView,
  '/manager': renderManagerView,
  '/handover': renderHandoverView,
  '/billing': renderBillingView,
  '/godown': renderGodownView,
  '/driver': renderDriverView,
  '/accounts': renderAccountsView,
  '/logbook': renderLogbookView,
  '/forms': renderFormsView,
  '/training': renderTrainingView,
  '/flow-3d': async (root, user, nav) => {
    const { renderFlow3dView } = await import('./views/flow3dView.js');
    return renderFlow3dView(root, user, nav);
  },
  '/help': renderHelpView,
};

let _navSeq = 0;

export function navigate(path) {
  if (window.location.pathname !== path) {
    window.history.pushState({}, '', path);
  }
  renderRoute();
}

export async function renderRoute() {
  const mySeq = ++_navSeq;
  if (api.hasConfigError?.()) {
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `
        <div class="login-shell">
          <div class="login-card-minimal" style="max-width:460px;">
            <div class="login-minimal-brand" style="margin-bottom:14px;">
              <img src="/vitaran-logo.svg" alt="VITARAN Central Distribution Hub Emblem" />
              <h1 style="font-size:20px;">Portal Configuration Error</h1>
              <p>Central Distribution Hub • Operations Portal</p>
            </div>
            <div class="alert-banner CRITICAL" role="alert">
              <div>
                <strong>Fail-Closed Lockout:</strong> Live backend environment configuration is missing or invalid for this deployment. Demo fallback is disabled on non-local origins. Contact System Administration.
              </div>
            </div>
          </div>
        </div>
      `;
    }
    return;
  }

  const path = window.location.pathname || '/';
  const flowParam = String(new URLSearchParams(window.location.search || '').get('flow') || '').toLowerCase();
  if (['morning', 'evening'].includes(flowParam)) {
    try {
      sessionStorage.setItem('vitaran_report_flow_banner', flowParam);
    } catch {
      // ignore
    }
  }
  let user = null;
  try {
    user = await api.getCurrentUser();
  } catch {
    user = null;
  }

  if (!user) {
    stopGuidedTour(false);
    if (typeof document !== 'undefined') {
      document.documentElement.removeAttribute('data-view-role');
    }
    if (path !== '/') {
      window.history.replaceState({}, '', '/');
    }
    renderLoginView(navigate);
    return;
  }

  if (user.must_change_password) {
    renderForcePasswordChangeView(user, navigate);
    return;
  }

  const deployCfg = await api.getConfig(user).catch(() => null);
  if (!api.isDemoMode() && deployCfg && deployCfg.setupCompleted !== true) {
    if (userHasRole(user, ['SUPERADMIN'])) {
      await renderFirstDeploySetupWizardView(user, deployCfg, navigate);
      return;
    }
    renderSetupPendingLockoutView(user, navigate);
    return;
  }

  if (userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']) && !user.staff_roster_verified) {
    const cfg = await api.getConfig().catch(() => null);
    const isAgencyHead = userHasRole(user, ['AGENCY_HEAD']) && !userHasRole(user, ['SUPERADMIN']);
    const delegOn = cfg?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false;
    const supDelegOn = cfg?.onboardingDelegation?.enabled !== false;
    const isSupOnly = !isAgencyHead && !userHasRole(user, ['OPS_MANAGER']) && userHasRole(user, ['SHIFT_SUPERVISOR']);
    if (isAgencyHead || (delegOn && (!isSupOnly || supDelegOn))) {
      await renderFirstLoginStaffOnboardingView(user, navigate);
      return;
    }
  } else if (!user.staff_roster_verified && !userHasRole(user, ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'])) {
    if (userHasRole(user, ['DRIVER', 'CO_DRIVER'])) {
      await renderDriverVehicleOnboardingView(user, navigate);
      return;
    }
    if (userHasRole(user, ['GODOWN_KEEPER'])) {
      await renderGodownStockOnboardingView(user, navigate);
      return;
    }
    if (userHasRole(user, ['ACCOUNTS'])) {
      await renderAccountsFormatOnboardingView(user, navigate);
      return;
    }
  }

  const viewRole = getActiveViewRole(user);
  const scopedPaths = getRoleScopedPaths(viewRole);
  let activeFlowHint = '';
  try {
    activeFlowHint = String(sessionStorage.getItem('vitaran_report_flow_banner') || '').toLowerCase();
  } catch {
    activeFlowHint = '';
  }
  const hasReportFlowLink = ['morning', 'evening'].includes(flowParam || activeFlowHint);
  if (hasReportFlowLink && viewRole === 'OPS_MANAGER') {
    try {
      sessionStorage.setItem('vitaran_mgr_tab', 'stack');
      sessionStorage.setItem('vitaran_mgr_ssub', 'reports');
    } catch {
      // ignore
    }
  } else if (hasReportFlowLink && viewRole === 'SHIFT_SUPERVISOR') {
    try {
      sessionStorage.setItem('vitaran_forms_tab', 'queue');
    } catch {
      // ignore
    }
  }
  const homePath = scopedPaths.includes('/home')
    ? '/home'
    : ROLE_META[viewRole]?.home || scopedPaths[0] || '/home';
  if (path === '/') {
    const landing =
      hasReportFlowLink && viewRole === 'OPS_MANAGER'
        ? '/manager'
        : hasReportFlowLink && viewRole === 'SHIFT_SUPERVISOR'
        ? '/forms'
        : homePath;
    window.history.replaceState({}, '', landing);
    return renderRoute();
  }
  if (path === '/manager' && viewRole === 'SHIFT_SUPERVISOR' && hasReportFlowLink) {
    window.history.replaceState({}, '', '/forms');
    return renderRoute();
  }

  const allowedRoles = ROUTE_ACL[path];
  if (!allowedRoles) {
    showToast(`Unknown route "${path}". Redirected to home.`, 'err');
    if (path !== homePath) {
      window.history.replaceState({}, '', homePath);
      return renderRoute();
    }
  }

  if (!userHasRole(user, allowedRoles || [])) {
    showToast(`Access Denied: ${ROLE_META[viewRole]?.label || viewRole} cannot access ${path}.`, 'err');
    if (path !== homePath) {
      window.history.replaceState({}, '', homePath);
      return renderRoute();
    }
  }

  if (!scopedPaths.includes(path) && path !== homePath && !(path === '/setup' && userHasRole(user, ['SUPERADMIN']))) {
    if (path !== '/home') {
      showToast(`Switch role in the top band to open ${path}.`, 'info');
    }
    window.history.replaceState({}, '', homePath);
    return renderRoute();
  }

  if (typeof window !== 'undefined' && window._vitaranFlow3dDestroy) {
    try {
      window._vitaranFlow3dDestroy();
    } catch {
      // ignore cleanup errors
    }
    window._vitaranFlow3dDestroy = null;
  }

  document.body.classList.remove('print-mode-landscape');
  const loadingSkeletonHtml = `
    <div class="vk-loading-skeleton" aria-busy="true" aria-label="Loading">
      <div class="vk-skel-bar w-60"></div>
      <div class="vk-skel-bar w-40"></div>
      <div class="vk-skel-grid">
        <div class="vk-skel-tile"></div>
        <div class="vk-skel-tile"></div>
        <div class="vk-skel-tile"></div>
      </div>
    </div>
  `;
  try {
    const contentRoot = await renderShell(user, path, loadingSkeletonHtml, navigate);
    if (mySeq !== _navSeq) return;
    const renderer = ROUTE_RENDERERS[path];
    if (renderer && contentRoot) {
      await renderer(contentRoot, user, navigate);
      if (mySeq !== _navSeq) return;
      consumePendingAnchor(contentRoot);
      const resumedTour = resumeGuidedTourIfActive(user, navigate);
      if (!resumedTour && path === '/home') {
        maybeAutoStartTour(user, navigate);
        // Second pop-up: What's New update modal, then time-relevant prompt once closed
        window._vitaranTourEndedUser = user;
        if (!window._vitaranTourEndedBound) {
          window._vitaranTourEndedBound = true;
          window.addEventListener('vitaran:tour-ended', () => {
            setTimeout(() => {
              const u = window._vitaranTourEndedUser;
              if (!u) return;
              const opened = maybeShowWhatsNewPopup(u, navigate);
              if (!opened) {
                maybeShowTimeRelevantPrompt(u, navigate);
              }
            }, 300);
          });
          window.addEventListener('vitaran:whats-new-closed', () => {
            setTimeout(() => {
              if (window._vitaranTourEndedUser) {
                maybeShowTimeRelevantPrompt(window._vitaranTourEndedUser, navigate);
              }
            }, 250);
          });
        }
        setTimeout(() => {
          if (mySeq === _navSeq) {
            const opened = maybeShowWhatsNewPopup(user, navigate);
            if (!opened && !isWhatsNewOpen()) {
              maybeShowTimeRelevantPrompt(user, navigate);
            }
          }
        }, 650);
      } else if (!resumedTour) {
        // Already logged-in users landing directly on any other route see What's New immediately
        setTimeout(() => {
          if (mySeq === _navSeq) {
            maybeShowWhatsNewPopup(user, navigate);
          }
        }, 320);
      }
    }
  } catch (err) {
    console.error('Route render failed:', err);
    const fallbackHost = document.getElementById('vitaran-page-content') || document.getElementById('app');
    if (fallbackHost) {
      const box = document.createElement('div');
      box.className = 'card';
      const title = document.createElement('h2');
      title.textContent = 'Module could not finish loading';
      const p = document.createElement('p');
      p.textContent = err?.message || 'Unexpected error while loading this screen.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.textContent = 'Retry';
      btn.addEventListener('click', () => renderRoute());
      box.append(title, p, btn);
      fallbackHost.replaceChildren(box);
    }
  }
}

window.addEventListener('popstate', renderRoute);
initLiveVersionWatcher();

if (typeof window !== 'undefined') {
  if (window._vitaranSessionPollTimer) clearInterval(window._vitaranSessionPollTimer);
  const checkEvictionSilently = async () => {
    if (window.location.pathname === '/' && !document.querySelector('.app-shell')) return;
    const stillValid = await api.checkActiveSessionSilent().catch(() => true);
    if (!stillValid) {
      window.history.replaceState({}, '', '/');
      renderRoute();
    }
  };
  window._vitaranSessionPollTimer = setInterval(checkEvictionSilently, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkEvictionSilently();
    }
  });
}

renderRoute().finally(() => {
  const splash = document.getElementById('vitaran-splash');
  if (splash) {
    splash.style.pointerEvents = 'none';
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    splash.addEventListener('click', () => splash.classList.add('done'), { once: true });
    setTimeout(() => splash.classList.add('done'), reduced ? 60 : 180);
  }
});
