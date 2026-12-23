import { esc, toast, mensagemDe, $ } from '../lib/dom.js';
import * as auth from '../services/auth.js';

export function mostrarLogin(app, aoEntrar) {
  app.innerHTML = `
    <main class="centro">
      <form class="painel login" autocomplete="on">
        <p class="sobretitulo">Gestão de produção</p>
        <h1>Atas de reunião</h1>
        <label>E-mail<input type="email" name="email" autocomplete="username" required autofocus></label>
        <label>Senha<input type="password" name="senha" autocomplete="current-password" required></label>
        <button type="submit" class="btn btn-primario">Entrar</button>
        <p class="suave">Sem acesso? Peça ao administrador do sistema.</p>
      </form>
    </main>`;

  $('form', app).addEventListener('submit', async (e) => {
    e.preventDefault();
    const botao = $('button', app);
    botao.disabled = true;
    botao.textContent = 'Entrando…';
    try {
      await auth.entrar(e.target.email.value, e.target.senha.value);
      aoEntrar();
    } catch (erro) {
      toast(mensagemDe(erro), 'erro');
      botao.disabled = false;
      botao.textContent = 'Entrar';
    }
  });
}

export function mostrarAguardando(app, perfil, aoSair) {
  app.innerHTML = `
    <main class="centro">
      <div class="painel login">
        <p class="sobretitulo">Quase lá</p>
        <h1>Aguardando ativação</h1>
        <p>${perfil ? `Seu login (${esc(perfil.email || '')}) foi criado, mas` : 'Seu login ainda não tem perfil e'} um administrador precisa liberar o acesso.
        Assim que ele ativar sua conta, entre novamente.</p>
        <button type="button" class="btn btn-secundario">Sair</button>
      </div>
    </main>`;
  $('button', app).addEventListener('click', aoSair);
}

export function mostrarConfiguracao(app) {
  app.innerHTML = `
    <main class="centro">
      <div class="painel login">
        <h1>Configuração pendente</h1>
        <p>O sistema ainda não sabe com qual banco de dados falar. Crie um arquivo <code>.env</code> na raiz do projeto com:</p>
        <pre>VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=sua-chave-anon-publica</pre>
        <p>Depois reinicie o <code>npm run dev</code>. O passo a passo está no README.</p>
      </div>
    </main>`;
}
