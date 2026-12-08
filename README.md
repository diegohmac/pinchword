# Gestiq

A local demo of a writing editor worked with your hands. The page is a plain text editor: type or paste any text and edit it there as usual. The camera image is never shown; while the camera is on, a small box in the corner draws only the hand it tracks. Once the camera is on, point with one, two or four fingers to highlight a word, sentence or paragraph, close your hand to open it, and turn a knob to pick another word, warm or cool a sentence, or shorten and lengthen a paragraph. Copy text takes the result out.

It was inspired by Kat the Poet Engineer's gestural writing demo, and the design is our own.

## Run it

```sh
pnpm install           # install scripts are off (.npmrc), versions are pinned
pnpm fetch-model       # hand model from Google's storage, checked against a pinned SHA-256
pnpm dev               # http://127.0.0.1:5173
```

Versions come from a CLI already signed in on this Mac:

- Settings picks the CLI, model, reasoning level and speed. The choice is saved in this browser and sent with every request.
- Until you pick, it's the Claude CLI with Haiku 5.5, low reasoning, standard speed. `REWRITE_CLI=codex` and `REWRITE_MODEL=<id>` change that starting point, but only to models on the list.

A set of three versions takes about 10 to 12 seconds with either CLI.

## Checks

```sh
pnpm typecheck
pnpm test         # unit tests: text model, segments, hand shapes and gestures, focus rules, server parsing
pnpm e2e          # end to end in the installed Chrome, model stubbed, fake camera, on port 5174
```

## How it works

| Area | Code |
| --- | --- |
| Text model, paragraphs, word count, local storage, target word counts per stop | `src/lib/doc.ts` |
| Undo rule | `src/lib/edit.ts` |
| Model requests through the CLIs | `server/rewrite.ts`, `server/plugin.ts` |
| Allowed CLIs, models, reasoning levels and speeds | `src/lib/engines.ts`, `src/components/SettingsPanel.tsx` |
| Hand tracking (MediaPipe) | `src/camera/handTracker.ts` |
| Finger and thumb pose checks | `src/camera/gestures.ts` |
| Kept changes, settings | `src/App.tsx`, `src/components/` |
| The editor: text box and pointing layer | `src/hands/EditText.tsx`, `src/hands/BrowseText.tsx` |
| Editor look: toolbar, gesture bar, tracked hand box | `src/hands/TopBar.tsx`, `src/hands/Legend.tsx`, `src/hands/overlay.ts`, `src/styles.css` |
| Camera consent | `src/hands/sessionFlow.ts` |
| Hands mode: screen, pointer, levels, shapes, gestures | `src/hands/HandsMode.tsx`, `src/hands/pointer.ts`, `src/hands/level.ts`, `src/hands/shapes.ts`, `src/hands/recognizer.ts` |
| Options, knob and pointing targets | `src/hands/useFocus.ts`, `src/hands/focus.ts`, `src/hands/knob.ts`, `src/hands/Knob.tsx`, `src/hands/targets.ts` |
| Sentence and word ranges in a paragraph | `src/lib/segment.ts` |

### Rules that aren't obvious from the code

- **The text is kept exactly as typed.** Paragraphs are runs of non-blank lines between blank lines, read from the text on every change (`paragraphsOf`). Nothing changes until Keep, and Keep checks the paragraph still matches the text the choices were written from.
- **Two layers, one layout.** The text box grows with its text, and behind it a copy of the same text, split into the units the hand can point at, draws the glow with see-through letters. Both use the same font, wrapping and padding, with kerning and ligatures off since span edges break them. Typing pauses while an options screen is open, and the cursor comes back where it was.
- **Word counts** count anything with a letter or digit between spaces, for the top bar, the length labels and the targets sent to the model.
- **Undo only undoes a kept change** while that paragraph still reads exactly as it was kept.
- **Versions must go the requested way.** The server drops any "shorter" version that isn't shorter in spoken words, and the reverse for "longer".
- **A late reply can't reopen an edit.** Each request has an id, and anything that isn't the current request is ignored.
- **The CLIs can't act on files.** Claude runs with no tools (`--tools ""`), no MCP servers and no settings files. Codex runs in its read only sandbox with its shell, file viewing, apps, plugins, browser and web search turned off. Both run in an empty temporary folder that is deleted afterwards, and arguments are passed without a shell. Model, reasoning and speed only ever come from the allowlist in `src/lib/engines.ts`; anything else is refused. Claude's fast mode is passed as the fixed `--settings {"fastMode":true}`, and whether the account allows it is checked once per server run with a tiny request that carries no script. Codex's Fast is its `priority` service tier, and Codex's Ultra reasoning is left out because it hands work to other agents. The endpoint only answers JSON requests from this page, so other sites open in the browser can't trigger it. The dev server listens on 127.0.0.1 only.
- **Packages:** versions are pinned exactly, dependency install scripts never run, and pnpm refuses any version published less than two weeks ago (`pnpm-workspace.yaml`).
- **Camera frames stay in the browser.** The page's Content Security Policy only allows connections to this dev server. MediaPipe's WebAssembly and model are served from this app, never from a CDN. The camera is off until the writer turns it on from the card that explains it; after that first time it starts by itself on later visits (`gestiq:camera` in local storage). Not now leaves a Turn on camera button in the top bar.
- **Hands mode:**
  - **Pointer.** One raised hand moves a small ring that follows the index fingertip. The hand raised first owns it until it's out of view for `POINTER_LOSS_MS`; the other hand never takes it. A fixed box in the camera image (`POINTER_BOX`) maps to the whole screen, so the same hand spot always means the same screen spot. The ring fills while that hand pinches or makes a fist. Lowering the hand hides the ring and the last glow stays.
  - **Levels by finger count** on the pointing hand, thumb ignored: one finger glows words, two sentences, four paragraphs, across the whole text at one size. A count must hold `LEVEL_HOLD_MS`; any other shape keeps the level, and nothing changes while that hand pinches. Four fingers counts even when the short pinky misses the extended test, unless it is clearly folded.
  - **Close to open.** A fist of the pointing hand held 300 ms opens options for what glows. The fingertip moves as the hand closes, so the pick only updates while the hand shows a clear one, two or four, and the fist acts on the pick it froze. The other hand's fist does nothing, except on the length screen.
  - **Pinch and drag** scrolls while browsing, like dragging a page. A pinch starts only when thumb and index tip are close (`PINCH_DOWN_RATIO`) and the index reaches out from its knuckle (`PINCH_REACH`), which keeps a fist from reading as a pinch; once started it lasts until the tips part past `PINCH_UP_RATIO`.
  - **Thumbs down** held 0.5 s leaves options without keeping (also while they load); while browsing it does nothing, like Esc. There is no undo gesture.
  - **The knob.** Word, tone and length options sit on a half circle above a knob, first option at the left end, the original at the top, last at the right end (tone runs Colder to Warmer; length has three shorter stops, the original and three longer, labeled with word counts). Pinch with the pointing hand anywhere to grab; moving the pinched hand sideways by `NUDGE_STEP` of the screen width (about 3 cm of hand travel) turns it one option, and up and down do nothing. Letting go settles on the picked option and a new pinch starts from there, so a long way is a few short nudges. Past either end it holds with one shake. The picked option shows in the text, and on tone the words that changed are underlined.
  - **Pointing still works in options.** Pointing at a label with one or two fingers previews it after `PREVIEW_DWELL_MS`, and closing the hand keeps it; closing on the original leaves. Grabbing clears the pointed pick, so closing after a turn keeps what the knob shows. On the length screen a fist from either hand keeps the version that showed `LENGTH_KEEP_LOOKBACK_MS` before the hand began to close, and Keep and Leave without keeping stay for pointing and clicks. Mouse clicks work on every option.
  - **Failed requests** keep the text unchanged and offer Try again: point at it and close the hand.
  - **Legends.** Browsing: "☝️ Words · ✌️ Sentences · 🖐 Paragraphs · ✊ Close to open · 🤏↕ Drag to scroll", current level lit. Word, tone and length: "🤏⟳ Grab and turn the knob · ✊ Close to keep · 👎 Leave", the first lit while grabbed. Failed: "☝️✊ Point and close · 👎 Leave".
  - **Dev hooks.** The dev server exposes `window.__handsEvent`, `window.__pointEvent` and `window.__handsFrames` so the end to end tests can drive gestures, since the fake camera shows no hands. Pressing R in hands mode records the tracker's landmarks (no video) and R again saves them as JSON, so gestures can be replayed through the recognizer and thresholds tuned on real hands.

## Licenses

MediaPipe (`@mediapipe/tasks-vision`) and the hand landmark model are Apache 2.0. Google's model card lists surveillance, identifying people and decisions where lives are at stake as out of scope.
