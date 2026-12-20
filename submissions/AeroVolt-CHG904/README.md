# AeroVolt (`CHG-904` / `ENGS-48`) — Codegeist 2026 Demo Scenario

Category: **Apps for Specialized Industries**  
Bonus tracks evidenced: **Best Rovo Agents**, **Best Atlassian MCP Server Apps**, **Best Teamwork Graph Integration**

## Files

| File | Purpose |
|---|---|
| `voiceover-script.md` | Full 7-scene spoken script (~4:15) + on-screen cues |

## Seeded Dataset (`one-atlas-ixbx.atlassian.net`)

- **Jira (`ENGS`):**
  - `ENGS-48` (Hero Change Ticket): *Upgrade thermal cut-off sensor to Rev B on AeroVolt 150kW Charger*
  - `ENGS-47` (Linked Task): *Update firmware thermal trip threshold & bench test*
  - `ENGS-49` (Child Subtask): *Thermal runaway & Hi-Pot chamber verification*
- **Confluence (`ENGS`):**
  - `SPEC-110`: *AeroVolt 150kW Thermal Cut-Off Sensor Spec* (linked directly on `ENGS-48`, embeds link to `WI-402`)
  - `WI-402`: *Assembly Torque & Thermal Paste Work Instruction* (2-hop discovery via Teamwork Graph)
  - `CONF-904`: *Kestrel Precision Sole-Source Pricing & NDA* (permission-redaction test case)
- **Registry:**
  - Part `CHG-904`: *Thermal Cut-Off Sensor Assembly (AeroVolt 150kW)*
  - Supplier `SUP-201` (*Nordic Thermals AB*) with valid `UL-2231-NT-8841` (expires `2027-11-30`)
  - Supplier `SUP-202` (*Kestrel Precision*) with expiring `ISO-9001-KP-4412` (expires `2027-01-05`, before `2027-01-20` target date)
