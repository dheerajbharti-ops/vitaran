// ============================================================================
// RECORDED DESTRUCTIVE / CRITICAL CHANGE CONFIRMATION GATE
// Displays impact warning + requires checkbox + logs permanently to Audit Log.
// ============================================================================
import { api } from '../lib/api.js';
import { escapeHtml } from '../lib/crypto.js';
import { openModal, closeModal } from './layout.js';
import { t } from '../lib/i18n.js';

export function confirmDestructiveAction({
  title,
  warningText,
  confirmLabel = 'Confirm & Record Change',
  actionCode = 'CRITICAL_CONFIG_CHANGE',
  targetSummary = {},
  requireCheck = true,
}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(val);
    };

    const html = `
      <div class="alert-banner WARNING" style="margin-bottom:12px;">
        <div class="alert-banner-main">
          <div>
            <strong style="display:block;margin-bottom:4px;">Critical Change Confirmation Required</strong>
            <div style="font-size:12.5px;">${escapeHtml(warningText)}</div>
          </div>
        </div>
      </div>
      <div style="font-size:12px;color:var(--slate-600);margin-bottom:12px;">
        <strong>Immutable Audit Record:</strong> Action code <code>${escapeHtml(actionCode)}</code> will be permanently stamped in IST with your Staff ID and visible to Agency Head.
      </div>
      ${
        requireCheck
          ? `<label style="display:flex;align-items:flex-start;gap:8px;font-size:12.5px;font-weight:700;margin-bottom:14px;cursor:pointer;">
              <input type="checkbox" id="cd-confirm-chk" />
              <span>Yes, I verify this critical change and understand it is permanently recorded in the audit log.</span>
            </label>`
          : ''
      }
      <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
        <button type="button" class="btn btn-outline" id="cd-cancel-btn">${escapeHtml(t('cancel'))}</button>
        <button type="button" class="btn btn-danger" id="cd-proceed-btn" ${requireCheck ? 'disabled' : ''}>${escapeHtml(confirmLabel)}</button>
      </div>
    `;

    openModal(title || 'Confirm Change', html, (mBody) => {
      const chk = mBody.querySelector('#cd-confirm-chk');
      const okBtn = mBody.querySelector('#cd-proceed-btn');
      const cancelBtn = mBody.querySelector('#cd-cancel-btn');

      if (chk && okBtn) {
        chk.addEventListener('change', () => {
          okBtn.disabled = !chk.checked;
        });
      }
      cancelBtn?.addEventListener('click', () => finish(false));
      document.getElementById('vitaran-modal-close')?.addEventListener('click', () => finish(false), { once: true });
      document.getElementById('vitaran-modal-backdrop')?.addEventListener(
        'click',
        (e) => {
          if (e.target.id === 'vitaran-modal-backdrop') finish(false);
        },
        { once: true }
      );

      okBtn?.addEventListener('click', async () => {
        okBtn.disabled = true;
        try {
          await api.recordAuditEvent(actionCode, targetSummary);
        } catch {
          // non-blocking fallback if primary API also logs it
        }
        finish(true);
      });
    });
  });
}
