import test from 'node:test';
import assert from 'node:assert/strict';
import { readSheet } from 'read-excel-file/node';
import { interpretarLinhas, colunaDoCabecalho, lerNumero, lerPercentual, ErroPlanilha } from '../src/lib/excel.js';

test('cabeçalhos: exatos, com acento e por palavra inteira', () => {
  assert.equal(colunaDoCabecalho('Produção'), 'op');
  assert.equal(colunaDoCabecalho('OP'), 'op');
  assert.equal(colunaDoCabecalho('Data de entrega'), 'entrega');
  assert.equal(colunaDoCabecalho('Data'), 'dataEntrada');
  assert.equal(colunaDoCabecalho('Descrição do produto'), 'descricao');
  assert.equal(colunaDoCabecalho('Código produto'), 'produto');
  assert.equal(colunaDoCabecalho('%'), 'percentual');
});

test('aliases curtos não casam por engano ("op" dentro de "operacional")', () => {
  assert.equal(colunaDoCabecalho('Setor operacional'), null);
  assert.equal(colunaDoCabecalho('Opções'), null);
  assert.equal(colunaDoCabecalho('Observação'), null);
});

test('números e percentuais em formato brasileiro', () => {
  assert.equal(lerNumero('1.234,56'), 1234.56);
  assert.equal(lerNumero('300,25'), 300.25);
  assert.equal(lerNumero(12), 12);
  assert.equal(lerNumero(''), 0);
  assert.equal(lerNumero('abc'), 0);
  assert.equal(lerPercentual(0.4), 40);
  assert.equal(lerPercentual('20%'), 20);
  assert.equal(lerPercentual(55), 55);
});

test('planilha de exemplo (arquivo .xlsx real): cabeçalho na linha 4, OPs, ignoradas e duplicadas', async () => {
  const linhas = await readSheet(new URL('./fixtures/planilha-exemplo.xlsx', import.meta.url).pathname);
  const r = interpretarLinhas(linhas);

  assert.equal(r.linhaCabecalho, 4);
  assert.equal(r.registros.length, 5);
  assert.deepEqual(r.ignoradas.map((i) => i.op), ['Total']);
  assert.equal(r.ignoradas[0].linha, 11);
  assert.deepEqual(r.duplicadas, ['OP1226047']);

  const porOp = Object.fromEntries(r.registros.map((x) => [x.op, x]));
  assert.equal(porOp.OP1226049.entrega, '2026-12-18');
  assert.equal(porOp.OP1226049.data_entrada, '2026-12-10');
  assert.equal(porOp.OP1226049.saldo, 60);
  assert.equal(porOp.OP1226049.percentual, 40);
  assert.equal(porOp.OP1226049.setores, 'Corte; Usinagem; *Pintura');
  // datas e números escritos como texto brasileiro
  assert.equal(porOp.OP1226046.entrega, '2027-01-05');
  assert.equal(porOp.OP1226046.saldo, 1200.25);
  assert.equal(porOp.OP1226046.percentual, 20);
  // duplicada: vale a última linha da planilha
  assert.equal(porOp.OP1226047.saldo, 175);
  assert.equal(porOp.OP1226047.descricao, 'Suporte lateral (repetida)');
  // mapeamento detectado, para mostrar na tela
  assert.equal(r.mapeamento.op, 'Produção');
  assert.deepEqual(r.semColunas, []);
});

test('colunas opcionais podem faltar; essenciais não', () => {
  const ok = interpretarLinhas([
    ['Cliente', 'OP', 'Entrega', 'Produto', 'Saldo'],
    ['A', 'OP1226001', '2026-12-30', 'X', 3]
  ]);
  assert.equal(ok.registros.length, 1);
  assert.ok(ok.semColunas.includes('lead'));

  assert.throws(
    () => interpretarLinhas([['Cliente', 'OP', 'Produto'], ['A', 'OP1226001', 'X']]),
    (e) => e instanceof ErroPlanilha && /Entrega, Saldo/.test(e.message)
  );
  assert.throws(() => interpretarLinhas([]), ErroPlanilha);
  assert.throws(() => interpretarLinhas([['nada', 'a ver'], ['1', '2']]), ErroPlanilha);
});
