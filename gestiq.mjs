// Installs, starts and removes Gestiq: `node gestiq.mjs install --cli claude|codex`, `start`, `uninstall`.
// This file only checks Node's version, so it has to run on old ones too. The work is in desktop/commands.ts.
const command = process.argv[2]
const fail = (message) => {
  console.error(message)
  process.exitCode = 1
}

if (Number(process.versions.node.split('.')[0]) < 24) {
  fail(command === 'start'
    ? 'Gestiq needs Node.js 24 or later. Install it from nodejs.org, then double click the icon again.'
    : `Gestiq needs Node.js 24 or later. This computer has ${process.versions.node}. Install a newer version from nodejs.org, then run this again.`)
} else {
  import('./desktop/commands.ts')
    .then(({ main }) => main(command, process.argv.slice(3)))
    .catch((e) => fail(e.message))
}
