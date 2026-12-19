// A still picture from a video, for the server log.
//
// A re-uploaded video doesn't always get a preview in Discord (some phone
// formats show as an empty box on computers), so the log entry also shows one
// frame of it as a picture, which every app can display.
//
// ffmpeg (the same one the music player uses, music/stream.js) reads the
// video from a temporary file, never from the network (see music/hls.js), and
// the file is removed straight after. Kept cheap: one frame, one video at a
// time for the whole bot, and a time limit.

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ffmpegPath } from "../music/stream.js";

export const PREVIEW_LIMITS = Object.freeze({
  width: 960,
  timeoutMs: 8_000,
  maxBytes: 1024 * 1024,
  // Videos waiting for their turn; more than this and the newest go without.
  maxWaiting: 8,
});

const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i;

export function isVideo(attachment) {
  const type = String(attachment?.contentType ?? "").toLowerCase();
  if (type) {
    return type.startsWith("video/");
  }
  return VIDEO_EXTENSIONS.test(String(attachment?.name ?? ""));
}

// ffmpeg's arguments: a typical frame from the start of `inFile`, as a JPEG.
// "thumbnail" picks the most typical of the first frames, so a black first
// frame isn't what's shown. Phone videos are turned upright by ffmpeg itself.
export function previewArgs({ inFile, outFile, width = PREVIEW_LIMITS.width }) {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    "-i", inFile,
    "-map", "0:v:0",
    "-vf", `thumbnail=24,scale='min(${width},iw)':-2`,
    "-frames:v", "1",
    "-q:v", "4",
    "-f", "image2",
    "-y", outFile,
  ];
}

function runFfmpeg(args, { spawnImpl, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(ffmpegPath(), args, { stdio: ["ignore", "ignore", "ignore"], windowsHide: true });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg stopped (${signal ?? code})`));
      }
    });
  });
}

// One video at a time: each waits for the one before.
let queue = Promise.resolve();
let waiting = 0;

// A JPEG (Buffer) of one frame of the video in `data` (a Buffer), or null
// when one can't be made (not a video ffmpeg knows, ffmpeg missing, too busy).
// Never throws.
export async function makeVideoPreview(data, { spawnImpl = spawn, timeoutMs = PREVIEW_LIMITS.timeoutMs } = {}) {
  if (!data?.length || waiting >= PREVIEW_LIMITS.maxWaiting) {
    return null;
  }
  waiting += 1;
  const work = async () => {
    let folder;
    try {
      folder = await mkdtemp(join(tmpdir(), "rabble-preview-"));
      const inFile = join(folder, "video");
      const outFile = join(folder, "preview.jpg");
      await writeFile(inFile, data);
      await runFfmpeg(previewArgs({ inFile, outFile }), { spawnImpl, timeoutMs });
      const picture = await readFile(outFile);
      return picture.length > 0 && picture.length <= PREVIEW_LIMITS.maxBytes ? picture : null;
    } catch {
      return null;
    } finally {
      waiting -= 1;
      if (folder) {
        await rm(folder, { recursive: true, force: true }).catch(() => {});
      }
    }
  };
  const run = queue.then(work, work);
  queue = run;
  return run;
}
