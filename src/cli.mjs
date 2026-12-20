import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { browserSignIn, deviceSignIn, discover, profile, projectOrigin } from './oauth.mjs';

async function openBrowser(url) {
  const program = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'rundll32.exe' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  const child = spawn(program, args, { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();
}

const mode = process.argv[2] ?? 'browser';
const controller = new AbortController();
process.once('SIGINT', () => controller.abort());

try {
  if (mode !== 'browser' && mode !== 'device') throw new Error('Run npm start -- browser or npm start -- device.');
  const issuer = projectOrigin(process.env.USERSAU_ISSUER);
  const clientId = process.env.USERSAU_CLIENT_ID;
  if (!clientId) throw new Error('Set USERSAU_CLIENT_ID to this application’s Client ID.');
  const { signal } = controller;
  const metadata = await discover(issuer, signal);
  const options = { issuer, metadata, clientId, signal };
  const accessToken = mode === 'browser'
    ? await browserSignIn({ ...options, openBrowser })
    : await deviceSignIn({
        ...options,
        showCode({ userCode, verificationUri }) {
          console.log(`Open ${verificationUri} on another device. Enter ${userCode} and confirm access.`);
        },
      });
  const user = await profile({ ...options, accessToken });
  console.log(`Signed in as ${user.name ?? user.email ?? user.sub}`);
} catch (error) {
  console.error(controller.signal.aborted ? 'Sign-in cancelled.' : error.message);
  process.exitCode = 1;
}
