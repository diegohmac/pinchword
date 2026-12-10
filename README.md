# Gestiq

A local demo of a writing editor worked with your hands. The page is a plain text editor: type or paste any text and edit it there as usual. The camera image is never shown; while the camera is on, a small box in the corner draws only the hand it tracks. Once the camera is on, point with one, two or four fingers to highlight a word, sentence or paragraph, and pinch to open it. Grab like a dial and turn to try another word, change the tone of a sentence or change the length of a paragraph. You can lower your hand to read the preview and pinch anywhere to keep it, or hold a thumbs down to leave without it. Copy text takes the result out.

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
| Hands mode: screen, pointer, levels, shapes, gestures | `src/hands/HandsMode.tsx`, `src/hands/pointer.ts`, `src/hands/level.ts`, `src/hands/shapes.ts`, `src/hands/recognizer.ts`, `src/hands/targets.ts` |
| Options and the dial | `src/hands/useFocus.ts`, `src/hands/FocusText.tsx`, `src/hands/FocusOptions.tsx`, `src/hands/dial.ts` |
| Pressing buttons by hand | `src/hands/useButtons.ts` |
| Sentence and word ranges in a paragraph | `src/lib/segment.ts` |

### Rules that aren't obvious from the code

- **The text is kept exactly as typed.** Paragraphs are runs of non-blank lines between blank lines, read from the text on every change (`paragraphsOf`). Nothing changes until Keep, and Keep checks the paragraph still matches the text the choices were written from.
- **Two layers, one layout.** The text box grows with its text, and behind it a copy of the same text, split into the units the hand can point at, draws the glow with see-through letters. Both use the same font, wrapping and padding, with kerning and ligatures off since span edges break them. Typing pauses while options are open, and the cursor comes back where it was.
- **Word counts** count anything with a letter or digit between spaces, for the top bar, the length labels and the targets sent to the model.
- **Undo only undoes a kept change** while that paragraph still reads exactly as it was kept.
- **Versions must go the requested way.** The server drops any "shorter" version that isn't shorter in spoken words, and the reverse for "longer".
- **A late reply can't reopen an edit.** Each request has an id, and anything that isn't the current request is ignored.
- **The CLIs can't act on files.** Claude runs with no tools (`--tools ""`), no MCP servers and no settings files. Codex runs in its read only sandbox with its shell, file viewing, apps, plugins, browser and web search turned off. Both run in an empty temporary folder that is deleted afterwards, and arguments are passed without a shell. Model, reasoning and speed only ever come from the allowlist in `src/lib/engines.ts`; anything else is refused. Claude's fast mode is passed as the fixed `--settings {"fastMode":true}`, and whether the account allows it is checked once per server run with a tiny request that carries no script. Codex's Fast is its `priority` service tier, and Codex's Ultra reasoning is left out because it hands work to other agents. The endpoint only answers JSON requests from this page, so other sites open in the browser can't trigger it. The dev server listens on 127.0.0.1 only.
- **Packages:** versions are pinned exactly, dependency install scripts never run, and pnpm refuses any version published less than two weeks ago (`pnpm-workspace.yaml`).
- **Camera frames stay in the browser.** The page's Content Security Policy only allows connections to this dev server. MediaPipe's WebAssembly and model are served from this app, never from a CDN. The camera is off until the writer turns it on from the card that explains it; after that first time it starts by itself on later visits (`gestiq:camera` in local storage). Not now leaves a Turn on camera button in the top bar.
- **Hands mode:**
  - **One click.** A pinch of the pointing hand opens the highlighted text. Once the options are ready, the same pinch keeps the visible version. The other hand can't click.
  - **Every button works by hand** (`src/hands/useButtons.ts`). The button under the ring lights up and a pinch presses it, before anything else a pinch could mean. It looks at the page's real buttons, so a new button needs no wiring, and one that's covered or scrolled away can't be pressed. Controls have to be buttons: a hand can't open a browser menu. While Settings is open the hands only reach that panel, pinch and drag scrolls it, and a thumbs down closes it.
  - **Pointer.** One raised hand moves a small ring that follows its knuckles (the base of the index and middle fingers), not the fingertip: the knuckles barely move when the hand pinches or changes its finger count, so the target stays put while you click. The hand raised first owns it until it's out of view for `POINTER_LOSS_MS`; the other hand never takes it. MediaPipe can swap a hand's Left and Right label while it moves, so a relabeled hand close to the last position stays the owner. A fixed box in the camera image (`POINTER_BOX`) maps to the whole screen, so the same hand spot always means the same screen spot. The ring shrinks as thumb and index close (`pinchProgress`, from `PINCH_OPEN_RATIO`) and fills while they touch. Lowering the hand hides the ring and the last glow stays.
  - **Levels by finger count** on the pointing hand, thumb ignored: one finger glows words, two sentences, four paragraphs, across the whole text at one size. A count must hold `LEVEL_HOLD_MS`; any other shape keeps the level, and nothing changes while that hand pinches.
  - **The pinch** is thumb and index alone. It starts when their tips are close (`PINCH_DOWN_RATIO`) and the middle fingertip is well apart from both (`PINCH_APART`), and lasts until they part past `PINCH_UP_RATIO`. A closing hand passes through the same thumb and index shape, so a pinch is dropped if the middle finger joins or the hand folds, letting go with the index curling further in isn't a click, and after a fist the index has to straighten before the hand can pinch. How long the index looks says nothing: in an "OK" it curls as much as in a loose fist. The limits come from running the tracker on about 2,000 photos of hands from the public HaGRID set, then replaying moves between those shapes. The pick freezes from the moment the tips come within `PINCH_UP_RATIO`, so the click acts on what glowed before the fingers closed. It clicks on release if it lasted between `pinchTapMinMs` and `pinchTapMaxMs` and the knuckle moved less than `pinchDragTravel` palm lengths; moving further makes it a drag, which scrolls while browsing. After a click, a pinch that starts within `pinchTapPauseMs` doesn't click, since fingers often touch again as the hand relaxes. Scrolling doesn't wait.
  - **Options open at the text.** A word has a strip underneath with the original at the right. Tone and length have strips above the text with the original in the middle when both sides are available. Tone and length stay anchored. Word choices move down if a synonym wraps onto another line. It scrolls sideways if the labels need more room.
  - **Grab and turn.** The one way to move through the options by hand. A fully open hand that curls as if round a dial locks on, every `TURN_STEP` degrees of turn previews the next option that way, and straight fingers let go. Moving the hand without turning it does nothing. Curl is the bend at each finger's middle joint with depth counted (`fingerCurls`), since fingers curled at the camera look merely short in the image; the limits come from the same kind of hand photos as the pinch. The turn is measured on the palm alone, so moving fingers don't count. Only a hand that was open a moment ago can lock, so one that rests curled never does. Turning back takes less than turning on, so a hand back where it started shows the option it started on. Either end holds the last option, and turning on past it never has to be unwound first. Opening the hand, turning it back and grabbing again goes on from the same option. While locked the ring becomes a dial that stays put, and the hand presses no buttons. Lowering the hand or closing it also lets go.
  - **Keeping a choice.** The preview stays when the hand opens, moves or goes out of view, so you can rest and read, and then pinch anywhere to keep it. A pinch on another label only shows that version, and a second pinch keeps it, so a hand left over the wrong label keeps nothing by mistake. With a mouse, hover shows a temporary preview and clicking keeps a choice.
  - **Leaving.** A thumbs down from either hand, held for `thumbsDownHoldMs`, leaves without keeping anything, also while choices are loading or after a failure. While browsing it does nothing. A misread frame doesn't restart the hold (`thumbsDownGapMs`). A pinch that began before the choices showed doesn't keep one. Escape also leaves, and so does keeping the original.
  - **Failed requests** keep the text unchanged. Try again and Leave work like any button, and a pinch anywhere else also tries again.
  - **Legends.** Browsing: "☝️ Words · ✌️ Sentences · 🖐 Paragraphs · 🤏 Pinch to open · 🤏↕ Pinch and drag to scroll", current level lit. Options: "🖐 Open your hand · ↻ Grab and turn to explore · 🤏 Pinch to keep · 👎 Thumbs down to leave". Holding the dial: "↻ Turn to explore · 🖐 Open your hand to let go · 🤏 Pinch to keep". Loading: "👎 Thumbs down to leave". Failed: "🤏 Pinch to try again · 👎 Thumbs down to leave". Settings: "👉 Point · 🤏 Pinch to choose · 👎 Thumbs down to close".
  - **Dev hooks.** The dev server exposes `window.__handsEvent`, `window.__pointEvent` and `window.__handsFrames` so the end to end tests can drive gestures, since the fake camera shows no hands. Pressing R in hands mode records the tracker's landmarks (no video) and R again saves them as JSON, so gestures can be replayed through the recognizer and thresholds tuned on real hands.

## Licenses

MediaPipe (`@mediapipe/tasks-vision`) and the hand landmark model are Apache 2.0. Google's model card lists surveillance, identifying people and decisions where lives are at stake as out of scope.
