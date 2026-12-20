import { ViewportPortal } from '@xyflow/react'
import { computeGroupBounds } from '../layout/groups'
import type { BlockInstance, ProjectGroup } from '../schema/project'

interface FlowGroupsProps {
  groups: ProjectGroup[]
  blocks: BlockInstance[]
  sizes?: ReadonlyMap<string, { width?: number; height?: number }>
}

/**
 * 画布分组背景层：按成员节点包围盒绘制半透明区域与标题。
 * 位于节点与连线下方，pointer-events 关闭，不参与拖动与连线交互。
 */
export default function FlowGroups({ groups, blocks, sizes }: FlowGroupsProps) {
  if (groups.length === 0) {
    return null
  }
  const bounds = computeGroupBounds(groups, blocks, sizes)
  if (bounds.length === 0) {
    return null
  }
  return (
    <ViewportPortal>
      <div className="flow-group-layer" aria-hidden="true">
        {bounds.map(({ group, box, members }) => {
          const color = group.color ?? '#4ea8ff'
          return (
            <div
              key={group.id}
              className="flow-group"
              data-group-id={group.id}
              data-group-member-count={members.length}
              style={{
                left: box.left,
                top: box.top,
                width: box.right - box.left,
                height: box.bottom - box.top,
                borderColor: color,
                backgroundColor: `${color}12`,
              }}
              title={group.description ?? group.label}
            >
              <div className="flow-group-header">
                <span className="flow-group-swatch" style={{ backgroundColor: color }} />
                <span className="flow-group-label">{group.label}</span>
                {group.description && (
                  <span className="flow-group-description">{group.description}</span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </ViewportPortal>
  )
}
