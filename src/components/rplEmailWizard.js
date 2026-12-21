// ============================================================================
// MANAGER TO-DO: PMKVY RPL TYPE-4 (BICE) NOMINATION EMAIL WIZARD
// Auto-populates uncertified HSSC staff, prompts for missing details,
// includes "+ Add Employee for Onboarding", and targets Indane LPG vertical.
// ============================================================================
import { api } from '../lib/api.js';
import { canSendToSupervisorPrint } from '../data/areas.js';
import { escapeHtml, formatIstDate } from '../lib/crypto.js';
import { openModal, printBtnLabel, showToast, triggerPrint } from './layout.js';
import { openStaffOnboardingModal } from './staffOnboarding.js';

export function getUncertifiedRplStaff(staffList) {
  const rplRoles = new Set(['DRIVER', 'CO_DRIVER', 'MECHANIC']);
  return staffList.filter((s) => s.is_active && rplRoles.has(s.role) && !String(s.hssc_cert_no || '').trim());
}

export function openRplEmailWizardModal(currentUser, staffList, vehicles, config, onRefresh) {
  const nominees = getUncertifiedRplStaff(staffList);

  const buildEmail = (foEmail, foName, sapCode, mgrName, mgrEmail, includeStateHead, rows) => {
    const countDel = rows.filter((r) => r.role === 'CO_DRIVER' || r.role === 'DRIVER').length;
    const countMech = rows.filter((r) => r.role === 'MECHANIC').length;
    const countTank = rows.filter((r) => r.role === 'DRIVER').length;

    const ccList = ['Regional Manager - LPG (State LPG Office)'];
    if (includeStateHead) ccList.push('Executive Director & State Head (State LPG Office)');

    const rosterLines = rows
      .map(
        (r, i) =>
          `${i + 1}. ${r.full_name} | Role: ${r.role} | QP: ${r.hssc_qp_code || 'HYC/Q3201'} | Mob: ${r.mobile_no} | DOB: ${
            r.dob ? formatIstDate(r.dob) : '[FILL DOB]'
          } | Exp: ${r.experience_years || 0} yrs | SIDH e-KYC: ${r.sidh_ekyc_status || 'PENDING'}`
      )
      .join('\n');

    const subject = `Request for Staff Enrollment & Batch Creation under PMKVY RPL Type-4 (BICE) – ${config.agencyName}, SAP Code: ${sapCode}`;
    const body = `Dear ${foName || 'Sir / Madam'},

I am writing to formally request the enrollment of our active Indane LPG distributorship staff under the Pradhan Mantri Kaushal Vikas Yojana (PMKVY) – Recognition of Prior Learning (RPL) Type-4 (Best-in-Class Employers) certification program through Indian Oil Corporation Limited (IOCL) and the Hydrocarbon Sector Skill Council (HSSC).

As an authorized Indane LPG Distributorship (${config.agencyName}) operating at ${config.address} under the regional Indane Area Office, we would like to nominate ${rows.length} eligible personnel for on-site/cluster skill assessment and NSQF certification. All nominated employees have verified on-the-job experience, active Aadhaar-linked mobile numbers for Skill India Digital Hub (SIDH) e-KYC, and valid employment & police verification records.

Summary of Staff for Nomination
- Distributorship Name: ${config.agencyName} (Indane LPG Distributorship)
- IOCL SAP / Distributorship Code: ${sapCode}
- Location: ${config.address}
- Total Staff Nominated: ${rows.length}
  * LPG Delivery Personnel (HYC/Q3201): ${countDel}
  * LPG Mechanic (HYC/Q3401): ${countMech}
  * Delivery / Tank Lorry Driver (HYC/Q3301): ${countTank}

Nomination Roster:
${rosterLines || '(No uncertified staff pending — click "+ Add Employee for Onboarding" if new staff joined.)'}

We kindly request the Indane Area Office to initiate batch creation with HSSC and share the designated Batch ID along with the tentative assessment schedule so we can complete our staff's portal mapping on the Skill India Digital Hub (SIDH).

Thank you for your continued support and guidance. Please let us know if any additional documentation is required from our end.

Warm regards,
${mgrName}
Manager / Agency Head
${config.agencyName}
Mobile: ${currentUser.mobile_no}
Email: ${mgrEmail}`;

    return { to: foEmail, cc: ccList.join('; '), subject, body };
  };

  const missingPrompts = nominees.filter((n) => !n.dob || !n.sidh_ekyc_status || n.sidh_ekyc_status === 'PENDING');

  const html = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
      <div>
        <span class="badge badge-amber">${nominees.length} Uncertified Staff Detected</span>
        ${missingPrompts.length ? `<span class="badge badge-red">${missingPrompts.length} Need DOB / SIDH Detail</span>` : ''}
      </div>
      <button type="button" class="btn btn-sm btn-primary" id="rpl-add-staff-btn">+ Add / Onboard New Employee</button>
    </div>

    ${
      missingPrompts.length
        ? `<div class="card" style="background:var(--amber-100);padding:10px;margin-bottom:10px;">
            <strong style="font-size:12px;">Quick Prompt — Complete Missing SIDH/RPL Details Inline:</strong>
            ${missingPrompts
              .map(
                (m) => `
              <div class="grid-4" style="margin-top:6px;align-items:end;">
                <div><strong style="font-size:12px;">${escapeHtml(m.full_name)}</strong><br/><span style="font-size:11px;">${escapeHtml(m.role)} (${escapeHtml(m.hssc_qp_code || 'HYC/Q3201')})</span></div>
                <div><label class="form-label">DOB</label><input class="input" type="date" data-rpl-dob="${escapeHtml(m.user_id)}" value="${escapeHtml(m.dob || '')}" /></div>
                <div><label class="form-label">Exp (Yrs)</label><input class="input" type="number" step="0.5" data-rpl-exp="${escapeHtml(m.user_id)}" value="${escapeHtml(m.experience_years ?? 1)}" /></div>
                <div><label class="form-label">SIDH e-KYC</label>
                  <select class="input" data-rpl-sidh="${escapeHtml(m.user_id)}">
                    <option value="PENDING" ${m.sidh_ekyc_status === 'PENDING' ? 'selected' : ''}>PENDING</option>
                    <option value="COMPLETED" ${m.sidh_ekyc_status === 'COMPLETED' ? 'selected' : ''}>COMPLETED</option>
                  </select>
                </div>
              </div>
            `
              )
              .join('')}
            <button type="button" class="btn btn-sm btn-navy" id="rpl-save-missing-btn" style="margin-top:8px;">Save Staff Details & Refresh Draft</button>
          </div>`
        : ''
    }

    <div class="grid-3">
      <div class="form-row">
        <label class="form-label">To: Field Officer Email</label>
        <input class="input" id="rpl-fo-email" value="${escapeHtml(config.fieldOfficerEmail || '')}" placeholder="field.officer@oil-company.example" />
      </div>
      <div class="form-row">
        <label class="form-label">Officer Name</label>
        <input class="input" id="rpl-fo-name" value="Field Officer (Regional LPG Office)" />
      </div>
      <div class="form-row">
        <label class="form-label">IOCL SAP Code</label>
        <input class="input" id="rpl-sap" value="${escapeHtml(config.sapCode || '000000')}" />
      </div>
      <div class="form-row">
        <label class="form-label">Sender Name</label>
        <input class="input" id="rpl-mgr-name" value="${escapeHtml(currentUser.full_name)}" />
      </div>
      <div class="form-row">
        <label class="form-label">Sender Email</label>
        <input class="input" id="rpl-mgr-email" value="${escapeHtml(config.eodArchiveEmail || '')}" placeholder="agency@your-agency.com" />
      </div>
      <div class="form-row" style="display:flex;align-items:center;gap:8px;padding-top:22px;">
        <input type="checkbox" id="rpl-cc-ed" checked />
        <label for="rpl-cc-ed" style="font-size:12px;font-weight:700;">CC State Head (State LPG Office)</label>
      </div>
    </div>

    <div class="form-row">
      <label class="form-label">Ready-to-Send Email Draft (Indane LPG)</label>
      <textarea class="input" id="rpl-draft-box" style="min-height:240px;font-size:12px;font-family:monospace;"></textarea>
    </div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary" id="rpl-copy-btn">Copy Full Email</button>
      <a class="btn btn-navy" id="rpl-mailto-btn" href="#">Open in Email App</a>
      ${
        canSendToSupervisorPrint(currentUser)
          ? `<button type="button" class="btn btn-outline" id="rpl-print-btn">🖨 ${escapeHtml(printBtnLabel(currentUser, 'Print / Save Formatted A4 Letter PDF', 'Send A4 Letter to Supervisor Print'))}</button>`
          : ''
      }
    </div>
  `;

  openModal('Manager To-Do: PMKVY RPL Type-4 (HSSC) Nomination Draft', html, (body, close) => {
    const draftBox = body.querySelector('#rpl-draft-box');
    const mailtoBtn = body.querySelector('#rpl-mailto-btn');
    const inputs = ['#rpl-fo-email', '#rpl-fo-name', '#rpl-sap', '#rpl-mgr-name', '#rpl-mgr-email', '#rpl-cc-ed'];

    const getCurrentFields = () => ({
      foEmail: body.querySelector('#rpl-fo-email').value,
      foName: body.querySelector('#rpl-fo-name').value,
      sapCode: body.querySelector('#rpl-sap').value,
      mgrName: body.querySelector('#rpl-mgr-name').value,
      mgrEmail: body.querySelector('#rpl-mgr-email').value,
      includeStateHead: body.querySelector('#rpl-cc-ed').checked,
    });

    const rebuild = () => {
      const f = getCurrentFields();
      const em = buildEmail(f.foEmail, f.foName, f.sapCode, f.mgrName, f.mgrEmail, f.includeStateHead, nominees);
      draftBox.value = `To: ${em.to}\nCc: ${em.cc}\nSubject: ${em.subject}\n\n${em.body}`;
      mailtoBtn.href = `mailto:${encodeURIComponent(em.to)}?subject=${encodeURIComponent(
        em.subject
      )}&body=${encodeURIComponent(em.body)}`;
    };

    inputs.forEach((sel) => body.querySelector(sel).addEventListener('input', rebuild));
    body.querySelector('#rpl-cc-ed').addEventListener('change', rebuild);
    rebuild();

    body.querySelector('#rpl-print-btn')?.addEventListener('click', () => {
      const f = getCurrentFields();
      const em = buildEmail(f.foEmail, f.foName, f.sapCode, f.mgrName, f.mgrEmail, f.includeStateHead, nominees);
      const countDel = nominees.filter((r) => r.role === 'CO_DRIVER' || r.role === 'DRIVER').length;
      const countMech = nominees.filter((r) => r.role === 'MECHANIC').length;
      const countTank = nominees.filter((r) => r.role === 'DRIVER').length;
      const letterHtml = `
        <div class="print-sheet">
          <div style="border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:flex-start;">
            <div>
              <h2 style="margin:0;font-size:16px;">${escapeHtml(config.agencyName)}</h2>
              <div style="font-size:11px;">${escapeHtml(config.distributorType)} • ${escapeHtml(config.address)}</div>
              <div style="font-size:11px;">IOCL SAP / Distributorship Code: <strong>${escapeHtml(f.sapCode)}</strong></div>
            </div>
            <div style="text-align:right;font-size:11px;">
              <strong>Ref:</strong> VITARAN/HSSC-RPL/${new Date().getFullYear()}<br/>
              <strong>Date:</strong> ${formatIstDate(new Date().toISOString().slice(0, 10))}
            </div>
          </div>

          <div style="font-size:11.5px;margin-bottom:10px;">
            <div><strong>To:</strong> ${escapeHtml(f.foName)} (${escapeHtml(f.foEmail)})</div>
            <div><strong>Cc:</strong> ${escapeHtml(em.cc)}</div>
            <div style="margin-top:6px;"><strong>Subject:</strong> <u>${escapeHtml(em.subject)}</u></div>
          </div>

          <p style="font-size:11.5px;margin:8px 0;">Dear ${escapeHtml(f.foName || 'Sir / Madam')},</p>
          <p style="font-size:11.5px;margin:8px 0;">
            I am writing to formally request the enrollment of our active Indane LPG distributorship staff under the
            <strong>Pradhan Mantri Kaushal Vikas Yojana (PMKVY) – Recognition of Prior Learning (RPL) Type-4 (Best-in-Class Employers)</strong>
            certification program through <strong>Indian Oil Corporation Limited (IOCL)</strong> and the <strong>Hydrocarbon Sector Skill Council (HSSC)</strong>.
          </p>
          <p style="font-size:11.5px;margin:8px 0;">
            As an authorized Indane LPG Distributorship operating at ${escapeHtml(config.address)} under the regional Indane Area Office,
            we nominate <strong>${nominees.length}</strong> eligible personnel for on-site/cluster skill assessment and NSQF certification
            (LPG Delivery Personnel <code>HYC/Q3201</code>: ${countDel}, LPG Mechanic <code>HYC/Q3401</code>: ${countMech}, Delivery/Tank Lorry Driver <code>HYC/Q3301</code>: ${countTank}).
          </p>

          <h4 style="margin:10px 0 4px;font-size:12px;">Staff Nomination Roster (For Skill India Digital Hub — SIDH Mapping)</h4>
          <table class="print-table">
            <thead>
              <tr>
                <th>Sl.</th>
                <th>Full Name (as per Aadhaar)</th>
                <th>Role</th>
                <th>HSSC QP Code</th>
                <th>Aadhaar-Linked Mobile</th>
                <th>DOB</th>
                <th>Exp (Yrs)</th>
                <th>SIDH e-KYC</th>
              </tr>
            </thead>
            <tbody>
              ${
                nominees.length
                  ? nominees
                      .map(
                        (r, i) => `<tr>
                    <td>${i + 1}</td>
                    <td>${escapeHtml(r.full_name)}</td>
                    <td>${escapeHtml(r.role)}</td>
                    <td>${escapeHtml(r.hssc_qp_code || 'HYC/Q3201')}</td>
                    <td>${escapeHtml(r.mobile_no)}</td>
                    <td>${r.dob ? formatIstDate(r.dob) : '________'}</td>
                    <td>${escapeHtml(r.experience_years || 0)}</td>
                    <td>${escapeHtml(r.sidh_ekyc_status || 'PENDING')}</td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="8" style="text-align:center;">No uncertified staff pending.</td></tr>`
              }
            </tbody>
          </table>

          <p style="font-size:11.5px;margin:10px 0;">
            We kindly request the Indane Area Office to initiate batch creation with HSSC and share the designated Batch ID
            along with the tentative assessment schedule so we can complete portal mapping on the Skill India Digital Hub (SIDH).
          </p>

          <div class="sig-grid" style="grid-template-columns:repeat(2,1fr);">
            <div class="sig-box">
              <div><strong>Prepared & Submitted By</strong><br/>${escapeHtml(f.mgrName)} (${escapeHtml(currentUser.mobile_no)})<br/>${escapeHtml(f.mgrEmail)}</div>
              <div class="sig-line">Manager Signature & Stamp</div>
            </div>
            <div class="sig-box">
              <div><strong>Approved & Forwarded By</strong><br/>Agency Head<br/>${escapeHtml(config.agencyName)}</div>
              <div class="sig-line">Agency Head Signature & Official Seal</div>
            </div>
          </div>
        </div>
      `;
      triggerPrint(false, letterHtml, currentUser, {
        doc_key: `HSSC_RPL_NOMINATION:${new Date().toISOString().slice(0, 10)}`,
        doc_type: 'HSSC_RPL_LETTER',
        doc_title: `PMKVY RPL Type-4 HSSC Nomination Letter (${nominees.length} Staff)`,
        doc_date: new Date().toISOString().slice(0, 10),
        folder_ref: 'Personnel & HSSC Training File',
      });
    });

    body.querySelector('#rpl-save-missing-btn')?.addEventListener('click', async () => {
      try {
        for (const m of missingPrompts) {
          const dob = body.querySelector(`[data-rpl-dob="${m.user_id}"]`).value;
          const exp = body.querySelector(`[data-rpl-exp="${m.user_id}"]`).value;
          const sidh = body.querySelector(`[data-rpl-sidh="${m.user_id}"]`).value;
          await api.updateStaff(m.user_id, {
            dob: dob || null,
            experience_years: Number(exp || 0),
            sidh_ekyc_status: sidh,
          });
        }
        showToast('Staff RPL details saved.');
        close();
        if (onRefresh) onRefresh();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    body.querySelector('#rpl-add-staff-btn').addEventListener('click', () => {
      close();
      openStaffOnboardingModal(currentUser, vehicles, null, onRefresh);
    });

    body.querySelector('#rpl-copy-btn').addEventListener('click', async () => {
      await navigator.clipboard.writeText(draftBox.value);
      showToast('RPL Nomination Email copied to clipboard!');
    });
  });
}
