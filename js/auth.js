/* ==========================================================================
   Authentication Module — SHA-256 Verification & Session Guard
   ========================================================================== */

window.Auth = (function () {
  const cfg = window.APP_CONFIG.AUTH;

  async function sha256Hex(text) {
    const str = String(text || '');
    if (window.crypto && window.crypto.subtle) {
      const buf = new TextEncoder().encode(str);
      const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    // Pure JS fallback (กรณีเปิดไฟล์ผ่าน http:// ที่ไม่ใช่ localhost)
    return fallbackSha256(str);
  }

  function fallbackSha256(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function readSession() {
    try {
      const raw =
        sessionStorage.getItem(cfg.SESSION_KEY) ||
        localStorage.getItem(cfg.SESSION_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.user || !data.expiresAt) return null;
      if (Date.now() > data.expiresAt) {
        clearSession();
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  function saveSession(username, rememberMe) {
    const ttl = rememberMe
      ? cfg.REMEMBER_DAYS * 24 * 60 * 60 * 1000
      : 12 * 60 * 60 * 1000;
    const payload = {
      user: username,
      displayName: cfg.DISPLAY_NAME,
      loginAt: Date.now(),
      expiresAt: Date.now() + ttl,
      rememberMe: Boolean(rememberMe)
    };
    const serialized = JSON.stringify(payload);
    sessionStorage.setItem(cfg.SESSION_KEY, serialized);
    if (rememberMe) {
      localStorage.setItem(cfg.SESSION_KEY, serialized);
    } else {
      localStorage.removeItem(cfg.SESSION_KEY);
    }
    return payload;
  }

  function clearSession() {
    sessionStorage.removeItem(cfg.SESSION_KEY);
    localStorage.removeItem(cfg.SESSION_KEY);
  }

  function isAuthenticated() {
    return readSession() !== null;
  }

  async function login(username, password, rememberMe) {
    const u = String(username || '').trim();
    const p = String(password || '').trim();
    if (!u || !p) {
      return { ok: false, error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน' };
    }
    const [uHash, pHash] = await Promise.all([sha256Hex(u), sha256Hex(p)]);
    if (uHash === cfg.USERNAME_HASH && pHash === cfg.PASSWORD_HASH) {
      const session = saveSession(u, rememberMe);
      return { ok: true, session };
    }
    return {
      ok: false,
      error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง'
    };
  }

  function logout() {
    clearSession();
  }

  return {
    isAuthenticated,
    getSession: readSession,
    login,
    logout,
    sha256Hex
  };
})();
