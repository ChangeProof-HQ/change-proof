# AeroVolt (`CHG-904` / `ENGS-48`) — Demo Script

Runtime target: ~4:15 (hard limit 5:00) · Natural spoken delivery (zero em-dashes).

---

## Scene 1: Opening Hook (0:00 to 0:40)

**On screen:** Clean title slide for the first two lines, then cut to Jira/ChangeProof as you talk about Jira and Confluence.  
**On-screen caption during Paragraph 2:** *Industry research (Terwiesch & Loch): Engineering change orders consume 1/3 to 1/2 of engineering capacity.*

> "Approving an engineering change is easy. Proving you checked everything it touches before it ships is the hard part.
>
> In manufacturing and hardware, one change never stays isolated. You update a spec or modify a component, and suddenly work instructions, test plans, and sign-offs across different teams are all affected.
>
> Jira and Confluence already do a great job holding the change tickets, direct links, and documentation. However, links alone don't trace downstream dependencies, or prove that every affected doc and test was actually reviewed before approval.
>
> So we built ChangeProof inside Atlassian Forge to trace the full impact of a change and verify coverage before anything ships. Let me show you how it works."

---

## Scene 2: Settings & Configuration (0:40 to 0:52)

**On screen:** Open **Settings** (`/settings`) in ChangeProof. Briefly scroll past Jira projects, Confluence spaces, coverage threshold, Rovo AI toggle, and notification preferences.

> "First, in Settings, admins choose which Jira projects and Confluence spaces are in scope, set their required coverage threshold, and toggle features like the Rovo AI assistant and escalation alerts."

---

## Scene 3: Part, Supplier & Certification Registry (0:52 to 1:12)

**On screen:** Click **Registry** (`/registry`). Briefly click across **Parts**, **Suppliers**, and **Certifications** (showing the **Actions / Import CSV** menu).

> "Next is the Registry. For teams that need flexibility without buying a separate system, ChangeProof lets you manage parts, suppliers, and compliance certificates right here, or import them in bulk from CSV, with automatic tracking for expiring certifications."

---

## Scene 4: Jira Ticket, Auto-Filled Intake & Live Scan (1:12 to 2:00)

**On screen:**
1. Open Jira ticket `ENGS-48`, briefly show the linked Jira tasks (`ENGS-47`, `ENGS-49`) and Confluence pages (`SPEC-110`, `CONF-904`).
2. Open the **ChangeProof** panel on `ENGS-48` and click **Start impact assessment**.
3. Show Title, Description, `CHG-904`, `2027-01-20`, `High`, and Reason auto-filled from the ticket; pick Owner; click **Start assessment & scan**.
4. Watch the 4-step scan finish, then point to `WI-402` (`Teamwork Graph` badge), the Coverage bar, and the **Gaps** tab.

> "Now let's walk through a real change. Here is a new Jira ticket, `ENGS-48`, linked to a firmware task, a test subtask, and Confluence specs.
>
> Right from the ticket, we open the ChangeProof panel and click Start impact assessment. Notice it automatically pulls the part number, rollout date, risk level, and reason straight from the Jira description.
>
> When we launch the scan, ChangeProof checks direct links, our Registry, and Atlassian's Teamwork Graph. Look at the register: alongside our direct links, Teamwork Graph also discovered `WI-402`, a two-hop work instruction linked inside `SPEC-110` rather than on this ticket.
>
> Up at the top, our real coverage score stays honest. Nothing is marked covered until reviewed, and `Kestrel Precision` is flagged right away because their ISO certificate expires before our rollout date."

---

## Scene 5: Ask AI, Rovo Agent & MCP (2:00 to 2:45)

**On screen:** Click **Ask AI** to open the drawer. Ask *"Why is coverage incomplete?"* (or click the starter chip). Point out the quoted `SPEC-110` rule and the redacted row for any restricted Confluence page (`CONF-904`).

> "To help engineers review faster without guessing, we built a Rovo Impact Agent. Under the hood, it queries the same live register through our read-only Atlassian MCP tools, `get_change_impact` and `get_coverage`, which external engineering agents can use too.
>
> When I ask why coverage is incomplete, it gives a grounded answer quoting `SPEC-110` directly and pointing straight to the open gaps. And if any linked Confluence page is permission-restricted, ChangeProof keeps it counted in coverage while redacting its title and content so private data never leaks."

---

## Scene 6: Review, Resolve Gaps, CCB Packet & Approvals (2:45 to 3:45)

**On screen:**
1. Disposition the open artifacts (`Affected` / `Not affected`) and assign reviewers.
2. Open the **Gaps** tab, resolve the expiring certificate gap with a short note, and click **Recalculate** to watch coverage jump.
3. Click **Generate CCB Packet**, show the versioned **Coverage Statement** and **Export PDF** button, click **Issue Packet**, and record board approval votes.

> "Now let's finish the review. As owners record decisions on each item and resolve the expiring certificate gap with an audit note, coverage updates live.
>
> Once it is ready for review, ChangeProof generates a versioned Change Control Board packet, exportable to PDF, with a clear coverage statement and any remaining conditions.
>
> We issue the packet, and board members record their approval votes directly on the record."

---

## Scene 7: Audit Trail & Forge Architecture Close (3:45 to 4:15)

**On screen:** Click **Audit Trail** (`/audit`) to show the immutable log of scans, dispositions, packet versions, and votes. End on the approved workspace or ChangeProof logo.

> "Finally, every scan, decision, packet version, and vote lands in an append-only Audit Trail built for compliance reviews.
>
> Everything runs serverless on Atlassian Forge, combining Forge SQL, async events, scheduled triggers, Teamwork Graph, Rovo, and Atlassian MCP, so teams can prove what every engineering change touched before anything ships. Thanks for watching."
