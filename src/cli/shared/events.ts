/** 共享层：CLI 事件批次构建。 */
import type { EventBatch } from '../../engine/events'
import type { SimulationEvent } from '../../schema/events'

export function buildEventBatches(
  inlineEvents: SimulationEvent[],
  fileEvents: SimulationEvent[],
): EventBatch[] {
  const batches: EventBatch[] = []
  if (inlineEvents.length > 0) {
    batches.push({ source: 'cli-inline', events: inlineEvents })
  }
  if (fileEvents.length > 0) {
    batches.push({ source: 'cli-file', events: fileEvents })
  }
  return batches
}
