import { getPhases } from '~/server/services/phases';
import type { CategoryPhase } from '~/types';

export async function categoryPhases(categoryId: string): Promise<CategoryPhase[]> {
  return (await getPhases(categoryId)).map(p => ({
    id: p.id, name: p.name, sort_order: p.sortOrder, is_initial: p.isInitial,
    is_final: p.isFinal, pauses_sla: p.pausesSla, actions: p.actions,
  }));
}
