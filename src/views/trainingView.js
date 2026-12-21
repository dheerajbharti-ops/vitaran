// ============================================================================
// /training — ROLE-SCOPED JOB READING (SOP) & KNOWLEDGE TEST PLATFORM
// Strictly authorized content per user.role (Zero cross-role exposure for Operational Staff)
// Manager & Agency Head can view scoped Team Readiness scores.
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META, userHasRole } from '../data/areas.js';
import { ROLE_TRAINING_MODULES } from '../data/roleTraining.js';
import { escapeHtml, formatIstDateTime } from '../lib/crypto.js';
import { getLang } from '../lib/i18n.js';
import { showToast } from '../components/layout.js';
import { setTopbarTitle } from '../components/flowKit.js';
import { icon } from '../components/icons.js';
import { renderVisualHelpWidget } from './helpView.js';
import { renderSupervisedTrainingWorkspace } from '../components/supervisedTrainingChecklist.js';

export async function renderTrainingView(root, user, onNavigate) {
  const mod = ROLE_TRAINING_MODULES[user.role] || ROLE_TRAINING_MODULES.DRIVER;
  const attempts = await api.listQuizAttempts();
  const canViewTeam = user.role_rank <= 2;
  const isTrainingLeader = userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
  const staff = canViewTeam || isTrainingLeader ? await api.listStaff() : [];
  const vehicles = isTrainingLeader ? await api.listVehicles().catch(() => []) : [];
  let stState = await api.getSupervisedTrainingState().catch(() => null);
  let readiness = isTrainingLeader ? await api.getStaffTrainingReadiness().catch(() => null) : null;
  const showSupervised = Boolean(stState) && (isTrainingLeader || (stState.myEnrollments || []).length > 0 || stState.playlists.some((p) => p.target_roles.includes(user.role)));

  let activeTab = sessionStorage.getItem('vitaran_trn_tab') || (showSupervised ? 'supervised' : 'reading');
  if (!['supervised', 'reading', 'quiz', 'team'].includes(activeTab) || (activeTab === 'team' && !canViewTeam) || (activeTab === 'supervised' && !showSupervised)) {
    activeTab = showSupervised ? 'supervised' : 'reading';
  }

  let selectedAnswers = {};
  let lastResult = null;

  const render = () => {
    const trnTitleMap = {
      supervised: 'Supervised Staff Training',
      reading: 'SOP Job Reading',
      quiz: 'Knowledge Check',
      team: 'Team Training Readiness',
    };
    setTopbarTitle(trnTitleMap[activeTab] || 'SOP & Knowledge Training');
    const myAttempts = attempts.filter((a) => a.user_id === user.user_id && a.role === user.role);
    const latestMine = lastResult || myAttempts[0] || null;
    const passPct = mod.passPercent || 75;
    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${icon('book', 19)} <span>Check Your Knowledge — ${escapeHtml(mod.title)}</span></h2>
            <p class="card-subtitle">${escapeHtml(mod.scopeBadge)} • Authorised Role: <strong>${escapeHtml(ROLE_META[user.role]?.label || user.role)}</strong></p>
          </div>
          <span class="badge ${latestMine?.passed ? 'badge-green' : 'badge-navy'}">
            ${latestMine ? `Latest Test: ${latestMine.score}/${latestMine.total} (${latestMine.percent}%) ${latestMine.passed ? 'PASSED ✓' : 'RETRY'}` : 'Test Pending'}
          </span>
        </div>

        <div class="tabs">
          ${
            showSupervised
              ? `<button type="button" class="tab-btn ${activeTab === 'supervised' ? 'active' : ''}" data-ttab="supervised">
                  ${icon('users', 15)} <span>Supervised Playlists &amp; Checklist</span>
                </button>`
              : ''
          }
          <button type="button" class="tab-btn ${activeTab === 'reading' ? 'active' : ''}" data-ttab="reading">
            ${icon('book', 15)} <span>Authorized Job Guide</span>
          </button>
          <button type="button" class="tab-btn ${activeTab === 'quiz' ? 'active' : ''}" data-ttab="quiz">
            ${icon('check', 15)} <span>Check Your Knowledge (${mod.quiz.length} Qs)</span>
          </button>
          ${
            canViewTeam
              ? `<button type="button" class="tab-btn ${activeTab === 'team' ? 'active' : ''}" data-ttab="team">
                  ${icon('users', 15)} <span>Team Readiness (${user.role_rank <= 1 ? 'Operational Staff' : 'Subordinates'})</span>
                </button>`
              : ''
          }
        </div>

        <div id="trn-tab-body"></div>
      </div>
    `;

    root.querySelectorAll('[data-ttab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-ttab');
        sessionStorage.setItem('vitaran_trn_tab', activeTab);
        renderBody();
        root.querySelectorAll('[data-ttab]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-ttab') === activeTab));
      });
    });

    renderBody();
  };

  const renderBody = () => {
    const body = root.querySelector('#trn-tab-body');
    if (activeTab === 'supervised' && showSupervised) {
      body.innerHTML = '<div id="st-workspace-mount"></div>';
      renderSupervisedTrainingWorkspace({
        root: body.querySelector('#st-workspace-mount'),
        user,
        state: stState,
        staff,
        vehicles,
        readiness,
        onRefresh: async () => {
          stState = await api.getSupervisedTrainingState().catch(() => stState);
          readiness = isTrainingLeader ? await api.getStaffTrainingReadiness().catch(() => readiness) : null;
          renderBody();
        },
      });
      return;
    }
    if (activeTab === 'reading') {
      const visualHelp = renderVisualHelpWidget({
        user,
        roleKey: user.role,
        lang: getLang(),
        compact: true,
        onNavigate,
      });
      body.innerHTML = `
        <div id="trn-visual-help-mount" style="margin-bottom:14px;">${visualHelp.html}</div>
        <div style="display:flex;flex-direction:column;gap:12px;">
          ${mod.readingSections
            .map(
              (sec) => `
            <div class="drawer-card">
              <h3 style="margin:0 0 6px;font-size:15px;font-weight:600;color:var(--slate-900);">${escapeHtml(sec.heading)}</h3>
              <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:13.5px;color:var(--slate-700);">
                ${sec.points.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('')}
              </ul>
            </div>
          `
            )
            .join('')}
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="btn btn-primary" id="btn-go-quiz">
              ${icon('check', 16)} <span>Proceed to Role Knowledge Test</span>
            </button>
          </div>
        </div>
      `;
      visualHelp.bind(body.querySelector('#trn-visual-help-mount'));
      body.querySelector('#btn-go-quiz')?.addEventListener('click', () => {
        activeTab = 'quiz';
        sessionStorage.setItem('vitaran_trn_tab', activeTab);
        render();
      });
    } else if (activeTab === 'quiz') {
      body.innerHTML = `
        ${
          lastResult
            ? `<div class="alert-banner ${lastResult.passed ? 'INFO' : 'WARNING'}" style="margin-bottom:14px;">
                <div class="alert-banner-main">
                  ${icon(lastResult.passed ? 'check' : 'alert', 18)}
                  <div>
                    <strong>${lastResult.passed ? 'TEST PASSED ✓' : 'BELOW PASS MARK — REVIEW & RETRY'}:</strong>
                    Scored <strong>${lastResult.score} / ${lastResult.total} (${lastResult.percent}%)</strong> — Required ${mod.passPercent}%.
                  </div>
                </div>
              </div>`
            : ''
        }

        <form id="role-quiz-form">
          ${mod.quiz
            .map((item, qIdx) => {
              const chosen = selectedAnswers[qIdx];
              const isSubmitted = Boolean(lastResult);
              return `
                <div class="drawer-card" style="margin-bottom:12px;">
                  <div style="font-size:14px;font-weight:600;color:var(--slate-900);margin-bottom:6px;">
                    Q${qIdx + 1}. ${escapeHtml(item.q)}
                  </div>
                  <div>
                    ${item.options
                      .map((opt, oIdx) => {
                        let extraStyle = '';
                        if (isSubmitted) {
                          if (oIdx === item.answerIndex) extraStyle = 'border-color:var(--green-600);background:var(--green-100);';
                          else if (chosen === oIdx && oIdx !== item.answerIndex) extraStyle = 'border-color:var(--red-600);background:var(--red-100);';
                        }
                        return `
                          <label class="quiz-option-card" style="${extraStyle}">
                            <input type="radio" name="q-${qIdx}" value="${oIdx}" ${chosen === oIdx ? 'checked' : ''} required />
                            <span>${escapeHtml(opt)}</span>
                          </label>
                        `;
                      })
                      .join('')}
                  </div>
                  ${
                    isSubmitted
                      ? `<div style="font-size:12px;color:var(--slate-600);padding-top:4px;">
                          <strong>SOP Reference:</strong> ${escapeHtml(item.explanation)}
                        </div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
          <button type="submit" class="btn btn-primary btn-block" id="btn-submit-role-quiz">
            ${icon('check', 16)} <span>Submit Role Knowledge Test</span>
          </button>
        </form>
      `;

      body.querySelectorAll('input[type="radio"]').forEach((r) => {
        r.addEventListener('change', (e) => {
          const idx = Number(e.target.name.replace('q-', ''));
          selectedAnswers[idx] = Number(e.target.value);
        });
      });

      body.querySelector('#role-quiz-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (mod.quiz.some((_, idx) => selectedAnswers[idx] === undefined)) {
          showToast('Please answer all questions before submitting.', 'err');
          return;
        }
        try {
          const saved = await api.saveQuizAttempt({ role: user.role, answers: selectedAnswers });
          lastResult = saved;
          attempts.unshift(saved);
          showToast(
            saved.passed
              ? `Role Knowledge Test Passed (${saved.score}/${saved.total} — ${saved.percent}%)!`
              : `Scored ${saved.score}/${saved.total} (${saved.percent}%). Review explanations and retry.`,
            saved.passed ? 'ok' : 'info'
          );
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    } else if (activeTab === 'team' && canViewTeam) {
      const visibleStaff = staff.filter((s) => s.is_active && (user.role === 'SUPERADMIN' || (user.role_rank <= 1 && s.role_rank >= 1) || s.role_rank >= 2));
      body.innerHTML = `
        <p class="card-subtitle" style="margin-bottom:10px;">
          Scoped readiness overview (${user.role_rank <= 1 ? 'Operational & Leadership overview' : 'Manager operational staff overview'}).
        </p>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Staff Name</th>
                <th>Assigned Role</th>
                <th>Latest Score</th>
                <th>Status</th>
                <th>Completed At</th>
              </tr>
            </thead>
            <tbody>
              ${visibleStaff
                .map((st) => {
                  const latest = attempts.find((a) => a.user_id === st.user_id);
                  return `
                    <tr>
                      <td><strong>${escapeHtml(st.full_name)}</strong><br/><span style="font-size:11px;color:var(--slate-600);">${escapeHtml(st.mobile_no)}</span></td>
                      <td>${escapeHtml(ROLE_META[st.role]?.label || st.role)}</td>
                      <td>${latest ? `<strong>${latest.score}/${latest.total}</strong> (${latest.percent}%)` : '—'}</td>
                      <td>${
                        latest
                          ? `<span class="badge ${latest.passed ? 'badge-green' : 'badge-amber'}">${latest.passed ? 'PASSED ✓' : 'RETRY'}</span>`
                          : `<span class="badge badge-slate">Not Attempted</span>`
                      }</td>
                      <td style="font-size:12px;">${latest ? formatIstDateTime(latest.submitted_at) : '—'}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }
  };

  render();
}
