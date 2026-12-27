/* ==========================================================================
   Module 2: Exam & Answer Key Management
   - CRUD + Duplicate Exams
   - 10, 20, 30, 40, 50, 60, 100 or custom question counts
   - 4 or 5 choices (ก-จ / A-E / 1-5)
   - Multiple Sets (A, B, C, D)
   - Advanced scoring: Weight, Negative Marking, Multi-Key, Bonus, Drop Item
   - Smart Paste + CSV/XLSX Import + Scan Answer Key Hook
   ========================================================================== */

window.ExamsModule = (function () {
  let activeExamId = null;
  let activeSet = 'A';

  function getLabels(exam) {
    const preset = window.APP_CONFIG.CHOICE_PRESETS[exam.choiceStyle || 'thai'] || window.APP_CONFIG.CHOICE_PRESETS.thai;
    return preset.slice(0, Number(exam.choiceCount) || 4);
  }

  function normalizeKeyEntry(entry, defaultWeight = 1) {
    if (!entry) {
      return { choices: [], weight: defaultWeight, bonus: false, drop: false };
    }
    if (Array.isArray(entry)) {
      return { choices: entry.slice(), weight: defaultWeight, bonus: false, drop: false };
    }
    return {
      choices: Array.isArray(entry.choices) ? entry.choices.slice() : [],
      weight: Number(entry.weight) > 0 ? Number(entry.weight) : defaultWeight,
      bonus: Boolean(entry.bonus),
      drop: Boolean(entry.drop)
    };
  }

  function ensureAnswerKeys(exam) {
    const setLabels = window.APP_CONFIG.SET_LABELS.slice(0, Number(exam.setCount) || 1);
    const qCount = Number(exam.questionCount) || 40;
    const defW = Number(exam.scoringRule?.pointsPerQuestion) || 1;
    const keys = exam.answerKeys ? { ...exam.answerKeys } : {};

    setLabels.forEach((s) => {
      if (!keys[s]) keys[s] = {};
      for (let i = 1; i <= qCount; i++) {
        keys[s][String(i)] = normalizeKeyEntry(keys[s][String(i)], defW);
      }
    });
    return keys;
  }

  function computeScore(exam, examSet, rawAnswers) {
    const setKey = (exam.answerKeys && exam.answerKeys[examSet])
      ? exam.answerKeys[examSet]
      : (exam.answerKeys && exam.answerKeys.A) || {};
    const qCount = Number(exam.questionCount) || 40;
    const rule = exam.scoringRule || { pointsPerQuestion: 1, negativeMarking: false, wrongPenalty: 0.25 };
    const defaultW = Number(rule.pointsPerQuestion) || 1;
    const penalty = rule.negativeMarking ? (Number(rule.wrongPenalty) || 0) : 0;

    let correctCount = 0;
    let wrongCount = 0;
    let blankCount = 0;
    let multiCount = 0;
    let score = 0;
    let maxScore = 0;
    const lowConfidenceItems = [];
    const gradedAnswers = [];

    for (let i = 1; i <= qCount; i++) {
      const k = normalizeKeyEntry(setKey[String(i)], defaultW);
      const ans = (rawAnswers && rawAnswers[i - 1]) || { selected: [], status: 'BLANK', darkness: [] };
      const selected = Array.isArray(ans.selected) ? ans.selected : [];
      const isLow = Boolean(ans.lowConfidence);

      if (k.drop) {
        gradedAnswers.push({
          q: i,
          selected,
          key: k.choices,
          status: 'DROPPED',
          points: 0,
          lowConfidence: false,
          darkness: ans.darkness || []
        });
        continue;
      }

      maxScore += k.weight;

      if (k.bonus) {
        correctCount++;
        score += k.weight;
        gradedAnswers.push({
          q: i,
          selected,
          key: k.choices,
          status: 'CORRECT',
          points: k.weight,
          bonus: true,
          lowConfidence: false,
          darkness: ans.darkness || []
        });
        continue;
      }

      if (isLow) lowConfidenceItems.push(i);

      if (selected.length === 0) {
        blankCount++;
        gradedAnswers.push({
          q: i,
          selected,
          key: k.choices,
          status: 'BLANK',
          points: 0,
          lowConfidence: isLow,
          darkness: ans.darkness || []
        });
      } else if (selected.length > 1) {
        multiCount++;
        score -= penalty;
        gradedAnswers.push({
          q: i,
          selected,
          key: k.choices,
          status: 'MULTIPLE',
          points: -penalty,
          lowConfidence: true,
          darkness: ans.darkness || []
        });
        if (!lowConfidenceItems.includes(i)) lowConfidenceItems.push(i);
      } else {
        const chosen = selected[0];
        if (k.choices.length > 0 && k.choices.includes(chosen)) {
          correctCount++;
          score += k.weight;
          gradedAnswers.push({
            q: i,
            selected,
            key: k.choices,
            status: 'CORRECT',
            points: k.weight,
            lowConfidence: isLow,
            darkness: ans.darkness || []
          });
        } else {
          wrongCount++;
          score -= penalty;
          gradedAnswers.push({
            q: i,
            selected,
            key: k.choices,
            status: 'WRONG',
            points: -penalty,
            lowConfidence: isLow,
            darkness: ans.darkness || []
          });
        }
      }
    }

    if (score < 0 && !rule.allowNegativeTotal) score = 0;
    const roundScore = Math.round(score * 100) / 100;
    const roundMax = Math.round(maxScore * 100) / 100;
    const percentage = roundMax > 0 ? Math.round((roundScore / roundMax) * 10000) / 100 : 0;

    return {
      answers: gradedAnswers,
      correctCount,
      wrongCount,
      blankCount,
      multiCount,
      score: roundScore,
      maxScore: roundMax,
      percentage,
      lowConfidenceItems
    };
  }

  function mapTokenToChoiceIndex(token, choiceCount) {
    const t = String(token || '').trim().toUpperCase();
    const map = {
      'ก': 0, 'ข': 1, 'ค': 2, 'ง': 3, 'จ': 4,
      'A': 0, 'B': 1, 'C': 2, 'D': 3, 'E': 4,
      '1': 0, '2': 1, '3': 2, '4': 3, '5': 4
    };
    const idx = map[t];
    if (idx === undefined || idx >= choiceCount) return null;
    return idx;
  }

  function parseSmartPaste(text, questionCount, choiceCount) {
    const result = {};
    const cleaned = String(text || '').trim();
    if (!cleaned) return { parsed: result, count: 0 };

    // Pattern 1: "1.ก 2.ข" / "1,A" / "1:ก,ค" / "1) B"
    const pairRegex = /(\d{1,3})\s*[.,:)\-\s]\s*([กขคงจABCDEabcde12345](?:\s*[/+|]\s*[กขคงจABCDEabcde12345])*)/g;
    const matches = [...cleaned.matchAll(pairRegex)];
    let count = 0;

    if (matches.length >= 2) {
      matches.forEach((m) => {
        const q = parseInt(m[1], 10);
        if (q >= 1 && q <= questionCount) {
          const parts = m[2].split(/[/+|]/).map((s) => mapTokenToChoiceIndex(s, choiceCount)).filter((v) => v !== null);
          if (parts.length > 0) {
            result[String(q)] = [...new Set(parts)].sort((a, b) => a - b);
            count++;
          }
        }
      });
      return { parsed: result, count };
    }

    // Pattern 2: ลำดับตัวเลือกต่อเนื่อง เช่น "ก ข ค ง ก ข" หรือ "ABCDABCD"
    const tokens = cleaned.match(/[กขคงจABCDEabcde12345]/g) || [];
    tokens.forEach((tok, idx) => {
      const q = idx + 1;
      if (q > questionCount) return;
      const ci = mapTokenToChoiceIndex(tok, choiceCount);
      if (ci !== null) {
        result[String(q)] = [ci];
        count++;
      }
    });
    return { parsed: result, count };
  }

  function render() {
    const container = document.getElementById('page-exams');
    if (!container) return;

    const exams = window.DB.list('exams');
    if (activeExamId && !exams.some((e) => e.id === activeExamId)) {
      activeExamId = null;
    }

    if (activeExamId) {
      const exam = exams.find((e) => e.id === activeExamId);
      renderKeyEditor(container, exam);
      return;
    }

    const templates = window.DB.list('templates');

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title"><i class="fa-solid fa-file-signature"></i> ชุดข้อสอบและเฉลยทั้งหมด (${exams.length})</h2>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-primary" id="btn-new-exam"><i class="fa-solid fa-plus"></i> สร้างชุดข้อสอบใหม่</button>
          </div>
        </div>
        ${exams.length === 0 ? `
          <div class="empty-state">
            <i class="fa-solid fa-folder-open"></i>
            <p>ยังไม่มีชุดข้อสอบ กดปุ่ม "สร้างชุดข้อสอบใหม่" เพื่อเริ่มต้น</p>
          </div>
        ` : `
          <div class="grid-2" id="exams-list-grid">
            ${exams.map((exam) => {
              const tpl = templates.find((t) => t.id === exam.templateId);
              const resultsCount = window.DB.list('results').filter((r) => r.examId === exam.id).length;
              const setNames = window.APP_CONFIG.SET_LABELS.slice(0, Number(exam.setCount) || 1).join(', ');
              const keyA = (exam.answerKeys && exam.answerKeys.A) || {};
              const filledA = Object.values(keyA).filter((k) => k && (k.bonus || k.drop || (k.choices && k.choices.length > 0))).length;
              return `
                <div class="card" style="border-left: 5px solid var(--maroon); display:flex; flex-direction:column; gap:10px;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <div>
                      <h3 style="margin:0; font-size:1.05rem; color:var(--maroon);">${escapeHtml(exam.title)}</h3>
                      <div style="font-size:0.86rem; color:var(--text-muted); margin-top:2px;">
                        ${escapeHtml(exam.subject || '-')} · ${escapeHtml(exam.gradeLevel || '-')}
                      </div>
                    </div>
                    <span class="badge badge-gold">ชุด ${setNames}</span>
                  </div>
                  <div style="display:flex; flex-wrap:wrap; gap:6px;">
                    <span class="badge badge-maroon">${exam.questionCount} ข้อ</span>
                    <span class="badge badge-info">${exam.choiceCount} ตัวเลือก</span>
                    <span class="badge ${filledA === Number(exam.questionCount) ? 'badge-ok' : 'badge-warn'}">
                      เฉลยชุด A: ${filledA}/${exam.questionCount}
                    </span>
                    <span class="badge badge-ok">ตรวจแล้ว ${resultsCount} แผ่น</span>
                    ${exam.scoringRule?.negativeMarking ? `<span class="badge badge-bad">หักผิด -${exam.scoringRule.wrongPenalty}</span>` : ''}
                  </div>
                  <div style="font-size:0.8rem; color:var(--text-light);">
                    <i class="fa-solid fa-table-cells"></i> แม่แบบ: ${tpl ? escapeHtml(tpl.name) : 'ยังไม่ได้ผูกแม่แบบ'}
                  </div>
                  <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:auto; padding-top:6px; border-top:1px solid var(--border);">
                    <button class="btn btn-primary btn-sm" data-act="key" data-id="${exam.id}"><i class="fa-solid fa-key"></i> จัดการเฉลย</button>
                    <button class="btn btn-gold btn-sm" data-act="scan" data-id="${exam.id}"><i class="fa-solid fa-camera"></i> สแกนตรวจ</button>
                    <button class="btn btn-outline btn-sm" data-act="design" data-id="${exam.id}"><i class="fa-solid fa-print"></i> กระดาษคำตอบ</button>
                    <button class="btn btn-ghost btn-sm" data-act="edit" data-id="${exam.id}" title="แก้ไขข้อมูล"><i class="fa-solid fa-pen"></i></button>
                    <button class="btn btn-ghost btn-sm" data-act="dup" data-id="${exam.id}" title="ทำสำเนา"><i class="fa-solid fa-copy"></i></button>
                    <button class="btn btn-ghost btn-sm" data-act="del" data-id="${exam.id}" title="ลบ" style="color:var(--bad);"><i class="fa-solid fa-trash"></i></button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    document.getElementById('btn-new-exam')?.addEventListener('click', () => openExamFormModal(null));

    container.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const act = btn.dataset.act;
        const exam = window.DB.get('exams', id);
        if (!exam) return;

        if (act === 'key') {
          activeExamId = id;
          activeSet = 'A';
          render();
        } else if (act === 'edit') {
          openExamFormModal(exam);
        } else if (act === 'dup') {
          const copy = {
            ...JSON.parse(JSON.stringify(exam)),
            id: window.DB.genId('exam'),
            title: `${exam.title} (สำเนา)`,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          await window.DB.upsert('exams', copy);
          window.App.toast('ทำสำเนาชุดข้อสอบเรียบร้อยแล้ว', 'success');
          render();
        } else if (act === 'del') {
          const ok = await window.App.confirmModal({
            title: 'ยืนยันการลบชุดข้อสอบ',
            message: `ต้องการลบ "${exam.title}" หรือไม่? ผลการตรวจเดิมที่ผูกไว้จะยังคงอยู่ในฐานข้อมูล`,
            confirmText: 'ลบชุดข้อสอบ',
            danger: true
          });
          if (ok) {
            await window.DB.remove('exams', id);
            window.App.toast('ลบชุดข้อสอบแล้ว', 'info');
            render();
          }
        } else if (act === 'scan') {
          window.ScannerModule.selectExam(id);
          window.App.navigate('scanner');
        } else if (act === 'design') {
          window.DesignerModule.loadFromExam(id);
          window.App.navigate('designer');
        }
      });
    });
  }

  function renderKeyEditor(container, exam) {
    exam.answerKeys = ensureAnswerKeys(exam);
    const setLabels = window.APP_CONFIG.SET_LABELS.slice(0, Number(exam.setCount) || 1);
    if (!setLabels.includes(activeSet)) activeSet = setLabels[0];
    const labels = getLabels(exam);
    const keys = exam.answerKeys[activeSet];
    const qCount = Number(exam.questionCount) || 40;

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <button class="btn btn-ghost btn-sm" id="btn-back-exams"><i class="fa-solid fa-arrow-left"></i> กลับหน้ารวมข้อสอบ</button>
            <h2 class="card-title" style="margin-top:8px;">
              <i class="fa-solid fa-key"></i> เฉลย: ${escapeHtml(exam.title)}
            </h2>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-gold btn-sm" id="btn-scan-key"><i class="fa-solid fa-camera"></i> สแกนเฉลยจากกระดาษจริง</button>
            <button class="btn btn-outline btn-sm" id="btn-smart-paste"><i class="fa-solid fa-paste"></i> Smart Paste</button>
            <label class="btn btn-outline btn-sm" style="margin:0;">
              <i class="fa-solid fa-file-excel"></i> นำเข้า CSV/XLSX
              <input type="file" id="input-import-key" accept=".csv,.xlsx,.xls" class="hidden">
            </label>
            <button class="btn btn-primary btn-sm" id="btn-save-keys"><i class="fa-solid fa-floppy-disk"></i> บันทึกเฉลย</button>
          </div>
        </div>

        <div class="tabs" style="margin-bottom:12px;">
          ${setLabels.map((s) => `
            <button class="tab-btn ${s === activeSet ? 'active' : ''}" data-set="${s}">
              <i class="fa-solid fa-layer-group"></i> ชุดข้อสอบ ${s}
            </button>
          `).join('')}
        </div>

        <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; margin-bottom:10px; font-size:0.84rem; color:var(--text-muted);">
          <div>
            คลิกเลือกคำตอบ (คลิกได้มากกว่า 1 ตัวเลือกสำหรับ <strong>Multi-Key</strong>) ·
            <span class="badge badge-ok">ฟรี</span> Bonus ให้คะแนนทุกแผ่น ·
            <span class="badge badge-bad">ยกเลิก</span> Drop ไม่นำมาคิดคะแนน
          </div>
          <button class="btn btn-ghost btn-sm" id="btn-clear-set"><i class="fa-solid fa-eraser"></i> ล้างเฉลยชุด ${activeSet}</button>
        </div>

        <div class="key-grid" id="key-editor-grid">
          ${Array.from({ length: qCount }, (_, idx) => {
            const q = String(idx + 1);
            const k = normalizeKeyEntry(keys[q], exam.scoringRule?.pointsPerQuestion || 1);
            return `
              <div class="key-row" data-q="${q}">
                <div class="key-qnum">${q}.</div>
                <div class="key-choices">
                  ${labels.map((lbl, ci) => `
                    <button type="button" class="choice-pill ${k.choices.includes(ci) ? 'selected' : ''} ${k.bonus ? 'bonus' : ''}"
                      data-q="${q}" data-ci="${ci}">${lbl}</button>
                  `).join('')}
                </div>
                <div class="key-meta">
                  <button type="button" class="key-flag-btn ${k.bonus ? 'active-bonus' : ''}" data-flag="bonus" data-q="${q}" title="ให้คะแนนฟรี">ฟรี</button>
                  <button type="button" class="key-flag-btn ${k.drop ? 'active-drop' : ''}" data-flag="drop" data-q="${q}" title="ยกเลิกข้อ">ยก</button>
                  <input type="number" step="0.5" min="0" class="key-weight-input" data-weight-q="${q}" value="${k.weight}" title="น้ำหนักคะแนน">
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.getElementById('btn-back-exams').addEventListener('click', () => {
      activeExamId = null;
      render();
    });

    container.querySelectorAll('[data-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSet = btn.dataset.set;
        renderKeyEditor(container, exam);
      });
    });

    // Choice click (supports multi-key)
    container.querySelectorAll('.choice-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.q;
        const ci = Number(btn.dataset.ci);
        const entry = exam.answerKeys[activeSet][q];
        const idx = entry.choices.indexOf(ci);
        if (idx >= 0) {
          entry.choices.splice(idx, 1);
          btn.classList.remove('selected');
        } else {
          entry.choices.push(ci);
          entry.choices.sort((a, b) => a - b);
          btn.classList.add('selected');
        }
      });
    });

    // Bonus / Drop toggles
    container.querySelectorAll('[data-flag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.q;
        const flag = btn.dataset.flag;
        const entry = exam.answerKeys[activeSet][q];
        if (flag === 'bonus') {
          entry.bonus = !entry.bonus;
          if (entry.bonus) entry.drop = false;
        } else {
          entry.drop = !entry.drop;
          if (entry.drop) entry.bonus = false;
        }
        renderKeyEditor(container, exam);
      });
    });

    // Weight input
    container.querySelectorAll('[data-weight-q]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const q = inp.dataset.weightQ;
        const v = Number(inp.value);
        exam.answerKeys[activeSet][q].weight = v >= 0 ? v : 1;
      });
    });

    document.getElementById('btn-clear-set').addEventListener('click', async () => {
      const ok = await window.App.confirmModal({
        title: `ล้างเฉลยชุด ${activeSet}`,
        message: 'ต้องการล้างเฉลยทุกข้อในชุดนี้ใช่หรือไม่?',
        confirmText: 'ล้างทั้งหมด',
        danger: true
      });
      if (!ok) return;
      for (let i = 1; i <= qCount; i++) {
        exam.answerKeys[activeSet][String(i)] = {
          choices: [],
          weight: Number(exam.scoringRule?.pointsPerQuestion) || 1,
          bonus: false,
          drop: false
        };
      }
      renderKeyEditor(container, exam);
    });

    document.getElementById('btn-save-keys').addEventListener('click', async () => {
      await window.DB.upsert('exams', exam);
      window.App.toast(`บันทึกเฉลยชุด ${activeSet} เรียบร้อยแล้ว`, 'success');
    });

    document.getElementById('btn-smart-paste').addEventListener('click', () => {
      window.App.openModal({
        title: `Smart Paste นำเข้าเฉลยชุด ${activeSet}`,
        body: `
          <p style="margin-top:0; font-size:0.9rem; color:var(--text-muted);">
            รองรับหลายรูปแบบ เช่น <code>1.ก 2.ข 3.ค</code>, <code>1,A</code>, <code>1:ก/ค</code> (หลายคำตอบ), หรือพิมพ์เรียง <code>ก ข ค ง ก ข...</code>
          </p>
          <textarea id="smart-paste-text" class="form-control" rows="7" placeholder="วางเฉลยที่นี่... เช่น&#10;1.ก 2.ข 3.ค 4.ง 5.ก&#10;6.ข 7.ค 8.ง 9.ก 10.ข"></textarea>
        `,
        footer: `
          <button class="btn btn-ghost" data-close-modal>ยกเลิก</button>
          <button class="btn btn-primary" id="btn-apply-smart-paste"><i class="fa-solid fa-check"></i> นำเข้าเฉลย</button>
        `
      });

      document.getElementById('btn-apply-smart-paste')?.addEventListener('click', async () => {
        const text = document.getElementById('smart-paste-text').value;
        const { parsed, count } = parseSmartPaste(text, qCount, Number(exam.choiceCount) || 4);
        if (count === 0) {
          window.App.toast('ไม่พบรูปแบบเฉลยที่อ่านได้ กรุณาตรวจสอบข้อความ', 'warning');
          return;
        }
        Object.keys(parsed).forEach((q) => {
          exam.answerKeys[activeSet][q].choices = parsed[q];
        });
        await window.DB.upsert('exams', exam);
        window.App.closeModal();
        window.App.toast(`นำเข้าเฉลยสำเร็จ ${count} ข้อ`, 'success');
        renderKeyEditor(container, exam);
      });
    });

    document.getElementById('input-import-key').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
        let count = 0;
        rows.forEach((row) => {
          if (!row || row.length < 2) return;
          const q = parseInt(row[0], 10);
          if (!(q >= 1 && q <= qCount)) return;
          const rawAns = String(row[1] || '').trim();
          const parts = rawAns.split(/[/,+|\s]+/).map((s) => mapTokenToChoiceIndex(s, exam.choiceCount)).filter((v) => v !== null);
          if (parts.length > 0) {
            exam.answerKeys[activeSet][String(q)].choices = [...new Set(parts)].sort((a, b) => a - b);
            if (row[2] !== undefined && Number(row[2]) > 0) {
              exam.answerKeys[activeSet][String(q)].weight = Number(row[2]);
            }
            count++;
          }
        });
        await window.DB.upsert('exams', exam);
        window.App.toast(`นำเข้าเฉลยจากไฟล์ได้ ${count} ข้อ`, 'success');
        renderKeyEditor(container, exam);
      } catch (err) {
        console.error(err);
        window.App.toast('ไม่สามารถอ่านไฟล์เฉลยได้ กรุณาใช้ไฟล์ CSV/XLSX มาตรฐาน', 'error');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('btn-scan-key').addEventListener('click', () => {
      window.ScannerModule.startKeyScanMode(exam.id, activeSet);
      window.App.navigate('scanner');
    });
  }

  function openExamFormModal(existing) {
    const isEdit = Boolean(existing);
    const templates = window.DB.list('templates');
    const rule = existing?.scoringRule || { pointsPerQuestion: 1, negativeMarking: false, wrongPenalty: 0.25 };

    window.App.openModal({
      title: isEdit ? 'แก้ไขชุดข้อสอบ' : 'สร้างชุดข้อสอบใหม่',
      size: 'modal-lg',
      body: `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="form-group">
            <label class="form-label">ชื่อชุดข้อสอบ *</label>
            <input type="text" id="ex-title" class="form-control" value="${escapeHtml(existing?.title || '')}" placeholder="เช่น ข้อสอบรอบคัดเลือก สังคมวิชาการครั้งที่ 6">
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">รายวิชา</label>
              <input type="text" id="ex-subject" class="form-control" value="${escapeHtml(existing?.subject || 'สังคมศึกษา ศาสนา และวัฒนธรรม')}">
            </div>
            <div class="form-group">
              <label class="form-label">ระดับชั้น</label>
              <input type="text" id="ex-grade" class="form-control" value="${escapeHtml(existing?.gradeLevel || 'มัธยมศึกษาตอนปลาย')}">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">จำนวนข้อ (เลือกเร็วหรือพิมพ์เอง)</label>
              <input type="number" id="ex-qcount" list="qcount-presets" min="1" max="150" class="form-control" value="${existing?.questionCount || 40}">
              <datalist id="qcount-presets">
                <option value="10"><option value="20"><option value="30"><option value="40"><option value="50"><option value="60"><option value="100">
              </datalist>
            </div>
            <div class="form-group">
              <label class="form-label">จำนวนตัวเลือก</label>
              <select id="ex-ccount" class="form-control">
                <option value="4" ${(existing?.choiceCount || 4) == 4 ? 'selected' : ''}>4 ตัวเลือก</option>
                <option value="5" ${existing?.choiceCount == 5 ? 'selected' : ''}>5 ตัวเลือก</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">รูปแบบตัวเลือก</label>
              <select id="ex-cstyle" class="form-control">
                <option value="thai" ${(existing?.choiceStyle || 'thai') === 'thai' ? 'selected' : ''}>ก ข ค ง (จ)</option>
                <option value="eng" ${existing?.choiceStyle === 'eng' ? 'selected' : ''}>A B C D (E)</option>
                <option value="num" ${existing?.choiceStyle === 'num' ? 'selected' : ''}>1 2 3 4 (5)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">จำนวนชุดข้อสอบ</label>
              <select id="ex-setcount" class="form-control">
                <option value="1" ${(existing?.setCount || 2) == 1 ? 'selected' : ''}>1 ชุด (A)</option>
                <option value="2" ${(existing?.setCount || 2) == 2 ? 'selected' : ''}>2 ชุด (A, B)</option>
                <option value="3" ${existing?.setCount == 3 ? 'selected' : ''}>3 ชุด (A, B, C)</option>
                <option value="4" ${existing?.setCount == 4 ? 'selected' : ''}>4 ชุด (A, B, C, D)</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">คะแนนเริ่มต้นต่อข้อ</label>
              <input type="number" step="0.5" min="0.25" id="ex-ppq" class="form-control" value="${rule.pointsPerQuestion || 1}">
            </div>
            <div class="form-group">
              <label class="form-label">หักคะแนนเมื่อตอบผิด (Negative Marking)</label>
              <div style="display:flex; gap:10px; align-items:center; height:38px;">
                <label class="form-check">
                  <input type="checkbox" id="ex-neg" ${rule.negativeMarking ? 'checked' : ''}> เปิดใช้งาน
                </label>
                <input type="number" step="0.05" min="0" id="ex-penalty" class="form-control" style="width:90px;" value="${rule.wrongPenalty ?? 0.25}">
              </div>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">แม่แบบกระดาษคำตอบที่ผูกกับชุดข้อสอบนี้</label>
            <select id="ex-tpl" class="form-control">
              <option value="">— เลือกแม่แบบภายหลัง —</option>
              ${templates.map((t) => `<option value="${t.id}" ${existing?.templateId === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
            </select>
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-ghost" data-close-modal>ยกเลิก</button>
        <button class="btn btn-primary" id="btn-save-exam-form"><i class="fa-solid fa-floppy-disk"></i> ${isEdit ? 'บันทึกการแก้ไข' : 'สร้างชุดข้อสอบ'}</button>
      `
    });

    document.getElementById('btn-save-exam-form')?.addEventListener('click', async () => {
      const title = document.getElementById('ex-title').value.trim();
      if (!title) {
        window.App.toast('กรุณากรอกชื่อชุดข้อสอบ', 'warning');
        return;
      }
      const examObj = {
        ...(existing || {}),
        id: existing?.id || window.DB.genId('exam'),
        title,
        subject: document.getElementById('ex-subject').value.trim(),
        gradeLevel: document.getElementById('ex-grade').value.trim(),
        questionCount: Math.max(1, Math.min(150, parseInt(document.getElementById('ex-qcount').value, 10) || 40)),
        choiceCount: parseInt(document.getElementById('ex-ccount').value, 10) || 4,
        choiceStyle: document.getElementById('ex-cstyle').value,
        setCount: parseInt(document.getElementById('ex-setcount').value, 10) || 1,
        scoringRule: {
          pointsPerQuestion: Number(document.getElementById('ex-ppq').value) || 1,
          negativeMarking: document.getElementById('ex-neg').checked,
          wrongPenalty: Number(document.getElementById('ex-penalty').value) || 0
        },
        templateId: document.getElementById('ex-tpl').value || null
      };
      examObj.answerKeys = ensureAnswerKeys(examObj);
      await window.DB.upsert('exams', examObj);
      window.App.closeModal();
      window.App.toast(isEdit ? 'อัปเดตชุดข้อสอบเรียบร้อย' : 'สร้างชุดข้อสอบใหม่เรียบร้อย', 'success');
      render();
    });
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  return {
    render,
    getLabels,
    computeScore,
    ensureAnswerKeys,
    parseSmartPaste,
    openEditorFor(examId, setLabel = 'A') {
      activeExamId = examId;
      activeSet = setLabel;
      render();
    }
  };
})();
