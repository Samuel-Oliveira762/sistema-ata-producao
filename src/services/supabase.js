import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configurado = Boolean(url && chave);
export const supabase = configurado ? createClient(url, chave) : null;

function traduzir(erro) {
  const msg = erro.message || '';
  if (erro.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return 'Você não tem permissão para esta ação.';
  }
  if (erro.code === '23505') return 'Já existe um registro com esses dados.';
  if (erro.code === '23503') return 'Este registro está vinculado a outros dados e não pode ser alterado ou removido.';
  if (erro.code === '23514') return 'Algum valor informado não é válido.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Sem conexão com o servidor. Verifique a internet.';
  return msg || 'Erro inesperado.';
}

/** Desembrulha { data, error } do Supabase: devolve data ou lança um Error com mensagem em português. */
export function checar(resposta) {
  if (resposta.error) {
    const erro = new Error(traduzir(resposta.error));
    erro.original = resposta.error;
    throw erro;
  }
  return resposta.data;
}

/** O Supabase devolve no máximo 1000 linhas por consulta: busca em páginas até acabar. */
export async function buscarTudo(construirConsulta, tamanho = 1000) {
  const linhas = [];
  for (let inicio = 0; ; inicio += tamanho) {
    const pagina = checar(await construirConsulta().range(inicio, inicio + tamanho - 1));
    linhas.push(...pagina);
    if (pagina.length < tamanho) return linhas;
  }
}
