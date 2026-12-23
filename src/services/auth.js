import { supabase, checar } from './supabase.js';

export async function sessaoAtual() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function entrar(email, senha) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
  if (error) {
    if (/invalid login credentials/i.test(error.message)) throw new Error('E-mail ou senha incorretos.');
    if (/email not confirmed/i.test(error.message)) throw new Error('Este e-mail ainda não foi confirmado.');
    throw new Error(error.message);
  }
}

export async function sair() {
  await supabase.auth.signOut();
}

export async function carregarPerfil() {
  const sessao = await sessaoAtual();
  if (!sessao) return null;
  return checar(await supabase.from('perfis').select('*').eq('id', sessao.user.id).maybeSingle());
}

export const podeEditar = (perfil) => Boolean(perfil && perfil.ativo && ['editor', 'admin'].includes(perfil.papel));
export const ehAdmin = (perfil) => Boolean(perfil && perfil.ativo && perfil.papel === 'admin');
