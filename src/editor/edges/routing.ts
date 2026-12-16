import { Position, type Edge } from '@xyflow/react'
import type { Connection } from '../../schema/project'

const CELL = 20
/** 节点边缘之外必须保留的净空，避免导线压住元件。 */
const NODE_MARGIN = 32
/** 从端口引出的固定短桩长度。 */
const STUB = 48
const PADDING = 160
const TURN_COST = 10
const BEND_RADIUS = 36

/** 逐级降低净空重试，保证不出穿节点的线。 */
const FALLBACK_MARGINS = [NODE_MARGIN, 12, 0]

interface Point {
  x: number
  y: number
}

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

interface NodeRect extends Rect {
  id: string
}

interface HandleInfo {
  point: Point
  position: Position
}

export interface RoutingNode {
  id: string
  internals: {
    positionAbsolute: Point
    handleBounds?: {
      source: Array<{
        id?: string | null
        x: number
        y: number
        width: number
        height: number
        position: Position
      }> | null
      target: Array<{
        id?: string | null
        x: number
        y: number
        width: number
        height: number
        position: Position
      }> | null
    }
  }
  measured?: { width?: number; height?: number }
}

function segmentClear(a: Point, b: Point, rects: NodeRect[], excludeIds: Set<string>): boolean {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  for (const rect of rects) {
    if (excludeIds.has(rect.id)) {
      continue
    }
    if (
      maxX > rect.left + 0.01 &&
      minX < rect.right - 0.01 &&
      maxY > rect.top + 0.01 &&
      minY < rect.bottom - 0.01
    ) {
      return false
    }
  }
  return true
}

function pathClear(points: Point[], rects: NodeRect[], excludeIds: Set<string>): boolean {
  for (let index = 0; index < points.length - 1; index += 1) {
    if (!segmentClear(points[index], points[index + 1], rects, excludeIds)) {
      return false
    }
  }
  return true
}

interface Grid {
  x0: number
  y0: number
  cols: number
  rows: number
}

/** 0 = 起点，1 = 右，2 = 左，3 = 上，4 = 下。 */
type Direction = 0 | 1 | 2 | 3 | 4

const OPPOSITE: Record<Direction, Direction> = {
  0: 0,
  1: 2,
  2: 1,
  3: 4,
  4: 3,
}

interface SearchNode {
  xi: number
  yi: number
  dir: Direction
  g: number
  f: number
}

function handleInfo(
  node: RoutingNode | undefined,
  port: string,
  type: 'source' | 'target',
): HandleInfo | null {
  const bounds = node?.internals.handleBounds
  const handles = type === 'source' ? bounds?.source : bounds?.target
  const handle = handles?.find((entry) => entry.id === port)
  if (!node || !handle) {
    return null
  }
  return {
    point: {
      x: node.internals.positionAbsolute.x + handle.x + handle.width / 2,
      y: node.internals.positionAbsolute.y + handle.y + handle.height / 2,
    },
    position: handle.position,
  }
}

function stub(point: Point, position: Position): Point {
  switch (position) {
    case Position.Left:
      return { x: point.x - STUB, y: point.y }
    case Position.Right:
      return { x: point.x + STUB, y: point.y }
    case Position.Top:
      return { x: point.x, y: point.y - STUB }
    case Position.Bottom:
    default:
      return { x: point.x, y: point.y + STUB }
  }
}

function nodeRect(node: RoutingNode): NodeRect | null {
  const width = node.measured?.width
  const height = node.measured?.height
  if (!width || !height) {
    return null
  }
  return {
    id: node.id,
    left: node.internals.positionAbsolute.x,
    top: node.internals.positionAbsolute.y,
    right: node.internals.positionAbsolute.x + width,
    bottom: node.internals.positionAbsolute.y + height,
  }
}

function buildBounds(rects: NodeRect[], points: Point[]): Grid {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  for (const rect of rects) {
    xs.push(rect.left, rect.right)
    ys.push(rect.top, rect.bottom)
  }
  const minX = Math.min(...xs) - PADDING
  const maxX = Math.max(...xs) + PADDING
  const minY = Math.min(...ys) - PADDING
  const maxY = Math.max(...ys) + PADDING
  const x0 = Math.floor(minX / CELL) * CELL
  const y0 = Math.floor(minY / CELL) * CELL
  return {
    x0,
    y0,
    cols: Math.max(2, Math.ceil((maxX - x0) / CELL) + 1),
    rows: Math.max(2, Math.ceil((maxY - y0) / CELL) + 1),
  }
}

function buildBlocked(grid: Grid, rects: NodeRect[], margin: number): Uint8Array {
  const blocked = new Uint8Array(grid.cols * grid.rows)
  for (const rect of rects) {
    const left = rect.left - margin
    const top = rect.top - margin
    const right = rect.right + margin
    const bottom = rect.bottom + margin
    const startX = Math.max(0, Math.floor((left - grid.x0) / CELL))
    const endX = Math.min(grid.cols - 1, Math.ceil((right - grid.x0) / CELL))
    const startY = Math.max(0, Math.floor((top - grid.y0) / CELL))
    const endY = Math.min(grid.rows - 1, Math.ceil((bottom - grid.y0) / CELL))
    for (let yi = startY; yi <= endY; yi += 1) {
      const cy = grid.y0 + yi * CELL
      if (cy <= top || cy >= bottom) {
        continue
      }
      for (let xi = startX; xi <= endX; xi += 1) {
        const cx = grid.x0 + xi * CELL
        if (cx > left && cx < right) {
          blocked[yi * grid.cols + xi] = 1
        }
      }
    }
  }
  return blocked
}

function cellOf(grid: Grid, point: Point): { xi: number; yi: number } {
  return {
    xi: Math.max(0, Math.min(grid.cols - 1, Math.round((point.x - grid.x0) / CELL))),
    yi: Math.max(0, Math.min(grid.rows - 1, Math.round((point.y - grid.y0) / CELL))),
  }
}

function cellKey(xi: number, yi: number, dir: Direction): number {
  return ((yi * 100000 + xi) << 3) | dir
}

class Queue {
  private items: SearchNode[] = []

  get size(): number {
    return this.items.length
  }

  push(node: SearchNode): void {
    const items = this.items
    items.push(node)
    let index = items.length - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (items[parent].f <= items[index].f) {
        break
      }
      const temp = items[index]
      items[index] = items[parent]
      items[parent] = temp
      index = parent
    }
  }

  pop(): SearchNode | undefined {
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
        if (left < items.length && items[left].f < items[smallest].f) {
          smallest = left
        }
        if (right < items.length && items[right].f < items[smallest].f) {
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

function routeCells(grid: Grid, blocked: Uint8Array, start: Point, end: Point): Point[] | null {
  const startCell = cellOf(grid, start)
  const endCell = cellOf(grid, end)
  if (
    blocked[startCell.yi * grid.cols + startCell.xi] === 1 ||
    blocked[endCell.yi * grid.cols + endCell.xi] === 1
  ) {
    return null
  }
  const total = grid.cols * grid.rows
  const gScore = new Map<number, number>()
  const cameFrom = new Map<number, number>()
  const queue = new Queue()
  const startKey = cellKey(startCell.xi, startCell.yi, 0)
  gScore.set(startKey, 0)
  queue.push({
    ...startCell,
    dir: 0,
    g: 0,
    f: Math.abs(startCell.xi - endCell.xi) + Math.abs(startCell.yi - endCell.yi),
  })

  let finalKey: number | null = null
  let iterations = 0
  while (queue.size > 0 && iterations < total * 8) {
    iterations += 1
    const current = queue.pop()
    if (!current) {
      break
    }
    const key = cellKey(current.xi, current.yi, current.dir)
    if (current.g > (gScore.get(key) ?? Infinity)) {
      continue
    }
    if (current.xi === endCell.xi && current.yi === endCell.yi) {
      finalKey = key
      break
    }
    const neighbors: Array<{ xi: number; yi: number; dir: 1 | 2 | 3 | 4 }> = []
    if (current.xi > 0) {
      neighbors.push({ xi: current.xi - 1, yi: current.yi, dir: 2 })
    }
    if (current.xi < grid.cols - 1) {
      neighbors.push({ xi: current.xi + 1, yi: current.yi, dir: 1 })
    }
    if (current.yi > 0) {
      neighbors.push({ xi: current.xi, yi: current.yi - 1, dir: 3 })
    }
    if (current.yi < grid.rows - 1) {
      neighbors.push({ xi: current.xi, yi: current.yi + 1, dir: 4 })
    }
    for (const neighbor of neighbors) {
      if (current.dir !== 0 && neighbor.dir === OPPOSITE[current.dir]) {
        continue
      }
      const index = neighbor.yi * grid.cols + neighbor.xi
      if (blocked[index] === 1) {
        continue
      }
      const turn = current.dir !== 0 && current.dir !== neighbor.dir ? TURN_COST : 0
      const nextG = current.g + 1 + turn
      const nextKey = cellKey(neighbor.xi, neighbor.yi, neighbor.dir)
      if (nextG >= (gScore.get(nextKey) ?? Infinity)) {
        continue
      }
      gScore.set(nextKey, nextG)
      cameFrom.set(nextKey, key)
      const heuristic = Math.abs(neighbor.xi - endCell.xi) + Math.abs(neighbor.yi - endCell.yi)
      queue.push({ ...neighbor, g: nextG, f: nextG + heuristic })
    }
  }

  if (finalKey === null) {
    return null
  }
  const cells: Array<{ xi: number; yi: number }> = []
  let key: number | undefined = finalKey
  while (key !== undefined) {
    const dir = key & 7
    const cell = Math.floor(key / 8)
    const yi = Math.floor(cell / 100000)
    const xi = cell % 100000
    cells.push({ xi, yi })
    key = cameFrom.get(key)
    if (dir === 0) {
      break
    }
  }
  cells.reverse()
  // 环路擦除：状态里带方向时可能绕回同一格，这里把中间绕行剪掉。
  const clean: Array<{ xi: number; yi: number }> = []
  const seen = new Map<number, number>()
  for (const cell of cells) {
    const id = cell.yi * grid.cols + cell.xi
    const existing = seen.get(id)
    if (existing !== undefined) {
      for (let index = existing + 1; index < clean.length; index += 1) {
        const removed = clean[index]
        seen.delete(removed.yi * grid.cols + removed.xi)
      }
      clean.length = existing + 1
      continue
    }
    seen.set(id, clean.length)
    clean.push(cell)
  }
  return clean.map((cell) => ({
    x: grid.x0 + cell.xi * CELL,
    y: grid.y0 + cell.yi * CELL,
  }))
}

function simplify(points: Point[]): Point[] {
  const result: Point[] = []
  for (const point of points) {
    const last = result[result.length - 1]
    if (last && Math.abs(last.x - point.x) < 0.01 && Math.abs(last.y - point.y) < 0.01) {
      continue
    }
    const before = result[result.length - 2]
    if (
      before &&
      last &&
      ((Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - point.x) < 0.01) ||
        (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - point.y) < 0.01))
    ) {
      result[result.length - 1] = point
      continue
    }
    result.push(point)
  }
  return result
}

function appendOrthogonal(points: Point[], target: Point, rects: NodeRect[]): boolean {
  const last = points[points.length - 1]
  if (!last) {
    points.push(target)
    return true
  }
  if (Math.abs(last.x - target.x) < 0.01 || Math.abs(last.y - target.y) < 0.01) {
    points.push(target)
    return true
  }
  const horizontal = [last, { x: target.x, y: last.y }, target]
  const vertical = [last, { x: last.x, y: target.y }, target]
  const candidates =
    Math.abs(last.x - target.x) >= Math.abs(last.y - target.y)
      ? [horizontal, vertical]
      : [vertical, horizontal]
  for (const candidate of candidates) {
    if (pathClear(candidate, rects, new Set())) {
      points.push(candidate[1], candidate[2])
      return true
    }
  }
  return false
}

/** 两点之间能直接到达的正交折线；必要时返回带一个拐点的 L 形。 */
function orthogonalLink(from: Point, to: Point, rects: NodeRect[]): Point[] | null {
  if (Math.abs(from.x - to.x) < 0.01 || Math.abs(from.y - to.y) < 0.01) {
    return segmentClear(from, to, rects, new Set()) ? [from, to] : null
  }
  const horizontal = [from, { x: to.x, y: from.y }, to]
  const vertical = [from, { x: from.x, y: to.y }, to]
  const candidates =
    Math.abs(from.x - to.x) >= Math.abs(from.y - to.y)
      ? [horizontal, vertical]
      : [vertical, horizontal]
  return candidates.find((candidate) => pathClear(candidate, rects, new Set())) ?? null
}

/**
 * 拉直走线：从当前点尽量直接连到后面的点，删掉网格走线在端口附近
 * 或障碍拐角处形成的小回环、小台阶。端点短桩与端口保持不变。
 */
function shortcutPath(points: Point[], rects: NodeRect[]): Point[] {
  if (points.length <= 3) {
    return points
  }
  const middle = points.slice(1, -1)
  const result: Point[] = [middle[0]]
  let index = 0
  while (index < middle.length - 1) {
    let jumped = false
    for (let next = middle.length - 1; next > index + 1; next -= 1) {
      const link = orthogonalLink(middle[index], middle[next], rects)
      if (!link) {
        continue
      }
      if (link.length === 3) {
        result.push(link[1])
      }
      result.push(middle[next])
      index = next
      jumped = true
      break
    }
    if (!jumped) {
      result.push(middle[index + 1])
      index += 1
    }
  }
  return [points[0], ...result, points[points.length - 1]]
}

function roundedPath(points: Point[]): string {
  if (points.length === 0) {
    return ''
  }
  const parts = [`M ${points[0].x} ${points[0].y}`]
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1]
    const current = points[index]
    const next = points[index + 1]
    const inLength = Math.hypot(current.x - previous.x, current.y - previous.y)
    const outLength = Math.hypot(next.x - current.x, next.y - current.y)
    const radius = Math.min(BEND_RADIUS, inLength / 2, outLength / 2)
    if (radius < 0.5) {
      parts.push(`L ${current.x} ${current.y}`)
      continue
    }
    const before = {
      x: current.x - ((current.x - previous.x) / inLength) * radius,
      y: current.y - ((current.y - previous.y) / inLength) * radius,
    }
    const after = {
      x: current.x + ((next.x - current.x) / outLength) * radius,
      y: current.y + ((next.y - current.y) / outLength) * radius,
    }
    parts.push(`L ${before.x} ${before.y}`)
    parts.push(`Q ${current.x} ${current.y} ${after.x} ${after.y}`)
  }
  const last = points[points.length - 1]
  parts.push(`L ${last.x} ${last.y}`)
  return parts.join(' ')
}

interface PreparedConnection {
  connection: Connection
  sourceHandle: HandleInfo
  targetHandle: HandleInfo
  start: Point
  end: Point
}

function assemblePath(
  entry: PreparedConnection,
  route: Point[],
  rects: NodeRect[],
): Point[] | null {
  const points: Point[] = [entry.sourceHandle.point, entry.start]
  for (const point of route) {
    if (!appendOrthogonal(points, point, rects)) {
      return null
    }
  }
  if (!appendOrthogonal(points, entry.end, rects)) {
    return null
  }
  points.push(entry.targetHandle.point)

  const expanded = rects.map((rect) => ({
    ...rect,
    left: rect.left - NODE_MARGIN,
    top: rect.top - NODE_MARGIN,
    right: rect.right + NODE_MARGIN,
    bottom: rect.bottom + NODE_MARGIN,
  }))
  const smoothed = simplify(shortcutPath(simplify(points), expanded))

  for (let index = 0; index < smoothed.length - 1; index += 1) {
    const exclude = new Set<string>()
    if (index === 0) {
      exclude.add(entry.connection.from.blockId)
    }
    if (index === smoothed.length - 2) {
      exclude.add(entry.connection.to.blockId)
    }
    if (!segmentClear(smoothed[index], smoothed[index + 1], rects, exclude)) {
      return null
    }
  }
  return smoothed
}

/**
 * 只负责“导线避开元件”的正交走线：
 * 不尝试消除导线之间的交叉或重合，优先保证走线短、画布可读。
 */
function pathMidpoint(points: Point[]): Point {
  if (points.length === 0) {
    return { x: 0, y: 0 }
  }
  let total = 0
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    )
  }
  let remaining = total / 2
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const current = points[index]
    const length = Math.hypot(current.x - previous.x, current.y - previous.y)
    if (length >= remaining && length > 0) {
      const ratio = remaining / length
      return {
        x: previous.x + (current.x - previous.x) * ratio,
        y: previous.y + (current.y - previous.y) * ratio,
      }
    }
    remaining -= length
  }
  return points[points.length - 1]
}

export function buildRoutedEdges(
  connections: Connection[],
  selectedConnectionId: string | null,
  nodeLookup: ReadonlyMap<string, RoutingNode>,
  signalKinds: ReadonlyMap<string, 'number' | 'bool' | 'trigger'> = new Map(),
  feedbackConnectionIds: ReadonlySet<string> = new Set(),
): Edge[] {
  const nodes = [...nodeLookup.values()]
  const rects = nodes.map(nodeRect).filter((rect): rect is NodeRect => rect !== null)
  const prepared: PreparedConnection[] = []
  for (const connection of connections) {
    const sourceNode = nodeLookup.get(connection.from.blockId)
    const targetNode = nodeLookup.get(connection.to.blockId)
    const sourceHandle = handleInfo(sourceNode, connection.from.port, 'source')
    const targetHandle = handleInfo(targetNode, connection.to.port, 'target')
    if (!sourceHandle || !targetHandle) {
      continue
    }
    prepared.push({
      connection,
      sourceHandle,
      targetHandle,
      start: stub(sourceHandle.point, sourceHandle.position),
      end: stub(targetHandle.point, targetHandle.position),
    })
  }
  if (prepared.length === 0) {
    return connections.map((connection) => {
      const signalKind = signalKinds.get(connection.id) ?? 'number'
      const trigger = signalKind === 'trigger'
      const feedback = feedbackConnectionIds.has(connection.id)
      return {
        id: connection.id,
        type: 'routed',
        source: connection.from.blockId,
        sourceHandle: connection.from.port,
        target: connection.to.blockId,
        targetHandle: connection.to.port,
        selected: connection.id === selectedConnectionId,
        className: `flow-edge flow-edge-${signalKind}${feedback ? ' flow-edge-feedback' : ''}`,
        data: {
          flowLayer: trigger ? 'trigger' : 'data',
          signalKind,
          feedback,
        },
      }
    })
  }
  const grid = buildBounds(
    rects,
    prepared.flatMap((entry) => [entry.start, entry.end]),
  )
  const paths = new Map<string, string>()
  const midpoints = new Map<string, Point>()
  const fallbackIds = new Set<string>()

  for (const entry of prepared) {
    let points: Point[] | null = null
    for (const margin of FALLBACK_MARGINS) {
      const blocked = buildBlocked(grid, rects, margin)
      const route = routeCells(grid, blocked, entry.start, entry.end)
      if (!route) {
        continue
      }
      const candidate = assemblePath(entry, route, rects)
      if (!candidate) {
        continue
      }
      points = candidate
      break
    }
    if (!points) {
      fallbackIds.add(entry.connection.id)
      continue
    }
    paths.set(entry.connection.id, roundedPath(points))
    midpoints.set(entry.connection.id, pathMidpoint(points))
  }

  return connections.map((connection) => {
    const signalKind = signalKinds.get(connection.id) ?? 'number'
    const trigger = signalKind === 'trigger'
    const feedback = feedbackConnectionIds.has(connection.id)
    return {
      id: connection.id,
      type: 'routed',
      data: {
        path: paths.get(connection.id),
        midpoint: midpoints.get(connection.id),
        fallback: fallbackIds.has(connection.id),
        flowLayer: trigger ? 'trigger' : 'data',
        signalKind,
        feedback,
      },
      source: connection.from.blockId,
      sourceHandle: connection.from.port,
      target: connection.to.blockId,
      targetHandle: connection.to.port,
      selected: connection.id === selectedConnectionId,
      className: `flow-edge flow-edge-${signalKind}${feedback ? ' flow-edge-feedback' : ''}`,
    }
  })
}
