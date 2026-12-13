# makes assets/wallpapers/thumbs/<name>.webp previews for wallpaper tiles: python tools/thumbs.py (needs pillow)
from pathlib import Path
from PIL import Image

walls = Path(__file__).resolve().parent.parent / "assets" / "wallpapers"
out = walls / "thumbs"
out.mkdir(parents=True, exist_ok=True)
for src in sorted(p for p in walls.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")):
    img = Image.open(src).convert("RGB")
    img.thumbnail((560, 10000))
    dest = out / (src.stem + ".webp")
    img.save(dest, "WEBP", quality=80, method=6)
    print(f"{src.name}: {img.width}x{img.height}, {dest.stat().st_size // 1024} KB")
