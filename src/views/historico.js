import { esc, opcoesParticipantes, toast, mensagemDe, formatarNumero, debounce, $ } from '../lib/dom.js';
import { CRITICIDADES, STATUS_ACAO, STATUS_PENDENCIA, rotulo } from '../config.js';
import { formatarData, formatarDataHora, formatarHora } from '../lib/dates.js';
import { imprimirAta } from '../lib/exportar.js';
import { ORDEM_CRITICIDADE } from '../lib/criticidade.js';
import * as dados from '../services/dados.js';
import { seloPrioridade, textoPrazo } from './pendencias.js';

const filtros = { assunto: '', responsavel: '', de: '', ate: '' };
const ROTULO_REVISAO = { revisada: 'Revisada', atualizada: 'Atualizada', concluida: 'Concluída' };

export function montar(container, ctx, id) {
  return id ? montarDetalhe(container, ctx, id) : montarLista(container, ctx);
}

// ---------- Lista ----------

async function montarLista(container, ctx) {
  const raiz = document.createElement('div');
  container.replaceChildren(raiz);
  raiz.innerHTML = `
    <div class="painel">
      <div class="painel-topo"><div><p class="sobretitulo">Consulta</p><h2>Histórico de atas</h2></div></div>
      <div class="filtros">
        <label>Assunto<input type="search" data-f="assunto" placeholder="Buscar por assunto" value="${esc(filtros.assunto)}"></label>
        <label>Responsável<select data-f="responsavel">${opcoesParticipantes(ctx.todosParticipantes, filtros.responsavel, 'Todos')}</select></label>
        <label>De<input type="date" data-f="de" value="${esc(filtros.de)}"></label>
        <label>Até<input type="date" data-f="ate" value="${esc(filtros.ate)}"></label>
      </div>
      <div class="tabela-rolagem" id="lista-atas"><p class="carregando">Carregando…</p></div>
    </div>`;

  async function carregar() {
    const alvo = $('#lista-atas', raiz);
    try {
      const atas = await dados.listarAtas({ assunto: filtros.assunto, responsavelId: filtros.responsavel, de: filtros.de, ate: filtros.ate });
      alvo.innerHTML = atas.length ? `
        <table class="tabela"><thead><tr><th>Data</th><th>Assunto</th><th>Responsável</th><th>Itens</th><th>Salva em</th><th></th></tr></thead>
        <tbody>${atas.map((a) => `
          <tr class="clicavel" data-id="${esc(a.id)}" tabindex="0">
            <td>${esc(formatarData(a.data_reuniao))}</td>
            <td><strong>${esc(a.assunto || 'Sem assunto')}</strong></td>
            <td>${esc(a.responsavel?.nome || '-')}</td>
            <td>${esc(a.ata_itens?.[0]?.count ?? 0)}</td>
            <td>${esc(formatarDataHora(a.criado_em))}</td>
            <td><a class="btn btn-fantasma" href="#/historico/${esc(a.id)}">Abrir</a></td>
          </tr>`).join('')}</tbody></table>`
        : '<p class="vazio">Nenhuma ata encontrada com os filtros atuais.</p>';
    } catch (erro) {
      alvo.innerHTML = `<p class="erro">${esc(mensagemDe(erro))}</p>`;
    }
  }

  const recarregar = debounce(carregar, 300);
  raiz.addEventListener('input', (e) => {
    if (e.target.dataset.f === 'assunto') { filtros.assunto = e.target.value; recarregar(); }
  });
  raiz.addEventListener('change', (e) => {
    const chave = e.target.dataset.f;
    if (chave && chave !== 'assunto') { filtros[chave] = e.target.value; carregar(); }
  });
  const abrir = (linha) => { if (linha) location.hash = `#/historico/${linha.dataset.id}`; };
  raiz.addEventListener('click', (e) => { if (!e.target.closest('a')) abrir(e.target.closest('tr[data-id]')); });
  raiz.addEventListener('keydown', (e) => { if (e.key === 'Enter') abrir(e.target.closest?.('tr[data-id]')); });

  await carregar();
}

// ---------- Detalhe ----------

async function montarDetalhe(container, ctx, id) {
  container.innerHTML = '<p class="carregando">Carregando ata…</p>';
  let ata;
  try {
    ata = await dados.obterAta(id);
  } catch (erro) {
    container.innerHTML = `<div class="painel erro">${esc(mensagemDe(erro))}</div>`;
    return;
  }
  if (!ata) {
    container.innerHTML = '<div class="painel"><p>Ata não encontrada.</p><a class="btn btn-fantasma" href="#/historico">Voltar ao histórico</a></div>';
    return;
  }

  const pendencias = [...ata.revisadas];
  for (const p of ata.criadas) if (!pendencias.some((x) => x.id === p.id)) pendencias.push({ ...p, resultado_revisao: 'criada' });
  const presentes = ata.presencas.filter((p) => p.presente).length;
  const itensOrdenados = [...ata.itens].sort((a, b) =>
    (a.cliente || '').localeCompare(b.cliente || '', 'pt-BR') ||
    (ORDEM_CRITICIDADE[a.criticidade] - ORDEM_CRITICIDADE[b.criticidade]) || a.op.localeCompare(b.op));

  const raiz = document.createElement('div');
  container.replaceChildren(raiz);
  raiz.innerHTML = `
    <div class="painel">
      <div class="painel-topo">
        <div><a href="#/historico" class="suave">← Histórico</a><h2>${esc(ata.assunto || 'Ata sem assunto')}</h2></div>
        <div class="acoes">
          <label class="marcar"><input type="checkbox" id="so-plano" checked> PDF apenas com itens que tenham plano de ação</label>
          <button type="button" class="btn btn-primario" data-acao="pdf">Exportar PDF</button>
          ${ctx.admin ? '<button type="button" class="btn btn-perigo" data-acao="excluir">Excluir ata</button>' : ''}
        </div>
      </div>
      <div class="meta-caixas">
        <div><span>Data da reunião</span><strong>${esc(formatarData(ata.data_reuniao))}</strong></div>
        <div><span>Horário</span><strong>${esc([formatarHora(ata.inicio), formatarHora(ata.fim)].filter(Boolean).join(' às ') || '-')}</strong></div>
        <div><span>Responsável</span><strong>${esc(ata.responsavel?.nome || '-')}</strong></div>
        <div><span>Presentes</span><strong>${presentes} de ${ata.presencas.length}</strong></div>
        <div><span>Salva em</span><strong>${esc(formatarDataHora(ata.criado_em))}</strong></div>
      </div>
    </div>

    <div class="painel">
      <h3>Presença</h3>
      ${ata.presencas.length ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Participante</th><th>Cargo</th><th>Presença</th><th>Chegada</th></tr></thead>
        <tbody>${ata.presencas.map((p) => `<tr><td>${esc(p.nome)}</td><td>${esc(p.cargo || '-')}</td><td>${p.presente ? 'Presente' : 'Ausente'}</td><td>${esc(formatarHora(p.horario_chegada) || '-')}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="vazio">Chamada não registrada.</p>'}
    </div>

    <div class="painel">
      <h3>Itens de produção (${ata.itens.length})</h3>
      ${itensOrdenados.length ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Cliente</th><th>OP</th><th>Produto</th><th>Entrega</th><th>Saldo</th><th>Criticidade</th><th>Plano de ação</th><th>Responsável</th><th>Prazo</th><th>Status</th></tr></thead>
        <tbody>${itensOrdenados.map((i) => `<tr class="crit-${esc(i.criticidade)}">
          <td>${esc(i.cliente)}</td><td class="mono">${esc(i.op)}</td><td>${esc(i.produto)}<br><span class="suave">${esc(i.descricao)}</span></td>
          <td>${esc(formatarData(i.entrega))}</td><td class="num">${esc(formatarNumero(i.saldo))}</td>
          <td>${esc(rotulo(CRITICIDADES, i.criticidade))}</td><td>${esc(i.plano_acao || '-')}${i.observacoes ? `<br><span class="suave">${esc(i.observacoes)}</span>` : ''}</td>
          <td>${esc(i.responsavel_nome || '-')}</td><td>${esc(formatarData(i.prazo))}</td><td>${esc(rotulo(STATUS_ACAO, i.status_acao || '') || '-')}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="vazio">Nenhum item registrado nesta ata.</p>'}
    </div>

    <div class="painel">
      <h3>Pendências desta reunião (${pendencias.length})</h3>
      ${pendencias.length ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Prioridade</th><th>OP</th><th>Ação</th><th>Responsável</th><th>Prazo atual</th><th>Status hoje</th><th>Nesta reunião</th></tr></thead>
        <tbody>${pendencias.map((p) => `<tr><td>${seloPrioridade(p)}</td><td class="mono">${esc(p.op || '-')}</td><td>${esc(p.acao)}</td>
          <td>${esc(p.responsavel_nome || '-')}</td><td>${textoPrazo(p)}</td><td>${esc(rotulo(STATUS_PENDENCIA, p.status))}</td>
          <td>${esc(p.resultado_revisao === 'criada' ? 'Criada' : ROTULO_REVISAO[p.resultado_revisao] || '-')}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="vazio">Nenhuma pendência revisada ou criada nesta reunião.</p>'}
    </div>`;

  raiz.addEventListener('click', async (e) => {
    const acao = e.target.closest('[data-acao]')?.dataset.acao;
    if (acao === 'pdf') {
      const somentePlano = $('#so-plano', raiz).checked;
      const itens = ata.itens.filter((i) => !somentePlano || (i.plano_acao || '').trim());
      if (!itens.length) return toast('Nenhum item tem plano de ação nesta ata. Desmarque a opção para exportar todos.', 'erro');
      const ok = imprimirAta({
        assunto: ata.assunto, data_reuniao: ata.data_reuniao, inicio: ata.inicio, fim: ata.fim,
        responsavel_nome: ata.responsavel?.nome || '', presencas: ata.presencas, itens, pendencias,
        tituloPendencias: 'Pendências desta reunião', somentePlano
      });
      if (!ok) toast('O navegador bloqueou a janela de impressão. Permita pop-ups para este site e tente de novo.', 'erro');
    }
    if (acao === 'excluir') {
      if (!window.confirm('Excluir esta ata definitivamente? Esta ação não pode ser desfeita.')) return;
      try {
        await dados.excluirAta(ata.id);
        toast('Ata excluída.');
        location.hash = '#/historico';
      } catch (erro) {
        toast(mensagemDe(erro), 'erro');
      }
    }
  });
}
