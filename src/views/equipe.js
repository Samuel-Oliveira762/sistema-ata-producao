import { esc, opcoes, toast, mensagemDe, $, $$ } from '../lib/dom.js';
import { PAPEIS } from '../config.js';
import * as dados from '../services/dados.js';

export async function montar(container, ctx) {
  container.innerHTML = '<p class="carregando">Carregando…</p>';
  let perfis = [];
  try {
    await ctx.recarregarParticipantes();
    if (ctx.admin) perfis = await dados.listarPerfis();
  } catch (erro) {
    container.innerHTML = `<div class="painel erro">${esc(mensagemDe(erro))}</div>`;
    return;
  }

  const dis = ctx.editor ? '' : ' disabled';
  const raiz = document.createElement('div');
  container.replaceChildren(raiz);
  raiz.innerHTML = `
    <div class="painel">
      <div class="painel-topo"><div><p class="sobretitulo">Reuniões</p><h2>Participantes</h2></div></div>
      <p class="suave">Quem aparece na chamada e pode ser escolhido como responsável. Não precisa ter login no sistema. Em vez de apagar, desmarque “Ativo”.</p>
      <div class="tabela-rolagem"><table class="tabela" aria-label="Participantes">
        <thead><tr><th>Nome</th><th>Cargo</th><th>Ativo</th><th></th></tr></thead>
        <tbody>${ctx.todosParticipantes.map((p) => `
          <tr data-pid="${esc(p.id)}">
            <td><input type="text" data-c="nome" value="${esc(p.nome)}" aria-label="Nome"${dis}></td>
            <td><input type="text" data-c="cargo" value="${esc(p.cargo)}" aria-label="Cargo"${dis}></td>
            <td><input type="checkbox" data-c="ativo"${p.ativo ? ' checked' : ''} aria-label="Ativo"${dis}></td>
            <td>${ctx.editor ? '<button type="button" class="btn btn-fantasma" data-acao="salvar-participante">Salvar</button>' : ''}</td>
          </tr>`).join('')}
          ${ctx.editor ? `<tr class="linha-nova"><td><input type="text" id="np-nome" placeholder="Novo participante" aria-label="Novo participante"></td>
            <td><input type="text" id="np-cargo" placeholder="Cargo" aria-label="Cargo do novo participante"></td><td></td>
            <td><button type="button" class="btn btn-secundario" data-acao="novo-participante">Adicionar</button></td></tr>` : ''}
        </tbody></table></div>
    </div>

    ${ctx.admin ? `
    <div class="painel">
      <div class="painel-topo"><div><p class="sobretitulo">Acesso ao sistema</p><h2>Usuários</h2></div></div>
      <p class="suave">Para dar acesso a alguém: crie o usuário no painel do Supabase (Authentication → Users → Add user) e depois ative-o aqui.
        Quem ainda não foi ativado não enxerga nenhum dado. Leitor só consulta; editor importa planilhas e edita; administrador gerencia usuários e pode excluir atas.</p>
      <div class="tabela-rolagem"><table class="tabela" aria-label="Usuários">
        <thead><tr><th>Nome</th><th>E-mail</th><th>Papel</th><th>Ativo</th><th></th></tr></thead>
        <tbody>${perfis.map((u) => {
          const eu = u.id === ctx.perfil.id;
          return `<tr data-uid="${esc(u.id)}">
            <td><input type="text" data-u="nome" value="${esc(u.nome)}" aria-label="Nome"></td>
            <td>${esc(u.email || '-')}${eu ? ' <span class="suave">(você)</span>' : ''}</td>
            <td><select data-u="papel" aria-label="Papel"${eu ? ' disabled title="Você não pode mudar o próprio papel"' : ''}>${opcoes(PAPEIS, u.papel)}</select></td>
            <td><input type="checkbox" data-u="ativo"${u.ativo ? ' checked' : ''} aria-label="Ativo"${eu ? ' disabled' : ''}></td>
            <td><button type="button" class="btn btn-fantasma" data-acao="salvar-usuario">Salvar</button></td></tr>`;
        }).join('')}</tbody></table></div>
    </div>` : ''}`;

  raiz.addEventListener('click', async (e) => {
    const botao = e.target.closest('[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    botao.disabled = true;
    try {
      if (acao === 'salvar-participante') {
        const linha = botao.closest('tr');
        await ctx.salvarParticipante({
          id: linha.dataset.pid,
          nome: $('[data-c="nome"]', linha).value,
          cargo: $('[data-c="cargo"]', linha).value,
          ativo: $('[data-c="ativo"]', linha).checked
        });
        toast('Participante salvo.');
      } else if (acao === 'novo-participante') {
        const nome = $('#np-nome', raiz).value.trim();
        if (!nome) throw new Error('Informe o nome do participante.');
        await ctx.salvarParticipante({ nome, cargo: $('#np-cargo', raiz).value, ativo: true });
        toast('Participante adicionado.');
        return montar(container, ctx);
      } else if (acao === 'salvar-usuario') {
        const linha = botao.closest('tr');
        const campos = { nome: $('[data-u="nome"]', linha).value.trim() };
        if (linha.dataset.uid !== ctx.perfil.id) {
          campos.papel = $('[data-u="papel"]', linha).value;
          campos.ativo = $('[data-u="ativo"]', linha).checked;
        }
        await dados.atualizarPerfil(linha.dataset.uid, campos);
        toast('Usuário salvo.');
      }
    } catch (erro) {
      toast(mensagemDe(erro), 'erro');
    } finally {
      botao.disabled = false;
    }
  });
  $$('input[type=text]', raiz).forEach((el) => el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') el.closest('tr')?.querySelector('button')?.click();
  }));
}
