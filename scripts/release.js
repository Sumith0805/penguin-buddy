// Builds the app and publishes it as a new GitHub release. Installed apps update themselves from it.
// Usage: raise "version" in package.json, then: npm run release
const { execSync } = require('child_process');
const run = (cmd, env) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } });

let token = process.env.GH_TOKEN;
if (!token) {
  try { token = execSync('gh auth token', { encoding: 'utf8' }).trim(); }
  catch { console.error('Sign in to GitHub first: gh auth login'); process.exit(1); }
}
const { version } = require('../package.json');
console.log(`Publishing Penguin Buddy ${version}…`);
run('npm run build:web');
run('npx electron-builder --win nsis --publish always', { GH_TOKEN: token });
console.log(`Done. Version ${version} is live: installed apps will update on their own.`);
