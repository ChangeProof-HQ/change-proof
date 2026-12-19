// @vitest-environment node
/**
 * Manifest guard for the async queue consumers.
 * `@forge/events` 3.x (the v2 manifest shape) requires consumers to bind a
 * `function` key and rejects the deprecated v1 `resolver:` form at deploy.
 * Specs: architecture.md (long work runs through an async queue), FEAT-002,
 *        FEAT-009, NFR-025..NFR-027, issue #250.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Consumer {
  key: string;
  queue?: string;
  functionName?: string;
  hasResolver: boolean;
}

function readConsumers(): Consumer[] {
  const manifest = readFileSync(resolve(process.cwd(), 'manifest.yml'), 'utf8');
  const lines = manifest.split(/\r?\n/);
  const start = lines.findIndex((line) => /^ {2}consumer:\s*$/.test(line));
  if (start === -1) throw new Error('manifest.yml has no consumer modules');

  const consumers: Consumer[] = [];
  let current: Consumer | undefined;

  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    // A line indented two spaces or less starts the next top-level module.
    if (/^ {0,3}\S/.test(line)) break;

    const entry = /^ {4}- key:\s*(\S+)\s*$/.exec(line);
    if (entry) {
      if (current) consumers.push(current);
      current = { key: entry[1] ?? '', hasResolver: false };
      continue;
    }

    if (!current) continue;
    const property = /^ {6}(function|queue|resolver):(?:\s*(\S+))?\s*$/.exec(line);
    if (!property) continue;
    if (property[1] === 'function') current.functionName = property[2];
    if (property[1] === 'queue') current.queue = property[2];
    if (property[1] === 'resolver') current.hasResolver = true;
  }

  if (current) consumers.push(current);
  return consumers;
}

const EXPECTED_CONSUMERS = [
  { key: 'impact-scan-consumer', queue: 'impact-scan-queue', functionName: 'scan-worker' },
  {
    key: 'registry-import-consumer',
    queue: 'registry-import-queue',
    functionName: 'registry-import-worker',
  },
  { key: 'eval-evaluation-consumer', queue: 'eval-evaluation-queue', functionName: 'eval-worker' },
] as const;

describe('manifest async queue consumers (@forge/events v2)', () => {
  it('binds all three consumers with function: and no resolver property', () => {
    const consumers = readConsumers();

    expect(consumers).toHaveLength(EXPECTED_CONSUMERS.length);
    for (const expected of EXPECTED_CONSUMERS) {
      const consumer = consumers.find((entry) => entry.key === expected.key);
      expect(consumer).toBeDefined();
      expect(consumer).toMatchObject({
        queue: expected.queue,
        functionName: expected.functionName,
        hasResolver: false,
      });
    }
    expect(consumers.some((consumer) => consumer.hasResolver)).toBe(false);
  });

  it('declares no resolver: consumer syntax anywhere in the manifest', () => {
    const manifest = readFileSync(resolve(process.cwd(), 'manifest.yml'), 'utf8');
    const consumerBlock = manifest.slice(
      manifest.indexOf('  consumer:'),
      manifest.indexOf('  scheduledTrigger:'),
    );

    expect(consumerBlock).not.toMatch(/^\s*resolver:/m);
  });
});
