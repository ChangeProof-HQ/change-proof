import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(
  'C:/Users/Larry Mosh/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright',
);

const profileDir = path.resolve(
  'C:/Users/Larry Mosh/.gemini/antigravity/brain/97f1b478-ad59-48a1-bc52-772af6009656/scratch/pw-profile',
);
const videoDir = path.resolve(
  'C:/Users/Larry Mosh/.gemini/antigravity/brain/d280c758-32f9-4767-be59-2dae423915c6/scratch/scene3-raw-video',
);
const outDir = path.resolve('pitch_deck/hyperframes/assets/scenes/3');
const outWebm = path.join(outDir, 'scene-3-raw.webm');
const outTrimmedWebm = path.join(outDir, 'scene-3-trimmed.webm');
const notesPath = path.join(outDir, 'scene-3-notes.md');
const ffmpegExe =
  'C:/Users/Larry Mosh/AppData/Local/ms-playwright/ffmpeg-1013/ffmpeg-win64.exe';

const CP_BASE =
  'https://one-atlas-ixbx.atlassian.net/jira/apps/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e';
const TICKET_URL = 'https://one-atlas-ixbx.atlassian.net/browse/ENGS-72';

fs.mkdirSync(videoDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(videoDir)) {
  fs.unlinkSync(path.join(videoDir, f));
}

const notes = [];
const recordingStartMs = Date.now();
let trimStartSec = 0;

function mark(label) {
  const elapsed = ((Date.now() - recordingStartMs) / 1000).toFixed(2);
  const rel = Math.max(0, Number(elapsed) - trimStartSec).toFixed(2);
  const line = `[t=${elapsed}s | rel=${rel}s] ${label}`;
  console.log(line);
  notes.push(`- ${line}`);
}

const context = await chromium.launchPersistentContext(profileDir, {
  executablePath:
    'C:/Users/Larry Mosh/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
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

/**
 * Moves the cursor along a subtle quadratic Bezier arc with ease-in-out timing
 * so pointer trajectories look natural rather than robotic straight lines.
 */
async function moveCursorTo(targetX, targetY, { durationMs = 520, steps = 26 } = {}) {
  const startX = cursorX;
  const startY = cursorY;
  const dx = targetX - startX;
  const dy = targetY - startY;
  const dist = Math.hypot(dx, dy);
  if (dist < 2) return;

  // Subtle perpendicular arc proportional to distance, capped cleanly.
  const arcSign = dx >= 0 ? -1 : 1;
  const arcOffset = Math.min(34, Math.max(6, dist * 0.1)) * arcSign;
  const nx = -dy / dist;
  const ny = dx / dist;
  const ctrlX = (startX + targetX) / 2 + nx * arcOffset;
  const ctrlY = (startY + targetY) / 2 + ny * arcOffset;

  const actualSteps = Math.max(14, Math.min(40, Math.round((dist / 22) + steps * 0.4)));
  const stepDelay = Math.max(12, Math.round(durationMs / actualSteps));

  for (let i = 1; i <= actualSteps; i++) {
    const raw = i / actualSteps;
    const t = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
    const omt = 1 - t;
    const x = omt * omt * startX + 2 * omt * t * ctrlX + t * t * targetX;
    const y = omt * omt * startY + 2 * omt * t * ctrlY + t * t * targetY;
    await page.mouse.move(x, y);
    await page
      .evaluate(([cx, cy]) => window.__setDemoCursor?.(cx, cy), [x, y])
      .catch(() => {});
    await page.waitForTimeout(stepDelay);
  }
  cursorX = targetX;
  cursorY = targetY;
}

async function smoothWheel(totalDeltaY, { durationMs = 650, steps = 16 } = {}) {
  let scrolled = 0;
  const stepDelay = Math.max(16, Math.round(durationMs / steps));
  for (let i = 1; i <= steps; i++) {
    const raw = i / steps;
    const eased = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
    const targetTotal = Math.round(totalDeltaY * eased);
    const delta = targetTotal - scrolled;
    scrolled = targetTotal;
    if (delta !== 0) {
      await page.mouse.wheel(0, delta);
    }
    await page.waitForTimeout(stepDelay);
  }
}

async function bringIntoViewSmoothly(locator, desiredTopY = 320) {
  for (let attempt = 0; attempt < 14; attempt++) {
    const box = await locator.boundingBox();
    if (!box) {
      await locator.scrollIntoViewIfNeeded().catch(() => {});
      return;
    }
    if (box.y >= 160 && box.y + box.height <= 800) {
      return;
    }
    // Keep mouse over the main content column (not Jira's right sidebar or sticky header)
    // so mouse.wheel always scrolls the primary scroll container.
    if (cursorX > 1100 || cursorX < 100 || cursorY < 160 || cursorY > 820) {
      await moveCursorTo(600, 450, { durationMs: 260 });
    }
    const diff = box.y - desiredTopY;
    await smoothWheel(Math.max(-520, Math.min(520, diff)), { durationMs: 420, steps: 12 });
    await page.waitForTimeout(120);
  }
}

async function humanHover(locator, { holdMs = 850, moveMs = 540, desiredTopY = 300 } = {}) {
  await bringIntoViewSmoothly(locator, desiredTopY);
  await page.waitForTimeout(120);
  const box = await locator.boundingBox();
  if (!box) return;
  const tx = box.x + Math.min(box.width * 0.5, Math.max(16, box.width * 0.35));
  const ty = box.y + box.height / 2;
  await moveCursorTo(tx, ty, { durationMs: moveMs });
  await page.waitForTimeout(holdMs);
}

async function humanClick(locator, { hoverMs = 280, moveMs = 500, desiredTopY = 320 } = {}) {
  await bringIntoViewSmoothly(locator, desiredTopY);
  await page.waitForTimeout(140);
  const box = await locator.boundingBox();
  if (!box) {
    await locator.click();
    return;
  }
  const tx = box.x + box.width / 2;
  const ty = box.y + box.height / 2;
  await moveCursorTo(tx, ty, { durationMs: moveMs });
  await page.waitForTimeout(hoverMs);
  await page
    .evaluate(([cx, cy]) => window.__demoClickRipple?.(cx, cy), [tx, ty])
    .catch(() => {});
  await page.mouse.click(tx, ty);
}

async function humanType(locator, text, { delayMs = 34 } = {}) {
  await humanClick(locator, { hoverMs: 180, moveMs: 400 });
  await locator.fill('');
  await page.keyboard.type(text, { delay: delayMs });
}

async function ensureAppSidebarCollapsed(frame) {
  const btn = frame
    .locator('button[aria-label="Collapse sidebar"][aria-expanded="true"]')
    .first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click().catch(() => {});
    await page.waitForTimeout(450);
  }
}

async function getAppFrame() {
  for (let i = 0; i < 40; i++) {
    const f = page.frames().find((fr) => fr.url().includes('cdn.prod.atlassian-dev.net'));
    if (f) return f;
    await page.waitForTimeout(400);
  }
  throw new Error('Timed out waiting for ChangeProof iframe');
}

async function selectCustomOption(frame, triggerId, optionText) {
  await humanClick(frame.locator(`#${triggerId}`));
  await page.waitForTimeout(350);
  await humanClick(frame.locator(`[role="option"]:has-text("${optionText}")`).first(), {
    hoverMs: 220,
    moveMs: 320,
  });
  await page.waitForTimeout(220);
}

try {
  // === SHOT 3.1: Impact Workspace ===
  mark('Shot 3.1: Opening Impact Workspace');
  await page.goto(CP_BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const f1 = await getAppFrame();
  await f1.waitForSelector('text=Total ECOs', { timeout: 25000 });
  await f1.waitForSelector('tbody tr', { timeout: 25000 });
  await ensureAppSidebarCollapsed(f1);
  await page.waitForTimeout(900);

  trimStartSec = Math.max(0, Number(((Date.now() - recordingStartMs) / 1000 - 0.2).toFixed(2)));
  console.log('TRIM_START_SEC:', trimStartSec);
  await page
    .evaluate(([cx, cy]) => window.__setDemoCursor?.(cx, cy), [cursorX, cursorY])
    .catch(() => {});

  mark('Shot 3.1: Sweep Total ECOs -> Average coverage -> Open gaps');
  await humanHover(f1.locator('text=Total ECOs').first(), { holdMs: 1100, moveMs: 560 });
  await humanHover(f1.locator('text=Average coverage').first(), { holdMs: 1100, moveMs: 520 });
  await humanHover(f1.locator('text=Open gaps').first(), { holdMs: 1100, moveMs: 520 });

  mark('Shot 3.1: Hover active ECOs list below');
  await humanHover(f1.locator('tbody tr').nth(1), { holdMs: 900, moveMs: 540 });
  await smoothWheel(260, { durationMs: 700, steps: 14 });
  await page.waitForTimeout(900);

  // === SHOT 3.2: Jira Ticket ENGS-72 ===
  mark('Shot 3.2: Navigating to ENGS-72');
  await page.goto(TICKET_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('button:has-text("ChangeProof")', { timeout: 30000 });
  await page.waitForTimeout(1800);
  await page
    .evaluate(([cx, cy]) => window.__setDemoCursor?.(cx, cy), [cursorX, cursorY])
    .catch(() => {});

  mark('Shot 3.2: Ticket summary & description');
  await humanHover(page.locator('h1').first(), { holdMs: 1300, moveMs: 500, desiredTopY: 140 });

  mark('Shot 3.2: Subtasks');
  await humanHover(page.locator('text=Subtasks').first(), {
    holdMs: 1100,
    moveMs: 520,
    desiredTopY: 220,
  });

  mark('Shot 3.2: Designs (Figma embed)');
  await humanHover(page.locator('text=Designs').first(), {
    holdMs: 1100,
    moveMs: 520,
    desiredTopY: 220,
  });

  mark('Shot 3.2: Linked work items');
  await humanHover(page.locator('text=Linked work items').first(), {
    holdMs: 1100,
    moveMs: 520,
    desiredTopY: 200,
  });

  mark('Shot 3.2: Confluence content');
  const confLink = page.locator('a:has-text("ECN-2026-044")').first();
  await humanHover(confLink, { holdMs: 900, moveMs: 520, desiredTopY: 380 });

  // === SHOT 3.3: Confluence Preview Drawer ===
  mark('Shot 3.3: Open Confluence preview drawer');
  await humanClick(confLink, { hoverMs: 250, moveMs: 360, desiredTopY: 380 });

  let confFrame = null;
  for (let i = 0; i < 40; i++) {
    confFrame = page.frames().find((fr) => fr.url().includes('/wiki/spaces/ENGS/pages/13533185'));
    if (confFrame) {
      const hasInner = await confFrame
        .locator('text=Downstream Controlled Documents')
        .isVisible()
        .catch(() => false);
      if (hasInner) break;
    }
    await page.waitForTimeout(350);
  }
  await page.waitForTimeout(900);

  if (confFrame) {
    const innerLink1 = confFrame
      .locator('text=Material Qualification & Dielectric Aging Test Matrix')
      .first();
    if (await innerLink1.isVisible().catch(() => false)) {
      await humanHover(innerLink1, { holdMs: 1200, moveMs: 540, desiredTopY: 340 });
    }
    const innerLink2 = confFrame.locator('text=Line 3 Dispense Process PFMEA').first();
    if (await innerLink2.isVisible().catch(() => false)) {
      await humanHover(innerLink2, { holdMs: 1000, moveMs: 460, desiredTopY: 380 });
    }
  } else {
    await page.waitForTimeout(1800);
  }

  mark('Shot 3.3: Close Confluence preview drawer');
  const drawerClose = page.locator('button:has-text("Close")').first();
  await humanClick(drawerClose, { hoverMs: 220, moveMs: 500, desiredTopY: 80 });
  await page.waitForTimeout(800);

  // === SHOT 3.4: ChangeProof Jira Issue Panel ===
  mark('Shot 3.4: Scroll to ChangeProof DEV panel');
  await moveCursorTo(600, 500, { durationMs: 420 });
  const cpIframe = page.locator('iframe[src*="cdn.prod.atlassian-dev.net"]').first();
  await bringIntoViewSmoothly(cpIframe, 240);
  await smoothWheel(320, { durationMs: 550, steps: 12 });

  const f2 = await getAppFrame();
  await f2.waitForSelector('button:has-text("Start impact assessment")', { timeout: 25000 });
  await page.waitForTimeout(900);

  const startBtn = f2.locator('button:has-text("Start impact assessment")').first();
  await humanHover(startBtn, { holdMs: 900, moveMs: 540, desiredTopY: 420 });
  mark('Shot 3.4: Click Start impact assessment');
  await humanClick(startBtn, { hoverMs: 240, moveMs: 320, desiredTopY: 420 });

  // === SHOT 3.5: Pre-filled form & launch scan ===
  await f2.waitForSelector('#start-change-part', { timeout: 15000 });
  await page.waitForTimeout(1600);
  mark('Shot 3.5: Pre-filled form loaded');

  await selectCustomOption(f2, 'start-change-type', 'Material');
  await selectCustomOption(f2, 'start-change-risk', 'High');

  const dateInput = f2.locator('#start-change-date');
  await humanClick(dateInput, { hoverMs: 180, moveMs: 400 });
  await dateInput.fill('2027-01-15');
  await page.waitForTimeout(350);

  const reasonInput = f2.locator('#start-change-reason');
  const existingReason = await reasonInput.inputValue().catch(() => '');
  if (!existingReason.trim()) {
    await humanType(
      reasonInput,
      'Eliminate 320 A thermal throttling and qualify dual-source 6.0 W/m·K phase-change TIM pad.',
      { delayMs: 24 },
    );
  }
  await page.waitForTimeout(500);

  const launchBtn = f2.locator('button[type="submit"]:has-text("Start assessment & scan")').first();
  mark('Shot 3.5: Click Start assessment & scan');
  await humanClick(launchBtn, { hoverMs: 320, moveMs: 480, desiredTopY: 520 });

  // === SHOT 3.6: Parallel discovery & Teamwork Graph ===
  mark('Shot 3.6: Waiting for scan progress & completion');
  await f2.waitForSelector('text=Teamwork Graph', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const twgStep = f2.locator('text=Teamwork Graph').first();
  if (await twgStep.isVisible().catch(() => false)) {
    await humanHover(twgStep, { holdMs: 1600, moveMs: 520, desiredTopY: 320 });
  }

  await f2.waitForSelector('text=Scan complete', { timeout: 90000 }).catch(() => {
    notes.push('- WARNING: Scan did not reach "Scan complete" within 90s.');
  });
  mark('Shot 3.6/3.7: Scan complete');
  await page.waitForTimeout(1800);

  // === SHOT 3.7: Impact Register & provenance pills ===
  mark('Shot 3.7: Reviewing Impact Register provenance pills');
  const rows = f2.locator('tbody tr');
  const rowCount = await rows.count();
  console.log('Impact Register row count:', rowCount);
  notes.push(`- Impact Register row count: ${rowCount}`);

  if (rowCount > 0) {
    await humanHover(rows.nth(0), { holdMs: 1100, moveMs: 500, desiredTopY: 300 });
  }
  if (rowCount > 3) {
    await humanHover(rows.nth(3), { holdMs: 1100, moveMs: 540, desiredTopY: 340 });
  }
  if (rowCount > 6) {
    await humanHover(rows.nth(6), { holdMs: 1100, moveMs: 540, desiredTopY: 360 });
  }

  // === SHOT 3.8: Open Gaps ===
  const gapsTab = f2.locator('button[role="tab"]:has-text("Open Gaps")').first();
  mark('Shot 3.8: Clicking Open Gaps tab');
  await humanClick(gapsTab, { hoverMs: 300, moveMs: 540, desiredTopY: 220 });
  await page.waitForTimeout(1800);

  const gapRow = f2.locator('tbody tr, [class*="gap"]').first();
  if (await gapRow.isVisible().catch(() => false)) {
    await humanHover(gapRow, { holdMs: 2200, moveMs: 520, desiredTopY: 360 });
  } else {
    await page.waitForTimeout(2200);
  }
  mark('Shot 3.8: Scene 3 end');
} finally {
  await context.close();
}

const rawFiles = fs.readdirSync(videoDir).filter((f) => f.endsWith('.webm'));
if (rawFiles.length > 0) {
  const srcWebm = path.join(videoDir, rawFiles[0]);
  fs.copyFileSync(srcWebm, outWebm);
  console.log('Saved raw webm:', outWebm);

  execFileSync(
    ffmpegExe,
    [
      '-y',
      '-ss',
      String(trimStartSec),
      '-i',
      outWebm,
      '-vf',
      'scale=1600:900,fps=25',
      '-c:v',
      'libvpx-vp9',
      '-crf',
      '22',
      '-b:v',
      '0',
      '-an',
      outTrimmedWebm,
    ],
    { stdio: 'inherit' },
  );
  console.log('Saved trimmed webm:', outTrimmedWebm);
}

fs.writeFileSync(
  notesPath,
  `# Scene 3 Recording Notes (ENGS-72)\n\n- Trim start: ${trimStartSec}s\n${notes.join('\n')}\n`,
  'utf8',
);
console.log('Saved notes:', notesPath);
