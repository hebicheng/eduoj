import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const path = new URL('../src/features/contests/utils/rollboard.ts', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { buildRollboardState, locateNextReveal, peekNextReveal, revealNext, revealBadge } =
  await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

test('preview respects problem order and reveals only the selected cell', () => {
  const state = buildRollboardState({
    rows: [{ userId: '2', solved: 1, penalty: 12, scoreTimeMs: 723456, cells: { C: { state: 'ac', time: 12 } } }],
    reveals: [
      { userId: '2', problemLabel: 'B', frozenWrong: 1, firstBlood: true, submissions: [
        { verdict: 'WA' }, { verdict: 'AC', submitMinutes: 31, submitTimeMs: 1860543 }, { verdict: 'WA' },
      ] },
      { userId: '2', problemLabel: 'A', submissions: [{ verdict: 'CE' }] },
    ],
  }, ['A', 'B', 'C']);
  assert.equal(peekNextReveal(state).problemLabel, 'A');
  const row = state.rows[0];
  const untouched = row.cells[1];
  revealNext(state, locateNextReveal(state));
  assert.equal(row.cells[0].state, 'empty');
  assert.equal(row.cells[1], untouched);
  assert.equal(revealBadge(row.cells[1]), 3);
  assert.equal(row.scoreTimeMs, 723456);
  revealNext(state, locateNextReveal(state));
  assert.equal(row.scoreTimeMs, 1860543);
  assert.equal(row.solved, 2);
  assert.equal(row.penalty, 83);
  assert.equal(row.cells[1].first, true);
  assert.equal(state.done, true);
});

test('numeric ties, CE penalty and legacy minute fallback', () => {
  const state = buildRollboardState({
    ceCountsPenalty: true,
    rows: [{ userId: '2' }, { userId: '10' }],
    reveals: ['2', '10'].map(userId => ({ userId, problemLabel: 'A', submissions: [
      { verdict: 'CE' }, { verdict: 'AC', submitMinutes: 5 },
    ] })),
  }, ['A']);
  while (!state.done) revealNext(state, locateNextReveal(state));
  assert.deepEqual(state.rows.map(r => r.userId), ['2', '10']);
  assert.equal(state.rows[0].penalty, 25);
  assert.equal(state.rows[0].scoreTimeMs, 300000);
});
