/* ==========================================================================
   Main Application Router, Dashboard, State, Custom Modal & Toast
   (Zero alert(), confirm(), or prompt() calls)
   ========================================================================== */

window.App = (function () {
  let currentRoute = 'dashboard';
  let dashChart = null;

  const TITLES = {
    dashboard: 'แดชบอร์ดภาพรวม',
    exams: 'ชุดข้อสอบและเฉลย',
    designer: 'ออกแบบกระดาษคำตอบ OMR',
    scanner: 'สแกนตรวจกระดาษคำตอบ',
    students: 'รายชื่อผู้เข้าสอบ',
    reports: 'รายงานและวิเคราะห์ข้อสอบ'
  };

  function toast(message, type = 'info', ms = 3400) {
    const host = document.getElementById('toast-container');
    if (!host) return;
    const iconMap = {
      success: 'fa-circle-check',
      error: 'fa-circle-xmark',
      warning: 'fa-triangle-exclamation',
      info: 'fa-circle-info'
    };
    const colorMap = {
      success: 'var(--ok)',
      error: 'var(--bad)',
      warning: 'var(--warn)',
      info: 'var(--maroon)'
    };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `
      <i class="fa-solid ${iconMap[type] || iconMap.info}" style="color:${colorMap[type] || colorMap.info}; font-size:1.1rem; margin-top:2px;"></i>
      <div style="flex:1;">${escapeHtml(message)}</div>
    `;
    host.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, ms);
  }

  function openModal({ title, body, footer = '', size = '' }) {
    closeModal();
    const host = document.getElementById('modal-root');
    if (!host) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box ${size}" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${escapeHtml(title)}</h3>
          <button class="btn btn-ghost btn-sm icon-btn" data-close-modal aria-label="ปิด"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
      </div>
    `;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close-modal]')) {
        closeModal();
      }
    });
    host.appendChild(backdrop);
  }

  function closeModal() {
    const host = document.getElementById('modal-root');
    if (host) host.innerHTML = '';
  }

  function confirmModal({ title = 'ยืนยันรายการ', message = '', confirmText = 'ยืนยัน', cancelText = 'ยกเลิก', danger = false }) {
    return new Promise((resolve) => {
      openModal({
        title,
        body: `<p style="margin:0; font-size:0.96rem;">${escapeHtml(message)}</p>`,
        footer: `
          <button class="btn btn-ghost" id="cf-cancel">${escapeHtml(cancelText)}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cf-ok">${escapeHtml(confirmText)}</button>
        `
      });
      document.getElementById('cf-cancel').onclick = () => { closeModal(); resolve(false); };
      document.getElementById('cf-ok').onclick = () => { closeModal(); resolve(true); };
    });
  }

  function updateSyncIndicator() {
    const st = window.DB.getStatus();
    const dot = document.getElementById('sync-dot');
    const text = document.getElementById('sync-text');
    const banner = document.getElementById('demo-banner');
    if (!dot || !text) return;

    dot.className = `sync-dot ${st.syncState}`;
    if (st.syncState === 'online') {
      text.textContent = 'ออนไลน์/ซิงก์แล้ว';
    } else if (st.syncState === 'syncing') {
      text.textContent = 'กำลังซิงก์...';
    } else if (st.syncState === 'offline') {
      text.textContent = st.queueLength > 0 ? `ออฟไลน์ (รอซิงก์ ${st.queueLength})` : 'ออฟไลน์';
    } else {
      text.textContent = 'โหมด Local Demo';
    }

    if (banner) {
      banner.classList.toggle('hidden', st.mode === 'cloud');
    }
  }

  function navigate(route) {
    if (!window.Auth.isAuthenticated()) {
      showLogin();
      return;
    }
    if (!TITLES[route]) route = 'dashboard';

    if (currentRoute === 'scanner' && route !== 'scanner') {
      window.ScannerModule.stopCamera();
    }

    currentRoute = route;
    document.querySelectorAll('.page-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `page-${route}`);
    });
    document.querySelectorAll('[data-route]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.route === route);
    });
    const topTitle = document.getElementById('topbar-title');
    if (topTitle) topTitle.textContent = TITLES[route];

    renderCurrentPage();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderCurrentPage() {
    if (currentRoute === 'dashboard') renderDashboard();
    else if (currentRoute === 'exams') window.ExamsModule.render();
    else if (currentRoute === 'designer') window.DesignerModule.render();
    else if (currentRoute === 'scanner') window.ScannerModule.render();
    else if (currentRoute === 'students') window.StudentsModule.render();
    else if (currentRoute === 'reports') window.ReportsModule.render();
  }

  function renderDashboard() {
    const container = document.getElementById('page-dashboard');
    if (!container) return;

    const exams = window.DB.list('exams');
    const results = window.DB.list('results');
    const students = window.DB.list('students');
    const st = window.DB.getStatus();

    const pcts = results.map((r) => Number(r.percentage) || 0);
    const avgPct = pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : 0;
    const maxScore = results.length ? Math.max(...results.map((r) => Number(r.score) || 0)) : 0;
    const minScore = results.length ? Math.min(...results.map((r) => Number(r.score) || 0)) : 0;

    const recent = results
      .slice()
      .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
      .slice(0, 6);

    container.innerHTML = `
      <div class="quick-actions">
        <button class="btn btn-primary" data-quick="exams"><i class="fa-solid fa-plus"></i> สร้าง/จัดการชุดข้อสอบ</button>
        <button class="btn btn-outline" data-quick="designer"><i class="fa-solid fa-ruler-combined"></i> ออกแบบกระดาษคำตอบ</button>
        <button class="btn btn-gold" data-quick="scanner"><i class="fa-solid fa-camera"></i> เริ่มสแกนตรวจทันที</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div>
            <div class="kpi-label">ชุดข้อสอบทั้งหมด</div>
            <div class="kpi-value">${exams.length}</div>
            <div class="kpi-sub">ทะเบียนผู้เข้าสอบ ${students.length} คน</div>
          </div>
          <div class="kpi-icon"><i class="fa-solid fa-file-signature"></i></div>
        </div>
        <div class="kpi-card gold">
          <div>
            <div class="kpi-label">กระดาษที่ตรวจแล้ว</div>
            <div class="kpi-value">${results.length}</div>
            <div class="kpi-sub">ซิงก์อัตโนมัติข้ามเครื่อง</div>
          </div>
          <div class="kpi-icon"><i class="fa-solid fa-square-check"></i></div>
        </div>
        <div class="kpi-card ok">
          <div>
            <div class="kpi-label">คะแนนเฉลี่ยรวม</div>
            <div class="kpi-value">${avgPct}%</div>
            <div class="kpi-sub">สูงสุด ${maxScore} · ต่ำสุด ${minScore}</div>
          </div>
          <div class="kpi-icon"><i class="fa-solid fa-chart-line"></i></div>
        </div>
        <div class="kpi-card">
          <div>
            <div class="kpi-label">สถานะการเชื่อมต่อ</div>
            <div class="kpi-value" style="font-size:1.15rem;">
              ${st.syncState === 'online' ? 'ออนไลน์ / Real-time' : st.syncState === 'demo' ? 'Local Demo' : 'ออฟไลน์'}
            </div>
            <div class="kpi-sub">Device: ${st.deviceId}</div>
          </div>
          <div class="kpi-icon"><i class="fa-solid fa-cloud"></i></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-chart-bar"></i> การกระจายช่วงคะแนนรวม (%)</h3>
          </div>
          <div style="height:260px; position:relative;">
            <canvas id="dash-dist-canvas"></canvas>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-clock-rotate-left"></i> รายการสแกนล่าสุด (Real-time)</h3>
            <button class="btn btn-ghost btn-sm" data-quick="reports">ดูทั้งหมด</button>
          </div>
          ${recent.length === 0 ? `
            <div class="empty-state" style="padding:26px 10px;">
              <i class="fa-solid fa-qrcode"></i>
              <p>ยังไม่มีรายการสแกน กด "เริ่มสแกนตรวจทันที" เพื่อทดสอบระบบ</p>
            </div>
          ` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr><th>รหัส / ชื่อ</th><th class="text-center">ชุด</th><th class="text-right">คะแนน</th><th class="text-right">%</th></tr>
                </thead>
                <tbody>
                  ${recent.map((r) => `
                    <tr>
                      <td><strong>${escapeHtml(r.studentId || '-')}</strong><div style="font-size:0.78rem; color:var(--text-light);">${escapeHtml(r.studentName)}</div></td>
                      <td class="text-center"><span class="badge badge-maroon">${escapeHtml(r.examSet)}</span></td>
                      <td class="text-right font-head" style="color:var(--maroon);"><strong>${r.score}/${r.maxScore}</strong></td>
                      <td class="text-right">${r.percentage}%</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>
    `;

    container.querySelectorAll('[data-quick]').forEach((b) => {
      b.addEventListener('click', () => navigate(b.dataset.quick));
    });

    const canvas = document.getElementById('dash-dist-canvas');
    if (canvas && window.Chart) {
      if (dashChart) dashChart.destroy();
      const counts = [0, 0, 0, 0, 0];
      pcts.forEach((p) => {
        if (p < 20) counts[0]++;
        else if (p < 40) counts[1]++;
        else if (p < 60) counts[2]++;
        else if (p < 80) counts[3]++;
        else counts[4]++;
      });
      dashChart = new window.Chart(canvas, {
        type: 'bar',
        data: {
          labels: ['0–19%', '20–39%', '40–59%', '60–79%', '80–100%'],
          datasets: [{
            label: 'จำนวนแผ่น',
            data: counts,
            backgroundColor: ['#DC2626', '#F59E0B', '#FACC15', '#990020', '#7B0018'],
            borderRadius: 6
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
  }

  function showLogin() {
    window.ScannerModule?.stopCamera();
    document.getElementById('login-view')?.classList.remove('hidden');
    document.getElementById('app-shell')?.classList.add('hidden');
  }

  function showApp() {
    document.getElementById('login-view')?.classList.add('hidden');
    document.getElementById('app-shell')?.classList.remove('hidden');
    const sess = window.Auth.getSession();
    const userLabel = document.getElementById('sidebar-username');
    if (userLabel && sess) userLabel.textContent = sess.user;
    updateSyncIndicator();
    navigate('dashboard');
  }

  function bindLogin() {
    const form = document.getElementById('login-form');
    const errBox = document.getElementById('login-error');
    const passInput = document.getElementById('login-password');
    const toggleBtn = document.getElementById('login-toggle-pass');

    toggleBtn?.addEventListener('click', () => {
      const isPass = passInput.type === 'password';
      passInput.type = isPass ? 'text' : 'password';
      toggleBtn.innerHTML = isPass ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
    });

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox?.classList.add('hidden');
      const u = document.getElementById('login-username').value;
      const p = passInput.value;
      const remember = document.getElementById('login-remember').checked;

      const res = await window.Auth.login(u, p, remember);
      if (res.ok) {
        toast('เข้าสู่ระบบสำเร็จ ยินดีต้อนรับ', 'success');
        showApp();
      } else {
        if (errBox) {
          errBox.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> ${escapeHtml(res.error)}`;
          errBox.classList.remove('hidden');
        }
      }
    });
  }

  function bindShell() {
    document.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.route));
    });

    const handleLogout = async () => {
      const ok = await confirmModal({
        title: 'ออกจากระบบ',
        message: 'ต้องการออกจากระบบ OMR สังคมวิชาการครั้งที่ 6 หรือไม่?',
        confirmText: 'ออกจากระบบ'
      });
      if (ok) {
        window.Auth.logout();
        showLogin();
      }
    };
    document.getElementById('btn-logout')?.addEventListener('click', handleLogout);
    document.getElementById('btn-logout-top')?.addEventListener('click', handleLogout);

    document.getElementById('sync-pill')?.addEventListener('click', () => {
      const st = window.DB.getStatus();
      openModal({
        title: 'สถานะการเชื่อมต่อฐานข้อมูล (Cloud Sync)',
        body: `
          <div style="display:flex; flex-direction:column; gap:8px; font-size:0.92rem;">
            <div><strong>โหมดการทำงาน:</strong> ${st.mode === 'cloud' ? 'Firebase Firestore (Real-time Cloud Sync)' : 'Local Demo Mode (บันทึกเฉพาะเครื่องนี้)'}</div>
            <div><strong>สถานะ:</strong> ${st.syncState}</div>
            <div><strong>รหัสอุปกรณ์นี้:</strong> <code>${st.deviceId}</code></div>
            <div><strong>คิวรอซิงก์ออฟไลน์:</strong> ${st.queueLength} รายการ</div>
            ${st.mode !== 'cloud' ? `<div style="margin-top:8px; padding:10px; background:var(--gold-soft); border-radius:8px; color:#713F12;">ต้องการเชื่อมหลายเครื่องแบบ Real-time ให้เปิดไฟล์ <code>js/config.js</code> และใส่ค่า <code>FIREBASE_CONFIG</code> จาก Firebase Console</div>` : ''}
          </div>
        `,
        footer: `
          ${st.mode === 'cloud' ? '<button class="btn btn-outline" id="btn-force-sync"><i class="fa-solid fa-rotate"></i> ซิงก์คิวตอนนี้</button>' : ''}
          <button class="btn btn-primary" data-close-modal>ตกลง</button>
        `
      });
      document.getElementById('btn-force-sync')?.addEventListener('click', async () => {
        await window.DB.flushQueue();
        closeModal();
        toast('สั่งซิงก์ข้อมูลคิวออฟไลน์แล้ว', 'info');
      });
    });

    document.getElementById('btn-demo-info')?.addEventListener('click', () => {
      document.getElementById('sync-pill')?.click();
    });
  }

  async function init() {
    bindLogin();
    bindShell();

    window.DB.subscribe((event) => {
      updateSyncIndicator();
      if (event === 'collection' && window.Auth.isAuthenticated()) {
        if (currentRoute === 'dashboard') renderDashboard();
        if (currentRoute === 'reports') window.ReportsModule.render();
      }
      if (event === 'queueFlushed') {
        toast('อัปโหลดข้อมูลที่ค้างออฟไลน์ขึ้น Cloud เรียบร้อยแล้ว', 'success');
      }
    });

    await window.DB.init();

    // Register Service Worker for PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const loader = document.getElementById('loading-screen');
    setTimeout(() => loader?.classList.add('fade-out'), 350);

    if (window.Auth.isAuthenticated()) {
      showApp();
    } else {
      showLogin();
    }
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  return {
    init,
    navigate,
    toast,
    openModal,
    closeModal,
    confirmModal
  };
})();

document.addEventListener('DOMContentLoaded', () => window.App.init());
