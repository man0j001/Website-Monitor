import nodemailer from 'nodemailer';
import fs from 'fs';
import { nanoid } from 'nanoid';
import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { alertLog, emailSettings } from '../db/schema.js';
import { resolveScreenshotPath } from '../storage/screenshot-store.js';
import type { sites as sitesTable, viewportResults as vrTable } from '../db/schema.js';

type Site = typeof sitesTable.$inferSelect;
type ViewportResult = typeof vrTable.$inferSelect;

const transporter = nodemailer.createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: config.smtp.secure,
  auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
});

// Cooldown tracking: siteId -> last alert timestamp
const alertCooldowns = new Map<string, number>();
const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes

function isInCooldown(siteId: string): boolean {
  const lastAlert = alertCooldowns.get(siteId);
  if (!lastAlert) return false;
  return Date.now() - lastAlert < COOLDOWN_MS;
}

async function getEmailSettings() {
  const settings = await db.query.emailSettings.findFirst({
    where: eq(emailSettings.id, 'default'),
  });
  return settings || { fromEmail: '', defaultRecipients: [] as string[], customMessage: '' };
}

function buildAlertHtml(params: {
  siteName: string;
  siteUrl: string;
  runId: string;
  issueRows: string;
  viewportCount: number;
  customMessage: string;
}): string {
  const { siteName, siteUrl, runId, issueRows, viewportCount, customMessage } = params;

  const customMessageHtml = customMessage
    ? `<div style="background:#fff8e1;border:1px solid #ffe082;border-radius:6px;padding:12px 16px;margin:16px 0;font-size:14px;color:#6d4c00;">${customMessage}</div>`
    : '';

  return `
    <div style="font-family:Arial,sans-serif;max-width:700px;margin:0 auto;">
      <div style="background:#e74c3c;color:white;padding:16px 24px;border-radius:8px 8px 0 0;">
        <h2 style="margin:0;">Visual Changes Detected</h2>
      </div>
      <div style="padding:24px;background:#f9f9f9;border:1px solid #ddd;border-top:none;border-radius:0 0 8px 8px;">
        <p><strong>Site:</strong> ${siteName}</p>
        <p><strong>URL:</strong> <a href="${siteUrl}">${siteUrl}</a></p>
        <p><strong>Time:</strong> ${new Date().toISOString()}</p>
        <p><strong>Affected viewports:</strong> ${viewportCount}</p>

        ${customMessageHtml}

        <table style="width:100%;border-collapse:collapse;margin:16px 0;">
          <thead>
            <tr style="background:#333;color:white;">
              <th style="padding:8px;text-align:left;">Viewport</th>
              <th style="padding:8px;text-align:left;">Diff %</th>
              <th style="padding:8px;text-align:left;">Issue Type</th>
            </tr>
          </thead>
          <tbody>
            ${issueRows}
          </tbody>
        </table>

        <p style="margin-top:24px;color:#666;font-size:12px;">
          View details on the dashboard: <a href="http://localhost:${config.port}/runs/${runId}">Run Details</a>
        </p>
      </div>
    </div>
  `;
}

export async function sendAlert(params: {
  site: Site;
  runId: string;
  viewportResults: ViewportResult[];
}): Promise<void> {
  const { site, runId, viewportResults: vrs } = params;
  const siteEmails = site.alertEmails as string[];
  const settings = await getEmailSettings();

  // Merge default recipients with per-site recipients
  const defaultRecipients = settings.defaultRecipients as string[];
  const allRecipients = [...new Set([...defaultRecipients, ...siteEmails])];

  if (allRecipients.length === 0) return;
  if (isInCooldown(site.id)) return;

  // Build attachments for diff images
  const attachments: Array<{ filename: string; path: string; cid: string }> = [];
  for (let i = 0; i < vrs.length; i++) {
    const vr = vrs[i];
    if (vr.diffPath) {
      const fullPath = resolveScreenshotPath(vr.diffPath);
      if (fs.existsSync(fullPath)) {
        attachments.push({
          filename: `diff-${vr.viewportLabel}.png`,
          path: fullPath,
          cid: `diff-${i}`,
        });
      }
    }
    if (vr.screenshotPath) {
      const fullPath = resolveScreenshotPath(vr.screenshotPath);
      if (fs.existsSync(fullPath)) {
        attachments.push({
          filename: `current-${vr.viewportLabel}.png`,
          path: fullPath,
          cid: `current-${i}`,
        });
      }
    }
  }

  const issueRows = vrs.map((vr, i) => `
    <tr>
      <td style="padding:8px;border:1px solid #ddd;">${vr.viewportLabel} (${vr.viewportWidth}x${vr.viewportHeight})</td>
      <td style="padding:8px;border:1px solid #ddd;">${vr.diffPercentage?.toFixed(2)}%</td>
      <td style="padding:8px;border:1px solid #ddd;">${vr.issueType || 'visual_change'}</td>
    </tr>
    ${vr.diffPath ? `<tr><td colspan="3" style="padding:8px;text-align:center;"><img src="cid:diff-${i}" style="max-width:600px;border:1px solid #ccc;" /></td></tr>` : ''}
  `).join('');

  const fromEmail = settings.fromEmail || config.smtp.from;
  const html = buildAlertHtml({
    siteName: site.name,
    siteUrl: site.url,
    runId,
    issueRows,
    viewportCount: vrs.length,
    customMessage: settings.customMessage,
  });

  const subject = `[UI Monitor] Visual changes detected on ${site.name}`;
  const now = new Date().toISOString();
  let success = true;
  let error: string | undefined;

  try {
    await transporter.sendMail({
      from: fromEmail,
      to: allRecipients.join(', '),
      subject,
      html,
      attachments,
    });
    alertCooldowns.set(site.id, Date.now());
  } catch (err: any) {
    success = false;
    error = err.message || String(err);
  }

  // Log the alert
  await db.insert(alertLog).values({
    id: nanoid(),
    runId,
    siteId: site.id,
    recipients: allRecipients,
    subject,
    sentAt: now,
    success,
    error: error || null,
  });
}

export async function sendTestEmail(to: string, fromEmail: string, customMessage: string): Promise<void> {
  const issueRows = `
    <tr>
      <td style="padding:8px;border:1px solid #ddd;">desktop (1920x1080)</td>
      <td style="padding:8px;border:1px solid #ddd;">5.23%</td>
      <td style="padding:8px;border:1px solid #ddd;">visual_change</td>
    </tr>
    <tr>
      <td style="padding:8px;border:1px solid #ddd;">mobile (375x812)</td>
      <td style="padding:8px;border:1px solid #ddd;">12.10%</td>
      <td style="padding:8px;border:1px solid #ddd;">layout_shift</td>
    </tr>
  `;

  const html = buildAlertHtml({
    siteName: 'Example Site (Test)',
    siteUrl: 'https://example.com',
    runId: 'test',
    issueRows,
    viewportCount: 2,
    customMessage,
  });

  await transporter.sendMail({
    from: fromEmail || config.smtp.from,
    to,
    subject: '[UI Monitor] Test Email - Visual Changes Alert Preview',
    html,
  });
}
