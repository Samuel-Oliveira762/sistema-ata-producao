import { paraIso } from './dates.js';
import { normalizarOp, opValida } from './op.js';

// Nomes aceitos para cada coluna da planilha (já sem acento, em minúsculas).
const ALIASES = {
  op: ['op', 'producao', 'ordem de producao', 'ordem producao', 'numero op', 'pedido'],
  cliente: ['cliente'],
  entrega: ['entrega', 'data entrega', 'data de entrega'],
  produto: ['produto', 'item', 'codigo produto', 'codigo do produto'],
  saldo: ['saldo', 'saldo pendente'],
  dataEntrada: ['data', 'data entrada', 'data do pedido', 'entrada', 'data da entrada do pedido'],
  lead: ['lead', 'lead time'],
  descricao: ['descricao', 'descricao produto', 'descricao do produto'],
  planejado: ['planejado', 'qtd planejada', 'quantidade planejada'],
  realizado: ['realizado', 'qtd realizada', 'quantidade realizada'],
  percentual: ['%', 'percentual', 'perc', 'porcentagem'],
  setores: ['setores', 'operacoes restantes', 'operacoes']
};

// Sem estas colunas a importação não faz sentido. As demais são opcionais.
export const COLUNAS_ESSENCIAIS = ['op', 'cliente', 'entrega', 'produto', 'saldo'];

export const NOMES_COLUNAS = {
  op: 'Produção (OP)',
  cliente: 'Cliente',
  entrega: 'Entrega',
  produto: 'Produto',
  saldo: 'Saldo',
  dataEntrada: 'Data',
  lead: 'Lead',
  descricao: 'Descrição',
  planejado: 'Planejado',
  realizado: 'Realizado',
  percentual: '%',
  setores: 'Setores'
};

export class ErroPlanilha extends Error {}

export function normalizarCabecalho(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

/**
 * Descobre a que coluna um cabeçalho corresponde.
 * 1) igualdade exata com um nome aceito;
 * 2) o cabeçalho contém um nome aceito como palavra inteira (nomes com mais de 3
 *    letras apenas, para "op" ou "%" nunca casarem por engano); vale o nome mais longo.
 */
export function colunaDoCabecalho(cabecalho) {
  const texto = normalizarCabecalho(cabecalho);
  if (!texto) return null;

  for (const [chave, nomes] of Object.entries(ALIASES)) {
    if (nomes.includes(texto)) return chave;
  }

  let melhor = null;
  let tamanho = 0;
  for (const [chave, nomes] of Object.entries(ALIASES)) {
    for (const nome of nomes) {
      if (nome.length > 3 && ` ${texto} `.includes(` ${nome} `) && nome.length > tamanho) {
        melhor = chave;
        tamanho = nome.length;
      }
    }
  }
  return melhor;
}

function linhaVazia(linha) {
  return !linha || linha.every((celula) => String(celula ?? '').trim() === '');
}

function localizarCabecalho(linhas) {
  let melhor = { indice: -1, mapa: {}, rotulos: {}, pontos: 0 };

  linhas.slice(0, 25).forEach((linha, indice) => {
    const mapa = {};
    const rotulos = {};
    linha.forEach((celula, coluna) => {
      const chave = colunaDoCabecalho(celula);
      if (chave && mapa[chave] === undefined) {
        mapa[chave] = coluna;
        rotulos[chave] = String(celula).trim();
      }
    });
    const pontos = Object.keys(mapa).length;
    if (pontos > melhor.pontos) melhor = { indice, mapa, rotulos, pontos };
  });

  return melhor;
}

export function lerNumero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (valor === null || valor === undefined) return 0;
  const texto = String(valor).trim();
  if (!texto) return 0;
  // "1.234,56" (pt-BR) ou "1234.56"
  const limpo = texto.includes(',')
    ? texto.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '')
    : texto.replace(/[^\d.-]/g, '');
  const numero = Number(limpo);
  return Number.isFinite(numero) ? numero : 0;
}

export function lerPercentual(valor) {
  if (valor === null || valor === undefined || valor === '') return 0;
  if (typeof valor === 'number') return valor <= 1 ? valor * 100 : valor;
  const texto = String(valor).trim();
  const numero = lerNumero(texto);
  if (texto.includes('%')) return numero;
  return numero <= 1 ? numero * 100 : numero;
}

const texto = (valor) => {
  if (valor instanceof Date) return paraIso(valor);
  return String(valor ?? '').trim();
};

/**
 * Converte as linhas lidas da planilha (matriz) em registros de OP.
 * Devolve também o que foi ignorado e o mapeamento de colunas detectado,
 * para a tela mostrar ao usuário o que foi entendido.
 */
export function interpretarLinhas(linhas) {
  if (!Array.isArray(linhas) || !linhas.length) {
    throw new ErroPlanilha('A planilha está vazia.');
  }

  const cab = localizarCabecalho(linhas);
  if (cab.indice === -1) {
    throw new ErroPlanilha('Não encontrei a linha de cabeçalho. Confira se há colunas como Produção, Cliente, Entrega, Produto e Saldo.');
  }

  const faltando = COLUNAS_ESSENCIAIS.filter((chave) => cab.mapa[chave] === undefined);
  if (faltando.length) {
    throw new ErroPlanilha(
      `Faltam colunas essenciais na planilha: ${faltando.map((c) => NOMES_COLUNAS[c]).join(', ')}.`
    );
  }

  const valor = (linha, chave) => (cab.mapa[chave] === undefined ? undefined : linha[cab.mapa[chave]]);
  const porOp = new Map();
  const ignoradas = [];
  const duplicadas = [];

  linhas.slice(cab.indice + 1).forEach((linha, deslocamento) => {
    if (linhaVazia(linha)) return;
    const numeroLinha = cab.indice + 2 + deslocamento; // linha como aparece no Excel (1 = primeira)
    const op = normalizarOp(valor(linha, 'op'));

    if (!opValida(op)) {
      // Mostra o que havia na célula da OP; se estiver vazia, a primeira célula preenchida da linha
      // (assim uma linha de "Total" aparece identificada).
      const referencia = texto(valor(linha, 'op')) || texto(linha.find((c) => String(c ?? '').trim() !== ''));
      ignoradas.push({ linha: numeroLinha, op: referencia, motivo: 'Código de OP inválido (esperado algo como OP1226049).' });
      return;
    }

    if (porOp.has(op)) duplicadas.push(op);

    porOp.set(op, {
      op,
      cliente: texto(valor(linha, 'cliente')),
      data_entrada: paraIso(valor(linha, 'dataEntrada')),
      entrega: paraIso(valor(linha, 'entrega')),
      lead: texto(valor(linha, 'lead')),
      produto: texto(valor(linha, 'produto')),
      descricao: texto(valor(linha, 'descricao')),
      planejado: lerNumero(valor(linha, 'planejado')),
      realizado: lerNumero(valor(linha, 'realizado')),
      saldo: lerNumero(valor(linha, 'saldo')),
      percentual: Math.round(lerPercentual(valor(linha, 'percentual')) * 100) / 100,
      setores: texto(valor(linha, 'setores'))
    });
  });

  return {
    registros: [...porOp.values()],
    ignoradas,
    duplicadas: [...new Set(duplicadas)],
    mapeamento: cab.rotulos,
    linhaCabecalho: cab.indice + 1,
    semColunas: Object.keys(ALIASES).filter((chave) => cab.mapa[chave] === undefined)
  };
}

/** Lê um arquivo .xlsx (File do navegador) e interpreta. */
export async function lerPlanilha(arquivo) {
  const { readSheet } = await import('read-excel-file/browser');
  let linhas;
  try {
    linhas = await readSheet(arquivo, { worker: false });
  } catch (erro) {
    throw new ErroPlanilha('Não foi possível ler o arquivo. Confira se é um .xlsx válido.');
  }
  return interpretarLinhas(linhas);
}
