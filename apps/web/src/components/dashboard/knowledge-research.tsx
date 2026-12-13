'use client';

import type { KnowledgeResearchResponse, KnowledgeSuggestion } from '@movivo/shared';
import { ExternalLink } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
  getKnowledgeResearch,
  requestKnowledgeResearch,
  reviewKnowledgeSuggestion,
} from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import { CONTROL_H, FOCUS_RING, StatusBadge, type StatusTone } from './control-center-table';
import { ResourceState, useControlCenterResource } from './control-center-ui';
import { KNOWLEDGE_CHANGED_EVENT } from './knowledge-base-shell';
import { PanelHeader } from './knowledge-ui';

const SUGGESTION_STATUS: Record<
  KnowledgeSuggestion['status'],
  { label: string; tone: StatusTone }
> = {
  PENDING: { label: 'Aguardando decisão', tone: 'attention' },
  APPROVED: { label: 'Adicionado à base', tone: 'positive' },
  REJECTED: { label: 'Recusado', tone: 'quiet' },
};

const DOMAIN_LABEL = { TRAINING: 'Treino', NUTRITION: 'Nutrição' } as const;

function reference(suggestion: KnowledgeSuggestion): string {
  return [
    suggestion.authors,
    suggestion.journal,
    suggestion.year ? String(suggestion.year) : '',
    suggestion.publicationType,
  ]
    .filter(Boolean)
    .join(' · ');
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));
}

function SuggestionCard({
  suggestion,
  canReview,
  busy,
  onReview,
}: {
  suggestion: KnowledgeSuggestion;
  canReview: boolean;
  busy: boolean;
  onReview: (decision: 'APPROVED' | 'REJECTED') => void;
}) {
  const status = SUGGESTION_STATUS[suggestion.status];
  return (
    <li className="space-y-3 px-4 py-4 @2xl:px-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-label font-medium break-words">{suggestion.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{reference(suggestion)}</p>
          {suggestion.gap ? (
            <p className="mt-1 text-xs text-muted-foreground">Tema: {suggestion.gap}</p>
          ) : null}
        </div>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </div>
      <p className="text-label">{suggestion.summary}</p>
      <ul className="list-disc space-y-1 pl-5 text-label text-muted-foreground">
        {suggestion.keyPoints.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={suggestion.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'inline-flex items-center gap-1.5 text-label font-medium underline-offset-4 hover:underline',
            FOCUS_RING,
          )}
        >
          Ver no PubMed
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
        {suggestion.status === 'PENDING' && canReview ? (
          <div className="ml-auto flex gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => onReview('REJECTED')}
            >
              Recusar
            </Button>
            <Button type="button" disabled={busy} onClick={() => onReview('APPROVED')}>
              Adicionar à base
            </Button>
          </div>
        ) : null}
        {suggestion.status !== 'PENDING' && suggestion.reviewer ? (
          <p className="ml-auto text-xs text-muted-foreground">
            {suggestion.reviewer}
            {suggestion.reviewedAt ? ` · ${dateLabel(suggestion.reviewedAt)}` : ''}
          </p>
        ) : null}
      </div>
    </li>
  );
}

function TopicForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (topic: string, domain: 'TRAINING' | 'NUTRITION') => void;
}) {
  const [topic, setTopic] = useState('');
  const [domain, setDomain] = useState<'TRAINING' | 'NUTRITION'>('TRAINING');
  const valid = topic.trim().length >= 8;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    onSubmit(topic.trim(), domain);
    setTopic('');
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 grow space-y-1">
        <span className="text-xs font-medium text-muted-foreground">Tema para pesquisar</span>
        <input
          value={topic}
          maxLength={200}
          onChange={(event) => setTopic(event.target.value)}
          placeholder="Ex.: exercício resistido na dor patelofemoral"
          className={cn(
            'w-full rounded-md border border-input bg-background px-3 text-label',
            CONTROL_H,
            FOCUS_RING,
          )}
        />
      </label>
      <label className="space-y-1">
        <span className="text-xs font-medium text-muted-foreground">Área</span>
        <select
          value={domain}
          onChange={(event) => setDomain(event.target.value as 'TRAINING' | 'NUTRITION')}
          className={cn(
            'w-full cursor-pointer rounded-md border border-input bg-background px-3 text-label',
            CONTROL_H,
            FOCUS_RING,
          )}
        >
          <option value="TRAINING">Treino</option>
          <option value="NUTRITION">Nutrição</option>
        </select>
      </label>
      <Button type="submit" disabled={busy || !valid}>
        Pesquisar
      </Button>
    </form>
  );
}

export function KnowledgeResearchPanel({
  canRequest = false,
  canReview = false,
}: {
  canRequest?: boolean;
  canReview?: boolean;
}) {
  const load = useCallback((signal?: AbortSignal) => getKnowledgeResearch(signal), []);
  const { data, error, forbidden, loading, refresh } = useControlCenterResource(load);
  const [current, setCurrent] = useState<KnowledgeResearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const view = current ?? data;
  if (!view) {
    return (
      <ResourceState
        loading={loading}
        error={error}
        forbidden={forbidden}
        onRetry={() => void refresh()}
      />
    );
  }

  const run = async (work: () => Promise<KnowledgeResearchResponse>, done: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      setCurrent(await work());
      setFeedback({ tone: 'ok', text: done });
      window.dispatchEvent(new Event(KNOWLEDGE_CHANGED_EVENT));
    } catch (cause) {
      setFeedback({
        tone: 'error',
        text: cause instanceof Error ? cause.message : 'Não foi possível concluir a ação.',
      });
    } finally {
      setBusy(false);
    }
  };

  const review = (suggestionId: string) => (decision: 'APPROVED' | 'REJECTED') =>
    void run(
      () => reviewKnowledgeSuggestion({ suggestionId, decision }),
      decision === 'APPROVED' ? 'Artigo adicionado à base.' : 'Sugestão recusada.',
    );

  const pending = view.data.suggestions.filter((item) => item.status === 'PENDING');
  const reviewed = view.data.suggestions.filter((item) => item.status !== 'PENDING');
  const openGaps = view.data.gaps.filter((gap) => gap.status === 'OPEN');

  return (
    <section aria-labelledby="knowledge-research-title" className="space-y-6">
      <PanelHeader
        id="knowledge-research-title"
        title="Pesquisa de evidências"
        description="Toda semana o agente de pesquisa busca no PubMed revisões, consensos e diretrizes sobre os temas que faltaram na base ao explicar um protocolo ao aluno. Nada entra na base sem a sua aprovação."
      />

      {canRequest ? (
        <TopicForm
          busy={busy}
          onSubmit={(topic, domain) =>
            void run(
              () => requestKnowledgeResearch({ topic, domain }),
              'Tema registrado. As sugestões aparecem aqui em alguns minutos.',
            )
          }
        />
      ) : null}

      {feedback ? (
        <p
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'text-label',
            feedback.tone === 'error' ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {feedback.text}
        </p>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-label font-semibold">Sugestões para avaliar ({pending.length})</h3>
        {pending.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-label text-muted-foreground">
            Nenhuma sugestão aguardando decisão.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {pending.map((suggestion) => (
              <SuggestionCard
                key={suggestion.id}
                suggestion={suggestion}
                canReview={canReview}
                busy={busy}
                onReview={review(suggestion.id)}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-label font-semibold">
          Temas sem evidência na base ({openGaps.length})
        </h3>
        {view.data.gaps.length === 0 ? (
          <p className="text-label text-muted-foreground">Nenhum tema registrado ainda.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {view.data.gaps.map((gap) => (
              <li
                key={gap.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 @2xl:px-5"
              >
                <div className="min-w-0">
                  <p className="text-label break-words">{gap.concern}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {DOMAIN_LABEL[gap.domain]} · busca: {gap.query} · {gap.occurrences}{' '}
                    {gap.occurrences === 1 ? 'ocorrência' : 'ocorrências'}
                  </p>
                </div>
                <StatusBadge tone={gap.status === 'OPEN' ? 'attention' : 'neutral'}>
                  {gap.status === 'OPEN' ? 'Na fila da pesquisa' : 'Pesquisado'}
                </StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </div>

      {reviewed.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-label font-semibold">Já avaliadas</h3>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {reviewed.map((suggestion) => (
              <SuggestionCard
                key={suggestion.id}
                suggestion={suggestion}
                canReview={false}
                busy={busy}
                onReview={review(suggestion.id)}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
