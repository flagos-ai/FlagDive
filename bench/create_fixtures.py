"""Generate only missing synthetic fixtures on this Mac. No playback or capture."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parent
data = root/"fixtures"
tasks = json.loads((data/"spoken.json").read_text())
with tempfile.TemporaryDirectory() as work:
    scratch = Path(work)
    if not (data/"Orders.png").exists():
        subprocess.run(["/usr/bin/swift", root/"Orders.swift", data/"Orders.png"], check=True)
    for name in ("A2", "B2", "C3"):
        path = data/f"spoken-{name}.wav"
        if path.exists():
            continue
        source = scratch/f"{name}.aiff"
        output = scratch/f"{name}.wav"
        subprocess.run(["/usr/bin/say", "-v", "Tingting", "-r", "255", "-o", source, tasks[name]], check=True)
        subprocess.run(["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", source, output], check=True)
        with path.open("xb") as target, output.open("rb") as recording:
            shutil.copyfileobj(recording, target)
print("Local fixtures ready")
