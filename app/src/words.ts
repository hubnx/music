/**
 * Every word the window shows, in one place, so a screen's wording is checked and changed here
 * (Hub Nexus's clarity check). The engine sends codes; this turns them into sentences.
 */
import { APP_NAME, WEBSITE_PAGES } from "./shared/app-api.ts";
import type { RedoMode, RestyleStrength } from "./shared/engine-protocol.ts";

const userAgent = typeof navigator === "object" && navigator !== null && typeof navigator.userAgent === "string" ? navigator.userAgent : "";
const isMac = userAgent.includes("Macintosh");
const isWindows = userAgent.includes("Windows");

/** Restyle (docs/features/takes-and-editing.md): a take made again in another style, how far in three steps. */
const restyleWords = {
  heading: "Restyle this take",
  styleLabel: "New style",
  stylePlaceholder: "For example: acoustic folk with fingerpicked guitar",
  styleMissing: "Say the style to make it in, or pick one.",
  examplesLabel: "Styles",
  // Each fills the box with a style alone: the song's words, tempo and key stay its own.
  examples: [
    { label: "Acoustic", style: "acoustic, fingerpicked guitar, warm and intimate" },
    { label: "Rock", style: "rock, driving electric guitars, big drums" },
    { label: "Lo-fi", style: "lo-fi hip hop, mellow jazzy keys, soft dusty drums" },
    { label: "Orchestral", style: "orchestral, cinematic strings and brass" },
    { label: "Country", style: "country, acoustic guitar, banjo and fiddle" },
    { label: "Synthwave", style: "80s synthwave, analog synthesizers, drum machine" },
    { label: "Jazz", style: "smooth jazz, piano, upright bass, brushed drums" },
    { label: "Reggae", style: "reggae, offbeat guitar, deep bass" },
  ],
  strengthLegend: "How far",
  strengths: {
    close: { name: "Close", means: "the same song, with a touch of the new style" },
    balanced: { name: "Balanced", means: "the new style, with the tune still there" },
    free: { name: "Free", means: "the new style first; the words, tempo and key stay" },
  } satisfies Record<RestyleStrength, { name: string; means: string }>,
  button: "Restyle",
  cancel: "Cancel",
};

export const words = {
  appName: APP_NAME,
  restyle: restyleWords,
  settings: "Settings",
  done: "Done",
  cancel: "Cancel",
  tryAgain: "Try again",
  sendFeedback: "Send feedback",
  details: "Details",
  // Beside anything that opens the browser, as every Hub Nexus app marks links to other sites.
  opensBrowserMark: "↗",
  opensBrowser: "(opens in your browser)",

  // Save as video (src/lyric-video-view.ts; its rules: src/lyric-video.ts).
  video: {
    heading: "Save as video",
    intro: "A phone-shaped video of the whole song, its lyrics lit as they're sung, to send or post anywhere.",
    tag: (appName: string) => `Add a small "Made with ${appName}" tag`,
    sizeLegend: "Size",
    // The encoder's ceiling: a song's frames, mostly still, often come out at half of it (check-lyric-video.ts).
    phone: (megabytes: number) => `For phones, 720×1280 (up to about ${megabytes} MB)`,
    larger: (megabytes: number) => `Larger, 1080×1920 (up to about ${megabytes} MB)`,
    // Linux has no AAC encoder (scripts/probe-webcodecs.ts): said before, never a silent surprise (the brief).
    mp3Sound: "On this computer the video's sound is MP3, which some phones, iPhones among them, may not play.",
    make: "Make video",
    making: (percent: number) => `Making the video… ${percent}%`,
    takes: "It takes about as long as the song, or less. Your songs can still be made meanwhile.",
    notSaved: "The video wasn't saved.",
    failed: "The video couldn't be made. Try again; if it happens again, please send feedback.",
  },

  // Send to your phone (src/phone-view.ts). The phone's own words are src/shared/phone-words.ts. Each trouble a person
  // can hit is said before or as it happens.
  // Wi\u2011Fi: a hyphen no line breaks at, so "Wi-" never ends one line with "Fi" on the next.
  phone: {
    send: "Send to your phone…",
    heading: "Send to your phone",
    intro: "Open your songs on your phone, straight from this computer over your Wi\u2011Fi: play them with the lyrics lit, and save the MP3 or the video. Nothing goes through the internet.",
    // Said before the code shows, or the person refuses the question and concludes it's broken (the brief's point 2).
    firewall: isMac ? `If your Mac asks whether ${APP_NAME} may accept incoming connections, choose Allow.`
      : isWindows ? `Windows will ask whether to allow ${APP_NAME} on private networks: choose Allow, or your phone can't connect.` : null,
    ownWifi: "Use it on your own Wi\u2011Fi, not a café's or a hotel's: on a shared network, people nearby could see the songs as they pass.",
    networkLegend: "Which network is your phone on?",
    network: (name: string, address: string) => `${name} (${address})`,
    noNetwork: "This computer isn't on a home network right now. Join your Wi\u2011Fi, or turn on your phone's hotspot and join this computer to it, then try again.",
    show: "Show the code",
    scan: "Point your phone's camera at the code, then tap the link it shows. Your phone and this computer must be on the same Wi\u2011Fi.",
    codeLabel: "The code for your phone",
    typeIt: "Or type this address into your phone's browser:",
    closes: "It stays on your network and closes when you press Stop, or after 10 minutes without use.",
    noPhoneYet: "No phone yet? Some Wi\u2011Fi networks keep phones and computers apart (guest networks, hotels and schools often do). Try your home Wi\u2011Fi, or turn on your phone's hotspot and join this computer to it.",
    vpn: "A VPN is on, which can stop your phone reaching this computer: if your phone doesn't connect, turn the VPN off while you send.",
    connected: (phones: number) => phones === 1 ? "Your phone is connected." : `${phones} phones are connected.`,
    connectedHint: "You can close this: your songs stay open to your phone until you press Stop, or after 10 minutes without use.",
    anotherPhone: "Connect another phone",
    stop: "Stop",
    // Beside Stop, "Done" read as if it stopped sharing too (review gate 2, 2026-11-17): it closes the window.
    close: "Close",
    again: "Show a new code",
    showCode: "Show the code",
    waitingNotice: "Waiting for your phone to scan the code.",
    sharingNotice: (phones: number) => phones === 1 ? "Your songs are open to your phone." : `Your songs are open to ${phones} phones.`,
    ended: {
      stopped: "Stopped sharing with your phone.",
      idle: "Stopped sharing with your phone after 10 minutes without use.",
      refused: "Stopped sharing with your phone: something on your network kept trying to get in without the code.",
      failed: "Couldn't share with your phone. Try again; if it happens again, please send feedback.",
    },
    settingsText: "Play your songs on your phone and save them there, over your own Wi\u2011Fi.",
  },

  // Fix this line (src/line-fix-view.ts): the result is said, never promised before; a failure never blames the person
  // or the song.
  lineFix: {
    button: "Fix this line",
    fixing: "Fixing from the song's own singing…",
    // Where the recognizer loads afresh for each hearing (RECOGNISER_KEPT_FROM_GB): the wait measured on a card acting as
    // 8 GB (the press timed).
    fixingSlow: "Fixing from the song's own singing… about half a minute on this computer.",
    fixed: "Line fixed: play it",
    // The copy gives the same answer each time: no "this time", which would invite a press that changes nothing.
    notFixed: "Couldn't fix this line naturally from the song's own singing. Another take sings the song afresh.",
    wholePart: "This whole part wasn't sung: Redo the part, or make another take.",
  },

  // A failure's report: never sent by itself, so the first line says what goes and that it waits for the person's press.
  failureReport: {
    contains: "A report sends what you write and, if you leave it ticked, this computer's details and the end of the app's log. Nothing goes until you press Send.",
    twice: "It failed twice in a row. Telling us helps us fix it.",
    send: "Send a report",
    begun: (failure: string) => `Making a song failed twice in a row. The app said: “${failure}” `, // the person's to add to
  },

  setUp: {
    heading: "Set up once",
    intro: (gigabytes: number) =>
      `${APP_NAME} makes songs on this computer, free and with no account. First it downloads what it needs, about ${gigabytes} GB, once. After that it works without the internet.`,
    // Said, never a refusal: a computer under it may still make songs, slowly, with other programs closed. The
    // recommended figure was measured on NVIDIA cards (an 8 GB card's engine held 11.7 GB), not on a Mac's shared
    // memory, so a Mac is told only what it needs (review gate 3, 2026-11-17).
    lowMemory: (has: number, needed: number, recommended: number) =>
      `This computer has ${has} GB of memory. ${APP_NAME} needs ${needed} GB${isMac ? "" : ` (${recommended} GB or more recommended)`}, so songs may be slow or stop; close other programs while it works.`,
    button: "Set up",
    steps: {
      code: "Get the song engine",
      packages: "Install its parts",
      models: "Download the models",
      loading: "Start up",
    },
    downloaded: (done: string, total: string) => `${done} of ${total}`,
    secondsSoFar: (text: string) => `${text} so far`,
    reassurance: "You can keep using your computer meanwhile. If the download stops, it picks up where it left off.",
    failedHeading: (code: string) => failedHeadings[code] ?? "Setup didn't finish",
    sendLog: "Send the log",
    whichComputers: "See which computers work",
    downloadAgain: "Download it again",
    examplesHeading: "Hear what it makes",
    examplesIntro: `Songs ${APP_NAME} made on a rented graphics card, each the best of three takes. They play from its website when you press play.`,
    playExample: (title: string) => `Play “${title}”`,
    pauseExample: (title: string) => `Pause “${title}”`,
    exampleFailed: "That song couldn't play. Check your internet connection, then try again.",
  },

  errors: {
    unsupported_computer:
      "It needs an Apple chip (M1 or later) or an NVIDIA graphics card.",
    older_nvidia_card:
      `This computer's graphics card is older than the NVIDIA RTX 30 series, which ${APP_NAME} needs on Windows for now.`,
    nvidia_driver_unusable: `${APP_NAME} can't use this computer's NVIDIA card: its driver is probably too old. Update the NVIDIA driver to version 570 or later, then try again.`,
    app_damaged: `Some of ${APP_NAME}'s own files are missing or damaged. Download it again and install it over this copy.`,
    download_failed: "The download stopped. Check your internet connection, then try again.",
    models_download_failed: "Downloading the models stopped. Check your internet connection, then try again.",
    packages_failed: "Installing the song engine's parts failed. Try again; if it fails again, please send feedback.",
    text_failed: "The lyrics couldn't be written. Try again, or change the description.",
    music_failed: "The music couldn't be made. Try again.",
    engine_stopped: "The song engine stopped unexpectedly. Try again; if it happens again, please send feedback.",
    requests_unreadable: "The song engine stopped unexpectedly. Try again; if it happens again, please send feedback.",
    remove_failed: "Some downloaded parts couldn't be removed; another program may be using them. Close it, then remove them again in Settings.",
    song_filing_failed: "The song was made but couldn't be saved in your songs folder. Check the folder in Settings, then try again.",
    other: "Something went wrong. Try again; if it happens again, please send feedback.",
  } as Record<string, string>,

  warnings: {
    untested_small_card: "Your graphics card has less memory than the cards we've tested, so songs may take longer.",
    untested_small_mac: "This Mac has less memory than the Macs we've tested, so songs may take longer.",
    mac_sound_model_float32: "Songs take a little longer on this Mac.",
    mac_decoder_float32: "Songs take a little longer on this Mac.",
    plain_settings_after_load_failure: "Songs take a little longer on this computer.",
    models_unpinned:
      "Hugging Face couldn't be reached, so the models came from another source at their newest version, which we haven't tested. Songs may sound a little different.",
  } as Record<string, string>,

  make: {
    heading: "Make a song",
    ideaLabel: "Describe your song",
    ideaPlaceholder: "For example: an upbeat pop song about a summer road trip",
    ideaHint: "Leave it empty for a surprise, or start from one of these:",
    // Each fills the box with the next of its ideas, so songs in a style don't all start from the same line
    // (decided 2026-11-10); the text model takes the style, instruments, tempo and key from it.
    examples: [
      { label: "Upbeat pop", ideas: [
        "an upbeat pop song about a summer road trip, bright synths and handclaps, a big singalong chorus",
        "a feel-good pop song about dancing in the kitchen, funky guitar and a warm female vocal",
        "an upbeat pop anthem about a best friend who always shows up, punchy drums and shimmering synths",
        "a bubbly pop song about a first date, playful bass, finger snaps and a catchy hook",
        "a sunny pop song about moving to a new city, acoustic guitar, claps and a bright male vocal",
      ] },
      { label: "Acoustic ballad", ideas: [
        "a heartfelt acoustic ballad about coming home, fingerpicked guitar and a soft male vocal",
        "a tender acoustic love song about a long marriage, piano and cello, a warm female vocal",
        "a quiet acoustic ballad about a letter never sent, gentle guitar, slow and intimate",
        "an acoustic ballad about growing up and letting go, guitar and soft harmonies",
        "a hopeful acoustic song about starting over, strummed guitar and a gentle duet",
      ] },
      { label: "Hip-hop", ideas: [
        "a confident hip-hop track about chasing your dreams, hard drums and a deep bass line",
        "a laid-back hip-hop song about summer nights with friends, smooth keys and a mellow flow",
        "an energetic hip-hop anthem about hometown pride, punchy 808s and a chanted chorus",
        "a reflective hip-hop track about a parent's sacrifices, soulful piano and boom-bap drums",
        "a playful hip-hop song about winning at video games, a bouncy beat and a catchy hook",
      ] },
      { label: "Rock anthem", ideas: [
        "an anthemic rock song about never giving up, big guitars and pounding drums",
        "a stadium rock anthem for a team on its way to the final, gang vocals and power chords",
        "a gritty rock song about a long drive at night, distorted guitar and a raspy male vocal",
        "an uplifting rock ballad about a friend who believed in you, a soaring guitar solo",
        "a fast punk-rock song about the last day of school, loud guitars and a shouted chorus",
      ] },
      { label: "Country", ideas: [
        "a country song about a small town and old friends, acoustic guitar and pedal steel",
        "an upbeat country song about a Friday night on a dirt road, banjo and fiddle",
        "a heartfelt country ballad about a grandfather's farm, slide guitar and a warm male vocal",
        "a country love song about dancing in the porch light, gentle twang and harmonies",
        "a rowdy country singalong about a pickup truck and a summer job, fiddle and handclaps",
      ] },
      { label: "R&B", ideas: [
        "a smooth R&B love song, a silky vocal, soft keys and a slow groove",
        "a modern R&B song about late-night phone calls, airy synths and a falsetto chorus",
        "an upbeat R&B track about feeling good in your own skin, funky bass and bright horns",
        "a soulful R&B ballad about forgiveness, gospel organ and a powerful female vocal",
        "a laid-back R&B song about a slow Sunday morning, warm electric piano and a gentle beat",
      ] },
      { label: "Lo-fi", ideas: [
        "a laid-back lo-fi song about a rainy afternoon, dusty piano and soft vinyl crackle",
        "a mellow lo-fi song about studying late with a cup of tea, jazzy chords and a hushed vocal",
        "a dreamy lo-fi song about a city at sunset, warm bass and a lazy beat",
        "a cozy lo-fi song about a quiet train ride home, soft guitar and tape hiss",
        "a calm lo-fi song about watching the snow fall, muted keys and a whispery vocal",
      ] },
      { label: "Lullaby", ideas: [
        "a gentle lullaby for a sleepy baby, music box and a soft female vocal",
        "a soothing lullaby about the moon watching over you, soft harp and humming",
        "a tender lullaby from a father to his newborn, quiet guitar and a low, warm voice",
        "a dreamy lullaby about counting stars, celesta and strings, very slow",
        "a calm bedtime song about a teddy bear's adventures, gentle piano and a soft voice",
      ] },
    ],
    occasionHint: "Or a song for someone:",
    // Each fills the box with the next of its ideas and asks for the name, which its line sings first in every
    // chorus: the text model drops names (docs/features/making-songs.md).
    occasions: [
      { label: "Birthday", line: (name: string) => `Happy birthday, dear ${name}`, ideas: [
        "a happy birthday song with a big singalong chorus",
        "a funny birthday song about getting one year older",
        "a heartfelt birthday song for someone who means the world",
      ] },
      { label: "Wedding", line: (name: string) => `${name}, here's to forever`, ideas: [
        "a romantic first-dance song for a wedding",
        "a joyful wedding song about two people becoming a family",
        "a gentle love song for a wedding ceremony",
      ] },
      { label: "Anniversary", line: (name: string) => `${name}, I'd choose you all over again`, ideas: [
        "a tender anniversary love song about years together",
        "an upbeat anniversary song about still being in love",
        "a warm anniversary ballad about the little everyday moments",
      ] },
      { label: "Graduation", line: (name: string) => `${name}, the world is waiting for you`, ideas: [
        "a proud graduation song about the road ahead",
        "an upbeat graduation song about friends and the last day of school",
        "an inspiring graduation anthem about dreams coming true",
      ] },
      { label: "Thank you", line: (name: string) => `Thank you, ${name}, for everything`, ideas: [
        "a warm thank-you song for a teacher",
        "a heartfelt thank-you song for a mom",
        "an upbeat thank-you song for a best friend",
      ] },
      { label: "Friendship", line: (name: string) => `${name}, you'll always be my friend`, ideas: [
        "an upbeat song about a best friend who is always there",
        "a nostalgic song about childhood friends",
        "a fun road-trip song for a group of friends",
      ] },
    ],
    nameLabel: "Their name",
    // What the lyrics hold, not a promise of the singing: the singer sang it at 2 of 6 chorus starts in a measured
    // film (docs/features/making-songs.md › Backlog).
    nameHint: (line: string | null) => line ? `The lyrics start every chorus with “${line}”.` : "Written into every chorus. Leave it empty for none.",
    lyricsLegend: "Lyrics",
    writeForMe: "Write for me",
    useMine: "My lyrics",
    noSinging: "No singing",
    myLyricsLabel: "Your lyrics",
    myLyricsHint: "Sung as you wrote them. You can mark parts like [Verse] and [Chorus].",
    lyricsMissing: "Add your lyrics, or choose “Write for me”.",
    lengthLabel: "Length",
    lengthAuto: "Let the song decide",
    lengthMinutes: (minutes: number) => `About ${minutes} minute${minutes === 1 ? "" : "s"}`,
    lengthExactly: (seconds: number) => `Exactly ${seconds === 60 ? "1 minute" : seconds < 120 ? `${seconds} seconds` : `${seconds / 60} minutes`}`,
    button: "Make song",
    gettingReady: "Getting ready…",
    loadingModels: "Getting ready to make songs: loading the music models",
    making: "Making…",
    cancel: "Cancel",
    writing: "Writing the lyrics…",
    music: (percent: number) => `Making the music · ${percent}%`,
    redoing: (part: string, percent: number) => `Making “${part}” again · ${percent}%`,
    restyling: (style: string) => `Making it again as “${style}”`,
    secondsLeft: (seconds: number) => `About ${seconds} second${seconds === 1 ? "" : "s"} left`,
    cancelled: "Canceled.",
  },

  song: {
    rename: "Rename",
    save: "Save",
    cancel: "Cancel",
    titleLabel: "Song title",
    saveMp3: "Save as MP3",
    saveWav: "Save as WAV",
    saveLrc: "Save lyrics as LRC",
    saveSrt: "Save lyrics as SRT",
    saveVideo: "Save as video…",
    saving: "Saving…",
    saved: (file: string) => `Saved: ${file}`,
    saveFailed: "The copy couldn't be saved. Try again.",
    renameFailed: "The song couldn't be renamed. Try again.",
    trashFailed: "The song couldn't be moved to the Trash. Try again.",
    remakeGroup: "Remake",
    saveGroup: "Save and share",
    another: "Make another take",
    restyle: "Restyle",
    remake: "Edit lyrics and remake",
    showInFolder: isMac ? "Show in Finder" : "Show in folder",
    report: "Report this song",
    moveToTrash: isWindows ? "Move to Recycle Bin" : "Move to Trash",
    moveTakeToTrash: isWindows ? "Move this take to Recycle Bin" : "Move this take to Trash",
    takes: "Takes",
    takeLabel: (number: number, kept: boolean) => `Take ${number}${kept ? ", kept" : ""}`,
    keepTake: "Keep this take",
    keepFailed: "The take couldn't be kept. Try again.",
    lyrics: "Lyrics",
    // The column before any song is picked or made (an empty column read as a gap, 2026-12-04).
    lyricsEmpty: "A song's lyrics show here while it's made, then light up line by line as it plays.",
    playFrom: (line: string) => `Play from “${line}”`,
    // What the recognizer heard of a take (docs/features/lyrics.md › every take checked): beside the line.
    notSung: "Not sung",
    sungTimes: (times: number) => `×${times}`,
    sungTimesSpoken: (times: number) => `sung ${times === 2 ? "twice" : `${times} times`}`,
    redo: "Redo",
    redoLabel: (part: string) => `Redo “${part}”, keeping its beat and the rest of the song`,
    redoNew: "Redo with new music",
    // Starts with the button's own words, so a person who says them to Voice Control or Voice Access reaches it.
    redoNewLabel: (part: string) => `Redo with new music: “${part}”, keeping the rest of the song`,
    // How it was made, for a redone take: which part of which take, and which way.
    redoneFrom: (part: string, take: number | null, mode: RedoMode) =>
      `“${part}” of ${take ? `take ${take}` : "a take since moved to the Trash"} made again, ${mode === "keep_beat" ? "keeping its beat" : "with new music"}`,
    // How it was made, for a restyled take: which take, in which style, how far from it.
    restyledFrom: (style: string, take: number | null, strength: RestyleStrength) =>
      `${take ? `Take ${take}` : "A take since moved to the Trash"} made again as “${style}”, ${restyleWords.strengths[strength].name.toLowerCase()}`,
    // How it was made, for a take Fix this line kept: the line, and the take it was missing from.
    lineFixedFrom: (line: string, take: number | null) =>
      `${take ? `Take ${take}` : "A take since moved to the Trash"} with “${line}” sung again`,
    // Above the lyrics once the take is heard (docs/features/lyrics.md): a redo of one line was measured and
    // doesn't bring it back, so the two things that help are named instead.
    linesNotSung: (count: number) =>
      `${count === 1 ? "1 line wasn't" : `${count} lines weren't`} sung. Another take sings the whole song afresh; Redo beside a part sings that part again.`,
    // A take the hearing couldn't follow (over half its lines unheard: engine/music_engine/hearing.py), whose lines it
    // then marks none of; said, as it was once silent (decided 2026-11-18). By how many lines light: none;
    // only those it heard, where the engine's timing is missing; every one, by the engine's timing.
    notFollowed: `${APP_NAME} couldn't follow most of the words in this take, so they won't light up. Another take may sing them more clearly.`,
    notFollowedSome: `${APP_NAME} couldn't follow most of the words in this take, so only the lines it heard light up. Another take may sing them more clearly.`,
    notFollowedLit: `${APP_NAME} couldn't follow most of the words in this take, so it can't tell which lines weren't sung. Another take may sing them more clearly.`,
    // With a Fix this line button on the screen (src/studio-view.ts › fixPlan).
    linesNotSungFixable: (count: number) => count === 1
      ? "1 line wasn't sung. Fix this line puts it back from the song's own singing."
      : `${count} lines weren't sung. Fix this line puts back those the song sings elsewhere.`,
    noSinging: "No singing",
    howMade: "How it was made",
    madeWith: (version: string) => `Made on this computer by ${APP_NAME} ${version}`,
    fromIdea: (idea: string) => `From “${idea}”`,
    fromSurprise: "From a surprise idea",
    tempo: (bpm: number) => `${bpm} BPM`,
    parts: "Parts of the song",
    playPart: (part: string) => `Play from “${part}”`,
    partNotTimed: (part: string) => `${part}: its lines weren't timed, so it can't be played from or redone`,
    madeIn: (length: string, date: string, seconds: number) => `${length} · Made ${date} in ${seconds} seconds`,
    // The words come first (docs/features/lyrics.md › Decided): said once, under the title.
    lengthRaised: (length: string, chosen: string) => `Made ${length} long so every line fits; you chose about ${chosen}.`,
    linesBeyond: (lines: number, length: string) => `About ${lines} lines may not fit in ${length}: shorten the lyrics, or make two songs.`,
  },

  songs: {
    heading: "Your songs",
    empty: "Songs you make appear here.",
    unreadable: "Your songs couldn't be read. Check the songs folder in Settings.",
    takes: (count: number) => `${count} takes`,
    search: "Search your songs",
    noMatch: "No song matches that.",
  },

  player: {
    play: "Play",
    pause: "Pause",
    position: "Position in the song",
    positionText: (at: string, total: string) => `${at} of ${total}`,
    volume: "Volume",
    takeOf: (number: number, total: number) => `Take ${number} of ${total}`,
  },

  // A newer version (src/update-view.ts): the notice under the top bar, and Settings › About.
  update: {
    ready: (version: string) => `${APP_NAME} ${version} is ready. It installs the next time you quit.`,
    // Says what pressing it does, quitting the app to update it (designed 2026-11-13).
    restart: "Restart to update",
    restarting: "Restarting…",
    // Shown on a Mac copy outside Applications, or on Linux for the .deb's copy or an AppImage in a folder
    // the person can't write to (electron/updates.ts › canReplaceItself); Windows always updates itself.
    outOfReach: (version: string) => isMac
      ? `${APP_NAME} ${version} is out. Download it and drag it into Applications: from there, it updates itself.`
      : `${APP_NAME} ${version} is out. Download it and install it as you did this copy.`,
    download: "Download",
    downloading: (version: string) => `${APP_NAME} ${version} is downloading…`,
    whatsNew: "What's new",
    later: "Later",
    check: "Check for updates",
    checking: "Checking for updates…",
    newest: "You have the newest version.",
    unreachable: "Couldn't check. Try again when you're online.",
    tryAgain: "Try again",
    // A copy run from its code, or an AppImage unpacked and run from its folder (electron/updates.ts).
    notUpdating: "This copy doesn't update itself.",
    // A store copy is its store's to update (electron/updates.ts › updateSource); the Mac App Store's gets no
    // button, as Apple allows updates through the store alone (2.4.5(vii)).
    microsoftStore: "Updates come from the Microsoft Store.",
    openMicrosoftStore: "Open the Microsoft Store",
    macAppStore: "Updates come from the App Store.",
  },

  // What's new (src/whats-new-view.ts): before a found version installs, and once on a new version's first open.
  whatsNew: {
    heading: (version: string) => `What's new in ${APP_NAME} ${version}`,
    // Several versions, each under its number: the heading leaves the number to them, so none is said twice.
    headingSeveral: `What's new in ${APP_NAME}`,
    ok: "OK",
  },
  // The open-source licenses (src/licenses-view.ts): the brand's US spelling, licenses.
  licensesView: {
    heading: "Open-source licenses",
    loading: "Reading the licenses…",
    intro: `${APP_NAME} is built on open-source software. Here is each part, with its license and notices, as this copy carries it.`,
    builtIn: "Built into the app",
    chromium: "Chromium",
    chromiumNote: "The app's window is Chromium, inside Electron. Its notices list hundreds of components, each with its license, so they open as a file of their own, from this copy.",
    openChromium: "Open Chromium's notices",
    pythonCarried: "Python and its packages, carried in this copy",
    pythonSetup: "Python and its packages, downloaded by setup",
    pythonNotYet: `Setup downloads Python and the packages the song engine needs. Once ${APP_NAME} is set up, each of them is listed here with its license.`,
    failed: `The licenses couldn't be shown. They're also on ${WEBSITE_PAGES.licenses}`,
  },
  // The rename's note (src/whats-new-view.ts › openRenameNote), its words reviewed (2026-11-19).
  // Approved 2026-11-19 (renamed 11-20); nothing is given for a star (GitHub's rules).
  openSource: {
    heading: `${APP_NAME} is open source now`,
    body: `${APP_NAME}'s code is now public on GitHub. Anyone can see how it works, check that your songs stay on your computer, and help make it better. If you like ${APP_NAME}, a star on GitHub helps other people find it.`,
    openGitHub: "Open GitHub",
    close: "Close",
  },
  renamed: {
    heading: `Songbrew is now ${APP_NAME}`,
    body: "Same app, same songs. Your settings and downloads stay as they were.",
    songsMoved: `Your songs folder moved with it, to Music › ${APP_NAME}.`,
  },

  // The first week's check-in (check-in.ts), once, when seven days have passed.
  checkIn: {
    asked: (songs: number) => songs
      ? `A week with ${APP_NAME}: you made ${songs === 1 ? "1 song" : `${songs} songs`}. How is it going?`
      : `You set up ${APP_NAME} a week ago. How is it going?`,
    tellUs: "Tell us",
    notNow: "Not now",
  },
  // The best take first (src/best-take-view.ts): the offer says how many more lines another take sang, never "better",
  // as a person may prefer the one with fewer.
  bestTake: {
    // "The lyrics", not "your words": the app often wrote them. Where the chorus openings decide (an occasion's name
    // opens each), that's what it says (review gate 2, 2026-11-14).
    offer: (take: number, moreLines: number, moreChorusStarts: number) => moreChorusStarts > 0 && moreLines < 2
      ? `Take ${take} sings the first line of ${moreChorusStarts} more ${moreChorusStarts === 1 ? "chorus" : "choruses"}.`
      : `Take ${take} sings ${moreLines} more ${moreLines === 1 ? "line" : "lines"} of the lyrics.`,
    clearer: (take: number) => `Take ${take} has clearer singing.`, // over a take with little singing: no lines to count
    play: (take: number) => `Play take ${take}`,
    claimed: "Your next take is on its way…",
    making: "Making another take to compare. Your computer may be busy meanwhile.",
    // "Hard to make out", not "little singing": the guard also fires where the recognizer misheard (gate 3).
    retrying: "The first try's singing was hard to make out; trying again…",
    ready: (take: number) => `Take ${take} is ready.`,
    // Report this song carries no song, title or lyrics (the privacy page), so it can't promise a look at the song.
    noSinging: "We couldn't make out much singing in these takes. Try other words or another style, and tell us if it keeps happening.",
    noSingingBegun: "Several takes of a song in a row came out with almost no singing. ",
  },
  // Send just my numbers (src/numbers-view.ts): the whole message shown first, sent only when pressed.
  numbers: {
    open: "Send just my numbers",
    intro: `This is everything that's sent, to the people who make ${APP_NAME} at Hub Nexus. Nothing else goes: no songs, words or names.`,
    send: "Send",
    sending: "Sending…",
    thanks: `Thanks: your numbers help make ${APP_NAME} better.`,
    sentOn: (when: Date) => `Your numbers were sent on ${when.toLocaleDateString(undefined, { month: "long", day: "numeric" })}.`,
  },
  // Pre-setup computer details in a feedback report (electron/computer-details.ts), shown before sending.
  computerDetails: {
    unknownCpu: "unknown CPU",
    memory: (gigabytes: number) => `${gigabytes} GB memory`,
    unknownMemory: "unknown memory",
    freeDisk: (size: string) => `${size} free`,
    unknownFreeDisk: "unknown free disk",
    line: (cpu: string, memory: string, freeDisk: string) => `${cpu}, ${memory}, ${freeDisk}`,
  },

  feedbackDialog: {
    heading: "Send feedback",
    intro: `It goes to the people who make ${APP_NAME}, at Hub Nexus.`,
    about: "It's about",
    problem: "Something's wrong",
    idea: "An idea",
    messageLabel: "Your message",
    emailLabel: "Your email, if you'd like an answer",
    includeDetails: "Include details about this computer and the app's logs",
    detailsHint: "Sent only if ticked, exactly as shown, without the log lines that name your songs or hold their lyrics or descriptions.",
    includePicture: "Include this picture of the window",
    pictureAlt: "Enlarge the picture of the window taken before this form opened",
    pictureWarning: "This picture can show song titles, lyrics and other private text.",
    send: "Send",
    sending: "Sending…",
    cancel: "Cancel",
    sent: "Thank you. It's on its way.",
    tooShort: "Write a little more: a sentence at least.",
    too_many: "That's a lot of feedback in one hour. Try again later, or write to music@hubnx.com.",
    refused: "It couldn't be sent. Write to music@hubnx.com instead.",
    unreachable: "Hub Nexus couldn't be reached. Check your internet connection, or write to music@hubnx.com.",
  },

  // Report this song (docs/features/feedback-and-support.md): the same form, about one song the AI made.
  reportDialog: {
    heading: "Report this song",
    intro: "Say what's wrong with it, and quote the words if you can. Only what you type is sent: never the song, its title or its lyrics.",
    messageLabel: "What's wrong with it?",
    send: "Send report",
    sent: "Thank you. We read every report, and use them to make the filter on the lyrics better.",
  },

  settingsDialog: {
    heading: "Settings",
    songsFolder: "Songs folder",
    change: "Change…",
    downloads: "Downloaded parts",
    measuring: "Measuring…",
    downloadsSize: (size: string) => `${size}, used to make songs`,
    nothingDownloaded: "Nothing downloaded yet.",
    remove: "Remove…",
    removeQuestion: "Remove the downloaded parts? Your songs stay; to make songs again, the app downloads the parts again.",
    removeConfirm: "Remove",
    removeFailed: "Some parts couldn't be removed; another program may be using them. Close it, then try again.",
    changeFailed: "The songs folder couldn't be changed. Try again.",
    // The Mac App Store's copy starts its engine again for a new folder (electron/main.ts).
    changeWhileBusy: `Wait until ${APP_NAME} is ready and no song is being made, then change the folder.`,
    keep: "Keep",
    feedback: "Feedback",
    feedbackText: "Tell us what works and what doesn't.",
    about: "About",
    aboutHubNexus: "About Hub Nexus",
    sourceCode: "Source code on GitHub",
    licenses: "Licenses",
    privacy: "Privacy",
    terms: "Terms",
    copyright: (year: number) => `© ${year} HubNX, Inc.`,
    // In the app, a line and a link: the About was "too much detail… too wordy" (feedback, 2026-11-04).
    rightsShort: "Your songs are yours to use, commercially too.",
    rightsMore: "What that covers",
    // The whole answer, on the website (site/vite.config.ts writes it into its pages).
    rights:
      "Use your songs as you like, commercially too: the app claims nothing and adds no watermark. Its music models are openly licensed, but their makers haven't said what music they learned from, so we can't promise a song is free of other people's rights.",
  },
};

// The setup screen's heading when something stopped; setup's own failures keep the default.
const failedHeadings: Record<string, string> = {
  // Not "Setup didn't finish": nothing failed, and trying again can't help (2026-12-12: such a heading sent two reports).
  unsupported_computer: "This computer can't make songs yet",
  older_nvidia_card: "This computer can't make songs yet",
  nvidia_driver_unusable: "The NVIDIA driver needs an update",
  app_damaged: "Some of the app's files are missing",
  engine_stopped: "The song engine stopped",
  engine_crashed: "The song engine stopped",
  requests_unreadable: "The song engine stopped",
  remove_failed: "The downloaded parts weren't all removed",
};

/** The sentence for an engine error code. */
export function errorWords(code: string): string {
  return words.errors[code] ?? words.errors.other!;
}
