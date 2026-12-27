/* ==========================================================================
   Database & Cloud Sync Module
   - Firebase Firestore Real-time Sync via CDN ES Modules (onSnapshot)
   - Offline Queue & Automatic Flush on Reconnect
   - Local Demo Fallback when Firebase Config is empty
   ========================================================================== */

window.DB = (function () {
  const KEYS = window.APP_CONFIG.STORAGE_KEYS;
  const COLLECTIONS = ['exams', 'templates', 'students', 'results'];

  let mode = 'demo'; // 'cloud' | 'demo'
  let syncState = 'demo'; // 'online' | 'syncing' | 'offline' | 'demo'
  let firestore = null;
  let fbMod = null;
  let unsubs = [];
  const listeners = new Set();

  const cache = {
    exams: [],
    templates: [],
    students: [],
    results: []
  };

  function getDeviceId() {
    let id = localStorage.getItem(KEYS.DEVICE_ID);
    if (!id) {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const prefix = isMobile ? 'MOB' : 'PC';
      id = `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      localStorage.setItem(KEYS.DEVICE_ID, id);
    }
    return id;
  }

  function hasFirebaseConfig() {
    const fc = window.APP_CONFIG.FIREBASE_CONFIG;
    return Boolean(fc && fc.apiKey && fc.projectId && fc.appId);
  }

  function readLocal(key, fallback = []) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeLocal(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn('[DB] localStorage quota warning:', err);
    }
  }

  function emit(event = 'change', detail = {}) {
    listeners.forEach((cb) => {
      try {
        cb(event, detail);
      } catch (e) {
        console.error('[DB listener]', e);
      }
    });
  }

  function setSyncState(next) {
    syncState = next;
    emit('syncState', { syncState, mode, queueLength: getQueue().length });
  }

  function getQueue() {
    return readLocal(KEYS.QUEUE, []);
  }

  function setQueue(q) {
    writeLocal(KEYS.QUEUE, q);
    emit('syncState', { syncState, mode, queueLength: q.length });
  }

  function enqueue(op) {
    const q = getQueue();
    // รวมคำสั่งที่ซ้ำ document เดียวกัน
    const idx = q.findIndex((item) => item.collection === op.collection && item.docId === op.docId);
    if (idx >= 0) {
      q[idx] = { ...op, queuedAt: Date.now() };
    } else {
      q.push({ ...op, queuedAt: Date.now() });
    }
    setQueue(q);
  }

  function loadAllFromLocal() {
    cache.exams = readLocal(KEYS.EXAMS, []);
    cache.templates = readLocal(KEYS.TEMPLATES, []);
    cache.students = readLocal(KEYS.STUDENTS, []);
    cache.results = readLocal(KEYS.RESULTS, []);
  }

  function persistCollection(col) {
    const keyMap = {
      exams: KEYS.EXAMS,
      templates: KEYS.TEMPLATES,
      students: KEYS.STUDENTS,
      results: KEYS.RESULTS
    };
    writeLocal(keyMap[col], cache[col]);
  }

  function genId(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function seedDemoDataIfEmpty() {
    if (cache.templates.length > 0 || cache.exams.length > 0) return;

    const now = new Date().toISOString();
    const tplId = 'tpl_sa6_default_40';
    const examId = 'exam_sa6_demo_01';

    const defaultTemplate = {
      id: tplId,
      name: 'แบบมาตรฐาน สังคมวิชาการ 6 (40 ข้อ 4 ตัวเลือก A4)',
      paperSize: 'a4',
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
      markers: { size: 28, inset: 22 },
      normalizedBubbles: null,
      updatedAt: now
    };

    const keysA = {};
    const keysB = {};
    const patternA = [0, 1, 2, 3, 1, 2, 0, 3, 2, 1];
    const patternB = [2, 3, 0, 1, 3, 0, 2, 1, 0, 3];
    for (let i = 1; i <= 40; i++) {
      keysA[String(i)] = {
        choices: [patternA[(i - 1) % patternA.length]],
        weight: 1,
        bonus: false,
        drop: false
      };
      keysB[String(i)] = {
        choices: [patternB[(i - 1) % patternB.length]],
        weight: 1,
        bonus: false,
        drop: false
      };
    }

    const demoExam = {
      id: examId,
      title: 'แบบทดสอบแข่งขันสังคมศึกษา (ตัวอย่างเริ่มต้น)',
      subject: 'สังคมศึกษา ศาสนา และวัฒนธรรม',
      gradeLevel: 'มัธยมศึกษาตอนปลาย',
      setCount: 2,
      questionCount: 40,
      choiceCount: 4,
      choiceStyle: 'thai',
      scoringRule: {
        pointsPerQuestion: 1,
        negativeMarking: false,
        wrongPenalty: 0.25
      },
      answerKeys: { A: keysA, B: keysB },
      templateId: tplId,
      createdAt: now,
      updatedAt: now
    };

    const demoStudents = [
      { id: 'stu_001', studentId: '00001', fullName: 'นายธนกฤต วงศ์สุวรรณ', school: 'โรงเรียนสวนกุหลาบวิทยาลัย', room: 'ห้อง 1', seatNo: '01', createdAt: now },
      { id: 'stu_002', studentId: '00002', fullName: 'นางสาวพิมพ์ชนก แสงทอง', school: 'โรงเรียนสาธิต มร.สส.', room: 'ห้อง 1', seatNo: '02', createdAt: now },
      { id: 'stu_003', studentId: '00003', fullName: 'นายกิตติพงศ์ เจริญผล', school: 'โรงเรียนสตรีวิทยา', room: 'ห้อง 1', seatNo: '03', createdAt: now },
      { id: 'stu_004', studentId: '00004', fullName: 'นางสาวณัฐนิชา พัฒนกุล', school: 'โรงเรียนสามเสนวิทยาลัย', room: 'ห้อง 2', seatNo: '01', createdAt: now },
      { id: 'stu_005', studentId: '00005', fullName: 'นายภานุวัฒน์ สุขสันต์', school: 'โรงเรียนโยธินบูรณะ', room: 'ห้อง 2', seatNo: '02', createdAt: now }
    ];

    cache.templates = [defaultTemplate];
    cache.exams = [demoExam];
    cache.students = demoStudents;
    cache.results = [];
    COLLECTIONS.forEach(persistCollection);
  }

  async function initCloud() {
    try {
      setSyncState('syncing');
      const [appMod, fsMod] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js')
      ]);

      const app = appMod.getApps().length
        ? appMod.getApps()[0]
        : appMod.initializeApp(window.APP_CONFIG.FIREBASE_CONFIG);

      firestore = fsMod.getFirestore(app);
      fbMod = fsMod;
      mode = 'cloud';

      // ล้าง listener เดิมถ้ามี
      unsubs.forEach((fn) => fn());
      unsubs = [];

      COLLECTIONS.forEach((colName) => {
        const colRef = fbMod.collection(firestore, colName);
        const unsub = fbMod.onSnapshot(
          colRef,
          (snapshot) => {
            const rows = [];
            snapshot.forEach((docSnap) => {
              rows.push({ id: docSnap.id, ...docSnap.data() });
            });
            cache[colName] = rows;
            persistCollection(colName);
            setSyncState(navigator.onLine ? 'online' : 'offline');
            emit('collection', { collection: colName, count: rows.length });
          },
          (error) => {
            console.warn(`[Firestore ${colName}]`, error);
            setSyncState(navigator.onLine ? 'offline' : 'offline');
          }
        );
        unsubs.push(unsub);
      });

      if (navigator.onLine) {
        await flushQueue();
      }
      return true;
    } catch (err) {
      console.error('[DB] Failed to initialize Firebase Cloud:', err);
      mode = 'demo';
      setSyncState('offline');
      return false;
    }
  }

  async function flushQueue() {
    if (mode !== 'cloud' || !firestore || !fbMod || !navigator.onLine) return;
    const queue = getQueue();
    if (queue.length === 0) {
      setSyncState('online');
      return;
    }
    setSyncState('syncing');
    const remaining = [];
    for (const op of queue) {
      try {
        const ref = fbMod.doc(firestore, op.collection, op.docId);
        if (op.type === 'set') {
          await fbMod.setDoc(ref, op.data, { merge: true });
        } else if (op.type === 'delete') {
          await fbMod.deleteDoc(ref);
        }
      } catch (err) {
        console.warn('[DB] Flush retry deferred:', op, err);
        remaining.push(op);
      }
    }
    setQueue(remaining);
    setSyncState(remaining.length === 0 ? 'online' : 'offline');
    if (remaining.length === 0) {
      emit('queueFlushed', { count: queue.length });
    }
  }

  async function init() {
    loadAllFromLocal();
    if (hasFirebaseConfig()) {
      const ok = await initCloud();
      if (!ok) {
        seedDemoDataIfEmpty();
      }
    } else {
      mode = 'demo';
      seedDemoDataIfEmpty();
      setSyncState('demo');
    }

    window.addEventListener('online', () => {
      if (mode === 'cloud') {
        flushQueue();
      } else {
        setSyncState('demo');
      }
    });
    window.addEventListener('offline', () => {
      setSyncState('offline');
    });

    emit('ready', { mode, syncState });
  }

  function list(col) {
    return (cache[col] || []).slice();
  }

  function get(col, id) {
    return (cache[col] || []).find((item) => item.id === id) || null;
  }

  async function upsert(col, data) {
    const now = new Date().toISOString();
    const id = data.id || genId(col.slice(0, 3));
    const record = {
      ...data,
      id,
      createdAt: data.createdAt || now,
      updatedAt: now
    };

    const arr = cache[col] || [];
    const idx = arr.findIndex((item) => item.id === id);
    if (idx >= 0) {
      arr[idx] = record;
    } else {
      arr.unshift(record);
    }
    cache[col] = arr;
    persistCollection(col);
    emit('collection', { collection: col, count: arr.length });

    if (mode === 'cloud' && firestore && fbMod) {
      if (navigator.onLine) {
        try {
          setSyncState('syncing');
          const ref = fbMod.doc(firestore, col, id);
          await fbMod.setDoc(ref, record, { merge: true });
          setSyncState('online');
        } catch (err) {
          console.warn('[DB] Upsert queued offline:', err);
          enqueue({ type: 'set', collection: col, docId: id, data: record });
          setSyncState('offline');
        }
      } else {
        enqueue({ type: 'set', collection: col, docId: id, data: record });
        setSyncState('offline');
      }
    }
    return record;
  }

  async function remove(col, id) {
    cache[col] = (cache[col] || []).filter((item) => item.id !== id);
    persistCollection(col);
    emit('collection', { collection: col, count: cache[col].length });

    if (mode === 'cloud' && firestore && fbMod) {
      if (navigator.onLine) {
        try {
          setSyncState('syncing');
          const ref = fbMod.doc(firestore, col, id);
          await fbMod.deleteDoc(ref);
          setSyncState('online');
        } catch (err) {
          console.warn('[DB] Delete queued offline:', err);
          enqueue({ type: 'delete', collection: col, docId: id });
          setSyncState('offline');
        }
      } else {
        enqueue({ type: 'delete', collection: col, docId: id });
        setSyncState('offline');
      }
    }
    return true;
  }

  function subscribe(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  function getStatus() {
    return {
      mode,
      syncState,
      queueLength: getQueue().length,
      deviceId: getDeviceId(),
      configured: hasFirebaseConfig()
    };
  }

  return {
    init,
    list,
    get,
    upsert,
    remove,
    genId,
    flushQueue,
    subscribe,
    getStatus,
    getDeviceId
  };
})();
