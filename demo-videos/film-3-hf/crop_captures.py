"""Crop capture screenshots to the ChangeProof app-frame region (removes Jira chrome)
so HyperFrames object-fit:cover does not crop the app's own edges.
Iframe rect in the 1532x779 window captures: x 290..1532, y 88..779 (aspect ~1.80).
Datasheet row shot: tighter crop below the coverage bar (search + table row only).
"""
from pathlib import Path

from PIL import Image

CAP = Path(__file__).parent / "assets" / "captures"
FRAME = (290, 88, 1532, 779)
ROW = (290, 430, 1532, 779)

for p in sorted(CAP.glob("*.png")):
    if p.name.endswith("-crop.png") or "datasheet" in p.name:
        continue
    out = p.with_name(p.stem + "-crop.png")
    Image.open(p).crop(FRAME).save(out)
    print("cropped", out.name)

src = Path.home() / "AppData/Local/Temp/cp-f1-s09-datasheet-row-full.png"
if src.exists():
    out = CAP / "cp-f1-s09-datasheet-crop.png"
    Image.open(src).crop(ROW).save(out)
    print("cropped", out.name)
else:
    print("datasheet source not found at", src)
