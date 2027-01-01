# Extra Senses

An unofficial skill for [Claude Code](https://code.claude.com). It lets Claude hear audio, watch video, generate images, and get a second opinion from Gemini, through Google's own Antigravity CLI.

It uses the Gemini quota of the Google account you are already signed in with. It never uses an API key, and it turns paid credits off for every call.

Write in any language: Gemini answers in the language of your request.

## What it does

| Role | Job | Model |
|---|---|---|
| `listen` | Listen to audio, transcribe speech | Gemini 4 Neon Medium |
| `watch` | Watch a video, picture and sound | Gemini 4 Neon High |
| `generate` | Generate an image | Gemini 4 Neon Extra High |
| `test` | Judge a recorded test of a running web app | Gemini 4 Neon Extra High |
| `game` | Playtest a browser or Godot game | Gemini 4 Neon Extra High |
| `design` | Review a page on phone and desktop sizes | Gemini 4 Neon High |
| `code` | Second review for bugs | Gemini 4 Neon Extra High |
| `security` | Second review for security | Gemini 4 Carbon High |
| `plan` | Challenge an implementation plan | Gemini 4 Carbon High |
| `read` | Read a very long log or document | Gemini Helium Medium |
| `quota` | Show the remaining quota | none |

For the review roles Claude reviews first, Gemini reviews without seeing Claude's findings, and Claude then checks every Gemini finding in the code.

## Requirements

- Windows (the scripts look for `agy.exe`, Chrome and Edge in their Windows locations)
- Claude Code
- [Antigravity CLI](https://antigravity.google/docs/cli), signed in with your Google account: run `agy` once
- Node.js 22 or newer
- Chrome or Edge, and `ffmpeg` on `PATH`, for recorded tests
- Godot 4 for Godot playtests, with `GODOT_CONSOLE_EXE` set to its console executable

## Install

```powershell
git clone https://github.com/alperenaslan1/extra-senses "$HOME\.claude\skills\extra-senses"
```

Start a new Claude Code session, then check it:

```text
/extra-senses quota
```

To uninstall, delete the folder. The hook goes with it; nothing is written to your `settings.json`.

## Use

Ask in your own words:

```text
What was decided in meeting.mp3?
Have another model check this code for security holes.
```

Or name the role:

```text
/extra-senses listen meeting.mp3 list the decisions
/extra-senses security ./src
```

### The hook

One `UserPromptSubmit` hook runs on each message. If the message names an audio or video file, it reminds Claude that this skill can open it. It works locally, sends nothing anywhere and uses no quota.

## Privacy and safety

- **Files go to Google.** Gemini can read every file in the folder you name, apart from the exceptions below. Keep the folder narrow.
- **Blocked for Gemini:** shell commands, file writes, opening web pages, MCP servers, `.git`, `node_modules`, symbolic links and junctions, and files that look like secrets (`.env`, private keys, credential files).
- **Not blocked:** secrets written inside ordinary source files, the system temp folder, and Gemini's web search. Gemini is told not to search, but the CLI has no rule that enforces it.
- **Recorded tests** run in a temporary browser profile without your logins. Downloads are blocked and text typed into password fields is masked in the log. Screenshots and video still show whatever is on the page, so use test accounts, and record only sites you trust.
- **Godot playtests run the project's code** with your full user rights. Only play projects you trust.
- **Gemini can be misled.** Text inside a reviewed file or page can try to steer its answer. Treat the answer as advice and check it.
- A call stops before it starts when 5% or less of the quota is left.

## Tests

```powershell
node --test senses.test.mjs
```

The tests use no Gemini quota.

## Disclaimer

This project is not affiliated with, endorsed by or sponsored by Anthropic or Google. Claude and Claude Code are trademarks of Anthropic. Google, Gemini and Antigravity are trademarks of Google LLC. You use the Antigravity CLI under your own account and Google's terms.

## License

[MIT](LICENSE)
