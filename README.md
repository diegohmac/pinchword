# Pinchword

A text editor you work with your hands, as an app for Mac and Windows. Type or paste your text and edit it as usual. The hand panel draws the hands it tracks and never shows the camera image. Once the camera is on, point with one, two or four fingers to highlight a word, sentence or paragraph, and pinch to open it. Grab like a dial and turn to try another word, change the tone of a sentence or change the length of a paragraph. You can lower your hand to read the preview and pinch anywhere to keep it, or hold a thumbs down to leave without it. Copy text takes the result out.

It's free, and versions come from the writer's own Claude Code or Codex. It was inspired by Kat the Poet Engineer's gestural writing demo, and the design is our own.

## Run it

You need Node.js 24 and pnpm. Run `pnpm install` from the repo root to install both workspace apps. Dependency scripts are off and versions are pinned.

### Website

Run `pnpm dev:web` and open [http://localhost:4321](http://localhost:4321). The site uses Astro and builds to static files in `apps/web/dist/`. To build just the website, run `pnpm --filter pinchword-web build`. `pnpm deploy:web` builds it and uploads it to Cloudflare as static files (`apps/web/wrangler.jsonc`).

### Desktop app

You need a camera and Claude Code or Codex signed in to use gestures and generate versions.

```sh
pnpm run setup         # downloads Electron and the hand model, and checks both against pinned hashes
pnpm dev               # opens the app, and the page updates as you edit
pnpm installers        # makes release/Pinchword-Mac.dmg and release/Pinchword-Windows.exe
```

- `pnpm dev` keeps its text and settings apart from the installed app's. Its camera permission belongs to the terminal it runs in.
- After changing `electron/` or `server/`, run `pnpm dev` again.
- The instructions versions are written with are in `server/rewrite.ts` and `server/cli.ts`.

Settings picks the CLI, model, reasoning level and speed. The choice is saved on this computer and sent with every request. Until the writer picks, it's Claude Code, or Codex when that's the only one installed, at low reasoning and standard speed: Haiku 5.5 for Claude Code and GPT 6.2 Sol for Codex. `REWRITE_CLI=codex` and `REWRITE_MODEL=<id>` change that starting point, but only to models on the list.

### Installers from `pnpm installers`

- **They're signed only for this computer.** Another Mac refuses to open the app until the person allows it in System Settings, Windows warns about an unknown publisher, an unsigned Mac app loses its camera permission with every new version, and it can't update itself, so it offers the website's download instead. `pnpm release` makes the signed ones.
- Until `distribution.json` has a domain, the website's buttons download from `apps/web/public/download/`: copy both installers from `release/` there to try them locally. Cloudflare never gets that folder (`public/.assetsignore`).

## Releases and hosting

`distribution.json` at the top of the repo holds the website's domain and the R2 bucket's name. With a domain, the website is at that domain, and the installers and the release record are at `downloads.<domain>`, which is the bucket. Installed apps check there for new versions, and the website's buttons download from there. Without one, apps built from this repo never check for updates.

Setting it up once:

1. Add the domain to Cloudflare and set `domain` in `distribution.json`.
2. `pnpm exec wrangler login`, then `pnpm exec wrangler r2 bucket create pinchword-downloads`, and connect `downloads.<domain>` to the bucket as its custom domain in the Cloudflare dashboard.
3. Add the domain to `apps/web/wrangler.jsonc` as a route, as its comment says, then `pnpm deploy:web`.
4. Keep a copy of `.secrets/release-private.pem` somewhere other than this computer. `pnpm release:key` made it and the public half in `apps/desktop/electron/release-public.pem`, and it refuses to replace it.
5. Signing settings go in `.secrets/release.env`, which git ignores. File settings hold paths, so the certificates can live outside the repo: the Developer ID certificate and its password (`CSC_LINK`, `CSC_KEY_PASSWORD_FILE`), the App Store Connect key that notarizes (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `APPLE_TEAM_ID`), and the Certum certificate in SimplySign's cloud (`WIN_SIGN_LIBRARY`, `WIN_SIGN_ALIAS`, `WIN_SIGN_CHAIN`, `WIN_SIGN_ROOTS`, `WIN_PUBLISHER_NAME`). A `NAME_FILE` line reads `NAME` from that file. Windows signing needs `jsign` and `osslsigncode` from Homebrew, and SimplySign Desktop logged in.

To release, run `pnpm ship` on master with everything committed. It does three things, and each also runs on its own. `pnpm bump` sets `version` in `apps/desktop/package.json` one patch past the newest `v*` tag (`--minor` or `--major` go at least that far, and a version already raised past the tag is kept) and makes the commit `chore(desktop): release version <version>`, without pushing (`scripts/prepare.ts`). Then ship pushes master and runs `pnpm release`. Run again after a stop, ship keeps the version it set, so nothing is bumped twice. Try `pnpm release --dry-run` first if you like. `pnpm release` refuses unless the commit is clean, pushed and newer than every `v*` tag, both platforms can be signed and SimplySign signs a test file, runs the type checks and unit tests, builds both installers into `release/<version>/`, signs the release record, uploads to the bucket, checks every file over HTTPS, and tags the commit with `v<version>`. A rerun after a stop reuses what was built from the same commit and skips what's already uploaded.

**Signing.** The Mac pass signs with the Developer ID, with the hardened runtime and only two entitlements, JavaScript's compiler and the camera (`electron/entitlements.mac.plist`), and notarizes. The app must then pass `codesign`, Gatekeeper as notarized, `stapler` and the team check. The Windows pass signs every program in the package, `.dll` files included, since Smart App Control checks each file Windows loads, through `scripts/windowsSign.ts`, electron-builder's signing hook. A file that already carries a valid signature, such as Microsoft's, is left as it is, and one whose signature doesn't verify stops the build. Afterwards every program is checked with `osslsigncode`, and the app and the installer must be ours and timestamped. Each platform is packaged with only its own settings, since electron-builder falls back from Windows settings to Mac ones. A dry run without some setting builds that platform unsigned and lists it.

Each version's files go under `releases/<version>/` and never change. Copies of the newest installers sit at the root for the website's buttons, and the root `release.json` goes up last, so an app never reads a record whose installers aren't there yet.

## Checks

```sh
pnpm typecheck
pnpm test         # unit tests
pnpm e2e          # builds and tests both apps using the installed Chrome and Electron
```

## How it works

The website's page, styles, and demo live in `apps/web/src/`. The paths below are relative to `apps/desktop/`.

| Area | Code |
| --- | --- |
| Text model, paragraphs, word count, local storage, target word counts per stop | `src/lib/doc.ts` |
| Undo rule | `src/lib/edit.ts` |
| What can be asked for, its prompts and checks | `server/rewrite.ts` |
| Running Claude Code and Codex, and why a run failed | `server/cli.ts` |
| What the page can ask for | `server/api.ts` |
| The app: window, menu, permissions, quitting | `electron/main.ts` |
| Serving the page and its requests inside the app | `electron/page.ts` |
| Finding the CLIs when the app is opened from the Dock | `electron/shellPath.ts` |
| The same requests in `pnpm dev` and the browser tests | `server/plugin.ts` |
| The installers | `electron-builder.yml`, icons in `electron/` |
| Updates in the app | `electron/updates.ts`, the release record in `electron/release.ts`, the button in `src/hands/TopBar.tsx` |
| Updates on a signed Mac | `electron/macUpdate.ts` |
| Releasing and signing | `scripts/release.ts`, `scripts/releasePlan.ts`, `scripts/windowsSign.ts`, `scripts/release-key.ts` |
| What the page says when a request fails | `src/components/ProblemText.tsx` |
| Allowed CLIs, models, reasoning levels and speeds | `src/lib/engines.ts`, `src/components/SettingsPanel.tsx` |
| Hand tracking (MediaPipe) | `src/camera/handTracker.ts` |
| Finger and thumb pose checks | `src/camera/gestures.ts` |
| Kept changes, settings | `src/App.tsx`, `src/components/` |
| The editor: text box and pointing layer | `src/hands/EditText.tsx`, `src/hands/BrowseText.tsx` |
| Toolbar, hand panel and gesture guide | `src/hands/TopBar.tsx`, `src/hands/HandBox.tsx`, `src/hands/Legend.tsx`, `src/hands/Icon.tsx`, `src/hands/overlay.ts`, `src/styles.css` |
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
- **Nothing listens on the network.** The one exception is a signed Mac staging an update: macOS's updater only downloads over HTTP, so the checked zip is served on 127.0.0.1, at an address with a random part only the updater is told, until it has it. The window loads `app://pinchword`, an address only this app understands, and asks for versions the same way. The text is saved in the app's own storage under that address, so changing it would lose everyone's text.
- **The page can't reach anything else.** The main process cancels every request that isn't the page's own, refuses new windows and other sites, and grants only the camera without sound and copying text. The one way out is a CLI's install guide (`INSTALL_PAGES` in `src/lib/engines.ts`): asking for a new window at exactly one of those two addresses opens it in the browser instead. The page is sandboxed and has no bridge to Node.js.
- **A cancelled request closes a stream.** Electron never tells the main process that the page gave up on a request, but it does close the reply. So a reply starts with a space right away and stays open while the CLI writes, and a failure is told in the reply instead of its status.
- **Closing the window quits,** on both systems, and waits until a running CLI is gone. A second copy can't open, since both would save over the same text.
- **Finding the CLIs.** Mac apps opened from the Dock don't get the terminal's `PATH`, so the app asks the person's shell for it at the start, and gives up after five seconds. On Windows, a CLI that npm installed as a script runs with the `node.exe` it finds, never with Pinchword itself. `/api/settings` tells the page which CLIs are there. Without either, a card with links to both install guides shows before the camera card, and Settings and the couldn't find message link to the missing one's guide. Someone who goes to install one comes back to the window, so while one is missing the page asks again on focus, and the installed app first reads the PATH again (the shell's on a Mac, the one saved in the registry on Windows), at most every 10 seconds.
- **No spelling check on Windows.** Electron would download its dictionary from Google. Macs check spelling themselves.
- **The CLIs use the account already signed in.** Pinchword never reads or asks for credentials. When a run fails, the page only hears which kind of problem it was. What the CLI said only goes to the app's log, and a failed sign in isn't even written there, since it can quote part of a key. Anything an agent session leaves in the environment is removed, so a run never thinks it's part of that session.
- **The CLIs can't act on files.** Claude runs with no tools (`--tools ""`), no MCP servers and no settings files. Codex runs in its read only sandbox with its shell, file viewing, apps, plugins, browser and web search turned off. Both run in an empty temporary folder that is deleted afterwards, and arguments are passed without a shell. Model, reasoning and speed only ever come from the allowlist in `src/lib/engines.ts`; anything else is refused. Claude's fast mode is passed as the fixed `--settings {"fastMode":true}`, and whether the account allows it is checked once each time Pinchword runs, with a tiny request that carries no script. Codex's Fast is its `priority` service tier, and Codex's Ultra reasoning is left out because it hands work to other agents. Stopping a run also stops whatever the CLI started. With `pnpm dev`, the server listens on 127.0.0.1 only and answers only its own page.
- **Updates only install what the release key signed.** The bucket is public, so the app trusts nothing in it on its own: the release record carries an Ed25519 signature that must match the public key built into the app, and a Windows installer runs only if its size and SHA-512 are the record's, checked again just before it runs. Losing the private key means installed apps can't take another update until people reinstall by hand.
- **How an update arrives.** The app reads `downloads.<domain>/release.json` at start and every 4 hours, through a session of its own, since the window's session refuses anything that isn't the page. The request carries nothing about the person or their text. A failed check only goes to the log. On Windows a newer version downloads in the background and the top bar shows Restart to update; quitting without it installs the update silently too. A signed Mac downloads the update zip, checks it the same way and hands it to macOS's updater, which refuses an app signed by anyone else and installs it at the next quit; the top bar shows Restart to update, which stops any running CLI first. If that updater refuses, as it does for an app it can't replace, or the app isn't signed, the top bar shows Get the new version, which opens the website. A failed download is tried again at the next check. Once a version is found the app stops checking until it's updated. The page asks the app about it once a minute (`/api/update`).
- **Packages:** versions are pinned exactly, dependency install scripts never run, and pnpm refuses any version published less than two weeks ago (`pnpm-workspace.yaml`).
- **Camera frames stay in the page.** Its Content Security Policy only allows connections to the app itself. MediaPipe's WebAssembly and model are inside the app, never loaded from a CDN. The camera is off until the writer turns it on from the card that explains it; after that first time it starts by itself on later visits (`pinchword:camera` in local storage). Not now leaves a Turn on camera button in the top bar. That card also says that the text goes to the CLI, so nobody can send any before reading it. The hand panel shows the tracked hand and any camera problems outside the writing area.
- **Hands mode:**
  - **One click.** A pinch of the pointing hand opens the highlighted text. Once the options are ready, the same pinch keeps the visible version. The other hand can't click.
  - **Every button works by hand** (`src/hands/useButtons.ts`). The button under the ring lights up and a pinch presses it, before anything else a pinch could mean. It looks at the page's real buttons, so a new button needs no wiring, and one that's covered or scrolled away can't be pressed. Controls have to be buttons: a hand can't open a system menu. While Settings is open the hands only reach that panel, a fist at its top or bottom edge scrolls it, and a thumbs down closes it.
  - **Pointer.** One raised hand moves a small ring that follows its knuckles (the base of the index and middle fingers), not the fingertip: the knuckles barely move when the hand pinches or changes its finger count, so the target stays put while you click. The hand raised first owns it until it's out of view for `POINTER_LOSS_MS`; the other hand never takes it. MediaPipe can swap a hand's Left and Right label while it moves, so a relabeled hand close to the last position stays the owner. A fixed box in the camera image (`POINTER_BOX`) maps to the whole screen, so the same hand spot always means the same screen spot. The ring shrinks as thumb and fingers close (`pinchProgress`, from `PINCH_OPEN_RATIO`) and fills while they touch. Lowering the hand hides the ring and the last glow stays.
  - **Levels by finger count** on the pointing hand, thumb ignored: one finger glows words, two sentences, four paragraphs, across the whole text at one size. A count must hold `LEVEL_HOLD_MS`; any other shape keeps the level, and nothing changes while that hand pinches.
  - **The pinch** is the thumb meeting the index alone, the index and middle, or all four fingertips, so nobody has to change their finger count to click, which would also change the level. It starts when the tips are close (`PINCH_DOWN_RATIO`, or `GATHER_DOWN_RATIO` with more than the index) and lasts until they part past `PINCH_UP_RATIO`. With the middle fingertip well away (`PINCH_APART`) it's the index alone. With the middle finger in it, it's a pinch only while the fingertips stay out in front of the palm (`GATHER_REACH`, and `GATHER_HOLD_REACH` once it has started), since in a closing hand they go on in, and only if the hand pointed within `POINTED_MS`, since a resting hand often looks the same. A pinch is also dropped if the hand folds, letting go with the index curling further in isn't a click, and after a fist the index has to straighten before the hand can pinch. With the index alone, how long it looks says nothing: in an "OK" it curls as much as in a loose fist. The limits come from running the tracker on about 2,000 photos of hands from the public HaGRID set, its four finger pinch included, then replaying moves between those shapes. The pick and the level freeze from the moment the tips come within `PINCH_UP_RATIO`, so the click acts on what glowed before the fingers closed. It clicks on release if it lasted between `pinchTapMinMs` and `pinchTapMaxMs` and the knuckle moved less than `pinchDragTravel` palm lengths; moving further makes it a drag, which does nothing. After a click, a pinch that starts within `pinchTapPauseMs` doesn't click, since fingers often touch again as the hand relaxes.
  - **Scrolling with a fist at an edge** (`src/hands/edgeScroll.ts`). The top and bottom of the text, a tenth of the window high, fade with an arrow wherever there's more to read that way. Closing the pointing hand into a fist in one (`handFist`) lights it after `EDGE_WAIT_MS` and scrolls at one steady speed, `EDGE_SPEED`, so a hand closing on its way somewhere doesn't scroll. A fist counts when every fingertip sits over the palm or every finger bends well past a right angle. Both readings use depth, so they hold as the hand turns. How close the fingertips look to their knuckles on the flat image isn't used, because a tilted pinch looks the same. Once scrolling, it goes on until a finger opens (`fingerOut`), since a turning fist doesn't read as one in every frame, and a finger that seems out for under `EDGE_GAP_MS` doesn't stop it. A fist above or below the text column counts as in that edge. Buttons outside the text take priority. While a fist scrolls nothing glows and no button lights up, so a pinch opens nothing; an open hand in an edge points at the text there like anywhere else. Settings scrolls the same way inside the panel. A pinch used to scroll by dragging, but the same pinch opens words and drops when tracking blinks.
  - **Options open at the text.** A word has a strip underneath with the original at the right. Tone and length have strips above the text with the original in the middle when both sides are available. The editor makes room between lines for the strip, including while versions load or an error is showing. `FocusText.tsx` measures its height and `styles.css` adds space to the selected line without inserting anything in the draft. The strip follows a word that wraps and scrolls sideways to keep the current choice visible.
  - **Grab and turn.** The one way to move through the options by hand. A fully open hand that curls as if round a dial locks on, every `TURN_STEP` degrees of turn previews the next option that way, and straight fingers let go. Moving the hand without turning it does nothing. Curl is the bend at each finger's middle joint with depth counted (`fingerCurls`), since fingers curled at the camera look merely short in the image; the limits come from the same kind of hand photos as the pinch. The turn is measured on the palm alone, so moving fingers don't count. Only a hand that was open a moment ago can lock, so one that rests curled never does. Turning back takes less than turning on, so a hand back where it started shows the option it started on. Either end holds the last option, and turning on past it never has to be unwound first. Opening the hand, turning it back and grabbing again goes on from the same option. While locked the ring becomes a dial that stays put, and once it has turned the hand presses no buttons. A hand round a small dial touches its thumb with every fingertip, just like a pinch. So if the option changed while the fingers were together, opening them only lets go; if it didn't, it's a pinch and keeps the choice. Lowering the hand or closing it also lets go.
  - **Keeping a choice.** The preview stays when the hand opens, moves or goes out of view, so you can rest and read, and then pinch anywhere to keep it. A pinch on another label only shows that version, and a second pinch keeps it, so a hand left over the wrong label keeps nothing by mistake. With a mouse, hover shows a temporary preview and clicking keeps a choice.
  - **Leaving.** A thumbs down from either hand, held for `thumbsDownHoldMs`, leaves without keeping anything, also while choices are loading or after a failure. While browsing it does nothing. A misread frame doesn't restart the hold (`thumbsDownGapMs`). A pinch that began before the choices showed doesn't keep one. Escape also leaves, and so does keeping the original.
  - **Failed requests** keep the text unchanged and say what to do. The message names the CLI that failed, even after another is picked in Settings. Only a reply that couldn't be used is asked for again by itself. Try again and Leave work like any button, and a pinch anywhere else also tries again.
  - **Gesture guide.** The guide changes with the current action and highlights the active finger count while browsing. Setup and the guide sit to the right of the draft, or below it in a narrow or short window. This keeps both the text and its scroll edges clear. The editor measures the column again whenever the panel changes its width, even if the window stays the same size. Settings keeps its own guide visible while the controls scroll.
  - **Dev hooks.** The dev server exposes `window.__handsEvent`, `window.__pointEvent` and `window.__handsFrames` so the end to end tests can drive gestures, since the fake camera shows no hands. Pressing R in hands mode records the tracker's landmarks (no video) and R again saves them as JSON, so gestures can be replayed through the recognizer and thresholds tuned on real hands.

## Licences

Pinchword is open source under the MIT licence (`LICENSE`). It isn't made or endorsed by Anthropic or OpenAI.

The app contains React, which is MIT, MediaPipe (`@mediapipe/tasks-vision`), which is Apache 2.0 like the hand landmark model, and Electron with Chromium. Their notices go in the app: the build writes `licenses.md` for the page, electron-builder adds Electron's and Chromium's, and the Apache text is `LICENSE-APACHE-2.0.txt`. Google's model card lists surveillance, identifying people and decisions where lives are at stake as out of scope.
