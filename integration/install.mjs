import { readFile, writeFile, unlink } from 'node:fs/promises';
import { contained } from './install-files.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  frontend: { type: 'string' },
  backend: { type: 'string' },
  apply: { type: 'boolean' },
} });
if (!values.frontend || !values.backend) {
  console.error('Usage: node integration/install.mjs --frontend <DSA frontend checkout> --backend <DSA backend checkout> [--apply]');
  process.exitCode = 1;
} else {
  function run(side, apply) {
    const script = fileURLToPath(new URL('./' + side + '/install.mjs', import.meta.url));
    const args = [script, '--target', values[side]];
    if (apply) args.push('--apply');
    return JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
  }

  try {
    const plans = { frontend: run('frontend', false), backend: run('backend', false) };
    if (plans.frontend.target === plans.backend.target) throw new Error('Provide separate frontend and backend checkouts.');
    let results = plans;
    if (values.apply) {
      const snapshots = [];
      for (const plan of Object.values(plans)) for (const file of plan.files.filter(row => row.action !== 'verify')) {
        const path = await contained(plan.target, file.file);
        let before = null;
        try { before = await readFile(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        snapshots.push({ path, before });
      }
      try { results = { frontend: run('frontend', true), backend: run('backend', true) }; }
      catch (error) {
        const failures = [];
        for (const { path, before } of snapshots.reverse()) {
          try { if (before === null) await unlink(path).catch(e => { if (e.code !== 'ENOENT') throw e; }); else await writeFile(path, before); }
          catch (rollback) { failures.push(rollback.message); }
        }
        if (failures.length) throw new AggregateError([error, ...failures], 'Combined apply failed; rollback incomplete. Inspect both targets.');
        throw new Error('Combined apply failed; original file contents restored.', { cause: error });
      }
    }
    console.log(JSON.stringify({ mode: values.apply ? 'apply' : 'preflight', ...results }, null, 2));
  } catch (error) {
    console.error(error.message);
    if (error.cause) console.error(error.cause.message);
    process.exitCode = 1;
  }
}
