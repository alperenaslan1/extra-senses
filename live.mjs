// Opens Chrome with an empty temporary profile, runs the steps, saves a screenshot of each step and a video of the session.
// Usage: node live.mjs <url> <output-folder> [step...]
// Steps: click:<css>  type:<css>=<text>  key:<key>[=<hold ms>]  down:<key>  up:<key>  wait:<ms>  screen:<width>x<height>
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [url, outArg, ...steps] = process.argv.slice(2);
if (!/^https?:\/\//.test(url ?? "") || !outArg) {
  console.error("Usage: node live.mjs <http(s)://url> <output-folder> [step...]");
  process.exit(2);
}
const chrome = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);
if (!chrome) throw new Error("Chrome or Edge not found");

const out = resolve(outArg);
mkdirSync(out, { recursive: true });
// Old screenshots must not mix with the new recording and mislead Gemini; only names this script creates are deleted.
for (const f of readdirSync(out)) if (/^live-((step|full)-\d\d+\.png|recording\.mp4|steps\.txt)$/.test(f)) rmSync(join(out, f));
const profile = mkdtempSync(join(tmpdir(), "extra-senses-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--no-first-run", "--mute-audio", "--window-size=1280,720", "about:blank",
], { stdio: "ignore" });

const log = [];
// The page must not be able to fake an "ok" line by logging a line break.
const note = (text) => { const line = text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " "); log.push(line); console.log(line); };
let failed = false;
try {
  let page;
  for (let i = 0; !page; i++) {
    if (i > 100) throw new Error("Chrome did not start within 10 seconds");
    await sleep(100);
    try {
      const port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0].trim();
      page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
    } catch {} // not ready yet
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });

  let id = 0;
  let loaded = () => {};
  const waiting = new Map();
  const frames = [];
  const send = (method, params = {}) => new Promise((ok, bad) => {
    const n = ++id;
    waiting.set(n, { ok, bad });
    ws.send(JSON.stringify({ id: n, method, params }));
    // A page stuck in an endless loop never answers.
    setTimeout(() => waiting.delete(n) && bad(new Error("the page did not respond for 15 seconds")), 15000);
  });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      return m.error ? w?.bad(new Error(m.error.message)) : w?.ok(m.result);
    }
    const p = m.params;
    if (m.method === "Page.screencastFrame") {
      const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
      writeFileSync(join(profile, file), Buffer.from(p.data, "base64"));
      frames.push({ file, t: p.metadata.timestamp });
      send("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {});
    } else if (m.method === "Page.loadEventFired") {
      loaded();
    } else if (m.method === "Runtime.exceptionThrown") {
      note(`JS ERROR: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
    } else if (m.method === "Runtime.consoleAPICalled" && p.type === "error") {
      note(`CONSOLE ERROR: ${p.args.map((a) => a.value ?? a.description).join(" ")}`);
    } else if (m.method === "Network.responseReceived" && p.response.status >= 400) {
      note(`HTTP ${p.response.status}: ${p.response.url}`);
    } else if (m.method === "Page.javascriptDialogOpening") {
      note(`DIALOG: ${p.message}`);
      send("Page.handleJavaScriptDialog", { accept: false }).catch(() => {});
    }
  };
  const js = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const save = async (name, params) => {
    const { data } = await send("Page.captureScreenshot", { format: "png", ...params });
    writeFileSync(join(out, name), Buffer.from(data, "base64"));
  };
  const two = (n) => String(n).padStart(2, "0");
  let width = 1280;
  const resize = async (w, h) => {
    width = w;
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
  };
  const fullPage = async (n) => {
    const { cssContentSize: size, cssLayoutViewport: view } = await send("Page.getLayoutMetrics");
    if (size.width > width) note(`HORIZONTAL OVERFLOW: content ${Math.round(size.width)} px, screen ${width} px`);
    if (size.height <= view.clientHeight && size.width <= width) return;
    await save(`live-full-${two(n)}.png`, { captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.min(size.width, 8000), height: Math.min(size.height, 8000), scale: 1 } });
  };
  const frameRate = async () => {
    const times = (await js("window.__frames?.splice(0)")) ?? [];
    if (!times.length) return "frames not measured";
    const total = times.reduce((a, b) => a + b, 0);
    return `${Math.round((1000 * times.length) / total)} fps, longest frame ${Math.round(times.reduce((a, b) => Math.max(a, b)))} ms`;
  };
  const center = async (css) => {
    const box = await js(`(() => { const e = document.querySelector(${JSON.stringify(css)}); if (!e) return "no such element";
      e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect();
      return r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : "element not visible"; })()`);
    if (typeof box === "string") throw new Error(`${box}: ${css}`);
    return box;
  };
  let modifiers = 0;
  const click = async (css) => {
    const at = { ...(await center(css)), button: "left", clickCount: 1, modifiers };
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...at });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at });
  };
  const codes = { Enter: 13, Escape: 27, Space: 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9, Backspace: 8, Shift: 16 };
  const key = (down, name) => {
    const single = name.length === 1;
    if (!single && !codes[name]) throw new Error(`unknown key: ${name}`);
    if (name === "Shift") modifiers = down ? 8 : 0;
    const plain = /^[a-z\d]$/i.test(name); // the character code of other signs is the key code of Delete, Insert or an arrow
    const event = {
      modifiers,
      key: name === "Space" ? " " : name,
      code: plain ? (/\d/.test(name) ? `Digit${name}` : `Key${name.toUpperCase()}`) : single ? "" : name === "Shift" ? "ShiftLeft" : name,
      windowsVirtualKeyCode: codes[name] ?? (plain ? name.toUpperCase().charCodeAt(0) : 0),
    };
    const text = down ? (single ? name : { Enter: "\r", Space: " " }[name]) : undefined;
    return send("Input.dispatchKeyEvent", { type: down ? (text ? "keyDown" : "rawKeyDown") : "keyUp", ...event, text });
  };

  for (const domain of ["Page", "Runtime", "Network"]) await send(`${domain}.enable`);
  await send("Browser.setDownloadBehavior", { behavior: "deny" }); // otherwise files land in the real Downloads folder
  await resize(1280, 720);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `{ window.__frames = [];
    const tick = (t) => { const f = window.__frames; if (f.last) f.push(t - f.last); f.last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); }` });
  await send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: 1280, maxHeight: 720 });
  const load = new Promise((done) => { loaded = done; });
  const nav = await send("Page.navigate", { url });
  if (nav.errorText) throw new Error(`the page did not open: ${nav.errorText}`);
  await Promise.race([load, sleep(10000)]);
  await sleep(500);
  note(`0. opened: ${await js("document.title")}`);
  await save("live-step-00.png");
  await fullPage(0);

  const ms = (text) => {
    if (!/^\d+$/.test(text)) throw new Error(`not a number of milliseconds: ${text}`);
    return Number(text);
  };
  for (const [i, step] of steps.entries()) {
    const [, kind, arg] = step.match(/^(\w+):(.*)$/s) ?? [];
    const eq = arg?.lastIndexOf("=") ?? -1;
    let shown = step;
    try {
      await js("window.__frames = []"); // keep the pause caused by the screenshot out of the measurement
      if (kind === "click") await click(arg);
      else if (kind === "type") {
        const [, css, text] = arg.match(/^((?:\[[^\]]*\]|[^=[])+)=(.*)$/s) ?? [];
        // The log goes to Gemini, so the text stays hidden until the field is known not to be a password.
        shown = `type:${css ?? ""}=***`;
        if (!css) throw new Error("write it as type:<css>=<text>");
        await click(css);
        if (await js(`[document.querySelector(${JSON.stringify(css)}), document.activeElement].every((e) => e?.type !== "password")`)) shown = step;
        await send("Input.insertText", { text });
      } else if (kind === "key") {
        const name = eq > 0 ? arg.slice(0, eq) : arg;
        const hold = eq > 0 ? ms(arg.slice(eq + 1)) : 60;
        await key(true, name);
        await sleep(hold);
        await key(false, name);
      } else if (kind === "down" || kind === "up") await key(kind === "down", arg);
      else if (kind === "screen" && /^[1-9]\d*x[1-9]\d*$/.test(arg)) await resize(...arg.split("x").map(Number));
      else if (kind === "wait") await sleep(ms(arg));
      else throw new Error("unknown step");
      await sleep(300);
      note(`${i + 1}. ${shown}: ok (${await frameRate()})`);
      if (kind === "screen") await fullPage(i + 1);
    } catch (e) {
      failed = true;
      note(`${i + 1}. ${shown}: FAILED (${e.message})`);
    }
    await save(`live-step-${two(i + 1)}.png`);
  }
  await send("Page.stopScreencast");
  ws.close();

  if (frames.length) {
    const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.02, (frames[i + 1]?.t ?? f.t + 1) - f.t).toFixed(3)}`);
    writeFileSync(join(profile, "list.txt"), `${list.join("\n")}\nfile '${frames.at(-1).file}'\n`);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-i", "list.txt", "-vf",
      "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:-1:-1,fps=15", "-pix_fmt", "yuv420p", join(out, "live-recording.mp4")], { cwd: profile });
  }
} catch (e) {
  failed = true;
  note(`TEST STOPPED: ${e.message}`);
} finally {
  writeFileSync(join(out, "live-steps.txt"), log.join("\n"));
  const closed = new Promise((r) => browser.once("exit", r));
  browser.kill();
  await Promise.race([closed, sleep(3000)]);
  // Windows can keep the profile files locked for a short time after Chrome exits.
  for (let tries = 20; existsSync(profile); await sleep(250)) {
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      if (!--tries) { console.log(`WARNING: could not delete the temporary profile: ${profile}`); break; }
    }
  }
}
process.exit(failed ? 1 : 0);
