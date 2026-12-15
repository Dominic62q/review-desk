import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findJson } from '../src/agents.ts';
import { cleanDiff } from '../src/worktree.ts';
import { SECRET_FILE } from '../src/config.ts';

const isF = (v: any): v is { findings: unknown[] } => v && Array.isArray(v.findings);

test('findJson takes the last fenced block', () => {
  const t = 'first ```json\n{"findings":[1]}\n``` then ```json\n{"findings":[2]}\n```';
  assert.deepEqual(findJson(t, isF), { findings: [2] });
});

test('findJson finds a bare object after prose with braces', () => {
  assert.deepEqual(findJson('uses {x} here. {"findings":[]}', isF), { findings: [] });
});

test('findJson returns null when nothing valid', () => {
  assert.equal(findJson('no json {oops', isF), null);
});

test('secret pattern', () => {
  for (const p of ['.env', 'api/.env.production', 'certs/server.pem', 'id_rsa', 'config/credentials.json', '.npmrc']) assert.ok(SECRET_FILE.test(p), p);
  for (const p of ['env.js', 'src/keyboard.js', 'docs/environment.md', 'utils/apiKey.ts']) assert.ok(!SECRET_FILE.test(p), p);
});

test('cleanDiff drops secret files and caps size', () => {
  const d = 'diff --git a/.env b/.env\n+KEY=1\ndiff --git a/a.js b/a.js\n+ok\n';
  const { text } = cleanDiff(d, 1000);
  assert.ok(!text.includes('KEY=1'));
  assert.ok(text.includes('+ok'));
  assert.equal(cleanDiff('x'.repeat(50), 10).truncated, true);
});