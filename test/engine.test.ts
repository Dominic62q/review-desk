import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findJson } from '../src/agents.ts';
import { cleanDiff } from '../src/worktree.ts';
import { SECRET_FILE } from '../src/config.ts';
import { planReviewers } from '../src/review.ts';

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
test('planReviewers: defaults to five focuses on DeepSeek High', () => {
  const r = planReviewers();
  assert.equal(r.length, 5);
  assert.deepEqual(r.map((x) => x.lens.key), ['callers', 'edge', 'money', 'data', 'security']);
  assert.ok(r.every((x) => x.model.endsWith('#high')));
});

test('planReviewers: 3 reviewers takes the top three focuses, models rotate', () => {
  const r = planReviewers({ reviewers: 3, models: ['a/x', 'a/y'] });
  assert.deepEqual(r.map((x) => x.lens.key), ['callers', 'edge', 'money']);
  assert.deepEqual(r.map((x) => x.model), ['a/x', 'a/y', 'a/x']);
});

test('planReviewers: one focus on three models gives three reviewers with unique ids', () => {
  const r = planReviewers({ focuses: ['money'], reviewers: 3, models: ['a/1', 'a/2', 'a/3'] });
  assert.deepEqual(r.map((x) => x.model), ['a/1', 'a/2', 'a/3']);
  assert.equal(new Set(r.map((x) => x.id)).size, 3);
});

test('planReviewers: custom focus alone, or added to chosen focuses', () => {
  assert.deepEqual(planReviewers({ customFocus: 'refund flow' }).map((x) => x.lens.key), ['custom']);
  assert.deepEqual(planReviewers({ customFocus: 'refunds', focuses: ['edge'] }).map((x) => x.lens.key), ['custom', 'edge']);
});

test('planReviewers: unknown focus is refused', () => {
  assert.throws(() => planReviewers({ focuses: ['speed'] }), /Unknown focus/);
});
