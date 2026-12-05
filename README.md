# Script Trimmer

A local demo of a script editor for short video creators. You paste a script and a time goal in seconds, and every paragraph shows how long it takes to read aloud. Shorten or Lengthen on a paragraph asks a model for three versions. You move along a track of stops to preview each one in place, then Keep it or Cancel. A camera mode lets you do the same with your hands.

Write with hands opens a full screen mode over the camera, closer to the original demo: browse the script by word, sentence or paragraph with hand shapes, open your hand to focus, then pick another word, warm or cool a sentence, or shorten and lengthen a paragraph.

It was inspired by Kat the Poet Engineer's gestural writing demo, and the design is our own.

## Run it

```sh
pnpm install           # install scripts are off (.npmrc), versions are pinned
pnpm fetch-model       # hand model from Google's storage, checked against a pinned SHA-256
pnpm dev               # http://127.0.0.1:5173
```

Versions come from a CLI already signed in on this Mac:

- Settings (in the editor and in hands mode) picks the CLI, model, reasoning level and speed. The choice is saved in this browser and sent with every request.
- Until you pick, it's the Claude CLI with Haiku 5.5, low reasoning, standard speed. `REWRITE_CLI=codex` and `REWRITE_MODEL=<id>` change that starting point, but only to models on the list.

A set of three versions takes about 10 to 12 seconds with either CLI.

## Checks

```sh
pnpm typecheck
pnpm test         # unit tests: duration, edit flow, gestures, server parsing
pnpm e2e          # end to end in the installed Chrome, model stubbed, fake camera, on port 5174
```

## How it works

| Area | Code |
| --- | --- |
| Spoken time estimate and pace from a timed read | `src/lib/duration.ts` |
| Script model, local storage, target word counts per stop | `src/lib/doc.ts` |
| Edit state machine, Keep and Undo rules | `src/lib/edit.ts` |
| Model requests through the CLIs | `server/rewrite.ts`, `server/plugin.ts` |
| Allowed CLIs, models, reasoning levels and speeds | `src/lib/engines.ts`, `src/components/SettingsPanel.tsx` |
| Hand tracking (MediaPipe) | `src/camera/handTracker.ts` |
| Turning hand poses into events | `src/camera/gestures.ts` |
| Gesture to command mapping, keyboard, screens | `src/App.tsx`, `src/components/` |
| Hands mode: screen, hand shapes, focus rules | `src/hands/HandsMode.tsx`, `src/hands/shapes.ts`, `src/hands/recognizer.ts`, `src/hands/focus.ts` |
| Sentence and word ranges in a paragraph | `src/lib/segment.ts` |

### Rules that aren't obvious from the code

- **Nothing changes until Keep.** Any edit anywhere in the script while versions load or show drops them ("You edited the script, so these versions no longer fit"). Keep also checks the paragraph still matches the text the versions were written from.
- **Undo only undoes a kept version** while that paragraph still reads exactly as it was kept, so it never wipes typing done afterwards.
- **Versions must go the requested way.** The server drops any "shorter" version that isn't shorter in spoken words, and the reverse for "longer".
- **A late reply can't reopen an edit.** Each request has an id, and anything that isn't the current request is ignored.
- **The CLIs can't act on files.** Claude runs with no tools (`--tools ""`), no MCP servers and no settings files. Codex runs in its read only sandbox with its shell, file viewing, apps, plugins, browser and web search turned off. Both run in an empty temporary folder that is deleted afterwards, and arguments are passed without a shell. Model, reasoning and speed only ever come from the allowlist in `src/lib/engines.ts`; anything else is refused. Claude's fast mode is passed as the fixed `--settings {"fastMode":true}`, and whether the account allows it is checked once per server run with a tiny request that carries no script. Codex's Fast is its `priority` service tier, and Codex's Ultra reasoning is left out because it hands work to other agents. The endpoint only answers JSON requests from this page, so other sites open in the browser can't trigger it. The dev server listens on 127.0.0.1 only.
- **Packages:** versions are pinned exactly, dependency install scripts never run, and pnpm refuses any version published less than two weeks ago (`pnpm-workspace.yaml`).
- **Camera frames stay in the browser.** The page's Content Security Policy only allows connections to this dev server. MediaPipe's WebAssembly and model are served from this app, never from a CDN. The camera is off until the writer turns it on, after an explanation and before the browser prompt.
- **Gestures** (`src/camera/gestures.ts`, mapped to commands in `src/App.tsx`):
  - Pointing with one hand moves the selection between paragraphs.
  - Raising both hands captures a baseline distance. Moving them closer past 0.9 of it opens Shorten, and apart past 1.1 opens Lengthen. After that the ratio picks the stop, with hysteresis so jitter can't flip it. The scale runs through the original at 1, so carrying on past it switches direction and asks for the other versions. Versions already received during the edit are reused, so switching back is instant.
  - Once versions show, one pointing hand slides along the track: a tenth of the camera's width per stop, measured from where the slide began.
  - A fist held 0.3 s keeps the stop that was showing when the hand closed, since closing a hand moves the fingertip. It only counts if the versions were already showing at that moment (`src/camera/fist.ts`). Every stop change is recorded for this, whether from camera, keyboard or mouse.
  - An open hand held 0.5 s cancels. It only counts when it's the only hand in view, because two open hands are a span. Lowering your hands never cancels, so the writer can rest their arms at any time.
  - A thumbs down held 0.5 s undoes the last kept version while its Undo is on screen. A thumbs down is never read as a fist.
- **Hands mode** (Write with hands):
  - One finger browses words, two fingers sentences, three fingers paragraphs. Three needs the pinky clearly folded; a pinky that is up but short in the image reads as an open hand. A browse starts only once its shape has held 150 ms, so shapes passed through while the hand opens never highlight. The fingertip's position in the right part of the camera maps onto the text column.
  - An open hand held 0.5 s focuses what was highlighted just before it opened, since the fingertip drifts as the fingers spread. Opening from one finger passes through two and three, so a kind of highlight shown for less than 0.3 s is skipped (`steadyHighlight`). It only counts with one hand in view, since every focus costs a model call. While the choices load, hands are ignored and only Esc leaves. After a failed request, an open or closed hand tries again. The editor's camera mode still reads an open hand as cancel; the two modes never run at once. Focusing asks for choices: 6 other words, 4 tones (colder, cold, warm, warmer; cold is detached, warm is personal), or 3 shorter and 3 longer versions written up front.
  - An L hand (thumb and index out) then turns like a dial. For a word, a ring holds the original and the alternatives, and turning the L clockwise spins it one item per 15°. Whatever sits under the top marker is in the text. A new L carries on from where the last turn stopped. For a sentence, tilting the L sets the tone, counted from where the L started on the tone that was showing: each 20° to the right is a step warmer, to the left a step colder. Real hands rarely start straight, so an absolute angle jumped straight to warm or cold. Two hands set a paragraph's length by the distance between the index tips, measured in hand lengths (wrist to middle knuckle) so it reads the same at any distance from the camera. Between 2 and 2.6 hand lengths apart is the original, about where hands rest when raised; each quarter hand length closer is a step shorter and each quarter further a step longer, so the shortest starts under 1.5 and the longest over 3.1 (`LENGTH_STOPS` in `src/hands/focus.ts`). Shorter and longer are asked for separately. The prompt states the paragraph's word count, since short paragraphs (often ones already shortened) leave little room and models then return near copies. A reply without three distinct versions that each go the right way gets one repair round on the server that says what was dropped, and a side that still fails gets one retry from the page; if it still fails, the screen says which side is missing and offers the other. The reason is logged in the dev server's terminal as a `[rewrite]` line. The distance itself picks the version, so raising your hands shows the version for where they are, with no starting point to remember. Any two hands count except a fist or thumbs down, because real second hands rarely read as a clean L. There are 3 versions each way, so on the last one the line between the fingertips turns the marker color with end caps, and the time label says Shortest version or Longest version. Real thumbs hover between tucked and out, so once an L has started, a hand pointing only its index finger (one finger included) carries it on (`src/hands/recognizer.ts`). The rules live in `src/hands/focus.ts`.
  - The ring centers on the word, and moves inside the screen when the word sits near an edge, with a dashed line back to the word. It grows until no two labels touch at any turn (`ringRadii`), and while turning it never lets another item sit nearer the marker than the picked one.
  - With choices showing, closing the hand again keeps what was showing when it closed, using the same rule as the editor. Closing it while they load does nothing. Browse shapes never leave a focus, since the hand passes through them while turning an L. A thumbs down held 0.5 s leaves without keeping (ignored while loading, like every hand); with nothing focused it undoes the last kept change. Esc leaves a focus, then the mode.
  - In a focus, the legend lights the gesture only while the camera sees it: an L turning or tilting, or two hands measuring a length.
  - Kept changes share the editor's undo, and nothing reaches the script until a closed hand keeps it. The dev server exposes `window.__handsEvent` so the end to end tests can feed gestures, since the fake camera shows no hands. On the dev server, pressing R in hands mode records the tracker's landmarks (no video) and R again saves them as a JSON file, so gestures can be replayed through the recognizer and tuned on real hands. The reference video was tuned the same way, played as a fake camera.
- **Time estimate:** 150 spoken words a minute by default, with numbers, money and percentages expanded, plus pauses (0.25 s per sentence, 0.1 s per clause, 0.4 s between paragraphs). One timed read can replace the pace with the writer's own.

## Licenses

MediaPipe (`@mediapipe/tasks-vision`) and the hand landmark model are Apache 2.0. Google's model card lists surveillance, identifying people and decisions where lives are at stake as out of scope.
