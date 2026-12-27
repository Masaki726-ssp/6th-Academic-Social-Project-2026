/* ==========================================================================
   Configuration — OMR สังคมวิชาการครั้งที่ 6
   สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา
   ========================================================================== */

window.APP_CONFIG = {
  APP_NAME: 'OMR สังคมวิชาการครั้งที่ 6',
  APP_SUBTITLE: 'สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา',
  APP_SHORT: 'Academic Society Project 6',
  VERSION: '1.0.0',
  LOGO_PATH: 'assets/logo.png',

  // บัญชีเข้าสู่ระบบเริ่มต้น (เปรียบเทียบด้วยค่า SHA-256 Hash)
  // Username: SA62026 | Password: SA62026
  // หมายเหตุ: หากต้องการความปลอดภัยระดับสูงในการใช้งานจริง แนะนำให้เปลี่ยนไปใช้ Firebase Auth
  AUTH: {
    USERNAME_HASH: 'ef5439340a5fa77f063547ecb479829f2470dece8136e5ae092c4b644907fa32',
    PASSWORD_HASH: 'ef5439340a5fa77f063547ecb479829f2470dece8136e5ae092c4b644907fa32',
    SESSION_KEY: 'omr_sa6_session_v1',
    REMEMBER_DAYS: 14,
    DISPLAY_NAME: 'ผู้ดูแลระบบสังคมวิชาการ 6'
  },

  // ตั้งค่า Firebase Firestore สำหรับซิงก์ข้อมูลข้ามเครื่องแบบ Real-time
  // โปรเจกต์: academic-social-project-2026
  FIREBASE_CONFIG: {
    apiKey: 'AIzaSyCkouFdg5TC07_a1vfnd-3HIwpjA_WVK0o',
    authDomain: 'academic-social-project-2026.firebaseapp.com',
    projectId: 'academic-social-project-2026',
    storageBucket: 'academic-social-project-2026.firebasestorage.app',
    messagingSenderId: '534065406471',
    appId: '1:534065406471:web:0db123f338d132c2a140a2',
    measurementId: 'G-4P0SJ984GF'
  },

  // ชุดตัวเลือกมาตรฐาน
  CHOICE_PRESETS: {
    thai: ['ก', 'ข', 'ค', 'ง', 'จ'],
    eng: ['A', 'B', 'C', 'D', 'E'],
    num: ['1', '2', '3', '4', '5']
  },

  // ชื่อชุดข้อสอบมาตรฐาน
  SET_LABELS: ['A', 'B', 'C', 'D'],

  // คีย์สำหรับ LocalStorage (Offline Queue & Local Cache)
  STORAGE_KEYS: {
    EXAMS: 'omr_sa6_exams',
    TEMPLATES: 'omr_sa6_templates',
    STUDENTS: 'omr_sa6_students',
    RESULTS: 'omr_sa6_results',
    QUEUE: 'omr_sa6_offline_queue',
    DEVICE_ID: 'omr_sa6_device_id'
  },

  // ค่าพารามิเตอร์ OMR เริ่มต้น
  OMR: {
    AUTO_CAPTURE_STABLE_MS: 500,
    DARK_RATIO_MIN: 0.24,
    RELATIVE_DELTA_MIN: 0.11,
    LOW_CONF_MARGIN: 0.06,
    MULTI_RATIO_FACTOR: 0.78
  }
};
