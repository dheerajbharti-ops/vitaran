// ============================================================================
// CRYPTOGRAPHY (SHA-256), IST TIMEZONE FORMATTERS, DEVICE ID & CSV UTILS
// ============================================================================

export function getIstToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return parts; // YYYY-MM-DD in IST
}

export function getIstDateOffset(daysDelta) {
  const d = new Date(Date.now() + daysDelta * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function parseIsoDateStrict(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const s = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return s;
}

export function getIstMonthRange(monthKey) {
  if (typeof monthKey !== 'string') return null;
  const s = monthKey.trim();
  if (!/^\d{4}-\d{2}$/.test(s)) return null;
  const [yrStr, moStr] = s.split('-');
  const yr = Number(yrStr);
  const mo = Number(moStr);
  if (mo < 1 || mo > 12) return null;
  const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
  const lastDay = String(daysInMonth).padStart(2, '0');
  return {
    startDate: `${yrStr}-${moStr}-01`,
    endDate: `${yrStr}-${moStr}-${lastDay}`,
    daysInMonth,
  };
}

export function formatIstDateTime(isoOrDate) {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' || typeof isoOrDate === 'number' ? new Date(isoOrDate) : isoOrDate;
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return escapeHtml(String(isoOrDate));
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d) + ' IST'
  );
}

export function formatIstDate(dateStr) {
  if (!dateStr) return '—';
  const raw = String(dateStr);
  const d = new Date(raw.length === 10 ? `${raw}T00:00:00+05:30` : raw);
  if (Number.isNaN(d.getTime())) return escapeHtml(raw);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function daysUntil(dateStr) {
  const iso = parseIsoDateStrict(dateStr);
  if (!iso) return null;
  const target = new Date(`${iso}T00:00:00+05:30`);
  const today = new Date(`${getIstToday()}T00:00:00+05:30`);
  if (Number.isNaN(target.getTime()) || Number.isNaN(today.getTime())) return null;
  return Math.round((target - today) / 86400000);
}

export function randomDigits(length = 6) {
  const len = Math.max(1, Math.min(64, Math.floor(Number(length) || 6)));
  const max = Math.floor(0x100000000 / 10) * 10;
  const buf = new Uint32Array(1);
  let out = '';
  while (out.length < len) {
    crypto.getRandomValues(buf);
    if (buf[0] < max) {
      out += String(buf[0] % 10);
    }
  }
  return out;
}

export function randomTokenHex(byteLength = 16) {
  const len = Math.max(1, Math.min(256, Math.floor(Number(byteLength) || 16)));
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(payload) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export function getDeviceId() {
  const key = 'vitaran_device_id_v1';
  let id = localStorage.getItem(key);
  if (!id) {
    const rand = randomTokenHex(4).toUpperCase();
    id = `DEV-${rand}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
    localStorage.setItem(key, id);
  }
  return id;
}

let _activeDownloadActor = null;

export function setActiveDownloadActor(user) {
  _activeDownloadActor = user || null;
}

export function downloadCsv(filename, rows, actorUser = null) {
  const eff = actorUser || _activeDownloadActor;
  if (!eff) {
    throw new Error('Authentication required for Download / CSV Export.');
  }
  const active = Array.isArray(eff.active_roles) && eff.active_roles.length ? eff.active_roles : [eff.role];
  if (!active.some((r) => ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'].includes(r))) {
    throw new Error('Download / CSV Export is restricted to operational leadership (Supervisor, Manager, Agency Head, Platform Admin).');
  }
  if (!rows || !rows.length) return;
  const safeName =
    String(filename || 'export.csv')
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .replace(/^\.+/, '') || 'export.csv';
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[\t\r\n ]*[=+\-@]|^[\t\r\n]/.test(s)) {
      s = `'${s}`;
    }
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName.endsWith('.csv') ? safeName : `${safeName}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeImageSrc(url) {
  if (typeof url !== 'string') return '';
  const s = url.trim();
  if (!s || /[\s"'<>`\\]/.test(s)) return '';
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  if (/^\/logos\/(concept-1|concept-2|concept-3)\.png$/.test(s)) {
    return s;
  }
  if (s.startsWith('blob:')) {
    try {
      const u = new URL(s);
      if (u.protocol !== 'blob:') return '';
      if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
        return u.origin === window.location.origin ? s : '';
      }
      return u.origin && u.origin !== 'null' ? s : '';
    } catch {
      return '';
    }
  }
  if (/^https:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (u.protocol !== 'https:') return '';
      if (/[\s"'<>`\\]/.test(u.href)) return '';
      const hostOk =
        /^[a-z0-9-]+(\.[a-z0-9-]+)*\.supabase\.co$/i.test(u.hostname) ||
        (typeof window !== 'undefined' && window.location?.origin === u.origin);
      return hostOk ? u.href : '';
    } catch {
      return '';
    }
  }
  return '';
}

export function sanitizeSafeUrl(url) {
  if (typeof url !== 'string') return '';
  const s = url.trim();
  if (!s || /[\s"<>`\\]/.test(s)) return '';
  if (/^data:text\/plain;base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  if (/^data:text\/plain;charset=utf-8,[A-Za-z0-9%._~!'()*+\-:@/?,;=&$]+$/i.test(s)) {
    return s;
  }
  if (/^https:\/\//i.test(s) && !s.includes("'")) {
    try {
      const u = new URL(s);
      if (u.protocol !== 'https:') return '';
      if (/[\s"'<>`\\]/.test(u.href)) return '';
      return u.href;
    } catch {
      return '';
    }
  }
  return '';
}

export function sanitizePrintableHtml(rawHtml) {
  if (typeof rawHtml !== 'string') return '';
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';
  const bounded = trimmed.slice(0, 200000);

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(bounded, 'text/html');
      const blockedTags = new Set([
        'SCRIPT',
        'IFRAME',
        'OBJECT',
        'EMBED',
        'LINK',
        'META',
        'BASE',
        'FORM',
        'INPUT',
        'BUTTON',
        'TEXTAREA',
        'SELECT',
        'AUDIO',
        'VIDEO',
        'SOURCE',
        'TEMPLATE',
        'NOSCRIPT',
        'ANIMATE',
        'SET',
        'USE',
        'FOREIGNOBJECT',
      ]);
      Array.from(doc.body.querySelectorAll('*')).forEach((el) => {
        const tag = String(el.tagName || '').toUpperCase();
        if (blockedTags.has(tag)) {
          el.remove();
          return;
        }
        if (tag === 'STYLE') {
          const cssNorm = String(el.textContent || '')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/[\u0000-\u0020]+/g, '');
          if (/@import|@\\69|expression\s*\(|javascript:|url\s*\(/i.test(cssNorm)) {
            el.remove();
            return;
          }
        }
        Array.from(el.attributes || []).forEach((attr) => {
          const name = String(attr.name || '').toLowerCase();
          const val = String(attr.value || '');
          const valCompact = val.replace(/[\u0000-\u0020]+/g, '');
          if (name.startsWith('on') || name === 'srcdoc' || name === 'xlink:href') {
            el.removeAttribute(attr.name);
          } else if (name === 'src') {
            const safeSrc = sanitizeImageSrc(val);
            if (!safeSrc) el.removeAttribute('src');
            else el.setAttribute('src', safeSrc);
          } else if (name === 'href') {
            const safeHref = sanitizeSafeUrl(val);
            if (!safeHref) el.removeAttribute('href');
            else el.setAttribute('href', safeHref);
          } else if (name === 'style') {
            const styleNorm = val.replace(/\/\*[\s\S]*?\*\//g, '').replace(/[\u0000-\u0020]+/g, '');
            if (/expression\(|javascript:|vbscript:|url\(/i.test(styleNorm)) {
              el.removeAttribute('style');
            }
          } else if (/^(javascript|vbscript|data:text\/html|data:image\/svg\+xml):/i.test(valCompact)) {
            el.removeAttribute(attr.name);
          }
        });
      });
      return doc.body.innerHTML.trim();
    } catch {
      // fall through to strict string sanitizer below
    }
  }

  return bounded
    .replace(/<\s*(script|iframe|object|embed|meta|base|link|form|noscript|template|audio|video|foreignobject)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|meta|base|link|form|input|button|textarea|select|source|audio|video|animate|set|use|foreignobject)[^>]*\/?>/gi, '')
    .replace(/<\s*style[^>]*>[\s\S]*?(@import|expression\s*\(|javascript:|url\s*\()[\s\S]*?<\s*\/\s*style\s*>/gi, '')
    .replace(/(?:^|[\s/])on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ' ')
    .replace(/(?:^|[\s/])(srcdoc|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ' ')
    .replace(/(?:javascript|vbscript|data\s*:\s*(?:text\/html|image\/svg\+xml)|java&#[^;]*;script)\s*(?::|&#58;)/gi, 'blocked:')
    .trim();
}

export function validateDocUpload(file, maxBytes = 5 * 1024 * 1024) {
  if (!file || typeof file !== 'object') {
    throw new Error('No document file selected.');
  }
  const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  const mime = String(file.type || '').toLowerCase();
  if (!allowed.includes(mime)) {
    throw new Error('Only PDF, JPEG, PNG, or WebP files are allowed.');
  }
  const size = Number(file.size || 0);
  if (size <= 0 || size > maxBytes) {
    throw new Error(`Document file size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  return true;
}

export function formatInr(amount) {
  const n = Number(amount || 0);
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function getIstNowParts() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return { hour, minute, totalMinutes: hour * 60 + minute, hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` };
}

export function getManagerReportAlertStatus(reportsToday = []) {
  const list = Array.isArray(reportsToday) ? reportsToday : [];
  const morningReport = list.find((r) => r.report_type === 'MORNING') || null;
  const eveningReport = list.find((r) => r.report_type === 'EVENING') || null;
  const now = getIstNowParts();
  const morningOverdue = !morningReport && now.totalMinutes >= 10 * 60 + 30;
  const eveningOverdue = !eveningReport && now.totalMinutes >= 17 * 60 + 30;
  return {
    nowIst: now.hhmm,
    morningSubmitted: Boolean(morningReport),
    eveningSubmitted: Boolean(eveningReport),
    morningReport,
    eveningReport,
    morningOverdue,
    eveningOverdue,
  };
}

export function validateStrongPassword(pw, mobileNo = '') {
  const s = String(pw || '');
  const trimmedMobile = String(mobileNo || '').trim();
  const checks = {
    length: s.length >= 8,
    upper: /[A-Z]/.test(s),
    lower: /[a-z]/.test(s),
    number: /[0-9]/.test(s),
    specialAllowed: /^[A-Za-z0-9!@#$%^&*()_+\-=[\]{};:'",.<>/?\\|`~]+$/.test(s),
    notDefault: s !== '123456' && (!trimmedMobile || s !== trimmedMobile),
  };
  if (!checks.length) {
    return { valid: false, error: 'Password must be at least 8 characters long.', checks };
  }
  if (!checks.upper || !checks.lower || !checks.number) {
    return {
      valid: false,
      error: 'Password must include uppercase (A-Z), lowercase (a-z), and number (0-9). Special characters are permitted.',
      checks,
    };
  }
  if (!checks.specialAllowed) {
    return { valid: false, error: 'Password cannot contain spaces or unsupported control characters.', checks };
  }
  if (!checks.notDefault) {
    return { valid: false, error: 'Cannot reuse the agency default password or your mobile number.', checks };
  }
  return { valid: true, checks };
}
