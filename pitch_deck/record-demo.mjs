import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/Larry Mosh/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright');

const profileDir = path.resolve('C:/Users/Larry Mosh/.gemini/antigravity/brain/97f1b478-ad59-48a1-bc52-772af6009656/scratch/pw-profile');
const videoDir = path.resolve('C:/Users/Larry Mosh/.gemini/antigravity/brain/97f1b478-ad59-48a1-bc52-772af6009656/scratch/raw-video');
const notesPath = path.resolve('c:/Users/Larry Mosh/hackathon-projects/change-proof/pitch_deck/demo-run-notes.md');
const outWebm = path.resolve('c:/Users/Larry Mosh/hackathon-projects/change-proof/pitch_deck/demo-walkthrough.webm');
const outMp4 = path.resolve('c:/Users/Larry Mosh/hackathon-projects/change-proof/pitch_deck/demo-walkthrough.mp4');
const ffmpegExe = 'C:/Users/Larry Mosh/AppData/Local/ms-playwright/ffmpeg-1013/ffmpeg-win64.exe';

fs.mkdirSync(videoDir, { recursive: true });
for (const f of fs.readdirSync(videoDir)) {
  fs.unlinkSync(path.join(videoDir, f));
}

const CP_BASE = 'https://one-atlas-ixbx.atlassian.net/jira/apps/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e';
const notes = [];
function logNote(msg) {
  console.log('[NOTE]', msg);
  notes.push(`- ${msg}`);
}

const recordingStartMs = Date.now();
let trimStartSec = 0;
const context = await chromium.launchPersistentContext(profileDir, {
  executablePath: 'C:/Users/Larry Mosh/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
  headless: true,
  viewport: { width: 1600, height: 900 },
  recordVideo: { dir: videoDir, size: { width: 1600, height: 900 } },
});

const page = context.pages()[0] || (await context.newPage());

await page.addInitScript(() => {
  if (window !== window.top) return;
  const install = () => {
    if (document.getElementById('__demo_cursor')) return;
    const style = document.createElement('style');
    style.textContent = `
      #__demo_cursor {
        position: fixed;
        top: 0; left: 0;
        width: 24px; height: 24px;
        pointer-events: none;
        z-index: 2147483647;
        transform: translate(-2px, -2px);
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.35));
        transition: opacity 0.15s ease;
      }
      .__demo_ripple {
        position: fixed;
        width: 28px; height: 28px;
        margin-left: -14px; margin-top: -14px;
        border-radius: 50%;
        border: 2.5px solid #0052cc;
        background: rgba(0, 82, 204, 0.18);
        pointer-events: none;
        z-index: 2147483646;
        animation: __demo_ripple_anim 0.45s ease-out forwards;
      }
      @keyframes __demo_ripple_anim {
        0% { transform: scale(0.4); opacity: 0.95; }
        100% { transform: scale(1.7); opacity: 0; }
      }
    `;
    document.documentElement.appendChild(style);
    const cursor = document.createElement('div');
    cursor.id = '__demo_cursor';
    cursor.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 2L20 12L12.5 13.8L9.5 21L4 2Z" fill="#111827" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    document.documentElement.appendChild(cursor);
    window.__setDemoCursor = (x, y) => {
      cursor.style.left = x + 'px';
      cursor.style.top = y + 'px';
    };
    window.__demoClickRipple = (x, y) => {
      const r = document.createElement('div');
      r.className = '__demo_ripple';
      r.style.left = x + 'px';
      r.style.top = y + 'px';
      document.documentElement.appendChild(r);
      setTimeout(() => r.remove(), 500);
    };
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install);
  } else {
    install();
  }
});

let cursorX = 800;
let cursorY = 450;

async function moveCursorTo(targetX, targetY, steps = 18, durationMs = 420) {
  const startX = cursorX;
  const startY = cursorY;
  const stepDelay = Math.max(10, Math.round(durationMs / steps));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const x = startX + (targetX - startX) * ease;
    const y = startY + (targetY - startY) * ease;
    await page.mouse.move(x, y);
    await page.evaluate(([cx, cy]) => window.__setDemoCursor?.(cx, cy), [x, y]).catch(() => {});
    await page.waitForTimeout(stepDelay);
  }
  cursorX = targetX;
  cursorY = targetY;
}

async function humanClick(locator, { hoverMs = 300, moveMs = 420 } = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(180);
  const box = await locator.boundingBox();
  if (!box) {
    await locator.click();
    return;
  }
  const tx = box.x + box.width / 2;
  const ty = box.y + box.height / 2;
  await moveCursorTo(tx, ty, 18, moveMs);
  await page.waitForTimeout(hoverMs);
  await page.evaluate(([cx, cy]) => window.__demoClickRipple?.(cx, cy), [tx, ty]).catch(() => {});
  await page.mouse.click(tx, ty);
}

async function humanHover(locator, { holdMs = 650, moveMs = 450 } = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(160);
  const box = await locator.boundingBox();
  if (!box) return;
  await moveCursorTo(box.x + box.width / 2, box.y + box.height / 2, 18, moveMs);
  await page.waitForTimeout(holdMs);
}

async function humanType(locator, text) {
  await humanClick(locator, { hoverMs: 180, moveMs: 340 });
  await locator.fill('');
  await page.keyboard.type(text, { delay: 28 });
}

async function ensureSidebarCollapsed() {
  const btn = page.locator('button:has-text("Collapse sidebar")[aria-expanded="true"]').first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click().catch(() => {});
    await page.waitForTimeout(600);
  }
}

async function gotoWithRetry(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(1200);
      await ensureSidebarCollapsed();
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      console.log(`Retrying goto (${attempt}/3): ${url}`);
      await page.waitForTimeout(2000);
    }
  }
}

async function getAppFrame() {
  for (let i = 0; i < 30; i++) {
    const f = page.frames().find((fr) => fr.url().includes('cdn.prod.atlassian-dev.net'));
    if (f) return f;
    await page.waitForTimeout(500);
  }
  throw new Error('Timed out waiting for ChangeProof iframe');
}

async function selectCustomOption(frame, triggerId, optionTextContains) {
  await humanClick(frame.locator(`#${triggerId}`));
  await page.waitForTimeout(350);
  await humanClick(frame.locator(`[role="option"]:has-text("${optionTextContains}")`).first(), {
    hoverMs: 220,
    moveMs: 280,
  });
  await page.waitForTimeout(200);
}

try {
  // === SCENE 1 ===
  console.log('--- SCENE 1 ---');
  await gotoWithRetry('https://one-atlas-ixbx.atlassian.net/browse/ENGS-48');
  await page.waitForSelector('button:has-text("ChangeProof")', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // Collapse Jira left sidebar if currently expanded so ChangeProof gets full width
  await ensureSidebarCollapsed();
  trimStartSec = Math.max(0, Number(((Date.now() - recordingStartMs) / 1000 - 0.3).toFixed(2)));
  console.log('TRIM_START_SEC:', trimStartSec);

  const statusBtn = page.locator('[data-testid="issue-field-status.ui.status-view.status-button"], button:has-text("Open")').first();
  if (await statusBtn.count()) await humanHover(statusBtn, { holdMs: 1100 });

  await gotoWithRetry(`${CP_BASE}/changes/ENGS-48`);
  const f1 = await getAppFrame();
  await f1.waitForSelector('text=ENGS-48', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const covBar1 = f1.locator('[class*="coverage"]').first();
  if (await covBar1.count()) await humanHover(covBar1, { holdMs: 1200 });
  const regRow1 = f1.locator('tbody tr').first();
  if (await regRow1.count()) await humanHover(regRow1, { holdMs: 1200 });

  // === SCENE 2 ===
  console.log('--- SCENE 2 ---');
  await humanClick(f1.locator('a:has-text("Settings")').first());
  await f1.waitForSelector('text=Projects & Data Scopes', { timeout: 15000 });
  await page.waitForTimeout(1000);
  await humanHover(f1.locator('text=Projects & Data Scopes').first(), { holdMs: 1300 });
  await humanHover(f1.locator('text=Issue Type Mapping').first(), { holdMs: 1300 });
  await humanHover(f1.locator('text=CCB Approval Policy').first(), { holdMs: 1500 });
  await humanHover(f1.locator('text=Enable Rovo agent and AI drafting').first(), { holdMs: 900 });
  await humanHover(f1.locator('text=Enable read-only MCP tools').first(), { holdMs: 900 });
  await humanHover(f1.locator('button:has-text("Save configuration")').first(), { holdMs: 800 });

  // === SCENE 3: Impact Workspace -> Shot A (ENGS-55) -> Shot B (ENGS-56 in Jira) ===
  console.log('--- SCENE 3 ---');
  await humanClick(f1.locator('a:has-text("Workspace")').first());
  await f1.waitForSelector('text=Impact Workspace', { timeout: 15000 });
  await page.waitForTimeout(1400);
  await humanHover(f1.locator('text=Total ECOs').first(), { holdMs: 850 });
  await humanHover(f1.locator('text=Average coverage').first(), { holdMs: 850 });
  await humanHover(f1.locator('text=Open gaps').first(), { holdMs: 850 });

  // Shot A: ENGS-68
  await humanClick(f1.locator('button:has-text("Create change")').first());
  await page.waitForTimeout(900);
  await humanType(f1.locator('#intake-issue-key'), 'ENGS-68');
  await page.waitForTimeout(600);
  await humanClick(f1.locator('button:has-text("Autofill from Jira")').first());
  await page.waitForTimeout(2000);
  const reasonVal = await f1.locator('#intake-reason').inputValue().catch(() => '');
  if (!reasonVal.trim()) {
    await humanType(f1.locator('#intake-reason'), 'Qualify secondary thermal pad vendor to prevent line shortage.');
  }
  await selectCustomOption(f1, 'intake-type', 'Material');
  await selectCustomOption(f1, 'intake-risk', 'Medium');
  await humanType(f1.locator('#intake-part-id'), 'ECU-108');
  await humanType(f1.locator('#intake-owner'), 'Akintayo');
  const intakeUserOpt = f1.locator('[role="option"]:has-text("Akintayo"), [class*="picker"] button:has-text("Akintayo"), [class*="picker"] li:has-text("Akintayo")').first();
  await intakeUserOpt.waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
  if (await intakeUserOpt.count()) {
    await humanClick(intakeUserOpt);
    await page.waitForTimeout(500);
  }
  await f1.locator('#intake-date').fill('2027-02-01');
  await page.waitForTimeout(500);
  await humanClick(f1.locator('button[type="submit"]:has-text("Save change")').first());
  await page.waitForTimeout(2800);

  // Shot B: ENGS-69 in Jira Issue Panel
  await gotoWithRetry('https://one-atlas-ixbx.atlassian.net/browse/ENGS-69');
  await page.waitForSelector('button:has-text("ChangeProof")', { timeout: 30000 });
  await page.waitForTimeout(1200);
  await humanClick(page.locator('button:has-text("ChangeProof")').first());
  const f2 = await getAppFrame();
  await f2.waitForSelector('button:has-text("Start impact assessment")', { timeout: 25000 });
  await page.waitForTimeout(1000);
  await humanClick(f2.locator('button:has-text("Start impact assessment")').first());
  await f2.waitForSelector('#start-change-part', { timeout: 15000 });
  await page.waitForTimeout(1800);

  const ownerVal = await f2.locator('#start-change-owner').inputValue().catch(() => '');
  if (!ownerVal.trim()) {
    await humanType(f2.locator('#start-change-owner'), 'Akintayo');
    await page.waitForTimeout(1000);
    const userOpt = f2.locator('[role="option"], [class*="picker"] button, [class*="picker"] li').first();
    if (await userOpt.count()) await humanClick(userOpt);
  }
  await humanClick(f2.locator('button[type="submit"]:has-text("Start assessment & scan")').first());
  await f2.waitForSelector('text=Scan complete', { timeout: 75000 }).catch(() => {
    logNote('Scan did not reach "Scan complete" within 75s on ENGS-69');
  });
  await page.waitForTimeout(2200);

  const firstReg = f2.locator('tbody tr').first();
  if (await firstReg.count()) await humanHover(firstReg, { holdMs: 1300 });
  const gapsTab = f2.locator('button[role="tab"]:has-text("Open Gaps")').first();
  if (await gapsTab.count()) {
    await humanClick(gapsTab);
    await page.waitForTimeout(2000);
  }

  // === SCENE 4: Ask AI -> Registry Renewal -> Return & Finish Gaps ===
  console.log('--- SCENE 4 ---');
  const askAiBtn = f2.locator('button:has-text("Ask AI")').first();
  if (await askAiBtn.count()) {
    await humanClick(askAiBtn);
    await page.waitForTimeout(1000);
    const analyzeBtn = f2.locator('button:has-text("Analyze impact with AI")').first();
    if (await analyzeBtn.count()) {
      await humanClick(analyzeBtn);
      await f2.waitForSelector('.cp-agent-finding-check input[type="checkbox"]', { timeout: 45000 }).catch(() => {
        logNote('AI findings checkboxes did not appear within 45s');
      });
      await page.waitForTimeout(1500);
      const checks = f2.locator('.cp-agent-finding-check input[type="checkbox"]:not(:disabled)');
      const checkCount = await checks.count();
      for (let i = 0; i < checkCount; i++) {
        await humanClick(checks.nth(i), { hoverMs: 150, moveMs: 220 });
      }
      if (checkCount > 0) {
        await humanClick(f2.locator('button:has-text("Confirm dispositions")').first());
        await page.waitForTimeout(700);
        await humanClick(f2.locator('[role="dialog"] button:has-text("Apply dispositions")').first());
        await page.waitForTimeout(3000);
      }
    }
    try {
      const closeDrawer = f2.locator('aside button[aria-label*="Close"], aside button:has-text("Close")').first();
      if (await closeDrawer.isVisible().catch(() => false)) {
        await humanClick(closeDrawer);
      }
    } catch {
      // Drawer already closed on apply
    }
  }

  // Registry -> Certifications -> Renew CERT-IATF-2026-901
  await gotoWithRetry(`${CP_BASE}/registry?tab=certifications`);
  const f3 = await getAppFrame();
  await f3.waitForSelector('text=CERT-IATF-2026-901', { timeout: 25000 });
  await page.waitForTimeout(1400);
  await humanClick(f3.locator('tr:has-text("CERT-IATF-2026-901") button:has-text("Open")').first());
  await f3.waitForSelector('button:has-text("Renew certificate")', { timeout: 15000 });
  await page.waitForTimeout(1000);
  await humanClick(f3.locator('button:has-text("Renew certificate")').first());
  await page.waitForTimeout(900);

  const renewNum = f3.locator('[role="dialog"] input').first();
  if (await renewNum.count()) await humanType(renewNum, 'CERT-IATF-2027-901');
  const dateInputs = f3.locator('[role="dialog"] input[type="date"]');
  if ((await dateInputs.count()) >= 2) {
    await dateInputs.nth(0).fill('2026-12-20');
    await dateInputs.nth(1).fill('2027-12-30');
  }
  const urlInput = f3.locator('[role="dialog"] input[type="url"]');
  if (await urlInput.count()) {
    await urlInput.fill('https://one-atlas-ixbx.atlassian.net/wiki/spaces/ENGS/pages/12615683');
  }
  await humanClick(f3.locator('[role="dialog"] button[type="submit"], [role="dialog"] button:has-text("Renew")').last());
  await page.waitForTimeout(3000);

  const linkedEngs = f3.locator('a:has-text("ENGS-69")').first();
  if (await linkedEngs.isVisible().catch(() => false)) {
    await humanClick(linkedEngs);
    await page.waitForTimeout(2500);
  } else {
    await gotoWithRetry(`${CP_BASE}/changes/ENGS-69`);
  }

  // Back on ENGS-69: Retry check on Unavailable rows, disposition Unknown rows & resolve Open Gaps
  const f4 = await getAppFrame();
  await f4.waitForSelector('text=ENGS-69', { timeout: 20000 });
  await page.waitForTimeout(1500);

  const regTab = f4.locator('button[role="tab"]:has-text("Register")').first();
  if (await regTab.count()) {
    await humanClick(regTab);
    await page.waitForTimeout(800);
  }

  // Retry readability check on any Unavailable artifacts so they become Available
  for (let r = 0; r < 4; r++) {
    const retryBtn = f4.locator('button:has-text("Retry check")').first();
    if (!(await retryBtn.count())) break;
    await humanClick(retryBtn, { hoverMs: 150, moveMs: 250 });
    await page.waitForTimeout(2500);
  }
  // Set any Unknown disposition selects to Affected (skip disabled/unreadable rows)
  for (let i = 0; i < 10; i++) {
    const sel = f4.locator('button[aria-label^="Disposition for"]:has-text("Unknown"):not(:disabled)').first();
    if (!(await sel.count())) break;
    await humanClick(sel, { hoverMs: 150, moveMs: 250 });
    await page.waitForTimeout(300);
    const affOpt = f4.locator('[role="option"]:has-text("Affected")').first();
    if (await affOpt.isVisible().catch(() => false)) {
      await humanClick(affOpt, { hoverMs: 150, moveMs: 220 });
      await page.waitForTimeout(1200);
    } else {
      break;
    }
  }

  const recalcBtn = f4.locator('button:has-text("Recalculate coverage")').first();
  if (await recalcBtn.count()) {
    await humanClick(recalcBtn);
    await page.waitForTimeout(2500);
  }

  // Resolve any remaining open gaps
  const openGapsTab = f4.locator('button[role="tab"]:has-text("Open Gaps")').first();
  if (await openGapsTab.count()) {
    await humanClick(openGapsTab);
    await page.waitForTimeout(1000);
    for (let g = 0; g < 15; g++) {
      const resolveBtn = f4.locator('button:has-text("Resolve")').first();
      if (!(await resolveBtn.count())) break;
      await humanClick(resolveBtn, { hoverMs: 150, moveMs: 280 });
      await page.waitForTimeout(600);
      const noteBox = f4.locator('[role="dialog"] textarea, [role="dialog"] input[type="text"]').first();
      if (await noteBox.count()) {
        await humanType(noteBox, 'Verified against WI-204 and renewed IATF-16949 certificate.');
      }
      await humanClick(f4.locator('[role="dialog"] button[type="submit"], [role="dialog"] button:has-text("Resolve")').last());
      await page.waitForTimeout(2200);
    }
  }

  // === SCENE 5: Generate Packet -> Issue -> Approve -> Audit Trail ===
  console.log('--- SCENE 5 ---');
  const genBtn = f4.locator('button:has-text("Generate packet")').first();
  await genBtn.scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  if (await genBtn.isEnabled().catch(() => false)) {
    await humanClick(genBtn);
    await page.waitForTimeout(800);
    await humanClick(f4.locator('[role="dialog"] button:has-text("Generate packet")').first());
    await page.waitForTimeout(3500);
  } else {
    logNote('Generate packet still disabled on ENGS-69 after resolving gaps');
  }

  const issueBtn = f4.locator('button:has-text("Issue packet")').first();
  if (await issueBtn.count()) {
    await humanClick(issueBtn);
    await page.waitForTimeout(800);
    await humanClick(f4.locator('[role="dialog"] button:has-text("Issue packet")').first());
    await page.waitForTimeout(3500);
  }

  // Approve required roles (up to 2)
  for (let a = 0; a < 2; a++) {
    const approveBtn = f4.locator('button:has-text("Approve")').first();
    if (!(await approveBtn.count())) break;
    await humanClick(approveBtn);
    await page.waitForTimeout(700);
    const commentBox = f4.locator('[role="dialog"] textarea, [role="dialog"] input[type="text"]').first();
    if (await commentBox.count()) {
      await humanType(commentBox, 'Approved — FKM validation plan and renewed IATF evidence verified.');
    }
    await humanClick(f4.locator('[role="dialog"] button[type="submit"], [role="dialog"] button:has-text("Approve")').last());
    await page.waitForTimeout(2800);
  }

  // Audit Trail -> Event detail -> Workspace Approved
  await humanClick(f4.locator('a:has-text("Audit Trail")').first());
  await f4.waitForSelector('text=Audit Trail', { timeout: 15000 });
  await page.waitForTimeout(1800);
  const firstAuditRow = f4.locator('tbody tr').first();
  if (await firstAuditRow.count()) {
    await humanClick(firstAuditRow);
    await page.waitForTimeout(2200);
    const closeEvt = f4.locator('aside button[aria-label*="Close"], aside button:has-text("Close")').first();
    if (await closeEvt.isVisible().catch(() => false)) await humanClick(closeEvt);
  }
  await humanHover(f4.locator('button:has-text("Export CSV")').first(), { holdMs: 1200 });

  await humanClick(f4.locator('a:has-text("Workspace")').first());
  await f4.waitForSelector('text=ENGS-69', { timeout: 15000 });
  await page.waitForTimeout(2500);
} catch (err) {
  console.error('RECORDING_ERROR:', err);
  logNote(`Recording script error: ${err.message}`);
  await page.screenshot({ path: 'C:/Users/Larry Mosh/.gemini/antigravity/brain/97f1b478-ad59-48a1-bc52-772af6009656/scratch/record-error.png' }).catch(() => {});
} finally {
  const video = page.video();
  await context.close();
  if (video) {
    const rawPath = await video.path();
    if (trimStartSec > 0.5) {
      try {
        execFileSync(ffmpegExe, ['-y', '-ss', String(trimStartSec), '-i', rawPath, '-c', 'copy', outWebm], {
          stdio: 'inherit',
        });
      } catch {
        fs.copyFileSync(rawPath, outWebm);
      }
    } else {
      fs.copyFileSync(rawPath, outWebm);
    }
    console.log('VIDEO_SAVED_WEBM:', outWebm);
  }
  if (notes.length > 0) {
    fs.appendFileSync(notesPath, `\n## Clean Run Findings (${new Date().toISOString()})\n\n${notes.join('\n')}\n`);
  }
}
