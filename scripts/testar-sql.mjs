// Roda supabase/schema.sql num Postgres em memória (PGlite) e confere o comportamento:
// papéis, RLS, importação, ata, pendências. Uso: npm run test:sql
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';

const db = new PGlite();
let ok = 0;

// Emula o que o Supabase já fornece (schema auth, funções e papéis).
await db.exec(`
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create role anon;
  create role authenticated;
  grant usage on schema public, auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated, public;
`);

await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
// roda de novo: precisa ser idempotente
await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));

async function como(usuarioId, fn) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [usuarioId ?? '']);
  await db.exec('set role ' + (usuarioId ? 'authenticated' : 'anon'));
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

async function erro(fn, trecho) {
  try {
    await fn();
  } catch (e) {
    if (trecho) assert.match(String(e.message), trecho, 'mensagem de erro inesperada: ' + e.message);
    return e;
  }
  assert.fail('era esperado um erro' + (trecho ? ' (' + trecho + ')' : ''));
}

async function teste(nome, fn) {
  try {
    await fn();
    ok += 1;
    console.log('  ok  ' + nome);
  } catch (e) {
    console.error('  FALHOU  ' + nome + '\n    ' + e.message);
    process.exitCode = 1;
  }
}

const q = (sql, params) => db.query(sql, params).then((r) => r.rows);

// Usuários
const [{ id: A }] = await q(`insert into auth.users (email) values ('admin@x.com') returning id`);
const [{ id: B }] = await q(`insert into auth.users (email) values ('leitor@x.com') returning id`);
const [{ id: C }] = await q(`insert into auth.users (email) values ('editor@x.com') returning id`);

await teste('primeiro usuário vira admin ativo; os demais nascem inativos', async () => {
  const p = await q(`select email, papel, ativo from perfis order by criado_em, email`);
  const por = Object.fromEntries(p.map((x) => [x.email, x]));
  assert.deepEqual([por['admin@x.com'].papel, por['admin@x.com'].ativo], ['admin', true]);
  assert.deepEqual([por['leitor@x.com'].papel, por['leitor@x.com'].ativo], ['leitor', false]);
});

await teste('usuário inativo não lê dados, mas lê o próprio perfil', async () => {
  const ops = await como(B, () => q(`select * from ordens_producao`));
  assert.equal(ops.length, 0);
  const perfis = await como(B, () => q(`select email, ativo from perfis`));
  assert.equal(perfis.length, 1);
  assert.equal(perfis[0].ativo, false);
});

await teste('anônimo não acessa nada', async () => {
  await erro(() => como(null, () => q(`select * from ordens_producao`)), /permission denied/i);
  await erro(() => como(null, () => q(`select * from pendencias_v`)), /permission denied/i);
});

await teste('só admin altera perfis', async () => {
  await como(B, () => q(`update perfis set papel = 'admin', ativo = true where id = $1`, [B]));
  const [p] = await q(`select papel, ativo from perfis where id = $1`, [B]);
  assert.deepEqual([p.papel, p.ativo], ['leitor', false], 'RLS deveria ignorar o update do próprio usuário');
  await como(A, () => q(`update perfis set ativo = true, papel = 'leitor' where id = $1`, [B]));
  await como(A, () => q(`update perfis set ativo = true, papel = 'editor' where id = $1`, [C]));
  const [b] = await q(`select ativo from perfis where id = $1`, [B]);
  assert.equal(b.ativo, true);
});

await teste('leitor lê mas não escreve', async () => {
  await como(B, () => q(`select * from participantes`));
  await erro(() => como(B, () => q(`insert into participantes (nome) values ('Fulano')`)), /row-level security/i);
});

let r1;
await teste('editor importa planilha: colunas derivadas da OP e contagens', async () => {
  const reg = [
    { op: 'OP1226049', cliente: 'ACME', entrega: '2026-12-30', produto: 'P1', descricao: 'Peça 1', planejado: 10, realizado: 4, saldo: 6, percentual: 40, setores: 'Corte' },
    { op: 'OP1226048', cliente: 'BETA', entrega: '2026-12-20', produto: 'P2', saldo: 3 },
    { op: 'OP1126001', cliente: 'GAMA', entrega: '2026-11-30', produto: 'P3', saldo: 1 }
  ];
  r1 = await como(C, () => q(`select importar_ops('a.xlsx', $1::jsonb) as r`, [JSON.stringify(reg)]));
  assert.deepEqual([r1[0].r.novas, r1[0].r.atualizadas, r1[0].r.ausentes], [3, 0, 0]);
  const [o] = await q(`select mes, ano, sequencia from ordens_producao where op = 'OP1226049'`);
  assert.deepEqual([o.mes, o.ano, o.sequencia], [12, 2026, 49]);
});

await teste('OP com formato inválido é rejeitada pelo banco', async () => {
  await erro(
    () => como(C, () => q(`select importar_ops('b.xlsx', $1::jsonb)`, [JSON.stringify([{ op: 'OP1326001' }])])),
    /check constraint/i
  );
  await erro(() => como(C, () => q(`select importar_ops('b.xlsx', '[]'::jsonb)`)), /não tem registros/i);
});

let participanteId;
await teste('editor cadastra participante e plano de ação', async () => {
  const [p] = await como(C, () => q(`insert into participantes (nome, cargo) values ('Maria', 'PCP') returning id`));
  participanteId = p.id;
  await como(C, () => q(
    `insert into acoes_op (op, plano_acao, responsavel_id, prazo, status_acao) values ('OP1226049', 'Antecipar corte', $1, '2026-12-22', 'em_andamento')`,
    [participanteId]
  ));
  const [a] = await q(`select plano_acao, atualizado_por from acoes_op where op = 'OP1226049'`);
  assert.equal(a.plano_acao, 'Antecipar corte');
  assert.equal(a.atualizado_por, C);
});

await teste('nome de participante duplicado é barrado (sem diferenciar maiúsculas)', async () => {
  await erro(() => como(C, () => q(`insert into participantes (nome) values (' MARIA ')`)), /duplicate key|unique/i);
});

await teste('reimportar preserva plano, atualiza saldo e marca OPs ausentes', async () => {
  const reg = [
    { op: 'OP1226049', cliente: 'ACME', entrega: '2026-12-30', produto: 'P1', saldo: 2 },
    { op: 'OP1226048', cliente: 'BETA', entrega: '2026-12-20', produto: 'P2', saldo: 3 },
    { op: 'OP1226050', cliente: 'NOVA', entrega: '2027-01-05', produto: 'P4', saldo: 9 }
  ];
  const [{ r }] = await como(C, () => q(`select importar_ops('c.xlsx', $1::jsonb) as r`, [JSON.stringify(reg)]));
  assert.deepEqual([r.novas, r.atualizadas, r.ausentes], [1, 2, 1]);
  const [o] = await q(`select saldo::int as saldo from ordens_producao where op = 'OP1226049'`);
  assert.equal(o.saldo, 2);
  const [a] = await q(`select plano_acao from acoes_op where op = 'OP1226049'`);
  assert.equal(a.plano_acao, 'Antecipar corte');
  const [g] = await q(`select na_ultima_importacao as n from ordens_producao where op = 'OP1126001'`);
  assert.equal(g.n, false);
});

let pendId;
await teste('pendência: criação, prazo original e situação do prazo', async () => {
  const [p] = await como(C, () => q(
    `insert into pendencias (op, causa_categoria, causa, acao, responsavel_id, prioridade, prazo)
     values ('OP1226049', 'material', 'Falta chapa', 'Cobrar fornecedor', $1, 'alta', public.hoje_sp() - 2) returning id, prazo_original, prazo`,
    [participanteId]
  ));
  pendId = p.id;
  assert.equal(String(p.prazo_original), String(p.prazo));
  const [v] = await q(`select situacao_prazo, replanejamentos, responsavel_nome from pendencias_v where id = $1`, [pendId]);
  assert.deepEqual([v.situacao_prazo, v.replanejamentos, v.responsavel_nome], ['vencida', 0, 'Maria']);
});

await teste('mudar o prazo exige motivo e gera histórico', async () => {
  await erro(() => como(C, () => q(`select alterar_prazo_pendencia($1, public.hoje_sp() + 3, '  ')`, [pendId])), /motivo/i);
  await como(C, () => q(`select alterar_prazo_pendencia($1, public.hoje_sp() + 3, 'Fornecedor atrasou')`, [pendId]));
  const [v] = await q(`select situacao_prazo, replanejamentos from pendencias_v where id = $1`, [pendId]);
  assert.deepEqual([v.situacao_prazo, v.replanejamentos], ['proxima', 1]);
  const h = await q(`select motivo from pendencia_prazos where pendencia_id = $1`, [pendId]);
  assert.equal(h[0].motivo, 'Fornecedor atrasou');
  const [p] = await q(`select prazo_original < prazo as preservado from pendencias where id = $1`, [pendId]);
  assert.equal(p.preservado, true);
});

await teste('primeiro prazo definido não conta como replanejamento e dispensa motivo', async () => {
  const [p] = await como(C, () => q(`insert into pendencias (acao) values ('Sem prazo ainda') returning id`));
  await como(C, () => q(`select alterar_prazo_pendencia($1, public.hoje_sp() + 5, '')`, [p.id]));
  const [v] = await q(`select replanejamentos, situacao_prazo, prazo_original is not null as tem_original from pendencias_v where id = $1`, [p.id]);
  assert.deepEqual([v.replanejamentos, v.situacao_prazo, v.tem_original], [0, 'proxima', true]);
});

await teste('concluir registra data e autor; reabrir limpa', async () => {
  await como(C, () => q(`update pendencias set status = 'concluida' where id = $1`, [pendId]));
  let [p] = await q(`select concluida_em, concluida_por from pendencias where id = $1`, [pendId]);
  assert.ok(p.concluida_em);
  assert.equal(p.concluida_por, C);
  const [v] = await q(`select situacao_prazo from pendencias_v where id = $1`, [pendId]);
  assert.equal(v.situacao_prazo, 'concluida');
  await como(C, () => q(`update pendencias set status = 'em_andamento' where id = $1`, [pendId]));
  [p] = await q(`select concluida_em, concluida_por from pendencias where id = $1`, [pendId]);
  assert.deepEqual([p.concluida_em, p.concluida_por], [null, null]);
});

await teste('linha do tempo: atualização sem texto é barrada', async () => {
  await como(C, () => q(`insert into pendencia_atualizacoes (pendencia_id, texto) values ($1, 'Chapa chega dia 22')`, [pendId]));
  await erro(() => como(C, () => q(`insert into pendencia_atualizacoes (pendencia_id, texto) values ($1, '   ')`, [pendId])), /check/i);
});

await teste('salvar_ata grava tudo e liga as pendências criadas na reunião', async () => {
  const [{ id: nova }] = await como(C, () => q(`insert into pendencias (acao) values ('Criada durante a reunião') returning id`));
  const [{ salvar_ata: ataId }] = await como(C, () => q(
    `select salvar_ata($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb, $5::uuid[])`,
    [
      JSON.stringify({ assunto: 'Diária', data_reuniao: '2026-12-18', inicio: '08:00', fim: '', responsavel_id: participanteId }),
      JSON.stringify([{ participante_id: participanteId, presente: true, horario_chegada: '08:05' }]),
      JSON.stringify([{ op: 'OP1226049', criticidade: 'atencao', entrega: '2026-12-30', saldo: 2, plano_acao: 'Antecipar corte', responsavel_nome: 'Maria', prazo: '2026-12-22', status_acao: 'em_andamento', observacoes: '', antecipacao_cliente: false }]),
      JSON.stringify([{ pendencia_id: pendId, resultado: 'revisada' }]),
      `{${nova}}`
    ]
  ));
  assert.equal((await q(`select count(*)::int n from ata_itens where ata_id = $1`, [ataId]))[0].n, 1);
  assert.equal((await q(`select count(*)::int n from ata_presencas where ata_id = $1`, [ataId]))[0].n, 1);
  assert.equal((await q(`select count(*)::int n from pendencia_revisoes where ata_id = $1`, [ataId]))[0].n, 1);
  assert.equal((await q(`select ata_origem_id from pendencias where id = $1`, [nova]))[0].ata_origem_id, ataId);
});

await teste('salvar_ata é atômica: erro no meio não deixa ata pela metade', async () => {
  const antes = (await q(`select count(*)::int n from atas`))[0].n;
  await erro(() => como(C, () => q(
    `select salvar_ata($1::jsonb, '[]'::jsonb, $2::jsonb, '[]'::jsonb, null)`,
    [JSON.stringify({ assunto: 'X', data_reuniao: '2026-12-19' }), JSON.stringify([{ op: 'OP0000000', criticidade: 'normal' }])]
  )));
  assert.equal((await q(`select count(*)::int n from atas`))[0].n, antes);
});

await teste('só admin exclui; editor não', async () => {
  const [{ id }] = await q(`select id from atas limit 1`);
  await como(C, () => q(`delete from atas where id = $1`, [id]));
  assert.equal((await q(`select count(*)::int n from atas where id = $1`, [id]))[0].n, 1, 'editor não deveria excluir');
  await como(A, () => q(`delete from atas where id = $1`, [id]));
  assert.equal((await q(`select count(*)::int n from atas where id = $1`, [id]))[0].n, 0);
});

console.log(`\n${ok} testes passaram` + (process.exitCode ? ' — HÁ FALHAS' : ''));
await db.close();
