import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const UI_DIR = path.resolve(process.cwd(), 'src/ui');
let building = false;
let pending = false;
let debounceTimer = null;

function runBuild() {
  if (building) {
    pending = true;
    return;
  }
  building = true;
  console.log('\n[watch-ui] Building dist/...');
  const child = spawn('npx', ['vite', 'build'], {
    stdio: 'inherit',
    shell: true,
  });
  child.on('exit', (code) => {
    building = false;
    console.log(code === 0 ? '[watch-ui] dist/ ready.' : `[watch-ui] build exited with ${code}`);
    if (pending) {
      pending = false;
      runBuild();
    }
  });
}

// Start static preview server for forge tunnel (port 5173)
spawn('npx', ['vite', 'preview', '--port', '5173', '--strictPort'], {
  stdio: 'inherit',
  shell: true,
});

// Initial build + watch src/ui for changes
runBuild();

fs.watch(UI_DIR, { recursive: true }, (_eventType, filename) => {
  if (!filename || filename.includes('.test.')) {
    return;
  }
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    runBuild();
  }, 200);
});
