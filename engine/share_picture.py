"""The site's share picture, site/public/og.png (1200×630; site/src/share-picture.ts puts it on every page): the
app's name, its promise and its address on the left, and on the right the lyrics column of a demo film's first take as
it plays, its line lit, as filmed (demo_video.py). Made again after each new demo film, so it shows the app as it is.

From music/, after the film is made, on this Mac:
    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python local/tools/uv run --no-project --python 3.12 \\
      --with modal --with 'cbor2<6' --with pillow python engine/share_picture.py [version]
"""
import json
import subprocess
import sys
from pathlib import Path

ENGINE = Path(__file__).parent
sys.path[:0] = [str(ENGINE)]
import check_linux_app  # noqa: E402  the version the film was made of
from demo_video import MUSIC, film_start  # noqa: E402

WIDTH, HEIGHT = 1200, 630
SPLIT = 600  # the words' half and the window's half
# The lyrics column as demo_video.py films the window (x 858–1362), a little either side.
LYRICS_X, LYRICS_WIDTH = 846, 530
INK, QUIET, ACCENT, PAGE = "#18181b", "#5d5d66", "#4f46e5", "#ffffff"


def main(version: str) -> None:
    from PIL import Image, ImageDraw, ImageFont

    folder = MUSIC / "local" / "demo-video" / version
    timeline = json.loads((folder / "timeline.json").read_text())
    # The first take: made from Make song and played on film for `played` seconds before anything else is pressed, so
    # its lines are lit at that moment (a later take may be the best take first's, swapped in at once).
    first = timeline["takes"][0]
    # 30 s in, the first verse is playing and its line lit (0.1.48's film: lines light once the hearing has timed them).
    at = first["playing"] - film_start(folder) + min(30.0, timeline["played"] * 2 / 3)
    frame = folder / "share-frame.png"
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{at:.3f}", "-i", str(folder / "recording.mp4"),
                    "-frames:v", "1", str(frame)], check=True)
    window = Image.open(frame).convert("RGB")
    frame.unlink()
    # From just above the first part's name (under the column's note and section buttons) to above the window's foot: whole
    # lines only, none cut. Read from 0.1.48's film; looked at each time it's made.
    top, bottom = 455, 962
    margin = 20
    right = LYRICS_X + LYRICS_WIDTH - 14  # short of the column's scrollbar
    column = window.crop((LYRICS_X, top, right, bottom))
    shown_height = HEIGHT - 2 * margin
    column = column.resize((round((right - LYRICS_X) * shown_height / (bottom - top)), shown_height), Image.LANCZOS)

    card = Image.new("RGB", (WIDTH, HEIGHT), PAGE)
    card.paste(column, (SPLIT + (WIDTH - SPLIT - column.width) // 2, margin))
    draw = ImageDraw.Draw(card)
    draw.line((SPLIT, 0, SPLIT, HEIGHT), fill="#e4e4e7", width=2)
    icon = Image.open(MUSIC / "site/public/icon-512.png").convert("RGBA").resize((96, 96))
    corners = Image.new("L", icon.size, 0)
    ImageDraw.Draw(corners).rounded_rectangle((0, 0, 95, 95), radius=22, fill=255)
    card.paste(icon, (64, 92), corners)
    font = str(folder / "caption-font.ttf")
    for text, size, colour, y in (("hubnx Music", 60, INK, 220), ("Full songs with vocals,", 33, INK, 318),
                                  ("made on your own computer", 33, INK, 362), ("Free · no account · no limits", 28, QUIET, 438),
                                  ("music.hubnx.com", 32, ACCENT, 500)):
        letters = ImageFont.truetype(font, size)
        if draw.textlength(text, font=letters) > SPLIT - 64 - 40:
            sys.exit(f"SHARE_PICTURE_TOO_WIDE: {text!r} doesn't fit the words' half")
        draw.text((64, y), text, font=letters, fill=colour)
    out = MUSIC / "site" / "public" / "og.png"
    card.save(out, optimize=True)
    print(f"{out} from {version}'s film at {at:.1f} s ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else check_linux_app.VERSION)
