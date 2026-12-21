# Demo Run Notes & Script Alignment Log

**Environment:** `https://one-atlas-ixbx.atlassian.net` (ChangeProof `DEV` install: `36ed7d84-512d-4eb1-a956-4dfbecff3f01 / 552fba13-d6f5-4ee5-8335-a7ef66eb080e`)

## Seeded Demo Data

- **Part:** `BRK-204` — *Hydraulic Brake Caliper Assembly* (`Active`, linked to `SUP-301` as `primary`)
- **Supplier:** `SUP-301` — *Apex Precision Hydraulics* (`Approved`, `High` risk)
- **Expiring Certificate:** `CERT-IATF-2026-881` (`IATF 16949`, scope `Supplier: SUP-301`, expires `2026-12-30`, verified -> `Expiring` status, evidence linked to `WI-204`)
- **Confluence Work Instruction:** `WI-204: Brake Caliper Assembly & Torque Spec` (Page ID `12615683`, space `ENGS`)
- **Linked Jira Test Task:** `ENGS-52` — *Test Plan: Bench Pressure & Leak Validation for BRK-204* (linked via `Relates` to `ENGS-54`)
- **Ticket 1 (Scene 3 Shot A — `Impact Workspace -> Create change`):** `ENGS-53` — *Qualify alternate thermal pad for ECU-108*
- **Ticket 2 (Scene 3 Shot B — Jira Issue Panel `Start impact assessment`, plus Scenes 4 & 5):** `ENGS-54` — *Replace brake caliper piston seal material on BRK-204* (linked to `ENGS-52` and `WI-204`)

## Observations & Script Mismatches

1. **Scene 2 (`Projects & Data Scopes`):** On an already-configured install, `Projects & Data Scopes` renders the `Jira projects in scope` checkbox list; the `requestedScopes` list only renders during first-run Setup Mode.
2. **Scene 2 (Rovo & MCP toggles):** Both `Enable Rovo agent and AI drafting` and `Enable read-only MCP tools` are already enabled on this environment.
3. **Scene 3(1) (`Impact Workspace` summary cards):** The first summary card is labeled **`Total ECOs`** (followed by **`Average coverage`** and **`Open gaps`**), rather than `"Changes at risk"`.
4. **Scene 3(3) (Jira Issue Panel buttons):** Both `ChangeProof DEV` and `ChangeProof STG` are installed on `one-atlas-ixbx.atlassian.net`, so two `ChangeProof` buttons appear on the issue toolbar. `DEV` (the first button) has the `Start impact assessment` flow.
5. **Scene 3(4) (`Restricted` artifact):** Pages created by the active recording user (`Akintayo Lanre Moshood`) are readable by that user, so `ENGS-54`'s fresh scan will show readable Confluence/Jira/Registry artifacts rather than a `Restricted` row unless a separate user's restricted page is linked.
6. **Scene 5(2) (Board approval checklist):** For `Hardware -> High`, all required roles configured in `CCB Approval Policy` must be approved before the overall change status flips to `Approved`.
7. **Scene 5(4) (Rovo Chat):** Opening `Ask Rovo` in Jira depends on live Atlassian Rovo availability/quota in the host UI; if it is slow or requires extra navigation, we can keep the closing shot cleanly on ChangeProof `Audit Trail` / `Impact Workspace`.

## Live Run Findings (2026-12-20T20:27:44.956Z)

- Recording script error: locator.boundingBox: Timeout 30000ms exceeded.
Call log:
[2m  - waiting for locator('#intake-change-type')[22m


## Live Run Findings (2026-12-20T20:32:51.128Z)

- Could not find Create change submit button in Shot A
- ENGS-54 link not found in CertificateDetailDrawer; navigating directly
- Recording script error: locator.boundingBox: Timeout 30000ms exceeded.
Call log:
[2m  - waiting for locator('[role="dialog"] button:has-text("Generate packet")').first()[22m


## Clean Run Findings (2026-12-20T23:55:47.802Z)

- Generate packet still disabled on ENGS-56 after resolving gaps

## Clean Run Findings (2026-12-21T00:16:33.841Z)

- Recording script error: locator.boundingBox: Timeout 30000ms exceeded.
Call log:
[2m  - waiting for locator('aside button[aria-label*="Close"], aside button:has-text("Close")').first()[22m


## Clean Run Findings (2026-12-21T00:20:46.605Z)

- Scan did not reach "Scan complete" within 45s on ENGS-59
- Recording script error: page.goto: net::ERR_CONNECTION_TIMED_OUT at https://one-atlas-ixbx.atlassian.net/jira/apps/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e/registry?tab=certifications
Call log:
[2m  - navigating to "https://one-atlas-ixbx.atlassian.net/jira/apps/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e/registry?tab=certifications", waiting until "domcontentloaded"[22m


## Clean Run Findings (2026-12-21T00:25:25.857Z)

- Recording script error: page.goto: net::ERR_NETWORK_CHANGED at https://one-atlas-ixbx.atlassian.net/jira/apps/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e/changes/ENGS-40
Call log:
[2m  - navigating to "https://one-atlas-ixbx.atlassian.net/jira/apps/36ed7d84-512d-4eb1-a956-4dfbecff3f01/552fba13-d6f5-4ee5-8335-a7ef66eb080e/changes/ENGS-40", waiting until "domcontentloaded"[22m


## Clean Run Findings (2026-12-21T00:29:04.694Z)

- Recording script error: locator.boundingBox: Timeout 30000ms exceeded.
Call log:
[2m  - waiting for locator('aside button[aria-label*="Close"], aside button:has-text("Close")').first()[22m


## Clean Run Findings (2026-12-21T00:42:37.137Z)

- Generate packet still disabled on ENGS-63 after resolving gaps

## Clean Run Findings (2026-12-21T01:07:30.940Z)

- Generate packet still disabled on ENGS-65 after resolving gaps

## Clean Run Findings (2026-12-21T01:22:23.158Z)

- Generate packet still disabled on ENGS-67 after resolving gaps
