import { EventEmitter } from "node:events";
import { existsSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { mediaForEntry, saveAttachments } from "../src/logs/messageMedia.js";
import { isVideo, makeVideoPreview, previewArgs } from "../src/logs/videoPreview.js";

const ok = (bytes = 1000) => ({ ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer });

const video = (id, overrides = {}) => ({
  id,
  name: `VID ${id}.mp4`,
  size: 1000,
  contentType: "video/mp4",
  url: `https://cdn.discordapp.com/attachments/1/${id}/vid.mp4`,
  proxyURL: `https://media.discordapp.net/attachments/1/${id}/vid.mp4`,
  ...overrides,
});
const image = (id) => ({ ...video(id), name: `cat ${id}.png`, contentType: "image/png" });

// A stand-in for ffmpeg: writes `output` to the file it was asked for, then exits with `code`.
const fakeFfmpeg = ({ code = 0, output = Buffer.from("jpeg") } = {}) =>
  vi.fn((_path, args) => {
    const child = new EventEmitter();
    child.kill = vi.fn();
    setImmediate(() => {
      if (code === 0 && output) {
        writeFileSync(args.at(-1), output);
      }
      child.emit("close", code, null);
    });
    return child;
  });

describe("video previews for the server log", () => {
  it("knows a video by its type, or by its name when there's no type", () => {
    expect(isVideo({ contentType: "video/quicktime", name: "a" })).toBe(true);
    expect(isVideo({ contentType: "image/png", name: "a.mp4" })).toBe(false);
    expect(isVideo({ name: "clip.MOV" })).toBe(true);
    expect(isVideo({ name: "notes.txt" })).toBe(false);
  });

  it("asks ffmpeg for one frame from a local file", () => {
    const args = previewArgs({ inFile: "/tmp/in", outFile: "/tmp/out.jpg" });
    expect(args.slice(args.indexOf("-i"), args.indexOf("-i") + 2)).toEqual(["-i", "/tmp/in"]);
    expect(args.slice(args.indexOf("-frames:v"), args.indexOf("-frames:v") + 2)).toEqual(["-frames:v", "1"]);
    expect(args.at(-1)).toBe("/tmp/out.jpg");
    expect(args.join(" ")).not.toMatch(/https?:/);
  });

  it("returns the frame and removes its temporary files", async () => {
    const spawnImpl = fakeFfmpeg();
    const preview = await makeVideoPreview(Buffer.from("video"), { spawnImpl });
    expect(preview.toString()).toBe("jpeg");
    expect(existsSync(spawnImpl.mock.calls[0][1].at(-1))).toBe(false);
  });

  it("returns null when ffmpeg fails, can't start or makes nothing", async () => {
    expect(await makeVideoPreview(Buffer.from("video"), { spawnImpl: fakeFfmpeg({ code: 1 }) })).toBeNull();
    expect(await makeVideoPreview(Buffer.from("video"), { spawnImpl: fakeFfmpeg({ output: null }) })).toBeNull();
    const throws = () => {
      throw new Error("ENOENT");
    };
    expect(await makeVideoPreview(Buffer.from("video"), { spawnImpl: throws })).toBeNull();
    expect(await makeVideoPreview(Buffer.alloc(0), { spawnImpl: fakeFfmpeg() })).toBeNull();
  });

  it("stops an ffmpeg that takes too long", async () => {
    const child = new EventEmitter();
    child.kill = vi.fn(() => child.emit("close", null, "SIGKILL"));
    expect(await makeVideoPreview(Buffer.from("video"), { spawnImpl: () => child, timeoutMs: 5 })).toBeNull();
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("shows a deleted video's frame in the entry and keeps the video attached", async () => {
    const makePreview = vi.fn(async () => Buffer.from("jpeg"));
    const saved = await saveAttachments([video("1")], { fetchFile: async () => ok(), makePreview });
    expect(saved[0].preview.toString()).toBe("jpeg");
    const media = mediaForEntry({ saved, canAttach: true, galleryUrl: "https://x.test/1" });
    expect(media.files.map((file) => file.name)).toEqual(["1-VID_1.mp4", "preview-1-VID_1.jpg"]);
    expect(media.image).toBe("attachment://preview-1-VID_1.jpg");
    expect(media.lines.join("\n")).toContain("attached, preview below");
  });

  it("still attaches the video when no frame could be made", async () => {
    const saved = await saveAttachments([video("1")], { fetchFile: async () => ok(), makePreview: async () => null });
    const media = mediaForEntry({ saved, canAttach: true, galleryUrl: "https://x.test/1" });
    expect(media.files.map((file) => file.name)).toEqual(["1-VID_1.mp4"]);
    expect(media.image).toBeUndefined();
    expect(media.lines.at(-1)).toMatch(/· attached$/);
  });

  it("never previews a spoiler, a video that wasn't saved, or past 4 pictures and 10 files", async () => {
    const makePreview = vi.fn(async () => Buffer.from("jpeg"));
    const spoiler = await saveAttachments([video("1", { spoiler: true })], { fetchFile: async () => ok(), makePreview });
    const gone = await saveAttachments([video("1")], { fetchFile: async () => ({ ok: false }), makePreview });
    expect(makePreview).not.toHaveBeenCalled();
    expect(mediaForEntry({ saved: [...spoiler, ...gone] }).image).toBeUndefined();

    // 3 pictures leave room for one preview in the gallery.
    const mixed = await saveAttachments([image("1"), image("2"), image("3"), video("4"), video("5")], { fetchFile: async () => ok(), makePreview });
    expect(mixed.filter((entry) => entry.preview)).toHaveLength(1);
    const media = mediaForEntry({ saved: mixed, canAttach: true, galleryUrl: "https://x.test/1" });
    expect(media.files).toHaveLength(6);
    expect(media.extraEmbeds).toHaveLength(3);

    // 9 files and message.txt fill the message: no room for a preview file.
    makePreview.mockClear();
    const full = await saveAttachments(
      Array.from({ length: 9 }, (_, index) => video(String(index), { contentType: index ? "text/plain" : "video/mp4" })),
      { fetchFile: async () => ok(), makePreview },
    );
    expect(makePreview).not.toHaveBeenCalled();
    expect(mediaForEntry({ saved: full, canAttach: true }).files).toHaveLength(9);
  });
});
