import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { behaviorFlagsFrom, changesOf } from './behavior-flags';

describe('behaviorFlagsFrom', () => {
  it('usa o comportamento atual quando a tabela está vazia', () => {
    expect(behaviorFlagsFrom([])).toEqual(DEFAULT_BEHAVIOR_FLAGS);
  });

  it('aplica os valores válidos gravados no painel', () => {
    expect(
      behaviorFlagsFrom([
        { key: 'conversationQuality', value: 'v2' },
        { key: 'conversationEngine', value: 'agent' },
      ]),
    ).toEqual({
      ...DEFAULT_BEHAVIOR_FLAGS,
      conversationQuality: 'v2',
      conversationEngine: 'agent',
    });
  });

  it('ignora valor desconhecido e mantém o padrão seguro daquela chave', () => {
    expect(
      behaviorFlagsFrom([
        { key: 'conversationContext', value: 'agent' },
        { key: 'conversationQuality', value: 'v2' },
      ]),
    ).toEqual({ ...DEFAULT_BEHAVIOR_FLAGS, conversationQuality: 'v2' });
  });

  it('ignora chave que não existe', () => {
    expect(behaviorFlagsFrom([{ key: 'outraChave', value: 'v2' }])).toEqual(DEFAULT_BEHAVIOR_FLAGS);
  });
});

describe('changesOf', () => {
  it('lista só as chaves enviadas, na ordem do contrato', () => {
    expect(changesOf({ conversationEngine: 'agent', conversationQuality: 'v2' })).toEqual([
      { key: 'conversationQuality', value: 'v2' },
      { key: 'conversationEngine', value: 'agent' },
    ]);
  });
});
