# hubnx Music

**Make full songs with vocals on your own computer.** It's free, with no account and no limits, and your songs stay with you.

<a href="https://music.hubnx.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/song-dark.png">
    <img src=".github/readme/song-light.png" alt="hubnx Music's window: a birthday song for Maya, its lyrics lit as it plays, beside the description box and a list of songs">
  </picture>
</a>

[Watch a demo (an earlier version)](https://music.hubnx.com/video/songbrew-demo.mp4)

[![Download for Mac](https://img.shields.io/badge/Download_for_Mac-4f46e5?style=for-the-badge)](https://github.com/hubnx/music/releases/latest)
[![Get it from the Microsoft Store](https://img.shields.io/badge/Microsoft_Store-4f46e5?style=for-the-badge)](https://apps.microsoft.com/detail/9NRK3273LC0F)
[![Download for Linux](https://img.shields.io/badge/Download_for_Linux-4f46e5?style=for-the-badge)](https://github.com/hubnx/music/releases/latest)

On a Mac you can also install it with Homebrew: `brew tap hubnx/tap && brew trust hubnx/tap && brew install --cask hubnx/tap/hubnx-music` (Homebrew 7 loads nothing from a tap you haven't trusted, so the middle step is part of the command). Every download, the Windows installer included, is on the [releases page](https://github.com/hubnx/music/releases/latest).

## What your computer needs

Check this before you download: the first time it opens, hubnx Music downloads about 10 GB on a Mac and 14 GB on Windows or Linux.

| | Needs |
|---|---|
| **Mac** | An Apple chip (M1 or later), macOS 14 or later, 16 GB of memory, 20 GB of free space |
| **Windows** | An NVIDIA RTX 30 series graphics card or newer, with 8 GB of its own memory; Windows 10 or 11, 64-bit; 16 GB of memory (20 GB or more recommended); 20 GB of free space |
| **Linux** | The same NVIDIA card, with NVIDIA's driver 570 or later; Ubuntu 22.04 or later, or another 64-bit Linux as recent; 16 GB of memory (20 GB or more recommended); 20 GB of free space |

**Not yet:** Macs with Intel chips, and PCs without an NVIDIA card.

**How long a song takes:** under a minute for a 2-to-3-minute song on most NVIDIA cards (about 40 seconds on a fast 8 GB card), and about a minute on an M3 Pro Mac. The first song after you open the app takes a little longer.

## What it does

- **Describe a song in a few words**, pick a style, or leave the box empty for a surprise. hubnx Music writes the lyrics and makes the music, singing included.
- **Make a song for someone:** a birthday, a wedding or a thank-you, with their name in it.
- **Use your own lyrics, or no singing at all.** To have it sung in another language, name the language in your description.
- **It listens to every take** and marks any line that wasn't sung. Make another take, redo one part, or restyle the whole song.
- **The lyrics light up as the song plays.** Save it as MP3 or WAV, the lyrics as LRC or SRT, or the song as a lyric video.
- **Send a song to your phone** over your home Wi-Fi.

## Private by design

Your descriptions, lyrics and songs never leave your computer. hubnx Music downloads its parts once, when it's first set up, and after that it works without the internet. It checks music.hubnx.com for updates, and it sends feedback only when you press Send. The [privacy page](https://music.hubnx.com/privacy/) lists every site it talks to.

## Your songs

Use your songs as you like, commercially too: the app claims nothing and adds no watermark. Its music models are openly licensed, but their makers haven't said what music they learned from, so we can't promise a song is free of other people's rights.

## Help and feedback

We're building hubnx Music every day, and we want it to be the best free song maker there is. What would make it better for you? [Send feedback](https://music.hubnx.com/feedback/) or write to music@hubnx.com. To report a bug with the details, use *Send feedback* inside the app: it can attach the app's log, and it shows you everything before you send it.

## Build it yourself

[CONTRIBUTING.md](CONTRIBUTING.md) has the build and test commands, how the app is put together, and the traps a contributor should know.

## Credits

hubnx Music is built on open-source software:

- [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) writes the lyrics and makes the music (MIT license).
- [Whisper](https://github.com/openai/whisper) checks which lyrics each take really sang (MIT license).
- [Electron](https://github.com/electron/electron) is the app's window, and [uv](https://github.com/astral-sh/uv) installs its Python parts.

Every part, with its license and notices in full, is on the [open-source licenses page](https://music.hubnx.com/licenses/), and in the app under Settings › About › Licenses.

## License

hubnx Music is free software under the [GNU Affero General Public License 3.0](LICENSE). It's made by [Hub Nexus](https://www.hubnx.com).

Want to help? Before your first pull request is merged, you sign our contributor license agreement (Apache's standard one) by posting one comment. It lets HubNX ship your work in the Mac App Store and the Microsoft Store, and offer the code under other licenses too. [CONTRIBUTING.md](CONTRIBUTING.md) has the details.

If hubnx Music is useful to you, a star on GitHub helps other people find it.
