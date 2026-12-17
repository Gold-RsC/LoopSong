/**
 * 把引擎上报的运行时块 id 映射回当前画布图上的节点 id。
 *
 * - 顶层画布：只有节点本身被冻结（含被触发门控的组件实例的完成节点）才标记；
 *   组件内部子块因内部触发作用域冻结时，不外溢到未触发的顶层组件节点。
 * - 组件编辑器：运行时 id 形如 `实例::内部块`，按 `::本地块 id` 后缀匹配本地节点；
 *   不会把嵌套组件内部更深层的冻结误标到嵌套组件本身。
 */
export function resolveFrozenBlockIds(
  localBlockIds: Iterable<string>,
  frozenRuntimeIds: readonly string[] | undefined,
  insideComponentEditor: boolean,
): Set<string> {
  const result = new Set<string>()
  if (!frozenRuntimeIds || frozenRuntimeIds.length === 0) {
    return result
  }
  if (insideComponentEditor) {
    for (const id of localBlockIds) {
      const suffix = `::${id}`
      if (frozenRuntimeIds.some((runtimeId) => runtimeId.endsWith(suffix))) {
        result.add(id)
      }
    }
    return result
  }
  const frozenSet = new Set(frozenRuntimeIds)
  for (const id of localBlockIds) {
    if (frozenSet.has(id)) {
      result.add(id)
    }
  }
  return result
}
