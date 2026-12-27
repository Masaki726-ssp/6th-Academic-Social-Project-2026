/* ==========================================================================
   Module 4: Live Camera & Batch OMR Scanner
   - Real-time camera (facingMode: environment), switch camera, torch toggle
   - Auto-capture when all 4 corner markers hold steady ~0.5s
   - Batch image upload (drag/drop or multi-file) + mobile capture fallback
   - Web Audio API beep + haptic vibration feedback
   - Green / Red / Yellow Overlay + Manual Review & Override
   - Duplicate Student ID conflict handling (Overwrite / Keep Highest / Cancel)
   - Scan Answer Key mode
   ========================================================================== */

window.ScannerModule = (function () {
  let stream = null;
  let facingMode = 'environment';
  let torchOn = false;
  let autoCaptureEnabled = true;
  let detectTimer = null;
  let stableSince = 0;
  let busyProcessing = false;
  let selectedExamId = '';
  let keyScanMode = null; // { examId, setLabel } | null
  let lastResult = null;
  let audioCtx = null;

  function playBeep(success = true) {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = success ? 880 : 320;
      gain.gain.value = 0.14;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + (success ? 0.12 : 0.25));
    } catch {
      // ignore audio autoplay restrictions
    }
    if (navigator.vibrate) {
      navigator.vibrate(success ? 100 : [80, 60, 80]);
    }
  }

  function stopCamera() {
    if (detectTimer) {
      clearInterval(detectTimer);
      detectTimer = null;
    }
    stableSince = 0;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    torchOn = false;
  }

  async function startCamera() {
    stopCamera();
    const video = document.getElementById('scanner-video');
    const statusChip = document.getElementById('cam-status-chip');
    if (!video) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (statusChip) statusChip.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> เบราว์เซอร์ไม่รองรับกล้องสด ใช้ปุ่มถ่ายภาพด้านล่างแทน';
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 1700 }
        },
        audio: false
      });
      video.srcObject = stream;
      await video.play();
      if (statusChip) {
        statusChip.innerHTML = window.OMREngine.isCvReady()
          ? '<i class="fa-solid fa-crosshairs"></i> เล็งกรอบให้ครอบ 4 มุมสีดำ'
          : '<i class="fa-solid fa-spinner fa-spin"></i> กำลังโหลด OpenCV.js...';
      }
      startAutoDetectLoop(video);
    } catch (err) {
      console.warn('[Camera]', err);
      if (statusChip) {
        statusChip.innerHTML = '<i class="fa-solid fa-video-slash"></i> ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตสิทธิ์หรืออัปโหลดภาพ';
      }
    }
  }

  function startAutoDetectLoop(video) {
    const guide = document.getElementById('camera-guide');
    const statusChip = document.getElementById('cam-status-chip');
    const probeCanvas = document.createElement('canvas');

    detectTimer = setInterval(() => {
      if (busyProcessing || !video.videoWidth || !video.videoHeight) return;
      if (!window.OMREngine.isCvReady()) {
        if (statusChip) statusChip.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> กำลังเตรียม OpenCV.js...';
        return;
      }

      probeCanvas.width = Math.min(640, video.videoWidth);
      probeCanvas.height = Math.round(probeCanvas.width * (video.videoHeight / video.videoWidth));
      probeCanvas.getContext('2d').drawImage(video, 0, 0, probeCanvas.width, probeCanvas.height);

      const corners = window.OMREngine.detectCornersQuick(probeCanvas);
      if (corners) {
        guide?.classList.add('locked');
        if (!stableSince) stableSince = Date.now();
        const elapsed = Date.now() - stableSince;
        if (statusChip) statusChip.innerHTML = '<i class="fa-solid fa-circle-check" style="color:#4ADE80;"></i> จับครบ 4 มุมแล้ว!';
        if (autoCaptureEnabled && elapsed >= window.APP_CONFIG.OMR.AUTO_CAPTURE_STABLE_MS) {
          stableSince = 0;
          captureFromVideo();
        }
      } else {
        stableSince = 0;
        guide?.classList.remove('locked');
        if (statusChip) statusChip.innerHTML = '<i class="fa-solid fa-crosshairs"></i> เล็งกรอบให้ครอบ 4 มุมสีดำ';
      }
    }, 220);
  }

  async function toggleTorch() {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    if (!track || !track.getCapabilities) {
      window.App.toast('อุปกรณ์นี้ไม่รองรับการเปิดแฟลช', 'warning');
      return;
    }
    const caps = track.getCapabilities();
    if (!caps.torch) {
      window.App.toast('อุปกรณ์นี้ไม่รองรับการเปิดแฟลช', 'warning');
      return;
    }
    torchOn = !torchOn;
    await track.applyConstraints({ advanced: [{ torch: torchOn }] });
    document.getElementById('btn-cam-torch')?.classList.toggle('active', torchOn);
  }

  function captureFromVideo() {
    const video = document.getElementById('scanner-video');
    if (!video || !video.videoWidth || busyProcessing) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    processSourceCanvas(canvas, 'กล้องสด');
  }

  async function processFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    const status = document.getElementById('batch-progress-text');
    let okCount = 0;
    for (let i = 0; i < files.length; i++) {
      if (status) status.textContent = `กำลังตรวจไฟล์ ${i + 1}/${files.length}: ${files[i].name}`;
      const canvas = await loadImageFileToCanvas(files[i]);
      if (canvas) {
        await processSourceCanvas(canvas, files[i].name, files.length > 1);
        okCount++;
      }
    }
    if (status) status.textContent = `ตรวจครบ ${okCount} ไฟล์เรียบร้อยแล้ว`;
  }

  function loadImageFileToCanvas(file) {
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const maxSide = 1800;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  }

  async function processSourceCanvas(sourceCanvas, sourceLabel = '', isBatch = false) {
    busyProcessing = true;
    try {
      const exams = window.DB.list('exams');
      let exam = keyScanMode
        ? window.DB.get('exams', keyScanMode.examId)
        : window.DB.get('exams', selectedExamId) || exams[0];

      if (!exam) {
        window.App.toast('กรุณาสร้างชุดข้อสอบก่อนเริ่มสแกน', 'warning');
        return;
      }

      const tpl = (exam.templateId && window.DB.get('templates', exam.templateId))
        || window.DB.list('templates')[0];
      if (!tpl) {
        window.App.toast('กรุณาบันทึกแม่แบบกระดาษคำตอบก่อนเริ่มสแกน', 'warning');
        return;
      }

      const omrOut = window.OMREngine.processImage(sourceCanvas, tpl);

      // ถอด QR เพื่อสลับชุดข้อสอบอัตโนมัติ (ถ้าไม่ได้อยู่ในโหมดสแกนเฉลย)
      if (!keyScanMode && omrOut.qrData && omrOut.qrData.e) {
        const qrExam = window.DB.get('exams', omrOut.qrData.e);
        if (qrExam) {
          exam = qrExam;
          selectedExamId = qrExam.id;
          const sel = document.getElementById('sc-exam-select');
          if (sel) sel.value = qrExam.id;
        }
      }

      // กรณีอยู่ในโหมดสแกนเฉลยจากกระดาษจริง
      if (keyScanMode) {
        exam.answerKeys = window.ExamsModule.ensureAnswerKeys(exam);
        const setL = keyScanMode.setLabel;
        omrOut.rawAnswers.forEach((ans) => {
          if (ans.q <= exam.questionCount && ans.selected.length > 0) {
            exam.answerKeys[setL][String(ans.q)].choices = ans.selected.slice();
          }
        });
        await window.DB.upsert('exams', exam);
        playBeep(true);
        window.App.toast(`สแกนและบันทึกเฉลยชุด ${setL} เรียบร้อยแล้ว`, 'success');
        const targetExam = exam.id;
        const targetSet = setL;
        keyScanMode = null;
        window.ExamsModule.openEditorFor(targetExam, targetSet);
        window.App.navigate('exams');
        return;
      }

      const graded = window.ExamsModule.computeScore(exam, omrOut.examSet, omrOut.rawAnswers);
      const stu = window.StudentsModule.findByStudentId(omrOut.studentId);
      const overlayCanvas = window.OMREngine.drawOverlay(omrOut.warpedCanvas, omrOut.layout, graded.answers);
      const thumbnailDataUrl = window.OMREngine.makeThumbnailDataUrl(overlayCanvas, 360);

      const record = {
        id: window.DB.genId('res'),
        examId: exam.id,
        studentId: omrOut.studentId || '',
        studentName: stu ? stu.fullName : (omrOut.studentId ? 'ไม่พบในทะเบียน' : 'ไม่พบรหัสสอบ'),
        school: stu?.school || '',
        room: stu?.room || '',
        examSet: omrOut.examSet || 'A',
        answers: graded.answers,
        correctCount: graded.correctCount,
        wrongCount: graded.wrongCount,
        blankCount: graded.blankCount,
        multiCount: graded.multiCount,
        score: graded.score,
        maxScore: graded.maxScore,
        percentage: graded.percentage,
        lowConfidenceItems: graded.lowConfidenceItems,
        thumbnailDataUrl,
        scannedByDevice: window.DB.getDeviceId(),
        editedManually: false,
        sourceLabel
      };

      // ตรวจสอบรหัสประจำตัวสอบซ้ำในวิชาเดียวกัน
      if (record.studentId && !isBatch) {
        const dup = window.DB.list('results').find(
          (r) => r.examId === exam.id && r.studentId === record.studentId && !record.studentId.includes('?')
        );
        if (dup) {
          playBeep(false);
          const action = await askDuplicateChoice(dup, record);
          if (action === 'cancel') {
            window.App.toast('ยกเลิกการบันทึกแผ่นที่ซ้ำ', 'info');
            return;
          } else if (action === 'highest') {
            if (dup.score >= record.score) {
              window.App.toast(`เก็บคะแนนเดิมที่สูงกว่า (${dup.score}/${dup.maxScore})`, 'info');
              showScanPreview(dup, overlayCanvas, exam, omrOut.markersFound);
              return;
            }
            record.id = dup.id;
          } else if (action === 'overwrite') {
            record.id = dup.id;
          }
        }
      }

      const saved = await window.DB.upsert('results', record);
      lastResult = { record: saved, exam };
      playBeep(true);
      showScanPreview(saved, overlayCanvas, exam, omrOut.markersFound);
      window.App.toast(
        `${omrOut.markersFound ? 'ตรวจสำเร็จ' : 'ตรวจแบบคร่าวๆ (ไม่พบครบ 4 มุม)'}: ${saved.score}/${saved.maxScore} คะแนน`,
        omrOut.markersFound ? 'success' : 'warning'
      );
    } catch (err) {
      console.error('[Scanner]', err);
      playBeep(false);
      window.App.toast('เกิดข้อผิดพลาดในการประมวลผลภาพ กรุณาลองถ่ายใหม่', 'error');
    } finally {
      busyProcessing = false;
    }
  }

  function askDuplicateChoice(oldRec, newRec) {
    return new Promise((resolve) => {
      window.App.openModal({
        title: 'พบการสแกนรหัสประจำตัวสอบซ้ำ',
        body: `
          <p style="margin-top:0;">รหัสสอบ <strong>${escapeHtml(newRec.studentId)}</strong> (${escapeHtml(newRec.studentName)}) ถูกตรวจไปแล้วในวิชานี้:</p>
          <div class="grid-2" style="gap:10px;">
            <div class="card" style="background:#F8FAFC;">
              <div class="form-hint">คะแนนเดิม</div>
              <div class="font-head" style="font-size:1.4rem; font-weight:700; color:var(--text);">${oldRec.score} / ${oldRec.maxScore}</div>
            </div>
            <div class="card" style="background:var(--gold-soft);">
              <div class="form-hint">คะแนนใหม่</div>
              <div class="font-head" style="font-size:1.4rem; font-weight:700; color:var(--maroon);">${newRec.score} / ${newRec.maxScore}</div>
            </div>
          </div>
        `,
        footer: `
          <button class="btn btn-ghost" id="dup-cancel">ยกเลิก</button>
          <button class="btn btn-gold" id="dup-highest">เก็บคะแนนที่สูงกว่า</button>
          <button class="btn btn-primary" id="dup-overwrite">บันทึกทับ</button>
        `
      });
      document.getElementById('dup-cancel').onclick = () => { window.App.closeModal(); resolve('cancel'); };
      document.getElementById('dup-highest').onclick = () => { window.App.closeModal(); resolve('highest'); };
      document.getElementById('dup-overwrite').onclick = () => { window.App.closeModal(); resolve('overwrite'); };
    });
  }

  function showScanPreview(record, overlayCanvas, exam, markersFound) {
    const panel = document.getElementById('scan-result-panel');
    if (!panel) return;
    const labels = window.ExamsModule.getLabels(exam);

    panel.innerHTML = `
      <div class="scan-score-box">
        <div>
          <div style="font-size:0.84rem; opacity:0.9;">
            รหัส: <strong>${escapeHtml(record.studentId || 'ไม่พบ')}</strong> · ชุด ${escapeHtml(record.examSet)}
            ${!markersFound ? '<span class="badge badge-warn" style="margin-left:6px;">ตรวจคร่าวๆ</span>' : ''}
          </div>
          <div class="font-head" style="font-size:1.1rem; font-weight:700; margin-top:2px;">${escapeHtml(record.studentName)}</div>
          <div style="font-size:0.82rem; margin-top:4px;">
            ถูก ${record.correctCount} · ผิด ${record.wrongCount} · ว่าง ${record.blankCount} · ซ้ำ ${record.multiCount}
          </div>
        </div>
        <div style="text-align:right;">
          <div class="scan-score-big">${record.score}/${record.maxScore}</div>
          <div style="font-size:0.85rem; color:var(--gold-soft);">${record.percentage}%</div>
        </div>
      </div>

      <div class="result-canvas-wrap" id="scan-overlay-holder"></div>

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
        <span class="font-head" style="font-size:0.88rem; font-weight:700; color:var(--maroon);">
          ตรวจสอบและแก้ไขด้วยมือ (แตะข้อเพื่อแก้คำตอบ)
        </span>
        <button class="btn btn-outline btn-sm" id="btn-edit-scan-meta"><i class="fa-solid fa-pen"></i> แก้รหัส/ชุด</button>
      </div>

      <div class="review-grid" id="scan-review-grid">
        ${(record.answers || []).map((a) => {
          const picked = (a.selected || []).map((i) => labels[i] ?? i).join('/') || 'ว่าง';
          return `
            <div class="review-chip st-${a.status}" data-rev-q="${a.q}">
              <span><strong>${a.q}.</strong> ${picked}</span>
              ${a.status === 'CORRECT' ? '<i class="fa-solid fa-check"></i>' : a.status === 'WRONG' ? '<i class="fa-solid fa-xmark"></i>' : '<i class="fa-solid fa-circle-exclamation"></i>'}
            </div>
          `;
        }).join('')}
      </div>
    `;

    const holder = document.getElementById('scan-overlay-holder');
    if (holder && overlayCanvas) {
      holder.appendChild(overlayCanvas);
    }

    document.getElementById('btn-edit-scan-meta')?.addEventListener('click', () => openManualMetaModal(record, exam));
    panel.querySelectorAll('[data-rev-q]').forEach((chip) => {
      chip.addEventListener('click', () => openManualAnswerModal(record, exam, Number(chip.dataset.revQ)));
    });
  }

  function openManualMetaModal(record, exam) {
    window.App.openModal({
      title: 'แก้ไขรหัสประจำตัวสอบและชุดข้อสอบ',
      body: `
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">รหัสประจำตัวสอบ</label>
            <input type="text" id="mm-sid" class="form-control" value="${escapeHtml(record.studentId)}">
          </div>
          <div class="form-group">
            <label class="form-label">ชุดข้อสอบ</label>
            <select id="mm-set" class="form-control">
              ${window.APP_CONFIG.SET_LABELS.slice(0, exam.setCount || 2).map((s) => `<option value="${s}" ${record.examSet === s ? 'selected' : ''}>ชุด ${s}</option>`).join('')}
            </select>
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-ghost" data-close-modal>ยกเลิก</button>
        <button class="btn btn-primary" id="btn-save-mm">คำนวณคะแนนใหม่ & บันทึก</button>
      `
    });
    document.getElementById('btn-save-mm')?.addEventListener('click', async () => {
      record.studentId = document.getElementById('mm-sid').value.trim();
      record.examSet = document.getElementById('mm-set').value;
      const stu = window.StudentsModule.findByStudentId(record.studentId);
      record.studentName = stu ? stu.fullName : (record.studentId ? 'ไม่พบในทะเบียน' : 'ไม่พบรหัสสอบ');
      record.school = stu?.school || '';
      record.room = stu?.room || '';
      const rawAns = record.answers.map((a) => ({ q: a.q, selected: a.selected, darkness: a.darkness, lowConfidence: a.lowConfidence }));
      Object.assign(record, window.ExamsModule.computeScore(exam, record.examSet, rawAns));
      record.editedManually = true;
      await window.DB.upsert('results', record);
      window.App.closeModal();
      window.App.toast('อัปเดตและคำนวณคะแนนใหม่เรียบร้อย', 'success');
      showScanPreview(record, null, exam, true);
    });
  }

  function openManualAnswerModal(record, exam, qNum) {
    const labels = window.ExamsModule.getLabels(exam);
    const ans = record.answers[qNum - 1];
    window.App.openModal({
      title: `แก้ไขคำตอบข้อที่ ${qNum}`,
      body: `
        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap; padding:10px 0;">
          <button class="btn btn-ghost" data-pick="-1">เว้นว่าง</button>
          ${labels.map((lbl, ci) => `
            <button class="btn ${(ans.selected || []).includes(ci) ? 'btn-primary' : 'btn-outline'}" data-pick="${ci}">${lbl}</button>
          `).join('')}
        </div>
      `,
      footer: `<button class="btn btn-ghost" data-close-modal>ปิด</button>`
    });
    document.querySelectorAll('[data-pick]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pick = Number(btn.dataset.pick);
        ans.selected = pick < 0 ? [] : [pick];
        ans.lowConfidence = false;
        const rawAns = record.answers.map((a) => ({ q: a.q, selected: a.selected, darkness: a.darkness, lowConfidence: a.lowConfidence }));
        Object.assign(record, window.ExamsModule.computeScore(exam, record.examSet, rawAns));
        record.editedManually = true;
        await window.DB.upsert('results', record);
        window.App.closeModal();
        window.App.toast(`แก้คำตอบข้อ ${qNum} และซิงก์แล้ว`, 'success');
        showScanPreview(record, null, exam, true);
      });
    });
  }

  function render() {
    const container = document.getElementById('page-scanner');
    if (!container) return;

    const exams = window.DB.list('exams');
    if (!selectedExamId && exams.length > 0) selectedExamId = exams[0].id;

    container.innerHTML = `
      ${keyScanMode ? `
        <div class="demo-banner" style="margin-bottom:12px; border-radius:var(--radius-sm); background:#FEE2E2; border-color:#FCA5A5; color:#991B1B;">
          <div><strong><i class="fa-solid fa-key"></i> โหมดสแกนเฉลยจากกระดาษจริง:</strong> ชุดข้อสอบ ${keyScanMode.setLabel}</div>
          <button class="btn btn-ghost btn-sm" id="btn-cancel-keyscan">ยกเลิกโหมดสแกนเฉลย</button>
        </div>
      ` : ''}

      <div class="card" style="margin-bottom:14px;">
        <div class="form-row" style="align-items:end;">
          <div class="form-group">
            <label class="form-label">เลือกชุดข้อสอบที่กำลังตรวจ</label>
            <select id="sc-exam-select" class="form-control">
              ${exams.map((e) => `<option value="${e.id}" ${e.id === selectedExamId ? 'selected' : ''}>${escapeHtml(e.title)} (${e.questionCount} ข้อ)</option>`).join('')}
            </select>
          </div>
          <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
            <label class="form-check">
              <input type="checkbox" id="sc-auto-capture" ${autoCaptureEnabled ? 'checked' : ''}>
              <span>Auto-Capture เมื่อนิ่งครบ 4 มุม</span>
            </label>
            <label class="btn btn-gold btn-sm" style="margin:0;">
              <i class="fa-solid fa-mobile-screen"></i> ถ่ายภาพด่วน
              <input type="file" id="sc-mobile-capture" accept="image/*" capture="environment" class="hidden">
            </label>
          </div>
        </div>
      </div>

      <div class="scanner-layout">
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="camera-stage">
            <video id="scanner-video" autoplay playsinline muted></video>
            <div class="camera-guide" id="camera-guide">
              <div class="guide-corner tl"></div>
              <div class="guide-corner tr"></div>
              <div class="guide-corner bl"></div>
              <div class="guide-corner br"></div>
            </div>
            <div class="camera-status-bar">
              <div class="camera-chip" id="cam-status-chip"><i class="fa-solid fa-camera"></i> กดเปิดกล้องเพื่อเริ่มสแกน</div>
              <button class="cam-tool-btn" id="btn-cam-start" title="เปิด/รีสตาร์ทกล้อง"><i class="fa-solid fa-play"></i></button>
            </div>
            <div class="camera-controls">
              <button class="cam-tool-btn" id="btn-cam-switch" title="สลับกล้องหน้า/หลัง"><i class="fa-solid fa-camera-rotate"></i></button>
              <button class="shutter-btn" id="btn-cam-capture" title="ถ่ายภาพตรวจทันที"><i class="fa-solid fa-camera"></i></button>
              <button class="cam-tool-btn" id="btn-cam-torch" title="เปิด/ปิดแฟลช"><i class="fa-solid fa-bolt"></i></button>
            </div>
          </div>

          <div class="upload-dropzone" id="sc-dropzone">
            <i class="fa-solid fa-cloud-arrow-up" style="font-size:1.8rem; color:var(--maroon);"></i>
            <div class="font-head" style="font-weight:700; color:var(--maroon); margin-top:4px;">
              ลากวางไฟล์ภาพหรือคลิกเพื่ออัปโหลด (รองรับหลายไฟล์พร้อมกัน / Batch Upload)
            </div>
            <div class="form-hint" id="batch-progress-text">รองรับ JPG, PNG จากกล้องมือถือหรือเครื่องสแกนเนอร์</div>
            <input type="file" id="sc-batch-input" accept="image/*" multiple class="hidden">
          </div>
        </div>

        <div class="card">
          <div class="card-header" style="margin-bottom:10px;">
            <h3 class="card-title"><i class="fa-solid fa-square-check"></i> ผลการสแกนล่าสุด</h3>
          </div>
          <div id="scan-result-panel">
            <div class="empty-state">
              <i class="fa-solid fa-qrcode"></i>
              <p>ผลตรวจ ภาพ Overlay สีเขียว/แดง/เหลือง และคะแนนจะแสดงที่นี่ทันทีที่สแกนเสร็จ</p>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('sc-exam-select')?.addEventListener('change', (e) => { selectedExamId = e.target.value; });
    document.getElementById('sc-auto-capture')?.addEventListener('change', (e) => { autoCaptureEnabled = e.target.checked; });
    document.getElementById('btn-cancel-keyscan')?.addEventListener('click', () => { keyScanMode = null; render(); });

    document.getElementById('btn-cam-start')?.addEventListener('click', startCamera);
    document.getElementById('btn-cam-capture')?.addEventListener('click', captureFromVideo);
    document.getElementById('btn-cam-torch')?.addEventListener('click', toggleTorch);
    document.getElementById('btn-cam-switch')?.addEventListener('click', () => {
      facingMode = facingMode === 'environment' ? 'user' : 'environment';
      startCamera();
    });

    document.getElementById('sc-mobile-capture')?.addEventListener('change', (e) => {
      processFiles(e.target.files);
      e.target.value = '';
    });

    const dz = document.getElementById('sc-dropzone');
    const bi = document.getElementById('sc-batch-input');
    dz?.addEventListener('click', () => bi?.click());
    dz?.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz?.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz?.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      processFiles(e.dataTransfer.files);
    });
    bi?.addEventListener('change', (e) => {
      processFiles(e.target.files);
      e.target.value = '';
    });

    // เปิดกล้องอัตโนมัติเมื่อเข้าหน้านี้
    startCamera();
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  return {
    render,
    stopCamera,
    selectExam(id) { selectedExamId = id; keyScanMode = null; },
    startKeyScanMode(examId, setLabel) { keyScanMode = { examId, setLabel }; selectedExamId = examId; }
  };
})();
