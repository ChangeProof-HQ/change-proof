# Pitch deck area guide

This folder builds and maintains the ChangeProof pitch-deck demo video. It is **not** product code
and not the specification. Read the root `AGENTS.md` first; never edit `docs/ChangeProof/` from here.

## Layout and numbering

| Path | Purpose |
|---|---|
| `pitches/N.md` | Production scripts; append-only numbering. Current script is always the highest number (`5.md` now). `1.md`–`4.md` are historical, never edit. |
| `pitches/README.md` | Pitch format specification, conventions, production reference and known footage caveats. |
| `releases/N.mp4` | Final assembled releases, append-only numbering. `1.mp4` is the legacy wrong cut (**never use**); `2.mp4` is the latest assembled release; the next build is `3.mp4`. |
| `legacy/scenes/N/` | Existing/locked scene previews, cue audio, captions and `timing.json`. Do not edit approved outputs. |
| `hyperframes/` | Clean, portable HyperFrames workspace for new/edited scenes. Pinned CLI, relative paths only. |
| `hyperframes/assets/approved/` | Byte-identical approved Scene 1 and Scene 2 masters used by the master timeline. |
| `hyperframes/assets/scenes/N/` | Project-local raw source, cue audio and held frames for generated scenes. |
| `hyperframes/compositions/` | Generated scene compositions (`scene-N.html`) and timeline manifests (`scene-N.timing.json`). |
| `tools/` | Renderers, HyperFrames timeline generator, assembly script, scene specs, recording harness (`record-demo.mjs`, `prep-clean-brk205.mjs`), `requirements.txt`. |
| `.assets/` | Canonical product/brand assets — read-only. |

Rules:

- Never renumber existing entries in `pitches/`, `releases/` or `legacy/scenes/`.
- Do not copy live task/phase state into files here.
- Keep the `hyperframes/` project portable and machine-independent: relative paths only, no
  absolute user/machine paths in compositions, assets or tools; use the pinned package/lockfile.
- Do not modify `hyperframes/AGENTS.md`; it is the generated framework guide. Project-specific
  instructions live in this file.

## Sources of truth

- **Current script:** highest-numbered `pitches/N.md` (`pitches/5.md`).
- **Format, voice/audio rules, holds, caveats:** `pitches/README.md`.
- **Legacy scene timing:** `legacy/scenes/N/timing.json`; raw source references there are cleared.
- **HyperFrames generated timing:** `hyperframes/compositions/scene-N.timing.json`.

## Editing workflow

1. Read the current pitch, `pitches/README.md`, and the relevant scene's timing/composition.
2. Propose exact script/visual changes in chat and wait for approval before editing files.
3. Create the revision by adding the next number in `pitches/` (never rewrite history).
4. Generate/measure audio, then update the script/timing before generating new audio or rendering.
5. Only build a new `releases/N.mp4` after the scenes are approved and verified.

## Narration and audio

- One voice per pitch, declared once in the pitch header (`Voice` block) and used for all scenes.
- Narration is full, natural spoken sentences — not clipped UI fragments.
- **Naming rule:** never speak people, ticket keys (`ENGS-xx`), part numbers (`BRK-…`), certificate
  IDs, supplier names or similar record identifiers. Use role terms (“the ticket”, “the part”, “the
  owner”, “the certificate”). Product/platform names (ChangeProof, Jira, Confluence, Teamwork Graph,
  Rovo, MCP, Atlassian Forge) and literal UI labels (“Create change”, “Autofill from Jira”,
  “Material”, “Medium”, “Start assessment & scan”) stay.
- Natural pace only — never `atempo`, speed flags or playback-rate changes. `eleven_v4` ignores
  speed settings.
- Audio is voiceover only: no music or sound effects.
- Each cue's next start must be ≥ previous **full audio-file end** + gap (≥ 0.25 s; current scenes
  use 0.40 s; card scenes end with ~1 s dwell). Check after timing is known, not by speech-end
  estimate alone.
- Level-match cues to neighbouring scenes (~mean −22 dB, peak ~−4 dB); verify with `volumedetect`.
- Measure each take with `ffprobe` and `silencedetect`; sync visual triggers to measured phrase
  boundaries.

## Freeze-frame sync and video edits

- Video plays at its original 25 fps speed; nothing is sped up or slowed.
- **Freeze rule:** when narration needs more time than the next visual action allows, freeze the
  last frame before that action for the required hold duration, then resume at the next frame.
  The held frame stays on screen through the rest of that cue's speech and the gap before the next
  cue — no next-cue motion starts while the current cue is still speaking.
- Snap source points and hold durations to the 0.04 s frame grid.
- In HyperFrames, a freeze is a timed still-image clip (`<img class="clip" ...>` or a still-frame
  PNG) at the exact source frame; moving clips always carry `data-playback-rate="1"`.
  Generate these with `tools/hyperframes_timeline.py`; do not hand-compute holds in the composition.
- Card Scene 1 owns its timing: beats advance on cue ends; no webm source and no holds.
- Do not use a full HyperFrames render to replace the approved Scene 1–2 masters; use the locked
  byte copies from `legacy/scenes/1` and `2` in final assembly.

## Assets and claim accuracy

- `.assets/` files are carried verbatim — never redraw, trace or approximate product marks.
- Rasterize exact SVGs unchanged (width/height/viewBox only) if needed; other simple illustrations
  are original generated geometry, not substitutes for product assets.
- Before wording any shot, check `pitches/README.md` **Known footage caveats (sync warnings)**.
  Never narrate an action or state the footage does not show (e.g. clicking Save configuration,
  approvals not visible, final Workspace status still Assessing, Conditional packet).
- Preserve the minimal card/design language in `pitches/README.md`; no false visual claims.

## Recording

- `tools/prep-clean-brk205.mjs` resets/creates seeded demo data in the ChangeProof dev site;
  `tools/record-demo.mjs` is the Playwright walkthrough recording raw 1600×900 footage with the
  cursor/ripple overlay. Their paths point at the original recorder's machine profile/Chrome/ffmpeg
  — update paths locally before re-recording, and keep scene markers aligned with the current pitch.
- Store new raw recordings under `hyperframes/assets/scenes/N/` using project-relative paths.
- Never overwrite a raw recording in place: keep the original, produce a new file, then re-derive
  source spans and holds from the new recording.

## Verification checklist

A scene preview is done when:

- HyperFrames `lint` and `check` pass with 0 errors; inspect `snapshot` frames at cue boundaries,
  hold starts/ends and the final frame.
- Output is 1600×900, H.264 yuv420p, 25 fps, AAC; duration matches the scene timing manifest.
- Every cue's full audio ends before the next starts and before the scene ends; audio level matches
  neighbouring scenes; no clipping.
- Every hold lands on the intended source frame before the next action and covers the full speech +
  gap; captions switch on exact cue boundaries and match the script.
- Only the scene's owned files changed; script revisions are new numbered files in `pitches/`.
- Rebuild the next release with `tools/assemble_release.py` into the next `releases/N.mp4` only
  after previews are approved; re-check total duration and boundary frames. Streams must match
  before `-c copy` concat.

## Commands

| Purpose | Command |
|---|---|
| Python tool deps | `pip install -r pitch_deck/tools/requirements.txt` |
| Generate HyperFrames scene timeline | `python pitch_deck/tools/hyperframes_timeline.py pitch_deck/tools/specs/sceneN.json --source <recording>` |
| Install / check HyperFrames project | `cd pitch_deck/hyperframes && npm ci && npm run check` |
| Lint one composition | `cd pitch_deck/hyperframes && npx hyperframes lint compositions/scene-N.html` |
| Render composition | `cd pitch_deck/hyperframes && npx hyperframes render --composition compositions/scene-N.html --fps 25 -o renders/scene-N.mp4` |
| Inspect / snapshot | `cd pitch_deck/hyperframes && npx hyperframes snapshot --at 1,3,5` |
| Assemble release | `python pitch_deck/tools/assemble_release.py pitch_deck/releases/<next>.mp4` |
| Legacy Scene 1 card renderer | `python pitch_deck/tools/render_scene1.py sample\|full` |
| Legacy video-scene renderer | `python pitch_deck/tools/render_scene_preview.py pitch_deck/tools/specs/sceneN.json --source <recording>` |
| Generate voice | `elevenlabs text-to-speech convert --text "<line>" --voice-id <id> --model-id eleven_v4 -o pitch_deck/hyperframes/assets/scenes/N/audio/cue-XX.mp3` |
| Audio level / silence | `ffmpeg -hide_banner -i <file> -af volumedetect -f null -` / `silencedetect=noise=-45dB:d=0.1` |
| Inspect streams | `ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate,sample_rate,channels -of default=noprint_wrappers=1 <file>` |
| Concat final (copy) | `ffmpeg -f concat -safe 0 -i list.txt -c copy -movflags +faststart pitch_deck/releases/<next>.mp4` |
