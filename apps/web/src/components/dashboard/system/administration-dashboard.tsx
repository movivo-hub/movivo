'use client';

import {
  KeyRound,
  LogOut,
  Mail,
  Settings,
  ShieldOff,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  STAFF_ROLE_LABELS,
  STAFF_ROLES,
  STAFF_STATUS_LABELS,
  type StaffMember,
  type StaffRole,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { maskBrazilianPhone } from '@/lib/phone-mask';
import {
  changeStaffRole,
  getStaff,
  inviteStaff,
  staffAction,
  type StaffAction,
} from '@/lib/system-api';

import { StatusBadge, type StatusTone } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, type Column } from '../finance/finance-ui';
import {
  CopyButton,
  FormDialog,
  FormField,
  FormGrid,
  INPUT_CLASS,
  SelectInput,
  useAction,
} from '../marketing/form-ui';
import { KpiStrip, MarketingSkeleton, Notice, Panel, PanelGrid } from '../marketing/marketing-ui';
import { useStepUp } from './step-up';
import { relativeTime } from './system-ui';

const STATUS_TONE: Record<StaffMember['status'], StatusTone> = {
  ACTIVE: 'positive',
  INVITED: 'neutral',
  INACTIVE: 'quiet',
  SUSPENDED: 'attention',
};

const ROLE_SCOPE: Record<StaffRole, string> = {
  ADMIN: 'Tudo, inclusive chaves, deploy, equipe e sócios.',
  PROFESSIONAL: 'Fila do Profissional, alunos e aprovações reguladas (CREF/CRN).',
  MARKETING: 'Marketing: tráfego, campanhas, cupons, influenciadores e calendário.',
  FINANCE: 'Receita, resultado e despesas.',
  SUPPORT: 'Alunos e conversas, sem dados de saúde.',
  ENGINEERING: 'Sistema: saúde, filas, CI/CD e scripts (sem chaves nem equipe).',
  DPO: 'Compliance, privacidade e auditoria.',
};

const ACTION_COPY: Record<
  StaffAction,
  { title: string; text: string; submit: string; destructive: boolean }
> = {
  'resend-invite': {
    title: 'Reenviar convite',
    text: 'Gera um novo link de 72 horas; o anterior deixa de valer.',
    submit: 'Reenviar',
    destructive: false,
  },
  deactivate: {
    title: 'Desativar conta',
    text: 'A pessoa sai na hora (sessões encerradas) e não entra mais até ser reativada.',
    submit: 'Desativar',
    destructive: true,
  },
  activate: {
    title: 'Reativar conta',
    text: 'A pessoa volta a entrar com a senha e o autenticador dela.',
    submit: 'Reativar',
    destructive: false,
  },
  'reset-mfa': {
    title: 'Resetar MFA',
    text: 'Para quem perdeu o celular: no próximo login a pessoa cadastra o autenticador de novo. As sessões são encerradas.',
    submit: 'Resetar MFA',
    destructive: true,
  },
  'revoke-sessions': {
    title: 'Encerrar sessões',
    text: 'A pessoa sai de todos os aparelhos e precisa entrar de novo.',
    submit: 'Encerrar',
    destructive: true,
  },
};

type Pending =
  { member: StaffMember; action: StaffAction } | { member: StaffMember; action: 'role' } | null;

export function AdministrationDashboard() {
  const load = useCallback((signal?: AbortSignal) => getStaff(signal), []);
  const state = useControlCenterResource(load);
  const [pending, setPending] = useState<Pending>(null);
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; link?: string | null } | null>(
    null,
  );
  const [role, setRole] = useState<StaffRole>('MARKETING');
  const action = useAction();
  const stepUp = useStepUp();

  if (!state.data) {
    return state.loading && !state.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={state.loading}
        error={state.error}
        forbidden={state.forbidden}
        onRetry={() => void state.refresh()}
      />
    );
  }
  const { members, emailConfigured } = state.data.data;

  const run = async () => {
    if (!pending) return;
    let message = '';
    const ok = await action.run(async () => {
      const result = await stepUp.guard(() =>
        pending.action === 'role'
          ? changeStaffRole(pending.member.id, role)
          : staffAction(pending.member.id, pending.action),
      );
      message = result.data.message;
      if (result.data.inviteLink)
        setNotice({ ok: true, text: message, link: result.data.inviteLink });
      else setNotice({ ok: true, text: message });
    });
    if (ok) {
      setPending(null);
      void state.refresh();
    }
    return message;
  };

  const columns: Column<StaffMember>[] = [
    {
      key: 'person',
      label: 'Pessoa',
      width: '26%',
      render: (member) => (
        <>
          <span className="block truncate font-medium">
            {member.name ?? 'Sem nome'}
            {member.isSelf ? (
              <span className="ml-1 text-xs text-muted-foreground">(você)</span>
            ) : null}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{member.email}</span>
        </>
      ),
    },
    {
      key: 'role',
      label: 'Papel',
      width: '18%',
      render: (member) => <span className="text-xs">{STAFF_ROLE_LABELS[member.role]}</span>,
    },
    {
      key: 'status',
      label: 'Situação',
      width: '13%',
      align: 'center',
      render: (member) => (
        <StatusBadge tone={STATUS_TONE[member.status]}>
          {STAFF_STATUS_LABELS[member.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'mfa',
      label: 'Autenticador',
      width: '11%',
      align: 'center',
      render: (member) => (
        <StatusBadge tone={member.mfaEnabled ? 'positive' : 'neutral'}>
          {member.mfaEnabled ? 'Ativo' : 'Pendente'}
        </StatusBadge>
      ),
    },
    {
      key: 'sessions',
      label: 'Sessões',
      width: '12%',
      render: (member) => (
        <span className="text-xs">
          {member.activeSessions === 1 ? '1 aberta' : `${member.activeSessions} abertas`}
          <span className="block text-muted-foreground">
            {member.lastSeenAt ? `login ${relativeTime(member.lastSeenAt)}` : 'nunca entrou'}
          </span>
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Ações',
      width: '20%',
      align: 'center',
      render: (member) =>
        member.isSelf ? (
          <span className="text-xs text-muted-foreground">—</span>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-0.5">
            <IconAction
              label={`Mudar papel de ${member.email}`}
              icon={KeyRound}
              onClick={() => {
                setRole(member.role);
                setPending({ member, action: 'role' });
              }}
            />
            {member.status === 'INVITED' ? (
              <IconAction
                label={`Reenviar convite para ${member.email}`}
                icon={Mail}
                onClick={() => setPending({ member, action: 'resend-invite' })}
              />
            ) : (
              <>
                <IconAction
                  label={`Resetar MFA de ${member.email}`}
                  icon={ShieldOff}
                  onClick={() => setPending({ member, action: 'reset-mfa' })}
                />
                <IconAction
                  label={`Encerrar sessões de ${member.email}`}
                  icon={LogOut}
                  disabled={member.activeSessions === 0}
                  onClick={() => setPending({ member, action: 'revoke-sessions' })}
                />
              </>
            )}
            {member.status === 'ACTIVE' || member.status === 'INVITED' ? (
              <IconAction
                label={`Desativar ${member.email}`}
                icon={UserX}
                danger
                onClick={() => setPending({ member, action: 'deactivate' })}
              />
            ) : (
              <IconAction
                label={`Reativar ${member.email}`}
                icon={UserCheck}
                onClick={() => setPending({ member, action: 'activate' })}
              />
            )}
          </div>
        ),
    },
  ];

  const active = members.filter((member) => member.status === 'ACTIVE');
  const copy = pending && pending.action !== 'role' ? ACTION_COPY[pending.action] : null;

  return (
    <div>
      <SectorHeader
        title="Administração"
        icon={Settings}
        meta={state.data.meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />
      {notice ? (
        <Notice tone={notice.ok ? 'info' : 'warning'} title={notice.text}>
          {notice.link ? (
            <span className="mt-2 flex items-center gap-2">
              <code className="truncate rounded bg-secondary px-2 py-1 font-mono text-[11px]">
                {notice.link}
              </code>
              <CopyButton text={notice.link} />
            </span>
          ) : null}
        </Notice>
      ) : null}

      <KpiStrip
        label="Resumo da equipe"
        items={[
          {
            id: 'active',
            label: 'Pessoas ativas',
            value: String(active.length),
            hint: members.length === 1 ? '1 conta no total' : `${members.length} contas no total`,
          },
          {
            id: 'invited',
            label: 'Convites pendentes',
            value: String(members.filter((member) => member.status === 'INVITED').length),
            hint: 'Link vale 72 horas',
          },
          {
            id: 'mfa',
            label: 'Sem autenticador',
            value: String(active.filter((member) => !member.mfaEnabled).length),
            hint: 'Cadastram no próximo login',
          },
          {
            id: 'admins',
            label: 'Administradores',
            value: String(active.filter((member) => member.role === 'ADMIN').length),
            hint: 'Sempre fica ao menos um',
          },
        ]}
      />

      <Panel
        className="mt-4"
        title="Equipe"
        description="Ações pedem senha e código do autenticador e ficam na auditoria."
        actions={
          <Button type="button" className="h-9" onClick={() => setInviting(true)}>
            <UserPlus aria-hidden="true" /> Convidar pessoa
          </Button>
        }
      >
        <DataTable
          label="Equipe"
          columns={columns}
          rows={members}
          rowKey={(member) => member.id}
          empty="Ninguém na equipe."
          minWidth="min-w-[56rem]"
        />
      </Panel>

      <PanelGrid>
        <Panel
          title="O que cada papel acessa"
          description="O papel define as telas e ações liberadas."
        >
          <ul className="divide-y divide-border">
            {STAFF_ROLES.map((item) => (
              <li key={item} className="grid gap-0.5 py-2.5">
                <span className="text-label font-medium">{STAFF_ROLE_LABELS[item]}</span>
                <span className="text-xs text-muted-foreground">{ROLE_SCOPE[item]}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Regras de acesso" description="Valem para todas as contas internas.">
          <ul className="grid gap-2.5 text-xs text-muted-foreground">
            {[
              'Senha com 12+ caracteres e autenticador obrigatório no primeiro login.',
              'Convite por link de uso único, válido por 72 horas.',
              'Conta desativada sai na hora: as sessões são encerradas no servidor.',
              'Mudar o papel encerra as sessões; a pessoa entra de novo já com o papel novo.',
              'Ninguém altera o próprio papel e sempre existe ao menos um ADMIN ativo.',
              emailConfigured
                ? 'Convites saem por e-mail (Resend).'
                : 'E-mail não configurado: o link do convite aparece aqui para você enviar.',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#0a7d52] dark:bg-verde-pulso"
                />
                {item}
              </li>
            ))}
          </ul>
        </Panel>
      </PanelGrid>

      <FormDialog
        open={pending !== null}
        onOpenChange={(open) => (open ? null : setPending(null))}
        title={pending?.action === 'role' ? 'Mudar papel' : (copy?.title ?? '')}
        description={
          pending
            ? `${pending.member.name ?? pending.member.email}. ${pending.action === 'role' ? 'As sessões dela são encerradas para valer o papel novo.' : (copy?.text ?? '')}`
            : undefined
        }
        submitLabel={pending?.action === 'role' ? 'Mudar papel' : (copy?.submit ?? 'Confirmar')}
        destructive={copy?.destructive ?? false}
        pending={action.pending}
        error={action.error}
        onSubmit={() => void run()}
      >
        {pending?.action === 'role' ? (
          <FormField label="Novo papel" hint={ROLE_SCOPE[role]}>
            {(id) => (
              <SelectInput<StaffRole>
                id={id}
                value={role}
                onChange={setRole}
                options={STAFF_ROLES.map((item) => ({
                  value: item,
                  label: STAFF_ROLE_LABELS[item],
                }))}
              />
            )}
          </FormField>
        ) : null}
      </FormDialog>

      <InviteDialog
        open={inviting}
        guard={stepUp.guard}
        onClose={() => setInviting(false)}
        onDone={(text, link) => {
          setNotice({ ok: true, text, link });
          void state.refresh();
        }}
      />
      {stepUp.dialog}
    </div>
  );
}

function IconAction({
  label,
  icon: Icon,
  onClick,
  danger = false,
  disabled = false,
}: {
  label: string;
  icon: typeof Mail;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={danger ? 'size-8 p-0 text-[#b4441f] dark:text-coral' : 'size-8 p-0'}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}

function InviteDialog({
  open,
  guard,
  onClose,
  onDone,
}: {
  open: boolean;
  guard: <T>(action: () => Promise<T>) => Promise<T>;
  onClose: () => void;
  onDone: (text: string, link: string | null | undefined) => void;
}) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'MARKETING' as StaffRole,
  });
  const action = useAction();

  const submit = async () => {
    if (form.name.trim().length < 2) return action.setError('Informe o nome.');
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return action.setError('E-mail inválido.');
    const digits = form.phone.replace(/\D/g, '');
    if (digits.length < 10) return action.setError('Informe o telefone com DDD.');
    let text = '';
    let link: string | null | undefined = null;
    const ok = await action.run(async () => {
      const result = await guard(() =>
        inviteStaff({
          name: form.name.trim(),
          email: form.email.trim(),
          phone: `55${digits}`,
          role: form.role,
        }),
      );
      text = result.data.message;
      link = result.data.inviteLink;
    });
    if (ok) {
      setForm({ name: '', email: '', phone: '', role: 'MARKETING' });
      onClose();
      onDone(text, link);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => (next ? null : onClose())}
      title="Convidar pessoa"
      description="A pessoa recebe um link para criar a senha e, no primeiro login, cadastra o autenticador."
      submitLabel="Convidar"
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <FormGrid>
        <FormField label="Nome">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              maxLength={120}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          )}
        </FormField>
        <FormField label="E-mail">
          {(id) => (
            <input
              id={id}
              type="email"
              className={INPUT_CLASS}
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
            />
          )}
        </FormField>
        <FormField label="Telefone" hint="Celular com DDD.">
          {(id) => (
            <input
              id={id}
              inputMode="tel"
              className={INPUT_CLASS}
              placeholder="(11) 90000-0000"
              value={form.phone}
              onChange={(event) =>
                setForm({ ...form, phone: maskBrazilianPhone(event.target.value) })
              }
            />
          )}
        </FormField>
        <FormField label="Papel" hint={ROLE_SCOPE[form.role]}>
          {(id) => (
            <SelectInput<StaffRole>
              id={id}
              value={form.role}
              onChange={(role) => setForm({ ...form, role })}
              options={STAFF_ROLES.map((item) => ({ value: item, label: STAFF_ROLE_LABELS[item] }))}
            />
          )}
        </FormField>
      </FormGrid>
    </FormDialog>
  );
}
