// ============================================================================
// SUPERVISOR AFTERNOON DOCUMENTATION & MAIL FOLDER DOCKET API
// Works in both Demo Sandbox and Live Supabase (schema Section 29).
// Covers:
//  1. Collect mail from Mail Registrar at Head Office
//  2. Mail In/Out Register update
//  3. Docket Mail Folder: Date | Letter No | File No (own) | Sign of Supervisor | Sign of Manager | Agency Head
//  4. Brief on progress of previous day mail comments
//  5. PU (Put Up) to Manager -> Agency Head
//  6. Monitor training + SV, TV & billing closures
// ============================================================================

function rid(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function buildSupervisorAfternoonSeed(today, yesterday) {
  return {
    logs: [
      {
        log_date: yesterday,
        mail_collected_at: `${yesterday}T08:15:00.000Z`,
        mail_collected_by_name: 'M. Venkatesh',
        mail_hq_notes: 'Collected Head Office routine circulars & IOCL safety circular.',
        mail_register_updated_at: `${yesterday}T08:30:00.000Z`,
        mail_in_count: 3,
        mail_out_count: 2,
        prev_day_brief_at: `${yesterday}T08:40:00.000Z`,
        prev_day_brief_notes: 'All previous day Head Office queries replied and filed.',
        pu_submitted_at: `${yesterday}T09:00:00.000Z`,
        pu_submitted_by: 'u-sup-3',
        pu_submitted_by_name: 'M. Venkatesh',
        manager_signed_at: `${yesterday}T09:30:00.000Z`,
        manager_signed_by: 'u-mgr-2',
        manager_signed_by_name: 'Manager R. K. Sharma',
        manager_remarks: 'Verified Mail In/Out & IOCL circular; forwarded to Agency Head.',
        head_signed_at: `${yesterday}T10:15:00.000Z`,
        head_signed_by: 'u-head-1',
        head_signed_by_name: 'A. K. Nair',
        head_remarks: '1) Confirm fire-hose pressure test reply sent to Head Office; 2) Ensure pending SV/TV KYC files are closed by tomorrow 1600h.',
        training_monitored_at: `${yesterday}T10:20:00.000Z`,
        training_monitor_notes: 'Billing Clerks practising SDMS modules 1-3 on dummy data.',
        sv_tv_billing_checked_at: `${yesterday}T10:45:00.000Z`,
        sv_closed_count: 4,
        tv_closed_count: 2,
        billing_closure_notes: 'All day SV/TV and refill cash memos reconciled.',
        updated_at: `${yesterday}T10:45:00.000Z`,
      },
    ],
    docket: [
      {
        docket_id: 'dkt-demo-prev-1',
        docket_date: yesterday,
        direction: 'IN',
        letter_no: 'HO/OPS/2026/114',
        file_no_own: 'VITARAN/HO/04/26',
        subject: 'Quarterly Fire Safety & Cylinder Godown Inspection Schedule',
        prev_day_action_note: 'Fire-hose pressure test reply drafted for dispatch.',
        supervisor_signed_by: 'u-sup-3',
        supervisor_signed_name: 'M. Venkatesh',
        supervisor_signed_at: `${yesterday}T08:50:00.000Z`,
        manager_signed_by: 'u-mgr-2',
        manager_signed_name: 'Manager R. K. Sharma',
        manager_signed_at: `${yesterday}T09:30:00.000Z`,
        manager_remarks: 'Put up to Agency Head for perusal.',
        head_signed_by: 'u-head-1',
        head_signed_name: 'A. K. Nair',
        head_signed_at: `${yesterday}T10:15:00.000Z`,
        head_remarks: 'Confirm reply sent to Head Office & report tomorrow.',
        created_at: `${yesterday}T08:50:00.000Z`,
      },
    ],
  };
}

export function buildSupervisorAfternoonApi({
  IS_DEMO_MODE,
  supabase,
  loadDb,
  saveDb,
  appendDemoAudit,
  insertLiveAudit,
  userHasRole,
  assertNoConfigError,
  assertOpsWrite,
  getIstToday,
  getIstDateOffset,
}) {
  function ensureDemoBucket(db) {
    if (!db.supervisorAfternoon) {
      db.supervisorAfternoon = buildSupervisorAfternoonSeed(getIstToday(), getIstDateOffset(-1));
    }
    if (!Array.isArray(db.supervisorAfternoon.logs)) db.supervisorAfternoon.logs = [];
    if (!Array.isArray(db.supervisorAfternoon.docket)) db.supervisorAfternoon.docket = [];
    return db.supervisorAfternoon;
  }

  function makeEmptyLog(logDate) {
    return {
      log_date: logDate,
      mail_collected_at: null,
      mail_collected_by_name: null,
      mail_hq_notes: '',
      mail_register_updated_at: null,
      mail_in_count: 0,
      mail_out_count: 0,
      prev_day_brief_at: null,
      prev_day_brief_notes: '',
      pu_submitted_at: null,
      pu_submitted_by: null,
      pu_submitted_by_name: null,
      manager_signed_at: null,
      manager_signed_by: null,
      manager_signed_by_name: null,
      manager_remarks: '',
      head_signed_at: null,
      head_signed_by: null,
      head_signed_by_name: null,
      head_remarks: '',
      training_monitored_at: null,
      training_monitor_notes: '',
      sv_tv_billing_checked_at: null,
      sv_closed_count: 0,
      tv_closed_count: 0,
      billing_closure_notes: '',
      updated_at: null,
    };
  }

  return {
    async getSupervisorAfternoonState(dateStr = null) {
      assertNoConfigError();
      const today = dateStr || getIstToday();
      const yesterday = getIstDateOffset(-1);

      if (IS_DEMO_MODE) {
        const db = loadDb();
        const bucket = ensureDemoBucket(db);
        const logs = [...bucket.logs].sort((a, b) => String(b.log_date).localeCompare(String(a.log_date)));
        const todayLog = logs.find((l) => l.log_date === today) || makeEmptyLog(today);
        const prevDayLog = logs.find((l) => l.log_date < today) || null;
        const docketRows = [...bucket.docket].sort((a, b) => {
          const dCmp = String(b.docket_date || '').localeCompare(String(a.docket_date || ''));
          return dCmp !== 0 ? dCmp : String(b.created_at || '').localeCompare(String(a.created_at || ''));
        });
        return { today, yesterday, todayLog, prevDayLog, recentLogs: logs.slice(0, 14), docketRows: docketRows.slice(0, 60) };
      }

      const [logsRes, docketRes] = await Promise.all([
        supabase.from('supervisor_afternoon_logs').select('*').order('log_date', { ascending: false }).limit(14),
        supabase.from('mail_folder_docket').select('*').order('docket_date', { ascending: false }).order('created_at', { ascending: false }).limit(60),
      ]);
      if (logsRes.error) throw logsRes.error;
      if (docketRes.error) throw docketRes.error;
      const logs = logsRes.data || [];
      const todayLog = logs.find((l) => l.log_date === today) || makeEmptyLog(today);
      const prevDayLog = logs.find((l) => l.log_date < today) || null;
      return { today, yesterday, todayLog, prevDayLog, recentLogs: logs, docketRows: docketRes.data || [] };
    },

    async saveSupervisorAfternoonStep(stepKey, payload = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
        throw new Error('RBAC Violation: Only Supervisor, Manager, or Agency Head can update Afternoon Documentation workflow.');
      }

      const logDate = String(payload.log_date || getIstToday()).slice(0, 10);
      const nowIso = new Date().toISOString();
      const patch = { log_date: logDate, updated_at: nowIso };

      if (stepKey === 'mail_collect') {
        patch.mail_collected_at = nowIso;
        patch.mail_collected_by_name = user.full_name;
        patch.mail_hq_notes = String(payload.mail_hq_notes || '').trim().slice(0, 300) || 'Mail collected from Mail Registrar, Head Office.';
      } else if (stepKey === 'mail_register') {
        patch.mail_register_updated_at = nowIso;
        patch.mail_in_count = Math.max(0, parseInt(payload.mail_in_count, 10) || 0);
        patch.mail_out_count = Math.max(0, parseInt(payload.mail_out_count, 10) || 0);
      } else if (stepKey === 'prev_day_brief') {
        const note = String(payload.prev_day_brief_notes || '').trim().slice(0, 400);
        if (!note) throw new Error('Enter brief on progress of previous day mail comments.');
        patch.prev_day_brief_at = nowIso;
        patch.prev_day_brief_notes = note;
      } else if (stepKey === 'pu_to_manager') {
        patch.pu_submitted_at = nowIso;
        patch.pu_submitted_by = user.user_id;
        patch.pu_submitted_by_name = user.full_name;
      } else if (stepKey === 'manager_sign_pu') {
        if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
          throw new Error('Only Manager can sign and forward the Afternoon Mail PU to Agency Head.');
        }
        patch.manager_signed_at = nowIso;
        patch.manager_signed_by = user.user_id;
        patch.manager_signed_by_name = user.full_name;
        patch.manager_remarks = String(payload.remarks || '').trim().slice(0, 300) || 'Reviewed & Put Up to Agency Head.';
      } else if (stepKey === 'head_sign_pu') {
        if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
          throw new Error('Only Agency Head can countersign the Mail Folder PU.');
        }
        patch.head_signed_at = nowIso;
        patch.head_signed_by = user.user_id;
        patch.head_signed_by_name = user.full_name;
        patch.head_remarks = String(payload.remarks || '').trim().slice(0, 400) || 'Perused & Noted.';
      } else if (stepKey === 'training_monitor') {
        patch.training_monitored_at = nowIso;
        patch.training_monitor_notes = String(payload.training_monitor_notes || '').trim().slice(0, 300) || 'Supervised training playlists & dummy-data practice monitored.';
      } else if (stepKey === 'sv_tv_billing') {
        patch.sv_tv_billing_checked_at = nowIso;
        patch.sv_closed_count = Math.max(0, parseInt(payload.sv_closed_count, 10) || 0);
        patch.tv_closed_count = Math.max(0, parseInt(payload.tv_closed_count, 10) || 0);
        patch.billing_closure_notes = String(payload.billing_closure_notes || '').trim().slice(0, 300) || 'SV, TV & day billing closures checked.';
      } else {
        throw new Error(`Unknown afternoon workflow step: ${stepKey}`);
      }

      if (IS_DEMO_MODE) {
        const db = loadDb();
        const bucket = ensureDemoBucket(db);
        let row = bucket.logs.find((l) => l.log_date === logDate);
        if (!row) {
          row = makeEmptyLog(logDate);
          bucket.logs.unshift(row);
        }
        Object.assign(row, patch);
        appendDemoAudit(db, user, `SUP_AFTERNOON_${stepKey.toUpperCase()}`, { log_date: logDate });
        saveDb(db);
        return row;
      }

      const { data, error } = await supabase
        .from('supervisor_afternoon_logs')
        .upsert(patch, { onConflict: 'log_date' })
        .select()
        .single();
      if (error) throw error;
      if (insertLiveAudit) await insertLiveAudit(user, `SUP_AFTERNOON_${stepKey.toUpperCase()}`, { log_date: logDate });
      return data;
    },

    async addMailFolderDocketEntry(payload = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
        throw new Error('RBAC Violation: Only Supervisor, Manager, or Agency Head can docket Mail Folder entries.');
      }

      const letterNo = String(payload.letter_no || '').trim().slice(0, 80);
      const fileNoOwn = String(payload.file_no_own || '').trim().slice(0, 80);
      const subject = String(payload.subject || '').trim().slice(0, 200);
      const prevAction = String(payload.prev_day_action_note || '').trim().slice(0, 240);
      const direction = String(payload.direction || 'IN').toUpperCase() === 'OUT' ? 'OUT' : 'IN';
      const docketDate = String(payload.docket_date || getIstToday()).slice(0, 10);

      if (!letterNo) throw new Error('Enter Letter No.');
      if (!fileNoOwn) throw new Error('Enter File No (Own).');

      const nowIso = new Date().toISOString();
      const rec = {
        docket_date: docketDate,
        direction,
        letter_no: letterNo,
        file_no_own: fileNoOwn,
        subject,
        prev_day_action_note: prevAction,
        supervisor_signed_by: user.user_id,
        supervisor_signed_name: user.full_name,
        supervisor_signed_at: nowIso,
      };

      if (IS_DEMO_MODE) {
        const db = loadDb();
        const bucket = ensureDemoBucket(db);
        const full = {
          docket_id: rid('dkt'),
          ...rec,
          manager_signed_by: null,
          manager_signed_name: null,
          manager_signed_at: null,
          manager_remarks: '',
          head_signed_by: null,
          head_signed_name: null,
          head_signed_at: null,
          head_remarks: '',
          created_at: nowIso,
        };
        bucket.docket.unshift(full);
        appendDemoAudit(db, user, 'MAIL_DOCKET_ADDED', { docket_date: docketDate, letter_no: letterNo, file_no_own: fileNoOwn });
        saveDb(db);
        return full;
      }

      const { data, error } = await supabase.from('mail_folder_docket').insert(rec).select().single();
      if (error) throw error;
      if (insertLiveAudit) await insertLiveAudit(user, 'MAIL_DOCKET_ADDED', { docket_date: docketDate, letter_no: letterNo, file_no_own: fileNoOwn });
      return data;
    },

    async signMailFolderDocket(docketId, { roleStage = 'MANAGER', remarks = '' } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      const stage = String(roleStage || 'MANAGER').toUpperCase() === 'AGENCY_HEAD' ? 'AGENCY_HEAD' : 'MANAGER';
      if (stage === 'MANAGER' && !userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
        throw new Error('Only Manager can sign the Manager column on Mail Folder Docket.');
      }
      if (stage === 'AGENCY_HEAD' && !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
        throw new Error('Only Agency Head can sign the Agency Head column on Mail Folder Docket.');
      }

      const nowIso = new Date().toISOString();
      const cleanRem = String(remarks || '').trim().slice(0, 300);
      const patch =
        stage === 'MANAGER'
          ? {
              manager_signed_by: user.user_id,
              manager_signed_name: user.full_name,
              manager_signed_at: nowIso,
              manager_remarks: cleanRem || 'Signed & PU to Agency Head',
            }
          : {
              head_signed_by: user.user_id,
              head_signed_name: user.full_name,
              head_signed_at: nowIso,
              head_remarks: cleanRem || 'Perused',
            };

      if (IS_DEMO_MODE) {
        const db = loadDb();
        const bucket = ensureDemoBucket(db);
        const row = bucket.docket.find((d) => d.docket_id === docketId);
        if (!row) throw new Error('Mail docket entry not found.');
        Object.assign(row, patch);
        appendDemoAudit(db, user, `MAIL_DOCKET_SIGNED_${stage}`, { docket_id: docketId, letter_no: row.letter_no });
        saveDb(db);
        return row;
      }

      const { data, error } = await supabase
        .from('mail_folder_docket')
        .update(patch)
        .eq('docket_id', docketId)
        .select()
        .single();
      if (error) throw error;
      if (insertLiveAudit) await insertLiveAudit(user, `MAIL_DOCKET_SIGNED_${stage}`, { docket_id: docketId });
      return data;
    },
  };
}
