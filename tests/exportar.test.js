import test from 'node:test';
import assert from 'node:assert/strict';
import { montarDocumento } from '../src/lib/exportar.js';

test('o documento da ata escapa HTML vindo dos dados', () => {
  const html = montarDocumento({
    assunto: '<script>alert(1)</script>',
    data_reuniao: '2026-12-18',
    presencas: [{ nome: '<b>Ana</b>', cargo: '', presente: true, horario_chegada: '08:05:00' }],
    itens: [{ op: 'OP1226049', cliente: 'A&B', produto: 'P', descricao: '<img src=x onerror=alert(1)>', criticidade: 'critico', entrega: '2026-12-18', saldo: 3, plano_acao: '"aspas"' }],
    pendencias: []
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>Ana'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('A&amp;B'));
  assert.ok(html.includes('18/12/2026'));
  assert.ok(html.includes('08:05'));
  assert.ok(html.includes('Presentes</span><strong>1 de 1'));
});

test('agrupa por cliente e ordena por criticidade', () => {
  const html = montarDocumento({
    data_reuniao: '2026-12-18',
    itens: [
      { op: 'OP1226002', cliente: 'Zeta', criticidade: 'normal', saldo: 1 },
      { op: 'OP1226001', cliente: 'Alfa', criticidade: 'normal', saldo: 1 },
      { op: 'OP1226003', cliente: 'Alfa', criticidade: 'critico', saldo: 1 }
    ]
  });
  assert.ok(html.indexOf('Alfa') < html.indexOf('Zeta'));
  assert.ok(html.indexOf('OP1226003') < html.indexOf('OP1226001'));
});
