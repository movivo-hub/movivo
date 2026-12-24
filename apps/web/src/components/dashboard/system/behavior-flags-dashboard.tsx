'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  BEHAVIOR_FLAG_LABELS,
  behaviorFlagKeySchema,
  behaviorFlagsSchema,
  type BehaviorFlagKey,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { getBehaviorFlags, setBehaviorFlags } from '@/lib/system-api';

import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { MarketingSkeleton, Notice, Panel, PanelGrid } from '../marketing/marketing-ui';
import { useStepUp } from './step-up';

function FlagPanel({
  flag,
  current,
  disabled,
  onChoose,
}: {
  flag: BehaviorFlagKey;
  current: string;
  disabled: boolean;
  onChoose: (value: string) => void;
}) {
  const label = BEHAVIOR_FLAG_LABELS[flag];
  return (
    <Panel title={label.title} description={label.description}>
      <div role="group" aria-label={label.title} className="flex gap-2">
        {Object.entries(label.values).map(([value, text]) => (
          <Button
            key={value}
            size="sm"
            variant={value === current ? 'default' : 'outline'}
            aria-pressed={value === current}
            disabled={disabled}
            onClick={() => onChoose(value)}
          >
            {text}
          </Button>
        ))}
      </div>
    </Panel>
  );
}

export function BehaviorFlagsDashboard() {
  const load = useCallback((signal?: AbortSignal) => getBehaviorFlags(signal), []);
  const resource = useControlCenterResource(load);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const stepUp = useStepUp();

  if (!resource.data) {
    return resource.loading && !resource.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={resource.loading}
        error={resource.error}
        forbidden={resource.forbidden}
        onRetry={() => void resource.refresh()}
      />
    );
  }
  const { flags, canWrite } = resource.data.data;

  const choose = async (flag: BehaviorFlagKey, value: string) => {
    if (flags[flag] === value) return;
    const update = behaviorFlagsSchema.partial().parse({ [flag]: value });
    setBusy(true);
    setNotice(null);
    try {
      await stepUp.guard(() => setBehaviorFlags(update));
      setNotice({ ok: true, text: `${BEHAVIOR_FLAG_LABELS[flag].title}: alterado.` });
      void resource.refresh();
    } catch (error) {
      setNotice({
        ok: false,
        text: error instanceof Error ? error.message : 'Não foi possível alterar.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <SectorHeader
        title="Comportamento da IA"
        icon={SlidersHorizontal}
        meta={resource.data.meta}
        refreshing={resource.loading}
        onRefresh={() => void resource.refresh()}
      />
      {notice ? <Notice tone={notice.ok ? 'info' : 'warning'} title={notice.text} /> : null}
      {canWrite ? null : (
        <Notice tone="info" title="Só o administrador pode trocar estas chaves." />
      )}
      <PanelGrid>
        {behaviorFlagKeySchema.options.map((flag) => (
          <FlagPanel
            key={flag}
            flag={flag}
            current={flags[flag]}
            disabled={!canWrite || busy}
            onChoose={(value) => void choose(flag, value)}
          />
        ))}
      </PanelGrid>
      {stepUp.dialog}
    </div>
  );
}
