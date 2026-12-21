"""Rebuild VOW's native and web splash assets from the founder-approved images.

Requires Pillow (python -m pip install Pillow). Run from any directory.
The source WebP files are copied byte-for-byte; only Android's masked system
splash wordmarks are derived from them.
"""
from pathlib import Path
from hashlib import sha256
import io
import json
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
SOURCES = {
    "light": ROOT / "assets/branding/vow-splash-light-approved.webp",
    "dark": ROOT / "assets/branding/vow-splash-dark-approved.webp",
}

def digest(data):
    return sha256(data).hexdigest()

def make_system_icon(source_path, mode):
    source = Image.open(source_path).convert("RGB")
    background = (247, 247, 245) if mode == "light" else (17, 17, 17)
    foreground = (0, 0, 0) if mode == "light" else (248, 248, 248)
    difference = ImageChops.difference(source, Image.new("RGB", source.size, background)).convert("L")
    # Normalize the antialiased contrast into alpha, preserving the exact wordmark silhouette.
    alpha = difference.point(lambda value: min(255, round(value * 255 / 230)))
    bbox = alpha.point(lambda value: 255 if value > 8 else 0).getbbox()
    if not bbox:
        raise ValueError(f"No VOW wordmark found in {source_path}")
    alpha = alpha.crop(bbox)
    width = 360
    height = round(alpha.height * width / alpha.width)
    alpha = alpha.resize((width, height), Image.Resampling.LANCZOS)
    layer = Image.new("RGBA", alpha.size, foreground + (255,))
    layer.putalpha(alpha)
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    canvas.alpha_composite(layer, ((1024 - width) // 2, (1024 - height) // 2))
    output = io.BytesIO()
    canvas.save(output, format="PNG", optimize=True)
    return output.getvalue()

def save(path, data, files):
    target = ROOT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    files[path] = digest(data)

manifest_path = ROOT / "branding/manifest.json"
manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
files = manifest.get("files", {})
files.pop("public/vow-splash.png", None)
files.pop("public/vow-splash-dark.png", None)
for mode, source_path in SOURCES.items():
    source_bytes = source_path.read_bytes()
    save(f"public/vow-splash-{mode}.webp", source_bytes, files)
    native_dir = "drawable" if mode == "light" else "drawable-night"
    icon = make_system_icon(source_path, mode)
    save(f"android/app/src/main/res/{native_dir}-nodpi/vow_splash_artwork.png", icon, files)
    save(f"android/app/src/main/res/{native_dir}-nodpi/vow_splash_fullscreen.webp", source_bytes, files)
    save(f"assets/branding/vow-splash-{mode}-approved.webp", source_bytes, files)
manifest["approvedBy"] = "Founder supplied separate light and dark full-screen VOW splash references, 2026-12-21"
manifest["files"] = files
manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
print("Rebuilt VOW light/dark splash assets and Android system icons.")
