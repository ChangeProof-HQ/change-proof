Scene 1 (~25 seconds)
Signing off on an engineering change takes seconds. Proving you checked everything it touches does not.

[Visual: On Jira ticket ENGS-48, show the quick status control, then switch to ChangeProof showing ENGS-48 at 0% coverage with its linked register items.]

In manufacturing and hardware, one change ripples across specs, work instructions, test plans, and suppliers—consuming one-third to one-half of engineering capacity (Terwiesch & Loch, 1999).

Welcome to ChangeProof, built natively on Atlassian Forge. It traces every impact across Jira, Confluence, and your supply chain before a change is approved. Let me show you how it works.

[Visual: Transition into the ChangeProof Settings screen.]


Scene 2
1. Projects & Data Scopes (~5 seconds)

"In Projects and Data Scopes, admins choose which Jira projects are active."

[Visual: On Settings under "Projects & Data Scopes", show the active checkboxes under "Jira projects in scope".]

2. Issue Type Mapping (~4 seconds)

"Issue Type Mapping links Jira issues to changes, parts, suppliers, and certificates."

[Visual: In "Issue Type Mapping", show the dropdowns mapping Jira issue types to Change, Part, Supplier, and Certification.]

3. CCB Approval Policy (~4 seconds)

"CCB Approval Policy sets voting deadlines and required sign-offs by risk level."

[Visual: Under "CCB Approval Policy", show "Default voting deadline (days)" and the Software/Hardware role matrix.]

4. Integrations (~4 seconds)

"And right below, admins enable Rovo AI drafting and read-only MCP tools."

[Visual: Scroll to the toggles for "Enable Rovo agent and AI drafting" and "Enable read-only MCP tools", then hover "Save configuration".]

Scene 3
1. Impact Workspace (~9 seconds)

"Here in the Impact Workspace, you immediately see every change in scope—with total ECOs, average coverage, and open gaps right at the top."

[Visual: On Impact Workspace, pan across the top summary cards ("Total ECOs", "Average coverage", "Open gaps") and the change table.]

2. Create from ChangeProof (~10 seconds)

"From here, clicking Create change lets you pick a Jira ticket, auto-fill its details straight from Jira, assign an owner, and save the change in seconds."

[Visual (Shot A — ENGS-68 in ChangeProof): Click "Create change", pick ENGS-68, click "Autofill from Jira", pick the owner, and click "Save change".]

3. Or Start Straight Inside Jira (~13 seconds)

"Or you don't even have to leave Jira." [Switch to ENGS-69 in Jira] "Right inside a ticket, opening ChangeProof and clicking Start impact assessment parses the ticket description into the form automatically—and one click launches the scan."

[Visual (Shot B — ENGS-69 in Jira): Open ENGS-69 in Jira, click ChangeProof in the issue panel, click "Start impact assessment", show the parsed fields (BRK-205, design, high, target date, reason), and click "Start assessment & scan".]

4. Register, Access Boundaries & Gaps (~15 seconds)

"Once the scan finishes, the Impact Register maps every linked item across Jira, Confluence, and your supply chain—keeping unverified external items redacted—while Open Gaps surfaces missing links and expiring supplier certificates."

[Visual: Show the completed scan in the Register tab with relationships and the redacted "Unverified" badge, then click the Open Gaps tab to show the Gap table.]

Scene 4
1. AI-Assisted Assessment with Human Sign-Off (~23 seconds)

"Now we turn those unknown items into verified decisions. Clicking Ask AI opens the Rovo Impact Agent right alongside the register. Running Analyze impact with AI gives us cited findings grounded in readable Jira and Confluence items—and nothing changes until an engineer selects what they agree with and clicks Confirm dispositions."

[Visual: On Change Workspace, click "Ask AI" -> click "Analyze impact with AI" -> point to the cited findings -> check the findings -> click "Confirm dispositions" -> "Apply dispositions", showing the Register and Coverage bar update.]

2. Supply Chain Registry & Certificate Renewal (~19 seconds)

"To close the remaining supply-chain gap, we hop into the Registry, where ChangeProof tracks parts, suppliers, and compliance certificates together. Under Certifications, we spot the expiring supplier certificate, open its detail drawer, and hit Renew certificate with updated dates and evidence."

[Visual: Open Registry -> Certifications, select CERT-IATF-2026-901 tied to SUP-302 / BRK-205, click "Renew certificate", enter CERT-IATF-2027-901, dates, and evidence link, and save.]

3. Round-Trip Back to Change Workspace (~12 seconds)

"Clicking the linked change takes us straight back to Change Workspace—where gaps are resolved, coverage clears the threshold, and Generate packet unlocks."

[Visual: Click ENGS-69 in the drawer, show Recalculate coverage clearing the threshold with 0 open gaps and "Generate packet" enabled.]

Scene 5
1. CCB Packet & Coverage Statement (~11 seconds)

"Generate packet builds a versioned board packet with a Coverage Statement, and Issue packet locks in our policy's required roles and voting deadline."

[Visual: Click "Generate packet" -> confirm to open the CCB Packet screen -> click "Issue packet" -> confirm the inherited required roles and voting deadline.]

2. Role-Based Board Approval (~13 seconds)

"In the board approval checklist, each required role reviews the evidence and clicks Approve with a sign-off note—moving the change to Approved."

[Visual: In the board checklist, click "Approve" on Engineering and Quality with sign-off comments to move the change to Approved.]

3. Immutable Audit Trail (~7 seconds)

"In Audit Trail, every action is logged with before-and-after values and one-click Export CSV."

[Visual: Open Audit Trail, flash the Event detail drawer, and hover "Export CSV".]

4. Connected Governance & Close (~7 seconds)

"Rovo and MCP keep this record queryable—before a change ever ships."

[Visual: End on Impact Workspace showing ENGS-69 as Approved.]
