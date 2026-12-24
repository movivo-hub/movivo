const DRAFT_RULES = `Escreva um rascunho de trabalho em texto corrido, só para você. Pense no caso antes de decidir e deixe as contas à vista. Os textos finais para o aluno ficam para depois: aqui não escreva resumo nem mensagem.`;

const DRAFT_CHECK =
  'Conferência: repasse cada restrição e cada regra da tarefa e corrija no próprio rascunho o que não passar.';

export const TRAINING_BLOCK_DRAFT = `${DRAFT_RULES}

1. Leitura do caso, em poucas linhas: objetivo, nível, tempo por sessão, equipamento, dor e restrições que mandam neste bloco.
2. Decisões, cada uma com o motivo em uma frase: divisão da semana, fases, volume, intensidade e progressão.
3. Cada sessão completa, na ordem de execução: nome, frequência semanal, minutos e esforço estimado. Em cada item, o nome com o id exato recebido ao lado, quando houver id, e a dose completa (séries, repetições, repetições de reserva e descanso, ou distância, duração, zona e recuperação).
4. Contas: minutos de cada sessão, séries por grupo muscular ou volume por modalidade na semana e quantas vezes cada um aparece.
5. ${DRAFT_CHECK}`;

export const WEEK_RECONCILIATION_DRAFT = `${DRAFT_RULES}

1. Leitura da semana, em poucas linhas: janelas do aluno, esporte externo, prioridade de cada modalidade e onde as cargas se atrapalham.
2. Decisões, cada uma com o motivo em uma frase: o que fica, o que perde frequência ou prioridade, o que sai e quais sessões ficam juntas.
3. Lista das sessões que ficam, só com a chave exata recebida, a frequência semanal, a prioridade, os minutos e o esforço estimado. Não reescreva o conteúdo das sessões.
4. Fases com as semanas de cada uma e contas de sessões, minutos e dias de descanso.
5. ${DRAFT_CHECK}`;

export const NUTRITION_PLAN_DRAFT = `${DRAFT_RULES}

1. Leitura do caso, em poucas linhas: objetivo, rotina, restrições, alergias, aversões e orçamento.
2. Decisões, cada uma com o motivo em uma frase: energia do dia de treino e do dia de descanso, proteína, carboidrato, gordura, número de refeições e suplementos.
3. Cada refeição completa, com horário e parte da energia do dia. Em cada opção, o nome do alimento com o id exato recebido ao lado e a quantidade em gramas.
4. Contas: energia e macronutrientes por refeição e no dia, soma da distribuição igual a 100% e custo.
5. ${DRAFT_CHECK}`;

export const STRATEGY_DRAFT = `${DRAFT_RULES}

1. Leitura do caso, em poucas linhas: o que o aluno pediu, o que a realidade dele permite e o que limita.
2. Caminhos possíveis, no máximo três, com o que cada um ganha e perde para este aluno.
3. Escolha com o motivo: estratégia de energia, modalidades em foco, total de sessões por semana, divisão por modalidade e sessão combinada, se houver.
4. Contas: sessões, minutos e séries que cabem na semana, e semanas até a prova, se houver.
5. Indicadores, marcos com prazo e microtarefas, em lista curta.
6. ${DRAFT_CHECK}`;
