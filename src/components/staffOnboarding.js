// ============================================================================
// STAFF ONBOARDING, EDIT & CERTIFICATION MODAL (RANK-ENFORCED)
// Includes Driver DL, HSSC QP Certification, PVC, DOB, Experience & SIDH Status
// ============================================================================
import { api } from '../lib/api.js';
import {
  ROLE_META,
  HSSC_ROLE_REQUIREMENTS,
  computeEmployeeLeaveStatus,
  getActiveViewRole,
  getUserAssignedRoles,
  getUserActiveRoles,
  getUserPayRole,
  requiresSecurityPass,
  userHasRole,
} from '../data/areas.js';
import { escapeHtml, formatIstDateTime, getIstToday, validateStrongPassword } from '../lib/crypto.js';
import { openModal, showToast } from './layout.js';
import { icon } from './icons.js';
import { avatarBadgeHtml, canUploadProfilePhoto, openProfileCameraModal } from './profileCameraModal.js';
import { confirmDestructiveAction } from './confirmDestructive.js';

const SUP_SUBORDINATE_ROLES = ['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'];

export function stripHonorificRank(rawName = '') {
  return String(rawName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function normalizeIndianMobile(rawTel = '') {
  const digits = String(rawTel || '').replace(/\D+/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  return /^[6-9][0-9]{9}$/.test(last10) ? last10 : '';
}

export async function pickPhonebookContact() {
  try {
    if (typeof navigator === 'undefined' || !navigator.contacts || typeof navigator.contacts.select !== 'function') {
      return { supported: false, cancelled: false, name: '', mobile: '' };
    }
    const picked = await navigator.contacts.select(['name', 'tel'], { multiple: false });
    if (!Array.isArray(picked) || picked.length === 0) {
      return { supported: true, cancelled: true, name: '', mobile: '' };
    }
    const c = picked[0] || {};
    const rawName = Array.isArray(c.name) ? c.name[0] : c.name || '';
    const telList = Array.isArray(c.tel) ? c.tel : c.tel ? [c.tel] : [];
    const mobile = telList.map(normalizeIndianMobile).find(Boolean) || '';
    const name = stripHonorificRank(rawName);
    return { supported: true, cancelled: false, name, mobile };
  } catch (err) {
    if (err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('cancel')) {
      return { supported: true, cancelled: true, name: '', mobile: '' };
    }
    return { supported: false, cancelled: false, name: '', mobile: '', error: err?.message || 'Phonebook unavailable' };
  }
}

const ROLE_WELCOME_BULLETS = {
  en: {
    EXECUTIVE_DIRECTOR: [
      'View live agency summary & alerts (read-only)',
      'Check attendance, deliveries & safety status',
      'No daily data entry required',
    ],
    BOARD_CHAIR: [
      'View daily summary, sales & alerts (read-only)',
      'Track deliveries, stock & compliance',
      'No daily data entry required',
    ],
    AGENCY_HEAD: [
      'Check Command Digest & East/West stats',
      'Approve expenses, directives & month-end reports',
      'Manage Delivery Areas, RSP pricing & staff onboarding',
    ],
    OPS_MANAGER: [
      'Check Morning & Evening reports + trip tally',
      'Lock EOD stock & countersign Daily Sales Summary',
      'Manage attendance, tasks & Delivery Areas',
    ],
    SHIFT_SUPERVISOR: [
      'Supervise Gate Out/In & daily attendance',
      'Clear print queue & file office registers',
      'Feed Delivery Areas for approval',
    ],
    BILLING_CLERK: [
      'Make morning dispatch invoices by area',
      'Record cash, UPI & POS sales in evening tally',
      'Log LGS credit sales',
    ],
    GODOWN_KEEPER: [
      'Count & issue cylinders at Gate Out',
      'Check empty & defective returns at Gate In',
      'Log plant stock receipts & godown safety checks',
    ],
    DRIVER: [
      'Enter start/end km & odometer photo',
      'Confirm cylinders loaded & delivery areas covered',
      'Log repairs & daily pre-trip checks',
    ],
    CO_DRIVER: [
      'Assist driver on assigned East/West route',
      'Help verify loaded cylinders & empty returns',
      'Complete daily vehicle safety check with driver',
    ],
    ACCOUNTS: [
      'Verify Daily Sales Summary (DSS) & bank totals',
      'Track credit sales & 5-day collections',
      'Check daily expenses & ₹5,000 cash advance',
    ],
    MECHANIC: [
      'Log vehicle repair work & parts changed',
      'Check brakes, tyres, lights & fire extinguisher',
      'Confirm vehicle fitness before trip',
    ],
  },
  hi: {
    EXECUTIVE_DIRECTOR: [
      'एजेंसी का लाइव सारांश और अलर्ट देखें (केवल देखने के लिए)',
      'उपस्थिति, डिलीवरी और सुरक्षा स्थिति देखें',
      'रोज़ाना डेटा भरने की ज़रूरत नहीं है',
    ],
    BOARD_CHAIR: [
      'दैनिक सारांश, बिक्री और अलर्ट देखें (केवल देखने के लिए)',
      'डिलीवरी, स्टॉक और अनुपालन की स्थिति देखें',
      'रोज़ाना डेटा भरने की ज़रूरत नहीं है',
    ],
    AGENCY_HEAD: [
      'कमांड डाइजेस्ट और ईस्ट/वेस्ट आँकड़े देखें',
      'खर्च, निर्देश और मासिक रिपोर्ट मंजूर करें',
      'डिलीवरी क्षेत्र, RSP दर और स्टाफ ऑनबोर्डिंग संभालें',
    ],
    OPS_MANAGER: [
      'सुबह/शाम की रिपोर्ट और ट्रिप मिलान जाँचें',
      'ईओडी स्टॉक लॉक करें और डेली सेल्स पर हस्ताक्षर करें',
      'उपस्थिति, कार्य और डिलीवरी क्षेत्र संभालें',
    ],
    SHIFT_SUPERVISOR: [
      'गेट आउट/इन और दैनिक उपस्थिति की निगरानी करें',
      'प्रिंट कतार और ऑफिस रजिस्टर फाइल करें',
      'मंजूरी के लिए डिलीवरी क्षेत्र दर्ज करें',
    ],
    BILLING_CLERK: [
      'क्षेत्र के अनुसार सुबह के डिस्पैच बिल बनाएं',
      'शाम को कैश, UPI और POS बिक्री दर्ज करें',
      'LGS क्रेडिट बिक्री दर्ज करें',
    ],
    GODOWN_KEEPER: [
      'गेट आउट पर सिलेंडर गिनकर जारी करें',
      'गेट इन पर खाली और खराब सिलेंडर जाँचें',
      'प्लांट स्टॉक रसीद और गोदाम सुरक्षा जाँच भरें',
    ],
    DRIVER: [
      'शुरू/अंत का किलोमीटर और फोटो दर्ज करें',
      'लोड सिलेंडर और डिलीवरी क्षेत्र कन्फर्म करें',
      'मरम्मत और प्री-ट्रिप जाँच दर्ज करें',
    ],
    CO_DRIVER: [
      'तय ईस्ट/वेस्ट रूट पर ड्राइवर की मदद करें',
      'लोड और खाली सिलेंडर की गिनती मिलाएं',
      'वाहन सुरक्षा जाँच में सहयोग करें',
    ],
    ACCOUNTS: [
      'डेली सेल्स (DSS) और बैंक मिलान जाँचें',
      'क्रेडिट बिक्री और 5-दिन की वसूली ट्रैक करें',
      'दैनिक खर्च और ₹5,000 एडवांस संभालें',
    ],
    MECHANIC: [
      'वाहन मरम्मत और बदले गए पार्ट्स दर्ज करें',
      'ब्रेक, टायर, लाइट और अग्निशामक जाँचें',
      'ट्रिप से पहले वाहन फिटनेस कन्फर्म करें',
    ],
  },
};

export function buildOnboardingShareMessage({
  fullName = '',
  mobileNo = '',
  tempPassword = '',
  portalUrl = '',
  agencyName = '',
  role = '',
  isReset = false,
  lang = 'en',
} = {}) {
  const safeName = String(fullName || '').trim() || 'Team Member';
  const safeAgency = String(agencyName || '').trim() || 'Vitaran LPG Agency';
  const safeUrl = String(portalUrl || '').trim() || (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  const roleMeta = ROLE_META[role] || null;
  const roleLabel = roleMeta?.label || role || 'Staff Member';
  const roleShort = roleMeta?.short || roleLabel;
  const useHi = lang === 'hi';

  if (isReset) {
    if (useHi) {
      return [
        `जय हिन्द ${safeName},`,
        `*${safeAgency}* पोर्टल का पासवर्ड रीसेट हो गया है।`,
        '',
        '*लॉगिन विवरण*',
        `→ लिंक: ${safeUrl}`,
        `→ मोबाइल आईडी: ${mobileNo}`,
        `→ अस्थायी पासवर्ड: ${tempPassword}`,
        '',
        '*अगले कदम*',
        '1. ऊपर दिए लिंक को खोलें',
        '2. मोबाइल आईडी और अस्थायी पासवर्ड डालें',
        '3. अपना नया पासवर्ड सेट करें (8+ अक्षर व अंक)',
      ].join('\n');
    }
    return [
      `Hello ${safeName},`,
      `Your *${safeAgency}* Portal password has been reset.`,
      '',
      '*Login Details*',
      `→ Link: ${safeUrl}`,
      `→ Mobile ID: ${mobileNo}`,
      `→ Temporary Password: ${tempPassword}`,
      '',
      '*Next Steps*',
      '1. Open the link above',
      '2. Sign in with Mobile ID & Temporary Password',
      '3. Set your new password (8+ letters & numbers)',
    ].join('\n');
  }

  const bullets =
    ROLE_WELCOME_BULLETS[useHi ? 'hi' : 'en']?.[role] ||
    (useHi
      ? ['लॉगिन के बाद होम स्क्रीन पर अपने दैनिक कार्य देखें', 'अपनी शिफ्ट के अनुसार हर चरण पूरा करें']
      : ['Check your Home screen for daily tasks', 'Complete each step on your shift']);

  if (useHi) {
    return [
      `जय हिन्द ${safeName},`,
      `*${safeAgency}* पोर्टल में आपका स्वागत है।`,
      '',
      '*लॉगिन विवरण*',
      `→ लिंक: ${safeUrl}`,
      `→ मोबाइल आईडी: ${mobileNo}`,
      `→ वन-टाइम पासवर्ड: ${tempPassword}`,
      '',
      '*पहली बार लॉगिन कैसे करें*',
      '1. ऊपर दिए लिंक को खोलें',
      '2. मोबाइल आईडी और वन-टाइम पासवर्ड डालें',
      '3. अपना नया पासवर्ड सेट करें (8+ अक्षर व अंक)',
      '4. रोज़ाना उपयोग के लिए होम स्क्रीन पर सेव करें',
      '',
      `*आपकी भूमिका (${roleShort})*`,
      ...bullets.map((b) => `• ${b}`),
    ].join('\n');
  }

  return [
    `Hello ${safeName},`,
    `Welcome to *${safeAgency}* Portal.`,
    '',
    '*Login Details*',
    `→ Link: ${safeUrl}`,
    `→ Mobile ID: ${mobileNo}`,
    `→ One-Time Password: ${tempPassword}`,
    '',
    '*First-Time Steps*',
    '1. Open the link above',
    '2. Enter Mobile ID & One-Time Password',
    '3. Set your new password (8+ letters & numbers)',
    '4. Save to Home Screen for daily use',
    '',
    `*Your Role (${roleShort})*`,
    ...bullets.map((b) => `• ${b}`),
  ].join('\n');
}

export function showOneTimeTempPasswordModal({
  title = 'One-Time Temporary Password',
  fullName = '',
  mobileNo = '',
  tempPassword = '',
  role = '',
  agencyName = '',
  isReset = false,
  onDone,
}) {
  const safePw = String(tempPassword || '');
  const rawOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const portalUrl = rawOrigin || '';
  let currentLang = 'en';
  const buildMsg = (lang) =>
    buildOnboardingShareMessage({
      fullName,
      mobileNo,
      tempPassword: safePw,
      portalUrl,
      agencyName,
      role,
      isReset,
      lang,
    });
  const initialMsg = buildMsg(currentLang);
  const clean10 = normalizeIndianMobile(mobileNo);
  const waPhone = clean10 ? `91${clean10}` : '';
  const buildWaUrl = (txt) => `https://wa.me/${waPhone}?text=${encodeURIComponent(txt)}`;
  const initialWaUrl = buildWaUrl(initialMsg);

  const copyWithFallback = async (txt, inputEl, okMsg) => {
    try {
      await navigator.clipboard?.writeText(txt);
      showToast(okMsg);
    } catch {
      if (inputEl) {
        inputEl.focus();
        inputEl.select();
        try {
          document.execCommand?.('copy');
          showToast(okMsg);
          return;
        } catch {
          // ignore
        }
      }
      showToast('Select the highlighted text and copy manually.', 'info');
    }
  };

  const html = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="alert-banner WARNING" style="font-size:12.5px;">
        <div>
          <strong>Shown Once Only — Share Welcome &amp; Login Guide:</strong>
          Send this short message to <strong>${escapeHtml(fullName)}</strong> (${escapeHtml(mobileNo)}). The one-time password cannot be viewed again after closing.
        </div>
      </div>
      <div class="drawer-card" style="background:var(--slate-100);padding:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div class="form-label" style="margin:0;">Editable Welcome &amp; First-Login Message</div>
          <div class="topbar-role-switcher" role="group" aria-label="Message Language" style="background:var(--slate-200);border-radius:999px;padding:2px;">
            <button type="button" class="btn btn-sm btn-primary" data-msg-lang="en" style="min-height:28px;padding:2px 10px;border-radius:999px;">English</button>
            <button type="button" class="btn btn-sm btn-outline" data-msg-lang="hi" style="min-height:28px;padding:2px 10px;border-radius:999px;">हिन्दी</button>
          </div>
        </div>
        <textarea class="input" id="one-time-chat-msg" rows="${isReset ? 11 : 15}" style="font-size:12.5px;line-height:1.5;resize:vertical;">${escapeHtml(initialMsg)}</textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <a id="btn-share-whatsapp" href="${escapeHtml(initialWaUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="flex:1;min-width:170px;text-align:center;">
            ${clean10 ? `WhatsApp → ${escapeHtml(clean10)}` : 'Send on WhatsApp'}
          </a>
          <button type="button" class="btn btn-outline" id="btn-copy-chat-msg" style="flex:1;min-width:150px;">Copy Message</button>
        </div>
      </div>
      <div class="drawer-card" style="background:var(--slate-100);padding:12px;">
        <div class="form-label" style="margin-bottom:6px;">One-Time Password Only</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input class="input" id="one-time-pw-field" readonly value="${escapeHtml(safePw)}" style="font-family:monospace;font-size:15px;font-weight:800;letter-spacing:0.5px;flex:1;min-width:180px;" />
          <button type="button" class="btn btn-outline" id="btn-copy-one-time-pw">Copy Password Only</button>
        </div>
      </div>
      <button type="button" class="btn btn-navy btn-block" id="btn-close-one-time-pw">I Have Copied &amp; Shared</button>
    </div>
  `;
  openModal(title, html, (mBody, close) => {
    const finish = () => {
      close();
      if (onDone) onDone();
    };
    const msgEl = mBody.querySelector('#one-time-chat-msg');
    const waLink = mBody.querySelector('#btn-share-whatsapp');
    const getLiveMsg = () => String(msgEl?.value || initialMsg);
    const syncWaHref = () => {
      if (waLink) waLink.href = buildWaUrl(getLiveMsg());
    };

    msgEl?.addEventListener('input', syncWaHref);

    mBody.querySelectorAll('[data-msg-lang]').forEach((langBtn) => {
      langBtn.addEventListener('click', () => {
        const nextLang = langBtn.getAttribute('data-msg-lang') === 'hi' ? 'hi' : 'en';
        currentLang = nextLang;
        if (msgEl) msgEl.value = buildMsg(currentLang);
        syncWaHref();
        mBody.querySelectorAll('[data-msg-lang]').forEach((b) => {
          const active = b.getAttribute('data-msg-lang') === currentLang;
          b.className = `btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`;
        });
      });
    });

    mBody.querySelector('#btn-copy-chat-msg')?.addEventListener('click', () => {
      copyWithFallback(getLiveMsg(), msgEl, 'Welcome message & login steps copied!');
    });

    mBody.querySelector('#btn-copy-one-time-pw')?.addEventListener('click', () => {
      copyWithFallback(safePw, mBody.querySelector('#one-time-pw-field'), 'Password copied to clipboard.');
    });
    mBody.querySelector('#btn-close-one-time-pw')?.addEventListener('click', finish);
    document.getElementById('vitaran-modal-close')?.addEventListener('click', () => {
      if (onDone) onDone();
    }, { once: true });
  });
}

export function openStaffOnboardingModal(currentUser, vehicles, existingStaff = null, onSaved, options = {}) {
  const isEdit = Boolean(existingStaff);
  const viewRole = getActiveViewRole(currentUser);
  const allowedRoles = Object.entries(ROLE_META).filter(([k, m]) => {
    if (k === 'SUPERADMIN') return false;
    if (viewRole === 'SUPERADMIN') return true;
    if (viewRole === 'AGENCY_HEAD') return m.rank >= 3 || k === 'EXECUTIVE_DIRECTOR' || k === 'BOARD_CHAIR';
    if (viewRole === 'OPS_MANAGER') return m.rank === 3;
    if (viewRole === 'SHIFT_SUPERVISOR') return SUP_SUBORDINATE_ROLES.includes(k);
    return false;
  });

  const canAssignMultiRole = userHasRole(currentUser, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
  const presetRole =
    !existingStaff && options?.defaultRole && allowedRoles.some(([k]) => k === options.defaultRole) ? options.defaultRole : null;
  const initAssigned = existingStaff ? getUserAssignedRoles(existingStaff) : [presetRole || allowedRoles[0]?.[0] || 'DRIVER'];
  const initActive = existingStaff ? getUserActiveRoles(existingStaff) : [...initAssigned];
  const initPayRole = existingStaff ? getUserPayRole(existingStaff) : initAssigned[0];
  const initialRole = existingStaff?.role || presetRole || allowedRoles[0]?.[0] || 'DRIVER';
  const reqInfo = HSSC_ROLE_REQUIREMENTS[initialRole] || {};
  const initSecPassVisible = requiresSecurityPass(initialRole);
  const initIsDriver = initialRole === 'DRIVER' || initAssigned.includes('DRIVER');
  const initIsComp = ['BILLING_CLERK', 'ACCOUNTS'].includes(initialRole) || initAssigned.some((r) => ['BILLING_CLERK', 'ACCOUNTS'].includes(r));
  const initIsBilling = initialRole === 'BILLING_CLERK' || initAssigned.includes('BILLING_CLERK');
  const initEmpCat = String(existingStaff?.employment_category || 'CASUAL').toUpperCase() === 'NPF' ? 'NPF' : 'CASUAL';
  const initEmpSince = existingStaff?.employed_since ? String(existingStaff.employed_since).slice(0, 10) : '';
  const initNpfSince = existingStaff?.npf_since ? String(existingStaff.npf_since).slice(0, 10) : initEmpSince;
  const initLeaveStat = computeEmployeeLeaveStatus(existingStaff || { employment_category: initEmpCat, employed_since: initEmpSince, npf_since: initNpfSince }, 0, getIstToday());
  const canEditPersonalDetails = userHasRole(currentUser, ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']);
  const editPhotoAllowed = isEdit && canUploadProfilePhoto(existingStaff?.role);

  const bodyHtml = `
    <form id="staff-onboard-form">
      ${
        isEdit
          ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:var(--slate-100);margin-bottom:12px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:10px;">
                ${
                  editPhotoAllowed
                    ? `<button type="button" id="btn-onboard-cam-photo" title="Tap to capture live profile photo" style="background:none;border:none;padding:0;cursor:pointer;">${avatarBadgeHtml(existingStaff, 42)}</button>`
                    : avatarBadgeHtml(existingStaff, 42)
                }
                <div>
                  <strong>${escapeHtml(existingStaff.full_name)}</strong>
                  <div style="font-size:11.5px;color:var(--slate-600);">${escapeHtml(ROLE_META[existingStaff.role]?.label || existingStaff.role)}${editPhotoAllowed ? ' • Tap avatar to update live camera photo' : ''}</div>
                </div>
              </div>
            </div>`
          : ''
      }
        ${
          !isEdit
            ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:var(--navy-100);border:1px solid var(--slate-200);margin-bottom:10px;">
                <div style="font-size:12px;color:var(--navy-900);">
                  <strong>Quick Fill from Phone Contacts:</strong> Pick Name &amp; 10-digit Mobile directly on supported mobile browsers, or enter below.
                </div>
                <button type="button" class="btn btn-sm btn-outline" id="btn-onboard-pick-phonebook">
                  ${icon('user', 14)} <span>Pick from Phonebook</span>
                </button>
              </div>`
            : ''
        }
        <div class="grid-2">
        <div class="form-row">
          <label class="form-label">Full Name (Name + Designation only — as per Aadhaar) *</label>
          <input class="input" name="full_name" required value="${escapeHtml(existingStaff?.full_name || '')}" placeholder="e.g. Rajesh Gowda" />
        </div>
        <div class="form-row">
          <label class="form-label">10-Digit Mobile No (Login ID) *</label>
          <input class="input" name="mobile_no" required pattern="[6-9][0-9]{9}" maxlength="10" ${isEdit && currentUser.role_rank > 1 && !userHasRole(currentUser, ['OPS_MANAGER', 'SHIFT_SUPERVISOR']) ? 'readonly' : ''} value="${escapeHtml(existingStaff?.mobile_no || '')}" placeholder="9845XXXXXX" />
        </div>
        <div class="form-row">
          <label class="form-label">Primary Role *</label>
          <select class="input" name="role" id="onboard-role-sel">
            ${allowedRoles
              .map(
                ([k, v]) =>
                  `<option value="${k}" ${k === initialRole ? 'selected' : ''}>${escapeHtml(v.label)}</option>`
              )
              .join('')}
          </select>
        </div>
        ${
          canAssignMultiRole
            ? `<div class="form-row">
                <label class="form-label">Optional Secondary Role</label>
                <select class="input" id="onboard-secondary-role-sel">
                  <option value="">— None (Single Primary Role) —</option>
                  ${allowedRoles
                    .filter(([, v]) => v.rank >= 2)
                    .map(([k, v]) => {
                      const initSec = initAssigned.find((r) => r !== initialRole) || '';
                      return `<option value="${k}" ${k === initSec ? 'selected' : ''}>${escapeHtml(v.label)}</option>`;
                    })
                    .join('')}
                </select>
              </div>`
            : ''
        }
        ${
          canAssignMultiRole
            ? `<div class="form-row" style="grid-column:1 / -1;background:var(--slate-100);padding:10px 12px;border-radius:10px;border:1px solid var(--slate-200);">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
                  <strong style="font-size:12.5px;color:var(--navy-800);">Multi-Role &amp; Same-Day Duty Coverage (Manager / Agency Head Only)</strong>
                  <span class="badge badge-amber">Single Pay Policy: 1 Pay Role Only</span>
                </div>
                <div style="font-size:11.5px;color:var(--slate-600);margin-bottom:8px;">One person may perform 2+ active roles on the same day, but monthly attendance/payroll counts strictly ONE designated Pay Role.</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));gap:6px;margin-bottom:8px;" id="onboard-multi-roles-box">
                  ${allowedRoles
                    .filter(([, v]) => v.rank >= 2)
                    .map(([k, v]) => {
                      const isAsgn = initAssigned.includes(k);
                      const isAct = initActive.includes(k);
                      return `
                        <div style="padding:6px 8px;background:#fff;border:1px solid var(--slate-200);border-radius:8px;font-size:11.5px;">
                          <label style="display:flex;align-items:center;gap:5px;font-weight:700;cursor:pointer;">
                            <input type="checkbox" data-asgn-role="${k}" ${isAsgn ? 'checked' : ''} />
                            <span>${escapeHtml(v.short || v.label)}</span>
                          </label>
                          <label style="display:flex;align-items:center;gap:5px;color:var(--green-700);margin-top:3px;cursor:pointer;">
                            <input type="checkbox" data-act-role="${k}" ${isAct ? 'checked' : ''} />
                            <span>Active Today</span>
                          </label>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
                <div class="form-row" style="margin-bottom:0;">
                  <label class="form-label">Designated Pay Role (Single Pay Only) *</label>
                  <select class="input" id="onboard-pay-role-sel">
                    ${allowedRoles
                      .map(
                        ([k, v]) =>
                          `<option value="${k}" ${k === initPayRole ? 'selected' : ''}>${escapeHtml(v.label)}</option>`
                      )
                      .join('')}
                  </select>
                </div>
              </div>`
            : ''
        }
        ${
          !isEdit
            ? `<div class="form-row">
                <label class="form-label">Initial One-Time Password</label>
                <div class="input" style="background:var(--navy-100);color:var(--navy-900);font-size:12.5px;display:flex;align-items:center;font-weight:600;">
                  Unique default password generated on save (shown once for handover; forced change on first login)
                </div>
              </div>`
            : `<div class="form-row">
                <label class="form-label">Account Status</label>
                <select class="input" name="is_active">
                  <option value="true" ${existingStaff?.is_active !== false ? 'selected' : ''}>ACTIVE</option>
                  <option value="false" ${existingStaff?.is_active === false ? 'selected' : ''}>INACTIVE (Revoke Access)</option>
                </select>
              </div>`
        }
      </div>

      <div class="grid-3" id="ob-equipment-row">
        <div class="form-row" id="ob-veh-wrap" style="${initIsDriver ? '' : 'display:none;'}">
          <label class="form-label">Vehicle Allotment (Driver Only)</label>
          <select class="input" name="assigned_vehicle_reg" id="ob-veh-sel">
            <option value="">— None —</option>
            ${vehicles
              .map(
                (v) =>
                  `<option value="${escapeHtml(v.vehicle_reg_no)}" ${existingStaff?.assigned_vehicle_reg === v.vehicle_reg_no ? 'selected' : ''}>${escapeHtml(v.vehicle_reg_no)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-row" id="ob-comp-wrap" style="${initIsComp ? '' : 'display:none;'}">
          <label class="form-label">Computer Serial No Allotted</label>
          <input class="input" name="computer_serial_no" id="ob-comp-in" value="${escapeHtml(existingStaff?.computer_serial_no || '')}" placeholder="e.g. PC-VITARAN-01 / SN..." />
        </div>
        <div class="form-row" id="ob-pos-wrap" style="${initIsBilling ? '' : 'display:none;'}">
          <label class="form-label">Assigned POS ID (Billing)</label>
          <input class="input" name="assigned_pos_id" id="ob-pos-in" value="${escapeHtml(existingStaff?.assigned_pos_id || '')}" placeholder="e.g. POS-01" />
        </div>
        <div class="form-row">
          <label class="form-label">Assigned Bay / Desk</label>
          <input class="input" name="assigned_bay" value="${escapeHtml(existingStaff?.assigned_bay || '')}" placeholder="e.g. Godown / Counter / Bay A" />
        </div>
      </div>

      ${
        canEditPersonalDetails
          ? `<details class="vitaran-details" id="ob-personal-details" ${isEdit ? 'open' : ''}>
              <summary>Employee Personal Details (Category, NPF Leave 20/yr &amp; File Verification)</summary>
              <div class="vitaran-details-body">
                <div class="grid-3">
                  <div class="form-row">
                    <label class="form-label">Employed Since</label>
                    <input class="input" type="date" name="employed_since" id="ob-emp-since" value="${escapeHtml(initEmpSince)}" />
                  </div>
                  <div class="form-row">
                    <label class="form-label">Current Category</label>
                    <select class="input" name="employment_category" id="ob-emp-cat">
                      <option value="CASUAL" ${initEmpCat === 'CASUAL' ? 'selected' : ''}>Casual (No NPF Leave)</option>
                      <option value="NPF" ${initEmpCat === 'NPF' ? 'selected' : ''}>NPF (20 Leave/Yr after 1 Yr Probation)</option>
                    </select>
                  </div>
                  <div class="form-row" id="ob-npf-since-wrap" style="${initEmpCat === 'NPF' ? '' : 'display:none;'}">
                    <label class="form-label">NPF Since (Default = Employed Since)</label>
                    <input class="input" type="date" name="npf_since" id="ob-npf-since" value="${escapeHtml(initNpfSince)}" />
                  </div>
                </div>

                <div class="info-strip" id="ob-leave-preview" style="margin:6px 0 10px;">
                  <span>
                    <strong>Leave Entitlement:</strong> ${escapeHtml(initLeaveStat.statusLabel)} · Annual: <strong>${initLeaveStat.annualEntitlement}</strong>
                    · Availed (Parade State): <strong id="ob-leave-availed">0</strong>
                  </span>
                  <span class="badge ${initLeaveStat.probationComplete ? 'badge-green' : 'badge-slate'}" id="ob-leave-badge">
                    ${initLeaveStat.probationComplete ? `Balance: ${initLeaveStat.balance}/20` : escapeHtml(initLeaveStat.statusLabel)}
                  </span>
                </div>

                <div class="grid-3">
                  <div class="form-row" style="margin-bottom:0;">
                    <label class="form-label">ID Proof Available on File?</label>
                    <select class="input" name="id_proof_on_file">
                      <option value="false" ${!existingStaff?.id_proof_on_file ? 'selected' : ''}>No</option>
                      <option value="true" ${existingStaff?.id_proof_on_file ? 'selected' : ''}>Yes</option>
                    </select>
                  </div>
                  <div class="form-row" style="margin-bottom:0;">
                    <label class="form-label">Police Verification Available?</label>
                    <select class="input" name="police_verification_available">
                      <option value="false" ${!existingStaff?.police_verification_available ? 'selected' : ''}>No</option>
                      <option value="true" ${existingStaff?.police_verification_available ? 'selected' : ''}>Yes</option>
                    </select>
                  </div>
                  <div class="form-row" style="margin-bottom:0;">
                    <label class="form-label">Security Pass Available?</label>
                    <select class="input" name="security_pass_available">
                      <option value="false" ${!existingStaff?.security_pass_available ? 'selected' : ''}>No</option>
                      <option value="true" ${existingStaff?.security_pass_available ? 'selected' : ''}>Yes</option>
                    </select>
                  </div>
                </div>
              </div>
            </details>`
          : ''
      }

      <details class="vitaran-details" id="sec-pass-card" style="${initSecPassVisible ? '' : 'display:none;'}">
        <summary>Security Pass Number &amp; Validity Dates (Optional)</summary>
        <div class="vitaran-details-body">
          <div style="font-size:11.5px;color:var(--slate-600);margin-bottom:8px;">Applicable for civilian agency staff requiring Central Distribution Hub entry pass details.</div>
          <div class="grid-4">
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label">Security Pass No</label>
              <input class="input" name="security_pass_no" value="${escapeHtml(existingStaff?.security_pass_no || '')}" placeholder="e.g. Hub-JLH-SEC-2026-041" />
            </div>
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label">Valid From</label>
              <input class="input" type="date" name="security_pass_valid_from" value="${escapeHtml(existingStaff?.security_pass_valid_from || '')}" />
            </div>
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label">Valid Till</label>
              <input class="input" type="date" name="security_pass_valid_till" value="${escapeHtml(existingStaff?.security_pass_valid_till || '')}" />
            </div>
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label">Issued By</label>
              <input class="input" name="security_pass_issued_by" value="${escapeHtml(existingStaff?.security_pass_issued_by || '')}" placeholder="e.g. Central Distribution Hub Security Section" />
            </div>
          </div>
        </div>
      </details>

      <details class="vitaran-details">
        <summary>Driver DL, HSSC Certification &amp; Statutory Details (Optional)</summary>
        <div class="vitaran-details-body">
          <div id="role-cert-hint" style="font-size:12px;color:var(--saffron-600);margin:0 0 8px;">
            Required: <strong>${escapeHtml(reqInfo.qpCode || 'Agency / IOCL Orientation')}</strong> — ${escapeHtml(reqInfo.pathway || '')}
          </div>
          <div class="grid-3">
            <div class="form-row" id="ob-dl-wrap" style="${initIsDriver ? '' : 'display:none;'}">
              <label class="form-label">DL Number (Drivers)</label>
              <input class="input" name="dl_number" value="${escapeHtml(existingStaff?.dl_number || '')}" placeholder="KA04..." />
            </div>
            <div class="form-row" id="ob-dl-exp-wrap" style="${initIsDriver ? '' : 'display:none;'}">
              <label class="form-label">DL Valid Upto</label>
              <input class="input" type="date" name="dl_valid_upto" value="${escapeHtml(existingStaff?.dl_valid_upto || '')}" />
            </div>
            <div class="form-row">
              <label class="form-label">HSSC QP / Standard Code</label>
              <input class="input" name="hssc_qp_code" id="onboard-qp-input" value="${escapeHtml(existingStaff?.hssc_qp_code || reqInfo.qpCode || '')}" />
            </div>
            <div class="form-row">
              <label class="form-label">HSSC / Training Cert No</label>
              <input class="input" name="hssc_cert_no" value="${escapeHtml(existingStaff?.hssc_cert_no || '')}" placeholder="Leave blank if uncertified (RPL)" />
            </div>
            <div class="form-row">
              <label class="form-label">Refresher / Retest Due</label>
              <input class="input" type="date" name="safety_training_valid_upto" value="${escapeHtml(existingStaff?.safety_training_valid_upto || '')}" />
            </div>
            <div class="form-row">
              <label class="form-label">Police Verification (PVC) Ref No</label>
              <input class="input" name="police_verification_no" value="${escapeHtml(existingStaff?.police_verification_no || '')}" placeholder="BLR-PVC-..." />
            </div>
            <div class="form-row">
              <label class="form-label">Date of Birth (for SIDH RPL)</label>
              <input class="input" type="date" name="dob" value="${escapeHtml(existingStaff?.dob || '')}" />
            </div>
            <div class="form-row">
              <label class="form-label">Experience (Years)</label>
              <input class="input" type="number" step="0.5" min="0" name="experience_years" value="${escapeHtml(existingStaff?.experience_years ?? 1)}" />
            </div>
            <div class="form-row">
              <label class="form-label">SIDH e-KYC Status</label>
              <select class="input" name="sidh_ekyc_status">
                <option value="PENDING" ${existingStaff?.sidh_ekyc_status === 'PENDING' ? 'selected' : ''}>PENDING</option>
                <option value="COMPLETED" ${existingStaff?.sidh_ekyc_status === 'COMPLETED' ? 'selected' : ''}>COMPLETED</option>
                <option value="NOT_REQUIRED" ${existingStaff?.sidh_ekyc_status === 'NOT_REQUIRED' ? 'selected' : ''}>NOT REQUIRED</option>
              </select>
            </div>
          </div>
        </div>
      </details>

      <button type="submit" class="btn btn-primary btn-block">${isEdit ? 'Save Staff Updates' : 'Onboard Staff Member'}</button>
    </form>
  `;

  openModal(isEdit ? `Edit Staff: ${existingStaff.full_name}` : 'Onboard New VITARAN Staff (Mobile Login ID)', bodyHtml, (body, close) => {
    const roleSel = body.querySelector('#onboard-role-sel');
    const qpInput = body.querySelector('#onboard-qp-input');
    const hint = body.querySelector('#role-cert-hint');
    let paradeAvailedCount = 0;

    const getSelectedRoles = () => {
      const checked = [...body.querySelectorAll('[data-asgn-role]:checked')].map((el) => el.getAttribute('data-asgn-role'));
      const secVal = body.querySelector('#onboard-secondary-role-sel')?.value || '';
      const set = new Set([roleSel.value, ...checked, ...(secVal ? [secVal] : [])].filter(Boolean));
      return Array.from(set);
    };

    const syncRoleConditionalFields = () => {
      const roles = getSelectedRoles();
      const isDriver = roles.includes('DRIVER');
      const isComp = roles.includes('BILLING_CLERK') || roles.includes('ACCOUNTS');
      const isBilling = roles.includes('BILLING_CLERK');
      const vehWrap = body.querySelector('#ob-veh-wrap');
      const compWrap = body.querySelector('#ob-comp-wrap');
      const posWrap = body.querySelector('#ob-pos-wrap');
      const dlWrap = body.querySelector('#ob-dl-wrap');
      const dlExpWrap = body.querySelector('#ob-dl-exp-wrap');
      if (vehWrap) vehWrap.style.display = isDriver ? '' : 'none';
      if (dlWrap) dlWrap.style.display = isDriver ? '' : 'none';
      if (dlExpWrap) dlExpWrap.style.display = isDriver ? '' : 'none';
      if (compWrap) compWrap.style.display = isComp ? '' : 'none';
      if (posWrap) posWrap.style.display = isBilling ? '' : 'none';
    };

    const empSinceEl = body.querySelector('#ob-emp-since');
    const empCatEl = body.querySelector('#ob-emp-cat');
    const npfWrapEl = body.querySelector('#ob-npf-since-wrap');
    const npfSinceEl = body.querySelector('#ob-npf-since');
    const leavePreviewEl = body.querySelector('#ob-leave-preview');

    const syncLeavePreview = () => {
      if (!empCatEl || !leavePreviewEl) return;
      const cat = empCatEl.value === 'NPF' ? 'NPF' : 'CASUAL';
      if (npfWrapEl) npfWrapEl.style.display = cat === 'NPF' ? '' : 'none';
      if (cat === 'NPF' && npfSinceEl && !npfSinceEl.value && empSinceEl?.value) {
        npfSinceEl.value = empSinceEl.value;
      }
      const stat = computeEmployeeLeaveStatus(
        {
          employment_category: cat,
          employed_since: empSinceEl?.value || '',
          npf_since: npfSinceEl?.value || empSinceEl?.value || '',
        },
        paradeAvailedCount,
        getIstToday()
      );
      leavePreviewEl.innerHTML = `
        <span>
          <strong>Leave Entitlement:</strong> ${escapeHtml(stat.statusLabel)} · Annual: <strong>${stat.annualEntitlement}</strong>
          · Availed (Parade State): <strong>${stat.availed}</strong>
        </span>
        <span class="badge ${stat.probationComplete ? 'badge-green' : 'badge-slate'}">
          ${stat.probationComplete ? `Balance: ${stat.balance}/20` : stat.probationEndsOn ? `NPF Probation till ${escapeHtml(stat.probationEndsOn)}` : escapeHtml(stat.statusLabel)}
        </span>
      `;
    };

    empCatEl?.addEventListener('change', syncLeavePreview);
    empSinceEl?.addEventListener('change', () => {
      if (empCatEl?.value === 'NPF' && npfSinceEl && !npfSinceEl.value) {
        npfSinceEl.value = empSinceEl.value;
      }
      syncLeavePreview();
    });
    npfSinceEl?.addEventListener('change', syncLeavePreview);
    if (isEdit && existingStaff?.user_id) {
      api.listYearLeaveUsageMap().then((map) => {
        paradeAvailedCount = Number(map?.[existingStaff.user_id] || 0);
        syncLeavePreview();
      }).catch(() => {});
    }

    body.querySelector('#btn-onboard-cam-photo')?.addEventListener('click', () => {
      openProfileCameraModal(existingStaff, existingStaff.user_id === currentUser.user_id, () => {
        if (onSaved) onSaved();
      });
    });

    body.querySelector('#btn-onboard-pick-phonebook')?.addEventListener('click', async () => {
      const res = await pickPhonebookContact();
      if (!res.supported) {
        showToast('Phonebook Contact Picker is available on mobile Chrome — enter Name & 10-digit Mobile directly.', 'info');
        return;
      }
      if (res.cancelled) return;
      const nmInp = body.querySelector('[name="full_name"]');
      const mobInp = body.querySelector('[name="mobile_no"]');
      if (nmInp && res.name) nmInp.value = res.name;
      if (mobInp && res.mobile) mobInp.value = res.mobile;
      showToast(res.mobile ? `Loaded "${res.name || 'Contact'}" (${res.mobile}) from Phonebook.` : 'Name loaded — enter a valid 10-digit Indian mobile number.');
    });

    roleSel.addEventListener('change', () => {
      const r = HSSC_ROLE_REQUIREMENTS[roleSel.value] || {};
      if (qpInput) qpInput.value = r.qpCode || '';
      if (hint) hint.innerHTML = `Required: <strong>${escapeHtml(r.qpCode || 'Agency Orientation')}</strong> — ${escapeHtml(r.pathway || '')}`;
      const secCard = body.querySelector('#sec-pass-card');
      if (secCard) secCard.style.display = requiresSecurityPass(roleSel.value) ? '' : 'none';
      const primBox = body.querySelector(`[data-asgn-role="${roleSel.value}"]`);
      const actBox = body.querySelector(`[data-act-role="${roleSel.value}"]`);
      if (primBox) primBox.checked = true;
      if (actBox) actBox.checked = true;
      syncRoleConditionalFields();
    });

    body.querySelectorAll('[data-asgn-role]').forEach((cb) => cb.addEventListener('change', syncRoleConditionalFields));

    const secRoleSel = body.querySelector('#onboard-secondary-role-sel');
    secRoleSel?.addEventListener('change', () => {
      const secVal = secRoleSel.value;
      if (!secVal || secVal === roleSel.value) {
        syncRoleConditionalFields();
        return;
      }
      const asgnBox = body.querySelector(`[data-asgn-role="${secVal}"]`);
      const actBox = body.querySelector(`[data-act-role="${secVal}"]`);
      if (asgnBox) asgnBox.checked = true;
      if (actBox) actBox.checked = true;
      syncRoleConditionalFields();
    });

    body.querySelector('#staff-onboard-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      if (canAssignMultiRole) {
        const asgn = [...body.querySelectorAll('[data-asgn-role]:checked')].map((el) => el.getAttribute('data-asgn-role'));
        const act = [...body.querySelectorAll('[data-act-role]:checked')].map((el) => el.getAttribute('data-act-role')).filter((r) => asgn.includes(r));
        const secChoice = body.querySelector('#onboard-secondary-role-sel')?.value || '';
        const finalAssigned = asgn.length ? asgn : [data.role];
        if (!finalAssigned.includes(data.role)) finalAssigned.unshift(data.role);
        if (secChoice && secChoice !== data.role && !finalAssigned.includes(secChoice)) finalAssigned.push(secChoice);
        const finalActive = act.length ? act : [data.role];
        if (secChoice && secChoice !== data.role && !finalActive.includes(secChoice)) finalActive.push(secChoice);
        data.assigned_roles = finalAssigned;
        data.active_roles = finalActive;
        const paySelVal = body.querySelector('#onboard-pay-role-sel')?.value || data.role;
        data.pay_role = finalAssigned.includes(paySelVal) ? paySelVal : data.role;
      }
      const effectiveRoles = Array.isArray(data.assigned_roles) && data.assigned_roles.length ? data.assigned_roles : [data.role];
      if (!effectiveRoles.includes('DRIVER')) {
        data.assigned_vehicle_reg = null;
      }
      if (!effectiveRoles.some((r) => ['BILLING_CLERK', 'ACCOUNTS'].includes(r))) {
        data.computer_serial_no = null;
      }
      if (!effectiveRoles.includes('BILLING_CLERK')) {
        data.assigned_pos_id = null;
      }
      data.id_proof_on_file = data.id_proof_on_file === 'true';
      data.police_verification_available = data.police_verification_available === 'true';
      data.security_pass_available = data.security_pass_available === 'true';
      if (data.employment_category === 'NPF' && !data.npf_since && data.employed_since) {
        data.npf_since = data.employed_since;
      } else if (data.employment_category !== 'NPF') {
        data.npf_since = null;
      }
      if (isEdit) {
        data.is_active = data.is_active === 'true';
      }
      try {
        if (isEdit) {
          await api.updateStaff(existingStaff.user_id, data);
          showToast('Staff profile updated.');
          close();
          if (onSaved) onSaved();
        } else {
          const created = await api.onboardStaff(data);
          const tempPw = created?._oneTimeTempPassword || created?.tempPassword;
          const cfg = tempPw ? await api.getConfig().catch(() => null) : null;
          close();
          if (tempPw) {
            showOneTimeTempPasswordModal({
              title: 'Staff Onboarded — Share Login Guide',
              fullName: data.full_name,
              mobileNo: data.mobile_no,
              tempPassword: tempPw,
              role: created?.role || data.role,
              agencyName: cfg?.agencyName || '',
              onDone: onSaved,
            });
          } else {
            showToast(`Onboarded ${data.full_name} (${data.mobile_no}). Strong password change required on first login.`);
            if (onSaved) onSaved();
          }
        }
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}

export function openResetPinModal(staff, onDone) {
  const isLocked = Boolean(staff.account_locked_at);
  const lastResetMs = staff.last_password_reset_at ? new Date(staff.last_password_reset_at).getTime() : 0;
  const resetOnCooldown = lastResetMs > 0 && Date.now() - lastResetMs < 7 * 86400000;
  const nextEligibleStr = lastResetMs ? new Date(lastResetMs + 7 * 86400000).toLocaleDateString('en-IN') : '';
  openModal(
    `${isLocked ? 'Unlock Account & ' : ''}Reset to Default Password — ${staff.full_name}`,
    `
    <div style="display:flex;flex-direction:column;gap:12px;">
      ${
        isLocked
          ? `<div class="alert-banner CRITICAL" style="font-size:12.5px;">
              <div><strong>ACCOUNT LOCKED (3 Failed Logins):</strong> Locked at ${escapeHtml(staff.account_locked_at)}. Approving reset unlocks this account, sets the agency Default Reset Password, and lets you copy it for chat (max 1 reset per 7-day week).</div>
            </div>`
          : `<div class="alert-banner INFO" style="font-size:12px;">
              <div><strong>Reset to Agency Default &amp; Share:</strong> Immediately sets <strong>${escapeHtml(staff.full_name)}</strong> (${escapeHtml(staff.mobile_no)}) to the agency Default Reset Password ready to copy &amp; paste to WhatsApp/chat (max <strong>1 reset per staff member per 7-day week</strong>; user must set a personal password at next login).</div>
            </div>`
      }
      ${
        resetOnCooldown
          ? `<div class="alert-banner WARNING" style="font-size:12.5px;">
              <div><strong>7-Day Weekly Limit Active:</strong> Last reset on ${escapeHtml(new Date(lastResetMs).toLocaleDateString('en-IN'))}. Next reset allowed after ${escapeHtml(nextEligibleStr)}.</div>
            </div>`
          : ''
      }
      <button type="button" class="btn btn-primary btn-block" id="btn-reset-to-default-pw" ${resetOnCooldown ? 'disabled' : ''}>
        ${isLocked ? 'Unlock &amp; Reset to Default Password + Copy' : 'Reset to Default Password &amp; Copy for Chat'}
      </button>
    </div>
  `,
    (body, close) => {
      body.querySelector('#btn-reset-to-default-pw')?.addEventListener('click', async () => {
        const confirmed = await confirmDestructiveAction({
          title: `${isLocked ? 'Unlock & Reset to Default Password' : 'Reset to Default Password'} — ${staff.full_name}`,
          warningText: `Immediately replaces ${staff.full_name}'s password with the agency Default Reset Password and forces a personal strong password change on next login.`,
          confirmLabel: 'Reset to Default Password',
          actionCode: 'RESET_STAFF_DEFAULT_PW',
          targetSummary: { staff_name: staff.full_name, mobile: staff.mobile_no },
        });
        if (!confirmed) return;
        try {
          const res = await api.resetStaffPin(staff.user_id, null, { resetToDefault: true });
          const tempPw = res?._oneTimeTempPassword || res?.tempPassword;
          const cfg = tempPw ? await api.getConfig().catch(() => null) : null;
          close();
          if (tempPw) {
            showOneTimeTempPasswordModal({
              title: isLocked ? 'Account Unlocked — Share Login Guide' : 'Password Reset — Share Login Guide',
              fullName: staff.full_name,
              mobileNo: staff.mobile_no,
              tempPassword: tempPw,
              role: staff.role,
              agencyName: cfg?.agencyName || '',
              isReset: true,
              onDone,
            });
          } else {
            showToast(`Password reset for ${staff.full_name} (strong change required at login).`);
            if (onDone) onDone();
          }
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  );
}

export function renderResetRequestsCardHtml(requests = []) {
  if (!Array.isArray(requests) || requests.length === 0) return '';
  return `
    <div class="card no-print" id="vitaran-reset-requests-card" style="border-left:3px solid var(--amber-500);">
      <div class="card-header" style="margin-bottom:8px;">
        <div>
          <h3 class="card-title">${icon('shield', 16)} <span>Pending Password Reset Requests (${requests.length})</span></h3>
          <p class="card-subtitle">Approving resets the account to the Agency Default Reset Password (default <code>abcd123@EFG</code>, configurable by Platform Admin), unlocks if locked, and lets you copy the WhatsApp/chat handover message.</p>
        </div>
        <span class="badge badge-amber">${requests.length} Pending</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Employee &amp; Role</th>
              <th>Mobile ID</th>
              <th>Requested (IST)</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${requests
              .map(
                (r) => `
              <tr>
                <td>
                  <strong>${escapeHtml(r.target_name)}</strong>
                  <span class="badge badge-slate" style="margin-left:4px;">${escapeHtml(ROLE_META[r.target_role]?.short || r.target_role)}</span>
                </td>
                <td><strong>${escapeHtml(r.target_mobile)}</strong></td>
                <td style="font-size:12px;">${formatIstDateTime(r.requested_at)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm btn-primary" data-approve-reset-id="${escapeHtml(r.request_id)}" data-target-role="${escapeHtml(r.target_role || '')}">Approve → Reset to Default</button>
                    <button type="button" class="btn btn-sm btn-outline" data-reject-reset-id="${escapeHtml(r.request_id)}">Reject</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function bindResetRequestsCard(container, onDone) {
  if (!container) return;
  container.querySelectorAll('[data-approve-reset-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const reqId = btn.getAttribute('data-approve-reset-id');
      try {
        btn.disabled = true;
        const res = await api.approvePasswordResetRequest(reqId);
        const cfg = await api.getConfig().catch(() => null);
        showOneTimeTempPasswordModal({
          title: 'Reset Approved — Share Login Guide',
          fullName: res.target_name,
          mobileNo: res.target_mobile,
          tempPassword: res.tempPassword || 'abcd123@EFG',
          role: res.target_role || btn.getAttribute('data-target-role') || '',
          agencyName: cfg?.agencyName || '',
          isReset: true,
          onDone,
        });
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'err');
      }
    });
  });

  container.querySelectorAll('[data-reject-reset-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const reqId = btn.getAttribute('data-reject-reset-id');
      try {
        await api.rejectPasswordResetRequest(reqId, 'Rejected by approver');
        showToast('Password reset request rejected.', 'info');
        if (onDone) onDone();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}
