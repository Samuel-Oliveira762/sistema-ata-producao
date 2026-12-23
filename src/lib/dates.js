import { FUSO } from '../config.js';

const formatadorHoje = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/** Data de hoje (AAAA-MM-DD) no fuso de São Paulo, sem depender do fuso do computador. */
export function hoje() {
  return formatadorHoje.format(new Date());
}

export function ehData(texto) {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [a, m, d] = texto.split('-').map(Number);
  const data = new Date(Date.UTC(a, m - 1, d));
  return data.getUTCFullYear() === a && data.getUTCMonth() === m - 1 && data.getUTCDate() === d;
}

/** Diferença em dias (b - a) entre duas datas AAAA-MM-DD. */
export function diasEntre(a, b) {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

export function somarDias(data, dias) {
  const [a, m, d] = data.split('-').map(Number);
  const nova = new Date(Date.UTC(a, m - 1, d + dias));
  return nova.toISOString().slice(0, 10);
}

/** AAAA-MM-DD -> DD/MM/AAAA ("-" se vazio ou inválido). */
export function formatarData(texto) {
  if (!ehData(texto)) return '-';
  const [a, m, d] = texto.split('-');
  return `${d}/${m}/${a}`;
}

/** HH:MM:SS -> HH:MM. */
export function formatarHora(texto) {
  return texto ? String(texto).slice(0, 5) : '';
}

/** Data e hora de um timestamp do banco, no fuso de São Paulo. */
export function formatarDataHora(timestamp) {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleString('pt-BR', { timeZone: FUSO, dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Converte o que vier da planilha (Date, número serial do Excel, "31/12/2026",
 * "2026-12-31") em AAAA-MM-DD. Retorna '' se não for uma data reconhecível.
 */
export function paraIso(valor) {
  if (valor === null || valor === undefined || valor === '') return '';

  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return '';
    // A leitura do Excel entrega a data à meia-noite UTC: usar getters UTC evita voltar um dia.
    return valor.toISOString().slice(0, 10);
  }

  if (typeof valor === 'number') {
    if (!Number.isFinite(valor) || valor < 1 || valor > 80000) return '';
    const base = Date.UTC(1899, 11, 30);
    return new Date(base + Math.floor(valor) * 86400000).toISOString().slice(0, 10);
  }

  const texto = String(valor).trim();
  if (ehData(texto)) return texto;

  const br = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (br) {
    const ano = br[3].length === 2 ? `20${br[3]}` : br[3];
    const iso = `${ano}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
    return ehData(iso) ? iso : '';
  }
  return '';
}
