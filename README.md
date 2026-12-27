# ระบบตรวจทานและสแกนกระดาษคำตอบออนไลน์ (OMR Web App)
## โครงการสังคมวิชาการครั้งที่ 6 (Academic Society Project 6)
**สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา**

เว็บแอปพลิเคชันตรวจข้อสอบแบบ Optical Mark Recognition (OMR) สไตล์ ZipGrade / EvalBee / School Bright Grade รองรับการออกแบบกระดาษคำตอบ, พิมพ์และส่งออก PDF, สแกนด้วยกล้องหลังแบบ Real-time (พร้อม Auto-Capture), อัปโหลดหลายไฟล์พร้อมกัน, วิเคราะห์ข้อสอบรายข้อ (Item Analysis) และซิงก์ข้อมูลข้ามเครื่องแบบ Real-time ผ่าน Firebase Firestore

---

## โครงสร้างไฟล์

```text
omr-social-academic-6/
├── index.html          # หน้าหลักของเว็บแอป (SPA) และไลบรารี CDN
├── manifest.json       # การตั้งค่า PWA สำหรับติดตั้งบนมือถือ
├── sw.js               # Service Worker สำหรับโหมดออฟไลน์และแคชไฟล์
├── README.md           # คู่มือการติดตั้งและตั้งค่า
├── assets/
│   └── logo.png        # ไฟล์รูปภาพโลโก้โครงการสังคมวิชาการครั้งที่ 6
├── css/
│   └── styles.css      # ธีมสีแดงเลือดหมู-เหลืองทอง และกฎ @media print
└── js/
    ├── config.js       # ตั้งค่า Firebase Config และค่าเริ่มต้นของระบบ
    ├── auth.js         # ระบบ Login (SA62026 / SA62026) ตรวจสอบผ่าน SHA-256
    ├── db.js           # ระบบซิงก์ Cloud Firestore + Offline Queue + Local Demo
    ├── exams.js        # จัดการชุดข้อสอบ เฉลย Smart Paste และเกณฑ์ให้คะแนน
    ├── designer.js     # ออกแบบกระดาษคำตอบ WYSIWYG + QR Code + Normalized Coords
    ├── omr-engine.js   # อัลกอริทึม OpenCV.js ตรวจจับ 4 มุม Homography & Relative Threshold
    ├── scanner.js      # กล้องสด Auto-Capture, เสียง Beep, Batch Upload & Overlay
    ├── students.js     # จัดการรายชื่อผู้เข้าสอบ นำเข้า CSV/Excel และจับคู่รหัสย้อนหลัง
    ├── reports.js      # รายงานสรุป สถิติ, Item Analysis และการส่งออก Excel/CSV/PDF
    └── app.js          # ตัวจัดการหน้า (Router), State, Custom Modal และ Toast
```

---

## 1. การจัดเตรียมไฟล์โลโก้ (`assets/logo.png`)

1. นำไฟล์รูปภาพโลโก้โครงการสังคมวิชาการครั้งที่ 6 ที่แนบมา วางไว้ในโฟลเดอร์ `assets/` และตั้งชื่อไฟล์ว่า **`logo.png`** (`assets/logo.png`)
2. ระบบจะดึงไฟล์ `assets/logo.png` ไปแสดงอัตโนมัติใน:
   - หน้าเข้าสู่ระบบ (Login Page)
   - แถบนำทางด้านบน/ด้านข้าง (Header / Sidebar) และหน้า Loading
   - Favicon ของเบราว์เซอร์และไอคอน PWA
   - หัวกระดาษคำตอบ (Answer Sheet Header) ที่สั่งพิมพ์และส่งออก PDF
   - หัวรายงานสรุปผลคะแนน (Print/PDF Report และใบแจ้งผลสอบรายบุคคล)

---

## 2. การเข้าสู่ระบบเริ่มต้น (Default Login)

- **Username:** `SA62026`
- **Password:** `SA62026`

> **หมายเหตุเรื่องความปลอดภัยระดับสูง (Production Security):**  
> การตรวจสอบสิทธิ์ปัจจุบันทำงานฝั่ง Client (`js/auth.js`) โดยเปรียบเทียบค่า **SHA-256 Hash** เพื่อความสะดวกในการรันบน GitHub Pages (Static Hosting) หากต้องการยกระดับความปลอดภัยสำหรับการใช้งานจริงที่มีข้อมูลส่วนบุคคลจำนวนมาก แนะนำให้เปิดใช้ **Firebase Authentication** (Email/Password หรือ Google Sign-In) และผูกกับ Firestore Security Rules เช่น `allow read, write: if request.auth != null;`

---

## 3. การตั้งค่าฐานข้อมูลออนไลน์ข้ามเครื่อง (Firebase Firestore)

เพื่อให้ข้อมูลทั้งหมดซิงก์ตรงกันแบบ Real-time ทุกเครื่อง (มือถือ, แท็บเล็ต, คอมพิวเตอร์):

1. ไปที่ [Firebase Console](https://console.firebase.google.com/) และสร้างโปรเจกต์ใหม่
2. ไปที่ **Build → Firestore Database** แล้วกด **Create database** (เลือก Location ที่ใกล้ที่สุด เช่น `asia-southeast1` สิงคโปร์)
3. ไปที่ **Project Settings → General → Your apps** กดเพิ่ม **Web app (`</>`)** แล้วคัดลอกค่า `firebaseConfig`
4. เปิดไฟล์ `js/config.js` และนำค่ามาวางแทนที่ในตัวแปร `FIREBASE_CONFIG`:

```js
FIREBASE_CONFIG: {
  apiKey: "AIzaSy...",
  authDomain: "your-project.firebaseapp.com",
  projectId: "your-project",
  storageBucket: "your-project.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef..."
}
```

5. ตั้งค่า **Firestore Rules** สำหรับการใช้งานภายในโครงการ (ตัวอย่างโหมดใช้งานจริงแบบมี Authentication หรือโหมดทดสอบภายในช่วงวันสอบ):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /exams/{id} { allow read, write: if true; }
    match /templates/{id} { allow read, write: if true; }
    match /students/{id} { allow read, write: if true; }
    match /results/{id} { allow read, write: if true; }
  }
}
```

*(เมื่อยังไม่ได้ใส่ `FIREBASE_CONFIG` ระบบจะแสดงแบนเนอร์แจ้งเตือนและเข้าสู่ **โหมดทดลอง (Local Demo Mode)** ให้อัตโนมัติโดยบันทึกข้อมูลลงเบราว์เซอร์เครื่องนั้น)*

### โครงสร้าง Collections บน Firestore
- `exams` — ชุดข้อสอบ เฉลยแต่ละชุด (A/B/C/D) และกฎการให้คะแนน
- `templates` — แม่แบบกระดาษคำตอบและพิกัดวงกลมแบบ Normalized (`0.0–1.0`)
- `students` — ทะเบียนรายชื่อผู้เข้าสอบ
- `results` — ผลการตรวจรายแผ่น คะแนน คำตอบ และภาพตัวอย่าง (Thumbnail)

---

## 4. การอัปโหลดขึ้น GitHub และเปิดใช้ GitHub Pages

1. สร้าง Repository ใหม่บน GitHub (เช่น `omr-social-academic-6`)
2. อัปโหลดไฟล์และโฟลเดอร์ทั้งหมดในโปรเจกต์ขึ้นไปที่ Branch `main`
3. ไปที่ **Settings → Pages**
4. ในหัวข้อ **Build and deployment → Source** เลือก `Deploy from a branch`
5. เลือก Branch **`main`** และโฟลเดอร์ **`/(root)`** แล้วกด **Save**
6. รอประมาณ 1–2 นาที เว็บแอปจะเปิดใช้งานได้ผ่าน `https://<username>.github.io/omr-social-academic-6/` (รองรับ HTTPS ซึ่งจำเป็นสำหรับการใช้กล้องสด `getUserMedia` บนมือถือและ PWA)

---

## 5. คำแนะนำเพื่อความแม่นยำสูงสุดในการสแกน OMR

- พิมพ์กระดาษคำตอบด้วยเครื่องพิมพ์เลเซอร์หรืออิงค์เจ็ตที่ปรับขนาด **100% (Actual Size / ห้ามย่อ Fit to Page)**
- ใช้ดินสอ **2B** หรือปากกาหมึกสีดำ/น้ำเงินเข้ม ฝนให้เต็มวงกลมและลบให้สะอาดหากต้องการแก้ไข
- ขณะสแกน ควรวางกระดาษบนพื้นผิวสีเข้มหรือเรียบสม่ำเสมอที่มีแสงสว่างเพียงพอ และให้ **จุดมาร์กเกอร์สี่เหลี่ยมสีดำทั้ง 4 มุม** อยู่ในกรอบสีเหลืองของกล้องครบทุกมุม
- หากต้องการติดตั้งเป็นแอปบนมือถือ (PWA): เปิดลิงก์ผ่าน Chrome (Android) เลือก **"เพิ่มลงในหน้าจอหลัก"** หรือ Safari (iOS) กดปุ่มแชร์ → **"เพิ่มไปยังหน้าจอโฮม"**

---

## ลิขสิทธิ์และการพัฒนา
พัฒนาสำหรับ **โครงการสังคมวิชาการครั้งที่ 6** สาขาวิชาสังคมศึกษา คณะครุศาสตร์ มหาวิทยาลัยราชภัฏสวนสุนันทา
