import { esc, formatarNumero } from './dom.js';
import { formatarData, formatarHora } from './dates.js';
import { CATEGORIAS_CAUSA, CRITICIDADES, PRIORIDADES, STATUS_ACAO, STATUS_PENDENCIA, rotulo } from '../config.js';
import { ORDEM_CRITICIDADE } from './criticidade.js';

const ESTILO = `
  :root { --texto:#163042; --suave:#5f7282; --borda:#d8e1ea; --painel:#f7fafc; }
  * { box-sizing: border-box; }
  @page { size: A4 portrait; margin: 12mm; }
  body { margin: 0; color: var(--texto); font-family: Arial, Helvetica, sans-serif; font-size: 12px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 14px; margin: 18px 0 8px; }
  .topo { border-bottom: 2px solid var(--borda); padding-bottom: 10px; margin-bottom: 12px; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 8px; }
  .meta div { border: 1px solid var(--borda); background: var(--painel); border-radius: 6px; padding: 6px 8px; }
  .meta span { display: block; color: var(--suave); font-size: 10px; margin-bottom: 2px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { border: 1px solid var(--borda); padding: 5px 6px; text-align: left; vertical-align: top; word-break: break-word; }
  th { background: var(--painel); font-size: 11px; }
  .cliente { background: #163042; color: #fff; padding: 6px 8px; border-radius: 6px; font-weight: 700; margin: 12px 0 6px; break-after: avoid; }
  .item { border: 1px solid var(--borda); border-radius: 8px; padding: 8px; margin-bottom: 6px; break-inside: avoid; }
  .item-topo { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
  .selo { border: 1px solid rgba(22,48,66,.25); border-radius: 999px; padding: 2px 8px; font-size: 10px; font-weight: 700; white-space: nowrap; }
  .critico { background: #fce6e6; } .atencao { background: #fff6dc; } .normal { background: #edf8f2; }
  .grade { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .grade div { border: 1px solid var(--borda); background: rgba(255,255,255,.7); border-radius: 6px; padding: 5px 6px; }
  .grade span { display: block; color: var(--suave); font-size: 10px; }
  .largo { grid-column: 1 / -1; }
  .vazio { color: var(--suave); border: 1px solid var(--borda); border-radius: 6px; padding: 8px; }
  .nota { background: #eef5fb; border: 1px solid var(--borda); border-radius: 6px; padding: 6px 8px; margin: 8px 0; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`;

const campo = (rot, valor, largo = false) =>
  `<div${largo ? ' class="largo"' : ''}><span>${esc(rot)}</span><strong>${esc(valor || '-')}</strong></div>`;

function blocoItem(item) {
  return `
    <div class="item ${esc(item.criticidade)}">
      <div class="item-topo">
        <div><strong>${esc(item.op)}</strong> — ${esc(item.produto)}<br>${esc(item.descricao)}</div>
        <div><span class="selo">${esc(rotulo(CRITICIDADES, item.criticidade))}</span></div>
      </div>
      <div class="grade">
        ${campo('Entrega', formatarData(item.entrega))}
        ${campo('Saldo', formatarNumero(item.saldo))}
        ${campo('Responsável', item.responsavel_nome)}
        ${campo('Prazo', formatarData(item.prazo))}
        ${campo('Status da ação', rotulo(STATUS_ACAO, item.status_acao || ''))}
        ${campo('Antecipação do cliente', item.antecipacao_cliente ? 'Sim' : 'Não')}
        ${campo('Plano de ação', item.plano_acao, true)}
        ${item.observacoes ? campo('Observações', item.observacoes, true) : ''}
      </div>
    </div>`;
}

function blocoItens(itens) {
  if (!itens.length) return '<div class="vazio">Nenhum item para exibir.</div>';
  const porCliente = new Map();
  for (const item of itens) {
    const chave = item.cliente || 'Sem cliente';
    if (!porCliente.has(chave)) porCliente.set(chave, []);
    porCliente.get(chave).push(item);
  }
  return [...porCliente.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
    .map(([cliente, lista]) => {
      lista.sort((a, b) => (ORDEM_CRITICIDADE[a.criticidade] - ORDEM_CRITICIDADE[b.criticidade]) || a.op.localeCompare(b.op));
      return `<div class="cliente">${esc(cliente)}</div>${lista.map(blocoItem).join('')}`;
    })
    .join('');
}

function blocoPendencias(pendencias) {
  if (!pendencias.length) return '<div class="vazio">Nenhuma pendência.</div>';
  const linhas = pendencias.map((p) => `
    <tr>
      <td>${esc(rotulo(PRIORIDADES, p.prioridade))}</td>
      <td>${esc(p.op || '-')}</td>
      <td>${esc(rotulo(CATEGORIAS_CAUSA, p.causa_categoria))}${p.causa ? ': ' + esc(p.causa) : ''}</td>
      <td>${esc(p.acao)}</td>
      <td>${esc(p.responsavel_nome || '-')}</td>
      <td>${esc(formatarData(p.prazo))}${p.replanejamentos ? ` (replanejada ${esc(p.replanejamentos)}x)` : ''}</td>
      <td>${esc(rotulo(STATUS_PENDENCIA, p.status))}</td>
    </tr>`).join('');
  return `<table>
    <thead><tr><th style="width:9%">Prioridade</th><th style="width:12%">OP</th><th style="width:22%">Causa</th><th style="width:24%">Ação</th><th style="width:12%">Responsável</th><th style="width:12%">Prazo</th><th style="width:9%">Status</th></tr></thead>
    <tbody>${linhas}</tbody></table>`;
}

function blocoPresenca(presencas) {
  if (!presencas.length) return '<div class="vazio">Chamada não registrada.</div>';
  const linhas = presencas.map((p) => `
    <tr><td>${esc(p.nome)}</td><td>${esc(p.cargo || '-')}</td><td>${p.presente ? 'Presente' : 'Ausente'}</td><td>${esc(formatarHora(p.horario_chegada) || '-')}</td></tr>`).join('');
  return `<table><thead><tr><th>Participante</th><th>Cargo</th><th>Presença</th><th>Chegada</th></tr></thead><tbody>${linhas}</tbody></table>`;
}

/**
 * Monta o HTML do documento da ata.
 * snap: { assunto, data_reuniao, inicio, fim, responsavel_nome, presencas, itens, pendencias,
 *         tituloPendencias, somentePlano }
 */
export function montarDocumento(snap) {
  const presentes = (snap.presencas || []).filter((p) => p.presente).length;
  return `
    <div class="topo">
      <h1>${esc(snap.assunto || 'Ata de reunião de produção')}</h1>
      <div class="meta">
        <div><span>Data da reunião</span><strong>${esc(formatarData(snap.data_reuniao))}</strong></div>
        <div><span>Horário</span><strong>${esc([formatarHora(snap.inicio), formatarHora(snap.fim)].filter(Boolean).join(' às ') || '-')}</strong></div>
        <div><span>Responsável</span><strong>${esc(snap.responsavel_nome || '-')}</strong></div>
        <div><span>Presentes</span><strong>${presentes} de ${(snap.presencas || []).length}</strong></div>
      </div>
    </div>
    ${snap.somentePlano ? '<div class="nota">Esta versão lista apenas os itens que têm plano de ação.</div>' : ''}
    <h2>Presença</h2>
    ${blocoPresenca(snap.presencas || [])}
    <h2>Itens de produção</h2>
    ${blocoItens(snap.itens || [])}
    <h2>${esc(snap.tituloPendencias || 'Pendências')}</h2>
    ${blocoPendencias(snap.pendencias || [])}`;
}

function nomeDoArquivo(texto) {
  const base = String(texto || 'ata-reuniao').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
  return base || 'ata-reuniao';
}

/**
 * Abre a janela de impressão (o usuário escolhe "Salvar como PDF").
 * Precisa ser chamada direto de um clique, para o navegador não bloquear a janela.
 * Retorna false se a janela foi bloqueada.
 */
export function imprimirAta(snap) {
  const janela = window.open('', '_blank', 'width=1100,height=900');
  if (!janela) return false;

  const titulo = nomeDoArquivo(`ata-${snap.data_reuniao || ''}-${snap.assunto || ''}`);
  janela.document.open();
  janela.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>${esc(titulo)}</title><style>${ESTILO}</style></head><body>${montarDocumento(snap)}</body></html>`);
  janela.document.close();
  janela.focus();
  setTimeout(() => janela.print(), 400);
  return true;
}
