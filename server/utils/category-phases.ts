import { getPhases, loadPhases } from '~/server/services/phases';
import type { CategoryPhase } from '~/types';

export async function categoryPhases(categoryId: string, includeInactive = false): Promise<CategoryPhase[]> {
  return (await (includeInactive ? loadPhases(categoryId) : getPhases(categoryId))).map(p => ({
    id: p.id, name: p.name, sort_order: p.sortOrder, is_initial: p.isInitial,
    is_final: p.isFinal, pauses_sla: p.pausesSla, is_active: p.isActive, actions: p.actions,
  }));
}
