const functions = require("firebase-functions");
const admin = require("firebase-admin");
const nodemailer = require("nodemailer");
const cors = require("cors");
const chromium = require("@sparticuz/chromium");
const puppeteer = require("puppeteer-core");

if (!admin.apps.length) admin.initializeApp();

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
        const identity = await admin.auth().verifyIdToken(authHeader.split(" ")[1], true);
        const role = await admin.firestore().collection('user_roles').doc(identity.uid).get();
        if (!role.exists || role.data().role !== 'owner') {
          res.status(403).json({ error: 'Owner access required' });
          return;
        }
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
  if (typeof token !== "string" || token.length < 20 || token.length > 4096 || token.includes("/")) {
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

// â”€â”€â”€ Send push notification (owner only) â”€â”€â”€
exports.sendPushNotification = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Must be signed in");
  }

  const role = await admin.firestore().collection('user_roles').doc(context.auth.uid).get();
  if (!role.exists || role.data().role !== 'owner') {
    throw new functions.https.HttpsError('permission-denied', 'Owner access required');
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

// Retired diagnostic URL: never read or return restaurant records.
exports.queryEmployeeData = functions.https.onRequest((req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(410).json({ error: 'This diagnostic endpoint has been retired.' });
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
// Writes a backup in the same checksummed v4 format the Backup page reads, so auto
// backups appear in the same list and restore identically. Tagged auto:true
// and pruned to the most recent KEEP_AUTO_BACKUPS so the list stays clean.
// Manual backups (no auto flag) are never pruned.
const KEEP_AUTO_BACKUPS = 14;

async function writeAutoBackup(db) {
  const safety = require('./dataSafety.cjs');
  const operationId = require('node:crypto').randomUUID();
  await safety.lock(db, operationId, 'scheduled-backup');
  try {
    const backupId = await safety.backupCurrent(db, 'auto');
    const metadata = await db.doc(`backups/${backupId}`).get();
    return { backupId, sizeKB: metadata.data()?.sizeKB || 0 };
  }
  finally { await safety.unlock(db, operationId, 'backup finished'); }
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
    const health = require('./dataHealth.cjs');
    const backupStartedAt = new Date().toISOString();
    let backupResult;
    try {
      backupResult = await writeAutoBackup(db);
    } catch (error) {
      await health.recordBackupFailure(db, error, backupStartedAt).catch(statusError => functions.logger.error('[AutoBackup] status update failed', statusError));
      functions.logger.error('[AutoBackup] failed', error);
      throw error;
    }
    let report = null;
    const healthStartedAt = new Date().toISOString();
    try {
      report = await health.runHealthCheck(db, { backupId: backupResult.backupId, mode: 'scheduled-backup' });
    } catch (error) {
      // The immutable backup is already complete. A diagnostic failure must
      // not discard it or make the successful backup run fail.
      await health.recordHealthFailure(db, error, healthStartedAt).catch(statusError => functions.logger.error('[DataHealth] status update failed', statusError));
      functions.logger.error('[DataHealth] scheduled check failed after backup completed', error);
    }
    const pruned = await pruneOldAutoBackups(db, KEEP_AUTO_BACKUPS);
    functions.logger.info(`[AutoBackup] saved ${backupResult.backupId} (${backupResult.sizeKB} KB); ${report ? `${report.issues.length} data-health issue group(s)` : 'health check pending review'}; pruned ${pruned} old auto backup(s)`);
    return { backupId: backupResult.backupId, sizeKB: backupResult.sizeKB, pruned, health: report };
  });

exports.getDataHealth = functions.runWith({ timeoutSeconds: 300, memory: '512MB' }).https.onCall(async (data, context) => {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first.');
  const db = admin.firestore();
  const role = await db.doc(`user_roles/${context.auth.uid}`).get();
  if (!role.exists || role.data().role !== 'owner') throw new functions.https.HttpsError('permission-denied', 'Owner access required.');
  const health = require('./dataHealth.cjs');
  try {
    if (data?.refresh === true) return await health.runHealthCheck(db, { mode: 'owner-check' });
    return await health.getDataHealthStatus(db);
  } catch (error) {
    functions.logger.error('Data-health check failed', { message: error.message });
    throw new functions.https.HttpsError('failed-precondition', error.message);
  }
});

// All privileged bulk operations authenticate on the server. Staged documents
// are inert until a complete, validated manifest is atomically published.
exports.safeDataOperation = functions.runWith({ timeoutSeconds: 540, memory: '1GB' }).https.onCall(async (data, context) => {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first.');
  const db = admin.firestore();
  const role = await db.doc(`user_roles/${context.auth.uid}`).get();
  if (!role.exists || role.data().role !== 'owner') throw new functions.https.HttpsError('permission-denied', 'Owner access required.');
  const safety = require('./dataSafety.cjs');
  try {
    if (data.action === 'recoverInterrupted') return await safety.recoverInterrupted(db);
    if (data.action === 'importSales') return await safety.importSales(db, context.auth.uid, data);
    if (data.action === 'restore') {
      const health = require('./dataHealth.cjs');
      try {
        const result = await safety.restore(db, context.auth.uid, data.backupId);
        await health.recordRestore(db, { status: 'complete', sourceBackupId: data.backupId, safetyBackupId: result.safetyBackupId });
        return result;
      } catch (error) {
        await health.recordRestore(db, { status: 'failed; current data kept', sourceBackupId: data.backupId, message: error.message }).catch(() => {});
        throw error;
      }
    }
    if (data.action === 'backup') {
      const operationId = require('node:crypto').randomUUID();
      await safety.lock(db, operationId, context.auth.uid);
      try { const backupId = await safety.backupCurrent(db, 'manual'); const meta = await db.doc(`backups/${backupId}`).get(); return { success: true, id: backupId, backupId, errors: [], sizeKB: meta.data().sizeKB }; }
      finally { await safety.unlock(db, operationId, 'backup finished'); }
    }
    throw new Error('Unknown data operation.');
  } catch (error) {
    functions.logger.error('Safe data operation failed', { action: data.action, message: error.message });
    throw new functions.https.HttpsError('failed-precondition', error.message);
  }
});

exports.updateMyProfile = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first.');
  // Names and login email remain owner-managed because attendance uses names
  // and email controls staff linking. Staff may safely maintain their phone.
  if (!data || Object.keys(data).some(key => !['mobile', 'originalMobile'].includes(key)) || typeof data.mobile !== 'string' || data.mobile.length > 40) throw new functions.https.HttpsError('invalid-argument', 'Only your mobile number can be updated here.');
  const db = admin.firestore();
  const role = await db.doc(`user_roles/${context.auth.uid}`).get();
  if (!role.exists || role.data().role !== 'staff' || !role.data().employeeId) throw new functions.https.HttpsError('permission-denied', 'A linked staff account is required.');
  try {
    await db.runTransaction(async tx => {
      await require('./dataSafety.cjs').assertUnlocked(db, tx);
      const ref = db.doc('app_data/employees'), snap = await tx.get(ref);
      const rows = snap.data()?.items;
      if (!Array.isArray(rows)) throw new Error('Employee records could not be verified.');
      const employee = rows.find(row => String(row.id) === String(role.data().employeeId));
      if (!employee || employee.active === false) throw new Error('Contact the owner to update your profile.');
      if ((employee.mobile || '') !== (data.originalMobile || '') && employee.mobile !== data.mobile) throw new Error('Your mobile number changed on another device. Reload before saving.');
      tx.set(ref, { items: rows.map(row => row === employee ? { ...row, mobile: data.mobile.trim() } : row), _writeVersion: (snap.data()._writeVersion || 0) + 1 });
    });
    return { success: true };
  } catch (error) { throw new functions.https.HttpsError('failed-precondition', error.message); }
});

exports.getMyProfile = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first.');
  const db = admin.firestore(), role = await db.doc(`user_roles/${context.auth.uid}`).get();
  if (!role.exists || role.data().role !== 'staff' || !role.data().employeeId) throw new functions.https.HttpsError('permission-denied', 'A linked staff account is required.');
  const roster = await db.doc('app_data/employees').get();
  if (!roster.exists || !Array.isArray(roster.data().items)) throw new functions.https.HttpsError('failed-precondition', 'Employee records could not be verified.');
  const employee = roster.data().items.find(row => String(row.id) === String(role.data().employeeId));
  const attendance = employee ? (await require('./dataSafety.cjs').readCore(db, 'staffRecords')).items.filter(row => row.staff === (employee.attendanceKey || employee.nickname || employee.firstName || employee.name || '') || (row._isSchedule && String(row.empId) === String(employee.id))) : [];
  return { employee: employee || null, attendance };
});
