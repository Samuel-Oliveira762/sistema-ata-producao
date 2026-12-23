import test from 'node:test';
import assert from 'node:assert/strict';
import { classificar } from '../src/lib/criticidade.js';

const reuniao = '2026-12-18';

test('entrega na data da reunião ou antes é crítica', () => {
  assert.equal(classificar({ saldo: 5, entrega: '2026-12-18' }, reuniao).nivel, 'critico');
  assert.equal(classificar({ saldo: 5, entrega: '2026-12-10' }, reuniao).nivel, 'critico');
});

test('até 5 dias é atenção; 6 ou mais é normal', () => {
  assert.equal(classificar({ saldo: 5, entrega: '2026-12-19' }, reuniao).nivel, 'atencao');
  assert.equal(classificar({ saldo: 5, entrega: '2026-12-23' }, reuniao).nivel, 'atencao');
  assert.equal(classificar({ saldo: 5, entrega: '2026-12-24' }, reuniao).nivel, 'normal');
});

test('antecipação pedida pelo cliente é sempre crítica (se houver saldo)', () => {
  assert.equal(classificar({ saldo: 5, entrega: '2027-06-01', antecipacao_cliente: true }, reuniao).nivel, 'critico');
});

test('sem saldo nunca é crítico, mesmo atrasado ou com antecipação', () => {
  const r = classificar({ saldo: 0, entrega: '2026-12-01', antecipacao_cliente: true }, reuniao);
  assert.deepEqual(r, { nivel: 'normal', semSaldo: true });
});

test('sem datas, fica normal', () => {
  assert.equal(classificar({ saldo: 5, entrega: '' }, reuniao).nivel, 'normal');
  assert.equal(classificar({ saldo: 5, entrega: '2026-12-18' }, '').nivel, 'normal');
});
