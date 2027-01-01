// Reminds Claude of this skill when a message names an audio or video file. Does not call Gemini and uses no quota.
import { readFileSync } from "node:fs";

let prompt = "";
try {
  prompt = String(JSON.parse(readFileSync(0, "utf8")).prompt ?? "");
} catch {} // bad input must not stop the user's message

const roles = [];
if (/[^\s*]\.(mp4|mov|webm|mkv|avi)\b(?!\.\w)/i.test(prompt)) roles.push("`watch`");
if (/[^\s*]\.(mp3|wav|m4a|ogg|opus|flac|aac)\b(?!\.\w)/i.test(prompt)) roles.push("`listen`");
if (roles.length) {
  console.log(`The message names an audio or video file. Claude cannot hear or watch it. If the answer needs its content, load the extra-senses skill and use the ${roles.join(" and ")} role. If the file only has to be converted, moved or produced, ignore this note.`);
}
