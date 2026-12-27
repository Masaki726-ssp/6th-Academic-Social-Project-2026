/* ==========================================================================
   Module 5: Student Roster & Unmatched Scan Linking
   - CRUD + Filter by School/Room + Search
   - Bulk import CSV / Excel (.xlsx via SheetJS) with UTF-8 Thai support
   - Sample template download
   - Auto-matching + Unmatched Scans tab for retroactive linking
   ========================================================================== */

window.StudentsModule = (function () {
  let currentTab = 'roster';
  let searchQ = '';
  let filterSchool = '';
  let filterRoom = '';

  function findByStudentId(sid) {
    const clean = String(sid || '').trim();
    if (!clean) return null;
    const students = window.DB.list('students');
    return students.find((s) => String(s.studentId).trim() === clean)
      || students.find((s) => String(s.studentId).replace(/^0+/, '') === clean.replace(/^0+/, '') && clean.replace(/^0+/, '') !== '')
      || null;
  }

  function render() {
    const container = document.getElementById('page-students');
    if (!container) return;

    const students = window.DB.list('students');
    const results = window.DB.list('results');
    const unmatched = results.filter((r) => !findByStudentId(r.studentId));

    const schools = [...new Set(students.map((s) => s.school).filter(Boolean))].sort();
    const rooms = [...new Set(students.map((s) => s.room).filter(Boolean))].sort();

    const filtered = students.filter((s) => {
      if (filterSchool && s.school !== filterSchool) return false;
      if (filterRoom && s.room !== filterRoom) return false;
      if (searchQ) {
        const hay = `${s.studentId} ${s.fullName} ${s.school} ${s.room}`.toLowerCase();
        if (!hay.includes(searchQ.toLowerCase())) return false;
      }
      return true;
    }).sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title"><i class="fa-solid fa-users"></i> ทะเบียนผู้เข้าสอบ (${students.length} คน)</h2>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" id="btn-add-student"><i class="fa-solid fa-user-plus"></i> เพิ่มรายชื่อ</button>
            <label class="btn btn-gold btn-sm" style="margin:0;">
              <i class="fa-solid fa-file-import"></i> นำเข้า CSV / Excel
              <input type="file" id="input-import-students" accept=".csv,.xlsx,.xls" class="hidden">
            </label>
            <button class="btn btn-outline btn-sm" id="btn-dl-sample-stu"><i class="fa-solid fa-download"></i> ไฟล์ตัวอย่าง</button>
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn ${currentTab === 'roster' ? 'active' : ''}" data-tab="roster">
            <i class="fa-solid fa-address-book"></i> รายชื่อทั้งหมด (${students.length})
          </button>
          <button class="tab-btn ${currentTab === 'unmatched' ? 'active' : ''}" data-tab="unmatched">
            <i class="fa-solid fa-triangle-exclamation"></i> กระดาษที่ยังไม่พบรหัส (${unmatched.length})
          </button>
        </div>

        ${currentTab === 'roster' ? `
          <div class="form-row" style="margin-bottom:12px;">
            <input type="search" id="stu-search" class="form-control" placeholder="ค้นหารหัสสอบ, ชื่อ-สกุล, โรงเรียน..." value="${escapeHtml(searchQ)}">
            <select id="stu-school" class="form-control">
              <option value="">ทุกโรงเรียน</option>
              ${schools.map((sc) => `<option value="${escapeHtml(sc)}" ${filterSchool === sc ? 'selected' : ''}>${escapeHtml(sc)}</option>`).join('')}
            </select>
            <select id="stu-room" class="form-control">
              <option value="">ทุกห้องสอบ</option>
              ${rooms.map((rm) => `<option value="${escapeHtml(rm)}" ${filterRoom === rm ? 'selected' : ''}>${escapeHtml(rm)}</option>`).join('')}
            </select>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>รหัสประจำตัวสอบ</th>
                  <th>ชื่อ-นามสกุล</th>
                  <th>โรงเรียน</th>
                  <th>ห้องสอบ</th>
                  <th class="text-center">เลขที่</th>
                  <th class="text-center">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0 ? `
                  <tr><td colspan="6" class="text-center" style="padding:28px; color:var(--text-light);">ไม่พบข้อมูลผู้เข้าสอบ</td></tr>
                ` : filtered.map((s) => `
                  <tr>
                    <td class="font-head"><strong>${escapeHtml(s.studentId)}</strong></td>
                    <td>${escapeHtml(s.fullName)}</td>
                    <td>${escapeHtml(s.school || '-')}</td>
                    <td>${escapeHtml(s.room || '-')}</td>
                    <td class="text-center">${escapeHtml(s.seatNo || '-')}</td>
                    <td class="text-center">
                      <button class="btn btn-ghost btn-sm icon-btn" data-stu-edit="${s.id}" title="แก้ไข"><i class="fa-solid fa-pen"></i></button>
                      <button class="btn btn-ghost btn-sm icon-btn" data-stu-del="${s.id}" title="ลบ" style="color:var(--bad);"><i class="fa-solid fa-trash"></i></button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>รหัสที่สแกนได้</th>
                  <th>ชื่อที่บันทึกไว้</th>
                  <th>วิชา</th>
                  <th class="text-right">คะแนน</th>
                  <th class="text-center">จับคู่ย้อนหลัง</th>
                </tr>
              </thead>
              <tbody>
                ${unmatched.length === 0 ? `
                  <tr><td colspan="5" class="text-center" style="padding:28px; color:var(--ok);"><i class="fa-solid fa-circle-check"></i> กระดาษคำตอบทุกแผ่นจับคู่กับทะเบียนรายชื่อครบถ้วนแล้ว</td></tr>
                ` : unmatched.map((r) => {
                  const exam = window.DB.get('exams', r.examId);
                  return `
                    <tr class="row-warn">
                      <td class="font-head"><strong>${escapeHtml(r.studentId || '(ว่าง)')}</strong></td>
                      <td>${escapeHtml(r.studentName || 'ไม่พบในทะเบียน')}</td>
                      <td>${escapeHtml(exam?.title || '-')}</td>
                      <td class="text-right font-head"><strong>${r.score}/${r.maxScore}</strong></td>
                      <td class="text-center">
                        <button class="btn btn-primary btn-sm" data-link-res="${r.id}"><i class="fa-solid fa-link"></i> เลือกผู้เข้าสอบ</button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => { currentTab = btn.dataset.tab; render(); });
    });

    document.getElementById('btn-add-student')?.addEventListener('click', () => openStudentModal(null));
    document.getElementById('btn-dl-sample-stu')?.addEventListener('click', downloadSample);
    document.getElementById('input-import-students')?.addEventListener('change', handleImportFile);

    document.getElementById('stu-search')?.addEventListener('input', (e) => { searchQ = e.target.value; render(); });
    document.getElementById('stu-school')?.addEventListener('change', (e) => { filterSchool = e.target.value; render(); });
    document.getElementById('stu-room')?.addEventListener('change', (e) => { filterRoom = e.target.value; render(); });

    container.querySelectorAll('[data-stu-edit]').forEach((b) => {
      b.addEventListener('click', () => openStudentModal(window.DB.get('students', b.dataset.stuEdit)));
    });
    container.querySelectorAll('[data-stu-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        const s = window.DB.get('students', b.dataset.stuDel);
        if (!s) return;
        const ok = await window.App.confirmModal({
          title: 'ลบรายชื่อผู้เข้าสอบ',
          message: `ต้องการลบ "${s.fullName} (${s.studentId})" หรือไม่?`,
          confirmText: 'ลบรายชื่อ',
          danger: true
        });
        if (ok) {
          await window.DB.remove('students', s.id);
          window.App.toast('ลบรายชื่อเรียบร้อย', 'info');
          render();
        }
      });
    });

    container.querySelectorAll('[data-link-res]').forEach((b) => {
      b.addEventListener('click', () => openLinkModal(b.dataset.linkRes));
    });
  }

  function openStudentModal(existing) {
    window.App.openModal({
      title: existing ? 'แก้ไขข้อมูลผู้เข้าสอบ' : 'เพิ่มรายชื่อผู้เข้าสอบ',
      body: `
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">รหัสประจำตัวสอบ *</label>
              <input type="text" id="st-id" class="form-control" value="${escapeHtml(existing?.studentId || '')}" placeholder="เช่น 00001">
            </div>
            <div class="form-group">
              <label class="form-label">เลขที่นั่งสอบ</label>
              <input type="text" id="st-seat" class="form-control" value="${escapeHtml(existing?.seatNo || '')}" placeholder="เช่น 01">
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">ชื่อ-นามสกุล *</label>
            <input type="text" id="st-name" class="form-control" value="${escapeHtml(existing?.fullName || '')}">
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">โรงเรียน</label>
              <input type="text" id="st-school" class="form-control" value="${escapeHtml(existing?.school || '')}">
            </div>
            <div class="form-group">
              <label class="form-label">ห้องสอบ</label>
              <input type="text" id="st-room" class="form-control" value="${escapeHtml(existing?.room || '')}" placeholder="เช่น ห้อง 1">
            </div>
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-ghost" data-close-modal>ยกเลิก</button>
        <button class="btn btn-primary" id="btn-save-student"><i class="fa-solid fa-floppy-disk"></i> บันทึก</button>
      `
    });

    document.getElementById('btn-save-student')?.addEventListener('click', async () => {
      const studentId = document.getElementById('st-id').value.trim();
      const fullName = document.getElementById('st-name').value.trim();
      if (!studentId || !fullName) {
        window.App.toast('กรุณากรอกรหัสประจำตัวสอบและชื่อ-นามสกุล', 'warning');
        return;
      }
      await window.DB.upsert('students', {
        ...(existing || {}),
        id: existing?.id || window.DB.genId('stu'),
        studentId,
        fullName,
        school: document.getElementById('st-school').value.trim(),
        room: document.getElementById('st-room').value.trim(),
        seatNo: document.getElementById('st-seat').value.trim()
      });
      window.App.closeModal();
      window.App.toast('บันทึกข้อมูลผู้เข้าสอบเรียบร้อย', 'success');
      render();
    });
  }

  function openLinkModal(resultId) {
    const res = window.DB.get('results', resultId);
    if (!res) return;
    const students = window.DB.list('students').sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));
    window.App.openModal({
      title: 'จับคู่กระดาษคำตอบกับทะเบียนผู้เข้าสอบ',
      body: `
        <p style="margin-top:0; font-size:0.9rem;">รหัสที่อ่านได้: <strong>${escapeHtml(res.studentId || '(ว่าง)')}</strong> · คะแนน: <strong>${res.score}/${res.maxScore}</strong></p>
        <div class="form-group">
          <label class="form-label">เลือกผู้เข้าสอบ</label>
          <select id="link-stu-select" class="form-control">
            ${students.map((s) => `<option value="${s.id}">${escapeHtml(s.studentId)} — ${escapeHtml(s.fullName)} (${escapeHtml(s.room || '-')})</option>`).join('')}
          </select>
        </div>
      `,
      footer: `
        <button class="btn btn-ghost" data-close-modal>ยกเลิก</button>
        <button class="btn btn-primary" id="btn-confirm-link"><i class="fa-solid fa-link"></i> ยืนยันการจับคู่</button>
      `
    });
    document.getElementById('btn-confirm-link')?.addEventListener('click', async () => {
      const stu = window.DB.get('students', document.getElementById('link-stu-select').value);
      if (!stu) return;
      res.studentId = stu.studentId;
      res.studentName = stu.fullName;
      res.editedManually = true;
      await window.DB.upsert('results', res);
      window.App.closeModal();
      window.App.toast('จับคู่รหัสประจำตัวสอบเรียบร้อยแล้ว', 'success');
      render();
    });
  }

  async function handleImportFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      let added = 0;
      for (const row of rows) {
        const sid = String(row['studentId'] || row['รหัสสอบ'] || row['รหัสประจำตัวสอบ'] || row['ExamID'] || '').trim();
        const name = String(row['fullName'] || row['ชื่อ-นามสกุล'] || row['ชื่อ'] || row['StudentName'] || '').trim();
        if (!sid || !name) continue;
        const school = String(row['school'] || row['โรงเรียน'] || row['School'] || '').trim();
        const room = String(row['room'] || row['ห้องสอบ'] || row['ExamRoom'] || '').trim();
        const seatNo = String(row['seatNo'] || row['เลขที่'] || row['เลขที่นั่ง'] || '').trim();
        const existing = findByStudentId(sid);
        await window.DB.upsert('students', {
          id: existing?.id || window.DB.genId('stu'),
          studentId: sid,
          fullName: name,
          school,
          room,
          seatNo
        });
        added++;
      }
      window.App.toast(`นำเข้ารายชื่อผู้เข้าสอบสำเร็จ ${added} คน`, 'success');
      render();
    } catch (err) {
      console.error(err);
      window.App.toast('ไม่สามารถอ่านไฟล์ได้ กรุณาตรวจสอบหัวตาราง', 'error');
    } finally {
      e.target.value = '';
    }
  }

  function downloadSample() {
    const header = '\uFEFFstudentId,fullName,school,room,seatNo\n';
    const sample =
      '00001,นายธนกฤต วงศ์สุวรรณ,โรงเรียนสวนกุหลาบวิทยาลัย,ห้อง 1,01\n' +
      '00002,นางสาวพิมพ์ชนก แสงทอง,โรงเรียนสาธิต มร.สส.,ห้อง 1,02\n';
    const blob = new Blob([header + sample], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sample_students_sa6.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  return { render, findByStudentId };
})();
