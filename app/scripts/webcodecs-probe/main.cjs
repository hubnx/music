// Which encoders this computer's Electron offers to WebCodecs, for the lyric video (the encoder
// first, on all three systems): asked in a hidden window, then actually used for a second of frames and
// sound, as isConfigSupported can say yes to what then fails. Prints one JSON line and quits. Run by
// scripts/probe-webcodecs.ts here, and by GitHub's Ubuntu and Windows (.github/workflows/webcodecs-probe.yml).
const { app, BrowserWindow } = require("electron");

const PROBE = `(async () => {
  const video = {};
  for (const [name, config] of Object.entries({
    "h264 720p": { codec: "avc1.4d401f", width: 720, height: 1280, bitrate: 2_500_000, framerate: 30 },
    "h264 1080p": { codec: "avc1.640028", width: 1080, height: 1920, bitrate: 5_000_000, framerate: 30 },
    "vp9 720p": { codec: "vp09.00.31.08", width: 720, height: 1280, bitrate: 2_500_000, framerate: 30 },
  })) {
    for (const hardwareAcceleration of ["prefer-hardware", "prefer-software"]) {
      const asked = { ...config, hardwareAcceleration, avc: config.codec.startsWith("avc1") ? { format: "avc" } : undefined };
      const supported = (await VideoEncoder.isConfigSupported(asked).catch((error) => ({ supported: false, error: String(error) }))).supported;
      let encoded = null;
      if (supported) {
        encoded = await new Promise((resolve) => {
          let bytes = 0;
          const encoder = new VideoEncoder({ output: (chunk) => { bytes += chunk.byteLength; }, error: (error) => resolve("error: " + error.message) });
          encoder.configure(asked);
          const canvas = new OffscreenCanvas(config.width, config.height);
          const context = canvas.getContext("2d");
          for (let index = 0; index < 30; index++) {
            context.fillStyle = "hsl(" + index * 12 + ", 60%, 50%)";
            context.fillRect(0, 0, config.width, config.height);
            const frame = new VideoFrame(canvas, { timestamp: index * 33_333 });
            encoder.encode(frame, { keyFrame: index === 0 });
            frame.close();
          }
          encoder.flush().then(() => resolve(bytes), (error) => resolve("error: " + error.message));
        });
      }
      video[name + " " + hardwareAcceleration] = { supported, encoded };
    }
  }
  const audio = {};
  for (const [name, codec] of Object.entries({ aac: "mp4a.40.2", opus: "opus" })) {
    const config = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 160_000 };
    const supported = (await AudioEncoder.isConfigSupported(config).catch(() => ({ supported: false }))).supported;
    let encoded = null;
    if (supported) {
      encoded = await new Promise((resolve) => {
        let bytes = 0;
        const encoder = new AudioEncoder({ output: (chunk) => { bytes += chunk.byteLength; }, error: (error) => resolve("error: " + error.message) });
        encoder.configure(config);
        const samples = new Float32Array(48000 * 2);
        for (let index = 0; index < 48000; index++) samples[index] = samples[48000 + index] = Math.sin(index / 20) * 0.2;
        encoder.encode(new AudioData({ format: "f32-planar", sampleRate: 48000, numberOfFrames: 48000, numberOfChannels: 2, timestamp: 0, data: samples }));
        encoder.flush().then(() => resolve(bytes), (error) => resolve("error: " + error.message));
      });
    }
    audio[name] = { supported, encoded };
  }
  return { platform: navigator.userAgent, video, audio };
})()`;

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { offscreen: false } });
  await window.loadFile(require("node:path").join(__dirname, "probe.html")); // a file: a secure page, as WebCodecs needs
  try {
    console.log("WEBCODECS " + JSON.stringify(await window.webContents.executeJavaScript(PROBE)));
  } catch (error) {
    console.log("WEBCODECS " + JSON.stringify({ failed: String(error) }));
  }
  app.quit();
});
