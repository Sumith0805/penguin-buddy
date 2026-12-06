// Builds the app and publishes it as a new GitHub release. Installed apps update themselves from it.
// Usage: raise "version" in package.json, commit, then: npm run release
const { execSync } = require('child_process');
const run = (cmd, env) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } });
const out = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();

let token = process.env.GH_TOKEN;
if (!token) {
  try { token = out('gh auth token'); }
  catch { console.error('Sign in to GitHub first: gh auth login'); process.exit(1); }
}
const { version } = require('../package.json');
const tag = `v${version}`;
console.log(`Publishing Penguin Buddy ${version}…`);

// GitHub only publishes a release for a tag that already exists, so tag this commit and push it first.
if (!out(`git tag --list ${tag}`)) run(`git tag ${tag}`);
run('git push origin HEAD');
run(`git push origin ${tag}`);

run('npm run build:web');
run('npx electron-builder --win nsis --publish never');
// Upload in one step (electron-builder's own parallel uploads can race to create the release).
// latest.yml is what installed apps read to find the update.
const files = ['dist/PenguinBuddySetup.exe', 'dist/PenguinBuddySetup.exe.blockmap', 'dist/latest.yml'].join(' ');
run(`gh release create ${tag} ${files} --verify-tag --title ${version} --notes "Penguin Buddy ${version}"`, { GH_TOKEN: token });
console.log(`Done. Version ${version} is live: installed apps will update on their own.`);
