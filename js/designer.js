/* ==========================================================================
   Module 3: OMR Answer Sheet Designer (WYSIWYG)
   - Paper sizes: A4 Portrait (1 sheet/page), Half-A4 (2 sheets/page), A5
   - 4 solid black corner fiducial markers with quiet zone
   - Auto QR Code encoding examId & templateId
   - Computes & stores normalized bubble coordinates (0.0–1.0) relative to
     the 4 corner marker centers for exact OMR scanning
   - Direct Print (@media print) & High-DPI PDF Export (html2canvas + jsPDF)
   ========================================================================== */

window.DesignerModule = (function () {
  let current = null;
  let linkedExamId = '';

  function getDefaultConfig() {
    return {
      id: window.DB.genId('tpl'),
      name: 'แบบกระดาษคำตอบ สังคมวิชาการ 6',
      paperSize: 'a4', // 'a4' | 'half-a4' | 'a5'
      layoutMode: 'single',
      headerConfig: {
        showLogo: true,
        projectTitle: 'โครงการสังคมวิชาการครั้งที่ 6',
        subtitle: 'สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา',
        subjectText: 'สังคมศึกษา ศาสนา และวัฒนธรรม',
        gradeText: 'ระดับมัธยมศึกษาตอนปลาย',
        showName: true,
        showSchool: true,
        showRoom: true,
        showSeatNo: true,
        showDate: true
      },
      studentIdDigits: 5,
      showExamSet: true,
      setCount: 2,
      questionCount: 40,
      choiceCount: 4,
      choiceStyle: 'thai',
      choiceLabels: ['ก', 'ข', 'ค', 'ง'],
      columns: 2,
      bubbleRadius: 9,
      strokeWidth: 1.5,
      rowGap: 25,
      qrEnabled: true,
      markers: { size: 28, inset: 22 }
    };
  }

  function getSheetDimensions(paperSize) {
    // Internal SVG coordinate space (approx 100 dpi equivalent ratio)
    if (paperSize === 'half-a4') return { w: 794, h: 550 }; // Half of 210x297mm
    if (paperSize === 'a5') return { w: 559, h: 794 }; // 148x210mm
    return { w: 794, h: 1123 }; // A4 210x297mm
  }

  function generateQrDataUrl(text) {
    if (!window.QRCode) return '';
    try {
      const tmp = document.createElement('div');
      tmp.style.position = 'fixed';
      tmp.style.left = '-9999px';
      document.body.appendChild(tmp);
      new window.QRCode(tmp, {
        text,
        width: 140,
        height: 140,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: window.QRCode.CorrectLevel.M
      });
      const canvas = tmp.querySelector('canvas');
      const img = tmp.querySelector('img');
      const url = canvas ? canvas.toDataURL('image/png') : (img ? img.src : '');
      document.body.removeChild(tmp);
      return url;
    } catch {
      return '';
    }
  }

  function buildSheetSvg(cfg, examIdForQr) {
    const dim = getSheetDimensions(cfg.paperSize);
    const W = dim.w;
    const H = dim.h;
    const isCompact = cfg.paperSize === 'half-a4';

    const mSize = isCompact ? 22 : Number(cfg.markers?.size || 28);
    const mInset = isCompact ? 16 : Number(cfg.markers?.inset || 22);

    // 4 Corner marker centers — used as perspective warp destination rectangle
    const frame = {
      left: mInset + mSize / 2,
      top: mInset + mSize / 2,
      right: W - (mInset + mSize / 2),
      bottom: H - (mInset + mSize / 2)
    };
    const fW = frame.right - frame.left;
    const fH = frame.bottom - frame.top;

    const toNorm = (x, y, r) => ({
      x: Number(((x - frame.left) / fW).toFixed(5)),
      y: Number(((y - frame.top) / fH).toFixed(5)),
      r: Number((r / fW).toFixed(5))
    });

    const normalizedBubbles = {
      frameRatio: Number((fW / fH).toFixed(5)),
      studentId: [],
      examSet: [],
      questions: []
    };

    const labels = (window.APP_CONFIG.CHOICE_PRESETS[cfg.choiceStyle || 'thai'] || window.APP_CONFIG.CHOICE_PRESETS.thai)
      .slice(0, Number(cfg.choiceCount) || 4);

    const innerL = frame.left + (isCompact ? 16 : 24);
    const innerR = frame.right - (isCompact ? 16 : 24);
    const innerW = innerR - innerL;

    const r = isCompact ? Math.min(Number(cfg.bubbleRadius) || 8, 7.5) : (Number(cfg.bubbleRadius) || 9);
    const sw = Number(cfg.strokeWidth) || 1.5;

    let parts = [];
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);

    // Subtle outer guide border inside quiet zone
    parts.push(`<rect x="${frame.left}" y="${frame.top}" width="${fW}" height="${fH}" fill="none" stroke="#CBD5E1" stroke-width="0.8"/>`);

    // 4 Solid Black Corner Fiducial Markers
    const markerPositions = [
      [mInset, mInset],
      [W - mInset - mSize, mInset],
      [mInset, H - mInset - mSize],
      [W - mInset - mSize, H - mInset - mSize]
    ];
    markerPositions.forEach(([mx, my]) => {
      parts.push(`<rect x="${mx}" y="${my}" width="${mSize}" height="${mSize}" fill="#000000"/>`);
    });

    // Header Section
    let cursorY = frame.top + (isCompact ? 14 : 22);
    const hc = cfg.headerConfig || {};
    const headerH = isCompact ? 76 : 108;
    const qrSize = isCompact ? 62 : 82;

    if (hc.showLogo) {
      const logoSz = isCompact ? 54 : 74;
      parts.push(`<image href="${window.APP_CONFIG.LOGO_PATH}" x="${innerL}" y="${cursorY}" width="${logoSz}" height="${logoSz}" preserveAspectRatio="xMidYMid meet"/>`);
    }

    const titleX = hc.showLogo ? innerL + (isCompact ? 62 : 86) : innerL;
    parts.push(`<text x="${titleX}" y="${cursorY + (isCompact ? 18 : 26)}" font-family="Prompt, sans-serif" font-size="${isCompact ? 15 : 20}" font-weight="700" fill="#7B0018">${escSvg(hc.projectTitle || 'โครงการสังคมวิชาการครั้งที่ 6')}</text>`);
    parts.push(`<text x="${titleX}" y="${cursorY + (isCompact ? 34 : 46)}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 9.5 : 12}" fill="#374151">${escSvg(hc.subtitle || '')}</text>`);
    parts.push(`<text x="${titleX}" y="${cursorY + (isCompact ? 50 : 66)}" font-family="Prompt, sans-serif" font-size="${isCompact ? 10.5 : 13}" font-weight="600" fill="#1F2937">วิชา: ${escSvg(hc.subjectText || '-')}  |  ${escSvg(hc.gradeText || '')}</text>`);

    if (cfg.qrEnabled) {
      const qrPayload = JSON.stringify({ t: cfg.id, e: examIdForQr || '' });
      const qrUrl = generateQrDataUrl(qrPayload);
      const qrX = innerR - qrSize;
      if (qrUrl) {
        parts.push(`<rect x="${qrX - 3}" y="${cursorY - 2}" width="${qrSize + 6}" height="${qrSize + 6}" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="1"/>`);
        parts.push(`<image href="${qrUrl}" x="${qrX}" y="${cursorY}" width="${qrSize}" height="${qrSize}"/>`);
      }
      parts.push(`<text x="${qrX + qrSize / 2}" y="${cursorY + qrSize + 10}" font-family="Sarabun, sans-serif" font-size="8" text-anchor="middle" fill="#6B7280">QR OMR</text>`);
    }

    // Accent bar
    cursorY += headerH;
    parts.push(`<rect x="${innerL}" y="${cursorY - 8}" width="${innerW}" height="3" fill="#7B0018"/>`);
    parts.push(`<rect x="${innerL}" y="${cursorY - 5}" width="${innerW * 0.25}" height="2" fill="#FACC15"/>`);

    // Student Info Lines + Student ID Grid + Exam Set Grid
    const digits = Math.max(4, Math.min(10, Number(cfg.studentIdDigits) || 5));
    const idCellW = isCompact ? 17 : 22;
    const idGridW = digits * idCellW + 14;
    const setGridW = cfg.showExamSet ? (isCompact ? 76 : 96) : 0;
    const rightBlockW = idGridW + (cfg.showExamSet ? setGridW + 10 : 0);
    const infoBoxW = Math.max(160, innerW - rightBlockW - 14);
    const topBlockH = isCompact ? 168 : 244;

    // Left: Student handwritten info box
    parts.push(`<rect x="${innerL}" y="${cursorY + 2}" width="${infoBoxW}" height="${isCompact ? 124 : 162}" rx="6" fill="#FFFFFF" stroke="#7B0018" stroke-width="1.2"/>`);
    parts.push(`<rect x="${innerL}" y="${cursorY + 2}" width="${infoBoxW}" height="22" rx="5" fill="#7B0018"/>`);
    parts.push(`<text x="${innerL + 10}" y="${cursorY + 17}" font-family="Prompt, sans-serif" font-size="${isCompact ? 9.5 : 11}" font-weight="600" fill="#FACC15">ข้อมูลผู้เข้าสอบ (เขียนตัวบรรจง)</text>`);

    let infoY = cursorY + (isCompact ? 42 : 48);
    const lineStep = isCompact ? 21 : 27;
    if (hc.showName) {
      parts.push(`<text x="${innerL + 10}" y="${infoY}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 10 : 12}" fill="#111827">ชื่อ-สกุล: ___________________________________</text>`);
      infoY += lineStep;
    }
    if (hc.showSchool) {
      parts.push(`<text x="${innerL + 10}" y="${infoY}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 10 : 12}" fill="#111827">โรงเรียน: ____________________________________</text>`);
      infoY += lineStep;
    }
    if (hc.showRoom || hc.showSeatNo) {
      const txt = `${hc.showRoom ? 'ห้องสอบ: ___________  ' : ''}${hc.showSeatNo ? 'เลขที่นั่ง: __________' : ''}`;
      parts.push(`<text x="${innerL + 10}" y="${infoY}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 10 : 12}" fill="#111827">${txt}</text>`);
      infoY += lineStep;
    }
    if (hc.showDate) {
      parts.push(`<text x="${innerL + 10}" y="${infoY}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 10 : 12}" fill="#111827">วันที่สอบ: ______ / __________ / ________</text>`);
    }

    // Instructions tip below info box
    const tipY = cursorY + (isCompact ? 136 : 176);
    parts.push(`<rect x="${innerL}" y="${tipY}" width="${infoBoxW}" height="${isCompact ? 32 : 52}" rx="6" fill="#FEF9C3" stroke="#EAB308" stroke-width="1"/>`);
    parts.push(`<text x="${innerL + 10}" y="${tipY + (isCompact ? 14 : 18)}" font-family="Prompt, sans-serif" font-size="${isCompact ? 8.5 : 10}" font-weight="600" fill="#7B0018">คำแนะนำ: ใช้ดินสอ 2B ฝนให้เต็มวง</text>`);
    parts.push(`<circle cx="${innerL + 22}" cy="${tipY + (isCompact ? 24 : 36)}" r="5" fill="#111827"/>`);
    parts.push(`<text x="${innerL + 32}" y="${tipY + (isCompact ? 27 : 39)}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 8 : 10}" fill="#111827">ถูกต้อง</text>`);
    parts.push(`<circle cx="${innerL + 84}" cy="${tipY + (isCompact ? 24 : 36)}" r="5" fill="none" stroke="#111827" stroke-width="1.1"/>`);
    parts.push(`<path d="M${innerL + 80} ${tipY + (isCompact ? 20 : 32)} L${innerL + 88} ${tipY + (isCompact ? 28 : 40)} M${innerL + 88} ${tipY + (isCompact ? 20 : 32)} L${innerL + 80} ${tipY + (isCompact ? 28 : 40)}" stroke="#DC2626" stroke-width="1.3"/>`);
    parts.push(`<text x="${innerL + 94}" y="${tipY + (isCompact ? 27 : 39)}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 8 : 10}" fill="#111827">ผิดวิธี</text>`);

    // Right: Student ID Bubble Grid (0-9)
    const idBoxX = innerR - rightBlockW;
    parts.push(`<rect x="${idBoxX}" y="${cursorY + 2}" width="${idGridW}" height="${topBlockH - 12}" rx="6" fill="#FFFFFF" stroke="#7B0018" stroke-width="1.2"/>`);
    parts.push(`<rect x="${idBoxX}" y="${cursorY + 2}" width="${idGridW}" height="20" rx="5" fill="#7B0018"/>`);
    parts.push(`<text x="${idBoxX + idGridW / 2}" y="${cursorY + 15}" font-family="Prompt, sans-serif" font-size="${isCompact ? 8.5 : 10}" font-weight="600" text-anchor="middle" fill="#FACC15">รหัสประจำตัวสอบ</text>`);

    const idBubR = isCompact ? 5.6 : 7.4;
    const idRowStep = isCompact ? 12.2 : 18.2;
    const idTopY = cursorY + (isCompact ? 42 : 52);

    // Writing boxes for digits
    for (let d = 0; d < digits; d++) {
      const bx = idBoxX + 7 + d * idCellW;
      parts.push(`<rect x="${bx + 1}" y="${cursorY + 24}" width="${idCellW - 2}" height="${isCompact ? 12 : 18}" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.9"/>`);
      const colBubbles = [];
      for (let num = 0; num <= 9; num++) {
        const cx = bx + idCellW / 2;
        const cy = idTopY + num * idRowStep + (isCompact ? 6 : 8);
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${idBubR}" fill="#FFFFFF" stroke="#1F2937" stroke-width="1.1"/>`);
        parts.push(`<text x="${cx}" y="${cy + 2.8}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 6.8 : 8.5}" text-anchor="middle" fill="#374151">${num}</text>`);
        colBubbles.push({ digit: num, ...toNorm(cx, cy, idBubR) });
      }
      normalizedBubbles.studentId.push(colBubbles);
    }

    // Exam Set Bubble Box
    if (cfg.showExamSet) {
      const setBoxX = innerR - setGridW;
      const setCount = Math.max(1, Math.min(4, Number(cfg.setCount) || 2));
      const setLabels = window.APP_CONFIG.SET_LABELS.slice(0, setCount);
      parts.push(`<rect x="${setBoxX}" y="${cursorY + 2}" width="${setGridW}" height="${isCompact ? 112 : 140}" rx="6" fill="#FFFFFF" stroke="#7B0018" stroke-width="1.2"/>`);
      parts.push(`<rect x="${setBoxX}" y="${cursorY + 2}" width="${setGridW}" height="20" rx="5" fill="#7B0018"/>`);
      parts.push(`<text x="${setBoxX + setGridW / 2}" y="${cursorY + 15}" font-family="Prompt, sans-serif" font-size="${isCompact ? 8.5 : 10}" font-weight="600" text-anchor="middle" fill="#FACC15">ชุดข้อสอบ</text>`);

      const setR = isCompact ? 7 : 8.5;
      setLabels.forEach((lbl, idx) => {
        const cx = setBoxX + setGridW / 2;
        const cy = cursorY + (isCompact ? 38 : 44) + idx * (isCompact ? 20 : 25);
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${setR}" fill="#FFFFFF" stroke="#1F2937" stroke-width="1.2"/>`);
        parts.push(`<text x="${cx}" y="${cy + 3.2}" font-family="Prompt, sans-serif" font-size="${isCompact ? 8.5 : 10}" font-weight="600" text-anchor="middle" fill="#1F2937">${lbl}</text>`);
        normalizedBubbles.examSet.push({ set: lbl, ...toNorm(cx, cy, setR) });
      });
    }

    // Answer Grid Area
    const ansTop = cursorY + topBlockH + (isCompact ? 4 : 8);
    const ansBottom = frame.bottom - (isCompact ? 18 : 26);
    const ansH = ansBottom - ansTop;

    const qCount = Math.max(1, Math.min(150, Number(cfg.questionCount) || 40));
    const cols = Math.max(1, Math.min(4, Number(cfg.columns) || 2));
    const perCol = Math.ceil(qCount / cols);
    const colGap = isCompact ? 10 : 14;
    const colW = (innerW - colGap * (cols - 1)) / cols;
    const rowStep = Math.min(
      Number(cfg.rowGap) || 25,
      (ansH - 28) / Math.max(1, perCol)
    );
    const actualR = Math.min(r, (rowStep * 0.42), ((colW - 34) / (labels.length * 2.55)));

    // Header label bar
    parts.push(`<text x="${innerL}" y="${ansTop - 2}" font-family="Prompt, sans-serif" font-size="${isCompact ? 9 : 11}" font-weight="700" fill="#7B0018">ส่วนคำตอบ (${qCount} ข้อ · ${labels.length} ตัวเลือก)</text>`);

    const qMap = [];
    for (let c = 0; c < cols; c++) {
      const colX = innerL + c * (colW + colGap);
      const colBoxY = ansTop + 4;
      const colBoxH = Math.min(ansH - 4, 24 + perCol * rowStep + 6);
      parts.push(`<rect x="${colX}" y="${colBoxY}" width="${colW}" height="${colBoxH}" rx="6" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1"/>`);

      // Column header row
      parts.push(`<rect x="${colX}" y="${colBoxY}" width="${colW}" height="18" rx="5" fill="#F1F5F9"/>`);
      const numColW = isCompact ? 24 : 30;
      const choiceAreaW = colW - numColW - 8;
      const stepX = choiceAreaW / labels.length;
      parts.push(`<text x="${colX + numColW / 2 + 2}" y="${colBoxY + 12}" font-family="Prompt, sans-serif" font-size="8.5" font-weight="700" text-anchor="middle" fill="#475569">ข้อ</text>`);
      labels.forEach((lbl, ci) => {
        const hx = colX + numColW + stepX * ci + stepX / 2;
        parts.push(`<text x="${hx}" y="${colBoxY + 12.5}" font-family="Prompt, sans-serif" font-size="${isCompact ? 8.5 : 10}" font-weight="700" text-anchor="middle" fill="#7B0018">${lbl}</text>`);
      });

      for (let row = 0; row < perCol; row++) {
        const qNum = c * perCol + row + 1;
        if (qNum > qCount) break;
        const cy = colBoxY + 18 + row * rowStep + rowStep / 2 + 2;

        if (row % 2 === 1) {
          parts.push(`<rect x="${colX + 1}" y="${cy - rowStep / 2}" width="${colW - 2}" height="${rowStep}" fill="#F8FAFC"/>`);
        }

        parts.push(`<text x="${colX + numColW / 2 + 2}" y="${cy + 3.5}" font-family="Prompt, sans-serif" font-size="${isCompact ? 8.5 : 10}" font-weight="600" text-anchor="middle" fill="#1F2937">${qNum}</text>`);

        const rowBubbles = [];
        labels.forEach((lbl, ci) => {
          const cx = colX + numColW + stepX * ci + stepX / 2;
          parts.push(`<circle cx="${cx}" cy="${cy}" r="${actualR}" fill="#FFFFFF" stroke="#111827" stroke-width="${sw}"/>`);
          parts.push(`<text x="${cx}" y="${cy + actualR * 0.36}" font-family="Sarabun, sans-serif" font-size="${Math.max(6.5, actualR * 1.05)}" text-anchor="middle" fill="#4B5563">${lbl}</text>`);
          rowBubbles.push({ ci, label: lbl, ...toNorm(cx, cy, actualR) });
        });
        qMap.push({ q: qNum, bubbles: rowBubbles });
      }
    }
    normalizedBubbles.questions = qMap.sort((a, b) => a.q - b.q);

    // Footer signature text
    parts.push(`<text x="${W / 2}" y="${frame.bottom - (isCompact ? 4 : 6)}" font-family="Sarabun, sans-serif" font-size="${isCompact ? 7.5 : 9}" text-anchor="middle" fill="#64748B">OMR Social Academic 6 · ${escSvg(cfg.name)} · ห้ามขีดเขียนทับจุดสี่เหลี่ยมสีดำทั้ง 4 มุม</text>`);

    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="omr-sheet-svg" width="${W}" height="${H}">${parts.join('')}</svg>`,
      normalizedBubbles
    };
  }

  function escSvg(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function ensureCurrent() {
    if (current) return;
    const tpls = window.DB.list('templates');
    if (tpls.length > 0) {
      current = JSON.parse(JSON.stringify(tpls[0]));
    } else {
      current = getDefaultConfig();
    }
  }

  function render() {
    const container = document.getElementById('page-designer');
    if (!container) return;
    ensureCurrent();

    const templates = window.DB.list('templates');
    const exams = window.DB.list('exams');
    const hc = current.headerConfig || {};

    container.innerHTML = `
      <div class="designer-layout">
        <div class="designer-controls">
          <div class="card">
            <div class="card-header" style="margin-bottom:10px;">
              <h3 class="card-title"><i class="fa-solid fa-sliders"></i> ตั้งค่ากระดาษคำตอบ</h3>
              <button class="btn btn-ghost btn-sm" id="btn-tpl-new"><i class="fa-solid fa-plus"></i> ใหม่</button>
            </div>
            <div style="display:flex; flex-direction:column; gap:10px;">
              <div class="form-group">
                <label class="form-label">โหลดแม่แบบที่บันทึกไว้</label>
                <select id="ds-load-tpl" class="form-control">
                  ${templates.map((t) => `<option value="${t.id}" ${t.id === current.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">ชื่อแม่แบบ</label>
                <input type="text" id="ds-name" class="form-control" value="${escapeHtml(current.name)}">
              </div>
              <div class="form-group">
                <label class="form-label">ผูกกับชุดข้อสอบ (สำหรับ QR Code)</label>
                <select id="ds-exam-link" class="form-control">
                  <option value="">— ไม่ระบุชุดข้อสอบ —</option>
                  ${exams.map((e) => `<option value="${e.id}" ${e.id === linkedExamId ? 'selected' : ''}>${escapeHtml(e.title)}</option>`).join('')}
                </select>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">ขนาดกระดาษ</label>
                  <select id="ds-paper" class="form-control">
                    <option value="a4" ${current.paperSize === 'a4' ? 'selected' : ''}>A4 แนวตั้ง (1 แผ่น/หน้า)</option>
                    <option value="half-a4" ${current.paperSize === 'half-a4' ? 'selected' : ''}>แบ่งครึ่ง A4 (2 แผ่น/หน้า)</option>
                    <option value="a5" ${current.paperSize === 'a5' ? 'selected' : ''}>A5 (1 แผ่น/หน้า)</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">จำนวนคอลัมน์</label>
                  <select id="ds-cols" class="form-control">
                    <option value="1" ${current.columns == 1 ? 'selected' : ''}>1 คอลัมน์</option>
                    <option value="2" ${current.columns == 2 ? 'selected' : ''}>2 คอลัมน์</option>
                    <option value="3" ${current.columns == 3 ? 'selected' : ''}>3 คอลัมน์</option>
                    <option value="4" ${current.columns == 4 ? 'selected' : ''}>4 คอลัมน์</option>
                  </select>
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">จำนวนข้อ</label>
                  <input type="number" id="ds-qcount" min="1" max="150" class="form-control" value="${current.questionCount}">
                </div>
                <div class="form-group">
                  <label class="form-label">ตัวเลือก</label>
                  <select id="ds-ccount" class="form-control">
                    <option value="4" ${current.choiceCount == 4 ? 'selected' : ''}>4 ตัวเลือก</option>
                    <option value="5" ${current.choiceCount == 5 ? 'selected' : ''}>5 ตัวเลือก</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">ป้ายกำกับ</label>
                  <select id="ds-cstyle" class="form-control">
                    <option value="thai" ${current.choiceStyle === 'thai' ? 'selected' : ''}>ก ข ค ง</option>
                    <option value="eng" ${current.choiceStyle === 'eng' ? 'selected' : ''}>A B C D</option>
                    <option value="num" ${current.choiceStyle === 'num' ? 'selected' : ''}>1 2 3 4</option>
                  </select>
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">หลักรหัสสอบ (4–10)</label>
                  <input type="number" id="ds-digits" min="4" max="10" class="form-control" value="${current.studentIdDigits}">
                </div>
                <div class="form-group">
                  <label class="form-label">ชุดข้อสอบ A-D</label>
                  <select id="ds-setcount" class="form-control">
                    <option value="0" ${!current.showExamSet ? 'selected' : ''}>ปิด</option>
                    <option value="2" ${current.showExamSet && current.setCount == 2 ? 'selected' : ''}>A, B</option>
                    <option value="3" ${current.showExamSet && current.setCount == 3 ? 'selected' : ''}>A, B, C</option>
                    <option value="4" ${current.showExamSet && current.setCount == 4 ? 'selected' : ''}>A, B, C, D</option>
                  </select>
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">ขนาดวงกลม (${current.bubbleRadius}px)</label>
                  <input type="range" id="ds-radius" min="5" max="12" step="0.5" value="${current.bubbleRadius}">
                </div>
                <div class="form-group">
                  <label class="form-label">ระยะห่างข้อ (${current.rowGap}px)</label>
                  <input type="range" id="ds-gap" min="14" max="34" step="1" value="${current.rowGap}">
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">ส่วนหัวกระดาษ</label>
                <input type="text" id="ds-project" class="form-control" value="${escapeHtml(hc.projectTitle || '')}" placeholder="ชื่อโครงการ">
                <input type="text" id="ds-subject" class="form-control" value="${escapeHtml(hc.subjectText || '')}" placeholder="ชื่อวิชา" style="margin-top:6px;">
                <input type="text" id="ds-grade" class="form-control" value="${escapeHtml(hc.gradeText || '')}" placeholder="ระดับชั้น" style="margin-top:6px;">
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:10px;">
                <label class="form-check"><input type="checkbox" id="ds-logo" ${hc.showLogo ? 'checked' : ''}> โลโก้</label>
                <label class="form-check"><input type="checkbox" id="ds-qr" ${current.qrEnabled ? 'checked' : ''}> QR Code</label>
                <label class="form-check"><input type="checkbox" id="ds-hname" ${hc.showName ? 'checked' : ''}> ชื่อ-สกุล</label>
                <label class="form-check"><input type="checkbox" id="ds-hschool" ${hc.showSchool ? 'checked' : ''}> โรงเรียน</label>
                <label class="form-check"><input type="checkbox" id="ds-hroom" ${hc.showRoom ? 'checked' : ''}> ห้องสอบ</label>
                <label class="form-check"><input type="checkbox" id="ds-hseat" ${hc.showSeatNo ? 'checked' : ''}> เลขที่</label>
                <label class="form-check"><input type="checkbox" id="ds-hdate" ${hc.showDate ? 'checked' : ''}> วันที่สอบ</label>
              </div>
              <div style="display:flex; flex-direction:column; gap:8px; padding-top:6px; border-top:1px solid var(--border);">
                <button class="btn btn-primary btn-block" id="btn-ds-save"><i class="fa-solid fa-floppy-disk"></i> บันทึกแม่แบบ & พิกัด OMR</button>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                  <button class="btn btn-gold" id="btn-ds-print"><i class="fa-solid fa-print"></i> พิมพ์ทันที</button>
                  <button class="btn btn-outline" id="btn-ds-pdf"><i class="fa-solid fa-file-pdf"></i> ส่งออก PDF</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div>
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
            <span class="badge badge-maroon"><i class="fa-solid fa-eye"></i> ตัวอย่างกระดาษจริง (Live Preview) — พร้อมจุดมาร์กเกอร์ 4 มุม & QR</span>
            <span class="badge badge-ok" id="ds-norm-badge">คำนวณพิกัด Normalized พร้อมใช้งาน</span>
          </div>
          <div class="preview-stage omr-print-target" id="ds-preview-stage"></div>
        </div>
      </div>
    `;

    updatePreview();

    // Bind live preview listeners
    const bindInput = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => { fn(el); updatePreview(); });
      el.addEventListener('change', () => { fn(el); updatePreview(); });
    };

    bindInput('ds-name', (el) => { current.name = el.value; });
    bindInput('ds-exam-link', (el) => { linkedExamId = el.value; });
    bindInput('ds-paper', (el) => { current.paperSize = el.value; current.layoutMode = el.value === 'half-a4' ? 'two-up' : 'single'; });
    bindInput('ds-cols', (el) => { current.columns = Number(el.value); });
    bindInput('ds-qcount', (el) => { current.questionCount = Math.max(1, Math.min(150, Number(el.value) || 40)); });
    bindInput('ds-ccount', (el) => { current.choiceCount = Number(el.value); });
    bindInput('ds-cstyle', (el) => { current.choiceStyle = el.value; });
    bindInput('ds-digits', (el) => { current.studentIdDigits = Math.max(4, Math.min(10, Number(el.value) || 5)); });
    bindInput('ds-setcount', (el) => {
      const v = Number(el.value);
      current.showExamSet = v > 0;
      current.setCount = v > 0 ? v : 2;
    });
    bindInput('ds-radius', (el) => { current.bubbleRadius = Number(el.value); });
    bindInput('ds-gap', (el) => { current.rowGap = Number(el.value); });
    bindInput('ds-project', (el) => { current.headerConfig.projectTitle = el.value; });
    bindInput('ds-subject', (el) => { current.headerConfig.subjectText = el.value; });
    bindInput('ds-grade', (el) => { current.headerConfig.gradeText = el.value; });
    bindInput('ds-logo', (el) => { current.headerConfig.showLogo = el.checked; });
    bindInput('ds-qr', (el) => { current.qrEnabled = el.checked; });
    bindInput('ds-hname', (el) => { current.headerConfig.showName = el.checked; });
    bindInput('ds-hschool', (el) => { current.headerConfig.showSchool = el.checked; });
    bindInput('ds-hroom', (el) => { current.headerConfig.showRoom = el.checked; });
    bindInput('ds-hseat', (el) => { current.headerConfig.showSeatNo = el.checked; });
    bindInput('ds-hdate', (el) => { current.headerConfig.showDate = el.checked; });

    document.getElementById('ds-load-tpl')?.addEventListener('change', (e) => {
      const found = window.DB.get('templates', e.target.value);
      if (found) {
        current = JSON.parse(JSON.stringify(found));
        render();
      }
    });

    document.getElementById('btn-tpl-new')?.addEventListener('click', () => {
      current = getDefaultConfig();
      render();
      window.App.toast('สร้างแม่แบบใหม่พร้อมแก้ไข', 'info');
    });

    document.getElementById('btn-ds-save')?.addEventListener('click', async () => {
      const { normalizedBubbles } = buildSheetSvg(current, linkedExamId);
      current.normalizedBubbles = normalizedBubbles;
      current.choiceLabels = (window.APP_CONFIG.CHOICE_PRESETS[current.choiceStyle || 'thai'] || window.APP_CONFIG.CHOICE_PRESETS.thai)
        .slice(0, Number(current.choiceCount) || 4);
      const saved = await window.DB.upsert('templates', current);
      current = JSON.parse(JSON.stringify(saved));
      if (linkedExamId) {
        const exam = window.DB.get('exams', linkedExamId);
        if (exam) {
          exam.templateId = saved.id;
          await window.DB.upsert('exams', exam);
        }
      }
      window.App.toast('บันทึกแม่แบบและพิกัดวงกลม Normalized เรียบร้อยแล้ว', 'success');
      render();
    });

    document.getElementById('btn-ds-print')?.addEventListener('click', () => {
      document.body.classList.add('printing-sheet');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-sheet'), 500);
    });

    document.getElementById('btn-ds-pdf')?.addEventListener('click', exportPdf);
  }

  function updatePreview() {
    const stage = document.getElementById('ds-preview-stage');
    if (!stage) return;
    const { svg, normalizedBubbles } = buildSheetSvg(current, linkedExamId);
    current.normalizedBubbles = normalizedBubbles;

    if (current.paperSize === 'half-a4') {
      stage.innerHTML = `
        <div class="omr-page-wrapper paper-half-a4" id="omr-pdf-node">
          <div style="height:147mm; width:210mm; overflow:hidden;">${svg}</div>
          <div class="half-cut-line">✂ รอยตัดครึ่งกระดาษ A4</div>
          <div style="height:147mm; width:210mm; overflow:hidden;">${svg}</div>
        </div>
      `;
    } else if (current.paperSize === 'a5') {
      stage.innerHTML = `<div class="omr-page-wrapper paper-a5" id="omr-pdf-node">${svg}</div>`;
    } else {
      stage.innerHTML = `<div class="omr-page-wrapper paper-a4" id="omr-pdf-node">${svg}</div>`;
    }

    const badge = document.getElementById('ds-norm-badge');
    if (badge) {
      badge.textContent = `พิกัด OMR: ${normalizedBubbles.questions.length} ข้อ · รหัส ${normalizedBubbles.studentId.length} หลัก`;
    }
  }

  async function exportPdf() {
    const node = document.getElementById('omr-pdf-node');
    if (!node || !window.html2canvas || !window.jspdf) {
      window.App.toast('ไลบรารีส่งออก PDF กำลังโหลด กรุณาลองใหม่หรือใช้ปุ่มพิมพ์ทันที', 'warning');
      return;
    }
    try {
      window.App.toast('กำลังสร้างไฟล์ PDF ความคมชัดสูง...', 'info');
      const canvas = await window.html2canvas(node, {
        scale: 3, // ~300 DPI equivalent
        useCORS: true,
        backgroundColor: '#FFFFFF'
      });
      const imgData = canvas.toDataURL('image/png');
      const { jsPDF } = window.jspdf;
      const isA5 = current.paperSize === 'a5';
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: isA5 ? 'a5' : 'a4'
      });
      const pw = isA5 ? 148 : 210;
      const ph = isA5 ? 210 : 297;
      pdf.addImage(imgData, 'PNG', 0, 0, pw, ph, undefined, 'FAST');
      pdf.save(`OMR-${(current.name || 'sheet').replace(/[^\wก-๙-]+/g, '_')}.pdf`);
      window.App.toast('ดาวน์โหลดไฟล์ PDF เรียบร้อยแล้ว', 'success');
    } catch (err) {
      console.error(err);
      window.App.toast('ส่งออก PDF ไม่สำเร็จ แนะนำให้กด "พิมพ์ทันที" แล้วเลือก Save as PDF', 'error');
    }
  }

  function loadFromExam(examId) {
    const exam = window.DB.get('exams', examId);
    if (!exam) return;
    linkedExamId = examId;
    if (exam.templateId) {
      const tpl = window.DB.get('templates', exam.templateId);
      if (tpl) {
        current = JSON.parse(JSON.stringify(tpl));
        return;
      }
    }
    current = getDefaultConfig();
    current.name = `กระดาษคำตอบ — ${exam.title}`;
    current.headerConfig.subjectText = exam.subject || '';
    current.headerConfig.gradeText = exam.gradeLevel || '';
    current.questionCount = exam.questionCount || 40;
    current.choiceCount = exam.choiceCount || 4;
    current.choiceStyle = exam.choiceStyle || 'thai';
    current.showExamSet = (exam.setCount || 1) > 1;
    current.setCount = exam.setCount || 2;
  }

  function getNormalizedLayout(template) {
    if (template?.normalizedBubbles && template.normalizedBubbles.questions?.length > 0) {
      return template.normalizedBubbles;
    }
    const { normalizedBubbles } = buildSheetSvg(template || getDefaultConfig(), '');
    return normalizedBubbles;
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  return {
    render,
    loadFromExam,
    getNormalizedLayout,
    buildSheetSvg
  };
})();
