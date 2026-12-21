// ============================================================================
// VITARAN "WHAT'S NEW" RELEASE POPUP + ALREADY-LOGGED-IN VERSION WATCHER
// Shows once per user per release on next login OR immediately for active users.
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META, getActiveViewRole } from '../data/areas.js';
import { escapeHtml } from '../lib/crypto.js';

export const CURRENT_RELEASE_VERSION = '2026.12.09-r4';
export const WHATS_NEW_STORAGE_PREFIX = 'vitaran_whats_new_seen_v1:';

const OPS_PRACTICE_ROLES = new Set([
  'BILLING_CLERK',
  'ACCOUNTS',
  'GODOWN_KEEPER',
  'DRIVER',
  'CO_DRIVER',
  'MECHANIC',
  'SHIFT_SUPERVISOR',
  'OPS_MANAGER',
]);

const LEADERSHIP_OVERSIGHT_ROLES = new Set(['OPS_MANAGER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD']);
const EXEC_ROLES = new Set(['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);

export function getReleaseUpdatesForRole(viewRole) {
  const role = String(viewRole || '').trim();
  const items = [
    {
      badge: 'NEW',
      title: 'Live 3D Play Operational Map',
      detail:
        'Tap "3D Play" on the top bar anytime. LIVE shows only active flows & real trips right now; DEMO walks through the full day with 7 distinct role characters.',
    },
    {
      badge: 'MOBILE',
      title: 'Decluttered Phone View',
      detail:
        'Cleaner single-row phone header, swipeable 3D bottom timeline & fill bar, and unobstructed 3D scene by default on smaller screens.',
    },
  ];

  if (OPS_PRACTICE_ROLES.has(role)) {
    items.unshift({
      badge: 'FILL GUIDE',
      title: 'Practice Fill via Highlighted Menu',
      detail:
        'Open 3D Play and tap "Practice Fill via Menu" (or any "Where You Must Fill" step) to see the exact menu highlighted and run a safe dummy fill walkthrough without touching live records.',
    });
  }

  if (LEADERSHIP_OVERSIGHT_ROLES.has(role)) {
    items.push({
      badge: 'COMPLIANCE',
      title: '6-Dept Zero-Vacancy Cover & Agency Head Buzz',
      detail:
        'Ensures every department has active primary, handover, or forced secondary cover before reports go through, with 1-tap Agency Head Reminder Buzz & rank-scoped staff name editing.',
    });
  }

  if (EXEC_ROLES.has(role)) {
    items.push({
      badge: 'BOARDROOM',
      title: 'Read-Only Executive 3D Visibility',
      detail:
        'Tap "3D Play" from the Boardroom top bar to see current operational status at a glance (zero edits, zero staff phone PII) and tap "Boardroom" to return.',
    });
  }

  return items;
}

function getSeenStorageKey(userId) {
  return `${WHATS_NEW_STORAGE_PREFIX}${String(userId || 'anon')}:${CURRENT_RELEASE_VERSION}`;
}

export function hasSeenWhatsNew(userId) {
  if (!userId) return true;
  try {
    return localStorage.getItem(getSeenStorageKey(userId)) === '1';
  } catch {
    return false;
  }
}

export function markWhatsNewSeen(userId) {
  if (!userId) return;
  try {
    localStorage.setItem(getSeenStorageKey(userId), '1');
  } catch {
    // ignore storage errors
  }
}

export function isWhatsNewOpen() {
  return typeof document !== 'undefined' && Boolean(document.getElementById('vitaran-whats-new-backdrop'));
}

export function maybeShowWhatsNewPopup(user, onNavigate, { force = false } = {}) {
  if (typeof document === 'undefined' || !user?.user_id) return false;
  if (!force && hasSeenWhatsNew(user.user_id)) return false;

  // Never collide with any open modal or active guided tour / practice walkthrough
  if (
    document.getElementById('vitaran-modal-backdrop') ||
    document.getElementById('vitaran-whats-new-backdrop') ||
    document.getElementById('vitaran-tour-root')
  ) {
    return false;
  }

  const viewRole = getActiveViewRole(user);
  const roleLabel =
    viewRole === 'SUPERADMIN' ? 'Platform Admin' : ROLE_META[viewRole]?.short || ROLE_META[viewRole]?.label || viewRole;
  const items = getReleaseUpdatesForRole(viewRole);
  const canOpen3d = true;

  const backdrop = document.createElement('div');
  backdrop.id = 'vitaran-whats-new-backdrop';
  backdrop.className = 'vn-backdrop no-print';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'vn-modal-title');

  backdrop.innerHTML = `
    <div class="vn-modal">
      <div class="vn-head">
        <div>
          <span class="vn-eyebrow">NEW UPDATE &middot; 09 DEC 2026</span>
          <h2 class="vn-title" id="vn-modal-title">What&rsquo;s New on Vitaran</h2>
        </div>
        <span class="vn-role-pill">${escapeHtml(roleLabel)}</span>
      </div>
      <div class="vn-list">
        ${items
          .map(
            (it) => `
          <div class="vn-item">
            <span class="vn-item-badge">${escapeHtml(it.badge)}</span>
            <div class="vn-item-body">
              <div class="vn-item-title">${escapeHtml(it.title)}</div>
              <div class="vn-item-detail">${escapeHtml(it.detail)}</div>
            </div>
          </div>`
          )
          .join('')}
      </div>
      <div class="vn-actions">
        ${
          canOpen3d
            ? `<button type="button" class="btn btn-outline btn-sm" id="vn-btn-try-3d">Try 3D Play Now &rarr;</button>`
            : ''
        }
        <button type="button" class="btn btn-primary btn-sm" id="vn-btn-got-it">Got It</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const closePopup = (navigateTo3d = false) => {
    markWhatsNewSeen(user.user_id);
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    try {
      window.dispatchEvent(new CustomEvent('vitaran:whats-new-closed'));
    } catch {
      // ignore
    }
    if (navigateTo3d && typeof onNavigate === 'function') {
      onNavigate('/flow-3d');
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closePopup(false);
    }
  };
  document.addEventListener('keydown', onKeyDown);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePopup(false);
  });
  backdrop.querySelector('#vn-btn-got-it')?.addEventListener('click', () => closePopup(false));
  backdrop.querySelector('#vn-btn-try-3d')?.addEventListener('click', () => closePopup(true));

  return true;
}

let _watcherBound = false;
let _lastVersionCheckAt = 0;

function extractLoadedMainScriptSrc() {
  if (typeof document === 'undefined') return null;
  const scripts = Array.from(document.querySelectorAll('script[type="module"][src]'));
  const mainScript = scripts.find((s) => /\/assets\/index-[^"]+\.js/.test(s.getAttribute('src') || ''));
  return mainScript ? mainScript.getAttribute('src') : null;
}

function showUpdateReloadBanner() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('vitaran-update-reload-bar')) return;

  const bar = document.createElement('div');
  bar.id = 'vitaran-update-reload-bar';
  bar.className = 'vn-reload-bar no-print';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `
    <span>New Vitaran update is ready. Refresh to load the latest view &amp; What&rsquo;s New notes.</span>
    <div class="vn-reload-actions">
      <button type="button" class="btn btn-sm btn-primary" id="vn-reload-now">Refresh Now</button>
      <button type="button" class="btn btn-sm btn-ghost" id="vn-reload-dismiss">&times;</button>
    </div>
  `;
  document.body.appendChild(bar);

  bar.querySelector('#vn-reload-now')?.addEventListener('click', () => {
    window.location.reload();
  });
  bar.querySelector('#vn-reload-dismiss')?.addEventListener('click', () => {
    bar.remove();
  });
}

export function initLiveVersionWatcher() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || _watcherBound) return;
  if (api.isDemoMode?.()) return;
  _watcherBound = true;

  const currentSrc = extractLoadedMainScriptSrc();
  if (!currentSrc) return;

  const checkLatest = async () => {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - _lastVersionCheckAt < 180000) return;
    _lastVersionCheckAt = now;

    try {
      const resp = await fetch('/index.html', { cache: 'no-store' });
      if (!resp.ok) return;
      const html = await resp.text();
      const m = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/);
      if (m && m[0] && m[0] !== currentSrc) {
        showUpdateReloadBanner();
      }
    } catch {
      // ignore offline check failures
    }
  };

  document.addEventListener('visibilitychange', checkLatest);
}
