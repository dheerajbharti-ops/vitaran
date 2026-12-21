// ============================================================================
// CSP-SAFE PURE INLINE SVG RENDERERS & A4 VISUAL PRINT BUILDER FOR VITARAN
// Zero inline event handlers; every dynamic/translated string escaped via escapeHtml().
// Responsive viewBox diagrams fit 360px mobile portrait AND A4 print.
// Always uses "Supervisor" / "सुपरवाइजर" / "ಸೂಪರ್‌ವೈಸರ್" for SHIFT_SUPERVISOR.
// ============================================================================
import { escapeHtml, formatIstDate, getIstToday } from '../lib/crypto.js';
import {
  HELP_UI_LABELS,
  VISUAL_HELP_SPEC,
  normalizeHelpLang,
  resolveHelpRoleKey,
} from '../data/visualHelpData.js';
import { vitaranPrintEmblemSvg } from './icons.js';

const VECTOR_ICON_INNER = {
  warehouse:
    '<path d="M22 9 12 4 2 9v11a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1V9Z"/><path d="M6 21v-8h12v8"/><path d="M9 16h6"/><path d="M9 13h6"/>',
  cylinder:
    '<rect x="7" y="7" width="10" height="14" rx="4"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M12 4V2"/><path d="M7 13h10"/>',
  truck:
    '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.3a4 4 0 0 0-1.2-2.8L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  returnCyl:
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><rect x="9.5" y="9" width="5" height="8" rx="2"/>',
  shieldCheck:
    '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  qrPos:
    '<rect x="5" y="2" width="14" height="20" rx="2"/><rect x="8" y="5" width="8" height="5" rx="1"/><path d="M9 14h2"/><path d="M13 14h2"/><path d="M9 18h6"/>',
  receipt:
    '<path d="M5 2v20l2.5-1.5L10 22l2-1.5L14 22l2.5-1.5L19 22V2l-2.5 1.5L14 2l-2 1.5L10 2 7.5 3.5Z"/><path d="M8.5 8h7"/><path d="M8.5 12h7"/><path d="M8.5 16h4"/>',
  calculator:
    '<rect x="4" y="2" width="16" height="20" rx="2"/><rect x="7.5" y="5" width="9" height="4" rx="1"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/>',
  bankCheck:
    '<path d="M3 10h18"/><path d="M4 10 12 4l8 6"/><path d="M6 10v8"/><path d="M10 10v8"/><path d="M14 10v8"/><path d="M18 10v8"/><path d="M3 20h18"/>',
  checkCircle:
    '<circle cx="12" cy="12" r="9.5"/><path d="m8.5 12.2 2.5 2.5 4.8-5.2"/>',
  camera:
    '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  scale:
    '<path d="M12 3v18"/><path d="M6 21h12"/><path d="M4 7h16"/><path d="m4 7 2 6H2l2-6Z"/><path d="m20 7 2 6h-4l2-6Z"/>',
  flame:
    '<path d="M12 2c2.5 3.5 5 6.3 5 10a5 5 0 1 1-10 0c0-3.7 2.5-6.5 5-10Z"/><path d="M12 11c1.2 1.5 2 2.8 2 4a2 2 0 1 1-4 0c0-1.2.8-2.5 2-4Z"/>',
  fileText:
    '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  stamp:
    '<path d="M9 11V7a3 3 0 0 1 6 0v4"/><rect x="5" y="13" width="14" height="5" rx="1.5"/><path d="M4 21h16"/>',
  arrowUp:
    '<circle cx="12" cy="12" r="9.5"/><path d="M12 16V8"/><path d="m8.5 11.5 3.5-3.5 3.5 3.5"/>',
  clock:
    '<circle cx="12" cy="12" r="9.5"/><polyline points="12 7 12 12 15.5 14"/>',
  lock:
    '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  bell:
    '<path d="M6 8a6 6 0 0 1 12 0c0 6.5 2.5 8.5 2.5 8.5H3.5S6 14.5 6 8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  eye:
    '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  shield:
    '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  alert:
    '<path d="m12 3 9.5 17h-19L12 3Z"/><line x1="12" y1="10" x2="12" y2="14"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  wrench:
    '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.7-3.7a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.7 3.7z"/>',
  users:
    '<path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="3.5"/><path d="M22 20v-2a3.5 3.5 0 0 0-2.5-3.4"/><path d="M16 3.5a3.5 3.5 0 0 1 0 7"/>',
  arrowRight:
    '<line x1="4" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/>',
};

const RULE_TONE_STYLES = {
  blue: { border: 'var(--apple-blue)', badgeBg: 'var(--navy-100)', badgeFg: 'var(--apple-blue)' },
  amber: { border: 'var(--amber-500)', badgeBg: 'var(--amber-100)', badgeFg: 'var(--amber-800)' },
  red: { border: 'var(--red-600)', badgeBg: 'var(--red-100)', badgeFg: 'var(--red-700)' },
  navy: { border: 'var(--slate-700)', badgeBg: 'var(--slate-100)', badgeFg: 'var(--slate-900)' },
  green: { border: 'var(--green-600)', badgeBg: 'var(--green-100)', badgeFg: 'var(--green-700)' },
};

const ROLE_HTML_TONES = {
  DRIVER: 'var(--saffron-600)',
  GODOWN_KEEPER: 'var(--amber-800)',
  BILLING_CLERK: 'var(--apple-blue)',
  SHIFT_SUPERVISOR: 'var(--slate-900)',
  ACCOUNTS: 'var(--green-700)',
  OPS_MANAGER: 'var(--apple-blue)',
  AGENCY_HEAD: 'var(--slate-900)',
  MECHANIC: 'var(--red-700)',
};

function renderSvgGlyphAt(iconName, cx, cy, scale = 0.72, strokeColor = '#0f172a') {
  const inner = VECTOR_ICON_INNER[iconName] || VECTOR_ICON_INNER.checkCircle;
  const tx = (cx - 12 * scale).toFixed(2);
  const ty = (cy - 12 * scale).toFixed(2);
  return `<g transform="translate(${tx}, ${ty}) scale(${scale})" fill="none" stroke="${escapeHtml(strokeColor)}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</g>`;
}

export function renderVisualHelpIcon(iconName, size = 20, strokeColor = 'currentColor') {
  const inner = VECTOR_ICON_INNER[iconName] || VECTOR_ICON_INNER.checkCircle;
  return `<svg width="${Number(size) || 20}" height="${Number(size) || 20}" viewBox="0 0 24 24" fill="none" stroke="${escapeHtml(strokeColor)}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;">${inner}</svg>`;
}

function splitSvgLabelLines(text, maxChars = 13) {
  const s = String(text || '').trim();
  if (!s || s.length <= maxChars || !s.includes(' ')) return [s];
  const words = s.split(/\s+/);
  if (words.length < 2) return [s];
  let bestIdx = 1;
  let bestMax = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const score = Math.max(a.length, b.length);
    if (score < bestMax) {
      bestMax = score;
      bestIdx = i;
    }
  }
  return [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
}

function renderSvgCenteredLabel(text, cx, cySingle, maxChars, fontSize, fillColor, lineGap = 15) {
  const lines = splitSvgLabelLines(text, maxChars);
  const safeFill = escapeHtml(fillColor);
  if (lines.length === 1) {
    return `<text x="${cx}" y="${cySingle}" text-anchor="middle" font-size="${fontSize}" font-weight="700" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="${safeFill}">${escapeHtml(lines[0])}</text>`;
  }
  const firstY = cySingle - Math.round(lineGap * 0.45);
  return `<text x="${cx}" y="${firstY}" text-anchor="middle" font-size="${Math.max(12, fontSize - 1)}" font-weight="700" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="${safeFill}">
    <tspan x="${cx}" dy="0">${escapeHtml(lines[0])}</tspan>
    <tspan x="${cx}" dy="${lineGap}">${escapeHtml(lines[1])}</tspan>
  </text>`;
}

function renderRightArrowSvg(x1, x2, y, color) {
  const safeColor = escapeHtml(color);
  const tipX = x2;
  const lineEnd = x2 - 6;
  return `
    <line x1="${x1}" y1="${y}" x2="${lineEnd}" y2="${y}" stroke="${safeColor}" stroke-width="2.6" stroke-linecap="round" />
    <polygon points="${lineEnd - 1},${y - 5} ${tipX},${y} ${lineEnd - 1},${y + 5}" fill="${safeColor}" />
  `;
}

/**
 * Pure CSP-safe SVG for the 2-Stream Agency Overview:
 * Stream A (Amber Cylinders) + Stream B (Blue Digital Money) -> Final Sign-Off.
 * viewBox="0 0 760 295", scales cleanly to 360px mobile portrait & A4 print.
 */
export function renderStreamOverviewSvg(lang = 'en') {
  const l = normalizeHelpLang(lang);
  const ov = VISUAL_HELP_SPEC.overview;
  const ui = HELP_UI_LABELS[l] || HELP_UI_LABELS.en;
  const streamATitle = ov.streamA.title[l] || ov.streamA.title.en;
  const streamBTitle = ov.streamB.title[l] || ov.streamB.title.en;
  const signOffTitle = ov.signOff.title[l] || ov.signOff.title.en;
  const convergeTag = ov.signOff.convergeTag[l] || ov.signOff.convergeTag.en;

  // Stream A: 5 nodes across x = 20..714 (width 122, gap 21)
  const streamANodesHtml = ov.streamA.steps
    .map((st, idx) => {
      const nx = 20 + idx * 143;
      const cx = nx + 61;
      const lbl = st.label[l] || st.label.en;
      const arrow = idx < ov.streamA.steps.length - 1 ? renderRightArrowSvg(nx + 124, nx + 141, 60, '#d97706') : '';
      return `
        <g>
          <rect x="${nx}" y="34" width="122" height="52" rx="9" fill="#ffffff" stroke="#d97706" stroke-width="1.6" />
          <circle cx="${cx}" cy="49" r="12" fill="#fef3c7" stroke="#d97706" stroke-width="1.2" />
          ${renderSvgGlyphAt(st.icon, cx, 49, 0.65, '#92400e')}
          ${renderSvgCenteredLabel(lbl, cx, 78, 12, 13, '#1e293b', 12)}
        </g>
        ${arrow}
      `;
    })
    .join('');

  // Stream B: 4 nodes across x = 20..715 (width 152, gap 29)
  const streamBNodesHtml = ov.streamB.steps
    .map((st, idx) => {
      const nx = 20 + idx * 181;
      const cx = nx + 76;
      const lbl = st.label[l] || st.label.en;
      const badgeText = st.badge ? st.badge[l] || st.badge.en : '';
      const arrow = idx < ov.streamB.steps.length - 1 ? renderRightArrowSvg(nx + 154, nx + 179, 158, '#2563eb') : '';

      if (badgeText) {
        return `
          <g>
            <rect x="${nx}" y="128" width="152" height="60" rx="9" fill="#ffffff" stroke="#2563eb" stroke-width="1.8" />
            <circle cx="${nx + 24}" cy="157" r="13.5" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.2" />
            ${renderSvgGlyphAt(st.icon, nx + 24, 157, 0.72, '#1e40af')}
            <text x="${nx + 95}" y="149" text-anchor="middle" font-size="13.5" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#0f172a">${escapeHtml(lbl)}</text>
            <rect x="${nx + 46}" y="159" width="98" height="20" rx="10" fill="#dc2626" />
            <text x="${nx + 95}" y="173" text-anchor="middle" font-size="11.5" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#ffffff">${escapeHtml(badgeText)}</text>
          </g>
          ${arrow}
        `;
      }

      return `
        <g>
          <rect x="${nx}" y="128" width="152" height="60" rx="9" fill="#ffffff" stroke="#2563eb" stroke-width="1.6" />
          <circle cx="${cx}" cy="147" r="13" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.2" />
          ${renderSvgGlyphAt(st.icon, cx, 147, 0.7, '#1e40af')}
          ${renderSvgCenteredLabel(lbl, cx, 178, 15, 14, '#0f172a', 13)}
        </g>
        ${arrow}
      `;
    })
    .join('');

  const mgrLabel = ov.signOff.steps[0].label[l] || ov.signOff.steps[0].label.en;
  const oicLabel = ov.signOff.steps[1].label[l] || ov.signOff.steps[1].label.en;

  return `
    <svg viewBox="0 0 760 295" role="img" aria-label="${escapeHtml(ui.streamOverviewTab)}" style="width:100%;height:auto;display:block;">
      <rect x="1" y="1" width="758" height="293" rx="14" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5" />

      <!-- LANE 1: STREAM A (AMBER) -->
      <rect x="10" y="8" width="716" height="84" rx="12" fill="#fffbeb" stroke="#f59e0b" stroke-width="1.8" />
      <rect x="18" y="13" width="176" height="17" rx="8.5" fill="#fef3c7" stroke="#f59e0b" stroke-width="1" />
      <text x="106" y="25" text-anchor="middle" font-size="11" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#92400e">${escapeHtml(streamATitle)}</text>
      ${streamANodesHtml}

      <!-- LANE 2: STREAM B (BLUE) -->
      <rect x="10" y="102" width="716" height="92" rx="12" fill="#eff6ff" stroke="#3b82f6" stroke-width="1.8" />
      <rect x="18" y="107" width="194" height="17" rx="8.5" fill="#dbeafe" stroke="#3b82f6" stroke-width="1" />
      <text x="115" y="119" text-anchor="middle" font-size="11" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#1e40af">${escapeHtml(streamBTitle)}</text>
      ${streamBNodesHtml}

      <!-- CONVERGE ARROWS (STREAM A AMBER + STREAM B BLUE -> FINAL SIGN-OFF) -->
      <path d="M 726 50 L 745 50 L 745 201 L 296 201 L 296 218" fill="none" stroke="#d97706" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" />
      <polygon points="290,217 302,217 296,225" fill="#d97706" />

      <path d="M 639 194 L 639 208 L 344 208 L 344 218" fill="none" stroke="#2563eb" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" />
      <polygon points="338,217 350,217 344,225" fill="#2563eb" />

      <!-- LANE 3: FINAL SIGN-OFF (GREEN / NAVY) -->
      <rect x="10" y="216" width="716" height="71" rx="12" fill="#f0fdf4" stroke="#16a34a" stroke-width="1.8" />
      <text x="104" y="245" text-anchor="middle" font-size="13.5" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#0f2942">${escapeHtml(signOffTitle)}</text>
      <rect x="44" y="253" width="120" height="20" rx="10" fill="#dcfce7" stroke="#16a34a" stroke-width="1.2" />
      <text x="104" y="267" text-anchor="middle" font-size="11.5" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#166534">${escapeHtml(convergeTag)}</text>

      <!-- MANAGER APPROVE -->
      <rect x="210" y="225" width="220" height="53" rx="10" fill="#ffffff" stroke="#15803d" stroke-width="1.8" />
      <circle cx="238" cy="251.5" r="14" fill="#dcfce7" stroke="#15803d" stroke-width="1.3" />
      ${renderSvgGlyphAt('shieldCheck', 238, 251.5, 0.78, '#15803d')}
      <text x="336" y="256" text-anchor="middle" font-size="14" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#0f172a">${escapeHtml(mgrLabel)}</text>

      ${renderRightArrowSvg(433, 477, 251.5, '#15803d')}

      <!-- Agency Head SIGN-OFF -->
      <rect x="480" y="225" width="230" height="53" rx="10" fill="#0f2942" stroke="#0f2942" stroke-width="1.8" />
      <circle cx="510" cy="251.5" r="14" fill="#16a34a" />
      ${renderSvgGlyphAt('stamp', 510, 251.5, 0.78, '#ffffff')}
      <text x="610" y="256" text-anchor="middle" font-size="14" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#ffffff">${escapeHtml(oicLabel)}</text>
    </svg>
  `;
}

/**
 * Pure CSP-safe Role Flow SVG (viewBox="0 0 760 155") + Mobile-legible step chips
 * + 2-column grid (grid-2) with 2 green Do (✓) pills and 2 red Don't (✗) pills.
 */
export function renderRoleFlowSvg(roleKey, lang = 'en') {
  const l = normalizeHelpLang(lang);
  const resolvedKey = resolveHelpRoleKey(roleKey);
  const spec = VISUAL_HELP_SPEC.roles[resolvedKey] || VISUAL_HELP_SPEC.roles.DRIVER;
  const ui = HELP_UI_LABELS[l] || HELP_UI_LABELS.en;
  const steps = spec.steps || [];
  const count = steps.length === 4 ? 4 : 5;
  const cardW = count === 4 ? 160 : 126;
  const gap = count === 4 ? 30 : 25;
  const startX = 15;
  const maxChars = count === 4 ? 15 : 12;
  const accent = spec.color || '#1d4ed8';
  const tint = spec.tint || '#eff6ff';
  const roleTitle = spec.label[l] || spec.label.en;

  const cardsSvg = steps
    .map((st, idx) => {
      const cxCard = startX + idx * (cardW + gap);
      const midX = cxCard + cardW / 2;
      const lbl = st.label[l] || st.label.en;
      const arrow = idx < steps.length - 1 ? renderRightArrowSvg(cxCard + cardW + 3, cxCard + cardW + gap - 2, 77, accent) : '';
      return `
        <g>
          <rect x="${cxCard}" y="14" width="${cardW}" height="127" rx="12" fill="#ffffff" stroke="${escapeHtml(accent)}" stroke-width="1.8" />
          <circle cx="${cxCard + 20}" cy="32" r="11.5" fill="${escapeHtml(accent)}" />
          <text x="${cxCard + 20}" y="36.5" text-anchor="middle" font-size="13" font-weight="800" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" fill="#ffffff">${escapeHtml(String(idx + 1))}</text>
          <circle cx="${midX}" cy="58" r="22" fill="${escapeHtml(tint)}" stroke="${escapeHtml(accent)}" stroke-width="1.4" />
          ${renderSvgGlyphAt(st.icon, midX, 58, 1.05, accent)}
          ${renderSvgCenteredLabel(lbl, midX, 110, maxChars, 14, '#0f172a', 15)}
        </g>
        ${arrow}
      `;
    })
    .join('');

  const uiTone = ROLE_HTML_TONES[resolvedKey] || 'var(--apple-blue)';
  const mobileChipsHtml = steps
    .map((st, idx) => {
      const lbl = st.label[l] || st.label.en;
      return `
        <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:var(--surface-solid);border:1.5px solid ${escapeHtml(uiTone)};">
          <span style="width:24px;height:24px;border-radius:50%;background:${escapeHtml(accent)};color:#fff;border:1px solid rgba(255,255,255,0.28);font-size:12.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">${escapeHtml(String(idx + 1))}</span>
          ${renderVisualHelpIcon(st.icon, 20, uiTone)}
          <span style="font-size:13.5px;font-weight:700;color:var(--slate-900);line-height:1.25;">${escapeHtml(lbl)}</span>
        </div>
      `;
    })
    .join('');

  const dosHtml = (spec.dos || [])
    .slice(0, 2)
    .map(
      (item) => `
      <div class="vh-do-pill" style="display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:10px;background:var(--green-100);border:1.5px solid var(--green-600);color:var(--slate-900);font-size:13.5px;font-weight:700;">
        <span style="width:22px;height:22px;border-radius:50%;background:#16a34a;color:#fff;font-size:13px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">✓</span>
        <span>${escapeHtml(item[l] || item.en)}</span>
      </div>
    `
    )
    .join('');

  const dontsHtml = (spec.donts || [])
    .slice(0, 2)
    .map(
      (item) => `
      <div class="vh-dont-pill" style="display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:10px;background:var(--red-100);border:1.5px solid var(--red-600);color:var(--slate-900);font-size:13.5px;font-weight:700;">
        <span style="width:22px;height:22px;border-radius:50%;background:#dc2626;color:#fff;font-size:13px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">✗</span>
        <span>${escapeHtml(item[l] || item.en)}</span>
      </div>
    `
    )
    .join('');

  return `
    <div class="vh-role-flow-wrap">
      <svg viewBox="0 0 760 155" role="img" aria-label="${escapeHtml(roleTitle)} — ${escapeHtml(ui.myRoleTab)}" style="width:100%;height:auto;display:block;">
        <rect x="1" y="1" width="758" height="153" rx="14" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5" />
        ${cardsSvg}
      </svg>

      <div class="vh-mobile-steps no-print" aria-label="${escapeHtml(ui.stepsLabel || 'Steps')}">
        ${mobileChipsHtml}
      </div>

      <div class="grid-2 vh-dos-donts-grid" style="margin-top:12px;">
        <div style="display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:12px;font-weight:800;letter-spacing:0.4px;color:var(--green-700);">${escapeHtml(ui.dosHeading)}</div>
          ${dosHtml}
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:12px;font-weight:800;letter-spacing:0.4px;color:var(--red-700);">${escapeHtml(ui.dontsHeading)}</div>
          ${dontsHtml}
        </div>
      </div>
    </div>
  `;
}

/**
 * 6 compact visual cards for key agency control rules with bold ✓ / ✗ / ! / → badges.
 */
export function renderRulesStripHtml(lang = 'en') {
  const l = normalizeHelpLang(lang);
  const rules = VISUAL_HELP_SPEC.rules || [];
  return `
    <div class="grid-3 vh-rules-grid">
      ${rules
        .map((rule) => {
          const tone = RULE_TONE_STYLES[rule.tone] || RULE_TONE_STYLES.blue;
          const title = rule.title[l] || rule.title.en;
          const detail = rule.detail[l] || rule.detail.en;
          return `
            <div class="vh-rule-card" style="background:var(--surface-solid);border:1.5px solid var(--slate-200);border-left:4px solid ${escapeHtml(tone.border)};border-radius:11px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <span style="display:inline-flex;align-items:center;gap:7px;color:${escapeHtml(tone.badgeFg)};">
                  ${renderVisualHelpIcon(rule.icon, 20, 'currentColor')}
                  <strong style="font-size:13.5px;color:var(--slate-900);line-height:1.2;">${escapeHtml(title)}</strong>
                </span>
                <span style="padding:2px 8px;border-radius:999px;background:${escapeHtml(tone.badgeBg)};color:${escapeHtml(tone.badgeFg)};border:1px solid ${escapeHtml(tone.border)};font-size:12px;font-weight:900;white-space:nowrap;">${escapeHtml(rule.badge)}</span>
              </div>
              <div style="font-size:12.5px;font-weight:600;color:var(--slate-700);line-height:1.3;">${escapeHtml(detail)}</div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

/**
 * Clean A4 printable visual chart combining Agency Header, Role Flow SVG + Do/Don'ts,
 * 2-Stream Daily Flow SVG, and 6 Rules Strip in the selected language (en, hi, kn).
 */
export function buildVisualHelpPrintHtml(config, roleKey, lang = 'en') {
  const l = normalizeHelpLang(lang);
  const resolvedKey = resolveHelpRoleKey(roleKey);
  const spec = VISUAL_HELP_SPEC.roles[resolvedKey] || VISUAL_HELP_SPEC.roles.DRIVER;
  const ui = HELP_UI_LABELS[l] || HELP_UI_LABELS.en;
  const agencyName = config?.agencyName || 'Vitaran LPG Agency';
  const sapCode = config?.sapCode || '000000';
  const roleLabel = spec.label[l] || spec.label.en;
  const langName = l === 'hi' ? 'हिंदी' : l === 'kn' ? 'ಕನ್ನಡ' : 'English';
  const todayLabel = formatIstDate(getIstToday());

  return `
    <div class="print-sheet vh-print-sheet">
      <style>
        .vh-print-sheet {
          --slate-900: #1d1d1f; --slate-700: #424245; --surface-solid: #ffffff; --slate-100: #f5f5f7; --slate-200: #cbd5e1;
          --apple-blue: #1d4ed8; --navy-100: #dbeafe; --amber-800: #92400e; --amber-500: #d97706; --amber-100: #fef3c7;
          --red-700: #b91c1c; --red-600: #dc2626; --red-100: #fee2e2; --green-700: #15803d; --green-600: #16a34a; --green-100: #dcfce7;
          background: #fff; color: #000; padding: 6mm; border: 1.5px solid #000;
        }
        .vh-print-sheet .vh-mobile-steps { display: none !important; }
        .vh-print-sheet .vh-dos-donts-grid { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 8px !important; margin-top: 8px !important; }
        .vh-print-sheet .vh-do-pill, .vh-print-sheet .vh-dont-pill { padding: 6px 9px !important; font-size: 11.5px !important; border-width: 1.5px !important; }
        .vh-print-sheet .vh-rules-grid { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 7px !important; }
        .vh-print-sheet .vh-rule-card { padding: 7px 9px !important; border: 1.2px solid #000 !important; border-left-width: 4px !important; }
        .vh-print-sec-h { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; margin: 9px 0 5px; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; }
      </style>

      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:7px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(38)}
          <div>
            <h2 style="margin:0;font-size:15px;">${escapeHtml(agencyName)} — ${escapeHtml(ui.title)}</h2>
            <div style="font-size:11.5px;margin-top:2px;">
              <strong>${escapeHtml(roleLabel)}</strong> • ${escapeHtml(ui.stationTag || 'Central Distribution Hub • Indane LPG')}
            </div>
          </div>
        </div>
        <div style="text-align:right;font-size:11px;line-height:1.4;">
          <strong>SAP:</strong> ${escapeHtml(sapCode)} • <strong>${escapeHtml(langName)}</strong><br/>
          <strong>${escapeHtml(ui.dateLabel || 'Date')}:</strong> ${escapeHtml(todayLabel)}
        </div>
      </div>

      <div class="avoid-break">
        <div class="vh-print-sec-h">1. ${escapeHtml(ui.myRoleTab)} — ${escapeHtml(roleLabel)}</div>
        ${renderRoleFlowSvg(resolvedKey, l)}
      </div>

      <div class="avoid-break">
        <div class="vh-print-sec-h">2. ${escapeHtml(ui.streamOverviewTab)}</div>
        ${renderStreamOverviewSvg(l)}
      </div>

      <div class="avoid-break">
        <div class="vh-print-sec-h">3. ${escapeHtml(ui.rulesHeading)}</div>
        ${renderRulesStripHtml(l)}
      </div>
    </div>
  `;
}
