import { esc, opcoes, opcoesParticipantes, abrirModal, toast, mensagemDe, formatarNumero, horaAgora, $ } from '../lib/dom.js';
import { CRITICIDADES, STATUS_ACAO, rotulo } from '../config.js';
import { hoje, formatarData, formatarDataHora } from '../lib/dates.js';
import { classificar, ORDEM_CRITICIDADE } from '../lib/criticidade.js';
import { lerPlanilha, NOMES_COLUNAS } from '../lib/excel.js';
import { imprimirAta } from '../lib/exportar.js';
import * as dados from '../services/dados.js';
import * as pend from '../services/pendencias.js';
import { abrirDetalhe, abrirFormNova, ordenar, seloSituacao, seloPrioridade, textoPrazo } from './pendencias.js';

// O estado fica fora da função de montagem: ao navegar para outra tela e voltar,
// a reunião em andamento continua como estava.
const estado = {
  ops: [],
  importacao: null,
  abertas: [],
  reuniao: reuniaoVazia(),
  presencas: {},
  revisoes: {},
  novas: [],
  filtros: { cliente: '', criticidade: '', modo: 'todos', busca: '', entrega: '', ocultarSemSaldo: true },
  expandidos: new Set(),
  apenasComPlano: true,
  sujo: false,
  salvandoAta: false
};

let ctx;
let raiz;
let pendentes = 0;
let falhouSalvar = false;
const fila = new Map();

function reuniaoVazia() {
  return { assunto: '', data_reuniao: hoje(), inicio: '', fim: '', responsavel_id: '' };
}

export function temAlteracoes() {
  return estado.sujo;
}

// ---------- Dados derivados ----------

function itens() {
  return estado.ops.map((o) => ({
    ...o,
    crit: classificar(
      { saldo: o.saldo, entrega: o.entrega, antecipacao_cliente: o.acao.antecipacao_cliente },
      estado.reuniao.data_reuniao
    )
  }));
}

function filtrados(todos) {
  const f = estado.filtros;
  const busca = f.busca.trim().toLowerCase();
  return todos
    .filter((i) => {
      if (f.cliente && i.cliente !== f.cliente) return false;
      if (f.criticidade && i.crit.nivel !== f.criticidade) return false;
      if (f.modo === 'criticos' && i.crit.nivel !== 'critico') return false;
      if (f.entrega && i.entrega !== f.entrega) return false;
      if (f.ocultarSemSaldo && i.crit.semSaldo && !i.acao.plano_acao.trim()) return false;
      if (busca && !`${i.op} ${i.cliente} ${i.produto} ${i.descricao}`.toLowerCase().includes(busca)) return false;
      return true;
    })
    .sort((a, b) =>
      (ORDEM_CRITICIDADE[a.crit.nivel] - ORDEM_CRITICIDADE[b.crit.nivel]) ||
      String(a.entrega || '9999').localeCompare(String(b.entrega || '9999')) ||
      a.op.localeCompare(b.op)
    );
}

function nomeParticipante(id) {
  return ctx.todosParticipantes.find((p) => p.id === id)?.nome || '';
}

/** Itens que entram na ata (e no PDF). */
function itensDaAta(somentePlano) {
  return itens()
    .filter((i) => {
      const temPlano = i.acao.plano_acao.trim() !== '';
      if (somentePlano) return temPlano;
      return temPlano || (!i.crit.semSaldo && i.crit.nivel !== 'normal');
    })
    .map((i) => ({
      op: i.op,
      cliente: i.cliente,
      produto: i.produto,
      descricao: i.descricao,
      criticidade: i.crit.nivel,
      entrega: i.entrega || '',
      saldo: i.saldo,
      plano_acao: i.acao.plano_acao.trim(),
      responsavel_nome: nomeParticipante(i.acao.responsavel_id),
      prazo: i.acao.prazo || '',
      status_acao: i.acao.status_acao || '',
      observacoes: (i.acao.observacoes || '').trim(),
      antecipacao_cliente: i.acao.antecipacao_cliente
    }));
}

function presencasDaAta() {
  return ctx.participantes.map((p) => ({
    participante_id: p.id,
    nome: p.nome,
    cargo: p.cargo,
    presente: Boolean(estado.presencas[p.id]?.presente),
    horario_chegada: estado.presencas[p.id]?.presente ? estado.presencas[p.id]?.horario || '' : ''
  }));
}

// ---------- Carregamento ----------

async function carregarDados() {
  const [ops, importacao, abertas] = await Promise.all([dados.listarOpsAtivas(), dados.ultimaImportacao(), pend.listarAbertas()]);
  estado.ops = ops;
  estado.importacao = importacao;
  estado.abertas = abertas;
}

export async function montar(container, contexto) {
  ctx = contexto;
  container.innerHTML = '<p class="carregando">Carregando…</p>';
  try {
    await carregarDados();
  } catch (erro) {
    container.innerHTML = `<div class="painel erro">${esc(mensagemDe(erro))}</div>`;
    return;
  }

  raiz = document.createElement('div');
  container.replaceChildren(raiz);
  raiz.innerHTML = `
    <div class="grade-2">
      <div class="painel" id="p-importacao"></div>
      <div class="painel" id="p-reuniao"></div>
    </div>
    <div class="painel" id="p-chamada"></div>
    <div class="painel" id="p-pendencias"></div>
    <div class="painel" id="p-filtros"></div>
    <div class="painel">
      <div class="painel-topo"><div><p class="sobretitulo">Edição ao vivo</p><h3>Itens de produção</h3></div>
        <span class="suave" id="estado-salvamento" aria-live="polite"></span></div>
      <div class="cartoes" id="p-resumo"></div>
      <div class="tabela-rolagem tabela-alta" id="p-tabela"></div>
    </div>
    <div class="barra-fixa">
      <label class="marcar"><input type="checkbox" data-geral="apenasComPlano"${estado.apenasComPlano ? ' checked' : ''}> PDF apenas com itens que tenham plano de ação</label>
      <button type="button" class="btn btn-secundario" data-acao="exportar">Exportar PDF</button>
      <button type="button" class="btn btn-primario" data-acao="salvar-ata"${ctx.editor ? '' : ' disabled'}>Salvar ata</button>
    </div>`;

  desenharTudo();
  ligarEventos();
  mostrarSalvamento();
}

// ---------- Desenho ----------

function desenharTudo() {
  desenharImportacao();
  desenharReuniao();
  desenharChamada();
  desenharPendencias();
  desenharFiltros();
  desenharResumoETabela();
}

function desenharImportacao() {
  const imp = estado.importacao;
  $('#p-importacao', raiz).innerHTML = `
    <div class="painel-topo"><div><p class="sobretitulo">Entrada</p><h3>Planilha de produção</h3></div></div>
    ${ctx.editor
      ? `<label class="zona-upload" for="arquivo-planilha">
           <input id="arquivo-planilha" type="file" accept=".xlsx" hidden>
           <strong>Selecione um arquivo Excel (.xlsx)</strong>
           <span>A leitura acontece no seu navegador. Os planos de ação já cadastrados das OPs são mantidos.</span>
         </label>`
      : '<p class="suave">Seu perfil é somente de consulta: a importação da planilha fica com os editores.</p>'}
    <div class="meta-caixas">
      <div><span>Última importação</span><strong>${imp ? `${esc(imp.arquivo)} · ${esc(formatarDataHora(imp.importado_em))}` : 'Nenhuma ainda'}</strong></div>
      <div><span>OPs na lista</span><strong>${estado.ops.length}</strong></div>
    </div>`;
}

function desenharReuniao() {
  const r = estado.reuniao;
  const dis = ctx.editor ? '' : ' disabled';
  $('#p-reuniao', raiz).innerHTML = `
    <div class="painel-topo"><div><p class="sobretitulo">Reunião</p><h3>Dados gerais da ata</h3></div></div>
    <div class="form-grade">
      <label class="largo">Assunto<input type="text" data-r="assunto" value="${esc(r.assunto)}" placeholder="Ex.: Reunião diária da produção"${dis}></label>
      <label>Data da reunião<input type="date" data-r="data_reuniao" value="${esc(r.data_reuniao)}"${dis}></label>
      <label>Responsável geral<select data-r="responsavel_id"${dis}>${opcoesParticipantes(ctx.participantes, r.responsavel_id)}</select></label>
      <label>Início<input type="time" data-r="inicio" value="${esc(r.inicio)}"${dis}></label>
      <label>Fim<input type="time" data-r="fim" value="${esc(r.fim)}"${dis}></label>
    </div>`;
}

function desenharChamada() {
  const dis = ctx.editor ? '' : ' disabled';
  const presentes = ctx.participantes.filter((p) => estado.presencas[p.id]?.presente).length;
  $('#p-chamada', raiz).innerHTML = `
    <div class="painel-topo"><div><p class="sobretitulo">Presença</p><h3>Chamada da reunião</h3></div>
      <span class="suave">${presentes} de ${ctx.participantes.length} presentes</span></div>
    ${ctx.participantes.length ? `
    <div class="tabela-rolagem"><table class="tabela" aria-label="Chamada">
      <thead><tr><th>Participante</th><th>Cargo</th><th>Presente</th><th>Chegada</th></tr></thead>
      <tbody>${ctx.participantes.map((p) => {
        const e = estado.presencas[p.id] || {};
        return `<tr data-pid="${esc(p.id)}"><td>${esc(p.nome)}</td><td>${esc(p.cargo || '-')}</td>
          <td><input type="checkbox" data-p="presente" aria-label="Presente: ${esc(p.nome)}"${e.presente ? ' checked' : ''}${dis}></td>
          <td><input type="time" data-p="horario" aria-label="Chegada: ${esc(p.nome)}" value="${esc(e.horario || '')}"${e.presente ? '' : ' disabled'}${dis}></td></tr>`;
      }).join('')}</tbody></table></div>`
      : '<p class="vazio">Nenhum participante cadastrado ainda.</p>'}
    ${ctx.editor ? `<div class="linha-form">
      <label>Novo participante<input type="text" id="novo-nome" placeholder="Nome"></label>
      <label>Cargo<input type="text" id="novo-cargo" placeholder="Ex.: PCP, Gerente, Comercial"></label>
      <button type="button" class="btn btn-secundario" data-acao="add-participante">Adicionar participante</button></div>` : ''}`;
}

function atualizarContadorChamada() {
  const presentes = ctx.participantes.filter((p) => estado.presencas[p.id]?.presente).length;
  const el = $('#p-chamada .painel-topo .suave', raiz);
  if (el) el.textContent = `${presentes} de ${ctx.participantes.length} presentes`;
}

const ROTULO_REVISAO = { revisada: 'Revisada', atualizada: 'Atualizada', concluida: 'Concluída' };

function desenharPendencias() {
  const lista = ordenar(estado.abertas);
  const revisadas = lista.filter((p) => estado.revisoes[p.id]).length;
  $('#p-pendencias', raiz).innerHTML = `
    <div class="painel-topo"><div><p class="sobretitulo">Revisão</p><h3>Pendências em aberto</h3></div>
      <div class="acoes">
        <span class="suave">${revisadas} de ${lista.length} revisadas</span>
        ${ctx.editor && lista.length ? '<button type="button" class="btn btn-fantasma" data-acao="revisar-todas">Marcar todas como revisadas</button>' : ''}
        ${ctx.editor ? '<button type="button" class="btn btn-secundario" data-acao="nova-pendencia">Nova pendência</button>' : ''}
      </div></div>
    ${lista.length ? `<div class="tabela-rolagem"><table class="tabela" aria-label="Pendências em aberto">
      <thead><tr><th>Prioridade</th><th>OP</th><th>Ação</th><th>Responsável</th><th>Prazo</th><th>Situação</th><th>Nesta reunião</th><th></th></tr></thead>
      <tbody>${lista.map((p) => `
        <tr class="${p.situacao_prazo === 'vencida' ? 'linha-atraso' : ''}" data-id="${esc(p.id)}">
          <td>${seloPrioridade(p)}</td><td class="mono">${esc(p.op || '-')}</td>
          <td>${esc(p.acao)}</td><td>${esc(p.responsavel_nome || '-')}</td>
          <td>${textoPrazo(p)}</td><td>${seloSituacao(p)}</td>
          <td>${estado.revisoes[p.id] ? `<span class="selo selo-ok">${esc(ROTULO_REVISAO[estado.revisoes[p.id]])}</span>` : '<span class="suave">Pendente de revisão</span>'}</td>
          <td class="acoes">${ctx.editor ? `<button type="button" class="btn btn-fantasma" data-acao="revisar" data-id="${esc(p.id)}">${estado.revisoes[p.id] ? 'Desfazer' : 'Revisada'}</button>` : ''}
            <button type="button" class="btn btn-fantasma" data-acao="abrir-pend" data-id="${esc(p.id)}">${ctx.editor ? 'Atualizar' : 'Ver'}</button></td>
        </tr>`).join('')}</tbody></table></div>`
      : '<p class="vazio">Nenhuma pendência em aberto.</p>'}`;
}

function desenharFiltros() {
  const f = estado.filtros;
  const clientes = [...new Set(estado.ops.map((o) => o.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  $('#p-filtros', raiz).innerHTML = `
    <div class="painel-topo"><div><p class="sobretitulo">Controle</p><h3>Filtros</h3></div></div>
    <div class="filtros">
      <label>Cliente<select data-f="cliente">${opcoes(clientes.map((c) => [c, c]), f.cliente, 'Todos')}</select></label>
      <label>Criticidade<select data-f="criticidade">${opcoes(CRITICIDADES, f.criticidade, 'Todas')}</select></label>
      <label>Modo<select data-f="modo">${opcoes([['todos', 'Todos os registros'], ['criticos', 'Apenas críticos']], f.modo)}</select></label>
      <label>Busca<input type="search" data-f="busca" placeholder="OP, produto ou descrição" value="${esc(f.busca)}"></label>
      <label>Entrega<input type="date" data-f="entrega" value="${esc(f.entrega)}"></label>
      <label class="marcar"><input type="checkbox" data-f="ocultarSemSaldo"${f.ocultarSemSaldo ? ' checked' : ''}> Ocultar itens sem saldo</label>
      <div><button type="button" class="btn btn-fantasma" data-acao="limpar-filtros">Limpar filtros</button></div>
    </div>`;
}

function linhaItem(i, dis) {
  const a = i.acao;
  const aberto = estado.expandidos.has(i.op);
  const principal = `
    <tr class="crit-${i.crit.nivel}" data-op="${esc(i.op)}">
      <td>${esc(i.cliente || '-')}</td>
      <td class="mono">${esc(i.op)}</td>
      <td>${esc(i.produto || '-')}</td>
      <td>${esc(i.descricao || '-')}</td>
      <td>${esc(formatarData(i.entrega))}</td>
      <td class="num">${esc(formatarNumero(i.saldo))}</td>
      <td><span class="selo selo-${i.crit.nivel === 'critico' ? 'critico' : i.crit.nivel === 'atencao' ? 'atencao' : 'normal'}">${esc(rotulo(CRITICIDADES, i.crit.nivel))}</span>${i.crit.semSaldo ? '<br><span class="suave">sem saldo</span>' : ''}</td>
      <td><textarea data-campo="plano_acao" rows="2" aria-label="Plano de ação ${esc(i.op)}"${dis}>${esc(a.plano_acao)}</textarea></td>
      <td><select data-campo="responsavel_id" aria-label="Responsável ${esc(i.op)}"${dis}>${opcoesParticipantes(ctx.participantes.some((p) => p.id === a.responsavel_id) || !a.responsavel_id ? ctx.participantes : [...ctx.participantes, { id: a.responsavel_id, nome: `${nomeParticipante(a.responsavel_id)} (inativo)` }], a.responsavel_id)}</select></td>
      <td><input type="date" data-campo="prazo" value="${esc(a.prazo || '')}" aria-label="Prazo ${esc(i.op)}"${dis}></td>
      <td><select data-campo="status_acao" aria-label="Status ${esc(i.op)}"${dis}>${opcoes(STATUS_ACAO, a.status_acao)}</select></td>
      <td><button type="button" class="btn btn-fantasma" data-acao="expandir" data-op="${esc(i.op)}" aria-expanded="${aberto}">${aberto ? 'Fechar' : 'Detalhes'}</button></td>
    </tr>`;
  if (!aberto) return principal;
  return principal + `
    <tr class="linha-detalhe" data-op="${esc(i.op)}"><td colspan="12">
      <div class="form-grade">
        <label>Planejado<input type="text" value="${esc(formatarNumero(i.planejado))}" readonly></label>
        <label>Realizado<input type="text" value="${esc(formatarNumero(i.realizado))}" readonly></label>
        <label>% concluído<input type="text" value="${esc(formatarNumero(i.percentual))}%" readonly></label>
        <label>Lead<input type="text" value="${esc(i.lead || '-')}" readonly></label>
        <label class="largo">Setores / operações restantes<input type="text" value="${esc(i.setores || '-')}" readonly></label>
        <label class="largo">Observações<textarea data-campo="observacoes" rows="2"${dis}>${esc(a.observacoes)}</textarea></label>
        <label class="marcar"><input type="checkbox" data-campo="antecipacao_cliente"${a.antecipacao_cliente ? ' checked' : ''}${dis}> Cliente pediu antecipação (vira crítico)</label>
        <label class="largo">Detalhes da antecipação<textarea data-campo="detalhes_antecipacao" rows="2"${a.antecipacao_cliente ? '' : ' disabled'}${dis}>${esc(a.detalhes_antecipacao)}</textarea></label>
        <label>Data solicitada pelo cliente<input type="date" data-campo="data_solicitada_cliente" value="${esc(a.data_solicitada_cliente || '')}"${dis}></label>
        <label>Quantidade replanejada<input type="text" inputmode="decimal" data-campo="replanejado_quantidade" value="${esc(a.replanejado_quantidade ?? '')}"${dis}></label>
        <label>Novo prazo replanejado<input type="date" data-campo="prazo_replanejado" value="${esc(a.prazo_replanejado || '')}"${dis}></label>
      </div></td></tr>`;
}

function desenharResumoETabela() {
  const todos = itens();
  const lista = filtrados(todos);
  const dis = ctx.editor ? '' : ' disabled';
  const conta = (nivel) => lista.filter((i) => i.crit.nivel === nivel && !i.crit.semSaldo).length;

  $('#p-resumo', raiz).innerHTML = [
    ['Itens na lista', lista.length, ''],
    ['Críticos', conta('critico'), 'critico'],
    ['Atenção', conta('atencao'), 'atencao'],
    ['Normais', conta('normal'), ''],
    ['Com plano de ação', lista.filter((i) => i.acao.plano_acao.trim()).length, 'ok']
  ].map(([t, v, c]) => `<div class="cartao ${c}"><span>${esc(t)}</span><strong>${esc(v)}</strong></div>`).join('');

  $('#p-tabela', raiz).innerHTML = lista.length ? `
    <table class="tabela tabela-itens" aria-label="Itens de produção">
      <thead><tr><th>Cliente</th><th>OP</th><th>Produto</th><th>Descrição</th><th>Entrega</th><th>Saldo</th><th>Criticidade</th><th>Plano de ação</th><th>Responsável</th><th>Prazo</th><th>Status</th><th><span class="so-leitor">Detalhes</span></th></tr></thead>
      <tbody>${lista.map((i) => linhaItem(i, dis)).join('')}</tbody>
    </table>`
    : `<p class="vazio">${estado.ops.length ? 'Nenhum item encontrado para os filtros atuais.' : 'Importe uma planilha para começar.'}</p>`;
}

// ---------- Salvamento dos planos de ação (automático, por OP) ----------

function mostrarSalvamento() {
  const el = $('#estado-salvamento', raiz);
  if (!el) return;
  el.textContent = pendentes > 0 ? 'Salvando…' : falhouSalvar ? 'Erro ao salvar — confira a conexão e edite o campo de novo' : 'Alterações salvas';
  el.classList.toggle('texto-erro', falhouSalvar && pendentes === 0);
}

function persistir(op) {
  const item = estado.ops.find((o) => o.op === op);
  if (!item) return;
  const copia = { ...item.acao };
  pendentes += 1;
  mostrarSalvamento();
  const anterior = fila.get(op) || Promise.resolve();
  const atual = anterior
    .then(() => dados.salvarAcao(op, copia))
    .then(() => { falhouSalvar = false; })
    .catch((erro) => { falhouSalvar = true; toast(`Não foi possível salvar ${op}: ${mensagemDe(erro)}`, 'erro'); })
    .finally(() => { pendentes -= 1; mostrarSalvamento(); });
  fila.set(op, atual);
}

const CAMPOS_DATA = ['prazo', 'data_solicitada_cliente', 'prazo_replanejado'];

function aoEditarAcao(op, campo, valor) {
  const item = estado.ops.find((o) => o.op === op);
  if (!item) return;
  const a = item.acao;
  if (campo === 'antecipacao_cliente') a[campo] = Boolean(valor);
  else if (CAMPOS_DATA.includes(campo) || campo === 'responsavel_id') a[campo] = valor || null;
  else if (campo === 'replanejado_quantidade') {
    const numero = Number(String(valor).replace(',', '.'));
    a[campo] = valor === '' || !Number.isFinite(numero) ? null : numero;
  } else a[campo] = valor;
  persistir(op);
  if (campo === 'antecipacao_cliente') desenharResumoETabela();
}

// ---------- Importação da planilha ----------

async function aoEscolherPlanilha(entrada) {
  const arquivo = entrada.files[0];
  if (!arquivo) return;
  try {
    const leitura = await lerPlanilha(arquivo);
    abrirPrevia(arquivo.name, leitura);
  } catch (erro) {
    toast(mensagemDe(erro), 'erro');
  } finally {
    entrada.value = '';
  }
}

function abrirPrevia(nomeArquivo, leitura) {
  const { registros, ignoradas, duplicadas, mapeamento, semColunas, linhaCabecalho } = leitura;
  const naPlanilha = new Set(registros.map((r) => r.op));
  const sairao = estado.ops.filter((o) => !naPlanilha.has(o.op)).length;

  const modal = abrirModal({
    titulo: 'Conferir importação',
    largura: '860px',
    html: `
      <p><strong>${registros.length}</strong> OP(s) válidas em <strong>${esc(nomeArquivo)}</strong> (cabeçalho na linha ${esc(linhaCabecalho)}).</p>
      ${sairao ? `<p class="aviso">${sairao} OP(s) da lista atual não vieram nesta planilha e sairão da lista (continuam no histórico das atas).</p>` : ''}
      ${duplicadas.length ? `<p class="aviso">OP repetida na planilha (vale a última linha): ${esc(duplicadas.join(', '))}.</p>` : ''}
      ${ignoradas.length ? `<details><summary>${ignoradas.length} linha(s) ignorada(s)</summary><ul>${ignoradas.slice(0, 15).map((i) => `<li>Linha ${esc(i.linha)}: “${esc(i.op || 'vazio')}” — ${esc(i.motivo)}</li>`).join('')}${ignoradas.length > 15 ? `<li>… e mais ${ignoradas.length - 15}.</li>` : ''}</ul></details>` : ''}
      <details open><summary>Colunas entendidas</summary>
        <table class="tabela"><thead><tr><th>No sistema</th><th>Na sua planilha</th></tr></thead>
        <tbody>${Object.entries(mapeamento).map(([chave, texto]) => `<tr><td>${esc(NOMES_COLUNAS[chave])}</td><td>${esc(texto)}</td></tr>`).join('')}</tbody></table>
        ${semColunas.length ? `<p class="suave">Colunas opcionais não encontradas: ${esc(semColunas.map((c) => NOMES_COLUNAS[c]).join(', '))}.</p>` : ''}
      </details>
      <div class="acoes">
        <button type="button" class="btn btn-primario" data-confirmar${registros.length ? '' : ' disabled'}>Importar ${registros.length} OP(s)</button>
        <button type="button" class="btn btn-fantasma" data-cancelar>Cancelar</button>
      </div>`
  });

  $('[data-cancelar]', modal.corpo).addEventListener('click', modal.fechar);
  $('[data-confirmar]', modal.corpo).addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Importando…';
    try {
      const r = await dados.importarOps(nomeArquivo, registros);
      toast(`Importação concluída: ${r.novas} nova(s), ${r.atualizadas} atualizada(s)${r.ausentes ? `, ${r.ausentes} fora da lista` : ''}.`);
      modal.fechar();
      await carregarDados();
      if (raiz.isConnected) desenharTudo();
    } catch (erro) {
      toast(mensagemDe(erro), 'erro');
      e.target.disabled = false;
      e.target.textContent = `Importar ${registros.length} OP(s)`;
    }
  });
}

// ---------- Ata: salvar e exportar ----------

async function salvarAta(botao) {
  if (estado.salvandoAta) return;
  if (!estado.ops.length) return toast('Importe uma planilha antes de salvar a ata.', 'erro');
  if (!estado.reuniao.data_reuniao) return toast('Informe a data da reunião.', 'erro');

  estado.salvandoAta = true;
  botao.disabled = true;
  botao.textContent = 'Salvando…';
  try {
    await Promise.all([...fila.values()]);
    const r = estado.reuniao;
    const id = await dados.salvarAta({
      ata: { ...r, observacoes: '' },
      presencas: presencasDaAta().map(({ participante_id, presente, horario_chegada }) => ({ participante_id, presente, horario_chegada })),
      itens: itensDaAta(false),
      revisoes: Object.entries(estado.revisoes).map(([pendencia_id, resultado]) => ({ pendencia_id, resultado })),
      pendenciasNovas: estado.novas
    });
    toast('Ata salva no histórico.');
    estado.reuniao = reuniaoVazia();
    estado.presencas = {};
    estado.revisoes = {};
    estado.novas = [];
    estado.sujo = false;
    location.hash = `#/historico/${id}`;
  } catch (erro) {
    toast(mensagemDe(erro), 'erro');
  } finally {
    estado.salvandoAta = false;
    botao.disabled = false;
    botao.textContent = 'Salvar ata';
  }
}

function exportarAtual() {
  const lista = itensDaAta(estado.apenasComPlano);
  if (!lista.length) {
    return toast(estado.apenasComPlano
      ? 'Nenhum item tem plano de ação ainda. Desmarque a opção do PDF para exportar os itens críticos e de atenção.'
      : 'Não há itens para exportar.', 'erro');
  }
  const r = estado.reuniao;
  const ok = imprimirAta({
    assunto: r.assunto,
    data_reuniao: r.data_reuniao,
    inicio: r.inicio,
    fim: r.fim,
    responsavel_nome: nomeParticipante(r.responsavel_id),
    presencas: presencasDaAta(),
    itens: lista,
    pendencias: ordenar(estado.abertas),
    tituloPendencias: 'Pendências em aberto',
    somentePlano: estado.apenasComPlano
  });
  if (!ok) toast('O navegador bloqueou a janela de impressão. Permita pop-ups para este site e tente de novo.', 'erro');
}

// ---------- Eventos ----------

async function recarregarAbertas() {
  estado.abertas = await pend.listarAbertas();
  if (raiz.isConnected) desenharPendencias();
}

function ligarEventos() {
  raiz.addEventListener('click', async (e) => {
    const alvo = e.target.closest('[data-acao]');
    if (!alvo) return;
    const acao = alvo.dataset.acao;

    if (acao === 'salvar-ata') return salvarAta(alvo);
    if (acao === 'exportar') return exportarAtual();

    if (acao === 'expandir') {
      const op = alvo.dataset.op;
      if (estado.expandidos.has(op)) estado.expandidos.delete(op);
      else estado.expandidos.add(op);
      return desenharResumoETabela();
    }

    if (acao === 'limpar-filtros') {
      estado.filtros = { cliente: '', criticidade: '', modo: 'todos', busca: '', entrega: '', ocultarSemSaldo: true };
      desenharFiltros();
      return desenharResumoETabela();
    }

    if (acao === 'add-participante') {
      const nome = $('#novo-nome', raiz).value.trim();
      const cargo = $('#novo-cargo', raiz).value.trim();
      if (!nome) return toast('Informe o nome do participante.', 'erro');
      try {
        await ctx.salvarParticipante({ nome, cargo, ativo: true });
        desenharReuniao();
        desenharChamada();
        desenharResumoETabela();
      } catch (erro) {
        toast(mensagemDe(erro), 'erro');
      }
      return;
    }

    if (acao === 'revisar') {
      const id = alvo.dataset.id;
      if (estado.revisoes[id]) delete estado.revisoes[id];
      else estado.revisoes[id] = 'revisada';
      estado.sujo = true;
      return desenharPendencias();
    }

    if (acao === 'revisar-todas') {
      for (const p of estado.abertas) if (!estado.revisoes[p.id]) estado.revisoes[p.id] = 'revisada';
      estado.sujo = true;
      return desenharPendencias();
    }

    if (acao === 'abrir-pend') {
      const p = estado.abertas.find((x) => x.id === alvo.dataset.id);
      if (!p) return;
      return abrirDetalhe(p, ctx, async (tipo) => {
        if (tipo === 'concluida') estado.revisoes[p.id] = 'concluida';
        else if (estado.revisoes[p.id] !== 'concluida') estado.revisoes[p.id] = 'atualizada';
        estado.sujo = true;
        await recarregarAbertas();
      });
    }

    if (acao === 'nova-pendencia') {
      return abrirFormNova(ctx, async (criada) => {
        estado.novas.push(criada.id);
        estado.sujo = true;
        await recarregarAbertas();
      });
    }
  });

  raiz.addEventListener('change', (e) => {
    const el = e.target;

    if (el.id === 'arquivo-planilha') return aoEscolherPlanilha(el);

    if (el.dataset.geral === 'apenasComPlano') { estado.apenasComPlano = el.checked; return; }

    if (el.dataset.r) {
      estado.reuniao[el.dataset.r] = el.value;
      estado.sujo = true;
      if (el.dataset.r === 'data_reuniao') desenharResumoETabela();
      return;
    }

    if (el.dataset.p) {
      const id = el.closest('tr').dataset.pid;
      const atual = estado.presencas[id] || {};
      if (el.dataset.p === 'presente') {
        estado.presencas[id] = { presente: el.checked, horario: el.checked ? atual.horario || horaAgora() : '' };
        // Atualiza só a linha (sem redesenhar a tabela) para o teclado não perder o foco.
        const hora = $('[data-p="horario"]', el.closest('tr'));
        hora.value = estado.presencas[id].horario;
        hora.disabled = !el.checked || !ctx.editor;
        atualizarContadorChamada();
      } else {
        estado.presencas[id] = { ...atual, horario: el.value };
      }
      estado.sujo = true;
      return;
    }

    if (el.dataset.f) {
      estado.filtros[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
      return desenharResumoETabela();
    }

    if (el.dataset.campo) {
      const op = el.closest('tr')?.dataset.op;
      if (op) aoEditarAcao(op, el.dataset.campo, el.type === 'checkbox' ? el.checked : el.value);
    }
  });

  raiz.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.f === 'busca') {
      estado.filtros.busca = el.value;
      desenharResumoETabela();
    } else if (el.dataset.r === 'assunto') {
      estado.reuniao.assunto = el.value;
      estado.sujo = true;
    }
  });
}
