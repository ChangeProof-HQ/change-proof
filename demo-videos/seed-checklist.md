# Seed checklist — one story for all 3 videos (real Forge dev site)

Fill `<…>` at seed time; note the real keys in this file before filming.

## 0. Preflight (do not skip)

- [ ] `npm run build` clean; `forge deploy -e development`; app installed on the dev site
- [ ] `npm run dev` tunnel up; ChangeProof opens from Jira global page + issue panel, and Confluence
- [ ] Org admin has granted the Teamwork Graph scopes in `manifest.yml` (`read:graph:*`);
      if a scope is missing the scan shows **Partial** — fix consent before filming, or
      plan to narrate the partial state honestly (Copy 1, Cue 3 note)
- [ ] Rovo agent reachable (`rovo:agent` module); MCP server connects from the chosen client
      and both tools answer for a test key (Copy 2 depends on this — verify first)
- [ ] Browser at 1600×900, notifications/slack muted, test users signed in:
      Maya (change owner), Darius (quality/CCB chair), Sam (supplier quality), Priya (audit)

## 1. Configure (FEAT-008, Settings screen)

- [ ] Project(s) selected; issue types mapped: change, part, supplier, certification
- [ ] Coverage threshold **90%**; stale-document window set
- [ ] Agent enabled; MCP enabled (admin); analytics state noted

## 2. Registry records (FEAT-009/010) — create via Registry UI

- [ ] Part: **SP-1042** seal kit (owner: Maya)
- [ ] Supplier: **NordSeal GmbH**, linked to SP-1042 as material supplier
- [ ] Certification: **IATF 16949, NordSeal — expires 2027-01-20** (before implementation below)

## 3. The change (FEAT-001)

- [ ] Jira issue `<ECO-___>`: “Revise seal material: CR compound → FKM, SP-1042”
      change type **material** (part required), owner Maya, risk **High**
- [ ] Implementation date **2027-02-01** (after the cert expiry → expiring-cert gap is real)
- [ ] Link in Jira/Confluence: drawing DWG-1042 Rev C, work instruction WI-ASSY-17,
      control plan CP-1042, PFMEA PF-1042, test plan TP-1042, training record TR-1042,
      NordSeal cert page, and one **restricted** costing page the filming user cannot read

## 4. Target pre-film state (after one rehearsal scan, off camera)

- [x] Scan complete (Partial — TWG scope consent pending org-admin approval;
      direct links & Registry checked, banner says so)
- [x] Register: 13 artifacts (3 Registry: SP-1042/NordSeal/IATF cert; 6 Confluence
      pages in ENGS; PROC-129/130/131 Jira issues; 1 unverified external datasheet)
- [x] 7 of 13 dispositioned (53.9%; threshold 90% blocks packet)
- [x] Open gaps (9): missing disposition ×5 on camera (TP-1042, PF-1042, PROC-130,
      SP-1042, IATF cert), expiring_certification ×1 (IATF-NORD-2026),
      unreadable/unverified ×1 (external datasheet), unlinked discovery ×1, +1
- [x] No packet issued yet for this change

## 4a. As-seeded actuals (staging install on one-atlas-ixbx.atlassian.net, 2026-12-19)

- Change: **PROC-128** (Task type; part SP-1042; impl. date 2027-02-01; High; owner Ahmad Khidir)
- Registry: part SP-1042 “Seal kit”; supplier SUP-NORD NordSeal GmbH linked Primary;
  cert IATF-NORD-2026 expires 2027-01-20 (status Unverified — placeholder evidence URL)
- Confluence (ENGS): WI-ASSY-17 `11796488`, CP-1042 `11894785`, PF-1042 `11927553`,
  TP-1042 `11960321`, TR-1042 `11763720`, DWG-1042 `11763738`
- Jira: PROC-129 drawing, PROC-130 test, PROC-131 training (all Relates-linked to PROC-128)
- Prep dispositions (off camera): DWG, WI, CP, TR, PROC-129, PROC-131, SUP-NORD = Affected
- Filming note: development-env UI is served via the local tunnel proxy, which Chrome
  blocks (`ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`); film the **staging** install
  (CDN-served) instead. Restore the development install after filming:
  `forge install -e development -s one-atlas-ixbx.atlassian.net -p Jira` (+ Confluence)

## 5. Per-copy starting states (reset between copies)

- Copy 1: state as §4. Filming performs: Ask AI → accept findings → set remaining
  dispositions → resolve expiring-cert gap (renewal audit evidence, dated) → generate + issue packet.
- Copy 2: state as §4 (read-only queries only; MCP/Rovo must not mutate the register).
- Copy 3: packet v1 already generated + issued with exactly 1 open gap (expiring cert);
  filming performs: Darius records conditional approval → Sam renews cert in Registry →
  gap recalculates → Audit Trail filter + CSV export.

## 6. Recording hygiene

- [ ] Rehearse the full Copy 1 run once, timed; note where the scan/agent pause (>5s)
      so the edit can cut inside progress/agent-thinking states instead of dead air
- [ ] Never resolve a gap or disposition off camera after this checklist — all story
      progress must happen on camera, in the order the scripts assume
