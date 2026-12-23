const MAPA_HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapa texto para uso seguro dentro de HTML (conteúdo e atributos). */
export function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => MAPA_HTML[c]);
}

export const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
export const $$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];

export function debounce(fn, ms = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/** <option> a partir de uma lista de [valor, rótulo]. */
export function opcoes(lista, selecionado = '', vazio = null) {
  const itens = vazio === null ? [] : [`<option value="">${esc(vazio)}</option>`];
  for (const [valor, texto] of lista) {
    itens.push(`<option value="${esc(valor)}"${String(valor) === String(selecionado ?? '') ? ' selected' : ''}>${esc(texto)}</option>`);
  }
  return itens.join('');
}

export function opcoesParticipantes(participantes, selecionado = '', vazio = '—') {
  return opcoes(participantes.map((p) => [p.id, p.nome]), selecionado, vazio);
}

let areaToasts;
export function toast(mensagem, tipo = 'ok') {
  if (!areaToasts) {
    areaToasts = document.createElement('div');
    areaToasts.className = 'toasts';
    areaToasts.setAttribute('aria-live', 'polite');
    document.body.appendChild(areaToasts);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${tipo}`;
  el.textContent = mensagem;
  areaToasts.appendChild(el);
  setTimeout(() => el.remove(), tipo === 'erro' ? 7000 : 3500);
}

export function mensagemDe(erro) {
  return (erro && erro.message) || 'Algo deu errado. Tente novamente.';
}

/** Abre uma janela modal. Retorna { corpo, fechar }. */
export function abrirModal({ titulo, html = '', largura = '720px', aoFechar }) {
  const fundo = document.createElement('div');
  fundo.className = 'modal-fundo';
  fundo.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(titulo)}" style="max-width:${esc(largura)}">
      <header class="modal-topo">
        <h3>${esc(titulo)}</h3>
        <button type="button" class="btn btn-fantasma" data-fechar aria-label="Fechar">Fechar</button>
      </header>
      <div class="modal-corpo">${html}</div>
    </div>`;
  document.body.appendChild(fundo);
  document.body.classList.add('modal-aberto');

  const aoTeclar = (e) => { if (e.key === 'Escape') fechar(); };
  function fechar() {
    document.removeEventListener('keydown', aoTeclar);
    fundo.remove();
    if (!document.querySelector('.modal-fundo')) document.body.classList.remove('modal-aberto');
    if (aoFechar) aoFechar();
  }
  fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('[data-fechar]').addEventListener('click', fechar);
  document.addEventListener('keydown', aoTeclar);

  return { corpo: fundo.querySelector('.modal-corpo'), fechar };
}

export function horaAgora() {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false
  }).format(new Date());
}

export function formatarNumero(valor) {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(Number(valor) || 0);
}
