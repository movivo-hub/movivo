'use client';

import { CheckCircle2, Plug, ShieldCheck, XCircle } from 'lucide-react';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { decideConsent, getConsentRequest } from '@/lib/idea-assistant-api';

import { ResourceState, SectorHeader, useControlCenterResource } from '../../control-center-ui';
import { useStepUp } from '../../system/step-up';
import { useAction } from '../form-ui';
import { Notice, Panel } from '../marketing-ui';

const CAN = [
  'Ver as redes da MOVIVO e os números lançados.',
  'Ver a agenda e o banco de ideias do calendário editorial.',
  'Salvar ideias no banco de ideias ou como rascunho.',
  'Registrar o resumo da conversa no histórico do assistente.',
];
const CANNOT = [
  'Ver alunos, conversas, dados de saúde ou financeiro.',
  'Publicar nas redes, apagar posts ou mexer em chaves e na equipe.',
];

export function ConnectorConsent({ request }: { request: string }) {
  const load = useCallback(
    (signal?: AbortSignal) =>
      request
        ? getConsentRequest(request, signal)
        : Promise.reject(new Error('Pedido de conexão inválido.')),
    [request],
  );
  const state = useControlCenterResource(load);
  const action = useAction();
  const stepUp = useStepUp();
  const [done, setDone] = useState<'APPROVED' | 'DENIED' | null>(null);

  const decide = (approve: boolean) =>
    void action.run(async () => {
      const result = await (approve
        ? stepUp.guard(() => decideConsent(request, true))
        : decideConsent(request, false));
      setDone(approve ? 'APPROVED' : 'DENIED');
      window.location.assign(result.data.redirectUrl);
    });

  return (
    <div>
      <SectorHeader title="Conectar um app ao marketing" icon={Plug} />
      {!state.data ? (
        <ResourceState
          loading={state.loading}
          error={state.error}
          forbidden={state.forbidden}
          onRetry={() => void state.refresh()}
        />
      ) : (
        <Panel
          className="mx-auto mt-4 max-w-2xl"
          title={`${state.data.data.clientName} quer acessar o marketing da MOVIVO`}
          description={`Depois de aprovar, você volta para ${state.data.data.redirectHost}. A conexão fica em seu nome e pode ser desfeita no calendário editorial.`}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <List title="Poderá" items={CAN} icon={CheckCircle2} tone="positive" />
            <List title="Não poderá" items={CANNOT} icon={XCircle} tone="negative" />
          </div>
          <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck aria-hidden="true" className="size-4" /> Aprovar pede sua senha e o código
            do autenticador, e fica na auditoria.
          </p>
          {action.error ? (
            <Notice tone="warning" title={action.error} />
          ) : done ? (
            <Notice
              tone="info"
              title={
                done === 'APPROVED' ? 'Aprovado. Voltando ao app…' : 'Recusado. Voltando ao app…'
              }
            />
          ) : null}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10"
              disabled={action.pending || done !== null}
              onClick={() => decide(false)}
            >
              Recusar
            </Button>
            <Button
              type="button"
              className="h-10"
              disabled={action.pending || done !== null}
              onClick={() => decide(true)}
            >
              Aprovar conexão
            </Button>
          </div>
        </Panel>
      )}
      {stepUp.dialog}
    </div>
  );
}

function List({
  title,
  items,
  icon: Icon,
  tone,
}: {
  title: string;
  items: readonly string[];
  icon: typeof CheckCircle2;
  tone: 'positive' | 'negative';
}) {
  return (
    <div className="rounded-xl border border-border p-3">
      <span className="text-label font-medium">{title}</span>
      <ul className="mt-2 grid gap-1.5 text-xs text-muted-foreground">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <Icon
              aria-hidden="true"
              className={
                tone === 'positive'
                  ? 'mt-0.5 size-3.5 shrink-0 text-[#0a7d52] dark:text-verde-pulso'
                  : 'mt-0.5 size-3.5 shrink-0 text-[#b4441f] dark:text-coral'
              }
            />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
