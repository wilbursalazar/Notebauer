#!/usr/bin/env python3
"""Collect cached Rust notices or bundle reviewed notices into an app's resources.

Collect: cargo metadata --offline --locked --format-version 1 \
  --manifest-path Native/KasterTypst/Cargo.toml > /tmp/notebauer-metadata.json
  python3 scripts/license-notices.py collect /tmp/notebauer-metadata.json
Bundle: python3 scripts/license-notices.py bundle <app-resources-directory>

Collection preserves upstream text; it does not establish license compliance.
"""
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parent.parent
NOTICES = ROOT / "Resources/Licenses"


def lock_hash():
    return hashlib.sha256((ROOT / "Native/KasterTypst/Cargo.lock").read_bytes()).hexdigest()


def collect(metadata):
    packages = json.loads(Path(metadata).read_text())["packages"]
    rows = []
    text = ["# Native Typst dependency notices\n\n"
            "Generated from Cargo metadata and cached crate files. The inventory includes "
            "build and target-specific dependencies, not only code linked into the app. "
            "License expressions are upstream metadata, not legal conclusions. "
            "See docs/COPYRIGHT_AUDIT.md for coverage gaps.\n"]
    for package in sorted(packages, key=lambda p: (p["name"], p["version"])):
        if package["name"] == "kaster_typst":
            continue
        source = Path(package["manifest_path"]).parent
        files = sorted(p for p in source.rglob("*") if p.is_file()
                       and not p.name.startswith("._")
                       and re.match(r"(?i)^(licen[cs]e|copying|copyright|notice|authors)([._-]|$)", p.name))
        rows.append({"name": package["name"], "version": package["version"],
                     "license": package["license"], "repository": package.get("repository"),
                     "notice_files": [p.relative_to(source).as_posix() for p in files]})
        text.append(f"\n\n## {package['name']} {package['version']}\n\nLicense: {package['license']}\n"
                    f"Source: {package.get('repository') or 'https://crates.io/crates/' + package['name'] + '/' + package['version']}\n")
        if not files:
            text.append("\nNo license file was included in this cached crate. See audit coverage gaps.\n")
        for file in files:
            text.append(f"\n### {file.relative_to(source)}\n\n" + file.read_text() + "\n")
    NOTICES.mkdir(exist_ok=True)
    (NOTICES / "Native-Typst-dependencies.md").write_text("".join(text))
    inventory = {"cargo_lock_sha256": lock_hash(), "packages": rows}
    (NOTICES / "Native-Typst-inventory.json").write_text(json.dumps(inventory, indent=2) + "\n")
    print(f"Collected {len(rows)} external packages; "
          f"{sum(not row['notice_files'] for row in rows)} lack license files in the cache.")


def bundle(destination):
    inventory = json.loads((NOTICES / "Native-Typst-inventory.json").read_text())
    if inventory["cargo_lock_sha256"] != lock_hash():
        raise SystemExit("Cargo.lock changed: regenerate and review Native Typst dependency notices.")
    for name in ("Typst-0.15.1-LICENSE.txt", "Typst-0.15.1-NOTICE.txt",
                 "Typst-assets-0.15.1-LICENSE.txt", "Typst-assets-0.15.1-NOTICE.txt",
                 "GPL-3.0.txt", "LGPL-3.0.txt", "Native-Typst-dependencies.md",
                 "Rust-components-inventory.json", "Rust-components-notices.md", "README.md"):
        if not (NOTICES / name).is_file():
            raise SystemExit(f"Required notice missing: {name}")
    resources = Path(destination)
    resources.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / "LICENSE", resources / "Notebauer-LICENSE.txt")
    target = resources / "Licenses"
    target.mkdir(exist_ok=True)
    for file in NOTICES.iterdir():
        if file.is_file() and not file.name.startswith("."):
            shutil.copyfile(file, target / file.name)
    print(f"Bundled notices in {resources}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("collect", "bundle"):
        raise SystemExit("Usage: license-notices.py collect <cargo-metadata.json> | bundle <app-resources>")
    {"collect": collect, "bundle": bundle}[sys.argv[1]](sys.argv[2])
