let counter = 0

export function createId(prefix: string): string {
  counter += 1
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`
}

/**
 * 将任意名称转换为小写英文 / 数字 / 下划线标识符：
 * - camelCase / PascalCase 拆成下划线（functionCall → function_call）；
 * - 非 ASCII 字符、空格、点、连字符等统一折叠为下划线；
 * - 以数字开头时加 `n_` 前缀；无法得到有效字符时返回空字符串。
 */
export function toSnakeCaseId(input: string): string {
  const cleaned = input
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_')
    .toLowerCase()
  if (cleaned === '') {
    return ''
  }
  return /^[0-9]/.test(cleaned) ? `n_${cleaned}` : cleaned
}

/** 生成同类型元素中不重复的英文标识符：`<stem>_1`、`<stem>_2`… */
export function uniqueSemanticId(
  base: string,
  existing: Iterable<string>,
  fallback = 'item',
): string {
  const occupied = existing instanceof Set ? existing : new Set(existing)
  const stem = toSnakeCaseId(base) || toSnakeCaseId(fallback) || 'item'
  let index = 1
  while (occupied.has(`${stem}_${index}`)) {
    index += 1
  }
  return `${stem}_${index}`
}

/** 若已有 id 本身是英文 snake_case，则去掉末尾数字后缀作为复制基名；否则使用 fallback。 */
export function semanticBaseFromId(id: string, fallback: string): string {
  const stem = id.replace(/_\d+$/, '')
  return /^[a-z][a-z0-9_]*$/.test(stem) ? stem : toSnakeCaseId(fallback) || 'item'
}
