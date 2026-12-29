#!/usr/bin/env node
// Prints, as a JSON array, the Actors the Publish workflow should push. No list is kept by hand:
//   a tag or a manual run        every Actor folder (or only the names in ONLY, comma separated)
//   a push to a branch           the Actor folders with a changed file between BEFORE and SHA
// A change to /shared reaches the Actors through their src/shared copies, so it shows up as a change in each.
// Reads EVENT_NAME, REF, BEFORE, SHA and ONLY from the environment.
import { execFileSync } from 'node:child_process';
import { ROOT, listActors } from './lib.mjs';

const { EVENT_NAME = '', REF = '', BEFORE = '', SHA = 'HEAD', ONLY = '' } = process.env;
const all = listActors();

function changedSince(before, sha) {
  if (!before || /^0+$/.test(before)) return null; // first push of a branch: no base to compare with
  try {
    const out = execFileSync('git', ['diff', '--name-only', before, sha, '--', 'actors'], { cwd: ROOT, encoding: 'utf8' });
    return [...new Set(out.split('\n').map((line) => line.split('/')[1]).filter(Boolean))];
  } catch {
    return null; // the base commit is not in this clone (force push): push everything
  }
}

let selected = all;
const wanted = ONLY.split(',').map((s) => s.trim()).filter(Boolean);
if (wanted.length) {
  const unknown = wanted.filter((n) => !all.includes(n));
  if (unknown.length) {
    console.error(`Unknown Actor(s): ${unknown.join(', ')}`);
    process.exit(1);
  }
  selected = wanted;
} else if (EVENT_NAME === 'push' && REF.startsWith('refs/heads/')) {
  const changed = changedSince(BEFORE, SHA);
  if (changed) selected = all.filter((name) => changed.includes(name));
}

process.stdout.write(JSON.stringify(selected));
