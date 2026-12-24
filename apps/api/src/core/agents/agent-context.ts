import type { MethodologyParameters } from '@movivo/shared';

import type { StudentIdentity } from '../ai/pii-scrubber';
import type { StudentNow } from '../time/student-clock';
import type { MethodologyDomain, MethodologyFocus, StateSlice } from './agent-task';

export interface MethodologyContext {
  text: string;
  versions: Partial<Record<MethodologyDomain, number>>;
  parameters?: Partial<Record<MethodologyDomain, MethodologyParameters>>;
}

export interface StateContext {
  slices: Partial<Record<StateSlice, unknown>>;
  version: number;
  identity?: StudentIdentity;
  now?: StudentNow;
}

export interface AgentContextSources {
  methodology(
    domains: readonly MethodologyDomain[],
    focus?: MethodologyFocus,
  ): Promise<MethodologyContext>;
  state(slices: readonly StateSlice[]): Promise<StateContext>;
}

export interface PublishedMethodology {
  render(
    domains: readonly MethodologyDomain[],
    focus?: MethodologyFocus,
  ): Promise<MethodologyContext>;
}
export const PUBLISHED_METHODOLOGY = Symbol('MOVIVO_PUBLISHED_METHODOLOGY');
