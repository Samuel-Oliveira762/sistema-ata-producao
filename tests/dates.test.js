import test from 'node:test';
import assert from 'node:assert/strict';
import { hoje, ehData, diasEntre, somarDias, formatarData, paraIso } from '../src/lib/dates.js';

test('hoje() devolve AAAA-MM-DD válido', () => {
  assert.match(hoje(), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(ehData(hoje()), true);
});

test('ehData rejeita datas impossíveis', () => {
  assert.equal(ehData('2026-02-30'), false);
  assert.equal(ehData('2026-13-01'), false);
  assert.equal(ehData('31/12/2026'), false);
  assert.equal(ehData(''), false);
  assert.equal(ehData(undefined), false);
  assert.equal(ehData('2028-02-29'), true);
});

test('diasEntre e somarDias atravessam mês e ano', () => {
  assert.equal(diasEntre('2026-12-18', '2026-12-18'), 0);
  assert.equal(diasEntre('2026-12-18', '2027-01-02'), 15);
  assert.equal(diasEntre('2026-12-18', '2026-12-10'), -8);
  assert.equal(somarDias('2026-12-30', 3), '2027-01-02');
});

test('formatarData', () => {
  assert.equal(formatarData('2026-12-18'), '18/12/2026');
  assert.equal(formatarData(''), '-');
  assert.equal(formatarData(null), '-');
});

test('paraIso entende Date (UTC), serial do Excel, texto BR e ISO', () => {
  assert.equal(paraIso(new Date('2026-12-18T00:00:00.000Z')), '2026-12-18');
  assert.equal(paraIso(46374), '2026-12-18'); // serial do Excel para 18/12/2026
  assert.equal(paraIso('18/12/2026'), '2026-12-18');
  assert.equal(paraIso('5/1/27'), '2027-01-05');
  assert.equal(paraIso('2026-12-18'), '2026-12-18');
  assert.equal(paraIso('31/02/2026'), '');
  assert.equal(paraIso('abc'), '');
  assert.equal(paraIso(null), '');
  assert.equal(paraIso(new Date('invalid')), '');
});
