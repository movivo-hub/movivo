'use client';

import { KeyRound, Loader2, MessageSquare, ShieldCheck, Unplug, Wifi } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  SECRET_CATALOG,
  SECRET_GROUP_LABELS,
  SECRET_GROUPS,
  type ControlCenterIntegrationResponse,
  type SecretDefinition,
  type SecretEntry,
  type SystemSecretsResponse,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import {
  ControlCenterApiError,
  createWhatsappInstance,
  getIntegration,
} from '@/lib/control-center-api';
import { getSystemSecrets, logoutWhatsapp, setSecret, testSecret } from '@/lib/system-api';
import { cn } from '@/lib/utils';

import { StatusBadge } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { FormDialog, FormField, INPUT_CLASS, useAction } from '../marketing/form-ui';
import { KpiStrip, MarketingSkeleton, Notice, Panel, PanelGrid } from '../marketing/marketing-ui';
import { useStepUp } from './step-up';
import { relativeTime } from './system-ui';

const WHATSAPP_LABEL = {
  CONNECTED: 'Conectado',
  CONNECTING: 'Aguardando leitura',
  DISCONNECTED: 'Desconectado',
  NOT_CONFIGURED: 'Não configurado',
} as const;

function HealthyDot({ label }: { label: string }) {
  return (
    <span
      title={label}
      className="inline-block size-2 shrink-0 rounded-full bg-[#0a7d52] dark:bg-verde-pulso"
    >
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function IntegrationsDashboard() {
  const loadSecrets = useCallback((signal?: AbortSignal) => getSystemSecrets(signal), []);
  const secrets = useControlCenterResource(loadSecrets);
  const [editing, setEditing] = useState<SecretDefinition | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const stepUp = useStepUp();

  if (!secrets.data) {
    return secrets.loading && !secrets.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={secrets.loading}
        error={secrets.error}
        forbidden={secrets.forbidden}
        onRetry={() => void secrets.refresh()}
      />
    );
  }
  const data = secrets.data.data;
  const entries = new Map(data.entries.map((entry) => [entry.key, entry]));

  const act = async (
    key: string,
    task: () => Promise<{ data: { ok: boolean; message: string } }>,
  ) => {
    setBusy(key);
    setNotice(null);
    try {
      const result = await stepUp.guard(task);
      setNotice({ ok: result.data.ok, text: result.data.message });
      void secrets.refresh();
    } catch (error) {
      setNotice({
        ok: false,
        text: error instanceof Error ? error.message : 'Não foi possível concluir.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <SectorHeader
        title="Integrações & Chaves"
        icon={KeyRound}
        meta={secrets.data.meta}
        refreshing={secrets.loading}
        onRefresh={() => void secrets.refresh()}
      />
      {notice ? <Notice tone={notice.ok ? 'info' : 'warning'} title={notice.text} /> : null}

      <Summary data={data} />

      <PanelGrid>
        <WhatsappPanel />
        <Panel
          title="Como as chaves ficam protegidas"
          description="Trocar uma chave aqui vale na hora, sem novo deploy."
        >
          <ul className="grid gap-2.5 text-xs text-muted-foreground">
            {[
              'O valor nunca volta para a tela: nem para quem cadastrou.',
              'Fica cifrado no banco (Vault em produção); o banco recusa valor em texto puro.',
              'Trocar pede senha e código do autenticador; vale 5 minutos nesta sessão.',
              'Antes de salvar, a chave é testada no provedor; recusada não é salva.',
              'Toda troca, teste e remoção fica na auditoria (sem o valor).',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <ShieldCheck
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-[#0a7d52] dark:text-verde-pulso"
                />
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-4 mb-2 text-xs font-semibold">
            Segredos de infraestrutura (só no servidor)
          </p>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.serverManaged.map((item) => (
              <li
                key={item.label}
                className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
              >
                <span>{item.label}</span>
                {item.configured ? (
                  <HealthyDot label="Configurado" />
                ) : (
                  <StatusBadge tone="attention">Ausente</StatusBadge>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </PanelGrid>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {SECRET_GROUPS.map((group) => (
          <Panel key={group} title={SECRET_GROUP_LABELS[group]} bodyClassName="pt-2">
            <ul className="divide-y divide-border">
              {SECRET_CATALOG.filter((item) => item.group === group).map((definition) => {
                const entry = entries.get(definition.key);
                if (!entry) return null;
                return (
                  <SecretRow
                    key={definition.key}
                    definition={definition}
                    entry={entry}
                    canWrite={data.canWrite}
                    busy={busy === definition.key}
                    onTest={() => void act(definition.key, () => testSecret(definition.key))}
                    onEdit={() => setEditing(definition)}
                  />
                );
              })}
            </ul>
          </Panel>
        ))}
      </div>

      <SecretDialog
        definition={editing}
        guard={stepUp.guard}
        onClose={() => setEditing(null)}
        onSaved={(text) => {
          setNotice({ ok: true, text });
          void secrets.refresh();
        }}
      />
      {stepUp.dialog}
    </div>
  );
}

function Summary({ data }: { data: SystemSecretsResponse['data'] }) {
  const configured = data.entries.filter((entry) => entry.configured).length;
  const panel = data.entries.filter((entry) => entry.source === 'PANEL').length;
  const failing = data.entries.filter((entry) => entry.lastTest && !entry.lastTest.ok);
  return (
    <KpiStrip
      label="Resumo das chaves"
      items={[
        {
          id: 'configured',
          label: 'Configuradas',
          value: `${configured} de ${data.entries.length}`,
          hint: 'Chaves e ajustes com valor',
        },
        {
          id: 'panel',
          label: 'Definidas pelo painel',
          value: String(panel),
          hint: 'O resto vem do servidor',
        },
        {
          id: 'failing',
          label: 'Último teste com falha',
          value: String(failing.length),
          hint: failing.length
            ? failing
                .map((entry) => SECRET_CATALOG.find((item) => item.key === entry.key)?.label)
                .join(', ')
            : 'Nenhuma',
        },
        {
          id: 'write',
          label: 'Sua permissão',
          value: data.canWrite ? 'Trocar e testar' : 'Só ver',
          hint: data.canWrite ? 'Trocar pede reconfirmação' : 'Trocar chaves é só para ADMIN',
        },
      ]}
    />
  );
}

function SecretRow({
  definition,
  entry,
  canWrite,
  busy,
  onTest,
  onEdit,
}: {
  definition: SecretDefinition;
  entry: SecretEntry;
  canWrite: boolean;
  busy: boolean;
  onTest: () => void;
  onEdit: () => void;
}) {
  const healthy = entry.configured && (entry.lastTest ? entry.lastTest.ok : !definition.testable);
  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-label font-medium">
          {definition.label}
          {healthy ? (
            <HealthyDot label={definition.testable ? 'Ativa e testada' : 'Configurada'} />
          ) : null}
        </p>
        <p className="text-xs text-muted-foreground">{definition.description}</p>
        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
          {definition.kind === 'SETTING' && entry.value
            ? entry.value
            : entry.configured
              ? '••••••••••••••••'
              : 'Não configurada'}
          {entry.updatedAt
            ? ` · trocada ${relativeTime(entry.updatedAt)}${entry.updatedByName ? ` por ${entry.updatedByName}` : ''}`
            : ''}
          {entry.lastTest
            ? ` · teste ${relativeTime(entry.lastTest.at)}: ${entry.lastTest.message}`
            : ''}
        </p>
      </div>
      {canWrite ? (
        <div className="flex items-center gap-1 sm:justify-end">
          {definition.testable ? (
            <Button
              type="button"
              variant="ghost"
              className="h-8 px-2 text-xs"
              disabled={busy || !entry.configured}
              aria-label={`Testar ${definition.label}`}
              onClick={onTest}
            >
              {busy ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <Wifi aria-hidden="true" />
              )}
              Testar
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="h-8 px-2 text-xs"
            disabled={busy}
            aria-label={`Trocar ${definition.label}`}
            onClick={onEdit}
          >
            <KeyRound aria-hidden="true" /> {entry.configured ? 'Trocar' : 'Cadastrar'}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function SecretDialog({
  definition,
  guard,
  onClose,
  onSaved,
}: {
  definition: SecretDefinition | null;
  guard: <T>(action: () => Promise<T>) => Promise<T>;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [value, setValue] = useState('');
  const [testFailed, setTestFailed] = useState(false);
  const action = useAction();
  const secret = definition?.kind === 'SECRET';

  useEffect(() => {
    setValue('');
    setTestFailed(false);
    action.setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [definition]);

  const close = () => {
    setValue('');
    onClose();
  };

  const save = async (skipTest: boolean) => {
    if (!definition) return;
    const trimmed = value.trim();
    if (!trimmed) return action.setError('Cole o novo valor.');
    if (!new RegExp(definition.pattern).test(trimmed)) {
      return action.setError(`Formato inesperado: ${definition.patternHint}.`);
    }
    let message = '';
    const ok = await action.run(async () => {
      try {
        message = (await guard(() => setSecret(definition.key, { value: trimmed, skipTest }))).data
          .message;
      } catch (error) {
        if (error instanceof ControlCenterApiError && error.code === 'SECRET_TEST_FAILED') {
          setTestFailed(true);
        }
        throw error;
      }
    });
    if (ok) {
      setValue('');
      onSaved(message);
      onClose();
    }
  };

  return (
    <FormDialog
      open={definition !== null}
      onOpenChange={(open) => (open ? null : close())}
      title={definition ? `Trocar ${definition.label}` : ''}
      description={
        definition ? `${definition.description} Onde conseguir: ${definition.where}.` : undefined
      }
      submitLabel={definition?.testable ? 'Testar e salvar' : 'Salvar'}
      onSubmit={() => void save(false)}
      pending={action.pending}
      error={action.error}
    >
      <FormField
        label={secret ? 'Nova chave' : 'Novo valor'}
        hint={`${definition?.patternHint ?? ''}. ${secret ? 'O valor nunca é exibido, nem depois de salvo.' : ''}`}
      >
        {(id) => (
          <input
            id={id}
            type={secret ? 'password' : 'text'}
            className={cn(INPUT_CLASS, 'font-mono')}
            autoComplete={secret ? 'new-password' : 'off'}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            maxLength={4096}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setTestFailed(false);
            }}
          />
        )}
      </FormField>
      {testFailed ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <span>Se o provedor estiver fora do ar, dá para salvar sem testar.</span>
          <Button
            type="button"
            variant="outline"
            className="h-8 text-xs"
            onClick={() => void save(true)}
          >
            Salvar sem testar
          </Button>
        </div>
      ) : null}
    </FormDialog>
  );
}

function WhatsappPanel() {
  const integration = useControlCenterResource(getIntegration);
  const [instanceName, setInstanceName] = useState('movivo');
  const [override, setOverride] = useState<
    ControlCenterIntegrationResponse['data']['whatsapp'] | null
  >(null);
  const action = useAction();
  const disconnect = useAction();
  const stepUp = useStepUp();
  const [confirming, setConfirming] = useState(false);
  const { data, refresh } = integration;

  useEffect(() => {
    if (data) setOverride(null);
  }, [data]);
  const whatsapp = override ?? data?.data.whatsapp;
  const status = whatsapp?.status ?? 'NOT_CONFIGURED';

  useEffect(() => {
    if (status !== 'CONNECTING') return;
    const id = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(id);
  }, [status, refresh]);

  const create = () =>
    void action.run(async () => {
      const response = await createWhatsappInstance({ instanceName });
      setOverride(response.data.whatsapp);
    });

  const logout = async () => {
    const ok = await disconnect.run(async () => {
      const response = await stepUp.guard(() => logoutWhatsapp());
      setOverride(response.data.whatsapp);
    });
    if (ok) setConfirming(false);
  };

  return (
    <Panel
      title="WhatsApp"
      description="Número da MOVIVO conectado pela Evolution. É por ele que os agentes falam com os alunos."
      actions={
        status === 'CONNECTED' ? (
          <HealthyDot label={WHATSAPP_LABEL.CONNECTED} />
        ) : (
          <StatusBadge tone={status === 'CONNECTING' ? 'neutral' : 'attention'}>
            {WHATSAPP_LABEL[status]}
          </StatusBadge>
        )
      }
    >
      {!whatsapp ? (
        <div className="h-32 animate-pulse rounded-xl bg-muted" />
      ) : status === 'CONNECTED' ? (
        <div className="flex items-center gap-3 rounded-xl bg-secondary/50 p-4">
          <MessageSquare
            aria-hidden="true"
            className="size-5 text-[#0a7d52] dark:text-verde-pulso"
          />
          <p className="min-w-0 flex-1 text-label">
            Instância <span className="font-mono">{whatsapp.instanceName}</span> conectada e
            recebendo mensagens.
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-9 shrink-0 text-[#b4441f] dark:text-coral"
            onClick={() => {
              disconnect.setError('');
              setConfirming(true);
            }}
          >
            <Unplug aria-hidden="true" /> Desconectar
          </Button>
        </div>
      ) : status === 'CONNECTING' && whatsapp.qrCodeBase64 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-secondary/50 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR em base64 gerado na hora */}
          <img
            src={whatsapp.qrCodeBase64}
            alt="QR Code para conectar o WhatsApp"
            className="size-52 rounded-lg bg-white p-2"
          />
          <p className="text-xs text-muted-foreground">
            No celular: WhatsApp → Aparelhos conectados → Conectar aparelho. A tela atualiza
            sozinha.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          <p className="text-xs text-muted-foreground">
            Dê um nome à instância e gere o QR Code para ler com o WhatsApp do número da MOVIVO.
          </p>
          <div className="flex gap-2">
            <input
              aria-label="Nome da instância"
              className={INPUT_CLASS}
              value={instanceName}
              maxLength={50}
              onChange={(event) => setInstanceName(event.target.value.toLowerCase())}
            />
            <Button
              type="button"
              className="h-11 shrink-0"
              disabled={action.pending || !instanceName.trim()}
              onClick={create}
            >
              {action.pending ? 'Gerando…' : 'Gerar QR Code'}
            </Button>
          </div>
          {action.error ? (
            <p role="alert" className="text-xs text-[#b4441f] dark:text-coral">
              {action.error}
            </p>
          ) : null}
        </div>
      )}
      {whatsapp?.server ? <EvolutionVersions server={whatsapp.server} /> : null}
      <FormDialog
        open={confirming}
        onOpenChange={(open) => (open ? null : setConfirming(false))}
        title="Desconectar o WhatsApp?"
        description="Os alunos deixam de receber e enviar mensagens até alguém ler um novo QR Code. A instância continua existindo e a ação fica na auditoria."
        submitLabel="Desconectar"
        destructive
        pending={disconnect.pending}
        error={disconnect.error}
        onSubmit={() => void logout()}
      >
        {null}
      </FormDialog>
      {stepUp.dialog}
    </Panel>
  );
}

function EvolutionVersions({
  server,
}: {
  server: NonNullable<ControlCenterIntegrationResponse['data']['whatsapp']['server']>;
}) {
  const items = [
    { label: 'Evolution no ar', value: server.version ?? 'sem resposta' },
    {
      label: 'Última estável',
      value: server.latestVersion ?? 'indisponível',
      hint: server.latestPublishedAt ? relativeTime(server.latestPublishedAt) : undefined,
    },
    { label: 'WhatsApp Web', value: server.whatsappWebVersion ?? 'sem resposta' },
  ];
  return (
    <div className="mt-3 grid gap-2">
      <dl className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border">
        {items.map((item) => (
          <div key={item.label} className="grid min-w-0 gap-0.5 p-3">
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="truncate font-mono text-label" title={item.value}>
              {item.value}
            </dd>
            {item.hint ? (
              <dd className="text-[11px] text-muted-foreground">publicada {item.hint}</dd>
            ) : null}
          </div>
        ))}
      </dl>
      {server.updateAvailable ? (
        <p className="text-xs text-[#9a5b00] dark:text-amber-300">
          Há uma versão nova da Evolution ({server.latestVersion}). A atualização é feita pela
          imagem do Docker, no deploy.
        </p>
      ) : server.version && server.latestVersion ? (
        <p className="text-xs text-muted-foreground">Evolution na versão estável mais recente.</p>
      ) : null}
    </div>
  );
}
