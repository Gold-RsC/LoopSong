import type { RuntimeBlock } from './runtime'

function less(a: RuntimeBlock, b: RuntimeBlock): boolean {
  if (a.nextTick !== b.nextTick) {
    return a.nextTick < b.nextTick
  }
  if (a.trigger.priority !== b.trigger.priority) {
    return a.trigger.priority < b.trigger.priority
  }
  return a.id < b.id
}

class BlockHeap {
  private items: RuntimeBlock[] = []

  get size(): number {
    return this.items.length
  }

  peek(): RuntimeBlock | undefined {
    return this.items[0]
  }

  clear(): void {
    this.items.length = 0
  }

  push(block: RuntimeBlock): void {
    const items = this.items
    items.push(block)
    let index = items.length - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (!less(items[index], items[parent])) {
        break
      }
      const temp = items[index]
      items[index] = items[parent]
      items[parent] = temp
      index = parent
    }
  }

  pop(): RuntimeBlock | undefined {
    const items = this.items
    if (items.length === 0) {
      return undefined
    }
    const top = items[0]
    const last = items.pop()
    if (items.length > 0 && last) {
      items[0] = last
      let index = 0
      for (;;) {
        const left = index * 2 + 1
        const right = left + 1
        let smallest = index
        if (left < items.length && less(items[left], items[smallest])) {
          smallest = left
        }
        if (right < items.length && less(items[right], items[smallest])) {
          smallest = right
        }
        if (smallest === index) {
          break
        }
        const temp = items[index]
        items[index] = items[smallest]
        items[smallest] = temp
        index = smallest
      }
    }
    return top
  }
}

export class Scheduler {
  private heap = new BlockHeap()
  private due: RuntimeBlock[] = []

  constructor(blocks: RuntimeBlock[]) {
    this.reset(blocks)
  }

  reset(blocks: RuntimeBlock[]): void {
    this.heap.clear()
    for (const block of blocks) {
      if (block.triggerGroups.length > 0 || block.constexpr) {
        continue
      }
      block.nextTick = block.trigger.offset
      this.heap.push(block)
    }
  }

  popDue(tick: number): RuntimeBlock[] {
    this.due.length = 0
    for (;;) {
      const next = this.heap.peek()
      if (!next || next.nextTick > tick) {
        break
      }
      const block = this.heap.pop()
      if (block) {
        this.due.push(block)
      }
    }
    return this.due
  }

  reschedule(blocks: RuntimeBlock[]): void {
    for (const block of blocks) {
      if (block.triggerGroups.length > 0 || block.constexpr) {
        continue
      }
      block.nextTick += block.trigger.period
      this.heap.push(block)
    }
  }
}
