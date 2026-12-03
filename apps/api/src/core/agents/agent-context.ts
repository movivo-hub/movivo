import type { MethodologyParameters } from '@movivo/shared';

import type { MethodologyDomain, StateSlice } from './agent-task';

export interface MethodologyContext {
  text: string;
  versions: Partial<Record<MethodologyDomain, number>>;
  parameters?: Partial<Record<MethodologyDomain, MethodologyParameters>>;
}

export interface StateContext {
  slices: Partial<Record<StateSlice, unknown>>;
  version: number;
}

export interface AgentContextSources {
  methodology(domains: readonly MethodologyDomain[]): Promise<MethodologyContext>;
  state(slices: readonly StateSlice[]): Promise<StateContext>;
}

export interface PublishedMethodology {
  render(domains: readonly MethodologyDomain[]): Promise<MethodologyContext>;
}
export const PUBLISHED_METHODOLOGY = Symbol('MOVIVO_PUBLISHED_METHODOLOGY');
