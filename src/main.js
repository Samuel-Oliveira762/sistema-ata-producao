import './styles.css';
import { configurado, supabase } from './services/supabase.js';
import * as auth from './services/auth.js';
import * as dados from './services/dados.js';
import { esc, toast, mensagemDe } from './lib/dom.js';
import { PAPEIS, rotulo } from './config.js';
import { mostrarLogin, mostrarAguardando, mostrarConfiguracao } from './views/login.js';
import * as vAta from './views/ata.js';
import * as vPendencias from './views/pendencias.js';
import * as vHistorico from './views/historico.js';
import * as vEquipe from './views/equipe.js';

const app = document.getElementById('app');

// ---------- Tema ----------

function aplicarTema(tema) {
  document.documentElement.dataset.tema = tema;
  try { localStorage.setItem('tema', tema); } catch { /* sem armazenamento: tudo bem */ }
}

function temaInicial() {
  try {
    const salvo = localStorage.getItem('tema');
    if (salvo === 'claro' || salvo === 'escuro') return salvo;
  } catch { /* ignora */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
}

// ---------- Inicialização ----------

async function iniciar() {
  aplicarTema(temaInicial());

  if (!configurado) return mostrarConfiguracao(app);

  try {
    const sessao = await auth.sessaoAtual();
    if (!sessao) return mostrarLogin(app, iniciar);

    const perfil = await auth.carregarPerfil();
    if (!perfil || !perfil.ativo) return mostrarAguardando(app, perfil, sair);

    await montarAplicacao(perfil);
  } catch (erro) {
    app.innerHTML = `<main class="centro"><div class="painel login erro"><h1>Não foi possível iniciar</h1><p>${esc(mensagemDe(erro))}</p>
      <button type="button" class="btn btn-secundario" id="tentar-de-novo">Tentar de novo</button></div></main>`;
    document.getElementById('tentar-de-novo').addEventListener('click', iniciar);
  }
}

async function sair() {
  await auth.sair();
  location.hash = '';
  iniciar();
}

// ---------- Aplicação ----------

const ROTAS = [
  ['ata', 'Nova ata', vAta],
  ['pendencias', 'Pendências', vPendencias],
  ['historico', 'Histórico', vHistorico],
  ['equipe', 'Equipe', vEquipe]
];

async function montarAplicacao(perfil) {
  const ctx = {
    perfil,
    editor: auth.podeEditar(perfil),
    admin: auth.ehAdmin(perfil),
    participantes: [],
    todosParticipantes: [],
    async recarregarParticipantes() {
      ctx.todosParticipantes = await dados.listarParticipantes({ incluirInativos: true });
      ctx.participantes = ctx.todosParticipantes.filter((p) => p.ativo);
    },
    async salvarParticipante(campos) {
      const salvo = await dados.salvarParticipante(campos);
      await ctx.recarregarParticipantes();
      return salvo;
    }
  };
  await ctx.recarregarParticipantes();

  app.innerHTML = `
    <header class="topo-app">
      <div class="marca"><span class="sobretitulo">Gestão local</span><strong>Atas de produção</strong></div>
      <nav aria-label="Principal">${ROTAS.map(([rota, nome]) => `<a href="#/${rota}" data-rota="${rota}">${esc(nome)}</a>`).join('')}</nav>
      <div class="usuario">
        <span class="suave">${esc(perfil.nome || perfil.email)} · ${esc(rotulo(PAPEIS, perfil.papel))}</span>
        <button type="button" class="btn btn-fantasma" id="alternar-tema"></button>
        <button type="button" class="btn btn-fantasma" id="sair">Sair</button>
      </div>
    </header>
    <main id="conteudo" tabindex="-1"></main>`;

  const botaoTema = document.getElementById('alternar-tema');
  const rotuloTema = () => { botaoTema.textContent = document.documentElement.dataset.tema === 'escuro' ? 'Modo claro' : 'Modo escuro'; };
  rotuloTema();
  botaoTema.addEventListener('click', () => {
    aplicarTema(document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro');
    rotuloTema();
  });
  document.getElementById('sair').addEventListener('click', sair);

  const conteudo = document.getElementById('conteudo');

  function rotear() {
    const [, rota = 'ata', parametro] = location.hash.split('/');
    const alvo = ROTAS.find(([nome]) => nome === rota) || ROTAS[0];
    document.querySelectorAll('nav a').forEach((a) => {
      if (a.dataset.rota === alvo[0]) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    // Cada navegação ganha um contêiner novo: uma tela lenta que termina depois não escreve por cima da atual.
    const pagina = document.createElement('div');
    conteudo.replaceChildren(pagina);
    window.scrollTo(0, 0);
    Promise.resolve(alvo[2].montar(pagina, ctx, parametro)).catch((erro) => {
      toast(mensagemDe(erro), 'erro');
    });
  }

  window.addEventListener('hashchange', rotear);
  rotear();
}

window.addEventListener('beforeunload', (e) => {
  if (vAta.temAlteracoes()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

if (configurado) {
  supabase.auth.onAuthStateChange((evento) => {
    if (evento === 'SIGNED_OUT') iniciar();
  });
}

iniciar();
