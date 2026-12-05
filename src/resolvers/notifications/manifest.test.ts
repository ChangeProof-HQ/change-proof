// @vitest-environment node
/**
 * Manifest guard for the scheduled notification and retention triggers.
 * Forge accepts at most five `scheduledTrigger` modules per app, so the
 * manifest must consolidate the notification sweep instead of declaring one
 * module per capability. Specs: FEAT-011, FEAT-012, NFR-033.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface ScheduledTrigger {
  key: string;
  functionName: string;
  interval: string;
}

function readScheduledTriggers(): ScheduledTrigger[] {
  const manifest = readFileSync(resolve(process.cwd(), 'manifest.yml'), 'utf8');
  const lines = manifest.split(/\r?\n/);
  const start = lines.findIndex((line) => /^ {2}scheduledTrigger:\s*$/.test(line));
  if (start === -1) throw new Error('manifest.yml has no scheduledTrigger modules');

  const triggers: ScheduledTrigger[] = [];
  let current: Partial<ScheduledTrigger> | undefined;

  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    // A line indented two spaces or less starts the next top-level module.
    if (/^ {0,3}\S/.test(line)) break;

    const entry = /^ {4}- key:\s*(\S+)\s*$/.exec(line);
    if (entry) {
      if (current?.key) triggers.push(current as ScheduledTrigger);
      current = { key: entry[1] };
      continue;
    }

    const property = /^ {6}(function|interval):\s*(\S+)\s*$/.exec(line);
    if (property && current) {
      if (property[1] === 'function') current.functionName = property[2];
      else current.interval = property[2];
    }
  }

  if (current?.key) triggers.push(current as ScheduledTrigger);
  return triggers;
}

const REQUIRED_KEYS = [
  'changeproof-disposition-due-reminder',
  'changeproof-notification-sweep',
  'changeproof-certification-watchlist',
  'changeproof-drift-sweep',
  'changeproof-product-event-retention',
] as const;

describe('manifest scheduled triggers (FEAT-011, FEAT-012, NFR-033)', () => {
  it('stays within Forge\'s five scheduled-trigger limit', () => {
    const triggers = readScheduledTriggers();
    expect(triggers).toHaveLength(5);
    expect(new Set(triggers.map((trigger) => trigger.key)).size).toBe(triggers.length);
  });

  it('keeps a module for every scheduled capability', () => {
    const keys = readScheduledTriggers().map((trigger) => trigger.key);
    expect(keys).toEqual(expect.arrayContaining([...REQUIRED_KEYS]));
  });

  it('routes notification sweeps to the notification scheduler and retention to analytics', () => {
    for (const trigger of readScheduledTriggers()) {
      if (trigger.key === 'changeproof-product-event-retention') {
        expect(trigger.functionName).toBe('analytics-retention');
        expect(trigger.interval).toBe('day');
      } else {
        expect(trigger.functionName).toBe('notification-scheduler');
      }
    }
  });

  it('keeps a separate hourly drift trigger so the shared sweep skips drift', () => {
    const drift = readScheduledTriggers().find(
      (trigger) => trigger.key === 'changeproof-drift-sweep',
    );
    expect(drift).toMatchObject({ functionName: 'notification-scheduler', interval: 'hour' });
  });
});
