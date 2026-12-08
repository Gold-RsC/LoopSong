import type { CSSProperties } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { getBlockCategory, getBlockDefinition } from '../../blocks/catalog'
import { useEngineStore } from '../../store/engineStore'
import { useProjectStore } from '../../store/projectStore'

export type BlockFlowNode = Node<{ blockId: string }, 'block'>

export default function BlockNode({ id, selected }: NodeProps<BlockFlowNode>) {
  const block = useProjectStore((state) =>
    state.project.blocks.find((candidate) => candidate.id === id),
  )
  const issueLevel = useEngineStore((state) => {
    let level: 'error' | 'warning' | null = null
    for (const issue of state.issues) {
      if (issue.blockId !== id) {
        continue
      }
      if (issue.severity === 'error') {
        return 'error'
      }
      level = 'warning'
    }
    return level
  })

  if (!block) {
    return null
  }

  const definition = getBlockDefinition(block.type)
  if (!definition) {
    return null
  }

  const category = getBlockCategory(definition.category)
  const style = { '--node-color': category.color } as CSSProperties

  return (
    <div
      className={`flow-node${selected ? ' flow-node-selected' : ''}${
        issueLevel ? ` flow-node-${issueLevel}` : ''
      }`}
      style={style}
      data-testid="block-node"
      data-block-id={block.id}
      data-block-type={block.type}
    >
      <header className="flow-node-header">
        <span className="flow-node-dot" aria-hidden="true" />
        <span className="flow-node-title" title={block.name}>
          {block.name}
        </span>
        {issueLevel && (
          <span
            className={`flow-node-issue flow-node-issue-${issueLevel}`}
            title={issueLevel === 'error' ? '存在校验错误' : '存在校验警告'}
          >
            !
          </span>
        )}
        <span className="flow-node-type">{definition.label}</span>
      </header>

      <div className="flow-node-body">
        {definition.inputs.map((port) => (
          <div className="flow-port flow-port-input" key={`in-${port.id}`}>
            <Handle
              className="flow-handle"
              type="target"
              position={Position.Left}
              id={port.id}
              isConnectable
            />
            <span className="flow-port-label">{port.label}</span>
            {port.unit && <span className="flow-port-unit">{port.unit}</span>}
          </div>
        ))}

        {definition.outputs.map((port) => (
          <div className="flow-port flow-port-output" key={`out-${port.id}`}>
            {port.unit && <span className="flow-port-unit">{port.unit}</span>}
            <span className="flow-port-label">{port.label}</span>
            <Handle
              className="flow-handle"
              type="source"
              position={Position.Right}
              id={port.id}
              isConnectable
            />
          </div>
        ))}
      </div>
    </div>
  )
}
