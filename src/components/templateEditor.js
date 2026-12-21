// ============================================================================
// Agency Head-ONLY VISUAL TEMPLATE & AGENCY CONFIG EDITOR
// Every edit sets pending_manager_ack = true so Manager confirms receipt.
// ============================================================================
import { api } from '../lib/api.js';
import { VALID_LOGO_IDS, getActiveViewRole } from '../data/areas.js';
import { escapeHtml } from '../lib/crypto.js';
import { getActiveShellUser, openModal, showToast } from './layout.js';
import { confirmDestructiveAction } from './confirmDestructive.js';
import { icon } from './icons.js';

export function openAgencyConfigEditorModal(config, onSaved) {
  const safeSelectedLogo = VALID_LOGO_IDS.includes(config.selectedLogo) ? config.selectedLogo : 'concept-1';
  const activeUser = getActiveShellUser();
  const activeViewRole = activeUser ? getActiveViewRole(activeUser) : null;
  const canEditRsp = !activeUser || activeViewRole === 'AGENCY_HEAD';
  const canEditIdentity = !activeUser || activeViewRole === 'SUPERADMIN';
  const html = `
    <form id="head-cfg-form">
      <p style="font-size:12px;color:var(--slate-600);margin-top:0;">
        Changes take effect immediately and trigger a <strong>Manager Confirmation Gate</strong> banner on /manager.
      </p>
      <div class="grid-2">
        <div class="form-row">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <label class="form-label" style="margin:0;">Agency Name</label>
            <span class="badge ${canEditIdentity ? 'badge-navy' : 'badge-amber'}">${canEditIdentity ? 'Platform Admin Editable' : 'Platform Admin Only · Locked'}</span>
          </div>
          <input class="input" name="agencyName" value="${escapeHtml(config.agencyName)}" ${canEditIdentity ? '' : 'disabled'} />
        </div>
        <div class="form-row"><label class="form-label">SAP Code</label><input class="input" name="sapCode" value="${escapeHtml(config.sapCode)}" /></div>
        <div class="form-row"><label class="form-label">Active Consumer Holding (Manpower Scale)</label><input class="input" type="number" name="activeConsumers" value="${escapeHtml(config.activeConsumers)}" /></div>
      </div>

      <div class="card" style="background:var(--slate-100);padding:10px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:13px;">Indane RSP Rates (₹)</strong>
          <span class="badge ${canEditRsp ? 'badge-navy' : 'badge-amber'}">${canEditRsp ? 'Agency Head Editable' : 'Agency Head Only · Locked for Platform Admin'}</span>
        </div>
        <div class="grid-4" style="margin-top:6px;">
          <div><label class="form-label">14.2 kg</label><input class="input" type="number" step="0.5" name="kg14" value="${escapeHtml(config.rspRates.kg14)}" ${canEditRsp ? '' : 'disabled'} /></div>
          <div><label class="form-label">19 kg</label><input class="input" type="number" step="0.5" name="kg19" value="${escapeHtml(config.rspRates.kg19)}" ${canEditRsp ? '' : 'disabled'} /></div>
          <div><label class="form-label">5 kg</label><input class="input" type="number" step="0.5" name="kg5" value="${escapeHtml(config.rspRates.kg5)}" ${canEditRsp ? '' : 'disabled'} /></div>
          <div><label class="form-label">PR / Hose</label><input class="input" type="number" step="1" name="pr" value="${escapeHtml(config.rspRates.pr)}" ${canEditRsp ? '' : 'disabled'} /></div>
        </div>
      </div>

      <div class="card" style="background:var(--slate-100);padding:10px;margin-bottom:10px;">
        <strong style="font-size:13px;">Anti-Fraud Policy Controls (Agency Head Configurable)</strong>
        <div class="grid-2" style="margin-top:6px;">
          <label><input type="checkbox" name="requireEodOdoPhoto" ${config.antiFraud?.requireEodOdoPhoto ? 'checked' : ''} /> Require Live Camera EOD Odo Photo</label>
          <label><input type="checkbox" name="lockStartOdoToLastEnd" ${config.antiFraud?.lockStartOdoToLastEnd ? 'checked' : ''} /> Chain Start Odo to Last End Odo</label>
          <label><input type="checkbox" name="blindDualEntry" ${config.antiFraud?.blindDualEntry ? 'checked' : ''} /> Blind Dual-Entry (Hide Godown/Driver counts)</label>
          <label><input type="checkbox" name="blindEodPhysicalCount" ${config.antiFraud?.blindEodPhysicalCount ? 'checked' : ''} /> Require Blind EOD Physical Stock Count</label>
        </div>
        <div class="grid-2" style="margin-top:8px;">
          <div><label class="form-label">Odo Gap Tolerance (km)</label><input class="input" type="number" name="odoGapToleranceKm" value="${escapeHtml(config.antiFraud?.odoGapToleranceKm ?? 2)}" /></div>
          <div><label class="form-label">Mileage Anomaly Alert (%)</label><input class="input" type="number" name="mileageAnomalyPct" value="${escapeHtml(config.antiFraud?.mileageAnomalyPct ?? 20)}" /></div>
        </div>
        <div style="font-size:11.5px;color:var(--slate-600);margin-top:8px;">
          <strong>OCR Integration:</strong> OCR Server Secret Managed in Backend/Env.
        </div>
      </div>

      <div class="alert-banner INFO" style="margin-bottom:10px;">
        ${icon('globe', 16)}
        <div><strong>East / West Delivery Areas:</strong> Managed exclusively in Delivery Areas Master (configurable by Agency Head and Manager; Supervisor may feed changes for approval).</div>
      </div>

      <div class="card" style="background:var(--slate-100);padding:10px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:13px;">Primary Agency Emblem / Icon</strong>
          <span class="badge ${canEditIdentity ? 'badge-navy' : 'badge-amber'}">${canEditIdentity ? 'Platform Admin Editable' : 'Platform Admin Only · Locked'}</span>
        </div>
        <div class="grid-3" style="margin-top:8px;">
          ${[
            ['concept-1', 'Emblem 1: Circular Crest', '/logos/emblem-1.svg'],
            ['concept-2', 'Emblem 2: Shield Mark', '/logos/emblem-2.svg'],
            ['concept-3', 'Emblem 3: Modern Flame', '/logos/emblem-3.svg'],
          ]
            .filter(([id]) => VALID_LOGO_IDS.includes(id))
            .map(
              ([id, lbl, imgSrc]) => `
            <label class="logo-pick-card ${safeSelectedLogo === id ? 'selected' : ''}">
              <img src="${escapeHtml(imgSrc || '/vitaran-logo.svg')}" alt="${escapeHtml(lbl)}" />
              <div style="font-size:11.5px;font-weight:700;"><input type="radio" name="selectedLogo" value="${escapeHtml(id)}" ${safeSelectedLogo === id ? 'checked' : ''} ${canEditIdentity ? '' : 'disabled'} /> ${escapeHtml(lbl)}</div>
            </label>
          `
            )
            .join('')}
        </div>
      </div>

      <button type="submit" class="btn btn-primary btn-block">Save Config & Require Manager Confirmation</button>
    </form>
  `;

  const modalTitle =
    activeViewRole === 'SUPERADMIN'
      ? 'Platform Admin — Agency Identity & Policy Controls'
      : 'Agency Head — RSP Pricing & Anti-Fraud Controls';

  openModal(modalTitle, html, (body, close) => {
    body.querySelector('#head-cfg-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const rawLogo = String((canEditIdentity ? fd.get('selectedLogo') : config.selectedLogo) || safeSelectedLogo);
      const nextLogo = canEditIdentity && VALID_LOGO_IDS.includes(rawLogo) ? rawLogo : safeSelectedLogo;

      const confirmed = await confirmDestructiveAction({
        title: 'Save Agency Head Settings & RSP Rates?',
        warningText: 'Updating RSP pricing, anti-fraud controls, or primary emblem affects active agency calculations and triggers a Manager confirmation gate.',
        confirmLabel: 'Save & Record Settings',
        actionCode: 'UPDATE_AGENCY_CONFIG',
        targetSummary: { sapCode: fd.get('sapCode'), selectedLogo: nextLogo, kg14: fd.get('kg14') },
      });
      if (!confirmed) return;

      const { ocrApiKey: _omitOcrKey, ...cleanPhotoMandates } = config.photoMandates || {};

      try {
        await api.updateConfig({
          ...config,
          photoMandates: cleanPhotoMandates,
          selectedLogo: canEditIdentity ? nextLogo : config.selectedLogo,
          agencyName: canEditIdentity ? fd.get('agencyName') : config.agencyName,
          sapCode: fd.get('sapCode'),
          activeConsumers: Number(fd.get('activeConsumers') || 4000),
          rspRates: canEditRsp
            ? {
                ...config.rspRates,
                kg14: Number(fd.get('kg14')),
                kg19: Number(fd.get('kg19')),
                kg5: Number(fd.get('kg5')),
                pr: Number(fd.get('pr')),
              }
            : config.rspRates,
          antiFraud: {
            requireEodOdoPhoto: fd.get('requireEodOdoPhoto') === 'on',
            lockStartOdoToLastEnd: fd.get('lockStartOdoToLastEnd') === 'on',
            blindDualEntry: fd.get('blindDualEntry') === 'on',
            blindEodPhysicalCount: fd.get('blindEodPhysicalCount') === 'on',
            odoGapToleranceKm: Number(fd.get('odoGapToleranceKm') || 2),
            mileageAnomalyPct: Number(fd.get('mileageAnomalyPct') || 20),
          },
        });
        showToast('Agency Head Settings saved! Manager confirmation banner activated.');
        close();
        if (onSaved) onSaved();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}

export function openOicTemplateEditorModal(templateKey, tpl, onSaved) {
  const isChecklist = templateKey === 'monthly_checklist';
  const isUndertaking = templateKey === 'trilingual_undertaking';
  const isGuide = templateKey === 'manager_guidebook';
  const isVisit = templateKey === 'iocl_visit_register';

  let extraFields = '';
  if (isChecklist) {
    extraFields = `
      <div class="form-row"><label class="form-label">Header Instruction</label><input class="input" name="headerNote" value="${escapeHtml(tpl.headerNote)}" /></div>
      <div class="form-row"><label class="form-label">Checklist Items (one per line)</label><textarea class="input" name="itemsText" style="min-height:130px;">${escapeHtml((tpl.items || []).join('\n'))}</textarea></div>
    `;
  } else if (isUndertaking) {
    extraFields = `
      <div class="form-row"><label class="form-label">English Clauses (one per line)</label><textarea class="input" name="clausesEn">${escapeHtml((tpl.clausesEn || []).join('\n'))}</textarea></div>
      <div class="form-row"><label class="form-label">Hindi Clauses (one per line)</label><textarea class="input" name="clausesHi">${escapeHtml((tpl.clausesHi || []).join('\n'))}</textarea></div>
      <div class="form-row"><label class="form-label">Kannada Clauses (one per line)</label><textarea class="input" name="clausesKn">${escapeHtml((tpl.clausesKn || []).join('\n'))}</textarea></div>
    `;
  } else if (isGuide) {
    extraFields = (tpl.sections || [])
      .map(
        (s, i) => `
      <div class="form-row">
        <label class="form-label">Section ${i + 1} Heading</label>
        <input class="input" name="secH_${i}" value="${escapeHtml(s.heading)}" />
        <label class="form-label" style="margin-top:4px;">Body</label>
        <textarea class="input" name="secB_${i}">${escapeHtml(s.body)}</textarea>
      </div>
    `
      )
      .join('');
  } else if (isVisit) {
    extraFields = `
      <div class="form-row"><label class="form-label">Inspection Audit Points (one per line)</label><textarea class="input" name="visitText" style="min-height:120px;">${escapeHtml((tpl.inspectionChecklist || []).join('\n'))}</textarea></div>
    `;
  } else {
    extraFields = `
      <div class="form-row"><label class="form-label">Certification Oath Text</label><textarea class="input" name="oathText">${escapeHtml(tpl.oathText || '')}</textarea></div>
    `;
  }

  const html = `
    <form id="head-tpl-form">
      <div class="grid-3">
        <div class="form-row"><label class="form-label">Template Title</label><input class="input" name="title" value="${escapeHtml(tpl.title)}" /></div>
        <div class="form-row"><label class="form-label">Document Ref</label><input class="input" name="docRef" value="${escapeHtml(tpl.docRef)}" /></div>
        <div class="form-row"><label class="form-label">Revision No</label><input class="input" name="revisionNo" value="${escapeHtml(tpl.revisionNo)}" /></div>
      </div>
      ${extraFields}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
        <button type="submit" class="btn btn-primary" style="flex:1;">Save Amended Template (Requires Manager Ack)</button>
        <button type="button" class="btn btn-outline" id="tpl-reset-btn">Reset to Factory Default</button>
      </div>
    </form>
  `;

  openModal(`Agency Head Template Editor — ${tpl.docRef}`, html, (body, close) => {
    body.querySelector('#tpl-reset-btn').addEventListener('click', async () => {
      const ok = await confirmDestructiveAction({
        title: `Reset Template "${tpl.docRef}" to Factory Default?`,
        warningText: 'Custom edits to this compliance template will be overwritten with IOCL/VITARAN factory defaults.',
        confirmLabel: 'Reset & Record',
        actionCode: 'RESET_TEMPLATE_DEFAULT',
        targetSummary: { templateKey, docRef: tpl.docRef },
      });
      if (!ok) return;
      try {
        await api.updateTemplate(templateKey, tpl, true);
        showToast('Template reset to IOCL factory default.');
        close();
        if (onSaved) onSaved();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    body.querySelector('#head-tpl-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const next = {
        ...tpl,
        title: fd.get('title'),
        docRef: fd.get('docRef'),
        revisionNo: fd.get('revisionNo'),
      };
      if (isChecklist) {
        next.headerNote = fd.get('headerNote');
        next.items = String(fd.get('itemsText') || '').split('\n').map((x) => x.trim()).filter(Boolean);
      } else if (isUndertaking) {
        next.clausesEn = String(fd.get('clausesEn') || '').split('\n').map((x) => x.trim()).filter(Boolean);
        next.clausesHi = String(fd.get('clausesHi') || '').split('\n').map((x) => x.trim()).filter(Boolean);
        next.clausesKn = String(fd.get('clausesKn') || '').split('\n').map((x) => x.trim()).filter(Boolean);
      } else if (isGuide) {
        next.sections = (tpl.sections || []).map((_, i) => ({
          heading: fd.get(`secH_${i}`),
          body: fd.get(`secB_${i}`),
        }));
      } else if (isVisit) {
        next.inspectionChecklist = String(fd.get('visitText') || '').split('\n').map((x) => x.trim()).filter(Boolean);
      } else {
        next.oathText = fd.get('oathText');
      }

      const ok = await confirmDestructiveAction({
        title: `Publish Amended Template "${next.docRef}"?`,
        warningText: 'All printable statutory sheets under /forms will update immediately and trigger Manager confirmation.',
        confirmLabel: 'Publish & Record',
        actionCode: 'UPDATE_TEMPLATE',
        targetSummary: { templateKey, docRef: next.docRef, revisionNo: next.revisionNo },
      });
      if (!ok) return;

      try {
        await api.updateTemplate(templateKey, next, false);
        showToast('Template amended! Manager confirmation pending.');
        close();
        if (onSaved) onSaved();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}
