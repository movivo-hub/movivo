import type { EnduranceMetrics, SessionModality } from '@movivo/shared';

import type { AgentRunner } from '../../../core/agents/agent-runner';
import { workoutScreenshotTask, type WorkoutScreenshotOutput } from '../../vision/vision-tasks';

export interface PrintImage {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
}

export interface PrintedWorkout {
  modality: SessionModality;
  metrics: EnduranceMetrics;
  confidence: WorkoutScreenshotOutput['confidence'];
  date: string | null;
}

const NO_CONTEXT = {
  methodology: async () => ({ text: '', versions: {} }),
  state: async () => ({ slices: {}, version: 0 }),
};

function modalityOf(kind: WorkoutScreenshotOutput['kind']): SessionModality {
  return kind === 'RUNNING' || kind === 'STRENGTH' ? kind : 'EXTERNAL_SPORT';
}

export async function readPrintedWorkout(
  runner: AgentRunner,
  userId: string,
  image: PrintImage,
  about: { expectedModality?: SessionModality; today?: string },
): Promise<PrintedWorkout | null> {
  const { output } = await runner.run(
    workoutScreenshotTask,
    { expectedModality: about.expectedModality ?? null, today: about.today },
    { userId, sources: NO_CONTEXT, images: [{ type: 'image', ...image }] },
  );
  const { kind, metrics, confidence, date } = output;
  if (kind === 'NOT_A_WORKOUT' || Object.keys(metrics).length === 0) return null;
  return { modality: modalityOf(kind), metrics, confidence, date };
}
