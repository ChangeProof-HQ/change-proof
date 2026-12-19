# Copy 2 — Bonus-tech proof (~2:00)

Rovo + MCP + Teamwork Graph. Requires the real site + a connected external MCP
client (seed-checklist §0). Read-only throughout: nothing on camera may mutate
the register. Covers FEAT-006, FEAT-007, TWG bonus.

| Cue | ~Time | On screen (trigger)                                                                                                         | Caption                                                               | Voiceover                                                                                                                                                                                           |
| --- | ----- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 0:00  | Title → Change Workspace `<ECO-___>`; type “What does this change touch?” in Rovo chat / Ask-AI drawer                      | Same change. Three ways to ask it.                                    | “This is the same change, asked three ways — by the built-in Rovo agent, by any external MCP client, and through Teamwork Graph relationships. All read-only.”                                      |
| 2   | 0:15  | Agent answer streams: summary + citations to readable artifacts; restricted page = “access blocked”                         | Cited to the register. Restricted content is never summarized.        | “First, the Rovo agent. It answers from the register with citations Maya can open — and names the restricted costing page as access-blocked, without summarizing it.” _(keep the thinking pause)_   |
| 3   | 0:45  | Ask follow-up: “Why is coverage incomplete?” Answer lists the open gaps                                                     | Gap explanations come from the same coverage service.                 | “Asked why coverage is incomplete, it lists the same open gaps the Coverage tab shows — because it calls the same tools, next.”                                                                     |
| 4   | 1:05  | External MCP client: call `get_change_impact(<ECO-___>)`; structured result scrolls (register, relationships, accessStatus) | `get_change_impact` — read-only MCP tool (`rovo:mcp`).                | “From an external MCP client, `get_change_impact` returns the change summary and its register — relationships, access status, citations. The restricted row carries its reference and status only.” |
| 5   | 1:30  | Same client: call `get_coverage(<ECO-___>)`; result shows coverage %, threshold, open gaps, last scan                       | `get_coverage` — same numbers as the Coverage tab.                    | “And `get_coverage` returns the same coverage statement the board will see — percent, threshold, open gaps, last scan time. Deterministic service output; the model never changes the score.”       |
| 6   | 1:50  | Back in UI: rows with Teamwork Graph source badges highlighted; end card naming modules                                     | `rovo:agent` · `rovo:mcp` · Teamwork Graph scopes — in `manifest.yml` | “Graph-discovered rows carry their Teamwork Graph source. Every capability on screen is a declared Forge module — `rovo:agent`, `rovo:mcp`, and read-only graph scopes.”                            |

## Claims → evidence map

- Best Agents (Rovo): Cues 2–3 live chat/drawer · Best app with Atlassian MCP: Cues 4–5 client calls
- Teamwork Graph: Cues 1, 6 badges + Cue 4 relationships · Redaction (NFR-034/FEAT-007): Cues 2, 4
- Fallback if the MCP client flakes on the day: narrate Cues 4–5 over the tool-call
  _request/response_ panels from rehearsal — but re-record live if at all possible.
- Editor: zoom 150% on MCP result payloads; blur nothing (payloads already redacted by design).
