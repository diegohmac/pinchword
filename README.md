# Pinchword

A text editor you work with your hands, for Mac and Windows. Point at a word, sentence or paragraph, pinch to open it, and turn your hand like a dial to try another word, a different tone or a new length. The versions come from your own Claude Code or Codex, so it's free.

[![Watch the 36 second Pinchword demo](docs/demo.webp)](https://pinchword.com/#watch)

It was inspired by [Kat the Poet Engineer's gestural writing demo](https://x.com/poetengineer__/status/2094469325096636499). The design is our own.

Download it from [pinchword.com](https://pinchword.com), where you can also try the editing without a camera.

You need a camera, and Claude Code or Codex installed and signed in.

## Using it

- Type or paste your text and edit it as usual. Copy text takes the result out.
- Turn on the camera. The hand panel draws the hands it tracks and never shows the camera image.
- Point with one finger for words, two for sentences or four for paragraphs, and pinch to open what's highlighted.
- Grab like a dial and turn to move through the options.
- Lower your hand to read the preview, then pinch anywhere to keep it, or hold a thumbs down to leave without it.
- Close your hand into a fist and move it up or down to scroll.
- The speaker button turns gesture sounds on or off. Pinchword remembers your choice on this computer.
- Settings picks the CLI, model, reasoning level and speed, and remembers them on this computer. Until you pick, it's Claude Code with Haiku 5.5, or Codex with GPT 6.2 Sol when that's the only one installed, at low reasoning and standard speed.

## Licences

Pinchword is open source under the MIT licence (`LICENSE`). It isn't made or endorsed by Anthropic or OpenAI.

The app contains React, which is MIT, MediaPipe (`@mediapipe/tasks-vision`), which is Apache 2.0 like the hand landmark model, and Electron with Chromium. Their notices go in the app: the build writes `licenses.md` for the page, electron-builder adds Electron's and Chromium's, and the Apache text is `LICENSE-APACHE-2.0.txt`. Google's model card lists surveillance, identifying people and decisions where lives are at stake as out of scope.
