const functions = require("firebase-functions");
const admin = require("firebase-admin");
const nodemailer = require("nodemailer");
const cors = require("cors");
const chromium = require("@sparticuz/chromium");
const puppeteer = require("puppeteer-core");

admin.initializeApp();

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
    defaultViewport: chromium.defaultViewport,
    executablePath: await chromium.executablePath(),
    headless: chromium.headless,
  });
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: "networkidle0" });
  const pdf = await page.pdf({ format: "A4", printBackground: true, margin: { top: "16mm", bottom: "16mm", left: "16mm", right: "16mm" } });
  await browser.close();
  return pdf;
}

const corsHandler = cors({ origin: true });

exports.sendPayslip = functions
  .runWith({ secrets: ["GMAIL_USER", "GMAIL_APP_PASSWORD"], timeoutSeconds: 60, memory: "512MB" })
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
          from: `"D'luca Payroll 💰" <${GMAIL_USER}>`,
          to,
          subject,
          text: `Dear ${name},\n\nYour payslip for ${period} is attached as a PDF.\n\nThank you,\nD'Luca Bistro X Cafe`,
          attachments: [{ filename: `Payslip-${subject.replace(/^Payslip – /, "").replace(/ – /g, "-")}.pdf`, content: pdfBuffer }],
        });
        res.json({ success: true });
      } catch (err) {
        functions.logger.error("Failed to send payslip", err);
        res.status(500).json({ error: "Failed to send email" });
      }
    });
  });
