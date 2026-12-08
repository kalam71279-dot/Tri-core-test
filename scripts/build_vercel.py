"""Copy the static frontend into Vercel's public output directory."""

from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / "frontend"
destination = ROOT / "public"
if destination.exists():
    shutil.rmtree(destination)
shutil.copytree(source, destination)
