"""Fill missing VO cues with Edge neural TTS (ElevenLabs quota exhausted 2026-12-19).

Re-record these lines in the ElevenLabs voice when quota resets:
01-main cues 10-11, 02-bonus-tech cues 3-4. Then delete durations.json and rerun
generate_vo.py --no, simply rerun: existing files are skipped, so delete the
edge-filled mp3s first.
"""
import asyncio
import json
import subprocess
from pathlib import Path

import edge_tts

ROOT = Path(__file__).parent.parent
VOICE = "en-US-ChristopherNeural"
MISSING = {
    "01-main": {
        8: "So we finish it. Test plan, PFMEA, test execution, the part and the certificate. Each marked affected. The certificate with a named reviewer.",
        10: "The packet generates. Labelled conditional. The coverage statement lists what was checked, what was not, and what could not be read, and why.",
        11: "Issue the packet, and it opens for board decision. The assessment is a working record, not a completed form. ChangeProof. Every change, fully traced.",
    },
    "02-bonus-tech": {
        2: "Analyze impact with AI drafts the assessment from the register itself. Findings, open questions, and recommended actions.",
        3: "The unverified FKM datasheet appears only as access blocked. Never cited by content.",
        4: "Behind this agent sit the same read-only tools external MCP clients call. get change impact, and get coverage. One scan, and every agent gets the same traced answer.",
    },
}


async def one(text: str, dest: Path) -> None:
    await edge_tts.Communicate(text, VOICE).save(str(dest))


def probe_duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "quiet", "-show_entries", "format=duration", "-of", "json", str(path)],
        capture_output=True, text=True, check=True)
    return float(json.loads(out.stdout)["format"]["duration"])


async def main() -> None:
    for key, cues in MISSING.items():
        vo = ROOT / key / "vo"
        for idx, text in cues.items():
            dest = vo / f"cue-{idx:02d}.mp3"
            if not dest.exists():
                print(f"{key} cue {idx:02d} (edge) -> {dest.name}")
                await one(text, dest)
        # refresh durations.json for this copy
        meta_path = vo / "durations.json"
        meta = json.loads(meta_path.read_text()) if meta_path.exists() else {"pause_after": {}}
        n = len(list(vo.glob("cue-*.mp3")))
        durations = [round(probe_duration(vo / f"cue-{i:02d}.mp3"), 3) for i in range(1, n + 1)]
        meta.update({"key": key, "durations": durations, "edge_filled": sorted(cues)})
        meta_path.write_text(json.dumps(meta, indent=2))
        print(f"{key}: durations {durations} total {sum(durations):.1f}s")


if __name__ == "__main__":
    asyncio.run(main())
