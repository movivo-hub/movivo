'use client';

import { BadgeDollarSign, Link2, LineChart, Plus, Undo2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  CHANNEL_LINK_PRESETS,
  CANONICAL_CHANNELS,
  channelLabel,
  type AdSpendEntry,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { publicEnv } from '@/lib/env';
import { createAdSpend, getAdSpendLedger, reverseAdSpend } from '@/lib/marketing-api';
import { cn } from '@/lib/utils';

import { TableScroll, TBODY_ROW, TD, TD_NUM, THEAD_ROW } from '../control-center-table';
import { useControlCenterResource } from '../control-center-ui';
import {
  CopyButton,
  FormDialog,
  FormField,
  FormGrid,
  INPUT_CLASS,
  parseMoneyToCents,
  SelectInput,
  useAction,
} from './form-ui';
import { Panel } from './marketing-ui';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });

export function toLinkValue(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9._+-]/g, '')
    .slice(0, 120);
}

export function buildCampaignLink(input: {
  siteUrl: string;
  path: string;
  channel: string;
  campaign: string;
  variant: string;
}): string | null {
  const preset = CHANNEL_LINK_PRESETS[input.channel];
  const campaign = toLinkValue(input.campaign);
  if (!preset || !campaign) return null;
  const url = new URL(input.path || '/', input.siteUrl);
  url.searchParams.set('utm_source', preset.source);
  url.searchParams.set('utm_medium', preset.medium);
  url.searchParams.set('utm_campaign', campaign);
  const variant = toLinkValue(input.variant);
  if (variant) url.searchParams.set('utm_content', variant);
  return url.toString();
}

const STEPS = [
  {
    icon: Link2,
    title: '1. Crie o link da campanha',
    text: 'Escolha o canal e dê um nome à campanha. Use esse link no anúncio, na bio ou no post. É ele que diz de onde veio cada cadastro.',
  },
  {
    icon: BadgeDollarSign,
    title: '2. Lance o quanto investiu',
    text: 'Registre o valor gasto no gerenciador de anúncios, com o mesmo nome de campanha. Sem isso o custo por cliente fica em branco.',
  },
  {
    icon: LineChart,
    title: '3. Acompanhe o resultado',
    text: 'A tabela mostra visitas, cadastros, quem virou pagante, custo por cliente e retorno. Campanhas com menos de 10 cadastros ficam ocultas até ter volume.',
  },
] as const;

export function CampaignGuide() {
  return (
    <section aria-label="Como usar esta tela" className="mt-4 grid gap-4 md:grid-cols-3">
      {STEPS.map(({ icon: Icon, title, text }) => (
        <article key={title} className="rounded-2xl border border-border bg-card p-5">
          <span className="grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground">
            <Icon aria-hidden="true" className="size-4" />
          </span>
          <h2 className="mt-3 text-label font-semibold">{title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{text}</p>
        </article>
      ))}
    </section>
  );
}

const DESTINATIONS = [
  { value: '/', label: 'Página inicial' },
  { value: '/#precos', label: 'Página inicial (seção de preços)' },
] as const;

export function CampaignLinkBuilder() {
  const channels = Object.entries(CHANNEL_LINK_PRESETS).map(([value, preset]) => ({
    value,
    label: preset.label,
  }));
  const [channel, setChannel] = useState(channels[0]?.value ?? 'meta_ads');
  const [campaign, setCampaign] = useState('');
  const [variant, setVariant] = useState('');
  const [path, setPath] = useState<string>('/');
  const link = useMemo(
    () => buildCampaignLink({ siteUrl: publicEnv.siteUrl, path, channel, campaign, variant }),
    [path, channel, campaign, variant],
  );
  return (
    <Panel
      title="Gerador de link de campanha"
      description="Monte o link do anúncio ou do post. O nome da campanha é o que aparece na tabela acima."
    >
      <FormGrid>
        <FormField label="Canal">
          {(id) => <SelectInput id={id} value={channel} onChange={setChannel} options={channels} />}
        </FormField>
        <FormField label="Destino">
          {(id) => (
            <SelectInput
              id={id}
              value={path}
              onChange={setPath}
              options={DESTINATIONS as unknown as Array<{ value: string; label: string }>}
            />
          )}
        </FormField>
        <FormField
          label="Nome da campanha"
          hint={campaign ? `No link: ${toLinkValue(campaign) || '—'}` : 'Ex.: Black Friday 2026'}
        >
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={campaign}
              maxLength={120}
              onChange={(event) => setCampaign(event.target.value)}
              placeholder="Nome que a equipe reconhece"
            />
          )}
        </FormField>
        <FormField
          label="Variação do anúncio (opcional)"
          hint="Para comparar criativos: vídeo, carrossel, depoimento…"
        >
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={variant}
              maxLength={120}
              onChange={(event) => setVariant(event.target.value)}
              placeholder="Ex.: vídeo depoimento"
            />
          )}
        </FormField>
      </FormGrid>
      <div className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-secondary/50 p-2 pl-3">
        <p className="min-w-0 flex-1 truncate font-mono text-xs" title={link ?? undefined}>
          {link ?? 'Preencha o nome da campanha para gerar o link.'}
        </p>
        {link ? <CopyButton text={link} label="Copiar link" /> : null}
      </div>
    </Panel>
  );
}

const channelOptions = CANONICAL_CHANNELS.filter((channel) => channel !== 'desconhecida').map(
  (channel) => ({ value: channel, label: channelLabel(channel) }),
);

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

export function AdSpendManager({
  canWrite,
  onChanged,
}: {
  canWrite: boolean;
  onChanged: () => void;
}) {
  const load = useCallback((signal?: AbortSignal) => getAdSpendLedger(signal), []);
  const ledger = useControlCenterResource(load);
  const [creating, setCreating] = useState(false);
  const [reversing, setReversing] = useState<AdSpendEntry | null>(null);
  const [form, setForm] = useState({
    channel: channelOptions[0]?.value ?? 'meta_ads',
    campaign: '',
    spentOn: todayIso(),
    amount: '',
  });
  const [reason, setReason] = useState('');
  const action = useAction();
  const entries = ledger.data?.data.adSpend ?? [];
  const reversed = new Set(entries.map((entry) => entry.reversesAdSpendId).filter(Boolean));

  const refresh = () => {
    void ledger.refresh();
    onChanged();
  };

  return (
    <Panel
      title="Investimentos lançados"
      description="Quanto foi gasto em anúncios, por campanha. Corrigir um valor é estornar e lançar de novo."
      actions={
        canWrite ? (
          <Button
            type="button"
            className="h-9"
            onClick={() => {
              action.setError('');
              setCreating(true);
            }}
          >
            <Plus aria-hidden="true" /> Lançar investimento
          </Button>
        ) : undefined
      }
    >
      {entries.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          {ledger.loading ? 'Carregando…' : 'Nenhum investimento lançado ainda.'}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <TableScroll label="Investimentos lançados, área rolável">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-secondary/40">
                <tr className={THEAD_ROW}>
                  {['Data', 'Canal', 'Campanha', 'Valor', ''].map((column) => (
                    <th
                      key={column || 'acoes'}
                      scope="col"
                      className="px-4 py-2.5 text-center text-xs font-medium text-muted-foreground"
                    >
                      {column || <span className="sr-only">Ações</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {entries.slice(0, 30).map((entry) => {
                  const isReversal = entry.reversesAdSpendId !== null;
                  return (
                    <tr key={entry.id} className={TBODY_ROW}>
                      <td className={TD_NUM}>
                        {dateFormat.format(new Date(`${entry.spentOn}T12:00:00Z`))}
                      </td>
                      <td className={TD}>{channelLabel(entry.channel)}</td>
                      <td className={cn(TD, isReversal && 'text-muted-foreground')}>
                        {entry.campaign}
                      </td>
                      <td className={cn(TD_NUM, entry.amountCents < 0 && 'text-destructive')}>
                        {brl.format(entry.amountCents / 100)}
                      </td>
                      <td className={cn(TD, 'w-0 whitespace-nowrap text-right')}>
                        {canWrite && !isReversal && !reversed.has(entry.id) ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-8 text-xs"
                            onClick={() => {
                              action.setError('');
                              setReason('');
                              setReversing(entry);
                            }}
                          >
                            <Undo2 aria-hidden="true" /> Estornar
                          </Button>
                        ) : reversed.has(entry.id) ? (
                          <span className="text-xs text-muted-foreground">Estornado</span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}

      <FormDialog
        open={creating}
        onOpenChange={setCreating}
        title="Lançar investimento"
        description="Use o mesmo nome de campanha do link para o custo cair na linha certa."
        submitLabel="Lançar"
        pending={action.pending}
        error={action.error}
        onSubmit={() => {
          const cents = parseMoneyToCents(form.amount);
          if (!cents || cents <= 0) {
            action.setError('Informe um valor maior que zero.');
            return;
          }
          void action
            .run(() =>
              createAdSpend({
                channel: form.channel,
                campaign: toLinkValue(form.campaign) || form.campaign.trim(),
                spentOn: form.spentOn,
                amountCents: cents,
              }),
            )
            .then((ok) => {
              if (!ok) return;
              setCreating(false);
              setForm((current) => ({ ...current, campaign: '', amount: '' }));
              refresh();
            });
        }}
      >
        <FormGrid>
          <FormField label="Canal">
            {(id) => (
              <SelectInput
                id={id}
                value={form.channel}
                onChange={(channel) => setForm((current) => ({ ...current, channel }))}
                options={channelOptions}
              />
            )}
          </FormField>
          <FormField label="Data do gasto" hint="Dia em que o anúncio rodou.">
            {(id) => (
              <input
                id={id}
                type="date"
                className={INPUT_CLASS}
                value={form.spentOn}
                onChange={(event) =>
                  setForm((current) => ({ ...current, spentOn: event.target.value }))
                }
              />
            )}
          </FormField>
          <FormField
            label="Campanha"
            hint={form.campaign ? `Gravado como: ${toLinkValue(form.campaign)}` : undefined}
          >
            {(id) => (
              <input
                id={id}
                className={INPUT_CLASS}
                value={form.campaign}
                maxLength={160}
                required
                onChange={(event) =>
                  setForm((current) => ({ ...current, campaign: event.target.value }))
                }
                placeholder="Ex.: Black Friday 2026"
              />
            )}
          </FormField>
          <FormField label="Valor (R$)">
            {(id) => (
              <input
                id={id}
                inputMode="decimal"
                className={INPUT_CLASS}
                value={form.amount}
                required
                onChange={(event) =>
                  setForm((current) => ({ ...current, amount: event.target.value }))
                }
                placeholder="0,00"
              />
            )}
          </FormField>
        </FormGrid>
      </FormDialog>

      <FormDialog
        open={reversing !== null}
        onOpenChange={(open) => (open ? undefined : setReversing(null))}
        title="Estornar investimento"
        description={
          reversing
            ? `${reversing.campaign} · ${brl.format(reversing.amountCents / 100)}. O lançamento original continua no histórico, com uma linha de estorno ao lado.`
            : undefined
        }
        submitLabel="Estornar"
        destructive
        pending={action.pending}
        error={action.error}
        onSubmit={() => {
          if (!reversing) return;
          void action
            .run(() => reverseAdSpend(reversing.id, reason))
            .then((ok) => {
              if (!ok) return;
              setReversing(null);
              refresh();
            });
        }}
      >
        <FormField label="Motivo" hint="Ex.: valor digitado errado.">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={reason}
              minLength={3}
              maxLength={500}
              required
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </FormField>
      </FormDialog>
    </Panel>
  );
}
