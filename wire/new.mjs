var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// dist/chunk-UIIZUMK4.js
import { spawn, spawnSync } from "node:child_process";
function endTree(child, now2 = false) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (!windows) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
    return;
  }
  const command = ["/pid", String(child.pid), "/T", "/F"];
  if (now2) spawnSync("taskkill", command, { stdio: "ignore", windowsHide: true });
  else spawn("taskkill", command, { stdio: "ignore", windowsHide: true }).once("error", () => child.kill());
}
function endWithUs(child) {
  if (!child.pid) return;
  const guard2 = spawn("/bin/sh", ["-c", `read word; [ "$word" ] || kill -9 -${child.pid}`], { detached: true, stdio: ["pipe", "ignore", "ignore"] });
  const pipe = guard2.stdin;
  guard2.on("error", () => {
  });
  pipe.on("error", () => {
  });
  guard2.unref();
  pipe.unref();
  child.once("exit", () => pipe.end("done\n"));
}
var windows, ownTree;
var init_chunk_UIIZUMK4 = __esm({
  "dist/chunk-UIIZUMK4.js"() {
    "use strict";
    windows = process.platform === "win32";
    ownTree = { detached: !windows, windowsHide: true };
  }
});

// dist/chunk-6XEKRNGT.js
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
function scratch(kind2) {
  if (!mine) {
    const shared = given ?? join(tmpdir(), `bonker-scratch-${userInfo().username.replace(/\W/g, "_")}`);
    mkdirSync(shared, { recursive: true, mode: 448 });
    if (!given) sweep(shared);
    const folder = mine = mkdtempSync(join(shared, `${process.pid}-`));
    process.once("exit", () => discard(folder));
  }
  return mkdtempSync(join(mine, `${kind2}-`));
}
function discard(folder) {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: windows ? 5 : 3 });
  } catch {
  }
}
function sweep(shared) {
  for (const name of readdirSync(shared)) {
    const pid = Number(name.split("-")[0]);
    try {
      if (!pid || Date.now() - statSync(join(shared, name)).mtimeMs < day) continue;
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (error.code === "ESRCH") discard(join(shared, name));
      }
    } catch {
    }
  }
}
var day, given, mine;
var init_chunk_6XEKRNGT = __esm({
  "dist/chunk-6XEKRNGT.js"() {
    "use strict";
    init_chunk_UIIZUMK4();
    day = 24 * 60 * 6e4;
    given = process.env.BONKER_SCRATCH;
    delete process.env.BONKER_SCRATCH;
  }
});

// dist/chunk-VARGA2JN.js
async function within(work, limit, message, grace = 0) {
  if (limit.end === Infinity) return work;
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message())), limit.left() + grace);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
function globToRegExp(glob) {
  const known3 = globs.get(glob);
  if (known3) return known3;
  let out = "^";
  let group = false;
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === "\\" && i + 1 < glob.length) {
      out += glob[++i].replace(/[$^+.*()|\\?{}[\]]/g, "\\$&");
      continue;
    }
    if (char === "*") {
      let stars = 1;
      while (glob[i + 1] === "*") {
        stars++;
        i++;
      }
      if (stars > 1) {
        if (glob[i + 1] === "/") {
          out += "((?:[^/]*(?:/|$))*)";
          i++;
        } else out += "(.*)";
      } else out += "([^/]*)";
    } else if (char === "{") {
      group = true;
      out += "(";
    } else if (char === "}") {
      group = false;
      out += ")";
    } else if (char === "," && group) out += "|";
    else out += char.replace(/[$^+.()|\\?[\]]/g, "\\$&");
  }
  const pattern2 = new RegExp(`${out}$`);
  globs.set(glob, pattern2);
  return pattern2;
}
function urlMatches(baseURL, url2, match) {
  if (match === void 0 || match === "") return true;
  if (match instanceof RegExp) return new RegExp(match.source, match.flags.replace(/[gy]/g, "")).test(url2);
  if (typeof match === "function") {
    try {
      return Boolean(match(new URL(url2)));
    } catch {
      return false;
    }
  }
  if (typeof match === "object") return match.test(url2);
  return match === url2 || globToRegExp(fullGlob(baseURL, match)).test(url2);
}
function fullGlob(baseURL, glob) {
  if (glob.startsWith("*")) return glob;
  const kept = [];
  const safe = glob.replace(/[*{}?\\]+/g, (text3) => text3 === "?" ? "?" : `bonkerglob${kept.push(text3) - 1}x`);
  try {
    return new URL(safe, baseURL).href.replace(/bonkerglob(\d+)x/g, (_, index) => kept[Number(index)]);
  } catch {
    return glob;
  }
}
function broadPattern(baseURL, match) {
  if (typeof match !== "string" || !match) return "*";
  return fullGlob(baseURL, match).split("#")[0].replace(/\{[^}]*\}?|\\.?|[*?}]+/g, "*").replace(/\*+/g, "*") + (match.includes("#") ? "*" : "");
}
function functionText(fn) {
  const text3 = String(fn).trim();
  try {
    new Function(`(${text3})`);
    return `(${text3})`;
  } catch {
    const method = text3.startsWith("async ") ? `async function ${text3.slice(6)}` : `function ${text3}`;
    try {
      new Function(`(${method})`);
      return `(${method})`;
    } catch {
      throw new Error("Passed function is not well-serializable!");
    }
  }
}
function pack(input, handles, isHandle) {
  const seen = /* @__PURE__ */ new Map();
  const write = (value2) => {
    if (value2 === void 0 || typeof value2 === "symbol") return { $b: "u" };
    if (typeof value2 === "function") throw new Error("Attempting to serialize unexpected value: a function");
    if (value2 === null || typeof value2 === "string" || typeof value2 === "boolean") return value2;
    if (typeof value2 === "number") return Number.isFinite(value2) && !Object.is(value2, -0) ? value2 : { $b: "n", v: Object.is(value2, -0) ? "-0" : String(value2) };
    if (typeof value2 === "bigint") return { $b: "i", v: String(value2) };
    if (isHandle(value2)) return { $b: "h", v: handles.push(value2) - 1 };
    if (value2 instanceof Date) return { $b: "d", v: value2.toJSON() };
    if (value2 instanceof URL) return { $b: "l", v: value2.href };
    if (isRegExp(value2)) return { $b: "r", v: value2.source, f: value2.flags };
    if (value2 instanceof Error) return { $b: "e", n: value2.name, v: value2.message, s: value2.stack };
    const known3 = seen.get(value2);
    if (known3 !== void 0) return { $b: "s", v: known3 };
    if (value2 instanceof ArrayBuffer || ArrayBuffer.isView(value2)) {
      const bytes = value2 instanceof ArrayBuffer ? Buffer.from(value2) : Buffer.from(value2.buffer, value2.byteOffset, value2.byteLength);
      return { $b: "t", k: Buffer.isBuffer(value2) ? "Uint8Array" : value2.constructor.name, v: bytes.toString("base64") };
    }
    seen.set(value2, seen.size);
    if (Array.isArray(value2)) return value2.map(write);
    if (!isPlain(value2) && typeof value2.toJSON === "function") return write(value2.toJSON());
    const out = {};
    for (const key of Object.keys(value2)) out[key] = write(value2[key]);
    return out;
  };
  return write(input);
}
function unpack(json) {
  const seen = [];
  const read = (value2) => {
    if (value2 === null || typeof value2 !== "object") return value2;
    if (Array.isArray(value2)) {
      const list3 = [];
      seen.push(list3);
      for (const item of value2) list3.push(read(item));
      return list3;
    }
    if ("$b" in value2) {
      const { $b: kind2, v } = value2;
      switch (kind2) {
        case "u":
          return void 0;
        case "n":
          return v === "-0" ? -0 : Number(v);
        case "i":
          return BigInt(v);
        case "d":
          return new Date(v);
        case "l":
          return new URL(v);
        case "r":
          return new RegExp(v, value2.f);
        case "e": {
          const error = new Error(v);
          error.name = value2.n;
          error.stack = value2.s;
          return error;
        }
        case "s":
          return seen[v];
        case "t": {
          const bytes = Buffer.from(v, "base64");
          const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          return value2.k === "ArrayBuffer" ? buffer : new globalThis[value2.k](buffer);
        }
      }
    }
    const object = {};
    seen.push(object);
    for (const key of Object.keys(value2)) object[key] = read(value2[key]);
    return object;
  };
  return read(json);
}
function imageSize(data) {
  if (data.toString("latin1", 1, 4) === "PNG") return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  for (let i = 2; i < data.length; ) {
    const marker = data[i + 1];
    if (marker >= 192 && marker <= 195) return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
    i += 2 + data.readUInt16BE(i + 2);
  }
  return { width: 0, height: 0 };
}
var ambient, TimeoutError, patience, deadline, sleep, Emitter, globs, resolveUrl, packMatch, isRegExp, isPlain, WorldGone, leftBehind, isGone;
var init_chunk_VARGA2JN = __esm({
  "dist/chunk-VARGA2JN.js"() {
    "use strict";
    ambient = {};
    TimeoutError = class extends Error {
      constructor(message) {
        super(message);
        this.name = "TimeoutError";
      }
    };
    patience = { ms: process.env.BONKER_PATIENT ? 0 : 5e3 };
    deadline = (timeout, fallback, chosen = true) => {
      let limit = timeout ?? fallback;
      if (!limit && ambient.left) {
        const left2 = ambient.left();
        if (left2 !== Infinity) limit = Math.max(1, Math.round(left2 - 50));
      }
      const end = limit > 0 ? performance.now() + limit : Infinity;
      const left = () => end === Infinity ? 0 : Math.max(1, end - performance.now());
      const still = timeout === void 0 && !chosen ? patience.ms : 0;
      const start2 = performance.now();
      return {
        limit,
        end,
        left,
        over: () => performance.now() >= end,
        spent: () => performance.now() - start2,
        /** The limit as the page understands it. */
        page: () => still ? { most: left(), still } : left()
      };
    };
    sleep = (ms) => new Promise((resolve3) => setTimeout(resolve3, ms));
    Emitter = class {
      /** Handlers that returned a promise and have not finished, by event. */
      running = /* @__PURE__ */ new Map();
      listeners = /* @__PURE__ */ new Map();
      on(name, handler) {
        const list3 = this.listeners.get(name);
        if (list3) list3.push({ handler, once: false });
        else this.listeners.set(name, [{ handler, once: false }]);
        return this;
      }
      addListener(name, handler) {
        return this.on(name, handler);
      }
      prependListener(name, handler) {
        this.listeners.set(name, [{ handler, once: false }, ...this.listeners.get(name) ?? []]);
        return this;
      }
      once(name, handler) {
        this.on(name, handler);
        this.listeners.get(name).at(-1).once = true;
        return this;
      }
      off(name, handler) {
        const list3 = this.listeners.get(name);
        if (list3) this.listeners.set(name, list3.filter((entry) => entry.handler !== handler));
        return this;
      }
      removeListener(name, handler) {
        return this.off(name, handler);
      }
      /** `wait` also waits for the handlers that are still busy, and `ignoreErrors` lets them fail without a word. */
      async removeAllListeners(name, { behavior } = {}) {
        if (name) this.listeners.delete(name);
        else this.listeners.clear();
        if (!behavior || behavior === "default") return;
        const busy = name ? [...this.running.get(name) ?? []] : [...this.running.values()].flatMap((set) => [...set]);
        if (behavior === "ignoreErrors") for (const entry of busy) entry.quiet = true;
        else await Promise.all(busy.map((entry) => entry.work));
      }
      follow(name, promise) {
        const all = this.running.get(name) ?? /* @__PURE__ */ new Set();
        this.running.set(name, all);
        const entry = { quiet: false, work: promise.then(() => {
          all.delete(entry);
        }, (error) => {
          all.delete(entry);
          if (!entry.quiet) throw error;
        }) };
        all.add(entry);
      }
      listenerCount(name) {
        return this.listeners.get(name)?.length ?? 0;
      }
      emit(name, ...args) {
        const list3 = this.listeners.get(name);
        if (!list3?.length) return false;
        for (const entry of [...list3]) {
          if (entry.once) this.off(name, entry.handler);
          const answer = entry.handler(...args);
          if (typeof answer?.then === "function") this.follow(name, answer);
        }
        return true;
      }
    };
    globs = /* @__PURE__ */ new Map();
    resolveUrl = (baseURL, url2) => {
      try {
        return new URL(url2, baseURL).href;
      } catch {
        return url2;
      }
    };
    packMatch = (value2, exact) => typeof value2 === "string" ? { text: value2, exact } : { source: value2.source, flags: value2.flags };
    isRegExp = (value2) => Object.prototype.toString.call(value2) === "[object RegExp]";
    isPlain = (value2) => {
      const proto = Object.getPrototypeOf(value2);
      return proto === null || proto === Object.prototype || Object.getPrototypeOf(proto) === null;
    };
    WorldGone = class extends Error {
    };
    leftBehind = /Execution context was destroyed|Cannot find context|Inspected target navigated|Promise was collected|Missing injected script|Cannot find execution context|Could not find object|Cannot find object|InjectedScript|Target page, context or browser has been closed/;
    isGone = (error) => error instanceof WorldGone || error instanceof Error && leftBehind.test(error.message);
  }
});

// dist/chunk-FUWCUPBL.js
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
function writeZip(files2) {
  const out = [];
  const index = [];
  let at = 0;
  for (const [name, data] of files2) {
    const store2 = packed.test(name) || data.length < 64;
    const body = store2 ? data : deflateRawSync(data, { level: 1 });
    const title = Buffer.from(name);
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(2048, 2);
    facts.writeUInt16LE(store2 ? 0 : 8, 4);
    facts.writeUInt16LE(33, 8);
    facts.writeUInt32LE(crc32(data), 10);
    facts.writeUInt32LE(body.length, 14);
    facts.writeUInt32LE(data.length, 18);
    facts.writeUInt16LE(title.length, 22);
    const head = Buffer.alloc(4);
    head.writeUInt32LE(LOCAL);
    out.push(head, facts, title, body);
    const entry = Buffer.alloc(6);
    entry.writeUInt32LE(CENTRAL);
    entry.writeUInt16LE(20, 4);
    const place2 = Buffer.alloc(14);
    place2.writeUInt32LE(at, 10);
    index.push(entry, facts, place2, title);
    at += 30 + title.length + body.length;
    if (at > MOST) throw new Error("This trace is larger than 4 GB, which a zip file cannot hold");
  }
  const size = index.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END);
  end.writeUInt16LE(index.length / 4, 8);
  end.writeUInt16LE(index.length / 4, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...out, ...index, end]);
}
var packed, LOCAL, CENTRAL, END, MOST;
var init_chunk_FUWCUPBL = __esm({
  "dist/chunk-FUWCUPBL.js"() {
    "use strict";
    packed = /\.(jpe?g|png|webp|avif|gif|woff2?|mp4|webm|zip)$/i;
    LOCAL = 67324752;
    CENTRAL = 33639248;
    END = 101010256;
    MOST = 4294967295;
  }
});

// dist/chunk-EA7TVCUZ.js
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { findSourceMap } from "node:module";
import { fileURLToPath } from "node:url";
function idOf(thing, kind2) {
  let id = ids.get(thing);
  if (!id) ids.set(thing, id = `${kind2}@${++things}`);
  return id;
}
function callStack() {
  const { prepareStackTrace, stackTraceLimit } = Error;
  Error.stackTraceLimit = 60;
  Error.prepareStackTrace = (_, frames2) => frames2;
  const frames = new Error().stack;
  Error.prepareStackTrace = prepareStackTrace;
  Error.stackTraceLimit = stackTraceLimit;
  const out = [];
  for (const frame of frames) {
    const name = frame.getFileName() ?? "";
    if (!name || name.startsWith("node:") || name.startsWith(own)) continue;
    let line = frame.getLineNumber() ?? 0;
    let column = frame.getColumnNumber() ?? 0;
    const entry = findSourceMap(name)?.findEntry(line - 1, column - 1);
    if (entry && "originalLine" in entry) {
      line = entry.originalLine + 1;
      column = entry.originalColumn + 1;
    }
    out.push({ file: name.startsWith("file:") ? fileURLToPath(name.replace(/\?.*$/, "")) : name, line, column, function: frame.getFunctionName() ?? "" });
  }
  return out;
}
function stackOf(text3) {
  const out = [];
  for (const line of (text3 ?? "").split("\n")) {
    const match = /^\s+at (?:(?:async )?(.*?) \()?((?:file:\/\/\/?)?(?:\/|[A-Za-z]:[\\/]).*?):(\d+):(\d+)\)?$/.exec(line);
    const file = match?.[2].startsWith("file:") ? fileURLToPath(match[2].replace(/\?.*$/, "")) : match?.[2];
    if (match && file && !file.startsWith(ownFolder)) out.push({ file, line: Number(match[3]), column: Number(match[4]), function: match[1] ?? "" });
  }
  return out;
}
var VERSION, origin, now, wallTime, fromWall, calls, nextId, ids, things, own, ownFolder, extensions, sha1, Bundle;
var init_chunk_EA7TVCUZ = __esm({
  "dist/chunk-EA7TVCUZ.js"() {
    "use strict";
    init_chunk_FUWCUPBL();
    VERSION = 8;
    origin = Date.now() - performance.now();
    now = () => performance.now();
    wallTime = (at) => origin + at;
    fromWall = (ms) => ms - origin;
    calls = 0;
    nextId = () => `call@${++calls}`;
    ids = /* @__PURE__ */ new WeakMap();
    things = 0;
    own = import.meta.url.slice(0, import.meta.url.lastIndexOf("/") + 1);
    ownFolder = fileURLToPath(own);
    extensions = {
      "text/html": "html",
      "text/css": "css",
      "text/javascript": "js",
      "application/javascript": "js",
      "application/json": "json",
      "text/plain": "txt",
      "text/markdown": "md",
      "image/svg+xml": "svg",
      "image/png": "png",
      "image/jpeg": "jpeg",
      "image/gif": "gif",
      "image/webp": "webp",
      "image/avif": "avif",
      "image/x-icon": "ico",
      "font/woff": "woff",
      "font/woff2": "woff2",
      "video/webm": "webm",
      "video/mp4": "mp4",
      "application/zip": "zip"
    };
    sha1 = (data) => createHash("sha1").update(data).digest("hex");
    Bundle = class {
      parts = [];
      resources = /* @__PURE__ */ new Map();
      sources = /* @__PURE__ */ new Set();
      add(name, lines) {
        this.parts.push({ name, lines });
      }
      /** Keeps a body once, however many times it was served. @returns the name the trace refers to it by */
      store(data, type = "application/octet-stream") {
        const name = `${sha1(data)}.${extensions[type.split(";")[0].trim().toLowerCase()] ?? "dat"}`;
        this.resources.set(name, data);
        return name;
      }
      keep(name, data) {
        this.resources.set(name, data);
      }
      source(stack) {
        for (const { file } of stack) this.sources.add(file);
      }
      zip() {
        const files2 = this.parts.map(({ name, lines }) => [name, Buffer.from(lines.length ? `${lines.join("\n")}
` : "")]);
        for (const file of this.sources) try {
          files2.push([`resources/src@${sha1(file)}.txt`, readFileSync(file)]);
        } catch {
        }
        for (const [name, data] of this.resources) files2.push([`resources/${name}`, data]);
        return writeZip(files2);
      }
      clear() {
        this.parts.length = 0;
        this.resources.clear();
        this.sources.clear();
      }
    };
  }
});

// dist/chunk-626YIAJW.js
function apiEntry(method, url2, options2, at, response, took, error) {
  const { data } = options2;
  const sent = data === void 0 ? void 0 : Buffer.isBuffer(data) ? data : Buffer.from(typeof data === "string" ? data : JSON.stringify(data));
  const headers = Object.fromEntries(Object.entries(options2.headers ?? {}).map(([name, value2]) => [name.toLowerCase(), String(value2)]));
  if (sent && !headers["content-type"] && typeof data === "object" && !Buffer.isBuffer(data)) headers["content-type"] = "application/json";
  const har = blank(method, response?.url() ?? url2, headers, at, sent);
  Object.assign(har, { time: took, _apiRequest: true, _resourceType: "fetch", timings: { send: 0, wait: took, receive: 0 } });
  if (error) har.response._failureText = error.message;
  const body = response && response._body;
  if (response) Object.assign(har.response, { status: response.status(), statusText: response.statusText(), headers: response.headersArray(), bodySize: body.length, content: { size: body.length, mimeType: response.headers()["content-type"] ?? "x-unknown" } });
  return { har, sent, body };
}
function linesOf(entries, bundle) {
  return [...entries].sort((a, b) => a.har._monotonicTime - b.har._monotonicTime).map(({ har, sent, body }) => {
    if (sent?.length) {
      const text3 = sent.toString("utf8");
      if (Buffer.from(text3).equals(sent) && sent.length < 1e5) har.request.postData.text = text3;
      else har.request.postData._sha1 = bundle.store(sent, har.request.postData.mimeType);
    }
    if (body?.length) har.response.content._sha1 = bundle.store(body, har.response.content.mimeType);
    return JSON.stringify({ type: "resource-snapshot", snapshot: har });
  });
}
var record_default, pairs, cookies, query, routed, blank, known, Network, PATIENCE, GAP, LIVELY, errorOf, heading, Recorder;
var init_chunk_626YIAJW = __esm({
  "dist/chunk-626YIAJW.js"() {
    "use strict";
    init_chunk_VARGA2JN();
    init_chunk_EA7TVCUZ();
    record_default = '"use strict";var __bonkerModule=(()=>{var v=Object.defineProperty;var C=Object.getOwnPropertyDescriptor;var I=Object.getOwnPropertyNames;var L=Object.prototype.hasOwnProperty;var j=(o,e)=>{for(var t in e)v(o,t,{get:e[t],enumerable:!0})},F=(o,e,t,r)=>{if(e&&typeof e=="object"||typeof e=="function")for(let s of I(e))!L.call(o,s)&&s!==t&&v(o,s,{get:()=>e[s],enumerable:!(r=C(e,s))||r.enumerable});return o};var D=o=>F(v({},"__esModule",{value:!0}),o);var G={};j(G,{recorder:()=>B});var w=(o,e)=>{let{get:t}=Object.getOwnPropertyDescriptor(o,e);return r=>t.call(r)},P=w(Node.prototype,"firstChild"),W=w(Node.prototype,"nextSibling"),H=w(Node.prototype,"nodeName"),U=w(Element.prototype,"attributes"),J=w(Element.prototype,"shadowRoot"),Y=new Set(["preload","modulepreload","prefetch","prerender","preconnect","dns-prefetch"]),x=o=>/^\\s*(javascript|vbscript):/i.test(o),A=o=>x(o)?"":o,$=500,T=class{facts=new WeakMap;sheets=new WeakMap;frameIds=new WeakMap;taken=0;mark(e,t){this.frameIds.set(e,t)}rulesOf(e){try{return e.cssRules}catch{return}}rulesText(e){return e.disabled?"":Array.from(this.rulesOf(e)??[],t=>t.cssText).join(`\n`)}signature(e){if(e.disabled)return"off";let t=this.rulesOf(e);return t?t.length<=$?this.rulesText(e):`${t.length} ${t[0].cssText} ${t[t.length-1].cssText}`:""}styleText(e){let t=e.textContent??"",{sheet:r}=e;if(!r)return t;let s=this.signature(r),c=this.sheets.get(r);if(c?.seen===s)return c.text;let f={seen:s,first:c?.first??s,text:t};return(c||!this.same(t,r))&&(f.text=this.rulesText(r)),this.sheets.set(r,f),f.text}same(e,t){if(t.disabled)return!1;let r=this.rulesOf(t)?.length??0;if(!e.trim())return!r;try{let s=new CSSStyleSheet;return s.replaceSync(e),s.cssRules.length===r||/@import/.test(e)}catch{return!0}}changedLinks(){let e=[];for(let t of document.styleSheets){if(!t.href||!this.rulesOf(t))continue;let r=this.signature(t),s=this.sheets.get(t);if(!s){this.sheets.set(t,{seen:r,first:r});continue}s.seen!==r?(s.seen=r,s.at=this.taken,e.push({url:t.href,content:this.rulesText(t)})):s.at!==void 0&&e.push({url:t.href,ref:this.taken-s.at})}return e}skipped(e,t,r){return t==="SCRIPT"||t==="NOSCRIPT"?!0:t==="LINK"?(e.getAttribute("rel")??"").toLowerCase().split(/\\s+/).some(s=>Y.has(s)):t==="META"?["content-security-policy","refresh","set-cookie"].includes((e.getAttribute("http-equiv")??"").toLowerCase()):r&&(t==="IFRAME"||t==="FRAME")}attributes(e,t){let r={};for(let{name:s,value:c}of Array.from(U(e)))t==="LINK"&&s==="integrity"||(t==="IFRAME"||t==="FRAME")&&(s==="src"||s==="srcdoc"||s==="sandbox")||t==="DIALOG"&&s==="open"||(s.startsWith("on")?r[s]="":s==="charset"&&t==="META"?r[s]="utf-8":s==="content"&&t==="META"?r[s]=c.replace(/charset=[^;]*/i,"charset=utf-8"):s==="srcset"?r[s]=c.split(",").some(f=>x(f))?"":c:r[s]=s==="src"||s==="href"?A(c):c);return r}state(e,t,r){if((t==="INPUT"||t==="TEXTAREA")&&(r.__playwright_value_=String(e.value)),t==="INPUT"&&(e.type==="checkbox"||e.type==="radio")&&(r.__playwright_checked_=String(e.checked)),t==="OPTION"&&(r.__playwright_selected_=String(e.selected)),t==="CANVAS"||t==="IFRAME"||t==="FRAME"){let{left:s,top:c,right:f,bottom:d}=e.getBoundingClientRect();r.__playwright_bounding_rect__=JSON.stringify({left:s,top:c,right:f,bottom:d})}if(t==="IFRAME"||t==="FRAME"){let s=this.frameIds.get(e);r.src=s?`/snapshot/${s}`:""}t==="IMG"&&(r.__playwright_current_src__=A(e.currentSrc??"")),t==="PICTURE"&&(r.__playwright_current_src__=""),t==="DIALOG"&&e.open&&(r.__playwright_dialog_open_=e.matches(":modal")?"modal":"true"),e.popover&&e.matches(":popover-open")&&(r.__playwright_popover_open_="true"),e.scrollTop&&(r.__playwright_scroll_top_=String(e.scrollTop)),e.scrollLeft&&(r.__playwright_scroll_left_=String(e.scrollLeft))}capture(e,t,r){let s=performance.now();t&&(this.facts=new WeakMap,this.sheets=new WeakMap);let c=++this.taken,f=new Set(e),d=new Set,k=0,_=(i,g,l,h,u,p)=>{let a=this.facts.get(i);return!h&&a&&a.own===g&&a.kids.length===l.length&&a.kids.every((S,b)=>S===l[b])?{out:[[c-a.at[0],a.at[1]]],changed:!1}:(k+=u,this.facts.set(i,{own:g,kids:l,at:[c,k++]}),{out:p(),changed:!0})},N=(i,g)=>{for(let l of i.adoptedStyleSheets??[]){let h=this.rulesText(l);g(l,_(l,h,[],!1,0,()=>["template",{__playwright_style_sheet_:h}]))}},E=(i,g)=>{let{nodeType:l}=i;if(l===3){let n=i.nodeValue??"";return _(i,n,[],!1,0,()=>n)}let h=l===11;if(l!==1&&!h)return;let u=h?"template":H(i);if(this.skipped(i,u,g))return;if(u==="STYLE"){let n=this.styleText(i);return _(i,n,[],!1,1,()=>["STYLE",{},n])}let p=i,a=h?{__playwright_shadow_root_:"open"}:this.attributes(p,u);h||this.state(p,u,a),f.has(p)&&(a.__playwright_target__=r);let S=[],b=[],R=!1,y=(n,m)=>{m&&(S.push(m.out),b.push(n),R||=m.changed)};if(!h){p.localName.includes("-")&&customElements?.get(p.localName)&&d.add(p.localName);let n=J(p);n instanceof ShadowRoot&&y(n,E(n,!1))}if(u==="HEAD"){let{baseURI:n}=document;y(this,_(this,n,[],!1,0,()=>["BASE",{href:n}]))}for(let n=P(i);n;n=W(n))y(n,E(n,g||u==="HEAD"));return i===document.documentElement&&N(document,y),h&&N(i,y),u==="BODY"&&d.size&&(a.__playwright_custom_elements__=[...d].join(",")),_(i,JSON.stringify(a),b,R,0,()=>S.length||Object.keys(a).length?[u,a,...S]:[u])},O=E(document.documentElement,!1)?.out??["HTML"],M={doctype:document.doctype?.name,url:location.href,viewport:{width:innerWidth,height:innerHeight},overrides:this.changedLinks(),took:performance.now()-s};return[JSON.stringify(O),JSON.stringify(M)]}},B=new T;return D(G);})();\n';
    pairs = (headers) => Object.entries(headers).flatMap(([name, value2]) => String(value2).split("\n").map((part) => ({ name, value: part })));
    cookies = (header) => header ? header.split(";").map((part) => {
      const [name = "", value2 = ""] = part.trim().split(/=(.*)/s);
      return { name, value: value2 };
    }) : [];
    query = (url2) => {
      try {
        return [...new URL(url2).searchParams].map(([name, value2]) => ({ name, value: value2 }));
      } catch {
        return [];
      }
    };
    routed = /* @__PURE__ */ new WeakMap();
    blank = (method, url2, headers, at, sent) => ({
      startedDateTime: new Date(at).toISOString(),
      time: -1,
      request: {
        method,
        url: url2,
        httpVersion: "HTTP/1.1",
        cookies: cookies(headers.cookie),
        headers: pairs(headers),
        queryString: query(url2),
        headersSize: -1,
        bodySize: sent?.length ?? 0,
        ...sent && { postData: { mimeType: headers["content-type"] ?? "application/octet-stream", params: [], text: "" } }
      },
      // -1 is a request still on its way, which is how it stays when the trace ends first.
      response: { status: -1, statusText: "", httpVersion: "HTTP/1.1", cookies: [], headers: [], content: { size: -1, mimeType: "x-unknown" }, headersSize: -1, bodySize: -1, redirectURL: "", _transferSize: -1 },
      cache: {},
      timings: { send: -1, wait: -1, receive: -1 },
      _monotonicTime: fromWall(at)
    });
    known = /* @__PURE__ */ new WeakMap();
    Network = class _Network {
      entries = /* @__PURE__ */ new Map();
      jobs = /* @__PURE__ */ new Set();
      static of(context) {
        let found = known.get(context);
        if (!found) known.set(context, found = new _Network(context));
        return found;
      }
      constructor(context) {
        context.on("request", (request2) => this.sent(request2));
        context.on("response", (request2) => this.answered(request2.request()));
        for (const name of ["requestfinished", "requestfailed"]) context.on(name, (request2) => this.ended(request2));
      }
      sent(request2) {
        const { _info: info } = request2;
        const har = blank(info.method, info.url, info.headers, info.time, info.postData);
        har._resourceType = info.resourceType;
        try {
          har._frameref = idOf(request2.frame(), "frame");
          har.pageref = idOf(request2._page, "page");
        } catch {
        }
        this.entries.set(request2, { har, sent: info.postData });
        const from = request2.redirectedFrom();
        if (from) {
          const before = this.entries.get(from);
          if (before) before.har.response.redirectURL = info.url;
        }
      }
      answered(request2) {
        const entry = this.entries.get(request2);
        const response = request2._response;
        if (!entry || !response) return;
        const headers = response.headers();
        Object.assign(entry.har.response, { status: response.status(), statusText: response.statusText(), headers: pairs(headers) });
        entry.har.response.content.mimeType = headers["content-type"] ?? "x-unknown";
        if (response._info.remoteAddress) {
          entry.har.serverIPAddress = response._info.remoteAddress.ipAddress;
          entry.har._serverPort = response._info.remoteAddress.port;
        }
      }
      ended(request2) {
        const entry = this.entries.get(request2);
        if (!entry) return;
        const { har } = entry;
        const how = routed.get(request2);
        if (how) har[how] = true;
        const timing = request2.timing();
        const between = (from, to) => from >= 0 && to >= from ? to - from : -1;
        har.timings = { dns: between(timing.domainLookupStart, timing.domainLookupEnd), connect: between(timing.connectStart, timing.connectEnd), ssl: between(timing.secureConnectionStart, timing.connectEnd), send: 0, wait: between(timing.requestStart, timing.responseStart), receive: between(timing.responseStart, timing.responseEnd) };
        har.time = Math.max(0, request2._ended >= 0 ? request2._ended : Date.now() - request2._info.time);
        const failure = request2.failure();
        if (failure) {
          har.response._failureText = failure.errorText;
          return;
        }
        const response = request2._response;
        if (!response || request2.redirectedTo() || ["script", "media"].includes(request2.resourceType())) return;
        this.job(response.body().then((body) => {
          entry.body = body;
          har.response.content.size = har.response.bodySize = body.length;
        }, () => {
        }));
      }
      job(work) {
        this.jobs.add(work);
        void work.finally(() => this.jobs.delete(work));
      }
      /** A call made from the test with `request`, which no browser sees. */
      api(method, url2, options2, at, response, took, error) {
        this.entries.set({}, apiEntry(method, url2, options2, at, response, took, error));
      }
      /** Bodies still being read. They need the page, so this comes before the page is closed. */
      async settle(most = 2e3) {
        if (this.jobs.size) await Promise.race([Promise.all(this.jobs), sleep(most)]);
      }
      lines(bundle, since = -Infinity) {
        return linesOf([...this.entries.values()].filter(({ har }) => har._monotonicTime >= since), bundle);
      }
    };
    PATIENCE = 1500;
    GAP = 200;
    LIVELY = 500;
    errorOf = (error) => {
      const { name = "Error", message = String(error), stack } = error ?? {};
      return { name, message, stack: stack ?? "" };
    };
    heading = (from, title, more) => JSON.stringify({ version: VERSION, type: "context-options", origin: from, browserName: "", platform: process.platform, wallTime: wallTime(now()), monotonicTime: now(), title, options: {}, sdkLanguage: "javascript", ...more });
    Recorder = class {
      constructor(context, options2, title) {
        this.context = context;
        this.options = options2;
        this.network = Network.of(context);
        const { baseURL, viewport, deviceScaleFactor, isMobile, userAgent } = context._options;
        this.lines.push(heading("library", title, { browserName: context.browser()?.browserType().name() ?? "", contextId: idOf(context, "context"), options: { baseURL, viewport: viewport === void 0 ? { width: 1280, height: 720 } : viewport ?? void 0, deviceScaleFactor, isMobile, userAgent } }));
        for (const page of context.pages()) this.opened(page);
        context.on("page", this.opened);
      }
      context;
      options;
      lines = [];
      groups = [];
      network;
      scripts = /* @__PURE__ */ new WeakMap();
      queues = /* @__PURE__ */ new Map();
      films = /* @__PURE__ */ new Map();
      pictures = /* @__PURE__ */ new Map();
      over = false;
      began = now();
      write(event) {
        if (!this.over) this.lines.push(JSON.stringify(event));
      }
      event(page, method, params2) {
        this.write({ type: "event", time: now(), class: "BrowserContext", method, params: { pageId: idOf(page, "page"), ...params2 }, pageId: idOf(page, "page") });
      }
      opened = (page) => {
        if (this.over || this.queues.has(page)) return;
        this.queues.set(page, Promise.resolve());
        this.event(page, "page", {});
        page.on("close", this.closed);
        page.on("download", this.downloaded);
        if (this.options.screenshots) this.film(page);
      };
      closed = (page) => {
        this.event(page, "pageClosed", {});
      };
      downloaded = (download) => {
        this.event(download.page(), "download", { url: download.url(), suggestedFilename: download.suggestedFilename() });
      };
      // ---- what a page says by itself
      console(page, { type, text: text3, args, location: { url: url2, lineNumber, columnNumber } }) {
        this.write({ type: "console", time: now(), pageId: idOf(page, "page"), messageType: type, text: text3, args: args.map(({ value: value2, description }) => ({ preview: description ?? String(value2), value: typeof value2 === "object" ? void 0 : value2 })), location: { url: url2, lineNumber: Math.max(0, lineNumber), columnNumber: Math.max(0, columnNumber) } });
      }
      pageError(page, error) {
        const at = /\(?((?:https?|file|blob):[^\s)]+?):(\d+):(\d+)\)?/.exec(error.stack);
        this.event(page, "pageError", { error: { error: { name: error.name, message: error.message, stack: error.stack } }, location: { url: at?.[1] ?? page.url(), line: Number(at?.[2] ?? 0), column: Number(at?.[3] ?? 0) } });
      }
      dialog(page, { type, message, defaultValue }) {
        this.event(page, "dialog", { type, message, defaultValue });
      }
      // ---- calls
      /** Holds a place in the file. A line that names a snapshot goes before the snapshot, and is only written once there is one to name. */
      slot() {
        return this.lines.push("") - 1;
      }
      fill(slot, event) {
        if (!this.over) this.lines[slot] = JSON.stringify(event);
      }
      async begin(call, startTime, look, target) {
        const slot = this.slot();
        const { id, page, parent, stack, title, params: params2 } = call;
        const event = { type: "before", callId: id, stepId: id, startTime, title, class: call.class, method: call.method, params: params2, stack, pageId: page && idOf(page, "page"), parentId: parent };
        this.fill(slot, event);
        if (page) this.wake(page);
        if (!look || !page) return;
        const beforeSnapshot = await this.snapshot(page, id, "before", target);
        if (beforeSnapshot) this.fill(slot, { ...event, beforeSnapshot });
      }
      /** What a call sits under: the group opened last, unless the test has gone into another step since. */
      under(step) {
        const group = this.groups.at(-1);
        return group && group.inside === step ? group.id : step;
      }
      openGroup(id, step) {
        this.groups.push({ id, inside: step });
      }
      closeGroup() {
        return this.groups.pop()?.id;
      }
      log(id, message) {
        this.write({ type: "log", callId: id, time: now(), message });
      }
      /** The moment of a click: where the pointer is and what is under it. */
      async input(id, page, point, look, target) {
        const slot = this.slot();
        this.fill(slot, { type: "input", callId: id, point });
        const inputSnapshot = look ? await this.snapshot(page, id, "input", target) : void 0;
        if (inputSnapshot) this.fill(slot, { type: "input", callId: id, point, inputSnapshot });
        this.wake(page);
      }
      async end(id, page, look, target, error) {
        const slot = this.slot();
        const event = { type: "after", callId: id, endTime: now(), ...error !== void 0 && { error: errorOf(error) } };
        this.fill(slot, event);
        if (!look || !page) return;
        const afterSnapshot = await this.snapshot(page, id, "after", target);
        if (afterSnapshot) this.fill(slot, { ...event, endTime: event.endTime, afterSnapshot });
      }
      // ---- snapshots
      /** One at a time per page: each one is written as what changed since the one before it. */
      async snapshot(page, id, phase, target) {
        this.opened(page);
        if (!this.options.snapshots || this.over || page.isClosed() || page._dialogs) return;
        const name = `${phase}@${id}`;
        const work = this.queues.get(page).then(() => this.take(page, id, name, target)).catch(() => false);
        this.queues.set(page, work);
        return await work ? name : void 0;
      }
      /** Takes the page as it is. Waiting for the frame that answers the last input would add 20 ms to every key press, and
       *  the snapshot before the next action shows that frame anyway. */
      async take(page, id, name, target) {
        const taken = await Promise.all(page.frames().map(async (frame) => ({ frame, line: await this.capture(frame, id, name, target).catch(() => void 0) })));
        if (this.over || !taken[0]?.line) return false;
        for (const { line } of taken) if (line) this.lines.push(line);
        return true;
      }
      async capture(frame, id, name, target) {
        const world = frame._live();
        if (!world) return;
        const { driver } = frame._page;
        let script = this.scripts.get(world);
        if (!script) {
          const object = driver.evaluate(world.id, `(() => {${record_default}; return __bonkerModule.recorder})()`).then((remote) => remote.objectId);
          object.catch(() => {
          });
          this.scripts.set(world, script = { object, stale: false, children: /* @__PURE__ */ new Set() });
        }
        const mine2 = script;
        const work = (async () => {
          const recorder = await mine2.object;
          if ([...frame._children].some((child) => !mine2.children.has(child))) await this.nameFrames(frame, recorder, mine2);
          const aimed = target && !target._path.length && target._frame === frame;
          const { value: value2 } = aimed ? await driver.call(await world.helper(), "function(r, s, f, id, ...h) { let found = []; try { found = this.find(s, h).slice(0, 100) } catch {} return r.capture(found, f, id) }", [{ objectId: recorder }, { value: target._steps }, { value: mine2.stale }, { value: id }, ...target._handles.map((handle) => ({ objectId: handle._objectId }))], true) : await driver.call(recorder, 'function(f) { return this.capture([], f, "") }', [{ value: mine2.stale }], true);
          return value2;
        })();
        work.catch(() => {
        });
        const answer = await Promise.race([work, world.gone, sleep(PATIENCE)]);
        if (!answer) {
          mine2.stale = true;
          return;
        }
        mine2.stale = false;
        const at = now();
        const [html, rest] = answer;
        const { doctype, url: url2, viewport, took, overrides } = JSON.parse(rest);
        const resourceOverrides = overrides.map(({ url: sheet, content, ref }) => content === void 0 ? { url: sheet, ref } : { url: sheet, sha1: this.style(content) });
        const facts = JSON.stringify({ callId: id, snapshotName: name, pageId: idOf(frame._page, "page"), frameId: idOf(frame, "frame"), frameUrl: url2, timestamp: at, wallTime: wallTime(at), collectionTime: took, doctype, viewport, isMainFrame: !frame._parent, resourceOverrides });
        return `{"type":"frame-snapshot","snapshot":${facts.slice(0, -1)},"html":${html}}}`;
      }
      style(text3) {
        const name = `sheet-${idOf(this.context, "context").slice(8)}-${this.pictures.size}.css`;
        this.pictures.set(name, Buffer.from(text3));
        return name;
      }
      async nameFrames(frame, recorder, script) {
        for (const handle of await frame.locator("iframe, frame").elementHandles()) {
          const child = await handle.contentFrame();
          if (!child || script.children.has(child)) continue;
          await frame._page.driver.call(recorder, "function(e, id) { this.mark(e, id) }", [{ objectId: handle._objectId }, { value: idOf(child, "frame") }], true);
          script.children.add(child);
          void handle.dispose();
        }
      }
      // ---- the filmstrip
      film(page) {
        const outer = page._onFrameShot;
        const state2 = { last: -Infinity, lively: now() + LIVELY, stop: () => {
        } };
        const take = (data, seconds) => {
          outer?.(data, seconds);
          const at = fromWall(seconds * 1e3);
          this.picture(page, state2, data, Math.abs(at - now()) > 5e3 ? now() : at);
        };
        page._onFrameShot = take;
        if (!outer) {
          const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 };
          const fit = Math.min(1, 800 / Math.max(width, height));
          void page.driver.startScreencast({ width: Math.round(width * fit), height: Math.round(height * fit) }, 90).catch(() => {
          });
        }
        state2.stop = () => {
          clearTimeout(state2.timer);
          if (page._onFrameShot === take) page._onFrameShot = outer;
          if (!outer && !page.isClosed()) void page.driver.stopScreencast().catch(() => {
          });
        };
        this.films.set(page, state2);
      }
      wake(page) {
        const film2 = this.films.get(page);
        if (film2) film2.lively = now() + LIVELY;
      }
      /** Drops pictures that come too fast, but always keeps the last one: that is the page at rest. */
      picture(page, state2, data, at) {
        if (this.over || state2.data?.equals(data)) return;
        clearTimeout(state2.timer);
        const wait = state2.last + (now() < state2.lively ? 16 : GAP) - at;
        if (wait > 0) {
          state2.waiting = { data, at };
          state2.timer = setTimeout(() => this.flush(page, state2), wait);
          state2.timer.unref();
          return;
        }
        state2.waiting = { data, at };
        this.flush(page, state2);
      }
      flush(page, state2) {
        const { waiting } = state2;
        state2.waiting = void 0;
        if (!waiting || this.over) return;
        const { data, at } = waiting;
        state2.last = at;
        state2.data = data;
        const pageId = idOf(page, "page");
        const name = `${pageId}-${wallTime(at).toFixed(3)}.jpeg`;
        this.pictures.set(name, data);
        this.write({ type: "screencast-frame", pageId, sha1: name, ...imageSize(data), timestamp: at, frameSwapWallTime: wallTime(at) });
      }
      // ---- the end
      settle() {
        return this.network.settle();
      }
      stop() {
        if (this.over) return;
        for (const [page, film2] of this.films) {
          this.flush(page, film2);
          film2.stop();
        }
        this.over = true;
        this.context.off("page", this.opened);
        for (const page of this.queues.keys()) {
          page.off("close", this.closed);
          page.off("download", this.downloaded);
        }
      }
      save(bundle, name, since) {
        bundle.add(`${name}.trace`, this.lines);
        bundle.add(`${name}.network`, this.network.lines(bundle, since));
        for (const [file, data] of this.pictures) bundle.keep(file, data);
      }
    };
  }
});

// dist/chunk-UZ7YLVH2.js
import { AsyncLocalStorage } from "node:async_hooks";
function one(step) {
  if ("css" in step) return `css=${step.css}`;
  if ("xpath" in step) return `xpath=${step.xpath}`;
  if ("text" in step) return `internal:text=${text(step.text)}`;
  if ("label" in step) return `internal:label=${text(step.label)}`;
  if ("attribute" in step) return `internal:${["placeholder", "alt", "title"].includes(step.attribute) ? "attr" : "testid"}=[${step.attribute}=${quoted(step.value)}]`;
  if ("role" in step) return role(step.role, step.query);
  if ("nth" in step) return `nth=${step.nth}`;
  if ("hasText" in step) return `internal:has-text=${text(step.hasText)}`;
  if ("hasNotText" in step) return `internal:has-not-text=${text(step.hasNotText)}`;
  if ("has" in step) return `internal:has=${nested(step.has)}`;
  if ("hasNot" in step) return `internal:has-not=${nested(step.hasNot)}`;
  if ("visible" in step) return `visible=${step.visible}`;
  if ("inside" in step) return `internal:chain=${nested(step.inside)}`;
  if ("and" in step) return `internal:and=${nested(step.and)}`;
  if ("or" in step) return `internal:or=${nested(step.or)}`;
  return "ref" in step ? `aria-ref=${step.ref}` : "css=:scope";
}
function wrap(proto, as, [name, method, kind2, describe]) {
  const plain2 = proto[name];
  if (typeof plain2 !== "function") return;
  proto[name] = function traced(...args) {
    const here2 = scope.getStore();
    if (here2?.quiet) return plain2.apply(this, args);
    if (here2?.call && !here2.call.over) {
      const pointer = here2.call.aiming && (this instanceof Mouse ? name === "click" || name === "move" : this instanceof Touchscreen);
      return pointer ? here2.call.aim(args[0], args[1]).then(() => plain2.apply(this, args)) : plain2.apply(this, args);
    }
    const { runner } = active;
    const recorder = recorderOf(this instanceof BrowserContext ? this : pageOf(this)?.context());
    if (!recorder) return plain2.apply(this, args);
    const stack = callStack();
    if (!stack.length) return plain2.apply(this, args);
    const startTime = now();
    const step = runner && (here2?.runner === runner ? here2.step : void 0) || runner?.step;
    const shared = name === "_expect" && step?.category === "expect" && !step.claimed ? step : void 0;
    if (shared) shared.claimed = true;
    const parent = recorder.under(step?.id);
    const call = new Call(recorder, kind2, this, shared?.id ?? nextId());
    const params2 = tidy(describe?.(this, args) ?? {});
    if (!shared) runner?.begin(call.id, "pw:api", `${as[0].toLowerCase()}${as.slice(1)}.${name}`, params2, stack, parent);
    const title = name === "_expect" ? void 0 : name === "setChecked" ? args[0] ? "Check" : "Uncheck" : titles[method];
    const ready2 = call.begin(as, method === "check" && !args[0] ? "uncheck" : method, params2, stack, startTime, shared ? shared.title : title, shared ? void 0 : parent);
    const work = () => scope.run({ ...here2, call }, () => plain2.apply(this, args));
    const run3 = async () => {
      let value2;
      const finish = async (error) => {
        if (shared) shared.ended = now();
        else runner?.end(call.id, error);
        await call.end(error);
      };
      try {
        value2 = await (kind2 === "act" ? ready2.then(work) : work());
      } catch (error) {
        await finish(error);
        throw error;
      }
      const refused = name === "_expect" && value2.failed;
      if (refused) {
        for (const line of String(value2.log ?? "").split("\n")) if (line) call.log(line);
      }
      await finish(refused && !shared ? new Error(`expect(locator) failed: ${value2.log || value2.failed}`) : void 0);
      return value2;
    };
    return run3();
  };
}
function watchCalls() {
  if (ready) return;
  ready = true;
  for (const proto of [Page.prototype, BrowserContext.prototype]) {
    const { close } = proto;
    proto.close = async function(...args) {
      await recorderOf(this instanceof Page ? this.context() : this)?.settle();
      return close.apply(this, args);
    };
  }
  for (const [proto, as, list3] of rows) for (const row of list3) wrap(proto, as, row);
  const locator = Locator.prototype;
  const { must } = locator;
  if (must) locator.must = async function(...args) {
    const answer = await must.apply(this, args);
    const call = scope.getStore()?.call;
    if (call && !call.over && typeof answer?.done?.text === "string") call.log(`found ${answer.done.text}`);
    return answer;
  };
  const page = Page.prototype;
  for (const [name, tell] of [["consoleMessage", "console"], ["pageError", "pageError"], ["dialogOpened", "dialog"]]) {
    const plain2 = page[name];
    page[name] = function(info) {
      recorderOf(this.context())?.[tell](this, info);
      return plain2.call(this, info);
    };
  }
  for (const [name, mark] of [["fulfill", "_wasFulfilled"], ["abort", "_wasAborted"], ["continue", "_wasContinued"]]) {
    const route = Route.prototype;
    const plain2 = route[name];
    route[name] = function(...args) {
      routed.set(this._request, mark);
      return plain2.apply(this, args);
    };
  }
  const { fetch: fetch2 } = APIRequestContext.prototype;
  APIRequestContext.prototype.fetch = async function(target, more = {}) {
    const here2 = scope.getStore();
    const context = this._browser?.host;
    const recorder = recorderOf(context);
    const { runner } = active;
    const stack = here2?.quiet || here2?.call && !here2.call.over || !(recorder ?? runner) ? [] : callStack();
    if (!stack.length) return fetch2.call(this, target, more);
    const id = nextId();
    const at = now();
    const method = (more.method ?? (typeof target === "string" ? "GET" : target.method())).toUpperCase();
    const address = typeof target === "string" ? target : target.url();
    const params2 = { url: address, method };
    const step = runner && (here2?.runner === runner ? here2.step : void 0) || runner?.step;
    const parent = recorder ? recorder.under(step?.id) : step?.id;
    runner?.begin(id, "pw:api", recorder ? method : `${method} ${address}`, params2, stack, parent);
    void recorder?.begin({ id, class: "APIRequestContext", method: "fetch", params: params2, stack, parent }, at, false);
    const done = (response, error) => {
      if (context && recorder) Network.of(context).api(method, address, more, wallTime(at), response, now() - at, error);
      else runner?.api(method, address, more, wallTime(at), response, now() - at, error);
      void recorder?.end(id, void 0, false, void 0, error);
      runner?.end(id, error);
    };
    try {
      const response = await fetch2.call(this, target, more);
      done(response);
      return response;
    } catch (error) {
      done(void 0, error);
      throw error;
    }
  };
}
var text, quoted, role, nested, chain, selectorOf, scope, active, recorderOf, quietly, text2, on, options, files, url, rows, pageOf, Call, tidy, titles, ready;
var init_chunk_UZ7YLVH2 = __esm({
  "dist/chunk-UZ7YLVH2.js"() {
    "use strict";
    init_chunk_NUXUPAHZ();
    init_chunk_626YIAJW();
    init_chunk_EA7TVCUZ();
    text = (match) => "source" in match ? `/${match.source}/${match.flags}` : `${JSON.stringify(match.text)}${match.exact ? "s" : "i"}`;
    quoted = (match) => "source" in match ? text(match).replace(/>>/g, "\\>\\>") : `"${match.text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"${match.exact ? "s" : "i"}`;
    role = (name, query2) => `internal:role=${name}${Object.entries(query2).filter(([, value2]) => value2 !== void 0).map(([key, value2]) => `[${key === "includeHidden" ? "include-hidden" : key}=${typeof value2 === "object" ? quoted(value2) : value2}]`).join("")}`;
    nested = (steps) => JSON.stringify(chain(steps));
    chain = (steps) => steps.map(one).join(" >> ");
    selectorOf = (locator) => `${[...locator._path, locator._steps].map(chain).join(" >> internal:control=enter-frame >> ")} >> internal:describe=${JSON.stringify(String(locator))}`;
    scope = new AsyncLocalStorage();
    active = { contexts: /* @__PURE__ */ new WeakMap() };
    recorderOf = (context) => context && (active.contexts.get(context) ?? active.runner?.recorder(context));
    quietly = (work) => scope.run({ quiet: true }, work);
    text2 = (fn) => String(fn).slice(0, 2e4);
    on = (more = () => ({})) => (self, args) => ({ selector: selectorOf(self), ...more(args) });
    options = (at) => on((args) => args[at] ?? {});
    files = (given2) => [given2].flat().map((file) => typeof file === "string" ? file : file?.name);
    url = (self, args) => ({ url: typeof args[0] === "string" ? (self._page ?? self)._resolve(args[0]) : String(args[0]) });
    rows = [
      [Locator.prototype, "Frame", [
        ...["click", "dblclick", "hover", "tap"].map((name) => [name, name, "act", options(0)]),
        ["setChecked", "check", "act", (self, args) => ({ selector: selectorOf(self), checked: args[0], ...args[1] })],
        ["fill", "fill", "act", on(([value2, more]) => ({ value: value2, ...more }))],
        ["clear", "fill", "act", on(() => ({ value: "" }))],
        ["press", "press", "act", on(([key, more]) => ({ key, ...more }))],
        ["pressSequentially", "type", "act", on(([value2, more]) => ({ text: value2, ...more }))],
        ["focus", "focus", "act", options(0)],
        ["blur", "blur", "act", options(0)],
        ["selectText", "selectText", "act", options(0)],
        ["scrollIntoViewIfNeeded", "scrollIntoViewIfNeeded", "act", options(0)],
        ["selectOption", "selectOption", "act", on(([values]) => ({ options: [values].flat() }))],
        ["setInputFiles", "setInputFiles", "act", on(([given2]) => ({ localPaths: files(given2) }))],
        ["dispatchEvent", "dispatchEvent", "act", on(([type]) => ({ type }))],
        ["drop", "drop", "act", on()],
        ["dragTo", "dragAndDrop", "act", (self, [target]) => ({ source: selectorOf(self), target: selectorOf(target) })],
        ...["textContent", "innerText", "innerHTML", "inputValue", "isEnabled", "isDisabled", "isEditable", "isChecked", "isVisible", "isHidden", "ariaSnapshot"].map((name) => [name, name, "look", options(0)]),
        ["getAttribute", "getAttribute", "look", on(([name]) => ({ name }))],
        ["count", "queryCount", "look", on()],
        ["boundingBox", "boundingBox", "look", on()],
        ["allTextContents", "allTextContents", "look", on()],
        ["allInnerTexts", "allInnerTexts", "look", on()],
        ["evaluate", "evalOnSelector", "look", on(([fn]) => ({ expression: text2(fn) }))],
        ["evaluateAll", "evalOnSelectorAll", "look", on(([fn]) => ({ expression: text2(fn) }))],
        ["waitFor", "waitForSelector", "look", on(([more]) => ({ state: "visible", ...more }))],
        ["screenshot", "screenshot", "look", on(([more]) => ({ path: more?.path }))],
        ["_expect", "expect", "look", on(([query2, timeout]) => ({ expression: query2.kind, isNot: query2.isNot, expected: query2.expected, timeout }))]
      ]],
      [Frame.prototype, "Frame", [
        ["goto", "goto", "act", (self, args) => ({ ...url(self, args), waitUntil: args[1]?.waitUntil ?? "load", timeout: args[1]?.timeout })],
        ["setContent", "setContent", "act", (_, [html]) => ({ html: text2(html) })],
        ["evaluate", "evaluateExpression", "look", (_, [fn]) => ({ expression: text2(fn) })],
        ["evaluateHandle", "evaluateExpressionHandle", "look", (_, [fn]) => ({ expression: text2(fn) })],
        ["addScriptTag", "addScriptTag", "look", (_, [tag]) => ({ url: tag?.url ?? tag?.path })],
        ["addStyleTag", "addStyleTag", "look", (_, [tag]) => ({ url: tag?.url ?? tag?.path })],
        ["waitForFunction", "waitForFunction", "look", (_, [fn]) => ({ expression: text2(fn) })],
        ["waitForLoadState", "waitForLoadState", "look", (_, [state2 = "load"]) => ({ state: state2 })],
        ["waitForURL", "waitForURL", "look", url],
        ["waitForNavigation", "waitForNavigation", "look"],
        ["waitForTimeout", "waitForTimeout", "look", (_, [waitTimeout]) => ({ waitTimeout })],
        ["title", "title", "plain"],
        ["content", "content", "look"]
      ]],
      [Page.prototype, "Page", [
        ["reload", "reload", "act"],
        ["goBack", "goBack", "act"],
        ["goForward", "goForward", "act"],
        ["screenshot", "screenshot", "look", (_, [more]) => ({ type: more?.type ?? "png", fullPage: Boolean(more?.fullPage), path: more?.path })],
        ["setViewportSize", "setViewportSize", "act", (_, [viewportSize]) => ({ viewportSize })],
        ["emulateMedia", "emulateMedia", "act", (_, [media]) => ({ ...media })],
        ["waitForTimeout", "waitForTimeout", "look", (_, [waitTimeout]) => ({ waitTimeout })],
        ["waitForEvent", "waitForEvent", "look", (_, [name]) => ({ event: name })],
        ["waitForRequest", "waitForRequest", "look", url],
        ["waitForResponse", "waitForResponse", "look", url],
        ["ariaSnapshot", "ariaSnapshot", "look"],
        ["pdf", "pdf", "plain"],
        ["close", "close", "plain"],
        ["bringToFront", "bringToFront", "plain"],
        ["addInitScript", "addInitScript", "plain"],
        ["exposeBinding", "exposeBinding", "plain", (_, [name]) => ({ name })],
        ["route", "setNetworkInterceptionPatterns", "plain", url],
        ["setExtraHTTPHeaders", "setExtraHTTPHeaders", "plain"],
        ["settled", "settled", "look"],
        ["track", "track", "look"],
        ["film", "film", "look"]
      ]],
      [Keyboard.prototype, "Page", [
        ["down", "keyboardDown", "act", (_, [key]) => ({ key })],
        ["up", "keyboardUp", "act", (_, [key]) => ({ key })],
        ["press", "keyboardPress", "act", (_, [key]) => ({ key })],
        ["type", "keyboardType", "act", (_, [value2]) => ({ text: value2 })],
        ["insertText", "keyboardInsertText", "act", (_, [value2]) => ({ text: value2 })]
      ]],
      [Mouse.prototype, "Page", [
        ["move", "mouseMove", "act", (_, [x, y]) => ({ x, y })],
        ["down", "mouseDown", "act", (_, [more]) => ({ button: "left", ...more })],
        ["up", "mouseUp", "act", (_, [more]) => ({ button: "left", ...more })],
        ["click", "mouseClick", "act", (_, [x, y, more]) => ({ x, y, ...more })],
        ["dblclick", "mouseClick", "act", (_, [x, y, more]) => ({ x, y, clickCount: 2, ...more })],
        ["wheel", "mouseWheel", "act", (_, [deltaX, deltaY]) => ({ deltaX, deltaY })]
      ]],
      [Touchscreen.prototype, "Page", [["tap", "touchscreenTap", "act", (_, [x, y]) => ({ x, y })]]],
      [JSHandle.prototype, "JSHandle", [["evaluate", "evaluateExpression", "look", (_, [fn]) => ({ expression: text2(fn) })], ["evaluateHandle", "evaluateExpressionHandle", "look", (_, [fn]) => ({ expression: text2(fn) })]]],
      [BrowserContext.prototype, "BrowserContext", [
        ["newPage", "newPage", "plain"],
        ["close", "close", "plain"],
        ["addCookies", "addCookies", "plain"],
        ["clearCookies", "clearCookies", "plain"],
        ["cookies", "cookies", "plain"],
        ["storageState", "storageState", "plain"],
        ["addInitScript", "addInitScript", "plain"],
        ["exposeBinding", "exposeBinding", "plain", (_, [name]) => ({ name })],
        ["grantPermissions", "grantPermissions", "plain", (_, [permissions]) => ({ permissions })],
        ["setGeolocation", "setGeolocation", "plain"],
        ["setOffline", "setOffline", "plain", (_, [offline]) => ({ offline })],
        ["route", "setNetworkInterceptionPatterns", "plain", (_, [match]) => ({ url: String(match) })],
        ["waitForEvent", "waitForEvent", "plain", (_, [name]) => ({ event: name })]
      ]]
    ];
    pageOf = (self) => self instanceof Page ? self : self instanceof Locator ? self.page() : self instanceof Frame ? self._page : self instanceof JSHandle ? pageOf(self["realm"]) : self instanceof BrowserContext ? void 0 : self.page;
    Call = class {
      constructor(recorder, kind2, self, id) {
        this.recorder = recorder;
        this.kind = kind2;
        this.id = id;
        this.page = pageOf(self);
        if (self instanceof Locator) this.target = self;
        this.aiming = kind2 === "act" && Boolean(this.target);
      }
      recorder;
      kind;
      id;
      over = false;
      /** The call that moves the pointer for this one is where the click lands. */
      aiming;
      target;
      page;
      log(message) {
        this.recorder.log(this.id, message);
      }
      async aim(x, y) {
        this.aiming = false;
        this.log(`pointer goes to ${Math.round(x * 10) / 10}, ${Math.round(y * 10) / 10}`);
        await this.recorder.input(this.id, this.page, { x, y }, true, this.target);
      }
      begin(as, method, params2, stack, startTime, title, parent) {
        const began = this.recorder.begin({ id: this.id, class: as, method, title, params: params2, stack, page: this.page, parent }, startTime, this.kind === "act", this.target);
        if (this.target) this.log(`waiting for ${this.target}`);
        return began;
      }
      async end(error) {
        this.over = true;
        const [, lines] = String(error?.message ?? "").split(/\nCall log:\n/);
        for (const line of lines?.split("\n") ?? []) {
          const said4 = line.replace(/^\s*- /, "");
          if (said4 && !said4.startsWith("waiting for ")) this.log(said4);
        }
        await this.recorder.end(this.id, this.page, this.kind !== "plain", this.target, error);
      }
    };
    tidy = (params2) => {
      try {
        return JSON.parse(JSON.stringify(params2, (_, value2) => typeof value2 === "function" ? text2(value2) : value2 instanceof RegExp ? String(value2) : typeof value2 === "bigint" ? String(value2) : value2));
      } catch {
        return {};
      }
    };
    titles = {
      selectText: "Select text",
      scrollIntoViewIfNeeded: "Scroll into view",
      boundingBox: "Get bounding box",
      allTextContents: "Get all text contents",
      allInnerTexts: "Get all inner texts",
      waitForLoadState: 'Wait for load state "{state}"',
      waitForURL: 'Wait for URL "{url}"',
      waitForNavigation: "Wait for navigation",
      waitForEvent: 'Wait for event "{event}"',
      waitForRequest: 'Wait for request "{url}"',
      waitForResponse: 'Wait for response "{url}"',
      settled: "Wait until settled",
      track: "Track motion",
      film: "Film"
    };
    ready = false;
  }
});

// dist/chunk-LDMKVNBQ.js
var chunk_LDMKVNBQ_exports = {};
__export(chunk_LDMKVNBQ_exports, {
  active: () => active,
  quietly: () => quietly,
  scope: () => scope,
  watchCalls: () => watchCalls
});
var init_chunk_LDMKVNBQ = __esm({
  "dist/chunk-LDMKVNBQ.js"() {
    "use strict";
    init_chunk_UZ7YLVH2();
    init_chunk_NUXUPAHZ();
    init_chunk_6XEKRNGT();
    init_chunk_UIIZUMK4();
    init_chunk_626YIAJW();
    init_chunk_VARGA2JN();
    init_chunk_EA7TVCUZ();
    init_chunk_FUWCUPBL();
  }
});

// dist/chunk-MIGWKRLD.js
var chunk_MIGWKRLD_exports = {};
__export(chunk_MIGWKRLD_exports, {
  Bundle: () => Bundle,
  VERSION: () => VERSION,
  callStack: () => callStack,
  fromWall: () => fromWall,
  idOf: () => idOf,
  nextId: () => nextId,
  now: () => now,
  sha1: () => sha1,
  stackOf: () => stackOf,
  wallTime: () => wallTime
});
var init_chunk_MIGWKRLD = __esm({
  "dist/chunk-MIGWKRLD.js"() {
    "use strict";
    init_chunk_EA7TVCUZ();
    init_chunk_FUWCUPBL();
  }
});

// dist/chunk-T4KKKA5M.js
var chunk_T4KKKA5M_exports = {};
__export(chunk_T4KKKA5M_exports, {
  Recorder: () => Recorder,
  errorOf: () => errorOf,
  heading: () => heading
});
var init_chunk_T4KKKA5M = __esm({
  "dist/chunk-T4KKKA5M.js"() {
    "use strict";
    init_chunk_626YIAJW();
    init_chunk_VARGA2JN();
    init_chunk_EA7TVCUZ();
    init_chunk_FUWCUPBL();
  }
});

// dist/chunk-NUXUPAHZ.js
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { STATUS_CODES } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect as secure } from "node:tls";
import { brotliDecompressSync, gunzipSync, inflateRawSync as inflateRawSync2, inflateSync } from "node:zlib";
import { resolve as resolvePath } from "node:path";
import { mkdtemp, writeFile as writeFile2 } from "node:fs/promises";
import { join as join2 } from "node:path";
import { spawn as spawn2 } from "node:child_process";
import { copyFile, mkdir as mkdir2, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join as join22 } from "node:path";
import { spawn as spawn22 } from "node:child_process";
import { mkdir as mkdir3, rename, rm as rm2 } from "node:fs/promises";
import { dirname as dirname2 } from "node:path";
import { once } from "node:events";
import { mkdir as mkdir4, writeFile as writeFile3 } from "node:fs/promises";
import { dirname as dirname3 } from "node:path";
import { mkdtemp as mkdtemp2, readFile as readFile3, rm as rm3, writeFile as writeFile5, mkdir as mkdir6, copyFile as copyFile2 } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { dirname as dirname5, join as join4 } from "node:path";
import { createHash as createHash2 } from "node:crypto";
import { mkdir as mkdir5, readFile as readFile2, writeFile as writeFile4 } from "node:fs/promises";
import { dirname as dirname4, join as join3, relative as relative2, resolve } from "node:path";
import { crc32 as crc322, deflateRawSync as deflateRawSync2, inflateRawSync as inflateRawSync22 } from "node:zlib";
function tunnel(url2, proxy, headers, signal) {
  return new Promise((resolve22, reject) => {
    const host = `${url2.hostname}:${url2.port || 443}`;
    const ask = (proxy.protocol === "https:" ? httpsRequest : httpRequest)({ host: proxy.hostname, port: proxy.port || (proxy.protocol === "https:" ? 443 : 80), method: "CONNECT", path: host, headers: { host, ...headers }, signal });
    ask.on("connect", ({ statusCode }, socket) => {
      if (statusCode === 200) resolve22(socket);
      else {
        socket.destroy();
        reject(new Error(`The proxy answered ${statusCode} for ${host}`));
      }
    });
    ask.on("error", reject);
    ask.end();
  });
}
function certificateOf(socket) {
  if (!("getPeerCertificate" in socket)) return;
  const { subject, issuer, valid_from: from, valid_to: to } = socket.getPeerCertificate();
  const one22 = (name) => Array.isArray(name) ? name[0] : name;
  return { protocol: socket.getProtocol() ?? void 0, subjectName: one22(subject?.CN), issuer: one22(issuer?.CN), ...from && { validFrom: Date.parse(from) / 1e3 }, ...to && { validTo: Date.parse(to) / 1e3 } };
}
function unpackBody(raw, encoding) {
  if (!raw.length) return raw;
  if (encoding === "gzip" || encoding === "x-gzip") return gunzipSync(raw);
  if (encoding === "br") return brotliDecompressSync(raw);
  if (encoding === "deflate") return (raw[0] & 15) === 8 ? inflateSync(raw) : inflateRawSync2(raw);
  return raw;
}
async function send(url2, { method, headers, body, insecure, proxy, identity, signal }) {
  const began = performance.now();
  const at = () => Math.round((performance.now() - began) * 1e3) / 1e3;
  const timing = { startTime: Date.now(), domainLookupStart: -1, domainLookupEnd: -1, connectStart: -1, secureConnectionStart: -1, connectEnd: -1, requestStart: -1, responseStart: -1, responseEnd: -1 };
  const encrypted = url2.protocol === "https:";
  const through = proxy && !passes(url2.hostname, proxy.bypass) ? new URL(/^[a-z\d]+:\/\//i.test(proxy.server) ? proxy.server : `http://${proxy.server}`) : void 0;
  if (through && !/^https?:$/.test(through.protocol)) throw new Error(`Requests from a test can go through an http or https proxy, and ${proxy.server} is neither`);
  const trust = { ...insecure && { rejectUnauthorized: false }, ...identity };
  const line = through && encrypted ? await tunnel(url2, through, login(proxy), signal) : void 0;
  return new Promise((resolve22, reject) => {
    const answer = (response) => {
      timing.responseStart = at();
      const { socket } = response;
      const address = socket.remoteAddress ? { ipAddress: socket.remoteAddress, port: socket.remotePort } : void 0;
      const certificate = encrypted ? certificateOf(socket) : void 0;
      const parts = [];
      response.on("data", (part) => parts.push(part));
      response.on("error", reject);
      response.on("end", () => {
        timing.responseEnd = at();
        const raw = Buffer.concat(parts);
        const pairs2 = [];
        for (let i = 0; i < response.rawHeaders.length; i += 2) pairs2.push({ name: response.rawHeaders[i], value: response.rawHeaders[i + 1] });
        try {
          resolve22({ status: response.statusCode, statusText: response.statusMessage ?? "", version: `HTTP/${response.httpVersion}`, headers: pairs2, body: unpackBody(raw, response.headers["content-encoding"]), size: raw.length, address, certificate, timing });
        } catch (error) {
          reject(error);
        }
      });
    };
    let request2;
    if (line) request2 = httpsRequest(url2, { method, headers, signal, agent: false, createConnection: () => secure({ socket: line, servername: url2.hostname, ...trust }) }, answer);
    else if (through) request2 = (through.protocol === "https:" ? httpsRequest : httpRequest)({ host: through.hostname, port: through.port || (through.protocol === "https:" ? 443 : 80), method, path: url2.href, headers: { host: url2.host, ...headers, ...login(proxy) }, signal }, answer);
    else request2 = (encrypted ? httpsRequest : httpRequest)(url2, { method, headers, signal, ...trust }, answer);
    request2.on("socket", (socket) => {
      const ready2 = () => {
        timing.requestStart = at();
      };
      if (!socket.connecting) return ready2();
      timing.connectStart = 0;
      socket.once("lookup", () => {
        timing.domainLookupStart = 0;
        timing.domainLookupEnd = timing.connectStart = at();
      });
      socket.once("connect", () => {
        timing.connectEnd = at();
        if (encrypted) timing.secureConnectionStart = timing.connectEnd;
        else ready2();
      });
      socket.once("secureConnect", () => {
        timing.connectEnd = at();
        ready2();
      });
    });
    request2.on("error", reject);
    if (body) request2.write(body);
    request2.end();
  });
}
async function stopRoutes(list3, behavior) {
  const gone4 = list3.splice(0);
  if (behavior === "ignoreErrors") for (const entry of gone4) entry.quiet = true;
  return () => behavior === "wait" ? Promise.allSettled(gone4.flatMap((entry) => [...entry.busy])).then(() => {
  }) : Promise.resolve();
}
async function runRoutes(route, request2, entries, baseURL) {
  for (const list3 of entries) {
    for (const entry of [...list3].reverse()) {
      if (!list3.includes(entry) || !urlMatches(baseURL, request2.url(), entry.match)) continue;
      if (--entry.left <= 0) list3.splice(list3.indexOf(entry), 1);
      const outcome = await new Promise((resolve22, reject) => {
        route._handled = resolve22;
        const call = Promise.resolve().then(() => entry.handler(route, request2));
        entry.busy.add(call);
        call.then(() => {
        }, (error) => {
          if (entry.quiet) resolve22("fallback");
          else reject(error);
        }).finally(() => entry.busy.delete(call));
      });
      if (outcome === "done") return true;
    }
  }
  return false;
}
function parseCookie(line, url2) {
  const [pair = "", ...attributes] = line.split(";").map((part) => part.trim());
  const at = pair.indexOf("=");
  const slash = url2.pathname.lastIndexOf("/");
  const cookie = { name: pair.slice(0, at), value: pair.slice(at + 1), domain: url2.hostname, path: slash > 0 ? url2.pathname.slice(0, slash) : "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" };
  for (const attribute of attributes) {
    const [name = "", value2 = ""] = attribute.split(/=(.*)/s);
    switch (name.toLowerCase()) {
      case "domain":
        if (value2) cookie.domain = value2.startsWith(".") ? value2 : `.${value2}`;
        break;
      case "path":
        if (value2.startsWith("/")) cookie.path = value2;
        break;
      case "expires":
        if (cookie.expires === -1 && !Number.isNaN(Date.parse(value2))) cookie.expires = Date.parse(value2) / 1e3;
        break;
      case "max-age":
        cookie.expires = Number(value2) > 0 ? Date.now() / 1e3 + Number(value2) : 0;
        break;
      case "httponly":
        cookie.httpOnly = true;
        break;
      case "secure":
        cookie.secure = true;
        break;
      case "samesite":
        cookie.sameSite = value2[0].toUpperCase() + value2.slice(1).toLowerCase();
        break;
    }
  }
  return cookie;
}
function refuse(call, places, args) {
  for (const place2 in places) {
    const bag = args[Number(place2)];
    if (!isBag(bag)) continue;
    const unknown = places[place2].filter((name) => asks(bag[name]));
    if (unknown.length) throw new Error(`${call}: Bonker does not have the option${unknown.length > 1 ? "s" : ""} ${unknown.map((name) => `"${name}"`).join(", ")} yet`);
  }
}
function registerEngine(name, source) {
  if (!/^[\w-]+$/.test(name)) throw new Error("Selector engine name may only contain [a-zA-Z0-9_] characters");
  if (ownNames.includes(name)) throw new Error(`"${name}" is a predefined selector engine`);
  if (customEngines.has(name)) throw new Error(`"${name}" selector engine has been already registered`);
  customEngines.set(name, source);
}
function parseSelector(selector) {
  const known22 = parsed.get(selector);
  if (known22) return known22;
  const path = [];
  let steps = [];
  let capture;
  for (const part of splitChain(selector)) {
    const match = /^\*?([\w:+-]+)\s*=(.*)$/s.exec(part);
    if (match && part.startsWith("*")) {
      if (capture !== void 0) throw new Error("Only one of the selectors can capture using * modifier");
      capture = steps.length + 1;
    }
    const [engine, body] = match && !part.startsWith("[") ? [match[1], match[2]] : ["", part];
    if (engine === "text") steps.push({ text: textBody(body), own: true });
    else if (engine === "xpath" || !engine && /^(\(*\/\/|\.\.)/.test(part)) steps.push({ xpath: body });
    else if (!engine && /^(["']).*\1$/s.test(part)) steps.push({ text: textBody(part), own: true });
    else if (engine === "aria-ref") steps.push({ ref: body });
    else if (engine === "nth") steps.push({ nth: Number(body) });
    else if (engine === "visible") steps.push({ visible: body === "true" });
    else if (engine === "id") steps.push({ css: `[id=${JSON.stringify(body)}]` });
    else if (/^data-(testid|test-id|test)$/.test(engine)) steps.push({ css: `[${engine}=${JSON.stringify(body)}]` });
    else if (engine === "internal:control" && body === "enter-frame") {
      if (capture !== void 0) throw new Error("Can not capture the selector before diving into the frame. Only use * after the last frame has been selected");
      path.push(steps);
      steps = [];
    } else if (engine === "role") {
      const role2 = /^\w+/.exec(body)?.[0] ?? "";
      const query2 = {};
      for (const attribute of body.slice(role2.length).matchAll(/\[\s*([\w-]+)\s*(?:=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/(?:[^/\\]|\\.)*\/\w*|[\w-]+)\s*([is]?)\s*)?\]/g)) {
        const [, name = "", raw = "true", flag2] = attribute;
        const value2 = /^["'/]/.test(raw) ? textBody(raw) : raw === "true" ? true : raw === "false" ? false : Number.isNaN(Number(raw)) ? raw : Number(raw);
        const key = name === "include-hidden" ? "includeHidden" : name;
        query2[key] = typeof value2 === "object" && "text" in value2 ? { ...value2, exact: flag2 !== "i" } : value2;
      }
      steps.push({ role: role2, query: query2 });
    } else if (customEngines.has(engine)) steps.push({ custom: engine, body });
    else if (engine && engine !== "css" && engine !== "css:light") throw new Error(`Unknown engine "${engine}" while parsing selector ${selector}`);
    else steps.push({ css: engine === "css:light" ? `:light(${body})` : engine ? body : part });
  }
  if (capture !== void 0 && capture < steps.length) steps.push({ has: steps.splice(capture) });
  const out = { path, steps };
  parsed.set(selector, out);
  return out;
}
function visibly(steps, ending) {
  const out = [];
  const add = () => {
    const last = out.findLast((step) => !("nth" in step));
    if (last && !("visible" in last)) out.push({ visible: true });
  };
  for (const step of steps) {
    if ("nth" in step) add();
    if ("has" in step) out.push({ has: visibly(step.has, false) });
    else if ("hasNot" in step) out.push({ hasNot: visibly(step.hasNot, false) });
    else if ("and" in step) out.push({ and: visibly(step.and, false) });
    else if ("or" in step) out.push({ or: visibly(step.or, false) });
    else if ("inside" in step) out.push({ inside: visibly(step.inside, false) });
    else out.push(step);
  }
  if (ending) add();
  return out;
}
async function setFiles(target, files2) {
  const list3 = Array.isArray(files2) ? files2 : [files2];
  const paths = [];
  let folder;
  for (const [index, file] of list3.entries()) {
    if (typeof file === "string") {
      paths.push(resolvePath(file));
      continue;
    }
    folder ??= scratch("files");
    const path = join2(await mkdtemp(join2(folder, `${index}-`)), file.name);
    await writeFile2(path, file.buffer);
    paths.push(path);
  }
  if (!paths.length) {
    await target.evaluate((node) => {
      node.value = "";
      node.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return;
  }
  const multiple = await target.evaluate((node) => {
    if (node?.nodeName !== "INPUT" || node.type !== "file") throw new Error("Node is not an HTMLInputElement of type file");
    return node.multiple || node.webkitdirectory;
  });
  if (paths.length > 1 && !multiple) throw new Error("Non-multiple file input can only accept single file");
  await target._frame._page.driver.setFiles(target._objectId, paths);
  if (target._frame._page.context().browser()?.browserType().name() === "webkit") await target.evaluate((node) => {
    node.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function one2(found, selector, strict) {
  if (strict && found.length > 1) throw new Error(`strict mode violation: locator(${quote(selector)}) resolved to ${found.length} elements`);
  return found[0] ?? null;
}
function unwrap(value2) {
  if (value2.e) {
    const { name, message, stack } = value2.e;
    const error = new Error(message);
    error.name = name;
    error.pageStack = stack;
    throw error;
  }
  return unpack(value2.v);
}
function usedRanges(rules) {
  const edges = [...new Set(rules.flatMap(({ startOffset, endOffset }) => [startOffset, endOffset]))].sort((a, b) => a - b);
  const ranges = [];
  for (const [index, start2] of edges.slice(0, -1).entries()) {
    const end = edges[index + 1];
    const [inner] = rules.filter(({ startOffset, endOffset }) => startOffset <= start2 && endOffset >= end).sort((a, b) => a.endOffset - a.startOffset - (b.endOffset - b.startOffset));
    if (!inner?.used) continue;
    const last = ranges.at(-1);
    if (last && last.end === start2) last.end = end;
    else ranges.push({ start: start2, end });
  }
  return ranges;
}
function bezier(x1, y1, x2, y2) {
  const at = (a, b, s) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      if (at(x1, x2, middle) < x) low = middle;
      else high = middle;
    }
    return at(y1, y2, (low + high) / 2);
  };
}
function spring(stiffness, damping, velocity = 0) {
  const natural = Math.sqrt(stiffness);
  const ratio = damping / (2 * natural);
  return (t) => {
    if (ratio < 1) {
      const wave2 = natural * Math.sqrt(1 - ratio * ratio);
      return 1 - Math.exp(-ratio * natural * t) * ((ratio * natural - velocity) / wave2 * Math.sin(wave2 * t) + Math.cos(wave2 * t));
    }
    if (ratio === 1) return 1 - Math.exp(-natural * t) * (1 + (natural - velocity) * t);
    const wave = natural * Math.sqrt(ratio * ratio - 1);
    return 1 - Math.exp(-ratio * natural * t) * ((ratio * natural - velocity) / wave * Math.sinh(Math.min(wave * t, 300)) + Math.cosh(Math.min(wave * t, 300)));
  };
}
function minimise(cost, start2, step, rounds = 220) {
  let points = [start2, ...start2.map((_, i) => start2.map((value2, j) => value2 + (i === j ? step[i] : 0)))].map((v) => ({ v, c: cost(v) }));
  for (let round2 = 0; round2 < rounds; round2++) {
    points.sort((a, b) => a.c - b.c);
    const worst = points.at(-1);
    const middle = start2.map((_, i) => points.slice(0, -1).reduce((sum, point) => sum + point.v[i], 0) / (points.length - 1));
    const move = (k) => {
      const v = middle.map((value2, i) => value2 + k * (worst.v[i] - value2));
      return { v, c: cost(v) };
    };
    const flip = move(-1);
    if (flip.c < points[0].c) {
      const far = move(-2);
      points[points.length - 1] = far.c < flip.c ? far : flip;
    } else if (flip.c < points.at(-2).c) points[points.length - 1] = flip;
    else {
      const near = move(0.5);
      if (near.c < worst.c) points[points.length - 1] = near;
      else points = points.map((point) => {
        const v = point.v.map((value2, i) => points[0].v[i] + (value2 - points[0].v[i]) / 2);
        return { v, c: cost(v) };
      });
    }
  }
  points.sort((a, b) => a.c - b.c);
  return points[0];
}
function nameCurve(points, seen) {
  const overshoot = Math.max(0, ...points.map(({ p }) => p - 1));
  const off = (curve2) => Math.sqrt(points.reduce((sum, { t, p }) => sum + (curve2(t) - p) ** 2, 0) / points.length);
  const clamp = (value2) => Math.min(1, Math.max(0, value2));
  const length = (value2) => Math.min(seen * 1.6, Math.max(seen * 0.95, value2));
  const whole = (value2) => Math.abs(value2 - Math.round(value2 / 10) * 10) < 1.5 ? Math.round(value2 / 10) * 10 : Math.round(value2);
  const plain2 = [["linear", clamp], ...Object.entries(known2).map(([name, args]) => [name, bezier(...args)])];
  for (const [name, curve2] of plain2) {
    const best = minimise(([d2]) => off((t) => curve2(t / length(d2))), [seen], [seen * 0.08], 40);
    if (best.c < 4e-3) return { kind: name === "linear" ? "linear" : "bezier", css: name, error: best.c, overshoot, duration: whole(length(best.v[0])) };
  }
  const starts = [[0.2, 0.8, 0.2, 1], [0.42, 0, 0.58, 1], [0.6, 0, 0.9, 0.4], [0.3, 1.4, 0.6, 1]];
  const shaped = ([a2, b2, c2, d2], l2) => {
    const shape = bezier(clamp(a2), b2, clamp(c2), d2);
    return off((t) => shape(t / l2));
  };
  const lengths = Array.from({ length: 14 }, (_, i) => seen * (0.97 + i * 0.045));
  const rough = starts.map((start2) => ({ l: seen, ...minimise((v) => shaped(v, seen), start2, [0.15, 0.15, -0.15, -0.15], 60) })).sort((x, y) => x.c - y.c)[0];
  const near = lengths.map((l2) => ({ l: l2, ...minimise((v) => shaped(v, l2), rough.v, [0.1, 0.1, -0.1, -0.1], 90) })).sort((x, y) => x.c - y.c)[0];
  const fine = Array.from({ length: 9 }, (_, i) => near.l + (i - 4) * seen * 0.011).map((l2) => ({ l: l2, ...minimise((v) => shaped(v, l2), near.v, [0.04, 0.04, -0.04, -0.04], 90) })).sort((x, y) => x.c - y.c)[0];
  const curve = minimise((v) => shaped(v, length(v[4])), [...fine.v, fine.l], [0.01, 0.01, -0.01, -0.01, seen * 5e-3], 300);
  const fit = [[170, 26], [400, 30], [900, 40], [120, 10]].map((start2) => minimise(([k, c2]) => k <= 1 || c2 <= 0.1 ? 1e3 : off((t) => spring(k, c2)(t / 1e3)), start2, [start2[0] * 0.4, start2[1] * 0.4])).sort((a2, b2) => a2.c - b2.c)[0];
  if (fit.c < 0.012 && fit.c < curve.c * 0.6) {
    const [stiffness, damping] = fit.v;
    return { kind: "spring", css: `spring (stiffness ${Math.round(stiffness)}, damping ${round(damping, 1)})`, error: fit.c, overshoot, spring: { stiffness, damping, mass: 1 }, duration: Math.round(seen) };
  }
  const tidy2 = curve.v.slice(0, 4).map((value2, i) => Math.abs(value2 - 1) < 0.03 ? 1 : Math.abs(value2) < 0.01 ? 0 : i % 2 ? value2 : clamp(value2));
  const snapped = minimise(([a2, c2, l2]) => shaped([a2, tidy2[1], c2, tidy2[3]], length(l2)), [tidy2[0], tidy2[2], curve.v[4]], [0.01, 0.01, -seen * 0.02], 120);
  const [a, b, c, d, l] = snapped.c < curve.c + 8e-4 ? [snapped.v[0], tidy2[1], snapped.v[1], tidy2[3], snapped.v[2]] : curve.v;
  return { kind: "bezier", css: `cubic-bezier(${[clamp(a), b, clamp(c), d].map((value2) => round(value2)).join(", ")})`, error: curve.c, overshoot, duration: whole(length(l)) };
}
async function armMotion(page) {
  const source = `${Clock.source};window.__bonkerClock.listen()`;
  if (!page._motionArmed) {
    page._motionArmed = true;
    await page.addInitScript(`${source};0`);
  }
  await Promise.all(page.frames().map((frame) => frame.evaluate(`${source};0`).catch(() => {
  })));
}
async function begin(page) {
  await armMotion(page);
  await page.mainFrame()._drawn(2e3);
  await control(page, "begin");
}
function readMoves(samples) {
  const seen = samples.filter((sample) => sample.width || sample.height || sample.opacity);
  if (seen.length < 3) return [];
  return properties.flatMap((property) => {
    const values = seen.map((sample) => sample[property]);
    const from = values[0];
    const to = values.at(-1);
    const small = property === "opacity" || property.startsWith("scale") ? 2e-3 : 0.05;
    const reach = Math.max(...values.map((value2) => Math.abs(value2 - from)));
    if (reach < small * 2) return [];
    const travel = to - from;
    if (Math.abs(travel) < small) return [{ property, from, to, start: seen[0].t, duration: seen.at(-1).t - seen[0].t, curve: { kind: "linear", css: "goes and comes back, or loops", error: 0, overshoot: 0 } }];
    const step = seen[1].t - seen[0].t;
    const first = Math.max(0, values.findIndex((value2) => Math.abs(value2 - from) > Math.abs(travel) * 1e-4) - 1);
    let last = values.length - 1;
    while (last > 0 && Math.abs(values[last - 1] - to) <= Math.abs(travel) * 1e-4) last--;
    const start2 = seen[first].t;
    const duration = Math.max(step, seen[last].t - start2);
    const points = seen.slice(first).map((sample, index) => ({ t: sample.t - start2, p: (values[first + index] - from) / travel })).filter(({ t }) => t <= duration * 1.6);
    const { duration: length, ...curve } = nameCurve(points, duration);
    return [{ property, from, to, start: start2, duration: length, curve }];
  });
}
async function track(page, targets, { during, duration = 1e3, fps = 60, styles } = {}) {
  await begin(page);
  try {
    await during?.();
    const times = Array.from({ length: Math.round(duration * fps / 1e3) + 1 }, (_, i) => i * 1e3 / fps);
    const all = targets.map(() => ({ samples: [], declared: [] }));
    if (targets.length === 1) all[0] = await targets[0]._track({ times, styles });
    else for (const t of times) for (const [i, target] of targets.entries()) {
      const { samples, declared } = await target._track({ times: [t], styles });
      all[i].samples.push(...samples);
      for (const one22 of declared) if (!all[i].declared.some((other) => JSON.stringify(other) === JSON.stringify(one22))) all[i].declared.push(one22);
    }
    return all.map(({ samples, declared }) => ({ samples, declared, moves: readMoves(samples) }));
  } finally {
    await control(page, "end").catch(() => {
    });
  }
}
async function film(page, { path, duration, fps = 60, crf = 14, actions = [], lanes = [], lossless, onFrame }) {
  const total = Math.round(duration * fps / 1e3);
  await mkdir3(dirname2(path), { recursive: true });
  const partial = `${path}.part.mp4`;
  const encoder = spawn22(ffmpegPath(), ["-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", lossless ? "png" : "mjpeg", "-framerate", String(fps), "-i", "pipe:0", "-an", "-c:v", "libx264", "-profile:v", "high", "-preset", "medium", "-crf", String(crf), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", partial], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  let problem = "";
  encoder.stderr.on("data", (data) => {
    problem += data;
  });
  encoder.stdin.on("error", () => {
  });
  const closed = new Promise((resolve22, reject) => {
    encoder.once("close", resolve22);
    encoder.once("error", (error) => reject(new Error(`A film needs FFmpeg with libx264: ${error.message}`)));
  });
  closed.catch(() => {
  });
  const pages = [page, ...await Promise.all(lanes.map((open) => open()))];
  const turns = Array.from({ length: total + 1 }, () => {
    let pass;
    const wait = new Promise((resolve22) => {
      pass = resolve22;
    });
    return { wait, pass };
  });
  turns[0].pass();
  const sorted = [...actions].sort((a, b) => a.at - b.at);
  try {
    await Promise.all(pages.map(async (lane, index) => {
      await begin(lane);
      let next = 0;
      for (let frame = 0; frame < total; frame++) {
        const t = frame * 1e3 / fps;
        const mine2 = frame % pages.length === index;
        while (next < sorted.length && sorted[next].at <= t + 1e-6) {
          const action = sorted[next++];
          if (action.at > 0) await control(lane, "seek", action.at);
          await action.run(lane);
        }
        if (!mine2) continue;
        await control(lane, "seek", t);
        const picture = await lane._frameShot(lossless ? "png" : "jpeg");
        await turns[frame].wait;
        if (encoder.exitCode !== null) throw new Error(`FFmpeg stopped: ${problem.trim()}`);
        if (!encoder.stdin.write(picture)) await Promise.race([once(encoder.stdin, "drain"), closed]);
        turns[frame + 1].pass();
        onFrame?.(frame + 1, total);
      }
      await control(lane, "end");
    }));
    encoder.stdin.end();
    const code = await closed;
    if (code) throw new Error(`FFmpeg failed: ${problem.trim()}`);
    await rename(partial, path);
  } catch (error) {
    encoder.stdin.destroy();
    encoder.kill();
    await rm2(partial, { force: true });
    throw error;
  } finally {
    await Promise.all(pages.slice(1).map((lane) => lane.context().close()));
  }
  return { path, frames: total, fps };
}
async function initScript(script, arg) {
  if (typeof script === "function") return `${functionText(script)}(${arg === void 0 ? "undefined" : JSON.stringify(arg)})`;
  if (typeof script === "string") return script;
  if (script.content !== void 0) return script.content;
  if (script.path) return (await import("node:fs/promises")).readFile(script.path, "utf8");
  throw new Error("Either path or content property must be present");
}
function writeZip2(files2) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, data] of files2) {
    const path = Buffer.from(name);
    const packed22 = deflateRawSync2(data);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(2048, 2);
    shared.writeUInt16LE(8, 4);
    shared.writeUInt16LE(33, 8);
    shared.writeUInt32LE(crc322(data), 10);
    shared.writeUInt32LE(packed22.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(path.length, 22);
    parts.push(Buffer.from("PK", "latin1"), shared, path, packed22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.from("PK\0", "latin1"), shared, tail, path);
    at += 30 + path.length + packed22.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK", 0, "latin1");
  end.writeUInt16LE(files2.size, 8);
  end.writeUInt16LE(files2.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}
function readZip(zip) {
  const end = zip.lastIndexOf("PK", void 0, "latin1");
  if (end < 0) throw new Error("This is not a zip archive");
  const files2 = /* @__PURE__ */ new Map();
  for (let at = zip.readUInt32LE(end + 16), left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== 33639248) throw new Error("The zip archive is damaged");
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const length = zip.readUInt16LE(at + 28);
    const start2 = zip.readUInt32LE(at + 42);
    files2.set(zip.toString("utf8", at + 46, at + 46 + length), () => {
      const from = start2 + 30 + zip.readUInt16LE(start2 + 26) + zip.readUInt16LE(start2 + 28);
      const data = zip.subarray(from, from + size);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync22(data);
      throw new Error(`The zip archive uses compression ${method}, and only deflate is read`);
    });
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files2;
}
function sameBody(sent, sentType, recorded, recordedType) {
  if (sent.equals(recorded)) return true;
  const [mine2, theirs] = [boundary(sentType), boundary(recordedType)];
  return Boolean(mine2 && theirs && sent.toString("latin1").replaceAll(mine2, "") === recorded.toString("latin1").replaceAll(theirs, ""));
}
var passes, login, mimes, mimeOf, extensionOf, joined, blockSize, parseJson, Request, Response, Route, routeEntry, WebSocket2, identityOf, logins, loginFor, APIResponse, cookieFits, APIRequestContext, isJson, payloadOf, CDPSession, missing_default, isBag, asks, gapsOf, show, testIdAttribute, setTestIdAttribute, customEngines, ownNames, customEngineSource, splitChain, textBody, parsed, LocatorOwner, filterSteps, relative, Locator, FrameLocator, quote, JSHandle, wrap2, ElementHandle, index_default, around, World, Frame, keys, shifted, define, bits, platformKey, Keyboard, Mouse, Touchscreen, sockets_default, socketScript, packed2, opened, Link, WebSocketRoute, SocketDesk, WebStorage, Recording, Coverage, values_default, Worker, ffmpegPath, Video, known2, round, clock_default, ticks, moment, Clock, control, properties, ConsoleMessage, Dialog, FileChooser, WebError, Page, reloads, viteHello, codeTypes, bindingScript, keep_default, isText, zipped, valueOf, milliseconds, cookieOf, HarRecorder, HarPlayer, boundary, Tracing, originOf, Download, BrowserContext;
var init_chunk_NUXUPAHZ = __esm({
  "dist/chunk-NUXUPAHZ.js"() {
    "use strict";
    init_chunk_6XEKRNGT();
    init_chunk_VARGA2JN();
    passes = (host, bypass) => (bypass ?? "").split(",").map((entry) => entry.trim()).filter(Boolean).some((entry) => {
      const name = entry.replace(/^\*(?=\.)/, "");
      return entry === "*" || host === name || (name.startsWith(".") ? host.endsWith(name) : false);
    });
    login = ({ username, password }) => username ? { "proxy-authorization": `Basic ${Buffer.from(`${username}:${password ?? ""}`).toString("base64")}` } : {};
    mimes = {
      ".html": "text/html",
      ".htm": "text/html",
      ".js": "text/javascript",
      ".mjs": "text/javascript",
      ".css": "text/css",
      ".json": "application/json",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".gif": "image/gif",
      ".webp": "image/webp",
      ".avif": "image/avif",
      ".ico": "image/x-icon",
      ".woff": "font/woff",
      ".woff2": "font/woff2",
      ".ttf": "font/ttf",
      ".txt": "text/plain",
      ".md": "text/markdown",
      ".pdf": "application/pdf",
      ".mp4": "video/mp4",
      ".webm": "video/webm",
      ".mp3": "audio/mpeg",
      ".wav": "audio/wav",
      ".xml": "application/xml",
      ".csv": "text/csv",
      ".zip": "application/zip",
      ".wasm": "application/wasm"
    };
    mimeOf = (path) => mimes[extname(path).toLowerCase()] ?? "application/octet-stream";
    extensionOf = (type) => {
      const plain2 = type.split(";")[0].trim().toLowerCase();
      return Object.entries(mimes).find(([, mime]) => mime === plain2)?.[0] ?? (plain2 === "application/javascript" ? ".js" : ".dat");
    };
    joined = (headers) => {
      const out = {};
      for (const { name, value: value2 } of headers) {
        const key = name.toLowerCase();
        out[key] = key in out ? `${out[key]}${key === "set-cookie" ? "\n" : ", "}${value2}` : value2;
      }
      return out;
    };
    blockSize = (first, headers) => first.length + 4 + headers.reduce((sum, { name, value: value2 }) => sum + name.length + value2.length + 4, 0);
    parseJson = (text3) => {
      try {
        return JSON.parse(text3);
      } catch (error) {
        throw new Error(`${error.message}
Body: ${text3.slice(0, 300)}`);
      }
    };
    Request = class {
      /** @internal */
      constructor(_page, _info, _frame) {
        this._page = _page;
        this._info = _info;
        this._frame = _frame;
        this._done = new Promise((resolve22) => {
          this._settle = resolve22;
        });
        this._answered = new Promise((resolve22) => {
          this._answer = resolve22;
        });
      }
      _page;
      _info;
      _frame;
      /** @internal */
      _response;
      /** @internal */
      _failure;
      /** @internal */
      _from;
      /** @internal */
      _to;
      /** @internal */
      _finished = false;
      /** @internal */
      _announced = false;
      /** @internal */
      _end;
      /** @internal */
      _done;
      /** @internal */
      _settle;
      /** @internal */
      _answered;
      /** @internal */
      _answer;
      url() {
        return this._info.url;
      }
      method() {
        return this._info.method;
      }
      headers() {
        return { ...this._info.headers };
      }
      async allHeaders() {
        return joined(await this.headersArray());
      }
      async headersArray() {
        return await this._wire("request") ?? Object.entries(this._info.headers).map(([name, value2]) => ({ name, value: value2 }));
      }
      async headerValue(name) {
        return (await this.allHeaders())[name.toLowerCase()] ?? null;
      }
      raw = {};
      heard;
      complete = new Promise((resolve22) => {
        this.heard = resolve22;
      });
      /** @internal */
      _setRaw(side, headers) {
        this.raw[side] = headers;
        if (this.raw.request && this.raw.response) this.heard();
      }
      /** Headers as they were sent. The browser reports them apart from the request, and a little later.
       * @internal */
      async _wire(side) {
        if (!this.raw[side]) {
          const response = await this.response();
          if (response?._info.raw && !this.raw[side]) await Promise.race([this.complete, sleep(500)]);
        }
        return this.raw[side];
      }
      postData() {
        return this._info.postData?.toString("utf8") ?? null;
      }
      postDataBuffer() {
        return this._info.postData ?? null;
      }
      postDataJSON() {
        const text3 = this.postData();
        if (text3 === null) return null;
        if ((this._info.headers["content-type"] ?? "").includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text3));
        try {
          return JSON.parse(text3);
        } catch {
          throw new Error(`POST data is not a valid JSON object: ${text3}`);
        }
      }
      resourceType() {
        return this._info.resourceType;
      }
      isNavigationRequest() {
        return this._info.documentId !== void 0;
      }
      frame() {
        if (!this._frame) throw new Error("Request has no frame");
        return this._frame;
      }
      failure() {
        return this._failure === void 0 ? null : { errorText: this._failure };
      }
      redirectedFrom() {
        return this._from ?? null;
      }
      redirectedTo() {
        return this._to ?? null;
      }
      serviceWorker() {
        return null;
      }
      existingResponse() {
        return this._response ?? null;
      }
      async response() {
        await Promise.race([this._answered, this._done, this._page._gone.promise]);
        return this._response ?? null;
      }
      timing() {
        const none = { domainLookupStart: -1, domainLookupEnd: -1, connectStart: -1, secureConnectionStart: -1, connectEnd: -1, requestStart: -1, responseStart: -1 };
        return { startTime: this._info.time, ...none, ...this._response?._info.timing, responseEnd: this._ended };
      }
      /** @internal */
      _ended = -1;
      async sizes() {
        const response = await this.response();
        if (!response) throw new Error("Unable to fetch sizes for failed request");
        await response.finished();
        const body = this._end?.bodySize ?? (await response.body().catch(() => Buffer.alloc(0))).length;
        return {
          requestBodySize: this._info.postData?.length ?? 0,
          requestHeadersSize: blockSize(`${this.method()} ${new URL(this.url()).pathname} HTTP/1.1`, await this.headersArray()),
          responseBodySize: body,
          responseHeadersSize: this._end?.headersSize ?? blockSize(`HTTP/1.1 ${response.status()} ${response.statusText()}`, await response.headersArray())
        };
      }
    };
    Response = class {
      /** @internal */
      constructor(_request, _info) {
        this._request = _request;
        this._info = _info;
      }
      _request;
      _info;
      stored;
      url() {
        return this._info.url;
      }
      status() {
        return this._info.status;
      }
      statusText() {
        return this._info.statusText || STATUS_CODES[this._info.status] || "";
      }
      ok() {
        return this._info.status === 0 || this._info.status >= 200 && this._info.status <= 299;
      }
      headers() {
        return { ...this._info.headers };
      }
      async allHeaders() {
        return joined(await this.headersArray());
      }
      async headersArray() {
        return await this._request._wire("response") ?? Object.entries(this._info.headers).flatMap(([name, value2]) => value2.split("\n").map((part) => ({ name, value: part })));
      }
      async headerValue(name) {
        return (await this.allHeaders())[name.toLowerCase()] ?? null;
      }
      async headerValues(name) {
        return (await this.headersArray()).filter((header) => header.name.toLowerCase() === name.toLowerCase()).map(({ value: value2 }) => value2);
      }
      request() {
        return this._request;
      }
      frame() {
        return this._request.frame();
      }
      fromServiceWorker() {
        return Boolean(this._info.fromServiceWorker);
      }
      /** Chromium says these with the answer, WebKit once the answer is complete. */
      async late(name) {
        if (this._info[name] === void 0) await this.finished();
        return this._info[name] ?? this._request._end?.[name] ?? null;
      }
      async serverAddr() {
        return this.late("remoteAddress");
      }
      async securityDetails() {
        return this.url().startsWith("https:") ? await this.late("certificate") ?? null : null;
      }
      async httpVersion() {
        const version = await this.late("protocol");
        return !version || /^http\/1\.1$/i.test(version) ? "HTTP/1.1" : /^h2$/i.test(version) ? "HTTP/2.0" : version;
      }
      async finished() {
        await Promise.race([this._request._done, this._request._page._gone.promise]);
        return this._request._failure === void 0 ? null : new Error(this._request._failure);
      }
      body() {
        this.stored ??= (async () => {
          if (this._info.status >= 300 && this._info.status <= 399) throw new Error("Response body is unavailable for redirect responses");
          await this.finished();
          return this._request._page.driver.body(this._info.id);
        })();
        return this.stored;
      }
      async text() {
        return (await this.body()).toString("utf8");
      }
      async json() {
        return parseJson(await this.text());
      }
    };
    Route = class {
      /** @internal */
      constructor(_page, _request, _paused) {
        this._page = _page;
        this._request = _request;
        this._paused = _paused;
      }
      _page;
      _request;
      _paused;
      /** @internal */
      _handled;
      answered = false;
      changes = {};
      request() {
        return this._request;
      }
      claim() {
        if (this.answered) throw new Error("Route is already handled!");
        this.answered = true;
      }
      async finish(work) {
        try {
          await work;
        } catch (error) {
          if (!/already been processed|closed|Invalid InterceptionId|Invalid state|not found|Missing|No request|resource/i.test(error.message)) throw error;
        } finally {
          this._handled?.("done");
        }
      }
      async fulfill({ status, headers = {}, contentType, body, json, path, response } = {}) {
        this.claim();
        let content = Buffer.alloc(0);
        let all = {};
        if (response) {
          all = { ...response.headers() };
          delete all["content-encoding"];
          delete all["content-length"];
          status ??= response.status();
          if (body === void 0 && json === void 0 && path === void 0) content = Buffer.from(await response.body());
        }
        for (const [name, value2] of Object.entries(headers)) all[name.toLowerCase()] = String(value2);
        if (json !== void 0) {
          content = Buffer.from(JSON.stringify(json));
          all["content-type"] ??= "application/json";
        } else if (path !== void 0) {
          content = await readFile(path);
          all["content-type"] ??= mimeOf(path);
        } else if (body !== void 0) content = Buffer.from(body);
        if (contentType) all["content-type"] = contentType;
        all["content-length"] = String(content.length);
        const origin2 = this._paused.headers.origin;
        if (origin2 && !all["access-control-allow-origin"] && !response) {
          try {
            if (new URL(this._paused.url).origin !== origin2) {
              all["access-control-allow-origin"] = origin2;
              all["access-control-allow-credentials"] = "true";
              all.vary = "Origin";
            }
          } catch {
          }
        }
        await this.finish(this._page.driver.fulfill(this._paused, { status: status ?? 200, headers: Object.entries(all).flatMap(([name, value2]) => (name === "set-cookie" ? value2.split("\n") : [value2]).map((part) => ({ name, value: part }))), body: content, fallbackType: Buffer.isBuffer(body) ? "application/octet-stream" : "text/plain" }));
      }
      /** A page that was on its way to one address goes to another, as if the server had sent it there.
       * @internal */
      async _redirect(url2) {
        if (this._page.context().browser().browserType().name() === "chromium") return this.fulfill({ status: 302, headers: { location: url2 } });
        this.claim();
        await this._page._moveOn(this._request, url2);
        this._handled?.("done");
      }
      async abort(reason = "failed") {
        this.claim();
        await this.finish(this._page.driver.abort(this._paused, reason));
      }
      merged(options2) {
        const all = { ...this.changes, ...options2 };
        const postData = all.postData === void 0 ? void 0 : Buffer.isBuffer(all.postData) ? all.postData : Buffer.from(typeof all.postData === "string" ? all.postData : JSON.stringify(all.postData));
        return { url: all.url, method: all.method, headers: all.headers, postData };
      }
      async continue(options2 = {}) {
        this.claim();
        await this.finish(this._page.driver.proceed(this._paused, this.merged(options2)));
      }
      async fallback(options2 = {}) {
        if (this.answered) throw new Error("Route is already handled!");
        this.changes = { ...this.changes, ...options2 };
        if (options2.headers) this._request._info.headers = Object.fromEntries(Object.entries(options2.headers).map(([name, value2]) => [name.toLowerCase(), value2]));
        if (options2.url) this._request._info.url = options2.url;
        if (options2.method) this._request._info.method = options2.method;
        if (options2.postData !== void 0) this._request._info.postData = this.merged({}).postData;
        this._handled?.("fallback");
      }
      async fetch(options2 = {}) {
        const { url: url2, method, headers, postData } = this.merged(options2);
        return this._page.context().request.fetch(url2 ?? this._request.url(), { method: method ?? this._request.method(), headers: headers ?? this._request.headers(), data: postData ?? this._request.postDataBuffer() ?? void 0, maxRedirects: options2.maxRedirects, maxRetries: options2.maxRetries, timeout: options2.timeout });
      }
      /** @internal */
      get _answeredAlready() {
        return this.answered;
      }
    };
    routeEntry = (match, handler, times = Infinity) => ({ match, handler, left: times, busy: /* @__PURE__ */ new Set() });
    WebSocket2 = class extends Emitter {
      /** @internal */
      constructor(_url, _page) {
        super();
        this._url = _url;
        this._page = _page;
      }
      _url;
      _page;
      closed = false;
      url() {
        return this._url;
      }
      isClosed() {
        return this.closed;
      }
      /** @internal */
      _close() {
        this.closed = true;
        this.emit("close", this);
      }
      async waitForEvent(name, options2) {
        return this._page._waitForEvent(this, name, options2);
      }
    };
    identityOf = async ({ certPath, cert, keyPath, key, pfxPath, pfx, passphrase }) => ({ cert: cert ?? (certPath ? await readFile(certPath) : void 0), key: key ?? (keyPath ? await readFile(keyPath) : void 0), pfx: pfx ?? (pfxPath ? await readFile(pfxPath) : void 0), passphrase });
    logins = (given2) => !given2 ? [] : Array.isArray(given2) ? given2 : [given2];
    loginFor = (all, origin2) => all?.find((login2) => !login2.origin || login2.origin.toLowerCase().replace(/\/$/, "") === origin2.toLowerCase());
    APIResponse = class {
      /** @internal */
      constructor(_url, _answer) {
        this._url = _url;
        this._answer = _answer;
      }
      _url;
      _answer;
      get _headers() {
        return this._answer.headers;
      }
      get _status() {
        return this._answer.status;
      }
      get _body() {
        if (this.disposed) throw new Error("Response has been disposed");
        return this._answer.body;
      }
      disposed = false;
      url() {
        return this._url;
      }
      status() {
        return this._status;
      }
      statusText() {
        return this._answer.statusText;
      }
      async serverAddr() {
        return this._answer.address ?? null;
      }
      async securityDetails() {
        return this._answer.certificate ?? null;
      }
      timing() {
        return this._answer.timing;
      }
      ok() {
        return this._status >= 200 && this._status <= 299;
      }
      headers() {
        return joined(this._headers);
      }
      headersArray() {
        return this._headers;
      }
      async body() {
        return this._body;
      }
      async text() {
        return this._body.toString("utf8");
      }
      async json() {
        return parseJson(await this.text());
      }
      async dispose() {
        this.disposed = true;
      }
      async [Symbol.asyncDispose]() {
        await this.dispose();
      }
    };
    cookieFits = (cookie, url2) => {
      const host = url2.hostname;
      const domain = cookie.domain.replace(/^\./, "");
      const local = host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1";
      return (host === domain || cookie.domain.startsWith(".") && host.endsWith(`.${domain}`)) && (url2.pathname === cookie.path || url2.pathname.startsWith(cookie.path.endsWith("/") ? cookie.path : `${cookie.path}/`)) && (!cookie.secure || url2.protocol === "https:" || local) && (cookie.expires === -1 || cookie.expires * 1e3 > Date.now());
    };
    APIRequestContext = class {
      /** @internal */
      constructor(_options, _browser) {
        this._options = _options;
        this._browser = _browser;
        const state2 = _options().storageState;
        if (state2 && typeof state2 === "object") this.jar = [...state2.cookies];
      }
      _options;
      _browser;
      jar = [];
      ended;
      /** Told about every request that was sent, for a HAR.
       * @internal */
      _sent;
      async cookies(url2) {
        return (this._browser ? await this._browser.cookies() : this.jar).filter((cookie) => cookieFits(cookie, url2));
      }
      async store(cookies2) {
        if (!cookies2.length) return;
        if (this._browser) return this._browser.setCookies(cookies2);
        for (const cookie of cookies2) {
          this.jar = this.jar.filter((old) => !(old.name === cookie.name && old.domain === cookie.domain && old.path === cookie.path));
          if (cookie.expires === -1 || cookie.expires * 1e3 > Date.now()) this.jar.push(cookie);
        }
      }
      async fetch(target, options2 = {}) {
        if (this.ended !== void 0) throw new Error(`apiRequestContext.fetch: ${this.ended}`);
        const context = this._options();
        const from = typeof target === "string" ? void 0 : target;
        let url2 = new URL(resolveUrl(context.baseURL, from ? from.url() : target));
        const { params: params2 } = options2;
        if (params2) for (const [name, value2] of typeof params2 === "string" || params2 instanceof URLSearchParams ? new URLSearchParams(params2) : Object.entries(params2)) url2.searchParams.append(name, String(value2));
        let method = (options2.method ?? from?.method() ?? "GET").toUpperCase();
        const headers = { "user-agent": context.userAgent ?? "Bonker", accept: "*/*", "accept-encoding": "gzip, deflate, br" };
        for (const [name, value2] of Object.entries({ ...context.extraHTTPHeaders, ...from?.headers(), ...options2.headers })) if (value2 !== void 0) headers[name.toLowerCase()] = String(value2);
        let body;
        if (options2.data !== void 0) {
          const { data } = options2;
          if (Buffer.isBuffer(data)) {
            body = data;
            headers["content-type"] ??= "application/octet-stream";
          } else if (typeof data === "string" && !/json/.test(headers["content-type"] ?? "")) {
            body = Buffer.from(data);
            headers["content-type"] ??= /^\s*[[{"]/.test(data) ? "application/json" : "application/octet-stream";
          } else {
            body = Buffer.from(typeof data === "string" && isJson(data) ? data : JSON.stringify(data));
            headers["content-type"] ??= "application/json";
          }
        } else if (options2.form) {
          body = Buffer.from(new URLSearchParams(options2.form instanceof FormData ? [...options2.form] : Object.entries(options2.form).map(([name, value2]) => [name, String(value2)])).toString());
          headers["content-type"] = "application/x-www-form-urlencoded";
        } else if (options2.multipart) {
          const form = options2.multipart instanceof FormData ? options2.multipart : new FormData();
          if (!(options2.multipart instanceof FormData)) for (const [name, value2] of Object.entries(options2.multipart)) {
            const file = value2;
            if (file && typeof file === "object" && "buffer" in file) form.append(name, new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }), file.name);
            else form.append(name, String(value2));
          }
          const packed22 = new globalThis.Response(form);
          body = Buffer.from(await packed22.arrayBuffer());
          headers["content-type"] = packed22.headers.get("content-type");
        } else if (from?.postDataBuffer()) body = from.postDataBuffer();
        const limit = deadline(options2.timeout, context.timeout ?? 3e4);
        const insecure = options2.ignoreHTTPSErrors ?? context.ignoreHTTPSErrors;
        const most = options2.maxRedirects ?? context.maxRedirects ?? 20;
        let retries = options2.maxRetries ?? 0;
        let asked = false;
        for (let hops = most; ; hops--) {
          const cookies2 = await this.cookies(url2);
          const sent = { ...headers };
          if (cookies2.length && !sent.cookie) sent.cookie = cookies2.map(({ name, value: value2 }) => `${name}=${value2}`).join("; ");
          const login2 = loginFor(logins(context.httpCredentials), url2.origin);
          if (login2 && !sent.authorization && (asked || login2.send === "always")) sent.authorization = `Basic ${Buffer.from(`${login2.username}:${login2.password}`).toString("base64")}`;
          if (body) sent["content-length"] = String(body.length);
          const current = url2;
          const certificate = context.clientCertificates?.find(({ origin: origin2 }) => new URL(origin2).origin === current.origin);
          const stop = new AbortController();
          const sending = { method, headers: sent, body, insecure, proxy: context.proxy, identity: certificate && await identityOf(certificate), signal: stop.signal };
          let response;
          try {
            response = await within(send(url2, sending), limit, () => `apiRequestContext.fetch: Request timed out after ${limit.limit}ms`);
          } catch (error) {
            stop.abort();
            if (error instanceof TimeoutError) throw error;
            if (error.code === "ECONNRESET" && retries-- > 0) {
              hops++;
              continue;
            }
            throw new Error(`apiRequestContext.fetch: ${error.message || error.code}`);
          }
          this._sent?.(url2, sending, response);
          await this.store(response.headers.filter(({ name }) => name.toLowerCase() === "set-cookie").map(({ value: value2 }) => parseCookie(value2, current)));
          if (response.status === 401 && login2 && !asked && !sent.authorization && response.headers.some(({ name, value: value2 }) => name.toLowerCase() === "www-authenticate" && /^\s*basic/i.test(value2))) {
            asked = true;
            hops++;
            continue;
          }
          const location = response.headers.find(({ name }) => name.toLowerCase() === "location")?.value;
          if ([301, 302, 303, 307, 308].includes(response.status) && location && most !== 0) {
            if (hops <= 0) throw new Error("apiRequestContext.fetch: Max redirect count exceeded");
            if (response.status === 303 || response.status < 303 && method === "POST") {
              method = "GET";
              body = void 0;
              delete headers["content-type"];
              delete headers["content-length"];
            }
            const next = new URL(location, url2);
            if (next.origin !== url2.origin) {
              delete headers.authorization;
              asked = false;
            }
            url2 = next;
            continue;
          }
          const result = new APIResponse(url2.href, response);
          if ((options2.failOnStatusCode ?? context.failOnStatusCode) && !result.ok()) throw new Error(`apiRequestContext.fetch: ${response.status} ${result.statusText()}
${(await result.text()).slice(0, 1e3)}`);
          return result;
        }
      }
      get(url2, options2) {
        return this.fetch(url2, { ...options2, method: "GET" });
      }
      post(url2, options2) {
        return this.fetch(url2, { ...options2, method: "POST" });
      }
      put(url2, options2) {
        return this.fetch(url2, { ...options2, method: "PUT" });
      }
      patch(url2, options2) {
        return this.fetch(url2, { ...options2, method: "PATCH" });
      }
      delete(url2, options2) {
        return this.fetch(url2, { ...options2, method: "DELETE" });
      }
      head(url2, options2) {
        return this.fetch(url2, { ...options2, method: "HEAD" });
      }
      async storageState({ path } = {}) {
        const state2 = { cookies: this._browser ? await this._browser.cookies() : this.jar, origins: [] };
        if (path) {
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, JSON.stringify(state2, null, 2));
        }
        return state2;
      }
      async dispose({ reason } = {}) {
        this.ended = reason ?? "Request context disposed.";
      }
      async [Symbol.asyncDispose]() {
        await this.dispose();
      }
    };
    isJson = (text3) => {
      try {
        JSON.parse(text3);
        return true;
      } catch {
        return false;
      }
    };
    payloadOf = async (path) => ({ name: basename(path), mimeType: mimeOf(path), buffer: await readFile(path) });
    CDPSession = class extends Emitter {
      /** @internal */
      constructor(session) {
        super();
        this.session = session;
        session.onevent = (method, params2) => {
          this.emit(method, params2);
          this.emit("event", { method, params: params2 });
        };
        session.onclose = () => this.emit("close", this);
      }
      session;
      send(method, params2) {
        return this.session.send(method, params2);
      }
      async detach() {
        await this.session.detach();
      }
    };
    missing_default = {
      Page: {
        members: [
          "ariaSnapshotJSON",
          "cancelPickLocator",
          "pickLocator"
        ],
        properties: [
          "screencast",
          "webmcp"
        ],
        options: {
          evaluate: {
            "2": [
              "exposeFunctions"
            ]
          },
          evaluateHandle: {
            "2": [
              "exposeFunctions"
            ]
          },
          addInitScript: {
            "2": [
              "exposeFunctions"
            ]
          },
          waitForFunction: {
            "2": [
              "signal"
            ]
          },
          waitForSelector: {
            "1": [
              "signal"
            ]
          },
          ariaSnapshot: {
            "0": [
              "signal"
            ]
          },
          check: {
            "1": [
              "signal"
            ]
          },
          click: {
            "1": [
              "signal"
            ]
          },
          dblclick: {
            "1": [
              "signal"
            ]
          },
          dispatchEvent: {
            "3": [
              "signal"
            ]
          },
          dragAndDrop: {
            "2": [
              "signal"
            ]
          },
          fill: {
            "2": [
              "signal"
            ]
          },
          focus: {
            "1": [
              "signal"
            ]
          },
          getAttribute: {
            "2": [
              "signal"
            ]
          },
          goBack: {
            "0": [
              "signal"
            ]
          },
          goForward: {
            "0": [
              "signal"
            ]
          },
          goto: {
            "1": [
              "signal"
            ]
          },
          hover: {
            "1": [
              "signal"
            ]
          },
          innerHTML: {
            "1": [
              "signal"
            ]
          },
          innerText: {
            "1": [
              "signal"
            ]
          },
          inputValue: {
            "1": [
              "signal"
            ]
          },
          isChecked: {
            "1": [
              "signal"
            ]
          },
          isDisabled: {
            "1": [
              "signal"
            ]
          },
          isEditable: {
            "1": [
              "signal"
            ]
          },
          isEnabled: {
            "1": [
              "signal"
            ]
          },
          press: {
            "2": [
              "signal"
            ]
          },
          reload: {
            "0": [
              "signal"
            ]
          },
          screenshot: {
            "0": [
              "signal"
            ]
          },
          selectOption: {
            "2": [
              "signal"
            ]
          },
          setChecked: {
            "2": [
              "signal"
            ]
          },
          setContent: {
            "1": [
              "signal"
            ]
          },
          setInputFiles: {
            "2": [
              "signal"
            ]
          },
          tap: {
            "1": [
              "signal"
            ]
          },
          textContent: {
            "1": [
              "signal"
            ]
          },
          type: {
            "2": [
              "signal"
            ]
          },
          uncheck: {
            "1": [
              "signal"
            ]
          },
          waitForEvent: {
            "1": [
              "signal"
            ]
          },
          waitForLoadState: {
            "1": [
              "signal"
            ]
          },
          waitForNavigation: {
            "0": [
              "signal"
            ]
          },
          waitForRequest: {
            "1": [
              "signal"
            ]
          },
          waitForResponse: {
            "1": [
              "signal"
            ]
          },
          waitForURL: {
            "1": [
              "signal"
            ]
          }
        }
      },
      Frame: {
        members: [],
        properties: [
          "webmcp"
        ],
        options: {
          evaluate: {
            "2": [
              "exposeFunctions"
            ]
          },
          evaluateHandle: {
            "2": [
              "exposeFunctions"
            ]
          },
          waitForFunction: {
            "2": [
              "signal"
            ]
          },
          waitForSelector: {
            "1": [
              "signal"
            ]
          },
          check: {
            "1": [
              "signal"
            ]
          },
          click: {
            "1": [
              "signal"
            ]
          },
          dblclick: {
            "1": [
              "signal"
            ]
          },
          dispatchEvent: {
            "3": [
              "signal"
            ]
          },
          dragAndDrop: {
            "2": [
              "signal"
            ]
          },
          fill: {
            "2": [
              "signal"
            ]
          },
          focus: {
            "1": [
              "signal"
            ]
          },
          getAttribute: {
            "2": [
              "signal"
            ]
          },
          goto: {
            "1": [
              "signal"
            ]
          },
          hover: {
            "1": [
              "signal"
            ]
          },
          innerHTML: {
            "1": [
              "signal"
            ]
          },
          innerText: {
            "1": [
              "signal"
            ]
          },
          inputValue: {
            "1": [
              "signal"
            ]
          },
          isChecked: {
            "1": [
              "signal"
            ]
          },
          isDisabled: {
            "1": [
              "signal"
            ]
          },
          isEditable: {
            "1": [
              "signal"
            ]
          },
          isEnabled: {
            "1": [
              "signal"
            ]
          },
          press: {
            "2": [
              "signal"
            ]
          },
          selectOption: {
            "2": [
              "signal"
            ]
          },
          setChecked: {
            "2": [
              "signal"
            ]
          },
          setContent: {
            "1": [
              "signal"
            ]
          },
          setInputFiles: {
            "2": [
              "signal"
            ]
          },
          tap: {
            "1": [
              "signal"
            ]
          },
          textContent: {
            "1": [
              "signal"
            ]
          },
          type: {
            "2": [
              "signal"
            ]
          },
          uncheck: {
            "1": [
              "signal"
            ]
          },
          waitForLoadState: {
            "1": [
              "signal"
            ]
          },
          waitForNavigation: {
            "0": [
              "signal"
            ]
          },
          waitForURL: {
            "1": [
              "signal"
            ]
          }
        }
      },
      Locator: {
        members: [
          "ariaSnapshotJSON"
        ],
        properties: [],
        options: {
          evaluate: {
            "2": [
              "exposeFunctions",
              "signal"
            ]
          },
          evaluateHandle: {
            "2": [
              "exposeFunctions",
              "signal"
            ]
          },
          waitForFunction: {
            "2": [
              "signal"
            ]
          },
          elementHandle: {
            "0": [
              "signal"
            ]
          },
          ariaSnapshot: {
            "0": [
              "signal"
            ]
          },
          blur: {
            "0": [
              "signal"
            ]
          },
          boundingBox: {
            "0": [
              "signal"
            ]
          },
          check: {
            "0": [
              "signal"
            ]
          },
          clear: {
            "0": [
              "signal"
            ]
          },
          click: {
            "0": [
              "signal"
            ]
          },
          dblclick: {
            "0": [
              "signal"
            ]
          },
          dispatchEvent: {
            "2": [
              "signal"
            ]
          },
          dragTo: {
            "1": [
              "signal"
            ]
          },
          drop: {
            "1": [
              "signal"
            ]
          },
          fill: {
            "1": [
              "signal"
            ]
          },
          focus: {
            "0": [
              "signal"
            ]
          },
          getAttribute: {
            "1": [
              "signal"
            ]
          },
          hover: {
            "0": [
              "signal"
            ]
          },
          innerHTML: {
            "0": [
              "signal"
            ]
          },
          innerText: {
            "0": [
              "signal"
            ]
          },
          inputValue: {
            "0": [
              "signal"
            ]
          },
          isChecked: {
            "0": [
              "signal"
            ]
          },
          isDisabled: {
            "0": [
              "signal"
            ]
          },
          isEditable: {
            "0": [
              "signal"
            ]
          },
          isEnabled: {
            "0": [
              "signal"
            ]
          },
          press: {
            "1": [
              "signal"
            ]
          },
          pressSequentially: {
            "1": [
              "signal"
            ]
          },
          screenshot: {
            "0": [
              "signal"
            ]
          },
          scrollIntoViewIfNeeded: {
            "0": [
              "signal"
            ]
          },
          selectOption: {
            "1": [
              "signal"
            ]
          },
          selectText: {
            "0": [
              "signal"
            ]
          },
          setChecked: {
            "1": [
              "signal"
            ]
          },
          setInputFiles: {
            "1": [
              "signal"
            ]
          },
          tap: {
            "0": [
              "signal"
            ]
          },
          textContent: {
            "0": [
              "signal"
            ]
          },
          type: {
            "1": [
              "signal"
            ]
          },
          uncheck: {
            "0": [
              "signal"
            ]
          },
          waitFor: {
            "0": [
              "signal"
            ]
          }
        }
      },
      ElementHandle: {
        members: [],
        properties: [],
        options: {
          waitForSelector: {
            "1": [
              "signal"
            ]
          },
          check: {
            "0": [
              "signal"
            ]
          },
          click: {
            "0": [
              "signal"
            ]
          },
          dblclick: {
            "0": [
              "signal"
            ]
          },
          fill: {
            "1": [
              "signal"
            ]
          },
          hover: {
            "0": [
              "signal"
            ]
          },
          press: {
            "1": [
              "signal"
            ]
          },
          screenshot: {
            "0": [
              "signal"
            ]
          },
          scrollIntoViewIfNeeded: {
            "0": [
              "signal"
            ]
          },
          selectOption: {
            "1": [
              "signal"
            ]
          },
          selectText: {
            "0": [
              "signal"
            ]
          },
          setChecked: {
            "1": [
              "signal"
            ]
          },
          setInputFiles: {
            "1": [
              "signal"
            ]
          },
          tap: {
            "0": [
              "signal"
            ]
          },
          type: {
            "1": [
              "signal"
            ]
          },
          uncheck: {
            "0": [
              "signal"
            ]
          },
          waitForElementState: {
            "1": [
              "signal"
            ]
          },
          evaluate: {
            "2": [
              "exposeFunctions"
            ]
          },
          evaluateHandle: {
            "2": [
              "exposeFunctions"
            ]
          }
        }
      },
      JSHandle: {
        members: [],
        properties: [],
        options: {
          evaluate: {
            "2": [
              "exposeFunctions"
            ]
          },
          evaluateHandle: {
            "2": [
              "exposeFunctions"
            ]
          }
        }
      },
      BrowserContext: {
        members: [],
        properties: [
          "credentials",
          "debugger"
        ],
        options: {
          addInitScript: {
            "2": [
              "exposeFunctions"
            ]
          },
          newPage: {
            "0": [
              "background"
            ]
          },
          storageState: {
            "0": [
              "credentials"
            ]
          },
          waitForEvent: {
            "1": [
              "signal"
            ]
          }
        }
      },
      Browser: {
        members: [
          "bind",
          "unbind"
        ],
        properties: [],
        options: {
          newContext: {
            "0": [
              "clientCertificates",
              "logger"
            ]
          },
          newPage: {
            "0": [
              "clientCertificates",
              "logger"
            ]
          }
        }
      },
      BrowserType: {
        members: [],
        properties: [],
        options: {
          connectOverCDP: {
            "0": [
              "artifactsDir"
            ],
            "1": [
              "artifactsDir"
            ]
          },
          connect: {
            "0": [
              "exposeNetwork",
              "launchOptions"
            ],
            "1": [
              "exposeNetwork",
              "launchOptions"
            ]
          },
          launch: {
            "0": [
              "artifactsDir",
              "logger"
            ]
          },
          launchPersistentContext: {
            "1": [
              "artifactsDir",
              "clientCertificates",
              "logger"
            ]
          },
          launchServer: {
            "0": [
              "allowedHosts",
              "artifactsDir",
              "host",
              "logger",
              "wsPath"
            ]
          }
        }
      },
      Route: {
        members: [],
        properties: [],
        options: {
          fetch: {
            "0": [
              "signal"
            ]
          }
        }
      },
      WebSocket: {
        members: [],
        properties: [],
        options: {
          waitForEvent: {
            "1": [
              "signal"
            ]
          }
        }
      },
      APIRequestContext: {
        members: [
          "addCookies",
          "clearCookies",
          "cookies"
        ],
        properties: [
          "tracing"
        ],
        options: {
          delete: {
            "1": [
              "signal"
            ]
          },
          fetch: {
            "1": [
              "signal"
            ]
          },
          get: {
            "1": [
              "signal"
            ]
          },
          head: {
            "1": [
              "signal"
            ]
          },
          patch: {
            "1": [
              "signal"
            ]
          },
          post: {
            "1": [
              "signal"
            ]
          },
          put: {
            "1": [
              "signal"
            ]
          },
          storageState: {
            "0": [
              "indexedDB",
              "opfs"
            ]
          }
        }
      },
      FileChooser: {
        members: [],
        properties: [],
        options: {
          setFiles: {
            "1": [
              "signal"
            ]
          }
        }
      },
      Worker: {
        members: [],
        properties: [],
        options: {
          waitForEvent: {
            "1": [
              "signal"
            ]
          }
        }
      },
      CDPSession: {
        members: [],
        properties: [],
        options: {
          send: {
            "2": [
              "signal",
              "timeout"
            ]
          }
        }
      },
      Tracing: {
        members: [
          "startHar",
          "stopHar"
        ],
        properties: [],
        options: {}
      },
      Screencast: {
        whole: true,
        members: [
          "hideActions",
          "hideOverlays",
          "showActions",
          "showChapter",
          "showOverlay",
          "showOverlays",
          "start",
          "stop"
        ],
        properties: [],
        options: {}
      },
      Credentials: {
        whole: true,
        members: [
          "create",
          "delete",
          "get",
          "install"
        ],
        properties: [],
        options: {}
      },
      Debugger: {
        whole: true,
        members: [
          "addListener",
          "next",
          "off",
          "on",
          "once",
          "pausedDetails",
          "prependListener",
          "removeListener",
          "requestPause",
          "resume",
          "runTo"
        ],
        properties: [],
        options: {}
      },
      TestInfo: {
        members: [],
        properties: [],
        options: {
          snapshotPath: {
            "1": [
              "kind"
            ]
          }
        }
      },
      TestType: {
        members: [],
        properties: [],
        options: {
          step: {
            "2": [
              "location",
              "params",
              "subtitle"
            ]
          }
        }
      },
      LocatorAssertions: {
        members: [],
        properties: [],
        options: {
          toBeAttached: {
            "0": [
              "signal"
            ]
          },
          toBeChecked: {
            "0": [
              "signal"
            ]
          },
          toBeDisabled: {
            "0": [
              "signal"
            ]
          },
          toBeEditable: {
            "0": [
              "signal"
            ]
          },
          toBeEmpty: {
            "0": [
              "signal"
            ]
          },
          toBeEnabled: {
            "0": [
              "signal"
            ]
          },
          toBeFocused: {
            "0": [
              "signal"
            ]
          },
          toBeHidden: {
            "0": [
              "signal"
            ]
          },
          toBeInViewport: {
            "0": [
              "signal"
            ]
          },
          toBeVisible: {
            "0": [
              "signal"
            ]
          },
          toContainClass: {
            "1": [
              "signal"
            ]
          },
          toContainText: {
            "1": [
              "signal"
            ]
          },
          toHaveAccessibleDescription: {
            "1": [
              "signal"
            ]
          },
          toHaveAccessibleErrorMessage: {
            "1": [
              "signal"
            ]
          },
          toHaveAccessibleName: {
            "1": [
              "signal"
            ]
          },
          toHaveAttribute: {
            "1": [
              "signal"
            ],
            "2": [
              "signal"
            ]
          },
          toHaveClass: {
            "1": [
              "signal"
            ]
          },
          toHaveCount: {
            "1": [
              "signal"
            ]
          },
          toHaveCSS: {
            "2": [
              "signal"
            ]
          },
          toHaveId: {
            "1": [
              "signal"
            ]
          },
          toHaveJSProperty: {
            "2": [
              "signal"
            ]
          },
          toHaveRole: {
            "1": [
              "signal"
            ]
          },
          toHaveScreenshot: {
            "0": [
              "signal"
            ],
            "1": [
              "signal"
            ]
          },
          toHaveText: {
            "1": [
              "signal"
            ]
          },
          toHaveValue: {
            "1": [
              "signal"
            ]
          },
          toHaveValues: {
            "1": [
              "signal"
            ]
          },
          toMatchAriaSnapshot: {
            "0": [
              "name",
              "signal",
              "timeout"
            ],
            "1": [
              "signal"
            ]
          }
        }
      },
      PageAssertions: {
        members: [],
        properties: [],
        options: {
          toHaveScreenshot: {
            "0": [
              "signal"
            ],
            "1": [
              "signal"
            ]
          },
          toHaveTitle: {
            "1": [
              "signal"
            ]
          },
          toHaveURL: {
            "1": [
              "signal"
            ]
          },
          toMatchAriaSnapshot: {
            "0": [
              "name",
              "signal",
              "timeout"
            ],
            "1": [
              "signal"
            ]
          }
        }
      },
      TestConfig: {
        members: [],
        properties: [
          "build",
          "captureGitInfo",
          "reportSlowTests",
          "respectGitIgnore",
          "tag",
          "updateSourceMethod"
        ],
        options: {}
      },
      TestProject: {
        members: [],
        properties: [
          "respectGitIgnore",
          "webServer"
        ],
        options: {}
      },
      PlaywrightTestOptions: {
        members: [],
        properties: [
          "clientCertificates"
        ],
        options: {}
      },
      PlaywrightWorkerOptions: {
        members: [],
        properties: [
          "reuseContext"
        ],
        options: {}
      },
      PlaywrightTestArgs: {
        members: [
          "mount"
        ],
        properties: [],
        options: {}
      }
    };
    isBag = (value2) => {
      if (value2 === null || typeof value2 !== "object") return false;
      const proto = Object.getPrototypeOf(value2);
      return proto === null || Object.getPrototypeOf(proto) === null;
    };
    asks = (value2) => value2 !== void 0 && value2 !== null && value2 !== false && !(Array.isArray(value2) && !value2.length);
    gapsOf = (type, member) => missing_default[type]?.options[member];
    show = (value2) => typeof value2 === "string" ? `'${value2.replace(/'/g, "\\'")}'` : String(value2);
    testIdAttribute = "data-testid";
    setTestIdAttribute = (name) => {
      testIdAttribute = name;
    };
    customEngines = /* @__PURE__ */ new Map();
    ownNames = ["css", "xpath", "text", "role", "id", "nth", "visible", "data-testid", "data-test-id", "data-test", "aria-ref", "_react", "_vue"];
    customEngineSource = () => [...customEngines].map(([name, source]) => `__bonkerModule.customEngines[${JSON.stringify(name)}] = ${source};`).join("\n");
    splitChain = (selector) => {
      const parts = [];
      let quote2 = "";
      let from = 0;
      for (let i = 0; i < selector.length; i++) {
        const char = selector[i];
        if (char === "\\") {
          i++;
          continue;
        }
        if (quote2) {
          if (char === quote2) quote2 = "";
        } else if (char === '"' || char === "'" || char === "`") quote2 = char;
        else if (char === ">" && selector[i + 1] === ">") {
          parts.push(selector.slice(from, i));
          from = i + 2;
          i++;
        }
      }
      parts.push(selector.slice(from));
      return parts.map((part) => part.trim());
    };
    textBody = (body) => {
      const pattern2 = /^\/(.*)\/([a-z]*)$/s.exec(body);
      if (pattern2) return { source: pattern2[1], flags: pattern2[2] };
      const quoted2 = /^(["'])(.*)\1$/s.exec(body);
      return quoted2 ? { text: quoted2[2].replace(/\\(.)/g, "$1"), exact: true } : { text: body };
    };
    parsed = /* @__PURE__ */ new Map();
    LocatorOwner = class {
      getByRole(role2, { name, description, exact, ...rest } = {}) {
        const query2 = { ...rest };
        if (name !== void 0) query2.name = packMatch(name, exact);
        if (description !== void 0) query2.description = packMatch(description, exact);
        const said4 = Object.entries({ name, description, exact, ...rest }).filter(([, value2]) => value2 !== void 0).map(([key, value2]) => `${key}: ${typeof value2 === "string" || isRegExp(value2) ? show(value2) : value2}`);
        return this._locate([{ role: role2, query: query2 }], `getByRole('${role2}'${said4.length ? `, { ${said4.join(", ")} }` : ""})`);
      }
      getByText(text3, { exact } = {}) {
        return this._locate([{ text: packMatch(text3, exact) }], `getByText(${show(text3)}${exact ? ", { exact: true }" : ""})`);
      }
      getByLabel(text3, { exact } = {}) {
        return this._locate([{ label: packMatch(text3, exact) }], `getByLabel(${show(text3)}${exact ? ", { exact: true }" : ""})`);
      }
      attribute(method, attribute, text3, exact) {
        return this._locate([{ attribute, value: packMatch(text3, exact) }], `${method}(${show(text3)}${exact ? ", { exact: true }" : ""})`);
      }
      getByPlaceholder(text3, { exact } = {}) {
        return this.attribute("getByPlaceholder", "placeholder", text3, exact);
      }
      getByAltText(text3, { exact } = {}) {
        return this.attribute("getByAltText", "alt", text3, exact);
      }
      getByTitle(text3, { exact } = {}) {
        return this.attribute("getByTitle", "title", text3, exact);
      }
      getByTestId(id) {
        return this._locate([{ attribute: testIdAttribute, value: packMatch(id, true) }], `getByTestId(${show(id)})`);
      }
    };
    filterSteps = ({ hasText, hasNotText, has, hasNot, visible }) => {
      const steps = [];
      if (hasText !== void 0) steps.push({ hasText: packMatch(hasText) });
      if (hasNotText !== void 0) steps.push({ hasNotText: packMatch(hasNotText) });
      if (has) steps.push({ has: has._steps });
      if (hasNot) steps.push({ hasNot: hasNot._steps });
      if (visible !== void 0) steps.push({ visible });
      const text3 = Object.entries({ hasText, hasNotText, has, hasNot, visible }).filter(([, value2]) => value2 !== void 0).map(([key, value2]) => `${key}: ${value2 instanceof Locator ? value2 : typeof value2 === "boolean" ? value2 : show(value2)}`).join(", ");
      return { steps, text: text3 };
    };
    relative = (steps) => steps.some((step) => "nth" in step || "and" in step || "or" in step || "inside" in step);
    Locator = class _Locator extends LocatorOwner {
      /** `path` leads through iframes: one list of steps per frame to enter.
       * @internal */
      constructor(_frame, _path, _steps, _text, _handles = []) {
        super();
        this._frame = _frame;
        this._path = _path;
        this._steps = _steps;
        this._text = _text;
        this._handles = _handles;
      }
      _frame;
      _path;
      _steps;
      _text;
      _handles;
      /** @internal */
      _locate(steps, text3) {
        return new _Locator(this._frame, this._path, [...this._steps, ...steps], `${this._text}.${text3}`, this._handles);
      }
      toString() {
        return this._text;
      }
      plain = false;
      /** The same locator for the methods that take a selector, which `locateOnlyVisible` leaves alone.
       * @internal */
      _plain() {
        const made = new _Locator(this._frame, this._path, this._steps, this._text, this._handles);
        made.plain = true;
        return made;
      }
      /** The steps to look with.
       * @internal */
      get _wanted() {
        return this.plain || this._handles.length || !this.page().context()._options.locateOnlyVisible ? this._steps : visibly(this._steps, true);
      }
      described;
      description() {
        return this.described ?? null;
      }
      describe(text3) {
        const made = new _Locator(this._frame, this._path, this._steps, text3, this._handles);
        made.described = text3;
        return made;
      }
      page() {
        return this._frame._page;
      }
      // ---- narrowing
      locator(selector, options2) {
        const made = typeof selector === "string" ? (() => {
          const { path, steps } = parseSelector(selector);
          const text3 = `locator(${show(selector)})`;
          return path.length ? new _Locator(this._frame, [...this._path, [...this._steps, ...path[0]], ...path.slice(1)], steps, `${this._text}.${text3}`, this._handles) : this._locate(steps, text3);
        })() : this._locate(relative(selector._steps) ? [{ inside: selector._steps }] : selector._steps, `locator(${selector})`);
        return options2 ? made.filter(options2) : made;
      }
      /** This locator, looked up inside each element that `parent` matches. */
      within(parent) {
        return parent.locator(this);
      }
      frameLocator(selector) {
        return new FrameLocator(this.locator(selector));
      }
      contentFrame() {
        return new FrameLocator(this);
      }
      visible() {
        return this.filter({ visible: true });
      }
      filter(options2 = {}) {
        const { steps, text: text3 } = filterSteps(options2);
        return this._locate(steps, `filter({ ${text3} })`);
      }
      first() {
        return this._locate([{ nth: 0 }], "first()");
      }
      last() {
        return this._locate([{ nth: -1 }], "last()");
      }
      nth(index) {
        return this._locate([{ nth: index }], `nth(${index})`);
      }
      and(other) {
        return this._locate([{ and: other._steps }], `and(${other})`);
      }
      or(other) {
        return this._locate([{ or: other._steps }], `or(${other})`);
      }
      // ---- plumbing
      limit(timeout) {
        return deadline(timeout, this.page()._timeout(), this.page()._chosen());
      }
      /** Walks into the iframes on the way, waiting for each to be there.
       * @internal */
      async _enter(limit) {
        let frame = this._frame;
        const path = this.page().context()._options.locateOnlyVisible ? this._path.map((steps) => visibly(steps, false)) : this._path;
        for (const steps of path) {
          for (; ; ) {
            const { objectId } = await frame._call("function(s, t) { return this.waitForHandle(s, [], t, true) }", [{ value: steps }, { value: limit.left() }], false, limit).catch((error) => {
              if (/__bonker_timeout__/.test(error.message)) throw new TimeoutError(`${this._text}: Timeout ${limit.limit}ms exceeded.
Call log:
  - waiting for the frame
`);
              if (/strict mode/.test(error.message)) throw new Error(error.message.replace("%LOCATOR%", this._text));
              if (isGone(error) && !this.page().isClosed() && !limit.over()) return { objectId: void 0 };
              throw error;
            });
            if (objectId) {
              const id = await this.page().driver.contentFrameId(objectId).catch(() => void 0);
              const next = id && this.page()._frameById(id);
              if (next) {
                frame = next;
                break;
              }
            }
            if (limit.over()) throw new TimeoutError(`${this._text}: Timeout ${limit.limit}ms exceeded waiting for the frame.`);
            await sleep(10);
          }
        }
        return frame;
      }
      /** One question to the page about this locator. Follows it into frames that get replaced.
       * @internal */
      async _ask(method, rest, limit, now2 = false, early = now2) {
        for (; ; ) {
          const frame = await this._enter(limit);
          try {
            return { value: await frame._ask(method, this._wanted, rest, { handles: this._handles, limit, now: now2, early }), frame };
          } catch (error) {
            if (this._path.length && isGone(error) && !this.page().isClosed() && !limit.over()) {
              await sleep(5);
              continue;
            }
            throw error;
          }
        }
      }
      async fail(action, limit, log = "", still = false) {
        const lines = [`waiting for ${this._text}`, ...log.split("\n").filter(Boolean)];
        const near = log || limit.limit < 1e3 ? "" : await this._nearest();
        const why = still && limit.spent() < 100 ? "There was nothing to wait for. The page had been still for a while and nothing was loading." : still ? `Timeout after ${(limit.spent() / 1e3).toFixed(1)} s of ${Math.round(limit.limit / 1e3)} s, because the page had stopped changing and nothing was loading.` : `Timeout ${limit.limit}ms exceeded.`;
        return new TimeoutError(`${action}: ${why}
Call log:
${lines.map((line) => `  - ${line}`).join("\n")}
${near && `
${near}
`}`);
      }
      /** What to say when nothing matched: where the page is, which part of the locator fails and what comes closest.
       * @internal */
      async _nearest() {
        const limit = deadline(1500, 1500);
        try {
          const { value: { why, near, title, blank: blank2 }, frame } = await this._ask("nearest", () => [], limit);
          const where = `${frame.url()}${title ? ` ("${title}")` : ""}`;
          if (blank2) return `The page is blank: ${where}`;
          const elsewhere = [];
          for (const other of this.page().frames()) if (other !== frame && !this._path.length && !limit.over()) {
            const count = await other._ask("count", this._wanted, () => [], { limit }).catch(() => 0);
            if (count) elsewhere.push(`It is in the frame ${other.url()}. Reach it with ${other.name() ? `frameLocator('[name="${other.name()}"]')` : "frameLocator()"}.`);
          }
          return [`Nothing matches on ${where}.${why && ` ${why}`}`, ...elsewhere, ...near.length && !elsewhere.length ? ["Closest:", ...near.map((line) => `  - ${line}`)] : []].join("\n");
        } catch {
          return "";
        }
      }
      /** Asks, and turns a refusal into the error a test author can act on. */
      async must(action, method, rest, limit, early = false) {
        try {
          const { value: value2, frame } = await this._ask(method, rest, limit, false, early);
          if ("done" in value2) return { done: value2.done, frame };
          if (value2.failed === "timeout" || value2.failed === "still") throw await this.fail(action, limit, value2.log, value2.failed === "still");
          throw new Error(`${action}: ${value2.failed === "strict" ? "Error: " : ""}${String(value2.log).replace("%LOCATOR%", this._text)}`);
        } catch (error) {
          if (error instanceof TimeoutError && error.message === "hung") throw await this.fail(action, limit, "the page did not answer");
          throw error;
        }
      }
      async read(action, what, arg, timeout) {
        await this.page().beforeRead();
        const limit = this.limit(timeout);
        return this.must(`locator.${action}`, "read", (left) => [what, arg, left], limit).then(({ done }) => done);
      }
      // ---- reading
      textContent(options2 = {}) {
        return this.read("textContent", "textContent", void 0, options2.timeout);
      }
      innerText(options2 = {}) {
        return this.read("innerText", "innerText", void 0, options2.timeout);
      }
      innerHTML(options2 = {}) {
        return this.read("innerHTML", "innerHTML", void 0, options2.timeout);
      }
      getAttribute(name, options2 = {}) {
        return this.read("getAttribute", "attribute", name, options2.timeout);
      }
      inputValue(options2 = {}) {
        return this.read("inputValue", "value", void 0, options2.timeout);
      }
      isEnabled(options2 = {}) {
        return this.read("isEnabled", "enabled", void 0, options2.timeout);
      }
      isDisabled(options2 = {}) {
        return this.read("isDisabled", "disabled", void 0, options2.timeout);
      }
      isEditable(options2 = {}) {
        return this.read("isEditable", "editable", void 0, options2.timeout);
      }
      isChecked(options2 = {}) {
        return this.read("isChecked", "checked", void 0, options2.timeout);
      }
      /** The element as an outline of roles and names. */
      ariaSnapshot(options2 = {}) {
        return this.read("ariaSnapshot", "aria", { refs: options2.mode === "ai", depth: options2.depth, boxes: options2.boxes }, options2.timeout);
      }
      async isVisible(_options) {
        const { value: value2 } = await this._ask("visible", () => [], deadline(0, 0)).catch((error) => {
          if (/strict mode/.test(error.message)) throw new Error(`locator.isVisible: ${error.message.replace("%LOCATOR%", this._text)}`);
          throw error;
        });
        return value2;
      }
      async isHidden(_options) {
        return !await this.isVisible();
      }
      async count() {
        return (await this._ask("count", () => [], deadline(0, 0))).value;
      }
      async all() {
        return Array.from({ length: await this.count() }, (_, index) => this.nth(index));
      }
      async allTextContents() {
        return (await this._ask("allTexts", () => [false], deadline(0, 0))).value;
      }
      async allInnerTexts() {
        return (await this._ask("allTexts", () => [true], deadline(0, 0))).value;
      }
      async boundingBox(options2 = {}) {
        await this.page().beforeRead();
        const limit = this.limit(options2.timeout);
        const { done, frame } = await this.must("locator.boundingBox", "read", (left) => ["box", void 0, left], limit);
        if (!done || !frame._parent) return done;
        const { x, y } = await frame._offset();
        return { ...done, x: done.x + x, y: done.y + y };
      }
      async evaluateSteps(fn, arg, all, limit) {
        if (typeof fn === "string") fn = new Function("element", `const value = (${fn}); return typeof value === 'function' ? value(element) : value`);
        for (; ; ) {
          const frame = await this._enter(limit);
          try {
            const result = await frame._evaluate(fn, arg, false, { steps: this._wanted, all, limit, handles: this._handles });
            if (result?.failed === "still" && this.page()._loading(patience.ms) && !limit.over()) continue;
            if (result?.failed === "timeout" || result?.failed === "still") throw await this.fail("locator.evaluate", limit, "", result.failed === "still");
            if (result?.failed) throw new Error(`locator.evaluate: ${result.failed === "strict" ? "Error: " : ""}${String(result.log).replace("%LOCATOR%", this._text)}`);
            return result;
          } catch (error) {
            if (error instanceof TimeoutError && error.message === "hung") throw await this.fail("locator.evaluate", limit, "the page did not answer");
            if (isGone(error) && !this.page().isClosed() && !limit.over() && /Cannot find context|Missing injected|Could not find object|Cannot find object/.test(error.message)) {
              await sleep(1);
              continue;
            }
            throw error;
          }
        }
      }
      async evaluate(fn, arg, options2 = {}) {
        await this.page().beforeRead();
        return this.evaluateSteps(fn, arg, false, this.limit(options2.timeout));
      }
      async evaluateAll(fn, arg) {
        return this.evaluateSteps(fn, arg, true, deadline(0, 0));
      }
      async evaluateHandle(fn, arg, options2 = {}) {
        return (await this.elementHandle(options2)).evaluateHandle(fn, arg);
      }
      async elementHandle(options2 = {}) {
        await this.page().beforeRead();
        const limit = this.limit(options2.timeout);
        const frame = await this._enter(limit);
        const remote = await frame._call("function(s, t, ...h) { return this.waitForHandle(s, h, t, true) }", [{ value: this._wanted }, { value: limit.left() }, ...this._handles.map((handle) => ({ objectId: handle._objectId }))], false, limit).catch(async (error) => {
          if (/__bonker_timeout__/.test(error.message)) throw await this.fail("locator.elementHandle", limit);
          throw new Error(`locator.elementHandle: ${error.message.replace("%LOCATOR%", this._text)}`);
        });
        return frame._handle(remote);
      }
      async elementHandles() {
        await this._frame._arrived();
        const limit = deadline(0, 0);
        const frame = await this._enter(limit);
        const list3 = await frame._call("function(s, ...h) { return this.find(s, h) }", [{ value: this._wanted }, ...this._handles.map((handle) => ({ objectId: handle._objectId }))], false, limit);
        const { value: count } = await frame._call("function(l) { return l.length }", [{ objectId: list3.objectId }], true, limit);
        return Promise.all(Array.from({ length: count }, async (_, index) => frame._handle(await frame._call("function(l, i) { return l[i] }", [{ objectId: list3.objectId }, { value: index }], false, limit))));
      }
      /** Waits until `fn`, run on the element, says something true. An element that is replaced is looked up again. */
      async waitForFunction(fn, arg, options2 = {}) {
        const limit = this.limit(options2.timeout);
        const ask = typeof fn === "string" ? `((element) => { const value = (${fn}); return typeof value === 'function' ? value(element) : value })` : functionText(fn);
        for (; ; ) {
          const watch = `(async (element, arg) => { const { setTimeout: later, now } = window.__bonkerClock?.real ?? { setTimeout: window.setTimeout.bind(window), now: () => performance.now() }; const end = now() + ${Math.max(1, Math.min(1e3, limit.left()))}; do { if (await ${ask}(element, arg)) return true; await new Promise((go) => later(go, 16)) } while (element.isConnected && now() < end); return false })`;
          const met = await this.evaluateSteps({ toString: () => watch }, arg, false, limit).catch((error) => {
            if (isGone(error) && !this.page().isClosed()) return sleep(1);
            throw error;
          });
          if (met) return;
          if (limit.over()) throw await this.fail("locator.waitForFunction", limit);
        }
      }
      /** The same element by what a person would call it: its role and name, its test id, its text. */
      async normalize() {
        await this.waitFor({ state: "attached" });
        const { value: value2, frame } = await this._ask("named", () => [], deadline(0, 0));
        return new _Locator(frame, [], value2[1], value2[0]);
      }
      async waitFor({ state: state2 = "visible", timeout } = {}) {
        const limit = this.limit(timeout);
        const absent = state2 === "hidden" || state2 === "detached";
        try {
          await this.must("locator.waitFor", "waitFor", (left) => [state2, left, true], limit, !absent);
        } catch (error) {
          if (absent && this._path.length && !this.page().isClosed() && !(error instanceof TimeoutError)) return;
          throw error;
        }
      }
      /** @internal */
      async _ready(state2, { timeout }) {
        await this.must("elementHandle.waitForElementState", "target", (left) => [{ strict: true, timeout: left, point: false, visible: state2 === "stable" || state2 === "editable", enabled: state2 === "enabled", editable: state2 === "editable", stable: state2 === "stable" }], this.limit(timeout));
      }
      /** @internal */
      async _expect(options2, timeout) {
        const limit = deadline(timeout, timeout);
        const once2 = timeout <= 0;
        if (once2 || options2.isNot || ["hidden", "detached", "empty", "unchecked", "readonly"].includes(options2.kind) || options2.kind === "count" && !options2.expected) await this._frame._arrived();
        const { value: value2 } = await this._ask("expect", (left) => [{ ...options2, timeout: once2 ? 1e-3 : left }], limit, true);
        if (value2.waited) {
          this.page()._unseen = true;
          this._frame._landed();
        }
        return value2;
      }
      // ---- acting
      /** Readies the element, does `act` at its point, and checks the page saw it land there. */
      async point(action, options2, target, act) {
        const limit = this.limit(options2.timeout);
        const page = this.page();
        await page._beforeAction();
        const before = options2.modifiers && await page.keyboard.hold(options2.modifiers);
        try {
          for (; ; ) {
            const { done, frame } = await this.must(`locator.${action}`, "target", (left) => [{ strict: true, timeout: left, force: options2.force, position: options2.position, scroll: options2.scroll, ...target }], limit);
            if (frame._parent && await frame._shown()) continue;
            if (options2.trial) {
              await frame._ask("landed", [], () => []).catch(() => {
              });
              return;
            }
            const offset = frame._parent ? await this.offset(frame, done, limit) : { x: 0, y: 0 };
            if (page._slowMo) await sleep(page._slowMo);
            await act(done.x + offset.x, done.y + offset.y);
            if (options2.force) break;
            const landed = await frame[target.guard === "hover" ? "_call" : "_send"]("function() { return this.landed() }", [], true, deadline(5e3, 5e3)).then(({ value: value2 }) => value2, (error) => {
              if (isGone(error) || frame._detached || error instanceof TimeoutError) return true;
              throw error;
            });
            if (landed === true) break;
            if (limit.over()) throw await this.fail(`locator.${action}`, limit, landed);
            await sleep(20);
          }
        } finally {
          if (before) await page.keyboard.hold(before);
        }
        if (!options2.noWaitAfter) await page._afterAction(limit);
      }
      /** Where the frame is once the point can be seen. A frame in another process has to ask its parent to scroll, and that takes a moment. */
      async offset(frame, { x, y }, limit) {
        const page = this.page();
        const { width, height } = page.viewportSize() ?? await page.mainFrame().evaluate(() => ({ width: innerWidth, height: innerHeight }));
        for (let look = 0; ; look++) {
          const at = await frame._offset();
          if (x + at.x >= 0 && y + at.y >= 0 && x + at.x <= width && y + at.y <= height || look === 50 || limit.over()) return at;
          await sleep(20);
        }
      }
      async click(options2 = {}) {
        await this.point("click", options2, { enabled: true, guard: "mouse" }, (x, y) => this.page().mouse.click(x, y, options2));
      }
      async dblclick(options2 = {}) {
        await this.point("dblclick", options2, { enabled: true, guard: "mouse" }, (x, y) => this.page().mouse.click(x, y, { ...options2, clickCount: 2 }));
      }
      async hover(options2 = {}) {
        await this.point("hover", options2, { guard: "hover" }, (x, y) => this.page().mouse.move(x, y));
      }
      async tap(options2 = {}) {
        if (!this.page().hasTouch()) throw new Error("locator.tap: The page does not support tap. Use hasTouch context option to enable touch support.");
        await this.point("tap", options2, { enabled: true, guard: "tap" }, (x, y) => this.page().touchscreen.tap(x, y));
      }
      async fill(value2, options2 = {}) {
        if (typeof value2 !== "string") throw new Error("locator.fill: value: expected string, got " + typeof value2);
        await this.page()._beforeAction();
        const { done } = await this.must("locator.fill", "fill", (left) => [value2, { strict: true, timeout: left, force: options2.force }], this.limit(options2.timeout));
        if (done === "type") {
          if (value2) await this.page().keyboard.insertText(value2);
          else await this.page().keyboard.press("Delete");
        }
        await this.page().afterInput();
      }
      async clear(options2 = {}) {
        await this.fill("", options2);
      }
      /** The page settles first: one that is still building may replace the element, and the focus is lost with it. */
      async focus(options2 = {}) {
        await this.page()._beforeAction();
        await this.must("locator.focus", "focus", (left) => [left], this.limit(options2.timeout));
      }
      async blur(options2 = {}) {
        await this.must("locator.blur", "blur", (left) => [left], this.limit(options2.timeout));
      }
      async press(key, options2 = {}) {
        const limit = this.limit(options2.timeout);
        await this.page()._beforeAction();
        await this.must("locator.press", "focus", (left) => [left], limit);
        await this.page().keyboard.press(key, options2);
        if (!options2.noWaitAfter) await this.page()._afterAction(limit);
      }
      async pressSequentially(text3, options2 = {}) {
        await this.focus(options2);
        await this.page().keyboard.type(text3, options2);
      }
      async type(text3, options2 = {}) {
        await this.pressSequentially(text3, options2);
      }
      async setChecked(checked, options2 = {}) {
        const name = checked ? "check" : "uncheck";
        if (await this.isChecked(options2) === checked) return;
        await this.point(name, options2, { enabled: true, guard: "mouse" }, (x, y) => this.page().mouse.click(x, y));
        if (!options2.trial && await this.isChecked(options2) !== checked) throw new Error(`locator.${name}: Clicking the checkbox did not change its state`);
      }
      async check(options2 = {}) {
        await this.setChecked(true, options2);
      }
      async uncheck(options2 = {}) {
        await this.setChecked(false, options2);
      }
      async selectOption(values, options2 = {}) {
        const given2 = values === null ? [] : Array.isArray(values) ? values : [values];
        const wanted = await Promise.all(given2.map(async (value2) => typeof value2 === "string" ? { valueOrLabel: value2 } : "_objectId" in value2 ? { index: await value2.evaluate((option) => option.index) } : value2));
        await this.page()._beforeAction();
        return (await this.must("locator.selectOption", "selectOption", (left) => [wanted, { strict: true, timeout: left, force: options2.force }], this.limit(options2.timeout))).done;
      }
      async selectText(options2 = {}) {
        await this.page()._beforeAction();
        await this.must("locator.selectText", "selectTextOf", (left) => [{ strict: true, timeout: left, force: options2.force }], this.limit(options2.timeout));
      }
      async scrollIntoViewIfNeeded(options2 = {}) {
        await this.must("locator.scrollIntoViewIfNeeded", "scroll", (left) => [left], this.limit(options2.timeout));
      }
      async dispatchEvent(type, init = {}, options2 = {}) {
        if (Object.values(init).some((value2) => value2 && typeof value2 === "object" && "_objectId" in value2)) {
          const handle = await this.elementHandle(options2);
          await handle.evaluate((element, { type: type2, init: init2 }) => {
            const Kind = /^drag|^drop$/.test(type2) ? DragEvent : Event;
            element.dispatchEvent(new Kind(type2, { bubbles: true, cancelable: true, composed: true, ...init2 }));
          }, { type, init });
          return;
        }
        await this.must("locator.dispatchEvent", "dispatch", (left) => [type, init, left], this.limit(options2.timeout));
      }
      async setInputFiles(files2, options2 = {}) {
        await this.page()._beforeAction();
        const handle = await this.elementHandle(options2);
        const target = await handle.evaluateHandle((node) => node.nodeName === "LABEL" ? node.control : node);
        await setFiles(target, files2);
      }
      async dragTo(target, options2 = {}) {
        const { mouse } = this.page();
        const limit = this.limit(options2.timeout);
        await this.point("dragTo", { ...options2, timeout: limit.limit, position: options2.sourcePosition }, { hitTest: true, guard: "hover" }, async (x, y) => {
          await mouse.move(x, y);
        });
        await mouse.down();
        await target.point(
          "dragTo",
          { ...options2, force: true, timeout: limit.limit, position: options2.targetPosition },
          { hitTest: false },
          // Entering the target and hovering over it are separate events, and a drop needs both.
          async (x, y) => {
            await mouse.move(x, y, { steps: options2.steps ?? 2 });
            await mouse.move(x, y);
          }
        );
        await mouse.up();
      }
      async drop(payload, options2 = {}) {
        const given2 = await Promise.all([payload.files ?? []].flat().map((file) => typeof file === "string" ? payloadOf(file) : file));
        const files2 = given2.map((file) => ({ name: file.name, type: file.mimeType, text: file.buffer.toString("base64") }));
        await this.evaluate((element, { files: files22, data, position }) => {
          const transfer = new DataTransfer();
          for (const file of files22) transfer.items.add(new File([Uint8Array.from(atob(file.text), (char) => char.charCodeAt(0))], file.name, { type: file.type }));
          for (const [type, value2] of Object.entries(data)) transfer.setData(type, value2);
          const { x, y, width, height } = element.getBoundingClientRect();
          for (const name of ["dragenter", "dragover", "drop"]) element.dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer, clientX: x + (position?.x ?? width / 2), clientY: y + (position?.y ?? height / 2) }));
        }, { files: files2, data: payload.data ?? {}, position: options2.position }, { timeout: options2.timeout });
      }
      async screenshot(options2 = {}) {
        await this.must("locator.screenshot", "target", (left2) => [{ strict: true, timeout: left2, stable: true, hitTest: false }], this.limit(options2.timeout));
        const box = await this.boundingBox(options2);
        if (!box) throw new Error("locator.screenshot: Element has no size");
        const scroll = await this.page().evaluate(() => ({ x: scrollX, y: scrollY }));
        const left = Math.floor(box.x + scroll.x + 1e-3);
        const top = Math.floor(box.y + scroll.y + 1e-3);
        return this.page()._shoot({ ...options2, clip: { x: left, y: top, width: Math.ceil(box.x + scroll.x + box.width - 1e-3) - left, height: Math.ceil(box.y + scroll.y + box.height - 1e-3) - top } }, true);
      }
      /** Draws a box round every element that fits now, until `hideHighlight` or the next page. */
      async highlight({ style } = {}) {
        const css = typeof style === "string" ? style : Object.entries(style ?? {}).map(([name2, value2]) => `${name2.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${value2}`).join(";");
        const name = this.toString();
        await this.hideHighlight();
        await this.evaluateAll((elements, { css: css2, name: name2 }) => {
          for (const element of elements) {
            const { x, y, width, height } = element.getBoundingClientRect();
            const box = document.createElement("bonker-highlight");
            box.dataset.locator = name2;
            box.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;left:${x}px;top:${y}px;width:${width}px;height:${height}px;background:rgb(111 168 220 / 50%);${css2}`;
            document.documentElement.append(box);
          }
        }, { css, name });
        return { dispose: () => this.hideHighlight(), [Symbol.asyncDispose]: () => this.hideHighlight() };
      }
      async hideHighlight() {
        await this._frame.evaluate((name) => {
          for (const box of document.querySelectorAll("bonker-highlight")) if (name === "" || box.dataset.locator === name) box.remove();
        }, this.toString());
      }
      /** Where this element is at exact times, in milliseconds from now. See `page.track`.
       * @internal */
      async _track(options2) {
        return (await this._ask("track", () => [options2], deadline(0, 0))).value;
      }
      /** The code that finds this element in a test, such as `getByRole('button', { name: 'Save' })`. */
      async toCode(options2 = {}) {
        await this.waitFor({ state: "attached", ...options2 });
        return (await this._ask("naming", () => [], deadline(0, 0))).value ?? "";
      }
    };
    FrameLocator = class _FrameLocator extends LocatorOwner {
      constructor(holder) {
        super();
        this.holder = holder;
      }
      holder;
      /** @internal */
      _locate(steps, text3) {
        const { _frame, _path, _steps, _text } = this.holder;
        return new Locator(_frame, [..._path, _steps], steps, `${_text}.contentFrame().${text3}`);
      }
      locator(selector, options2) {
        const made = typeof selector === "string" ? this._locate(parseSelector(selector).steps, `locator(${show(selector)})`) : this._locate(selector._steps, String(selector));
        return options2 ? made.filter(options2) : made;
      }
      frameLocator(selector) {
        return new _FrameLocator(this.locator(selector));
      }
      owner() {
        return this.holder;
      }
      first() {
        return new _FrameLocator(this.holder.first());
      }
      last() {
        return new _FrameLocator(this.holder.last());
      }
      nth(index) {
        return new _FrameLocator(this.holder.nth(index));
      }
    };
    quote = (text3) => `'${text3.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
    JSHandle = class {
      /** @internal */
      constructor(realm, _remote) {
        this.realm = realm;
        this._remote = _remote;
        this._objectId = _remote.objectId;
        this.inline = _remote.value;
      }
      realm;
      _remote;
      /** @internal */
      _objectId;
      inline;
      async evaluate(fn, arg) {
        if (typeof fn === "string") return this.realm._evaluate(fn, this, false);
        return this.realm._evaluate(wrap2(fn), [this, arg], false);
      }
      async evaluateHandle(fn, arg) {
        return this.realm._evaluate(typeof fn === "string" ? fn : wrap2(fn), typeof fn === "string" ? this : [this, arg], true);
      }
      async jsonValue() {
        return this._objectId ? this.evaluate((value2) => value2) : this.inline;
      }
      async getProperty(name) {
        return this.evaluateHandle((value2, key) => value2[key], name);
      }
      async getProperties() {
        const out = /* @__PURE__ */ new Map();
        for (const name of await this.evaluate((value2) => Object.keys(value2))) out.set(name, await this.getProperty(name));
        return out;
      }
      asElement() {
        return null;
      }
      async dispose() {
        if (this._objectId) this.realm._release(this._objectId);
      }
      async [Symbol.asyncDispose]() {
        await this.dispose();
      }
      toString() {
        return this._remote.description ?? String(this.inline);
      }
    };
    wrap2 = (fn) => `((f) => ([value, arg]) => f(value, arg))(${functionText(fn)})`;
    ElementHandle = class extends JSHandle {
      /** @internal */
      constructor(_frame, remote) {
        super(_frame, remote);
        this._frame = _frame;
      }
      _frame;
      /** The same actions as a locator, aimed at exactly this element. */
      get self() {
        return new Locator(this._frame, [], [{ handle: 0 }], "elementHandle", [this]);
      }
      asElement() {
        return this;
      }
      async contentFrame() {
        const id = await this._frame._page.driver.contentFrameId(this._objectId);
        return id && id !== this._frame._id ? this._frame._page._frameById(id) ?? null : null;
      }
      async ownerFrame() {
        return this._frame;
      }
      boundingBox() {
        return this.self.boundingBox();
      }
      screenshot(options2) {
        return this.self.screenshot(options2);
      }
      click(options2) {
        return this.self.click(options2);
      }
      dblclick(options2) {
        return this.self.dblclick(options2);
      }
      hover(options2) {
        return this.self.hover(options2);
      }
      tap(options2) {
        return this.self.tap(options2);
      }
      fill(value2, options2) {
        return this.self.fill(value2, options2);
      }
      type(text3, options2) {
        return this.self.pressSequentially(text3, options2);
      }
      press(key, options2) {
        return this.self.press(key, options2);
      }
      focus() {
        return this.self.focus();
      }
      check(options2) {
        return this.self.check(options2);
      }
      uncheck(options2) {
        return this.self.uncheck(options2);
      }
      setChecked(checked, options2) {
        return this.self.setChecked(checked, options2);
      }
      selectOption(values, options2) {
        return this.self.selectOption(values, options2);
      }
      selectText(options2) {
        return this.self.selectText(options2);
      }
      setInputFiles(files2, options2) {
        return this.self.setInputFiles(files2, options2);
      }
      scrollIntoViewIfNeeded(options2) {
        return this.self.scrollIntoViewIfNeeded(options2);
      }
      textContent() {
        return this.self.textContent();
      }
      innerText() {
        return this.self.innerText();
      }
      innerHTML() {
        return this.self.innerHTML();
      }
      inputValue(options2) {
        return this.self.inputValue(options2);
      }
      getAttribute(name) {
        return this.self.getAttribute(name);
      }
      isVisible() {
        return this.self.isVisible();
      }
      isHidden() {
        return this.self.isHidden();
      }
      isEnabled() {
        return this.self.isEnabled();
      }
      isDisabled() {
        return this.self.isDisabled();
      }
      isEditable() {
        return this.self.isEditable();
      }
      isChecked() {
        return this.self.isChecked();
      }
      dispatchEvent(type, init) {
        return this.self.dispatchEvent(type, init);
      }
      waitForElementState(state2, options2 = {}) {
        return state2 === "visible" || state2 === "hidden" ? this.self.waitFor({ state: state2, ...options2 }) : this.self._ready(state2, options2);
      }
      async $(selector, { strict } = {}) {
        return one2(await this.self.locator(selector).elementHandles(), selector, Boolean(strict));
      }
      async waitForSelector(selector, options2 = {}) {
        const locator = options2.strict ? this.self.locator(selector) : this.self.locator(selector).first();
        await locator.waitFor(options2);
        return options2.state === "hidden" || options2.state === "detached" ? null : (await locator.elementHandles())[0] ?? null;
      }
      async $$(selector) {
        return this.self.locator(selector).elementHandles();
      }
      async $eval(selector, fn, arg) {
        return this.self.locator(selector).first().evaluate(fn, arg);
      }
      async $$eval(selector, fn, arg) {
        return this.self.locator(selector).evaluateAll(fn, arg);
      }
    };
    index_default = '"use strict";var __bonkerModule=(()=>{var Ie=Object.defineProperty;var Ht=Object.getOwnPropertyDescriptor;var Dt=Object.getOwnPropertyNames;var Bt=Object.prototype.hasOwnProperty;var Pt=(e,n)=>{for(var t in n)Ie(e,t,{get:n[t],enumerable:!0})},Ft=(e,n,t,r)=>{if(n&&typeof n=="object"||typeof n=="function")for(let o of Dt(n))!Bt.call(e,o)&&o!==t&&Ie(e,o,{get:()=>n[o],enumerable:!(r=Ht(n,o))||r.enumerable});return e};var qt=e=>Ft(Ie({},"__esModule",{value:!0}),e);var Rn={};Pt(Rn,{customEngines:()=>Ve,engine:()=>Ot});var H=e=>{let n=e.parentNode;if(n)return n.nodeType===11?n.host??void 0:n.nodeType===1?n:void 0},C=e=>e instanceof HTMLFormElement?"FORM":e.tagName.toUpperCase(),T=e=>e.replace(/[\\u200b\\u00ad]/g,"").trim().replace(/\\s+/g," "),De=new Map,Be=new Map,Pe=new Map,de=new Map,q=0;function V(e){q++===0&&(De=new Map,Be=new Map,Pe=new Map,de=new Map);try{return e()}finally{q--}}var P=e=>{if(!q)return getComputedStyle(e);let n=De.get(e);return n||De.set(e,n=(e.ownerDocument.defaultView??window).getComputedStyle(e)),n},tt=e=>{let n=e.ownerDocument.createRange();n.selectNode(e);let t=n.getBoundingClientRect();return t.width>0&&t.height>0},jt=!("chrome"in window)&&/AppleWebKit/.test(navigator.userAgent)&&!/Chrome|HeadlessChrome/.test(navigator.userAgent);function nt(e,n){if(jt){let t=e.closest("details,summary");if(t!==e&&t?.nodeName==="DETAILS"&&!t.open)return!1}else if(!e.checkVisibility())return!1;return n.visibility==="visible"}function A(e){if(!e.isConnected)return!1;let n=P(e);if(n.display==="contents"){for(let r=e.firstChild;r;r=r.nextSibling)if(r.nodeType===1&&A(r)||r.nodeType===3&&tt(r))return!0;return!1}if(!nt(e,n))return!1;let t=e.getBoundingClientRect();return t.width>0&&t.height>0}var rt=e=>{let n=e.nodeName;return n==="SCRIPT"||n==="NOSCRIPT"||n==="STYLE"||!!e.ownerDocument?.head?.contains(e)};function k(e){let n=q?Pe.get(e):void 0;if(n)return n;let t={full:"",normalized:"",immediate:[]};if(!rt(e)){if(e instanceof HTMLInputElement&&(e.type==="submit"||e.type==="button"))t.full=e.value,t.immediate.push(e.value);else{let r="";for(let o=e.firstChild;o;o=o.nextSibling)o.nodeType===3?(t.full+=o.nodeValue,r+=o.nodeValue):o.nodeType!==8&&(r&&t.immediate.push(r),r="",o.nodeType===1&&(t.full+=k(o).full));r&&t.immediate.push(r),e.shadowRoot&&(t.full+=k(e.shadowRoot).full)}t.full&&(t.normalized=T(t.full))}return q&&Pe.set(e,t),t}var qe=rt,ot=e=>/^(STYLE|SCRIPT|NOSCRIPT|TEMPLATE)$/.test(e.nodeName);function $(e){if(ot(e))return!0;let n=P(e),t=e.nodeName==="SLOT";if(n.display==="contents"&&!t){for(let o=e.firstChild;o;o=o.nextSibling)if(o.nodeType===1&&!$(o)||o.nodeType===3&&tt(o))return!1;return!0}return!(e.nodeName==="OPTION"&&e.closest("select"))&&!t&&!nt(e,n)?!0:it(e)}function it(e){let n=Be.get(e);if(n===void 0||!q){if(n=!1,e.parentElement?.shadowRoot&&!e.assignedSlot&&(n=!0),n||(n=P(e).display==="none"||e.getAttribute("aria-hidden")==="true"),!n){let t=H(e);t&&(n=it(t))}q&&Be.set(e,n)}return n}var Ut=new Set("alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img insertion link list listbox listitem log main mark marquee math meter menu menubar menuitem menuitemcheckbox menuitemradio navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem".split(" ")),Vt="article:not([role]),aside:not([role]),main:not([role]),nav:not([role]),section:not([role]),[role=article],[role=complementary],[role=main],[role=navigation],[role=region]",Ke=e=>e.hasAttribute("aria-label")||e.hasAttribute("aria-labelledby"),Qe=e=>n=>n.closest(Vt)?null:e,_t={button:"button",checkbox:"checkbox",image:"button",number:"spinbutton",radio:"radio",range:"slider",reset:"button",submit:"button",file:"button"},Gt={A:e=>e.hasAttribute("href")?"link":null,AREA:e=>e.hasAttribute("href")?"link":null,ARTICLE:"article",ASIDE:"complementary",BLOCKQUOTE:"blockquote",BUTTON:"button",CAPTION:"caption",CODE:"code",DATALIST:"listbox",DD:"definition",DEL:"deletion",DETAILS:"group",DFN:"term",DIALOG:"dialog",DT:"term",EM:"emphasis",FIELDSET:"group",FIGURE:"figure",FOOTER:Qe("contentinfo"),HEADER:Qe("banner"),FORM:e=>Ke(e)?"form":null,H1:"heading",H2:"heading",H3:"heading",H4:"heading",H5:"heading",H6:"heading",HR:"separator",HTML:"document",IMG:e=>e.getAttribute("alt")===""&&!e.getAttribute("title")&&!st(e)&&!Fe(e)?"presentation":"img",INPUT:e=>{let n=e.type.toLowerCase(),t=e.getAttribute("list"),o=(t?e.getRootNode().getElementById?.(t):null)?.nodeName==="DATALIST";return n==="search"?o?"combobox":"searchbox":["email","tel","text","url",""].includes(n)?o?"combobox":"textbox":n==="hidden"?null:_t[n]??"textbox"},INS:"insertion",LI:"listitem",MAIN:"main",MARK:"mark",MATH:"math",MENU:"list",METER:"meter",NAV:"navigation",OL:"list",OPTGROUP:"group",OPTION:"option",OUTPUT:"status",P:"paragraph",PROGRESS:"progressbar",SEARCH:"search",SECTION:e=>Ke(e)?"region":null,SELECT:e=>e.hasAttribute("multiple")||e.size>1?"listbox":"combobox",STRONG:"strong",SUB:"subscript",SUP:"superscript",SVG:"img",TABLE:"table",TBODY:"rowgroup",TD:e=>Wt(e)?"gridcell":"cell",TEXTAREA:"textbox",TFOOT:"rowgroup",TH:e=>{let n=e.getAttribute("scope");if(n==="col"||n==="colgroup")return"columnheader";if(n==="row"||n==="rowgroup")return"rowheader";let t=e.nextElementSibling,r=e.previousElementSibling,o=i=>i?.nodeName==="TD"&&!!(i.textContent?.trim()||i.children.length);return!t&&!r?e.parentElement?.nodeName==="TR"&&(e.closest("table")?.rows.length??2)<=1?null:"columnheader":t?.nodeName==="TH"&&r?.nodeName==="TH"?"columnheader":o(t)||o(r)?"rowheader":"columnheader"},THEAD:"rowgroup",TIME:"time",TR:"row",UL:"list"},Wt=e=>{let n=e.closest("table"),t=n?Ue(n):"";return t==="grid"||t==="treegrid"},zt={DD:["DL","DIV"],DIV:["DL"],DT:["DL","DIV"],LI:["OL","UL"],TBODY:["TABLE"],TD:["TR"],TFOOT:["TABLE"],TH:["TR"],THEAD:["TABLE"],TR:["THEAD","TBODY","TFOOT","TABLE"]},Xt=["atomic","busy","controls","current","describedby","details","dropeffect","flowto","grabbed","hidden","keyshortcuts","live","owns","relevant","roledescription"],st=e=>Xt.some(n=>e.hasAttribute(`aria-${n}`))||e.hasAttribute("aria-label")||e.hasAttribute("aria-labelledby"),Fe=e=>!Number.isNaN(Number(String(e.getAttribute("tabindex"))))&&e.hasAttribute("tabindex");function je(e){if(lt(e))return!1;let n=C(e);return["BUTTON","DETAILS","SELECT","TEXTAREA"].includes(n)?!0:n==="A"||n==="AREA"?e.hasAttribute("href")||Fe(e):n==="INPUT"?!e.hidden&&e.type!=="hidden":Fe(e)}var ne=e=>e==="none"||e==="presentation",at=e=>st(e)||je(e),Ue=e=>(e.getAttribute("role")??"").split(" ").map(n=>n.trim()).find(n=>Ut.has(n))??null;function Yt(e){let n=Gt[C(e)],t=typeof n=="function"?n(e):n??null;if(!t)return null;let r=e;for(;;){let o=H(r);if(!o||!zt[C(r)]?.includes(C(o)))return t;let i=Ue(o);if(ne(i)&&!at(o))return i;r=o}}function x(e){if(q&&de.has(e))return de.get(e);let n=Ue(e),t=!n||ne(n)&&at(e)?Yt(e):n;return q&&de.set(e,t),t}var me=(e,n)=>{if(!n)return[];let t=e.getRootNode(),r=[];for(let o of n.split(/\\s+/)){if(!o)continue;let i=t.getElementById?.(o);i&&!r.includes(i)&&r.push(i)}return r};function ct(e){let n=e.getAttribute("aria-labelledby");if(n===null)return null;let t=me(e,n);return t.length?t:null}var I=e=>e.split("\\xA0").map(n=>n.replace(/[\\u200b\\u00ad]/g,"").replace(/\\s+/g," ")).join("\\xA0").trim();function He(e,n){let t=n?getComputedStyle(e,n):P(e),{content:r}=t;if(!r||r==="none"||r==="normal"||n&&(t.display==="none"||t.visibility==="hidden"))return;let o=[],i=r.replace(/^.*?\\s\\/\\s(?=["\'])/,"");for(let a of(i||r).matchAll(/"((?:[^"\\\\]|\\\\.)*)"|attr\\(([\\w-]+)\\)|counters?\\([^)]*\\)/g))a[1]!==void 0?o.push(a[1].replace(/\\\\(["\\\\])/g,"$1")):a[2]&&o.push(e.getAttribute(a[2])??"");if(!o.length)return;let s=o.join("");return n&&t.display!=="inline"?` ${s} `:s}var Jt=new Set("button cell checkbox columnheader gridcell heading link menuitem menuitemcheckbox menuitemradio option radio row rowheader switch tab tooltip treeitem".split(" ")),Kt=new Set(["",..."caption code contentinfo definition deletion emphasis insertion list listitem mark none paragraph presentation region row rowgroup section strong subscript superscript table term time".split(" ")]),fe=(e,n,t)=>({visited:e.visited,includeHidden:e.includeHidden,via:{hidden:$(n)},label:t==="label",labelledBy:t==="labelledBy",describedBy:t==="describedBy"}),te=(e,n)=>[...e].map(t=>U(t,{...fe(n,t,"label")})).filter(Boolean).join(" ");function U(e,n){let{visited:t}=n;if(t.has(e))return"";let r={...n,place:n.place==="self"?"inside":n.place};if(!n.includeHidden&&(ot(e)||!n.via?.hidden&&$(e)))return t.add(e),"";let o=ct(e);if(!n.labelledBy&&o){let u=o.map(d=>U(d,fe(n,d,"labelledBy"))).join(" ");if(u)return u}let i=x(e)??"",s=C(e),a=e.labels;if((n.label||n.labelledBy||n.place==="inside")&&!o?.includes(e)){if(i==="textbox")return t.add(e),s==="INPUT"||s==="TEXTAREA"?e.value:e.textContent??"";if(i==="combobox"||i==="listbox"){t.add(e);let u;if(s==="SELECT"){let d=e;u=[...d.selectedOptions],!u.length&&d.options.length&&u.push(d.options[0])}else{let d=i==="combobox"?Ze(e,"*").find(f=>x(f)==="listbox"):e;u=d?Ze(d,\'[aria-selected="true"]\').filter(f=>x(f)==="option"):[]}return!u.length&&s==="INPUT"?e.value:u.map(d=>U(d,r)).join(" ")}if(["progressbar","scrollbar","slider","spinbutton","meter"].includes(i))return t.add(e),e.getAttribute("aria-valuetext")??e.getAttribute("aria-valuenow")??e.getAttribute("value")??"";if(i==="menu")return t.add(e),""}let c=e.getAttribute("aria-label")??"";if(I(c))return t.add(e),c;if(!ne(i)){let u=e.getAttribute("title")??"",d=e.getAttribute("alt")??"";if(s==="INPUT"){let{type:m,value:p}=e;if(["button","submit","reset"].includes(m))return t.add(e),I(p)?p:m==="submit"?"Submit":m==="reset"?"Reset":u;if(m==="image")return t.add(e),a?.length&&!o?te(a,n):I(d)?d:I(u)?u:"Submit";if(m==="file"&&!o)return t.add(e),a?.length?te(a,n):"Choose File"}if(!o&&s==="BUTTON"&&a?.length)return t.add(e),te(a,n);if(!o&&s==="OUTPUT")return t.add(e),a?.length?te(a,n):u;if(!o&&(s==="INPUT"||s==="TEXTAREA"||s==="SELECT"))return t.add(e),a?.length?te(a,n):!(s==="TEXTAREA"||s==="INPUT"&&["text","password","search","tel","email","url"].includes(e.type))||u?u:e.getAttribute("placeholder")??"";let f={FIELDSET:"LEGEND",FIGURE:"FIGCAPTION",TABLE:"CAPTION"}[s];if(f&&!o){t.add(e);let m=[...e.children].find(p=>C(p)===f);return m?U(m,{...r,...fe(n,m,"native"),place:r.place,via:{hidden:$(m)},label:!0}):s==="TABLE"?e.getAttribute("summary")??"":u}if(s==="IMG"||s==="AREA")return t.add(e),I(d)?d:u;if(s==="SVG"||e.ownerSVGElement){t.add(e);for(let m of e.children)if(C(m)==="TITLE"&&m.ownerSVGElement)return U(m,{...r,labelledBy:!0,via:{hidden:$(m)}})}if(e.ownerSVGElement&&s==="A"){let m=e.getAttribute("xlink:title")??"";if(I(m))return t.add(e),m}}let l=s==="SUMMARY"&&!ne(i);if(Jt.has(i)||n.place==="inside"&&Kt.has(i)||l||n.label||n.labelledBy||n.describedBy){t.add(e);let u=Qt(e,r);if(n.place==="self"?I(u):u)return u}if(!ne(i)||s==="IFRAME"){t.add(e);let u=e.getAttribute("title")??"";if(I(u))return u}return t.add(e),""}var Ze=(e,n)=>{let t=[...e.querySelectorAll(n)];for(let r of me(e,e.getAttribute("aria-owns")))r.matches(n)&&t.push(r),t.push(...r.querySelectorAll(n));return t};function Qt(e,n){let t=[He(e,"::before")??""],r=(i,s)=>{if(!(s&&i.assignedSlot)){if(i.nodeType===3)t.push(i.textContent??"");else if(i.nodeType===1){let a=P(i).display==="inline"&&i.nodeName!=="BR",c=U(i,n);t.push(a?c:` ${c} `)}}},o=He(e);if(o!==void 0)t.push(o);else{let i=e.nodeName==="SLOT"?e.assignedNodes():[];if(i.length)for(let s of i)r(s,!1);else{for(let s of e.childNodes)r(s,!0);if(e.shadowRoot)for(let s of e.shadowRoot.childNodes)r(s,!0);for(let s of me(e,e.getAttribute("aria-owns")))r(s,!0)}}return t.push(He(e,"::after")??""),t.join("")}var Zt=new Set("caption code definition deletion emphasis generic insertion mark paragraph presentation strong subscript suggestion superscript term time".split(" "));function L(e,n=!1){return Zt.has(x(e)??"")?"":I(U(e,{visited:new Set,includeHidden:n,place:"self"}))}function he(e,n=!1){return e.hasAttribute("aria-describedby")?I(me(e,e.getAttribute("aria-describedby")).map(t=>U(t,fe({visited:new Set,includeHidden:n},t,"describedBy"))).join(" ")):e.hasAttribute("aria-description")?I(e.getAttribute("aria-description")??""):I(e.getAttribute("title")??"")}function pe(e){let n=ct(e);if(n)return n.map(k);let t=e.getAttribute("aria-label");return t?.trim()?[{full:t,normalized:T(t),immediate:[t]}]:["BUTTON","METER","OUTPUT","PROGRESS","SELECT","TEXTAREA"].includes(e.nodeName)||e.nodeName==="INPUT"&&e.type!=="hidden"?[...e.labels??[]].map(k):[]}function lt(e){let n=C(e);if(!["BUTTON","INPUT","SELECT","TEXTAREA","OPTION","OPTGROUP"].includes(n))return!1;if(e.hasAttribute("disabled")||n==="OPTION"&&e.closest("optgroup[disabled]"))return!0;let t=e.closest("fieldset[disabled]");return!!(t&&!t.querySelector(":scope > legend")?.contains(e))}var et=new Set("application button composite gridcell group input link menuitem scrollbar separator tab checkbox columnheader combobox grid listbox menu menubar menuitemcheckbox menuitemradio option radio radiogroup row rowheader searchbox select slider spinbutton switch tablist textbox toolbar tree treegrid treeitem".split(" "));function D(e){if(lt(e))return!0;let n=(t,r)=>{if(!t)return!1;if(r||et.has(x(t)??"")){let o=(t.getAttribute("aria-disabled")??"").toLowerCase();if(o==="true")return!0;if(o==="false")return!1}return n(H(t),!1)};return et.has(x(e)??"")&&n(e,!0)}function ut(e){let n=C(e);return n==="SELECT"?!1:n==="INPUT"||n==="TEXTAREA"?e.hasAttribute("readonly"):["checkbox","combobox","grid","gridcell","listbox","radiogroup","slider","spinbutton","textbox","columnheader","rowheader","searchbox","switch","treegrid"].includes(x(e)??"")?e.getAttribute("aria-readonly")==="true":e.isContentEditable?!1:void 0}function X(e){if(e instanceof HTMLInputElement&&(e.type==="checkbox"||e.type==="radio"))return e.indeterminate&&e.type==="checkbox"?"mixed":e.checked;if(["checkbox","menuitemcheckbox","option","radio","switch","menuitemradio","treeitem"].includes(x(e)??"")){let n=e.getAttribute("aria-checked");return n==="mixed"?"mixed":n==="true"}}var ge=e=>x(e)==="button"?e.getAttribute("aria-pressed")==="mixed"?"mixed":e.getAttribute("aria-pressed")==="true":!1,be=e=>{if(C(e)==="DETAILS")return e.open;let n=e.getAttribute("aria-expanded");return n===null?void 0:n==="true"},we=e=>C(e)==="OPTION"?e.selected:["gridcell","option","row","tab","rowheader","columnheader","treeitem"].includes(x(e)??"")&&e.getAttribute("aria-selected")==="true",Ee=e=>{let n=/^H([1-6])$/.exec(C(e));if(n)return Number(n[1]);let t=Number(e.getAttribute("aria-level"));return["heading","listitem","row","treeitem"].includes(x(e)??"")&&Number.isInteger(t)&&t>=1?t:0};var Se=e=>new RegExp(e.source,e.flags.replace(/[gy]/g,""));function _(e,n=!1){if("source"in e){let o=Se(e);return i=>o.test(i.full)}let t=T(e.text);if(e.exact)return n?o=>!t&&!o.immediate.length||o.immediate.some(i=>T(i)===t):o=>o.normalized===t;let r=t.toLowerCase();return o=>o.normalized.toLowerCase().includes(r)}var ht=e=>{if("source"in e){let t=Se(e);return r=>t.test(r)}let n=e.text.toLowerCase();return e.exact?t=>t===e.text:t=>t.toLowerCase().includes(n)},dt=e=>{if("source"in e)return ht(e);let n=T(e.text);return e.exact?t=>t===n:t=>t.toLowerCase().includes(n.toLowerCase())};function se(e){let n=[],t=r=>{r.shadowRoot&&(n.push(r.shadowRoot),t(r.shadowRoot));for(let o of r.querySelectorAll("*"))o.shadowRoot&&(n.push(o.shadowRoot),t(o.shadowRoot))};return t(e),n}function re(e,n,t=se(e)){let r=[...e.querySelectorAll(n)];if(!t.length)return r;for(let o of t)r.push(...o.querySelectorAll(n));return xe(r)}function xe(e){if(e.length<2)return e;let n=r=>{let o=[];for(let i=r;i;i=i.parentNode??i.host??null)o.unshift(i);return o},t=new Map(e.map(r=>[r,n(r)]));return[...t.keys()].sort((r,o)=>{let i=t.get(r),s=t.get(o),a=0;for(;a<i.length&&a<s.length&&i[a]===s[a];)a++;return a===i.length?-1:a===s.length?1:i[a].nodeType===11?-1:s[a].nodeType===11?1:i[a].compareDocumentPosition(s[a])&4?-1:1})}var pt=["near","left-of","right-of","above","below"],en=[...pt,"has-text","text-is","text-matches","text","visible","nth-match","light"],gt=/:(?:near|left-of|right-of|above|below|has-text|text-is|text-matches|text|visible|nth-match|light)\\b/;function ie(e,n){let t=e[n];if(t==="\\\\")return n+2;if(t===\'"\'||t==="\'"){let i=n+1;for(;i<e.length&&e[i]!==t;)i+=e[i]==="\\\\"?2:1;return i+1}let r=t==="("?")":"]",o=n+1;for(;o<e.length&&e[o]!==r;)o=/[("\'[\\\\]/.test(e[o])?ie(e,o):o+1;return o+1}function Ae(e,n){let t=[],r=0;for(let o=0;o<e.length;){if(/[("\'[\\\\]/.test(e[o])){o=ie(e,o);continue}e[o]===n&&(t.push(e.slice(r,o)),r=o+1),o++}return t.push(e.slice(r)),t.map(o=>o.trim())}function tn(e,n){let t={css:"",extras:[],scope:!1,joint:n};for(let r=0;r<e.length;)if(e[r]===":"&&e[r+1]!==":"){let o=/^:([\\w-]+)/.exec(e.slice(r))?.[1]??"",i=r+1+o.length,s=e[i]==="("?ie(e,i):i,a=e.slice(i+1,Math.max(i+1,s-1));en.includes(o)?t.extras.push({name:o,body:a}):o==="scope"?t.scope=!0:["is","not","has","where"].includes(o)&&gt.test(a)?t.extras.push({name:o,body:a}):t.css+=e.slice(r,s),r=s}else if(/[("\'[\\\\]/.test(e[r])){let o=ie(e,r);t.css+=e.slice(r,o),r=o}else t.css+=e[r++];return t.css||="*",t}var ft=new Map;function Te(e){let n=ft.get(e);return n||(n=Ae(e,",").map(t=>{let r=[],o=0,i=" ",s=a=>{let c=t.slice(o,a).trim();c&&r.push(tn(c,i))};for(let a=0;a<t.length;){if(/[("\'[\\\\]/.test(t[a])){a=ie(t,a);continue}let c=/^(\\s*[>+~]\\s*|\\s+)/.exec(t.slice(a));c?(s(a),i=c[0].trim()||" ",a+=c[0].length,o=a):a++}return s(t.length),r}),ft.set(e,n),n)}var ye=e=>{let n=e.trim();return/^(["\']).*\\1$/s.test(n)?n.slice(1,-1).replace(/\\\\(.)/g,"$1"):n};function nn(e,n,t,r){let o={"right-of":n.left-t.right,"left-of":t.left-n.right,above:t.top-n.bottom,below:n.top-t.bottom};if(e==="near"){let s=Object.values(o).reduce((a,c)=>a+Math.max(c,0),0);return s>(r??50)?void 0:s}let i=o[e];if(!(i<0||r!==void 0&&i>r))return i+(e.endsWith("-of")?Math.max(t.bottom-n.bottom,0)+Math.max(n.top-t.top,0):Math.max(n.left-t.left,0)+Math.max(t.right-n.right,0))}var K;function rn(e,n,t,r){let o=K.anchors.get(t);if(!o){let a=Ae(t,","),c=a.length>1&&/^[\\d.]+$/.test(a.at(-1))?Number(a.pop()):void 0;if(!a[0])throw new Error(`"${n}" engine expects a selector list and optional maximum distance in pixels`);K.anchors.set(t,o={found:ve(r,a.join(", ")),limit:c})}let i=e.getBoundingClientRect(),s=o.found.filter(a=>a!==e).map(a=>nn(n,i,a.getBoundingClientRect(),o.limit)).filter(a=>a!==void 0);return s.length?(K.score.set(e,Math.min(...s)),!0):!1}function on(e,{css:n,extras:t,scope:r},o){return r&&e!==(o.nodeType===9?o.documentElement:o)||n!=="*"&&!e.matches(n)?!1:t.every(({name:i,body:s})=>{if(pt.includes(i))return rn(e,i,s,o);switch(i){case"visible":return A(e);case"has-text":return!qe(e)&&_({text:ye(s)})(k(e));case"text":return oe(e,_({text:ye(s)}));case"text-is":return oe(e,_({text:ye(s),exact:!0},!0));case"text-matches":{let[a,c]=Ae(s,",").map(ye);return oe(e,_({source:a,flags:c??""}))}case"light":return e.matches(s)&&e.getRootNode()===o.getRootNode();case"nth-match":{let[a,c]=[s.slice(0,s.lastIndexOf(",")),s.slice(s.lastIndexOf(",")+1)];return ve(o,a)[Number(c)-1]===e}case"has":return ve(e,s).length>0;case"not":return!Te(s).some(a=>G(e,a,o));default:return Te(s).some(a=>G(e,a,o))}})}function G(e,n,t,r=n.length-1){let o=n[r];if(!on(e,o,t))return!1;if(r===0)return!0;let i=s=>s===t?void 0:H(s);if(o.joint===">"){let s=i(e);return!!(s&&G(s,n,t,r-1))}if(o.joint===" "){for(let s=i(e);s;s=i(s))if(G(s,n,t,r-1))return!0;return!1}if(e===t)return!1;if(o.joint==="+"){let s=e.previousElementSibling;return!!(s&&G(s,n,t,r-1))}for(let s=e.previousElementSibling;s;s=s.previousElementSibling)if(G(s,n,t,r-1))return!0;return!1}var sn=e=>/(^|,)\\s*[>+~]/.test(e)?Ae(e,",").map(n=>n.replace(/^([>+~])/,":scope $1")).join(", "):e;function ve(e,n){let t=sn(n),r=se(e);if(!gt.test(t)&&!r.length){let a=[...e.querySelectorAll(t)];if(e.nodeType===9||!/[\\s>+~]/.test(t.trim()))return a;let c=Te(t);return c.every(l=>l.length===1)?a:a.filter(l=>c.some(u=>G(l,u,e)))}let i=Te(t),s=new Set;for(let a of i){let c=K,l=K={score:new Map,anchors:new Map};try{let u=re(e,a.at(-1).css,r).filter(d=>G(d,a,e));l.score.size&&u.sort((d,f)=>(l.score.get(d)??1/0)-(l.score.get(f)??1/0)||0);for(let d of u)s.add(d)}finally{K=c}}return i.length>1?xe([...s]):[...s]}function oe(e,n){if(qe(e)||!n(k(e)))return!1;for(let t of e.children)if(n(k(t)))return!1;return!(e.shadowRoot&&n(k(e.shadowRoot)))}function an(e,n){let t=e.nodeType===9?e:e.ownerDocument,r=n.startsWith("/")&&e.nodeType!==9?`.${n}`:n,o=t.evaluate(r,e,null,7,null),i=[];for(let s=0;s<o.snapshotLength;s++){let a=o.snapshotItem(s);a?.nodeType===1&&i.push(a)}return i}function cn(e,n,t){let r=t.name&&dt(t.name),o=t.description&&dt(t.description);return re(e,"*").filter(i=>x(i)!==n||t.selected!==void 0&&we(i)!==t.selected||t.checked!==void 0&&(X(i)??!1)!==t.checked||t.pressed!==void 0&&ge(i)!==t.pressed||t.expanded!==void 0&&be(i)!==t.expanded||t.level!==void 0&&Ee(i)!==t.level||t.disabled!==void 0&&D(i)!==t.disabled||!t.includeHidden&&$(i)||r&&!r(L(i,t.includeHidden))?!1:!o||o(he(i,t.includeHidden)))}var bt=new Map,mt=new WeakMap,ln=0;function Re(e){let n=mt.get(e);return n||(n=`e${++ln}`,mt.set(e,n),bt.set(n,new WeakRef(e))),n}var Ve={};function un(e,n,t){let r=Ve[n];if(!r)throw new Error(`The page was open before the selector engine "${n}" was registered. Register it before creating the page.`);return[...r.queryAll(e,t)]}function E(e,n=document,t=[]){let r,o=()=>r??[n],i=s=>{let a=o();if(a.length===1){r=s(a[0]);return}let c=new Set;for(let l of a)for(let u of s(l))c.add(u);r=a.length>1?xe([...c]):[]};for(let s of e)if("css"in s)i(a=>ve(a,s.css));else if("role"in s)i(a=>cn(a,s.role,s.query));else if("text"in s){let a=_(s.text,s.own);i(c=>{let l=re(c,"*").filter(u=>oe(u,a));return c.nodeType===1&&oe(c,a)&&l.unshift(c),l})}else if("label"in s){let a=_(s.label);i(c=>re(c,"*").filter(l=>pe(l).some(a)))}else if("attribute"in s){let a=ht(s.value);i(c=>re(c,`[${s.attribute}]`).filter(l=>a(l.getAttribute(s.attribute))))}else if("xpath"in s)i(a=>an(a,s.xpath));else if("inside"in s)i(a=>E(s.inside,a,t));else if("custom"in s)i(a=>un(a,s.custom,s.body));else if("ref"in s){let a=bt.get(s.ref)?.deref();r=a?.isConnected?[a]:[]}else if("handle"in s)r=[t[s.handle]];else if("nth"in s){let a=r??[],c=s.nth<0?a[a.length+s.nth]:a[s.nth];r=c?[c]:[]}else if("hasText"in s){let a=_(s.hasText);r=(r??[]).filter(c=>a(k(c)))}else if("hasNotText"in s){let a=_(s.hasNotText);r=(r??[]).filter(c=>!a(k(c)))}else if("has"in s)r=(r??[]).filter(a=>E(s.has,a,t).length>0);else if("hasNot"in s)r=(r??[]).filter(a=>!E(s.hasNot,a,t).length);else if("visible"in s)r=(r??[]).filter(a=>A(a)===s.visible);else if("and"in s){let a=new Set(E(s.and,n,t));r=(r??[]).filter(c=>a.has(c))}else"or"in s&&(r=xe([...new Set([...r??[],...E(s.or,n,t)])]));return r??[]}var wt=new Set(["button","link","textbox","searchbox","checkbox","radio","switch","combobox","listbox","option","slider","spinbutton","tab","menuitem","menuitemcheckbox","menuitemradio","treeitem","gridcell","generic","dialog","alertdialog","img","iframe","separator","scrollbar"]),dn=new Set(["generic","none","presentation","paragraph","strong","emphasis","code","subscript","superscript","mark","time","insertion","deletion","rowgroup"]);function _e(e,n={}){let t=(a,c,l)=>{if($(a)||n.depth!==void 0&&l>n.depth)return;let u=x(a)??(je(a)||a.hasAttribute("onclick")||P(a).cursor==="pointer"&&a.parentElement&&P(a.parentElement).cursor!=="pointer"?"generic":""),d=u==="generic",f=p=>{let b=T(p.nodeValue??"");b&&m.push(b)},m=c;if(u&&(d||!dn.has(u))){let p=L(a),b={role:u,name:p,states:mn(a,u),element:a,children:[]};if(a instanceof HTMLInputElement||a instanceof HTMLTextAreaElement||a instanceof HTMLSelectElement){let h=a.type==="password";["textbox","searchbox","combobox","spinbutton","slider"].includes(u)&&(b.value=h?"\\u2022".repeat(a.value.length):a instanceof HTMLSelectElement?T(a.selectedOptions[0]?.textContent??""):a.value),c.push(b);return}c.push(b),m=b.children}for(let p of a.shadowRoot?[...a.shadowRoot.childNodes,...a.childNodes]:a.childNodes)p.nodeType===3?f(p):p.nodeType===1&&t(p,m,l+1)},r=[];if(t(e,r,0),n.refs==="usable"){let a=l=>l.children.some(u=>typeof u!="string"&&(u.role!=="generic"&&wt.has(u.role)||a(u))),c=l=>l.flatMap(u=>{if(typeof u=="string")return[u];let d=a(u);return u.children=c(u.children),u.role==="generic"&&!u.name&&(d||!u.children.length)?u.children:[u]});r.splice(0,r.length,...c(r))}let o=[],i=a=>/^[\\w][^:#"\'{}[\\]\\n]*$/.test(a)?a:JSON.stringify(a),s=(a,c)=>{let l=[],u=()=>{l.length&&o.push(`${c}- text: ${i(l.join(" "))}`),l=[]};for(let d of a){if(typeof d=="string"){l.push(d);continue}u();let{role:f,name:m,children:p,value:b,element:h}=d,g=p.every(O=>typeof O=="string")?p.join(" "):void 0,S=[...d.states,...n.refs===!0||n.refs&&wt.has(f)?[`[ref=${Re(h)}]`]:[],...n.boxes?[fn(h)]:[]],w=[`${c}- ${f}`,m&&JSON.stringify(m),...S].filter(Boolean).join(" ");b!==void 0?o.push(b?`${w}: ${i(b)}`:w):!p.length||g!==void 0&&T(g)===m?o.push(w):g!==void 0?o.push(`${w}: ${i(g)}`):(o.push(`${w}:`),s(p,`${c}  `))}u()};return s(r,""),o.join(`\n`)}var fn=e=>{let{x:n,y:t,width:r,height:o}=e.getBoundingClientRect();return`[box=${[n,t,r,o].map(Math.round).join(",")}]`};function mn(e,n){let t=[],r=["checkbox","radio","switch","menuitemcheckbox","menuitemradio"].includes(n)?X(e):void 0;r&&t.push(r==="mixed"?"[checked=mixed]":"[checked]"),D(e)&&t.push("[disabled]");let o=be(e);o!==void 0&&C(e)!=="DETAILS"&&t.push(o?"[expanded]":"[expanded=false]");let i=Ee(e);i&&t.push(`[level=${i}]`);let s=ge(e);return s&&t.push(s==="mixed"?"[pressed=mixed]":"[pressed]"),we(e)&&n!=="option"&&t.push("[selected]"),e===e.ownerDocument.activeElement&&e!==e.ownerDocument.body&&t.push("[focused]"),!A(e)&&!(["status","alert","log"].includes(n)&&!e.textContent?.trim())&&t.push("[offscreen]"),t}var ke=()=>{let e=window.__bonkerClock?.film;if(!e)throw new Error("Motion control is not on this page");return e};function hn(e,n,t){if(!e?.isConnected)return{t:n,x:0,y:0,width:0,height:0,opacity:0,scaleX:1,scaleY:1,rotate:0,visible:!1,styles:{}};let{x:r,y:o,width:i,height:s}=e.getBoundingClientRect(),a=1,c=new DOMMatrix;for(let u=e;u;u=u.parentElement){let d=getComputedStyle(u);a*=Number(d.opacity);let f=new DOMMatrix(d.transform==="none"?"":d.transform);if(d.rotate&&d.rotate!=="none"&&f.multiplySelf(new DOMMatrix(`rotate(${d.rotate})`)),d.scale&&d.scale!=="none"){let[m,p=m]=d.scale.split(" ").map(Number);f.scaleSelf(m,p)}c=f.multiply(c)}let l=getComputedStyle(e);return{t:n,x:r,y:o,width:i,height:s,opacity:a,scaleX:Math.hypot(c.a,c.b),scaleY:Math.hypot(c.c,c.d),rotate:Math.atan2(c.b,c.a)*180/Math.PI,visible:l.visibility==="visible"&&i>0&&s>0&&a>0,styles:Object.fromEntries(t.map(u=>[u,l.getPropertyValue(u)]))}}async function Et(e,{times:n,styles:t=[]}){let r=ke(),o=[],i=new Map;for(let s of n){await r.seek(s);let a=e()[0];o.push(hn(a,s,t));for(let{target:c,...l}of r.declared())a&&c&&(c===a||c.contains(a))&&i.set(JSON.stringify(l),l)}return{samples:o,declared:[...i.values()]}}var yt={begin:()=>(ke().begin(),!0),seek:e=>ke().seek(e),end:()=>(ke().end(),!0)};var ae=class{parse(n,t){let r=[],o=i=>{if(i===null||typeof i!="object")return i;if(Array.isArray(i)){let a=[];r.push(a);for(let c of i)a.push(o(c));return a}if("$b"in i){let{$b:a,v:c}=i;switch(a){case"u":return;case"n":return c==="-0"?-0:Number(c);case"i":return BigInt(c);case"d":return new Date(c);case"r":return new RegExp(c,i.f);case"l":return new URL(c);case"e":{let l=new Error(c);return l.name=i.n,l.stack=i.s,l}case"h":return t[c];case"t":{let l=Uint8Array.from(atob(c),u=>u.charCodeAt(0));return i.k==="ArrayBuffer"?l.buffer:new globalThis[i.k](l.buffer)}case"s":return r[c]}}let s={};r.push(s);for(let a of Object.keys(i))s[a]=o(i[a]);return s};return o(n)}pack(n){let t=new Map,r=o=>{if(o===void 0||typeof o=="function"||typeof o=="symbol")return{$b:"u"};if(o===null||typeof o=="string"||typeof o=="boolean")return o;if(typeof o=="number")return Number.isFinite(o)&&!Object.is(o,-0)?o:{$b:"n",v:Object.is(o,-0)?"-0":String(o)};if(typeof o=="bigint")return{$b:"i",v:String(o)};if(o===globalThis)return"ref: <Window>";if(typeof Document=="function"&&o instanceof Document)return"ref: <Document>";if(typeof Node=="function"&&o instanceof Node)return"ref: <Node>";if(o instanceof Date)return{$b:"d",v:Number.isNaN(Number(o))?NaN:o.toISOString()};if(o instanceof URL)return{$b:"l",v:o.href};if(o instanceof RegExp)return{$b:"r",v:o.source,f:o.flags};if(o instanceof Error)return{$b:"e",n:o.name,v:o.message,s:String(o.stack??"")};let i=t.get(o);if(i!==void 0)return{$b:"s",v:i};if(o instanceof ArrayBuffer||ArrayBuffer.isView(o)){let c=o instanceof ArrayBuffer?new Uint8Array(o):new Uint8Array(o.buffer,o.byteOffset,o.byteLength),l="";for(let u=0;u<c.length;u+=32768)l+=String.fromCharCode(...c.subarray(u,u+32768));return{$b:"t",k:o.constructor.name,v:btoa(l)}}if(t.set(o,t.size),Array.isArray(o))return o.map(r);let s=Object.keys(o);if(!s.length&&typeof o.toJSON=="function")try{return r(o.toJSON())}catch{}let a={};for(let c of s){let l;try{l=o[c]}catch{continue}a[c]=r(l)}return a};return r(n)}async packed(n){try{return{v:this.pack(await n())}}catch(t){return{e:t instanceof Error?{name:t.name,message:t.message,stack:String(t.stack??"")}:{name:"Error",message:typeof t=="object"?JSON.stringify(t):String(t),stack:""}}}}evaluate(n,t,r){return this.packed(()=>n(this.parse(t,r)))}evaluateText(n,t,r){return this.packed(()=>{let o=(0,eval)(n);return typeof o=="function"?o(this.parse(t,r)):o})}handleText(n,t,r){let o=(0,eval)(n);return typeof o=="function"?o(this.parse(t,r)):o}},Dn=new ae;var Y=e=>`\'${e.replace(/[\\\\\']/g,"\\\\$&").replace(/\\n/g,"\\\\n")}\'`,xt=e=>!/\\d{3,}|^:|\xAB/.test(e),Q=e=>Ge(e)[0];function Ge(e){let n=l=>{let u=V(()=>E(l,document,[]));return u.length===1&&u[0]===e},t=[],r=x(e),o=L(e);r&&o&&o.length<80&&!["generic","none","presentation"].includes(r)&&t.push([`getByRole(${Y(r)}, { name: ${Y(o)}, exact: true })`,[{role:r,query:{name:{text:o,exact:!0}}}]]);let i=e.getAttribute("data-testid");i&&t.push([`getByTestId(${Y(i)})`,[{attribute:"data-testid",value:{text:i,exact:!0}}]]);let s=e.getAttribute("placeholder");if(s&&t.push([`getByPlaceholder(${Y(s)}, { exact: true })`,[{attribute:"placeholder",value:{text:s,exact:!0}}]]),e.id&&xt(e.id)){let l=`#${CSS.escape(e.id)}`;t.push([`locator(${Y(l)})`,[{css:l}]])}let a=T(k(e).full);a&&a.length<80&&t.push([`getByText(${Y(a)}, { exact: true })`,[{text:{text:a,exact:!0}}]]);for(let l of t)try{if(n(l[1]))return l}catch{}let c="";for(let l=e;l&&l!==document.documentElement;l=l.parentElement){let u=l.id&&xt(l.id)?`#${CSS.escape(l.id)}`:`${l.localName}:nth-of-type(${[...l.parentElement?.children??[]].filter(d=>d.localName===l.localName).indexOf(l)+1})`;if(c=c?`${u} > ${c}`:u,n([{css:c}]))break}return[`locator(${Y(c)})`,[{css:c}]]}var We=e=>"source"in e?e.source.replace(/\\\\[bdswBDSW]|[\\\\^$.*+?()[\\]{}|]/g," "):e.text,Tt=e=>{let n=T(e).toLowerCase(),t=new Map;for(let r=0;r<n.length-1;r++){let o=n.slice(r,r+2);t.set(o,(t.get(o)??0)+1)}return t};function W(e,n){let t=Tt(e),r=Tt(n),o=l=>[...l.values()].reduce((u,d)=>u+d,0),i=o(t)+o(r);if(!i)return T(e).toLowerCase()===T(n).toLowerCase()?1:0;let s=0;for(let[l,u]of t)s+=Math.min(u,r.get(l)??0);let[a,c]=[T(e).toLowerCase(),T(n).toLowerCase()].sort((l,u)=>l.length-u.length);return Math.max(2*s/i,a.length>2&&c.includes(a)?.6:0)}var Me=e=>A(e)&&!$(e),pn=e=>{if(e.closest("[inert]"))return"inert";let n=[...document.querySelectorAll("dialog:modal")].at(-1);return n&&!n.contains(e)?"behind the open dialog":void 0},vt=e=>[...new Set(e.flatMap(n=>E([{css:"*"}],n)))];function St(e,n,t=4){return V(()=>{let r=h=>E(h,document,n),o=e.findIndex((h,g)=>!r(e.slice(0,g+1)).length);if(o<0)return{why:"",near:[]};let i=e[o],s=o?r(e.slice(0,o)):[],a=o?s:[document],c=o?` inside the ${s.length===1?"element":`${s.length} elements`} the part before it finds`:"",l=[],u="";if("nth"in i)return{why:`Only ${s.length} ${s.length===1?"element matches":"elements match"} before the position is counted.`,near:s.slice(0,t).map(h=>Q(h))};if("role"in i){let h=i.query.name&&We(i.query.name),{name:g,description:S,...w}=i.query,O=vt(a),v=E([{role:i.role,query:{...i.query,includeHidden:!0}}],a[0]).filter(R=>!Me(R)),N=O.filter(R=>x(R)===i.role&&Me(R)),$t=i.query.name?O.filter(R=>{let ee=x(R);return ee&&ee!==i.role&&!["generic","none","presentation"].includes(ee)&&Me(R)&&W(L(R),h)>.8}):[];l=[...(Object.keys(w).length&&i.query.name?E([{role:i.role,query:{name:i.query.name}}],a[0]):[]).map(R=>({element:R,score:3,note:`matches by name, but not ${Object.entries(w).map(([ee,It])=>`${ee}: ${It}`).join(", ")}`})),...v.map(R=>({element:R,score:2,note:"hidden"})),...N.map(R=>({element:R,score:h?W(L(R),h):0})),...$t.map(R=>({element:R,score:W(L(R),h)+.1}))],u=N.length?`${N.length} ${N.length===1?"element has":"elements have"} the role ${i.role}${c}, none with that name.`:`No element has the role ${i.role}${c}.`}else if("text"in i||"label"in i){let h=We("text"in i?i.text:i.label),g=S=>"text"in i?k(S).immediate.join(" "):pe(S).map(w=>w.full).join(" ");if(l=vt(a).map(S=>({element:S,score:W(g(S),h),...!A(S)&&{note:"hidden"}})),"label"in i)for(let S of E([{css:"[placeholder]"}],a[0]))l.push({element:S,score:W(S.getAttribute("placeholder"),h),note:"that is its placeholder, not a label"})}else if("attribute"in i){let h=We(i.value);if(l=E([{css:`[${i.attribute}]`}],a[0]).map(g=>({element:g,score:W(g.getAttribute(i.attribute),h),note:`${i.attribute}="${g.getAttribute(i.attribute)}"`})),u=l.length?`${l.length} ${l.length===1?"element has":"elements have"} ${i.attribute}${c}.`:`No element has ${i.attribute}${c}.`,i.attribute==="placeholder")for(let g of E([{css:"input,textarea,select"}],a[0]))g.hasAttribute("placeholder")||l.push({element:g,score:W(L(g),h),note:"that is its label, not a placeholder"})}else if("css"in i){let h=[...new Set(i.css.match(/#[\\w-]+|\\.[a-zA-Z_][\\w-]*|\\[[\\w-]+[^\\]]*\\]/g)??[])],g=v=>{try{return document.querySelectorAll(v).length}catch{return 1}},S=h.filter(v=>!g(v));u=S.length?`Nothing on the page matches ${S.join(" or ")}.`:h.length>1?"Each part of the selector matches something, but never all on one element.":"";let w=new Map;for(let v of document.querySelectorAll("[id],[class]")){v.id&&w.set(`#${CSS.escape(v.id)}`,v);for(let N of v.classList)w.has(`.${CSS.escape(N)}`)||w.set(`.${CSS.escape(N)}`,v)}let O=S.filter(v=>!v.startsWith("[")).flatMap(v=>[...w.keys()].filter(N=>N[0]===v[0]).map(N=>({name:N,score:W(N,v)}))).filter(({score:v})=>v>.55).sort((v,N)=>N.score-v.score);return{why:u,near:[...new Set(O.map(({name:v})=>`locator(\'${v}\')`))].slice(0,t)}}else if(s.length)return u=`${s.length} ${s.length===1?"element matches":"elements match"} before the filter, none after it.`,{why:u,near:s.slice(0,t).map(h=>Q(h))};l.sort((h,g)=>g.score-h.score);let d=l.filter(({score:h})=>h>.4),f="role"in i?l.filter(({element:h})=>Me(h)).map(h=>({...h,note:h.note??pn(h.element)})).sort((h,g)=>+!!h.note-+!!g.note):[],m=[...new Map((d.length?d:f).map(h=>[h.element,h])).values()],p=d.length?t:t*2,b=[...new Set(m.slice(0,p).map(({element:h,note:g})=>`${Q(h)}${g?` (${g})`:""}`))];return{why:u,near:!d.length&&m.length>p?[...b,`and ${m.length-p} more`]:b}})}var J={setTimeout:window.setTimeout.bind(window),clearTimeout:window.clearTimeout.bind(window),requestAnimationFrame:window.requestAnimationFrame.bind(window),now:performance.now.bind(performance)},Lt=window.matchMedia?.("(scripting: none)").matches??!1;if(Lt){let e=new Map,n=0,t=()=>{for(let[r,{at:o,run:i}]of[...e])J.now()>=o&&e.delete(r)&&i();e.size&&J.requestAnimationFrame(t)};J.setTimeout=((r,o=0)=>(e.set(++n,{at:J.now()+o,run:r}).size===1&&J.requestAnimationFrame(t),n)),J.clearTimeout=(r=>{e.delete(r)})}var y=()=>window.__bonkerClock?.real??J,Ne=class extends Error{},Xe=(e,n=100)=>{let t=e.replace(/\\s+/g," ").trim();return t.length>n?`${t.slice(0,n-1)}\\u2026`:t},Ce=e=>{let n=[...e.attributes].filter(({name:t})=>t!=="style").map(({name:t,value:r})=>r===""?t:`${t}="${Xe(r,60)}"`).sort((t,r)=>t.length-r.length);return Xe(`${e.localName}${n.length?` ${n.join(" ")}`:""}`,200)};function j(e){let n=Ce(e),t=Xe(e.textContent??"",50);return e.childElementCount||t?`<${n}>${e.childElementCount&&!t?"\\u2026":t}</${e.localName}>`:`<${n}/>`}var Ye=e=>typeof e=="number"?e:e.most,gn=(e,n)=>typeof e=="number"?n:{...e,most:n},Nt=()=>document.readyState!=="complete"||[document,...se(document)].some(e=>e.querySelector("[aria-busy=true]")||e.getAnimations().some(n=>n.playState==="running")),Oe=class{heard=new WeakSet;observer;every={subtree:!0,childList:!0,attributes:!0,characterData:!0};constructor(n){this.observer=new MutationObserver(n),this.observer.observe(document,this.every)}widen(){let n=se(document).filter(t=>!this.heard.has(t));for(let t of n)this.heard.add(t),this.observer.observe(t,this.every);return n.length>0}end(){this.observer.disconnect()}},Ct=e=>e.some(({type:n,attributeName:t,target:r})=>n!=="attributes"||t!=="style"||r!==document.documentElement&&r!==document.body),z,ue,ce,$e=class{moved=ue??y().now();changes;wide=!1;ms;constructor(n){this.ms=typeof n=="number"?0:n.still,this.ms&&(this.changes=new Oe(t=>{Ct(t)&&(this.moved=y().now())}))}over(){if(!this.ms||(this.wide||(this.wide=!0,this.changes.widen()),y().now()-this.moved<this.ms))return!1;if(this.changes.widen())return this.moved=y().now(),!1;let n=Nt();return n&&(this.moved=y().now()-this.ms+500),!n}end(){this.changes?.end()}};function B(e,n,t=new $e(e)){let r=y(),o=Ye(e),i=o>0?r.now()+o:1/0,s="",a=()=>V(()=>{let l=n();if("wait"in l){s=l.wait;return}return l}),c=a();return c?(t.end(),Promise.resolve(c)):new Promise((l,u)=>{let d=0,f=!1,m=16,p=["transitionend","transitionstart","animationend","animationstart","focusin","focusout","input","change","scroll","load","toggle","resize"],b=w=>{r.clearTimeout(d),S.disconnect(),t.end();for(let O of p)window.removeEventListener(O,g,!0);w()},h=()=>{f=!1;try{let O=a();if(O)return b(()=>l(O))}catch(O){return b(()=>u(O))}let w=i-r.now();if(w<=0)return b(()=>l({failed:"timeout",log:s}));if(t.over())return b(()=>l({failed:"still",log:s}));r.clearTimeout(d),d=r.setTimeout(h,Math.min(m,w)),m=Math.min(m*1.5,100)},g=()=>{f||(f=!0,r.clearTimeout(d),d=r.setTimeout(h,0))},S=new MutationObserver(g);S.observe(document,{subtree:!0,childList:!0,attributes:!0,characterData:!0});for(let w of document.querySelectorAll("*"))w.shadowRoot&&S.observe(w.shadowRoot,{subtree:!0,childList:!0,attributes:!0,characterData:!0});for(let w of p)window.addEventListener(w,g,!0);d=r.setTimeout(h,8)})}var Le=()=>new Promise(e=>{let n=y(),t=()=>e(n.now());n.requestAnimationFrame(t),window!==window.parent&&n.setTimeout(t,100)}),Z=class extends Error{};function M(e,n,t){let r=E(e,document,n);if(t&&r.length>1){let o=r.slice(0,10).map((i,s)=>`    ${s+1}) ${j(i)} aka ${Q(i)}`);throw r.length>10&&o.push("    ..."),new Z(`strict mode violation: %LOCATOR% resolved to ${r.length} elements:\n${o.join(`\n`)}\n`)}return r[0]}var F=e=>e.nodeName==="LABEL"?e.control??e:e,bn=e=>e.matches("input,textarea,select")||e.isContentEditable?e:e.closest("button,[role=button],a,[role=link]")??e,le=e=>e.matches("input,textarea,select")||e.isContentEditable?e:e.closest("label")?.control??F(e),At=(e,n)=>{let t=null,r=document;for(;;){let o=r.elementFromPoint(e,n);if(!o||o===t||(t=o,!o.shadowRoot||o.shadowRoot===r))return t;r=o.shadowRoot}};function ze(e,n){let t=bn(e),r=[];for(let c=n??void 0;c;c=c.assignedSlot??H(c)){if(c===e||c===t)return!0;r.push(c)}if(!n)return"nothing is at that point";let o=n;for(let c of r)c.contains(e)||(o=c);let i=o===n?`${j(n)} intercepts pointer events`:`${j(n)} from ${j(o)} subtree intercepts pointer events`,s=e.closest("[inert]");if(s)return`${i}, because ${s===e?"the element":`<${Ce(s)}>`} is inert`;if(getComputedStyle(e).pointerEvents!=="none")return i;let a=e;for(let c=H(a);c&&getComputedStyle(c).pointerEvents==="none";c=H(c))a=c;return`${i}, because ${a===e?"the element":`<${Ce(a)}>`} has pointer-events: none`}function wn(e,n){if(n){let t=e.getBoundingClientRect(),r=P(e);return{x:t.left+parseFloat(r.borderLeftWidth||"0")+n.x,y:t.top+parseFloat(r.borderTopWidth||"0")+n.y}}for(let t of e.getClientRects()){let r=Math.max(0,t.left),o=Math.max(0,t.top),i=Math.min(innerWidth,t.right),s=Math.min(innerHeight,t.bottom);if(i-r>0&&s-o>0&&(i-r)*(s-o)>.99)return{x:(r+i)/2,y:(o+s)/2}}return"element is outside of the viewport"}function En(e){let n=[];for(let t=H(e);t;t=H(t))n.push({box:t,top:t.scrollTop,left:t.scrollLeft});e.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});for(let{box:t,top:r,left:o}of n){if(t.scrollTop===r&&t.scrollLeft===o)continue;let{x:i,y:s,width:a,height:c}=e.getBoundingClientRect(),l=t===document.scrollingElement,u=t.getBoundingClientRect(),d=l?innerWidth/2:u.x+t.clientLeft+t.clientWidth/2,f=l?innerHeight/2:u.y+t.clientTop+t.clientHeight/2;t.scrollBy({left:t.scrollLeft===o?0:i+a/2-d,top:t.scrollTop===r?0:s+c/2-f,behavior:"instant"})}}function Rt(e,n){let t=[];for(let s=e;s;s=H(s))getComputedStyle(s).scrollBehavior==="smooth"&&t.push(s);let r=t.map(s=>s.style.scrollBehavior);for(let s of t)s.style.scrollBehavior="auto";let o=["end","center","start"],i=e;n%4===0?i.scrollIntoViewIfNeeded?i.scrollIntoViewIfNeeded(!0):En(e):e.scrollIntoView({block:o[(n+2)%3],inline:o[(n+2)%3],behavior:"instant"}),t.forEach((s,a)=>{s.style.scrollBehavior=r[a]})}var yn=e=>new Promise(n=>{let t=new IntersectionObserver(r=>{t.disconnect(),n(r[0].intersectionRatio)});t.observe(e),y().requestAnimationFrame(()=>{})}),xn=()=>new Promise(e=>{y().setTimeout(e,0)}),Tn={hover:["mousemove","pointermove","pointerover","mouseover","pointerenter","mouseenter"],tap:["pointerdown","pointerup","touchstart","touchend","touchcancel"],mouse:["mousedown","mouseup","pointerdown","pointerup","click","auxclick","dblclick","contextmenu"]},Je=class extends ae{guard;async evaluateOn(n,t,r,o,i,s){let a=await this.settle(()=>B(i,()=>{let c=M(n,o.slice(s),!0);return c?{done:c}:{wait:""}}));return"done"in a?this.packed(()=>t(a.done,this.parse(r,o))):a}evaluateAll(n,t,r,o,i){return this.packed(()=>t(E(n,document,o.slice(i)),this.parse(r,o)))}async settle(n){try{return await n()}catch(t){return t instanceof Z?{failed:"strict",log:t.message}:{failed:"error",log:t instanceof Error?t.message:String(t)}}}async waitForFunction(n,t,r,o,i){let s=y(),a=o>0?s.now()+o:1/0,c=this.parse(t,r);for(;;){let l=await n(c);if(l)return l;if(s.now()>=a)throw new Ne("__bonker_timeout__");await(i==="raf"?Le():new Promise(u=>s.setTimeout(u,Math.min(i,Math.max(0,a-s.now())))))}}textFunction(n){return t=>{let r=(0,eval)(n);return typeof r=="function"?r(t):r}}count(n,t){return E(n,document,t).length}find(n,t){return E(n,document,t)}first(n,t,r){return M(n,t,r)??null}at(n,t){return n[t]}describe(n){return j(n)}waitFor(n,t,r,o,i){return this.settle(()=>B(o,()=>{let s=M(n,t,i),a=!!(s&&A(s));return(r==="attached"?s:r==="detached"?!s:r==="visible"?a:!a)?{done:!0}:{wait:s?`locator resolved to ${a?"visible":"hidden"} ${j(s)}`:""}}))}async waitForHandle(n,t,r,o){let i=await B(r,()=>{let s=M(n,t,o);return s?{done:s}:{wait:""}});if("done"in i)return i.done;throw new Ne("__bonker_timeout__")}read(n,t,r,o,i){return this.settle(()=>B(i,()=>{let s=M(n,t,!0);if(!s)return{wait:""};switch(r){case"textContent":return{done:s.textContent};case"innerText":if(!(s instanceof HTMLElement))throw new Error("Node is not an HTMLElement");return{done:s.innerText};case"innerHTML":return{done:s.innerHTML};case"attribute":return{done:s.getAttribute(o)};case"value":{let a=F(s);if(!["INPUT","TEXTAREA","SELECT"].includes(a.nodeName))throw new Error("Node is not an <input>, <textarea> or <select> element");return{done:a.value}}case"box":return{done:this.box(s)};case"enabled":return{done:!D(F(s))};case"disabled":return{done:D(F(s))};case"editable":return{done:this.editable(s)};case"checked":{let a=X(F(s));if(a===void 0)throw new Error("Not a checkbox or radio button");return{done:a===!0}}case"aria":return{done:_e(s,o)};default:throw new Error(`Unknown read ${r}`)}}))}visible(n,t){let r=M(n,t,!0);return!!(r&&A(r))}box(n){if(!vn(n))return null;let{left:t,top:r,width:o,height:i}=n.getBoundingClientRect();return{x:t,y:r,width:o,height:i}}editable(n){let t=le(n),r=ut(t);if(r===void 0)throw new Error("Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly]");return!r&&!D(t)}allTexts(n,t,r){return E(n,document,t).map(o=>r?o.innerText:o.textContent??"")}frameOffset(){let n=0,t=0,r=window;try{for(;r!==r.parent;){let o=r.frameElement;if(!o)return{x:n,y:t,partial:!0};let i=this.frameInset(o);n+=i.x,t+=i.y,r=r.parent}}catch{return{x:n,y:t,partial:!0}}return{x:n,y:t,partial:!1}}frameInset(n){let t=n.getBoundingClientRect(),r=getComputedStyle(n),o=i=>parseFloat(r[`border${i}Width`])+parseFloat(r[`padding${i}`]);return{x:t.left+o("Left"),y:t.top+o("Top")}}async target(n,t,r){this.guard?.end();let o=y(),i=Ye(r.timeout)>0?o.now()+Ye(r.timeout):1/0,s=new $e(r.timeout),a=()=>o.now()>=i?"timeout":s.over()?"still":void 0,c="";try{for(let l=0;;l++){let u=i===1/0?0:Math.max(1,i-o.now()),d=await B(gn(r.timeout,u),()=>{let p=M(n,t,r.strict);if(!p)return{wait:""};let b=`locator resolved to ${j(p)}`;return r.force?{done:p}:r.visible!==!1&&!A(p)?{wait:`${b}\nelement is not visible`}:r.enabled&&D(le(p))?{wait:`${b}\nelement is not enabled`}:r.editable&&!this.editable(p)?{wait:`${b}\nelement is not editable`}:{done:p}});if(!("done"in d))return{failed:d.failed,log:[c,d.log].filter(Boolean).join(`\n`)};let f=d.done;if(r.stable!==!1&&!r.force&&!this.atRest()&&!await An(f,i)){c="element is not stable";let p=a();if(!p)continue;return{failed:p,log:c}}if(r.point===!1)return{done:{x:0,y:0,text:j(f)}};r.scroll!=="none"&&Rt(f,r.force?0:l);let m=wn(f,r.position);if(typeof m=="string"){c=m;let p=a();if(r.force||p)return{failed:r.force?"error":p,log:r.force?"Element is outside of the viewport":c};await Le();continue}if(r.hitTest!==!1&&!r.force){let p=ze(f,At(m.x,m.y));if(p!==!0){c=p;let b=a();if(b)return{failed:b,log:c};await new Promise(h=>o.setTimeout(h,l<2?16:60));continue}r.guard&&this.protect(f,r.guard)}return{done:{...m,text:j(f)}}}}catch(l){return l instanceof Z?{failed:"strict",log:l.message}:{failed:"error",log:l.message}}finally{s.end()}}protect(n,t){let r=Tn[t],o={hit:void 0,end:()=>{for(let s of r)window.removeEventListener(s,i,!0);this.guard===o&&(this.guard=void 0)}},i=s=>{if(!s.isTrusted)return;let a="touches"in s?s.changedTouches[0]:s,c=s.composedPath()[0];o.hit===void 0&&a&&(o.hit=c instanceof Element&&ze(n,c)===!0?!0:ze(n,At(a.clientX,a.clientY))),typeof o.hit=="string"&&(s.preventDefault(),s.stopPropagation(),s.stopImmediatePropagation())};for(let s of r)window.addEventListener(s,i,{capture:!0,passive:!1});this.guard=o}async turns(n,t=()=>!1){if(Lt)return!0;let{port1:r,port2:o}=new MessageChannel;for(let i=0;i<n&&!t();i++)await new Promise(s=>{r.onmessage=()=>s(),o.postMessage(0)});return r.close(),!0}growth={count:0,at:y().now()};growing=new MutationObserver(()=>{this.growth={count:this.growth.count+1,at:y().now()}});constructor(){super(),this.growing.observe(document,{subtree:!0,childList:!0})}async calm(n,t=n){let r=y(),o=r.now()+t,i=r.now()+n;for(let s=-1;s!==this.growth.count&&r.now()<i;){let a=r.now();s=this.growth.count;let c=()=>s!==this.growth.count;await this.turns(30,c),c()||await new Promise(l=>r.setTimeout(l,Math.max(0,20-(r.now()-this.growth.at)))),i=Math.min(o,i+Math.max(0,r.now()-a-100))}return this.growing.disconnect(),!0}async focusLanded(n){let t=document.activeElement;return(!t||t===document.body||t===document.documentElement||t.getAttribute("aria-hidden")==="true"||!A(t))&&await this.drawn(n),!0}async answered(n){return await this.inFrame(()=>{},n),await this.turns(20),!0}drawn(n=50){return new Promise(t=>{let r=y();r.requestAnimationFrame(()=>r.setTimeout(()=>t(!0),0)),r.setTimeout(()=>t(!1),n)})}async inFrame(n,t){let r=y(),o=new Promise(s=>{let a=r.setTimeout(s,t);r.requestAnimationFrame(()=>{let c=new ResizeObserver(()=>{c.disconnect(),r.clearTimeout(a),s()});document.documentElement&&c.observe(document.documentElement),r.setTimeout(s,0)})}),i=r.now()+500;return await this.turns(20,()=>r.now()>i),await o,n()}async shown(n){let t=y(),r=()=>performance.getEntriesByType("paint").length>0,o=!r(),i=()=>new Promise(a=>{t.requestAnimationFrame(()=>a()),t.setTimeout(a,Math.max(0,s-t.now()))}),s=t.now()+n;await i();for(let a=0,c=1,l=t.now();(a<2||!r()&&c<3)&&t.now()<s;c++){await i();let u=t.now();a=u-l<40?a+1:0,l=u}return o}landed(){let{guard:n}=this;return n?.end(),n?.hit??!0}async fill(n,t,r,o){let i=await this.target(n,t,{...o,stable:!1,point:!1,enabled:!0,editable:!0});if(!("done"in i))return i;let s=le(M(n,t,o.strict));if(s instanceof HTMLInputElement){let a=s.type.toLowerCase(),c=["color","date","time","datetime-local","month","range","week"];if(!c.includes(a)&&!["","email","number","password","search","tel","text","url"].includes(a))return{failed:"error",log:`Input of type "${a}" cannot be filled`};if(a==="number"&&Number.isNaN(Number(r.trim())))return{failed:"error",log:"Cannot type text into input[type=number]"};if(c.includes(a)){let l=r.trim();return s.focus(),s.value=l,s.value.toLowerCase()!==l.toLowerCase()?{failed:"error",log:"Malformed value"}:(s.dispatchEvent(new Event("input",{bubbles:!0,composed:!0})),s.dispatchEvent(new Event("change",{bubbles:!0})),{done:"set"})}}return this.selectText(s),{done:"type"}}selectText(n){if(n instanceof HTMLInputElement||n instanceof HTMLTextAreaElement){n.select(),n.focus();return}let t=document.createRange();t.selectNodeContents(n);let r=getSelection();r.removeAllRanges(),r.addRange(t),n.focus()}async selectTextOf(n,t,r){let o=await this.target(n,t,{...r,stable:!1,point:!1});return"done"in o&&this.selectText(le(M(n,t,r.strict))),o}async selectOption(n,t,r,o){let i=await this.target(n,t,{...o,stable:!1,point:!1,enabled:!0});return"done"in i?this.settle(()=>B(o.timeout,()=>{let s=le(M(n,t,o.strict));if(s.nodeName!=="SELECT")throw new Error("Element is not a <select> element");let a=[...r],c=[];if([...s.options].forEach((l,u)=>{let d=a.findIndex(f=>(f.valueOrLabel===void 0||f.valueOrLabel===l.value||f.valueOrLabel===l.label)&&(f.value===void 0||f.value===l.value)&&(f.label===void 0||f.label===l.label)&&(f.index===void 0||f.index===u));d===-1||!s.multiple&&c.length||(c.push(l),a.splice(d,1))}),a.length)return{wait:"did not find some options"};if(c.some(D))return{wait:"option being selected is not enabled"};if(s.multiple)for(let l of s.options)l.selected=!1;for(let l of c)l.selected=!0;return s.dispatchEvent(new Event("input",{bubbles:!0,composed:!0})),s.dispatchEvent(new Event("change",{bubbles:!0})),{done:c.map(l=>l.value)}})):i}async focus(n,t,r,o=!1){let i=!1,s=await this.settle(()=>B(r,()=>{let a=M(n,t,!0);return a?(!o&&Mt()!==a&&(a.focus(),i=!0),{done:!0}):{wait:""}}));return i&&await xn(),s}blur(n,t,r){return this.settle(()=>B(r,()=>{let o=M(n,t,!0);return o?(o.blur(),{done:!0}):{wait:""}}))}async scroll(n,t,r){let o=await this.target(n,t,{strict:!0,timeout:r,point:!1,enabled:!1});if("done"in o){let i=M(n,t,!0);i&&Rt(i,0)}return o}dispatch(n,t,r,o,i){return this.settle(()=>B(i,()=>{let s=M(n,t,!0);if(!s)return{wait:""};let a={bubbles:!0,cancelable:!0,composed:!0,...this.parse(o??{},t)},c=/^(auxclick|click|dblclick|mouse\\w+|contextmenu)$/.test(r)?MouseEvent:/^key/.test(r)?KeyboardEvent:/^touch/.test(r)&&"TouchEvent"in window?TouchEvent:/^(pointer\\w+|\\w+pointercapture)$/.test(r)?PointerEvent:/^(focus|blur)/.test(r)?FocusEvent:/^drag|^drop$/.test(r)?DragEvent:r==="wheel"?WheelEvent:/^(input|beforeinput)$/.test(r)?InputEvent:Event;return s.dispatchEvent(new c(r,a)),{done:!0}}))}async expect(n,t,r){let o,i=0;if(r.kind==="inViewport")return this.expectInView(n,t,r);let s=await this.settle(()=>B(r.timeout,()=>(i++,o=this.check(n,t,r),o.pass!==r.isNot?{done:o}:{wait:""})));return"done"in s?{...s,waited:i>1}:{...s,last:o}}async expectInView(n,t,r){let o=y(),i=r.timeout>0?o.now()+r.timeout:1/0,s;try{for(;;){let a=M(n,t,!0);if(!a)s={pass:!1,missing:!0};else{let c=await yn(a);s={pass:c>0&&c>(r.ratio??0)-1e-9,received:`viewport ratio ${c}`}}if(s.pass!==r.isNot)return{done:s};if(o.now()>=i)return{failed:"timeout",log:"",last:s};await Le()}}catch(a){return{failed:a instanceof Z?"strict":"error",log:a.message}}}check(n,t,r){let{kind:o,expected:i,isNot:s}=r;if(o==="count"){let l=E(n,document,t).length;return{pass:l===i,received:l}}if(o==="title")return this.matchText(document.title,i,r);if(Array.isArray(i)&&["text","containText","class","containClass"].includes(o)){let u=E(n,document,t).map(f=>o==="class"||o==="containClass"?f.getAttribute("class")??"":this.elementText(f,r)),d=(f,m)=>o==="containClass"?kt(f,m):this.matchText(f,m,{...r,kind:o}).pass;if(o==="containText"){let f=0;for(let m of u)f<i.length&&d(m,i[f])&&f++;return{pass:f===i.length,received:u}}return{pass:u.length===i.length&&u.every((f,m)=>d(f,i[m])),received:u}}let c=M(n,t,!0);return c?this.checkElement(c,r):o==="hidden"||o==="detached"?{pass:!0,received:"not found"}:o==="visible"||o==="attached"?{pass:!1,missing:!0,received:"<element(s) not found>"}:{pass:s,missing:!0,received:"<element(s) not found>"}}checkElement(n,t){let{kind:r,expected:o}=t;switch(r){case"attached":return{pass:!0,received:"attached"};case"detached":return{pass:!1,received:"attached"};case"visible":{let i=A(n);return{pass:i,received:i?"visible":"hidden"}}case"hidden":{let i=A(n);return{pass:!i,received:i?"visible":"hidden"}}case"enabled":{let i=!D(F(n));return{pass:i,received:i?"enabled":"disabled"}}case"disabled":{let i=D(F(n));return{pass:i,received:i?"disabled":"enabled"}}case"editable":{let i=this.editable(n);return{pass:i,received:i?"editable":"readonly"}}case"readonly":{let i=!this.editable(n);return{pass:i,received:i?"readonly":"editable"}}case"checked":case"unchecked":case"indeterminate":{let i=X(F(n));if(i===void 0)throw new Error("Not a checkbox or radio button");return{pass:r==="indeterminate"?i==="mixed":i===(r==="checked"),received:i==="mixed"?"indeterminate":i?"checked":"unchecked"}}case"focused":{let i=Mt()===n&&document.hasFocus();return{pass:i,received:i?"focused":"inactive"}}case"empty":{let i=["INPUT","TEXTAREA"].includes(n.nodeName)?!n.value:!n.textContent?.trim();return{pass:i,received:i?"empty":"notEmpty"}}case"text":case"containText":return this.matchText(this.elementText(n,t),o,t);case"attribute":{let i=n.getAttribute(t.attribute);return i===null?{pass:!1,received:null}:o===void 0?{pass:!0,received:i}:this.matchText(i,o,{...t,kind:"exact"})}case"class":return this.matchText(n.getAttribute("class")??"",o,t);case"containClass":{let i=n.getAttribute("class")??"";return{pass:kt(i,o),received:i}}case"id":return this.matchText(n.id,o,t);case"css":return this.matchText(getComputedStyle(n,t.pseudo?`::${t.pseudo}`:void 0).getPropertyValue(t.attribute),o,{...t,kind:"exact"});case"property":{let i=n;for(let a of t.attribute.split("."))i=i?.[a];let s=this.pack(i);return{pass:JSON.stringify(s)===JSON.stringify(o),received:s}}case"value":{let i=F(n);if(!["INPUT","TEXTAREA","SELECT"].includes(i.nodeName))throw new Error("Not an input element");return this.matchText(i.value,o,{...t,kind:"exact"})}case"values":{let i=F(n);if(i.nodeName!=="SELECT"||!i.multiple)throw new Error("Not a select element with a multiple attribute");let s=[...i.selectedOptions].map(a=>a.value);return{pass:s.length===o.length&&s.every((a,c)=>this.matchText(a,o[c],{...t,kind:"exact"}).pass),received:s}}case"accessibleName":return this.matchText(L(n),o,t);case"accessibleDescription":return this.matchText(he(n),o,t);case"accessibleError":return this.matchText(Sn(n),o,t);case"role":{let i=x(n)??"";return{pass:i===o,received:i}}default:throw new Error(`Unknown expectation ${r}`)}}elementText(n,{useInnerText:t}){return t?n.innerText:k(n).full}matchText(n,t,{kind:r,ignoreCase:o}){let i=r!=="exact";if(typeof t=="object"){let c=o?`${t.flags.replace("i","")}i`:o===!1?t.flags.replace("i",""):t.flags;return{pass:Se({source:t.source,flags:c}).test(n),received:n}}let s=i?T(n):n,a=i?T(t):t;return o&&(s=s.toLowerCase(),a=a.toLowerCase()),{pass:r==="containText"?s.includes(a):s===a,received:i?T(n):n}}snapshot(n){return V(()=>_e(document.body??document.documentElement,n))}refFor(n,t){let r=M(n,t,!0);return r?Re(r):null}hideCaret(n,t="",r=!1){if(document.getElementById("__bonker_shot")?.remove(),this.restoreMotion?.(),this.restoreMotion=void 0,!n)return;let o=document.createElement("style");if(o.id="__bonker_shot",o.textContent=t,document.documentElement.append(o),r){let i=[];for(let s of document.getAnimations())if(s.playbackRate&&s.effect&&Number.isFinite(s.effect.getComputedTiming().endTime))try{s.finish()}catch{s.cancel()}else i.push(s),s.pause(),s.currentTime=0;this.restoreMotion=()=>{for(let s of i)s.playState==="paused"&&s.play()}}}restoreMotion;finishMotion(){let n=0;for(let t of document.getAnimations())if(t.playState==="running"&&t.playbackRate&&Number.isFinite(t.effect?.getComputedTiming().endTime))try{t.finish(),n++}catch{}return n}async painted(){return await document.fonts?.ready,!0}watch(){if(ce){ce.widen()&&(z=ue=y().now());return}let n=y(),t=()=>{z=ue=n.now()};t(),ce=new Oe(r=>{Ct(r)?t():z=n.now()}),ce.widen();for(let r of["load","scroll","transitionend","animationend"])document.addEventListener(r,t,{capture:!0,passive:!0});addEventListener("resize",t),document.fonts?.addEventListener("loadingdone",t)}atRest(n=100){return this.restingSince(z,n)}idle(n){return this.restingSince(ue,n)}restingSince(n,t){return n===void 0||y().now()-n<t?!1:ce.widen()?(z=ue=y().now(),!1):!Nt()}settled(n){let t="",r=0,o=y();return this.settle(()=>B(n,()=>{let i=document.getAnimations().filter(c=>c.playState==="running"&&Number.isFinite(c.effect?.getComputedTiming().endTime));if(i.length)return{wait:`${i.length} animation(s) still running`};if(document.fonts?.status==="loading")return{wait:"fonts are loading"};let s=[...document.images].filter(c=>!c.complete&&c.loading!=="lazy"&&A(c));if(s.length)return{wait:`${s.length} image(s) loading`};let a=[...document.querySelectorAll("body *")].slice(0,4e3).map(c=>{let l=c.getBoundingClientRect();return`${l.x|0},${l.y|0},${l.width|0},${l.height|0}`}).join();return a!==t?(r=t?o.now():z??o.now(),t=a,{wait:"layout is moving"}):o.now()-Math.max(r,z??0)>=100?{done:!0}:{wait:"layout is moving"}}))}scroller(){let n=document.scrollingElement??document.documentElement;if(n.scrollHeight>n.clientHeight+1)return n;let t=n;for(let r of document.querySelectorAll("body *"))r.clientHeight>innerHeight/2&&r.scrollHeight>Math.max(r.clientHeight+1,t===n?0:t.scrollHeight)&&/auto|scroll/.test(getComputedStyle(r).overflowY)&&(t=r);return t}blocked(){let n=[...document.querySelectorAll("dialog:modal")].at(-1);if(n)return`only the ${L(n)?`dialog "${L(n)}"`:"open dialog"} can be used now, not the page behind it`;let t=[...document.querySelectorAll("[inert]")].find(r=>A(r)&&r.querySelector("a[href],button,input,select,textarea,[tabindex]"));return t&&`nothing in <${Ce(t)}> can be used now, because it is inert`}async view(n,t=!1,r=2e3){let o=y(),i=this.scroller(),s=t&&document.querySelector(":target"),a=()=>s&&Math.abs(s.getBoundingClientRect().top)>innerHeight/2;if(a())for(let u=o.now();i.scrollTop===n&&o.now()-u<500;)await new Promise(d=>o.setTimeout(d,16));let c=o.now()+r;for(let u=i.scrollTop,d=z??o.now();i.scrollTop!==(n??0)&&o.now()<c;)if(await new Promise(f=>o.setTimeout(f,16)),i.scrollTop!==u)u=i.scrollTop,d=o.now();else if(o.now()-d>=(a()?500:100))break;let l=[...document.querySelectorAll("h1,h2,h3,h4,[role=heading]")].find(u=>{let{top:d,height:f}=u.getBoundingClientRect();return f>0&&d>-f/2&&d<innerHeight&&A(u)});return{top:Math.round(i.scrollTop),height:innerHeight,heading:l&&T(k(l).full).slice(0,80),blocked:this.blocked()}}track=(n,t,r)=>Et(()=>E(n,document,t),r);film=yt;naming(n,t){return this.named(n,t)?.[0]??null}named(n,t){let r=M(n,t,!0);return r?Ge(r):null}nearest(n,t){return{...St(n,t),title:document.title,blank:!document.body?.innerText.trim()&&!document.querySelector("canvas,img,svg,video,input,iframe")}}audit(n,t){return V(()=>E(n,document,t).map(r=>[x(r),L(r),$(r),A(r)]))}},kt=(e,n)=>{let t=new Set(e.split(/\\s+/));return n.split(/\\s+/).filter(Boolean).every(r=>t.has(r))},vn=e=>e.isConnected&&e.getClientRects().length>0;function Sn(e){let n=(e.getAttribute("aria-invalid")??"").toLowerCase(),t=e.validationMessage;if(n&&n!=="false"){let r=e.getRootNode();return(e.getAttribute("aria-errormessage")??"").split(/\\s+/).filter(Boolean).map(o=>r.getElementById(o)?.textContent??"").join(" ").trim()}return t??""}function Mt(){let e=document.activeElement;for(;e?.shadowRoot?.activeElement;)e=e.shadowRoot.activeElement;return e}async function An(e,n){let t=()=>{let{x:s,y:a,width:c,height:l}=e.getBoundingClientRect();return`${s},${a},${c},${l}`},r=y(),o=t(),i=r.now();for(;;){let s=await Le();if(!e.isConnected)return!1;if(s-i<12)continue;let a=t();if(a===o)return!0;if(r.now()>=n)return!1;o=a,i=s}}var Ot=new Je;return qt(Rn);})();\n';
    around = (fn, params2, call) => `((f) => function(${params2}) { return ${call} })(${fn})`;
    World = class {
      constructor(frame, id, key) {
        this.frame = frame;
        this.id = id;
        this.key = key;
        this.gone = new Promise((_, reject) => {
          this.end = reject;
        });
        this.gone.catch(() => {
        });
      }
      frame;
      id;
      key;
      engine;
      gone;
      end;
      dead = false;
      helper() {
        this.engine ??= this.frame._page.driver.evaluate(this.id, `(() => {${index_default}; ${customEngineSource()}; return __bonkerModule.engine})()`).then((remote) => remote.objectId);
        this.engine.catch(() => {
        });
        return this.engine;
      }
      destroy(reason) {
        this.dead = true;
        this.end(new WorldGone(reason));
      }
    };
    Frame = class extends LocatorOwner {
      /** @internal */
      constructor(_page, _id, _parent) {
        super();
        this._page = _page;
        this._id = _id;
        this._parent = _parent;
        _parent?._children.add(this);
      }
      _page;
      _id;
      _parent;
      /** @internal */
      _url = "";
      /** @internal */
      _name = "";
      /** @internal */
      _loaderId;
      /** @internal */
      _events = /* @__PURE__ */ new Set();
      /** @internal */
      _children = /* @__PURE__ */ new Set();
      /** @internal */
      _detached = false;
      /** Set while the frame has asked to go somewhere and has not got there yet. */
      /** @internal */
      _leaving;
      /** @internal */
      _inflight = /* @__PURE__ */ new Set();
      /** @internal */
      _code = /* @__PURE__ */ new Set();
      idleTimer;
      world;
      watchers = /* @__PURE__ */ new Set();
      /** @internal */
      _failures = [];
      /** @internal */
      get _owner() {
        return this;
      }
      // ---- state, fed by the page
      /** @internal */
      _changed() {
        for (const watcher of [...this.watchers]) watcher();
      }
      /** @internal */
      _committed(url2, name, loaderId) {
        this._url = url2;
        this._name = name ?? "";
        this._loaderId = loaderId;
        if (!this._parent) this._page._goingTo = false;
        this._events.clear();
        this._events.add("commit");
        this._inflight.clear();
        this._code.clear();
        if (!this._leaving?.loaderId || this._leaving.loaderId === loaderId) this._leaving = void 0;
        this._idle();
        this._changed();
      }
      /** @internal */
      _idle() {
        clearTimeout(this.idleTimer);
        this._events.delete("networkidle");
        if (this._inflight.size) return;
        this.idleTimer = setTimeout(() => {
          this._events.add("networkidle");
          this._changed();
        }, 500);
        this.idleTimer.unref();
      }
      /** The document's world if it can be asked something right now, without waiting for one.
       * @internal */
      _live() {
        return this.world?.dead ? void 0 : this.world;
      }
      /** @internal */
      _setWorld(world) {
        this.world?.destroy("Execution context was destroyed, most likely because of a navigation");
        this.world = world;
        this._changed();
      }
      /** @internal */
      _dropWorld(match, reason = "Execution context was destroyed, most likely because of a navigation") {
        if (this.world && match(this.world)) {
          this.world.destroy(reason);
          this.world = void 0;
        }
      }
      /** @internal */
      _detach() {
        this._detached = true;
        this._parent?._children.delete(this);
        this._dropWorld(() => true, "Frame was detached");
        clearTimeout(this.idleTimer);
        this._changed();
      }
      /** Resolves when `ready` holds. Rechecked on every change to the frame, so there is no polling.
       * @internal */
      async _until(ready2, limit, message) {
        if (ready2()) return;
        let stop;
        const wait = new Promise((resolve22, reject) => {
          const check = () => {
            try {
              if (ready2()) resolve22();
            } catch (error) {
              reject(error);
            }
          };
          this.watchers.add(check);
          stop = () => this.watchers.delete(check);
        });
        try {
          await within(Promise.race([wait, this._page._gone.promise]), limit, message);
        } finally {
          stop();
        }
      }
      // ---- running code
      /** @internal */
      async _world(limit) {
        if (this._detached) throw new Error("Frame was detached");
        if (this.world && !this.world.dead) return this.world;
        await this._until(() => {
          if (this._detached) throw new Error("Frame was detached");
          return Boolean(this.world && !this.world.dead);
        }, limit, () => `Timeout ${limit.limit}ms exceeded waiting for the frame to load.`);
        return this.world;
      }
      /** Calls the in-page engine once, in whatever document is there now.
       * @internal */
      async _call(declaration, args, byValue, limit) {
        const answer = this._page._answering();
        if (!answer) return this._send(declaration, args, byValue, limit);
        try {
          return await this._send(`function(...a) { return this.inFrame(() => (${declaration}).apply(this, a), ${answer.most}) }`, args, byValue, limit);
        } catch (error) {
          if (!isGone(error) || this._detached || this._page.isClosed()) throw error;
          return this._send(declaration, args, byValue, limit);
        } finally {
          answer.done();
        }
      }
      /** @internal */
      async _drawn(most) {
        await this._send("function(t) { return this.drawn(t) }", [{ value: most }], true, deadline(most * 2, most * 2)).catch(() => {
        });
      }
      /** The same without waiting for the frame that answers the last input.
       * @internal */
      async _send(declaration, args, byValue, limit) {
        const world = await this._world(limit);
        const work = world.helper().then((helper) => this._page.driver.call(helper, declaration, args, byValue));
        work.catch(() => {
        });
        return Promise.race([work, world.gone]);
      }
      /** @internal */
      async _film(call, t) {
        await this._call(`function(t) { return this.film.${call}(t) }`, [{ value: t }], true, deadline(6e4, 6e4));
      }
      /** Runs a script at once, without the frame that answers the last input. A clock the test moves by hand
       * must not lose time to that.
       * @internal */
      async _now(script) {
        return unwrap((await this._send("function(t) { return this.evaluateText(t, null, []) }", [{ value: script }], true, deadline(0, 0))).value);
      }
      /** Calls an engine method that takes (steps, handles, ...rest). Survives navigations by asking again.
       * @internal */
      async _ask(method, steps, rest, { handles = [], limit = deadline(0, 0), now: now2 = false, early = now2 } = {}) {
        if (!early) await this._arrived();
        for (; ; ) {
          const args = [{ value: steps }, { value: rest(limit.page()) }, ...handles.map((handle) => ({ objectId: handle._objectId }))];
          try {
            const { value: value2 } = await within(this[now2 ? "_send" : "_call"](`function(s, r, ...h) { return this.${method}(s, h, ...r) }`, args, true, limit), limit, () => "hung", 1e3);
            if (value2?.failed === "still" && this._page._loading(patience.ms) && !limit.over()) continue;
            return value2;
          } catch (error) {
            if (!isGone(error) || this._page.isClosed() || this._detached || handles.length) throw error;
            if (limit.over()) throw new TimeoutError("hung");
            await sleep(1);
          }
        }
      }
      /** @internal */
      async _evaluate(fn, arg, asHandle, before = {}) {
        await this._arrived();
        const limit = before.limit ?? deadline(0, 0);
        const used = [];
        const packed22 = pack(arg, used, (value22) => value22 instanceof JSHandle);
        const count = used.length;
        const handles = [...used, ...before.handles ?? []].map((handle) => ({ objectId: handle._objectId }));
        const text3 = typeof fn === "string";
        if (asHandle) {
          const declaration = text3 ? "function(t, a, ...h) { return this.handleText(t, a, h) }" : around(functionText(fn), "t, a, ...h", "f(this.parse(a, h))");
          return this._handle(await this._call(declaration, [{ value: text3 ? fn : null }, { value: packed22 }, ...handles], false, limit));
        }
        if (before.steps) {
          const body = functionText(fn);
          const { value: value22 } = before.all ? await this._call(around(body, "s, a, c, ...h", "this.evaluateAll(s, f, a, h, c)"), [{ value: before.steps }, { value: packed22 }, { value: count }, ...handles], true, limit) : await within(this._call(around(body, "s, a, c, t, ...h", "this.evaluateOn(s, f, a, h, t, c)"), [{ value: before.steps }, { value: packed22 }, { value: count }, { value: limit.page() }, ...handles], true, limit), limit, () => "hung", 1e3);
          return value22.failed ? value22 : unwrap(value22);
        }
        const { value: value2 } = await this._call(text3 ? "function(t, a, ...h) { return this.evaluateText(t, a, h) }" : around(functionText(fn), "t, a, ...h", "this.evaluate(f, a, h)"), [{ value: text3 ? fn : null }, { value: packed22 }, ...handles], true, limit);
        return unwrap(value2);
      }
      /** @internal */
      _release(objectId) {
        this._page.driver.release(objectId);
      }
      /** @internal */
      _handle(remote) {
        return remote.subtype === "node" ? new ElementHandle(this, remote) : new JSHandle(this, remote);
      }
      async evaluate(fn, arg) {
        return this._evaluate(fn, arg, false);
      }
      async evaluateHandle(fn, arg) {
        return this._evaluate(fn, arg, true);
      }
      // ---- where it is
      page() {
        return this._page;
      }
      name() {
        return this._name;
      }
      url() {
        return this._url;
      }
      parentFrame() {
        return this._parent ?? null;
      }
      childFrames() {
        return [...this._children];
      }
      isDetached() {
        return this._detached;
      }
      async title() {
        return this.evaluate(() => document.title);
      }
      /** The page's HTML. With `includeShadow` its open shadow roots are in it, as templates that build them again. */
      async content({ includeShadow = false } = {}) {
        return this.evaluate((includeShadow2) => {
          const root = document.documentElement;
          const shadowRoots = [];
          const collect = (from) => {
            for (const { shadowRoot } of from.querySelectorAll("*")) if (shadowRoot) {
              shadowRoots.push(shadowRoot);
              collect(shadowRoot);
            }
          };
          if (includeShadow2) collect(document);
          const open = root ? root.cloneNode(false).outerHTML.replace(/<\/html>$/, "") : "";
          const html = root && shadowRoots.length ? `${open}${root.getHTML({ shadowRoots })}</html>` : root?.outerHTML ?? "";
          return (document.doctype ? new XMLSerializer().serializeToString(document.doctype) : "") + html;
        }, includeShadow);
      }
      async setContent(html, options2 = {}) {
        const limit = deadline(options2.timeout, this._page._navigationTimeout());
        this._events.clear();
        this._events.add("commit");
        await this.evaluate((text3) => {
          document.open();
          document.write(text3);
          document.close();
        }, html);
        const state2 = options2.waitUntil ?? "load";
        const ready2 = await this.evaluate(() => document.readyState);
        if (ready2 !== "loading") {
          this._events.add("domcontentloaded");
        }
        if (ready2 === "complete") this._events.add("load");
        await this._until(() => this._events.has(state2), limit, () => `frame.setContent: Timeout ${limit.limit}ms exceeded.`);
      }
      async goto(url2, options2 = {}) {
        try {
          return await this.travel(url2, options2);
        } finally {
          if (!this._parent) this._page._goingTo = false;
        }
      }
      async travel(url2, options2) {
        const page = this._page;
        const limit = deadline(options2.timeout, page._navigationTimeout());
        const target = page._resolve(url2);
        const until = options2.waitUntil ?? "load";
        const late = () => `page.goto: Timeout ${limit.limit}ms exceeded.
Call log:
  - navigating to "${target}", waiting until "${until}"
`;
        this._failures = [];
        this.trip = this.arriving = void 0;
        page._unseen = false;
        if (!this._parent) page._goingTo = true;
        const { loaderId, error } = await within(Promise.race([page.driver.navigate(this._id, target, options2.referer), page._gone.promise]), limit, late);
        const moved = () => loaderId ? page._moved.get(loaderId) : void 0;
        if (error && !moved()) throw new Error(`page.goto: ${error} at ${target}`);
        if (loaderId) {
          await this._until(() => {
            const step = moved();
            if (step) return Boolean(step.loaderId && this._loaderId === step.loaderId);
            const failure = this._failures.find((entry) => entry.loaderId === loaderId);
            if (failure) throw new Error(`page.goto: ${failure.error} at ${target}`);
            if (this._loaderId === loaderId) return true;
            if (page._documents.get(loaderId)?._superseded) throw new Error(`page.goto: Navigation to "${target}" is interrupted by another navigation`);
            return false;
          }, limit, late);
        }
        await this._until(() => until === "commit" || this._events.has(until), limit, late);
        if (until === "load" && loaderId) this._arrive();
        return loaderId ? page._documents.get(moved()?.loaderId ?? loaderId)?.request._response ?? null : null;
      }
      arriving;
      /** `load` fires before lazy code has arrived and run. A look that gets one chance, such as an evaluate
       * or a count, waits for that code. An assertion that waits anyway starts right away, and a test that
       * goes straight on to another page never pays for it.
       * @internal */
      _arrive() {
        const trip = this.trip = {};
        const wait = this._calm(300, () => this.trip !== trip).then(() => {
          if (this.trip === trip) this.arriving = void 0;
        });
        this.arriving = wait;
      }
      trip;
      /** @internal */
      _landed() {
        this._page.mainFrame().trip = this.trip = this._page.mainFrame().arriving = this.arriving = void 0;
      }
      /** @internal */
      async _arrived() {
        await this._page.mainFrame().arriving;
        await this.arriving;
      }
      /** Waits for lazy code and gives it 20 turns to put itself on the page, 300 ms at most, so what
       * follows sees the page a person would.
       * @internal */
      async _calm(most = 300, left = () => false) {
        const limit = deadline(most, most);
        try {
          for (let turn = 0; turn < 6 && !limit.over() && !left(); turn++) {
            await this._until(() => !this._code.size, limit, () => "");
            await within(this._call("function() { return this.turns(20) }", [], true, limit), limit, () => "");
            if (!this._code.size) return;
          }
        } catch {
        }
      }
      _touched;
      /** Before the first input in a new document, and before the first read of an element, the page has to
       * have finished building itself, a second at most. Time in which it was frozen doesn't count, up to
       * 2.5 s in all. A person never clicks or reads sooner, and an app is allowed to rely on that.
       * @internal */
      async _ready() {
        const world = this.world;
        if (!world || world === this._touched) return;
        this._touched = world;
        const code = deadline(1e3, 1e3);
        const limit = deadline(2500, 2500);
        try {
          while (!code.over()) {
            await this._until(() => !this._code.size, code, () => "");
            await this._call("function(t, l) { return this.calm(t, l) }", [{ value: Math.max(1, code.left()) }, { value: limit.left() }], true, limit);
            if (!this._code.size) return;
          }
        } catch {
        }
      }
      _seen;
      /** Before the first input, the document must also have been on the screen: a browser drops a press on
       * something it hasn't drawn yet. Answers whether there was anything to wait for.
       * @internal */
      async _shown() {
        await this._ready();
        const world = this.world;
        if (!world || world === this._seen) return false;
        this._seen = world;
        try {
          const waited = Boolean((await this._call("function(t) { return this.shown(t) }", [{ value: 1e3 }], true, deadline(1500, 1500))).value);
          if (!this._parent) return waited;
          await this._page.mainFrame()._drawn(500);
          return true;
        } catch {
          return false;
        }
      }
      async waitForLoadState(state2 = "load", options2 = {}) {
        const limit = deadline(options2.timeout, this._page._navigationTimeout());
        await this._until(() => this._events.has(state2), limit, () => `page.waitForLoadState: Timeout ${limit.limit}ms exceeded.`);
      }
      async waitForURL(url2, options2 = {}) {
        const limit = deadline(options2.timeout, this._page._navigationTimeout());
        const state2 = options2.waitUntil ?? "load";
        await this._until(() => urlMatches(this._page._baseURL(), this._url, url2) && (state2 === "commit" || this._events.has(state2)), limit, () => `page.waitForURL: Timeout ${limit.limit}ms exceeded.
waiting for navigation to "${String(url2)}" until "${state2}", the page is at ${this._url}`);
      }
      async waitForNavigation(options2 = {}) {
        const limit = deadline(options2.timeout, this._page._navigationTimeout());
        const before = this._moves;
        const state2 = options2.waitUntil ?? "load";
        await this._until(() => this._moves !== before && urlMatches(this._page._baseURL(), this._url, options2.url) && (state2 === "commit" || this._events.has(state2)), limit, () => `page.waitForNavigation: Timeout ${limit.limit}ms exceeded.`);
        return this._loaderId && this._page._documents.get(this._loaderId)?.request._response || null;
      }
      /** @internal */
      _moves = 0;
      async waitForTimeout(ms) {
        await sleep(ms);
      }
      async waitForFunction(fn, arg, options2 = {}) {
        const limit = deadline(options2.timeout, this._page._timeout());
        const used = [];
        const packed22 = pack(arg, used, (value2) => value2 instanceof JSHandle);
        const call = "this.waitForFunction(f, a, h, t, p)";
        const declaration = typeof fn === "string" ? `function(a, t, p, ...h) { const f = this.textFunction(${JSON.stringify(fn)}); return ${call} }` : around(functionText(fn), "a, t, p, ...h", call);
        const late = `page.waitForFunction: Timeout ${limit.limit}ms exceeded.`;
        for (; ; ) {
          try {
            const remote = await within(this._call(declaration, [{ value: packed22 }, { value: limit.left() }, { value: options2.polling ?? "raf" }, ...used.map((handle) => ({ objectId: handle._objectId }))], false, limit), limit, () => late, 1e3);
            return this._handle(remote);
          } catch (error) {
            if (/__bonker_timeout__/.test(error.message)) throw new TimeoutError(late);
            if (!isGone(error) || this._page.isClosed() || this._detached) throw error;
            await sleep(1);
          }
        }
      }
      // ---- elements
      /** @internal */
      _locate(steps, text3) {
        return new Locator(this, [], steps, text3);
      }
      locator(selector, options2) {
        if (selector instanceof Locator) return options2 ? selector.filter(options2) : selector;
        const found = parseSelector(selector);
        const made = new Locator(this, found.path, found.steps, `locator(${quote(selector)})`);
        return options2 ? made.filter(options2) : made;
      }
      frameLocator(selector) {
        return new FrameLocator(this.locator(selector));
      }
      async $(selector, options2) {
        return one2(await this.$$(selector), selector, options2?.strict ?? this._strict());
      }
      async $$(selector) {
        return this.locator(selector)._plain().elementHandles();
      }
      async $eval(selector, fn, arg) {
        return this.locator(selector).first()._plain().evaluate(fn, arg);
      }
      async $$eval(selector, fn, arg) {
        return this.locator(selector)._plain().evaluateAll(fn, arg);
      }
      async waitForSelector(selector, options2 = {}) {
        const locator = this._by(selector, options2);
        await locator.waitFor(options2);
        return options2.state === "hidden" || options2.state === "detached" ? null : (await locator.elementHandles())[0] ?? null;
      }
      /** @internal */
      _strict() {
        return Boolean(this._page.context()._options.strictSelectors);
      }
      /** @internal */
      _by(selector, { strict = this._strict() } = {}) {
        const locator = this.locator(selector);
        return (strict ? locator : locator.first())._plain();
      }
      click(selector, options2) {
        return this._by(selector, options2).click(options2);
      }
      dblclick(selector, options2) {
        return this._by(selector, options2).dblclick(options2);
      }
      tap(selector, options2) {
        return this._by(selector, options2).tap(options2);
      }
      hover(selector, options2) {
        return this._by(selector, options2).hover(options2);
      }
      fill(selector, value2, options2) {
        return this._by(selector, options2).fill(value2, options2);
      }
      type(selector, text3, options2) {
        return this._by(selector, options2).pressSequentially(text3, options2);
      }
      press(selector, key, options2) {
        return this._by(selector, options2).press(key, options2);
      }
      focus(selector, options2) {
        return this._by(selector, options2).focus(options2);
      }
      check(selector, options2) {
        return this._by(selector, options2).check(options2);
      }
      uncheck(selector, options2) {
        return this._by(selector, options2).uncheck(options2);
      }
      setChecked(selector, checked, options2) {
        return this._by(selector, options2).setChecked(checked, options2);
      }
      selectOption(selector, values, options2) {
        return this._by(selector, options2).selectOption(values, options2);
      }
      setInputFiles(selector, files2, options2) {
        return this._by(selector, options2).setInputFiles(files2, options2);
      }
      textContent(selector, options2) {
        return this._by(selector, options2).textContent(options2);
      }
      innerText(selector, options2) {
        return this._by(selector, options2).innerText(options2);
      }
      innerHTML(selector, options2) {
        return this._by(selector, options2).innerHTML(options2);
      }
      inputValue(selector, options2) {
        return this._by(selector, options2).inputValue(options2);
      }
      getAttribute(selector, name, options2) {
        return this._by(selector, options2).getAttribute(name, options2);
      }
      isVisible(selector, options2) {
        return this._by(selector, options2).isVisible(options2);
      }
      isHidden(selector, options2) {
        return this._by(selector, options2).isHidden(options2);
      }
      isEnabled(selector, options2) {
        return this._by(selector, options2).isEnabled(options2);
      }
      isDisabled(selector, options2) {
        return this._by(selector, options2).isDisabled(options2);
      }
      isEditable(selector, options2) {
        return this._by(selector, options2).isEditable(options2);
      }
      isChecked(selector, options2) {
        return this._by(selector, options2).isChecked(options2);
      }
      dispatchEvent(selector, type, init, options2) {
        return this._by(selector, options2).dispatchEvent(type, init, options2);
      }
      dragAndDrop(source, target, options2) {
        return this._by(source, options2).dragTo(this._by(target, options2), options2);
      }
      async addScriptTag({ url: url2, path, content, type } = {}) {
        if (path) content = `${await (await import("node:fs/promises")).readFile(path, "utf8")}
//# sourceURL=${path}`;
        return this.evaluateHandle(async ({ url: url22, content: content2, type: type2 }) => {
          const script = document.createElement("script");
          if (type2) script.type = type2;
          const loaded = url22 ? new Promise((resolve22, reject) => {
            script.onload = resolve22;
            script.onerror = () => reject(new Error(`Failed to load script at ${url22}`));
          }) : void 0;
          if (url22) script.src = url22;
          else script.text = content2 ?? "";
          document.head.append(script);
          await loaded;
          return script;
        }, { url: url2, content, type });
      }
      async addStyleTag({ url: url2, path, content } = {}) {
        if (path) content = await (await import("node:fs/promises")).readFile(path, "utf8");
        return this.evaluateHandle(async ({ url: url22, content: content2 }) => {
          const node = url22 ? Object.assign(document.createElement("link"), { rel: "stylesheet", href: url22 }) : Object.assign(document.createElement("style"), { textContent: content2 });
          const loaded = new Promise((resolve22, reject) => {
            node.onload = resolve22;
            node.onerror = () => reject(new Error(`Failed to load stylesheet at ${url22}`));
          });
          document.head.append(node);
          await loaded;
          return node;
        }, { url: url2, content });
      }
      async frameElement() {
        const parent = this._parent;
        if (!parent) throw new Error("Main frame has no element");
        for (const handle of await parent.locator("iframe, frame").elementHandles()) if (await handle.contentFrame() === this) return handle;
        throw new Error("Frame has been detached.");
      }
      /** Where this frame's content starts in the page's own viewport.
       * @internal */
      async _offset() {
        if (!this._parent) return { x: 0, y: 0 };
        const { value: value2 } = await this._call("function() { return this.frameOffset() }", [], true, deadline(5e3, 5e3));
        if (!value2.partial) return value2;
        const holder = await this.frameElement();
        const { value: inset } = await this._parent._call("function(e) { return this.frameInset(e) }", [{ objectId: holder._objectId }], true, deadline(5e3, 5e3));
        const above = await this._parent._offset();
        return { x: inset.x + above.x, y: inset.y + above.y };
      }
    };
    keys = /* @__PURE__ */ new Map();
    shifted = /* @__PURE__ */ new Map();
    define = (code, key, keyCode, options2 = {}) => {
      const entry = { key, code, keyCode, text: options2.text ?? (key.length === 1 ? key : void 0), location: options2.location ?? 0 };
      keys.set(code, entry);
      if (!keys.has(key) || key.length === 1) keys.set(key, entry);
      if (options2.shift) {
        const upper = { ...entry, key: options2.shift, text: options2.shift };
        shifted.set(code, upper);
        keys.set(options2.shift, upper);
      }
    };
    for (let i = 0; i < 26; i++) {
      const letter = String.fromCharCode(97 + i);
      define(`Key${letter.toUpperCase()}`, letter, 65 + i, { shift: letter.toUpperCase() });
    }
    [...")!@#$%^&*("].forEach((shift, digit) => define(`Digit${digit}`, String(digit), 48 + digit, { shift }));
    for (const [code, key, shift, keyCode] of [["Backquote", "`", "~", 192], ["Minus", "-", "_", 189], ["Equal", "=", "+", 187], ["BracketLeft", "[", "{", 219], ["BracketRight", "]", "}", 221], ["Backslash", "\\", "|", 220], ["Semicolon", ";", ":", 186], ["Quote", "'", '"', 222], ["Comma", ",", "<", 188], ["Period", ".", ">", 190], ["Slash", "/", "?", 191]]) define(code, key, keyCode, { shift });
    for (const [code, key, keyCode, location] of [["ShiftLeft", "Shift", 16, 1], ["ShiftRight", "Shift", 16, 2], ["ControlLeft", "Control", 17, 1], ["ControlRight", "Control", 17, 2], ["AltLeft", "Alt", 18, 1], ["AltRight", "Alt", 18, 2], ["MetaLeft", "Meta", 91, 1], ["MetaRight", "Meta", 92, 2]]) define(code, key, keyCode, { location });
    for (const [key, keyCode] of [["Escape", 27], ["Tab", 9], ["CapsLock", 20], ["Backspace", 8], ["Insert", 45], ["Delete", 46], ["Home", 36], ["End", 35], ["PageUp", 33], ["PageDown", 34], ["ArrowLeft", 37], ["ArrowUp", 38], ["ArrowRight", 39], ["ArrowDown", 40], ["ContextMenu", 93], ["Pause", 19], ["ScrollLock", 145], ["NumLock", 144], ["PrintScreen", 44]]) define(key, key, keyCode);
    define("Enter", "Enter", 13, { text: "\r" });
    keys.set("\n", keys.get("Enter"));
    keys.set("\r", keys.get("Enter"));
    define("Space", " ", 32);
    for (let i = 1; i <= 12; i++) define(`F${i}`, `F${i}`, 111 + i);
    for (let i = 0; i < 10; i++) keys.set(`Numpad${i}`, { key: String(i), code: `Numpad${i}`, keyCode: 96 + i, text: String(i), location: 3 });
    for (const [name, key, keyCode] of [["Multiply", "*", 106], ["Add", "+", 107], ["Subtract", "-", 109], ["Decimal", ".", 110], ["Divide", "/", 111]]) keys.set(`Numpad${name}`, { key, code: `Numpad${name}`, keyCode, text: key, location: 3 });
    keys.set("NumpadEnter", { key: "Enter", code: "NumpadEnter", keyCode: 13, text: "\r", location: 3 });
    bits = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
    platformKey = (name) => name === "ControlOrMeta" ? process.platform === "darwin" ? "Meta" : "Control" : name;
    Keyboard = class {
      constructor(page) {
        this.page = page;
      }
      page;
      held = /* @__PURE__ */ new Set();
      pressed = /* @__PURE__ */ new Set();
      modifiers() {
        let mask = 0;
        for (const name of this.held) mask |= bits[name];
        return mask;
      }
      lookup(name) {
        const key = platformKey(name);
        const entry = this.held.has("Shift") && shifted.get(key) || keys.get(key);
        if (!entry) throw new Error(`Unknown key: "${name}"`);
        return this.held.has("Shift") && entry.text ? shifted.get(entry.code) ?? entry : entry;
      }
      async down(name) {
        const entry = this.lookup(name);
        const repeat = this.pressed.has(entry.code);
        this.pressed.add(entry.code);
        if (bits[entry.key]) this.held.add(entry.key);
        const blocked = [...this.held].some((modifier) => modifier !== "Shift");
        await this.page.driver.key({ type: "down", ...entry, text: blocked ? void 0 : entry.text, modifiers: this.modifiers(), repeat });
      }
      async up(name) {
        const entry = this.lookup(name);
        if (bits[entry.key]) this.held.delete(entry.key);
        this.pressed.delete(entry.code);
        await this.page.driver.key({ type: "up", ...entry, modifiers: this.modifiers(), repeat: false });
      }
      async press(combo, options2 = {}) {
        await this.page.beforeInput();
        const tab = /(^|\+)Tab$/.test(combo);
        if (tab || this.tabbed) await this.page.focusLanded();
        if (/(^|\+)(Enter|NumpadEnter|Space| )$/.test(combo)) await this.page.answered();
        this.tabbed = tab;
        await this.strike(combo, options2);
        await this.page.afterInput();
      }
      /** Whether the last key was Tab, and the page may still be moving the focus. */
      tabbed = false;
      async strike(combo, options2) {
        const parts = [];
        let part = "";
        for (const char of combo) {
          if (char === "+" && part) {
            parts.push(part);
            part = "";
          } else part += char;
        }
        parts.push(part);
        const last = parts.pop();
        for (const name of parts) await this.down(name);
        await this.down(last);
        if (options2.delay) await new Promise((resolve22) => setTimeout(resolve22, options2.delay));
        await this.up(last);
        for (const name of parts.reverse()) await this.up(name);
      }
      async type(text3, options2 = {}) {
        await this.page.beforeInput();
        if (this.tabbed) await this.page.focusLanded();
        this.tabbed = false;
        for (const char of text3) {
          if (keys.has(char)) await this.strike(char, options2);
          else {
            if (options2.delay) await new Promise((resolve22) => setTimeout(resolve22, options2.delay));
            await this.insertText(char);
          }
        }
        await this.page.afterInput();
      }
      async insertText(text3) {
        await this.page.driver.insertText(text3);
      }
      async hold(modifiers) {
        const wanted = new Set(modifiers.map(platformKey));
        const before = [...this.held];
        for (const name of before) if (!wanted.has(name)) await this.up(name);
        for (const name of wanted) if (!this.held.has(name)) await this.down(name);
        return before;
      }
    };
    Mouse = class {
      constructor(page) {
        this.page = page;
      }
      page;
      x = 0;
      y = 0;
      buttons = /* @__PURE__ */ new Set();
      last = "none";
      mask() {
        return (this.buttons.has("left") ? 1 : 0) | (this.buttons.has("right") ? 2 : 0) | (this.buttons.has("middle") ? 4 : 0);
      }
      async move(x, y, { steps = 1 } = {}) {
        const from = { x: this.x, y: this.y };
        this.x = x;
        this.y = y;
        for (let i = 1; i <= steps; i++) {
          await this.page.driver.mouse("move", from.x + (x - from.x) * (i / steps), from.y + (y - from.y) * (i / steps), this.last, this.mask(), this.page.keyboard.modifiers(), 0);
          if (this.buttons.size && (i === 1 || i === steps)) await this.page.nextFrame();
        }
      }
      async down({ button = "left", clickCount = 1 } = {}) {
        await this.page.beforeInput();
        this.buttons.add(button);
        this.last = button;
        await this.page.driver.mouse("down", this.x, this.y, button, this.mask(), this.page.keyboard.modifiers(), clickCount);
        await this.page.afterInput();
      }
      async up({ button = "left", clickCount = 1 } = {}) {
        this.buttons.delete(button);
        this.last = "none";
        await this.page.driver.mouse("up", this.x, this.y, button, this.mask(), this.page.keyboard.modifiers(), clickCount);
        await this.page.afterInput();
      }
      /** Move, press and release leave in one burst: the browser keeps their order. */
      async click(x, y, { button = "left", clickCount = 1, delay } = {}) {
        await this.page.beforeInput();
        if (delay) {
          await this.move(x, y);
          for (let count = 1; count <= clickCount; count++) {
            await this.down({ button, clickCount: count });
            await new Promise((resolve22) => setTimeout(resolve22, delay));
            await this.up({ button, clickCount: count });
            if (count < clickCount) await new Promise((resolve22) => setTimeout(resolve22, delay));
          }
          return;
        }
        const { driver, keyboard } = this.page;
        const jobs = [this.move(x, y)];
        for (let count = 1; count <= clickCount; count++) {
          this.buttons.add(button);
          jobs.push(driver.mouse("down", x, y, button, this.mask(), keyboard.modifiers(), count));
          this.buttons.delete(button);
          jobs.push(driver.mouse("up", x, y, button, this.mask(), keyboard.modifiers(), count));
        }
        await Promise.all(jobs);
        await this.page.afterInput();
      }
      async dblclick(x, y, options2 = {}) {
        await this.click(x, y, { ...options2, clickCount: 2 });
      }
      async wheel(deltaX, deltaY) {
        await this.page.driver.wheel(this.x, this.y, deltaX, deltaY, this.page.keyboard.modifiers());
        await this.page.afterInput(500);
      }
    };
    Touchscreen = class {
      constructor(page) {
        this.page = page;
      }
      page;
      async tap(x, y) {
        if (!this.page.hasTouch()) throw new Error("hasTouch must be enabled on the browser context before using the touchscreen.");
        await this.page.driver.tap(x, y, this.page.keyboard.modifiers());
        await this.page.afterInput();
      }
    };
    sockets_default = `"use strict";var __bonkerModule=(()=>{var n=globalThis;function g(){let u=n.WebSocket,a=new Map,b=Math.random().toString(36).slice(2),p=0,i=s=>n.__bonkerCall(JSON.stringify({socket:s})),c=s=>{if(typeof s=="string")return{data:s};let e=ArrayBuffer.isView(s)?new Uint8Array(s.buffer,s.byteOffset,s.byteLength):new Uint8Array(s),t="";for(let r=0;r<e.length;r+=32768)t+=String.fromCharCode(...e.subarray(r,r+32768));return{data:btoa(t),binary:!0}},l=s=>Uint8Array.from(atob(s),e=>e.charCodeAt(0)).buffer,h=(s,e)=>new DOMException(s,e);class y extends EventTarget{static CONNECTING=0;static OPEN=1;static CLOSING=2;static CLOSED=3;CONNECTING=0;OPEN=1;CLOSING=2;CLOSED=3;url;extensions="";readyState=0;protocol="";#t=\`\${b}-\${++p}\`;#r;#s=new Map;#a="blob";#e;#i=!1;#c=[];#n;constructor(e,t){super();try{this.url=new URL(e,document.baseURI).href.replace(/^http/,"ws")}catch{throw h(\`Failed to construct 'WebSocket': The URL '\${e}' is invalid.\`,"SyntaxError")}if(!/^wss?:/.test(this.url))throw h(\`Failed to construct 'WebSocket': The URL's scheme must be either 'http', 'https', 'ws', or 'wss'. '\${this.url.split(":")[0]}:' is not allowed.\`,"SyntaxError");this.#r=t===void 0?[]:Array.isArray(t)?t.map(String):[String(t)],a.set(this.#t,this),i({type:"created",id:this.#t,url:this.url,protocols:this.#r})}#o(e){this.dispatchEvent(e)}#l(e,t){this.#s.has(e)||this.addEventListener(e,r=>{this.#s.get(e)?.call(this,r)}),this.#s.set(e,typeof t=="function"?t:null)}get onopen(){return this.#s.get("open")??null}set onopen(e){this.#l("open",e)}get onmessage(){return this.#s.get("message")??null}set onmessage(e){this.#l("message",e)}get onclose(){return this.#s.get("close")??null}set onclose(e){this.#l("close",e)}get onerror(){return this.#s.get("error")??null}set onerror(e){this.#l("error",e)}get binaryType(){return this.#a}set binaryType(e){this.#a=e,this.#i&&(this.#e.binaryType=e)}get bufferedAmount(){return this.#i?this.#e.bufferedAmount:0}send(e){if(this.readyState===0)throw h("Failed to execute 'send' on 'WebSocket': Still in CONNECTING state.","InvalidStateError");if(this.readyState!==1)return;if(this.#i)return this.#e.send(e);let t=d=>i({type:"fromPage",id:this.#t,payload:d}),r=e instanceof Blob;if(!r&&!this.#n)return t(c(typeof e=="object"?e:String(e)));let o=(r?e.arrayBuffer():Promise.resolve(e)).then(d=>d),f=(this.#n??Promise.resolve()).then(async()=>{t(c(await o)),this.#n===f&&(this.#n=void 0)});this.#n=f}close(e,t){if(e!==void 0&&e!==1e3&&(e<3e3||e>4999))throw h(\`Failed to execute 'close' on 'WebSocket': The close code must be either 1000, or between 3000 and 4999. \${e} is neither.\`,"InvalidAccessError");this.readyState>1||(this.readyState=2,this.#i?this.#e.close(e,t):i({type:"pageClosed",id:this.#t,code:e,reason:t}))}hear(e){switch(e.type){case"pass":this.#u();break;case"connect":this.#b();break;case"open":this.#h(this.#r[0]??"");break;case"toPage":if(this.#h(this.#r[0]??""),this.readyState!==1)break;this.#d(e.payload.binary?this.#a==="arraybuffer"?l(e.payload.data):new Blob([l(e.payload.data)]):e.payload.data);break;case"toServer":this.#e?.readyState===0?this.#c.push(e.payload):this.#e?.readyState===1&&this.#e.send(e.payload.binary?l(e.payload.data):e.payload.data);break;case"closePage":this.#y(e.code,e.reason,e.clean);break;case"closeServer":this.#e?this.#e.readyState<2&&(e.code===1e3||e.code!==void 0&&e.code>=3e3&&e.code<=4999?this.#e.close(e.code,e.reason):this.#e.close()):i({type:"serverClosed",id:this.#t,code:e.code,reason:e.reason,clean:e.clean})}}#d(e){this.#o(new MessageEvent("message",{data:e,origin:new URL(this.url).origin}))}#h(e){this.readyState===0&&(this.protocol=e,this.readyState=1,this.#o(new Event("open")))}#y(e,t,r){this.readyState!==3&&(this.readyState=3,this.#o(new CloseEvent("close",{code:e??1005,reason:t??"",wasClean:r??!0})),(!this.#e||this.#e.readyState===3)&&a.delete(this.#t))}#f(){return new u(this.url,this.#r)}#u(){let e=this.#e=this.#f();this.#i=!0,e.binaryType=this.#a,e.onopen=()=>this.#h(e.protocol),e.onmessage=({data:t})=>this.#d(t),e.onerror=()=>this.#o(new Event("error")),e.onclose=({code:t,reason:r,wasClean:o})=>this.#y(t,r,o)}#b(){let e=this.#e=this.#f();e.binaryType="arraybuffer",e.onopen=()=>{for(let t of this.#c.splice(0))e.send(t.binary?l(t.data):t.data);this.#h(e.protocol)},e.onmessage=({data:t})=>i({type:"fromServer",id:this.#t,payload:c(t)}),e.onerror=()=>this.#o(new Event("error")),e.onclose=({code:t,reason:r,wasClean:o})=>{i({type:"serverClosed",id:this.#t,code:t,reason:r,clean:o}),this.readyState===3&&a.delete(this.#t)}}}Object.defineProperty(y,"name",{value:"WebSocket"}),n.WebSocket=y,n.__bonkerSockets={hear:s=>{for(let e of s)a.get(e.id)?.hear(e)}}}n.WebSocket&&!n.__bonkerSockets&&g();})();
`;
    socketScript = `(() => { ${sockets_default} })()`;
    packed2 = (message) => typeof message === "string" ? { data: message } : { data: Buffer.from(message).toString("base64"), binary: true };
    opened = ({ data, binary }) => binary ? Buffer.from(data, "base64") : data;
    Link = class {
      constructor(id, url2, protocols, frame) {
        this.id = id;
        this.url = url2;
        this.protocols = protocols;
        this.frame = frame;
      }
      id;
      url;
      protocols;
      frame;
      page = new WebSocketRoute(this, "page");
      server = new WebSocketRoute(this, "server");
      connected = false;
      waiting = [];
      busy = false;
      /** Commands reach the page in the order they were given: one call at a time takes all that wait. */
      post(command) {
        this.waiting.push({ ...command, id: this.id });
        if (!this.busy) void this.flush();
      }
      async flush() {
        this.busy = true;
        await Promise.resolve();
        while (this.waiting.length) {
          const batch = this.waiting.splice(0);
          await this.frame.evaluate((commands) => {
            window.__bonkerSockets?.hear(commands);
          }, batch).catch(() => {
          });
        }
        this.busy = false;
      }
      hear(news) {
        if (news.type === "fromPage") {
          if (this.page._message) this.page._message(opened(news.payload));
          else if (this.connected) this.post({ type: "toServer", payload: news.payload });
        } else if (news.type === "fromServer") {
          if (this.server._message) this.server._message(opened(news.payload));
          else this.post({ type: "toPage", payload: news.payload });
        } else if (news.type === "pageClosed") {
          const { code, reason, clean: clean2 } = news;
          if (this.page._close) this.page._close(code, reason);
          else this.post({ type: "closeServer", code, reason, clean: clean2 });
        } else if (news.type === "serverClosed") {
          const { code, reason, clean: clean2 } = news;
          if (this.server._close) this.server._close(code, reason);
          else this.post({ type: "closePage", code, reason, clean: clean2 });
        }
      }
      /** The document went away, and took both ends with it. */
      gone() {
        this.page._close?.(void 0, void 0);
        this.server._close?.(void 0, void 0);
      }
    };
    WebSocketRoute = class {
      /** @internal */
      constructor(link, side) {
        this.link = link;
        this.side = side;
      }
      link;
      side;
      /** @internal */
      _message;
      /** @internal */
      _close;
      url() {
        return this.link.url;
      }
      protocols() {
        return [...this.link.protocols];
      }
      /** Opens the real connection and returns its end. Messages flow both ways until a handler takes them. */
      connectToServer() {
        if (this.side === "server") throw new Error("connectToServer must be called on the page-side WebSocketRoute");
        if (this.link.connected) throw new Error("Already connected to the server");
        this.link.connected = true;
        this.link.post({ type: "connect" });
        return this.link.server;
      }
      send(message) {
        this.link.post({ type: this.side === "page" ? "toPage" : "toServer", payload: packed2(message) });
      }
      onMessage(handler) {
        this._message = handler;
      }
      onClose(handler) {
        this._close = handler;
      }
      async close({ code, reason } = {}) {
        this.link.post({ type: this.side === "page" ? "closePage" : "closeServer", code, reason, clean: true });
      }
      async [Symbol.asyncDispose]() {
        await this.close();
      }
    };
    SocketDesk = class {
      constructor(page, entries) {
        this.page = page;
        this.entries = entries;
      }
      page;
      entries;
      links = /* @__PURE__ */ new Map();
      hear(news, frame) {
        if (news.type !== "created") {
          this.attempt(() => this.links.get(news.id)?.hear(news));
          return;
        }
        const link = new Link(news.id, news.url, news.protocols, frame);
        const base = this.page._baseURL()?.replace(/^http/, "ws");
        const entry = this.entries().find(({ match }) => urlMatches(base, news.url, match));
        if (!entry) return link.post({ type: "pass" });
        this.links.set(news.id, link);
        this.attempt(async () => {
          await entry.handler(link.page);
          if (!link.connected) link.post({ type: "open" });
        });
      }
      attempt(work) {
        void (async () => work())().catch((error) => this.page.context()._reportError(error));
      }
      /** Called when a frame shows another document or goes away, and without a frame when the page closes. */
      left(frame) {
        for (const [id, link] of this.links) if (!frame || link.frame === frame) {
          this.links.delete(id);
          this.attempt(() => link.gone());
        }
      }
    };
    WebStorage = class {
      /** @internal */
      constructor(_page, _kind) {
        this._page = _page;
        this._kind = _kind;
      }
      _page;
      _kind;
      ask(fn, name = "", value2 = "") {
        return this._page.evaluate(fn, { kind: this._kind, name, value: value2 });
      }
      async items() {
        return this.ask(({ kind: kind2 }) => Object.keys(window[kind2]).map((name) => ({ name, value: window[kind2].getItem(name) })));
      }
      async getItem(name) {
        return this.ask(({ kind: kind2, name: name2 }) => window[kind2].getItem(name2), name);
      }
      async setItem(name, value2) {
        await this.ask(({ kind: kind2, name: name2, value: value22 }) => window[kind2].setItem(name2, value22), name, value2);
      }
      async removeItem(name) {
        await this.ask(({ kind: kind2, name: name2 }) => window[kind2].removeItem(name2), name);
      }
      async clear() {
        await this.ask(({ kind: kind2 }) => window[kind2].clear());
      }
    };
    Recording = class _Recording {
      constructor(session) {
        this.session = session;
      }
      session;
      texts = /* @__PURE__ */ new Map();
      reading = /* @__PURE__ */ new Set();
      static async start(page, reset, loaded, on2, begin2) {
        const recording = new _Recording(await page.driver.session());
        const { session, texts, reading: reading2 } = recording;
        session.onevent = (method, params2) => {
          if (method === "Debugger.paused") return void session.send("Debugger.resume").catch(() => {
          });
          if (method === "Runtime.executionContextsCleared" && reset) return texts.clear();
          const found = method === on2.event ? loaded(params2) : void 0;
          if (!found) return;
          const entry = { url: found.url };
          texts.set(found.id, entry);
          const [ask, about, field] = on2.read(found.id);
          const work = session.send(ask, about).then((answer) => {
            entry.text = answer[field];
          }, () => {
          }).finally(() => reading2.delete(work));
          reading2.add(work);
        };
        await Promise.all([["Runtime.enable"], ...begin2].map(([method, params2]) => session.send(method, params2)));
        return recording;
      }
      async read() {
        await Promise.all(this.reading);
      }
    };
    Coverage = class {
      /** @internal */
      constructor(page) {
        this.page = page;
      }
      page;
      scripts;
      styles;
      check(call, running) {
        if (this.page.context().browser()?.browserType().name() !== "chromium") throw new Error(`coverage.${call}: only Chromium counts what a page used`);
        if (running) throw new Error(`coverage.${call}: already started`);
      }
      async startJSCoverage({ resetOnNavigation = true, reportAnonymousScripts = false } = {}) {
        this.check("startJSCoverage", this.scripts);
        this.scripts = await Recording.start(
          this.page,
          resetOnNavigation,
          ({ scriptId, url: url2 }) => url2 || reportAnonymousScripts ? { id: scriptId, url: url2 } : void 0,
          { event: "Debugger.scriptParsed", read: (scriptId) => ["Debugger.getScriptSource", { scriptId }, "scriptSource"] },
          [["Profiler.enable"], ["Profiler.startPreciseCoverage", { callCount: true, detailed: true }], ["Debugger.enable"], ["Debugger.setSkipAllPauses", { skip: true }]]
        );
      }
      async stopJSCoverage() {
        const { scripts } = this;
        if (!scripts) return [];
        this.scripts = void 0;
        const { result } = await scripts.session.send("Profiler.takePreciseCoverage");
        await scripts.read();
        await scripts.session.detach();
        return result.filter(({ scriptId }) => scripts.texts.has(scriptId)).map((entry) => {
          const source = scripts.texts.get(entry.scriptId).text;
          return source ? { ...entry, source } : entry;
        });
      }
      async startCSSCoverage({ resetOnNavigation = true } = {}) {
        this.check("startCSSCoverage", this.styles);
        this.styles = await Recording.start(
          this.page,
          resetOnNavigation,
          ({ header }) => header.sourceURL ? { id: header.styleSheetId, url: header.sourceURL } : void 0,
          { event: "CSS.styleSheetAdded", read: (styleSheetId) => ["CSS.getStyleSheetText", { styleSheetId }, "text"] },
          [["DOM.enable"], ["CSS.enable"], ["CSS.startRuleUsageTracking"]]
        );
      }
      async stopCSSCoverage() {
        const { styles } = this;
        if (!styles) return [];
        this.styles = void 0;
        const { ruleUsage } = await styles.session.send("CSS.stopRuleUsageTracking");
        await styles.read();
        await styles.session.detach();
        return [...styles.texts].map(([id, { url: url2, text: text3 }]) => ({ url: url2, text: text3, ranges: usedRanges(ruleUsage.filter((rule) => rule.styleSheetId === id)) }));
      }
    };
    values_default = '"use strict";var __bonkerModule=(()=>{var p=Object.defineProperty;var g=Object.getOwnPropertyDescriptor;var m=Object.getOwnPropertyNames;var h=Object.prototype.hasOwnProperty;var d=(c,r)=>{for(var t in r)p(c,t,{get:r[t],enumerable:!0})},k=(c,r,t,s)=>{if(r&&typeof r=="object"||typeof r=="function")for(let n of m(r))!h.call(c,n)&&n!==t&&p(c,n,{get:()=>r[n],enumerable:!(s=g(r,n))||s.enumerable});return c};var u=c=>k(p({},"__esModule",{value:!0}),c);var N={};d(N,{Values:()=>b,values:()=>w});var b=class{parse(r,t){let s=[],n=o=>{if(o===null||typeof o!="object")return o;if(Array.isArray(o)){let f=[];s.push(f);for(let e of o)f.push(n(e));return f}if("$b"in o){let{$b:f,v:e}=o;switch(f){case"u":return;case"n":return e==="-0"?-0:Number(e);case"i":return BigInt(e);case"d":return new Date(e);case"r":return new RegExp(e,o.f);case"l":return new URL(e);case"e":{let i=new Error(e);return i.name=o.n,i.stack=o.s,i}case"h":return t[e];case"t":{let i=Uint8Array.from(atob(e),a=>a.charCodeAt(0));return o.k==="ArrayBuffer"?i.buffer:new globalThis[o.k](i.buffer)}case"s":return s[e]}}let y={};s.push(y);for(let f of Object.keys(o))y[f]=n(o[f]);return y};return n(r)}pack(r){let t=new Map,s=n=>{if(n===void 0||typeof n=="function"||typeof n=="symbol")return{$b:"u"};if(n===null||typeof n=="string"||typeof n=="boolean")return n;if(typeof n=="number")return Number.isFinite(n)&&!Object.is(n,-0)?n:{$b:"n",v:Object.is(n,-0)?"-0":String(n)};if(typeof n=="bigint")return{$b:"i",v:String(n)};if(n===globalThis)return"ref: <Window>";if(typeof Document=="function"&&n instanceof Document)return"ref: <Document>";if(typeof Node=="function"&&n instanceof Node)return"ref: <Node>";if(n instanceof Date)return{$b:"d",v:Number.isNaN(Number(n))?NaN:n.toISOString()};if(n instanceof URL)return{$b:"l",v:n.href};if(n instanceof RegExp)return{$b:"r",v:n.source,f:n.flags};if(n instanceof Error)return{$b:"e",n:n.name,v:n.message,s:String(n.stack??"")};let o=t.get(n);if(o!==void 0)return{$b:"s",v:o};if(n instanceof ArrayBuffer||ArrayBuffer.isView(n)){let e=n instanceof ArrayBuffer?new Uint8Array(n):new Uint8Array(n.buffer,n.byteOffset,n.byteLength),i="";for(let a=0;a<e.length;a+=32768)i+=String.fromCharCode(...e.subarray(a,a+32768));return{$b:"t",k:n.constructor.name,v:btoa(i)}}if(t.set(n,t.size),Array.isArray(n))return n.map(s);let y=Object.keys(n);if(!y.length&&typeof n.toJSON=="function")try{return s(n.toJSON())}catch{}let f={};for(let e of y){let i;try{i=n[e]}catch{continue}f[e]=s(i)}return f};return s(r)}async packed(r){try{return{v:this.pack(await r())}}catch(t){return{e:t instanceof Error?{name:t.name,message:t.message,stack:String(t.stack??"")}:{name:"Error",message:typeof t=="object"?JSON.stringify(t):String(t),stack:""}}}}evaluate(r,t,s){return this.packed(()=>r(this.parse(t,s)))}evaluateText(r,t,s){return this.packed(()=>{let n=(0,eval)(r);return typeof n=="function"?n(this.parse(t,s)):n})}handleText(r,t,s){let n=(0,eval)(r);return typeof n=="function"?n(this.parse(t,s)):n}},w=new b;return u(N);})();\n';
    Worker = class {
      /** @internal */
      constructor(driver, timeout) {
        this.driver = driver;
        this.timeout = timeout;
        this.gone = new Promise((_, reject) => {
          this.end = reject;
        });
        this.gone.catch(() => {
        });
      }
      driver;
      timeout;
      events = new Emitter();
      helper;
      gone;
      end;
      /** @internal */
      _closed() {
        this.end(new Error("Target page, context or browser has been closed"));
        this.events.emit("close", this);
      }
      /** @internal */
      _heard(name) {
        return this.events.listenerCount(name);
      }
      /** @internal */
      _emit(name, payload) {
        this.events.emit(name, payload);
      }
      url() {
        return this.driver.url;
      }
      async evaluate(fn, arg) {
        return this._evaluate(fn, arg, false);
      }
      async evaluateHandle(fn, arg) {
        return this._evaluate(fn, arg, true);
      }
      /** @internal */
      async _evaluate(fn, arg, asHandle) {
        const used = [];
        const packed22 = pack(arg, used, (value2) => value2 instanceof JSHandle);
        const text3 = typeof fn === "string";
        const args = [{ value: text3 ? fn : null }, { value: packed22 }, ...used.map((handle) => ({ objectId: handle._objectId }))];
        if (asHandle) return new JSHandle(this, await this.call(text3 ? "function(t, a, ...h) { return this.handleText(t, a, h) }" : around(functionText(fn), "t, a, ...h", "f(this.parse(a, h))"), args, false));
        return unwrap((await this.call(text3 ? "function(t, a, ...h) { return this.evaluateText(t, a, h) }" : around(functionText(fn), "t, a, ...h", "this.evaluate(f, a, h)"), args, true)).value);
      }
      /** @internal */
      _release(objectId) {
        this.driver.release(objectId);
      }
      async call(declaration, args, byValue) {
        this.helper ??= this.driver.ready.then(() => this.driver.evaluate(`(() => {${values_default}; return __bonkerModule.values})()`)).then((remote) => remote.objectId);
        const work = this.helper.then((helper) => this.driver.call(helper, declaration, args, byValue));
        work.catch(() => {
        });
        return Promise.race([work, this.gone]);
      }
      on(name, handler) {
        this.events.on(name, handler);
        return this;
      }
      once(name, handler) {
        this.events.once(name, handler);
        return this;
      }
      addListener(name, handler) {
        return this.on(name, handler);
      }
      prependListener(name, handler) {
        this.events.prependListener(name, handler);
        return this;
      }
      off(name, handler) {
        this.events.off(name, handler);
        return this;
      }
      removeListener(name, handler) {
        return this.off(name, handler);
      }
      async waitForEvent(name, options2 = {}) {
        const { predicate, timeout } = typeof options2 === "function" ? { predicate: options2, timeout: void 0 } : options2;
        const limit = deadline(timeout, this.timeout());
        let stop;
        const wait = new Promise((resolve22, reject) => {
          const handler = async (payload) => {
            try {
              if (!predicate || await predicate(payload)) resolve22(payload);
            } catch (error) {
              reject(error);
            }
          };
          this.events.on(name, handler);
          stop = () => this.events.off(name, handler);
        });
        try {
          return await within(name === "close" ? wait : Promise.race([wait, this.gone]), limit, () => `worker.waitForEvent: Timeout ${limit.limit}ms exceeded while waiting for event "${name}"`);
        } finally {
          stop();
        }
      }
    };
    ffmpegPath = () => process.env.BONKER_FFMPEG ?? ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg"].find((path) => existsSync(path)) ?? "ffmpeg";
    Video = class {
      constructor(_page, options2) {
        this._page = _page;
        this.options = options2;
        this.file = join22(options2.dir, `${randomUUID().replaceAll("-", "")}.webm`);
      }
      _page;
      options;
      file;
      encoder;
      last;
      written = 0;
      stopped;
      /** @internal */
      async _begin() {
        await mkdir2(this.options.dir, { recursive: true });
        const view = this._page.viewportSize() ?? { width: 1280, height: 720 };
        const fit = Math.min(1, 800 / Math.max(view.width, view.height));
        const size = this.options.size ?? { width: Math.round(view.width * fit / 2) * 2, height: Math.round(view.height * fit / 2) * 2 };
        this.encoder = spawn2(ffmpegPath(), ["-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", "25", "-i", "pipe:0", "-y", "-an", "-r", "25", "-c:v", "vp8", "-qmin", "0", "-qmax", "50", "-crf", "8", "-deadline", "realtime", "-speed", "8", "-b:v", "1M", "-threads", "1", "-vf", `scale=${size.width}:${size.height}:force_original_aspect_ratio=decrease,pad=${size.width}:${size.height}:0:0:gray`, this.file], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
        this.encoder.stdin.on("error", () => {
        });
        let start2 = 0;
        this._page._onFrameShot = (data, at) => {
          start2 ||= at;
          this.fill(at - start2);
          this.last = { data, at: at - start2 };
        };
        await this._page.driver.startScreencast(size, 90);
      }
      /** Repeats the last picture until `seconds`, so the film keeps the page's own timing. */
      fill(seconds) {
        if (!this.last) return;
        const target = Math.floor(seconds * 25);
        while (this.written < target) {
          this.encoder.stdin.write(this.last.data);
          this.written++;
        }
      }
      began = performance.now();
      /** @internal */
      _stop() {
        this.stopped ??= (async () => {
          await this._page.driver.stopScreencast().catch(() => {
          });
          if (this.last) this.fill(Math.max(this.last.at + 1, (performance.now() - this.began) / 1e3));
          const { encoder } = this;
          if (!encoder) return;
          encoder.stdin.end();
          await new Promise((resolve22) => encoder.once("close", resolve22));
        })();
        return this.stopped;
      }
      async path() {
        return this.file;
      }
      async saveAs(path) {
        await this._stop();
        await copyFile(this.file, path);
      }
      async delete() {
        await this._stop();
        await rm(this.file, { force: true });
      }
    };
    known2 = { ease: [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1] };
    round = (value2, places = 2) => Number(value2.toFixed(places));
    clock_default = '"use strict";var __bonkerModule=(()=>{var p=Object.defineProperty;var b=Object.getOwnPropertyDescriptor;var y=Object.getOwnPropertyNames;var v=Object.prototype.hasOwnProperty;var w=(h,e,t,i)=>{if(e&&typeof e=="object"||typeof e=="function")for(let n of y(e))!v.call(h,n)&&n!==t&&p(h,n,{get:()=>e[n],enumerable:!(i=b(e,n))||i.enumerable});return h};var g=h=>w(p({},"__esModule",{value:!0}),h);var T={},o=window,m=Date,r={setTimeout:o.setTimeout.bind(o),clearTimeout:o.clearTimeout.bind(o),setInterval:o.setInterval.bind(o),clearInterval:o.clearInterval.bind(o),requestAnimationFrame:o.requestAnimationFrame.bind(o),cancelAnimationFrame:o.cancelAnimationFrame.bind(o),now:performance.now.bind(performance)},f=class{real=r;installed=!1;epoch=0;elapsed=0;fixed;running=!0;realAt=0;timers=new Map;nextId=1e6;order=0;wake;busy=!1;install(e){this.installed||(this.installed=!0,this.elapsed=r.now(),this.epoch=m.now(),this.realAt=r.now(),this.replaceGlobals()),e&&(this.sync(),this.epoch=e.epoch+(e.running?m.now()-e.at:0),this.running=e.running,this.fixed=e.fixed,this.schedule())}passive=!1;listen(){this.installed||(this.passive=!0,this.install())}arm(e){this.sync();let t=this.elapsed-this.realAt;e.frame?e.native=r.requestAnimationFrame(i=>{this.timers.delete(e.id),e.run(i+t)}):e.native=r.setTimeout(()=>{e.every?(e.at+=e.every,this.arm(e)):this.timers.delete(e.id),e.run(this.elapsed)},Math.max(0,e.at-this.elapsed))}disarm(e){e.native!==void 0&&(e.frame?r.cancelAnimationFrame(e.native):r.clearTimeout(e.native),e.native=void 0)}now(){return this.sync(),this.fixed??this.epoch}sync(){let e=r.now();this.running&&!this.busy&&(this.epoch+=e-this.realAt,this.elapsed+=e-this.realAt),this.realAt=e}replaceGlobals(){let e=this;o.Date=new Proxy(m,{construct:(s,a,l)=>Reflect.construct(s,a.length?a:[Math.floor(e.now())],l===o.Date?s:l),apply:()=>new m(e.now()).toString(),get:(s,a)=>a==="now"?()=>Math.floor(e.now()):Reflect.get(s,a)});let t=(s,a,l,u)=>{e.sync();let c=e.nextId++,d={id:c,at:e.elapsed+Math.max(0,a),order:e.order++,every:l,run:s,frame:u};return e.timers.set(c,d),e.passive&&!e.filming?e.arm(d):e.schedule(),c},i=(s,a)=>typeof s=="function"?()=>s.apply(o,a):()=>(0,eval)(String(s)),n=s=>{let a=e.timers.get(s);a?(e.disarm(a),e.timers.delete(s)):s<1e6&&(r.clearTimeout(s),r.cancelAnimationFrame(s))};o.setTimeout=(s,a=0,...l)=>t(i(s,l),Number(a)||0),o.setInterval=(s,a=0,...l)=>t(i(s,l),Math.max(1,Number(a)||0),Math.max(1,Number(a)||0)),o.requestAnimationFrame=s=>t(a=>s(a),16-e.elapsed%16,void 0,!0),o.requestIdleCallback=s=>t(()=>s({didTimeout:!1,timeRemaining:()=>50}),0);for(let s of["clearTimeout","clearInterval","cancelAnimationFrame","cancelIdleCallback"])o[s]=n;performance.now=()=>(e.sync(),e.elapsed)}next(e){let t;for(let i of this.timers.values())i.at<=e&&!(this.filming&&i.frame)&&(!t||i.at<t.at||i.at===t.at&&i.order<t.order)&&(t=i);return t}schedule(){if(r.clearTimeout(this.wake),!this.running||this.busy||this.passive)return;let e=this.next(1/0);e&&(this.sync(),this.wake=r.setTimeout(()=>{this.sync(),this.fire(this.elapsed),this.schedule()},Math.max(0,e.at-this.elapsed)))}runTimer(e){e.every?e.at+=e.every:this.timers.delete(e.id);try{e.run(this.elapsed)}catch(t){r.setTimeout(()=>{throw t},0)}}fire(e){let t=[...this.timers.values()].filter(i=>i.at<=e).sort((i,n)=>i.at-n.at||i.order-n.order);for(let i of t)this.timers.has(i.id)&&this.runTimer(i)}shift(e){this.epoch+=e,this.elapsed+=e}async runFor(e){this.sync(),this.busy=!0;let t=this.elapsed+e;for(let i=this.next(t);i;i=this.next(t))i.at>this.elapsed&&this.shift(i.at-this.elapsed),this.runTimer(i),await new Promise(n=>r.setTimeout(n,0));t>this.elapsed&&this.shift(t-this.elapsed),this.busy=!1,this.realAt=r.now(),this.schedule()}async fastForward(e){this.sync(),this.shift(e);for(let t of this.timers.values())t.every&&t.at<this.elapsed&&(t.at=this.elapsed);this.fire(this.elapsed),this.schedule()}async pauseAt(e){this.sync(),this.running=!1,e>this.epoch?await this.fastForward(e-this.epoch):this.epoch=e,r.clearTimeout(this.wake)}resume(){this.sync(),this.fixed=void 0,this.running=!0,this.realAt=r.now(),this.schedule()}setFixedTime(e){this.sync(),this.fixed=e}setSystemTime(e){this.sync(),this.fixed=void 0,this.epoch=e}filming=!1;filmStart=0;wasRunning=!0;held=new Map;film={begin:()=>{if(this.filming)return;this.install(),this.sync(),this.wasRunning=this.running,this.running=!1,r.clearTimeout(this.wake);for(let t of this.timers.values())this.disarm(t);this.filming=!0,this.filmStart=this.elapsed,this.held.clear(),this.hold(!0);for(let t of document.querySelectorAll("video"))t.paused||(t.pause(),this.videos.set(t,{from:this.elapsed,base:t.currentTime}));let e=()=>{this.filming&&(this.hold(!1),r.requestAnimationFrame(e))};r.requestAnimationFrame(e)},seek:async e=>{this.filming||this.film.begin();let t=this.filmStart+e;for(;this.elapsed<t-1e-6;)await this.runFor(Math.min(1e3/60,t-this.elapsed)),this.place(),this.frames(),this.hold(!1);return await this.place(),await new Promise(i=>r.requestAnimationFrame(i)),this.hold(!1),!0},end:()=>{if(this.filming){this.filming=!1;for(let e of this.held.keys())e.playState==="paused"&&e.play();for(let e of this.videos.keys())e.play().catch(()=>{});if(this.held.clear(),this.videos.clear(),this.running=this.wasRunning,this.realAt=r.now(),this.passive)for(let e of this.timers.values())this.arm(e);else this.schedule()}},declared:()=>[...this.held.keys()].flatMap(e=>{let t=e.effect;if(!t)return[];let{duration:i,delay:n,iterations:s,easing:a}=t.getTiming(),l=t.getKeyframes();return[{target:t.target,name:e.transitionProperty??e.animationName??"",delay:Number(n),duration:Number(i),iterations:Number(s),easing:e.constructor.name==="CSSTransition"||a!=="linear"?a:[...new Set(l.slice(0,-1).map(u=>u.easing))].join(", ")||a}]})};videos=new Map;frames(){let e=[...this.timers.values()].filter(t=>t.frame);for(let t of e)this.timers.has(t.id)&&this.runTimer(t)}hold(e){for(let t of document.getAnimations()){let i=this.held.get(t);if(i&&t.playState!=="running"||t.playState!=="running")continue;let n=i||e?Number(t.currentTime??0):0;t.pause(),i||(t.currentTime=n,this.held.set(t,{from:this.elapsed,base:n}))}}async place(){this.hold(!1);for(let[e,{from:t,base:i}]of this.held){let n=i+(this.elapsed-t)*e.playbackRate,s=Number(e.effect?.getComputedTiming().endTime??1/0);n>=s-1e-6&&Number.isFinite(s)?(e.finish(),this.held.delete(e)):e.currentTime=n}await Promise.all([...this.videos].map(([e,{from:t,base:i}])=>new Promise(n=>{let s=i+(this.elapsed-t)/1e3;if(Math.abs(e.currentTime-s)<.001)return n();r.setTimeout(n,500),e.addEventListener("seeked",()=>n(),{once:!0}),e.currentTime=e.loop&&e.duration?s%e.duration:s})))}};o.__bonkerClock||Object.defineProperty(o,"__bonkerClock",{value:new f,enumerable:!1,configurable:!0});return g(T);})();\n';
    ticks = (value2) => {
      if (typeof value2 === "number") return value2;
      const parts = value2.split(":").map(Number);
      if (parts.length > 3 || parts.some(Number.isNaN)) throw new Error('Clock only understands numbers, "mm:ss" and "hh:mm:ss"');
      return parts.reduce((total, part) => total * 60 + part, 0) * 1e3;
    };
    moment = (value2) => {
      const time = typeof value2 === "number" ? value2 : new Date(value2).getTime();
      if (Number.isNaN(time)) throw new Error(`Invalid date: ${value2}`);
      return time;
    };
    Clock = class {
      constructor(context) {
        this.context = context;
      }
      context;
      state;
      /** The clock's own source, for pages that need it before anything else runs.
       * @internal */
      static source = clock_default;
      /** @internal */
      _script() {
        return this.state ? `${clock_default};window.__bonkerClock.install(${JSON.stringify(this.state)})` : void 0;
      }
      current() {
        const { state: state2 } = this;
        if (state2?.running) {
          const now2 = Date.now();
          state2.epoch += now2 - state2.at;
          state2.at = now2;
        }
        return this.state ??= { epoch: Date.now(), at: Date.now(), running: true };
      }
      /** Changes the clock here, in each open page, and for pages still to come. */
      async apply(change, call) {
        const fresh = !this.state;
        const state2 = this.current();
        const before = { ...state2 };
        change(state2);
        state2.at = Date.now();
        await this.context._setClock(this._script());
        await Promise.all(this.context.pages().flatMap((page) => page.frames()).map((frame) => frame._now(`${clock_default};${fresh ? `window.__bonkerClock.install(${JSON.stringify(call ? before : state2)});` : ""}${call ?? (fresh ? "" : `window.__bonkerClock.install(${JSON.stringify(state2)})`)}`).catch((error) => {
          if (!/closed|destroyed|detached|navigat/i.test(error.message)) throw error;
        })));
      }
      async install({ time } = {}) {
        await this.apply((state2) => {
          if (time !== void 0) state2.epoch = moment(time);
          state2.running = true;
        });
      }
      async fastForward(value2) {
        const ms = ticks(value2);
        await this.apply((state2) => {
          state2.epoch += ms;
        }, `window.__bonkerClock.fastForward(${ms})`);
      }
      async runFor(value2) {
        const ms = ticks(value2);
        await this.apply((state2) => {
          state2.epoch += ms;
        }, `window.__bonkerClock.runFor(${ms})`);
      }
      async pauseAt(value2) {
        const time = moment(value2);
        await this.apply((state2) => {
          state2.epoch = time;
          state2.running = false;
        }, `window.__bonkerClock.pauseAt(${time})`);
      }
      async resume() {
        await this.apply((state2) => {
          state2.running = true;
          state2.fixed = void 0;
        }, "window.__bonkerClock.resume()");
      }
      async setFixedTime(value2) {
        const time = moment(value2);
        await this.apply((state2) => {
          state2.fixed = time;
        }, `window.__bonkerClock.setFixedTime(${time})`);
      }
      async setSystemTime(value2) {
        const time = moment(value2);
        await this.apply((state2) => {
          state2.epoch = time;
          state2.fixed = void 0;
        }, `window.__bonkerClock.setSystemTime(${time})`);
      }
    };
    control = (page, call, t = 0) => Promise.all(page.frames().map((frame) => frame._film(call, t).catch((error) => {
      if (frame === page.mainFrame()) throw error;
    })));
    properties = ["x", "y", "width", "height", "opacity", "scaleX", "scaleY", "rotate"];
    ConsoleMessage = class {
      /** @internal */
      constructor(_page, _type, _text, _args, _location, _worker = null) {
        this._page = _page;
        this._type = _type;
        this._text = _text;
        this._args = _args;
        this._location = _location;
        this._worker = _worker;
      }
      _page;
      _type;
      _text;
      _args;
      _location;
      _worker;
      at = Date.now();
      type() {
        return this._type;
      }
      text() {
        return this._text;
      }
      args() {
        if (!this._args) throw new Error("consoleMessage.args: the values are kept only while something listens to 'console', so add the listener before the message is written");
        return this._args.map((remote) => this._worker ? new JSHandle(this._worker, remote) : this._page.mainFrame()._handle(remote));
      }
      timestamp() {
        return this.at;
      }
      location() {
        return this._location;
      }
      page() {
        return this._page;
      }
      /** The worker that wrote it, or null for the page itself. */
      worker() {
        return this._worker;
      }
      toString() {
        return this._text;
      }
    };
    Dialog = class {
      /** @internal */
      constructor(_page, info) {
        this._page = _page;
        this.info = info;
      }
      _page;
      info;
      settled = false;
      type() {
        return this.info.type;
      }
      message() {
        return this.info.message;
      }
      defaultValue() {
        return this.info.defaultValue;
      }
      page() {
        return this._page;
      }
      async answer(accept, text3) {
        if (this.settled) throw new Error("Cannot accept or dismiss dialog which is already handled!");
        this.settled = true;
        this._page._dialogs--;
        await this.info.answer(accept, text3);
      }
      async accept(text3) {
        await this.answer(true, text3 ?? (this.info.type === "prompt" ? this.info.defaultValue : void 0));
      }
      async dismiss() {
        await this.answer(false);
      }
    };
    FileChooser = class {
      /** @internal */
      constructor(_page, _element, multiple) {
        this._page = _page;
        this._element = _element;
        this.multiple = multiple;
      }
      _page;
      _element;
      multiple;
      element() {
        return this._element;
      }
      isMultiple() {
        return this.multiple;
      }
      page() {
        return this._page;
      }
      async setFiles(files2, options2) {
        await this._element.setInputFiles(files2, options2);
      }
    };
    WebError = class {
      /** @internal */
      constructor(_page, _error) {
        this._page = _page;
        this._error = _error;
      }
      _page;
      _error;
      error() {
        return this._error;
      }
      page() {
        return this._page;
      }
      location() {
        const [, url2 = "", line = "0", column = "0"] = /((?:https?|file|data|blob|about):[^\s()]*?):(\d+):(\d+)/.exec(this._error.stack ?? "") ?? [];
        return { url: url2, line: Number(line), column: Number(column) };
      }
    };
    Page = class extends LocatorOwner {
      /** @internal */
      constructor(driver, _context) {
        super();
        this.driver = driver;
        this._context = _context;
        let end;
        const promise = new Promise((_, reject) => {
          end = reject;
        });
        promise.catch(() => {
        });
        this._gone = { promise, end };
        this._emulation = { ..._context._emulation };
      }
      driver;
      _context;
      keyboard = new Keyboard(this);
      mouse = new Mouse(this);
      touchscreen = new Touchscreen(this);
      /** @internal */
      events = new Emitter();
      /** @internal */
      _documents = /* @__PURE__ */ new Map();
      /** @internal */
      _gone;
      /** @internal */
      _dialogs = 0;
      /** @internal */
      _slowMo = 0;
      frameMap = /* @__PURE__ */ new Map();
      main;
      closing = false;
      isGone = false;
      network = /* @__PURE__ */ new Map();
      said = [];
      thrown = [];
      /** Counts the documents the page has shown, so what it said can be told apart by visit. */
      visit = 0;
      localStorage = new WebStorage(this, "localStorage");
      sessionStorage = new WebStorage(this, "sessionStorage");
      coverage = new Coverage(this);
      sockets = /* @__PURE__ */ new Map();
      routes = [];
      socketRoutes = [];
      desk = new SocketDesk(this, () => [...[...this.socketRoutes].reverse(), ...[...this._context._socketRoutes].reverse()]);
      bindings = /* @__PURE__ */ new Map();
      scripts = [];
      timeout;
      navigationTimeout;
      /** @internal */
      _emulation;
      pausedFirst = /* @__PURE__ */ new Map();
      /** What went wrong on the page since it opened, for reports.
       * @internal */
      /** When something last came in or went out, for telling a page that is loading from one that is done. */
      traffic = 0;
      /** Whether something may still be on its way. A server can push over an open connection at any time, and a page
       *  that waits for that looks finished.
       *  @internal */
      _loading(ms) {
        return performance.now() - this.traffic < ms || this.live.size > 0 || this.frames().some((frame) => frame._inflight.size > 0);
      }
      /** Open WebSockets and event streams of the app. A development server keeps one to every page for reloading it,
       *  and nothing a test waits for comes over that. */
      live = /* @__PURE__ */ new Set();
      _trouble = [];
      // ---- events from the engine
      frameAttached(id, parentId) {
        if (this.frameMap.has(id)) return;
        const parent = parentId ? this.frameMap.get(parentId) : void 0;
        if (!parentId && this.main) {
          this.frameMap.delete(this.main._id);
          this.frameMap.set(id, this.main);
          this.main._id = id;
          return;
        }
        const frame = new Frame(this, id, parent);
        this.frameMap.set(id, frame);
        if (!parentId) this.main = frame;
        else this.emit("frameattached", frame);
      }
      frameDetached(id) {
        const frame = this.frameMap.get(id);
        if (!frame) return;
        for (const child of [...frame._children]) this.frameDetached(child._id);
        this.frameMap.delete(id);
        frame._detach();
        this.desk.left(frame);
        this.emit("framedetached", frame);
      }
      frameNavigated({ id, parentId, url: url2, name, loaderId }, initial) {
        if (!this.frameMap.has(id)) this.frameAttached(id, parentId);
        const frame = this.frameMap.get(id);
        if (frame === this.main && !initial) this.visit++;
        if (initial && frame._loaderId === loaderId && frame._url === url2) return;
        for (const child of [...frame._children]) this.frameDetached(child._id);
        if (!initial) this.desk.left(frame);
        if (!parentId && !initial) this.live.clear();
        frame._committed(url2, name, loaderId);
        frame._moves++;
        if (!this._backstage) this._context._went(url2);
        if (initial && url2 === "about:blank") {
          frame._events.add("domcontentloaded");
          frame._events.add("load");
        }
        if (!initial) this.emit("framenavigated", frame);
      }
      frameMovedWithin(id, url2) {
        const frame = this.frameMap.get(id);
        if (!frame) return;
        frame._url = url2;
        frame._moves++;
        if (frame._leaving && !frame._leaving.loaderId) frame._leaving = void 0;
        frame._changed();
        this.emit("framenavigated", frame);
      }
      frameLifecycle(id, event) {
        const frame = this.frameMap.get(id);
        if (!frame || frame._events.has(event)) return;
        if (event === "load" && !frame._events.has("domcontentloaded")) frame._events.add("domcontentloaded");
        frame._events.add(event);
        frame._changed();
        if (frame === this.main) this.emit(event, this);
      }
      navigationStarted(id, loaderId) {
        const frame = this.frameMap.get(id);
        if (!frame) return;
        frame._leaving = { loaderId };
        if (loaderId) {
          for (const [other, entry] of this._documents) if (other !== loaderId && entry.request._info.frameId === id && !entry.request._finished && frame._loaderId !== other) entry._superseded = true;
        }
        frame._changed();
      }
      navigationFailed(id, loaderId, error) {
        const frame = id ? this.frameMap.get(id) : [...this.frameMap.values()].find((entry) => entry._leaving) ?? this.main;
        if (!frame) return;
        frame._failures.push({ loaderId, error });
        frame._leaving = void 0;
        frame._changed();
      }
      contextCreated(frameId, contextId, key) {
        const frame = this.frameMap.get(frameId);
        if (!frame) return;
        const world = new World(frame, contextId, key);
        frame._setWorld(world);
      }
      contextDestroyed(contextId, key) {
        for (const frame of this.frameMap.values()) frame._dropWorld((world) => world.id === contextId && world.key === key);
      }
      contextsCleared(key, frameId) {
        for (const frame of this.frameMap.values()) if (!frameId || frame._id === frameId) frame._dropWorld((world) => world.key === key);
      }
      consoleMessage({ type, text: text3, args, location, worker: driver }) {
        const worker = driver ? this.crew.get(driver) ?? null : null;
        if (type === "error") this.note("console", text3);
        const heard = this.events.listenerCount("console") || this._context._listenerCount("console") || worker?._heard("console");
        const message = new ConsoleMessage(this, type, text3, heard || !args.some((arg) => arg.objectId) ? args : void 0, location, worker);
        this.said.push({ message, visit: this.visit });
        if (this.said.length > 200) this.said.shift();
        if (heard) {
          worker?._emit("console", message);
          this.emit("console", message);
        } else for (const arg of args) if (arg.objectId) (driver ?? this.driver).release(arg.objectId);
      }
      crew = /* @__PURE__ */ new Map();
      workerStarted(driver) {
        const worker = new Worker(driver, () => this._timeout());
        this.crew.set(driver, worker);
        this.emit("worker", worker);
      }
      workerEnded(driver) {
        const worker = this.crew.get(driver);
        this.crew.delete(driver);
        worker?._closed();
      }
      pageError({ name, message, stack }) {
        if (this._goingTo && /^(TypeError: )?(Importing a module script failed|Load failed|NetworkError when attempting to fetch resource|error loading dynamically imported module: .*)\.?$/.test(message)) return;
        this.note("error", `${name}: ${message}`);
        const error = new Error(message);
        error.name = name;
        error.stack = stack;
        this.thrown.push({ error, visit: this.visit });
        if (this.thrown.length > 200) this.thrown.shift();
        this.emit("pageerror", error);
        this._context._emit("weberror", new WebError(this, error));
      }
      note(kind2, text3) {
        this._trouble.push({ kind: kind2, text: text3.slice(0, 2e3), at: Date.now() });
        if (this._trouble.length > 200) this._trouble.shift();
      }
      dialogOpened(info) {
        this._dialogs++;
        const dialog = new Dialog(this, info);
        const heard = this.events.listenerCount("dialog") + this._context._listenerCount("dialog");
        if (heard) {
          this.emit("dialog", dialog);
          return;
        }
        if (this.driver.untouched) return;
        void (info.type === "beforeunload" ? dialog.accept() : dialog.dismiss()).catch(() => {
        });
      }
      bindingCalled(name, payload, contextId) {
        const frame = [...this.frameMap.values()].find((entry) => entry.world?.id === contextId) ?? this.main;
        if (name !== "__bonkerCall") return;
        const { name: called, id, args, socket } = JSON.parse(payload);
        if (socket) return this.desk.hear(socket, frame);
        const handler = this.bindings.get(called) ?? this._context._bindings.get(called);
        void (async () => {
          let answer;
          try {
            answer = { v: await handler({ context: this._context, page: this, frame }, ...args.map(unpack)) };
          } catch (error) {
            answer = { e: { message: error.message, stack: error.stack } };
          }
          await frame.evaluate(({ id: id2, v, e }) => {
            const entry = window.__bonkerCalls;
            const waiting = entry.get(id2);
            entry.delete(id2);
            if (e) waiting[1](Object.assign(new Error(e.message), { stack: e.stack }));
            else waiting[0](v);
          }, { id, ...answer }).catch(() => {
          });
        })();
      }
      fileChooserOpened(frameId, element, multiple) {
        const frame = this.frameMap.get(frameId) ?? this.main;
        void (async () => {
          const remote = element.objectId ? { type: "object", subtype: "node", objectId: element.objectId } : await this.driver.adoptNode((await frame._world(deadline(5e3, 5e3))).id, element.backendNodeId);
          const handle = new ElementHandle(frame, remote);
          this.emit("filechooser", new FileChooser(this, handle, multiple || await handle.evaluate((node) => node.multiple)));
        })().catch(() => {
        });
      }
      requestSent(info) {
        ambient.asked?.(this._context, info.url);
        const from = info.redirectedFrom ? this.network.get(info.redirectedFrom) : void 0;
        const frame = info.frameId ? this.frameMap.get(info.frameId) : void 0;
        const request2 = new Request(this, info, frame ?? this.main);
        if (from) {
          request2._from = from;
          from._to = request2;
          if (!from._finished) {
            from._finished = true;
            from._settle();
            frame?._inflight.delete(info.id);
            this.emit("requestfinished", from);
          }
        }
        this.network.set(info.id, request2);
        const hop = this.hop(info.id);
        const place2 = hop.requests.push(request2) - 1;
        for (const side of ["request", "response"]) {
          const early = hop[side][place2];
          if (early) request2._setRaw(side, early);
        }
        if (info.documentId) this._documents.set(info.documentId, { request: request2 });
        if (frame && info.resourceType !== "websocket" && info.resourceType !== "eventsource") {
          frame._inflight.add(info.id);
          if (codeTypes.has(info.resourceType)) frame._code.add(info.id);
          frame._idle();
        }
        if (info.resourceType === "eventsource" && !reloads.test(info.url)) this.live.add(info.id);
        const paused = this.pausedFirst.get(info.id);
        if (paused) {
          this.pausedFirst.delete(info.id);
          this.offer(request2, paused);
        } else if (!this.stops(info.url)) this.tell(request2);
        else this.unannounced.add(request2);
      }
      hops = /* @__PURE__ */ new Map();
      hop(id) {
        let known22 = this.hops.get(id);
        if (!known22) this.hops.set(id, known22 = { requests: [], request: [], response: [] });
        return known22;
      }
      /** A redirect keeps its id, so the nth headers belong to the nth request with that id. They may arrive before it does. */
      rawHeaders(id, side, headers) {
        const known22 = this.hop(id);
        const place2 = known22[side].push(headers) - 1;
        known22.requests[place2]?._setRaw(side, headers);
      }
      /** With routing on, a request is announced when it pauses, so handlers and events agree on order. */
      unannounced = /* @__PURE__ */ new Set();
      announce(request2) {
        if (this.unannounced.delete(request2)) this.tell(request2);
      }
      tell(request2) {
        if (!request2._announced) {
          request2._announced = true;
          this.emit("request", request2);
        }
      }
      responseReceived(info) {
        this.traffic = performance.now();
        const request2 = this.network.get(info.id);
        if (!request2) return;
        this.announce(request2);
        if (!info.raw) {
          const hop = this.hop(info.id);
          for (const side of ["request", "response"]) while (hop[side].length < hop.requests.length) hop[side].push(void 0);
        }
        const response = new Response(request2, info);
        request2._response = response;
        request2._answer();
        if (info.status >= 400) this.note("request", `${request2.method()} ${info.url} answered ${info.status}`);
        this.emit("response", response);
      }
      requestFinished(id, end) {
        const request2 = this.network.get(id);
        if (!request2) return;
        request2._end = end;
        this.announce(request2);
        request2._finished = true;
        request2._ended = Date.now() - request2._info.time;
        this.done(request2, id);
        this.emit("requestfinished", request2);
      }
      requestFailed(id, error) {
        const request2 = this.network.get(id);
        if (!request2) return;
        this.announce(request2);
        request2._failure = error;
        if (!/ERR_ABORTED|BINDING_ABORTED|cancel/i.test(error)) this.note("request", `${request2.method()} ${request2.url()} failed: ${error}`);
        this.done(request2, id);
        if (request2.isNavigationRequest()) {
          const frame = this.frameMap.get(request2._info.frameId ?? "");
          if (frame?._leaving && frame._loaderId !== request2._info.documentId) {
            frame._leaving = void 0;
            frame._changed();
          }
        }
        this.emit("requestfailed", request2);
      }
      done(request2, id) {
        this.traffic = performance.now();
        this.live.delete(id);
        request2._settle();
        const frame = this.frameMap.get(request2._info.frameId ?? "");
        if (frame?._inflight.delete(id)) frame._idle();
        if (frame?._code.delete(id) && !frame._code.size) frame._changed();
        if (frame?._leaving && request2.isNavigationRequest() && [204, 205].includes(request2._response?.status() ?? 0)) {
          frame._leaving = void 0;
          frame._changed();
        }
      }
      requestPaused(paused) {
        const request2 = paused.requestId ? this.network.get(paused.requestId) : void 0;
        if (request2) return this.offer(request2, paused);
        if (paused.requestId) {
          this.pausedFirst.set(paused.requestId, paused);
          return;
        }
        void this.driver.proceed(paused, {}).catch(() => {
        });
      }
      offer(request2, paused) {
        this.unannounced.delete(request2);
        this.tell(request2);
        request2._setRaw("request", Object.entries(paused.headers).map(([name, value2]) => ({ name, value: value2 })));
        const route = new Route(this, request2, paused);
        void runRoutes(route, request2, [this.routes, this._context._routes], this._baseURL()).then(async (handled) => {
          if (!handled) await route.continue();
        }, (error) => {
          if (!route._answeredAlready) void this.driver.proceed(paused, {}).catch(() => {
          });
          if (!this.isClosed()) this._context._reportError(error);
        });
      }
      socketOpened(id, url2) {
        const socket = new WebSocket2(url2, this);
        this.sockets.set(id, socket);
        if (!reloads.test(url2)) this.live.add(id);
        this.emit("websocket", socket);
      }
      socketFrame(id, direction, payload) {
        if (direction === "received" && viteHello.test(String(payload))) this.live.delete(id);
        this.sockets.get(id)?.emit(direction === "sent" ? "framesent" : "framereceived", { payload });
      }
      socketClosed(id) {
        this.live.delete(id);
        this.sockets.get(id)?._close();
        this.sockets.delete(id);
      }
      /** @internal */
      _onFrameShot;
      screencastFrame(data, timestamp) {
        this._onFrameShot?.(data, timestamp);
      }
      crashed() {
        this._gone.end(new Error("Page crashed"));
        this.emit("crash", this);
      }
      /** Navigations that a recording sent elsewhere, by the document they started as.
       * @internal */
      _moved = /* @__PURE__ */ new Map();
      /** @internal */
      async _moveOn(request2, url2) {
        const step = {};
        this._moved.set(request2._info.documentId, step);
        step.loaderId = (await this.driver.navigate(request2.frame()._id, url2, request2.headers().referer)).loaderId;
        request2.frame()._changed();
      }
      /** Ends the work in progress with the caller's own words, before the page itself goes.
       * @internal */
      _endWith(reason) {
        this.closing = true;
        this._gone.end(new Error(reason));
        for (const frame of this.frameMap.values()) frame._dropWorld(() => true, reason);
      }
      leave;
      left = new Promise((resolve22) => {
        this.leave = resolve22;
      });
      closed() {
        if (this.isGone) return;
        this.isGone = true;
        this.leave();
        this._gone.end(new Error("Target page, context or browser has been closed"));
        for (const frame of this.frameMap.values()) frame._detach();
        this.desk.left();
        for (const driver of [...this.crew.keys()]) this.workerEnded(driver);
        this._context._pageClosed(this);
        this.emit("close", this);
      }
      // ---- plumbing
      /** A tab the context opened for itself, which nobody hears about.
       * @internal */
      _backstage = false;
      emit(name, payload) {
        if (this._backstage) return;
        this.events.emit(name, payload);
        for (const recorder of this._context._recorders) recorder.heard(name, payload, this);
        if (["console", "dialog", "request", "response", "requestfinished", "requestfailed"].includes(name)) this._context._emit(name, payload);
      }
      on(name, handler) {
        this.events.on(name, handler);
        if (name === "filechooser") void this.chooser(true);
        return this;
      }
      once(name, handler) {
        this.events.once(name, handler);
        if (name === "filechooser") void this.chooser(true);
        return this;
      }
      addListener(name, handler) {
        return this.on(name, handler);
      }
      prependListener(name, handler) {
        this.events.prependListener(name, handler);
        return this;
      }
      off(name, handler) {
        this.events.off(name, handler);
        return this;
      }
      removeListener(name, handler) {
        return this.off(name, handler);
      }
      async removeAllListeners(name, options2) {
        await this.events.removeAllListeners(name, options2);
      }
      choosing = false;
      async chooser(on2) {
        if (this.choosing === on2) return;
        this.choosing = on2;
        await this.driver.setFileChooser(on2).catch(() => {
        });
      }
      /** @internal */
      _timeout() {
        return this.timeout ?? this._context._timeout();
      }
      /** Whether someone set how long an action may take. @internal */
      _chosen() {
        return Boolean(this.timeout ?? this._context._chosen());
      }
      /** @internal */
      _navigationTimeout() {
        return this.navigationTimeout ?? this.timeout ?? this._context._navigationTimeout();
      }
      /** @internal */
      _baseURL() {
        return this._context._options.baseURL;
      }
      /** Playwright takes `localhost:3000` too, so tests are written that way.
       *  @internal */
      _resolve(url2) {
        const full2 = resolveUrl(this._baseURL(), url2);
        return /^(localhost|127\.0\.0\.1)/.test(full2) ? `http://${full2}` : full2;
      }
      /** @internal */
      _frameById(id) {
        return this.frameMap.get(id);
      }
      /** @internal */
      _locate(steps, text3) {
        return new Locator(this.main, [], steps, text3);
      }
      /** The element an outline calls `e12`, or `f1e3` for one inside the page's first iframe. */
      getByRef(ref) {
        const [, frame = "0", id] = /^(?:f(\d+))?(e\d+)$/.exec(ref) ?? [];
        if (!id) throw new Error(`page.getByRef: "${ref}" is not a ref. They look like e2 or f1e3 and come from page.ariaSnapshot({ mode: 'ai' }).`);
        return new Locator(this.frames()[Number(frame)] ?? this.main, [], [{ ref: id }], `getByRef('${ref}')`);
      }
      /** @internal */
      _routing() {
        return this.routes.length > 0 || this._context._routes.length > 0;
      }
      hasTouch() {
        return Boolean(this._emulation.hasTouch);
      }
      /** Runs handlers added with addLocatorHandler when their overlay is in the way.
       * @internal */
      async _beforeAction() {
        await this.beforeInput();
        for (const entry of this.overlays) {
          if (entry.busy || !await entry.locator.isVisible().catch(() => false)) continue;
          entry.busy = true;
          try {
            await entry.handler(entry.locator);
            if (!entry.noWaitAfter) await entry.locator.waitFor({ state: "hidden" });
          } finally {
            entry.busy = false;
          }
          if (entry.times !== void 0 && --entry.times <= 0) this.overlays.delete(entry);
        }
      }
      overlays = /* @__PURE__ */ new Set();
      async addLocatorHandler(locator, handler, options2 = {}) {
        this.overlays.add({ locator, handler, ...options2 });
      }
      async removeLocatorHandler(locator) {
        for (const entry of this.overlays) if (String(entry.locator) === String(locator)) this.overlays.delete(entry);
      }
      /** Input that sent the page somewhere counts as done once the new page is there.
       * @internal */
      async _afterAction(limit) {
        const leaving = [...this.frameMap.values()].filter((frame) => frame._leaving);
        if (!leaving.length) return;
        const patience2 = deadline(limit.end === Infinity ? 3e4 : limit.left(), 3e4);
        await Promise.all(leaving.map((frame) => frame._until(() => !frame._leaving || frame._detached, patience2, () => "Timed out waiting for the navigation this action started").catch((error) => {
          if (error instanceof TimeoutError) return;
          if (!this.isGone) throw error;
        })));
      }
      /** @internal */
      async beforeInput() {
        await this.driver.use?.();
        await this.main._shown();
        if (this._unseen) {
          this._unseen = false;
          await this.main._drawn(50);
        }
      }
      /** An assertion has just waited for something to appear, and that may not be on the screen yet. The next
       *  read or input waits for it, and a test that asserts something else or moves on doesn't.
       *  @internal */
      _unseen = false;
      /** One element read once, such as its box or its text, has no second chance. Bonker hears of an
       *  element the moment it appears, often before the page has drawn what belongs beside it.
       *  @internal */
      async beforeRead() {
        await this.main._ready();
      }
      /** A page answers input in its next frame, and reading it sooner reads the state before the answer. So
       *  input marks the page as stale, and the next look at it happens in that frame. Thirty key presses in
       *  a row wait once, at the end.
       *
       *  Most of the answer to a click is there at once, and a busy machine can take 200 ms to its next frame,
       *  with an animation running meanwhile. So that look waits 20 ms at most. A page answers a wheel, a
       *  resize or a moved pointer only in a frame, so those wait for it.
       *  @internal */
      async afterInput(most = 20) {
        this._stale = Math.max(this._stale, most);
        if (this._slowMo) await sleep(this._slowMo);
      }
      /** The focus is somewhere a person can see. A dialog's focus trap puts it back one frame after Tab has left
       *  the last field, and a second Tab inside that frame walks out of the dialog.
       *  @internal */
      async focusLanded() {
        if (!this._stale || this._dialogs || this.isGone || this.main._leaving) return;
        await this.main._send("function(t) { return this.focusLanded(t) }", [{ value: 500 }], true, deadline(1e3, 1e3)).catch(() => {
        });
      }
      /** The page has answered the last input. A menu can draw the row that an arrow key highlighted one frame
       *  later, and Enter inside that frame runs nothing. No person is that quick.
       *  @internal */
      async answered() {
        if (!this._stale || this._dialogs || this.isGone || this.main._leaving) return;
        await this.main._send("function(t) { return this.answered(t) }", [{ value: 500 }], true, deadline(1e3, 1e3)).catch(() => {
        });
      }
      /** How long the next look may wait for a frame, in milliseconds. @internal */
      _stale = 0;
      answering = 0;
      /** The test has asked for another page, and this is still the old one. @internal */
      _goingTo = false;
      /** Whether the look that is about to happen has to wait for the page's next frame. Call the result once it has happened.
       *  @internal */
      _answering() {
        const most = this._stale || (this._unseen ? 50 : this.answering && 20);
        this._stale = 0;
        this._unseen = false;
        if (!most) return;
        if (this._dialogs || this.isGone || this.main._leaving) return;
        this.answering++;
        return { most, done: () => {
          this.answering--;
        } };
      }
      /** @internal */
      async nextFrame() {
        const elsewhere = () => this._dialogs || this.isGone || this.main._leaving;
        if (elsewhere()) return;
        let timer;
        const left = new Promise((resolve22) => {
          timer = setInterval(() => {
            if (elsewhere()) resolve22();
          }, 10);
        });
        await Promise.race([this.main._drawn(500), left]);
        clearInterval(timer);
      }
      /** @internal */
      async _start() {
        this._slowMo = this._context.browser()?._slowMo ?? 0;
        await this.driver.ready;
      }
      /** @internal */
      _initScripts() {
        return [...this._context._scripts, ...this.scripts];
      }
      /** @internal */
      async _syncScripts() {
        await this.driver.setInitScripts(this._initScripts());
      }
      /** @internal */
      async _syncRouting() {
        if (this.routingChanged()) await this.driver.setRouting(this._routing(), this.rules).catch((error) => {
          if (!this.isClosed()) throw error;
        });
      }
      routingKey = "false";
      rules = { patterns: [], alone: true };
      catches = /^$/;
      routingChanged() {
        const patterns = [...new Set([...this.routes, ...this._context._routes].map(({ match }) => broadPattern(this._baseURL(), match)))];
        this.rules = { patterns: patterns.includes("*") ? ["*"] : patterns, alone: !this.routes.length || !this._context._crowded };
        const key = this.driver.sorts ? JSON.stringify([this._routing(), this.rules]) : String(this._routing());
        if (key === this.routingKey) return false;
        this.routingKey = key;
        this.catches = this.driver.sorts ? new RegExp(`^(?:${patterns.map((pattern2) => pattern2.replace(/[.+^${}()|[\]\\?]/g, "\\$&").replaceAll("*", ".*")).join("|")})$`, "s") : /^/;
        return true;
      }
      /** Whether a request will be held for a route to look at. */
      stops(url2) {
        return this._routing() && this.catches.test(url2.split("#")[0]);
      }
      /** Called before the engine starts the page, so the first document already has everything.
       * @internal */
      _prepare() {
        void this.driver.setInitScripts(this._initScripts());
        if (this._routing()) {
          this.routingChanged();
          void this.driver.setRouting(true, this.rules);
        }
        if (this._context._bindings.size || this._context._socketRoutes.length) void this.driver.addBinding("__bonkerCall").catch(() => {
        });
      }
      // ---- the page
      context() {
        return this._context;
      }
      get clock() {
        return this._context.clock;
      }
      get request() {
        return this._context.request;
      }
      mainFrame() {
        return this.main;
      }
      frames() {
        const out = [];
        const walk = (frame) => {
          out.push(frame);
          frame._children.forEach(walk);
        };
        walk(this.main);
        return out;
      }
      frame(match) {
        const { name, url: url2 } = typeof match === "string" ? { name: match, url: void 0 } : match;
        return this.frames().find((frame) => name !== void 0 ? frame.name() === name : urlMatches(this._baseURL(), frame.url(), url2)) ?? null;
      }
      url() {
        return this.main._url;
      }
      title() {
        return this.main.title();
      }
      content(options2) {
        return this.main.content(options2);
      }
      setContent(html, options2) {
        return this.main.setContent(html, options2);
      }
      goto(url2, options2) {
        return this.main.goto(url2, options2);
      }
      async travel(name, start2, options2 = {}) {
        const limit = deadline(options2.timeout, this._navigationTimeout());
        const before = this.main._moves;
        const { _loaderId: old } = this.main;
        if (!await start2()) return null;
        const state2 = options2.waitUntil ?? "load";
        await this.main._until(() => this.main._moves !== before && (state2 === "commit" || this.main._events.has(state2)), limit, () => `page.${name}: Timeout ${limit.limit}ms exceeded.`);
        if (state2 === "load") this.main._arrive();
        return this.main._loaderId === old ? null : this._documents.get(this.main._loaderId ?? "")?.request._response ?? null;
      }
      reload(options2) {
        return this.travel("reload", async () => {
          await this.driver.reload();
          return true;
        }, options2);
      }
      goBack(options2) {
        return this.travel("goBack", () => this.driver.history(-1), options2);
      }
      goForward(options2) {
        return this.travel("goForward", () => this.driver.history(1), options2);
      }
      waitForLoadState(state2, options2) {
        return this.main.waitForLoadState(state2, options2);
      }
      waitForURL(url2, options2) {
        return this.main.waitForURL(url2, options2);
      }
      waitForNavigation(options2) {
        return this.main.waitForNavigation(options2);
      }
      waitForTimeout(ms) {
        return Promise.race([sleep(ms), this._gone.promise]);
      }
      evaluate(fn, arg) {
        return this.main.evaluate(fn, arg);
      }
      evaluateHandle(fn, arg) {
        return this.main.evaluateHandle(fn, arg);
      }
      waitForFunction(fn, arg, options2) {
        return this.main.waitForFunction(fn, arg, options2);
      }
      locator(selector, options2) {
        return this.main.locator(selector, options2);
      }
      frameLocator(selector) {
        return this.main.frameLocator(selector);
      }
      $(selector, options2) {
        return this.main.$(selector, options2);
      }
      $$(selector) {
        return this.main.$$(selector);
      }
      $eval(selector, fn, arg) {
        return this.main.$eval(selector, fn, arg);
      }
      $$eval(selector, fn, arg) {
        return this.main.$$eval(selector, fn, arg);
      }
      waitForSelector(selector, options2) {
        return this.main.waitForSelector(selector, options2);
      }
      addScriptTag(options2) {
        return this.main.addScriptTag(options2);
      }
      addStyleTag(options2) {
        return this.main.addStyleTag(options2);
      }
      click(selector, options2) {
        return this.main.click(selector, options2);
      }
      dblclick(selector, options2) {
        return this.main.dblclick(selector, options2);
      }
      tap(selector, options2) {
        return this.main.tap(selector, options2);
      }
      hover(selector, options2) {
        return this.main.hover(selector, options2);
      }
      fill(selector, value2, options2) {
        return this.main.fill(selector, value2, options2);
      }
      type(selector, text3, options2) {
        return this.main.type(selector, text3, options2);
      }
      press(selector, key, options2) {
        return this.main.press(selector, key, options2);
      }
      focus(selector, options2) {
        return this.main.focus(selector, options2);
      }
      check(selector, options2) {
        return this.main.check(selector, options2);
      }
      uncheck(selector, options2) {
        return this.main.uncheck(selector, options2);
      }
      setChecked(selector, checked, options2) {
        return this.main.setChecked(selector, checked, options2);
      }
      selectOption(selector, values, options2) {
        return this.main.selectOption(selector, values, options2);
      }
      setInputFiles(selector, files2, options2) {
        return this.main.setInputFiles(selector, files2, options2);
      }
      textContent(selector, options2) {
        return this.main.textContent(selector, options2);
      }
      innerText(selector, options2) {
        return this.main.innerText(selector, options2);
      }
      innerHTML(selector, options2) {
        return this.main.innerHTML(selector, options2);
      }
      inputValue(selector, options2) {
        return this.main.inputValue(selector, options2);
      }
      getAttribute(selector, name, options2) {
        return this.main.getAttribute(selector, name, options2);
      }
      isVisible(selector, options2) {
        return this.main.isVisible(selector, options2);
      }
      isHidden(selector, options2) {
        return this.main.isHidden(selector, options2);
      }
      isEnabled(selector, options2) {
        return this.main.isEnabled(selector, options2);
      }
      isDisabled(selector, options2) {
        return this.main.isDisabled(selector, options2);
      }
      isEditable(selector, options2) {
        return this.main.isEditable(selector, options2);
      }
      isChecked(selector, options2) {
        return this.main.isChecked(selector, options2);
      }
      dispatchEvent(selector, type, init, options2) {
        return this.main.dispatchEvent(selector, type, init, options2);
      }
      dragAndDrop(source, target, options2) {
        return this.main.dragAndDrop(source, target, options2);
      }
      /** The whole page as an outline of roles, names and states. With refs, `[ref=e5]` finds the element again. */
      async ariaSnapshot(options2 = {}) {
        await this.main._arrived();
        return this.main._call("function(o) { return this.snapshot(o) }", [{ value: { refs: options2.mode === "ai", depth: options2.depth, boxes: options2.boxes } }], true, deadline(options2.timeout, this._timeout())).then(({ value: value2 }) => value2);
      }
      // ---- waiting for events
      /** @internal */
      async _waitForEvent(source, name, options2 = {}, label = "page.waitForEvent") {
        const { predicate, timeout } = typeof options2 === "function" ? { predicate: options2, timeout: void 0 } : options2;
        const limit = deadline(timeout, this._timeout());
        let stop;
        const wait = new Promise((resolve22, reject) => {
          const handler = async (payload) => {
            try {
              if (!predicate || await predicate(payload)) resolve22(payload);
            } catch (error) {
              reject(error);
            }
          };
          source.on(name, handler);
          stop = () => source.off(name, handler);
        });
        try {
          return await within(name === "close" ? wait : Promise.race([wait, this._gone.promise]), limit, () => `${label}: Timeout ${limit.limit}ms exceeded while waiting for event "${name}"`);
        } finally {
          stop();
        }
      }
      waitForEvent(name, options2) {
        return this._waitForEvent(this, name, options2);
      }
      waitForRequest(match, options2 = {}) {
        return this._waitForEvent(this, "request", { ...options2, predicate: (request2) => typeof match === "function" ? match(request2) : urlMatches(this._baseURL(), request2.url(), match) }, `page.waitForRequest(${String(match)})`);
      }
      waitForResponse(match, options2 = {}) {
        return this._waitForEvent(this, "response", { ...options2, predicate: (response) => typeof match === "function" ? match(response) : urlMatches(this._baseURL(), response.url(), match) }, `page.waitForResponse(${String(match)})`);
      }
      // ---- setting it up
      viewportSize() {
        return this._emulation.viewport;
      }
      async setViewportSize(viewport) {
        this._emulation = { ...this._emulation, viewport: { width: viewport.width, height: viewport.height }, screen: void 0 };
        await this.driver.emulate(this._emulation, ["viewport"]);
        this._stale = 500;
      }
      async emulateMedia(options2) {
        const next = { ...this._emulation };
        for (const key of ["media", "colorScheme", "reducedMotion", "forcedColors", "contrast"]) if (options2[key] !== void 0) next[key] = options2[key] === null && key !== "colorScheme" ? void 0 : options2[key];
        this._emulation = next;
        await this.driver.emulate(next, ["media"]);
        this._stale = 500;
      }
      async setExtraHTTPHeaders(headers) {
        this._emulation = { ...this._emulation, headers: { ...this._context._emulation.headers, ...headers } };
        await this.driver.emulate(this._emulation, ["headers"]);
      }
      /** @internal */
      async _setOffline(offline) {
        this._emulation = { ...this._emulation, offline };
        await this.driver.emulate(this._emulation, ["offline"]);
      }
      setDefaultTimeout(timeout) {
        this.timeout = timeout;
      }
      setDefaultNavigationTimeout(timeout) {
        this.navigationTimeout = timeout;
      }
      async addInitScript(script, arg) {
        this.scripts.push(await initScript(script, arg));
        await this._syncScripts();
      }
      async exposeBinding(name, handler) {
        this.bindings.set(name, handler);
        await this._bind(name, this.scripts);
      }
      /** @internal */
      async _bind(name, scripts) {
        await this._listenIn();
        const source = bindingScript(name);
        if (!scripts.includes(source)) scripts.push(source);
        await this._syncScripts();
        await Promise.all(this.frames().map((frame) => frame.evaluate(source).catch(() => {
        })));
      }
      bound = false;
      async exposeFunction(name, handler) {
        await this.exposeBinding(name, (_source, ...args) => handler(...args));
      }
      async route(match, handler, { times } = {}) {
        this.routes.push(routeEntry(match, handler, times));
        await this._syncRouting();
      }
      /** Puts the test between the page and its sockets. Counts for documents that load after this. */
      async routeWebSocket(match, handler) {
        this.socketRoutes.push({ match, handler });
        if (!this.scripts.includes(socketScript)) this.scripts.push(socketScript);
        await this._listenIn();
        await this._syncScripts();
      }
      /** @internal */
      async _listenIn() {
        if (!this.bound) {
          this.bound = true;
          await this.driver.addBinding("__bonkerCall").catch(() => {
          });
        }
      }
      async unroute(match, handler) {
        for (const entry of [...this.routes]) if (String(entry.match) === String(match) && (!handler || entry.handler === handler)) this.routes.splice(this.routes.indexOf(entry), 1);
        await this._syncRouting();
      }
      async unrouteAll({ behavior } = {}) {
        const ended = await stopRoutes(this.routes, behavior);
        await ended();
        await this._syncRouting();
      }
      /** Answers from a recording instead of the network, or makes that recording with `update`. */
      async routeFromHAR(path, options2 = {}) {
        await this._context._fromHar(path, options2, this);
      }
      async bringToFront() {
        await this.driver.bringToFront();
      }
      /** Playwright opens its inspector here. Without a window there is nothing to open, and both go on. */
      async pause() {
        if (this._context.browser()?._headed) throw new Error("page.pause: Bonker has no inspector window. Use bonker open --headed to look at the page and drive it by hand");
      }
      async consoleMessages({ filter = "since-navigation" } = {}) {
        return this.said.filter(({ visit }) => filter === "all" || visit === this.visit).map(({ message }) => message);
      }
      async clearConsoleMessages() {
        this.said.length = 0;
      }
      async pageErrors({ filter = "since-navigation" } = {}) {
        return this.thrown.filter(({ visit }) => filter === "all" || visit === this.visit).map(({ error }) => error);
      }
      async clearPageErrors() {
        this.thrown.length = 0;
      }
      /** The last hundred requests the page made. */
      async requests() {
        return [...this.network.values()].slice(-100);
      }
      opener() {
        return Promise.resolve(this.driver.openerId ? this._context.pages().find((page) => page.driver.targetId === this.driver.openerId || page.driver.id === this.driver.openerId) ?? null : null);
      }
      workers() {
        return [...this.crew.values()];
      }
      video() {
        return this._context._videos.get(this) ?? null;
      }
      async requestGC() {
        await this.driver.collectGarbage();
      }
      async hideHighlight() {
        await Promise.all(this.frames().map((frame) => frame.evaluate(() => {
          for (const box of document.querySelectorAll("bonker-highlight")) box.remove();
        }).catch(() => {
        })));
      }
      isClosed() {
        return this.isGone || this.closing;
      }
      async close({ runBeforeUnload = false, reason } = {}) {
        if (this.isGone) return;
        if (!runBeforeUnload) await this._context._videos.get(this)?._stop();
        if (reason && !runBeforeUnload) this._endWith(reason);
        await this.driver.close(runBeforeUnload);
        if (!runBeforeUnload) {
          this.closing = true;
          await Promise.race([this.left, sleep(2e3)]);
        }
      }
      async [Symbol.asyncDispose]() {
        await this.close();
      }
      // ---- pictures
      async screenshot(options2 = {}) {
        return this._shoot(options2, Boolean(options2.fullPage));
      }
      /** @internal */
      async _shoot(options2, wholePage) {
        await this.main._arrived();
        const type = options2.type ?? (/\.jpe?g$/i.test(options2.path ?? "") ? "jpeg" : /\.webp$/i.test(options2.path ?? "") ? "webp" : "png");
        const still = options2.animations === "disabled";
        const css = [options2.caret === "initial" ? "" : "*:not(#bonker-a#bonker-b){caret-color:transparent!important}", options2.style ?? ""].join("\n");
        const limit = deadline(options2.timeout, this._timeout() || 3e4);
        const frames = this.frames();
        const dress = (on2) => Promise.all(frames.map((frame) => frame._call("function(on, css, still) { this.hideCaret(on, css, still); return on ? this.painted() : true }", [{ value: on2 }, { value: css }, { value: still }], true, deadline(5e3, 5e3)).catch(() => {
        })));
        const work = async () => {
          await dress(true);
          const covers = options2.mask?.length ? await this.cover(options2.mask, options2.maskColor ?? "#FF00FF") : void 0;
          try {
            const { value: size } = await this.main._call("function() { const d = document.documentElement; const b = document.body; return { x: scrollX, y: scrollY, w: innerWidth, h: innerHeight, fw: Math.max(d.scrollWidth, b?.scrollWidth ?? 0, d.offsetWidth), fh: Math.max(d.scrollHeight, b?.scrollHeight ?? 0, d.offsetHeight) } }", [], true, limit);
            const viewport = this._emulation.viewport ?? { width: size.w, height: size.h };
            let rect;
            if (options2.clip) {
              const bounds = wholePage ? { width: Math.max(size.fw, viewport.width), height: Math.max(size.fh, viewport.height) } : viewport;
              const x = Math.max(0, options2.clip.x);
              const y = Math.max(0, options2.clip.y);
              rect = { x, y, width: Math.min(options2.clip.x + options2.clip.width, bounds.width) - x, height: Math.min(options2.clip.y + options2.clip.height, bounds.height) - y };
              if (rect.width <= 0 || rect.height <= 0) throw new Error("page.screenshot: Clipped area is either empty or outside the resulting image");
            } else rect = options2.fullPage ? { x: 0, y: 0, width: size.fw, height: size.fh } : { x: 0, y: 0, ...viewport };
            const inside = wholePage && rect.x >= size.x && rect.y >= size.y && rect.x + rect.width <= size.x + viewport.width && rect.y + rect.height <= size.y + viewport.height;
            const webkit2 = this._context.browser()?.browserType().name() === "webkit";
            if (inside && webkit2) rect = { ...rect, x: rect.x - size.x, y: rect.y - size.y };
            else if (!wholePage && !webkit2) rect = { ...rect, x: rect.x + size.x, y: rect.y + size.y };
            return await this.driver.screenshot({ rect, type, quality: options2.quality, wholePage: wholePage && !inside, transparent: Boolean(options2.omitBackground) && type !== "jpeg", cssScale: options2.scale === "css", compact: options2.compact });
          } finally {
            await covers?.();
            void dress(false);
          }
        };
        const data = await within(work(), limit, () => `page.screenshot: Timeout ${limit.limit}ms exceeded.`);
        if (options2.path) {
          await mkdir4(dirname3(options2.path), { recursive: true });
          await writeFile3(options2.path, data);
        }
        return data;
      }
      async cover(locators, color) {
        const boxes = (await Promise.all(locators.map(async (locator) => Promise.all((await locator.all()).map((one22) => one22.boundingBox({ timeout: 1e3 }).catch(() => null)))))).flat().filter(Boolean);
        await this.evaluate(({ boxes: boxes2, color: color2 }) => {
          const layer = document.createElement("div");
          layer.id = "__bonker_mask";
          for (const box of boxes2) {
            const cover = document.createElement("div");
            cover.style.cssText = `position:fixed;z-index:2147483647;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;background:${color2}`;
            layer.append(cover);
          }
          document.documentElement.append(layer);
        }, { boxes, color });
        return () => this.evaluate(() => {
          document.getElementById("__bonker_mask")?.remove();
        });
      }
      async pdf(options2 = {}) {
        const sizes = { letter: [8.5, 11], legal: [8.5, 14], tabloid: [11, 17], ledger: [17, 11], a0: [33.1, 46.8], a1: [23.4, 33.1], a2: [16.54, 23.4], a3: [11.7, 16.54], a4: [8.27, 11.7], a5: [5.83, 8.27], a6: [4.13, 5.83] };
        const inches = (value2) => {
          if (value2 === void 0) return;
          const [, amount = "0", unit = "px"] = /^([\d.]+)(px|in|cm|mm)?$/.exec(String(value2)) ?? [];
          return Number(amount) / { px: 96, in: 1, cm: 2.54, mm: 25.4 }[unit];
        };
        const [paperWidth, paperHeight] = options2.format ? sizes[options2.format.toLowerCase()] : [inches(options2.width) ?? 8.5, inches(options2.height) ?? 11];
        const data = await this.driver.pdf({
          landscape: options2.landscape,
          printBackground: options2.printBackground,
          scale: options2.scale,
          paperWidth,
          paperHeight,
          pageRanges: options2.pageRanges,
          preferCSSPageSize: options2.preferCSSPageSize,
          displayHeaderFooter: options2.displayHeaderFooter,
          headerTemplate: options2.headerTemplate,
          footerTemplate: options2.footerTemplate,
          generateTaggedPDF: options2.tagged,
          generateDocumentOutline: options2.outline,
          marginTop: inches(options2.margin?.top) ?? 0,
          marginBottom: inches(options2.margin?.bottom) ?? 0,
          marginLeft: inches(options2.margin?.left) ?? 0,
          marginRight: inches(options2.margin?.right) ?? 0
        });
        if (options2.path) {
          await mkdir4(dirname3(options2.path), { recursive: true });
          await writeFile3(options2.path, data);
        }
        return data;
      }
      // ---- Bonker's own
      /** @internal */
      _motionArmed = false;
      async track(target, options2) {
        const all = await track(this, Array.isArray(target) ? target : [target], options2);
        return Array.isArray(target) ? all : all[0];
      }
      /** Films the page with every frame drawn at its exact time. */
      async film(options2) {
        return film(this, options2);
      }
      /** @internal */
      async _frameShot(type) {
        const viewport = this.viewportSize();
        const webkit2 = this._context.browser()?.browserType().name() === "webkit";
        const { x, y } = webkit2 ? { x: 0, y: 0 } : await this.main.evaluate(() => ({ x: scrollX, y: scrollY }));
        return this.driver.screenshot({ rect: { x, y, ...viewport }, type, quality: 100, wholePage: false, transparent: false, cssScale: false });
      }
      /** Waits until fonts, images, finite animations and layout have come to rest. */
      async settled({ timeout, skipMotion } = {}) {
        const limit = deadline(timeout, this._timeout() || 1e4);
        if (skipMotion) await this.main._call("function() { return this.finishMotion() }", [], true, limit);
        await this.main._call("function(t) { return this.settled(t) }", [{ value: limit.left() }], true, limit);
      }
    };
    reloads = /[/_-](?:hmr|webpack-dev-server|livereload|sockjs-node)\b|\/__webpack_hmr/;
    viteHello = /^\{"type":"connected"\}$/;
    codeTypes = /* @__PURE__ */ new Set(["script", "stylesheet", "fetch", "xhr"]);
    bindingScript = (name) => `(() => { if (!window[${JSON.stringify(name)}]) { window.__bonkerCalls ??= new Map(); window[${JSON.stringify(name)}] = (...args) => new Promise((resolve, reject) => { const id = Math.random().toString(36).slice(2) + window.__bonkerCalls.size; window.__bonkerCalls.set(id, [resolve, reject]); window.__bonkerCall(JSON.stringify({ name: ${JSON.stringify(name)}, id, args: args.map((arg) => arg === undefined ? { $b: 'u' } : arg) })) }) } })()`;
    keep_default = '"use strict";var __bonkerModule=(()=>{var w=Object.defineProperty;var E=Object.getOwnPropertyDescriptor;var I=Object.getOwnPropertyNames;var B=Object.prototype.hasOwnProperty;var j=(t,n)=>{for(var r in n)w(t,r,{get:n[r],enumerable:!0})},F=(t,n,r,o)=>{if(n&&typeof n=="object"||typeof n=="function")for(let i of I(n))!B.call(t,i)&&i!==r&&w(t,i,{get:()=>n[i],enumerable:!(o=E(n,i))||o.enumerable});return t};var T=t=>F(w({},"__esModule",{value:!0}),t);var C={};j(C,{collect:()=>N,restore:()=>q});var S={i8:Int8Array,ui8:Uint8Array,ui8c:Uint8ClampedArray,i16:Int16Array,ui16:Uint16Array,i32:Int32Array,ui32:Uint32Array,f32:Float32Array,f64:Float64Array,bi64:BigInt64Array,bui64:BigUint64Array},h=t=>{let n="";for(let r=0;r<t.length;r+=32768)n+=String.fromCharCode(...t.subarray(r,r+32768));return btoa(n)},A=t=>Uint8Array.from(atob(t),n=>n.charCodeAt(0)),l=t=>new Promise((n,r)=>{t.onsuccess=()=>n(t.result),t.onerror=()=>r(t.error)});function x(t){let n=!0,r=new Map,o=e=>{if(typeof e=="string"||typeof e=="boolean")return e;if(e===null)return{v:"null"};if(typeof e=="number"&&Number.isFinite(e)&&!Object.is(e,-0))return e;if(Array.isArray(e)||typeof e=="object"&&e.constructor===Object||(n=!1),typeof e=="number")return{v:Object.is(e,-0)?"-0":String(e)};if(typeof e=="bigint")return{bi:String(e)};if(e instanceof Date)return{d:e.toJSON()};if(e instanceof RegExp)return{r:{p:e.source,f:e.flags}};if(e instanceof Error)return{e:{n:e.name,m:e.message,s:String(e.stack??"")}};for(let d in S)if(e instanceof S[d])return{ta:{b:h(new Uint8Array(e.buffer,e.byteOffset,e.byteLength)),k:d}};if(e instanceof ArrayBuffer)return{ab:{b:h(new Uint8Array(e))}};if(typeof e!="object")return{v:"undefined"};let s=r.get(e);if(s)return n=!1,{ref:s};let f=r.size+1;return r.set(e,f),Array.isArray(e)?{a:e.map(o),id:f}:{o:Object.keys(e).map(d=>({k:d,v:o(e[d])})),id:f}},i=o(t);return n?{plain:t}:{tagged:i}}function u(t,n=new Map){if(t===null||typeof t!="object")return t;if("ref"in t)return n.get(t.ref);if("v"in t)return t.v==="undefined"?void 0:t.v==="null"?null:t.v==="-0"?-0:Number(t.v);if("d"in t)return new Date(t.d);if("u"in t)return new URL(t.u);if("bi"in t)return BigInt(t.bi);if("r"in t)return new RegExp(t.r.p,t.r.f);if("e"in t)return Object.assign(new Error(t.e.m),{name:t.e.n,stack:t.e.s});if("ta"in t)return new S[t.ta.k](A(t.ta.b).buffer);if("ab"in t)return A(t.ab.b).buffer;if("a"in t){let o=[];n.set(t.id,o);for(let i of t.a)o.push(u(i,n));return o}let r={};n.set(t.id,r);for(let{k:o,v:i}of t.o??[])o!=="__proto__"&&(r[o]=u(i,n));return r}var D=({keyPath:t})=>Array.isArray(t)?{keyPathArray:t}:typeof t=="string"?{keyPath:t}:{};async function U({name:t,version:n}){let r=await l(indexedDB.open(t));try{let o=[...r.objectStoreNames];if(!o.length)return{name:t,version:n,stores:[]};let i=r.transaction(o);return{name:t,version:n,stores:await Promise.all(o.map(async e=>{let a=i.objectStore(e),[s,f]=await Promise.all([l(a.getAllKeys()),l(a.getAll())]),d=s.map((c,g)=>{let y={};if(a.keyPath===null){let p=x(c);"plain"in p?y.key=p.plain:y.keyEncoded=p.tagged}let m=x(f[g]);return"plain"in m?y.value=m.plain:y.valueEncoded=m.tagged,y}),b=[...a.indexNames].map(c=>{let g=a.index(c);return{name:c,...D(g),multiEntry:g.multiEntry,unique:g.unique}});return{name:e,records:d,indexes:b,autoIncrement:a.autoIncrement,...D(a)}}))}}finally{r.close()}}async function O({name:t,version:n,stores:r}){let o=indexedDB.open(t,n);o.onupgradeneeded=()=>{for(let{name:e,autoIncrement:a,keyPath:s,keyPathArray:f,indexes:d}of r){let b=o.result.createObjectStore(e,{autoIncrement:a,keyPath:f??s});for(let c of d)b.createIndex(c.name,c.keyPathArray??c.keyPath,{unique:c.unique,multiEntry:c.multiEntry})}};let i=await l(o);try{if(!r.length)return;let e=i.transaction(r.map(({name:s})=>s),"readwrite"),a=new Promise((s,f)=>{e.oncomplete=()=>s(),e.onerror=e.onabort=()=>f(e.error)});for(let{name:s,keyPath:f,keyPathArray:d,records:b}of r){let c=e.objectStore(s);for(let{key:g,keyEncoded:y,value:m,valueEncoded:p}of b){let k=p===void 0?m:u(p);f===void 0&&d===void 0?c.put(k,y===void 0?g:u(y)):c.put(k)}}await a}finally{i.close()}}var R=t=>new Promise((n,r)=>{let o=indexedDB.deleteDatabase(t);o.onsuccess=()=>n(),o.onerror=()=>r(o.error),o.onblocked=()=>setTimeout(()=>r(new Error(`the database "${t}" is still open in a page, so it can\'t be replaced`)),2e3)});async function P(t,n=""){let r=[],o=[];for await(let i of t.entries())o.push(i);for(let[i,e]of o.sort(([a],[s])=>a<s?-1:1)){let a=n+i;e.kind==="directory"?r.push({path:a,type:"directory"},...await P(e,`${a}/`)):r.push({path:a,type:"file",base64:h(new Uint8Array(await(await e.getFile()).arrayBuffer()))})}return r}async function K(t,n){for await(let[r]of t.entries())await t.removeEntry(r,{recursive:!0});for(let r of n){let o=r.path.split("/"),i=o.pop(),e=t;for(let s of o)e=await e.getDirectoryHandle(s,{create:!0});if(r.type==="directory"){await e.getDirectoryHandle(i,{create:!0});continue}let a=await(await e.getFileHandle(i,{create:!0})).createWritable();await a.write(A(r.base64)),await a.close()}}async function N(t,n){let r={localStorage:Object.keys(localStorage).map(o=>({name:o,value:localStorage.getItem(o)}))};return t&&(r.indexedDB=await Promise.all((await indexedDB.databases()).map(U)).catch(o=>{throw new Error(`IndexedDB of ${location.origin}: ${o.message}`)})),n&&(r.opfs=await P(await navigator.storage.getDirectory())),r}async function q(t={}){localStorage.clear();for(let{name:r,value:o}of t.localStorage??[])localStorage.setItem(r,o);await Promise.all((await indexedDB.databases()).map(({name:r})=>R(r))),await Promise.all((t.indexedDB??[]).map(O));let n=await navigator.storage?.getDirectory?.().catch(()=>{});n&&await K(n,t.opfs??[])}return T(C);})();\n';
    isText = (type) => /^text\/|[/+](?:json|xml|javascript|ecmascript|x-javascript)\b|x-www-form-urlencoded|graphql/i.test(type);
    zipped = (path) => path.endsWith(".zip");
    valueOf = (headers, name) => headers.find((header) => header.name.toLowerCase() === name)?.value;
    milliseconds = (from, to) => from >= 0 && to >= 0 ? Math.max(0, to - from) : -1;
    cookieOf = ({ name, value: value2, path, domain, expires, httpOnly, secure: secure2, sameSite }) => ({ name, value: value2, path, domain, ...expires > 0 && { expires: new Date(expires * 1e3).toISOString() }, httpOnly, secure: secure2, sameSite });
    HarRecorder = class {
      constructor(options2, baseURL, browser, only) {
        this.options = options2;
        this.baseURL = baseURL;
        this.browser = browser;
        this.only = only;
        this.content = options2.content ?? (options2.omitContent ? "omit" : zipped(options2.path) ? "attach" : "embed");
        this.full = options2.mode !== "minimal";
      }
      options;
      baseURL;
      browser;
      only;
      entries = [];
      pages = /* @__PURE__ */ new Map();
      byRequest = /* @__PURE__ */ new Map();
      files = /* @__PURE__ */ new Map();
      work = /* @__PURE__ */ new Set();
      content;
      full;
      wants(url2) {
        return /^https?:/.test(url2) && urlMatches(this.baseURL, url2, this.options.urlFilter);
      }
      body(data, mimeType) {
        if (this.content === "omit") return { mimeType };
        if (this.content === "attach") {
          const file = `${createHash2("sha1").update(data).digest("hex")}${extensionOf(mimeType)}`;
          this.files.set(file, data);
          return { mimeType, _file: file };
        }
        return isText(mimeType) ? { mimeType, text: data.toString("utf8") } : { mimeType, text: data.toString("base64"), encoding: "base64" };
      }
      begin(url2, method, headers, sent, time) {
        const type = valueOf(headers, "content-type") ?? "application/octet-stream";
        const entry = {
          startedDateTime: new Date(time).toISOString(),
          request: { method, url: url2, headers, ...sent && { postData: { ...this.body(sent, type), ...this.full && { params: /x-www-form-urlencoded/.test(type) ? [...new URLSearchParams(sent.toString())].map(([name, value2]) => ({ name, value: value2 })) : [] } } } },
          response: { status: -1, headers: [], content: { mimeType: "x-unknown" } },
          timings: { send: -1, wait: -1, receive: -1 }
        };
        if (this.full) {
          Object.assign(entry, { time: -1, cache: {} });
          Object.assign(entry.request, { httpVersion: "HTTP/1.1", cookies: [], queryString: [...new URL(url2).searchParams].map(([name, value2]) => ({ name, value: value2 })), headersSize: -1, bodySize: sent?.length ?? 0 });
          Object.assign(entry.response, { statusText: "", httpVersion: "HTTP/1.1", cookies: [], headersSize: -1, bodySize: -1, redirectURL: "" });
          entry.response.content.size = -1;
        }
        this.entries.push(entry);
        return entry;
      }
      headers(entry, sent, got) {
        entry.request.headers = sent;
        entry.response.headers = got;
        entry.response.content.mimeType = valueOf(got, "content-type") ?? "x-unknown";
        if (!this.full) return;
        const url2 = new URL(entry.request.url);
        entry.request.cookies = (valueOf(sent, "cookie") ?? "").split(";").map((pair) => pair.trim()).filter(Boolean).map((pair) => ({ name: pair.slice(0, pair.indexOf("=")), value: pair.slice(pair.indexOf("=") + 1) }));
        entry.response.cookies = got.filter(({ name }) => name.toLowerCase() === "set-cookie").map(({ value: value2 }) => cookieOf(parseCookie(value2, url2)));
        entry.response.redirectURL = valueOf(got, "location") ?? "";
      }
      fill(entry, data) {
        Object.assign(entry.response.content, this.body(data, entry.response.content.mimeType));
        if (this.full) entry.response.content.size = data.length;
      }
      /** Called for every event of every page. */
      heard(name, payload, page) {
        if (this.only && this.only !== page) return;
        const known22 = this.full ? this.page(page) : void 0;
        if (known22 && (name === "domcontentloaded" || name === "load")) {
          known22.pageTimings[name === "load" ? "onLoad" : "onContentLoad"] = Date.now() - Date.parse(known22.startedDateTime);
          this.later(page.title().then((title) => {
            known22.title = title;
          }));
        }
        if (name === "request") {
          const request2 = payload;
          if (!this.wants(request2.url())) return;
          const entry = this.begin(request2.url(), request2.method(), Object.entries(request2.headers()).map(([name2, value2]) => ({ name: name2, value: value2 })), request2.postDataBuffer(), request2._info.time);
          if (known22) entry.pageref = known22.id;
          this.byRequest.set(request2, entry);
        } else if (name === "requestfinished" || name === "requestfailed") {
          const entry = this.byRequest.get(payload);
          if (entry) this.later(this.end(payload, entry));
        }
      }
      page(page) {
        let known22 = this.pages.get(page);
        if (!known22) this.pages.set(page, known22 = { startedDateTime: (/* @__PURE__ */ new Date()).toISOString(), id: `page@${this.pages.size + 1}`, title: "", pageTimings: { onContentLoad: -1, onLoad: -1 } });
        return known22;
      }
      later(work) {
        const held = work.catch(() => {
        }).finally(() => this.work.delete(held));
        this.work.add(held);
      }
      async end(request2, entry) {
        const response = request2.existingResponse();
        const failure = request2.failure();
        if (failure) entry.response._failureText = failure.errorText;
        if (!response) return;
        const redirect = response.status() >= 300 && response.status() < 400;
        const body = failure || redirect ? void 0 : response.body().catch(() => void 0);
        entry.response.status = response.status();
        this.headers(entry, await request2.headersArray(), await response.headersArray());
        const data = await body;
        if (data) this.fill(entry, data);
        if (!this.full) return;
        const [address, certificate, version, sizes] = await Promise.all([response.serverAddr(), response.securityDetails(), response.httpVersion(), failure ? void 0 : request2.sizes().catch(() => void 0)]);
        const timing = request2.timing();
        entry.response.statusText = response.statusText();
        entry.request.httpVersion = entry.response.httpVersion = version;
        if (sizes) {
          entry.request.headersSize = sizes.requestHeadersSize;
          Object.assign(entry.response, { headersSize: sizes.responseHeadersSize, bodySize: sizes.responseBodySize, _transferSize: sizes.responseHeadersSize + sizes.responseBodySize });
        }
        entry.timings = { dns: milliseconds(timing.domainLookupStart, timing.domainLookupEnd), connect: milliseconds(timing.connectStart, timing.connectEnd), ssl: milliseconds(timing.secureConnectionStart, timing.connectEnd), send: 0, wait: milliseconds(timing.requestStart, timing.responseStart), receive: milliseconds(timing.responseStart, timing.responseEnd) };
        entry.time = Object.entries(entry.timings).reduce((sum, [name, value2]) => name === "ssl" || value2 < 0 ? sum : sum + value2, 0);
        if (address) {
          entry.serverIPAddress = address.ipAddress;
          entry._serverPort = address.port;
        }
        if (certificate) entry._securityDetails = certificate;
      }
      /** A request the test made by itself, through `context.request`. */
      sent(url2, { method, headers, body }, answer) {
        if (this.only || !this.wants(url2.href)) return;
        const entry = this.begin(url2.href, method, Object.entries(headers).map(([name, value2]) => ({ name, value: value2 })), body, answer.timing.startTime);
        entry._apiRequest = true;
        entry.response.status = answer.status;
        this.headers(entry, entry.request.headers, answer.headers);
        this.fill(entry, answer.body);
        if (!this.full) return;
        const { timing } = answer;
        Object.assign(entry.response, { statusText: answer.statusText, httpVersion: answer.version, bodySize: answer.size });
        entry.timings = { dns: milliseconds(timing.domainLookupStart, timing.domainLookupEnd), connect: milliseconds(timing.connectStart, timing.connectEnd), ssl: milliseconds(timing.secureConnectionStart, timing.connectEnd), send: 0, wait: milliseconds(timing.requestStart, timing.responseStart), receive: milliseconds(timing.responseStart, timing.responseEnd) };
        entry.time = timing.responseEnd;
        if (answer.address) {
          entry.serverIPAddress = answer.address.ipAddress;
          entry._serverPort = answer.address.port;
        }
        if (answer.certificate) entry._securityDetails = answer.certificate;
      }
      saved = false;
      async save() {
        if (this.saved) return;
        this.saved = true;
        await Promise.race([Promise.all(this.work), sleep(5e3)]);
        const { version } = JSON.parse(await readFile2(new URL("../package.json", import.meta.url), "utf8"));
        const log = { log: { version: "1.2", creator: { name: "Bonker", version }, browser: this.browser, ...this.full && { pages: [...this.pages.values()] }, entries: this.entries } };
        const text3 = Buffer.from(JSON.stringify(log, null, 2));
        const { path } = this.options;
        await mkdir5(dirname4(resolve(path)), { recursive: true });
        if (zipped(path)) return writeFile4(path, writeZip2(new Map([...this.files, ["har.har", text3]])));
        await writeFile4(path, text3);
        await Promise.all([...this.files].map(([name, data]) => writeFile4(join3(dirname4(path), name), data)));
      }
    };
    HarPlayer = class _HarPlayer {
      constructor(entries, file) {
        this.entries = entries;
        this.file = file;
      }
      entries;
      file;
      static async open(path) {
        const data = await readFile2(path);
        if (zipped(path)) {
          const files2 = readZip(data);
          const name = [...files2.keys()].find((entry) => entry.endsWith(".har"));
          if (!name) throw new Error("Specified archive does not have a .har file");
          return new _HarPlayer(JSON.parse(files2.get(name)().toString("utf8")).log.entries, async (entry) => {
            const read = files2.get(entry);
            if (!read) throw new Error(`${entry} is not in the archive`);
            return read();
          });
        }
        const folder = resolve(dirname4(path));
        return new _HarPlayer(JSON.parse(data.toString("utf8")).log.entries, async (name) => {
          const file = resolve(folder, name);
          if (relative2(folder, file).startsWith("..")) throw new Error(`${name} is outside the folder of the recording`);
          return readFile2(file);
        });
      }
      async bytes(body) {
        const name = body?._file ?? body?._sha1;
        if (name) return this.file(name);
        return body?.text === void 0 ? void 0 : Buffer.from(body.text, body.encoding === "base64" ? "base64" : "utf8");
      }
      async find(url2, method, headers, body, navigation) {
        const asked = url2;
        const seen = /* @__PURE__ */ new Set();
        for (; ; ) {
          const fits2 = [];
          for (const entry of this.entries) {
            if (entry.request.url !== url2 || entry.request.method !== method) continue;
            if (method === "POST" && body) {
              const recorded = await this.bytes(entry.request.postData).catch(() => void 0);
              if (recorded && !sameBody(body, headers["content-type"], recorded, valueOf(entry.request.headers, "content-type"))) continue;
            }
            fits2.push(entry);
          }
          const alike = (entry) => entry.request.headers.filter(({ name, value: value2 }) => headers[name.toLowerCase()] === value2).length;
          const best = fits2.reduce((first, entry) => first && alike(first) >= alike(entry) ? first : entry, void 0);
          if (!best) return void 0;
          if (seen.has(best)) throw new Error(`Found redirect cycle for ${asked}`);
          seen.add(best);
          const { status } = best.response;
          const location = valueOf(best.response.headers, "location");
          if ([301, 302, 303, 307, 308].includes(status) && location) {
            url2 = new URL(location, url2).href;
            if ((status === 301 || status === 302) && method === "POST" || status === 303 && !["GET", "HEAD"].includes(method)) method = "GET";
            continue;
          }
          if (navigation && url2 !== asked) return { redirect: url2 };
          return { status, headers: best.response.headers, body: await this.bytes(best.response.content) ?? Buffer.alloc(0) };
        }
      }
      async answer(route, request2, notFound) {
        const found = await this.find(request2.url(), request2.method(), await request2.allHeaders(), request2.postDataBuffer(), request2.isNavigationRequest()).catch(() => void 0);
        if (!found) return notFound === "fallback" ? route.fallback() : route.abort();
        if ("redirect" in found) return route._redirect(found.redirect);
        if (found.status === -1) return;
        const headers = {};
        for (const { name, value: value2 } of found.headers) {
          const key = name.toLowerCase();
          if (!name.startsWith(":") && !["content-encoding", "content-length", "transfer-encoding"].includes(key)) headers[key] = key in headers ? `${headers[key]}${key === "set-cookie" ? "\n" : ", "}${value2}` : value2;
        }
        await route.fulfill({ status: found.status, headers, body: found.body });
      }
    };
    boundary = (type) => /boundary=("?)([^";]+)\1/.exec(type ?? "")?.[2];
    Tracing = class {
      /** @internal */
      constructor(_context) {
        this._context = _context;
      }
      _context;
      options;
      recorder;
      since = 0;
      /** The recording half of Bonker, read from disk when a trace is first asked for. */
      async parts() {
        const [calls2, bundle, recorder, files2] = await Promise.all([Promise.resolve().then(() => (init_chunk_LDMKVNBQ(), chunk_LDMKVNBQ_exports)), Promise.resolve().then(() => (init_chunk_MIGWKRLD(), chunk_MIGWKRLD_exports)), Promise.resolve().then(() => (init_chunk_T4KKKA5M(), chunk_T4KKKA5M_exports)), import("node:fs/promises")]);
        return { ...calls2, ...bundle, ...recorder, ...files2 };
      }
      async start(options2 = {}) {
        const { active: active2, now: now2 } = await this.parts();
        if (this.options || active2.runner) throw new Error("tracing.start: Tracing has been already started");
        this.options = options2;
        this.since = now2();
        await this.startChunk({ title: options2.title, name: options2.name });
      }
      async startChunk({ title } = {}) {
        if (!this.options) throw new Error("tracing.startChunk: Must start tracing before starting a new chunk");
        if (this.recorder) throw new Error("tracing.startChunk: Tracing chunk has been already started");
        const { active: active2, Recorder: Recorder2, watchCalls: watchCalls2 } = await this.parts();
        watchCalls2();
        this.recorder = new Recorder2(this._context, { screenshots: Boolean(this.options.screenshots), snapshots: Boolean(this.options.snapshots) }, title ?? this.options.title);
        active2.contexts.set(this._context, this.recorder);
      }
      async stopChunk({ path } = {}) {
        if (!this.options) throw new Error("tracing.stopChunk: Must start tracing before stopping");
        const { recorder } = this;
        if (!recorder) return;
        this.recorder = void 0;
        const { active: active2, Bundle: Bundle2, mkdir: mkdir72, writeFile: writeFile62 } = await this.parts();
        await recorder.settle();
        recorder.stop();
        active2.contexts.delete(this._context);
        if (!path) return;
        const bundle = new Bundle2();
        recorder.save(bundle, "trace", this.since);
        if (this.options.sources) {
          for (const line of recorder.lines) if (line.startsWith('{"type":"before"')) bundle.source(JSON.parse(line).stack ?? []);
        }
        const { dirname: dirname62 } = await import("node:path");
        await mkdir72(dirname62(path), { recursive: true });
        await writeFile62(path, bundle.zip());
      }
      async stop(options2 = {}) {
        if (!this.options) throw new Error("tracing.stop: Must start tracing before stopping");
        await this.stopChunk(options2);
        this.options = void 0;
      }
      /** Puts the calls that follow under one name, until `groupEnd`. */
      async group(name, { location } = {}) {
        const from = new Error().stack;
        const { active: active2, nextId: nextId2, now: now2, scope: scope2, stackOf: stackOf2 } = await this.parts();
        const { runner } = active2;
        const recorder = this.recorder ?? runner?.recorder(this._context);
        if (!recorder) return;
        const id = nextId2();
        const step = runner && (scope2.getStore()?.step ?? runner.step)?.id;
        const parent = recorder.under(step);
        const stack = location ? [{ line: 0, column: 0, ...location }] : stackOf2(from);
        runner?.begin(id, "pw:api", name, { name }, stack, parent);
        await recorder.begin({ id, class: "Tracing", method: "tracingGroup", title: name, params: { name }, stack, parent }, now2(), false);
        recorder.openGroup(id, step);
      }
      async groupEnd() {
        const { active: active2 } = await this.parts();
        const recorder = this.recorder ?? active2.runner?.recorder(this._context);
        const id = recorder?.closeGroup();
        if (!id) return;
        await recorder.end(id, void 0, false);
        active2.runner?.end(id);
      }
    };
    originOf = (url2) => {
      try {
        const { origin: origin2, protocol } = new URL(url2);
        return /^https?:$/.test(protocol) ? origin2 : void 0;
      } catch {
        return void 0;
      }
    };
    Download = class {
      /** @internal */
      constructor(_page, _url, _file, _stop) {
        this._page = _page;
        this._url = _url;
        this._file = _file;
        this._stop = _stop;
        this.ended = new Promise((resolve22) => {
          this._end = resolve22;
        });
        this._named = new Promise((resolve22) => {
          this._setName = resolve22;
        });
      }
      _page;
      _url;
      _file;
      _stop;
      ended;
      /** @internal */
      _end;
      /** @internal */
      _name = "";
      /** @internal */
      _named;
      /** @internal */
      _setName;
      page() {
        return this._page;
      }
      url() {
        return this._url;
      }
      suggestedFilename() {
        return this._name;
      }
      async failure() {
        return await this.ended ?? null;
      }
      async path() {
        const error = await this.ended;
        if (error) throw new Error(`download.path: ${error}`);
        return this._file;
      }
      async saveAs(path) {
        const from = await this.path();
        await mkdir6(dirname5(path), { recursive: true });
        await copyFile2(from, path);
      }
      async createReadStream() {
        return createReadStream(await this.path());
      }
      async delete() {
        await this.ended;
        await rm3(this._file, { force: true });
      }
      /** Stops a download that is still going. `failure()` then says `canceled`. */
      async cancel() {
        await this._stop();
      }
    };
    BrowserContext = class _BrowserContext {
      /** @internal */
      constructor(_browser, _driver, _options) {
        this._browser = _browser;
        this._driver = _driver;
        this._options = _options;
        this._emulation = _BrowserContext.emulation(_options);
        _driver.host = this;
        this.request = new APIRequestContext(() => ({ baseURL: _options.baseURL, extraHTTPHeaders: _options.extraHTTPHeaders, httpCredentials: this._emulation.credentials, ignoreHTTPSErrors: _options.ignoreHTTPSErrors, userAgent: _options.userAgent, proxy: _options.proxy ?? _browser._proxy }), _driver);
      }
      _browser;
      _driver;
      _options;
      clock = new Clock(this);
      request;
      /** @internal */
      _routes = [];
      /** There has been more than one page at a time.
       * @internal */
      _crowded = false;
      /** @internal */
      _ownsBrowser = false;
      /** @internal */
      _socketRoutes = [];
      /** @internal */
      _bindings = /* @__PURE__ */ new Map();
      /** @internal */
      _videos = /* @__PURE__ */ new Map();
      /** @internal */
      _recorders = /* @__PURE__ */ new Set();
      /** @internal */
      _emulation;
      events = new Emitter();
      open = /* @__PURE__ */ new Set();
      byDriver = /* @__PURE__ */ new Map();
      userScripts = [];
      downloads = /* @__PURE__ */ new Map();
      downloadsPath;
      timeout;
      navigationTimeout;
      closed = false;
      /** Errors thrown inside route handlers. The runner turns them into test failures.
       * @internal */
      _reportError = (error) => {
        queueMicrotask(() => {
          throw error;
        });
      };
      tracing = new Tracing(this);
      /** @internal */
      static emulation(options2) {
        return {
          viewport: options2.viewport === void 0 ? { width: 1280, height: 720 } : options2.viewport,
          screen: options2.screen,
          deviceScaleFactor: options2.deviceScaleFactor,
          isMobile: options2.isMobile,
          hasTouch: options2.hasTouch,
          userAgent: options2.userAgent,
          locale: options2.locale ?? "en-US",
          timezoneId: options2.timezoneId,
          javaScriptEnabled: options2.javaScriptEnabled,
          bypassCSP: options2.bypassCSP,
          offline: options2.offline,
          headers: options2.extraHTTPHeaders,
          credentials: options2.httpCredentials ? logins(options2.httpCredentials) : void 0,
          ignoreHTTPSErrors: options2.ignoreHTTPSErrors,
          colorScheme: options2.colorScheme,
          reducedMotion: options2.reducedMotion ?? void 0,
          forcedColors: options2.forcedColors ?? void 0,
          contrast: options2.contrast ?? void 0
        };
      }
      /** The tabs of a browser we joined, exactly as their owner has them.
       * @internal */
      static async joined(browser) {
        const downloadsPath = browser._downloadsPath ? await mkdtemp2(join4(browser._downloadsPath, "bonker-dl-")) : scratch("downloads");
        const options2 = { viewport: null, colorScheme: null };
        const driver = await browser._driver.ownContext({ emulation: { viewport: null, colorScheme: null }, downloadsPath, acceptDownloads: true });
        const context = new _BrowserContext(browser, driver, options2);
        context._emulation = { viewport: null, colorScheme: null };
        context.downloadsPath = downloadsPath;
        context.theirs = true;
        await context._join();
        return context;
      }
      /** @internal */
      async _join() {
        const joining = this.joining = /* @__PURE__ */ new Set();
        await this._driver.join();
        await Promise.all([...joining].map(async (page) => {
          const started = page._start().then(() => true, () => false);
          if (await Promise.race([started, Promise.resolve(false)])) return;
          this.open.delete(page);
          void started.then((awake) => {
            if (awake && !page.isClosed()) {
              this.open.add(page);
              this.events.emit("page", page);
            }
          });
        }));
        this.joining = void 0;
      }
      joining;
      /** @internal */
      static async open(browser, options2, own3 = false) {
        refuse("browser.newContext", gapsOf("Browser", "newContext"), [options2]);
        if (browser._downloadsPath) await mkdir6(browser._downloadsPath, { recursive: true });
        const downloadsPath = browser._downloadsPath ? await mkdtemp2(join4(browser._downloadsPath, "bonker-dl-")) : scratch("downloads");
        const driver = await browser._driver[own3 ? "ownContext" : "newContext"]({ emulation: _BrowserContext.emulation(options2), downloadsPath, acceptDownloads: options2.acceptDownloads !== false, proxy: options2.proxy, login: options2.proxy ?? browser._proxy });
        const context = new _BrowserContext(browser, driver, options2);
        context.downloadsPath = downloadsPath;
        if (options2.recordHar) context._record(options2.recordHar);
        if (options2.serviceWorkers === "block") context.userScripts.push("if (navigator.serviceWorker) navigator.serviceWorker.register = async () => { console.warn('Service Worker registration blocked by Bonker') }");
        if (options2.permissions?.length) await driver.grantPermissions(void 0, options2.permissions);
        if (options2.geolocation) await context.setGeolocation(options2.geolocation);
        if (options2.storageState) {
          const state2 = typeof options2.storageState === "string" ? JSON.parse(await readFile3(options2.storageState, "utf8")) : options2.storageState;
          if (state2.cookies?.length) await driver.setCookies(state2.cookies);
          await context.give(state2.origins ?? []);
        }
        await context.prepare();
        return context;
      }
      async prepare() {
        await this._driver.preparePages?.({ scripts: this.userScripts, binding: this._bindings.size || this._socketRoutes.length ? "__bonkerCall" : void 0, routing: this._routes.length > 0, headers: this._emulation.headers });
      }
      /** @internal */
      _record(options2, page) {
        if (!options2.path) throw new Error("recordHar needs a path to write to");
        this._recorders.add(new HarRecorder(options2, this._options.baseURL, { name: this._browser.browserType().name(), version: this._browser.version() }, page));
        this.request._sent ??= (url2, sending, answer) => {
          for (const recorder of this._recorders) recorder.sent(url2, sending, answer);
        };
      }
      /** @internal */
      async _fromHar(path, { url: url2, notFound = "abort", update, updateContent = "attach", updateMode = "minimal" }, page) {
        if (update) return this._record({ path, content: updateContent, mode: updateMode, urlFilter: url2 }, page);
        const player = await HarPlayer.open(path).catch((error) => {
          throw new Error(`routeFromHAR: ${error.message}`);
        });
        await (page ?? this).route(url2 ?? "**/*", (route, request2) => player.answer(route, request2, notFound));
      }
      /** Answers every page from a recording instead of the network, or makes that recording with `update`. */
      async routeFromHAR(path, options2 = {}) {
        await this._fromHar(path, options2);
      }
      // ---- from the engine
      pageCreated(driver) {
        const page = new Page(driver, this);
        this.open.add(page);
        this.byDriver.set(driver, page);
        page._prepare();
        if (this.open.size > 1 && !this._crowded) {
          this._crowded = true;
          if (this.open.size) void this.syncRoutes();
        }
        if (this.joining) this.joining.add(page);
        else if (driver.openerId || driver.ours !== void 0) {
          queueMicrotask(async () => {
            await page._start().catch(() => {
            });
            if (driver.ours && !driver.openerId) return;
            const opener = [...this.open].find((entry) => entry.driver.targetId === driver.openerId || entry.driver.id === driver.openerId);
            this.events.emit("page", page);
            opener?.events.emit("popup", page);
          });
        }
        return page;
      }
      downloadStarted({ pageDriver, id, url: url2, name }) {
        const page = (pageDriver && this.byDriver.get(pageDriver)) ?? [...this.open][0];
        if (!page) return;
        const main = page.mainFrame();
        if (main._leaving) {
          main._leaving = void 0;
          main._changed();
        }
        const download = new Download(page, url2, join4(this.downloadsPath, id), async () => {
          await this._driver.cancelDownload?.(id);
          this.downloads.get(id)?._end("canceled");
        });
        this.downloads.set(id, download);
        if (name !== void 0) this.downloadNamed(id, name);
      }
      downloadNamed(id, name) {
        const download = this.downloads.get(id);
        if (!download || download._name) return;
        download._name = name;
        download._setName();
        download.page().events.emit("download", download);
      }
      downloadFinished(id, error, path) {
        const download = this.downloads.get(id);
        if (path && download) download._file = path;
        download?._end(error);
      }
      /** @internal */
      _pageClosed(page) {
        this.open.delete(page);
        this.byDriver.delete(page.driver);
      }
      /** @internal */
      _emit(name, payload) {
        this.events.emit(name, payload);
      }
      /** @internal */
      _listenerCount(name) {
        return this.events.listenerCount(name);
      }
      /** @internal */
      get _scripts() {
        return this.userScripts;
      }
      /** @internal */
      async _setClock(script) {
        const known22 = this.userScripts.findIndex((entry) => entry.includes("__bonkerClock.install("));
        if (known22 >= 0) this.userScripts[known22] = script;
        else this.userScripts.push(script);
        await this.prepare();
        await Promise.all(this.pages().map((page) => page._syncScripts()));
      }
      /** What an action gets when nobody chose a limit. @internal */
      _usual = 3e4;
      /** @internal */
      _timeout() {
        return this.timeout ?? this._usual;
      }
      /** @internal */
      _chosen() {
        return Boolean(this.timeout);
      }
      /** @internal */
      _navigationTimeout() {
        return this.navigationTimeout ?? this.timeout ?? 3e4;
      }
      // ---- the context
      browser() {
        return this._browser;
      }
      pages() {
        return [...this.open];
      }
      // ---- what sites keep
      /** Every site a page has been to. */
      visited = /* @__PURE__ */ new Set();
      /** What a site is given the moment a page first gets there, which costs nothing before that. */
      seeds = /* @__PURE__ */ new Map();
      seedScript;
      /** @internal */
      _went(url2) {
        const origin2 = originOf(url2);
        if (!origin2) return;
        this.visited.add(origin2);
        if (this.seeds.delete(origin2)) void this.sow().catch(() => {
        });
      }
      async sow() {
        const before = this.seedScript;
        this.seedScript = this.seeds.size ? `(() => { try { const all = ${JSON.stringify(Object.fromEntries(this.seeds))}; const mine = all[location.origin]; if (!mine || sessionStorage.__bonkerSeeded) return; for (const { name, value } of mine) if (localStorage.getItem(name) === null) localStorage.setItem(name, value); sessionStorage.__bonkerSeeded = '1' } catch {} })()` : void 0;
        const at = before === void 0 ? -1 : this.userScripts.indexOf(before);
        if (at >= 0) this.userScripts[at] = this.seedScript ?? "";
        else if (this.seedScript) this.userScripts.unshift(this.seedScript);
        if (at >= 0 && !this.seedScript) this.seedScript = "";
        await this.prepare();
        await Promise.all(this.pages().map((page) => page._syncScripts()));
      }
      async give(origins) {
        const heavy = origins.filter(({ indexedDB, opfs }) => indexedDB?.length || opfs?.length);
        for (const entry of origins) if (!heavy.includes(entry) && entry.localStorage?.length) this.seeds.set(entry.origin, entry.localStorage);
        if (this.seeds.size) await this.sow();
        for (const { origin: origin2 } of heavy) this.visited.add(origin2);
        await this.backstage(heavy.map(({ origin: origin2 }) => origin2), (page, origin2) => page.evaluate(`(() => {${keep_default}; return __bonkerModule.restore(${JSON.stringify(heavy.find((entry) => entry.origin === origin2))})})()`));
      }
      /** Goes to each site in a tab nobody hears about, where an empty page stands in for the site. */
      async backstage(origins, work) {
        if (!origins.length) return;
        const driver = await this._driver.newPage();
        const page = this.byDriver.get(driver);
        page._backstage = true;
        this.open.delete(page);
        try {
          await page._start();
          await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<html></html>" }));
          for (const origin2 of origins) {
            await page.goto(origin2);
            await work(page, origin2);
          }
        } finally {
          await page.close().catch(() => {
          });
        }
      }
      async storageState({ path, indexedDB = false, opfs = false } = {}) {
        const found = new Map([...this.seeds].map(([origin2, localStorage]) => [origin2, { localStorage }]));
        const collect = `(() => {${keep_default}; return __bonkerModule.collect(${indexedDB}, ${opfs})})()`;
        for (const page of this.pages()) for (const frame of page.frames()) {
          const origin2 = originOf(frame.url());
          if (origin2 && !found.has(origin2)) await within(frame.evaluate(collect), deadline(1e3, 1e3), () => "busy").then((kept) => {
            found.set(origin2, kept);
          }, () => {
          });
        }
        if (!this.theirs) await this.backstage([...this.visited].filter((origin2) => !found.has(origin2)), async (page, origin2) => {
          found.set(origin2, await page.evaluate(collect));
        });
        const origins = [...found].filter(([, kept]) => kept.localStorage.length || kept.indexedDB?.length || kept.opfs?.length).map(([origin2, kept]) => ({ origin: origin2, ...kept }));
        const state2 = { cookies: await this._driver.cookies(), origins };
        if (path) {
          await mkdir6(dirname5(path), { recursive: true });
          await writeFile5(path, JSON.stringify(state2, null, 2));
        }
        return state2;
      }
      /** Forgets who was signed in, everywhere, and starts from this state. Pages that are open see it on their next load. */
      async setStorageState(given2) {
        const state2 = typeof given2 === "string" ? JSON.parse(await readFile3(given2, "utf8")) : given2;
        await this._driver.clearCookies();
        if (state2.cookies?.length) await this._driver.setCookies(state2.cookies);
        const next = new Map((state2.origins ?? []).map((entry) => [entry.origin, entry]));
        if (this.seeds.size) {
          this.seeds.clear();
          await this.sow();
        }
        await this.backstage([.../* @__PURE__ */ new Set([...this.visited, ...next.keys()])], (page, origin2) => page.evaluate(`(() => {${keep_default}; return __bonkerModule.restore(${JSON.stringify(next.get(origin2) ?? {})})})()`));
        for (const origin2 of next.keys()) this.visited.add(origin2);
      }
      /** Only Chromium shows them, so the list is empty in WebKit. */
      serviceWorkers() {
        if (this.theirs) throw new Error("browserContext.serviceWorkers: not in a browser you joined, because watching the person's service workers would keep them from going to sleep");
        return [...this.crew.values()];
      }
      /** The person's own context, in a browser we joined. */
      theirs = false;
      crew = /* @__PURE__ */ new Map();
      serviceWorkerStarted(driver) {
        const worker = new Worker(driver, () => this._timeout());
        this.crew.set(driver, worker);
        this.events.emit("serviceworker", worker);
      }
      serviceWorkerEnded(driver) {
        const worker = this.crew.get(driver);
        this.crew.delete(driver);
        worker?._closed();
      }
      serviceWorkerSaid({ type, text: text3, args, location, worker: driver }) {
        const worker = this.crew.get(driver);
        if (!worker) return;
        if (!this._listenerCount("console") && !worker._heard("console")) {
          for (const arg of args) if (arg.objectId) driver.release(arg.objectId);
          return;
        }
        const message = new ConsoleMessage(null, type, text3, args, location, worker);
        worker._emit("console", message);
        this.events.emit("console", message);
      }
      backgroundPages() {
        return [];
      }
      async newPage() {
        if (this.closed) throw new Error("browserContext.newPage: Target page, context or browser has been closed");
        const driver = await this._driver.newPage();
        const page = this.byDriver.get(driver);
        await page._start();
        if (this._options.recordVideo) {
          const video = new Video(page, this._options.recordVideo);
          this._videos.set(page, video);
          await video._begin();
        }
        this.events.emit("page", page);
        return page;
      }
      on(name, handler) {
        this.events.on(name, handler);
        return this;
      }
      once(name, handler) {
        this.events.once(name, handler);
        return this;
      }
      addListener(name, handler) {
        return this.on(name, handler);
      }
      off(name, handler) {
        this.events.off(name, handler);
        return this;
      }
      removeListener(name, handler) {
        return this.off(name, handler);
      }
      prependListener(name, handler) {
        this.events.prependListener(name, handler);
        return this;
      }
      async removeAllListeners(name, options2) {
        await this.events.removeAllListeners(name, options2);
      }
      async waitForEvent(name, options2 = {}) {
        const { predicate, timeout } = typeof options2 === "function" ? { predicate: options2, timeout: void 0 } : options2;
        const limit = deadline(timeout, this._timeout());
        return new Promise((resolve22, reject) => {
          const timer = limit.end === Infinity ? void 0 : setTimeout(() => {
            this.off(name, handler);
            reject(new Error(`browserContext.waitForEvent: Timeout ${limit.limit}ms exceeded while waiting for event "${name}"`));
          }, limit.left());
          const handler = async (payload) => {
            if (predicate && !await predicate(payload)) return;
            clearTimeout(timer);
            this.off(name, handler);
            resolve22(payload);
          };
          this.on(name, handler);
        });
      }
      setDefaultTimeout(timeout) {
        this.timeout = timeout;
      }
      setDefaultNavigationTimeout(timeout) {
        this.navigationTimeout = timeout;
      }
      async addInitScript(script, arg) {
        this.userScripts.push(await initScript(script, arg));
        await this.prepare();
        await Promise.all(this.pages().map((page) => page._syncScripts()));
      }
      async exposeBinding(name, handler) {
        this._bindings.set(name, handler);
        const before = this.userScripts;
        await Promise.all(this.pages().map((page) => page._bind(name, before)));
        if (!this.pages().length) await Page.prototype._bind.call({ _listenIn: async () => {
        }, _syncScripts: async () => {
        }, frames: () => [] }, name, before);
        await this.prepare();
      }
      async exposeFunction(name, handler) {
        await this.exposeBinding(name, (_source, ...args) => handler(...args));
      }
      async syncRoutes() {
        await this.prepare();
        await Promise.all(this.pages().map((page) => page._syncRouting()));
      }
      async route(match, handler, { times } = {}) {
        this._routes.push(routeEntry(match, handler, times));
        await this.syncRoutes();
      }
      /** Puts the test between every page and its sockets. Counts for documents that load after this. */
      async routeWebSocket(match, handler) {
        this._socketRoutes.push({ match, handler });
        if (!this.userScripts.includes(socketScript)) this.userScripts.push(socketScript);
        await this.prepare();
        await Promise.all(this.pages().map(async (page) => {
          await page._listenIn();
          await page._syncScripts();
        }));
      }
      async unroute(match, handler) {
        for (const entry of [...this._routes]) if (String(entry.match) === String(match) && (!handler || entry.handler === handler)) this._routes.splice(this._routes.indexOf(entry), 1);
        await this.syncRoutes();
      }
      async unrouteAll({ behavior } = {}) {
        const ended = await stopRoutes(this._routes, behavior);
        await ended();
        await this.syncRoutes();
      }
      async cookies(urls) {
        const all = await this._driver.cookies();
        if (!urls) return all;
        const wanted = (Array.isArray(urls) ? urls : [urls]).map((url2) => new URL(url2));
        return all.filter((cookie) => wanted.some((url2) => {
          const domain = cookie.domain.replace(/^\./, "");
          return (url2.hostname === domain || cookie.domain.startsWith(".") && url2.hostname.endsWith(`.${domain}`)) && url2.pathname.startsWith(cookie.path) && (!cookie.secure || url2.protocol === "https:" || url2.hostname === "localhost");
        }));
      }
      async addCookies(cookies2) {
        await this._driver.setCookies(cookies2.map(({ url: url2, ...cookie }) => {
          const from = url2 ? new URL(resolveUrl(this._options.baseURL, url2)) : void 0;
          if (!from && !(cookie.domain && cookie.path)) throw new Error("Cookie should have a url or a domain/path pair");
          return { domain: from?.hostname, path: from ? from.pathname.slice(0, from.pathname.lastIndexOf("/") + 1) || "/" : "/", secure: from?.protocol === "https:", httpOnly: false, expires: -1, sameSite: "Lax", ...cookie };
        }));
      }
      async clearCookies(filter) {
        const all = filter ? await this._driver.cookies() : [];
        await this._driver.clearCookies();
        if (!filter) return;
        const fits2 = (value2, wanted) => wanted === void 0 || (typeof wanted === "string" ? value2 === wanted : wanted.test(value2));
        const kept = all.filter((cookie) => !(fits2(cookie.name, filter.name) && fits2(cookie.domain, filter.domain) && fits2(cookie.path, filter.path)));
        if (kept.length) await this._driver.setCookies(kept);
      }
      async grantPermissions(permissions, options2 = {}) {
        await this._driver.grantPermissions(options2.origin, permissions);
      }
      async clearPermissions() {
        await this._driver.clearPermissions();
      }
      async setGeolocation(position) {
        await this._driver.setGeolocation(position ?? void 0);
        if (this._browser.browserType().name() === "chromium") {
          this.geolocation = position;
          await Promise.all(this.pages().map((page) => page.driver.client.send("Emulation.setGeolocationOverride", position ? { accuracy: 0, ...position } : {})));
        }
      }
      /** @internal */
      geolocation;
      async setExtraHTTPHeaders(headers) {
        this._emulation = { ...this._emulation, headers };
        await this.prepare();
        await Promise.all(this.pages().map((page) => page.setExtraHTTPHeaders({})));
      }
      async setHTTPCredentials(given2) {
        const credentials = given2 ? logins(given2) : void 0;
        this._emulation = { ...this._emulation, credentials };
        await Promise.all(this.pages().map((page) => {
          page._emulation = { ...page._emulation, credentials };
          return page.driver.emulate(page._emulation, ["credentials"]);
        }));
      }
      async setOffline(offline) {
        this._emulation = { ...this._emulation, offline };
        await Promise.all(this.pages().map((page) => page._setOffline(offline)));
      }
      async newCDPSession(target) {
        return new CDPSession(await (target instanceof Page ? target : target._page).driver.session());
      }
      isClosed() {
        return this.closed;
      }
      async close({ reason } = {}) {
        if (this.closed) return;
        this.closed = true;
        if (reason) for (const page of this.open) page._endWith(reason);
        await Promise.all([...[...this._videos.values()].map((video) => video._stop().catch(() => {
        })), ...[...this._recorders].map((recorder) => recorder.save())]);
        await this._driver.close();
        if (this._ownsBrowser) await this._browser._driver.close();
        for (const page of [...this.open]) page.closed();
        for (const download of this.downloads.values()) download._end("canceled");
        this._browser._contextClosed(this);
        this.events.emit("close", this);
        if (this.downloadsPath) await rm3(this.downloadsPath, { recursive: true, force: true });
      }
      async [Symbol.asyncDispose]() {
        await this.close();
      }
    };
  }
});

// dist/chunk-JSSUPZKC.js
init_chunk_NUXUPAHZ();
init_chunk_VARGA2JN();
import { inspect } from "node:util";
import { existsSync as existsSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync2, writeFileSync } from "node:fs";
import { basename as basename2, dirname as dirname6, extname as extname2, join as join5 } from "node:path";
import { crc32 as crc323, deflateSync, inflateSync as inflateSync2 } from "node:zlib";
var devices_default = {
  agents: [
    "Mozilla/5.0 (PlayBook; U; RIM Tablet OS 2.1.0; en-US) AppleWebKit/536.2+ (KHTML like Gecko) Version/26.6 Safari/536.2+",
    "Mozilla/5.0 (BB10; Touch) AppleWebKit/537.10+ (KHTML, like Gecko) Version/26.6 Mobile Safari/537.10+",
    "Mozilla/5.0 (Linux; U; Android 4.3; en-us; SM-N900T Build/JSS15J) AppleWebKit/534.30 (KHTML, like Gecko) Version/26.6 Mobile Safari/534.30",
    "Mozilla/5.0 (Linux; U; Android 4.1; en-us; GT-N7100 Build/JRO03C) AppleWebKit/534.30 (KHTML, like Gecko) Version/26.6 Mobile Safari/534.30",
    "Mozilla/5.0 (Linux; U; Android 4.0; en-us; GT-I9300 Build/IMM76D) AppleWebKit/534.30 (KHTML, like Gecko) Version/26.6 Mobile Safari/534.30",
    "Mozilla/5.0 (Linux; Android 5.0; SM-G900P Build/LRX21T) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 7.0; SM-G950U Build/NRD90M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 8.0.0; SM-G965U Build/R16NW) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; SM-A556B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 8.1.0; SM-T837A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Safari/537.36",
    "Mozilla/5.0 (Linux; Android 10; SM-F956U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 10; SM-F966U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 10; SM-F741U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 10; SM-F761U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/19E241 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 11_0 like Mac OS X) AppleWebKit/604.1.38 (KHTML, like Gecko) Version/26.6 Mobile/15A372 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 10_3_1 like Mac OS X) AppleWebKit/603.1.30 (KHTML, like Gecko) Version/26.6 Mobile/14E304 Safari/602.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/603.1.30 (KHTML, like Gecko) Version/26.6 Mobile/19E241 Safari/602.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 12_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 14_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; U; en-us; KFAPWI Build/JDQ39) AppleWebKit/535.19 (KHTML, like Gecko) Silk/3.13 Safari/535.19 Silk-Accelerated=true",
    "Mozilla/5.0 (Linux; U; Android 4.4.2; en-us; LGMS323 Build/KOT49I.MS32310c) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Windows Phone 10.0; Android 4.2.1; Microsoft; Lumia 550) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36 Edge/14.14263",
    "Mozilla/5.0 (Windows Phone 10.0; Android 4.2.1; Microsoft; Lumia 950) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36 Edge/14.14263",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 10 Build/MOB31T) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Safari/537.36",
    "Mozilla/5.0 (Linux; Android 4.4.2; Nexus 4 Build/KOT49H) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 8.0.0; Nexus 5X Build/OPR4.170623.006) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 7.1.1; Nexus 6 Build/N6F26U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 8.0.0; Nexus 6P Build/OPP3.170518.006) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 7 Build/MOB30X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Safari/537.36",
    "Mozilla/5.0 (compatible; MSIE 10.0; Windows Phone 8.0; Trident/6.0; IEMobile/10.0; ARM; Touch; NOKIA; Lumia 520)",
    "Mozilla/5.0 (MeeGo; NokiaN9) AppleWebKit/534.13 (KHTML, like Gecko) NokiaBrowser/8.5.0 Mobile Safari/534.13",
    "Mozilla/5.0 (Linux; Android 8.0; Pixel 2 Build/OPD3.170816.012) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 8.0.0; Pixel 2 XL Build/OPD1.170816.004) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 9; Pixel 3 Build/PQ1A.181105.017.A1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 10; Pixel 4) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 11; Pixel 4a (5G)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 12; Pixel 6 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 12; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 13; Pixel 7 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 13; Pixel 7a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 9 Pro XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 7.0; Moto G (4)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/%C Safari/537.36 Edg/153.0.8010.12",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:155.0) Gecko/20100101 Firefox/155.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Safari/605.1.15"
  ],
  devices: {
    "Blackberry PlayBook": ["w", 600, 1024, 1, 1, 1, 0, 0, 0],
    "Blackberry PlayBook landscape": ["w", 1024, 600, 1, 1, 1, 0, 0, 0],
    "BlackBerry Z30": ["w", 360, 640, 2, 1, 1, 0, 0, 1],
    "BlackBerry Z30 landscape": ["w", 640, 360, 2, 1, 1, 0, 0, 1],
    "Galaxy Note 3": ["w", 360, 640, 3, 1, 1, 0, 0, 2],
    "Galaxy Note 3 landscape": ["w", 640, 360, 3, 1, 1, 0, 0, 2],
    "Galaxy Note II": ["w", 360, 640, 2, 1, 1, 0, 0, 3],
    "Galaxy Note II landscape": ["w", 640, 360, 2, 1, 1, 0, 0, 3],
    "Galaxy S III": ["w", 360, 640, 2, 1, 1, 0, 0, 4],
    "Galaxy S III landscape": ["w", 640, 360, 2, 1, 1, 0, 0, 4],
    "Galaxy S5": ["c", 360, 640, 3, 1, 1, 0, 0, 5],
    "Galaxy S5 landscape": ["c", 640, 360, 3, 1, 1, 0, 0, 5],
    "Galaxy S8": ["c", 360, 740, 3, 1, 1, 0, 0, 6],
    "Galaxy S8 landscape": ["c", 740, 360, 3, 1, 1, 0, 0, 6],
    "Galaxy S9+": ["c", 320, 658, 4.5, 1, 1, 0, 0, 7],
    "Galaxy S9+ landscape": ["c", 658, 320, 4.5, 1, 1, 0, 0, 7],
    "Galaxy S24": ["c", 360, 780, 3, 1, 1, 0, 0, 8],
    "Galaxy S24 landscape": ["c", 780, 360, 3, 1, 1, 0, 0, 8],
    "Galaxy A55": ["c", 480, 1040, 2.25, 1, 1, 0, 0, 9],
    "Galaxy A55 landscape": ["c", 1040, 480, 2.25, 1, 1, 0, 0, 9],
    "Galaxy Tab S4": ["c", 712, 1138, 2.25, 1, 1, 0, 0, 10],
    "Galaxy Tab S4 landscape": ["c", 1138, 712, 2.25, 1, 1, 0, 0, 10],
    "Galaxy Tab S9": ["c", 640, 1024, 2.5, 1, 1, 0, 0, 11],
    "Galaxy Tab S9 landscape": ["c", 1024, 640, 2.5, 1, 1, 0, 0, 11],
    "Galaxy Z Fold 6": ["c", 928, 1004, 2, 1, 1, 928, 1080, 12],
    "Galaxy Z Fold 6 landscape": ["c", 1028, 876, 2, 1, 1, 1080, 928, 12],
    "Galaxy Z Fold 6 Cover": ["c", 484, 1112, 2, 1, 1, 484, 1188, 12],
    "Galaxy Z Fold 6 Cover landscape": ["c", 1136, 432, 2, 1, 1, 1188, 484, 12],
    "Galaxy Z Fold 7": ["c", 984, 1016, 2, 1, 1, 984, 1092, 13],
    "Galaxy Z Fold 7 landscape": ["c", 1040, 932, 2, 1, 1, 1092, 984, 13],
    "Galaxy Z Fold 7 Cover": ["c", 360, 764, 3, 1, 1, 360, 840, 13],
    "Galaxy Z Fold 7 Cover landscape": ["c", 788, 308, 3, 1, 1, 840, 360, 13],
    "Galaxy Z Flip 6": ["c", 360, 804, 3, 1, 1, 360, 880, 14],
    "Galaxy Z Flip 6 landscape": ["c", 828, 308, 3, 1, 1, 880, 360, 14],
    "Galaxy Z Flip 6 Cover": ["c", 360, 298, 2, 1, 1, 360, 374, 14],
    "Galaxy Z Flip 6 Cover landscape": ["c", 322, 308, 2, 1, 1, 374, 360, 14],
    "Galaxy Z Flip 7": ["c", 360, 764, 3, 1, 1, 360, 840, 15],
    "Galaxy Z Flip 7 landscape": ["c", 788, 308, 3, 1, 1, 840, 360, 15],
    "Galaxy Z Flip 7 Cover": ["c", 474, 448, 2, 1, 1, 474, 524, 15],
    "Galaxy Z Flip 7 Cover landscape": ["c", 472, 422, 2, 1, 1, 524, 474, 15],
    "iPad (gen 5)": ["w", 768, 1024, 2, 1, 1, 0, 0, 16],
    "iPad (gen 5) landscape": ["w", 1024, 768, 2, 1, 1, 0, 0, 16],
    "iPad (gen 6)": ["w", 768, 1024, 2, 1, 1, 0, 0, 16],
    "iPad (gen 6) landscape": ["w", 1024, 768, 2, 1, 1, 0, 0, 16],
    "iPad (gen 7)": ["w", 810, 1080, 2, 1, 1, 0, 0, 16],
    "iPad (gen 7) landscape": ["w", 1080, 810, 2, 1, 1, 0, 0, 16],
    "iPad (gen 11)": ["w", 656, 944, 2.5, 1, 1, 0, 0, 17],
    "iPad (gen 11) landscape": ["w", 944, 656, 2.5, 1, 1, 0, 0, 17],
    "iPad Mini": ["w", 768, 1024, 2, 1, 1, 0, 0, 16],
    "iPad Mini landscape": ["w", 1024, 768, 2, 1, 1, 0, 0, 16],
    "iPad Pro 11": ["w", 834, 1194, 2, 1, 1, 0, 0, 16],
    "iPad Pro 11 landscape": ["w", 1194, 834, 2, 1, 1, 0, 0, 16],
    "iPhone 6": ["w", 375, 667, 2, 1, 1, 0, 0, 18],
    "iPhone 6 landscape": ["w", 667, 375, 2, 1, 1, 0, 0, 18],
    "iPhone 6 Plus": ["w", 414, 736, 3, 1, 1, 0, 0, 18],
    "iPhone 6 Plus landscape": ["w", 736, 414, 3, 1, 1, 0, 0, 18],
    "iPhone 7": ["w", 375, 667, 2, 1, 1, 0, 0, 18],
    "iPhone 7 landscape": ["w", 667, 375, 2, 1, 1, 0, 0, 18],
    "iPhone 7 Plus": ["w", 414, 736, 3, 1, 1, 0, 0, 18],
    "iPhone 7 Plus landscape": ["w", 736, 414, 3, 1, 1, 0, 0, 18],
    "iPhone 8": ["w", 375, 667, 2, 1, 1, 0, 0, 18],
    "iPhone 8 landscape": ["w", 667, 375, 2, 1, 1, 0, 0, 18],
    "iPhone 8 Plus": ["w", 414, 736, 3, 1, 1, 0, 0, 18],
    "iPhone 8 Plus landscape": ["w", 736, 414, 3, 1, 1, 0, 0, 18],
    "iPhone SE": ["w", 320, 568, 2, 1, 1, 0, 0, 19],
    "iPhone SE landscape": ["w", 568, 320, 2, 1, 1, 0, 0, 19],
    "iPhone SE (3rd gen)": ["w", 375, 667, 2, 1, 1, 0, 0, 20],
    "iPhone SE (3rd gen) landscape": ["w", 667, 375, 2, 1, 1, 0, 0, 20],
    "iPhone X": ["w", 375, 812, 3, 1, 1, 0, 0, 18],
    "iPhone X landscape": ["w", 812, 375, 3, 1, 1, 0, 0, 18],
    "iPhone XR": ["w", 414, 896, 3, 1, 1, 0, 0, 21],
    "iPhone XR landscape": ["w", 896, 414, 3, 1, 1, 0, 0, 21],
    "iPhone 11": ["w", 414, 715, 2, 1, 1, 414, 896, 22],
    "iPhone 11 landscape": ["w", 800, 364, 2, 1, 1, 414, 896, 22],
    "iPhone 11 Pro": ["w", 375, 635, 3, 1, 1, 375, 812, 22],
    "iPhone 11 Pro landscape": ["w", 724, 325, 3, 1, 1, 375, 812, 22],
    "iPhone 11 Pro Max": ["w", 414, 715, 3, 1, 1, 414, 896, 22],
    "iPhone 11 Pro Max landscape": ["w", 808, 364, 3, 1, 1, 414, 896, 22],
    "iPhone 12": ["w", 390, 664, 3, 1, 1, 390, 844, 23],
    "iPhone 12 landscape": ["w", 750, 340, 3, 1, 1, 390, 844, 23],
    "iPhone 12 Pro": ["w", 390, 664, 3, 1, 1, 390, 844, 23],
    "iPhone 12 Pro landscape": ["w", 750, 340, 3, 1, 1, 390, 844, 23],
    "iPhone 12 Pro Max": ["w", 428, 746, 3, 1, 1, 428, 926, 23],
    "iPhone 12 Pro Max landscape": ["w", 832, 378, 3, 1, 1, 428, 926, 23],
    "iPhone 12 Mini": ["w", 375, 629, 3, 1, 1, 375, 812, 23],
    "iPhone 12 Mini landscape": ["w", 712, 325, 3, 1, 1, 375, 812, 23],
    "iPhone 13": ["w", 390, 664, 3, 1, 1, 390, 844, 24],
    "iPhone 13 landscape": ["w", 750, 342, 3, 1, 1, 390, 844, 24],
    "iPhone 13 Pro": ["w", 390, 664, 3, 1, 1, 390, 844, 24],
    "iPhone 13 Pro landscape": ["w", 750, 342, 3, 1, 1, 390, 844, 24],
    "iPhone 13 Pro Max": ["w", 428, 746, 3, 1, 1, 428, 926, 24],
    "iPhone 13 Pro Max landscape": ["w", 832, 380, 3, 1, 1, 428, 926, 24],
    "iPhone 13 Mini": ["w", 375, 629, 3, 1, 1, 375, 812, 24],
    "iPhone 13 Mini landscape": ["w", 712, 327, 3, 1, 1, 375, 812, 24],
    "iPhone 14": ["w", 390, 664, 3, 1, 1, 390, 844, 25],
    "iPhone 14 landscape": ["w", 750, 340, 3, 1, 1, 390, 844, 25],
    "iPhone 14 Plus": ["w", 428, 746, 3, 1, 1, 428, 926, 25],
    "iPhone 14 Plus landscape": ["w", 832, 378, 3, 1, 1, 428, 926, 25],
    "iPhone 14 Pro": ["w", 393, 660, 3, 1, 1, 393, 852, 25],
    "iPhone 14 Pro landscape": ["w", 734, 343, 3, 1, 1, 393, 852, 25],
    "iPhone 14 Pro Max": ["w", 430, 740, 3, 1, 1, 430, 932, 25],
    "iPhone 14 Pro Max landscape": ["w", 814, 380, 3, 1, 1, 430, 932, 25],
    "iPhone 15": ["w", 393, 659, 3, 1, 1, 393, 852, 26],
    "iPhone 15 landscape": ["w", 734, 343, 3, 1, 1, 393, 852, 26],
    "iPhone 15 Plus": ["w", 430, 739, 3, 1, 1, 430, 932, 26],
    "iPhone 15 Plus landscape": ["w", 814, 380, 3, 1, 1, 430, 932, 26],
    "iPhone 15 Pro": ["w", 393, 659, 3, 1, 1, 393, 852, 26],
    "iPhone 15 Pro landscape": ["w", 734, 343, 3, 1, 1, 393, 852, 26],
    "iPhone 15 Pro Max": ["w", 430, 739, 3, 1, 1, 430, 932, 26],
    "iPhone 15 Pro Max landscape": ["w", 814, 380, 3, 1, 1, 430, 932, 26],
    "iPhone 16": ["w", 393, 659, 3, 1, 1, 393, 852, 27],
    "iPhone 16 landscape": ["w", 734, 343, 3, 1, 1, 393, 852, 27],
    "iPhone 16 Plus": ["w", 430, 739, 3, 1, 1, 430, 932, 27],
    "iPhone 16 Plus landscape": ["w", 814, 380, 3, 1, 1, 430, 932, 27],
    "iPhone 16 Pro": ["w", 402, 681, 3, 1, 1, 402, 874, 27],
    "iPhone 16 Pro landscape": ["w", 756, 352, 3, 1, 1, 402, 874, 27],
    "iPhone 16 Pro Max": ["w", 440, 763, 3, 1, 1, 440, 956, 27],
    "iPhone 16 Pro Max landscape": ["w", 838, 390, 3, 1, 1, 440, 956, 27],
    "iPhone 16e": ["w", 390, 651, 3, 1, 1, 390, 844, 27],
    "iPhone 16e landscape": ["w", 726, 340, 3, 1, 1, 390, 844, 27],
    "iPhone 17": ["w", 402, 681, 3, 1, 1, 402, 874, 27],
    "iPhone 17 landscape": ["w", 756, 352, 3, 1, 1, 402, 874, 27],
    "iPhone Air": ["w", 420, 719, 3, 1, 1, 420, 912, 27],
    "iPhone Air landscape": ["w", 794, 370, 3, 1, 1, 420, 912, 27],
    "iPhone 17 Pro": ["w", 402, 681, 3, 1, 1, 402, 874, 27],
    "iPhone 17 Pro landscape": ["w", 756, 352, 3, 1, 1, 402, 874, 27],
    "iPhone 17 Pro Max": ["w", 440, 763, 3, 1, 1, 440, 956, 27],
    "iPhone 17 Pro Max landscape": ["w", 838, 390, 3, 1, 1, 440, 956, 27],
    "iPhone 17e": ["w", 390, 651, 3, 1, 1, 390, 844, 27],
    "iPhone 17e landscape": ["w", 726, 340, 3, 1, 1, 390, 844, 27],
    "Kindle Fire HDX": ["w", 800, 1280, 2, 1, 1, 0, 0, 28],
    "Kindle Fire HDX landscape": ["w", 1280, 800, 2, 1, 1, 0, 0, 28],
    "LG Optimus L70": ["c", 384, 640, 1.25, 1, 1, 0, 0, 29],
    "LG Optimus L70 landscape": ["c", 640, 384, 1.25, 1, 1, 0, 0, 29],
    "Microsoft Lumia 550": ["c", 360, 640, 2, 1, 1, 0, 0, 30],
    "Microsoft Lumia 550 landscape": ["c", 640, 360, 2, 1, 1, 0, 0, 30],
    "Microsoft Lumia 950": ["c", 360, 640, 4, 1, 1, 0, 0, 31],
    "Microsoft Lumia 950 landscape": ["c", 640, 360, 4, 1, 1, 0, 0, 31],
    "Nexus 10": ["c", 800, 1280, 2, 1, 1, 0, 0, 32],
    "Nexus 10 landscape": ["c", 1280, 800, 2, 1, 1, 0, 0, 32],
    "Nexus 4": ["c", 384, 640, 2, 1, 1, 0, 0, 33],
    "Nexus 4 landscape": ["c", 640, 384, 2, 1, 1, 0, 0, 33],
    "Nexus 5": ["c", 360, 640, 3, 1, 1, 0, 0, 34],
    "Nexus 5 landscape": ["c", 640, 360, 3, 1, 1, 0, 0, 34],
    "Nexus 5X": ["c", 412, 732, 2.625, 1, 1, 0, 0, 35],
    "Nexus 5X landscape": ["c", 732, 412, 2.625, 1, 1, 0, 0, 35],
    "Nexus 6": ["c", 412, 732, 3.5, 1, 1, 0, 0, 36],
    "Nexus 6 landscape": ["c", 732, 412, 3.5, 1, 1, 0, 0, 36],
    "Nexus 6P": ["c", 412, 732, 3.5, 1, 1, 0, 0, 37],
    "Nexus 6P landscape": ["c", 732, 412, 3.5, 1, 1, 0, 0, 37],
    "Nexus 7": ["c", 600, 960, 2, 1, 1, 0, 0, 38],
    "Nexus 7 landscape": ["c", 960, 600, 2, 1, 1, 0, 0, 38],
    "Nokia Lumia 520": ["c", 320, 533, 1.5, 1, 1, 0, 0, 39],
    "Nokia Lumia 520 landscape": ["c", 533, 320, 1.5, 1, 1, 0, 0, 39],
    "Nokia N9": ["w", 480, 854, 1, 1, 1, 0, 0, 40],
    "Nokia N9 landscape": ["w", 854, 480, 1, 1, 1, 0, 0, 40],
    "Pixel 2": ["c", 411, 731, 2.625, 1, 1, 0, 0, 41],
    "Pixel 2 landscape": ["c", 731, 411, 2.625, 1, 1, 0, 0, 41],
    "Pixel 2 XL": ["c", 411, 823, 3.5, 1, 1, 0, 0, 42],
    "Pixel 2 XL landscape": ["c", 823, 411, 3.5, 1, 1, 0, 0, 42],
    "Pixel 3": ["c", 393, 786, 2.75, 1, 1, 0, 0, 43],
    "Pixel 3 landscape": ["c", 786, 393, 2.75, 1, 1, 0, 0, 43],
    "Pixel 4": ["c", 353, 745, 3, 1, 1, 0, 0, 44],
    "Pixel 4 landscape": ["c", 745, 353, 3, 1, 1, 0, 0, 44],
    "Pixel 4a (5G)": ["c", 412, 765, 2.63, 1, 1, 412, 892, 45],
    "Pixel 4a (5G) landscape": ["c", 840, 312, 2.63, 1, 1, 412, 892, 45],
    "Pixel 5": ["c", 393, 727, 2.75, 1, 1, 393, 851, 46],
    "Pixel 5 landscape": ["c", 802, 293, 2.75, 1, 1, 851, 393, 46],
    "Pixel 6": ["c", 412, 839, 2.625, 1, 1, 412, 915, 47],
    "Pixel 6 landscape": ["c", 863, 360, 2.625, 1, 1, 915, 412, 47],
    "Pixel 6 Pro": ["c", 412, 816, 3.5, 1, 1, 412, 892, 48],
    "Pixel 6 Pro landscape": ["c", 840, 360, 3.5, 1, 1, 892, 412, 48],
    "Pixel 6a": ["c", 412, 839, 2.625, 1, 1, 412, 915, 49],
    "Pixel 6a landscape": ["c", 863, 360, 2.625, 1, 1, 915, 412, 49],
    "Pixel 7": ["c", 412, 839, 2.625, 1, 1, 412, 915, 50],
    "Pixel 7 landscape": ["c", 863, 360, 2.625, 1, 1, 915, 412, 50],
    "Pixel 7 Pro": ["c", 412, 816, 3.5, 1, 1, 412, 892, 51],
    "Pixel 7 Pro landscape": ["c", 840, 360, 3.5, 1, 1, 892, 412, 51],
    "Pixel 7a": ["c", 412, 839, 2.625, 1, 1, 412, 915, 52],
    "Pixel 7a landscape": ["c", 863, 360, 2.625, 1, 1, 915, 412, 52],
    "Pixel 8": ["c", 412, 839, 2.625, 1, 1, 412, 915, 53],
    "Pixel 8 landscape": ["c", 863, 360, 2.625, 1, 1, 915, 412, 53],
    "Pixel 8 Pro": ["c", 448, 921, 3, 1, 1, 448, 997, 54],
    "Pixel 8 Pro landscape": ["c", 945, 396, 3, 1, 1, 997, 448, 54],
    "Pixel 8a": ["c", 412, 839, 2.625, 1, 1, 412, 915, 55],
    "Pixel 8a landscape": ["c", 863, 360, 2.625, 1, 1, 915, 412, 55],
    "Pixel 9": ["c", 360, 732, 3, 1, 1, 360, 808, 56],
    "Pixel 9 landscape": ["c", 756, 308, 3, 1, 1, 808, 360, 56],
    "Pixel 9 Pro": ["c", 427, 876, 3, 1, 1, 427, 952, 57],
    "Pixel 9 Pro landscape": ["c", 900, 375, 3, 1, 1, 952, 427, 57],
    "Pixel 9 Pro XL": ["c", 448, 921, 3, 1, 1, 448, 997, 58],
    "Pixel 9 Pro XL landscape": ["c", 945, 396, 3, 1, 1, 997, 448, 58],
    "Pixel 10": ["c", 360, 732, 3, 1, 1, 360, 808, 59],
    "Pixel 10 landscape": ["c", 756, 308, 3, 1, 1, 808, 360, 59],
    "Pixel 10 Pro": ["c", 427, 876, 3, 1, 1, 427, 952, 60],
    "Pixel 10 Pro landscape": ["c", 900, 375, 3, 1, 1, 952, 427, 60],
    "Pixel 10 Pro XL": ["c", 448, 921, 3, 1, 1, 448, 997, 61],
    "Pixel 10 Pro XL landscape": ["c", 945, 396, 3, 1, 1, 997, 448, 61],
    "Moto G4": ["c", 360, 640, 3, 1, 1, 0, 0, 62],
    "Moto G4 landscape": ["c", 640, 360, 3, 1, 1, 0, 0, 62],
    "Desktop Chrome HiDPI": ["c", 1280, 720, 2, 0, 0, 1792, 1120, 63],
    "Desktop Edge HiDPI": ["c", 1280, 720, 2, 0, 0, 1792, 1120, 64],
    "Desktop Firefox HiDPI": ["f", 1280, 720, 2, 0, 0, 1792, 1120, 65],
    "Desktop Safari": ["w", 1280, 720, 2, 0, 0, 1792, 1120, 66],
    "Desktop Chrome": ["c", 1280, 720, 1, 0, 0, 1920, 1080, 63],
    "Desktop Edge": ["c", 1280, 720, 1, 0, 0, 1920, 1080, 64],
    "Desktop Firefox": ["f", 1280, 720, 1, 0, 0, 1920, 1080, 65]
  }
};
var engines = { c: "chromium", w: "webkit", f: "firefox" };
var devices = {};
for (const [name, [engine, width, height, scale, mobile, touch, screenWidth, screenHeight, agent]] of Object.entries(devices_default.devices)) {
  devices[name] = { userAgent: devices_default.agents[agent].replace("%C", "153.0.8010.12"), viewport: { width, height }, ...screenWidth && { screen: { width: screenWidth, height: screenHeight } }, deviceScaleFactor: scale, isMobile: Boolean(mobile), hasTouch: Boolean(touch), defaultBrowserType: engines[engine] };
}
var state = { expect: { timeout: 5e3 } };
var Asymmetric = class {
  constructor(matches, label) {
    this.matches = matches;
    this.label = label;
  }
  matches;
  label;
  [inspect.custom]() {
    return this.label;
  }
  toString() {
    return this.label;
  }
};
var kind = (value2) => Object.prototype.toString.call(value2);
function equals(a, b, strict = false, subset = false, seen = /* @__PURE__ */ new Map()) {
  if (b instanceof Asymmetric) return b.matches(a);
  if (a instanceof Asymmetric) return a.matches(b);
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (kind(a) !== kind(b)) return false;
  if (seen.get(a) === b) return true;
  seen.set(a, b);
  if (a instanceof Date) return Object.is(a.getTime(), b.getTime());
  if (a instanceof RegExp) return a.source === b.source && a.flags === b.flags;
  if (a instanceof Error) return a.message === b.message && a.name === b.name;
  if (a instanceof Boolean || a instanceof Number || a instanceof String) return Object.is(a.valueOf(), b.valueOf());
  if (strict && a.constructor !== b.constructor && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof URL) return a.href === b.href;
  if (ArrayBuffer.isView(a) || a instanceof ArrayBuffer) return Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
  if (a instanceof Set) {
    if (a.size !== b.size) return false;
    for (const item of a) if (!b.has(item) && ![...b].some((other) => equals(item, other, strict, false, new Map(seen)))) return false;
    return true;
  }
  if (a instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [key, value2] of a) {
      if (b.has(key) ? !equals(value2, b.get(key), strict, false, seen) : ![...b].some(([k, v]) => equals(key, k, strict) && equals(value2, v, strict))) return false;
    }
    return true;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((item, index) => strict && index in a !== index in b ? false : equals(item, b[index], strict, subset, seen));
  }
  const keys2 = (value2) => [...Object.keys(value2), ...Object.getOwnPropertySymbols(value2).filter((symbol) => Object.prototype.propertyIsEnumerable.call(value2, symbol))].filter((key) => strict || value2[key] !== void 0);
  const left = keys2(a);
  const right = keys2(b);
  if (!subset && left.length !== right.length) return false;
  return right.every((key) => (key in a || !strict && b[key] === void 0) && equals(a[key], b[key], strict, subset, seen)) && (subset || left.every((key) => key in b || a[key] === void 0));
}
var pretty = (value2) => typeof value2 === "string" ? value2 : inspect(value2, { depth: 12, sorted: true, compact: false, maxArrayLength: 500, maxStringLength: 5e3, breakLength: 80 });
var show2 = (value2) => typeof value2 === "string" ? `"${value2.length > 2e3 ? `${value2.slice(0, 2e3)}... ${value2.length - 2e3} more characters` : value2.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"` : inspect(value2, { depth: 6, breakLength: 100, compact: 3, maxStringLength: 2e3, maxArrayLength: 100 });
function diff(expected, received) {
  const left = pretty(expected).split("\n");
  const right = pretty(received).split("\n");
  if (left.length < 2 && right.length < 2) return;
  if (left.length * right.length > 4e6) return;
  const table2 = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
  for (let i2 = left.length - 1; i2 >= 0; i2--) for (let j2 = right.length - 1; j2 >= 0; j2--) table2[i2][j2] = left[i2] === right[j2] ? table2[i2 + 1][j2 + 1] + 1 : Math.max(table2[i2 + 1][j2], table2[i2][j2 + 1]);
  const lines = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) {
      lines.push(`  ${left[i++]}`);
      j++;
    } else if (j >= right.length || i < left.length && table2[i + 1][j] >= table2[i][j + 1]) lines.push(`- ${left[i++]}`);
    else lines.push(`+ ${right[j++]}`);
  }
  const near = lines.map((_, index) => lines.slice(Math.max(0, index - 3), index + 4).some((line) => !line.startsWith("  ")));
  const kept = [];
  lines.forEach((line, index) => {
    if (near[index]) kept.push(line);
    else if (kept.at(-1) !== "  \u2026") kept.push("  \u2026");
  });
  return `- Expected
+ Received

${kept.join("\n")}`;
}
function decodePng(file) {
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 4;
  const parts = [];
  while (at < file.length) {
    const size = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + size);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const known3 = { 0: 1, 2: 3, 4: 2, 6: 4 }[body[9]];
      if (body[8] !== 8 || !known3 || body[12]) throw new Error("Only plain 8-bit PNG files can be compared");
      channels = known3;
    } else if (type === "IDAT") parts.push(body);
    at += size + 12;
  }
  const raw = inflateSync2(Buffer.concat(parts));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4);
  let before = new Uint8Array(stride);
  let line = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1);
    const filter = raw[from];
    for (let i = 0; i < stride; i++) {
      const value2 = raw[from + 1 + i];
      const a = i >= channels ? line[i - channels] : 0;
      const b = before[i];
      const c = i >= channels ? before[i - channels] : 0;
      let guess = 0;
      if (filter === 1) guess = a;
      else if (filter === 2) guess = b;
      else if (filter === 3) guess = a + b >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = value2 + guess;
    }
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      const i = x * channels;
      if (channels >= 3) {
        out[to] = line[i];
        out[to + 1] = line[i + 1];
        out[to + 2] = line[i + 2];
        out[to + 3] = channels === 4 ? line[i + 3] : 255;
      } else {
        out[to] = out[to + 1] = out[to + 2] = line[i];
        out[to + 3] = channels === 2 ? line[i + 1] : 255;
      }
    }
    ;
    [before, line] = [line, before];
  }
  return { width, height, data: out };
}
function encodePng({ width, height, data }) {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(type, 4, "latin1");
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc323(Buffer.concat([head.subarray(4), body])) >>> 0);
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}
function distance(a, b, i) {
  const over = (value2, alpha) => 255 + (value2 - 255) * (alpha / 255);
  const r = over(a[i], a[i + 3]) - over(b[i], b[i + 3]);
  const g = over(a[i + 1], a[i + 3]) - over(b[i + 1], b[i + 3]);
  const u = over(a[i + 2], a[i + 3]) - over(b[i + 2], b[i + 3]);
  const y = r * 0.29889531 + g * 0.58662247 + u * 0.11448223;
  const k = r * 0.59597799 - g * 0.2741761 - u * 0.32180189;
  const q = r * 0.21147017 - g * 0.52261711 + u * 0.31114694;
  return 0.5053 * y * y + 0.299 * k * k + 0.1957 * q * q;
}
function comparePng(expected, actual, { threshold = 0.2, maxDiffPixels, maxDiffPixelRatio } = {}) {
  if (expected.width !== actual.width || expected.height !== actual.height) return { pass: false, count: -1, reason: `Expected an image ${expected.width}px by ${expected.height}px, received ${actual.width}px by ${actual.height}px.` };
  const limit = 35215 * threshold * threshold;
  const out = new Uint8Array(expected.data.length);
  let count = 0;
  for (let i = 0; i < out.length; i += 4) {
    const same = expected.data[i] === actual.data[i] && expected.data[i + 1] === actual.data[i + 1] && expected.data[i + 2] === actual.data[i + 2] && expected.data[i + 3] === actual.data[i + 3];
    if (!same && distance(expected.data, actual.data, i) > limit) {
      count++;
      out.set([255, 0, 0, 255], i);
    } else {
      const gray = 255 - (255 - (actual.data[i] * 0.3 + actual.data[i + 1] * 0.59 + actual.data[i + 2] * 0.11)) * 0.1;
      out.set([gray, gray, gray, 255], i);
    }
  }
  const total = expected.width * expected.height;
  const allowed = Math.min(maxDiffPixels ?? Infinity, maxDiffPixelRatio === void 0 ? Infinity : maxDiffPixelRatio * total);
  const pass = count <= (allowed === Infinity ? 0 : allowed);
  return { pass, count, reason: `${count} pixels (ratio ${(count / total).toFixed(2)} of all image pixels) are different.`, diff: { width: expected.width, height: expected.height, data: out } };
}
var clean = (name) => name.replace(/[\x00-\x2C\x2E-\x2F\x3A-\x40\x5B-\x60\x7B-\x7F]+/g, "-");
function place(args, extension) {
  const { info } = state;
  if (!info) throw new Error("Snapshots can only be compared inside a test");
  const named = typeof args[0] === "string" || Array.isArray(args[0]);
  const options2 = (named ? args[1] : args[0]) ?? {};
  const given2 = named ? args[0] : options2.name;
  const count = info._snapshotCount = (info._snapshotCount ?? 0) + 1;
  const parts = given2 === void 0 ? [`${clean(info.titlePath.slice(1).join(" "))}-${count}${extension}`] : Array.isArray(given2) ? given2 : [given2];
  const last = parts.at(-1);
  const ext = extname2(last) || extension;
  return { options: options2, path: info.snapshotPath(...parts.slice(0, -1), `${basename2(last, extname2(last))}${ext}`), info };
}
function store(path, data) {
  mkdirSync2(dirname6(path), { recursive: true });
  writeFileSync(path, data);
}
async function matchScreenshot(target, args, isNot, timeout) {
  if (state.expect.ignoreSnapshots) return { pass: !isNot, message: () => "" };
  const { options: options2, path, info } = place(args, ".png");
  const settings = { animations: "disabled", caret: "hide", scale: "css", compact: true, ...state.expect.toHaveScreenshot, ...options2 };
  delete settings.path;
  if (settings.stylePath) settings.style = [settings.stylePath].flat().map((file) => readFileSync2(file, "utf8")).join("\n");
  const end = performance.now() + (timeout || 5e3);
  const shoot = () => target.screenshot(settings);
  let before;
  let picture = await shoot();
  const saved = existsSync2(path) ? readFileSync2(path) : void 0;
  const judge = (data) => saved ? comparePng(decodePng(saved), decodePng(data), settings) : void 0;
  let verdict = judge(picture);
  while (!verdict?.pass) {
    if (before && Buffer.compare(before, picture) === 0) break;
    if (performance.now() > end) return { pass: isNot, message: () => `Timeout ${timeout}ms exceeded: the page never held still for two pictures in a row` };
    before = picture;
    await sleep(30);
    picture = await shoot();
    verdict = judge(picture);
  }
  if (!saved || (info._updateSnapshots === "all" || info._updateSnapshots === "changed" && !verdict.pass)) {
    if (info._updateSnapshots === "none") return { pass: isNot, message: () => `A snapshot doesn't exist at ${path}.` };
    store(path, picture);
    if (!saved && info._updateSnapshots === "missing") {
      info._softErrors.push(new Error(`A snapshot doesn't exist at ${path}, writing actual.`));
    }
    return { pass: !isNot, message: () => "" };
  }
  if (!verdict.pass && !isNot) {
    const name = basename2(path, extname2(path));
    for (const [kind2, data] of [["expected", saved], ["actual", picture], ["diff", verdict.diff && encodePng(verdict.diff)]]) if (data) {
      const file = info.outputPath(`${name}-${kind2}.png`);
      store(file, data);
      info.attachments.push({ name: `${name}-${kind2}.png`, path: file, contentType: "image/png" });
    }
  }
  return { pass: verdict.pass, message: () => `expect(${target instanceof Locator ? "locator" : "page"})${isNot ? ".not" : ""}.toHaveScreenshot(expected) failed

${verdict.reason}

Expected: ${path}` };
}
function matchSnapshot(received, args, isNot) {
  if (state.expect.ignoreSnapshots) return { pass: !isNot, message: () => "" };
  const image = Buffer.isBuffer(received) && received.toString("latin1", 1, 4) === "PNG";
  const { options: options2, path, info } = place(args, image ? ".png" : ".txt");
  const data = Buffer.from(received);
  if (!existsSync2(path) || info._updateSnapshots === "all") {
    if (info._updateSnapshots === "none") return { pass: isNot, message: () => `A snapshot doesn't exist at ${path}.` };
    const missing2 = !existsSync2(path);
    store(path, data);
    if (missing2 && info._updateSnapshots === "missing") info._softErrors.push(new Error(`A snapshot doesn't exist at ${path}, writing actual.`));
    return { pass: !isNot, message: () => "" };
  }
  const saved = readFileSync2(path);
  const verdict = image ? comparePng(decodePng(saved), decodePng(data), { ...state.expect.toMatchSnapshot, ...options2 }) : { pass: saved.equals(data), reason: diff(saved.toString(), data.toString()) ?? `Expected: ${saved}
Received: ${data}` };
  if (!verdict.pass && info._updateSnapshots === "changed") {
    store(path, data);
    return { pass: !isNot, message: () => "" };
  }
  return { pass: verdict.pass, message: () => `expect(value)${isNot ? ".not" : ""}.toMatchSnapshot(expected) failed

${verdict.reason}

Expected: ${path}` };
}
var value = (raw) => {
  const text3 = raw.trim();
  const pattern2 = /^\/(.*)\/$/.exec(text3);
  if (pattern2) return new RegExp(pattern2[1]);
  if (/^".*"$/s.test(text3)) {
    try {
      return JSON.parse(text3);
    } catch {
      return text3.slice(1, -1);
    }
  }
  return text3.replace(/^'(.*)'$/s, "$1");
};
function parseAria(source) {
  const lines = source.split("\n").filter((line) => line.trim());
  const root = { role: "fragment", states: /* @__PURE__ */ new Map(), children: [] };
  const stack = [{ indent: -1, node: root }];
  for (const line of lines) {
    const match = /^(\s*)- (.*)$/.exec(line);
    if (!match) continue;
    const indent = match[1].length;
    while (stack.at(-1).indent >= indent) stack.pop();
    let body = match[2].trim();
    if (/^'.*':?$/.test(body)) body = body.replace(/^'(.*)'(:?)$/, "$1$2");
    const head = /^([\w-]+)(?:\s+("(?:[^"\\]|\\.)*"|\/(?:[^/\\]|\\.)*\/))?((?:\s*\[[^\]]*\])*)\s*(?::\s*(.*))?$/s.exec(body);
    if (!head) continue;
    const node = { role: head[1], states: /* @__PURE__ */ new Map(), children: [] };
    if (head[2]) node.name = value(head[2]);
    for (const mark of head[3].matchAll(/\[([\w-]+)(?:=([^\]]*))?\]/g)) if (!["ref", "box", "focused", "cursor"].includes(mark[1])) node.states.set(mark[1], mark[2] ?? "true");
    if (head[4]) node.text = value(head[4]);
    if (node.role === "text") {
      node.name = node.text;
      node.text = void 0;
    }
    stack.at(-1).node.children.push(node);
    stack.push({ indent, node });
  }
  return root.children;
}
var said = (actual, wanted) => wanted === void 0 || (wanted instanceof RegExp ? wanted.test(String(actual ?? "")) : String(actual ?? "").replace(/\s+/g, " ").trim() === wanted.replace(/\s+/g, " ").trim());
var words = (node) => [node.role === "text" ? node.name : node.text, ...node.children.map(words)].filter(Boolean).join(" ");
function fits(actual, wanted) {
  if (actual.role !== wanted.role || !said(actual.name, wanted.name)) return false;
  for (const [key, mark] of wanted.states) if ((actual.states.get(key) ?? "false") !== mark) return false;
  if (wanted.text !== void 0 && !said(words(actual), wanted.text) && !said(actual.text, wanted.text) && !said(actual.name, wanted.text)) return false;
  return contains(actual.children.length ? actual.children : actual.text !== void 0 ? [{ role: "text", name: actual.text, states: /* @__PURE__ */ new Map(), children: [] }] : [], wanted.children);
}
var contains = (actual, wanted) => {
  let at = 0;
  for (const node of actual) if (at < wanted.length && fits(node, wanted[at])) at++;
  return at === wanted.length;
};
var anywhere = (actual, wanted) => contains(actual, wanted) || actual.some((node) => anywhere(node.children, wanted));
async function matchAria(target, expected, isNot, timeout) {
  const end = performance.now() + timeout;
  const wanted = parseAria(expected);
  let outline = "";
  for (; ; ) {
    outline = await target.ariaSnapshot({ timeout: timeout || 1 }).catch(() => "");
    const pass = anywhere(parseAria(outline), wanted);
    if (pass !== isNot || performance.now() >= end) return { pass, message: () => `expect(${target instanceof Locator ? "locator" : "page"})${isNot ? ".not" : ""}.toMatchAriaSnapshot(expected) failed

${diff(expected.trim(), outline) ?? outline}` };
    await sleep(50);
  }
}
var ExpectError = class extends Error {
  matcherResult;
};
var hint = (name, isNot, subject = "received", argument = "expected") => `expect(${subject})${isNot ? ".not" : ""}.${name}(${argument})`;
var report = (title, expected, received, isNot, label = "Expected") => {
  const lines = isNot ? void 0 : diff(expected, received);
  return `${title}

${lines ?? `${label}: ${isNot ? "not " : ""}${show2(expected)}
Received: ${show2(received)}`}`;
};
var compare = (name, symbol, test2) => function(received, expected) {
  if (typeof received !== "number" && typeof received !== "bigint") return { pass: this.isNot, message: () => `${hint(name, this.isNot)}

Matcher error: received value must be a number or bigint

Received: ${show2(received)}` };
  return { pass: test2(received, expected), message: () => `${hint(name, this.isNot)}

Expected: ${this.isNot ? "not " : ""}${symbol} ${show2(expected)}
Received: ${symbol.replace(/./g, " ")} ${show2(received)}` };
};
var simple = (name, test2) => function(received) {
  return { pass: test2(received), message: () => `${hint(name, this.isNot, "received", "")}

Received: ${show2(received)}` };
};
var plain = {
  toBe(received, expected) {
    return { pass: Object.is(received, expected), message: () => `${report(`${hint("toBe", this.isNot)} // Object.is equality`, expected, received, this.isNot)}${!this.isNot && equals(received, expected) ? '\n\nIf it should pass with deep equality, replace "toBe" with "toStrictEqual"' : ""}` };
  },
  toEqual(received, expected) {
    return { pass: equals(received, expected), message: () => report(`${hint("toEqual", this.isNot)} // deep equality`, expected, received, this.isNot) };
  },
  toStrictEqual(received, expected) {
    return { pass: equals(received, expected, true), message: () => report(`${hint("toStrictEqual", this.isNot)} // deep equality`, expected, received, this.isNot) };
  },
  toMatchObject(received, expected) {
    return { pass: equals(received, expected, false, true), message: () => report(hint("toMatchObject", this.isNot), expected, received, this.isNot) };
  },
  toBeGreaterThan: compare("toBeGreaterThan", ">", (a, b) => a > b),
  toBeGreaterThanOrEqual: compare("toBeGreaterThanOrEqual", ">=", (a, b) => a >= b),
  toBeLessThan: compare("toBeLessThan", "<", (a, b) => a < b),
  toBeLessThanOrEqual: compare("toBeLessThanOrEqual", "<=", (a, b) => a <= b),
  toBeTruthy: simple("toBeTruthy", Boolean),
  toBeFalsy: simple("toBeFalsy", (value2) => !value2),
  toBeNull: simple("toBeNull", (value2) => value2 === null),
  toBeUndefined: simple("toBeUndefined", (value2) => value2 === void 0),
  toBeDefined: simple("toBeDefined", (value2) => value2 !== void 0),
  toBeNaN: simple("toBeNaN", Number.isNaN),
  toBeInstanceOf(received, expected) {
    return { pass: received instanceof expected, message: () => `${hint("toBeInstanceOf", this.isNot)}

Expected constructor: ${expected?.name}
Received value: ${show2(received)}` };
  },
  toBeCloseTo(received, expected, digits = 2) {
    const distance2 = Math.abs(expected - received);
    const pass = received === Infinity && expected === Infinity || received === -Infinity && expected === -Infinity || distance2 < 10 ** -digits / 2;
    return { pass, message: () => `${hint("toBeCloseTo", this.isNot, "received", "expected, precision")}

Expected: ${this.isNot ? "not " : ""}${show2(expected)}
Received: ${show2(received)}

Expected precision:    ${digits}
Expected difference: < ${10 ** -digits / 2}
Received difference:   ${distance2}` };
  },
  toContain(received, expected) {
    const pass = typeof received === "string" ? received.includes(String(expected)) : [...received ?? []].some((item) => Object.is(item, expected) || item === expected);
    return { pass, message: () => `${hint("toContain", this.isNot)} // indexOf

Expected ${typeof received === "string" ? "substring" : "value"}: ${this.isNot ? "not " : ""}${show2(expected)}
Received ${typeof received === "string" ? "string" : "array"}: ${show2(received)}` };
  },
  toContainEqual(received, expected) {
    return { pass: [...received ?? []].some((item) => equals(item, expected)), message: () => `${hint("toContainEqual", this.isNot)} // deep equality

Expected value: ${this.isNot ? "not " : ""}${show2(expected)}
Received array: ${show2(received)}` };
  },
  toHaveLength(received, expected) {
    return { pass: received?.length === expected, message: () => `${hint("toHaveLength", this.isNot)}

Expected length: ${this.isNot ? "not " : ""}${expected}
Received length: ${received?.length}
Received ${Array.isArray(received) ? "array" : typeof received}: ${show2(received)}` };
  },
  toHaveProperty(received, path, ...rest) {
    const keys2 = Array.isArray(path) ? path : String(path).split(/[.[\]]+/).filter(Boolean);
    let value2 = received;
    let found = true;
    for (const key of keys2) {
      if (value2 === null || value2 === void 0 || !(key in Object(value2))) {
        found = false;
        break;
      }
      value2 = value2[key];
    }
    return { pass: found && (!rest.length || equals(value2, rest[0])), message: () => `${hint("toHaveProperty", this.isNot, "received", "path, value")}

Expected path: ${this.isNot ? "not " : ""}${show2(path)}${rest.length ? `
Expected value: ${show2(rest[0])}` : ""}
Received value: ${found ? show2(value2) : show2(received)}` };
  },
  toMatch(received, expected) {
    if (typeof received !== "string") return { pass: this.isNot, message: () => `${hint("toMatch", this.isNot)}

Matcher error: received value must be a string

Received: ${show2(received)}` };
    return { pass: typeof expected === "string" ? received.includes(expected) : new RegExp(expected.source, expected.flags.replace(/[gy]/g, "")).test(received), message: () => `${hint("toMatch", this.isNot)}

Expected ${typeof expected === "string" ? "substring" : "pattern"}: ${this.isNot ? "not " : ""}${show2(expected)}
Received string: ${show2(received)}` };
  },
  toThrow(received, expected) {
    let thrown;
    let threw = false;
    if (typeof received === "function") {
      try {
        received();
      } catch (error) {
        threw = true;
        thrown = error;
      }
    } else {
      threw = true;
      thrown = received;
    }
    const message = thrown?.message ?? String(thrown);
    const pass = threw && (expected === void 0 || (typeof expected === "string" ? message.includes(expected) : isRegExp(expected) ? expected.test(message) : typeof expected === "function" ? thrown instanceof expected : expected instanceof Asymmetric ? expected.matches(thrown) : message === expected.message));
    return { pass, message: () => `${hint("toThrow", this.isNot)}

${expected === void 0 ? "" : `Expected: ${this.isNot ? "not " : ""}${show2(typeof expected === "function" ? expected.name : expected)}
`}${threw ? `Received message: ${show2(message)}` : "Received function did not throw"}` };
  },
  toMatchSnapshot(received, ...args) {
    return matchSnapshot(received, args, this.isNot);
  }
};
plain.toThrowError = plain.toThrow;
var words2 = { visible: "visible", hidden: "hidden", attached: "attached", detached: "detached", enabled: "enabled", disabled: "disabled", editable: "editable", readonly: "readonly", checked: "checked", unchecked: "unchecked", indeterminate: "indeterminate", focused: "focused", empty: "empty", inViewport: "in viewport" };
var pattern = (value2) => isRegExp(value2) ? { source: value2.source, flags: value2.flags } : typeof value2 === "string" ? value2 : Array.isArray(value2) ? value2.map(pattern) : String(value2);
var timeoutOf = (meta, options2) => options2?.timeout ?? meta.config.timeout ?? state.expect.timeout;
async function onLocator(meta, locator, name, query2, options2, expected) {
  if (!(locator instanceof Locator)) throw new Error(`${name} can be only used with Locator object`);
  const timeout = timeoutOf(meta, options2);
  let answer;
  try {
    answer = await locator._expect({ ...query2, isNot: meta.isNot }, timeout);
  } catch (error) {
    if (error.message !== "hung") throw error;
    answer = { failed: "timeout", log: "the page did not answer" };
  }
  if (answer.done) return { pass: !meta.isNot, message: () => "" };
  const last = answer.last;
  const absent = !meta.isNot && answer.failed === "timeout" && !answer.log && (last?.missing || last?.received === 0 && query2.kind === "count");
  const near = absent && timeout >= 1e3 ? await locator._nearest() : "";
  return {
    pass: meta.isNot,
    message: () => {
      const lines = [`expect(locator)${meta.isNot ? ".not" : ""}.${name}(${expected === void 0 ? "" : "expected"}) failed`, "", `Locator: ${locator}`];
      if (answer.failed === "strict" || answer.failed === "error") lines.push(`Expected: ${meta.isNot ? "not " : ""}${expected === void 0 ? words2[query2.kind] ?? query2.kind : show2(expected)}`, "", `Error: ${String(answer.log).replace("%LOCATOR%", String(locator))}`);
      else {
        const received = last?.missing || !last ? "<element(s) not found>" : last.received;
        const difference = !meta.isNot && expected !== void 0 && !last?.missing && typeof expected === typeof received ? diff(expected, received) : void 0;
        if (difference) lines.push(difference);
        else lines.push(`Expected: ${meta.isNot ? "not " : ""}${expected === void 0 ? words2[query2.kind] ?? query2.kind : show2(expected)}`, `Received: ${typeof received === "string" && (expected === void 0 || last?.missing) ? received : show2(received)}`);
        lines.push(`Timeout: ${timeout}ms`, "", "Call log:", `  - Expect "${name}" with timeout ${timeout}ms`, `  - waiting for ${locator}`);
        if (answer.log) lines.push(...answer.log.split("\n").map((line) => `  - ${line}`));
        if (near) lines.push("", near);
      }
      return lines.join("\n");
    }
  };
}
var flag = (name, kind2, opposite) => function(locator, options2) {
  const flipped = opposite && options2?.[opposite.option] === false;
  return onLocator(this, locator, name, { kind: flipped ? opposite.kind : kind2 }, options2, void 0);
};
var web = {
  toBeVisible: flag("toBeVisible", "visible", { option: "visible", kind: "hidden" }),
  toBeHidden: flag("toBeHidden", "hidden"),
  toBeAttached: flag("toBeAttached", "attached", { option: "attached", kind: "detached" }),
  toBeEnabled: flag("toBeEnabled", "enabled", { option: "enabled", kind: "disabled" }),
  toBeDisabled: flag("toBeDisabled", "disabled"),
  toBeEditable: flag("toBeEditable", "editable", { option: "editable", kind: "readonly" }),
  toBeFocused: flag("toBeFocused", "focused"),
  toBeEmpty: flag("toBeEmpty", "empty"),
  toBeChecked(locator, options2) {
    return onLocator(this, locator, "toBeChecked", { kind: options2?.indeterminate ? "indeterminate" : options2?.checked === false ? "unchecked" : "checked" }, options2, void 0);
  },
  toBeInViewport(locator, options2) {
    return onLocator(this, locator, "toBeInViewport", { kind: "inViewport", ratio: options2?.ratio }, options2, void 0);
  },
  toHaveText(locator, expected, options2) {
    return onLocator(this, locator, "toHaveText", { kind: "text", expected: pattern(expected), ignoreCase: options2?.ignoreCase, useInnerText: options2?.useInnerText }, options2, expected);
  },
  toContainText(locator, expected, options2) {
    return onLocator(this, locator, "toContainText", { kind: "containText", expected: pattern(expected), ignoreCase: options2?.ignoreCase, useInnerText: options2?.useInnerText }, options2, expected);
  },
  toHaveCount(locator, expected, options2) {
    return onLocator(this, locator, "toHaveCount", { kind: "count", expected }, options2, expected);
  },
  toHaveAttribute(locator, attribute, expected, options2) {
    const bare = expected === void 0 || typeof expected === "object" && !isRegExp(expected);
    if (bare) options2 = expected;
    return onLocator(this, locator, "toHaveAttribute", { kind: "attribute", attribute, expected: bare ? void 0 : pattern(expected), ignoreCase: options2?.ignoreCase }, options2, bare ? `attribute ${attribute}` : expected);
  },
  toHaveClass(locator, expected, options2) {
    return onLocator(this, locator, "toHaveClass", { kind: "class", expected: pattern(expected) }, options2, expected);
  },
  toContainClass(locator, expected, options2) {
    return onLocator(this, locator, "toContainClass", { kind: "containClass", expected }, options2, expected);
  },
  toHaveCSS(locator, attribute, expected, options2) {
    return onLocator(this, locator, "toHaveCSS", { kind: "css", attribute, expected: pattern(expected), pseudo: options2?.pseudo }, options2, expected);
  },
  toHaveId(locator, expected, options2) {
    return onLocator(this, locator, "toHaveId", { kind: "id", expected: pattern(expected) }, options2, expected);
  },
  toHaveValue(locator, expected, options2) {
    return onLocator(this, locator, "toHaveValue", { kind: "value", expected: pattern(expected) }, options2, expected);
  },
  toHaveValues(locator, expected, options2) {
    return onLocator(this, locator, "toHaveValues", { kind: "values", expected: pattern(expected) }, options2, expected);
  },
  toHaveJSProperty(locator, attribute, expected, options2) {
    return onLocator(this, locator, "toHaveJSProperty", { kind: "property", attribute, expected: expected === void 0 ? { $b: "u" } : expected }, options2, expected);
  },
  toHaveRole(locator, expected, options2) {
    return onLocator(this, locator, "toHaveRole", { kind: "role", expected }, options2, expected);
  },
  toHaveAccessibleName(locator, expected, options2) {
    return onLocator(this, locator, "toHaveAccessibleName", { kind: "accessibleName", expected: pattern(expected), ignoreCase: options2?.ignoreCase }, options2, expected);
  },
  toHaveAccessibleDescription(locator, expected, options2) {
    return onLocator(this, locator, "toHaveAccessibleDescription", { kind: "accessibleDescription", expected: pattern(expected), ignoreCase: options2?.ignoreCase }, options2, expected);
  },
  toHaveAccessibleErrorMessage(locator, expected, options2) {
    return onLocator(this, locator, "toHaveAccessibleErrorMessage", { kind: "accessibleError", expected: pattern(expected), ignoreCase: options2?.ignoreCase }, options2, expected);
  },
  async toHaveURL(page, expected, options2) {
    const timeout = timeoutOf(this, options2);
    const base = page._baseURL();
    const wanted = typeof expected === "string" ? resolveUrl(base, expected) : expected;
    if (this.isNot) await page.mainFrame()._arrived();
    const test2 = () => typeof expected === "string" ? options2?.ignoreCase ? page.url().toLowerCase() === wanted.toLowerCase() || urlMatches(base, page.url(), expected) : page.url() === wanted || urlMatches(base, page.url(), expected) : urlMatches(base, page.url(), options2?.ignoreCase && isRegExp(expected) ? new RegExp(expected.source, `${expected.flags.replace("i", "")}i`) : expected);
    const pass = await page.mainFrame()._until(() => test2() !== this.isNot, deadline(Math.max(1, timeout), 0), () => "late").then(() => !this.isNot, (error) => {
      if (error.message !== "late") throw error;
      return this.isNot;
    });
    return { pass, message: () => `expect(page)${this.isNot ? ".not" : ""}.toHaveURL(expected) failed

Expected: ${this.isNot ? "not " : ""}${show2(typeof expected === "string" ? wanted : expected)}
Received: ${show2(page.url())}
Timeout: ${timeout}ms` };
  },
  async toHaveTitle(page, expected, options2) {
    const timeout = timeoutOf(this, options2);
    if (this.isNot) await page.mainFrame()._arrived();
    const answer = await page.mainFrame()._ask("expect", [], () => [{ kind: "title", expected: pattern(expected), isNot: this.isNot, timeout: timeout || 1e-3 }], { now: true });
    return { pass: answer.done ? !this.isNot : this.isNot, message: () => `expect(page)${this.isNot ? ".not" : ""}.toHaveTitle(expected) failed

Expected: ${this.isNot ? "not " : ""}${show2(expected)}
Received: ${show2(answer.last?.received)}
Timeout: ${timeout}ms` };
  },
  async toBeOK(response) {
    return { pass: response.ok(), message: () => `expect(response)${this.isNot ? ".not" : ""}.toBeOK() failed

Received: ${response.status()} ${response.statusText()} from ${response.url()}` };
  },
  async toHaveScreenshot(target, ...args) {
    return matchScreenshot(target, args, this.isNot, timeoutOf(this, args.at(-1)));
  },
  async toMatchAriaSnapshot(target, expected, options2) {
    return matchAria(target, expected, this.isNot, timeoutOf(this, options2));
  },
  async toPass(fn, options2) {
    const outer = state.expect.toPass ?? {};
    const timeout = options2?.timeout ?? outer.timeout ?? 0;
    const intervals = options2?.intervals ?? outer.intervals ?? quick;
    const start2 = performance.now();
    for (let turn = 0; ; turn++) {
      let failure;
      const before = state.info?._softErrors.length;
      try {
        await fn();
      } catch (error) {
        failure = error;
      }
      if (Boolean(failure) === this.isNot) return { pass: !this.isNot, message: () => "" };
      const wait = intervals[Math.min(turn, intervals.length - 1)];
      if (timeout > 0 && performance.now() + wait - start2 >= timeout) return { pass: this.isNot, message: () => `${failure?.message ?? "Expected the block to throw"}

Call log:
  - Timeout ${timeout}ms exceeded while waiting on the predicate` };
      if (before !== void 0 && state.info) state.info._softErrors.length = before;
      await sleep(wait);
    }
  }
};
var quick = [10, 20, 40, 60, 100];
var custom = {};
function settle(result, meta, trace) {
  if (result.pass !== meta.isNot) return;
  const text3 = result.message();
  const error = new ExpectError(meta.config.message ? `${meta.config.message}

${text3}` : text3);
  error.stack = `Error: ${error.message}
${(trace.stack ?? "").split("\n").filter((line) => line.startsWith("    at ")).join("\n")}`;
  if (meta.config.soft && state.info) {
    state.info._softErrors.push(error);
    return error;
  }
  throw error;
}
function matchers(received, config, isNot, poll) {
  const invoke = (name) => {
    const matcher = custom[name] ?? web[name] ?? plain[name];
    if (!matcher) return void 0;
    const meta = { isNot, name, config };
    return function call(...args) {
      const trace = new Error();
      Error.captureStackTrace(trace, call);
      if (!custom[name]) {
        const kind2 = received instanceof Locator ? "LocatorAssertions" : received instanceof Page ? "PageAssertions" : "GenericAssertions";
        refuse(`expect.${name}`, gapsOf(kind2, name), args);
      }
      if (poll) {
        const step2 = state.info?._startStep(`Expect "${isNot ? "not " : ""}poll ${name}"`, "expect");
        const work = () => pollFor(received, name, matcher, args, meta, poll, trace);
        return step2 ? step2.run(work).then((soft) => step2(soft), (error) => {
          step2(error);
          throw error;
        }) : work();
      }
      const self = custom[name] ? { ...meta, promise: "", timeout: config.timeout ?? state.expect.timeout, equals, utils: { printExpected: show2, printReceived: show2, matcherHint: (hinted) => hint(hinted, isNot), stringify: show2, diff } } : meta;
      const step = state.info?._startStep(`Expect "${isNot ? "not " : ""}${name}"`, "expect");
      try {
        const work = () => matcher.call(self, received, ...args);
        const result = step ? step.run(work) : work();
        if (result && typeof result.then === "function") return result.then((value2) => {
          const soft2 = settle(value2, meta, trace);
          step?.(soft2);
        }).catch((error) => {
          step?.(error);
          throw error;
        });
        const soft = settle(result, meta, trace);
        step?.(soft);
      } catch (error) {
        step?.(error);
        throw error;
      }
    };
  };
  return new Proxy({}, {
    get(_target, name) {
      if (typeof name !== "string" || name === "then") return void 0;
      if (name === "not") return matchers(received, config, !isNot, poll);
      if (name === "resolves" || name === "rejects") {
        return new Proxy({}, { get: (_t, inner) => {
          const wrap3 = (flip, matcher) => async (...args) => {
            let value2;
            const promise = typeof received === "function" ? received() : received;
            if (name === "resolves") {
              try {
                value2 = await promise;
              } catch (error) {
                throw new ExpectError(`expect(received).resolves.${matcher}()

Received promise rejected instead of resolved
Rejected to value: ${show2(error)}`);
              }
            } else {
              try {
                value2 = await promise;
              } catch (error) {
                return matchers(error, config, flip)[matcher](...args);
              }
              throw new ExpectError(`expect(received).rejects.${matcher}()

Received promise resolved instead of rejected
Resolved to value: ${show2(value2)}`);
            }
            return matchers(value2, config, flip)[matcher](...args);
          };
          return inner === "not" ? new Proxy({}, { get: (_x, last) => wrap3(!isNot, last) }) : wrap3(isNot, inner);
        } });
      }
      const found = invoke(name);
      if (!found) throw new Error(`expect: Property '${name}' not found.`);
      return found;
    }
  });
}
async function pollFor(fn, name, matcher, args, meta, { timeout, intervals }, trace) {
  const outer = state.expect.poll ?? {};
  const limit = timeout ?? outer.timeout ?? meta.config.timeout ?? state.expect.timeout;
  const waits = intervals ?? outer.intervals ?? quick;
  const start2 = performance.now();
  for (let turn = 0; ; turn++) {
    let result;
    let failure;
    try {
      result = await matcher.call({ ...meta, equals, utils: {} }, await fn(), ...args);
    } catch (error) {
      failure = error;
    }
    if (failure) throw failure;
    if (result.pass !== meta.isNot) return;
    const wait = waits[Math.min(turn, waits.length - 1)];
    if (limit > 0 && performance.now() + wait - start2 >= limit) {
      const message = result.message();
      return settle({ pass: meta.isNot, message: () => `${message}

Call Log:
- Timeout ${limit}ms exceeded while waiting on the predicate` }, meta, trace);
    }
    await sleep(wait);
  }
}
var asymmetric = (isNot) => ({
  anything: () => new Asymmetric((value2) => (value2 !== null && value2 !== void 0) !== isNot, "Anything"),
  any: (type) => new Asymmetric((value2) => (type === String ? typeof value2 === "string" || value2 instanceof String : type === Number ? typeof value2 === "number" || value2 instanceof Number : type === Boolean ? typeof value2 === "boolean" : type === Function ? typeof value2 === "function" : type === Object ? typeof value2 === "object" : type === BigInt ? typeof value2 === "bigint" : type === Symbol ? typeof value2 === "symbol" : value2 instanceof type) !== isNot, `Any<${type.name}>`),
  objectContaining: (sample) => new Asymmetric((value2) => (value2 !== null && typeof value2 === "object" && Object.entries(sample).every(([key, wanted]) => key in value2 && equals(value2[key], wanted))) !== isNot, `${isNot ? "Not" : ""}ObjectContaining ${show2(sample)}`),
  arrayContaining: (sample) => new Asymmetric((value2) => (Array.isArray(value2) && sample.every((wanted) => value2.some((item) => equals(item, wanted)))) !== isNot, `${isNot ? "Not" : ""}ArrayContaining ${show2(sample)}`),
  arrayOf: (sample) => new Asymmetric((value2) => (Array.isArray(value2) && value2.every((item) => equals(item, sample))) !== isNot, `ArrayOf ${show2(sample)}`),
  stringContaining: (sample) => new Asymmetric((value2) => (typeof value2 === "string" && value2.includes(sample)) !== isNot, `${isNot ? "Not" : ""}StringContaining ${show2(sample)}`),
  stringMatching: (sample) => new Asymmetric((value2) => (typeof value2 === "string" && new RegExp(sample).test(value2)) !== isNot, `${isNot ? "Not" : ""}StringMatching ${show2(sample)}`),
  closeTo: (sample, digits = 2) => new Asymmetric((value2) => (typeof value2 === "number" && (value2 === sample || Math.abs(value2 - sample) < 10 ** -digits / 2)) !== isNot, `CloseTo ${sample}`)
});
var messageOf = (message) => typeof message === "string" ? message : message?.message;
function create(base) {
  const expect2 = (received, message) => matchers(received, { ...base, message: messageOf(message) ?? base.message }, false);
  return Object.assign(expect2, asymmetric(false), {
    not: asymmetric(true),
    soft: (received, message) => matchers(received, { ...base, soft: true, message: messageOf(message) ?? base.message }, false),
    poll: (fn, options2 = {}) => matchers(fn, { ...base, message: messageOf(options2) ?? base.message }, false, typeof options2 === "string" ? {} : options2),
    extend: (more) => {
      Object.assign(custom, more);
      return create(base);
    },
    configure: (more) => create({ ...base, ...more }),
    getState: () => ({ currentTestName: state.info?.title }),
    ...Object.fromEntries(["setState", "assertions", "hasAssertions"].map((name) => [name, () => {
      throw new Error(`expect.${name} comes from Jest. Neither Playwright nor Bonker has it`);
    }]))
  });
}
var expect = create({});

// dist/chunk-6FUEC24W.js
init_chunk_NUXUPAHZ();
init_chunk_6XEKRNGT();
init_chunk_UIIZUMK4();
init_chunk_VARGA2JN();
import { createServer } from "node:net";
import { mkdir as mkdir7, writeFile as writeFile6 } from "node:fs/promises";
import { dirname as dirname7, resolve as resolve2 } from "node:path";
import { spawn as spawn3 } from "node:child_process";
import { existsSync as existsSync3, readdirSync as readdirSync2 } from "node:fs";
import { homedir } from "node:os";
import { join as join6 } from "node:path";
var ProtocolError = class extends Error {
  constructor(method, message) {
    super(`${method}: ${message}`);
    this.method = method;
    this.name = "ProtocolError";
  }
  method;
};
var live = /* @__PURE__ */ new Set();
var endAll = () => {
  for (const pipe of live) endTree(pipe.process, true);
};
function watchForTheEnd() {
  if (watching) return;
  watching = true;
  process.prependListener("exit", endAll);
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) {
    process.on(signal, () => {
      if (process.listenerCount(signal) === 1) process.exit(code);
    });
  }
}
var watching = false;
var Pipe = class {
  process;
  out;
  chunks = [];
  nextId = 0;
  pending = /* @__PURE__ */ new Map();
  onmessage = () => {
  };
  onclose = () => {
  };
  closed = false;
  /** Settles once the process is gone. */
  exited;
  stderr = "";
  silent;
  constructor(command, args, env) {
    watchForTheEnd();
    this.process = spawn3(command, args, { ...ownTree, stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], env });
    if (!windows) this.silent = setTimeout(() => endWithUs(this.process), 1e3).unref();
    live.add(this);
    this.out = this.process.stdio[3];
    const input = this.process.stdio[4];
    input.on("data", (data) => this.read(data));
    this.out.on("error", () => {
    });
    input.on("error", () => {
    });
    this.process.stderr.on("data", (data) => {
      this.stderr = (this.stderr + data).slice(-4e3);
    });
    this.exited = new Promise((resolve22) => {
      const end = () => {
        clearTimeout(this.silent);
        live.delete(this);
        this.end();
        resolve22();
      };
      this.process.once("exit", end);
      this.process.once("error", (error) => {
        this.stderr += error.message;
        end();
      });
    });
  }
  read(data) {
    if (this.silent) {
      clearTimeout(this.silent);
      this.silent = void 0;
    }
    let start2 = 0;
    let end;
    while ((end = data.indexOf(0, start2)) !== -1) {
      let text3;
      if (this.chunks.length) {
        this.chunks.push(data.subarray(start2, end));
        text3 = Buffer.concat(this.chunks).toString();
        this.chunks = [];
      } else text3 = data.toString("utf8", start2, end);
      start2 = end + 1;
      const message = JSON.parse(text3);
      const pending = message.id === void 0 ? void 0 : this.pending.get(message.id);
      if (!pending) this.onmessage(message);
      else {
        this.pending.delete(message.id);
        if (message.error) pending.reject(new ProtocolError(pending.method, message.error.message));
        else {
          pending.now?.(message.result);
          pending.resolve(message.result);
        }
      }
    }
    if (start2 < data.length) this.chunks.push(data.subarray(start2));
  }
  /** `now` runs before the next message is read. A promise would run after it, and miss the events that follow the answer. */
  send(method, params2 = {}, extra = {}, owner, now2) {
    if (this.closed) return Promise.reject(new ProtocolError(method, this.closeReason()));
    const id = ++this.nextId;
    const promise = new Promise((resolve22, reject) => this.pending.set(id, { resolve: resolve22, reject, method, owner, now: now2 }));
    this.out.write(JSON.stringify({ id, method, params: params2, ...extra }) + "\0");
    return promise;
  }
  /** A closed tab never answers what it was asked, so its open commands fail here. */
  abandon(owner) {
    for (const [id, pending] of this.pending) if (pending.owner === owner) {
      this.pending.delete(id);
      pending.reject(new ProtocolError(pending.method, "Target page, context or browser has been closed"));
    }
  }
  closeReason() {
    const detail = this.stderr.trim().split("\n").slice(-6).join("\n");
    return `Target page, context or browser has been closed${detail ? `
${detail}` : ""}`;
  }
  end() {
    if (this.closed) return;
    this.closed = true;
    const reason = this.closeReason();
    for (const { reject, method } of this.pending.values()) reject(new ProtocolError(method, reason));
    this.pending.clear();
    this.onclose();
  }
  /** Ends the browser and its helpers. Browsers keep no state we need, so there is nothing to flush. */
  kill() {
    endTree(this.process);
    return this.exited;
  }
};
var Hub = class {
  handlers = /* @__PURE__ */ new Map();
  on(name, handler) {
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, set = /* @__PURE__ */ new Set());
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }
  emit(name, params2) {
    const set = this.handlers.get(name);
    if (set) for (const handler of [...set]) handler(params2);
  }
};
var table = {
  Backspace: "deleteBackward",
  Enter: "insertNewline",
  NumpadEnter: "insertNewline",
  Escape: "cancelOperation",
  ArrowUp: "moveUp",
  ArrowDown: "moveDown",
  ArrowLeft: "moveLeft",
  ArrowRight: "moveRight",
  F5: "complete",
  Delete: "deleteForward",
  Home: "scrollToBeginningOfDocument",
  End: "scrollToEndOfDocument",
  PageUp: "scrollPageUp",
  PageDown: "scrollPageDown",
  "Shift+Backspace": "deleteBackward",
  "Shift+Enter": "insertNewline",
  "Shift+NumpadEnter": "insertNewline",
  "Shift+Escape": "cancelOperation",
  "Shift+ArrowUp": "moveUpAndModifySelection",
  "Shift+ArrowDown": "moveDownAndModifySelection",
  "Shift+ArrowLeft": "moveLeftAndModifySelection",
  "Shift+ArrowRight": "moveRightAndModifySelection",
  "Shift+F5": "complete",
  "Shift+Delete": "deleteForward",
  "Shift+Home": "moveToBeginningOfDocumentAndModifySelection",
  "Shift+End": "moveToEndOfDocumentAndModifySelection",
  "Shift+PageUp": "pageUpAndModifySelection",
  "Shift+PageDown": "pageDownAndModifySelection",
  "Shift+Numpad5": "delete",
  "Control+Tab": "selectNextKeyView",
  "Control+Enter": "insertLineBreak",
  "Control+NumpadEnter": "insertLineBreak",
  "Control+Quote": "insertSingleQuoteIgnoringSubstitution",
  "Control+KeyA": "moveToBeginningOfParagraph",
  "Control+KeyB": "moveBackward",
  "Control+KeyD": "deleteForward",
  "Control+KeyE": "moveToEndOfParagraph",
  "Control+KeyF": "moveForward",
  "Control+KeyH": "deleteBackward",
  "Control+KeyK": "deleteToEndOfParagraph",
  "Control+KeyL": "centerSelectionInVisibleArea",
  "Control+KeyN": "moveDown",
  "Control+KeyO": "insertNewlineIgnoringFieldEditor moveBackward",
  "Control+KeyP": "moveUp",
  "Control+KeyT": "transpose",
  "Control+KeyV": "pageDown",
  "Control+KeyY": "yank",
  "Control+Backspace": "deleteBackwardByDecomposingPreviousCharacter",
  "Control+ArrowUp": "scrollPageUp",
  "Control+ArrowDown": "scrollPageDown",
  "Control+ArrowLeft": "moveToLeftEndOfLine",
  "Control+ArrowRight": "moveToRightEndOfLine",
  "Shift+Control+Enter": "insertLineBreak",
  "Shift+Control+NumpadEnter": "insertLineBreak",
  "Shift+Control+Tab": "selectPreviousKeyView",
  "Shift+Control+Quote": "insertDoubleQuoteIgnoringSubstitution",
  "Shift+Control+KeyA": "moveToBeginningOfParagraphAndModifySelection",
  "Shift+Control+KeyB": "moveBackwardAndModifySelection",
  "Shift+Control+KeyE": "moveToEndOfParagraphAndModifySelection",
  "Shift+Control+KeyF": "moveForwardAndModifySelection",
  "Shift+Control+KeyN": "moveDownAndModifySelection",
  "Shift+Control+KeyP": "moveUpAndModifySelection",
  "Shift+Control+KeyV": "pageDownAndModifySelection",
  "Shift+Control+Backspace": "deleteBackwardByDecomposingPreviousCharacter",
  "Shift+Control+ArrowUp": "scrollPageUp",
  "Shift+Control+ArrowDown": "scrollPageDown",
  "Shift+Control+ArrowLeft": "moveToLeftEndOfLineAndModifySelection",
  "Shift+Control+ArrowRight": "moveToRightEndOfLineAndModifySelection",
  "Alt+Backspace": "deleteWordBackward",
  "Alt+Enter": "insertNewlineIgnoringFieldEditor",
  "Alt+NumpadEnter": "insertNewlineIgnoringFieldEditor",
  "Alt+Escape": "complete",
  "Alt+ArrowUp": "moveBackward moveToBeginningOfParagraph",
  "Alt+ArrowDown": "moveForward moveToEndOfParagraph",
  "Alt+ArrowLeft": "moveWordLeft",
  "Alt+ArrowRight": "moveWordRight",
  "Alt+Delete": "deleteWordForward",
  "Alt+PageUp": "pageUp",
  "Alt+PageDown": "pageDown",
  "Shift+Alt+Backspace": "deleteWordBackward",
  "Shift+Alt+Enter": "insertNewlineIgnoringFieldEditor",
  "Shift+Alt+NumpadEnter": "insertNewlineIgnoringFieldEditor",
  "Shift+Alt+Escape": "complete",
  "Shift+Alt+ArrowUp": "moveParagraphBackwardAndModifySelection",
  "Shift+Alt+ArrowDown": "moveParagraphForwardAndModifySelection",
  "Shift+Alt+ArrowLeft": "moveWordLeftAndModifySelection",
  "Shift+Alt+ArrowRight": "moveWordRightAndModifySelection",
  "Shift+Alt+Delete": "deleteWordForward",
  "Shift+Alt+PageUp": "pageUp",
  "Shift+Alt+PageDown": "pageDown",
  "Control+Alt+KeyB": "moveWordBackward",
  "Control+Alt+KeyF": "moveWordForward",
  "Control+Alt+Backspace": "deleteWordBackward",
  "Shift+Control+Alt+KeyB": "moveWordBackwardAndModifySelection",
  "Shift+Control+Alt+KeyF": "moveWordForwardAndModifySelection",
  "Shift+Control+Alt+Backspace": "deleteWordBackward",
  "Meta+NumpadSubtract": "cancel",
  "Meta+Backspace": "deleteToBeginningOfLine",
  "Meta+ArrowUp": "moveToBeginningOfDocument",
  "Meta+ArrowDown": "moveToEndOfDocument",
  "Meta+ArrowLeft": "moveToLeftEndOfLine",
  "Meta+ArrowRight": "moveToRightEndOfLine",
  "Shift+Meta+NumpadSubtract": "cancel",
  "Shift+Meta+Backspace": "deleteToBeginningOfLine",
  "Shift+Meta+ArrowUp": "moveToBeginningOfDocumentAndModifySelection",
  "Shift+Meta+ArrowDown": "moveToEndOfDocumentAndModifySelection",
  "Shift+Meta+ArrowLeft": "moveToLeftEndOfLineAndModifySelection",
  "Shift+Meta+ArrowRight": "moveToRightEndOfLineAndModifySelection",
  "Meta+KeyA": "selectAll",
  "Meta+KeyC": "copy",
  "Meta+KeyX": "cut",
  "Meta+KeyV": "paste",
  "Meta+KeyZ": "undo",
  "Shift+Meta+KeyZ": "redo"
};
function macCommands(code, modifiers) {
  if (process.platform !== "darwin") return [];
  const held = [[8, "Shift"], [2, "Control"], [1, "Alt"], [4, "Meta"]];
  return table[[...held.filter(([bit]) => modifiers & bit).map(([, name]) => name), code].join("+")]?.split(" ") ?? [];
}
var ownWorld = "__bonker";
var Session = class extends Hub {
  constructor(pipe, id) {
    super();
    this.pipe = pipe;
    this.id = id;
  }
  pipe;
  id;
  detached = false;
  onclose = () => {
  };
  send(method, params2 = {}, now2) {
    if (this.detached) return Promise.reject(new ProtocolError(method, "Target page, context or browser has been closed"));
    return this.pipe.send(method, params2, this.id ? { sessionId: this.id } : {}, this.id, now2);
  }
  /** Ids are only unique within a session, so outside the page's own one they carry its name. */
  mark(id) {
    return this.guest ? `${this.id}|${id}` : id;
  }
  own(remote) {
    return this.guest && remote.objectId ? { ...remote, objectId: this.mark(remote.objectId) } : remote;
  }
  /** Set for a frame that lives in another process than its page. */
  guest = false;
  /** Fire and forget, for settings whose failure only means the page is gone. */
  post(method, params2 = {}) {
    this.send(method, params2).catch(() => {
    });
  }
};
var ChromiumBrowser = class _ChromiumBrowser {
  /** `borrowed` is a browser somebody else started: it stays open when we leave, and its tabs stay as they are. */
  constructor(pipe, borrowed = false) {
    this.pipe = pipe;
    this.borrowed = borrowed;
    this.root = new Session(pipe);
    pipe.onclose = () => this.onclose();
    pipe.onmessage = (message) => {
      const session = message.sessionId ? this.sessions.get(message.sessionId) : this.root;
      session?.emit(message.method, message.params);
    };
    this.root.on("Target.attachedToTarget", (event) => this.attached(event));
    this.root.on("Target.detachedFromTarget", ({ sessionId }) => this.detached(sessionId));
    this.root.on("Browser.downloadWillBegin", (event) => {
      const page = [...this.pages.values()].find((entry) => entry.hasFrame(event.frameId));
      const context = page?.context ?? this.own ?? [...this.contexts.values()][0];
      context?.host.downloadStarted({ pageDriver: page, id: event.guid, url: event.url, name: event.suggestedFilename });
    });
    this.root.on("Browser.downloadProgress", (event) => {
      if (event.state === "inProgress") return;
      for (const context of [...this.contexts.values(), ...this.own ? [this.own] : []]) context.host.downloadFinished(event.guid, event.state === "canceled" ? "canceled" : void 0, this.borrowed && context === this.own ? event.filePath : void 0);
    });
  }
  pipe;
  borrowed;
  version = "";
  onclose = () => {
  };
  root;
  sessions = /* @__PURE__ */ new Map();
  contexts = /* @__PURE__ */ new Map();
  pages = /* @__PURE__ */ new Map();
  targets = /* @__PURE__ */ new Map();
  /** The context that was there before us, and its id once it is known. */
  own;
  ownId;
  static async open(pipe, borrowed = false) {
    const browser = new _ChromiumBrowser(pipe, borrowed);
    const [{ product }] = await Promise.all([browser.root.send("Browser.getVersion"), borrowed ? void 0 : browser.watch()]);
    browser.version = String(product).split("/")[1] ?? product;
    browser.headed = !/headless/i.test(product);
    return browser;
  }
  headed = false;
  watch() {
    return this.root.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  }
  async ownContext(options2) {
    const [{ defaultBrowserContextId, browserContextIds }, { targetInfos }] = await Promise.all([this.root.send("Target.getBrowserContexts"), this.root.send("Target.getTargets")]);
    this.ownId = defaultBrowserContextId ?? targetInfos.find(({ type, browserContextId }) => type === "page" && !browserContextIds.includes(browserContextId))?.browserContextId;
    this.own = new ChromiumContext(this, void 0, options2);
    this.root.post("Browser.setDownloadBehavior", this.borrowed ? { behavior: "default", eventsEnabled: true } : { behavior: options2.acceptDownloads ? "allowAndName" : "deny", downloadPath: options2.downloadsPath, eventsEnabled: true });
    return this.own;
  }
  /** Tabs that sleep to save memory never answer, so nobody waits for them. */
  async join() {
    await this.watch();
    await Promise.all([...this.pages.values()].filter(({ context }) => context === this.own).map((page) => Promise.race([page.ready.catch(() => {
    }), new Promise((resolve22) => {
      setTimeout(resolve22, 5e3).unref();
    })])));
  }
  attached({ sessionId, targetInfo, waitingForDebugger }) {
    if (targetInfo.type === "browser" || this.pages.has(targetInfo.targetId)) return;
    const session = new Session(this.pipe, sessionId);
    this.sessions.set(sessionId, session);
    const context = this.contexts.get(targetInfo.browserContextId) ?? (this.own && (this.ownId ?? targetInfo.browserContextId) === targetInfo.browserContextId ? this.own : void 0);
    if (targetInfo.type === "service_worker" && context && !context.borrowed) {
      const worker = new ChromiumWorker(session, targetInfo.url, waitingForDebugger, (message) => context.host.serviceWorkerSaid(message));
      session.onclose = () => context.host.serviceWorkerEnded(worker);
      context.host.serviceWorkerStarted(worker);
      worker.start();
      return;
    }
    if (targetInfo.type !== "page" || !context || targetInfo.url.startsWith("devtools://")) {
      const running = waitingForDebugger ? session.send("Runtime.runIfWaitingForDebugger").catch(() => {
      }) : Promise.resolve();
      void running.then(() => this.root.post("Target.detachFromTarget", { sessionId }));
      return;
    }
    const page = new ChromiumPage(this, context, session, targetInfo.targetId, targetInfo.openerId);
    this.pages.set(targetInfo.targetId, page);
    this.targets.set(sessionId, targetInfo.targetId);
    page.host = context.host.pageCreated(page);
    page.start();
  }
  detached(sessionId) {
    const session = this.sessions.get(sessionId);
    this.sessions.delete(sessionId);
    if (session) {
      session.detached = true;
      this.pipe.abandon(sessionId);
      session.onclose();
    }
    const targetId = this.targets.get(sessionId);
    if (!targetId) return;
    this.targets.delete(sessionId);
    const page = this.pages.get(targetId);
    this.pages.delete(targetId);
    page?.host.closed();
  }
  addSession(id) {
    const session = new Session(this.pipe, id);
    this.sessions.set(id, session);
    return session;
  }
  dropSession(id) {
    this.sessions.delete(id);
  }
  page(targetId) {
    return this.pages.get(targetId);
  }
  send(method, params2 = {}) {
    return this.root.send(method, params2);
  }
  async newContext(options2) {
    const { browserContextId } = await this.root.send("Target.createBrowserContext", {
      disposeOnDetach: true,
      ...options2.proxy && { proxyServer: options2.proxy.server, proxyBypassList: ["<-loopback>", options2.proxy.bypass].filter(Boolean).join(",") }
    });
    const context = new ChromiumContext(this, browserContextId, options2);
    this.contexts.set(browserContextId, context);
    this.root.post("Browser.setDownloadBehavior", { behavior: options2.acceptDownloads ? "allowAndName" : "deny", browserContextId, downloadPath: options2.downloadsPath, eventsEnabled: true });
    return context;
  }
  forget(id) {
    if (id) this.contexts.delete(id);
  }
  /** Every message of a session made here is the caller's. */
  raw(sessionId) {
    const session = this.addSession(sessionId);
    const raw = {
      send: (method, params2) => session.send(method, params2),
      onevent: () => {
      },
      onclose: () => {
      },
      detach: async () => {
        await this.root.send("Target.detachFromTarget", { sessionId }).catch(() => {
        });
        this.dropSession(sessionId);
      }
    };
    session.emit = (name, params2) => raw.onevent(name, params2);
    session.onclose = () => raw.onclose();
    return raw;
  }
  async session() {
    return this.raw((await this.root.send("Target.attachToBrowserTarget")).sessionId);
  }
  async close() {
    if (this.borrowed) await Promise.all([...this.contexts.values()].map((context) => context.close()));
    else if (this.own) await Promise.race([this.root.send("Browser.close").then(() => new Promise((resolve22) => {
      const { onclose } = this;
      this.onclose = () => {
        onclose();
        resolve22();
      };
    })).catch(() => {
    }), new Promise((resolve22) => {
      setTimeout(resolve22, 5e3).unref();
    })]);
    await this.pipe.kill();
  }
  kill() {
    void this.pipe.kill();
  }
};
var permissionNames = {
  geolocation: "geolocation",
  midi: "midi",
  notifications: "notifications",
  camera: "videoCapture",
  microphone: "audioCapture",
  "background-sync": "backgroundSync",
  "ambient-light-sensor": "sensors",
  accelerometer: "sensors",
  gyroscope: "sensors",
  magnetometer: "sensors",
  "clipboard-read": "clipboardReadWrite",
  "clipboard-write": "clipboardSanitizedWrite",
  "payment-handler": "paymentHandler",
  "midi-sysex": "midiSysex",
  "storage-access": "storageAccess",
  "local-fonts": "localFonts",
  "local-network-access": "localNetworkAccess"
};
var ChromiumContext = class {
  /** Without an id it is the context the browser came with. */
  constructor(browser, id, options2) {
    this.browser = browser;
    this.id = id;
    this.options = options2;
  }
  browser;
  id;
  options;
  host;
  /** True when the tabs in here belong to a person. */
  get borrowed() {
    return this.browser.borrowed && !this.id;
  }
  join() {
    return this.browser.join();
  }
  async newPage() {
    const { targetId } = await this.browser.send("Target.createTarget", { url: "about:blank", browserContextId: this.id });
    const page = this.browser.page(targetId);
    page.ours = true;
    if (this.borrowed) await page.use();
    await page.ready;
    return page;
  }
  async cookies() {
    const { cookies: cookies2 } = await this.browser.send("Storage.getCookies", { browserContextId: this.id });
    return cookies2.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
      expires: cookie.session ? -1 : cookie.expires,
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite ?? "Lax"
    }));
  }
  async setCookies(cookies2) {
    await this.browser.send("Storage.setCookies", { cookies: cookies2.map(({ expires, ...rest }) => expires === -1 || expires === void 0 ? rest : { ...rest, expires }), browserContextId: this.id });
  }
  async clearCookies() {
    await this.browser.send("Storage.clearCookies", { browserContextId: this.id });
  }
  async grantPermissions(origin2, permissions) {
    const mapped = permissions.map((name) => {
      if (!permissionNames[name]) throw new Error(`Unknown permission: ${name}`);
      return permissionNames[name];
    });
    await this.browser.send("Browser.grantPermissions", { origin: origin2, browserContextId: this.id, permissions: mapped });
  }
  async cancelDownload(guid) {
    await this.browser.send("Browser.cancelDownload", { guid, browserContextId: this.id });
  }
  async clearPermissions() {
    await this.browser.send("Browser.resetPermissions", { browserContextId: this.id });
  }
  async setGeolocation() {
  }
  async close() {
    if (!this.id) return;
    this.browser.forget(this.id);
    await this.browser.send("Target.disposeBrowserContext", { browserContextId: this.id }).catch(() => {
    });
  }
};
var remembered = /* @__PURE__ */ new Set(["script", "stylesheet", "image", "font", "texttrack", "manifest", "prefetch", "other"]);
var abortReasons = {
  aborted: "Aborted",
  accessdenied: "AccessDenied",
  addressunreachable: "AddressUnreachable",
  blockedbyclient: "BlockedByClient",
  blockedbyresponse: "BlockedByResponse",
  connectionaborted: "ConnectionAborted",
  connectionclosed: "ConnectionClosed",
  connectionfailed: "ConnectionFailed",
  connectionrefused: "ConnectionRefused",
  connectionreset: "ConnectionReset",
  internetdisconnected: "InternetDisconnected",
  namenotresolved: "NameNotResolved",
  timedout: "TimedOut",
  failed: "Failed"
};
var conditions = (offline) => ({ offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
var requestBody = (request2) => {
  if (request2.postDataEntries?.length) return Buffer.concat(request2.postDataEntries.map((entry) => Buffer.from(entry.bytes ?? "", "base64")));
  return request2.postData === void 0 ? void 0 : Buffer.from(request2.postData);
};
async function run(client, method, params2) {
  const { result, exceptionDetails } = await client.send(method, params2);
  if (exceptionDetails) throw asThrown(exceptionDetails);
  return result;
}
var said2 = (event, client) => {
  const frame = event.stackTrace?.callFrames[0];
  return {
    type: event.type,
    args: client?.guest ? event.args.map((arg) => client.own(arg)) : event.args,
    contextId: client ? client.mark(event.executionContextId) : event.executionContextId,
    text: event.args.map(preview).join(" "),
    location: { url: frame?.url ?? "", lineNumber: frame?.lineNumber ?? 0, columnNumber: frame?.columnNumber ?? 0 }
  };
};
var ChromiumWorker = class {
  constructor(client, url2, held, heard) {
    this.client = client;
    this.url = url2;
    this.held = held;
    this.ready = held ? new Promise((resolve22) => {
      client.on("Inspector.workerScriptLoaded", () => resolve22());
      setTimeout(resolve22, 5e3).unref();
    }) : Promise.resolve();
    client.on("Runtime.consoleAPICalled", (event) => heard({ ...said2(event), worker: this }));
  }
  client;
  url;
  held;
  ready;
  start() {
    this.client.post("Runtime.enable");
    if (this.held) this.client.post("Runtime.runIfWaitingForDebugger");
  }
  evaluate(expression) {
    return run(this.client, "Runtime.evaluate", { expression });
  }
  call(objectId, functionDeclaration, args, returnByValue) {
    return run(this.client, "Runtime.callFunctionOn", { objectId, functionDeclaration, arguments: args, returnByValue, awaitPromise: true });
  }
  release(objectId) {
    this.client.post("Runtime.releaseObject", { objectId });
  }
};
var ChromiumPage = class {
  constructor(browser, context, client, targetId, openerId) {
    this.browser = browser;
    this.context = context;
    this.client = client;
    this.targetId = targetId;
    this.openerId = openerId;
    this.emulation = { ...context.options.emulation };
  }
  browser;
  context;
  client;
  targetId;
  openerId;
  host;
  ready;
  /** Which session speaks for each frame. */
  frames = /* @__PURE__ */ new Map();
  started = false;
  scripts = [];
  scriptIds = /* @__PURE__ */ new Map();
  routing = false;
  asked = /* @__PURE__ */ new Set();
  get logins() {
    return Boolean(this.emulation.credentials?.length || this.context.options.login?.username);
  }
  emulation;
  metrics;
  /** Set on tabs we opened. In a borrowed browser every other tab is somebody's. */
  ours = false;
  used = false;
  /** A person's tab that nobody has touched yet. It keeps its own dialogs. */
  get untouched() {
    return this.context.borrowed && !this.used;
  }
  /** From the first action on, the tab has to believe it has the focus, or keys go nowhere. */
  async use() {
    if (this.untouched) {
      this.used = true;
      await this.client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    }
  }
  hasFrame(id) {
    return this.frames.has(id);
  }
  /** Everything is sent in one burst: the browser handles commands in order, so nothing waits. */
  start() {
    const { client } = this;
    this.listen();
    const frameTree = client.send("Page.getFrameTree", {}, ({ frameTree: frameTree2 }) => this.adoptTree(client, frameTree2));
    const { routing } = this;
    const scripts = this.addScripts(client, this.scripts);
    this.started = true;
    const steps = [
      client.send("Page.enable"),
      frameTree,
      client.send("Page.setLifecycleEventsEnabled", { enabled: true }),
      client.send("Runtime.enable"),
      client.send("Network.enable"),
      client.send("Log.enable"),
      ...this.bindings.map((name) => client.send("Runtime.addBinding", { name })),
      ...this.context.borrowed ? [] : [client.send("Emulation.setFocusEmulationEnabled", { enabled: true })],
      this.emulate(this.emulation),
      ...scripts,
      ...routing || this.logins ? [this.setRouting(routing)] : [],
      // A tab that was already open can hold frames of other sites. They live in processes of their own,
      // so on a busy machine one can answer before its parent is known, and it would belong to nobody.
      this.context.borrowed ? frameTree.then(() => this.watchTargets(client)) : this.watchTargets(client),
      client.send("Runtime.runIfWaitingForDebugger")
    ];
    this.ready = Promise.all(steps).then(async () => {
      for (let known3 = -1; known3 !== this.rooms.size; ) {
        known3 = this.rooms.size;
        await Promise.all(this.rooms.values());
      }
    });
    this.ready.catch(() => {
    });
  }
  adoptTree(client, tree, parentId = tree.frame.parentId) {
    const { frame } = tree;
    this.frames.set(frame.id, client);
    this.host.frameAttached(frame.id, parentId);
    if (!client.guest || frame.url) this.host.frameNavigated({ id: frame.id, parentId, url: frame.url + (frame.urlFragment ?? ""), name: frame.name, loaderId: frame.loaderId }, true);
    for (const child of tree.childFrames ?? []) this.adoptTree(client, child);
  }
  listen(client = this.client) {
    const on2 = (name, handler) => client.on(name, handler);
    on2("Page.frameAttached", ({ frameId, parentFrameId }) => {
      this.frames.set(frameId, client);
      this.host.frameAttached(frameId, parentFrameId);
    });
    on2("Page.frameDetached", ({ frameId, reason }) => {
      if (reason !== "swap") {
        this.frames.delete(frameId);
        this.host.frameDetached(frameId);
      }
    });
    on2("Page.frameNavigated", ({ frame }) => {
      this.frames.set(frame.id, client);
      this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url + (frame.urlFragment ?? ""), name: frame.name, loaderId: frame.loaderId }, false);
    });
    on2("Page.navigatedWithinDocument", ({ frameId, url: url2 }) => this.host.frameMovedWithin(frameId, url2));
    on2("Page.frameRequestedNavigation", ({ frameId, disposition }) => {
      if (disposition === "currentTab") this.host.navigationStarted(frameId);
    });
    on2("Page.frameStartedNavigating", ({ frameId, loaderId, navigationType }) => {
      if (!/sameDocument/i.test(navigationType)) this.host.navigationStarted(frameId, loaderId);
    });
    on2("Page.lifecycleEvent", ({ frameId, name }) => {
      if (name === "load") this.host.frameLifecycle(frameId, "load");
      else if (name === "DOMContentLoaded") this.host.frameLifecycle(frameId, "domcontentloaded");
    });
    on2("Runtime.executionContextCreated", ({ context }) => {
      if (this.emulation.javaScriptEnabled === false ? context.name === ownWorld : context.auxData?.isDefault) this.host.contextCreated(context.auxData.frameId, client.mark(context.id), client);
    });
    on2("Runtime.executionContextDestroyed", ({ executionContextId }) => this.host.contextDestroyed(client.mark(executionContextId), client));
    on2("Runtime.executionContextsCleared", () => this.host.contextsCleared(client));
    on2("Runtime.consoleAPICalled", (event) => this.host.consoleMessage(said2(event, client)));
    on2("Log.entryAdded", ({ entry }) => {
      if (entry.args) {
        for (const arg of entry.args) if (arg.objectId) client.post("Runtime.releaseObject", { objectId: arg.objectId });
      }
      if (entry.source !== "worker") this.host.consoleMessage({ type: entry.level === "verbose" ? "debug" : entry.level, text: entry.text, args: [], location: { url: entry.url ?? "", lineNumber: entry.lineNumber ?? 0, columnNumber: 0 } });
    });
    on2("Runtime.exceptionThrown", ({ exceptionDetails }) => this.host.pageError(toError(exceptionDetails)));
    on2("Runtime.bindingCalled", ({ name, payload, executionContextId }) => this.host.bindingCalled(name, payload, client.mark(executionContextId)));
    on2("Page.javascriptDialogOpening", ({ type, message, defaultPrompt }) => this.host.dialogOpened({
      type,
      message,
      defaultValue: defaultPrompt ?? "",
      answer: (accept, promptText) => client.send("Page.handleJavaScriptDialog", { accept, promptText })
    }));
    on2("Input.dragIntercepted", ({ data }) => this.dragStarted?.(data));
    on2("Page.fileChooserOpened", ({ frameId, backendNodeId, mode }) => this.host.fileChooserOpened(frameId, { backendNodeId }, mode === "selectMultiple"));
    on2("Inspector.targetCrashed", () => this.host.crashed());
    on2("Page.screencastFrame", ({ data, sessionId, metadata: metadata2 }) => {
      client.post("Page.screencastFrameAck", { sessionId });
      this.host.screencastFrame(Buffer.from(data, "base64"), metadata2.timestamp ?? Date.now() / 1e3);
    });
    this.listenToNetwork(client);
  }
  /** Frames that live in another process, because they belong to another site. Settles when each can be used. */
  rooms = /* @__PURE__ */ new Map();
  get documents() {
    return [this.client, ...this.rooms.keys()];
  }
  moveIn(session, frameId, parentId, held) {
    session.guest = true;
    this.listen(session);
    this.frames.set(frameId, session);
    const tree = session.send("Page.getFrameTree", {}, ({ frameTree }) => {
      if (this.frames.get(frameId) === session) this.adoptTree(session, frameTree, parentId);
    });
    this.rooms.set(session, Promise.all([
      session.send("Page.enable"),
      tree,
      session.send("Page.setLifecycleEventsEnabled", { enabled: true }),
      session.send("Runtime.enable"),
      session.send("Network.enable"),
      session.send("Log.enable"),
      ...this.bindings.map((name) => session.send("Runtime.addBinding", { name })),
      ...this.settings(session),
      ...this.addScripts(session, this.scripts),
      ...this.emulation.headers ? [session.send("Network.setExtraHTTPHeaders", { headers: this.emulation.headers })] : [],
      ...this.emulation.offline ? [session.send("Network.emulateNetworkConditions", conditions(true))] : [],
      ...this.chooser ? [session.send("Page.setInterceptFileChooserDialog", { enabled: true })] : [],
      ...this.routing || this.logins ? [this.intercept(session), ...this.forget(session)] : [],
      held ? this.watchTargets(session, frameId) : tree.then(() => this.watchTargets(session, frameId)),
      ...held ? [session.send("Runtime.runIfWaitingForDebugger")] : []
    ]).catch(() => {
    }));
    session.onclose = () => {
      this.rooms.delete(session);
      this.scriptIds.delete(session);
      this.host.contextsCleared(session);
      void this.client.send("Page.enable").catch(() => {
      }).then(() => {
        if (this.frames.get(frameId) === session) {
          this.frames.delete(frameId);
          this.host.frameDetached(frameId);
        }
      });
    };
  }
  /** Workers have a line of their own, and what they ask the network for is only told there. */
  crew = /* @__PURE__ */ new Map();
  watchTargets(client, frameId) {
    client.on("Target.attachedToTarget", ({ sessionId, targetInfo, waitingForDebugger }) => {
      const session = this.browser.addSession(sessionId);
      if (targetInfo.type === "iframe") return this.moveIn(session, targetInfo.targetId, targetInfo.parentFrameId, waitingForDebugger);
      if (targetInfo.type !== "worker") {
        if (waitingForDebugger) session.post("Runtime.runIfWaitingForDebugger");
        client.post("Target.detachFromTarget", { sessionId });
        return;
      }
      const worker = new ChromiumWorker(session, targetInfo.url, waitingForDebugger, (message) => this.host.consoleMessage(message));
      const owner = targetInfo.parentFrameId ?? frameId ?? this.targetId;
      this.crew.set(session, owner);
      session.onclose = () => {
        this.crew.delete(session);
        this.host.workerEnded(worker);
      };
      session.on("Runtime.exceptionThrown", ({ exceptionDetails }) => this.host.pageError(toError(exceptionDetails)));
      this.listenToNetwork(session, owner);
      this.host.workerStarted(worker);
      session.post("Network.enable");
      const { headers, offline } = this.emulation;
      if (headers) session.post("Network.setExtraHTTPHeaders", { headers });
      if (offline) session.post("Network.emulateNetworkConditions", conditions(offline));
      if (this.routing || this.logins) this.intercept(session).catch(() => {
      });
      this.watchTargets(session, owner).catch(() => {
      });
      worker.start();
    });
    client.on("Target.detachedFromTarget", ({ sessionId }) => this.browser.detached(sessionId));
    return client.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: !this.context.borrowed, flatten: true });
  }
  listenToNetwork(client, owner) {
    const on2 = (name, handler) => client.on(name, handler);
    on2("Network.requestWillBeSent", (event) => {
      if (event.request.url.startsWith("data:")) return;
      if (client !== this.client) this.askedBy.set(event.requestId, client);
      if (event.redirectResponse) this.response(event.requestId, event.redirectResponse, Boolean(event.redirectHasExtraInfo));
      const { request: request2 } = event;
      this.host.requestSent({
        id: event.requestId,
        frameId: event.frameId ?? owner,
        documentId: event.requestId === event.loaderId && event.type === "Document" ? event.loaderId : void 0,
        url: request2.url + (request2.urlFragment ?? ""),
        method: request2.method,
        headers: lower(request2.headers),
        postData: requestBody(request2),
        resourceType: (event.type ?? "other").toLowerCase(),
        redirectedFrom: event.redirectResponse ? event.requestId : void 0,
        time: event.wallTime * 1e3
      });
    });
    on2("Network.responseReceived", ({ requestId, response, hasExtraInfo }) => {
      if (client !== this.client) this.askedBy.set(requestId, client);
      this.response(requestId, response, Boolean(hasExtraInfo));
    });
    on2("Network.requestWillBeSentExtraInfo", ({ requestId, headers }) => this.host.rawHeaders(requestId, "request", headerList(headers)));
    on2("Network.responseReceivedExtraInfo", ({ requestId, headers }) => this.host.rawHeaders(requestId, "response", headerList(headers)));
    on2("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
      const headersSize = this.headerBytes.get(requestId);
      this.headerBytes.delete(requestId);
      this.host.requestFinished(requestId, headersSize === void 0 ? void 0 : { bodySize: Math.max(0, encodedDataLength - headersSize), headersSize });
    });
    on2("Network.loadingFailed", ({ requestId, errorText, blockedReason }) => this.host.requestFailed(requestId, errorText || blockedReason || "net::ERR_FAILED"));
    on2("Network.webSocketCreated", ({ requestId, url: url2 }) => this.host.socketOpened(requestId, url2));
    on2("Network.webSocketFrameSent", ({ requestId, response }) => this.host.socketFrame(requestId, "sent", socketPayload(response)));
    on2("Network.webSocketFrameReceived", ({ requestId, response }) => this.host.socketFrame(requestId, "received", socketPayload(response)));
    on2("Network.webSocketClosed", ({ requestId }) => this.host.socketClosed(requestId));
    on2("Fetch.requestPaused", (event) => {
      if (event.responseStatusCode !== void 0 || event.responseErrorReason) return this.answered(client, event);
      if (event.request.method === "OPTIONS" && this.routing) return void this.answerPreflight(client, event);
      this.host.requestPaused({
        from: client,
        id: event.requestId,
        requestId: event.networkId,
        frameId: event.frameId ?? owner,
        url: event.request.url + (event.request.urlFragment ?? ""),
        method: event.request.method,
        headers: lower(event.request.headers),
        postData: requestBody(event.request),
        resourceType: (event.resourceType ?? "other").toLowerCase()
      });
    });
    on2("Fetch.authRequired", ({ requestId, authChallenge }) => {
      const { login: proxy } = this.context.options;
      const found = authChallenge.source === "Proxy" ? proxy?.username ? { username: proxy.username, password: proxy.password ?? "" } : void 0 : this.emulation.credentials?.find(({ origin: origin2 }) => !origin2 || new URL(origin2).origin === new URL(authChallenge.origin).origin);
      const known3 = `${client.id} ${requestId}`;
      const again = this.asked.has(known3);
      this.asked.add(known3);
      client.post("Fetch.continueWithAuth", { requestId, authChallengeResponse: again ? { response: "CancelAuth" } : found ? { response: "ProvideCredentials", username: found.username, password: found.password } : { response: "Default" } });
    });
  }
  /** A mocked cross-origin call still has to pass the browser's own preflight. */
  answerPreflight(client, event) {
    const headers = lower(event.request.headers);
    client.post("Fetch.fulfillRequest", {
      requestId: event.requestId,
      responseCode: 204,
      responsePhrase: "No Content",
      responseHeaders: [
        { name: "Access-Control-Allow-Origin", value: headers.origin ?? "*" },
        { name: "Access-Control-Allow-Methods", value: headers["access-control-request-method"] ?? "GET, POST, OPTIONS, DELETE" },
        { name: "Access-Control-Allow-Headers", value: headers["access-control-request-headers"] ?? "*" },
        { name: "Access-Control-Allow-Credentials", value: "true" }
      ]
    });
  }
  /** What had arrived when the headers were read, which is the headers. */
  headerBytes = /* @__PURE__ */ new Map();
  response(id, response, raw) {
    if (!response.fromDiskCache && response.encodedDataLength > 0) this.headerBytes.set(id, response.encodedDataLength);
    const headers = lower(response.headers);
    if (this.said.has(id)) {
      const own3 = this.said.get(id);
      this.said.delete(id);
      if (own3 === void 0) delete headers["cache-control"];
      else headers["cache-control"] = own3;
    }
    this.host.responseReceived({
      id,
      url: response.url + (response.urlFragment ?? ""),
      status: response.status,
      statusText: response.statusText,
      headers,
      fromCache: response.fromDiskCache,
      fromServiceWorker: response.fromServiceWorker,
      timing: response.timing && timingOf(response.timing),
      raw,
      protocol: response.protocol,
      certificate: response.securityDetails && { protocol: response.securityDetails.protocol, subjectName: response.securityDetails.subjectName, issuer: response.securityDetails.issuer, validFrom: response.securityDetails.validFrom, validTo: response.securityDetails.validTo },
      remoteAddress: response.remoteIPAddress ? { ipAddress: response.remoteIPAddress, port: response.remotePort } : void 0
    });
  }
  /** The session an id came from, and the id as that session knows it. */
  at(id) {
    const split = typeof id === "string" ? id.indexOf("|") : -1;
    if (split < 0) return [this.client, id];
    const name = id.slice(0, split);
    const session = [...this.rooms.keys()].find((entry) => entry.id === name);
    if (!session) throw new ProtocolError("Runtime.callFunctionOn", "Cannot find context with specified id");
    return [session, id.slice(split + 1)];
  }
  async evaluate(marked, expression) {
    const [client, contextId] = this.at(marked);
    return client.own(await run(client, "Runtime.evaluate", { expression, contextId: Number(contextId), returnByValue: false, awaitPromise: false, userGesture: true }));
  }
  async call(marked, functionDeclaration, args, returnByValue) {
    const [client, objectId] = this.at(marked);
    if (client.guest || args.some((arg) => arg.objectId?.includes("|"))) {
      args = args.map((arg) => {
        if (!arg.objectId) return arg;
        const [home, objectId2] = this.at(arg.objectId);
        if (home !== client) throw new Error("JSHandles can be evaluated only in the context they were created!");
        return { objectId: objectId2 };
      });
    }
    return client.own(await run(client, "Runtime.callFunctionOn", { objectId, functionDeclaration, arguments: args, returnByValue, awaitPromise: true, userGesture: true }));
  }
  release(marked) {
    try {
      const [client, objectId] = this.at(marked);
      client.post("Runtime.releaseObject", { objectId });
    } catch {
    }
  }
  async navigate(frameId, url2, referrer) {
    await this.use();
    const { loaderId, errorText, isDownload } = await (this.frames.get(frameId) ?? this.client).send("Page.navigate", { url: url2, frameId, referrer, referrerPolicy: "unsafeUrl" });
    return { loaderId, error: isDownload ? "Download is starting" : errorText };
  }
  async reload() {
    await this.client.send("Page.reload");
  }
  async history(delta) {
    const { currentIndex, entries } = await this.client.send("Page.getNavigationHistory");
    const entry = entries[currentIndex + delta];
    if (!entry) return false;
    await this.client.send("Page.navigateToHistoryEntry", { entryId: entry.id });
    return true;
  }
  async emulate(next, changed) {
    const { client } = this;
    this.emulation = next;
    const touches = (...keys2) => !changed || keys2.some((key) => changed.includes(key));
    const jobs = [];
    if (touches("viewport", "deviceScaleFactor", "isMobile", "screen") && next.viewport) {
      const { width, height } = next.viewport;
      const landscape = width > height;
      const screen = next.screen ?? next.viewport;
      this.metrics = {
        mobile: Boolean(next.isMobile),
        width,
        height,
        screenWidth: screen.width,
        screenHeight: screen.height,
        deviceScaleFactor: next.deviceScaleFactor ?? 1,
        screenOrientation: next.isMobile ? landscape ? { angle: 90, type: "landscapePrimary" } : { angle: 0, type: "portraitPrimary" } : { angle: 0, type: "landscapePrimary" },
        dontSetVisibleSize: false
      };
      jobs.push(client.send("Emulation.setDeviceMetricsOverride", this.metrics), this.sizeWindow(width, height));
    }
    this.styled ||= Boolean(changed && touches("media", "colorScheme", "reducedMotion", "forcedColors", "contrast"));
    jobs.push(...this.documents.flatMap((session) => this.settings(session, changed)));
    if (touches("headers") && next.headers) jobs.push(...this.everyone.map((session) => session.send("Network.setExtraHTTPHeaders", { headers: next.headers })));
    if (touches("offline") && next.offline !== void 0) {
      const { offline } = next;
      jobs.push(...this.everyone.map((session) => session.send("Network.emulateNetworkConditions", conditions(offline))));
    }
    if (changed?.includes("credentials")) jobs.push(this.setRouting(this.routing));
    await Promise.all(jobs);
  }
  /** Something asked for a look, so a borrowed tab no longer keeps its owner's. */
  styled = false;
  /** What each process has to be told, apart from the size, which belongs to the page. */
  settings(client, changed) {
    const next = this.emulation;
    const touches = (...keys2) => !changed || keys2.some((key) => changed.includes(key));
    const jobs = [];
    if (touches("hasTouch") && next.hasTouch) jobs.push(client.send("Emulation.setTouchEmulationEnabled", { enabled: true }));
    if (touches("userAgent", "locale") && (next.userAgent || next.locale)) jobs.push(client.send("Emulation.setUserAgentOverride", { userAgent: next.userAgent ?? "", acceptLanguage: next.locale, userAgentMetadata: next.userAgent ? metadata(next.userAgent, next.isMobile) : void 0 }));
    if (touches("locale") && next.locale) jobs.push(client.send("Emulation.setLocaleOverride", { locale: next.locale }).catch(() => {
    }));
    if (touches("timezoneId") && next.timezoneId) jobs.push(client.send("Emulation.setTimezoneOverride", { timezoneId: next.timezoneId }).catch((error) => {
      if (!/already in effect/.test(error.message)) throw error;
    }));
    if (touches("javaScriptEnabled") && next.javaScriptEnabled === false) jobs.push(client.send("Emulation.setScriptExecutionDisabled", { value: true }), client.send("Page.addScriptToEvaluateOnNewDocument", { source: "", worldName: ownWorld, runImmediately: true }));
    if (touches("bypassCSP") && next.bypassCSP) jobs.push(client.send("Page.setBypassCSP", { enabled: true }));
    if (touches("ignoreHTTPSErrors") && next.ignoreHTTPSErrors) jobs.push(client.send("Security.setIgnoreCertificateErrors", { ignore: true }));
    if (this.styled || !this.context.borrowed ? touches("media", "colorScheme", "reducedMotion", "forcedColors", "contrast") : false) {
      jobs.push(client.send("Emulation.setEmulatedMedia", {
        media: next.media ?? "",
        features: [
          { name: "prefers-color-scheme", value: next.colorScheme === null ? "" : next.colorScheme ?? "light" },
          { name: "prefers-reduced-motion", value: next.reducedMotion ?? "" },
          { name: "forced-colors", value: next.forcedColors ?? "" },
          { name: "prefers-contrast", value: next.contrast ?? "" }
        ]
      }));
    }
    return jobs;
  }
  /** An HTML drag leaves the page in Chromium: the browser takes the pointer over and hands the
   *  data back as an event. From then on moves and the release are drag events. */
  dragging;
  window;
  /** The window follows the viewport, or the page reads an `outerWidth` of 800 at every size. */
  async sizeWindow(width, height) {
    if (this.context.borrowed) return;
    this.window ??= this.client.send("Browser.getWindowForTarget").then(({ windowId }) => windowId);
    const [across, down] = !this.browser.headed ? [0, 0] : { win32: [16, 88], darwin: [2, 80] }[process.platform] ?? [8, 85];
    await this.window.then((windowId) => this.client.send("Browser.setWindowBounds", { windowId, bounds: { width: width + across, height: height + down } })).catch(() => {
    });
  }
  dragEntered = false;
  dragWatch = false;
  async mouse(type, x, y, button, buttons, modifiers, clickCount) {
    if (this.dragging && type !== "down") {
      const send2 = (type2) => this.client.send("Input.dispatchDragEvent", { type: type2, x, y, data: this.dragging, modifiers });
      if (!this.dragEntered) {
        this.dragEntered = true;
        await send2("dragEnter");
      }
      if (type === "move") {
        await send2("dragOver");
        return;
      }
      await send2("dragOver");
      await send2("drop");
      this.dragging = void 0;
      this.dragEntered = false;
      await this.client.send("Input.setInterceptDrags", { enabled: false });
      this.dragWatch = false;
      return;
    }
    if (type === "move" && buttons & 1 && !this.dragWatch) {
      this.dragWatch = true;
      await this.client.send("Input.setInterceptDrags", { enabled: true });
    }
    if (type === "up" && this.dragWatch) {
      this.dragWatch = false;
      void this.client.send("Input.setInterceptDrags", { enabled: false }).catch(() => {
      });
    }
    const taken = type === "move" && buttons & 1 ? new Promise((resolve22) => {
      this.dragStarted = (data) => {
        this.dragging = data;
        resolve22();
      };
    }) : void 0;
    const sent = this.client.send("Input.dispatchMouseEvent", { type: type === "move" ? "mouseMoved" : type === "down" ? "mousePressed" : "mouseReleased", x, y, button, buttons, modifiers, clickCount, force: type === "move" ? buttons ? 0.5 : 0 : 0.5 });
    await (taken ? Promise.race([sent, taken]) : sent);
    if (this.dragging && !this.dragEntered) {
      this.dragEntered = true;
      await this.client.send("Input.dispatchDragEvent", { type: "dragEnter", x, y, data: this.dragging, modifiers });
    }
  }
  dragStarted;
  async wheel(x, y, deltaX, deltaY, modifiers) {
    await this.client.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, modifiers, deltaX, deltaY });
  }
  async tap(x, y, modifiers) {
    await Promise.all([
      this.client.send("Input.dispatchTouchEvent", { type: "touchStart", modifiers, touchPoints: [{ x, y }] }),
      this.client.send("Input.dispatchTouchEvent", { type: "touchEnd", modifiers, touchPoints: [] })
    ]);
  }
  async key({ type, key, code, keyCode, location, text: text3, modifiers, repeat }) {
    await this.client.send("Input.dispatchKeyEvent", type === "up" ? { type: "keyUp", modifiers, key, windowsVirtualKeyCode: keyCode, code, location } : { type: text3 ? "keyDown" : "rawKeyDown", modifiers, windowsVirtualKeyCode: keyCode, code, key, text: text3, unmodifiedText: text3, autoRepeat: repeat, location, isKeypad: location === 3, commands: macCommands(code, modifiers).filter((name) => !name.startsWith("insert")) });
  }
  async insertText(text3) {
    await this.client.send("Input.insertText", { text: text3 });
  }
  async screenshot({ rect, type, quality, wholePage, transparent, cssScale, compact }) {
    if (transparent) await this.client.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    const scale = cssScale ? 1 / (this.emulation.deviceScaleFactor ?? 1) : 1;
    const { data } = await this.client.send("Page.captureScreenshot", { format: type, quality, clip: { ...rect, scale }, captureBeyondViewport: wholePage, optimizeForSpeed: !compact });
    if (transparent) await this.client.send("Emulation.setDefaultBackgroundColorOverride");
    return Buffer.from(data, "base64");
  }
  async startScreencast({ width, height }, quality) {
    await this.client.send("Page.startScreencast", { format: "jpeg", quality, maxWidth: width, maxHeight: height });
  }
  async stopScreencast() {
    await this.client.send("Page.stopScreencast");
  }
  // The cache on disk sits behind interception, so a route sees a request whether or not the answer is
  // on disk. The page's own memory sits in front of it: a script or a picture found there is never
  // asked for. So while routes are on, whatever they could want to see again is told not to stay in memory.
  sorts = true;
  rules = { patterns: ["*"], alone: false };
  /** A redirect ends at an address the routes may not cover, and what came from there stays in memory. */
  moved = false;
  get forgets() {
    return this.routing && this.rules.alone && !this.moved;
  }
  async setRouting(on2, rules = this.rules) {
    this.routing = on2;
    this.rules = rules;
    if (!this.started) return;
    await Promise.all([
      this.intercept(this.client),
      ...this.forget(this.client),
      // A worker or a frame may end while it is being told.
      ...[...this.crew.keys(), ...this.rooms.keys()].map((session) => this.intercept(session).catch(() => {
      })),
      ...[...this.rooms.keys()].flatMap((session) => this.forget(session)).map((job) => job.catch(() => {
      }))
    ]);
  }
  /** Turning the cache off for a moment also empties the memory of what came before the route. */
  forget(client) {
    return [
      ...this.routing ? [client.send("Network.setCacheDisabled", { cacheDisabled: true })] : [],
      ...!this.routing || this.forgets ? [client.send("Network.setCacheDisabled", { cacheDisabled: false })] : []
    ];
  }
  intercept(client) {
    if (!this.routing && !this.logins) return client.send("Fetch.disable");
    return client.send("Fetch.enable", { handleAuthRequests: this.logins, patterns: (this.logins ? ["*"] : this.rules.patterns).map((urlPattern) => ({ urlPattern, requestStage: "Request" })) });
  }
  /** What the server really said about caching, for answers we changed on the way to the page. */
  said = /* @__PURE__ */ new Map();
  keepOut(networkId, headers) {
    if (networkId) this.said.set(networkId, headers.find(({ name }) => /^cache-control$/i.test(name))?.value);
    return [...headers.filter(({ name }) => !/^cache-control$/i.test(name)), { name: "cache-control", value: "no-store" }];
  }
  /** The answer to a request a route let through. */
  answered(client, { requestId, networkId, responseStatusCode: status, responseStatusText, responseHeaders = [] }) {
    if (status === void 0 || status >= 300 && status < 400 && status !== 304) {
      if (status !== void 0 && !this.moved) {
        this.moved = true;
        for (const session of this.documents) session.post("Network.setCacheDisabled", { cacheDisabled: true });
      }
      return client.post("Fetch.continueRequest", { requestId });
    }
    client.post("Fetch.continueResponse", { requestId, responseCode: status, ...responseStatusText && { responsePhrase: responseStatusText }, responseHeaders: this.keepOut(networkId, responseHeaders) });
  }
  async fulfill({ id, requestId, resourceType: resourceType2, from }, { status, headers, body }) {
    if (this.forgets && remembered.has(resourceType2)) headers = this.keepOut(requestId, headers);
    await from.send("Fetch.fulfillRequest", { requestId: id, responseCode: status, responseHeaders: headers, body: body.toString("base64") }).catch(released);
  }
  async proceed({ id, resourceType: resourceType2, from }, { url: url2, method, headers, postData }) {
    await from.send("Fetch.continueRequest", { requestId: id, ...this.forgets && remembered.has(resourceType2) && { interceptResponse: true }, url: url2, method, headers: headers && Object.entries(headers).map(([name, value2]) => ({ name, value: String(value2) })), postData: postData?.toString("base64") }).catch(released);
  }
  async abort({ id, from }, reason) {
    await from.send("Fetch.failRequest", { requestId: id, errorReason: abortReasons[reason] ?? "Failed" }).catch(released);
  }
  async body(requestId) {
    const { body, base64Encoded } = await (this.askedBy.get(requestId) ?? this.client).send("Network.getResponseBody", { requestId });
    return Buffer.from(body, base64Encoded ? "base64" : "utf8");
  }
  addScripts(client, sources) {
    const added = sources.map(async (source) => (await client.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier);
    const known3 = this.scriptIds.get(client);
    if (known3) known3.push(...added);
    else this.scriptIds.set(client, added);
    return added;
  }
  async setInitScripts(sources) {
    const before = this.scripts;
    this.scripts = [...sources];
    if (!this.started) return;
    let same = 0;
    while (same < before.length && before[same] === sources[same]) same++;
    await Promise.all(this.documents.map(async (client) => {
      const stale = this.scriptIds.get(client)?.splice(same) ?? [];
      const work = Promise.all([...stale.map(async (id) => client.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: await id })), ...this.addScripts(client, sources.slice(same))]);
      await (client.guest ? work.catch(() => {
      }) : work);
    }));
  }
  /** The browser takes a binding once it reports contexts, so an earlier one waits for that. */
  bindings = [];
  /** The page, its frames elsewhere and its workers. */
  get everyone() {
    return [...this.documents, ...this.crew.keys()];
  }
  /** Requests that came from a worker, whose answers are read there. */
  askedBy = /* @__PURE__ */ new Map();
  async addBinding(name) {
    this.bindings.push(name);
    if (this.started) await Promise.all(this.documents.map((client) => client.send("Runtime.addBinding", { name })));
  }
  chooser = false;
  async setFileChooser(on2) {
    this.chooser = on2;
    await Promise.all(this.documents.map((client) => client.send("Page.setInterceptFileChooserDialog", { enabled: on2 })));
  }
  async contentFrameId(marked) {
    const [client, objectId] = this.at(marked);
    const { node } = await client.send("DOM.describeNode", { objectId });
    return node.frameId;
  }
  async setFiles(marked, files2) {
    const [client, objectId] = this.at(marked);
    await client.send("DOM.setFileInputFiles", { objectId, files: files2 });
  }
  async adoptNode(marked, backendNodeId) {
    const [client, contextId] = this.at(marked);
    return client.own((await client.send("DOM.resolveNode", { backendNodeId, executionContextId: Number(contextId) })).object);
  }
  async collectGarbage() {
    await this.client.send("HeapProfiler.collectGarbage");
  }
  async pdf(options2) {
    const { stream } = await this.client.send("Page.printToPDF", { transferMode: "ReturnAsStream", ...options2 });
    const parts = [];
    for (; ; ) {
      const { data, base64Encoded, eof } = await this.client.send("IO.read", { handle: stream });
      parts.push(Buffer.from(data, base64Encoded ? "base64" : "utf8"));
      if (eof) break;
    }
    this.client.post("IO.close", { handle: stream });
    return Buffer.concat(parts);
  }
  async bringToFront() {
    await this.client.send("Page.bringToFront");
  }
  async session() {
    return this.browser.raw((await this.browser.send("Target.attachToTarget", { targetId: this.targetId, flatten: true })).sessionId);
  }
  async close(runBeforeUnload) {
    if (runBeforeUnload) await this.client.send("Page.close");
    else await this.browser.send("Target.closeTarget", { targetId: this.targetId }).catch(() => {
    });
  }
};
var lower = (headers = {}) => {
  const out = {};
  for (const name in headers) out[name.toLowerCase()] = String(headers[name]);
  return out;
};
var headerList = (headers) => Object.entries(headers).flatMap(([name, value2]) => String(value2).split("\n").map((part) => ({ name, value: part })));
var timingOf = (timing) => ({ domainLookupStart: timing.dnsStart, domainLookupEnd: timing.dnsEnd, connectStart: timing.connectStart, secureConnectionStart: timing.sslStart, connectEnd: timing.connectEnd, requestStart: timing.sendStart, responseStart: timing.receiveHeadersEnd });
var socketPayload = (response) => response.opcode === 2 ? Buffer.from(response.payloadData, "base64") : response.payloadData;
function preview(arg) {
  if (arg.type === "undefined") return "undefined";
  if (arg.unserializableValue) return arg.unserializableValue;
  if ("value" in arg && arg.type !== "object") return String(arg.value);
  if (arg.subtype === "null") return "null";
  if (arg.preview?.properties && !arg.preview.overflow && arg.subtype !== "error") {
    const items = arg.preview.properties.map((item) => arg.subtype === "array" ? item.value : `${item.name}: ${item.value}`);
    return arg.subtype === "array" ? `[${items.join(", ")}]` : `{${items.join(", ")}}`;
  }
  return arg.description ?? arg.type;
}
function toError(details) {
  const description = details.exception?.description ?? (details.exception && "value" in details.exception ? String(details.exception.value) : details.text);
  const [first] = description.replace(/^Uncaught (\(in promise\) )?/, "").split("\n");
  const match = /^([A-Z]\w*(?:Error|Exception)?): ([\s\S]*)$/.exec(description.replace(/^Uncaught (\(in promise\) )?/, "").split("\n    at ")[0]);
  return { name: match?.[1] ?? "Error", message: match?.[2] ?? first, stack: description };
}
function asThrown(details) {
  const { name, message, stack } = toError(details);
  const error = new Error(message);
  error.name = name;
  error.stack = stack;
  return error;
}
function metadata(userAgent, mobile) {
  const version = /Chrome\/(\d+)/.exec(userAgent)?.[1];
  if (!version) return;
  const android = /Android ([\d.]+)(?:; ([^);]+))?/.exec(userAgent);
  const platform = android ? "Android" : /Mac OS X/.test(userAgent) ? "macOS" : /Windows/.test(userAgent) ? "Windows" : "Linux";
  const brands = [{ brand: "Not=A?Brand", version: "99" }, { brand: "Chromium", version }];
  return { brands, fullVersionList: brands, fullVersion: version, platform, platformVersion: android?.[1] ?? "", architecture: android ? "" : "x86", model: android?.[2] ?? "", mobile: Boolean(mobile) };
}
var released = (error) => {
  if (!/Fetch domain is not enabled|Invalid InterceptionId/.test(error.message)) throw error;
};
var gone = "Target page, context or browser has been closed";
var Line = class extends Hub {
  /** `carry` puts a message in the envelope that reaches the other end. */
  constructor(id, carry) {
    super();
    this.id = id;
    this.carry = carry;
  }
  id;
  carry;
  pending = /* @__PURE__ */ new Map();
  nextId = 0;
  dead = false;
  /** `now` runs before the next message is read, see Pipe.send. */
  send(method, params2 = {}, now2) {
    if (this.dead) return Promise.reject(new ProtocolError(method, gone));
    const id = ++this.nextId;
    return new Promise((resolve22, reject) => {
      this.pending.set(id, { resolve: resolve22, reject, method, now: now2 });
      this.carry(JSON.stringify({ id, method, params: params2 })).catch((error) => {
        if (this.pending.delete(id)) reject(error);
      });
    });
  }
  post(method, params2 = {}) {
    this.send(method, params2).catch(() => {
    });
  }
  receive(text3) {
    const message = JSON.parse(text3);
    if (message.id === void 0) return this.emit(message.method, message.params);
    const entry = this.pending.get(message.id);
    this.pending.delete(message.id);
    if (message.error) entry?.reject(new ProtocolError(entry.method, message.error.message));
    else {
      entry?.now?.(message.result);
      entry?.resolve(message.result);
    }
  }
  end() {
    this.dead = true;
    for (const { reject, method } of this.pending.values()) reject(new ProtocolError(method, gone));
    this.pending.clear();
  }
};
var Target = class extends Line {
  crew = /* @__PURE__ */ new Map();
  end() {
    super.end();
    for (const worker of this.crew.values()) worker.client.end();
  }
};
var run2 = async (line, method, params2) => {
  const { result, wasThrown } = await line.send(method, params2);
  if (wasThrown) throw asThrown2(result);
  return result;
};
var kinds = { warning: "warning", error: "error", info: "info", debug: "debug" };
var said22 = ({ level, text: text3, parameters = [], type, stackTrace, url: url2, line, column }) => {
  const [frame] = stackTrace?.callFrames ?? stackTrace ?? [];
  return {
    type: type === "log" || !type ? kinds[level] ?? "log" : type === "timing" ? "timeEnd" : type,
    args: parameters,
    text: parameters.length ? parameters.map(preview).join(" ") : text3,
    location: { url: frame?.url ?? url2 ?? "", lineNumber: (frame?.lineNumber ?? line ?? 1) - 1, columnNumber: (frame?.columnNumber ?? column ?? 1) - 1 }
  };
};
var WebKitWorker = class {
  constructor(target, id, url2, heard) {
    this.id = id;
    this.url = url2;
    this.client = new Line(id, (message) => target.send("Worker.sendMessageToWorker", { workerId: id, message }));
    this.client.on("Console.messageAdded", ({ message }) => heard({ ...said22(message), worker: this }));
    this.client.post("Runtime.enable");
    this.client.post("Console.enable");
    target.post("Worker.initialized", { workerId: id });
    this.started = this.client.send("Runtime.evaluate", { expression: "0" }).catch(() => {
    });
  }
  id;
  url;
  ready = Promise.resolve();
  client;
  /** Settles once the worker runs its own code, or is gone. */
  started;
  evaluate(expression) {
    return run2(this.client, "Runtime.evaluate", { expression, returnByValue: false });
  }
  call(objectId, functionDeclaration, args, returnByValue) {
    return run2(this.client, "Runtime.callFunctionOn", { objectId, functionDeclaration, arguments: args, returnByValue, awaitPromise: true });
  }
  release(objectId) {
    this.client.post("Runtime.releaseObject", { objectId });
  }
};
var WebKitBrowser = class _WebKitBrowser {
  constructor(pipe) {
    this.pipe = pipe;
    pipe.onclose = () => this.onclose();
    pipe.onmessage = (message) => {
      if (message.pageProxyId) return void this.pages.get(message.pageProxyId)?.receive(message);
      const { method, params: params2 } = message;
      if (method === "Playwright.pageProxyCreated") this.created(params2.pageProxyInfo ?? params2);
      else if (method === "Playwright.pageProxyDestroyed") {
        const page = this.pages.get(params2.pageProxyId);
        this.pages.delete(params2.pageProxyId);
        page?.destroyed();
      } else if (method === "Playwright.provisionalLoadFailed") this.pages.get(params2.pageProxyId)?.loadFailed(params2.loaderId, params2.error);
      else if (method === "Playwright.downloadCreated") {
        const page = this.pages.get(params2.pageProxyId);
        if (!page) return;
        this.downloads.set(params2.uuid, page.context);
        page.becameDownload();
        page.context.host.downloadStarted({ pageDriver: page, id: params2.uuid, url: params2.url });
      } else if (method === "Playwright.downloadFilenameSuggested") this.downloads.get(params2.uuid)?.host.downloadNamed(params2.uuid, params2.suggestedFilename);
      else if (method === "Playwright.downloadFinished") this.downloads.get(params2.uuid)?.host.downloadFinished(params2.uuid, params2.error || void 0);
    };
  }
  pipe;
  version = "26.5";
  onclose = () => {
  };
  pages = /* @__PURE__ */ new Map();
  contexts = /* @__PURE__ */ new Map();
  downloads = /* @__PURE__ */ new Map();
  static async open(pipe) {
    const browser = new _WebKitBrowser(pipe);
    await pipe.send("Playwright.enable");
    return browser;
  }
  created({ pageProxyId, browserContextId, openerId }) {
    const context = this.contexts.get(browserContextId);
    if (!context) return;
    const page = new WebKitPage(this, context, pageProxyId, openerId);
    this.pages.set(pageProxyId, page);
    page.host = context.host.pageCreated(page);
    page.start();
  }
  page(id) {
    return this.pages.get(id);
  }
  async newContext(options2) {
    if (options2.login?.username) throw new Error("browser.newContext: a proxy that asks for a username works in Chromium only");
    const { browserContextId } = await this.pipe.send("Playwright.createContext", options2.proxy ? { proxyServer: options2.proxy.server, proxyBypassList: options2.proxy.bypass } : {});
    const context = new WebKitContext(this, browserContextId, options2);
    this.contexts.set(browserContextId, context);
    const { ignoreHTTPSErrors, locale } = options2.emulation;
    const post = (method, params2) => this.pipe.send(method, { ...params2, browserContextId }).catch(() => {
    });
    void post("Playwright.setDownloadBehavior", { behavior: options2.acceptDownloads ? "allow" : "deny", downloadPath: options2.downloadsPath });
    if (ignoreHTTPSErrors) void post("Playwright.setIgnoreCertificateErrors", { ignore: true });
    if (locale) void post("Playwright.setLanguages", { languages: [locale] });
    return context;
  }
  forget(id) {
    this.contexts.delete(id);
  }
  async close() {
    await this.pipe.kill();
  }
  kill() {
    void this.pipe.kill();
  }
};
var WebKitContext = class {
  constructor(browser, id, options2) {
    this.browser = browser;
    this.id = id;
    this.options = options2;
  }
  browser;
  id;
  options;
  host;
  permissions = /* @__PURE__ */ new Map();
  send(method, params2 = {}) {
    return this.browser.pipe.send(`Playwright.${method}`, { ...params2, browserContextId: this.id });
  }
  async newPage() {
    const { pageProxyId } = await this.send("createPage");
    const page = this.browser.page(pageProxyId);
    await page.ready;
    return page;
  }
  async cookies() {
    const { cookies: cookies2 } = await this.send("getAllCookies");
    return cookies2.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
      expires: cookie.session || cookie.expires === -1 ? -1 : cookie.expires / 1e3,
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite ?? "None"
    }));
  }
  async setCookies(cookies2) {
    await this.send("setCookies", { cookies: cookies2.map((cookie) => ({ ...cookie, session: cookie.expires === -1 || cookie.expires === void 0, expires: cookie.expires > 0 ? cookie.expires * 1e3 : cookie.expires })) });
  }
  async clearCookies() {
    await this.send("deleteAllCookies");
  }
  async grantPermissions(origin2, permissions) {
    this.permissions.set(origin2 ?? "*", permissions);
    await Promise.all(this.browserPages().map((page) => page.applyPermissions()));
  }
  async cancelDownload(uuid) {
    await this.browser.pipe.send("Playwright.cancelDownload", { uuid });
  }
  async clearPermissions() {
    this.permissions.clear();
    await Promise.all(this.browserPages().map((page) => page.proxy("Emulation.resetPermissions")));
  }
  browserPages() {
    return [...this.own];
  }
  own = /* @__PURE__ */ new Set();
  async setGeolocation(position) {
    await this.send("setGeolocationOverride", { geolocation: position && { ...position, accuracy: position.accuracy ?? 0, timestamp: Date.now() } });
  }
  async close() {
    this.browser.forget(this.id);
    await this.send("deleteContext").catch(() => {
    });
  }
};
var WebKitPage = class {
  constructor(browser, context, id, openerId) {
    this.browser = browser;
    this.context = context;
    this.id = id;
    this.openerId = openerId;
    this.emulation = { ...context.options.emulation };
    context.own.add(this);
  }
  browser;
  context;
  id;
  openerId;
  host;
  ready;
  target;
  targets = /* @__PURE__ */ new Map();
  markReady;
  scripts = [];
  bindings = [];
  routing = false;
  fileChooser = false;
  emulation;
  intercepted = /* @__PURE__ */ new Map();
  proxy(method, params2 = {}) {
    return this.browser.pipe.send(method, params2, { pageProxyId: this.id });
  }
  post(method, params2 = {}) {
    this.proxy(method, params2).catch(() => {
    });
  }
  start() {
    this.ready = new Promise((resolve22) => {
      this.markReady = resolve22;
    });
    const next = this.emulation;
    this.post("Dialog.enable");
    this.post("Emulation.setActiveAndFocused", { active: true });
    this.applyViewport();
    if (next.credentials) this.post("Emulation.setAuthCredentials", { credentials: next.credentials });
    if (next.javaScriptEnabled === false) this.post("Emulation.setJavaScriptEnabled", { enabled: false });
    void this.applyPermissions();
  }
  async applyPermissions() {
    for (const [origin2, permissions] of this.context.permissions) await this.proxy("Emulation.grantPermissions", { origin: origin2, permissions }).catch(() => {
    });
  }
  applyViewport() {
    const { viewport, isMobile, deviceScaleFactor } = this.emulation;
    if (!viewport) return Promise.resolve();
    const jobs = [this.proxy("Emulation.setDeviceMetricsOverride", { ...viewport, fixedLayout: Boolean(isMobile), deviceScaleFactor: deviceScaleFactor ?? 1 })];
    if (isMobile) jobs.push(this.proxy("Emulation.setOrientationOverride", { angle: viewport.width > viewport.height ? 90 : 0 }));
    return Promise.all(jobs);
  }
  receive({ method, params: params2 }) {
    if (method === "Target.dispatchMessageFromTarget") this.targets.get(params2.targetId)?.receive(params2.message);
    else if (method === "Target.targetCreated") this.targetCreated(params2.targetInfo);
    else if (method === "Target.didCommitProvisionalTarget") this.swap(params2.oldTargetId, params2.newTargetId);
    else if (method === "Target.targetDestroyed") {
      const target = this.targets.get(params2.targetId);
      this.targets.delete(params2.targetId);
      target?.end();
      if (target === this.target && params2.crashed) this.host.crashed();
    } else if (method === "Dialog.javascriptDialogOpening") {
      this.host.dialogOpened({ type: params2.type, message: params2.message, defaultValue: params2.defaultPrompt ?? "", answer: async (accept, promptText) => {
        await this.proxy("Dialog.handleJavaScriptDialog", { accept, promptText });
      } });
    } else if (method === "Screencast.screencastFrame") {
      this.post("Screencast.screencastFrameAck", { generation: this.generation });
      this.host.screencastFrame(Buffer.from(params2.data, "base64"), params2.timestamp ?? Date.now() / 1e3);
    }
  }
  targetCreated(info) {
    if (info.type !== "page") return;
    const target = new Target(info.targetId, (message) => this.proxy("Target.sendMessageToTarget", { targetId: info.targetId, message }));
    this.targets.set(info.targetId, target);
    const provisional = Boolean(info.isProvisional);
    if (!provisional) this.target = target;
    const network = /* @__PURE__ */ new Set(["Network.requestWillBeSent", "Network.requestIntercepted", "Network.responseReceived", "Network.loadingFinished", "Network.loadingFailed"]);
    this.listen(target, (name) => target === this.target || network.has(name));
    const done = this.initialize(target);
    if (info.isPaused) this.post("Target.resume", { targetId: info.targetId });
    if (!provisional) void done.then(() => this.markReady(), () => this.markReady());
  }
  swap(oldId, newId) {
    const next = this.targets.get(newId);
    if (!next) return;
    const old = this.targets.get(oldId);
    if (old) {
      this.host.contextsCleared(old);
      for (const id of [...old.crew.keys()]) this.workerGone(old, id);
      this.targets.delete(oldId);
      old.end();
    }
    this.target = next;
    for (const [name, params2] of this.held.splice(0)) next.emit(name, params2);
  }
  held = [];
  initialize(target) {
    const next = this.emulation;
    const jobs = [
      target.send("Page.enable"),
      target.send("Page.getResourceTree", {}, ({ frameTree }) => {
        if (target === this.target) this.adoptTree(frameTree);
      }),
      target.send("Runtime.enable"),
      target.send("Console.enable"),
      target.send("Network.enable"),
      target.send("Worker.enable"),
      ...this.bindings.map((name) => target.send("Runtime.addBinding", { name })),
      ...this.mediaJobs(target),
      target.send("Page.setBootstrapScript", { source: this.bootstrap() })
    ];
    if (next.javaScriptEnabled === false) jobs.push(target.send("Page.createUserWorld", { name: ownWorld }));
    const { viewport, screen, isMobile } = next;
    if (viewport) jobs.push(target.send("Page.setScreenSizeOverride", screen ?? viewport));
    if (this.routing) jobs.push(...this.routingJobs(target, true));
    if (next.userAgent) jobs.push(target.send("Page.overrideUserAgent", { value: next.userAgent }));
    if (next.bypassCSP) jobs.push(target.send("Page.setBypassCSP", { enabled: true }));
    if (next.hasTouch) jobs.push(target.send("Page.setTouchEmulationEnabled", { enabled: true }));
    if (next.timezoneId) jobs.push(target.send("Page.setTimeZone", { timeZone: next.timezoneId }));
    if (next.headers || next.locale) jobs.push(target.send("Network.setExtraHTTPHeaders", { headers: this.extraHeaders() }));
    if (next.offline) jobs.push(target.send("Network.setEmulateOfflineState", { offline: true }));
    if (this.fileChooser) jobs.push(target.send("Page.setInterceptFileChooserDialog", { enabled: true }));
    const settings = [
      ["DeviceOrientationEventEnabled", Boolean(isMobile)],
      ["FullScreenEnabled", !isMobile],
      ["NotificationsEnabled", !isMobile],
      ["PointerLockEnabled", !isMobile],
      ["InputTypeMonthEnabled", Boolean(isMobile)],
      ["InputTypeWeekEnabled", Boolean(isMobile)],
      ["FixedBackgroundsPaintRelativeToDocument", Boolean(isMobile)]
    ];
    for (const [setting, value2] of settings) target.post("Page.overrideSetting", { setting, value: value2 });
    return Promise.all(jobs);
  }
  extraHeaders() {
    return { ...this.emulation.locale && { "Accept-Language": this.emulation.locale }, ...this.emulation.headers };
  }
  mediaJobs(target) {
    const { media, colorScheme, reducedMotion, forcedColors, contrast } = this.emulation;
    const pick = (value2, names) => value2 ? names[value2] : void 0;
    return [
      target.send("Page.setEmulatedMedia", { media: media ?? "" }),
      target.send("Page.overrideUserPreference", { name: "PrefersColorScheme", value: pick(colorScheme === void 0 ? "light" : colorScheme, { light: "Light", dark: "Dark" }) }),
      target.send("Page.overrideUserPreference", { name: "PrefersReducedMotion", value: pick(reducedMotion ?? "no-preference", { reduce: "Reduce", "no-preference": "NoPreference" }) }),
      target.send("Page.setForcedColors", { forcedColors: pick(forcedColors ?? "none", { active: "Active", none: "None" }) }),
      target.send("Page.overrideUserPreference", { name: "PrefersContrast", value: pick(contrast ?? "no-preference", { more: "More", "no-preference": "NoPreference" }) })
    ];
  }
  routingJobs(target, on2) {
    return [
      target.send("Network.setInterceptionEnabled", { enabled: on2 }),
      target.send("Network.setResourceCachingDisabled", { disabled: on2 }),
      target.send(on2 ? "Network.addInterception" : "Network.removeInterception", { url: ".*", stage: "request", isRegex: true })
    ];
  }
  bootstrap() {
    return this.scripts.map((source) => `(() => {${source}
})();`).join("\n");
  }
  adoptTree(tree) {
    const { frame } = tree;
    this.host.frameAttached(frame.id, frame.parentId);
    this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url, name: frame.name, loaderId: frame.loaderId }, true);
    for (const child of tree.childFrames ?? []) this.adoptTree(child);
  }
  listen(target, live2) {
    const on2 = (name, handler) => target.on(name, (event) => {
      if (live2(name)) handler(event);
      else if (this.targets.has(target.id)) this.held.push([name, event]);
    });
    on2("Page.frameAttached", ({ frameId, parentFrameId }) => this.host.frameAttached(frameId, parentFrameId));
    on2("Page.frameDetached", ({ frameId }) => this.host.frameDetached(frameId));
    on2("Page.frameNavigated", ({ frame }) => {
      this.host.contextsCleared(target, frame.id);
      this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url, name: frame.name, loaderId: frame.loaderId }, false);
    });
    on2("Page.navigatedWithinDocument", ({ frameId, url: url2 }) => this.host.frameMovedWithin(frameId, url2));
    on2("Page.willCheckNavigationPolicy", ({ frameId }) => this.host.navigationStarted(frameId));
    on2("Page.didCheckNavigationPolicy", ({ frameId, cancel }) => {
      if (cancel) this.host.navigationFailed(frameId, void 0, "Navigation canceled by policy check");
    });
    on2("Page.loadEventFired", ({ frameId }) => this.host.frameLifecycle(frameId, "load"));
    on2("Page.domContentEventFired", ({ frameId }) => this.host.frameLifecycle(frameId, "domcontentloaded"));
    on2("Runtime.executionContextCreated", ({ context }) => {
      if (this.emulation.javaScriptEnabled === false ? context.name === ownWorld : context.type === "normal") this.host.contextCreated(context.frameId, context.id, target);
    });
    on2("Runtime.bindingCalled", ({ name, argument, contextId }) => this.host.bindingCalled(name, argument, contextId));
    on2("Console.messageAdded", ({ message }) => {
      const { level, text: text3, source } = message;
      if (level === "error" && source === "javascript") {
        const match = /^(Unhandled Promise Rejection|[A-Z]\w*(?:Error|Exception)?): ([\s\S]*)$/.exec(text3);
        const lines = (message.stackTrace?.callFrames ?? []).map((entry) => `    at ${entry.functionName || "unknown"} (${entry.url}:${entry.lineNumber}:${entry.columnNumber})`);
        return this.host.pageError({ name: match?.[1] ?? "Error", message: match?.[2] ?? text3, stack: [text3, ...lines].join("\n") });
      }
      this.host.consoleMessage(said22(message));
    });
    on2("Worker.workerCreated", ({ workerId, url: url2 }) => {
      const worker = new WebKitWorker(target, workerId, url2, (message) => this.host.consoleMessage(message));
      target.crew.set(workerId, worker);
      this.host.workerStarted(worker);
    });
    on2("Worker.dispatchMessageFromWorker", ({ workerId, message }) => target.crew.get(workerId)?.client.receive(message));
    on2("Worker.workerTerminated", ({ workerId }) => this.workerGone(target, workerId));
    on2("Page.fileChooserOpened", ({ frameId, element }) => this.host.fileChooserOpened(frameId, { objectId: element.objectId }, /multiple/.test(element.description ?? "")));
    on2("Network.requestWillBeSent", (event) => {
      const { request: request2, requestId } = event;
      if (request2.url.startsWith("data:")) return;
      if (event.redirectResponse) this.response(requestId, event.redirectResponse);
      this.host.requestSent({
        id: requestId,
        frameId: event.frameId,
        documentId: event.type === "Document" ? event.loaderId : void 0,
        url: request2.url,
        method: request2.method,
        headers: lower(request2.headers),
        postData: request2.postData === void 0 ? void 0 : Buffer.from(request2.postData, "base64"),
        resourceType: event.type ? resourceType(event.type) : "other",
        redirectedFrom: event.redirectResponse ? requestId : void 0,
        time: event.walltime * 1e3
      });
      const paused = this.intercepted.get(requestId);
      if (paused) {
        this.intercepted.delete(requestId);
        this.pause(target, paused, event);
      } else this.sent.set(requestId, event);
    });
    on2("Network.requestIntercepted", (event) => {
      const sent = this.sent.get(event.requestId);
      if (sent) this.pause(target, event, sent);
      else this.intercepted.set(event.requestId, event);
    });
    on2("Network.responseReceived", ({ requestId, response }) => this.response(requestId, response));
    on2("Network.loadingFinished", ({ requestId, metrics }) => {
      this.sent.delete(requestId);
      const [, ipAddress, port] = /^(.*)[:.](\d+)$/.exec(metrics?.remoteAddress ?? "") ?? [];
      const seen = this.certificates.get(requestId);
      this.certificates.delete(requestId);
      this.host.requestFinished(requestId, metrics && {
        protocol: metrics.protocol,
        headersSize: metrics.responseHeaderBytesReceived,
        bodySize: metrics.responseBodyBytesReceived,
        remoteAddress: ipAddress ? { ipAddress: ipAddress.replace(/^\[|\]$/g, ""), port: Number(port) } : void 0,
        certificate: seen && { protocol: metrics.securityConnection?.protocol, subjectName: seen.subject, validFrom: seen.validFrom, validTo: seen.validUntil }
      });
    });
    on2("Network.loadingFailed", ({ requestId, errorText, canceled }) => {
      this.sent.delete(requestId);
      this.host.requestFailed(requestId, errorText || (canceled ? "Load request cancelled" : "Load failed"));
    });
    on2("Network.webSocketCreated", ({ requestId, url: url2 }) => this.host.socketOpened(requestId, url2));
    on2("Network.webSocketFrameSent", ({ requestId, response }) => this.host.socketFrame(requestId, "sent", response.payloadData));
    on2("Network.webSocketFrameReceived", ({ requestId, response }) => this.host.socketFrame(requestId, "received", response.payloadData));
    on2("Network.webSocketClosed", ({ requestId }) => this.host.socketClosed(requestId));
  }
  workerGone(target, id) {
    const worker = target.crew.get(id);
    if (!worker) return;
    target.crew.delete(id);
    worker.client.end();
    this.host.workerEnded(worker);
  }
  sent = /* @__PURE__ */ new Map();
  pausedOn = /* @__PURE__ */ new Map();
  pause(target, { requestId, request: request2 }, sent) {
    this.pausedOn.set(requestId, target);
    this.host.requestPaused({
      id: requestId,
      requestId,
      frameId: sent.frameId,
      url: request2.url,
      method: request2.method,
      headers: lower(request2.headers),
      postData: request2.postData === void 0 ? void 0 : Buffer.from(request2.postData, "base64"),
      resourceType: resourceType(sent.type ?? "Other")
    });
  }
  certificates = /* @__PURE__ */ new Map();
  response(id, response) {
    const { requestHeaders } = response;
    if (requestHeaders && Object.keys(requestHeaders).length) this.host.rawHeaders(id, "request", [...Object.entries(requestHeaders).map(([name, value2]) => ({ name, value: String(value2) })), ..."host" in lower(requestHeaders) ? [] : [{ name: "Host", value: new URL(response.url).host }]]);
    if (response.security?.certificate) this.certificates.set(id, response.security.certificate);
    const headers = lower(response.headers);
    if (headers["set-cookie"]) headers["set-cookie"] = headers["set-cookie"].replace(process.platform === "darwin" ? /,\s*(?=[^\s=;,]+=)/g : /playwright-set-cookie-separator/g, "\n");
    this.host.responseReceived({ id, url: response.url, status: response.status, statusText: response.statusText, headers, fromCache: response.source === "memory-cache" || response.source === "disk-cache", timing: response.timing && timingOf2(response.timing) });
  }
  interrupted;
  downloadAt = -Infinity;
  /** A download is a load that breaks off. WebKit sends the two as separate news in either order, and the
   *  download names a frame of a process that is already gone, so only the load says which `goto` it was. */
  loadFailed(loaderId, error) {
    const report2 = (reason) => {
      this.interrupted = void 0;
      this.host.navigationFailed(void 0, loaderId, reason);
    };
    if (error !== "Frame load interrupted") return report2(error);
    if (performance.now() - this.downloadAt < 1e3) return report2("Download is starting");
    this.interrupted = { loaderId, timer: setTimeout(report2, 250, error) };
  }
  becameDownload() {
    this.downloadAt = performance.now();
    if (!this.interrupted) return;
    clearTimeout(this.interrupted.timer);
    this.loadFailed(this.interrupted.loaderId, "Frame load interrupted");
  }
  destroyed() {
    this.context.own.delete(this);
    for (const target of this.targets.values()) target.end();
    this.markReady?.();
    this.host.closed();
  }
  async evaluate(contextId, expression) {
    return run2(this.target, "Runtime.evaluate", { expression, contextId, returnByValue: false, emulateUserGesture: true });
  }
  async call(objectId, functionDeclaration, args, returnByValue) {
    return run2(this.target, "Runtime.callFunctionOn", { objectId, functionDeclaration, arguments: args, returnByValue, emulateUserGesture: true, awaitPromise: true });
  }
  release(objectId) {
    this.target.post("Runtime.releaseObject", { objectId });
  }
  /** WebKit crashes about once in 50 times when a page leaves while a worker is still starting, so that is waited for. A worker with no script yet gets half a second. */
  async workersUp() {
    const { crew } = this.target;
    if (crew.size) await Promise.race([Promise.all([...crew.values()].map((worker) => worker.started)), new Promise((resolve22) => setTimeout(resolve22, 500).unref())]);
  }
  async navigate(frameId, url2, referrer) {
    await this.workersUp();
    try {
      const { loaderId } = await this.browser.pipe.send("Playwright.navigate", { url: url2, pageProxyId: this.id, frameId, referrer });
      return { loaderId: loaderId || void 0 };
    } catch (error) {
      return { error: error.message.replace(/^Playwright\.navigate: /, "") };
    }
  }
  async reload() {
    await this.workersUp();
    await this.target.send("Page.reload");
  }
  async history(delta) {
    await this.workersUp();
    try {
      await this.target.send(delta < 0 ? "Page.goBack" : "Page.goForward");
      return true;
    } catch (error) {
      if (/Failed to go/.test(error.message)) return false;
      throw error;
    }
  }
  async emulate(next, changed = []) {
    this.emulation = next;
    const { target } = this;
    const has = (...keys2) => keys2.some((key) => changed.includes(key));
    const jobs = [];
    if (has("viewport", "deviceScaleFactor", "isMobile") && next.viewport) jobs.push(this.applyViewport(), target.send("Page.setScreenSizeOverride", next.screen ?? next.viewport));
    if (has("media", "colorScheme", "reducedMotion", "forcedColors", "contrast")) jobs.push(...this.mediaJobs(target));
    if (has("headers")) jobs.push(target.send("Network.setExtraHTTPHeaders", { headers: this.extraHeaders() }));
    if (has("offline")) jobs.push(target.send("Network.setEmulateOfflineState", { offline: Boolean(next.offline) }));
    if (has("userAgent")) jobs.push(target.send("Page.overrideUserAgent", { value: next.userAgent }));
    if (has("credentials")) jobs.push(this.proxy("Emulation.setAuthCredentials", { credentials: next.credentials }));
    await Promise.all(jobs);
  }
  async mouse(type, x, y, button, buttons, modifiers, clickCount) {
    await this.proxy("Input.dispatchMouseEvent", { type, x, y, button, buttons, modifiers: keyModifiers(modifiers), ...type !== "move" && { clickCount } });
  }
  async wheel(x, y, deltaX, deltaY, modifiers) {
    if (this.emulation.isMobile) throw new Error("Mouse wheel is not supported in mobile WebKit");
    await this.target.send("Page.updateScrollingState");
    await this.target.send("Runtime.evaluate", { expression: "1" });
    await this.proxy("Input.dispatchWheelEvent", { x, y, deltaX, deltaY, modifiers: keyModifiers(modifiers) });
  }
  async tap(x, y, modifiers) {
    await this.proxy("Input.dispatchTapEvent", { x, y, modifiers: keyModifiers(modifiers) });
  }
  async key({ type, key, code, keyCode, location, text: text3, modifiers, repeat }) {
    await this.proxy("Input.dispatchKeyEvent", type === "up" ? { type: "keyUp", modifiers: keyModifiers(modifiers), key, windowsVirtualKeyCode: keyCode, code, isKeypad: location === 3 } : { type: "keyDown", modifiers: keyModifiers(modifiers), windowsVirtualKeyCode: keyCode, code, key, text: text3, unmodifiedText: text3, autoRepeat: repeat, macCommands: macCommands(code, modifiers).map((name) => `${name}:`), isKeypad: location === 3 });
  }
  async insertText(text3) {
    await this.target.send("Page.insertText", { text: text3 });
  }
  async screenshot({ rect, type, quality, wholePage, transparent, cssScale }) {
    if (transparent) await this.target.send("Page.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    const { dataURL } = await this.target.send("Page.snapshotRect", { ...rect, coordinateSystem: wholePage ? "Page" : "Viewport", omitDeviceScaleFactor: cssScale, ...type !== "png" && { format: type, quality: quality ?? 80 } }).catch((error) => {
      if (/Image format is not supported/.test(error.message)) return { dataURL: "" };
      throw error;
    });
    if (transparent) await this.target.send("Page.setDefaultBackgroundColorOverride", {});
    const picture = Buffer.from(dataURL.slice(dataURL.indexOf(",") + 1), "base64");
    if (!picture.length) throw new Error(`WebKit can't write a ${type} picture on this system. Take a png or a jpeg, or use Chromium.`);
    return picture;
  }
  generation = 0;
  async startScreencast(size, quality) {
    this.generation = (await this.proxy("Screencast.startScreencast", { ...size, toolbarHeight: 0, quality })).generation;
  }
  async stopScreencast() {
    await this.proxy("Screencast.stopScreencast");
  }
  async setRouting(on2) {
    this.routing = on2;
    if (this.target) await Promise.all(this.routingJobs(this.target, on2));
  }
  holder(id) {
    const target = this.pausedOn.get(id) ?? this.target;
    this.pausedOn.delete(id);
    return target;
  }
  async fulfill({ id }, { status, headers, body, fallbackType }) {
    const flat2 = Object.fromEntries(headers.map(({ name, value: value2 }) => [name, value2]));
    const type = headers.find(({ name }) => name.toLowerCase() === "content-type")?.value ?? fallbackType;
    await this.holder(id).send("Network.interceptRequestWithResponse", { requestId: id, status, statusText: "", mimeType: type.split(";")[0].trim(), headers: flat2, base64Encoded: true, content: body.toString("base64") });
  }
  async proceed({ id }, { url: url2, method, headers, postData }) {
    await this.holder(id).send("Network.interceptWithRequest", { requestId: id, url: url2, method, headers, postData: postData?.toString("base64") });
  }
  async abort({ id }, reason) {
    const errorType = reason === "aborted" ? "Cancellation" : reason === "accessdenied" ? "AccessControl" : reason === "timedout" ? "Timeout" : "General";
    await this.holder(id).send("Network.interceptRequestWithError", { requestId: id, errorType });
  }
  async body(requestId) {
    const { body, base64Encoded } = await this.target.send("Network.getResponseBody", { requestId });
    return Buffer.from(body, base64Encoded ? "base64" : "utf8");
  }
  async setInitScripts(sources) {
    this.scripts = [...sources];
    if (this.target) await this.target.send("Page.setBootstrapScript", { source: this.bootstrap() });
  }
  async addBinding(name) {
    this.bindings.push(name);
    if (this.target) await this.target.send("Runtime.addBinding", { name });
  }
  async setFileChooser(on2) {
    this.fileChooser = on2;
    await this.target.send("Page.setInterceptFileChooserDialog", { enabled: on2 });
  }
  async contentFrameId(objectId) {
    return (await this.target.send("DOM.describeNode", { objectId })).contentFrameId;
  }
  async setFiles(objectId, paths) {
    await this.browser.pipe.send("Playwright.grantFileReadAccess", { pageProxyId: this.id, paths });
    await this.target.send("DOM.setInputFiles", { objectId, paths });
  }
  async adoptNode() {
    throw new Error("WebKit hands over elements directly");
  }
  async collectGarbage() {
    await this.target.send("Heap.gc");
  }
  async pdf() {
    throw new Error("page.pdf needs Chromium");
  }
  async bringToFront() {
    this.post("Target.activate", { targetId: this.target.id });
  }
  async session() {
    throw new Error("CDP session is only available in Chromium");
  }
  async close(runBeforeUnload) {
    await this.browser.pipe.send("Playwright.closePage", { pageProxyId: this.id, runBeforeUnload }).catch(() => {
    });
  }
};
var timingOf2 = (timing) => ({ domainLookupStart: timing.domainLookupStart, domainLookupEnd: timing.domainLookupEnd, connectStart: timing.connectStart, secureConnectionStart: timing.secureConnectionStart, connectEnd: timing.connectEnd, requestStart: timing.requestStart, responseStart: timing.responseStart });
var resourceType = (type) => ({ Document: "document", StyleSheet: "stylesheet", Image: "image", Font: "font", Script: "script", XHR: "xhr", Fetch: "fetch", Ping: "ping", Beacon: "beacon", WebSocket: "websocket", EventSource: "eventsource" })[type] ?? "other";
var keyModifiers = (bits2) => (bits2 & 8 ? 1 : 0) | (bits2 & 2 ? 2 : 0) | (bits2 & 1 ? 4 : 0) | (bits2 & 4 ? 8 : 0);
function asThrown2(result) {
  const text3 = result.description ?? String(result.value);
  const match = /^([A-Z]\w*Error): ([\s\S]*)$/.exec(text3);
  const error = new Error(match?.[2] ?? text3);
  if (match) error.name = match[1];
  return error;
}
var FirefoxBrowser = class _FirefoxBrowser {
  constructor(pipe) {
    this.pipe = pipe;
    pipe.onclose = () => this.onclose();
    pipe.onmessage = ({ sessionId, method, params: params2 }) => {
      const page = sessionId && this.sessions.get(sessionId);
      if (page) page.events.emit(method, params2);
      else if (sessionId) this.trial?.(method);
      else if (method === "Browser.attachedToTarget") this.attached(params2.sessionId, params2.targetInfo);
      else if (method === "Browser.detachedFromTarget") this.detached(params2.sessionId, params2.targetId);
      else if (method === "Browser.downloadCreated") this.downloadCreated(params2);
      else if (method === "Browser.downloadFinished") this.downloads.get(params2.uuid)?.host.downloadFinished(params2.uuid, params2.canceled ? "canceled" : params2.error || void 0);
    };
  }
  pipe;
  version = "";
  onclose = () => {
  };
  contexts = /* @__PURE__ */ new Map();
  pages = /* @__PURE__ */ new Map();
  sessions = /* @__PURE__ */ new Map();
  downloads = /* @__PURE__ */ new Map();
  static async open(pipe, { proxy, firefoxUserPrefs = {} } = {}) {
    const browser = new _FirefoxBrowser(pipe);
    const [, info] = await Promise.all([
      pipe.send("Browser.enable", { attachToDefaultContext: false, userPrefs: Object.entries(firefoxUserPrefs).map(([name, value2]) => ({ name, value: value2 })) }),
      pipe.send("Browser.getInfo"),
      proxy && pipe.send("Browser.setBrowserProxy", proxyOptions(proxy))
    ]);
    browser.version = info.version.slice(info.version.indexOf("/") + 1);
    return browser;
  }
  /** On Windows about one Firefox in 70 comes up broken. The process of every page it opens dies at once, however
   *  long we wait and however often we ask, and only another Firefox helps. This opens a page to find out. */
  async opensPages() {
    const { browserContextId } = await this.pipe.send("Browser.createBrowserContext", { removeOnDetach: true });
    const answer = new Promise((resolve22) => {
      this.trial = (method) => {
        if (method === "Page.ready") resolve22(true);
        else if (method === "Page.crashed") resolve22(false);
      };
    });
    await this.pipe.send("Browser.newPage", { browserContextId });
    const opens = await Promise.race([answer, this.pipe.exited.then(() => false)]);
    this.trial = void 0;
    this.pipe.send("Browser.removeBrowserContext", { browserContextId }).catch(() => {
    });
    return opens;
  }
  trial;
  page(targetId) {
    return this.pages.get(targetId);
  }
  attached(sessionId, { targetId, browserContextId, openerId }) {
    const context = this.contexts.get(browserContextId);
    if (!context) return;
    const page = new FirefoxPage(this, context, sessionId, targetId, openerId);
    this.pages.set(targetId, page);
    this.sessions.set(sessionId, page);
    page.host = context.host.pageCreated(page);
  }
  detached(sessionId, targetId) {
    const page = this.pages.get(targetId);
    this.pages.delete(targetId);
    this.sessions.delete(sessionId);
    this.pipe.abandon(sessionId);
    page?.destroyed();
  }
  /** Closes a page without waiting for it to say so. */
  drop(page) {
    void page.close(false);
    this.detached(page.sessionId, page.id);
  }
  downloadCreated({ uuid, pageTargetId, frameId, url: url2, suggestedFileName }) {
    const page = this.pages.get(pageTargetId);
    if (!page) return;
    this.downloads.set(uuid, page.context);
    page.becameDownload(frameId);
    const owner = page.started ? page : this.pages.get(page.openerId ?? "") ?? page;
    page.context.host.downloadStarted({ pageDriver: owner, id: uuid, url: url2, name: suggestedFileName });
  }
  async newContext(options2) {
    const { browserContextId } = await this.pipe.send("Browser.createBrowserContext", { removeOnDetach: true });
    const context = new FirefoxContext(this, browserContextId, options2);
    this.contexts.set(browserContextId, context);
    await context.setUp();
    return context;
  }
  forget(id) {
    this.contexts.delete(id);
  }
  async close() {
    await this.pipe.kill();
  }
  kill() {
    void this.pipe.kill();
  }
};
function proxyOptions({ server, bypass, username, password }) {
  const url2 = new URL(server.includes("://") ? server : `http://${server}`);
  const type = { "socks5:": "socks", "socks4:": "socks4", "https:": "https" }[url2.protocol] ?? "http";
  return { type, host: url2.hostname, port: Number(url2.port) || (type === "https" ? 443 : 80), bypass: bypass?.split(",").map((domain) => domain.trim()) ?? [], username, password };
}
var permissionNames2 = {
  geolocation: ["geo"],
  notifications: ["desktop-notification"],
  push: ["push"],
  "persistent-storage": ["persistent-storage"],
  "screen-wake-lock": ["screen-wake-lock"],
  "local-network-access": ["local-network", "loopback-network"]
};
var FirefoxContext = class {
  constructor(browser, id, options2) {
    this.browser = browser;
    this.id = id;
    this.options = options2;
  }
  browser;
  id;
  options;
  host;
  /** Scripts every page of the context runs, which the browser itself hands to new pages. */
  scripts = [];
  bound = false;
  routing = false;
  headers;
  send(method, params2 = {}) {
    return this.browser.pipe.send(`Browser.${method}`, { ...params2, browserContextId: this.id });
  }
  /** Settings live on the context, so a popup has them before its first document. */
  async setUp() {
    const { emulation, proxy, login: login2, acceptDownloads, downloadsPath } = this.options;
    const { viewport, screen, deviceScaleFactor, isMobile, hasTouch, userAgent, bypassCSP, ignoreHTTPSErrors, javaScriptEnabled, locale, timezoneId, headers, credentials, offline } = emulation;
    const { colorScheme, reducedMotion, forcedColors, contrast } = emulation;
    const jobs = [this.send("setDownloadOptions", { downloadOptions: { behavior: acceptDownloads ? "saveToDisk" : "cancel", downloadsDir: downloadsPath } })];
    if (viewport) jobs.push(this.send("setDefaultViewport", { viewport: { viewportSize: viewport, screenSize: screen ?? viewport, deviceScaleFactor: deviceScaleFactor ?? 1, isMobile: Boolean(isMobile) } }));
    if (hasTouch) jobs.push(this.send("setTouchOverride", { hasTouch: true }));
    if (userAgent) jobs.push(this.send("setUserAgentOverride", { userAgent }));
    if (bypassCSP) jobs.push(this.send("setBypassCSP", { bypassCSP: true }));
    if (ignoreHTTPSErrors) jobs.push(this.send("setIgnoreHTTPSErrors", { ignoreHTTPSErrors: true }));
    if (javaScriptEnabled === false) jobs.push(this.send("setJavaScriptDisabled", { javaScriptDisabled: true }), this.send("setInitScripts", { scripts: this.inWorld([]) }));
    if (locale) jobs.push(this.send("setLocaleOverride", { locale }));
    if (timezoneId) jobs.push(this.send("setTimezoneOverride", { timezoneId }));
    if (headers) {
      this.headers = headers;
      jobs.push(this.send("setExtraHTTPHeaders", { headers: headerList2(headers) }));
    }
    if (credentials) jobs.push(this.setCredentials(credentials));
    if (offline) jobs.push(this.setOffline(true));
    if (proxy) jobs.push(this.send("setContextProxy", proxyOptions({ ...proxy, ...login2 })));
    if (colorScheme !== null) jobs.push(this.send("setColorScheme", { colorScheme: colorScheme ?? "light" }));
    jobs.push(this.send("setReducedMotion", { reducedMotion: reducedMotion ?? "no-preference" }), this.send("setForcedColors", { forcedColors: forcedColors ?? "none" }), this.send("setContrast", { contrast: contrast ?? "no-preference" }));
    await Promise.all(jobs);
  }
  setCredentials(credentials) {
    return this.send("setHTTPCredentials", { credentials: credentials?.length ? credentials.map(({ username, password, origin: origin2 }) => ({ username, password, origin: origin2 })) : null });
  }
  setOffline(offline) {
    return this.send("setOnlineOverride", { override: offline ? "offline" : "online" });
  }
  get world() {
    return this.options.emulation.javaScriptEnabled === false ? ownWorld : "";
  }
  inWorld(scripts) {
    return this.world ? [{ script: "", worldName: this.world }] : scripts.map((script) => ({ script }));
  }
  async preparePages({ scripts, binding, routing, headers }) {
    const jobs = [];
    if (headers !== this.headers) {
      this.headers = headers;
      jobs.push(this.send("setExtraHTTPHeaders", { headers: headerList2(headers ?? {}) }));
    }
    if (scripts.length !== this.scripts.length || scripts.some((source, index) => source !== this.scripts[index])) {
      this.scripts = [...scripts];
      jobs.push(this.send("setInitScripts", { scripts: this.inWorld(scripts) }));
    }
    if (binding && !this.bound) {
      this.bound = true;
      jobs.push(this.send("addBinding", { name: binding, script: "" }));
    }
    if (routing !== this.routing) {
      this.routing = routing;
      jobs.push(this.send("setRequestInterception", { enabled: routing }), this.send("setCacheDisabled", { cacheDisabled: routing }));
    }
    await Promise.all(jobs);
  }
  async newPage() {
    const { targetId } = await this.send("newPage");
    const page = this.browser.page(targetId);
    try {
      await page.ready;
      return page;
    } catch (error) {
      if (page.crashed) this.browser.drop(page);
      throw error;
    }
  }
  async cookies() {
    const { cookies: cookies2 } = await this.send("getCookies");
    return cookies2.map(({ name, value: value2, domain, path, expires, httpOnly, secure: secure2, sameSite }) => ({ name, value: value2, domain, path, expires, httpOnly, secure: secure2, sameSite }));
  }
  async setCookies(cookies2) {
    await this.send("setCookies", { cookies: cookies2.map(({ name, value: value2, domain, path, expires, httpOnly, secure: secure2, sameSite }) => ({ name, value: value2, domain, path, expires: expires === -1 ? void 0 : expires, httpOnly, secure: secure2, sameSite })) });
  }
  async clearCookies() {
    await this.send("clearCookies");
  }
  async grantPermissions(origin2, permissions) {
    const mapped = permissions.flatMap((name) => {
      if (!permissionNames2[name]) throw new Error(`Unknown permission: ${name}`);
      return permissionNames2[name];
    });
    await this.send("grantPermissions", { origin: origin2 ?? "*", permissions: mapped });
  }
  async clearPermissions() {
    await this.send("resetPermissions");
  }
  async setGeolocation(position) {
    await this.send("setGeolocationOverride", { geolocation: position ? { accuracy: 0, ...position } : null });
  }
  async cancelDownload(uuid) {
    await this.browser.pipe.send("Browser.cancelDownload", { uuid });
  }
  async close() {
    this.browser.forget(this.id);
    await this.send("removeBrowserContext").catch(() => {
    });
  }
};
var realms = 0;
var params = {
  evaluate: (expression) => ({ expression, returnByValue: false }),
  // Juggler calls plain functions, so the object that is `this` goes in as the first argument. Its name must not hide one of the page's.
  call: (objectId, declaration, args, returnByValue) => ({
    functionDeclaration: `(__bonkerThis, ...__bonkerRest) => (${declaration}).apply(__bonkerThis, __bonkerRest)`,
    returnByValue,
    args: [{ objectId: idOf2(objectId) }, ...args.map((arg) => arg.objectId ? { objectId: idOf2(arg.objectId) } : { value: arg.value })]
  })
};
var idOf2 = (objectId) => objectId.slice(objectId.indexOf("|") + 1);
async function answerOf(realm, sent) {
  const { result, exceptionDetails } = await sent.catch((error) => {
    if (error.message.includes("not serializable")) throw new Error("Object is not serializable");
    if (error.message.includes(gone2)) throw error;
    throw new Error(destroyed);
  });
  if (exceptionDetails) throw asThrown3(exceptionDetails);
  return toRemote(realm, result);
}
var said3 = (realm, { args, type, location }) => {
  const remotes = realm ? args.map((arg) => toRemote(realm, arg)) : [];
  return { type: type === "warn" ? "warning" : type, args: remotes, text: remotes.map(preview).join(" "), location: { url: location.url ?? "", lineNumber: location.lineNumber, columnNumber: location.columnNumber } };
};
var FirefoxWorker = class {
  constructor(client, url2, frameId, heard) {
    this.client = client;
    this.url = url2;
    this.frameId = frameId;
    let realm;
    this.world = new Promise((resolve22) => {
      client.on("Runtime.executionContextCreated", ({ executionContextId }) => resolve22(realm = { id: executionContextId, serial: ++realms, frameId }));
    });
    this.ready = this.world.then(() => {
    });
    client.on("Runtime.console", (event) => heard({ ...said3(realm, event), worker: this }));
  }
  client;
  url;
  frameId;
  ready;
  world;
  async run(method, params2) {
    const realm = await this.world;
    return answerOf(realm, this.client.send(method, { ...params2, executionContextId: realm.id }));
  }
  evaluate(expression) {
    return this.run("Runtime.evaluate", params.evaluate(expression));
  }
  /** A promise that a debugger call settles in a worker is only noticed once the worker wakes up by itself,
   *  five seconds later. A timer wakes it at once. */
  call(objectId, declaration, args, byValue) {
    return this.run("Runtime.callFunction", params.call(objectId, `function(...given) { setTimeout(() => {}); return (${declaration}).apply(this, given) }`, args, byValue));
  }
  release(objectId) {
    void this.world.then((realm) => this.client.post("Runtime.disposeObject", { executionContextId: realm.id, objectId: idOf2(objectId) }));
  }
};
var FirefoxPage = class {
  constructor(browser, context, sessionId, id, openerId) {
    this.browser = browser;
    this.context = context;
    this.sessionId = sessionId;
    this.id = id;
    this.openerId = openerId;
    this.ready = new Promise((resolve22, reject) => {
      this.settle = { resolve: resolve22, reject };
    });
    this.ready.catch(() => {
    });
    this.listen();
  }
  browser;
  context;
  sessionId;
  id;
  openerId;
  host;
  ready;
  /** The page is past its first document, so it counts as one. */
  started = false;
  crashed = false;
  events = new Hub();
  settle;
  mainFrameId = "";
  /** Navigations on their way in each frame, oldest first. */
  leaving = /* @__PURE__ */ new Map();
  /** The navigation behind each frame's last document request. */
  asked = /* @__PURE__ */ new Map();
  downloaded = /* @__PURE__ */ new Set();
  errorPages = /* @__PURE__ */ new Map();
  realms = /* @__PURE__ */ new Map();
  bySerial = /* @__PURE__ */ new Map();
  urls = /* @__PURE__ */ new Map();
  icons = /* @__PURE__ */ new Set();
  crew = /* @__PURE__ */ new Map();
  scripts = [];
  clockOffset;
  send(method, params2 = {}) {
    return this.browser.pipe.send(method, params2, { sessionId: this.sessionId }, this.sessionId);
  }
  post(method, params2 = {}) {
    this.send(method, params2).catch(() => {
    });
  }
  listen() {
    const on2 = (name, handler) => this.events.on(name, handler);
    let loaded = false;
    const begin2 = () => {
      if (this.started && (loaded || this.openerId)) this.settle.resolve();
    };
    on2("Page.ready", () => {
      this.started = true;
      begin2();
    });
    on2("Page.frameAttached", ({ frameId, parentFrameId }) => {
      const first = !parentFrameId && !this.mainFrameId;
      if (!parentFrameId) this.mainFrameId = frameId;
      this.host.frameAttached(frameId, parentFrameId);
      if (first) this.host.frameNavigated({ id: frameId, url: "about:blank" }, true);
    });
    on2("Page.frameDetached", ({ frameId }) => {
      this.leaving.delete(frameId);
      this.asked.delete(frameId);
      this.errorPages.get(frameId)?.();
      this.host.frameDetached(frameId);
    });
    on2("Page.navigationStarted", ({ frameId, navigationId }) => {
      if (this.downloaded.delete(navigationId)) return;
      this.leaving.set(frameId, [...this.leaving.get(frameId) ?? [], navigationId]);
      if (!this.errorPages.has(frameId)) this.host.navigationStarted(frameId, navigationId);
    });
    on2("Page.navigationCommitted", ({ frameId, navigationId, url: url2, name }) => {
      this.host.frameNavigated({ id: frameId, url: url2, name, loaderId: navigationId || void 0 }, !navigationId && url2 === "about:blank");
      const left = this.leaving.get(frameId) ?? [];
      const at = left.indexOf(navigationId);
      this.leaving.set(frameId, left.slice(at + 1));
      this.errorPages.get(frameId)?.();
      for (const [id, worker] of this.crew) if (worker.frameId === frameId) this.workerGone(id);
      for (const older of left.slice(0, Math.max(0, at))) this.host.navigationFailed(frameId, older, "Navigation is interrupted by another navigation");
    });
    on2("Page.navigationAborted", ({ frameId, navigationId, errorText }) => {
      this.leaving.set(frameId, (this.leaving.get(frameId) ?? []).filter((id) => id !== navigationId));
      const report2 = () => this.host.navigationFailed(frameId, navigationId, errorText);
      if (/^NS_(BINDING_ABORTED|ERROR_ABORT|ERROR_FAILURE)$/.test(errorText)) return report2();
      const timer = setTimeout(() => this.errorPages.get(frameId)?.(), 1e3);
      this.errorPages.set(frameId, () => {
        clearTimeout(timer);
        this.errorPages.delete(frameId);
        report2();
      });
    });
    on2("Page.sameDocumentNavigation", ({ frameId, url: url2 }) => this.host.frameMovedWithin(frameId, url2));
    on2("Page.eventFired", ({ frameId, name }) => {
      this.host.frameLifecycle(frameId, name === "load" ? "load" : "domcontentloaded");
      if (name === "load" && frameId === this.mainFrameId) {
        loaded = true;
        begin2();
      }
    });
    on2("Runtime.executionContextCreated", ({ executionContextId, auxData }) => {
      if ((auxData.name ?? "") !== this.context.world) return;
      const realm = { id: executionContextId, serial: ++realms, frameId: auxData.frameId };
      this.realms.set(executionContextId, realm);
      this.bySerial.set(String(realm.serial), realm);
      this.host.contextCreated(realm.frameId, realm, this);
    });
    const drop = (realm) => {
      if (!realm) return;
      this.realms.delete(realm.id);
      this.bySerial.delete(String(realm.serial));
      this.host.contextDestroyed(realm, this);
    };
    on2("Runtime.executionContextDestroyed", ({ executionContextId }) => drop(this.realms.get(executionContextId)));
    on2("Runtime.executionContextsCleared", () => {
      for (const realm of [...this.realms.values()]) drop(realm);
    });
    on2("Runtime.console", (event) => {
      const realm = this.realms.get(event.executionContextId);
      this.host.consoleMessage({ ...said3(realm, event), contextId: realm });
    });
    on2("Page.workerCreated", ({ workerId, frameId, url: url2 }) => {
      const line = new Line(workerId, (message) => this.send("Page.sendMessageToWorker", { frameId, workerId, message }));
      const worker = new FirefoxWorker(line, url2, frameId, (message) => this.host.consoleMessage(message));
      this.crew.set(workerId, worker);
      this.host.workerStarted(worker);
    });
    on2("Page.workerDestroyed", ({ workerId }) => this.workerGone(workerId));
    on2("Page.dispatchMessageFromWorker", ({ workerId, message }) => this.crew.get(workerId)?.client.receive(message));
    on2("Page.uncaughtError", ({ message, stack }) => {
      const match = /^(?:uncaught exception: )?([A-Za-z]\w*(?:Error|Exception)?): ([\s\S]*)$/.exec(message);
      this.host.pageError({ name: match?.[1] ?? "Error", message: match?.[2] ?? message.replace(/^uncaught exception: /, ""), stack: `${message}
${stackLines(stack)}` });
    });
    on2("Page.dialogOpened", ({ dialogId, type, message, defaultValue }) => this.host.dialogOpened({
      type,
      message,
      defaultValue: defaultValue ?? "",
      answer: async (accept, promptText) => {
        await this.send("Page.handleDialog", { dialogId, accept, promptText });
      }
    }));
    on2("Page.bindingCalled", ({ executionContextId, name, payload: payload2 }) => this.host.bindingCalled(name, payload2, this.realms.get(executionContextId)));
    on2("Page.fileChooserOpened", ({ executionContextId, element }) => {
      const realm = this.realms.get(executionContextId);
      if (realm) this.host.fileChooserOpened(realm.frameId, { objectId: toRemote(realm, element).objectId }, false);
    });
    on2("Page.crashed", () => {
      this.crashed = true;
      this.settle.reject(new Error("Page crashed"));
      this.host.crashed();
    });
    on2("Page.screencastFrame", ({ data, timestamp }) => {
      this.post("Page.screencastFrameAck");
      this.clockOffset ??= Date.now() / 1e3 - timestamp;
      this.host.screencastFrame(Buffer.from(data, "base64"), timestamp + this.clockOffset);
    });
    const socket = ({ frameId, wsid }) => `${frameId} ${wsid}`;
    const payload = ({ opcode, data }) => opcode === 2 ? Buffer.from(data, "base64") : data;
    on2("Page.webSocketCreated", (event) => this.host.socketOpened(socket(event), event.requestURL));
    on2("Page.webSocketFrameSent", (event) => this.host.socketFrame(socket(event), "sent", payload(event)));
    on2("Page.webSocketFrameReceived", (event) => this.host.socketFrame(socket(event), "received", payload(event)));
    on2("Page.webSocketClosed", (event) => this.host.socketClosed(socket(event)));
    on2("Network.requestWillBeSent", (event) => this.requestSent(event));
    on2("Network.responseReceived", ({ requestId, status, statusText, headers, fromCache, fromServiceWorker, remoteIPAddress, remotePort, timing, securityDetails }) => {
      const url2 = this.urls.get(requestId);
      if (url2 === void 0) return;
      this.host.responseReceived({
        id: requestId,
        url: url2,
        status,
        statusText,
        headers: flat(headers),
        fromCache,
        fromServiceWorker,
        timing: sinceStart(timing),
        raw: true,
        certificate: securityDetails ?? void 0,
        remoteAddress: remoteIPAddress ? { ipAddress: remoteIPAddress, port: remotePort } : void 0
      });
      this.host.rawHeaders(requestId, "response", headers.flatMap(({ name, value: value2 }) => (name.toLowerCase() === "set-cookie" ? value2.split("\n") : [value2]).map((one3) => ({ name, value: one3 }))));
    });
    on2("Network.requestFinished", ({ requestId, encodedBodySize, protocolVersion }) => {
      if (this.icons.delete(requestId)) return;
      this.urls.delete(requestId);
      this.host.requestFinished(requestId, { bodySize: encodedBodySize, protocol: protocolVersion });
    });
    on2("Network.requestFailed", ({ requestId, errorCode }) => {
      if (this.icons.delete(requestId)) return;
      this.urls.delete(requestId);
      this.host.requestFailed(requestId, errorCode);
    });
  }
  requestSent({ requestId, frameId, redirectedFrom, url: url2, method, headers, postData, navigationId, cause, internalCause, isIntercepted }) {
    if (method === "OPTIONS" && !isIntercepted || cause === "TYPE_WEBSOCKET") return;
    if (url2.endsWith("/favicon.ico")) {
      this.icons.add(requestId);
      if (isIntercepted) this.post("Network.abortInterceptedRequest", { requestId, errorCode: "aborted" });
      return;
    }
    const info = {
      frameId,
      url: url2,
      method,
      headers: flat(headers),
      postData: postData ? Buffer.from(postData, "base64") : void 0,
      resourceType: internalCause === "TYPE_INTERNAL_EVENTSOURCE" ? "eventsource" : resourceTypes[cause] ?? "other"
    };
    this.urls.set(requestId, url2);
    this.host.requestSent({ id: requestId, documentId: navigationId, redirectedFrom, time: Date.now(), ...info });
    this.host.rawHeaders(requestId, "request", headers);
    if (navigationId) this.asked.set(frameId, navigationId);
    if (isIntercepted) this.host.requestPaused({ id: requestId, requestId, ...info });
  }
  /** The browser process reports a download and the request before it. The page's process reports the
   *  navigation, so on a busy machine that news can come last. */
  becameDownload(frameId) {
    const id = this.asked.get(frameId);
    const left = this.leaving.get(frameId) ?? [];
    if (id && !left.includes(id)) this.downloaded.add(id);
    this.leaving.set(frameId, left.filter((other) => other !== id));
    this.host.navigationFailed(frameId, id, "Download is starting");
  }
  workerGone(id) {
    const worker = this.crew.get(id);
    if (!worker) return;
    this.crew.delete(id);
    worker.client.end();
    this.host.workerEnded(worker);
  }
  destroyed() {
    for (const id of [...this.crew.keys()]) this.workerGone(id);
    for (const report2 of [...this.errorPages.values()]) report2();
    if (!this.openerId) this.settle.reject(new Error(gone2));
    this.host.closed();
  }
  realmOf(objectId) {
    const realm = this.bySerial.get(objectId.split("|")[0]);
    if (!realm) throw new Error(destroyed);
    return { realm, id: idOf2(objectId) };
  }
  async evaluate(realm, expression) {
    return answerOf(realm, this.send("Runtime.evaluate", { ...params.evaluate(expression), executionContextId: realm.id }));
  }
  async call(...given2) {
    for (const { objectId } of given2[2]) if (objectId) this.realmOf(objectId);
    const { realm } = this.realmOf(given2[0]);
    return answerOf(realm, this.send("Runtime.callFunction", { ...params.call(...given2), executionContextId: realm.id }));
  }
  release(objectId) {
    const realm = this.bySerial.get(objectId.split("|")[0]);
    if (realm) this.post("Runtime.disposeObject", { executionContextId: realm.id, objectId: idOf2(objectId) });
  }
  async navigate(frameId, url2, referer) {
    try {
      const { navigationId } = await this.send("Page.navigate", { frameId, url: url2, referer });
      return { loaderId: navigationId ?? void 0 };
    } catch (error) {
      if (error instanceof ProtocolError && !error.message.includes(gone2)) return { error: error.message.replace(/^Page\.navigate: /, "") };
      throw error;
    }
  }
  async reload() {
    await this.send("Page.reload");
  }
  async history(delta) {
    return (await this.send(delta < 0 ? "Page.goBack" : "Page.goForward", { frameId: this.mainFrameId })).success;
  }
  async emulate(next, changed = []) {
    const has = (...keys2) => keys2.some((key) => changed.includes(key));
    const jobs = [];
    if (has("viewport", "deviceScaleFactor", "isMobile")) jobs.push(this.send("Page.setViewportSize", { viewportSize: next.viewport, screenSize: next.screen ?? next.viewport ?? void 0, deviceScaleFactor: next.deviceScaleFactor, isMobile: Boolean(next.isMobile) }));
    if (has("media", "colorScheme", "reducedMotion", "forcedColors", "contrast")) {
      const { media, colorScheme, reducedMotion, forcedColors, contrast } = next;
      jobs.push(this.send("Page.setEmulatedMedia", { type: media ?? "", colorScheme: colorScheme ?? void 0, reducedMotion: reducedMotion ?? void 0, forcedColors: forcedColors ?? void 0, contrast: contrast ?? void 0 }));
    }
    if (has("headers")) jobs.push(this.send("Network.setExtraHTTPHeaders", { headers: headerList2(next.headers ?? {}) }));
    if (has("offline")) jobs.push(this.context.setOffline(Boolean(next.offline)));
    if (has("userAgent")) jobs.push(this.context.send("setUserAgentOverride", { userAgent: next.userAgent ?? null }));
    if (has("credentials")) jobs.push(this.context.setCredentials(next.credentials));
    await Promise.all(jobs);
  }
  async mouse(type, x, y, button, buttons, modifiers, clickCount) {
    await this.send("Page.dispatchMouseEvent", {
      type: `mouse${type}`,
      x: Math.floor(x),
      y: Math.floor(y),
      button: type === "move" ? 0 : button === "middle" ? 1 : button === "right" ? 2 : 0,
      buttons,
      modifiers: keyModifiers2(modifiers),
      ...type !== "move" && { clickCount }
    });
  }
  async wheel(x, y, deltaX, deltaY, modifiers) {
    const main = [...this.realms.values()].find((realm) => realm.frameId === this.mainFrameId);
    if (main) await this.evaluate(main, "new Promise((done) => { const real = window.__bonkerClock?.real ?? window; real.requestAnimationFrame(() => done()); real.setTimeout(done, 500) })").catch(() => {
    });
    await this.send("Page.dispatchWheelEvent", { x: Math.floor(x), y: Math.floor(y), deltaX, deltaY, deltaZ: 0, modifiers: keyModifiers2(modifiers) });
  }
  async tap(x, y, modifiers) {
    await this.send("Page.dispatchTapEvent", { x, y, modifiers: keyModifiers2(modifiers) });
  }
  async key({ type, key, code, keyCode, location, text: text3, repeat }) {
    await this.send("Page.dispatchKeyEvent", type === "up" ? { type: "keyup", key, code, keyCode, location, repeat: false } : { type: "keydown", key, code, keyCode, location, repeat, text: text3 === "\r" ? "" : text3 });
  }
  async insertText(text3) {
    await this.send("Page.insertText", { text: text3 });
  }
  async screenshot({ rect, type, quality, transparent, cssScale }) {
    if (transparent) throw new Error("Firefox always draws a page on white, so omitBackground needs Chromium or WebKit");
    const { data } = await this.send("Page.screenshot", { mimeType: `image/${type}`, clip: rect, omitDeviceScaleFactor: cssScale, ...type !== "png" && { quality: quality ?? 80 } });
    return Buffer.from(data, "base64");
  }
  async startScreencast(size, quality) {
    this.clockOffset = void 0;
    await this.send("Page.startScreencast", { ...size, quality });
  }
  async stopScreencast() {
    await this.send("Page.stopScreencast");
  }
  async setRouting(on2) {
    await Promise.all([this.send("Network.setRequestInterception", { enabled: on2 }), this.send("Page.setCacheDisabled", { cacheDisabled: on2 })]);
  }
  async fulfill({ id }, { status, headers, body, fallbackType }) {
    const typed = headers.some(({ name }) => name.toLowerCase() === "content-type") ? headers : [...headers, { name: "content-type", value: fallbackType }];
    await this.send("Network.fulfillInterceptedRequest", { requestId: id, status, statusText: "", headers: typed, base64body: body.toString("base64") }).catch(released2);
  }
  async proceed({ id }, { url: url2, method, headers, postData }) {
    await this.send("Network.resumeInterceptedRequest", { requestId: id, url: url2, method, headers: headers && headerList2(headers), postData: postData?.toString("base64") }).catch(released2);
  }
  async abort({ id }, reason) {
    await this.send("Network.abortInterceptedRequest", { requestId: id, errorCode: reason }).catch(released2);
  }
  async body(requestId) {
    const { base64body, evicted } = await this.send("Network.getResponseBody", { requestId });
    if (evicted) throw new Error("Firefox no longer holds the body of this response");
    return Buffer.from(base64body, "base64");
  }
  async setInitScripts(sources) {
    const own3 = sources.slice(this.context.scripts.length);
    if (own3.length === this.scripts.length && own3.every((source, index) => source === this.scripts[index])) return;
    this.scripts = own3;
    await this.send("Page.setInitScripts", { scripts: own3.map((script) => ({ script })) });
  }
  async addBinding(name) {
    await this.send("Page.addBinding", { name, script: "" });
  }
  async setFileChooser(on2) {
    await this.send("Page.setInterceptFileChooserDialog", { enabled: on2 });
  }
  async contentFrameId(objectId) {
    const { realm, id } = this.realmOf(objectId);
    return (await this.send("Page.describeNode", { frameId: realm.frameId, objectId: id })).contentFrameId;
  }
  async setFiles(objectId, files2) {
    const { realm, id } = this.realmOf(objectId);
    await this.send("Page.setFileInputFiles", { frameId: realm.frameId, objectId: id, files: files2 });
  }
  async adoptNode() {
    throw new Error("Firefox hands over elements directly");
  }
  async collectGarbage() {
    await this.send("Heap.collectGarbage");
  }
  async pdf() {
    throw new Error("page.pdf needs Chromium");
  }
  async bringToFront() {
    await this.send("Page.bringToFront");
  }
  async session() {
    throw new Error("CDP session is only available in Chromium");
  }
  async close(runBeforeUnload) {
    await this.send("Page.close", { runBeforeUnload }).catch(() => {
    });
  }
};
var gone2 = "Target page, context or browser has been closed";
var destroyed = "Execution context was destroyed, most likely because of a navigation";
var released2 = (error) => {
  if (!/Cannot find request|has been closed/.test(error.message)) throw error;
};
var headerList2 = (headers) => Object.entries(headers).map(([name, value2]) => ({ name, value: value2 }));
var flat = (headers) => {
  const out = {};
  for (const { name, value: value2 } of headers) {
    const key = name.toLowerCase();
    out[key] = key in out ? `${out[key]}${key === "set-cookie" ? "\n" : ", "}${value2}` : value2;
  }
  return out;
};
function sinceStart(timing) {
  const at = (time) => time ? (time - timing.startTime) / 1e3 : -1;
  const { startTime: _, ...steps } = timing;
  return Object.fromEntries(Object.entries(steps).map(([name, time]) => [name, at(time)]));
}
var resourceTypes = {
  TYPE_DOCUMENT: "document",
  TYPE_SUBDOCUMENT: "document",
  TYPE_REFRESH: "document",
  TYPE_SCRIPT: "script",
  TYPE_STYLESHEET: "stylesheet",
  TYPE_IMAGE: "image",
  TYPE_IMAGESET: "image",
  TYPE_FONT: "font",
  TYPE_MEDIA: "media",
  TYPE_XMLHTTPREQUEST: "xhr",
  TYPE_FETCH: "fetch",
  TYPE_BEACON: "beacon",
  TYPE_CSP_REPORT: "cspreport",
  TYPE_WEB_MANIFEST: "manifest"
};
var keyModifiers2 = (bits2) => bits2 & 3 | (bits2 & 8 ? 4 : 0) | (bits2 & 4 ? 8 : 0);
function toRemote(realm, { objectId, type, subtype, value: value2, unserializableValue }) {
  if (objectId) return { type, subtype, objectId: `${realm.serial}|${objectId}`, description: subtype ? subtype[0].toUpperCase() + subtype.slice(1) : type === "object" ? "Object" : void 0 };
  if (unserializableValue) return { type: "number", value: Number(unserializableValue), description: unserializableValue };
  return value2 === null ? { type: "object", subtype: "null", value: value2 } : { type: typeof value2, value: value2 };
}
var stackLines = (stack) => stack.split("\n").filter(Boolean).map((line) => line.replace(/^([^@]*)@(.*)$/, (_, name, at) => `    at ${name || "unknown"} (${at})`)).join("\n");
function asThrown3({ text: text3, stack, value: value2 }) {
  const error = new Error(text3 ?? (typeof value2 === "string" ? value2 : JSON.stringify(value2)));
  if (stack) error.stack = `${error.message}
${stackLines(stack)}`;
  return error;
}
var gone3 = "Target page, context or browser has been closed";
var Line2 = class _Line {
  constructor(socket) {
    this.socket = socket;
    this.ended = new Promise((resolve22) => socket.addEventListener("close", () => {
      this.end();
      resolve22();
    }));
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(String(data));
      const asked = message.id === void 0 ? void 0 : this.waiting.get(message.id);
      if (!asked) return this.onmessage(message);
      this.waiting.delete(message.id);
      if (message.error) asked.reject(new ProtocolError(asked.method, message.error.message));
      else {
        asked.now?.(message.result);
        asked.resolve(message.result);
      }
    });
  }
  socket;
  onmessage = () => {
  };
  onclose = () => {
  };
  nextId = 0;
  closed = false;
  waiting = /* @__PURE__ */ new Map();
  ended;
  /** `address` is the browser's http port, or the ws address it printed when it started. */
  static async open(address, { headers, signal } = {}) {
    const url2 = /^wss?:/i.test(address) ? address : await socketOf(address, headers, signal);
    const socket = new WebSocket(url2, headers ? { headers } : void 0);
    await new Promise((resolve22, reject) => {
      const stop = () => {
        socket.close();
        reject(signal.reason);
      };
      signal?.addEventListener("abort", stop, { once: true });
      socket.addEventListener("open", () => {
        signal?.removeEventListener("abort", stop);
        resolve22();
      }, { once: true });
      socket.addEventListener("error", (event) => {
        signal?.removeEventListener("abort", stop);
        reject(new Error(`No browser answers at ${url2}${event.message ? ` (${event.message})` : ""}`));
      }, { once: true });
    });
    return new _Line(socket);
  }
  send(method, params2 = {}, extra = {}, owner, now2) {
    if (this.closed) return Promise.reject(new ProtocolError(method, gone3));
    const id = ++this.nextId;
    const answer = new Promise((resolve22, reject) => this.waiting.set(id, { resolve: resolve22, reject, method, owner, now: now2 }));
    this.socket.send(JSON.stringify({ id, method, params: params2, ...extra }));
    return answer;
  }
  abandon(owner) {
    for (const [id, asked] of this.waiting) if (asked.owner === owner) {
      this.waiting.delete(id);
      asked.reject(new ProtocolError(asked.method, gone3));
    }
  }
  end() {
    if (this.closed) return;
    this.closed = true;
    for (const { reject, method } of this.waiting.values()) reject(new ProtocolError(method, gone3));
    this.waiting.clear();
    this.onclose();
  }
  /** Hangs up. The browser drops our settings and keeps running. */
  kill() {
    this.socket.close();
    this.end();
    return Promise.race([this.ended, new Promise((resolve22) => {
      setTimeout(resolve22, 1e3).unref();
    })]);
  }
};
async function socketOf(address, headers, signal) {
  const url2 = new URL(/^https?:/i.test(address) ? address : `http://${address}`);
  if (!url2.pathname.endsWith("/json/version")) url2.pathname = `${url2.pathname.replace(/\/$/, "")}/json/version`;
  const answer = await fetch(url2, { headers, signal }).catch((error) => {
    if (signal?.aborted) throw signal.reason;
    throw new Error(`No browser answers at ${address} (${error.cause?.code ?? error.message}). Start it with --remote-debugging-port and a --user-data-dir of its own`);
  });
  const found = answer.ok ? (await answer.json().catch(() => ({}))).webSocketDebuggerUrl : void 0;
  if (!found) throw new Error(`${address} answered ${answer.status} without a browser's address. If this is a browser, pass its ws:// address instead`);
  return found;
}
var cacheDir = () => {
  const set = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (set && set !== "0") return set;
  if (windows) return join6(process.env.LOCALAPPDATA ?? join6(homedir(), "AppData/Local"), "ms-playwright");
  return process.platform === "darwin" ? join6(homedir(), "Library/Caches/ms-playwright") : join6(process.env.XDG_CACHE_HOME ?? join6(homedir(), ".cache"), "ms-playwright");
};
function newest(prefix, files2) {
  const root = cacheDir();
  if (!existsSync3(root)) return;
  const builds = readdirSync2(root).filter((name) => name.startsWith(`${prefix}-`) && /-\d+$/.test(name)).sort((a, b) => Number(b.slice(prefix.length + 1)) - Number(a.slice(prefix.length + 1)));
  for (const build of builds) {
    if (!existsSync3(join6(root, build, "INSTALLATION_COMPLETE"))) continue;
    for (const file of files2) if (existsSync3(join6(root, build, file))) return join6(root, build, file);
  }
}
var systemChrome = () => [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ...windows ? [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"]].flatMap((folder) => folder ? [join6(folder, "Google/Chrome/Application/chrome.exe")] : []) : []
].find((path) => existsSync3(path));
var shell = ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux/headless_shell", "chrome-headless-shell-mac-arm64/chrome-headless-shell", "chrome-headless-shell-mac-x64/chrome-headless-shell", "chrome-mac/headless_shell", "chrome-headless-shell-win64/chrome-headless-shell.exe", "chrome-headless-shell-linux-arm64/chrome-headless-shell"];
var full = ["chrome-linux64/chrome", "chrome-linux/chrome", "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-mac/Chromium.app/Contents/MacOS/Chromium", "chrome-win64/chrome.exe", "chrome-linux-arm64/chrome"];
function findBrowser(engine, options2 = {}) {
  if (options2.executablePath) return options2.executablePath;
  const fromEnv = process.env[`BONKER_${engine.toUpperCase()}`];
  if (fromEnv) return fromEnv;
  let found;
  if (engine === "webkit") found = newest("webkit", ["pw_run.sh", "Playwright.exe"]);
  else if (engine === "firefox") found = newest("firefox", ["firefox/firefox", "firefox/Nightly.app/Contents/MacOS/firefox", "firefox/firefox.exe"]);
  else if (options2.channel?.startsWith("chrome")) found = systemChrome();
  else {
    const wantsFull = options2.headless === false || options2.channel === "chromium";
    found = wantsFull ? newest("chromium", full) : newest("chromium_headless_shell", shell) ?? newest("chromium", full);
    found ??= systemChrome();
  }
  if (!found) throw new Error(`No ${{ chromium: "Chromium", webkit: "WebKit", firefox: "Firefox" }[engine]} build found on this machine.
Install one with: npx playwright install ${engine}`);
  return found;
}
var chromiumArgs = (options2) => [
  "--remote-debugging-pipe",
  "--no-first-run",
  "--no-default-browser-check",
  "--no-startup-window",
  "--no-service-autorun",
  "--disable-field-trial-config",
  "--disable-background-networking",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-back-forward-cache",
  "--disable-breakpad",
  "--disable-client-side-phishing-detection",
  "--disable-component-extensions-with-background-pages",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-dev-shm-usage",
  "--disable-extensions",
  "--disable-hang-monitor",
  "--disable-ipc-flooding-protection",
  "--disable-popup-blocking",
  "--disable-prompt-on-repost",
  "--disable-search-engine-choice-screen",
  "--disable-infobars",
  "--allow-pre-commit-input",
  // One process per tab: every frame answers on the page's own session.
  "--disable-site-isolation-trials",
  "--disable-features=AcceptCHFrame,AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,DialMediaRouteProvider,GlobalMediaControls,HttpsUpgrades,IsolateOrigins,site-per-process,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,Translate,AutoDeElevate,OptimizationHints,RenderDocument",
  "--enable-features=CDPScreenshotNewSurface",
  "--force-color-profile=srgb",
  "--metrics-recording-only",
  "--password-store=basic",
  "--use-mock-keychain",
  "--export-tagged-pdf",
  "--edge-skip-compat-layer-relaunch",
  "--enable-automation",
  "--unsafely-disable-devtools-self-xss-warnings",
  ...options2.headless === false ? [] : ["--headless", "--hide-scrollbars", "--mute-audio", "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4"],
  ...options2.chromiumSandbox ? [] : ["--no-sandbox"],
  ...options2.devtools ? ["--auto-open-devtools-for-tabs"] : []
];
function start(engine, options2 = {}) {
  const command = findBrowser(engine, options2);
  const env = { ...process.env, ...options2.env };
  const folder = scratch("browser");
  let args;
  if (engine === "chromium") {
    args = [...chromiumArgs(options2), `--user-data-dir=${options2.profile || folder}`];
    if (options2.proxy) args.push(`--proxy-server=${options2.proxy.server}`, `--proxy-bypass-list=${["<-loopback>", options2.proxy.bypass].filter(Boolean).join(";")}`);
  } else if (engine === "firefox") {
    delete env.SNAP_NAME;
    delete env.SNAP_INSTANCE_NAME;
    args = ["-no-remote", ...options2.headless === false ? ["-wait-for-browser", "-foreground"] : ["-headless"], "-profile", folder, "-juggler-pipe", "-silent"];
  } else {
    env.CURL_COOKIE_JAR_PATH ??= join6(folder, "cookiejar.db");
    args = ["--inspector-pipe", "--no-startup-window", ...options2.headless === false ? [] : ["--headless"], ...process.platform === "darwin" ? [`--user-data-dir=${folder}`] : windows ? ["--disable-accelerated-compositing"] : []];
  }
  const drop = options2.ignoreDefaultArgs;
  if (drop === true) args = args.filter((arg) => /pipe|profile|user-data-dir/.test(arg) || arg === folder);
  else if (drop) args = args.filter((arg) => !drop.includes(arg));
  args.push(...options2.args ?? []);
  const pipe = command.endsWith(".sh") ? new Pipe("/bin/bash", [command, ...args], env) : new Pipe(command, args, env);
  const cleanup = () => discard(folder);
  void pipe.exited.then(cleanup);
  return { pipe, cleanup };
}
var Browser = class extends Emitter {
  /** @internal */
  constructor(_driver, type) {
    super();
    this._driver = _driver;
    this.type = type;
    _driver.onclose = () => {
      this.connected = false;
      for (const context of this.all) for (const page of context.pages()) page.closed();
      this.emit("disconnected", this);
    };
  }
  _driver;
  type;
  all = /* @__PURE__ */ new Set();
  connected = true;
  /** @internal */
  _slowMo = 0;
  /** @internal */
  _headed = false;
  /** @internal */
  _proxy;
  /** @internal */
  _downloadsPath;
  recording;
  browserType() {
    return this.type;
  }
  version() {
    return this._driver.version;
  }
  isConnected() {
    return this.connected;
  }
  contexts() {
    return [...this.all];
  }
  async newContext(options2 = {}) {
    return this._claim(await this._spare(options2));
  }
  /** A context made ahead of time. Nobody hears of it until a test takes it. @internal */
  async _spare(options2 = {}) {
    if (!this.connected) throw new Error("browser.newContext: Target page, context or browser has been closed");
    return BrowserContext.open(this, { ...ambient.contextOptions, ...options2 });
  }
  keep(context) {
    context._ownsBrowser = true;
    this.all.add(context);
    return context;
  }
  /** @internal */
  async _ownContext(options2) {
    return this.keep(await BrowserContext.open(this, options2, true));
  }
  /** @internal */
  async _join() {
    return this.keep(await BrowserContext.joined(this));
  }
  /** @internal */
  _claim(context) {
    this.all.add(context);
    ambient.opened?.(context);
    return context;
  }
  /** A page in a context of its own. Closing the page closes the context with it. */
  async newPage(options2 = {}) {
    const context = await this.newContext(options2);
    const page = await context.newPage();
    page.events.once("close", () => {
      void context.close();
    });
    return page;
  }
  /** @internal */
  _contextClosed(context) {
    this.all.delete(context);
  }
  async raw(call) {
    if (!this._driver.session) throw new Error(`browser.${call}: CDP session is only available in Chromium`);
    return new CDPSession(await this._driver.session());
  }
  newBrowserCDPSession() {
    return this.raw("newBrowserCDPSession");
  }
  /** Records what Chromium's own profiler sees, in the file format its Performance panel opens. */
  async startTracing(page, { categories, path, screenshots } = {}) {
    if (this.recording) throw new Error("browser.startTracing: Cannot start recording trace while already recording trace.");
    const session = page ? new CDPSession(await page.driver.session()) : await this.raw("startTracing");
    this.recording = { session, path };
    const wanted = [...categories ?? traceCategories, ...screenshots ? ["disabled-by-default-devtools.screenshot"] : []];
    await session.send("Tracing.start", { transferMode: "ReturnAsStream", categories: wanted.join(",") });
  }
  async stopTracing() {
    if (!this.recording) throw new Error("browser.stopTracing: Tracing was not started.");
    const { session, path } = this.recording;
    this.recording = void 0;
    const [{ stream }] = await Promise.all([new Promise((resolve22) => session.once("Tracing.tracingComplete", resolve22)), session.send("Tracing.end")]);
    const parts = [];
    for (let end = false; !end; ) {
      const { data, base64Encoded, eof } = await session.send("IO.read", { handle: stream });
      parts.push(Buffer.from(data, base64Encoded ? "base64" : "utf8"));
      end = eof;
    }
    await session.send("IO.close", { handle: stream });
    await session.detach();
    const trace = Buffer.concat(parts);
    if (path) {
      await mkdir7(dirname7(path), { recursive: true });
      await writeFile6(path, trace);
    }
    return trace;
  }
  async close({ reason } = {}) {
    if (reason) for (const context of this.all) for (const page of context.pages()) page._endWith(reason);
    await Promise.all([...this.all].map((context) => context._videos.size || context._recorders.size ? context.close() : void 0));
    await this._driver.close();
  }
  async [Symbol.asyncDispose]() {
    await this.close();
  }
};
var traceCategories = ["-*", "devtools.timeline", "v8.execute", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "toplevel", "blink.console", "blink.user_timing", "latencyInfo", "disabled-by-default-devtools.timeline.stack", "disabled-by-default-v8.cpu_profiler", "disabled-by-default-v8.cpu_profiler.hires"];
var BrowserType = class {
  constructor(engine) {
    this.engine = engine;
  }
  engine;
  name() {
    return this.engine;
  }
  executablePath() {
    return findBrowser(this.engine);
  }
  async launch(options2 = {}) {
    return (await this.begin(options2)).browser;
  }
  async begin(options2) {
    options2 = { ...ambient.launchOptions, ...options2 };
    refuse("browserType.launch", gapsOf("BrowserType", "launch"), [options2]);
    for (const name of ["handleSIGINT", "handleSIGTERM", "handleSIGHUP"]) if (options2[name] === false) throw new Error(`browserType.launch: ${name}: false is not possible, because Bonker always ends its browsers with the process that opened them`);
    let { pipe } = start(this.engine, options2);
    let timer;
    let over = false;
    const connect = async () => {
      if (this.engine !== "firefox") return this.engine === "chromium" ? ChromiumBrowser.open(pipe) : WebKitBrowser.open(pipe);
      for (let tries = 1; ; tries++) {
        const driver = await FirefoxBrowser.open(pipe, options2);
        if (!windows || tries === 3 || await driver.opensPages()) return driver;
        await pipe.kill();
        globalThis.__replaced = (globalThis.__replaced ?? 0) + 1; if (over) throw new Error("The launch was given up");
        pipe = start(this.engine, options2).pipe;
      }
    };
    try {
      const open = connect();
      open.catch(() => {
      });
      const limit = options2.timeout ?? 18e4;
      const driver = await (limit ? Promise.race([open, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`browserType.launch: Timeout ${limit}ms exceeded.`)), limit);
      })]) : open);
      const browser = new Browser(driver, this);
      browser._slowMo = options2.slowMo ?? 0;
      browser._headed = options2.headless === false;
      browser._proxy = options2.proxy;
      browser._downloadsPath = options2.downloadsPath;
      return { browser, process: pipe.process };
    } catch (error) {
      over = true;
      void pipe.kill();
      throw new Error(`browserType.launch: ${error.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  /** A browser that keeps what it learns, logins included, in `folder`. An empty name uses a folder that goes away again. */
  async launchPersistentContext(folder, options2 = {}) {
    if (folder && this.engine !== "chromium") throw new Error("browserType.launchPersistentContext: Bonker keeps a profile folder in Chromium only. Pass an empty string for one that goes away again");
    if (folder) await mkdir7(folder, { recursive: true });
    const browser = (await this.begin({ ...options2, profile: folder && resolve2(folder) })).browser;
    try {
      const context = this.engine === "chromium" ? await browser._ownContext(options2) : await browser.newContext(options2);
      if (this.engine !== "chromium") context.on("close", () => {
        void browser.close();
      });
      if (!context.pages().length) await context.newPage();
      return context;
    } catch (error) {
      await browser.close();
      throw error;
    }
  }
  /** Joins a Chromium somebody else started, at its http port or its ws address. Its tabs are in `contexts()[0]`.
   *  Closing the result ends the visit: the browser and every tab in it stay open. */
  async connectOverCDP(address, options2 = {}) {
    const call = "browserType.connectOverCDP";
    if (typeof address !== "string") {
      options2 = address;
      address = options2.endpointURL ?? options2.wsEndpoint ?? "";
    }
    refuse(call, gapsOf("BrowserType", "connectOverCDP"), [address, options2]);
    if (this.engine !== "chromium") throw new Error(`${call}: Connecting over CDP is only supported in Chromium.`);
    if (!address) throw new Error(`${call}: Name the browser to connect to, such as http://127.0.0.1:9222`);
    const limit = options2.timeout ?? 3e4;
    const over = new AbortController();
    const timer = limit ? setTimeout(() => over.abort(new Error(`Timeout ${limit}ms exceeded.`)), limit) : void 0;
    let line;
    try {
      const work = (async () => {
        line = await Line2.open(address, { headers: options2.headers, signal: over.signal });
        const driver = await ChromiumBrowser.open(line, true);
        const browser = new Browser(driver, this);
        browser._slowMo = options2.slowMo ?? 0;
        browser._headed = driver.headed;
        await browser._join();
        return browser;
      })();
      work.catch(() => {
      });
      return await Promise.race([work, new Promise((_, reject) => {
        over.signal.addEventListener("abort", () => reject(over.signal.reason));
      })]);
    } catch (error) {
      void line?.kill();
      throw new Error(`${call}: ${error.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  /** A browser other processes can join with `connect`. It listens on this machine only. */
  async launchServer(options2 = {}) {
    refuse("browserType.launchServer", gapsOf("BrowserType", "launchServer"), [options2]);
    if (this.engine !== "chromium") throw new Error("browserType.launchServer: Bonker can share Chromium only");
    const port = options2.port || await freePort();
    const { browser, process: process2 } = await this.begin({ ...options2, args: [...options2.args ?? [], `--remote-debugging-port=${port}`] });
    for (const end = Date.now() + 1e4; ; ) {
      const address = await fetch(`http://127.0.0.1:${port}/json/version`).then((answer) => answer.json()).catch(() => void 0);
      if (address) return new BrowserServer(browser, process2, address.webSocketDebuggerUrl);
      if (Date.now() > end) {
        await browser.close();
        throw new Error(`browserType.launchServer: The browser did not open port ${port}`);
      }
      await new Promise((next) => setTimeout(next, 20));
    }
  }
  /** Joins a browser at its ws address. Bonker speaks the browser's own protocol, so the address is the browser's, or that of `launchServer`. */
  async connect(address, options2 = {}) {
    if (typeof address !== "string") {
      options2 = address;
      address = options2.wsEndpoint ?? "";
    }
    refuse("browserType.connect", gapsOf("BrowserType", "connect"), [address, options2]);
    if (!/\/devtools\/browser\//.test(address)) throw new Error(`browserType.connect: ${address || "An empty address"} is not a browser's own address (ws://\u2026/devtools/browser/\u2026). Bonker can't speak to a Playwright server. Use connectOverCDP with the browser's port, or launchServer`);
    return this.connectOverCDP(address, { headers: options2.headers, slowMo: options2.slowMo, timeout: options2.timeout }).catch((error) => {
      throw new Error(error.message.replace("connectOverCDP", "connect"));
    });
  }
};
var freePort = () => new Promise((resolve22, reject) => {
  const server = createServer().once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve22(port));
  });
});
var BrowserServer = class extends Emitter {
  /** @internal */
  constructor(browser, child, address) {
    super();
    this.browser = browser;
    this.child = child;
    this.address = address;
    browser.on("disconnected", () => this.emit("close"));
  }
  browser;
  child;
  address;
  wsEndpoint() {
    return this.address;
  }
  process() {
    return this.child;
  }
  async close() {
    await this.browser.close();
  }
  async kill() {
    await this.browser.close();
  }
  async [Symbol.asyncDispose]() {
    await this.close();
  }
};
var chromium = new BrowserType("chromium");
var webkit = new BrowserType("webkit");
var firefox = new BrowserType("firefox");
var request = { newContext: async (options2 = {}) => {
  refuse("request.newContext", gapsOf("APIRequest", "newContext"), [options2]);
  options2 = { ...ambient.contextOptions, ...options2 };
  if (typeof options2.storageState === "string") options2 = { ...options2, storageState: JSON.parse(await (await import("node:fs/promises")).readFile(options2.storageState, "utf8")) };
  return new APIRequestContext(() => options2);
} };

// dist/chunk-P2GECNMY.js
init_chunk_NUXUPAHZ();
init_chunk_VARGA2JN();
import { readFile as readFile4 } from "node:fs/promises";
import { fileURLToPath as fileURLToPath2 } from "node:url";
var list = (value2) => value2 === void 0 || value2 === null ? [] : Array.isArray(value2) ? value2 : [value2];
function defineConfig(...configs) {
  let out = {};
  for (const next of configs) {
    const servers = [...list(out.webServer), ...list(next.webServer)];
    out = { ...out, ...next, use: { ...out.use, ...next.use }, expect: { ...out.expect, ...next.expect }, ...servers.length && { webServer: Array.isArray(next.webServer) || servers.length > 1 ? servers : servers[0] } };
  }
  return out;
}
var Selectors = class {
  /** `script` builds an object with `query` and `queryAll`. Register it before the page opens; `name=body` then calls it. */
  async register(name, script, options2) {
    refuse("selectors.register", gapsOf("Selectors", "register"), [name, script, options2]);
    if (typeof script === "function") return registerEngine(name, `(${script})()`);
    const text3 = typeof script === "string" ? script : script.content ?? (script.path !== void 0 ? await readFile4(script.path, "utf8") : void 0);
    if (text3 === void 0) throw new Error("Either path or content property must be present");
    registerEngine(name, `(0, eval)(${JSON.stringify(text3)})`);
  }
  setTestIdAttribute(name) {
    setTestIdAttribute(name);
  }
};
var selectors = new Selectors();
function callSite() {
  const prepare = Error.prepareStackTrace;
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 30;
  Error.prepareStackTrace = (_, frames2) => frames2;
  const frames = new Error().stack;
  Error.prepareStackTrace = prepare;
  Error.stackTraceLimit = limit;
  for (const frame of frames) {
    const name = frame.getFileName() ?? "";
    if (!name || name.startsWith("node:") || name.startsWith(own2)) continue;
    return { file: name.startsWith("file:") ? fileURLToPath2(name.replace(/\?.*$/, "")) : name, line: frame.getLineNumber() ?? 0, column: frame.getColumnNumber() ?? 0 };
  }
  return { file: "", line: 0, column: 0 };
}
var own2 = import.meta.url.slice(0, import.meta.url.lastIndexOf("/") + 1);
var Suite = class _Suite {
  constructor(title, kind2, location, parent) {
    this.title = title;
    this.kind = kind2;
    this.location = location;
    this.parent = parent;
  }
  title;
  kind;
  location;
  parent;
  entries = [];
  hooks = [];
  use = [];
  modifiers = [];
  annotations = [];
  tag = [];
  lock = [];
  mode = "none";
  retries;
  timeout;
  only = false;
  chain() {
    return this.parent ? [...this.parent.chain(), this] : [this];
  }
  tests() {
    return this.entries.flatMap((entry) => entry instanceof _Suite ? entry.tests() : [entry]);
  }
  titlePath() {
    return this.chain().map((suite) => suite.title).filter(Boolean);
  }
};
var TestCase = class {
  constructor(title, fn, location, parent, type) {
    this.title = title;
    this.fn = fn;
    this.location = location;
    this.parent = parent;
    this.type = type;
  }
  title;
  fn;
  location;
  parent;
  type;
  only = false;
  timeout;
  expectedStatus = "passed";
  annotations = [];
  own = [];
  lock = [];
  id = "";
  titlePath() {
    return [...this.parent.titlePath(), this.title];
  }
  /** Names of what this test needs for itself. Two tests that share one never run at the same time. */
  locks() {
    return [.../* @__PURE__ */ new Set([...this.parent.chain().flatMap((suite) => suite.lock), ...this.lock])];
  }
  tags() {
    return [...new Set([...this.titlePath().join(" ").matchAll(/(?:^|\s)(@\S+)/g)].map((match) => match[1]).concat(this.parent.chain().flatMap((suite) => suite.tag), this.own))];
  }
};
var reading = {};
var here = (what) => {
  if (!reading.group) throw new Error(`Bonker did not expect ${what} to be called here. Tests are declared at the top of a test file that \`bonker test\` runs.`);
  return reading.group;
};
var list2 = (value2) => value2 === void 0 ? [] : Array.isArray(value2) ? value2 : [value2];
var TestTypeImpl = class _TestTypeImpl {
  constructor(tables) {
    this.tables = tables;
    const test2 = (title, details, fn) => {
      this.add("test", title, details, fn);
    };
    test2._type = this;
    test2.expect = expect;
    test2.only = (title, details, fn) => {
      this.add("only", title, details, fn);
    };
    for (const kind2 of ["skip", "fixme", "fail", "slow"]) test2[kind2] = (...args) => this.modify(kind2, args);
    test2.fail.only = (title, details, fn) => {
      const added = this.add("only", title, details, fn);
      added.annotations.push({ type: "fail" });
      added.expectedStatus = "failed";
    };
    test2.setTimeout = (timeout) => {
      if (state.info) state.info.setTimeout(timeout);
      else here("test.setTimeout()").timeout = timeout;
    };
    for (const kind2 of ["beforeAll", "afterAll", "beforeEach", "afterEach"]) test2[kind2] = (title, fn) => {
      here(`test.${kind2}()`).hooks.push({ kind: kind2, fn: typeof title === "function" ? title : fn, title: typeof title === "string" ? title : void 0, location: callSite(), type: this });
    };
    test2.use = (options2) => {
      here("test.use()").use.push(options2);
    };
    test2.extend = (...tables2) => new _TestTypeImpl([...this.tables, ...tables2]).test;
    test2.info = () => {
      if (!state.info) throw new Error("test.info() can only be called while test is running");
      return state.info;
    };
    test2.step = async (title, body, options2 = {}) => {
      refuse("test.step", gapsOf("TestType", "step"), [title, body, options2]);
      const { stack: from = "" } = new Error();
      const done = state.info?._startStep(title);
      const annotations = [];
      const step = {
        annotations,
        titlePath: [...state.info?.titlePath ?? [], ...done?.above ?? [], title],
        skip: (condition = true, description) => {
          if (!condition) return;
          annotations.push({ type: "skip", description });
          throw new StepSkip();
        },
        attach: async (name, options22) => {
          await state.info?.attach(name, options22);
        }
      };
      try {
        const work = Promise.resolve().then(() => done ? done.run(() => body(step)) : body(step));
        let timer;
        const result = await (options2.timeout ? Promise.race([work, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Step timeout of ${options2.timeout}ms exceeded.`)), options2.timeout);
        })]).finally(() => clearTimeout(timer)) : work);
        done?.();
        return result;
      } catch (error) {
        if (error instanceof StepSkip) {
          done?.();
          return void 0;
        }
        if (options2.box && error instanceof Error) error.stack = `${error.name}: ${error.message}
${from.split("\n").slice(2).join("\n")}`;
        done?.(error);
        throw error;
      }
    };
    test2.step.skip = async () => {
    };
    test2.describe = this.describe("none");
    test2.describe.only = this.describe("none", { only: true });
    test2.describe.skip = this.describe("none", { mark: "skip" });
    test2.describe.fixme = this.describe("none", { mark: "fixme" });
    test2.describe.serial = this.describe("serial");
    test2.describe.serial.only = this.describe("serial", { only: true });
    test2.describe.parallel = this.describe("parallel");
    test2.describe.parallel.only = this.describe("parallel", { only: true });
    test2.describe.configure = (options2) => {
      const group = here("test.describe.configure()");
      if (options2.mode) group.mode = options2.mode;
      if (options2.retries !== void 0) group.retries = options2.retries;
      if (options2.timeout !== void 0) group.timeout = options2.timeout;
      group.lock.push(...list2(options2.lock));
    };
    test2.abort = (message = "Aborted") => {
      throw new Error(message);
    };
    this.test = test2;
  }
  tables;
  test;
  add(kind2, title, details, fn) {
    const parent = here("test()");
    refuse("test", gapsOf("TestType", "only"), [title, details]);
    const body = (typeof details === "function" ? details : fn) ?? (() => {
    });
    const test2 = new TestCase(title, body, callSite(), parent, this);
    if (typeof details === "object") {
      test2.own = list2(details.tag);
      test2.annotations.push(...list2(details.annotation));
      test2.lock.push(...list2(details.lock));
    }
    if (kind2 === "only") test2.only = true;
    if (kind2 === "skip" || kind2 === "fixme") {
      test2.expectedStatus = "skipped";
      test2.annotations.push({ type: kind2 });
    }
    if (kind2 === "fail") {
      test2.expectedStatus = "failed";
      test2.annotations.push({ type: "fail" });
    }
    parent.entries.push(test2);
    return test2;
  }
  /** `test.skip` declares a skipped test, skips a group on a condition, or stops the running test. */
  modify(kind2, args) {
    if (state.info) {
      if (typeof args[0] === "function") throw new Error(`test.${kind2}() with a function can only be called inside describe block`);
      state.info[kind2](...args);
      return;
    }
    if (typeof args[0] === "string" && kind2 !== "slow" && (typeof args[1] === "function" || typeof args[2] === "function")) {
      this.add(kind2, args[0], args[1], args[2]);
      return;
    }
    if (typeof args[0] === "string" && kind2 !== "slow" && args.length === 1) {
      this.add(kind2, args[0], () => {
      });
      return;
    }
    const group = here(`test.${kind2}()`);
    if (typeof args[0] === "function") {
      group.modifiers.push({ kind: kind2, fn: args[0], description: args[1], type: this });
      return;
    }
    if (!args.length || args[0]) group.annotations.push({ type: kind2, description: args[1] });
  }
  describe(mode, { only, mark } = {}) {
    return (title, details, fn) => {
      const parent = here("test.describe()");
      refuse("test.describe", gapsOf("TestType", "describe"), [title, details]);
      const body = [title, details, fn].find((value2) => typeof value2 === "function");
      const group = new Suite(typeof title === "string" ? title : "", "describe", callSite(), parent);
      group.mode = mode;
      if (only) group.only = true;
      if (mark) group.annotations.push({ type: mark });
      if (details && typeof details === "object") {
        group.tag = list2(details.tag);
        group.annotations.push(...list2(details.annotation));
        group.lock.push(...list2(details.lock));
      }
      parent.entries.push(group);
      reading.group = group;
      try {
        const result = body();
        if (result && typeof result.then === "function") throw new Error("test.describe() callback must not be async");
      } finally {
        reading.group = parent;
      }
    };
  }
};
var StepSkip = class extends Error {
};
var contextKeys = ["acceptDownloads", "bypassCSP", "colorScheme", "contrast", "deviceScaleFactor", "extraHTTPHeaders", "forcedColors", "geolocation", "hasTouch", "httpCredentials", "ignoreHTTPSErrors", "isMobile", "javaScriptEnabled", "locale", "offline", "permissions", "proxy", "reducedMotion", "screen", "serviceWorkers", "storageState", "timezoneId", "userAgent", "viewport", "clientCertificates", "recordHar", "strictSelectors", "locateOnlyVisible"];
var contextDefaults = { acceptDownloads: true, bypassCSP: false, colorScheme: "light", contrast: "no-preference", forcedColors: "none", hasTouch: false, ignoreHTTPSErrors: false, isMobile: false, javaScriptEnabled: true, locale: "en-US", offline: false, reducedMotion: "no-preference", serviceWorkers: "allow", viewport: { width: 1280, height: 720 } };
var errors = { TimeoutError };
var playwright = { chromium, webkit, firefox, request, devices, selectors, errors };
var spare = {};
var keyOf = (options2) => JSON.stringify(options2, (_, value2) => value2 === void 0 ? "__undefined" : value2);
var canSpare = (options2) => !options2.recordVideo && !options2.storageState && !options2.recordHar;
function dropSpare() {
  const ready2 = spare.ready;
  spare.ready = spare.key = void 0;
  void ready2?.then(({ context }) => context.close()).catch(() => {
  });
}
var videoMode = (video) => typeof video === "string" ? video : video?.mode ?? "off";
var builtIn = {
  playwright: [async (_, use) => use(playwright), { scope: "worker" }],
  defaultBrowserType: ["chromium", { scope: "worker", option: true }],
  browserName: [async ({ defaultBrowserType }, use) => use(defaultBrowserType), { scope: "worker", option: true, deps: ["defaultBrowserType"] }],
  launchOptions: [{}, { scope: "worker", option: true }],
  headless: [async ({ launchOptions }, use) => use(launchOptions.headless ?? true), { scope: "worker", option: true, deps: ["launchOptions"] }],
  channel: [async ({ launchOptions }, use) => use(launchOptions.channel), { scope: "worker", option: true, deps: ["launchOptions"] }],
  connectOptions: [void 0, { scope: "worker", option: true }],
  screenshot: ["off", { scope: "worker", option: true }],
  video: ["off", { scope: "worker", option: true }],
  trace: ["off", { scope: "worker", option: true }],
  _launch: [async ({ launchOptions, headless, channel }, use) => {
    ambient.launchOptions = { ...launchOptions, headless, channel };
    await use(ambient.launchOptions);
    ambient.launchOptions = void 0;
  }, { scope: "worker", auto: true, deps: ["launchOptions", "headless", "channel"] }],
  browser: [async ({ browserName, connectOptions }, use) => {
    const type = browserName === "webkit" ? webkit : browserName === "chromium" ? chromium : firefox;
    const browser = await (connectOptions ? type.connect(connectOptions) : type.launch());
    await use(browser);
    dropSpare();
    await browser.close();
  }, { scope: "worker", deps: ["browserName", "connectOptions", "_launch"] }],
  actionTimeout: [0, { option: true }],
  navigationTimeout: [0, { option: true }],
  testIdAttribute: ["data-testid", { option: true }],
  baseURL: [async (_, use) => use(process.env.PLAYWRIGHT_TEST_BASE_URL), { option: true }],
  contextOptions: [{}, { option: true }],
  ...Object.fromEntries(contextKeys.map((key) => [key, [async ({ contextOptions }, use) => use(contextOptions[key] === void 0 ? contextDefaults[key] : contextOptions[key]), { option: true, deps: ["contextOptions"] }]])),
  _options: [async (given2, use, info) => {
    const options2 = { ...given2.contextOptions };
    for (const key of [...contextKeys, "baseURL"]) if (given2[key] !== void 0) options2[key] = given2[key];
    selectors.setTestIdAttribute(given2.testIdAttribute);
    ambient.contextOptions = options2;
    ambient.opened = (context) => {
      context.setDefaultTimeout(given2.actionTimeout || 0);
      context.setDefaultNavigationTimeout(given2.navigationTimeout || given2.actionTimeout || 0);
      context._reportError = (error) => {
        info._softErrors.push(error);
      };
    };
    await use(options2);
    ambient.contextOptions = ambient.opened = void 0;
  }, { auto: true, deps: [...contextKeys, "contextOptions", "baseURL", "actionTimeout", "navigationTimeout", "testIdAttribute"] }],
  _pair: [async ({ browser, video, _options }, use, info) => {
    const mode = videoMode(video);
    const record = mode === "on" || mode === "retain-on-failure" || mode === "on-first-retry" && info.retry === 1;
    let context;
    let first;
    if (record) context = await browser.newContext({ recordVideo: { dir: info.outputPath("video"), size: video?.size } });
    else {
      const key = keyOf(_options);
      if (spare.ready && spare.key === key) {
        const ready2 = await spare.ready.catch(() => void 0);
        if (ready2 && browser.isConnected()) {
          context = browser._claim(ready2.context);
          first = ready2.page;
        }
      } else dropSpare();
      spare.ready = spare.key = void 0;
      context ??= await browser.newContext();
      if (canSpare(_options)) {
        spare.key = key;
        const prepare = () => browser._spare(_options).then(async (next) => ({ context: next, page: await next.newPage() }));
        spare.ready = info._trace ? info._trace.quietly(prepare) : prepare();
        spare.ready.catch(() => {
        });
      }
    }
    await use({ context, first });
    if (!record && context._recorders.size) return context.close();
    if (!record) {
      void context.close().catch(() => {
      });
      return;
    }
    const videos = context.pages().map((page) => page.video());
    await context.close();
    if (mode !== "retain-on-failure" || info.status !== info.expectedStatus) for (const item of videos) {
      const path = await item?.path().catch(() => void 0);
      if (path) info.attachments.push({ name: "video", path, contentType: "video/webm" });
    }
  }, { deps: ["browser", "video", "_options"] }],
  context: [async ({ _pair }, use) => {
    _pair.context._waiting = _pair.first;
    await use(_pair.context);
  }, { deps: ["_pair"] }],
  page: [async ({ context }, use) => {
    const page = context._waiting && !context._waiting.isClosed() ? context._waiting : await context.newPage();
    context._waiting = void 0;
    await use(page);
  }, { deps: ["context"] }],
  request: [async (_, use) => {
    const context = await request.newContext();
    await use(context);
    await context.dispose();
  }, { deps: ["_options"] }]
};

// dist/chunk-F5VH2ILY.js
init_chunk_NUXUPAHZ();
var missing = missing_default;
var classes = { Page, Frame, Locator, FrameLocator, ElementHandle, JSHandle, BrowserContext, Browser, BrowserType, Request, Response, Route, WebSocket: WebSocket2, APIRequestContext, APIResponse, ConsoleMessage, Dialog, FileChooser, Download, Video, Clock, Keyboard, Mouse, Touchscreen, Worker };
for (const [name, type] of Object.entries(classes)) {
  const gap = missing[name];
  if (!gap) continue;
  const subject = name.startsWith("API") ? name : name[0].toLowerCase() + name.slice(1);
  const target = type.prototype;
  const explain = (member) => new Error(`${subject}.${member} is part of Playwright that Bonker does not have yet`);
  for (const member of gap.members) if (!(member in target)) Object.defineProperty(target, member, { configurable: true, writable: true, value: () => {
    throw explain(member);
  } });
  for (const member of gap.properties) if (!(member in target)) Object.defineProperty(target, member, { configurable: true, get: () => {
    throw explain(member);
  } });
  for (const [member, places] of Object.entries(gap.options)) {
    const given2 = target[member];
    if (!given2) continue;
    Object.defineProperty(target, member, {
      configurable: true,
      writable: true,
      value: function(...args) {
        try {
          refuse(`${subject}.${member}`, places, args);
        } catch (error) {
          return Promise.reject(error);
        }
        return given2.apply(this, args);
      }
    });
  }
}
var test = new TestTypeImpl([]).test;
function mergeTests(...tests) {
  return new TestTypeImpl([...new Set(tests.flatMap((entry) => entry._type.tables))]).test;
}
function mergeExpects(..._all) {
  return expect;
}

// dist/index.js
init_chunk_NUXUPAHZ();
init_chunk_6XEKRNGT();
init_chunk_UIIZUMK4();
init_chunk_VARGA2JN();
export {
  APIRequestContext,
  APIResponse,
  Browser,
  BrowserContext,
  BrowserServer,
  BrowserType,
  CDPSession,
  ConsoleMessage,
  Coverage,
  Dialog,
  Download,
  ElementHandle,
  FileChooser,
  Frame,
  FrameLocator,
  JSHandle,
  Locator,
  Page,
  Request,
  Response,
  Route,
  TimeoutError,
  WebError,
  WebSocket2 as WebSocket,
  WebSocketRoute,
  WebStorage,
  Worker,
  chromium,
  test as default,
  defineConfig,
  devices,
  errors,
  expect,
  firefox,
  mergeExpects,
  mergeTests,
  nameCurve,
  request,
  selectors,
  test,
  webkit
};
