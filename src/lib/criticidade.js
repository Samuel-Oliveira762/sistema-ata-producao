import { DIAS_ATENCAO } from '../config.js';
import { diasEntre, ehData } from './dates.js';

/**
 * Classifica um item pela entrega em relação à data da reunião.
 *  - antecipação pedida pelo cliente -> crítico
 *  - sem data de reunião/entrega     -> normal
 *  - entrega até a data da reunião   -> crítico
 *  - entrega em até DIAS_ATENCAO dias -> atenção
 * Item sem saldo (já produzido) nunca é crítico/atenção: retorna "normal" e `semSaldo: true`.
 */
export function classificar(item, dataReuniao) {
  const semSaldo = !(Number(item.saldo) > 0);

  if (semSaldo) return { nivel: 'normal', semSaldo: true };
  if (item.antecipacao_cliente) return { nivel: 'critico', semSaldo: false };
  if (!ehData(dataReuniao) || !ehData(item.entrega)) return { nivel: 'normal', semSaldo: false };

  const dias = diasEntre(dataReuniao, item.entrega);
  if (dias <= 0) return { nivel: 'critico', semSaldo: false };
  if (dias <= DIAS_ATENCAO) return { nivel: 'atencao', semSaldo: false };
  return { nivel: 'normal', semSaldo: false };
}

export const ORDEM_CRITICIDADE = { critico: 0, atencao: 1, normal: 2 };
