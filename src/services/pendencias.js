import { supabase, checar, buscarTudo } from './supabase.js';

export async function listarPendencias({ incluirArquivadas = false } = {}) {
  return buscarTudo(() => {
    let consulta = supabase.from('pendencias_v').select('*')
      .order('prazo', { ascending: true, nullsFirst: false }).order('aberta_em').order('id');
    if (!incluirArquivadas) consulta = consulta.eq('arquivada', false);
    return consulta;
  });
}

/** Pendências ainda em aberto (não concluídas, não arquivadas). */
export async function listarAbertas() {
  return buscarTudo(() =>
    supabase.from('pendencias_v').select('*').eq('arquivada', false).neq('status', 'concluida')
      .order('prazo', { ascending: true, nullsFirst: false }).order('id')
  );
}

function limpar(campos) {
  const saida = { ...campos };
  for (const chave of ['responsavel_id', 'prazo', 'op']) {
    if (chave in saida && !saida[chave]) saida[chave] = null;
  }
  return saida;
}

export async function criarPendencia(campos) {
  return checar(await supabase.from('pendencias').insert(limpar(campos)).select().single());
}

export async function atualizarPendencia(id, campos) {
  return checar(await supabase.from('pendencias').update(limpar(campos)).eq('id', id).select().single());
}

export async function alterarPrazo(id, novoPrazo, motivo) {
  checar(await supabase.rpc('alterar_prazo_pendencia', { p_id: id, p_novo_prazo: novoPrazo || null, p_motivo: motivo || '' }));
}

export async function adicionarAtualizacao(id, texto) {
  checar(await supabase.from('pendencia_atualizacoes').insert({ pendencia_id: id, texto: texto.trim() }));
}

/** Atualizações e mudanças de prazo da pendência, da mais recente para a mais antiga. */
export async function linhaDoTempo(id) {
  const [atualizacoes, prazos] = await Promise.all([
    supabase.from('pendencia_atualizacoes').select('texto, criado_em, autor:perfis(nome)').eq('pendencia_id', id),
    supabase.from('pendencia_prazos').select('prazo_anterior, prazo_novo, motivo, alterado_em, autor:perfis(nome)').eq('pendencia_id', id)
  ]).then((respostas) => respostas.map(checar));

  return [
    ...atualizacoes.map((a) => ({ tipo: 'atualizacao', quando: a.criado_em, autor: a.autor?.nome ?? '', texto: a.texto })),
    ...prazos.map((p) => ({ tipo: 'prazo', quando: p.alterado_em, autor: p.autor?.nome ?? '', de: p.prazo_anterior, para: p.prazo_novo, texto: p.motivo }))
  ].sort((a, b) => new Date(b.quando) - new Date(a.quando));
}

export async function obterPendencia(id) {
  return checar(await supabase.from('pendencias_v').select('*').eq('id', id).single());
}
