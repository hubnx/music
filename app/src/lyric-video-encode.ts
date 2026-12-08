/**
 * The lyric video encoded (its rules: lyric-video.ts; a frame: lyric-video-render.ts), offline, faster than the song
 * plays: each frame drawn on a canvas and encoded as H.264 by the computer's own encoder through WebCodecs, the sound
 * as AAC where the computer has an AAC encoder (Mac, Windows) and else as the app's own MP3 (Linux), packed into an
 * MP4 with its index at the front, as phones want, by mediabunny (MPL-2.0). Measured on 2026-11-17
 * (scripts/probe-webcodecs.ts): H.264 on all three systems, AAC on the Mac and Windows only.
 */
import { AudioBufferSource, BufferTarget, CanvasSource, canEncodeAudio, EncodedAudioPacketSource, EncodedPacket, Mp4OutputFormat, Output } from "mediabunny";
import { mp3Frames, type Samples } from "./audio-files.ts";
import { FRAMES_A_SECOND, momentAt, VIDEO_SIZES, type VideoSize } from "./lyric-video.ts";
import { drawFrame, type FrameText } from "./lyric-video-render.ts";
import type { Cue } from "./lyric-lines.ts";
import { mp3InWorker } from "./song-export.ts";

const AAC_BITS_PER_SECOND = 160_000;

export interface VideoRequest {
  samples: Samples; // the song's sound, decoded (song-audio.ts); its buffers may move to the MP3 worker
  lengthSeconds: number;
  cues: Cue[]; // the lines in the order sung (lyric-lines.ts › cuesOf)
  text: FrameText;
  size: VideoSize;
}

/** The MP4's bytes, and the sound it carries: AAC everywhere phones play it, MP3 where the computer has no AAC
 * encoder, which some phones may not play (the window says so). Throws an AbortError when `signal` is aborted. */
export async function lyricVideo(request: VideoRequest, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<{ bytes: Uint8Array; sound: "aac" | "mp3" }> {
  const { width, height, bitrate } = VIDEO_SIZES[request.size];
  const { channels, sampleRate } = request.samples;
  const aac = await canEncodeAudio("aac", { numberOfChannels: channels.length, sampleRate, bitrate: AAC_BITS_PER_SECOND });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("lyric_video_no_canvas");
  const video = new CanvasSource(canvas, { codec: "avc", bitrate });
  output.addVideoTrack(video, { frameRate: FRAMES_A_SECOND });
  const sound = aac ? new AudioBufferSource({ codec: "aac", bitrate: AAC_BITS_PER_SECOND }) : new EncodedAudioPacketSource("mp3");
  output.addAudioTrack(sound);
  // Made before the frames: the MP3 path needs the samples, which move to the worker.
  const mp3 = sound instanceof EncodedAudioPacketSource ? mp3Frames(await mp3InWorker(request.samples)) : null;
  await output.start();
  const abort = () => void output.cancel();
  signal.addEventListener("abort", abort);
  try {
    if (sound instanceof AudioBufferSource) {
      const buffer = new AudioBuffer({ length: channels[0]!.length, numberOfChannels: channels.length, sampleRate });
      channels.forEach((channel, index) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, index)); // decoded, never shared
      await sound.add(buffer);
    } else if (mp3) {
      const frameSeconds = 1152 / mp3.sampleRate;
      for (const [index, frame] of mp3.frames.entries()) {
        const packet = new EncodedPacket(frame, "key", index * frameSeconds, frameSeconds);
        await sound.add(packet, index === 0 ? { decoderConfig: { codec: "mp3", numberOfChannels: mp3.channels, sampleRate: mp3.sampleRate } } : undefined);
      }
    }
    const frames = Math.ceil(request.lengthSeconds * FRAMES_A_SECOND);
    for (let frame = 0; frame < frames; frame++) {
      signal.throwIfAborted();
      const seconds = frame / FRAMES_A_SECOND;
      drawFrame(context, width, height, request.text, momentAt(request.cues, seconds, request.lengthSeconds), seconds);
      // A key frame each two seconds, so a phone can seek in it.
      await video.add(seconds, 1 / FRAMES_A_SECOND, { keyFrame: frame % (2 * FRAMES_A_SECOND) === 0 });
      if (frame % FRAMES_A_SECOND === 0) onProgress(frame / frames);
    }
    await output.finalize();
  } finally {
    signal.removeEventListener("abort", abort);
  }
  onProgress(1);
  return { bytes: new Uint8Array(target.buffer!), sound: aac ? "aac" : "mp3" };
}
