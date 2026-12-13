"""Reproduce branding resources from the founder-supplied PNG, without tracing it.

Requires Pillow (python -m pip install Pillow). Run from any directory.
The normal JS build verifies the checked-in results; it does not require Python.
"""
from pathlib import Path
from hashlib import sha256
import base64
import io
import json

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "branding/vow-logo-approved.png"
source_bytes = SOURCE.read_bytes()
source = Image.open(io.BytesIO(source_bytes)).convert("RGB")
if source.size != (1294, 1300):
    raise ValueError("The approved source changed; review the crop coordinates before regenerating.")

# Bounding boxes from the supplied artwork, with two pixels of antialias margin.
LOGO_BOX = (180, 504, 1147, 798)
files = {}

def save(path, data):
    target = ROOT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    files[path] = sha256(data).hexdigest()

def png(im):
    out = io.BytesIO()
    im.save(out, format="PNG", optimize=True)
    return out.getvalue()

def cutout(box):
    # Preserve the actual raster edge coverage as alpha, so white and dark
    # surfaces both show the same geometry. No geometric reconstruction.
    crop = source.crop(box)
    result = Image.new("RGBA", crop.size, (0, 0, 0, 0))
    result.putalpha(ImageChops.invert(crop.convert("L")))
    return result

logo = cutout(LOGO_BOX)
save("public/vow-logo.png", png(logo))
save("public/vow-splash.png", source_bytes)

def svg_image(im, label, background=None, circle=False):
    data = base64.b64encode(png(im)).decode("ascii")
    width, height = im.size
    bg = ""
    if background:
        bg = (f'<circle cx="256" cy="256" r="256" fill="{background}"/>' if circle
              else f'<rect width="512" height="512" rx="96" fill="{background}"/>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
            f'role="img" aria-label="{label}">{bg}'
            f'<image width="{width}" height="{height}" href="data:image/png;base64,{data}"/></svg>\n').encode()

# Keep existing public URLs valid, including consumers outside this checkout.
save("public/vow-logo.svg", svg_image(logo, "VOW"))
# Android 12+ masks the system splash to a circle. Fit the COMPLETE supplied
# image proportionally onto white, leaving every part of >OW inside that mask.
# Launcher and notification resources are intentionally unchanged.
canvas = Image.new("RGB", (1024, 1024), "white")
artwork = source.resize((round(source.width * 810 / source.height), 810), Image.Resampling.LANCZOS)
canvas.paste(artwork, ((1024 - artwork.width) // 2, (1024 - artwork.height) // 2))
save("android/app/src/main/res/drawable-nodpi/vow_splash_artwork.png", png(canvas))

# A real branded social preview, replacing the unrelated Bolt placeholder.
social = Image.new("RGB", (1200, 630), "white")
social_logo = logo.resize((900, round(logo.height * 900 / logo.width)), Image.Resampling.LANCZOS)
social.paste(social_logo, ((1200 - social_logo.width) // 2, (630 - social_logo.height) // 2), social_logo)
save("public/vow-social.png", png(social))

manifest = {
    "source": "branding/vow-logo-approved.png",
    "sourceSha256": sha256(source_bytes).hexdigest(),
    "approvedBy": "Founder supplied VOW Logo.png in this repair request, 2026-12-06",
    "logoCrop": LOGO_BOX,
    "nativeCanvas": 1024,
    "nativeArtworkHeight": 810,
    "files": files,
}
(ROOT / "branding/manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
print(f"Generated {len(files)} branding resources from the approved PNG.")
