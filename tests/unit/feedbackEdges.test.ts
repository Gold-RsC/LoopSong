import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { detectFeedbackConnectionIds, detectFeedbackEdges } from '../../src/editor/feedbackEdges'
import type { BlockInstance, Connection } from '../../src/schema/project'
import { createVcmExample } from '../../src/examples/vcmProject'

function block(id: string, type = 'gain'): BlockInstance {
  return { id, type, name: id, position: { x: 0, y: 0 }, params: {} }
}

function connection(id: string, from: string, to: string): Connection {
  return { id, from: { blockId: from, port: 'y' }, to: { blockId: to, port: 'u' } }
}

describe('反馈回边检测', () => {
  it('标记闭环回边，跳过指向 unitDelay 的延迟断开边', () => {
    const blocks = [block('a'), block('b'), block('delay', 'unitDelay')]
    const connections = [
      connection('c1', 'a', 'b'),
      connection('c2', 'b', 'a'),
      connection('c3', 'a', 'delay'),
      connection('c4', 'delay', 'b'),
    ]
    const feedback = detectFeedbackConnectionIds(blocks, connections)
    expect([...feedback]).toEqual(['c2'])
  })

  it('VCM 闭环示例包含被标记的反馈回边', () => {
    const project = createVcmExample()
    expect(detectFeedbackConnectionIds(project.blocks, project.connections).size).toBeGreaterThan(0)
  })

  it('无环图没有回边', () => {
    const feedback = detectFeedbackConnectionIds(
      [block('a'), block('b')],
      [connection('c1', 'a', 'b')],
    )
    expect(feedback.size).toBe(0)
  })

  it('显式 unitDelay 位于反馈环中时把进入它的连线标为 explicit', () => {
    const blocks = [block('a'), block('b'), block('delay', 'unitDelay')]
    const connections = [
      connection('c1', 'a', 'delay'),
      connection('c2', 'delay', 'b'),
      connection('c3', 'b', 'a'),
    ]
    const feedback = detectFeedbackEdges(blocks, connections)
    expect([...feedback.entries()]).toEqual([['c1', 'explicit']])
    expect(detectFeedbackConnectionIds(blocks, connections).size).toBe(0)
  })

  it('前馈 unitDelay 不在反馈环中时不标记', () => {
    const feedback = detectFeedbackEdges(
      [block('a'), block('b'), block('delay', 'unitDelay')],
      [connection('c1', 'a', 'delay'), connection('c2', 'delay', 'b')],
    )
    expect(feedback.size).toBe(0)
  })

  it('内置组件 SOGI 与积分型功率级的反馈环都能被标记', () => {
    const sogi = builtinComponents.find((component) => component.id === 'builtin.diansai-sogi')
    const buck = builtinComponents.find(
      (component) => component.id === 'builtin.diansai-half-bridge-buck',
    )
    expect(sogi).toBeDefined()
    expect(buck).toBeDefined()
    const sogiFeedback = detectFeedbackEdges(sogi!.blocks, sogi!.connections)
    expect([...sogiFeedback.values()].filter((kind) => kind === 'explicit').length).toBeGreaterThan(
      0,
    )
    const buckFeedback = detectFeedbackEdges(buck!.blocks, buck!.connections)
    expect([...buckFeedback.values()].filter((kind) => kind === 'auto').length).toBeGreaterThan(0)
  })
})
