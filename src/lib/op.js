// Código da OP: "OP" + mês (01-12) + ano (2 dígitos) + sequência do mês (3 dígitos).
// Exemplo: OP1226049 = 49ª OP de dezembro de 2026.

const FORMATO = /^OP(0[1-9]|1[0-2])(\d{2})(\d{3})$/;

export function normalizarOp(valor) {
  return String(valor ?? '').toUpperCase().replace(/\s+/g, '');
}

export function opValida(valor) {
  return FORMATO.test(normalizarOp(valor));
}

/** { mes, ano, sequencia } ou null se o código não for válido. */
export function decomporOp(valor) {
  const m = normalizarOp(valor).match(FORMATO);
  if (!m) return null;
  return { mes: Number(m[1]), ano: 2000 + Number(m[2]), sequencia: Number(m[3]) };
}
