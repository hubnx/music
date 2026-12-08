/**
 * Every word the phone shows when it opens Send to your phone (src/phone/phone.ts, and the main process's one page
 * for a code already used: electron/phone-server.ts). Kept apart from src/words.ts, which reads the computer it runs
 * on and so runs only in the window; the computer's own words for this are there, under `phone`.
 */
import { APP_NAME } from "./app-api.ts";

export const PHONE_WORDS = {
  pageTitle: `Your songs · ${APP_NAME}`,
  heading: "Your songs",
  from: "From your computer, over your own Wi\u2011Fi. Nothing goes through the internet.",
  loading: "Opening your songs…",
  empty: "No songs yet. Make one on your computer, then open this page again.",
  allSongs: "All songs",
  instrumental: "Instrumental: no lyrics.",
  notSung: "Not sung",
  getMp3: "Get the MP3",
  makeVideo: "Make the video",
  makingMp3: "Getting it ready…",
  makingVideo: (percent: number) => `Making it… ${percent}%`,
  videoTakes: "Made on your computer, in about as long as the song. Keep this page open.",
  saveMp3: "Save the MP3",
  saveVideo: "Save the video",
  size: (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`, // under its Save link, which it would push onto two lines
  whereSaved: "On an iPhone, saved files are in the Files app › Downloads; Share › Save Video puts a video in Photos.",
  failed: "Your computer couldn't make it. Try again, or save it on your computer.",
  closed: `${APP_NAME} stopped sharing with this phone. To open your songs again, press Send to your phone on your computer and scan the new code.`,
  usedHeading: "This code no longer works",
  used: "Each code opens one phone, and a new code replaces the one before it. On your computer, press Connect another phone or Show the code, then scan the new code.",
} as const;
