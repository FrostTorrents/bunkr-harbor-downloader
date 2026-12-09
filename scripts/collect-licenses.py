"""Collect installed dependency notices for the Windows distribution."""
import importlib.metadata
from pathlib import Path
import shutil
import sys
import tomllib

root = Path(__file__).resolve().parents[1]
destination = root / "licenses"
destination.mkdir(exist_ok=True)
for distribution in importlib.metadata.distributions():
    for file in distribution.files or []:
        if any(part.lower().startswith(("license", "copying", "notice")) for part in file.parts):
            original = Path(distribution.locate_file(file))
            if original.is_file():
                target = destination / "python" / distribution.metadata["Name"] / str(file)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(original, target)
python_license = Path(sys.base_prefix) / "LICENSE.txt"
if python_license.is_file():
    shutil.copyfile(python_license, destination / "Python-LICENSE.txt")
lock = root / "src-tauri" / "Cargo.lock"
if lock.exists():
    packages = tomllib.loads(lock.read_text(encoding="utf-8"))["package"]
    registry = Path.home() / ".cargo" / "registry" / "src"
    for package in packages:
        name = f"{package['name']}-{package['version']}"
        for source in registry.glob(f"*/{name}"):
            for file in source.iterdir():
                if file.is_file() and file.name.lower().startswith(("license", "copying", "notice")):
                    target = destination / "rust" / name / file.name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(file, target)
for package in (root / "node_modules").glob("**/package.json"):
    if "node_modules" in package.parent.relative_to(root / "node_modules").parts:
        continue
    for file in package.parent.iterdir():
        if file.is_file() and file.name.lower().startswith(("license", "copying", "notice")):
            target = destination / "javascript" / package.parent.relative_to(root / "node_modules") / file.name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file, target)
print("Dependency license texts collected.")
