"""The demo video, for the stores' reviewers and the README: the Linux package installed on a Modal card (the
machine of engine/check_linux_app.py), its window filmed on a 1920×1080 virtual screen while
app/scripts/demo-video.ts drives it as a person would: the setup screen, Set up, the studio, a birthday song
for Maya, and the song playing, after another take if the app said a line wasn't sung. Then, on this Mac, the
film is cut: setup and the models' loading sped up, each speed-up said on screen, and the take's own file laid
under its playing (the virtual screen has no sound). The window is the one Windows shows, at the store
pictures' size (1600×900 at 120%), in Open Sans, which is near Windows' Segoe UI; Linux has no Segoe UI.

From music/, after `cd app && pnpm build && pnpm package linux-x64`:
    UV_CACHE_DIR=local/uv-cache UV_PYTHON_INSTALL_DIR=local/python \\
      local/tools/uvx --python 3.12 --with 'cbor2<6' --with pillow modal run engine/demo_video.py
Add --edit-only to cut the last film again without a card, --gpu L4 to film on another card. The film, its
timeline, the takes, the app's logs and the cut land in local/demo-video/<version>/ (an earlier film of that
version moved aside under its date); the cut is copied to local/demo-video/site/songbrew-demo.mp4, which
the website's deploy publishes at music.hubnx.com/video/songbrew-demo.mp4."""
import json
import os
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import modal

ENGINE = Path(__file__).parent
sys.path[:0] = [str(ENGINE)]
import check_linux_app  # noqa: E402  the machine and the .deb's install, shared with the Linux check

MUSIC = ENGINE.parent
SCREEN = "1920x1080"
FRAMES_PER_SECOND = 30
FILM = Path("/root/video")
# Chromium asks fontconfig for the system's font: Open Sans in place of Segoe UI and Linux's DejaVu Sans.
FONTS = """<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <alias binding="strong"><family>system-ui</family><prefer><family>Open Sans</family></prefer></alias>
  <alias binding="strong"><family>sans-serif</family><prefer><family>Open Sans</family></prefer></alias>
  <alias binding="strong"><family>Segoe UI</family><prefer><family>Open Sans</family></prefer></alias>
</fontconfig>
"""

image = (check_linux_app.linux_machine("ffmpeg", "xdotool", "adwaita-icon-theme", "fonts-open-sans")
         .add_local_python_source("check_linux_app"))
app = modal.App("music-demo-video", image=image)


@app.function(gpu="A10G", cpu=8, memory=20 * 1024, timeout=100 * 60)
def film() -> dict:
    run_step = check_linux_app.run_step
    steps = check_linux_app.install_songbrew()
    Path("/etc/fonts/local.conf").write_text(FONTS)
    steps["fonts"] = run_step("sh", "-c", "fc-cache -f && fc-match system-ui && fc-match 'Segoe UI'")
    FILM.mkdir(parents=True, exist_ok=True)
    display = ":99"
    screen = subprocess.Popen(["Xvfb", display, "-screen", "0", f"{SCREEN}x24", "-nolisten", "tcp"])
    for _ in range(100):
        if Path("/tmp/.X11-unix/X99").exists():
            break
        time.sleep(0.1)
    # The pointer a viewer follows: Adwaita's arrow and hand, drawn into the film by ffmpeg.
    shown = {**os.environ, "DISPLAY": display, "XCURSOR_THEME": "Adwaita", "XCURSOR_SIZE": "32"}
    subprocess.run(["xdotool", "mousemove", "1780", "1000"], env=shown, check=True)
    log = (FILM / "ffmpeg.log").open("w")
    # Its log's "start:" is the first frame's time in seconds since 1970 (x11grab stamps frames with the
    # clock), which the timeline's moments are measured on; this note is the cut's fallback.
    (FILM / "film-clock.txt").write_text(str(time.time()))
    recorder = subprocess.Popen(
        ["ffmpeg", "-hide_banner", "-f", "x11grab", "-framerate", str(FRAMES_PER_SECOND), "-video_size", SCREEN, "-draw_mouse", "1",
         "-thread_queue_size", "1024", "-i", display, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
         str(FILM / "recording.mp4")],
        stdin=subprocess.PIPE, stdout=log, stderr=subprocess.STDOUT, env=shown)
    try:
        steps["the demo, driven"] = run_step("node", "app/scripts/demo-video.ts", "--program", check_linux_app.PROGRAM, "--out", str(FILM),
                                             cwd="/root/check", timeout=90 * 60, env=shown)
    finally:
        recorder.communicate(b"q", timeout=300)  # q ends ffmpeg's film properly, its index written
        screen.terminate()
    files = {name: (FILM / name).read_bytes() for name in ("recording.mp4", "timeline.json", "ffmpeg.log", "film-clock.txt", "last.png")
             if (FILM / name).exists()}
    files |= {f"songs/{path.name}": path.read_bytes() for path in check_linux_app.SONGS.glob("*") if path.is_file() and not path.name.startswith(".")}
    files |= {f"logs/{path.name}": path.read_bytes() for path in (check_linux_app.DATA / "logs").glob("*") if path.is_file()}
    # The captions' letters, the window's own, for the cut on this Mac.
    files |= {"caption-font.ttf": path.read_bytes() for path in Path("/usr/share/fonts/truetype/open-sans").glob("OpenSans-*old.ttf")
              if "semibold" in path.name.lower()}
    return {"steps": steps, "files": files}


@dataclass
class Piece:
    """A stretch of the film, in seconds from its start, shown at a speed, with a caption or a take's song under it."""
    start: float
    end: float
    speed: int = 1
    caption: str | None = None
    song: Path | None = None  # the take's file
    song_from: float = 0.0  # the second of the take's file the piece starts at (a Short's chapter starts mid-song)
    last: bool = False  # the video's end: the song fades out with the picture

    @property
    def length(self) -> float:
        return (self.end - self.start) / self.speed


def speed_for(start: float, end: float, at_most: float) -> int:
    """A whole speed that shows a stretch in about at_most seconds; 1 when it's near that already."""
    return 1 if end - start <= at_most * 1.25 else round((end - start) / at_most)


def pieces(timeline: dict, film_start: float, folder: Path) -> list[Piece]:
    """The cut: real time wherever the person acts, setup and loading sped up, each take's making shown in
    about 24 s, a taste of each take the app said skipped a line, and the kept take playing to the end."""
    def at(moment: float) -> float:
        return moment - film_start

    takes = timeline["takes"]
    # The take the recognizer heard sing every line, else the fewest skipped; a take not heard in time last.
    kept = min(range(len(takes)), key=lambda index: (takes[index]["notSung"] is None, takes[index]["notSung"] or 0, index))
    plan = [Piece(at(timeline["opened"]) - 0.3, at(timeline["setupClicked"]) + 4)]
    setup = (at(timeline["setupClicked"]) + 4, at(timeline["studio"]) - 1)
    speed = speed_for(*setup, 8)
    plan.append(Piece(*setup, speed=speed, caption=f"Setting up, once · shown {speed}× faster"))
    loading = (at(timeline["studio"]) - 1, at(timeline["ready"]) + 0.5)
    speed = speed_for(*loading, 4)
    plan.append(Piece(*loading, speed=speed, caption=f"Loading the models · shown {speed}× faster" if speed > 1 else None))
    for index, take in enumerate(takes[: kept + 1]):
        # The person's part: the occasion, the name and Make song; for another take, the note and its button.
        # A take the best take first made in the background plays at the press: the press's piece ends where it starts,
        # and its making is a sliver, so each take keeps its three pieces (the YouTube cut's lines count on them).
        pressed = min(at(take["clicked"]) + 1, at(take["playing"]))
        plan.append(Piece(loading[1] if index == 0 else at(take["clicked"]) - 3, pressed))
        making = (pressed, at(take["playing"])) if at(take["playing"]) - pressed >= 0.5 else (pressed - 0.04, pressed)
        speed = speed_for(*making, 24)
        plan.append(Piece(*making, speed=speed, caption=f"Making the song · shown {speed}× faster" if speed > 1 else None))
        song = folder / "songs" / take["file"]
        if index < kept:
            plan.append(Piece(at(take["playing"]), at(take["playing"]) + 6, song=song))
        else:
            plan.append(Piece(at(take["playing"]), at(take["playing"]) + timeline["played"], song=song, last=True))
    return plan


def caption_picture(text: str, font: Path, file: Path) -> Path:
    """The caption as a dark rounded label with white letters, on a clear ground, laid over the film."""
    from PIL import Image, ImageDraw, ImageFont

    letters = ImageFont.truetype(str(font), 34)
    ascent, descent = letters.getmetrics()
    across, down = 32, 14
    width = round(ImageDraw.Draw(Image.new("RGBA", (1, 1))).textlength(text, font=letters)) + 2 * across
    height = ascent + descent + 2 * down
    picture = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(picture)
    draw.rounded_rectangle((0, 0, width - 1, height - 1), radius=height // 2, fill=(24, 24, 28, 214))
    draw.text((across, down), text, font=letters, fill=(255, 255, 255, 255))
    picture.save(file)
    return file


def film_start(folder: Path) -> float:
    """When the film's first frame was taken, on the clock the timeline's moments use."""
    started = re.search(r"start: (\d+\.\d+)", (folder / "ffmpeg.log").read_text())
    if not started:
        sys.exit(f"DEMO_FILM_NO_START: {folder / 'ffmpeg.log'} doesn't say when the film started")
    start = float(started.group(1))
    if start < 1e9:  # not a clock time: the moment just before ffmpeg started, as film() noted it
        start = float((folder / "film-clock.txt").read_text())
        print(f"DEMO_FILM_START_GUESSED: ffmpeg's log gives no clock time; using {start}, a fraction of a second early")
    return start


def cut(folder: Path) -> Path:
    timeline = json.loads((folder / "timeline.json").read_text())
    plan = pieces(timeline, film_start(folder), folder)
    inputs = ["-i", str(folder / "recording.mp4")]
    count = 1  # ffmpeg numbers its inputs in order: the film is 0

    def add_input(*arguments: str) -> int:
        nonlocal count
        inputs.extend(arguments)
        count += 1
        return count - 1

    graph: list[str] = []
    for number, piece in enumerate(plan):
        frames = (f"[0:v]trim=start={piece.start:.3f}:end={piece.end:.3f},setpts=(PTS-STARTPTS)/{piece.speed},"
                  f"fps={FRAMES_PER_SECOND},format=yuv420p")
        if piece.caption:
            label = caption_picture(piece.caption, folder / "caption-font.ttf", folder / f"caption-{number}.png")
            caption = add_input("-loop", "1", "-framerate", str(FRAMES_PER_SECOND), "-i", str(label))
            graph += [f"{frames}[film{number}]", f"[film{number}][{caption}:v]overlay=x=(W-w)/2:y=H-h-48:shortest=1[v{number}]"]
        else:
            graph.append(f"{frames}[v{number}]")
        sound = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
        if piece.song:
            song = add_input("-i", str(piece.song))
            fade = 3 if piece.last else 0.25
            graph.append(f"[{song}:a]atrim=0:{piece.length:.3f},asetpts=PTS-STARTPTS,{sound},"
                         f"afade=t=in:d=0.05,afade=t=out:st={piece.length - fade:.3f}:d={fade}[a{number}]")
        else:
            graph.append(f"anullsrc=r=48000:cl=stereo:d={piece.length:.3f},{sound}[a{number}]")
    total = sum(piece.length for piece in plan)
    graph.append("".join(f"[v{number}][a{number}]" for number in range(len(plan))) + f"concat=n={len(plan)}:v=1:a=1[joined][audio]")
    graph.append(f"[joined]fade=t=out:st={total - 1.2:.3f}:d=1.2[video]")
    out = folder / "songbrew-demo.mp4"
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *inputs, "-filter_complex", ";".join(graph),
                    "-map", "[video]", "-map", "[audio]", "-c:v", "libx264", "-preset", "slow", "-crf", "22", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(out)], check=True)
    # A still from the song playing, for a page that shows the video before it's played.
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{total - plan[-1].length + 12:.3f}", "-i", str(out),
                    "-frames:v", "1", "-q:v", "3", str(folder / "songbrew-demo.jpg")], check=True)
    (folder / "cut.txt").write_text("".join(f"{piece.start:8.1f} to {piece.end:8.1f} s of the film, {piece.speed}×, {piece.length:5.1f} s"
                                            f"{', ' + piece.caption if piece.caption else ''}{', ' + piece.song.name if piece.song else ''}\n"
                                            for piece in plan) + f"{total:.1f} s in all\n")
    site = MUSIC / "local" / "demo-video" / "site"
    shutil.rmtree(site, ignore_errors=True)
    site.mkdir(parents=True)
    shutil.copy2(out, site / out.name)
    shutil.copy2(folder / "songbrew-demo.jpg", site / "songbrew-demo.jpg")
    print(f"{total:.0f} s: {out} (pieces in {folder / 'cut.txt'}), copied to {site}")
    return out


@app.local_entrypoint()
def main(gpu: str = "A10G", edit_only: bool = False):
    import card_runs  # here only: the card's machine needs no copy of it
    import check_on_modal  # its fresh_folder, here only: the machine has no copy of it

    if not edit_only:  # --edit-only cuts the last film on this Mac, without a card
        card_runs.allow("demo_video.py")

    folder = MUSIC / "local" / "demo-video" / check_linux_app.VERSION
    if not edit_only:
        result = film.with_options(gpu=gpu).remote()
        folder = check_on_modal.fresh_folder(folder)
        (folder / "steps.txt").write_text("\n".join(f"## {name}: {step['code']}\n$ {step['command']}\n{step['output'][-8000:]}\n"
                                                    for name, step in result["steps"].items()))
        for name, data in result["files"].items():
            (folder / name).parent.mkdir(parents=True, exist_ok=True)
            (folder / name).write_bytes(data)
        if result["steps"]["the demo, driven"]["code"] != 0:
            sys.exit(f"DEMO_FILM_FAILED: {folder / 'steps.txt'}")
    cut(folder)
