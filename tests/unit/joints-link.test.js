// U22: joints from the link of the app Joints (SPEC_ETAPPE2C 5, 11 points 4 to 6): links as in Joints tests/link.test.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJointsLink, jointIds, jointsToApply, MAX_ID_LENGTH } from '../../app/lib/joints-link.js';
import { applyJointsFromLink } from '../../app/lib/model-edit.js';
import { analyze } from '../../core/index.js';
import { loadBenchmark } from './helpers.js';

const INVALID = { ok: false, code: 'APP_JOINTS_LINK_INVALID' };

/** The link as Joints writes it (app/link.js encodeState). */
function link({ A = 118, B = 10, H = 8, joints }) {
  const p = new URLSearchParams();
  p.set('A', String(A));
  p.set('B', String(B));
  p.set('H', String(H));
  p.set('n', String(joints.length));
  for (const j of joints) p.append('j', `${j.dipDirection},${j.dip},${j.spacing},${j.name}`);
  return p.toString();
}
const J = (name, dipDirection, dip, spacing = 1) => ({ name, dipDirection, dip, spacing });
const three = [J('Kl 1b', 295, 40), J('Schicht', 30, 65, 0.35), J('Störung', 150.5, 70.25, 12)];

test('U22 three joints: names, dip direction, dip, all valid, in the order of the link', () => {
  const r = parseJointsLink(link({ joints: three }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.joints.map((j) => [j.index, j.name, j.dipDirection, j.dip, j.valid, j.reason]), [
    [0, 'Kl 1b', 295, 40, true, null], [1, 'Schicht', 30, 65, true, null], [2, 'Störung', 150.5, 70.25, true, null],
  ]);
});

test('U22 the whole address, the part after #, the part alone', () => {
  const part = link({ joints: three });
  const expected = parseJointsLink(part);
  assert.equal(expected.ok, true);
  for (const text of [`https://example.org/joints/index.html#${part}`, `#${part}`, part, `  #${part}  \n`, `http://localhost:8080/#${part}`]) {
    assert.deepEqual(parseJointsLink(text), expected, text.slice(0, 40));
  }
});

test('U22 0 joints: APP_JOINTS_LINK_INVALID', () => {
  const part = link({ joints: [] });
  assert.match(part, /n=0/);
  assert.deepEqual(parseJointsLink(part), INVALID);
  assert.deepEqual(parseJointsLink(`https://x.y/#${part}`), INVALID);
});

test('U22 5 joints, one invalid (dip direction 360): five rows, the invalid one with its reason, a name with a comma', () => {
  const joints = [J('a', 10, 20), J('b', 30, 40), J('c', 50, 60), J('d', 70, 80), J('letzte, mit Komma', 360, 90, 0.01)];
  const r = parseJointsLink(link({ joints }));
  assert.equal(r.ok, true);
  assert.equal(r.joints.length, 5);
  assert.deepEqual(r.joints.map((j) => j.valid), [true, true, true, true, false]);
  assert.equal(r.joints[4].reason, 'dipDirection');
  assert.equal(r.joints[4].name, 'letzte, mit Komma');
  // dip 90 is valid, 360 is not; 359.99 is
  assert.equal(parseJointsLink(link({ joints: [J('x', 359.99, 90)] })).joints[0].valid, true);
});

test('U22 special characters in the name come back as written', () => {
  const names = [
    'Kl 1b', 'a,b,c', 'x&y=z', '100 % sicher', '#1', 'Ä Ö Ü ß é', '日本語', '"quote" \'apos\'', '<b>&amp;</b>',
    '  führend und folgend  ', '+plus+', 'a/b\\c', '', ',,,',
  ];
  for (const name of names) {
    const r = parseJointsLink(link({ joints: [J(name, 10, 20), J('ok', 30, 40)] }));
    assert.equal(r.ok, true, JSON.stringify(name));
    assert.equal(r.joints[0].name, name, JSON.stringify(name));
    assert.equal(r.joints[0].valid, true);
  }
  // '+' in the link is a space, %2B a plus (as URL encoding)
  assert.equal(parseJointsLink('j=1,2,3,Kl+1b%2Bx').joints[0].name, 'Kl 1b+x');
});

test('U22 invalid values: reason per joint, never a default value', () => {
  const r = parseJointsLink('A=1&B=2&H=3&n=7&j=295,40,1,ok&j=400,40,1,dd&j=10,95,1,dip&j=abc,40,1,nan&j=10,,1,empty&j=1,2,3&j=-1,40,1,neg&j=10,-5,1,negdip');
  assert.equal(r.ok, true);
  assert.deepEqual(r.joints.map((j) => [j.name, j.valid, j.reason]), [
    ['ok', true, null], ['dd', false, 'dipDirection'], ['dip', false, 'dip'], ['nan', false, 'number'], ['empty', false, 'number'],
    ['', false, 'format'], ['neg', false, 'dipDirection'], ['negdip', false, 'dip'],
  ]);
  // nothing is replaced: the invalid joints carry no numbers that were made up
  assert.equal(r.joints[3].dipDirection, null);
  assert.equal(r.joints[4].dip, null);
});

test('U22 A, B, H and n are skipped: a wrong n or an unreadable profile does not matter', () => {
  const r = parseJointsLink('A=abc&B=x&H=y&n=99&j=295,40,1,eins&j=30,65,1,zwei&j=150,70,1,drei');
  assert.equal(r.ok, true);
  assert.equal(r.joints.length, 3);
  assert.ok(r.joints.every((j) => j.valid));
});

test('U22 broken links: APP_JOINTS_LINK_INVALID, no exception', () => {
  const broken = ['', '#', '#abc', '#%', '#%E0%A4%A', '#A=&B=&H=&n=&j=', '#{}', '#undefined', '#n=5', '#=&&&==', 'A', '#A=118&B=10&H=8&n=0', '#j=1,2', '#j=a,b,c,d', `#${'x'.repeat(10000)}`];
  for (const b of broken) assert.deepEqual(parseJointsLink(b), INVALID, b.slice(0, 40));
  for (const v of [undefined, null, 5, {}, []]) assert.deepEqual(parseJointsLink(v), INVALID);
  // only invalid joints: INVALID as well
  assert.deepEqual(parseJointsLink('#j=400,40,1,a&j=10,95,1,b'), INVALID);
  // one valid joint among others is enough for the list
  assert.equal(parseJointsLink('#j=1,2,3,x').ok, true);
});

test('U22 ids: the name cut to 20 characters, empty or taken names become J1 to J3 by the row', () => {
  assert.equal(MAX_ID_LENGTH, 20);
  assert.deepEqual(jointIds([{ name: 'Kl 1b' }, { name: 'Schicht' }, { name: 'Störung' }]), ['Kl 1b', 'Schicht', 'Störung']);
  assert.deepEqual(jointIds([{ name: 'x'.repeat(30) }, { name: '' }, { name: '   ' }]), ['x'.repeat(20), 'J2', 'J3']);
  assert.deepEqual(jointIds([{ name: 'gleich' }, { name: 'gleich' }, { name: 'gleich' }]), ['gleich', 'J2', 'J3']);
  // characters, not UTF-16 units
  assert.equal(jointIds([{ name: '日本語'.repeat(10) }])[0], '日本語'.repeat(6) + '日本');
  assert.equal(Array.from(jointIds([{ name: '😀'.repeat(25) }])[0]).length, 20);
  // spaces at the ends are not part of the id
  assert.equal(jointIds([{ name: '  führend und folgend  ' }])[0], 'führend und folgend');
  // a name cut to 20 characters that equals an earlier one is taken: the row decides
  assert.deepEqual(jointIds([{ name: 'a'.repeat(20) }, { name: 'a'.repeat(25) }, { name: 'z' }]), ['a'.repeat(20), 'J2', 'z']);
  // the replacement J<row> is taken by another name: the next free one
  assert.deepEqual(jointIds([{ name: 'J2' }, { name: '' }, { name: 'x' }]), ['J2', 'J1', 'x']);
});

test('U22 jointsToApply: exactly three valid joints, in the order of the list', () => {
  const r = parseJointsLink(link({ joints: [J('a', 10, 20), J('b', 30, 40), J('c', 50, 60), J('d', 70, 80)] }));
  assert.equal(jointsToApply(r.joints), null); // four
  assert.equal(jointsToApply(r.joints.slice(0, 2)), null); // two
  assert.deepEqual(jointsToApply([r.joints[3], r.joints[0], r.joints[2]]), [
    { id: 'd', dip: 80, dipDirection: 70 }, { id: 'a', dip: 20, dipDirection: 10 }, { id: 'c', dip: 60, dipDirection: 50 },
  ]);
  const bad = parseJointsLink('j=10,20,1,a&j=30,95,1,b&j=50,60,1,c&j=70,80,1,d').joints;
  assert.equal(jointsToApply([bad[0], bad[1], bad[2]]), null); // an invalid one
  assert.equal(jointsToApply(null), null);
});

test('U22 apply: id, dip and dip direction are set; friction, cohesion and water pressure of the rows stay; the core takes the result', () => {
  const model = loadBenchmark('V3');
  delete model.expected;
  const before = JSON.parse(JSON.stringify(model.joints));
  const picks = jointsToApply(parseJointsLink(link({ joints: [J('Neu A', 100, 50), J('Neu B', 200, 60), J('Neu C', 320, 45)] })).joints);
  applyJointsFromLink(model, picks);
  model.joints.forEach((j, i) => {
    assert.equal(j.id, ['Neu A', 'Neu B', 'Neu C'][i]);
    assert.equal(j.dip, [50, 60, 45][i]);
    assert.equal(j.dipDirection, [100, 200, 320][i]);
    assert.equal(j.friction, before[i].friction);
    assert.equal(j.cohesion, before[i].cohesion);
    assert.equal(j.waterPressure, before[i].waterPressure);
  });
  assert.equal(analyze(model).valid, true);
});

test('U22 apply on a model with missing rows creates them', () => {
  const m = {};
  applyJointsFromLink(m, [{ id: 'a', dip: 1, dipDirection: 2 }, { id: 'b', dip: 3, dipDirection: 4 }, { id: 'c', dip: 5, dipDirection: 6 }]);
  assert.deepEqual(m.joints, [{ id: 'a', dip: 1, dipDirection: 2 }, { id: 'b', dip: 3, dipDirection: 4 }, { id: 'c', dip: 5, dipDirection: 6 }]);
});
