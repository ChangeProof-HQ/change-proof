# Hackathon submission videos

Candidate demo videos for the Codegeist 2026 Devpost submission
(deadline **Dec 22, 2026 @ 9:00pm GMT+1**). Pick one dataset folder,
finish its video (voiceover + captions), upload it public to YouTube,
and link it from the Devpost form.

## Naming convention

One folder per dataset/scenario: `submissions/<Dataset>/`

- If two videos use the **same dataset**, suffix an index:
  `submissions/NovaPoly-1/`, `submissions/NovaPoly-2/`, …
- A single video for a dataset needs no suffix.
- Expected contents of a dataset folder:
  - the silent walkthrough `*.mp4` (prefer the cropped 1600×900 copy)
  - `voiceover-script.md` — timed narration + caption text
  - `captions.srt` — ready-to-import subtitle file
  - `README.md` — dataset brief, data provenance, Devpost draft text

## Candidates

| Folder | Dataset / scenario | Status |
|---|---|---|
| `NovaPoly/` | Qualify NovaPoly as alternate EPDM seal source for PART-408 (PROC-127) | Recorded (3:03) — needs voiceover/captions + upload |
| `NovaPoly-2/` | Finish ENGS-44 live: 66.7% → 91.7%, packet + 5 votes on camera | Recorded (3:54) — needs voiceover/captions + upload |
| `CheckoutRetry-1/` | Software change ENGS-32, partial-scan honesty + live votes | Recorded (2:55) — needs voiceover/captions + upload |
| `InverterMount-1/` | ENGS-40 design change, clear 7 missing-disposition gaps live | Recorded (4:17, spliced) — needs voiceover/captions + upload |

## How to add a new candidate

1. Create `submissions/<Dataset>/` (or `<Dataset>-<n>` if the dataset repeats).
2. Seed the scenario on the dev site through the UI; note exactly
   what pre-existed vs. what was created in that folder's `README.md`.
3. Record the silent walkthrough with Browse MCP (< 5 min, 1600×900);
   save the cropped MP4 in the folder.
4. Write `voiceover-script.md` (timed cues keyed to on-screen triggers),
   `captions.srt`, and the dataset `README.md` Devpost draft.
5. Add a row to the Candidates table above.

## Final-video checklist (per candidate)

- [ ] Record voiceover from `voiceover-script.md` (~135 wpm, pause for the agent answer)
- [ ] Burn in or attach `captions.srt`
- [ ] Optional trims noted in the script (static/paused moments)
- [ ] Export: MP4, ≤ 5:00, 1080p or better
- [ ] Upload to YouTube as **public**; copy the link
- [ ] Devpost form: install link + judge instructions, category,
      bonus-prize claims, tech-requirement explanation, video link
