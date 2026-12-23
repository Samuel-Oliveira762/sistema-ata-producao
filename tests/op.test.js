import test from 'node:test';
import assert from 'node:assert/strict';
import { opValida, decomporOp, normalizarOp } from '../src/lib/op.js';

test('aceita o formato OP + mês + ano + sequência', () => {
  assert.equal(opValida('OP1226049'), true);
  assert.equal(opValida(' op1226049 '), true);
  assert.equal(opValida('OP0126001'), true);
});

test('rejeita formatos inválidos', () => {
  for (const ruim of ['OP1326001', 'OP0026001', 'OP122649', 'OP12260490', '1226049', 'Total', '', null, undefined, 'OP12-26-049']) {
    assert.equal(opValida(ruim), false, String(ruim));
  }
});

test('decompõe mês, ano e sequência', () => {
  assert.deepEqual(decomporOp('OP1226049'), { mes: 12, ano: 2026, sequencia: 49 });
  assert.deepEqual(decomporOp('op0127999'), { mes: 1, ano: 2027, sequencia: 999 });
  assert.equal(decomporOp('xx'), null);
  assert.equal(normalizarOp(' op 12 26 049 '), 'OP1226049');
});
