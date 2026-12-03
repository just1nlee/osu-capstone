const { chmodSync, statSync } = require('node:fs');
const { dirname, join } = require('node:path');

if (process.platform === 'darwin') {
  // node-pty 1.1.0 ships its macOS prebuilt helper without execute permissions.
  const root = dirname(require.resolve('node-pty/package.json'));
  for (const directory of ['prebuilds/darwin-arm64', 'prebuilds/darwin-x64', 'build/Release']) {
    const helper = join(root, directory, 'spawn-helper');
    const stat = statSync(helper, { throwIfNoEntry: false });
    if (stat?.isFile() && !(stat.mode & 0o100)) chmodSync(helper, stat.mode | 0o100);
  }
}
