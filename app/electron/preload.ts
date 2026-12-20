/**
 * Hands the window exactly the MusicApi (src/shared/app-api.ts) and nothing else of Electron or Node.
 * Built as CommonJS: a sandboxed preload can't be a module.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CHANNELS, type MusicApi, type PhoneFileAsked } from "../src/shared/app-api.ts";

function subscribe<Value>(channel: string, listener: (value: Value) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: Value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

const api: MusicApi = {
  status: () => ipcRenderer.invoke(CHANNELS.status),
  setUp: () => ipcRenderer.invoke(CHANNELS.setUp),
  makeSong: (request) => ipcRenderer.invoke(CHANNELS.makeSong, request),
  cancel: (songId) => ipcRenderer.invoke(CHANNELS.cancel, songId),
  songs: () => ipcRenderer.invoke(CHANNELS.songs),
  rename: (songId, title) => ipcRenderer.invoke(CHANNELS.rename, songId, title),
  moveToTrash: (songId) => ipcRenderer.invoke(CHANNELS.moveToTrash, songId),
  keepTake: (songId) => ipcRenderer.invoke(CHANNELS.keepTake, songId),
  redoPart: (songId, start, end, mode, part) => ipcRenderer.invoke(CHANNELS.redoPart, songId, start, end, mode, part),
  restyle: (songId, style, strength) => ipcRenderer.invoke(CHANNELS.restyle, songId, style, strength),
  showInFolder: (songId) => ipcRenderer.invoke(CHANNELS.showInFolder, songId),
  saveCopy: (songId, format, file) => ipcRenderer.invoke(CHANNELS.saveCopy, songId, format, file),
  songsFolder: () => ipcRenderer.invoke(CHANNELS.songsFolder),
  chooseSongsFolder: () => ipcRenderer.invoke(CHANNELS.chooseSongsFolder),
  removeDownloads: () => ipcRenderer.invoke(CHANNELS.removeDownloads),
  downloadsBytes: () => ipcRenderer.invoke(CHANNELS.downloadsBytes),
  openWebsite: (page) => ipcRenderer.invoke(CHANNELS.openWebsite, page),
  appVersion: () => ipcRenderer.invoke(CHANNELS.appVersion),
  update: () => ipcRenderer.invoke(CHANNELS.update),
  onUpdate: (listener) => subscribe(CHANNELS.updateChanged, listener),
  installUpdate: () => ipcRenderer.invoke(CHANNELS.installUpdate),
  updateSource: () => ipcRenderer.invoke(CHANNELS.updateSource),
  checkForUpdates: () => ipcRenderer.invoke(CHANNELS.checkForUpdates),
  onCheckForUpdatesAsked: (listener) => subscribe(CHANNELS.checkForUpdatesAsked, listener),
  licenses: () => ipcRenderer.invoke(CHANNELS.licenses),
  openLicenseSource: (url) => ipcRenderer.invoke(CHANNELS.openLicenseSource, url),
  openChromiumNotices: () => ipcRenderer.invoke(CHANNELS.openChromiumNotices),
  onLicensesAsked: (listener) => subscribe(CHANNELS.licensesAsked, listener),
  whatsNew: () => ipcRenderer.invoke(CHANNELS.whatsNew),
  songsFolderMoved: () => ipcRenderer.invoke(CHANNELS.songsFolderMoved),
  captureFeedbackPicture: () => ipcRenderer.invoke(CHANNELS.captureFeedbackPicture),
  releaseFeedbackPicture: (id) => ipcRenderer.invoke(CHANNELS.releaseFeedbackPicture, id),
  feedbackDetails: () => ipcRenderer.invoke(CHANNELS.feedbackDetails),
  checkIn: () => ipcRenderer.invoke(CHANNELS.checkIn),
  firstWeekNumbers: (theme) => ipcRenderer.invoke(CHANNELS.firstWeekNumbers, theme),
  sendFirstWeekNumbers: () => ipcRenderer.invoke(CHANNELS.sendFirstWeekNumbers),
  makeExtraTake: (songId) => ipcRenderer.invoke(CHANNELS.makeExtraTake, songId),
  claimTake: (songId) => ipcRenderer.invoke(CHANNELS.claimTake, songId),
  fixLine: (songId, index) => ipcRenderer.invoke(CHANNELS.fixLine, songId, index),
  noteLineFix: (event) => ipcRenderer.invoke(CHANNELS.noteLineFix, event),
  noteFailureReport: (event) => ipcRenderer.invoke(CHANNELS.noteFailureReport, event),
  noteLyricVideo: (made) => ipcRenderer.invoke(CHANNELS.noteLyricVideo, made),
  phoneNetworks: () => ipcRenderer.invoke(CHANNELS.phoneNetworks),
  phoneStart: (address, songId) => ipcRenderer.invoke(CHANNELS.phoneStart, address, songId),
  phoneAnotherPhone: (songId) => ipcRenderer.invoke(CHANNELS.phoneAnotherPhone, songId),
  phoneStop: () => ipcRenderer.invoke(CHANNELS.phoneStop),
  phoneState: () => ipcRenderer.invoke(CHANNELS.phoneState),
  onPhone: (listener) => subscribe(CHANNELS.phoneChanged, listener),
  // What a phone asks for, made by the window; its progress and the file go back by job (electron/phone-sharing.ts).
  onPhoneFileAsked: (maker) => subscribe<PhoneFileAsked>(CHANNELS.phoneFileAsked, (asked) => {
    maker(asked, (fraction) => void ipcRenderer.invoke(CHANNELS.phoneFileProgress, asked.job, fraction))
      .then((bytes) => ipcRenderer.invoke(CHANNELS.phoneFileMade, asked.job, bytes))
      .catch(() => ipcRenderer.invoke(CHANNELS.phoneFileMade, asked.job, null)); // the window logged why
  }),
  noteBestTake: (event, moreLines) => ipcRenderer.invoke(CHANNELS.noteBestTake, event, moreLines),
  sendFeedback: (draft) => ipcRenderer.invoke(CHANNELS.sendFeedback, draft),
  onStatus: (listener) => subscribe(CHANNELS.statusChanged, listener),
  onSongProgress: (listener) => subscribe(CHANNELS.songProgress, listener),
};

contextBridge.exposeInMainWorld("music", api);
