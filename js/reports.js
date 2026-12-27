/* ==========================================================================
   Module 6: Reports, Analytics, Item Analysis & Exports
   - Score Table with search, room/school/set filter, sort, thumbnail viewer
   - Descriptive Statistics: N, Mean, Median, SD, Min, Max + Histogram Chart.js
   - Item Analysis: %Correct, Difficulty (p), Discrimination (r, 27% high/low),
     Distractor Analysis (ก/ข/ค/ง/ว่าง) + quality alerts
   - Exports: Excel (.xlsx multi-sheet via SheetJS), CSV (UTF-8 BOM),
     Print/PDF Class Summary & Individual Score Sheet with assets/logo.png
   ========================================================================== */

window.ReportsModule = (function () {
  let selectedExamId = '';
  let filterRoom = '';
  let filterSet = '';
  let searchQ = '';
  let sortBy = 'score_desc';
  let activeTab = 'scores';
  let histChart = null;

  function calcStats(scores) {
    const n = scores.length;
    if (n === 0) return { n: 0, mean: 0, median: 0, sd: 0, min: 0, max: 0 };
    const sorted = scores.slice().sort((a, b) => a - b);
    const mean = sorted.reduce((a, b) => a + b, 0) / n;
    const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / n;
    const sd = Math.sqrt(variance);
    return {
      n,
      mean: Math.round(mean * 100) / 100,
      median: Math.round(median * 100) / 100,
      sd: Math.round(sd * 100) / 100,
      min: sorted[0],
      max: sorted[n - 1]
    };
  }

  function computeItemAnalysis(exam, results) {
    const qCount = Number(exam.questionCount) || 40;
    const labels = window.ExamsModule.getLabels(exam);
    const n = results.length;
    if (n === 0) return [];

    // กลุ่มสูง-ต่ำ 27% (Kelley's rule)
    const sorted = results.slice().sort((a, b) => b.score - a.score);
    const gSize = Math.max(1, Math.round(n * 0.27));
    const upper = sorted.slice(0, gSize);
    const lower = sorted.slice(Math.max(0, n - gSize));

    const items = [];
    for (let q = 1; q <= qCount; q++) {
      let correct = 0;
      let blank = 0;
      const dist = new Array(labels.length).fill(0);

      results.forEach((r) => {
        const a = (r.answers || [])[q - 1];
        if (!a) return;
        if (a.status === 'CORRECT') correct++;
        if (!a.selected || a.selected.length === 0) blank++;
        else if (a.selected.length === 1 && a.selected[0] < labels.length) {
          dist[a.selected[0]]++;
        }
      });

      const p = correct / n;
      const ph = upper.filter((r) => (r.answers || [])[q - 1]?.status === 'CORRECT').length / Math.max(1, upper.length);
      const pl = lower.filter((r) => (r.answers || [])[q - 1]?.status === 'CORRECT').length / Math.max(1, lower.length);
      const rVal = n >= 4 ? (ph - pl) : 0;

      const flags = [];
      if (p < 0.2) flags.push('ยากเกินไป');
      else if (p > 0.8) flags.push('ง่ายเกินไป');
      if (n >= 4 && rVal < 0.2) flags.push('อำนาจจำแนกต่ำ');
      const deadDist = dist.filter((c) => c === 0).length;
      if (deadDist > 0) flags.push(`ตัวลวงไม่มีคนเลือก ${deadDist}`);

      items.push({
        q,
        pctCorrect: Math.round(p * 1000) / 10,
        p: Math.round(p * 100) / 100,
        r: Math.round(rVal * 100) / 100,
        distPct: dist.map((c) => Math.round((c / n) * 1000) / 10),
        blankPct: Math.round((blank / n) * 1000) / 10,
        flags
      });
    }
    return items;
  }

  function getFilteredResults(examId) {
    let rows = window.DB.list('results').filter((r) => !examId || r.examId === examId);
    if (filterRoom) rows = rows.filter((r) => (r.room || '') === filterRoom);
    if (filterSet) rows = rows.filter((r) => (r.examSet || '') === filterSet);
    if (searchQ) {
      const q = searchQ.toLowerCase();
      rows = rows.filter((r) => `${r.studentId} ${r.studentName} ${r.school} ${r.room}`.toLowerCase().includes(q));
    }
    if (sortBy === 'score_desc') rows.sort((a, b) => b.score - a.score);
    else if (sortBy === 'score_asc') rows.sort((a, b) => a.score - b.score);
    else if (sortBy === 'id_asc') rows.sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));
    return rows;
  }

  function render() {
    const container = document.getElementById('page-reports');
    if (!container) return;

    const exams = window.DB.list('exams');
    if (!selectedExamId && exams.length > 0) selectedExamId = exams[0].id;
    const exam = exams.find((e) => e.id === selectedExamId) || null;
    const allForExam = exam ? window.DB.list('results').filter((r) => r.examId === exam.id) : [];
    const rooms = [...new Set(allForExam.map((r) => r.room).filter(Boolean))].sort();
    const sets = [...new Set(allForExam.map((r) => r.examSet).filter(Boolean))].sort();
    const rows = exam ? getFilteredResults(exam.id) : [];
    const stats = calcStats(rows.map((r) => Number(r.score) || 0));
    const labels = exam ? window.ExamsModule.getLabels(exam) : ['ก', 'ข', 'ค', 'ง'];
    const items = exam ? computeItemAnalysis(exam, rows) : [];

    container.innerHTML = `
      <div class="card" style="margin-bottom:14px;">
        <div class="card-header">
          <h2 class="card-title"><i class="fa-solid fa-chart-column"></i> รายงานผลคะแนนและวิเคราะห์ข้อสอบ</h2>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-success btn-sm" id="btn-exp-xlsx"><i class="fa-solid fa-file-excel"></i> Excel (.xlsx)</button>
            <button class="btn btn-outline btn-sm" id="btn-exp-csv"><i class="fa-solid fa-file-csv"></i> CSV (UTF-8)</button>
            <button class="btn btn-primary btn-sm" id="btn-print-summary"><i class="fa-solid fa-print"></i> พิมพ์รายงานรวม</button>
            <button class="btn btn-gold btn-sm" id="btn-print-slips"><i class="fa-solid fa-id-card"></i> ใบแจ้งผลรายบุคคล</button>
          </div>
        </div>
        <div class="form-row">
          <select id="rp-exam" class="form-control">
            ${exams.length === 0 ? '<option value="">ยังไม่มีชุดข้อสอบ</option>' : exams.map((e) => `<option value="${e.id}" ${e.id === selectedExamId ? 'selected' : ''}>${escapeHtml(e.title)}</option>`).join('')}
          </select>
          <select id="rp-room" class="form-control">
            <option value="">ทุกห้องสอบ</option>
            ${rooms.map((rm) => `<option value="${escapeHtml(rm)}" ${filterRoom === rm ? 'selected' : ''}>${escapeHtml(rm)}</option>`).join('')}
          </select>
          <select id="rp-set" class="form-control">
            <option value="">ทุกชุดข้อสอบ</option>
            ${sets.map((s) => `<option value="${s}" ${filterSet === s ? 'selected' : ''}>ชุด ${s}</option>`).join('')}
          </select>
          <select id="rp-sort" class="form-control">
            <option value="score_desc" ${sortBy === 'score_desc' ? 'selected' : ''}>คะแนน มาก → น้อย</option>
            <option value="score_asc" ${sortBy === 'score_asc' ? 'selected' : ''}>คะแนน น้อย → มาก</option>
            <option value="id_asc" ${sortBy === 'id_asc' ? 'selected' : ''}>รหัสสอบ ก → ฮ</option>
          </select>
          <input type="search" id="rp-search" class="form-control" placeholder="ค้นหาชื่อ/รหัส..." value="${escapeHtml(searchQ)}">
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div><div class="kpi-label">จำนวนผู้เข้าสอบ</div><div class="kpi-value">${stats.n}</div><div class="kpi-sub">แผ่นที่ตรวจแล้ว</div></div>
          <div class="kpi-icon"><i class="fa-solid fa-users"></i></div>
        </div>
        <div class="kpi-card gold">
          <div><div class="kpi-label">ค่าเฉลี่ย (X̄) / มัธยฐาน</div><div class="kpi-value">${stats.mean}</div><div class="kpi-sub">Median: ${stats.median}</div></div>
          <div class="kpi-icon"><i class="fa-solid fa-chart-line"></i></div>
        </div>
        <div class="kpi-card">
          <div><div class="kpi-label">ส่วนเบี่ยงเบน (S.D.)</div><div class="kpi-value">${stats.sd}</div><div class="kpi-sub">การกระจายคะแนน</div></div>
          <div class="kpi-icon"><i class="fa-solid fa-wave-square"></i></div>
        </div>
        <div class="kpi-card ok">
          <div><div class="kpi-label">สูงสุด / ต่ำสุด</div><div class="kpi-value">${stats.max} / ${stats.min}</div><div class="kpi-sub">จากคะแนนเต็ม ${exam ? exam.questionCount : 0}</div></div>
          <div class="kpi-icon"><i class="fa-solid fa-trophy"></i></div>
        </div>
      </div>

      <div class="card">
        <div class="tabs">
          <button class="tab-btn ${activeTab === 'scores' ? 'active' : ''}" data-rp-tab="scores"><i class="fa-solid fa-table"></i> คะแนนรายบุคคล (${rows.length})</button>
          <button class="tab-btn ${activeTab === 'items' ? 'active' : ''}" data-rp-tab="items"><i class="fa-solid fa-magnifying-glass-chart"></i> วิเคราะห์ข้อสอบรายข้อ (Item Analysis)</button>
          <button class="tab-btn ${activeTab === 'chart' ? 'active' : ''}" data-rp-tab="chart"><i class="fa-solid fa-chart-bar"></i> กราฟการกระจายคะแนน</button>
        </div>

        ${activeTab === 'scores' ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="text-center">#</th>
                  <th>รหัสสอบ</th>
                  <th>ชื่อ-นามสกุล</th>
                  <th>โรงเรียน / ห้อง</th>
                  <th class="text-center">ชุด</th>
                  <th class="text-right">ถูก / ผิด / ว่าง</th>
                  <th class="text-right">คะแนน</th>
                  <th class="text-right">%</th>
                  <th class="text-center">หลักฐาน</th>
                </tr>
              </thead>
              <tbody>
                ${rows.length === 0 ? `
                  <tr><td colspan="9" class="text-center" style="padding:28px; color:var(--text-light);">ยังไม่มีผลการตรวจสำหรับชุดข้อสอบนี้</td></tr>
                ` : rows.map((r, i) => `
                  <tr>
                    <td class="text-center">${i + 1}</td>
                    <td class="font-head"><strong>${escapeHtml(r.studentId || '-')}</strong></td>
                    <td>${escapeHtml(r.studentName)} ${r.editedManually ? '<span class="badge badge-warn">แก้ไขด้วยมือ</span>' : ''}</td>
                    <td>${escapeHtml(r.school || '-')} ${r.room ? `(${escapeHtml(r.room)})` : ''}</td>
                    <td class="text-center"><span class="badge badge-maroon">${escapeHtml(r.examSet)}</span></td>
                    <td class="text-right">${r.correctCount} / ${r.wrongCount} / ${r.blankCount}</td>
                    <td class="text-right font-head" style="color:var(--maroon);"><strong>${r.score}/${r.maxScore}</strong></td>
                    <td class="text-right">${r.percentage}%</td>
                    <td class="text-center">
                      <button class="btn btn-ghost btn-sm icon-btn" data-view-res="${r.id}" title="ดูภาพหลักฐาน"><i class="fa-solid fa-image"></i></button>
                      <button class="btn btn-ghost btn-sm icon-btn" data-del-res="${r.id}" title="ลบ" style="color:var(--bad);"><i class="fa-solid fa-trash"></i></button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : activeTab === 'items' ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="text-center">ข้อ</th>
                  <th class="text-right">% ตอบถูก</th>
                  <th class="text-right">ค่าความยาก (p)</th>
                  <th class="text-right">อำนาจจำแนก (r)</th>
                  ${labels.map((l) => `<th class="text-right">${l} (%)</th>`).join('')}
                  <th class="text-right">ว่าง (%)</th>
                  <th>ข้อสังเกต</th>
                </tr>
              </thead>
              <tbody>
                ${items.length === 0 ? `
                  <tr><td colspan="${6 + labels.length}" class="text-center" style="padding:28px; color:var(--text-light);">ต้องมีผลการตรวจอย่างน้อย 1 แผ่นเพื่อวิเคราะห์รายข้อ</td></tr>
                ` : items.map((it) => `
                  <tr class="${it.flags.length > 0 ? 'row-warn' : ''}">
                    <td class="text-center font-head"><strong>${it.q}</strong></td>
                    <td class="text-right">${it.pctCorrect}%</td>
                    <td class="text-right">${it.p}</td>
                    <td class="text-right">${it.r}</td>
                    ${it.distPct.map((d) => `<td class="text-right">${d}%</td>`).join('')}
                    <td class="text-right">${it.blankPct}%</td>
                    <td>${it.flags.length ? it.flags.map((f) => `<span class="badge badge-warn">${f}</span>`).join(' ') : '<span class="badge badge-ok">ดี</span>'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <div style="height:340px; position:relative;">
            <canvas id="rp-hist-canvas"></canvas>
          </div>
        `}
      </div>
    `;

    document.getElementById('rp-exam')?.addEventListener('change', (e) => { selectedExamId = e.target.value; render(); });
    document.getElementById('rp-room')?.addEventListener('change', (e) => { filterRoom = e.target.value; render(); });
    document.getElementById('rp-set')?.addEventListener('change', (e) => { filterSet = e.target.value; render(); });
    document.getElementById('rp-sort')?.addEventListener('change', (e) => { sortBy = e.target.value; render(); });
    document.getElementById('rp-search')?.addEventListener('input', (e) => { searchQ = e.target.value; render(); });

    container.querySelectorAll('[data-rp-tab]').forEach((b) => {
      b.addEventListener('click', () => { activeTab = b.dataset.rpTab; render(); });
    });

    container.querySelectorAll('[data-view-res]').forEach((b) => {
      b.addEventListener('click', () => openEvidenceModal(b.dataset.viewRes));
    });
    container.querySelectorAll('[data-del-res]').forEach((b) => {
      b.addEventListener('click', async () => {
        const ok = await window.App.confirmModal({
          title: 'ลบผลคะแนน',
          message: 'ต้องการลบรายการผลคะแนนนี้หรือไม่?',
          confirmText: 'ลบรายการ',
          danger: true
        });
        if (ok) {
          await window.DB.remove('results', b.dataset.delRes);
          window.App.toast('ลบผลคะแนนเรียบร้อย', 'info');
          render();
        }
      });
    });

    document.getElementById('btn-exp-xlsx')?.addEventListener('click', () => exportExcel(exam, rows, items, labels));
    document.getElementById('btn-exp-csv')?.addEventListener('click', () => exportCsv(exam, rows));
    document.getElementById('btn-print-summary')?.addEventListener('click', () => printSummaryReport(exam, rows, stats));
    document.getElementById('btn-print-slips')?.addEventListener('click', () => printIndividualSlips(exam, rows));

    if (activeTab === 'chart') renderHistogram(rows);
  }

  function renderHistogram(rows) {
    const canvas = document.getElementById('rp-hist-canvas');
    if (!canvas || !window.Chart) return;
    if (histChart) histChart.destroy();

    const bins = ['0–19%', '20–39%', '40–59%', '60–79%', '80–100%'];
    const counts = [0, 0, 0, 0, 0];
    rows.forEach((r) => {
      const p = Number(r.percentage) || 0;
      if (p < 20) counts[0]++;
      else if (p < 40) counts[1]++;
      else if (p < 60) counts[2]++;
      else if (p < 80) counts[3]++;
      else counts[4]++;
    });

    histChart = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: bins,
        datasets: [{
          label: 'จำนวนผู้เข้าสอบ (คน)',
          data: counts,
          backgroundColor: ['#DC2626', '#F59E0B', '#FACC15', '#990020', '#7B0018'],
          borderRadius: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
      }
    });
  }

  function openEvidenceModal(resId) {
    const r = window.DB.get('results', resId);
    if (!r) return;
    window.App.openModal({
      title: `หลักฐานกระดาษคำตอบ: ${r.studentId} — ${r.studentName}`,
      size: 'modal-lg',
      body: `
        <div class="scan-score-box">
          <div>ชุด ${escapeHtml(r.examSet)} · ถูก ${r.correctCount} · ผิด ${r.wrongCount} · ว่าง ${r.blankCount} · ซ้ำ ${r.multiCount}</div>
          <div class="scan-score-big">${r.score}/${r.maxScore} (${r.percentage}%)</div>
        </div>
        ${r.thumbnailDataUrl
          ? `<img src="${r.thumbnailDataUrl}" style="width:100%; border-radius:10px; border:2px solid var(--maroon);">`
          : '<div class="empty-state"><p>ไม่มีภาพตัวอย่างที่บันทึกไว้</p></div>'}
      `,
      footer: `<button class="btn btn-primary" data-close-modal>ปิด</button>`
    });
  }

  function exportExcel(exam, rows, items, labels) {
    if (!exam || !window.XLSX) {
      window.App.toast('ไม่พบข้อมูลหรือไลบรารี SheetJS', 'warning');
      return;
    }
    const wb = window.XLSX.utils.book_new();

    // Sheet 1: สรุปคะแนนรายบุคคล
    const s1 = rows.map((r, i) => ({
      'ลำดับ': i + 1,
      'รหัสประจำตัวสอบ': r.studentId,
      'ชื่อ-นามสกุล': r.studentName,
      'โรงเรียน': r.school || '',
      'ห้องสอบ': r.room || '',
      'ชุดข้อสอบ': r.examSet,
      'ถูก': r.correctCount,
      'ผิด': r.wrongCount,
      'ว่าง': r.blankCount,
      'ฝนซ้ำ': r.multiCount,
      'คะแนน': r.score,
      'คะแนนเต็ม': r.maxScore,
      'ร้อยละ': r.percentage,
      'แก้ไขด้วยมือ': r.editedManually ? 'ใช่' : 'ไม่'
    }));
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(s1), 'สรุปคะแนน');

    // Sheet 2: วิเคราะห์ข้อสอบรายข้อ
    const s2 = items.map((it) => {
      const obj = {
        'ข้อที่': it.q,
        '% ตอบถูก': it.pctCorrect,
        'ค่าความยาก (p)': it.p,
        'อำนาจจำแนก (r)': it.r
      };
      labels.forEach((l, i) => { obj[`เลือก ${l} (%)`] = it.distPct[i]; });
      obj['เว้นว่าง (%)'] = it.blankPct;
      obj['ข้อสังเกต'] = it.flags.join(', ') || 'ดี';
      return obj;
    });
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(s2), 'วิเคราะห์รายข้อ');

    // Sheet 3: คำตอบรายข้อ
    const s3 = rows.map((r) => {
      const obj = { 'รหัสสอบ': r.studentId, 'ชื่อ-นามสกุล': r.studentName, 'ชุด': r.examSet };
      (r.answers || []).forEach((a) => {
        obj[`ข้อ ${a.q}`] = (a.selected || []).map((i) => labels[i] ?? i).join('/') || '-';
      });
      return obj;
    });
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(s3), 'คำตอบรายข้อ');

    window.XLSX.writeFile(wb, `OMR_Report_${exam.title.replace(/[^\wก-๙-]+/g, '_')}.xlsx`);
    window.App.toast('ส่งออกไฟล์ Excel 3 ชีตเรียบร้อยแล้ว', 'success');
  }

  function exportCsv(exam, rows) {
    if (!exam) return;
    const header = ['ลำดับ', 'รหัสสอบ', 'ชื่อ-นามสกุล', 'โรงเรียน', 'ห้องสอบ', 'ชุด', 'ถูก', 'ผิด', 'ว่าง', 'ซ้ำ', 'คะแนน', 'คะแนนเต็ม', 'ร้อยละ'];
    const lines = [header.join(',')];
    rows.forEach((r, i) => {
      const vals = [i + 1, r.studentId, r.studentName, r.school || '', r.room || '', r.examSet, r.correctCount, r.wrongCount, r.blankCount, r.multiCount, r.score, r.maxScore, r.percentage];
      lines.push(vals.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `OMR_Scores_${exam.title.replace(/[^\wก-๙-]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    window.App.toast('ส่งออกไฟล์ CSV (UTF-8 BOM) เรียบร้อยแล้ว', 'success');
  }

  function printSummaryReport(exam, rows, stats) {
    const target = document.getElementById('print-report-container');
    if (!target || !exam) return;
    target.innerHTML = `
      <div class="report-header-print">
        <img src="${window.APP_CONFIG.LOGO_PATH}" alt="Logo">
        <div>
          <h2 style="margin:0; color:#7B0018; font-family:Prompt,sans-serif;">รายงานสรุปผลคะแนน — โครงการสังคมวิชาการครั้งที่ 6</h2>
          <div style="font-size:0.95rem;">${escapeHtml(exam.title)} · ${escapeHtml(exam.subject || '')}</div>
          <div style="font-size:0.85rem; color:#4B5563;">จำนวน ${stats.n} คน | ค่าเฉลี่ย ${stats.mean} | มัธยฐาน ${stats.median} | S.D. ${stats.sd} | สูงสุด ${stats.max} | ต่ำสุด ${stats.min}</div>
        </div>
      </div>
      <table class="data-table" style="font-size:0.85rem;">
        <thead>
          <tr><th>#</th><th>รหัสสอบ</th><th>ชื่อ-นามสกุล</th><th>โรงเรียน/ห้อง</th><th>ชุด</th><th>ถูก/ผิด/ว่าง</th><th>คะแนน</th><th>%</th></tr>
        </thead>
        <tbody>
          ${rows.map((r, i) => `
            <tr>
              <td>${i + 1}</td>
              <td>${escapeHtml(r.studentId)}</td>
              <td>${escapeHtml(r.studentName)}</td>
              <td>${escapeHtml(r.school || '-')} ${escapeHtml(r.room || '')}</td>
              <td>${escapeHtml(r.examSet)}</td>
              <td>${r.correctCount}/${r.wrongCount}/${r.blankCount}</td>
              <td><strong>${r.score}/${r.maxScore}</strong></td>
              <td>${r.percentage}%</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    document.body.classList.add('printing-report');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-report'), 500);
  }

  function printIndividualSlips(exam, rows) {
    const target = document.getElementById('print-report-container');
    if (!target || !exam) return;
    target.innerHTML = rows.map((r) => `
      <div class="individual-slip">
        <div class="report-header-print" style="margin-bottom:10px;">
          <img src="${window.APP_CONFIG.LOGO_PATH}" alt="Logo" style="width:46px; height:46px;">
          <div>
            <h3 style="margin:0; color:#7B0018; font-family:Prompt,sans-serif;">ใบแจ้งผลสอบรายบุคคล — โครงการสังคมวิชาการครั้งที่ 6</h3>
            <div style="font-size:0.88rem;">${escapeHtml(exam.title)}</div>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px; font-size:0.95rem;">
          <div>
            <div><strong>รหัสประจำตัวสอบ:</strong> ${escapeHtml(r.studentId || '-')} | <strong>ชุดข้อสอบ:</strong> ${escapeHtml(r.examSet)}</div>
            <div><strong>ชื่อ-นามสกุล:</strong> ${escapeHtml(r.studentName)}</div>
            <div><strong>โรงเรียน/ห้องสอบ:</strong> ${escapeHtml(r.school || '-')} ${escapeHtml(r.room || '')}</div>
          </div>
          <div style="text-align:right; border:2px solid #7B0018; padding:8px 14px; border-radius:8px; background:#FEF9C3;">
            <div style="font-size:0.8rem; color:#7B0018;">คะแนนรวม</div>
            <div style="font-family:Prompt,sans-serif; font-size:1.5rem; font-weight:700; color:#7B0018;">${r.score} / ${r.maxScore} (${r.percentage}%)</div>
            <div style="font-size:0.78rem;">ถูก ${r.correctCount} · ผิด ${r.wrongCount} · ว่าง ${r.blankCount}</div>
          </div>
        </div>
      </div>
    `).join('');
    document.body.classList.add('printing-report');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-report'), 500);
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  return { render };
})();
