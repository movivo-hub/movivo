import type { ExceptionDetail } from '@movivo/shared';

type Conversation = NonNullable<ExceptionDetail['conversation']>;
type SwapContext = NonNullable<ExceptionDetail['swapContext']>;
type Message = Conversation['messages'][number];

const REASON_LABEL: Record<string, string> = {
  EQUIPMENT: 'sem o equipamento',
  DISCOMFORT: 'incômodo ou dor',
  PREFERENCE: 'preferência do aluno',
  DIFFICULTY: 'dificuldade de execução',
  OTHER: 'outro motivo',
};

const SCOPE_LABEL: Record<string, string> = {
  PLAN: 'no protocolo',
  NEXT_SESSION: 'só na próxima sessão',
};

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'horário não informado' : dateTime.format(date);
}

function authorOf(message: Message, studentName: string | null): string {
  if (message.direction === 'INBOUND') return studentName ?? 'Aluno';
  if (message.origin === 'PROFESSIONAL') return 'Equipe profissional';
  return 'Movivo';
}

export function SwapRequestContext({
  from,
  to,
  context,
  requestedByStudent,
}: {
  from: string | null;
  to: string | null;
  context: SwapContext | null;
  requestedByStudent: boolean;
}) {
  const rows: { label: string; value: string }[] = [
    ...(context?.sessionTitle ? [{ label: 'Sessão', value: context.sessionTitle }] : []),
    ...(context?.reason
      ? [{ label: 'Motivo', value: REASON_LABEL[context.reason] ?? context.reason }]
      : []),
    ...(context?.scope
      ? [{ label: 'Alcance', value: SCOPE_LABEL[context.scope] ?? context.scope }]
      : []),
  ];
  if (!from && !to && rows.length === 0) return null;
  return (
    <section
      aria-labelledby="swap-request-title"
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <h2 id="swap-request-title" className="text-h3 font-semibold">
        Pedido de troca
      </h2>
      {from ? (
        <div
          className="mt-3 flex flex-wrap items-center gap-3 text-body"
          aria-label={to ? `Troca: ${from} por ${to}` : `Troca de ${from} sem equivalente`}
        >
          <span className="min-w-0 break-words rounded-lg bg-secondary px-3 py-1.5 font-medium line-through decoration-2">
            {from}
          </span>
          <span aria-hidden="true" className="text-muted-foreground">
            →
          </span>
          {to ? (
            <span className="min-w-0 break-words rounded-lg bg-accent px-3 py-1.5 font-semibold text-accent-foreground">
              {to}
            </span>
          ) : (
            <span className="rounded-lg border border-dashed border-coral px-3 py-1.5 font-semibold text-foreground">
              sem equivalente seguro no catálogo
            </span>
          )}
          {to && requestedByStudent ? (
            <span className="text-label text-muted-foreground">pedido pelo aluno</span>
          ) : null}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <dl className="mt-4 grid gap-x-6 gap-y-2 text-label sm:grid-cols-3">
          {rows.map((row) => (
            <div key={row.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{row.label}</dt>
              <dd className="break-words">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

export function CaseConversation({
  conversation,
  studentName,
}: {
  conversation: Conversation;
  studentName: string | null;
}) {
  const before = conversation.messages.filter((m) => !m.afterCase);
  const after = conversation.messages.filter((m) => m.afterCase);
  const bubble = (message: Message) => (
    <li
      key={message.id}
      className={`max-w-3xl rounded-lg p-3 ${message.direction === 'INBOUND' ? 'bg-secondary' : 'bg-accent'}`}
    >
      <div className="flex flex-wrap justify-between gap-2 font-mono text-xs text-muted-foreground">
        <span>{authorOf(message, studentName)}</span>
        <time dateTime={message.createdAt}>{formatDate(message.createdAt)}</time>
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words text-label leading-relaxed">
        {message.content}
      </p>
    </li>
  );
  return (
    <section
      aria-labelledby="case-conversation-title"
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="case-conversation-title" className="text-h3 font-semibold">
          Conversa
        </h2>
        <span className="font-mono text-xs text-muted-foreground">
          Caso aberto {formatDate(conversation.caseAt)}
        </span>
      </div>
      {conversation.messages.length === 0 ? (
        <p className="mt-4 text-label text-muted-foreground">
          Nenhuma mensagem do WhatsApp em volta deste pedido.
        </p>
      ) : (
        <ol className="mt-4 space-y-3">
          {before.map(bubble)}
          <li
            aria-label="Abertura do caso"
            className="flex items-center gap-3 font-mono text-xs text-muted-foreground"
          >
            <span className="h-px flex-1 bg-border" />
            Caso aberto aqui
            <span className="h-px flex-1 bg-border" />
          </li>
          {after.map(bubble)}
        </ol>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Até 20 mensagens antes do pedido e 10 depois. A leitura fica registrada na auditoria.
      </p>
    </section>
  );
}
