// Regras e listas usadas em todo o sistema.

export const FUSO = 'America/Sao_Paulo';

// Até quantos dias antes da entrega um item vira "Atenção".
export const DIAS_ATENCAO = 5;

export const CATEGORIAS_CAUSA = [
  ['material', 'Material'],
  ['maquina', 'Máquina / equipamento'],
  ['mao_de_obra', 'Mão de obra'],
  ['planejamento', 'Planejamento / PCP'],
  ['cliente', 'Cliente'],
  ['qualidade', 'Qualidade'],
  ['fornecedor', 'Fornecedor'],
  ['outro', 'Outro']
];

export const PRIORIDADES = [
  ['alta', 'Alta'],
  ['media', 'Média'],
  ['baixa', 'Baixa']
];

export const STATUS_PENDENCIA = [
  ['pendente', 'Pendente'],
  ['em_andamento', 'Em andamento'],
  ['concluida', 'Concluída']
];

export const STATUS_ACAO = [
  ['', '—'],
  ['pendente', 'Pendente'],
  ['em_andamento', 'Em andamento'],
  ['concluida', 'Concluída']
];

export const SITUACOES_PRAZO = [
  ['vencida', 'Vencidas'],
  ['hoje', 'Vencem hoje'],
  ['proxima', 'Próximas'],
  ['sem_prazo', 'Sem prazo'],
  ['concluida', 'Concluídas']
];

export const PAPEIS = [
  ['admin', 'Administrador'],
  ['editor', 'Editor'],
  ['leitor', 'Leitor']
];

export const CRITICIDADES = [
  ['critico', 'Crítico'],
  ['atencao', 'Atenção'],
  ['normal', 'Normal']
];

export function rotulo(lista, valor) {
  const par = lista.find(([chave]) => chave === valor);
  return par ? par[1] : valor ?? '';
}
