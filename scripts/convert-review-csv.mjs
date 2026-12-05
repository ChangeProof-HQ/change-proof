import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { convertReviewCsv, DEFAULT_DATASETS_DIR } from '../evals/judge/csv.ts';

/**
 * Convert filled reviewer CSV sheets into score-sheet JSON for `ingestEvaluationScores`.
 * Specs: nfr.md NFR-025..NFR-027 (reviewer coverage and score-sheet identity), evals/AGENTS.md.
 *
 * Usage:
 *   node scripts/convert-review-csv.mjs --out <dir> <filled.csv|sheet-dir> [more...]
 *
 * Without `--out`, the JSON is printed to stdout. Any invalid row prints its file and line and
 * exits non-zero without writing a payload.
 */

const USAGE = `ChangeProof reviewer CSV converter

Usage:
  node scripts/convert-review-csv.mjs [--out <dir>] <filled.csv|sheet-dir> [more...]

Options:
  --out <dir>         Write one <capability>.score-sheet.json per capability into this directory.
  --help              Print this usage text.

Arguments may be CSV files or directories containing CSV files. With one capability present the
converter prints that score-sheet payload; with several it prints a JSON array of payloads.
`;

function parseArgs(argv) {
  const inputs = [];
  let outDir;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--out') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error('--out requires a directory path.');
      }
      outDir = path.resolve(value);
      index += 1;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`Unknown argument '${arg}'. Run with --help for usage.`);
    }
    inputs.push(arg);
  }

  return { inputs, outDir, help };
}

/**
 * Run the converter and return the process exit code instead of calling `process.exit`, so the
 * CLI stays testable in-process.
 */
export function runConversionCli(options = {}) {
  const argv = options.argv ?? process.argv.slice(2);
  const log = options.log ?? ((line) => console.log(line));
  const logError = options.logError ?? ((line) => console.error(line));

  const parsed = parseArgs(argv);
  if (parsed.help) {
    log(USAGE);
    return { exitCode: 0, payloads: [], problems: [] };
  }
  if (parsed.inputs.length === 0) {
    logError('error: provide at least one filled CSV file or a directory of CSV files.');
    logError(USAGE);
    return { exitCode: 2, payloads: [], problems: [] };
  }

  let result;
  try {
    result = convertReviewCsv({
      inputs: parsed.inputs,
      datasetsDir: options.datasetsDir ?? DEFAULT_DATASETS_DIR,
      now: options.now,
    });
  } catch (error) {
    logError(`error: ${error.message}`);
    return { exitCode: 2, payloads: [], problems: [] };
  }

  if (result.problems.length > 0) {
    for (const problem of result.problems) {
      const location = problem.line ? `${problem.file}:${problem.line}` : problem.file;
      logError(`${location}: ${problem.message}`);
    }
    logError(
      `error: ${result.problems.length} problem(s) across ${result.rowCount} row(s); no score-sheet JSON written.`,
    );
    return { exitCode: 1, payloads: [], problems: result.problems };
  }

  if (parsed.outDir) {
    fs.mkdirSync(parsed.outDir, { recursive: true });
    for (const payload of result.payloads) {
      const file = path.join(
        parsed.outDir,
        `${payload.capability.replaceAll('_', '-')}.score-sheet.json`,
      );
      fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      log(`wrote ${file}`);
    }
  } else {
    const document = result.payloads.length === 1 ? result.payloads[0] : result.payloads;
    log(JSON.stringify(document, null, 2));
  }

  log(`converted ${result.rowCount} row(s) into ${result.payloads.length} score-sheet payload(s).`);
  return { exitCode: 0, payloads: result.payloads, problems: [] };
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedDirectly) {
  try {
    const outcome = runConversionCli();
    process.exitCode = outcome.exitCode;
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  }
}
