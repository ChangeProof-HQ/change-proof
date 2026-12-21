import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/Larry Mosh/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright');

const profileDir = path.resolve('C:/Users/Larry Mosh/.gemini/antigravity/brain/97f1b478-ad59-48a1-bc52-772af6009656/scratch/pw-profile');
const CP_BASE = 'https://one-atlas-ixbx.atlassian.net/jira/apps/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e';

const context = await chromium.launchPersistentContext(profileDir, {
  executablePath: 'C:/Users/Larry Mosh/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
  headless: true,
  viewport: { width: 1600, height: 900 },
});

const page = context.pages()[0] || (await context.newPage());
await page.goto(`${CP_BASE}/registry?tab=suppliers`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(7000);

const fReg = page.frames().find((fr) => fr.url().includes('cdn.prod.atlassian-dev.net'));
async function selectOpt(triggerId, text) {
  await fReg.locator(`#${triggerId}`).click();
  await page.waitForTimeout(350);
  await fReg.locator(`[role="option"]:has-text("${text}")`).first().click();
  await page.waitForTimeout(250);
}

// 1. SUP-302
if ((await fReg.locator('text=SUP-302').count()) === 0) {
  await fReg.locator('button:has-text("Add supplier")').first().click();
  await page.waitForTimeout(1000);
  await fReg.locator('#registry-supplier-code').fill('SUP-302');
  await fReg.locator('#registry-supplier-name').fill('Apex Precision Seals GmbH');
  await selectOpt('registry-supplier-risk', 'High');
  await fReg.locator('#registry-supplier-contact-name').fill('Quality Desk');
  await fReg.locator('#registry-supplier-contact-email').fill('quality@apexpseals.example');
  await fReg.locator('[role="dialog"] button:has-text("Add supplier")').click();
  await page.waitForTimeout(3500);
}

// 2. BRK-205 linked to SUP-302
await fReg.locator('button[role="tab"]:has-text("Parts")').first().click();
await page.waitForTimeout(2000);
if ((await fReg.locator('text=BRK-205').count()) === 0) {
  await fReg.locator('button:has-text("Add part")').first().click();
  await page.waitForTimeout(1200);
  await fReg.locator('#registry-part-number').fill('BRK-205');
  await fReg.locator('#registry-part-name').fill('Hydraulic Brake Caliper Assembly Rev B');
  await fReg.locator('#registry-part-description').fill('Front hydraulic brake caliper assembly with FKM-compatible seal bore.');
  await fReg.locator('[role="dialog"] button:has-text("Add supplier")').click();
  await page.waitForTimeout(500);
  await selectOpt('registry-part-supplier-0', 'SUP-302');
  await fReg.locator('[role="dialog"] button:has-text("Add part")').click();
  await page.waitForTimeout(3500);
}

// 3. CERT-IATF-2026-901 on SUP-302
await fReg.locator('button[role="tab"]:has-text("Certifications")').first().click();
await page.waitForTimeout(2000);
if ((await fReg.locator('text=CERT-IATF-2026-901').count()) === 0) {
  await fReg.locator('button:has-text("Add certificate")').first().click();
  await page.waitForTimeout(1200);
  await selectOpt('registry-cert-type', 'IATF 16949');
  await fReg.locator('#registry-cert-number').fill('CERT-IATF-2026-901');
  await selectOpt('registry-cert-scope', 'Supplier');
  await selectOpt('registry-cert-supplier', 'SUP-302');
  await fReg.locator('#registry-cert-issued').fill('2025-12-30');
  await fReg.locator('#registry-cert-expires').fill('2026-12-30');
  await fReg.locator('#registry-cert-evidence').fill('https://one-atlas-ixbx.atlassian.net/wiki/spaces/ENGS/pages/12615683');
  await fReg.locator('[role="dialog"] button:has-text("Add certificate")').click();
  await page.waitForTimeout(3500);
}
const row901 = fReg.locator('tr:has-text("CERT-IATF-2026-901")').first();
if (await row901.count()) {
  await row901.locator('button:has-text("Open")').first().click();
  await page.waitForTimeout(2000);
  const vBtn = fReg.locator('button:has-text("Verify certificate")');
  if (await vBtn.count()) {
    await vBtn.click();
    await page.waitForTimeout(3000);
  }
}

// 4. Create fresh Ticket 1 & Ticket 2 in Jira
await page.goto('https://one-atlas-ixbx.atlassian.net/jira/your-work', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
const tickets = await page.evaluate(async () => {
  const postJson = async (url, body) => {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Atlassian-Token': 'no-check' },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const adf = (text) => ({
    type: 'doc',
    version: 1,
    content: text.split('\n').map((line) => ({
      type: 'paragraph',
      content: line ? [{ type: 'text', text: line }] : [],
    })),
  });

  const t1 = await postJson('/rest/api/3/issue', {
    fields: {
      project: { key: 'ENGS' },
      issuetype: { id: '10002' },
      summary: 'Qualify alternate thermal pad for ECU-108',
      description: adf(
        'Change Type: material\nRisk Level: medium\nTarget Implementation Date: 2027-02-01\nReason for Change: Qualify secondary thermal pad vendor to prevent line shortage.',
      ),
    },
  });

  const t2 = await postJson('/rest/api/3/issue', {
    fields: {
      project: { key: 'ENGS' },
      issuetype: { id: '10002' },
      summary: 'Replace brake caliper piston seal material on BRK-205',
      description: adf(
        'Part Number: BRK-205\nChange Type: design\nRisk Level: high\nTarget Implementation Date: 2027-01-15\nReason for Change: Upgrade piston seal compound from NBR to FKM to eliminate high-temperature weeping.',
      ),
    },
  });

  const t2Key = t2.data?.key;
  if (t2Key) {
    await postJson('/rest/api/3/issueLink', {
      type: { name: 'Relates' },
      inwardIssue: { key: t2Key },
      outwardIssue: { key: 'ENGS-52' },
    });
    await postJson(`/rest/api/3/issue/${t2Key}/remotelink`, {
      globalId: 'appId=confluence&pageId=12615683',
      application: { type: 'com.atlassian.confluence', name: 'Confluence' },
      relationship: 'Wiki Page',
      object: {
        url: 'https://one-atlas-ixbx.atlassian.net/wiki/spaces/ENGS/pages/12615683',
        title: 'WI-204: Brake Caliper Assembly & Torque Spec',
      },
    });
    await postJson(`/rest/api/3/issue/${t2Key}/remotelink`, {
      globalId: 'external-datasheet-fkm-brk205',
      application: { type: 'com.example.vendor', name: 'Vendor Portal' },
      relationship: 'Datasheet',
      object: {
        url: 'https://apexhydraulics.example/datasheets/FKM-seal-spec.pdf',
        title: 'FKM Seal Material Datasheet (External)',
      },
    });
  }

  return { ticket1: t1.data?.key, ticket2: t2Key };
});
console.log('CLEAN_READY_TICKETS:', JSON.stringify(tickets));

await context.close();
