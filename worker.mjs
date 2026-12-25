// Markdown Colorize worker, built from src/worker by tools/build.mjs. Do not edit.

// src/worker/main.ts
import path4 from "node:path";

// src/worker/files.ts
import { readdir } from "node:fs/promises";
import path from "node:path";
var SKIPPED = /* @__PURE__ */ new Set(["node_modules", ".git", ".hg", ".svn", ".venv", ".cache", ".next", ".nuxt", ".turbo", ".orca"]);
function createFileIndex({ maxEntries = 6e4, ttlMs = 1e4, now = Date.now } = {}) {
  const cache = /* @__PURE__ */ new Map();
  return {
    list(root) {
      const hit = cache.get(root);
      if (hit && now() - hit.at < ttlMs) {
        return hit.files;
      }
      const files = walk(root, maxEntries).catch(() => []);
      cache.set(root, { at: now(), files });
      return files;
    }
  };
}
var WALK_CONCURRENCY = 16;
async function walk(root, maxEntries) {
  const files = [];
  let level = [root];
  let seen = 0;
  while (level.length > 0 && seen < maxEntries) {
    const nextLevel = [];
    for (let i = 0; i < level.length && seen < maxEntries; i += WALK_CONCURRENCY) {
      const batch = level.slice(i, i + WALK_CONCURRENCY);
      const results = await Promise.all(batch.map((dir) => readdir(dir, { withFileTypes: true }).catch(() => null)));
      for (let b = 0; b < batch.length && seen < maxEntries; b++) {
        const entries = results[b];
        if (!entries) continue;
        entries.sort((a, b2) => a.name < b2.name ? -1 : a.name > b2.name ? 1 : 0);
        const dir = batch[b];
        for (const entry of entries) {
          if (++seen > maxEntries) {
            break;
          }
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (!SKIPPED.has(entry.name.toLowerCase())) {
              nextLevel.push(full);
            }
          } else if (entry.isFile()) {
            files.push(full);
          }
        }
      }
    }
    level = nextLevel;
  }
  return files;
}
function isInside(file, root) {
  const rel = path.relative(root, file);
  return rel === "" || !rel.startsWith("..") && !path.isAbsolute(rel);
}
var isMarkdownPath = (file) => /\.(?:md|markdown|mdx)$/i.test(file);

// src/worker/local.ts
import { open, realpath, stat } from "node:fs/promises";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
var CHUNK_BYTES = 3 * 128 * 1024;
var MAX_IMAGE_BYTES = 32 * 1024 * 1024;
var TYPES = {
  ".apng": "image/apng",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp"
};
var imageMime = (file) => TYPES[path2.extname(file).toLowerCase()] ?? null;
var imageEtag = (mtimeMs, size) => `${mtimeMs}-${size}`;
var isRemote = (src) => /^https?:\/\//i.test(src.trim().replace(/^</, ""));
function parsePath(src) {
  const s = src.trim().replace(/^<|>$/g, "");
  if (/^file:/i.test(s)) {
    try {
      return fileURLToPath(s.split("#")[0]);
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s)) {
    return null;
  }
  const part = s.split(/[?#]/)[0];
  if (!part) {
    return null;
  }
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
var toPosix = (p) => p.split(path2.sep).join("/");
async function candidates(src, files, root, listFiles, endings) {
  const p = parsePath(src);
  if (!p) {
    return [];
  }
  if (path2.isAbsolute(p)) {
    return root ? [p, path2.join(root, p)] : [p];
  }
  if (files.length > 0) {
    return files.map((file) => path2.resolve(path2.dirname(file), p));
  }
  const wanted = toPosix(path2.normalize(p)).replace(/^(?:\.\.?\/)+/, "");
  if (!root || !wanted) {
    return [];
  }
  return (await listFiles(root)).filter((f) => endings.some((e) => toPosix(f).endsWith(`/${wanted.replace(/\/$/, "")}${e}`))).sort((a, b) => a.length - b.length);
}
var findLocalImage = (search) => findLocal(search, (file) => imageMime(file) !== null, [""]);
var LINK_ENDINGS = ["", ".md", ".mdx", ".markdown", "/README.md", "/readme.md", "/index.md", "/index.mdx"];
var findLinkedFile = (search) => findLocal(search, () => true, LINK_ENDINGS);
async function findLocal({ src, files, root, roots, listFiles }, accepts, endings) {
  const allowed = (file, within) => accepts(file) && within.some((r) => isInside(file, r));
  let realRoots = null;
  const named = await candidates(src, files, root, listFiles, endings);
  for (const candidate of named.flatMap((file) => endings.map((e) => e ? file.replace(/[\\/]$/, "") + e : file))) {
    if (!allowed(candidate, roots) || candidate.split(/[\\/]/).some((part) => part.toLowerCase() === ".git")) {
      continue;
    }
    const info = await stat(candidate).catch(() => null);
    if (!info?.isFile()) {
      continue;
    }
    const real = await realpath(candidate).catch(() => null);
    realRoots ??= await Promise.all(roots.map((r) => realpath(r).catch(() => r)));
    if (real !== null && allowed(real, realRoots)) {
      return { path: real, named: candidate, size: info.size, mtimeMs: info.mtimeMs };
    }
  }
  return null;
}
async function readChunk(file, offset, length = CHUNK_BYTES) {
  if (length <= 0) return new Uint8Array(0);
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// src/worker/locate.ts
import { readFile, stat as stat2 } from "node:fs/promises";

// editor/fingerprint.ts
var hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
function fingerprintText(text) {
  const n = text.length;
  let i = n > 0 && text.charCodeAt(0) === 65279 ? 1 : 0;
  let h1 = 3735928559;
  let h2 = 1103547991;
  let length;
  if (!text.includes("\r")) {
    length = n - i;
    for (; i < n; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
  } else {
    length = 0;
    while (i < n) {
      let c = text.charCodeAt(i++);
      if (c === 13) {
        if (i < n && text.charCodeAt(i) === 10) i++;
        c = 10;
      }
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
      length++;
    }
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507);
  h1 ^= Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507);
  h2 ^= Math.imul(h1 ^ h1 >>> 13, 3266489909);
  return { length, hash: hex(h2) + hex(h1) };
}

// src/worker/locate.ts
var BOM_BYTES = 3;
var MAX_MATCHES = 8;
var STAT_BATCH = 32;
async function locateDocument(options) {
  const { roots, fingerprint, bytes, lines = 0, listFiles } = options;
  const maxBytes = bytes + lines + BOM_BYTES;
  for (const root of roots) {
    const markdown = (await listFiles(root)).filter(isMarkdownPath);
    const files = [];
    for (let i = 0; i < markdown.length && files.length < MAX_MATCHES; i += STAT_BATCH) {
      const batch = markdown.slice(i, i + STAT_BATCH);
      const sizes = await Promise.all(batch.map((file) => stat2(file).then((s) => s.size, () => -1)));
      for (let j = 0; j < batch.length; j++) {
        if (sizes[j] < bytes || sizes[j] > maxBytes) {
          continue;
        }
        let text;
        try {
          text = await readFile(batch[j], "utf8");
        } catch {
          continue;
        }
        const other = fingerprintText(text);
        if (other.length === fingerprint.length && other.hash === fingerprint.hash) {
          files.push(batch[j]);
          if (files.length >= MAX_MATCHES) {
            break;
          }
        }
      }
    }
    if (files.length > 0) {
      return { root, files };
    }
  }
  return null;
}

// src/worker/remote.ts
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
var BLOCKED = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
]) {
  BLOCKED.addSubnet(address, prefix, "ipv4");
}
for (const [address, prefix] of [
  ["::", 96],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8]
]) {
  BLOCKED.addSubnet(address, prefix, "ipv6");
}
function isPublicAddress(address) {
  const family = net.isIP(address);
  return family !== 0 && !BLOCKED.check(address, family === 4 ? "ipv4" : "ipv6");
}
var refused = (host) => new Error(`Refused ${host}: not a public address.`);
var guardedLookup = (allowed) => (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error);
      return;
    }
    if (addresses.length === 0 || !addresses.every((a) => allowed(a.address))) {
      callback(refused(hostname));
      return;
    }
    if (options.all) {
      callback(null, addresses);
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  });
};
function downloadImage(url, { allowed = isPublicAddress, maxBytes = MAX_IMAGE_BYTES, maxRedirects = 5, timeoutMs = 15e3 } = {}) {
  return new Promise((resolve, reject) => {
    let active = null;
    let settled = false;
    const deadline = setTimeout(() => fail(new Error("Timed out.")), timeoutMs);
    const fail = (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(deadline);
        active?.destroy();
        reject(error);
      }
    };
    const succeed = (image) => {
      if (!settled) {
        settled = true;
        clearTimeout(deadline);
        resolve(image);
      }
    };
    const attempt = (target, redirectsLeft) => {
      let parsed;
      try {
        parsed = new URL(target);
      } catch {
        fail(new Error("Not a URL."));
        return;
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        fail(new Error("Only http and https images are loaded."));
        return;
      }
      if (parsed.username || parsed.password) {
        fail(new Error("Addresses with credentials are not loaded."));
        return;
      }
      const host = parsed.hostname.replace(/^\[|\]$/g, "");
      if (net.isIP(host) && !allowed(host)) {
        fail(refused(host));
        return;
      }
      const client = parsed.protocol === "https:" ? https : http;
      const req = client.get(
        parsed,
        { lookup: guardedLookup(allowed), headers: { accept: "image/*", "user-agent": "markdown-colorize" } },
        (response) => {
          const status = response.statusCode ?? 0;
          if (status >= 300 && status < 400 && response.headers.location) {
            req.removeAllListeners("error");
            req.on("error", () => {
            });
            response.destroy();
            req.destroy();
            if (redirectsLeft <= 0) {
              fail(new Error("Too many redirects."));
              return;
            }
            let next;
            try {
              next = new URL(response.headers.location, parsed).href;
            } catch {
              fail(new Error("Bad redirect."));
              return;
            }
            attempt(next, redirectsLeft - 1);
            return;
          }
          if (status < 200 || status >= 300) {
            response.resume();
            fail(new Error(`HTTP ${status}`));
            return;
          }
          const type = String(response.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
          const genericType = type === "" || type === "application/octet-stream" || type === "binary/octet-stream";
          const mime = type.startsWith("image/") ? type : genericType ? imageMime(parsed.pathname) : null;
          if (!mime) {
            response.resume();
            fail(new Error("Not an image."));
            return;
          }
          if (Number(response.headers["content-length"]) > maxBytes) {
            response.destroy();
            fail(new Error("Image is too large."));
            return;
          }
          const chunks = [];
          let received = 0;
          response.on("data", (chunk) => {
            received += chunk.length;
            if (received > maxBytes) {
              response.destroy();
              fail(new Error("Image is too large."));
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => {
            const bytes = Buffer.concat(chunks);
            const tag = response.headers.etag ?? response.headers["last-modified"] ?? String(bytes.length);
            succeed({ bytes, mime, etag: `remote:${tag}` });
          });
          response.on("error", fail);
        }
      );
      active = req;
      req.on("error", fail);
    };
    attempt(url, maxRedirects);
  });
}
function createRemoteCache({
  download = (url) => downloadImage(url),
  ttlMs = 6e4,
  maxEntries = 64,
  maxTotalBytes = 64 * 1024 * 1024,
  now = Date.now
} = {}) {
  const cache = /* @__PURE__ */ new Map();
  const trim = (keep) => {
    let total = 0;
    for (const e of cache.values()) {
      total += e.size;
    }
    for (const [url, e] of cache) {
      if (cache.size <= maxEntries && total <= maxTotalBytes) {
        break;
      }
      if (e !== keep) {
        cache.delete(url);
        total -= e.size;
      }
    }
  };
  return {
    get(url) {
      const hit = cache.get(url);
      if (hit && now() - hit.at < ttlMs) {
        cache.delete(url);
        cache.set(url, hit);
        return hit.image;
      }
      const entry = { at: now(), image: download(url), size: 0 };
      cache.delete(url);
      cache.set(url, entry);
      entry.image.then(
        (image) => {
          entry.size = image.bytes.length;
          trim(entry);
        },
        () => {
          if (cache.get(url) === entry) {
            cache.delete(url);
          }
        }
      );
      trim(entry);
      return entry.image;
    }
  };
}

// src/worker/save.ts
import { lstat, mkdir, open as open2, readFile as readFile2, realpath as realpath2, rm, stat as stat3 } from "node:fs/promises";
import path3 from "node:path";
var MAX_SAVED_BYTES = 16 * 1024 * 1024;
var MAX_UPLOADS = 4;
var FOLDERS = ["images", "img", "assets"];
var MAX_NAMES = 1e3;
var failed = (reason) => ({ status: "failed", reason });
var inGit = (file) => file.split(/[\\/]/).some((part) => part.toLowerCase() === ".git");
function safeName(name) {
  const file = name.normalize("NFC").split(/[\\/]/).pop() ?? "";
  const ext = path3.extname(file).toLowerCase();
  if (!imageMime(file)) {
    return null;
  }
  const base = file.slice(0, -ext.length).replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^[.-]+|[.-]+$/g, "");
  return { base: Array.from(base).slice(0, 60).join("") || "image", ext };
}
async function usable(dir, roots) {
  const info = await stat3(dir).catch(() => null);
  const real = info?.isDirectory() ? await realpath2(dir).catch(() => null) : null;
  if (!real || inGit(dir) || inGit(real) || !roots.some((r) => isInside(dir, r))) {
    return null;
  }
  const realRoots = await Promise.all(roots.map((r) => realpath2(r).catch(() => r)));
  return realRoots.some((r) => isInside(real, r)) ? dir : null;
}
async function folderFor(home, wanted, roots) {
  if (!await usable(home, roots)) {
    return null;
  }
  for (const name of [...wanted === null ? [] : [wanted], ...FOLDERS]) {
    const dir2 = await usable(path3.resolve(home, name), roots);
    if (dir2) {
      return dir2;
    }
  }
  const dir = path3.join(home, FOLDERS[0]);
  await mkdir(dir, { recursive: true });
  return usable(dir, roots);
}
async function writeNew(dir, { base, ext }, bytes) {
  for (let n = 0; n < MAX_NAMES; n++) {
    const file = path3.join(dir, `${base}${n ? `-${n}` : ""}${ext}`);
    let handle;
    try {
      handle = await open2(file, "wx");
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const info = await lstat(file).catch(() => null);
      if (info?.isFile() && info.size === bytes.length && (await readFile2(file)).equals(bytes)) {
        return file;
      }
      continue;
    }
    try {
      await handle.writeFile(bytes);
      await handle.close();
      return file;
    } catch (error) {
      await handle.close().catch(() => {
      });
      await rm(file, { force: true });
      throw error;
    }
  }
  return null;
}
function createImageSaver() {
  const uploads = /* @__PURE__ */ new Map();
  return async function save(args, place) {
    const { id, name, data, offset, size, dir } = args;
    if (typeof id !== "string" || !Number.isInteger(size) || size <= 0 || size > MAX_SAVED_BYTES) {
      return failed("image");
    }
    if (typeof data === "string") {
      const part = Buffer.from(data, "base64");
      if (!Number.isInteger(offset) || offset < 0 || part.length === 0 || offset + part.length > size) {
        return failed("write");
      }
      let parts2 = uploads.get(id);
      if (!parts2) {
        if (uploads.size >= MAX_UPLOADS) uploads.delete(uploads.keys().next().value);
        uploads.set(id, parts2 = /* @__PURE__ */ new Map());
      }
      parts2.set(offset, part);
      return { status: "more" };
    }
    const parts = [...uploads.get(id) ?? []].sort(([a], [b]) => a - b);
    uploads.delete(id);
    const safe = typeof name === "string" ? safeName(name) : null;
    if (!safe) {
      return failed("image");
    }
    let received = 0;
    for (const [at, part] of parts) {
      if (at !== received) break;
      received += part.length;
    }
    if (received !== size) {
      return failed("write");
    }
    const there = await Promise.all(place.files.map((f) => stat3(f).then((s) => s.isFile(), () => false)));
    const homes = [...new Set(place.files.filter((_, i) => there[i]).map((f) => path3.dirname(f)))];
    if (homes.length !== 1) {
      return failed(homes.length === 0 ? "unknown" : "copies");
    }
    try {
      const folder = await folderFor(homes[0], typeof dir === "string" && dir.length <= 1024 && !path3.isAbsolute(dir) ? dir : null, place.roots);
      const file = folder && await writeNew(folder, safe, Buffer.concat(parts.map(([, part]) => part)));
      if (!file) {
        return failed("write");
      }
      const src = path3.relative(homes[0], file).split(path3.sep).map(encodeSegment).join("/");
      const { mtimeMs, size: written } = await stat3(file);
      return { status: "saved", src, etag: imageEtag(mtimeMs, written) };
    } catch {
      return failed("write");
    }
  };
}
var encodeSegment = (segment) => segment.replace(/[^\p{L}\p{M}\p{N}._~@+-]/gu, (c) => /[()]/.test(c) ? `%${c.charCodeAt(0).toString(16)}` : encodeURIComponent(c));

// src/worker/main.ts
var MAX_OTHER_WORKSPACES = 8;
var MISSING = { status: "missing" };
var record = (input) => input && typeof input === "object" && !Array.isArray(input) ? input : {};
function createImageService(deps) {
  const { host, remoteAllowed, listFiles = createFileIndex().list, remote = createRemoteCache(), workspaceTtlMs = 1e4, now = Date.now } = deps;
  let workspaces = null;
  const localWorkspaces = () => {
    if (!workspaces || now() - workspaces.at >= workspaceTtlMs) {
      const entry = {
        at: now(),
        value: host.call("workspace.list").then(
          (r) => (r?.workspaces ?? []).filter(
            (w) => (w.hostId === "local" || w.hostId == null) && typeof w.path === "string" && path4.isAbsolute(w.path)
          )
        ).catch(() => {
          if (workspaces === entry) workspaces = null;
          return [];
        })
      };
      workspaces = entry;
    }
    return workspaces.value;
  };
  const rootsOf = (list) => [...new Set(list.map((w) => path4.resolve(w.path)))];
  const workspaceRoots = async () => {
    const [list, context] = await Promise.all([
      localWorkspaces(),
      host.call("workspace.readContext").then((c) => c, () => null)
    ]);
    const focused = list.find((w) => context?.workspaceId && w.id === context.workspaceId) ?? list.find((w) => context && w.name === context.displayName && (w.branch ?? "") === (context.branch ?? ""));
    return { roots: rootsOf(list), focused: focused ? path4.resolve(focused.path) : null };
  };
  async function locate(input) {
    const { hash, length, bytes, lines } = record(input);
    const { roots, focused } = await workspaceRoots();
    if (typeof hash !== "string" || !Number.isInteger(length) || !Number.isInteger(bytes)) {
      return { files: [], root: focused };
    }
    const order = [...focused ? [focused] : [], ...roots.filter((r) => r !== focused).slice(0, MAX_OTHER_WORKSPACES)];
    const found = await locateDocument({
      roots: order,
      fingerprint: { hash, length },
      bytes,
      lines: Number.isInteger(lines) && lines >= 0 ? lines : 0,
      listFiles
    });
    return found ?? { files: [], root: focused };
  }
  const placeOf = (args, list) => {
    const roots = rootsOf(list);
    return {
      roots,
      root: typeof args.root === "string" && roots.includes(args.root) ? args.root : null,
      files: (Array.isArray(args.files) ? args.files : []).filter(
        (f) => typeof f === "string" && isMarkdownPath(f) && roots.some((r) => isInside(f, r))
      )
    };
  };
  async function open3(input) {
    const args = record(input);
    const href = typeof args.href === "string" ? args.href.trim() : "";
    if (!href || href.length > 4096) {
      return { status: "missing" };
    }
    const list = await localWorkspaces();
    const place = placeOf(args, list);
    const file = (await findLinkedFile({ src: href, ...place, listFiles }))?.named;
    if (!file) {
      return { status: "missing" };
    }
    if (place.files.length === 1 && place.files[0] === file) {
      return { status: "same" };
    }
    const within = list.filter((w) => w.id && isInside(file, path4.resolve(w.path))).sort((a, b) => Number(path4.resolve(b.path) === place.root) - Number(path4.resolve(a.path) === place.root) || b.path.length - a.path.length)[0];
    if (!within) {
      return { status: "missing" };
    }
    try {
      await host.call("editor.open", {
        workspaceId: within.id,
        path: path4.relative(path4.resolve(within.path), file).split(path4.sep).join("/")
      });
      return { status: "opened" };
    } catch {
      return { status: "failed" };
    }
  }
  async function image(input) {
    const args = record(input);
    const src = typeof args.src === "string" ? args.src.trim() : "";
    if (!src || src.length > 4096) {
      return MISSING;
    }
    const offset = Number.isInteger(args.offset) && args.offset >= 0 ? args.offset : 0;
    const known = typeof args.etag === "string" ? args.etag : null;
    if (isRemote(src)) {
      if (!await remoteAllowed()) {
        return MISSING;
      }
      let img;
      try {
        img = await remote.get(src.replace(/^<|>$/g, ""));
      } catch {
        return MISSING;
      }
      return answer({ etag: img.etag, mime: img.mime, size: img.bytes.length, offset, known, read: async () => img.bytes.subarray(offset, offset + CHUNK_BYTES) });
    }
    const found = await findLocalImage({ src, ...placeOf(args, await localWorkspaces()), listFiles });
    const mime = found && imageMime(found.path);
    if (!found || !mime || found.size > MAX_IMAGE_BYTES) {
      return MISSING;
    }
    const readLen = Math.min(CHUNK_BYTES, Math.max(0, found.size - offset));
    return answer({ etag: imageEtag(found.mtimeMs, found.size), mime, size: found.size, offset, known, read: () => readChunk(found.path, offset, readLen) });
  }
  const saver = createImageSaver();
  async function saveImage(input) {
    const args = record(input);
    return saver(args, "data" in args ? { files: [], roots: [] } : placeOf(args, await localWorkspaces()));
  }
  return { locate, image, open: open3, saveImage };
}
async function answer(a) {
  if (a.offset === 0 && a.known === a.etag) {
    return { status: "unchanged", etag: a.etag };
  }
  const bytes = await a.read();
  return {
    status: "data",
    mime: a.mime,
    size: a.size,
    etag: a.etag,
    data: Buffer.from(bytes).toString("base64"),
    done: a.offset + bytes.length >= a.size
  };
}
function activate(orca) {
  const readRemote = () => orca.settings.get("remoteImages").then((v) => v !== false, () => true);
  let remoteOn = readRemote();
  orca.settings.onDidChange((change) => {
    if (change.key === "remoteImages") {
      remoteOn = readRemote();
    }
  });
  const service = createImageService({ host: orca.host, remoteAllowed: () => remoteOn });
  orca.panels.handle("colorize.locate", (input) => service.locate(input));
  orca.panels.handle("colorize.image", (input) => service.image(input));
  orca.panels.handle("colorize.open", (input) => service.open(input));
  orca.panels.handle("colorize.saveImage", (input) => service.saveImage(input));
}
export {
  createImageService,
  activate as default
};
