#!/bin/sh
# What the Gestiq icon runs on a Mac or Linux. `node gestiq.mjs install` fills in the three lines below.
# Icons don't get the terminal's PATH, so the one from installing is kept to find Node.js and the CLIs.
node=@NODE@
folder=@FOLDER@
PATH=@PATH@
PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
REWRITE_CLI=@CLI@
export PATH REWRITE_CLI

tell() {
  if [ "$(uname)" = Darwin ]; then
    osascript -e 'on run argv' -e 'display alert (item 1 of argv)' -e 'end run' "$1" >/dev/null
  else
    zenity --error --title=Gestiq --text="$1" 2>/dev/null || kdialog --title Gestiq --error "$1" 2>/dev/null || notify-send Gestiq "$1"
  fi
}

[ -x "$node" ] || node=$(command -v node) || {
  tell 'Gestiq needs Node.js 24 or later. Install it from nodejs.org, then double click the icon again.'
  exit 1
}
[ -f "$folder/gestiq.mjs" ] || {
  tell 'Gestiq can’t find its folder. If you moved it, open a terminal there and run: node gestiq.mjs install'
  exit 1
}
# Without warnings, because what it prints when it fails is the alert.
said=$("$node" --no-warnings "$folder/gestiq.mjs" start 2>&1) || {
  tell "$said"
  exit 1
}
