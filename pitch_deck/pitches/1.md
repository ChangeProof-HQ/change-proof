Scene 1
Signing off on an engineering change takes seconds. Proving you checked everything it touches does not.

[Visual: In Jira, show an engineering change ticket status/approval dropdown, then cut to ChangeProof's Change Workspace showing an incomplete Coverage bar and open gaps.]

In manufacturing and hardware, one change never stays isolated. You update a spec or modify a component, and suddenly work instructions, test plans, and sign-offs across different teams are all affected.

[Visual: Scroll through the Impact Register in ChangeProof showing linked Confluence pages, Jira work items, and supply-chain part/supplier/certificate rows tied to one change.]

Peer-reviewed research on complex manufacturing development found that engineering change orders can consume one-third to one-half of engineering capacity (Terwiesch & Loch, Journal of Product Innovation Management, 1999).

[Visual: Keep the Impact Workspace / Register visible with a clean on-screen overlay: "1/3–1/2 of engineering capacity consumed by ECOs (Terwiesch & Loch, 1999)".]

Welcome to ChangeProof, built natively on Atlassian Forge. It traces the full impact of an engineering change across Jira, Confluence, multi-hop links, and your supply chain, and proves every affected item is covered before the change is approved and executed. 

[Visual: Quick montage inside Jira Cloud showing ChangeProof's Impact Workspace, Change Workspace scan, and CCB Packet Coverage Statement.]

Let me show you how it works.

[Visual: Open the ChangeProof Settings screen.]


Scene 2
1. Projects & Data Scopes (~6 seconds)

"In Projects and Data Scopes, admins review the permissions ChangeProof uses and pick which Jira projects are active."

[Visual: On Settings under "Projects & Data Scopes", check the active projects under "Jira projects in scope".]

2. Issue Type Mapping (~7 seconds)

"Issue Type Mapping connects your existing Jira issue types to ChangeProof changes, parts, suppliers, and certificates so teams keep their normal workflow."

[Visual: In "Issue Type Mapping", open the Select dropdowns mapping Jira issue types to Change, Part, Supplier, and Certification.]

3. CCB Approval Policy (~8 seconds)

"And under CCB Approval Policy, you set board voting deadlines and choose which roles must sign off based on change category and risk level."

[Visual: Under "CCB Approval Policy", show "Default voting deadline (days)" and check required roles across Low/Medium/High risk for Software/Process/Documentation and Hardware (Design/Material/Supplier).]

4. "Right below that, admins can also turn on Rovo AI drafting and read-only MCP tools".

[Visual: Scroll down to the toggles, switch on "Enable Rovo agent and AI drafting" and "Enable read-only MCP tools", then click "Save configuration".]

Scene 3
1. Impact Workspace (~5 seconds)

"Here in the Impact Workspace, you immediately see every change in scope—with total ECOs, average coverage, and open gaps right at the top."

[Visual: On Impact Workspace, pan across the top summary cards ("Total ECOs", "Average coverage", "Open gaps") and the change table.]

2. Create from ChangeProof (~6 seconds)

"From here, clicking Create change lets you pick a Jira ticket, auto-fill the details straight from Jira, and save the change in seconds."

[Visual (Shot A — Ticket 1 in ChangeProof): Click "Create change", pick Ticket 1 from the Jira picker, show the auto-filled fields, and save.]

3. Or Start Straight Inside Jira (~8 seconds)

"Or you don't even have to leave Jira." [Switch to Ticket 2 in Jira] "Right inside a ticket, opening ChangeProof and clicking Start impact assessment parses the ticket description into the form automatically—and one click launches the scan."

[Visual (Shot B — Ticket 2 in Jira): Open Ticket 2 in Jira, click ChangeProof in the issue panel, click "Start impact assessment", show the parsed fields (part, risk level, target date, reason), and click "Start assessment & scan".]

4. Register, Access Boundaries & Gaps (~9 seconds)

"Once the scan finishes, the Impact Register maps every linked item across Jira, Confluence, Teamwork Graph, and your supply chain—keeping restricted or unverified external items safely redacted—while the Coverage tab surfaces missing links and expiring supplier certificates as open gaps."

[Visual: Show the completed scan in the Register tab with relationships and an "Unverified" / redacted badge, then click the Open Gaps tab to show the Coverage bar and Gap table.]

Scene 4
1. AI-Assisted Assessment with Human Sign-Off (~9 seconds)

"Now we need to turn those unknown items into verified decisions. Clicking Ask agent opens the Rovo Impact Agent right alongside the register. Running Analyze impact with AI gives us cited findings grounded in readable Jira and Confluence items—and nothing changes until an engineer selects what they agree with and clicks Confirm dispositions."

[Visual: On Change Workspace, click "Ask agent" -> click "Analyze impact with AI" -> point to the cited findings -> check the findings -> click "Confirm dispositions" -> "Apply dispositions", showing the Register and Coverage bar update.]

2. Supply Chain Registry & Certificate Renewal (~11 seconds)

"To close the remaining supply-chain gap, we hop into the Registry, where ChangeProof tracks parts, suppliers, and compliance certificates together. Under Certifications, we can spot the expiring supplier certificate, open its detail drawer, and hit Renew certificate with updated dates and evidence."

[Visual: Click "Registry" in the left sidebar (briefly showing the Parts, Suppliers, and Certifications tabs). Click "Certifications", select the expiring/expired certificate tied to your demo part/supplier, click "Renew certificate" in the drawer, enter the new expiry date and evidence link, and save.]

3. Round-Trip Back to Change Workspace (~6 seconds)

"Right from that same drawer, clicking the linked change takes us straight back to our Change Workspace—where the gap is cleared, coverage clears the threshold, and Generate packet unlocks."

[Visual: Still inside the Certificate detail drawer under "Linked changes", click the demo change key link. Land straight back on Change Workspace with the green Coverage bar above threshold and "Generate packet" enabled.]

Scene 5
1. CCB Packet & Coverage Statement (~8 seconds)

"Clicking Generate packet builds a versioned Change Control Board packet—complete with a Coverage Statement proving what was checked, what was resolved, and any restricted items that stayed redacted. From here, Issue packet locks in the required board roles and voting deadline from our policy and opens the change for sign-off."

[Visual: On Change Workspace, click "Generate packet" -> confirm to open the CCB Packet screen. Pan over the Coverage statement and evidence summary, then click "Issue packet" -> confirm the inherited required roles and voting deadline.]

2. Role-Based Board Approval (~7 seconds)

"In the board approval checklist, each required role reviews the evidence and clicks Approve with their sign-off note—moving the change to Approved, with Export packet ready to download as a PDF."

[Visual: Scroll to the board checklist, click "Approve" on a required role, enter a brief comment, submit to show the Approved badge, and point to "Export packet".]

3. Immutable Audit Trail (~7 seconds)

"And over in Audit Trail, every scan, disposition, certificate renewal, and approval is logged in an append-only record with before-and-after values, correlation IDs, and one-click Export CSV for ISO or IATF audits."

[Visual: Click "Audit Trail" in the left sidebar, click an approval or certificate row to flash the Event detail drawer (before/after values + correlation ID), and hover "Export CSV".]

4. Rovo, Read-Only MCP Tools & Close (~7 seconds)

"Finally, those read-only MCP tools we enabled in Settings let Rovo and external engineering agents query live impact and coverage data directly—with the exact same permission boundaries. That's ChangeProof: prove what every change touches, before it ever ships."

[Visual: Open Jira's built-in Rovo Chat with the ChangeProof Impact Agent and ask for the coverage/approval status of the demo ticket (calling `get_change_impact` / `get_coverage` under the hood)—or alternatively cut to a pre-tested external MCP client / Impact Workspace Approved row—ending on the ChangeProof mark/tagline.]
