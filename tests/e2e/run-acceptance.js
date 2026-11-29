'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const electron = require('electron');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const artifacts = path.join(root, 'test-artifacts', `e2e-${stamp}`);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'jtac-e2e-data-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jtac-e2e-profile-'));
fs.mkdirSync(artifacts, { recursive: true });

function runPhase(phase) {
  return new Promise((resolve, reject) => {
    const child = spawn(electron, ['--in-process-gpu', '--disable-gpu', '--disable-gpu-compositing', '.'], {
      cwd: root, windowsHide: true,
      env: { ...process.env, JTAC_E2E: '1', JTAC_E2E_PHASE: phase, JTAC_DATA_DIR: data, JTAC_SPEECH_CMD: `${process.execPath}|${require('path').join(__dirname, 'mock-speech.js')}`,
        JTAC_E2E_PROFILE: profile, JTAC_E2E_ARTIFACTS: artifacts }
    });
    let output = '';
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      fn(value);
    };
    const timeout = setTimeout(() => {
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }).unref();
      finish(reject, new Error(`Electron phase ${phase} timed out after 20 seconds`));
    }, 20000);
    child.stdout.on('data', (chunk) => { output += chunk; process.stdout.write(chunk); });
    child.stderr.on('data', (chunk) => { output += chunk; process.stderr.write(chunk); });
    child.on('error', (error) => finish(reject, error));
    child.on('exit', (code) => code === 0 ? finish(resolve, output) : finish(reject, new Error(`Electron phase ${phase} failed (${code})\n${output}`)));
  });
}

(async () => {
  await runPhase('main');
  await runPhase('restart');
  console.log(`E2E acceptance passed. Hidden artifacts: ${artifacts}`);
})().catch((error) => { console.error(error.stack || error); process.exitCode = 1; }).finally(() => {
  for (const dir of [data, profile]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  const runs = fs.readdirSync(path.dirname(artifacts)).filter((name) => name.startsWith('e2e-')).sort();
  for (const old of runs.slice(0, -3)) fs.rmSync(path.join(path.dirname(artifacts), old), { recursive: true, force: true });
});
