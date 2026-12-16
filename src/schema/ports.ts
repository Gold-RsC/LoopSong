/** 组件 / 函数调用实例上的可选触发输入；定义本身不包含此端口。 */
export const COMPONENT_TRIGGER_PORT_ID = '__trigger'

/**
 * 条件性系统输出：只有接入 __trigger 的节点才拥有 __done。
 * 本 tick 实际执行时为触发高电平，冻结时无效（0），用于向下游 __trigger 延续作用域。
 */
export const COMPONENT_DONE_PORT_ID = '__done'

/** 系统端口保留名：组件接口、函数方法端口均不得使用。 */
export const RESERVED_SYSTEM_PORT_IDS = new Set([COMPONENT_TRIGGER_PORT_ID, COMPONENT_DONE_PORT_ID])

export function isSystemPortId(portId: string): boolean {
  return RESERVED_SYSTEM_PORT_IDS.has(portId)
}

export function hasTriggerConnection(
  blockId: string,
  connections: ReadonlyArray<{ to: { blockId: string; port: string } }>,
): boolean {
  return connections.some(
    (connection) =>
      connection.to.blockId === blockId && connection.to.port === COMPONENT_TRIGGER_PORT_ID,
  )
}
