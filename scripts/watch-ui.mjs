import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const UI_DIR = path.resolve(process.cwd(), 'src/ui');
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const STAGING_DIR = path.join(os.tmpdir(), 'change-proof-dist-staging');

let building = false;
let pending = false;
let debounceTimer = null;

function syncDir(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      syncDir(srcPath, destPath);
      continue;
    }
    // Hashed assets (fonts, chunks) are content-addressed: skip if already present to avoid Windows EPERM locks.
    const isHashedAsset = srcDir !== STAGING_DIR && fs.existsSync(destPath);
    if (isHashedAsset) {
      continue;
    }
    try {
      fs.copyFileSync(srcPath, destPath);
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY') && fs.existsSync(destPath)) {
        continue;
      }
      throw err;
    }
  }
}

function runBuild() {
  if (building) {
    pending = true;
    return;
  }
  building = true;
  console.log('\n[watch-ui] Building dist/...');
  const child = spawn(
    'npx',
    ['vite', 'build', '--outDir', `"${STAGING_DIR}"`, '--emptyOutDir', 'true'],
    {
      stdio: 'inherit',
      shell: true,
    },
  );
  child.on('exit', (code) => {
    if (code === 0) {
      try {
        syncDir(STAGING_DIR, DIST_DIR);
        console.log('[watch-ui] dist/ ready.');
      } catch (err) {
        console.error('[watch-ui] Failed to sync dist/:', err);
      }
    } else {
      console.log(`[watch-ui] build exited with ${code}`);
    }
    building = false;
    if (pending) {
      pending = false;
      runBuild();
    }
  });
}

// Start static preview server for forge tunnel (port 5173, bound to IPv4 + IPv6)
spawn('npx', ['vite', 'preview', '--host', '--port', '5173', '--strictPort'], {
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
