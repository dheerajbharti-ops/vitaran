// ============================================================================
// CAMERA-ONLY PROFILE PHOTO CAPTURE MODAL
// Uses live front webcam (getUserMedia) or mobile hardware camera (capture="user").
// Gallery file browsing is intentionally excluded for zero-trust photo proof.
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META } from '../data/areas.js';
import { escapeHtml, formatIstDateTime, sanitizeImageSrc } from '../lib/crypto.js';
import { captureLiveVideoFrame, compressCameraImage } from '../lib/imageCompress.js';
import { t } from '../lib/i18n.js';
import { icon } from './icons.js';
import { openModal, showToast } from './layout.js';
import { getRoleIconPresets, renderRoleIconSvg } from './roleIcons.js';

const PHOTO_DISABLED_ROLES = ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];

export function canUploadProfilePhoto(role) {
  return !PHOTO_DISABLED_ROLES.includes(role);
}

export function avatarBadgeHtml(person, size = 34) {
  const safeSrc = canUploadProfilePhoto(person?.role)
    ? sanitizeImageSrc(person?.avatar_data_url || person?.avatar_url || '')
    : '';
  if (safeSrc) {
    const px = Math.max(16, Math.min(256, Math.floor(Number(size) || 34)));
    return `<img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(person.full_name || 'Staff')}" class="staff-avatar-img" style="width:${px}px;height:${px}px;" />`;
  }
  return renderRoleIconSvg(person?.role || 'DRIVER', person?.avatar_icon_id, size);
}

export function openProfileCameraModal(targetUser, isSelf = true, onSaved) {
  if (!canUploadProfilePhoto(targetUser?.role)) {
    return;
  }
  let stream = null;
  let capturedDataUrl = sanitizeImageSrc(targetUser?.avatar_data_url || targetUser?.avatar_url || '') || null;
  let liveStreamActive = false;

  const stopStream = () => {
    if (stream) {
      stream.getTracks().forEach((tr) => tr.stop());
      stream = null;
    }
    liveStreamActive = false;
  };

  const bodyHtml = `
    <div id="cam-profile-wrap">
      <div class="alert-banner INFO" style="margin-bottom:12px;padding:9px 12px;font-size:12px;">
        <div class="alert-banner-main">
          ${icon('camera', 17)}
          <div>
            <strong>Camera-Only Identity Photo Policy:</strong> Gallery / old photo uploads are disabled. Capture a live photo using your device camera (auto-stamped in IST).
          </div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;align-items:center;gap:12px;">
        <div class="cam-stage">
          <video id="cam-live-video" autoplay playsinline muted style="display:none;width:210px;height:210px;border-radius:50%;object-fit:cover;border:3px solid var(--saffron-500);"></video>
          <div id="cam-preview-wrap">
            ${
              capturedDataUrl
                ? `<img src="${escapeHtml(sanitizeImageSrc(capturedDataUrl))}" id="cam-preview-img" style="width:210px;height:210px;border-radius:50%;object-fit:cover;border:3px solid var(--green-600);" alt="Profile Preview" />`
                : `<div class="cam-placeholder">${icon('user', 54)}<span style="font-size:12px;margin-top:6px;">No Live Photo Yet</span></div>`
            }
          </div>
        </div>

        <div id="cam-status-note" style="font-size:12px;color:var(--slate-600);text-align:center;">
          ${targetUser?.avatar_captured_at ? `Last live capture: ${formatIstDateTime(targetUser.avatar_captured_at)}` : 'Tap button below to activate device camera.'}
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;width:100%;">
          <button type="button" class="btn btn-navy" id="btn-start-live-cam">
            ${icon('camera', 16)}
            <span>Open Live Camera</span>
          </button>
          <button type="button" class="btn btn-primary" id="btn-snap-live-cam" style="display:none;">
            ${icon('camera', 16)}
            <span>${escapeHtml(t('take_selfie'))}</span>
          </button>
          <label class="btn btn-outline" for="cam-hw-input" style="cursor:pointer;">
            ${icon('camera', 16)}
            <span>Mobile Camera Capture</span>
          </label>
          <input id="cam-hw-input" type="file" accept="image/*" capture="user" style="display:none;" />
        </div>

        <button type="button" class="btn btn-success btn-block" id="btn-save-cam-photo" ${!capturedDataUrl ? 'disabled' : ''}>
          ${icon('check', 16)}
          <span>Save Verified Live Profile Photo</span>
        </button>
      </div>
    </div>
  `;

  openModal(`${t('profile_photo')} — ${targetUser.full_name}`, bodyHtml, (mBody, close) => {
    const videoEl = mBody.querySelector('#cam-live-video');
    const previewWrap = mBody.querySelector('#cam-preview-wrap');
    const startBtn = mBody.querySelector('#btn-start-live-cam');
    const snapBtn = mBody.querySelector('#btn-snap-live-cam');
    const saveBtn = mBody.querySelector('#btn-save-cam-photo');
    const hwInput = mBody.querySelector('#cam-hw-input');
    const noteEl = mBody.querySelector('#cam-status-note');

    const cleanupModal = () => stopStream();
    document.getElementById('vitaran-modal-close')?.addEventListener('click', cleanupModal, { once: true });
    document.getElementById('vitaran-modal-backdrop')?.addEventListener(
      'click',
      (e) => {
        if (e.target.id === 'vitaran-modal-backdrop') cleanupModal();
      },
      { once: true }
    );

    startBtn.addEventListener('click', async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        noteEl.textContent = 'Direct webcam API unavailable here — use "Mobile Camera Capture" button to take a camera photo.';
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        videoEl.srcObject = stream;
        videoEl.style.display = 'block';
        previewWrap.style.display = 'none';
        startBtn.style.display = 'none';
        snapBtn.style.display = 'inline-flex';
        liveStreamActive = true;
        noteEl.textContent = 'Center face inside circle and tap Capture Live Photo.';
      } catch (err) {
        noteEl.textContent = `Camera permission unavailable (${err.message}). Use Mobile Camera Capture or grant camera permission.`;
      }
    });

    snapBtn.addEventListener('click', async () => {
      if (!liveStreamActive) return;
      try {
        const res = await captureLiveVideoFrame(videoEl, `PROFILE ${targetUser.mobile_no}`);
        const safeUri = sanitizeImageSrc(res.dataUrl);
        if (!safeUri) throw new Error('Captured photo URI failed security validation.');
        capturedDataUrl = safeUri;
        stopStream();
        videoEl.style.display = 'none';
        previewWrap.style.display = 'block';
        previewWrap.innerHTML = `<img src="${escapeHtml(safeUri)}" style="width:210px;height:210px;border-radius:50%;object-fit:cover;border:3px solid var(--green-600);" alt="Captured Profile" />`;
        snapBtn.style.display = 'none';
        startBtn.style.display = 'inline-flex';
        startBtn.querySelector('span').textContent = 'Retake Live Photo';
        saveBtn.disabled = false;
        noteEl.textContent = `Live camera snapshot watermarked (${res.sizeKb} KB). Tap Save to apply.`;
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    hwInput.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const res = await compressCameraImage(f, `PROFILE CAM ${targetUser.mobile_no}`);
        const safeUri = sanitizeImageSrc(res.dataUrl);
        if (!safeUri) throw new Error('Captured photo URI failed security validation.');
        capturedDataUrl = safeUri;
        stopStream();
        videoEl.style.display = 'none';
        previewWrap.style.display = 'block';
        previewWrap.innerHTML = `<img src="${escapeHtml(safeUri)}" style="width:210px;height:210px;border-radius:50%;object-fit:cover;border:3px solid var(--green-600);" alt="Camera Profile" />`;
        saveBtn.disabled = false;
        noteEl.textContent = `Hardware camera photo stamped (${res.sizeKb} KB).`;
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    saveBtn.addEventListener('click', async () => {
      const safeUri = sanitizeImageSrc(capturedDataUrl);
      if (!safeUri) {
        showToast('Invalid or missing captured photo URI.', 'err');
        return;
      }
      saveBtn.disabled = true;
      try {
        await api.updateStaffAvatar(targetUser.user_id, safeUri, isSelf);
        stopStream();
        showToast('Live camera profile photo saved & recorded.');
        close();
        if (onSaved) onSaved(safeUri);
      } catch (err) {
        saveBtn.disabled = false;
        showToast(err.message, 'err');
      }
    });
  });
}

export function openMyProfileModal(user, onUpdated) {
  if (!user) return;
  let current = { ...user };
  let dirty = false;
  const presets = getRoleIconPresets(current.role);
  const selectedIconId = current.avatar_icon_id || presets[0]?.id;
  const photoAllowed = canUploadProfilePhoto(current.role);
  const roleLabel = ROLE_META[current.role]?.label || current.role;

  const renderHeaderAvatar = () => {
    const badge = avatarBadgeHtml(current, 56);
    if (!photoAllowed) {
      return `<div id="prof-avatar-slot">${badge}</div>`;
    }
    return `
      <button type="button" id="prof-avatar-tap-btn" title="Tap to capture live profile photo"
              style="background:none;border:none;padding:0;cursor:pointer;position:relative;display:inline-flex;align-items:center;justify-content:center;">
        <span id="prof-avatar-slot">${badge}</span>
        <span style="position:absolute;bottom:-2px;right:-2px;width:20px;height:20px;border-radius:50%;background:var(--navy-800);color:#fff;display:inline-flex;align-items:center;justify-content:center;border:2px solid #fff;">
          ${icon('camera', 11)}
        </span>
      </button>
    `;
  };

  const bodyHtml = `
    <div id="my-profile-modal" style="display:flex;flex-direction:column;gap:14px;">
      <div class="drawer-card" style="flex-direction:row;align-items:center;gap:12px;">
        ${renderHeaderAvatar()}
        <div style="min-width:0;flex:1;">
          <strong style="font-size:15px;display:block;">${escapeHtml(current.full_name)}</strong>
          <div style="font-size:12px;color:var(--slate-600);">${escapeHtml(roleLabel)}</div>
          ${!['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(current.role) ? `<div style="font-size:12px;font-weight:700;color:var(--navy-800);margin-top:2px;">Mobile: <span id="prof-mob-display">${escapeHtml(current.mobile_no)}</span></div>` : ''}
          ${photoAllowed ? '<div style="font-size:11px;color:var(--apple-blue);margin-top:2px;">Tap avatar above to capture live camera photo</div>' : ''}
        </div>
      </div>

      <!-- 1. CUSTOM ROLE ICON PICKER (3 OPTIONS PER ROLE) -->
      <div class="drawer-card">
        <div style="font-size:12.5px;font-weight:700;color:var(--navy-800);">
          Choose Role Profile Icon (3 Custom Options)
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;" id="prof-icon-grid">
          ${presets
            .map((p) => {
              const isSel = !current.avatar_url && selectedIconId === p.id;
              return `
                <button type="button" class="logo-pick-card ${isSel ? 'selected' : ''}" data-pick-icon="${escapeHtml(p.id)}"
                        style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 6px;">
                  ${renderRoleIconSvg(current.role, p.id, 42)}
                  <span style="font-size:10.5px;font-weight:700;line-height:1.2;color:var(--slate-900);">${escapeHtml(p.label)}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>

      <!-- 2. RESET / CHANGE PASSWORD -->
      <form id="prof-pw-form" class="drawer-card">
        <div style="font-size:12.5px;font-weight:700;color:var(--navy-800);">
          Reset / Change Password
        </div>
        <div class="form-row" style="margin-bottom:6px;">
          <label class="form-label" for="prof-cur-pw">Current Password *</label>
          <input class="input" type="password" id="prof-cur-pw" required autocomplete="current-password" />
        </div>
        <div class="grid-2">
          <div class="form-row" style="margin-bottom:6px;">
            <label class="form-label" for="prof-new-pw">New Strong Password *</label>
            <input class="input" type="password" id="prof-new-pw" required autocomplete="new-password" placeholder="e.g. Vitaran@2026!" />
          </div>
          <div class="form-row" style="margin-bottom:6px;">
            <label class="form-label" for="prof-conf-pw">Confirm New Password *</label>
            <input class="input" type="password" id="prof-conf-pw" required autocomplete="new-password" />
          </div>
        </div>
        <div style="font-size:11px;color:var(--slate-600);">Minimum 8 characters with uppercase, lowercase, digit & symbol.</div>
        <button type="submit" class="btn btn-sm btn-navy">
          ${icon('lock', 14)}
          <span>Update Password</span>
        </button>
      </form>

      <!-- 3. REGISTERED MOBILE NUMBER UPDATE NOTE -->
      <div class="drawer-card">
        <div style="font-size:12.5px;font-weight:700;color:var(--navy-800);margin-bottom:4px;">
          Registered Mobile Number Change
        </div>
        <div style="font-size:12px;color:var(--slate-700);line-height:1.45;">
          Need to update your registered mobile number? Ask your <strong>Manager</strong> or <strong>Agency Head</strong> (or <strong>Platform Admin</strong> for Agency Head/Manager) to update your staff record in Team Management.
        </div>
      </div>
    </div>
  `;

  openModal('My Profile & Security Settings', bodyHtml, (mBody, close) => {
    const refreshIfDirty = () => {
      if (dirty && onUpdated) onUpdated(current);
    };
    document.getElementById('vitaran-modal-close')?.addEventListener('click', refreshIfDirty, { once: true });
    document.getElementById('vitaran-modal-backdrop')?.addEventListener(
      'click',
      (e) => {
        if (e.target.id === 'vitaran-modal-backdrop') refreshIfDirty();
      },
      { once: true }
    );

    mBody.querySelector('#prof-avatar-tap-btn')?.addEventListener('click', () => {
      close();
      openProfileCameraModal(current, true, () => {
        if (onUpdated) onUpdated(current);
      });
    });

    mBody.querySelectorAll('[data-pick-icon]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const iconId = btn.getAttribute('data-pick-icon');
        try {
          const updated = await api.updateProfileIconVariant(iconId);
          current = { ...current, ...updated };
          dirty = true;
          const slot = mBody.querySelector('#prof-avatar-slot');
          if (slot) slot.innerHTML = avatarBadgeHtml(current, 56);
          mBody.querySelectorAll('[data-pick-icon]').forEach((b) => {
            b.classList.toggle('selected', b.getAttribute('data-pick-icon') === iconId);
          });
          showToast('Role profile icon updated!');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    });

    mBody.querySelector('#prof-pw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const curPw = mBody.querySelector('#prof-cur-pw').value;
      const newPw = mBody.querySelector('#prof-new-pw').value;
      const confPw = mBody.querySelector('#prof-conf-pw').value;
      if (newPw !== confPw) {
        showToast('New password and confirmation do not match.', 'err');
        return;
      }
      try {
        await api.changeOwnPassword(curPw, newPw);
        dirty = true;
        showToast('Password updated successfully!');
        mBody.querySelector('#prof-pw-form').reset();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}
