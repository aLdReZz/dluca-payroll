const functions = require("firebase-functions");
const admin = require("firebase-admin");
const nodemailer = require("nodemailer");
const cors = require("cors");
const chromium = require("@sparticuz/chromium");
const puppeteer = require("puppeteer-core");

admin.initializeApp();

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD;

let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
    });
  }
  return transporter;
}

async function generatePdf(html) {
  const browser = await puppeteer.launch({
    args: chromium.args,
    defaultViewport: { width: 800, height: 600 },
    executablePath: await chromium.executablePath(),
    headless: true,
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 });
    const pdf = await page.pdf({ format: "A4", printBackground: true, margin: { top: "16mm", bottom: "16mm", left: "16mm", right: "16mm" } });
    return pdf;
  } finally {
    await browser.close();
  }
}

const corsHandler = cors({ origin: true });

exports.sendPayslip = functions
  .runWith({ secrets: ["GMAIL_USER", "GMAIL_APP_PASSWORD"], timeoutSeconds: 60, memory: "1GB" })
  .https.onRequest((req, res) => {
    corsHandler(req, res, async () => {
      if (req.method !== "POST") {
        res.status(405).json({ error: "Method not allowed" });
        return;
      }

      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }
      try {
        await admin.auth().verifyIdToken(authHeader.split(" ")[1]);
      } catch {
        res.status(401).json({ error: "Invalid token" });
        return;
      }

      const { to, subject, html, employeeName, periodLabel } = req.body;
      if (!to || !subject || !html) {
        res.status(400).json({ error: "Missing required fields: to, subject, html" });
        return;
      }

      try {
        const pdfBuffer = await generatePdf(html);
        const name = employeeName || "employee";
        const period = periodLabel || "this period";
        await getTransporter().sendMail({
          from: `"D'Luca Payroll" <${GMAIL_USER}>`,
          to,
          subject,
          text: `Dear ${name},\n\nYour payslip for ${period} is attached as a PDF.\n\nThank you,\nD'Luca Bistro X Cafe`,
          attachments: [{ filename: `Payslip-${subject.replace(/^Payslip - /, "").replace(/ - /g, "-")}.pdf`, content: pdfBuffer }],
        });
        res.json({ success: true });
      } catch (err) {
        functions.logger.error("Failed to send payslip", err);
        res.status(500).json({ error: "Failed to send email" });
      }
    });
  });

// â”€â”€â”€ Register FCM token (stores via Admin SDK, bypasses rules) â”€â”€â”€
exports.registerFcmToken = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Must be signed in");
  }
  const { token } = data;
  if (!token) {
    throw new functions.https.HttpsError("invalid-argument", "token is required");
  }
  await admin.firestore().collection("fcm_tokens").doc(token).set({
    uid: context.auth.uid,
    email: context.auth.token.email || "",
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    platform: "web",
  });
  return { success: true };
});

// â”€â”€â”€ Send push notification (callable by any authenticated user) â”€â”€â”€
exports.sendPushNotification = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Must be signed in");
  }

  const { targetUids, targetEmails, targetRole, title, body, tag } = data;
  if (!title || !body) {
    throw new functions.https.HttpsError("invalid-argument", "title and body are required");
  }

  const db = admin.firestore();
  let tokens = [];

  if (targetUids && targetUids.length > 0) {
    for (const batch of chunkArray(targetUids, 30)) {
      const snap = await db.collection("fcm_tokens").where("uid", "in", batch).get();
      snap.forEach((doc) => tokens.push(doc.id));
    }
  }

  if (targetEmails && targetEmails.length > 0) {
    for (const batch of chunkArray(targetEmails, 30)) {
      const snap = await db.collection("fcm_tokens").where("email", "in", batch).get();
      snap.forEach((doc) => tokens.push(doc.id));
    }
  }

  if (targetRole) {
    const roleSnap = await db.collection("user_roles").where("role", "==", targetRole).get();
    const uids = roleSnap.docs.map((d) => d.id);
    for (const batch of chunkArray(uids, 30)) {
      const snap = await db.collection("fcm_tokens").where("uid", "in", batch).get();
      snap.forEach((doc) => tokens.push(doc.id));
    }
  }

  tokens = [...new Set(tokens)];

  if (tokens.length === 0) return { success: true, sent: 0 };

  const results = [];
  for (const batch of chunkArray(tokens, 500)) {
    const resp = await admin.messaging().sendEachForMulticast({
      tokens: batch,
      notification: { title, body },
      data: { tag: tag || "default" },
      android: { priority: 'high' },
      apns: { headers: { 'apns-priority': '10' }, payload: { aps: { 'mutable-content': 1 } } },
      webpush: {
        headers: { Urgency: 'high' },
        fcmOptions: { link: tag ? `/?tag=${tag}` : "/" },
        notification: {
          icon: "/badge.png",
          badge: "/badge.png",
          tag: tag || "default",
          requireInteraction: false,
          renotify: true,
        },
      },
    });
    results.push(resp);

    // Clean up stale tokens
    resp.responses.forEach((r, i) => {
      if (r.error && (r.error.code === "messaging/registration-token-not-registered" ||
          r.error.code === "messaging/invalid-registration-token")) {
        db.collection("fcm_tokens").doc(batch[i]).delete().catch(() => {});
      }
    });
  }

  return { success: true, sent: tokens.length };
});

// TEMP: Query employee data for recovery
exports.queryEmployeeData = functions.https.onRequest(async (req, res) => {
  corsHandler(req, res, async () => {
    try {
      const db = admin.firestore();
      const results = {};

      // Get staffRecords meta
      const metaDoc = await db.collection('app_data').doc('staffRecords__meta').get();
      if (metaDoc.exists) {
        const metaData = metaDoc.data();
        results.staffRecordsMeta = metaData;

        // Get all chunks
        const chunkCount = metaData.chunkCount || 0;
        let allRecords = [];
        for (let i = 0; i < chunkCount; i++) {
          const chunkDoc = await db.collection('app_data').doc(`staffRecords__chunk_${i}`).get();
          if (chunkDoc.exists) {
            const chunkData = chunkDoc.data();
            if (chunkData.items && chunkData.items.length > 0) {
              allRecords.push(...chunkData.items);
            }
          }
        }
        results.totalStaffRecords = allRecords.length;

        // Show sample record structure
        if (allRecords.length > 0) {
          results.sampleRecord = allRecords[0];
          results.sampleRecordKeys = Object.keys(allRecords[0]);
        }

        // Filter for Jiee - check all possible field names
        const jieeRecords = allRecords.filter(record => {
          const fields = Object.values(record).map(v => String(v).toLowerCase());
          return fields.some(v => v.includes('jiee')) ||
                 String(record.employeeId || '').includes('4') ||
                 String(record.id || '').includes('4');
        });
        results.jieeRecords = jieeRecords;
        results.jieeRecordsCount = jieeRecords.length;

        // Get all unique employee identifiers
        const empIds = new Set();
        const empNames = new Set();
        allRecords.forEach(r => {
          if (r.employeeId) empIds.add(r.employeeId);
          if (r.name) empNames.add(r.name);
          if (r.firstName) empNames.add(r.firstName);
          if (r.employee) empNames.add(r.employee);
        });
        results.uniqueEmployeeIds = Array.from(empIds).sort();
        results.uniqueEmployeeNames = Array.from(empNames).sort();
      } else {
        results.staffRecordsMeta = null;
      }

      // Check per-employee attendance copy for Jiee
      const attendanceDoc = await db.collection('app_data').doc('attendance_4').get();
      if (attendanceDoc.exists) {
        const attendanceData = attendanceDoc.data();
        results.jieeAttendance = {
          exists: true,
          itemCount: (attendanceData.items || []).length,
          sampleItems: (attendanceData.items || []).slice(0, 5)
        };
      } else {
        results.jieeAttendance = { exists: false };
      }

      // Check employees document
      const employeesDoc = await db.collection('app_data').doc('employees').get();
      if (employeesDoc.exists) {
        const employeesData = employeesDoc.data();
        const employees = employeesData.items || [];
        const jieeEmployee = employees.find(e =>
          String(e.id) === '4' ||
          (e.firstName && e.firstName.toLowerCase().includes('jiee'))
        );
        results.jieeEmployeeDoc = jieeEmployee || null;
        results.totalEmployees = employees.length;
      }

      res.json(results);
    } catch (err) {
      console.error('Error:', err);
      res.status(500).json({ error: err.message });
    }
  });
});

// â”€â”€â”€ Daily schedule reminder (7:00 AM PHT) â”€â”€â”€
exports.sendDailyScheduleReminder = functions
  .runWith({ timeoutSeconds: 120, memory: "256MB" })
  .pubsub.schedule("0 23 * * *")
  .timeZone("Asia/Manila")
  .onRun(async () => {
    const db = admin.firestore();
    const now = new Date();
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const dayName = dayNames[now.getDay()];

    // Read all employees
    const empSnap = await db.collection("app_data").doc("employees").get();
    if (!empSnap.exists) return;
    const employees = empSnap.data().items || [];

    // Read all FCM tokens
    const tokenSnap = await db.collection("fcm_tokens").get();
    const tokenMap = new Map(); // uid â†’ [tokens]
    tokenSnap.forEach((doc) => {
      const d = doc.data();
      if (!tokenMap.has(d.uid)) tokenMap.set(d.uid, []);
      tokenMap.get(d.uid).push(doc.id);
    });

    for (const emp of employees) {
      if (!emp.email) continue;

      // Find user role by employeeId
      const roleSnap = await db
        .collection("user_roles")
        .where("employeeId", "==", emp.id)
        .limit(1)
        .get();
      if (roleSnap.empty) continue;

      const uid = roleSnap.docs[0].id;
      const tokens = tokenMap.get(uid);
      if (!tokens || tokens.length === 0) continue;

      const schedule = emp.schedule?.[dayName];
      let body;
      if (!schedule || schedule.isOff || !schedule.in) {
        body = "Today: Day Off";
      } else {
        body = `Today: ${schedule.in} â€“ ${schedule.out}`;
      }

      await admin.messaging().sendEachForMulticast({
        tokens,
        notification: { title: "Today's Schedule", body },
        apns: { headers: { 'apns-priority': '10' }, payload: { aps: { 'mutable-content': 1 } } },
        android: { priority: 'high' },
        webpush: {
          headers: { Urgency: 'high' },
          fcmOptions: { link: "/my-attendance" },
          notification: {
            icon: "/badge.png",
            tag: "daily-schedule",
            requireInteraction: false,
            renotify: true,
          },
        },
      });
    }
  });

// â”€â”€â”€ Scheduled nightly auto-backup (2:00 AM PHT) â”€â”€â”€
// Writes a backup in the SAME v2 format the app's Backup page reads, so auto
// backups appear in the same list and restore identically. Tagged auto:true
// and pruned to the most recent KEEP_AUTO_BACKUPS so the list stays clean.
// Manual backups (no auto flag) are never pruned.
const BACKUP_KEYS = [
  "employees", "staffRecords", "transactions", "lineItems", "expenses",
  "incomeEntries", "otApprovals", "lateForgivenKeys", "pricelist",
  "stockItems", "stockLogs", "recipes", "holidays", "ledgerEntries", "chartOfAccounts",
];
const CHUNKED_KEYS = new Set(["transactions", "lineItems", "staffRecords"]);
const BACKUP_CHUNK_SIZE = 900;
const KEEP_AUTO_BACKUPS = 14;

// Read one app_data key, transparently reassembling chunked collections.
async function readAppDataKey(db, key) {
  if (CHUNKED_KEYS.has(key)) {
    const metaSnap = await db.collection("app_data").doc(`${key}__meta`).get();
    if (!metaSnap.exists) return null;
    const { chunkCount } = metaSnap.data();
    if (!chunkCount) return [];
    const items = [];
    for (let i = 0; i < chunkCount; i++) {
      const s = await db.collection("app_data").doc(`${key}__chunk_${i}`).get();
      if (s.exists) items.push(...(s.data().items || []));
    }
    return items;
  }
  const snap = await db.collection("app_data").doc(key).get();
  if (!snap.exists) return null;
  const d = snap.data();
  return d.items !== undefined ? d.items : d.data;
}

async function writeAutoBackup(db) {
  const data = {};
  for (const key of BACKUP_KEYS) {
    try {
      data[key] = await readAppDataKey(db, key);
    } catch (e) {
      functions.logger.warn(`[AutoBackup] read failed for "${key}":`, e.message);
      data[key] = null;
    }
  }

  const backupId = new Date().toISOString().replace(/[:.]/g, "-");
  const sizeKB = Math.round(JSON.stringify(data).length / 1024);
  const sections = {};

  for (const key of BACKUP_KEYS) {
    const value = data[key];
    if (value == null) continue;
    if (Array.isArray(value)) {
      const chunks = chunkArray(value, BACKUP_CHUNK_SIZE);
      const toWrite = chunks.length ? chunks : [[]];
      for (let i = 0; i < toWrite.length; i++) {
        await db.collection("backups").doc(`${backupId}__${key}__${i}`).set({ items: toWrite[i] });
      }
      sections[key] = { count: value.length, chunks: toWrite.length, isObject: false };
    } else {
      await db.collection("backups").doc(`${backupId}__${key}__0`).set({ data: value });
      sections[key] = { count: 1, chunks: 1, isObject: true };
    }
  }

  await db.collection("backups").doc(backupId).set({
    version: 2,
    createdAt: new Date().toISOString(),
    sizeKB,
    sections,
    auto: true,
  });

  return { backupId, sizeKB };
}

async function pruneOldAutoBackups(db, keep) {
  const snap = await db.collection("backups").where("auto", "==", true).get();
  const indexes = [];
  snap.forEach((d) => { if (!d.id.includes("__")) indexes.push({ id: d.id, ...d.data() }); });
  indexes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); // newest first
  const toDelete = indexes.slice(keep);
  for (const b of toDelete) {
    if (b.sections) {
      for (const [key, info] of Object.entries(b.sections)) {
        for (let i = 0; i < (info.chunks || 1); i++) {
          await db.collection("backups").doc(`${b.id}__${key}__${i}`).delete().catch(() => {});
        }
      }
    }
    await db.collection("backups").doc(b.id).delete().catch(() => {});
  }
  return toDelete.length;
}

exports.scheduledDailyBackup = functions
  .runWith({ timeoutSeconds: 300, memory: "512MB" })
  .pubsub.schedule("0 2 * * *")
  .timeZone("Asia/Manila")
  .onRun(async () => {
    const db = admin.firestore();
    const { backupId, sizeKB } = await writeAutoBackup(db);
    const pruned = await pruneOldAutoBackups(db, KEEP_AUTO_BACKUPS);
    functions.logger.info(`[AutoBackup] saved ${backupId} (${sizeKB} KB); pruned ${pruned} old auto backup(s)`);
  });
