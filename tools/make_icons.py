"""Generate the PWA icons (pixel-art kart) with Pillow: python3 tools/make_icons.py"""
from pathlib import Path
from PIL import Image

ART = [
    "................................",
    "................................",
    "................................",
    "................................",
    "...........YYYY.....YY..........",
    "..........YRRRRY...YRY..........",
    ".........YRRRRRRY.YRRY..........",
    ".........YRRRRRRRYRRY...........",
    "........KOOOOOOOOOKY............",
    "........KOOOWWOWWOK.............",
    "........KOOOWKOWKOK.............",
    "........KOOOOOOOOOK.............",
    "........KOOOOMMOOOK.............",
    ".........KOOOOOOOK..............",
    "..........KBBBBBK...............",
    "....KKK..KBBBBBBBK..KKK.........",
    "...KGGGK.KKKKKKKKK.KGGGK........",
    "..KRRRRRRRRRRRRRRRRRRRRRK.......",
    "..KRWWRRRRRRRRRRRRRRRWWRK.......",
    "..KRRRRRRRRRRRRRRRRRRRRRK.......",
    "..KKKKKKKKKKKKKKKKKKKKKKK.......",
    ".KDDDDK...............KDDDDK....",
    ".KDHHDK...............KDHHDK....",
    ".KDHHDK...............KDHHDK....",
    ".KDDDDK...............KDDDDK....",
    "..KKKK.................KKKK.....",
]
PAL = {
    "K": (26, 16, 32), "Y": (255, 210, 59), "R": (232, 56, 28), "O": (255, 122, 26), "W": (255, 255, 255),
    "M": (90, 30, 20), "B": (51, 85, 204), "G": (140, 140, 160), "D": (40, 40, 50), "H": (204, 204, 204),
}
BG = (76, 184, 255)
GROUND = (86, 200, 74)


def render(size, pad_frac):
    base = Image.new("RGB", (32, 32), BG)
    for y in range(26, 32):
        for x in range(32):
            base.putpixel((x, y), GROUND if (x + y) % 2 else (68, 176, 60))
    for y, row in enumerate(ART):
        for x, ch in enumerate(row):
            if ch in PAL:
                base.putpixel((x + 2, y + 3), PAL[ch])
    inner = int(size * (1 - pad_frac * 2))
    art = base.resize((inner, inner), Image.NEAREST)
    out = Image.new("RGB", (size, size), BG)
    off = (size - inner) // 2
    out.paste(art, (off, off))
    return out


def main():
    root = Path(__file__).resolve().parent.parent / "icons"
    root.mkdir(exist_ok=True)
    render(192, 0).save(root / "icon-192.png")
    render(512, 0).save(root / "icon-512.png")
    render(512, 0.1).save(root / "icon-maskable-512.png")
    render(180, 0).save(root / "apple-touch-icon.png")
    print("icons written to", root)


if __name__ == "__main__":
    main()
