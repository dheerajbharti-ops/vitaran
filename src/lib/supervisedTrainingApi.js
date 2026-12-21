// ============================================================================
// SUPERVISED TRAINING API (DEMO SANDBOX + LIVE SUPABASE RPC)
// Agency Head → Supervisor direct task • Sequential gated modules • Time recording •
// Supervisor line-item validation → Manager authorisation → Training Register.
// Mixed into `api` via Object.assign so `this.getCurrentUser()` etc. work.
// ============================================================================
import { TRAINING_PLAYLISTS, getPlaylistById, formatDurationMmSs } from '../data/trainingPlaylists.js';

const LEADERSHIP_VIEW_ROLES = ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];
const ENROLL_ROLES = ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'];
// Validation: Supervisor (primary) or Manager (secondary) must attest "Yes, I have seen the demo undertaken".
// Authorisation into the Training Register: Manager only.
const VALIDATE_ROLES = ['SHIFT_SUPERVISOR', 'OPS_MANAGER'];
const AUTHORIZE_ROLES = ['OPS_MANAGER'];
const READINESS_VIEW_ROLES = ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];
const ISSUE_ROLES = ['AGENCY_HEAD', 'OPS_MANAGER', 'SUPERADMIN'];
const DONE_STATUSES = ['CLERK_CONFIRMED', 'SUPERVISOR_VALIDATED'];

function rid(prefix) {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rnd}`;
}

function isMissingRelationError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(code) ||
    (msg.includes('supervised_training') && (msg.includes('does not exist') || msg.includes('schema cache'))) ||
    (msg.includes('could not find the function') && msg.includes('st_'))
  );
}

const NOT_INSTALLED_MSG =
  'Supervised Training database tables are not installed on the live server yet (schema Section 28). Ask System Administration to apply it.';

export function buildSupervisedTrainingSeed(nowIso, dueDate) {
  return {
    programs: [
      {
        program_id: 'prog-billing-sdms-2026',
        playlist_id: 'BILLING_SDMS_ONBOARDING',
        title: 'Onboard 2 New Billing Clerks & Validate Indane SDMS Playlist (Dummy-Data Practice)',
        instructions:
          'Agency Head Direct Task to Supervisor: onboard 2 new Billing Clerks, share the council-corroborated 8-module SDMS playlist, ensure each clerk practises every activity on dummy data before confirming, validate each line item, and submit for Manager authorisation into the Training Register.',
        target_trainee_count: 2,
        issued_by: 'u-head-1',
        issued_by_name: 'A. K. Nair',
        issued_by_role: 'AGENCY_HEAD',
        assigned_to_user_id: 'u-sup-3',
        assigned_to_name: 'M. Venkatesh',
        due_date: dueDate,
        playlist_shared_at: null,
        playlist_shared_by_name: null,
        playlist_share_channel: null,
        status: 'ACTIVE',
        created_at: nowIso,
      },
    ],
    enrollments: [],
    items: [],
    councilReverifications: [],
  };
}

// ---------------------------------------------------------------------------
// PURE STATE COMPUTATION (shared by demo + live)
// ---------------------------------------------------------------------------
export function computeTrainingState({ programs = [], enrollments = [], items = [], council = [], user = null, isLeadership = false }) {
  const itemsByEnr = new Map();
  items.forEach((it) => {
    if (!itemsByEnr.has(it.enrollment_id)) itemsByEnr.set(it.enrollment_id, new Map());
    itemsByEnr.get(it.enrollment_id).set(it.module_key, it);
  });

  const councilByPlaylist = new Map();
  council.forEach((c) => {
    const prev = councilByPlaylist.get(c.playlist_id);
    if (!prev || String(c.verified_at || '') > String(prev.verified_at || '')) councilByPlaylist.set(c.playlist_id, c);
  });

  const playlists = TRAINING_PLAYLISTS.map((p) => {
    const re = councilByPlaylist.get(p.playlist_id);
    return re
      ? {
          ...p,
          council_verification: {
            ...p.council_verification,
            reverified_by_name: re.verified_by_name,
            reverified_at: re.verified_at,
            reverify_notes: re.notes,
          },
        }
      : p;
  });

  const enrich = (enr) => {
    const playlist = playlists.find((p) => p.playlist_id === enr.playlist_id);
    if (!playlist) return null;
    const map = itemsByEnr.get(enr.enrollment_id) || new Map();
    const mods = playlist.modules.slice().sort((a, b) => a.order - b.order);
    let prevDone = true;
    const modules = mods.map((m) => {
      const item = map.get(m.module_key) || null;
      const unlocked = m.order === 1 || prevDone;
      let status = item?.status || (unlocked ? 'UNLOCKED' : 'LOCKED');
      if (!item && !unlocked) status = 'LOCKED';
      prevDone = Boolean(item && DONE_STATUSES.includes(item.status));
      return { ...m, item, status, unlocked };
    });
    const confirmedCount = modules.filter((m) => DONE_STATUSES.includes(m.status)).length;
    const validatedCount = modules.filter((m) => m.status === 'SUPERVISOR_VALIDATED').length;
    const pendingValidationCount = modules.filter((m) => m.status === 'CLERK_CONFIRMED').length;
    const totalDurationSeconds = modules.reduce((s, m) => s + Number(m.item?.duration_seconds || 0), 0);
    const next = modules.find((m) => !DONE_STATUSES.includes(m.status) && m.status !== 'LOCKED');
    const allConfirmed = confirmedCount === modules.length;
    const allValidated = validatedCount === modules.length;
    const managerAuthorized = Boolean(enr.manager_auth_at);
    let statusLabel = 'In Progress';
    if (managerAuthorized) statusLabel = 'Logged in Training Register ✓';
    else if (allValidated) statusLabel = 'Ready for Manager Authorisation';
    else if (pendingValidationCount > 0) statusLabel = 'Pending Supervisor Validation';
    else if (confirmedCount === 0 && !modules.some((m) => m.item)) statusLabel = 'Not Started';
    return {
      ...enr,
      playlist,
      modules,
      totalModules: modules.length,
      confirmedCount,
      validatedCount,
      pendingValidationCount,
      totalDurationSeconds,
      nextModule: next || null,
      allConfirmed,
      allValidated,
      managerAuthorized,
      statusLabel,
    };
  };

  const visibleEnrollments = (isLeadership ? enrollments : enrollments.filter((e) => e.user_id === user?.user_id))
    .map(enrich)
    .filter(Boolean)
    .sort((a, b) => String(a.enrolled_at || '').localeCompare(String(b.enrolled_at || '')));

  const programSummaries = programs.map((prog) => {
    const playlist = playlists.find((p) => p.playlist_id === prog.playlist_id) || null;
    const progEnrs = visibleEnrollments.filter((e) => e.program_id === prog.program_id);
    const totalModules = playlist ? playlist.modules.length : 0;
    const confirmedItems = progEnrs.flatMap((e) => e.modules.filter((m) => DONE_STATUSES.includes(m.status)));
    const durations = confirmedItems.map((m) => Number(m.item?.duration_seconds || 0)).filter((n) => n > 0);
    const target = Number(prog.target_trainee_count || 0);
    const supervisorTaskComplete = progEnrs.length >= target && target > 0 && progEnrs.every((e) => e.allValidated);
    return {
      ...prog,
      playlist,
      enrollments: progEnrs,
      summary: {
        targetTrainees: target,
        enrolledCount: progEnrs.length,
        onboardedNewCount: progEnrs.filter((e) => e.is_new_onboarding).length,
        totalLineItems: progEnrs.length * totalModules,
        practisedItems: confirmedItems.length,
        validatedItems: progEnrs.reduce((s, e) => s + e.validatedCount, 0),
        pendingValidationItems: progEnrs.reduce((s, e) => s + e.pendingValidationCount, 0),
        authorizedTrainees: progEnrs.filter((e) => e.managerAuthorized).length,
        avgDurationSeconds: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0,
        playlistShared: Boolean(prog.playlist_shared_at),
        supervisorTaskComplete,
        fullyComplete: supervisorTaskComplete && progEnrs.every((e) => e.managerAuthorized),
      },
    };
  });

  const allEnrs = visibleEnrollments;
  return {
    installed: true,
    playlists,
    programs: programSummaries,
    enrollments: allEnrs,
    myEnrollments: allEnrs.filter((e) => e.user_id === user?.user_id),
    totals: {
      playlistsCount: playlists.length,
      authenticatedPlaylists: playlists.filter((p) => p.council_verification?.status === 'AUTHENTICATED').length,
      enrolledTrainees: allEnrs.length,
      practisedItems: allEnrs.reduce((s, e) => s + e.confirmedCount, 0),
      validatedItems: allEnrs.reduce((s, e) => s + e.validatedCount, 0),
      totalLineItems: allEnrs.reduce((s, e) => s + e.totalModules, 0),
      authorizedTrainees: allEnrs.filter((e) => e.managerAuthorized).length,
    },
  };
}

export function buildStaffReadinessRows(state, staff = []) {
  const enrs = state?.enrollments || [];
  const rows = [];
  (staff || [])
    .filter((s) => s.is_active)
    .forEach((s) => {
      const roles = Array.from(new Set([s.role, ...(s.active_roles || [])]));
      const essential = TRAINING_PLAYLISTS.filter((p) => p.target_roles.some((r) => roles.includes(r)));
      essential.forEach((p) => {
        const e = enrs.find((x) => x.user_id === s.user_id && x.playlist_id === p.playlist_id) || null;
        const total = p.modules.length;
        const practised = e ? e.confirmedCount : 0;
        const validated = e ? e.validatedCount : 0;
        let stage = 'NOT_ENROLLED';
        if (e?.managerAuthorized) stage = 'REGISTERED';
        else if (e?.allValidated) stage = 'AWAITING_MANAGER_AUTH';
        else if (e && e.pendingValidationCount > 0) stage = 'AWAITING_VALIDATION';
        else if (e) stage = practised ? 'IN_PROGRESS' : 'ENROLLED';
        rows.push({
          user_id: s.user_id,
          full_name: s.full_name,
          role: s.role,
          mobile_no: s.mobile_no,
          playlist_id: p.playlist_id,
          playlist_label: p.short_label,
          total,
          practised,
          validated,
          percent: total ? Math.round((validated / total) * 100) : 0,
          totalDurationSeconds: e ? e.totalDurationSeconds : 0,
          stage,
          manager_auth_at: e?.manager_auth_at || null,
          register_id: e?.training_register_record_id || null,
        });
      });
    });
  const stageOrder = { NOT_ENROLLED: 0, ENROLLED: 1, IN_PROGRESS: 2, AWAITING_VALIDATION: 3, AWAITING_MANAGER_AUTH: 4, REGISTERED: 5 };
  rows.sort((a, b) => stageOrder[a.stage] - stageOrder[b.stage] || a.full_name.localeCompare(b.full_name));
  const staffWithPath = new Set(rows.map((r) => r.user_id)).size;
  return {
    rows,
    summary: {
      staffWithPath,
      paths: rows.length,
      registered: rows.filter((r) => r.stage === 'REGISTERED').length,
      inProgress: rows.filter((r) => ['ENROLLED', 'IN_PROGRESS', 'AWAITING_VALIDATION', 'AWAITING_MANAGER_AUTH'].includes(r.stage)).length,
      notEnrolled: rows.filter((r) => r.stage === 'NOT_ENROLLED').length,
      overallPercent: rows.length ? Math.round(rows.reduce((s, r) => s + r.percent, 0) / rows.length) : 0,
    },
  };
}

export const READINESS_STAGE_LABELS = {
  NOT_ENROLLED: 'Not Enrolled',
  ENROLLED: 'Enrolled',
  IN_PROGRESS: 'In Progress',
  AWAITING_VALIDATION: 'Awaiting Supervisor Validation',
  AWAITING_MANAGER_AUTH: 'Awaiting Manager Authorisation',
  REGISTERED: 'In Training Register ✓',
};

export function buildSupervisedTrainingApi(deps) {
  const {
    IS_DEMO_MODE,
    supabase,
    loadDb,
    saveDb,
    appendDemoAudit,
    userHasRole,
    assertNoConfigError,
    assertOpsWrite,
    getIstToday,
    getIstDateOffset,
  } = deps;

  const ensureDb = (db) => {
    if (!db.supervisedTraining || typeof db.supervisedTraining !== 'object') {
      db.supervisedTraining = buildSupervisedTrainingSeed(new Date().toISOString(), getIstDateOffset(3));
    }
    const st = db.supervisedTraining;
    ['programs', 'enrollments', 'items', 'councilReverifications'].forEach((k) => {
      if (!Array.isArray(st[k])) st[k] = [];
    });
    return st;
  };

  const findModule = (playlistId, moduleKey) => {
    const pl = getPlaylistById(playlistId);
    const mod = pl?.modules.find((m) => m.module_key === moduleKey) || null;
    if (!pl || !mod) throw new Error('Unknown training module.');
    return { pl, mod };
  };

  const assertSequentialUnlocked = (st, enr, pl, mod) => {
    if (mod.order === 1) return;
    const prev = pl.modules.find((m) => m.order === mod.order - 1);
    const prevItem = st.items.find((i) => i.enrollment_id === enr.enrollment_id && i.module_key === prev.module_key);
    if (!prevItem || !DONE_STATUSES.includes(prevItem.status)) {
      throw new Error(`Locked: complete and confirm Module ${prev.order} (${prev.title}) first to unlock this module.`);
    }
  };

  const liveCall = async (fn, params) => {
    const { data, error } = await supabase.rpc(fn, params);
    if (error) {
      if (isMissingRelationError(error)) throw new Error(NOT_INSTALLED_MSG);
      throw new Error(error.message || 'Training update failed.');
    }
    return data;
  };

  return {
    async getSupervisedTrainingState() {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      if (!user) throw new Error('Not signed in.');
      const isLeadership = userHasRole(user, LEADERSHIP_VIEW_ROLES);
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        saveDb(db);
        return computeTrainingState({
          programs: st.programs,
          enrollments: st.enrollments,
          items: st.items,
          council: st.councilReverifications,
          user,
          isLeadership,
        });
      }
      const [p, e, i, c] = await Promise.all([
        supabase.from('supervised_training_programs').select('*').order('created_at', { ascending: false }),
        supabase.from('supervised_training_enrollments').select('*'),
        supabase.from('supervised_training_items').select('*'),
        supabase.from('supervised_training_council').select('*'),
      ]);
      const firstErr = p.error || e.error || i.error || c.error;
      if (firstErr) {
        if (isMissingRelationError(firstErr)) {
          return { ...computeTrainingState({ user, isLeadership }), installed: false, notInstalledMessage: NOT_INSTALLED_MSG };
        }
        throw firstErr;
      }
      return computeTrainingState({
        programs: p.data || [],
        enrollments: e.data || [],
        items: i.data || [],
        council: c.data || [],
        user,
        isLeadership,
      });
    },

    async issueSupervisedTrainingProgram({ playlistId, targetTraineeCount = 2, dueDate, instructions = '', assignedToUserId } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, ISSUE_ROLES)) throw new Error('Only Agency Head or Manager can issue a training task.');
      const pl = getPlaylistById(playlistId);
      if (!pl) throw new Error('Select a valid playlist.');
      const target = Math.max(1, Math.min(20, Math.round(Number(targetTraineeCount) || 0)));
      const due = String(dueDate || getIstDateOffset(3)).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('Due date must be YYYY-MM-DD.');
      const staff = await this.listStaff();
      const sup = staff.find((s) => s.user_id === assignedToUserId && s.is_active && (s.role === 'SHIFT_SUPERVISOR' || (s.active_roles || []).includes('SHIFT_SUPERVISOR')));
      if (!sup) throw new Error('Assign the task to an active Supervisor (Supervisor IC).');
      const title = `Supervised training: ${pl.title} (${target} trainee${target > 1 ? 's' : ''}, dummy-data practice)`;
      const instr =
        String(instructions || '').trim().slice(0, 600) ||
        `Direct task to Supervisor: enrol/onboard ${target} ${pl.target_roles.join(' / ')} trainee(s), share the council-corroborated playlist, supervise dummy-data practice, validate each line item, and submit for Manager authorisation into the Training Register.`;
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        if (st.programs.some((x) => x.playlist_id === playlistId && x.status === 'ACTIVE')) {
          throw new Error('An active training task already exists for this playlist.');
        }
        const rec = {
          program_id: rid('prog'),
          playlist_id: playlistId,
          title,
          instructions: instr,
          target_trainee_count: target,
          issued_by: user.user_id,
          issued_by_name: user.full_name,
          issued_by_role: user.role,
          assigned_to_user_id: sup.user_id,
          assigned_to_name: sup.full_name,
          due_date: due,
          playlist_shared_at: null,
          playlist_shared_by_name: null,
          playlist_share_channel: null,
          status: 'ACTIVE',
          created_at: new Date().toISOString(),
        };
        st.programs.unshift(rec);
        appendDemoAudit(db, user, 'TRAINING_TASK_ISSUED', { playlist_id: playlistId, assigned_to: sup.full_name, target });
        saveDb(db);
        return rec;
      }
      return liveCall('st_issue_program', {
        p_playlist_id: playlistId,
        p_title: title,
        p_instructions: instr,
        p_target: target,
        p_due: due,
        p_assigned_to: sup.user_id,
      });
    },

    async enrollStaffInPlaylist({ programId, userId, isNewOnboarding = false } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, ENROLL_ROLES)) throw new Error('Only Supervisor, Manager or Agency Head can enrol trainees.');
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        const prog = st.programs.find((x) => x.program_id === programId);
        if (!prog || prog.status !== 'ACTIVE') throw new Error('Training task not found or not active.');
        const pl = getPlaylistById(prog.playlist_id);
        const person = (db.staff || []).find((s) => s.user_id === userId && s.is_active);
        if (!person) throw new Error('Select an active staff member.');
        const roles = Array.from(new Set([person.role, ...(person.active_roles || [])]));
        if (!roles.some((r) => pl.target_roles.includes(r))) {
          throw new Error(`This playlist is for ${pl.target_roles.join(' / ')} only.`);
        }
        const dup = st.enrollments.find((x) => x.playlist_id === prog.playlist_id && x.user_id === userId);
        if (dup) return dup;
        const rec = {
          enrollment_id: rid('enr'),
          program_id: prog.program_id,
          playlist_id: prog.playlist_id,
          user_id: person.user_id,
          full_name: person.full_name,
          role: person.role,
          mobile_no: person.mobile_no,
          enrolled_by: user.user_id,
          enrolled_by_name: user.full_name,
          enrolled_at: new Date().toISOString(),
          is_new_onboarding: Boolean(isNewOnboarding),
          supervisor_completed_at: null,
          manager_auth_by: null,
          manager_auth_name: null,
          manager_auth_at: null,
          manager_auth_remarks: '',
          training_register_record_id: null,
        };
        st.enrollments.push(rec);
        appendDemoAudit(db, user, 'TRAINING_TRAINEE_ENROLLED', { playlist_id: prog.playlist_id, trainee: person.full_name, new: rec.is_new_onboarding });
        saveDb(db);
        return rec;
      }
      return liveCall('st_enroll', { p_program_id: programId, p_user_id: userId, p_is_new: Boolean(isNewOnboarding) });
    },

    // Called right after onboardStaff succeeds: enrol the new hire into every ACTIVE
    // program whose playlist targets their role and which still has open seats.
    async autoEnrollNewStaffInPrograms(staffRecord) {
      if (!staffRecord?.user_id) return [];
      const state = await this.getSupervisedTrainingState();
      if (!state.installed) return [];
      const roles = Array.from(new Set([staffRecord.role, ...(staffRecord.active_roles || [])]));
      const out = [];
      for (const prog of state.programs) {
        if (prog.status !== 'ACTIVE' || !prog.playlist) continue;
        if (!roles.some((r) => prog.playlist.target_roles.includes(r))) continue;
        if (prog.summary.enrolledCount >= prog.summary.targetTrainees) continue;
        out.push(await this.enrollStaffInPlaylist({ programId: prog.program_id, userId: staffRecord.user_id, isNewOnboarding: true }));
      }
      return out;
    },

    async markTrainingPlaylistShared({ programId, channel = 'WHATSAPP' } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, ENROLL_ROLES)) throw new Error('Only Supervisor, Manager or Agency Head can mark the playlist shared.');
      const ch = ['WHATSAPP', 'COPY', 'PDF', 'IN_PERSON'].includes(channel) ? channel : 'WHATSAPP';
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        const prog = st.programs.find((x) => x.program_id === programId);
        if (!prog) throw new Error('Training task not found.');
        prog.playlist_shared_at = new Date().toISOString();
        prog.playlist_shared_by_name = user.full_name;
        prog.playlist_share_channel = ch;
        appendDemoAudit(db, user, 'TRAINING_PLAYLIST_SHARED', { program_id: programId, channel: ch });
        saveDb(db);
        return prog;
      }
      return liveCall('st_mark_shared', { p_program_id: programId, p_channel: ch });
    },

    async startTrainingModule({ enrollmentId, moduleKey } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        const enr = st.enrollments.find((x) => x.enrollment_id === enrollmentId);
        if (!enr) throw new Error('Enrolment not found.');
        if (enr.user_id !== user.user_id) throw new Error('Only the enrolled trainee can start their own module.');
        const { pl, mod } = findModule(enr.playlist_id, moduleKey);
        assertSequentialUnlocked(st, enr, pl, mod);
        let item = st.items.find((i) => i.enrollment_id === enrollmentId && i.module_key === moduleKey);
        const nowIso = new Date().toISOString();
        if (item && DONE_STATUSES.includes(item.status)) return item;
        if (!item) {
          item = {
            item_id: rid('sti'),
            enrollment_id: enrollmentId,
            playlist_id: enr.playlist_id,
            user_id: enr.user_id,
            module_key: moduleKey,
            module_order: mod.order,
            status: 'IN_PROGRESS',
            started_at: nowIso,
            clerk_confirmed_at: null,
            duration_seconds: 0,
            prior_duration_seconds: 0,
            watched_video: false,
            practised_dummy_data: false,
            practice_notes: '',
            validated_by: null,
            validated_by_name: null,
            validated_at: null,
            supervisor_remarks: '',
            updated_at: nowIso,
          };
          st.items.push(item);
        } else if (item.status === 'REPRACTICE_REQUIRED' || !item.started_at) {
          item.status = 'IN_PROGRESS';
          item.started_at = nowIso;
          item.updated_at = nowIso;
        }
        appendDemoAudit(db, user, 'TRAINING_MODULE_STARTED', { playlist_id: enr.playlist_id, module: moduleKey });
        saveDb(db);
        return item;
      }
      return liveCall('st_start_module', { p_enrollment_id: enrollmentId, p_module_key: moduleKey });
    },

    async confirmTrainingModule({ enrollmentId, moduleKey, watchedVideo, practisedDummyData, practiceNotes } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      const notes = String(practiceNotes || '').trim().slice(0, 500);
      if (watchedVideo !== true) throw new Error('Confirm that you watched the module video.');
      if (practisedDummyData !== true) throw new Error('Confirm that you practised the drill on DUMMY DATA only.');
      if (notes.length < 8) throw new Error('Describe what you practised on dummy data (at least 8 characters).');
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        const enr = st.enrollments.find((x) => x.enrollment_id === enrollmentId);
        if (!enr) throw new Error('Enrolment not found.');
        if (enr.user_id !== user.user_id) throw new Error('Only the enrolled trainee can confirm their own module.');
        const { pl, mod } = findModule(enr.playlist_id, moduleKey);
        assertSequentialUnlocked(st, enr, pl, mod);
        const item = st.items.find((i) => i.enrollment_id === enrollmentId && i.module_key === moduleKey);
        if (!item || item.status !== 'IN_PROGRESS' || !item.started_at) throw new Error('Start the module (open the video) before confirming.');
        const elapsed = Math.max(1, Math.round((Date.now() - Date.parse(item.started_at)) / 1000));
        const nowIso = new Date().toISOString();
        item.status = 'CLERK_CONFIRMED';
        item.clerk_confirmed_at = nowIso;
        item.duration_seconds = Number(item.prior_duration_seconds || 0) + elapsed;
        item.watched_video = true;
        item.practised_dummy_data = true;
        item.practice_notes = notes;
        item.updated_at = nowIso;
        appendDemoAudit(db, user, 'TRAINING_MODULE_CONFIRMED', { playlist_id: enr.playlist_id, module: moduleKey, seconds: item.duration_seconds });
        saveDb(db);
        return item;
      }
      return liveCall('st_confirm_module', {
        p_enrollment_id: enrollmentId,
        p_module_key: moduleKey,
        p_watched: true,
        p_practised: true,
        p_notes: notes,
      });
    },

    async validateTrainingModuleSupervisor({ enrollmentId, moduleKey, action = 'VALIDATE', remarks = '', attestDemoSeen = false } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, VALIDATE_ROLES)) throw new Error('Only the Supervisor (primary) or Manager (secondary) can validate training line items.');
      const act = action === 'RETURN' ? 'RETURN' : 'VALIDATE';
      const rem = String(remarks || '').trim().slice(0, 300);
      if (act === 'RETURN' && rem.length < 5) throw new Error('Give re-practice feedback (at least 5 characters).');
      if (act === 'VALIDATE' && attestDemoSeen !== true) throw new Error('Tick "Yes, I have seen the demo undertaken" before validating.');
      const basis = userHasRole(user, ['SHIFT_SUPERVISOR']) ? 'PRIMARY_SUPERVISOR' : 'SECONDARY_MANAGER';
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        const enr = st.enrollments.find((x) => x.enrollment_id === enrollmentId);
        if (!enr) throw new Error('Enrolment not found.');
        if (enr.user_id === user.user_id) throw new Error('Maker-Checker: you cannot validate your own training.');
        if (enr.manager_auth_at) throw new Error('Already authorised into the Training Register.');
        const { pl } = findModule(enr.playlist_id, moduleKey);
        const item = st.items.find((i) => i.enrollment_id === enrollmentId && i.module_key === moduleKey);
        if (!item || !['CLERK_CONFIRMED', 'SUPERVISOR_VALIDATED'].includes(item.status)) {
          throw new Error('Trainee has not confirmed this module yet.');
        }
        const nowIso = new Date().toISOString();
        if (act === 'VALIDATE') {
          item.status = 'SUPERVISOR_VALIDATED';
          item.validated_by = user.user_id;
          item.validated_by_name = user.full_name;
          item.validated_by_role = user.role;
          item.validation_basis = basis;
          item.demo_attested = true;
          item.validated_at = nowIso;
          item.supervisor_remarks = rem || 'Yes, I have seen the demo undertaken on dummy data.';
        } else {
          item.status = 'REPRACTICE_REQUIRED';
          item.prior_duration_seconds = Number(item.duration_seconds || 0);
          item.started_at = null;
          item.clerk_confirmed_at = null;
          item.validated_by = user.user_id;
          item.validated_by_name = user.full_name;
          item.validated_by_role = user.role;
          item.validation_basis = basis;
          item.demo_attested = false;
          item.validated_at = nowIso;
          item.supervisor_remarks = rem;
        }
        item.updated_at = nowIso;
        const enrItems = st.items.filter((i) => i.enrollment_id === enrollmentId);
        const allValid = pl.modules.every((m) => enrItems.some((i) => i.module_key === m.module_key && i.status === 'SUPERVISOR_VALIDATED'));
        enr.supervisor_completed_at = allValid ? nowIso : null;
        appendDemoAudit(db, user, act === 'VALIDATE' ? 'TRAINING_ITEM_VALIDATED' : 'TRAINING_ITEM_RETURNED', {
          trainee: enr.full_name,
          module: moduleKey,
          remarks: rem,
          basis,
          demo_attested: act === 'VALIDATE',
        });
        saveDb(db);
        return item;
      }
      return liveCall('st_validate_module', { p_enrollment_id: enrollmentId, p_module_key: moduleKey, p_action: act, p_remarks: rem, p_attest: act === 'VALIDATE' });
    },

    async authorizeTrainingToRegisterManager({ enrollmentId, remarks = '' } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, AUTHORIZE_ROLES)) throw new Error('Only the Manager can authorise training into the Training Register.');
      const rem = String(remarks || '').trim().slice(0, 200);
      if (IS_DEMO_MODE) {
        let db = loadDb();
        let st = ensureDb(db);
        const enr = st.enrollments.find((x) => x.enrollment_id === enrollmentId);
        if (!enr) throw new Error('Enrolment not found.');
        if (enr.manager_auth_at) throw new Error('Already authorised into the Training Register.');
        const pl = getPlaylistById(enr.playlist_id);
        const enrItems = st.items.filter((i) => i.enrollment_id === enrollmentId);
        const allValid = pl.modules.every((m) => enrItems.some((i) => i.module_key === m.module_key && i.status === 'SUPERVISOR_VALIDATED' && i.demo_attested));
        if (!allValid) throw new Error(`All ${pl.modules.length} modules must be validated with the "demo seen" attestation before Manager authorisation.`);
        const totalSec = enrItems.reduce((s, i) => s + Number(i.duration_seconds || 0), 0);
        const supNames = Array.from(new Set(enrItems.map((i) => i.validated_by_name).filter(Boolean))).join(', ');
        const reg = await this.addEmployeeTrainingRecord({
          training_date: getIstToday(),
          training_type: pl.training_type,
          training_topic: `${pl.title} — Supervised Video Playlist (${pl.modules.length} modules)`.slice(0, 180),
          trainer_name: `${supNames || 'Supervisor'} (Supervisor) / ${user.full_name} (Mgr Auth)`.slice(0, 120),
          duration_mins: Math.min(480, Math.max(5, Math.round(totalSec / 60))),
          attendee_ids: [enr.user_id],
          attendee_names: [enr.full_name],
          remarks: `Council-corroborated playlist; all ${pl.modules.length} modules practised on dummy data, demo seen & validated (Supervisor/Manager), Manager-authorised. Recorded time ${formatDurationMmSs(totalSec)}.${rem ? ` ${rem}` : ''}`.slice(0, 400),
        });
        db = loadDb();
        st = ensureDb(db);
        const enr2 = st.enrollments.find((x) => x.enrollment_id === enrollmentId);
        enr2.manager_auth_by = user.user_id;
        enr2.manager_auth_name = user.full_name;
        enr2.manager_auth_at = new Date().toISOString();
        enr2.manager_auth_remarks = rem;
        enr2.training_register_record_id = reg?.record_id || null;
        const prog = st.programs.find((x) => x.program_id === enr2.program_id);
        if (prog) {
          const progEnrs = st.enrollments.filter((x) => x.program_id === prog.program_id);
          if (progEnrs.length >= Number(prog.target_trainee_count || 0) && progEnrs.every((x) => x.manager_auth_at)) prog.status = 'COMPLETED';
        }
        appendDemoAudit(db, user, 'TRAINING_REGISTER_AUTHORISED', { trainee: enr2.full_name, record_id: enr2.training_register_record_id });
        saveDb(db);
        return enr2;
      }
      return liveCall('st_authorize_register', { p_enrollment_id: enrollmentId, p_remarks: rem });
    },

    async recordPlaylistCouncilReverification({ playlistId, notes = '' } = {}) {
      assertNoConfigError();
      const user = await this.getCurrentUser();
      await assertOpsWrite(user);
      if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) throw new Error('Only Agency Head can record council re-verification.');
      if (!getPlaylistById(playlistId)) throw new Error('Unknown playlist.');
      const n = String(notes || '').trim().slice(0, 300);
      if (n.length < 5) throw new Error('Add re-verification notes (at least 5 characters).');
      if (IS_DEMO_MODE) {
        const db = loadDb();
        const st = ensureDb(db);
        const rec = { playlist_id: playlistId, verified_by: user.user_id, verified_by_name: user.full_name, verified_at: new Date().toISOString(), notes: n };
        st.councilReverifications.push(rec);
        appendDemoAudit(db, user, 'TRAINING_COUNCIL_REVERIFIED', { playlist_id: playlistId });
        saveDb(db);
        return rec;
      }
      return liveCall('st_council_reverify', { p_playlist_id: playlistId, p_notes: n });
    },

    // Essential training path per employee (Agency Head / Manager / Supervisor / Executive read-only).
    async getStaffTrainingReadiness() {
      const user = await this.getCurrentUser();
      if (!user || !userHasRole(user, READINESS_VIEW_ROLES)) throw new Error('Unauthorized: training readiness is visible to Supervisor, Manager, Agency Head and Executive viewers.');
      const [state, staff] = await Promise.all([this.getSupervisedTrainingState(), this.listStaff()]);
      return buildStaffReadinessRows(state, staff);
    },

    async listSupervisedTrainingAlerts(userArg = null) {
      const user = userArg || (await this.getCurrentUser());
      if (!user) return [];
      const state = await this.getSupervisedTrainingState();
      if (!state.installed) return [];
      const nowIso = new Date().toISOString();
      const alerts = [];
      const isSup = userHasRole(user, ['SHIFT_SUPERVISOR', 'SUPERADMIN']);
      const isTrack = userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SUPERADMIN']);
      state.programs
        .filter((p) => p.status === 'ACTIVE' && p.playlist)
        .forEach((p) => {
          const s = p.summary;
          if (isSup && !s.supervisorTaskComplete && (userHasRole(user, ['SUPERADMIN']) || !p.assigned_to_user_id || p.assigned_to_user_id === user.user_id)) {
            alerts.push({
              alert_id: `dyn-st-sup-${p.program_id}`,
              created_at: p.created_at || nowIso,
              severity: 'WARNING',
              alert_type: 'SDMS_TRAINING_SUPERVISOR_TASK',
              doc_type: 'SUPERVISED_TRAINING',
              target_roles: ['SHIFT_SUPERVISOR', 'SUPERADMIN'],
              message: `Agency Head DIRECT TASK (${p.playlist.short_label}, due ${p.due_date || '—'}): Trainees ${s.enrolledCount}/${s.targetTrainees} (${s.onboardedNewCount} newly onboarded) · Playlist shared: ${s.playlistShared ? 'Yes' : 'No'} · Practised ${s.practisedItems}/${s.totalLineItems || s.targetTrainees * p.playlist.modules.length} · Awaiting your validation: ${s.pendingValidationItems}.`,
            });
          }
          if (isTrack) {
            const pendingAuth = s.enrolledCount - s.authorizedTrainees;
            alerts.push({
              alert_id: `dyn-st-info-${p.program_id}`,
              created_at: p.created_at || nowIso,
              severity: 'INFO',
              alert_type: 'SDMS_TRAINING_TRACKING_INFO',
              doc_type: 'SUPERVISED_TRAINING',
              target_roles: ['AGENCY_HEAD', 'OPS_MANAGER', 'SUPERADMIN'],
              message: `INFO / TRACKING ONLY — task with Supervisor ${p.assigned_to_name || '—'}: ${p.playlist.short_label} · ${s.enrolledCount}/${s.targetTrainees} trainees · Shared: ${s.playlistShared ? 'Yes' : 'No'} · Practised ${s.practisedItems}/${s.totalLineItems} · Validated ${s.validatedItems}/${s.totalLineItems} · Register auth ${s.authorizedTrainees}/${s.enrolledCount}${s.supervisorTaskComplete && pendingAuth > 0 ? ' · READY for Manager authorisation' : ''} · Avg ${s.avgDurationSeconds ? formatDurationMmSs(s.avgDurationSeconds) : '—'}/module.`,
            });
          }
        });
      state.myEnrollments
        .filter((e) => !e.allConfirmed)
        .forEach((e) => {
          const next = e.nextModule;
          const repr = e.modules.some((m) => m.status === 'REPRACTICE_REQUIRED');
          alerts.push({
            alert_id: `dyn-st-me-${e.enrollment_id}`,
            created_at: e.enrolled_at || nowIso,
            severity: 'WARNING',
            alert_type: 'SDMS_TRAINING_CLERK_PENDING',
            doc_type: 'SUPERVISED_TRAINING',
            target_roles: [user.role],
            message: `MANDATORY TRAINING — ${e.playlist.short_label}: ${e.confirmedCount}/${e.totalModules} done.${next ? ` Module ${next.order}: ${next.title} is ready.` : ''}${repr ? ' Supervisor asked for re-practice on a module.' : ''} Practise on dummy data only, then confirm to unlock the next video.`,
          });
        });
      return alerts;
    },
  };
}
