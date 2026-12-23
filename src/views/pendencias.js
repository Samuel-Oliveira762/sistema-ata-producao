import { esc, opcoes, opcoesParticipantes, abrirModal, toast, mensagemDe, $, $$ } from '../lib/dom.js';
import { CATEGORIAS_CAUSA, PRIORIDADES, STATUS_PENDENCIA, SITUACOES_PRAZO, rotulo } from '../config.js';
import { formatarData, formatarDataHora } from '../lib/dates.js';
import { opValida, normalizarOp } from '../lib/op.js';
import * as pend from '../services/pendencias.js';

const ORDEM_SITUACAO = { vencida: 0, hoje: 1, proxima: 2, sem_prazo: 3, concluida: 4 };
const ORDEM_PRIORIDADE = { alta: 0, media: 1, baixa: 2 };

const filtros = { busca: '', responsavel: '', status: '', situacao: '', prioridade: '', categoria: '', arquivadas: false };
let lista = [];

// ---------- Peças reutilizáveis (também usadas na tela da ata) ----------

export function seloSituacao(p) {
  const classes = { vencida: 'selo-critico', hoje: 'selo-atencao', proxima: 'selo-normal', sem_prazo: 'selo-neutro', concluida: 'selo-ok' };
  const rotulos = { vencida: 'Vencida', hoje: 'Vence hoje', proxima: 'No prazo', sem_prazo: 'Sem prazo', concluida: 'Concluída' };
  return `<span class="selo ${classes[p.situacao_prazo] || 'selo-neutro'}">${esc(rotulos[p.situacao_prazo] || '')}</span>`;
}

export function seloPrioridade(p) {
  const classes = { alta: 'selo-critico', media: 'selo-atencao', baixa: 'selo-neutro' };
  return `<span class="selo ${classes[p.prioridade] || 'selo-neutro'}">${esc(rotulo(PRIORIDADES, p.prioridade))}</span>`;
}

export function textoPrazo(p) {
  const replan = p.replanejamentos > 0
    ? ` <span class="selo selo-atencao" title="Prazo já foi alterado ${esc(p.replanejamentos)} vez(es)">replanejada ${esc(p.replanejamentos)}x</span>`
    : '';
  return `${esc(formatarData(p.prazo))}${replan}`;
}

export function ordenar(pendencias) {
  return [...pendencias].sort((a, b) =>
    (ORDEM_SITUACAO[a.situacao_prazo] - ORDEM_SITUACAO[b.situacao_prazo]) ||
    (ORDEM_PRIORIDADE[a.prioridade] - ORDEM_PRIORIDADE[b.prioridade]) ||
    String(a.prazo || '9999').localeCompare(String(b.prazo || '9999'))
  );
}

/** Lista de participantes ativos + o responsável atual da pendência, mesmo que esteja inativo. */
function participantesPara(ctx, p) {
  const lista = [...ctx.participantes];
  if (p?.responsavel_id && !lista.some((x) => x.id === p.responsavel_id)) {
    lista.push({ id: p.responsavel_id, nome: `${p.responsavel_nome || 'Responsável'} (inativo)` });
  }
  return lista;
}

// ---------- Janela de detalhes ----------

export async function abrirDetalhe(inicial, ctx, aoMudar = () => {}) {
  let atual = inicial;
  const modal = abrirModal({ titulo: `Pendência${atual.op ? ' · ' + atual.op : ''}`, html: '<p class="carregando">Carregando…</p>', largura: '860px' });

  async function desenhar() {
    let tempo = [];
    try {
      tempo = await pend.linhaDoTempo(atual.id);
    } catch (erro) {
      toast(mensagemDe(erro), 'erro');
    }
    const desab = ctx.editor ? '' : ' disabled';
    const concluida = atual.status === 'concluida';

    modal.corpo.innerHTML = `
      <div class="linha-selos">${seloPrioridade(atual)} ${seloSituacao(atual)}
        <span class="suave">Aberta em ${esc(formatarData(atual.aberta_em))} · ${esc(atual.dias_em_aberto)} dia(s)${concluida ? ' até a conclusão' : ' em aberto'}</span>
        ${atual.arquivada ? '<span class="selo selo-neutro">Arquivada</span>' : ''}
      </div>

      <div class="form-grade">
        <label>Categoria da causa<select data-c="causa_categoria"${desab}>${opcoes(CATEGORIAS_CAUSA, atual.causa_categoria)}</select></label>
        <label>Prioridade<select data-c="prioridade"${desab}>${opcoes(PRIORIDADES, atual.prioridade)}</select></label>
        <label class="largo">Causa<textarea data-c="causa" rows="2"${desab}>${esc(atual.causa)}</textarea></label>
        <label class="largo">Ação<textarea data-c="acao" rows="2"${desab}>${esc(atual.acao)}</textarea></label>
        <label>Responsável<select data-c="responsavel_id"${desab}>${opcoesParticipantes(participantesPara(ctx, atual), atual.responsavel_id)}</select></label>
        <label>Status<select data-c="status"${desab}>${opcoes(STATUS_PENDENCIA, atual.status)}</select></label>
      </div>
      ${ctx.editor ? `<div class="acoes"><button type="button" class="btn btn-primario" data-acao="salvar">Salvar alterações</button>
        ${concluida ? '' : '<button type="button" class="btn btn-secundario" data-acao="concluir">Marcar como concluída</button>'}
        <button type="button" class="btn btn-fantasma" data-acao="arquivar">${atual.arquivada ? 'Desarquivar' : 'Arquivar'}</button></div>` : ''}

      <h4>Prazo</h4>
      <p>Atual: <strong>${esc(formatarData(atual.prazo))}</strong> · Original: ${esc(formatarData(atual.prazo_original))}</p>
      ${ctx.editor ? `<div class="form-grade">
        <label>Novo prazo<input type="date" data-prazo="novo" value="${esc(atual.prazo || '')}"></label>
        <label>Motivo da mudança${atual.prazo ? ' (obrigatório)' : ''}<input type="text" data-prazo="motivo" placeholder="Ex.: fornecedor atrasou a chapa"></label>
        <div><button type="button" class="btn btn-secundario" data-acao="prazo">Alterar prazo</button></div>
      </div>` : ''}

      <h4>Linha do tempo</h4>
      ${ctx.editor ? `<div class="form-grade">
        <label class="largo">Nova atualização<textarea data-nova-atualizacao rows="2" placeholder="Ex.: chapa chega dia 22, corte reprogramado"></textarea></label>
        <div><button type="button" class="btn btn-secundario" data-acao="atualizacao">Registrar atualização</button></div>
      </div>` : ''}
      ${tempo.length ? `<ul class="tempo">${tempo.map((e) => `
        <li><div class="suave">${esc(formatarDataHora(e.quando))}${e.autor ? ' · ' + esc(e.autor) : ''}</div>
        ${e.tipo === 'prazo'
          ? `<div>Prazo alterado de <strong>${esc(formatarData(e.de))}</strong> para <strong>${esc(formatarData(e.para))}</strong>${e.texto ? ' — ' + esc(e.texto) : ''}</div>`
          : `<div>${esc(e.texto)}</div>`}</li>`).join('')}</ul>`
        : '<p class="suave">Nenhuma atualização registrada ainda.</p>'}`;
  }

  async function recarregar(tipo) {
    atual = await pend.obterPendencia(atual.id);
    aoMudar(tipo, atual);
    await desenhar();
  }

  modal.corpo.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    botao.disabled = true;
    try {
      const acao = botao.dataset.acao;
      if (acao === 'salvar') {
        const campos = {};
        $$('[data-c]', modal.corpo).forEach((el) => { campos[el.dataset.c] = el.value; });
        const mudouStatus = campos.status !== atual.status;
        await pend.atualizarPendencia(atual.id, campos);
        toast('Pendência salva.');
        await recarregar(mudouStatus && campos.status === 'concluida' ? 'concluida' : 'atualizada');
      } else if (acao === 'concluir') {
        await pend.atualizarPendencia(atual.id, { status: 'concluida' });
        toast('Pendência concluída.');
        await recarregar('concluida');
      } else if (acao === 'arquivar') {
        await pend.atualizarPendencia(atual.id, { arquivada: !atual.arquivada });
        await recarregar('arquivada');
      } else if (acao === 'prazo') {
        const novo = $('[data-prazo="novo"]', modal.corpo).value;
        const motivo = $('[data-prazo="motivo"]', modal.corpo).value;
        if (!novo) throw new Error('Informe o novo prazo.');
        await pend.alterarPrazo(atual.id, novo, motivo);
        toast('Prazo alterado.');
        await recarregar('atualizada');
      } else if (acao === 'atualizacao') {
        const texto = $('[data-nova-atualizacao]', modal.corpo).value;
        if (!texto.trim()) throw new Error('Escreva a atualização antes de registrar.');
        await pend.adicionarAtualizacao(atual.id, texto);
        toast('Atualização registrada.');
        await recarregar('atualizada');
      }
    } catch (erro) {
      toast(mensagemDe(erro), 'erro');
    } finally {
      botao.disabled = false;
    }
  });

  await desenhar();
}

// ---------- Nova pendência ----------

export function abrirFormNova(ctx, aoCriar = () => {}, padrao = {}) {
  const modal = abrirModal({
    titulo: 'Nova pendência',
    largura: '760px',
    html: `
      <form class="form-grade" autocomplete="off">
        <label>Categoria da causa<select name="causa_categoria">${opcoes(CATEGORIAS_CAUSA, 'outro')}</select></label>
        <label>Prioridade<select name="prioridade">${opcoes(PRIORIDADES, 'media')}</select></label>
        <label class="largo">Causa<textarea name="causa" rows="2" placeholder="O que está causando o problema?"></textarea></label>
        <label class="largo">Ação *<textarea name="acao" rows="2" required placeholder="O que será feito para resolver?"></textarea></label>
        <label>Responsável<select name="responsavel_id">${opcoesParticipantes(ctx.participantes)}</select></label>
        <label>Prazo<input type="date" name="prazo"></label>
        <label>OP relacionada (opcional)<input type="text" name="op" value="${esc(padrao.op || '')}" placeholder="OP1226049" maxlength="12"></label>
        <div class="acoes largo"><button type="submit" class="btn btn-primario">Criar pendência</button></div>
      </form>`
  });

  $('form', modal.corpo).addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const dados = Object.fromEntries(new FormData(evento.target).entries());
    const botao = $('button[type=submit]', modal.corpo);
    try {
      if (!dados.acao.trim()) throw new Error('Descreva a ação da pendência.');
      dados.op = normalizarOp(dados.op);
      if (dados.op && !opValida(dados.op)) throw new Error('Código de OP inválido. Use algo como OP1226049, ou deixe em branco.');
      botao.disabled = true;
      const criada = await pend.criarPendencia(dados);
      toast('Pendência criada.');
      modal.fechar();
      aoCriar(criada);
    } catch (erro) {
      const semOp = erro.original?.code === '23503';
      toast(semOp ? 'Essa OP não existe na lista importada.' : mensagemDe(erro), 'erro');
      botao.disabled = false;
    }
  });
}

// ---------- Tela de pendências ----------

function filtrar() {
  const busca = filtros.busca.trim().toLowerCase();
  return lista.filter((p) => {
    if (filtros.responsavel && p.responsavel_id !== filtros.responsavel) return false;
    if (filtros.status && p.status !== filtros.status) return false;
    if (filtros.situacao && p.situacao_prazo !== filtros.situacao) return false;
    if (filtros.prioridade && p.prioridade !== filtros.prioridade) return false;
    if (filtros.categoria && p.causa_categoria !== filtros.categoria) return false;
    if (busca) {
      const alvo = `${p.acao} ${p.causa} ${p.op || ''} ${p.responsavel_nome || ''}`.toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });
}

function cartao(titulo, valor, classe = '') {
  return `<div class="cartao ${classe}"><span>${esc(titulo)}</span><strong>${esc(valor)}</strong></div>`;
}

export async function montar(container, ctx) {
  container.innerHTML = '<p class="carregando">Carregando pendências…</p>';
  try {
    lista = await pend.listarPendencias({ incluirArquivadas: filtros.arquivadas });
  } catch (erro) {
    container.innerHTML = `<div class="painel erro">${esc(mensagemDe(erro))}</div>`;
    return;
  }

  const raiz = document.createElement('div');
  container.replaceChildren(raiz);
  raiz.innerHTML = `
    <div class="painel">
      <div class="painel-topo">
        <div><p class="sobretitulo">Acompanhamento</p><h2>Pendências</h2></div>
        ${ctx.editor ? '<button type="button" class="btn btn-secundario" data-acao="nova">Nova pendência</button>' : ''}
      </div>
      <div class="filtros">
        <label>Buscar<input type="search" data-f="busca" placeholder="Ação, causa, OP ou responsável" value="${esc(filtros.busca)}"></label>
        <label>Responsável<select data-f="responsavel">${opcoesParticipantes(ctx.participantes, filtros.responsavel, 'Todos')}</select></label>
        <label>Status<select data-f="status">${opcoes(STATUS_PENDENCIA, filtros.status, 'Todos')}</select></label>
        <label>Prazo<select data-f="situacao">${opcoes(SITUACOES_PRAZO, filtros.situacao, 'Todos')}</select></label>
        <label>Prioridade<select data-f="prioridade">${opcoes(PRIORIDADES, filtros.prioridade, 'Todas')}</select></label>
        <label>Causa<select data-f="categoria">${opcoes(CATEGORIAS_CAUSA, filtros.categoria, 'Todas')}</select></label>
        <label class="marcar"><input type="checkbox" data-f="arquivadas"${filtros.arquivadas ? ' checked' : ''}> Incluir arquivadas</label>
        <div><button type="button" class="btn btn-fantasma" data-acao="limpar">Limpar filtros</button></div>
      </div>
      <div id="pend-resumo" class="cartoes"></div>
      <div class="tabela-rolagem" id="pend-tabela"></div>
    </div>`;

  function desenharTabela() {
    const itens = ordenar(filtrar());
    const abertas = itens.filter((p) => p.status !== 'concluida');
    $('#pend-resumo', raiz).innerHTML = [
      cartao('Na lista', itens.length),
      cartao('Vencidas', itens.filter((p) => p.situacao_prazo === 'vencida').length, 'critico'),
      cartao('Vencem hoje', itens.filter((p) => p.situacao_prazo === 'hoje').length, 'atencao'),
      cartao('Replanejadas', abertas.filter((p) => p.replanejamentos > 0).length, 'atencao'),
      cartao('Sem prazo', itens.filter((p) => p.situacao_prazo === 'sem_prazo').length)
    ].join('');

    $('#pend-tabela', raiz).innerHTML = itens.length ? `
      <table class="tabela">
        <thead><tr><th>Prioridade</th><th>OP</th><th>Causa</th><th>Ação</th><th>Responsável</th><th>Prazo</th><th>Situação</th><th>Status</th></tr></thead>
        <tbody>${itens.map((p) => `
          <tr class="clicavel ${p.situacao_prazo === 'vencida' ? 'linha-atraso' : ''} ${p.status === 'concluida' ? 'linha-ok' : ''}" data-id="${esc(p.id)}" tabindex="0">
            <td>${seloPrioridade(p)}</td>
            <td class="mono">${esc(p.op || '-')}</td>
            <td><strong>${esc(rotulo(CATEGORIAS_CAUSA, p.causa_categoria))}</strong><br>${esc(p.causa)}</td>
            <td>${esc(p.acao)}</td>
            <td>${esc(p.responsavel_nome || '-')}</td>
            <td>${textoPrazo(p)}</td>
            <td>${seloSituacao(p)}</td>
            <td>${esc(rotulo(STATUS_PENDENCIA, p.status))}</td>
          </tr>`).join('')}</tbody>
      </table>` : '<p class="vazio">Nenhuma pendência encontrada com os filtros atuais.</p>';
  }

  desenharTabela();

  const abrir = (id) => {
    const p = lista.find((x) => x.id === id);
    if (p) abrirDetalhe(p, ctx, () => montar(container, ctx));
  };

  raiz.addEventListener('click', (e) => {
    const linha = e.target.closest('tr[data-id]');
    if (linha) return abrir(linha.dataset.id);
    const acao = e.target.closest('[data-acao]')?.dataset.acao;
    if (acao === 'nova') abrirFormNova(ctx, () => montar(container, ctx));
    if (acao === 'limpar') {
      Object.assign(filtros, { busca: '', responsavel: '', status: '', situacao: '', prioridade: '', categoria: '' });
      montar(container, ctx);
    }
  });
  raiz.addEventListener('keydown', (e) => {
    const linha = e.target.closest?.('tr[data-id]');
    if (linha && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); abrir(linha.dataset.id); }
  });
  raiz.addEventListener('input', (e) => {
    if (e.target.dataset.f === 'busca') { filtros.busca = e.target.value; desenharTabela(); }
  });
  raiz.addEventListener('change', (e) => {
    const chave = e.target.dataset.f;
    if (!chave || chave === 'busca') return;
    if (chave === 'arquivadas') {
      filtros.arquivadas = e.target.checked;
      montar(container, ctx);
      return;
    }
    filtros[chave] = e.target.value;
    desenharTabela();
  });
}
