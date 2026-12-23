import { supabase, checar, buscarTudo } from './supabase.js';

// ---------- Equipe ----------

export async function listarParticipantes({ incluirInativos = false } = {}) {
  let consulta = supabase.from('participantes').select('*').order('nome');
  if (!incluirInativos) consulta = consulta.eq('ativo', true);
  return checar(await consulta);
}

export async function salvarParticipante({ id, nome, cargo, ativo }) {
  const campos = { nome: nome.trim(), cargo: (cargo || '').trim(), ativo: ativo ?? true };
  if (id) return checar(await supabase.from('participantes').update(campos).eq('id', id).select().single());
  return checar(await supabase.from('participantes').insert(campos).select().single());
}

export async function listarPerfis() {
  return checar(await supabase.from('perfis').select('*').order('nome'));
}

export async function atualizarPerfil(id, campos) {
  return checar(await supabase.from('perfis').update(campos).eq('id', id).select().single());
}

// ---------- Ordens de produção ----------

const CAMPOS_ACAO = [
  'plano_acao', 'responsavel_id', 'prazo', 'status_acao', 'observacoes', 'antecipacao_cliente',
  'detalhes_antecipacao', 'data_solicitada_cliente', 'replanejado_quantidade', 'prazo_replanejado'
];

export function acaoVazia() {
  return {
    plano_acao: '', responsavel_id: null, prazo: null, status_acao: '', observacoes: '',
    antecipacao_cliente: false, detalhes_antecipacao: '', data_solicitada_cliente: null,
    replanejado_quantidade: null, prazo_replanejado: null
  };
}

/** OPs que vieram na última planilha, já com o plano de ação de cada uma. */
export async function listarOpsAtivas() {
  const linhas = await buscarTudo(() =>
    supabase.from('ordens_producao').select('*, acoes_op(*)').eq('na_ultima_importacao', true)
      .order('entrega', { ascending: true, nullsFirst: false }).order('op')
  );
  return linhas.map(({ acoes_op: acao, ...op }) => {
    const existente = Array.isArray(acao) ? acao[0] : acao;
    return { ...op, acao: { ...acaoVazia(), ...(existente || {}) } };
  });
}

export async function ultimaImportacao() {
  return checar(await supabase.from('importacoes').select('*').order('importado_em', { ascending: false }).limit(1).maybeSingle());
}

export async function importarOps(arquivo, registros) {
  return checar(await supabase.rpc('importar_ops', { p_arquivo: arquivo, p_registros: registros }));
}

export async function salvarAcao(op, acao) {
  const campos = { op };
  for (const campo of CAMPOS_ACAO) campos[campo] = acao[campo];
  checar(await supabase.from('acoes_op').upsert(campos, { onConflict: 'op' }));
}

// ---------- Atas ----------

export async function salvarAta({ ata, presencas, itens, revisoes, pendenciasNovas }) {
  return checar(await supabase.rpc('salvar_ata', {
    p_ata: ata,
    p_presencas: presencas,
    p_itens: itens,
    p_revisoes: revisoes,
    p_pendencias_novas: pendenciasNovas
  }));
}

export async function listarAtas({ assunto = '', responsavelId = '', de = '', ate = '' } = {}) {
  let consulta = supabase
    .from('atas')
    .select('id, assunto, data_reuniao, inicio, fim, criado_em, responsavel:participantes(nome), ata_itens(count)')
    .order('data_reuniao', { ascending: false })
    .order('criado_em', { ascending: false })
    .limit(200);
  if (assunto.trim()) consulta = consulta.ilike('assunto', `%${assunto.trim().replace(/[%_]/g, '\\$&')}%`);
  if (responsavelId) consulta = consulta.eq('responsavel_id', responsavelId);
  if (de) consulta = consulta.gte('data_reuniao', de);
  if (ate) consulta = consulta.lte('data_reuniao', ate);
  return checar(await consulta);
}

export async function obterAta(id) {
  const ata = checar(await supabase.from('atas').select('*, responsavel:participantes(nome)').eq('id', id).maybeSingle());
  if (!ata) return null;

  const [presencas, itens, revisoes, criadas] = await Promise.all([
    supabase.from('ata_presencas').select('presente, horario_chegada, participante:participantes(nome, cargo)').eq('ata_id', id),
    supabase.from('ata_itens').select('*, ordem:ordens_producao(cliente, produto, descricao)').eq('ata_id', id),
    supabase.from('pendencia_revisoes').select('pendencia_id, resultado').eq('ata_id', id),
    supabase.from('pendencias_v').select('*').eq('ata_origem_id', id)
  ]).then((respostas) => respostas.map(checar));

  let revisadas = [];
  if (revisoes.length) {
    const ids = revisoes.map((r) => r.pendencia_id);
    const pendencias = checar(await supabase.from('pendencias_v').select('*').in('id', ids));
    const resultadoPor = Object.fromEntries(revisoes.map((r) => [r.pendencia_id, r.resultado]));
    revisadas = pendencias.map((p) => ({ ...p, resultado_revisao: resultadoPor[p.id] }));
  }

  return {
    ...ata,
    presencas: presencas
      .map((p) => ({ nome: p.participante?.nome ?? '—', cargo: p.participante?.cargo ?? '', presente: p.presente, horario_chegada: p.horario_chegada }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    itens: itens.map(({ ordem, ...resto }) => ({
      ...resto, cliente: ordem?.cliente ?? '', produto: ordem?.produto ?? '', descricao: ordem?.descricao ?? ''
    })),
    revisadas,
    criadas
  };
}

export async function excluirAta(id) {
  checar(await supabase.from('atas').delete().eq('id', id));
}
