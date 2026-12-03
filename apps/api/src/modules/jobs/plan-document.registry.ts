import { Injectable } from '@nestjs/common';

export type PlanDocumentKind = 'treino' | 'alimentacao' | 'prova';

export interface RenderedPlanDocument {
  buffer: Buffer;
  fileName: string;
}

export interface PlanDocumentRenderer {
  render(userId: string, kind: PlanDocumentKind): Promise<RenderedPlanDocument | null>;
}

@Injectable()
export class PlanDocumentRegistry {
  private readonly renderers = new Map<PlanDocumentKind, PlanDocumentRenderer>();

  register(
    renderer: PlanDocumentRenderer,
    kinds: readonly PlanDocumentKind[] = ['treino', 'alimentacao'],
  ): void {
    for (const kind of kinds) this.renderers.set(kind, renderer);
  }

  async render(userId: string, kind: PlanDocumentKind): Promise<RenderedPlanDocument | null> {
    const renderer = this.renderers.get(kind);
    if (!renderer) throw new Error(`gerador de PDF não registrado: ${kind}`);
    return renderer.render(userId, kind);
  }
}
