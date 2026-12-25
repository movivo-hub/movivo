import { QUEUE, type QueueName } from '../jobs/jobs.config';

interface ScriptBase {
  id: string;
  name: string;
  description: string;
}

export interface TerminalParam {
  token: string;
  label: string;
  hint?: string;
  kind: 'STUDENT' | 'ACTOR' | 'UUID' | 'PHONE' | 'EMAIL' | 'TEXT' | 'CHOICE' | 'FLAG';
  required: boolean;
  template?: string;
  options?: readonly string[];
}

interface Targetable {
  targetable?: boolean;
}

export interface CronScript extends ScriptBase, Targetable {
  kind: 'CRON';
  queue: QueueName;
  schedulerId: string;
  cron: string;
  schedule: string;
  runEffect: string;
  resultLabels: Readonly<Record<string, string>>;
}

export interface RoutineScript extends ScriptBase, Targetable {
  kind: 'ROUTINE';
  schedule: string | null;
  runEffect: string;
}

export interface TerminalScript extends ScriptBase {
  kind: 'TERMINAL';
  file: string;
  command: string;
  notRunnableReason: string;
  params?: readonly TerminalParam[];
}

export interface HostTimerScript extends ScriptBase {
  kind: 'HOST_TIMER';
  file: string;
  schedule: string;
  command: string;
}

export type ScriptDefinition = CronScript | RoutineScript | TerminalScript | HostTimerScript;

export const CRON_SCRIPTS: readonly CronScript[] = [
  {
    id: 'training-daily-scan',
    targetable: true,
    kind: 'CRON',
    name: 'Link do dia (check-in e treino)',
    description:
      'Envia por WhatsApp o link do dia a cada aluno com plano ativo: a página abre o check-in diário em etapas e, quando há treino, o cartão do treino e o registro. Sai todo dia, inclusive nos dias sem treino, a partir do dia em que o aluno começa. Também marca como perdidas as sessões que ficaram para trás. A varredura roda a cada minuto e dispara às 04:00 do fuso de cada aluno.',
    queue: QUEUE.trainingDaily,
    schedulerId: 'daily-training-scan',
    cron: '* * * * * (UTC)',
    schedule: 'Todo dia às 04:00 (fuso de cada aluno)',
    runEffect:
      'Fecha agora as sessões vencidas e envia o link de hoje aos alunos elegíveis que ainda não o receberam. Quem já recebeu não recebe de novo.',
    resultLabels: {
      eligible: 'elegíveis',
      sent: 'na fila de envio',
      missed: 'sessões marcadas como perdidas',
    },
  },
  {
    id: 'plan-rollover-scan',
    targetable: true,
    kind: 'CRON',
    name: 'Agenda de treino sempre à frente',
    description:
      'Completa a agenda dos alunos com plano ativo: mantém a semana corrente e a seguinte agendadas (o plano publica só duas semanas) e aplica a semana leve que a fase prevê. A varredura roda a cada minuto e dispara às 03:00 do fuso de cada aluno.',
    queue: QUEUE.planRollover,
    schedulerId: 'plan-rollover-scan',
    cron: '* * * * * (UTC)',
    schedule: 'Todo dia às 03:00 (fuso de cada aluno)',
    runEffect:
      'Agenda agora as semanas que ainda não têm sessões para os alunos elegíveis. Semanas já agendadas não mudam.',
    resultLabels: { eligible: 'elegíveis', scheduled: 'sessões agendadas' },
  },
  {
    id: 'knowledge-research-weekly',
    kind: 'CRON',
    name: 'Agente de pesquisa: evidências para a base',
    description:
      'Pega os temas que faltaram na base quando os agentes explicaram um protocolo ao aluno, busca no PubMed revisões, consensos e diretrizes dos últimos 10 anos e deixa os artigos resumidos em Base de Conhecimento, aba Pesquisa, para aprovação. Nada entra na base sem aprovação.',
    queue: QUEUE.knowledgeResearch,
    schedulerId: 'knowledge-research-weekly',
    cron: '0 9 * * 1 (America/Sao_Paulo)',
    schedule: 'Toda segunda às 09:00',
    runEffect: 'Pesquisa agora até 3 temas em aberto. Artigos já sugeridos não se repetem.',
    resultLabels: { suggestions: 'artigos sugeridos' },
  },
  {
    id: 'race-scan',
    kind: 'CRON',
    name: 'Provas: testes de suplementação, calibração e meta realista',
    description:
      'Para quem tem prova-alvo: encaixa os testes de suplementação nos longões, manda o lembrete da véspera, escolhe o treino do teste de calibração, pede o protocolo final da prova e, às segundas, reavalia a meta realista. Para os demais alunos, traz a prova informada na anamnese. Roda a cada 15 minutos no fuso de cada aluno.',
    queue: QUEUE.raceFueling,
    schedulerId: 'race-scan',
    cron: '*/15 * * * * (UTC)',
    schedule: 'A cada 15 minutos (rotina diária a partir das 05:00 do aluno; lembretes às 18:00)',
    runEffect:
      'Roda a varredura agora. Cada aluno recebe a rotina do dia uma vez; lembretes e encaixes já feitos não se repetem.',
    resultLabels: { students: 'alunos verificados', failed: 'com falha' },
  },
  {
    id: 'specialist-follow-up-scan',
    targetable: true,
    kind: 'CRON',
    name: 'Revisão semanal dos especialistas',
    description:
      'No domingo à noite, junto da revisão semanal do progresso, o treinador lê a semana de treino do aluno (adesão, esforço, carga, prontidão e progressão) e ajusta o protocolo quando os dados pedem (19:15); a nutricionista lê a semana alimentar e ajusta o plano (19:30). A persona conversa com o aluno. A varredura roda a cada minuto e dispara no fuso de cada aluno.',
    queue: QUEUE.studentFollowUp,
    schedulerId: 'specialist-follow-up-scan',
    cron: '* * * * * (UTC)',
    schedule: 'Domingo, treino às 19:15 e nutrição às 19:30 (fuso de cada aluno)',
    runEffect:
      'Enfileira agora o acompanhamento de treino e de nutrição dos alunos elegíveis. Quem já foi acompanhado não recebe de novo no mesmo dia.',
    resultLabels: { eligible: 'elegíveis', scheduled: 'na fila' },
  },
  {
    id: 'meal-routine-scan',
    kind: 'CRON',
    name: 'Rotina alimentar no WhatsApp',
    description:
      'Para quem registrou alguma refeição no dia, fecha o dia com o resumo de calorias, macros e água quando tudo foi registrado ou às 23:30. Não manda lembrete de refeição. A varredura roda a cada minuto e dispara no fuso de cada aluno.',
    queue: QUEUE.studentFollowUp,
    schedulerId: 'meal-routine-scan',
    cron: '* * * * * (UTC)',
    schedule: 'Resumo do dia a cada 15 min das 19:00 às 23:30 (fuso de cada aluno)',
    runEffect:
      'Varre agora os alunos que estão em horário de resumo neste minuto. Quem já recebeu o resumo do dia não recebe de novo.',
    resultLabels: { eligible: 'elegíveis', queued: 'na fila' },
  },
  {
    id: 'care-scan',
    targetable: true,
    kind: 'CRON',
    name: 'Cuidado diário do aluno',
    description:
      'Três rotinas por aluno no relógio local dele. Às 11:00, a escada de contato: quem completa 3, 6, 10 e 21 dias sem registrar treino nem refeição recebe, a cada degrau, um contato com abordagem escolhida pelo especialista de hábitos (a equipe é avisada a partir do 10º dia); antes de 3 dias, nada é cobrado. Às 21:00, o estudo da noite: os especialistas leem o dia inteiro do aluno (check-in, relatos do chat, treino, alimentação, peso). Às 23:50, fecha o estudo do dia. No máximo um contato proativo por dia.',
    queue: QUEUE.studentFollowUp,
    schedulerId: 'care-scan',
    cron: '* * * * * (UTC)',
    schedule:
      'Todo dia: 11:00 contato após 3 dias sem registro, 21:00 estudo da noite, 23:50 fecho do dia (fuso de cada aluno)',
    runEffect:
      'Enfileira agora as três rotinas para todos os alunos elegíveis, ignorando o horário. Quem já recebeu contato proativo hoje não recebe de novo.',
    resultLabels: { eligible: 'elegíveis', scheduled: 'na fila' },
  },
  {
    id: 'cycle-reassessment-scan',
    targetable: true,
    kind: 'CRON',
    name: 'Reavaliação de fim de ciclo',
    description:
      'No dia em que o protocolo vence, envia ao aluno o link do formulário de reavaliação (nova avaliação corporal, rotina, objetivos e como foi a fase). Com a resposta, os agentes comparam o começo com o agora e montam o próximo ciclo de treino e alimentação para a Fila do Profissional. A varredura roda a cada minuto e dispara às 16:00 do fuso de cada aluno.',
    queue: QUEUE.cycleReassessment,
    schedulerId: 'cycle-reassessment-scan',
    cron: '* * * * * (UTC)',
    schedule: 'Todo dia às 16:00 (fuso de cada aluno)',
    runEffect:
      'Abre agora a reavaliação dos alunos cujo ciclo venceu e ainda não receberam o link. Quem já recebeu não recebe de novo.',
    resultLabels: { eligible: 'elegíveis', opened: 'reavaliações abertas', resumed: 'retomadas' },
  },
  {
    id: 'weekly-check-in-scan',
    targetable: true,
    kind: 'CRON',
    name: 'Check-in adaptativo semanal',
    description:
      'Abre o check-in da semana (perguntas escolhidas pelos sinais do aluno) e envia o link por WhatsApp. A varredura roda a cada minuto e dispara no domingo, às 15:00 do fuso de cada aluno (o aluno tem a tarde e o começo da noite para responder antes da revisão semanal das 19:00).',
    queue: QUEUE.checkIn,
    schedulerId: 'weekly-check-in-scan',
    cron: '* * * * * (UTC)',
    schedule: 'Domingo às 15:00 (fuso de cada aluno)',
    runEffect:
      'Abre agora o check-in da semana dos alunos elegíveis que ainda não têm um e envia o convite. Quem já recebeu nesta semana não recebe outro.',
    resultLabels: { eligible: 'elegíveis', sent: 'na fila de envio' },
  },
  {
    id: 'weekly-review-scan',
    targetable: true,
    kind: 'CRON',
    name: 'Revisão semanal do progresso',
    description:
      'Revisa a semana que fechou de cada aluno: mede adesão, esforço, carga, peso e registro alimentar, e só chama o modelo quando há sinal de atenção. Explicações entram como hipótese; as ações passam pelo motor de políticas. A varredura roda a cada minuto e dispara no domingo, às 19:00 do fuso de cada aluno (a semana de segunda a domingo está fechando).',
    queue: QUEUE.weeklyReview,
    schedulerId: 'weekly-review-scan',
    cron: '* * * * * (UTC)',
    schedule: 'Domingo às 19:00 (fuso de cada aluno)',
    runEffect:
      'Enfileira agora a revisão da semana anterior de todos os alunos elegíveis que ainda não foram revisados. Quem já foi revisado nesta semana não é revisado de novo.',
    resultLabels: { eligible: 'elegíveis', queued: 'revisões na fila' },
  },
  {
    id: 'subscription-period-scan',
    kind: 'CRON',
    name: 'Encerramento de período pago',
    description:
      'Leva a EXPIRED as assinaturas ACTIVE cujo período pago terminou sem renovação e avisa o aluno por WhatsApp com os links de renovação e cancelamento.',
    queue: QUEUE.subscriptionPeriodScan,
    schedulerId: 'subscription-period-scan',
    cron: '5 * * * * (America/Sao_Paulo)',
    schedule: 'Toda hora, no minuto 5 (Brasília)',
    runEffect:
      'Varre agora as assinaturas com período vencido, encerra o acesso de quem não renovou e envia o aviso de fim de plano.',
    resultLabels: { expired: 'encerradas' },
  },
  {
    id: 'system-watch',
    kind: 'CRON',
    name: 'Vigia do sistema',
    description:
      'Procura o que quebrou sem ninguém ver: fornecedor de IA recusando chamadas, tarefa que falhou de vez e WhatsApp desconectado. Avisa a equipe uma vez quando o problema começa e de novo a cada 24 horas enquanto durar. O aviso vai por WhatsApp; se o problema é o próprio WhatsApp, vai por e-mail aos administradores.',
    queue: QUEUE.systemWatch,
    schedulerId: 'system-watch',
    cron: '*/15 7-22 * * * (America/Sao_Paulo)',
    schedule: 'A cada 15 minutos, das 07:00 às 22:45 (Brasília)',
    runEffect:
      'Confere tudo agora. Só avisa o que é novo ou o que já dura mais de 24 horas desde o último aviso. Fora de produção não faz nada.',
    resultLabels: { problems: 'problemas encontrados', alerts: 'avisos enviados' },
  },
  {
    id: 'outbox-relay-scan',
    kind: 'CRON',
    name: 'Publicação de eventos de domínio',
    description:
      'Publica na fila os eventos de domínio gravados pelas mudanças de estado (plano publicado, treino registrado, sinal de segurança…), para que os consumidores reajam. Cada mudança já pede publicação imediata; esta varredura recolhe o que ficou para trás.',
    queue: QUEUE.outboxRelay,
    schedulerId: 'outbox-relay-scan',
    cron: 'a cada 10 s',
    schedule: 'A cada 10 segundos',
    runEffect:
      'Publica agora os eventos ainda não publicados. Evento já publicado não sai de novo.',
    resultLabels: { published: 'eventos publicados' },
  },
];

export const ROUTINE_SCRIPTS: readonly RoutineScript[] = [
  {
    id: 'finance-recurring-expenses',
    kind: 'ROUTINE',
    name: 'Despesas recorrentes',
    description:
      'Materializa no livro-caixa uma linha por período de cada despesa recorrente (mensal, trimestral, anual) até hoje. Sem agendamento: só roda quando acionada.',
    schedule: null,
    runEffect:
      'Cria no livro-caixa as despesas recorrentes que ainda não foram lançadas. É idempotente: rodar de novo não duplica lançamento.',
  },
  {
    id: 'complementary-anamnesis-campaign',
    targetable: true,
    kind: 'ROUTINE',
    name: 'Campanha da anamnese complementar',
    description:
      'Convida os alunos ativos que ainda não aceitaram os textos vigentes a revisar o aceite e responder as perguntas novas (plano de treino e de alimentação). Quem revogou o consentimento de saúde e quem já tem um convite válido ficam de fora.',
    schedule: null,
    runEffect:
      'Envia agora, pelo WhatsApp, um link individual para cada aluno elegível. Rodar de novo só alcança quem ainda não recebeu um convite válido.',
  },
  {
    id: 'exercise-catalog-refresh',
    kind: 'ROUTINE',
    name: 'Atualização do catálogo de exercícios',
    description:
      'Recarrega do banco o catálogo de exercícios usado no planejamento e na validação das sessões.',
    schedule: 'A cada 5 minutos (timer interno da API)',
    runEffect: 'Recarrega agora o catálogo de exercícios em memória. Não envia mensagem a ninguém.',
  },
];

const OPERATOR_ONLY =
  'Exige argumento, acesso à VPS/Docker ou é uma operação pontual. Só no terminal.';
const ARGUMENT_REQUIRED = 'Exige um argumento (telefone, e-mail ou ID). Só no terminal.';

export const TERMINAL_SCRIPTS: readonly TerminalScript[] = [
  {
    id: 'eval',
    kind: 'TERMINAL',
    name: 'Avaliação das tarefas de agente',
    description:
      'Roda os casos de referência de uma tarefa de agente com o modelo real, grava o resultado em eval_runs e mostra caso a caso o que reprovou. É o teste exigido antes de publicar metodologia, trocar o modelo de um nível ou mudar um prompt.',
    file: 'apps/api/src/scripts/eval.ts',
    command: 'pnpm --filter @movivo/api run eval --task <id-da-tarefa>',
    notRunnableReason: ARGUMENT_REQUIRED,
    params: [
      {
        token: '<id-da-tarefa>',
        label: 'Tarefa',
        hint: 'Id da tarefa de agente (ex.: planning.training).',
        kind: 'TEXT',
        required: true,
      },
    ],
  },
  {
    id: 'make-vision-fixtures',
    kind: 'TERMINAL',
    name: 'Gerar imagens sintéticas de avaliação da visão',
    description:
      'Redesenha as telas sintéticas (prints de relógio e uma tela que não é treino) usadas nos casos de avaliação da leitura de imagem e regrava o arquivo de fixtures. Só é preciso rodar se os valores esperados mudarem.',
    file: 'apps/api/scripts/make-vision-fixtures.mjs',
    command: 'node apps/api/scripts/make-vision-fixtures.mjs',
    notRunnableReason: 'Reescreve um arquivo do repositório. Só no terminal.',
  },
  {
    id: 'import-taco',
    kind: 'TERMINAL',
    name: 'Importar a tabela TACO',
    description:
      'Importa (ou atualiza) a Tabela Brasileira de Composição de Alimentos a partir do CSV exportado da planilha oficial. É a base de cálculo de calorias, macros e micronutrientes dos registros alimentares.',
    file: 'apps/api/src/scripts/import-taco.ts',
    command: 'node --enable-source-maps dist/scripts/import-taco.js <arquivo.csv>',
    notRunnableReason: ARGUMENT_REQUIRED,
    params: [
      {
        token: '<arquivo.csv>',
        label: 'Arquivo CSV',
        hint: 'Caminho do CSV exportado da planilha oficial.',
        kind: 'TEXT',
        required: true,
      },
    ],
  },
  {
    id: 'rag-eval',
    kind: 'TERMINAL',
    name: 'Avaliar a busca nos artigos (RAG)',
    description:
      'Roda o conjunto de perguntas contra os artigos indexados e mede recall e abstenção em vários pisos de similaridade. Serve para calibrar RAG_MIN_COSINE e decidir se vale ligar RAG_ENABLED. Só vale com o embedding real.',
    file: 'apps/api/src/scripts/rag-eval.ts',
    command:
      'cd /opt/movivo && docker compose exec api node --enable-source-maps dist/scripts/rag-eval.js --sweep 0.2,0.3,0.4,0.5',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'regenerate-plan',
    kind: 'TERMINAL',
    name: 'Regerar protocolo num modelo fixado',
    description:
      'Encerra um caso de falha de geração (com auditoria) e regera o protocolo do aluno com todos os agentes de planejamento num único modelo, sem reserva de outro fornecedor, opcionalmente com raciocínio (thinking) ligado. O job roda uma vez só, para um timeout não multiplicar o custo.',
    file: 'apps/api/src/scripts/regenerate-plan.ts',
    command:
      'docker compose exec api node --enable-source-maps dist/scripts/regenerate-plan.js --user <aluno> --case <caso> --actor <staff> --vendor DEEPSEEK --model deepseek-v4-pro [--reasoning-effort high]',
    notRunnableReason: ARGUMENT_REQUIRED,
    params: [
      { token: '<aluno>', label: 'Aluno', kind: 'STUDENT', required: true },
      {
        token: '<caso>',
        label: 'Caso da Fila',
        hint: 'Id do caso de falha (DECISION_FAILURE).',
        kind: 'UUID',
        required: true,
      },
      {
        token: '<staff>',
        label: 'Quem pediu',
        hint: 'Sua conta, para a auditoria.',
        kind: 'ACTOR',
        required: true,
      },
      {
        token: '[--reasoning-effort high]',
        label: 'Raciocínio (thinking)',
        kind: 'CHOICE',
        required: false,
        template: '--reasoning-effort {}',
        options: ['low', 'high', 'max'],
      },
    ],
  },
  {
    id: 'regenerate-protocol',
    kind: 'TERMINAL',
    name: 'Regerar um protocolo da Fila do zero',
    description:
      'Faz o mesmo que o botão "Regerar" da Fila para um protocolo de treino ou alimentar em revisão: recusa a proposta atual sem que chegue ao aluno, encerra o caso (com auditoria) e pede ao planejamento que refaça o protocolo do zero. Útil depois de um conserto de dados que muda o que os agentes recebem.',
    file: 'apps/api/src/scripts/regenerate-protocol.ts',
    command:
      'docker compose exec api node --enable-source-maps dist/scripts/regenerate-protocol.js --user <aluno> --case <caso> --actor <staff>',
    notRunnableReason: ARGUMENT_REQUIRED,
    params: [
      { token: '<aluno>', label: 'Aluno', kind: 'STUDENT', required: true },
      {
        token: '<caso>',
        label: 'Caso da Fila',
        hint: 'Id do caso de revisão.',
        kind: 'UUID',
        required: true,
      },
      {
        token: '<staff>',
        label: 'Quem pediu',
        hint: 'Sua conta, para a auditoria.',
        kind: 'ACTOR',
        required: true,
      },
    ],
  },
  {
    id: 'repair-anamnesis-notes',
    kind: 'TERMINAL',
    name: 'Consertar as notas de texto livre da anamnese',
    description:
      'Regrava, uma por assunto, as notas de texto livre da anamnese (motivação, preferências de treino, alimentos que gosta e que evita) que tinham sido gravadas juntas e cortadas em 500 caracteres, a partir das respostas guardadas. Idempotente; não mostra conteúdo. Depois dele, regere o protocolo dos alunos consertados.',
    file: 'apps/api/src/scripts/repair-anamnesis-notes.ts',
    command:
      'docker compose exec api node --enable-source-maps dist/scripts/repair-anamnesis-notes.js [--user <aluno>] [--dry-run]',
    notRunnableReason: OPERATOR_ONLY,
    params: [
      {
        token: '[--user <aluno>]',
        label: 'Só este aluno',
        hint: 'Vazio: todos os alunos.',
        kind: 'STUDENT',
        required: false,
        template: '--user {}',
      },
      {
        token: '[--dry-run]',
        label: 'Só simular (não grava)',
        kind: 'FLAG',
        required: false,
        template: '--dry-run',
      },
    ],
  },
  {
    id: 'build-default-knowledge',
    kind: 'TERMINAL',
    name: 'Gerar os artigos padrão da Base de Conhecimento',
    description:
      'Gera o manifesto (hashes e vetores) dos artigos de assets/knowledge/articles/, que o deploy carrega sozinho. Só roda no ambiente de desenvolvimento, com o embedding real, e o resultado vai para o commit. Reaproveita o que não mudou.',
    file: 'apps/api/src/scripts/build-default-knowledge.ts',
    command: 'pnpm --filter @movivo/api knowledge:build-defaults',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'generate-training-magic-link',
    kind: 'TERMINAL',
    name: 'Gerar link mágico de treino',
    description:
      'Gera o link de acesso ao treino de um aluno sem esperar o envio diário (teste manual).',
    file: 'apps/api/src/scripts/generate-training-magic-link.ts',
    command: 'pnpm exec tsx src/scripts/generate-training-magic-link.ts <telefone>',
    notRunnableReason: ARGUMENT_REQUIRED,
    params: [
      {
        token: '<telefone>',
        label: 'Telefone do aluno',
        hint: 'Com DDI e DDD, só números.',
        kind: 'PHONE',
        required: true,
      },
    ],
  },
  {
    id: 'reset-staff-mfa',
    kind: 'TERMINAL',
    name: 'Zerar MFA de conta interna',
    description:
      'Remove o segundo fator de uma conta interna e revoga as sessões dela. Exige confirmar a identidade da pessoa fora do sistema.',
    file: 'apps/api/src/scripts/reset-staff-mfa.ts',
    command:
      'cd /opt/movivo && docker compose run --rm migrate node dist/scripts/reset-staff-mfa.js <email>',
    notRunnableReason: 'Recuperação de acesso: por desenho, não existe caminho pela interface.',
    params: [{ token: '<email>', label: 'E-mail da conta interna', kind: 'EMAIL', required: true }],
  },
  {
    id: 'rotate-health-cipher',
    kind: 'TERMINAL',
    name: 'Rotacionar cifra de dados de saúde',
    description:
      'Decifra e verifica (padrão) ou recifra com a chave ativa (--apply) os campos de saúde. Preservar backup e chaves antigas.',
    file: 'apps/api/src/scripts/rotate-health-cipher.ts',
    command: 'pnpm exec tsx src/scripts/rotate-health-cipher.ts --apply --actor=<uuid>',
    notRunnableReason: 'Manutenção de chaves de criptografia. Só no terminal, com backup.',
    params: [
      {
        token: '<uuid>',
        label: 'Quem rodou',
        hint: 'Sua conta, para a auditoria.',
        kind: 'ACTOR',
        required: true,
      },
    ],
  },
  {
    id: 'db-migrate',
    kind: 'TERMINAL',
    name: 'Migrações do banco',
    description: 'Aplica as migrações Drizzle pendentes pela conexão de migração.',
    file: 'apps/api/src/core/database/migrate.ts',
    command: 'pnpm --filter @movivo/api db:migrate',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'db-seed',
    kind: 'TERMINAL',
    name: 'Seed do banco',
    description: 'Popula o banco com os dados-base (papéis, catálogo, configurações).',
    file: 'apps/api/src/core/database/seed.ts',
    command: 'pnpm --filter @movivo/api db:seed',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'db-backfill-transitions',
    kind: 'TERMINAL',
    name: 'Backfill de transições de status',
    description:
      'Reconstrói os marcos passados de assinatura em user_status_transitions (actor BACKFILL). Idempotente.',
    file: 'apps/api/src/core/database/backfill-status-transitions.ts',
    command: 'pnpm --filter @movivo/api db:backfill-transitions',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'build-web',
    kind: 'TERMINAL',
    name: 'Build do site',
    description: 'Compila o app web injetando as variáveis públicas NEXT_PUBLIC_*.',
    file: 'scripts/build-web.mjs',
    command: 'node scripts/build-web.mjs',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'gen-local-secrets-sh',
    kind: 'TERMINAL',
    name: 'Gerar secrets locais (bash)',
    description: 'Gera os Docker Secrets do ambiente local.',
    file: 'scripts/gen-local-secrets.sh',
    command: 'pnpm run infra:secrets',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'gen-local-secrets-ps1',
    kind: 'TERMINAL',
    name: 'Gerar secrets locais (PowerShell)',
    description: 'Versão Windows do gerador de Docker Secrets do ambiente local.',
    file: 'scripts/gen-local-secrets.ps1',
    command: 'pwsh scripts/gen-local-secrets.ps1',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'infra',
    kind: 'TERMINAL',
    name: 'Atalhos da infraestrutura local',
    description:
      'Atalhos interativos: psql, pools, redis-cli, sentinel e status da base de conhecimento.',
    file: 'scripts/infra.sh',
    command: 'bash scripts/infra.sh <psql|psql-admin|pools|redis-cli|sentinel|knowledge-status>',
    notRunnableReason: OPERATOR_ONLY,
    params: [
      {
        token: '<psql|psql-admin|pools|redis-cli|sentinel|knowledge-status>',
        label: 'Comando',
        kind: 'CHOICE',
        required: true,
        options: ['psql', 'psql-admin', 'pools', 'redis-cli', 'sentinel', 'knowledge-status'],
      },
    ],
  },
  {
    id: 'provision-security',
    kind: 'TERMINAL',
    name: 'Provisionar segurança',
    description:
      'Provisiona de forma idempotente segredos, certificados internos e o Vault do ambiente.',
    file: 'scripts/provision-security.py',
    command: 'python3 scripts/provision-security.py --environment local',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'renew-security-certificates',
    kind: 'TERMINAL',
    name: 'Renovar certificados internos',
    description:
      'Renova os certificados internos quando entram na janela de 30 dias e recria os serviços afetados.',
    file: 'scripts/renew-security-certificates.sh',
    command: 'APP_DIR=/opt/movivo bash renew-security-certificates.sh',
    notRunnableReason: 'Recria serviços de produção. Só na VPS.',
  },
  {
    id: 'setup-branch-protection',
    kind: 'TERMINAL',
    name: 'Proteção da branch main',
    description: 'Configura a branch protection da main no GitHub.',
    file: 'scripts/setup-branch-protection.sh',
    command: 'bash scripts/setup-branch-protection.sh',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'start-local',
    kind: 'TERMINAL',
    name: 'Subir o ambiente local',
    description: 'Provisiona a segurança local e sobe toda a stack Docker.',
    file: 'scripts/start-local.sh',
    command: 'pnpm run infra:up',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'unlock-vps-storage',
    kind: 'TERMINAL',
    name: 'Destravar o armazenamento da VPS',
    description:
      'Abre o volume criptografado da VPS após reinício e sobe o Vault e a stack de produção.',
    file: 'scripts/unlock-vps-storage.sh',
    command: 'bash scripts/unlock-vps-storage.sh',
    notRunnableReason: 'Usa a chave de armazenamento do operador. Só na estação do operador.',
  },
  {
    id: 'verify-access-links',
    kind: 'TERMINAL',
    name: 'Verificar links de acesso',
    description: 'Teste de segurança dos links de acesso, apenas contra PostgreSQL descartável.',
    file: 'scripts/verify-access-links.mjs',
    command: 'node scripts/verify-access-links.mjs',
    notRunnableReason: 'Só contra banco descartável de teste.',
  },
  {
    id: 'verify-infra',
    kind: 'TERMINAL',
    name: 'Verificar infraestrutura local',
    description: 'Checagem da definição de pronto do ambiente local.',
    file: 'scripts/verify-infra.sh',
    command: 'pnpm run infra:verify',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'verify-knowledge-infra',
    kind: 'TERMINAL',
    name: 'Verificar infraestrutura da base de conhecimento',
    description: 'Verifica o contrato operacional da base de conhecimento (config ou runtime).',
    file: 'scripts/verify-knowledge-infra.sh',
    command: 'pnpm run infra:knowledge:verify',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'verify-nginx-logs',
    kind: 'TERMINAL',
    name: 'Verificar sanitização dos logs do Nginx',
    description: 'Autoteste: garante que segredo arbitrário não atravessa o coletor de logs.',
    file: 'scripts/verify-nginx-logs.py',
    command: 'python3 scripts/verify-nginx-logs.py',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'verify-provider-secret-update',
    kind: 'TERMINAL',
    name: 'Verificar atualização de segredo de provedor',
    description: 'Valida o provisionamento de segredos sem rede nem credencial real.',
    file: 'scripts/verify-provider-secret-update.py',
    command: 'python3 scripts/verify-provider-secret-update.py',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'verify-security',
    kind: 'TERMINAL',
    name: 'Smoke de segurança',
    description:
      'Smoke de segurança no contêiner da API, sem alterar dados. Emite só nomes e contagens.',
    file: 'scripts/verify-security.mjs',
    command: 'docker compose exec -T api node --input-type=module < scripts/verify-security.mjs',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'verify-vault-restore',
    kind: 'TERMINAL',
    name: 'Verificar restauração do Vault',
    description:
      'Valida a recuperação do Vault Transit em armazenamento Raft descartável e isolado.',
    file: 'scripts/verify-vault-restore.py',
    command: 'python3 scripts/verify-vault-restore.py',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'hostinger-vps-mcp',
    kind: 'TERMINAL',
    name: 'MCP da Hostinger (VPS)',
    description: 'Sobe o servidor MCP da Hostinger restrito a VPS para uso no Claude Code.',
    file: 'scripts/mcp/hostinger-vps.sh',
    command: 'bash scripts/mcp/hostinger-vps.sh',
    notRunnableReason: 'Usa o token da Hostinger do operador. Só no terminal.',
  },
];

const ON_THE_VPS = 'Roda na VPS ou na máquina de um fundador, com acesso SSH. Só no terminal.';
const CONTAINER_ENTRYPOINTS = [
  'infra/security/http-tls.sh',
  'infra/security/pgbouncer-tls.sh',
  'infra/security/postgres-tls.sh',
  'infra/security/redis-tls.sh',
  'infra/security/vault-tls.sh',
  'infra/nginx/start-safe.sh',
  'infra/postgres/init/02-roles.sh',
] as const;

export const INFRA_ENTRYPOINTS: readonly string[] = CONTAINER_ENTRYPOINTS;

export const INFRA_SCRIPTS: readonly TerminalScript[] = [
  {
    id: 'vps-deploy',
    kind: 'TERMINAL',
    name: 'Deploy de produção',
    description:
      'Publica a versão na VPS: configuração, segredos, certificado, imagens, migração, app e teste pelo Cloudflare. Também faz rollback para a versão anterior.',
    file: 'infra/vps/deploy.sh',
    command: 'infra/vps/deploy.sh <modo>',
    notRunnableReason:
      'O deploy do painel é o de CI/CD & Versões. Este é o caminho manual, do Mac.',
    params: [
      {
        token: '<modo>',
        label: 'Modo',
        hint: '--build constrói na VPS; --rollback volta à versão anterior.',
        kind: 'CHOICE',
        required: true,
        options: ['--build', '--rollback'],
      },
    ],
  },
  {
    id: 'vps-bootstrap',
    kind: 'TERMINAL',
    name: 'Preparar uma VPS nova',
    description:
      'Configura do zero uma VPS recém-criada (Ubuntu). Idempotente: rodar de novo só reaplica.',
    file: 'infra/vps/bootstrap.sh',
    command: 'sudo bash infra/vps/bootstrap.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-gen-prod-secrets',
    kind: 'TERMINAL',
    name: 'Gerar segredos internos de produção',
    description:
      'Cria na própria VPS os segredos internos (banco, Redis, cifras). Os valores nunca saem do servidor.',
    file: 'infra/vps/gen-prod-secrets.sh',
    command: 'bash infra/vps/gen-prod-secrets.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-update-provider-secret',
    kind: 'TERMINAL',
    name: 'Trocar chave de fornecedor na VPS',
    description:
      'Grava uma chave de fornecedor nos segredos da VPS a partir de um arquivo privado. Prefira Integrações & Chaves; este é o caminho pelo servidor.',
    file: 'infra/vps/update-provider-secret.sh',
    command: './infra/vps/update-provider-secret.sh <nome-do-segredo> < arquivo-privado',
    notRunnableReason: ON_THE_VPS,
    params: [
      {
        token: '<nome-do-segredo>',
        label: 'Segredo',
        hint: 'Ex.: openai_api_key.',
        kind: 'TEXT',
        required: true,
      },
    ],
  },
  {
    id: 'vps-cloudflare-origin',
    kind: 'TERMINAL',
    name: 'Certificado de origem do Cloudflare',
    description:
      'Gera a chave na VPS, pede o certificado de origem ao Cloudflare e liga o SSL Full (strict).',
    file: 'infra/vps/cloudflare-origin.sh',
    command: 'bash infra/vps/cloudflare-origin.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-hostinger-firewall',
    kind: 'TERMINAL',
    name: 'Firewall da Hostinger',
    description: 'Reaplica de forma atômica as regras do firewall da VPS na borda da Hostinger.',
    file: 'infra/vps/hostinger-firewall.sh',
    command: 'bash infra/vps/hostinger-firewall.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-deploy-convite',
    kind: 'TERMINAL',
    name: 'Publicar a página de convite',
    description: 'Publica a página de convite em convite.movivo.com.br.',
    file: 'infra/vps/deploy-convite.sh',
    command: 'infra/vps/deploy-convite.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-backup',
    kind: 'TERMINAL',
    name: 'Backup cifrado',
    description:
      'Faz o backup cifrado do Postgres, da Evolution, dos uploads e das caixas de e-mail, com 7 diários e 4 semanais. Roda sozinho às 03:30 pelo timer da VPS.',
    file: 'infra/vps/backup/movivo-backup.sh',
    command: 'sudo systemctl start movivo-backup.service',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-restore-test',
    kind: 'TERMINAL',
    name: 'Teste de restauração dos backups',
    description:
      'Restaura o backup mais recente num Postgres descartável, confere e destrói. Roda sozinho aos domingos pelo timer da VPS.',
    file: 'infra/vps/backup/movivo-restore-test.sh',
    command: 'sudo systemctl start movivo-restore-test.service',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-pull-offsite',
    kind: 'TERMINAL',
    name: 'Cópia dos backups para fora do provedor',
    description:
      'Puxa as cópias semanais cifradas da VPS para a máquina de um fundador. As chaves de decifragem não trafegam.',
    file: 'infra/vps/backup/pull-offsite.sh',
    command: 'bash infra/vps/backup/pull-offsite.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-docker-prune',
    kind: 'TERMINAL',
    name: 'Limpeza do Docker',
    description:
      'Remove cache e imagens sem uso, preservando a versão atual, a anterior (rollback) e volumes. Roda sozinho aos domingos.',
    file: 'infra/vps/maintenance/movivo-docker-prune.sh',
    command: 'sudo /opt/movivo/bin/movivo-docker-prune.sh [--dry-run]',
    notRunnableReason: ON_THE_VPS,
    params: [
      {
        token: '[--dry-run]',
        label: 'Só simular',
        kind: 'FLAG',
        required: false,
        template: '--dry-run',
      },
    ],
  },
  {
    id: 'vps-docker-prune-test',
    kind: 'TERMINAL',
    name: 'Autoteste da limpeza do Docker',
    description: 'Confere a regra que decide quais imagens a limpeza preserva.',
    file: 'infra/vps/maintenance/movivo-docker-prune.test.sh',
    command: 'bash infra/vps/maintenance/movivo-docker-prune.test.sh',
    notRunnableReason: OPERATOR_ONLY,
  },
  {
    id: 'vps-storage-prepare',
    kind: 'TERMINAL',
    name: 'Preparar o disco cifrado',
    description:
      'Cria o volume cifrado (LUKS) da VPS. Roda uma vez, como root, com a chave pelo SSH.',
    file: 'infra/vps/storage/prepare-movivo-storage.sh',
    command: 'sudo bash infra/vps/storage/prepare-movivo-storage.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-storage-activate',
    kind: 'TERMINAL',
    name: 'Migrar dados para o disco cifrado',
    description:
      'Janela única de migração dos dados vivos para o volume cifrado. Backup e restauração precisam passar antes.',
    file: 'infra/vps/storage/activate-movivo-storage.sh',
    command: 'sudo bash infra/vps/storage/activate-movivo-storage.sh',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-storage-mount',
    kind: 'TERMINAL',
    name: 'Montar o disco cifrado',
    description:
      'Monta o volume cifrado já desbloqueado. Sem chave no servidor e sem cair para disco aberto.',
    file: 'infra/vps/storage/movivo-storage-mount.sh',
    command: 'sudo systemctl start movivo-storage-mount.service',
    notRunnableReason: ON_THE_VPS,
  },
  {
    id: 'vps-storage-verify',
    kind: 'TERMINAL',
    name: 'Verificar o disco cifrado',
    description:
      'Só leitura: confirma que os dados vivos estão no volume cifrado e que o boot falha fechado.',
    file: 'infra/vps/storage/verify-movivo-storage.sh',
    command: 'sudo bash infra/vps/storage/verify-movivo-storage.sh',
    notRunnableReason: ON_THE_VPS,
  },
];

export const HOST_TIMERS: readonly HostTimerScript[] = [
  {
    id: 'timer-backup',
    kind: 'HOST_TIMER',
    name: 'Backup diário',
    description: 'Backup cifrado do Postgres, da Evolution e dos uploads.',
    file: 'infra/vps/backup/movivo-backup.timer',
    schedule: 'Todo dia às 03:30 (Brasília), com até 10 min de folga',
    command: 'sudo systemctl start movivo-backup.service',
  },
  {
    id: 'timer-restore-test',
    kind: 'HOST_TIMER',
    name: 'Teste de restauração',
    description: 'Restaura os backups mais recentes num banco descartável e confere.',
    file: 'infra/vps/backup/movivo-restore-test.timer',
    schedule: 'Domingo às 04:30 (Brasília), com até 10 min de folga',
    command: 'sudo systemctl start movivo-restore-test.service',
  },
  {
    id: 'timer-certificate-renewal',
    kind: 'HOST_TIMER',
    name: 'Renovação dos certificados internos',
    description: 'Verifica e renova os certificados TLS entre os serviços.',
    file: 'infra/security/movivo-certificate-renewal.timer',
    schedule: 'Todo dia às 05:30 (Brasília), com até 10 min de folga',
    command: 'sudo systemctl start movivo-certificate-renewal.service',
  },
  {
    id: 'timer-docker-prune',
    kind: 'HOST_TIMER',
    name: 'Limpeza semanal do Docker',
    description: 'Remove cache e imagens antigas, preservando a versão atual e a anterior.',
    file: 'infra/vps/maintenance/movivo-docker-prune.timer',
    schedule: 'Domingo às 05:30 (Brasília), com até 20 min de folga',
    command: 'sudo systemctl start movivo-docker-prune.service',
  },
  {
    id: 'timer-vault-unseal',
    kind: 'HOST_TIMER',
    name: 'Recuperar o Vault após reinício',
    description: 'Sobe e destrava o Vault quando a VPS reinicia.',
    file: 'infra/security/movivo-vault-unseal.timer',
    schedule: '1 minuto depois de cada reinício da VPS',
    command: 'sudo systemctl start movivo-vault-unseal.service',
  },
];

export const ALL_SCRIPTS: readonly ScriptDefinition[] = [
  ...CRON_SCRIPTS,
  ...ROUTINE_SCRIPTS,
  ...TERMINAL_SCRIPTS,
  ...INFRA_SCRIPTS,
  ...HOST_TIMERS,
];
