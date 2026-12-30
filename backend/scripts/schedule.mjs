// Run as a single background worker with a durable backup volume.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readdirSync, mkdirSync } from 'node:fs';
const dest = process.env.BACKUP_DIR;
const hour = Number(process.env.BACKUP_UTC_HOUR ?? 21);
if (!dest || !process.env.DATABASE_URL || !Number.isInteger(hour) || hour < 0 || hour > 23)
  throw new Error('Set DATABASE_URL, BACKUP_DIR and an optional BACKUP_UTC_HOUR (0–23)');
mkdirSync(dest, { recursive: true, mode: 0o700 });
let running = false;
function tick() {
  if (running) return;
  const now = new Date();
  const scheduled = new Date(now);
  scheduled.setUTCHours(hour, 0, 0, 0);
  if (scheduled > now) scheduled.setUTCDate(scheduled.getUTCDate() - 1);
  const start = scheduled.toISOString().slice(0, 13);
  const files = new Set(readdirSync(resolve(dest)));
  if (
    [...files].some(
      (name) => name.endsWith('.pos.gz') && name.slice(0, 13) >= start && files.has(name + '.sha256'),
    )
  )
    return;
  running = true;
  const task = spawn(process.execPath, [fileURLToPath(new URL('backup.mjs', import.meta.url)), 'create'], {
    stdio: 'inherit',
  });
  task.on('close', (code) => {
    running = false;
    if (code) console.error('Scheduled backup failed. Retrying in 15 minutes.');
  });
}
tick();
setInterval(tick, 900000);
