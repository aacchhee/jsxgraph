"""Read the existing PNG files at the existing probe coordinates."""
from pathlib import Path
import json
from PIL import Image

root = Path(__file__).resolve().parents[1]
positions = [json.loads(row[7:]) for row in
             (root / "r2-probe.txt").read_text().splitlines() if row.startswith("native [")]
for az, samples in zip(["0.72", "1.21"], positions):
    for mode in ["native", "webgl"]:
        file = root / f"trace-{mode}-{az}.png"
        with Image.open(file) as image:
            for sample in samples:
                p = (sample["x"], sample["y"])
                print(file.name, "face", sample["face"]["number"], p, image.getpixel(p))
