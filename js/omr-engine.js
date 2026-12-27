/* ==========================================================================
   OMR Computer Vision Engine (OpenCV.js + jsQR)
   Pipeline:
   1. Grayscale -> Gaussian Blur -> Adaptive Threshold
   2. Detect 4 Corner Fiducial Markers (square black contours near corners)
   3. Four-Point Perspective Transform (Homography Warp)
   4. QR Code Decode (jsQR) to auto-detect examId / templateId
   5. Sample Darkness / Fill Ratio inside Normalized Bubbles (0.0–1.0)
      using Relative Thresholding against question mean to handle shadows
   6. Render Color-Coded Overlay (Green/Red/Yellow) onto warped image
   ========================================================================== */

window.OMREngine = (function () {
  function isCvReady() {
    return typeof window.cv !== 'undefined' && Boolean(window.cv.Mat);
  }

  function orderFourPoints(pts) {
    // pts: array of 4 {x, y}
    const sorted = pts.slice().sort((a, b) => a.y - b.y);
    const top = sorted.slice(0, 2).sort((a, b) => a.x - b.x);
    const bottom = sorted.slice(2, 4).sort((a, b) => a.x - b.x);
    return {
      tl: top[0],
      tr: top[1],
      bl: bottom[0],
      br: bottom[1]
    };
  }

  function detectMarkersFromCvMat(srcMat) {
    const cv = window.cv;
    const h = srcMat.rows;
    const w = srcMat.cols;
    const areaTotal = w * h;

    const gray = new cv.Mat();
    const blurred = new cv.Mat();
    const thresh = new cv.Mat();
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();

    try {
      cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
      cv.adaptiveThreshold(
        blurred,
        thresh,
        255,
        cv.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv.THRESH_BINARY_INV,
        21,
        10
      );

      cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

      const candidates = [];
      for (let i = 0; i < contours.size(); i++) {
        const cnt = contours.get(i);
        const area = cv.contourArea(cnt);
        if (area < areaTotal * 0.00035 || area > areaTotal * 0.04) {
          cnt.delete();
          continue;
        }
        const rect = cv.boundingRect(cnt);
        const ratio = rect.width / Math.max(1, rect.height);
        const fillRatio = area / Math.max(1, rect.width * rect.height);
        // จุดมาร์กเกอร์สี่เหลี่ยมสีดำ: สัดส่วนใกล้ 1:1 และความเต็มพื้นที่สูง
        if (ratio >= 0.65 && ratio <= 1.5 && fillRatio >= 0.62) {
          candidates.push({
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2,
            area,
            w: rect.width,
            h: rect.height
          });
        }
        cnt.delete();
      }

      if (candidates.length < 4) return null;

      // คัดเลือกจุดที่ใกล้แต่ละมุมมากที่สุด (TL, TR, BL, BR)
      const pickCorner = (tx, ty) => {
        let best = null;
        let bestDist = Infinity;
        for (const c of candidates) {
          const d = Math.hypot(c.x - tx, c.y - ty);
          if (d < bestDist) {
            bestDist = d;
            best = c;
          }
        }
        return best;
      };

      const tl = pickCorner(0, 0);
      const tr = pickCorner(w, 0);
      const bl = pickCorner(0, h);
      const br = pickCorner(w, h);

      const unique = new Set([tl, tr, bl, br]);
      if (unique.size < 4) return null;

      // ตรวจสอบว่ากรอบที่จับได้มีพื้นที่ครอบคลุมเพียงพอ
      const quadW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
      const quadH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
      if (quadW < w * 0.35 || quadH < h * 0.35) return null;

      return orderFourPoints([tl, tr, bl, br]);
    } finally {
      gray.delete();
      blurred.delete();
      thresh.delete();
      contours.delete();
      hierarchy.delete();
    }
  }

  function detectCornersQuick(sourceCanvas) {
    if (!isCvReady()) return null;
    const cv = window.cv;
    const scale = Math.min(1, 640 / Math.max(sourceCanvas.width, sourceCanvas.height));
    const sw = Math.max(1, Math.round(sourceCanvas.width * scale));
    const sh = Math.max(1, Math.round(sourceCanvas.height * scale));
    const tmp = document.createElement('canvas');
    tmp.width = sw;
    tmp.height = sh;
    tmp.getContext('2d').drawImage(sourceCanvas, 0, 0, sw, sh);
    const mat = cv.imread(tmp);
    try {
      const markers = detectMarkersFromCvMat(mat);
      if (!markers) return null;
      return {
        tl: { x: markers.tl.x / scale, y: markers.tl.y / scale },
        tr: { x: markers.tr.x / scale, y: markers.tr.y / scale },
        bl: { x: markers.bl.x / scale, y: markers.bl.y / scale },
        br: { x: markers.br.x / scale, y: markers.br.y / scale }
      };
    } finally {
      mat.delete();
    }
  }

  function warpWithOpenCv(sourceCanvas, markers, outW, outH) {
    const cv = window.cv;
    const src = cv.imread(sourceCanvas);
    const dst = new cv.Mat();
    const srcCoords = cv.matFromArray(4, 1, cv.CV_32FC2, [
      markers.tl.x, markers.tl.y,
      markers.tr.x, markers.tr.y,
      markers.br.x, markers.br.y,
      markers.bl.x, markers.bl.y
    ]);
    const dstCoords = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0,
      outW - 1, 0,
      outW - 1, outH - 1,
      0, outH - 1
    ]);
    const M = cv.getPerspectiveTransform(srcCoords, dstCoords);
    try {
      cv.warpPerspective(src, dst, M, new cv.Size(outW, outH), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      cv.imshow(outCanvas, dst);
      return outCanvas;
    } finally {
      src.delete();
      dst.delete();
      srcCoords.delete();
      dstCoords.delete();
      M.delete();
    }
  }

  function tryDecodeQr(canvas) {
    if (!window.jsQR) return null;
    try {
      const ctx = canvas.getContext('2d');
      // ค้นหาบริเวณมุมขวาบนก่อน (รวดเร็ว) แล้วค่อยทั้งภาพ
      const regions = [
        { x: Math.floor(canvas.width * 0.65), y: 0, w: Math.floor(canvas.width * 0.35), h: Math.floor(canvas.height * 0.25) },
        { x: 0, y: 0, w: canvas.width, h: canvas.height }
      ];
      for (const reg of regions) {
        if (reg.w <= 0 || reg.h <= 0) continue;
        const imgData = ctx.getImageData(reg.x, reg.y, reg.w, reg.h);
        const code = window.jsQR(imgData.data, reg.w, reg.h, { inversionAttempts: 'dontInvert' });
        if (code && code.data) {
          try {
            return JSON.parse(code.data);
          } catch {
            return { raw: code.data };
          }
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function sampleBubbleDarkness(grayData, width, height, cx, cy, r) {
    const innerR = Math.max(2, r * 0.72);
    const x0 = Math.max(0, Math.floor(cx - innerR));
    const x1 = Math.min(width - 1, Math.ceil(cx + innerR));
    const y0 = Math.max(0, Math.floor(cy - innerR));
    const y1 = Math.min(height - 1, Math.ceil(cy + innerR));

    let sumDark = 0;
    let count = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= innerR * innerR) {
          const lum = grayData[y * width + x]; // 0 = black, 255 = white
          sumDark += (255 - lum) / 255;
          count++;
        }
      }
    }
    return count > 0 ? sumDark / count : 0;
  }

  function classifyGroup(darknessArr, cfg) {
    const minDark = cfg.DARK_RATIO_MIN ?? 0.24;
    const minDelta = cfg.RELATIVE_DELTA_MIN ?? 0.11;
    const lowMargin = cfg.LOW_CONF_MARGIN ?? 0.06;
    const multiFactor = cfg.MULTI_RATIO_FACTOR ?? 0.78;

    const mean = darknessArr.reduce((a, b) => a + b, 0) / Math.max(1, darknessArr.length);
    const sorted = darknessArr.map((d, i) => ({ d, i })).sort((a, b) => b.d - a.d);
    const top = sorted[0];
    const second = sorted[1] || { d: 0, i: -1 };
    const baseline = sorted.slice(1).reduce((a, b) => a + b.d, 0) / Math.max(1, sorted.length - 1);

    // ใช้ Relative Threshold เทียบกับค่าเฉลี่ยช่องอื่นในข้อเดียวกัน
    const relStrength = top.d - baseline;
    const isMarked = (d) => d >= minDark && (d - Math.min(mean, baseline)) >= minDelta;

    const selected = [];
    for (let i = 0; i < darknessArr.length; i++) {
      if (isMarked(darknessArr[i]) && (darknessArr[i] >= top.d * multiFactor || darknessArr[i] - baseline >= minDelta * 1.4)) {
        selected.push(i);
      }
    }

    let lowConfidence = false;
    if (selected.length === 1 && relStrength < minDelta + lowMargin) lowConfidence = true;
    if (selected.length === 0 && top.d >= minDark - lowMargin && relStrength >= minDelta * 0.65) lowConfidence = true;
    if (selected.length > 1) lowConfidence = true;

    return { selected: selected.sort((a, b) => a - b), darkness: darknessArr, lowConfidence };
  }

  function buildGrayscaleBuffer(canvas) {
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    const gray = new Float32Array(canvas.width * canvas.height);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      gray[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    return gray;
  }

  function processImage(sourceCanvas, template, opts = {}) {
    const layout = window.DesignerModule.getNormalizedLayout(template);
    const frameRatio = layout.frameRatio || 0.707;
    const outW = 900;
    const outH = Math.round(outW / frameRatio);

    let markersFound = false;
    let warpedCanvas = null;

    // 1. พยายามถอดรหัส QR Code ก่อนบนภาพต้นฉบับ
    const qrOriginal = tryDecodeQr(sourceCanvas);

    // 2. ตรวจจับมุม 4 จุดและทำ Homography Perspective Transform
    if (isCvReady()) {
      const cv = window.cv;
      const srcMat = cv.imread(sourceCanvas);
      let markers = null;
      try {
        markers = detectMarkersFromCvMat(srcMat);
      } finally {
        srcMat.delete();
      }
      if (markers) {
        markersFound = true;
        warpedCanvas = warpWithOpenCv(sourceCanvas, markers, outW, outH);
      }
    }

    // Fallback กรณีไม่พบมาร์กเกอร์ครบ 4 จุด (เช่น ภาพที่ครอปมาแล้ว หรือ OpenCV กำลังโหลด)
    if (!warpedCanvas) {
      warpedCanvas = document.createElement('canvas');
      warpedCanvas.width = outW;
      warpedCanvas.height = outH;
      warpedCanvas.getContext('2d').drawImage(sourceCanvas, 0, 0, outW, outH);
    }

    // ลองอ่าน QR บนภาพที่ Warp แบนตรงแล้วอีกครั้ง
    const qrData = qrOriginal || tryDecodeQr(warpedCanvas);

    // 3. คำนวณค่าความเข้ม (Grayscale Darkness) ในทุกวงกลมตามพิกัด Normalized
    const gray = buildGrayscaleBuffer(warpedCanvas);
    const omrCfg = window.APP_CONFIG.OMR;

    // อ่านรหัสประจำตัวสอบ (Student ID)
    let studentId = '';
    const idDigits = layout.studentId || [];
    idDigits.forEach((col) => {
      const vals = col.map((b) => sampleBubbleDarkness(gray, outW, outH, b.x * outW, b.y * outH, b.r * outW));
      const res = classifyGroup(vals, { ...omrCfg, DARK_RATIO_MIN: 0.22, RELATIVE_DELTA_MIN: 0.09 });
      if (res.selected.length === 1) {
        studentId += String(col[res.selected[0]].digit);
      } else {
        studentId += '?';
      }
    });
    if (/^\?+$/.test(studentId)) studentId = '';

    // อ่านชุดข้อสอบ (Exam Set)
    let examSet = 'A';
    const setBubbles = layout.examSet || [];
    if (setBubbles.length > 0) {
      const vals = setBubbles.map((b) => sampleBubbleDarkness(gray, outW, outH, b.x * outW, b.y * outH, b.r * outW));
      const res = classifyGroup(vals, { ...omrCfg, DARK_RATIO_MIN: 0.22, RELATIVE_DELTA_MIN: 0.09 });
      if (res.selected.length === 1) {
        examSet = setBubbles[res.selected[0]].set;
      }
    }

    // อ่านคำตอบทุกข้อ
    const rawAnswers = [];
    (layout.questions || []).forEach((qItem) => {
      const vals = qItem.bubbles.map((b) => sampleBubbleDarkness(gray, outW, outH, b.x * outW, b.y * outH, b.r * outW));
      const res = classifyGroup(vals, omrCfg);
      rawAnswers.push({
        q: qItem.q,
        selected: res.selected,
        darkness: res.darkness.map((v) => Number(v.toFixed(3))),
        lowConfidence: res.lowConfidence
      });
    });

    return {
      markersFound,
      qrData,
      warpedCanvas,
      layout,
      studentId,
      examSet,
      rawAnswers,
      usedOpenCv: isCvReady()
    };
  }

  function drawOverlay(warpedCanvas, layout, gradedAnswers) {
    const out = document.createElement('canvas');
    out.width = warpedCanvas.width;
    out.height = warpedCanvas.height;
    const ctx = out.getContext('2d');
    ctx.drawImage(warpedCanvas, 0, 0);

    const W = out.width;
    const H = out.height;

    (layout.questions || []).forEach((qItem, idx) => {
      const g = gradedAnswers && gradedAnswers[idx];
      if (!g) return;
      const keyChoices = g.key || [];
      const selected = g.selected || [];

      qItem.bubbles.forEach((b) => {
        const cx = b.x * W;
        const cy = b.y * H;
        const r = Math.max(5, b.r * W * 1.18);

        if (g.status === 'CORRECT' && selected.includes(b.ci)) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.strokeStyle = '#16A34A';
          ctx.lineWidth = 3.5;
          ctx.fillStyle = 'rgba(22, 163, 74, 0.22)';
          ctx.fill();
          ctx.stroke();
        } else if (g.status === 'WRONG') {
          if (selected.includes(b.ci)) {
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.strokeStyle = '#DC2626';
            ctx.lineWidth = 3.5;
            ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
            ctx.fill();
            ctx.stroke();
            // กากบาท
            ctx.beginPath();
            ctx.moveTo(cx - r * 0.45, cy - r * 0.45);
            ctx.lineTo(cx + r * 0.45, cy + r * 0.45);
            ctx.moveTo(cx + r * 0.45, cy - r * 0.45);
            ctx.lineTo(cx - r * 0.45, cy + r * 0.45);
            ctx.stroke();
          }
          if (keyChoices.includes(b.ci)) {
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.strokeStyle = '#16A34A';
            ctx.lineWidth = 3;
            ctx.stroke();
          }
        } else if (g.status === 'BLANK' || g.status === 'MULTIPLE') {
          if (selected.includes(b.ci) || keyChoices.includes(b.ci)) {
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.strokeStyle = '#F59E0B';
            ctx.lineWidth = 3;
            ctx.fillStyle = 'rgba(245, 158, 11, 0.20)';
            ctx.fill();
            ctx.stroke();
          }
        }
      });
    });

    return out;
  }

  function makeThumbnailDataUrl(canvas, maxW = 360) {
    const scale = Math.min(1, maxW / canvas.width);
    const t = document.createElement('canvas');
    t.width = Math.round(canvas.width * scale);
    t.height = Math.round(canvas.height * scale);
    t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
    return t.toDataURL('image/jpeg', 0.65);
  }

  return {
    isCvReady,
    detectCornersQuick,
    processImage,
    drawOverlay,
    makeThumbnailDataUrl
  };
})();
