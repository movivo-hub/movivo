'use client';

import {
  CONTENT_PILLAR_LABELS,
  POST_FORMAT_LABELS,
  type AssistantIdea,
  type IdeaChatChannel,
  type IdeaChatDetailResponse,
  type IdeaChatMessage,
  type IdeaChatSummary,
} from '@movivo/shared';
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  Lightbulb,
  Pencil,
  Plug,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Unplug,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
  createIdeaChat,
  deleteIdeaChat,
  getConnectorInfo,
  getIdeaChat,
  listIdeaChats,
  revokeConnector,
  saveChatIdea,
  sendIdeaMessage,
  updateIdeaChat,
} from '@/lib/idea-assistant-api';
import { cn } from '@/lib/utils';

import { StatusBadge } from '../../control-center-table';
import { useControlCenterResource } from '../../control-center-ui';
import { relativeTime } from '../../system/system-ui';
import { CopyButton, FormDialog, FormField, INPUT_CLASS, useAction } from '../form-ui';
import { Notice, Panel, PanelTabs } from '../marketing-ui';

type Mode = IdeaChatChannel;
type Detail = IdeaChatDetailResponse['data'];
const MODE_KEY = 'movivo.ideas.mode';

export const ASSISTANT_ANCHOR = 'assistente-de-ideias';

export function IdeaAssistant({ canWrite, onSaved }: { canWrite: boolean; onSaved: () => void }) {
  const [mode, setMode] = useState<Mode>('PANEL');
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(MODE_KEY);
    if (stored === 'PANEL' || stored === 'CONNECTOR') setMode(stored);
  }, []);

  const loadList = useCallback(
    (signal?: AbortSignal) => listIdeaChats(archived, signal),
    [archived],
  );
  const list = useControlCenterResource(loadList);
  const chats = (list.data?.data.chats ?? []).filter((chat) => chat.channel === mode);

  const open = useCallback(async (id: string | null) => {
    setSelected(id);
    setDetail(null);
    if (!id) return;
    try {
      setDetail((await getIdeaChat(id)).data);
    } catch (error) {
      setNotice({
        ok: false,
        text: error instanceof Error ? error.message : 'Não foi possível abrir.',
      });
    }
  }, []);

  const changeMode = (next: Mode) => {
    setMode(next);
    window.localStorage.setItem(MODE_KEY, next);
    void open(null);
  };

  const refreshAll = (next?: Detail) => {
    if (next) setDetail(next);
    void list.refresh();
  };

  const startChat = async () => {
    try {
      const created = await createIdeaChat();
      setArchived(false);
      setSelected(created.data.chat.id);
      setDetail(created.data);
      void list.refresh();
    } catch (error) {
      setNotice({
        ok: false,
        text: error instanceof Error ? error.message : 'Não foi possível criar.',
      });
    }
  };

  const geminiReady = list.data?.data.geminiReady ?? true;

  return (
    <Panel
      id={ASSISTANT_ANCHOR}
      className="mt-4"
      title="Assistente de ideias"
      description={
        mode === 'PANEL'
          ? `Converse aqui com o Gemini (${list.data?.data.geminiModel ?? 'plano gratuito'}). Ele vê as redes, a agenda e o banco de ideias.`
          : 'Converse no seu Claude ou ChatGPT: o conector lê o marketing da MOVIVO e salva as ideias aqui.'
      }
      actions={
        <PanelTabs<Mode>
          label="Forma de usar o assistente"
          value={mode}
          onChange={changeMode}
          tabs={[
            { id: 'PANEL', label: 'Gemini no painel' },
            { id: 'CONNECTOR', label: 'Claude ou ChatGPT' },
          ]}
        />
      }
    >
      {notice ? <Notice tone={notice.ok ? 'info' : 'warning'} title={notice.text} /> : null}
      {mode === 'PANEL' && list.data && !geminiReady ? (
        <Notice tone="setup" title="O Gemini ainda não está configurado">
          Cadastre a chave em{' '}
          <Link href="/dashboard/sistema/integracao" className="underline">
            Sistema → Integrações &amp; Chaves
          </Link>{' '}
          (crie em aistudio.google.com).
        </Notice>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside
          aria-label="Conversas"
          className="grid content-start gap-2 border-b border-border pb-4 lg:border-r lg:border-b-0 lg:pr-4 lg:pb-0"
        >
          <div className="flex items-center justify-between gap-2">
            <PanelTabs<'ACTIVE' | 'ARCHIVED'>
              label="Situação das conversas"
              value={archived ? 'ARCHIVED' : 'ACTIVE'}
              onChange={(value) => {
                setArchived(value === 'ARCHIVED');
                void open(null);
              }}
              tabs={[
                { id: 'ACTIVE', label: 'Ativas' },
                { id: 'ARCHIVED', label: 'Arquivadas' },
              ]}
            />
            {mode === 'PANEL' && canWrite && !archived ? (
              <Button
                type="button"
                className="h-8 px-2.5 text-xs"
                onClick={() => void startChat()}
                disabled={!geminiReady}
              >
                <Plus aria-hidden="true" /> Nova
              </Button>
            ) : null}
          </div>
          {mode === 'CONNECTOR' ? (
            <button
              type="button"
              onClick={() => void open(null)}
              className={cn(
                'flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-xs',
                selected === null && 'border-[#0a7d52] dark:border-verde-pulso',
              )}
            >
              <Plug aria-hidden="true" className="size-4" /> Configurar o conector
            </button>
          ) : null}
          <ChatList
            chats={chats}
            selected={selected}
            loading={list.loading && !list.data}
            empty={
              archived
                ? 'Nenhuma conversa arquivada.'
                : mode === 'PANEL'
                  ? 'Nenhuma conversa ainda. Comece uma nova.'
                  : 'O que o conector salvar aparece aqui.'
            }
            onOpen={(id) => void open(id)}
          />
        </aside>

        <section aria-label="Conversa" className="min-w-0">
          {selected && detail ? (
            <ChatThread
              key={detail.chat.id}
              detail={detail}
              canWrite={canWrite}
              onChanged={refreshAll}
              onDeleted={(message) => {
                setNotice({ ok: true, text: message });
                void open(null);
                void list.refresh();
              }}
              onIdeaSaved={(message) => {
                setNotice({ ok: true, text: message });
                onSaved();
              }}
            />
          ) : selected ? (
            <div className="h-64 animate-pulse rounded-xl bg-muted" />
          ) : mode === 'CONNECTOR' ? (
            <ConnectorSetup canWrite={canWrite} />
          ) : (
            <EmptyThread canWrite={canWrite && geminiReady} onStart={() => void startChat()} />
          )}
        </section>
      </div>
    </Panel>
  );
}

function ChatList({
  chats,
  selected,
  loading,
  empty,
  onOpen,
}: {
  chats: readonly IdeaChatSummary[];
  selected: string | null;
  loading: boolean;
  empty: string;
  onOpen: (id: string) => void;
}) {
  if (loading) return <div className="h-40 animate-pulse rounded-xl bg-muted" />;
  if (!chats.length)
    return <p className="py-6 text-center text-xs text-muted-foreground">{empty}</p>;
  return (
    <ul className="grid max-h-[30rem] gap-1 overflow-y-auto pr-1">
      {chats.map((chat) => (
        <li key={chat.id}>
          <button
            type="button"
            aria-current={chat.id === selected ? 'true' : undefined}
            onClick={() => onOpen(chat.id)}
            className={cn(
              'grid w-full gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-secondary/60',
              chat.id === selected && 'bg-secondary',
            )}
          >
            <span className="truncate text-label font-medium">{chat.title}</span>
            <span className="truncate text-[11px] text-muted-foreground">
              {relativeTime(chat.lastMessageAt)}
              {chat.ideasCount ? ` · ${chat.ideasCount} ideia(s), ${chat.savedCount} salva(s)` : ''}
              {chat.clientName ? ` · ${chat.clientName}` : ''}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function EmptyThread({ canWrite, onStart }: { canWrite: boolean; onStart: () => void }) {
  return (
    <div className="grid h-full min-h-64 place-items-center rounded-xl border border-dashed border-border p-6 text-center">
      <div className="grid justify-items-center gap-2">
        <Sparkles aria-hidden="true" className="size-6 text-[#0a7d52] dark:text-verde-pulso" />
        <p className="text-label font-medium">Peça ideias, pautas, ganchos ou legendas</p>
        <p className="max-w-sm text-xs text-muted-foreground">
          Ex.: “10 ideias de vídeo curto para dezembro, equilibrando os pilares” ou “o que postar na
          semana que está vazia?”. A conversa fica salva para continuar depois.
        </p>
        {canWrite ? (
          <Button type="button" className="mt-2 h-9" onClick={onStart}>
            <Plus aria-hidden="true" /> Nova conversa
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function ChatThread({
  detail,
  canWrite,
  onChanged,
  onDeleted,
  onIdeaSaved,
}: {
  detail: Detail;
  canWrite: boolean;
  onChanged: (next?: Detail) => void;
  onDeleted: (message: string) => void;
  onIdeaSaved: (message: string) => void;
}) {
  const { chat } = detail;
  const [messages, setMessages] = useState<IdeaChatMessage[]>(detail.messages);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const canChat = canWrite && chat.channel === 'PANEL' && !chat.archived;

  useEffect(() => setMessages(detail.messages), [detail.messages]);
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: 'nearest' });
  }, [messages.length, sending]);

  const send = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setError('');
    setText('');
    if (box.current) box.current.style.height = '';
    setMessages((current) => [
      ...current,
      {
        id: `local-${current.length}`,
        role: 'USER',
        content,
        ideas: [],
        model: null,
        failed: false,
        createdAt: new Date().toISOString(),
      },
    ]);
    try {
      const response = await sendIdeaMessage(chat.id, content);
      onChanged(response.data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível enviar.');
      setText(content);
      setMessages(detail.messages);
    } finally {
      setSending(false);
    }
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const archive = async () => {
    try {
      onChanged((await updateIdeaChat(chat.id, { archived: !chat.archived })).data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível arquivar.');
    }
  };

  return (
    <div className="grid gap-3">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <div className="min-w-0">
          <h3 className="truncate text-label font-semibold">{chat.title}</h3>
          <p className="text-[11px] text-muted-foreground">
            {chat.channel === 'PANEL'
              ? 'Gemini no painel'
              : `Conector · ${chat.clientName ?? 'app'}`}
            {chat.createdByName ? ` · ${chat.createdByName}` : ''}
            {chat.archived ? ' · arquivada' : ''}
          </p>
        </div>
        {canWrite ? (
          <div className="flex items-center gap-1">
            <IconButton label="Renomear conversa" icon={Pencil} onClick={() => setRenaming(true)} />
            <IconButton
              label={chat.archived ? 'Desarquivar conversa' : 'Arquivar conversa'}
              icon={chat.archived ? ArchiveRestore : Archive}
              onClick={() => void archive()}
            />
            <IconButton
              label="Excluir conversa"
              icon={Trash2}
              danger
              onClick={() => setDeleting(true)}
            />
          </div>
        ) : null}
      </header>

      <ol
        aria-label="Mensagens"
        className="grid max-h-[32rem] min-h-48 content-start gap-3 overflow-y-auto pr-1"
      >
        {messages.length === 0 ? (
          <li className="py-10 text-center text-xs text-muted-foreground">
            {chat.channel === 'PANEL'
              ? 'Escreva a primeira mensagem abaixo.'
              : 'Nada registrado ainda.'}
          </li>
        ) : null}
        {messages.map((message) => (
          <MessageItem
            key={message.id}
            message={message}
            chatId={chat.id}
            canWrite={canWrite}
            onSaved={(text, updated) => {
              setMessages((current) =>
                current.map((item) => (item.id === updated.id ? updated : item)),
              );
              onIdeaSaved(text);
            }}
          />
        ))}
        {sending ? (
          <li className="flex items-center gap-2 text-xs text-muted-foreground">
            <Bot aria-hidden="true" className="size-4 animate-pulse" /> O Gemini está pensando…
          </li>
        ) : null}
        <div ref={bottom} />
      </ol>

      {error ? (
        <p role="alert" className="text-xs text-[#b4441f] dark:text-coral">
          {error}
        </p>
      ) : null}

      {canChat ? (
        <div className="flex items-end gap-2">
          <label htmlFor={`msg-${chat.id}`} className="sr-only">
            Mensagem para o assistente
          </label>
          <textarea
            ref={box}
            id={`msg-${chat.id}`}
            rows={2}
            maxLength={4000}
            className={cn(INPUT_CLASS, 'max-h-48 min-h-16 resize-none py-2')}
            onInput={(event) => {
              const box = event.currentTarget;
              box.style.height = 'auto';
              box.style.height = `${Math.min(box.scrollHeight, 192)}px`;
            }}
            placeholder="Escreva e aperte Enter (Shift+Enter quebra a linha)"
            value={text}
            disabled={sending}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKey}
          />
          <Button
            type="button"
            className="h-11 shrink-0"
            disabled={sending || !text.trim()}
            onClick={() => void send()}
          >
            <Send aria-hidden="true" /> Enviar
          </Button>
        </div>
      ) : chat.channel === 'CONNECTOR' ? (
        <p className="text-xs text-muted-foreground">
          Esta conversa acontece no {chat.clientName ?? 'app conectado'}; aqui fica o registro do
          que foi salvo.
        </p>
      ) : chat.archived ? (
        <p className="text-xs text-muted-foreground">Desarquive para continuar a conversa.</p>
      ) : null}

      <RenameDialog
        open={renaming}
        title={chat.title}
        onClose={() => setRenaming(false)}
        onSave={async (title) => onChanged((await updateIdeaChat(chat.id, { title })).data)}
      />
      <DeleteDialog
        open={deleting}
        title={chat.title}
        onClose={() => setDeleting(false)}
        onDelete={async () => onDeleted((await deleteIdeaChat(chat.id)).data.message)}
      />
    </div>
  );
}

function MessageItem({
  message,
  chatId,
  canWrite,
  onSaved,
}: {
  message: IdeaChatMessage;
  chatId: string;
  canWrite: boolean;
  onSaved: (text: string, updated: IdeaChatMessage) => void;
}) {
  if (message.role === 'USER') {
    return (
      <li className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-secondary px-3 py-2 text-label whitespace-pre-wrap">
        {message.content}
      </li>
    );
  }
  return (
    <li className="grid max-w-[95%] gap-2">
      <p
        className={cn(
          'text-label whitespace-pre-wrap',
          message.role === 'TOOL' && 'text-xs text-muted-foreground',
          message.failed && 'text-[#b4441f] dark:text-coral',
        )}
      >
        {message.content}
      </p>
      {message.ideas.length ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {message.ideas.map((idea, index) => (
            <IdeaCard
              key={`${message.id}-${index}`}
              idea={idea}
              canWrite={canWrite}
              onSave={async (status) => {
                const result = await saveChatIdea(chatId, message.id, index, status);
                onSaved(result.data.message, {
                  ...message,
                  ideas: message.ideas.map((item, i) =>
                    i === index ? { ...item, savedPostId: result.data.postId ?? 'salvo' } : item,
                  ),
                });
              }}
            />
          ))}
        </ul>
      ) : null}
      {message.model ? (
        <span className="text-[10px] text-muted-foreground">{message.model}</span>
      ) : null}
    </li>
  );
}

function IdeaCard({
  idea,
  canWrite,
  onSave,
}: {
  idea: AssistantIdea;
  canWrite: boolean;
  onSave: (status: 'IDEA' | 'DRAFT') => Promise<void>;
}) {
  const action = useAction();
  return (
    <li className="grid gap-1.5 rounded-xl border border-border p-3">
      <span className="flex items-start gap-2">
        <Lightbulb
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-[#0a7d52] dark:text-verde-pulso"
        />
        <span className="text-label font-medium">{idea.title}</span>
      </span>
      {idea.angle ? <span className="text-xs text-muted-foreground">{idea.angle}</span> : null}
      <span className="flex flex-wrap gap-1 text-[10px] text-muted-foreground">
        <span className="rounded bg-secondary px-1.5 py-0.5">
          {POST_FORMAT_LABELS[idea.format]}
        </span>
        <span className="rounded bg-secondary px-1.5 py-0.5">
          {CONTENT_PILLAR_LABELS[idea.pillar]}
        </span>
      </span>
      {idea.savedPostId ? (
        <span className="flex items-center gap-1 text-xs text-[#0a7d52] dark:text-verde-pulso">
          <Check aria-hidden="true" className="size-3.5" /> Salva no calendário
        </span>
      ) : canWrite ? (
        <span className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            variant="outline"
            className="h-7 px-2 text-[11px]"
            disabled={action.pending}
            onClick={() => void action.run(() => onSave('IDEA'))}
          >
            Banco de ideias
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-7 px-2 text-[11px]"
            disabled={action.pending}
            onClick={() => void action.run(() => onSave('DRAFT'))}
          >
            Criar rascunho
          </Button>
        </span>
      ) : null}
      {action.error ? (
        <span className="text-[11px] text-[#b4441f] dark:text-coral">{action.error}</span>
      ) : null}
    </li>
  );
}

function ConnectorSetup({ canWrite }: { canWrite: boolean }) {
  const load = useCallback((signal?: AbortSignal) => getConnectorInfo(signal), []);
  const info = useControlCenterResource(load);
  const action = useAction();
  const data = info.data?.data;

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <span className="text-xs font-semibold">Endereço do conector</span>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-3 py-2 font-mono text-[12px]">
            {data?.mcpUrl ?? 'carregando…'}
          </code>
          {data ? <CopyButton text={data.mcpUrl} /> : null}
        </div>
        <p className="text-xs text-muted-foreground">
          O endereço precisa estar na internet: o Claude e o ChatGPT não alcançam um ambiente local.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Steps
          title="No Claude"
          steps={[
            'Configurações → Conectores → Adicionar conector personalizado.',
            'Cole o endereço acima e salve.',
            'Clique em Conectar: abre o login da MOVIVO.',
            'Entre, confirme com o autenticador e aprove.',
            'Na conversa, peça: “use a MOVIVO para ver o calendário e salvar as ideias”.',
          ]}
        />
        <Steps
          title="No ChatGPT"
          steps={[
            'Configurações → Apps e conectores → Avançado → ative o modo de desenvolvedor.',
            'Crie um conector com o endereço acima (autenticação OAuth).',
            'Conecte: abre o login da MOVIVO.',
            'Entre, confirme com o autenticador e aprove.',
            'Na conversa, escolha o conector da MOVIVO nas ferramentas.',
          ]}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Os nomes dos menus mudam com o tempo e o recurso de conector personalizado depende do plano
        de cada conta. O conector só lê e grava marketing: nada de aluno, saúde, financeiro ou
        chaves.
      </p>

      <div className="grid gap-2">
        <span className="text-xs font-semibold">Conexões ativas</span>
        {data && !data.grants.length ? (
          <p className="text-xs text-muted-foreground">Nenhum app conectado ainda.</p>
        ) : null}
        <ul className="divide-y divide-border rounded-xl border border-border">
          {(data?.grants ?? []).map((grant) => (
            <li key={grant.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <span className="min-w-0">
                <span className="block truncate text-label font-medium">
                  {grant.clientName}
                  {grant.isMine ? (
                    <span className="ml-1 text-xs text-muted-foreground">(sua)</span>
                  ) : null}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {grant.staffName ?? 'Conta removida'} · conectado {relativeTime(grant.createdAt)}
                  {grant.lastUsedAt ? ` · usado ${relativeTime(grant.lastUsedAt)}` : ''}
                </span>
              </span>
              {canWrite ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 shrink-0 px-2 text-xs text-[#b4441f] dark:text-coral"
                  disabled={action.pending}
                  onClick={() =>
                    void action.run(async () => {
                      await revokeConnector(grant.id);
                      await info.refresh();
                    })
                  }
                >
                  <Unplug aria-hidden="true" /> Desconectar
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {action.error ? (
          <p className="text-xs text-[#b4441f] dark:text-coral">{action.error}</p>
        ) : null}
      </div>
      {info.error ? <StatusBadge tone="attention">{info.error}</StatusBadge> : null}
    </div>
  );
}

function Steps({ title, steps }: { title: string; steps: readonly string[] }) {
  return (
    <div className="rounded-xl border border-border p-3">
      <span className="text-label font-medium">{title}</span>
      <ol className="mt-2 grid list-decimal gap-1 pl-4 text-xs text-muted-foreground">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  );
}

function IconButton({
  label,
  icon: Icon,
  onClick,
  danger = false,
}: {
  label: string;
  icon: typeof Archive;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn('size-8 p-0', danger && 'text-[#b4441f] dark:text-coral')}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}

function RenameDialog({
  open,
  title,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onSave: (title: string) => Promise<void>;
}) {
  const [value, setValue] = useState(title);
  const action = useAction();
  useEffect(() => setValue(title), [title, open]);
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => (next ? null : onClose())}
      title="Renomear conversa"
      submitLabel="Salvar"
      pending={action.pending}
      error={action.error}
      onSubmit={() =>
        void action.run(async () => {
          if (!value.trim()) throw new Error('Dê um nome à conversa.');
          await onSave(value.trim());
          onClose();
        })
      }
    >
      <FormField label="Nome">
        {(id) => (
          <input
            id={id}
            className={INPUT_CLASS}
            maxLength={120}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        )}
      </FormField>
    </FormDialog>
  );
}

function DeleteDialog({
  open,
  title,
  onClose,
  onDelete,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onDelete: () => Promise<void>;
}) {
  const action = useAction();
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => (next ? null : onClose())}
      title="Excluir conversa?"
      description={`"${title}" e todas as mensagens somem de vez. As ideias já salvas no calendário continuam lá. Para só tirar da lista, use Arquivar.`}
      submitLabel="Excluir"
      destructive
      pending={action.pending}
      error={action.error}
      onSubmit={() =>
        void action.run(async () => {
          await onDelete();
          onClose();
        })
      }
    >
      {null}
    </FormDialog>
  );
}
