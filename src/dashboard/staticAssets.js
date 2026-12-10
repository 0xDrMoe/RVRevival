// The site's large text files (scripts, the stylesheet, the page's words),
// compressed once and kept, instead of on every request.
//
// A file is compressed the first time a browser asks for it in that encoding,
// at the strongest setting, off the main thread; every later request is sent
// the kept bytes. The files only change on a deploy, which starts the
// dashboard again.

import { promisify } from "node:util";
import zlib from "node:zlib";

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

// Smaller than this, compressing saves next to nothing.
const MIN_COMPRESSED_BYTES = 1024;

const compressors = {
  br: (bytes) =>
    brotli(bytes, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: bytes.length },
    }),
  gzip: (bytes) => gzip(bytes, { level: zlib.constants.Z_BEST_COMPRESSION }),
};

// "br", "gzip" or undefined (send it as it is), from the Accept-Encoding header.
// An encoding the browser refuses outright ("br;q=0") isn't used.
export function preferredEncoding(header) {
  const accepted = new Set();
  for (const part of String(header ?? "").toLowerCase().split(",")) {
    const [name, ...params] = part.trim().split(";");
    const quality = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
    if (name && !(quality && Number(quality.slice(2)) === 0)) {
      accepted.add(name);
    }
  }
  return ["br", "gzip"].find((name) => accepted.has(name));
}

// One file's text, ready to send in whichever encoding the browser takes.
// `send(request, reply)` is a route handler's whole body. `prepare(text)`
// (optional) makes the text smaller first, once (minify.js); it starts right
// away, the first requests wait for it, and if it fails the text is sent as
// it was given.
export function compressedAsset(text, contentType, { prepare = null } = {}) {
  let plain = Buffer.from(text, "utf8");
  const prepared = prepare
    ? Promise.resolve()
        .then(() => prepare(text))
        .then((smaller) => {
          if (typeof smaller === "string" && smaller.length > 0) {
            plain = Buffer.from(smaller, "utf8");
          }
        })
        .catch(() => {})
    : null;
  const kept = new Map();
  const compressed = (encoding) => {
    if (!kept.has(encoding)) {
      // A failed attempt isn't kept, so the next request tries again.
      kept.set(
        encoding,
        compressors[encoding](plain).catch((error) => {
          kept.delete(encoding);
          throw error;
        }),
      );
    }
    return kept.get(encoding);
  };
  return {
    async send(request, reply) {
      await prepared;
      reply.type(contentType).header("Vary", "Accept-Encoding");
      const encoding = plain.length >= MIN_COMPRESSED_BYTES ? preferredEncoding(request.headers["accept-encoding"]) : undefined;
      if (!encoding) {
        return reply.send(plain);
      }
      let bytes;
      try {
        bytes = await compressed(encoding);
      } catch {
        return reply.send(plain);
      }
      // With Content-Encoding already set, @fastify/compress leaves the reply alone.
      return reply.header("Content-Encoding", encoding).send(bytes);
    },
  };
}
