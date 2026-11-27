import { createHash } from 'node:crypto';
import { closeSync, constants, openSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function validateJobId(value) {
  if (!value || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,59}$/.test(value)) {
    throw new Error('Use job IDs of 1–60 letters, digits, dots, underscores or hyphens, starting with a letter or digit.');
  }
}

export function openJobStore(filename) {
  closeSync(openSync(filename, constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600));
  const db = new DatabaseSync(filename);
  try {
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS jobs (
        job_id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        parent_job_id TEXT UNIQUE REFERENCES jobs(job_id),
        input BLOB NOT NULL,
        input_sha256 TEXT NOT NULL,
        result BLOB NOT NULL,
        result_sha256 TEXT NOT NULL,
        completed_at TEXT NOT NULL
      ) STRICT;`);
  } catch (error) {
    db.close();
    throw error;
  }

  const byId = db.prepare('SELECT * FROM jobs WHERE job_id = ?');
  const byParent = db.prepare('SELECT job_id FROM jobs WHERE parent_job_id = ?');
  const insert = db.prepare(`INSERT INTO jobs
    (job_id, action, parent_job_id, input, input_sha256, result, result_sha256, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`);

  function read(jobId) {
    const row = byId.get(jobId);
    if (!row) return null;
    const { input, result, ...receipt } = row;
    if (digest(input) !== receipt.input_sha256 || digest(result) !== receipt.result_sha256) {
      throw new Error(`Saved bytes for job ${jobId} differ from their recorded hashes.`);
    }
    return { receipt, input: Buffer.from(input), result: Buffer.from(result) };
  }

  function checkParentAvailable(parentJobId) {
    const child = byParent.get(parentJobId);
    if (child) {
      throw new Error(`Job ${parentJobId} already has a correction in job ${child.job_id}. Use the latest revision.`);
    }
  }

  async function run({ jobId, action, input, parentJobId = null }, execute) {
    const source = Buffer.from(input);
    const inputHash = digest(source);
    const reused = () => {
      const saved = read(jobId);
      if (!saved) return null;
      if (saved.receipt.action !== action || saved.receipt.parent_job_id !== parentJobId
          || saved.receipt.input_sha256 !== inputHash) {
        throw new Error(`Job ${jobId} already has a different request. Choose a new job ID.`);
      }
      return { status: 'reused', ...saved.receipt };
    };
    const existing = reused();
    if (existing) return existing;
    const parent = parentJobId === null ? null : read(parentJobId);
    if (parentJobId !== null && !parent) throw new Error(`Parent job ${parentJobId} does not exist.`);
    if (parent) checkParentAvailable(parentJobId);

    // Finish the computation before writing. A failed worker leaves no partial job.
    const output = JSON.stringify(await execute(Buffer.from(source), parent), null, 2);
    if (output === undefined) throw new Error('Job returned no JSON result.');
    const result = Buffer.from(output + '\n');
    const resultHash = digest(result);
    const completedAt = new Date().toISOString();

    // Concurrent computations can finish, but only one result or correction can be saved.
    if (!insert.run(jobId, action, parentJobId, source, inputHash, result, resultHash, completedAt).changes) {
      const winner = reused();
      if (winner) return winner;
      checkParentAvailable(parentJobId);
      throw new Error(`Could not save job ${jobId}.`);
    }
    return { status: 'completed', job_id: jobId, action, parent_job_id: parentJobId,
      input_sha256: inputHash, result_sha256: resultHash, completed_at: completedAt };
  }

  return { read, run, close: () => db.close() };
}
