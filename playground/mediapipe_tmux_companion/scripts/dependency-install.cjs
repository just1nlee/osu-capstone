const { createHash } = require('node:crypto');
const { accessSync, constants, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { dependencies, devDependencies } = require('../package.json');

const root = join(__dirname, '..');
const modules = join(root, 'node_modules');
const receipt = join(modules, '.companion-install');
const fingerprint = createHash('sha256');

for (const file of ['package.json', 'package-lock.json', 'scripts/prepare-pty.cjs', 'scripts/dependency-install.cjs']) {
  fingerprint.update(readFileSync(join(root, file)));
  fingerprint.update('\0');
}
fingerprint.update([process.platform, process.arch, process.version].join('\0'));
const current = fingerprint.digest('hex');

function npmDependenciesAreCurrent() {
  try {
    if (readFileSync(receipt, 'utf8') !== current) return false;
    accessSync(join(modules, '.bin', 'electron'), constants.X_OK);
  } catch {
    return false;
  }
  return Object.keys({ ...dependencies, ...devDependencies })
    .every(name => existsSync(join(modules, name, 'package.json')));
}

if (process.argv[2] === '--record') {
  writeFileSync(receipt, current);
} else {
  process.exitCode = npmDependenciesAreCurrent() ? 0 : 1;
}
