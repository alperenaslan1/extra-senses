// Run: node --test senses.test.mjs   (uses no Gemini quota)
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ROLES, judge, listing, secrets } from "./senses.mjs";

const role = ROLES.security;
const run = ({ model = role?.model, opened = true, ...result } = {}) => [
  { event: "init", init: { model } },
  opened && { event: "step_update", step_update: { tool_name: "read_file", state: "DONE" } },
  { event: "result", result: { status: "SUCCESS", response: "finding", ...result } },
].filter(Boolean).map((e) => JSON.stringify(e)).join("\n");
const inTemp = (body) => {
  const dir = mkdtempSync(join(tmpdir(), "extra-senses-test-"));
  try { body(dir); } finally { rmSync(dir, { recursive: true }); }
};

test("a valid answer is accepted", () => assert.equal(judge(run(), role).result.response, "finding"));
test("an empty answer is an error even with SUCCESS", () => assert.match(judge(run({ response: "" }), role).error, /empty/));
test("the wrong model is an error", () => assert.match(judge(run({ model: "gemini-helium-low" }), role).error, /wrong model/));
test("an answer given without opening a file is an error", () => assert.match(judge(run({ opened: false }), role).error, /without opening/));
test("ERROR status and empty output are errors", () => {
  assert.match(judge(run({ status: "ERROR", error: "x" }), role).error, /ERROR: x/);
  assert.match(judge("", role).error, /no result/);
});
test("each role uses its chosen Gemini model", () => {
  const models = Object.fromEntries(Object.entries(ROLES).map(([name, { model }]) => [name, model]));
  assert.deepEqual(models, {
    listen: "gemini-4-neon-medium",
    watch: "gemini-4-neon-high",
    generate: "gemini-4-neon-xhigh",
    test: "gemini-4-neon-xhigh",
    security: "gemini-4-carbon-high",
    plan: "gemini-4-carbon-high",
    design: "gemini-4-neon-high",
    game: "gemini-4-neon-xhigh",
    code: "gemini-4-neon-xhigh",
    read: "gemini-helium-medium",
  });
});
test("secret files are blocked in dot folders too, and an overlong listing is reported", () => inTemp((dir) => {
  for (const d of [".hidden", ".git", "node_modules"]) mkdirSync(join(dir, d));
  for (const f of [".env", ".hidden/.env.local", "server.key", "node_modules/.env", "app.js"]) writeFileSync(join(dir, f), "x");
  assert.deepEqual(secrets(dir).sort(), [".env", ".git", join(".hidden", ".env.local"), "node_modules", "server.key"].map((f) => `read_file(${join(dir, f)})`).sort());
  assert.deepEqual(listing(dir), { list: ["app.js"], hidden: 0 });
  for (let i = 0; i < 200; i++) writeFileSync(join(dir, `${"u".repeat(90)}${i}.js`), "x");
  const { list, hidden } = listing(dir);
  assert.equal(list.length + hidden, 201);
  assert.ok(hidden > 0);
}));
test("links are blocked, so a secret behind one cannot leak", () => inTemp((dir) => {
  mkdirSync(join(dir, "outside"));
  mkdirSync(join(dir, "project"));
  writeFileSync(join(dir, "outside", ".env"), "x");
  symlinkSync(join(dir, "outside"), join(dir, "project", "link"), "junction");
  assert.deepEqual(secrets(join(dir, "project")), [`read_file(${join(dir, "project", "link")})`]);
  assert.deepEqual(listing(join(dir, "project")).list, []);
}));
test("common secret files are blocked, ordinary code is not", () => inTemp((dir) => {
  const secret = ["prod.env", ".npmrc", ".netrc", ".pypirc", ".git-credentials", "credentials", "export_credentials.cfg", "id_ecdsa", "release.keystore", "app.jks", "x.ppk", "prod.tfvars", "secrets.yml", "terraform.tfstate.backup", "client_secret_1.json", "local.settings.json", ".yarnrc.yml", "auth.json", "server.key.bak"];
  const normal = ["app.js", "environment.ts", "keyboard.js", "secretSanta.js", "credentialsForm.tsx", "secrets.ts", "next-env.d.ts", "auth.js", "build"];
  for (const f of [...secret, ...normal]) writeFileSync(join(dir, f), "x");
  assert.deepEqual(listing(dir).list.sort(), normal.sort());
  assert.equal(secrets(dir).length, secret.length);
}));
test("without LOCALAPPDATA a planted agy.exe in the current folder is not run", () => inTemp((dir) => {
  mkdirSync(join(dir, "agy", "bin"), { recursive: true });
  writeFileSync(join(dir, "agy", "bin", "agy.exe"), "fake");
  const { LOCALAPPDATA, ...env } = process.env;
  const { stderr } = spawnSync(process.execPath, [fileURLToPath(new URL("./senses.mjs", import.meta.url)), "quota"], { cwd: dir, env, encoding: "utf8" });
  assert.match(stderr, /not installed/);
}));
test("the script also runs when the skill folder is linked", () => inTemp((dir) => {
  mkdirSync(join(dir, "real"));
  copyFileSync(fileURLToPath(new URL("./senses.mjs", import.meta.url)), join(dir, "real", "senses.mjs"));
  symlinkSync(join(dir, "real"), join(dir, "linked"), "junction");
  const { LOCALAPPDATA, ...env } = process.env;
  const { stderr } = spawnSync(process.execPath, [join(dir, "linked", "senses.mjs"), "quota"], { env, encoding: "utf8" });
  assert.match(stderr, /not installed/);
}));

const hook = (input) => execFileSync(process.execPath, [fileURLToPath(new URL("./hook.mjs", import.meta.url))], { input, encoding: "utf8" });
test("the hook names the right role for audio and video files", () => {
  assert.match(hook(JSON.stringify({ prompt: "summarize meeting.MP3 please" })), /`listen`/);
  assert.match(hook(JSON.stringify({ prompt: "@C:/my clips/café demo.mp4 what happens here" })), /`watch`/);
  assert.match(hook(JSON.stringify({ prompt: "compare demo.mp4 and voice.mp3." })), /`watch` and `listen`/);
});
test("the hook stays silent on other messages and on bad input", () => {
  for (const prompt of ["fix the login bug", "look at index.mjs and logo.png", "build an mp3 player", "http.mp4x", "support .mp3 uploads", "convert *.mp4", "fix lecture.mp4.srt", ""]) assert.equal(hook(JSON.stringify({ prompt })), "");
  assert.equal(hook("broken"), "");
  assert.equal(hook("{}"), "");
});
