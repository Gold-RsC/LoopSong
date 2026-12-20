/**
 * 测试台安全表达式求值器：只解析白名单语法（算术、函数调用、信号变量），
 * 不执行任意 JavaScript。变量为按 tick 对齐的时间序列，聚合函数将序列归约为标量。
 */

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExpressionError'
  }
}

type Value = { kind: 'series'; values: Float64Array } | { kind: 'scalar'; value: number }

interface Token {
  type: 'number' | 'identifier' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eof'
  value: string
  pos: number
}

const MAX_TOKENS = 300
const MAX_DEPTH = 32

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  const push = (type: Token['type'], value: string, pos: number): void => {
    tokens.push({ type, value, pos })
    if (tokens.length > MAX_TOKENS) {
      throw new ExpressionError(`表达式过长（超过 ${MAX_TOKENS} 个 token）`)
    }
  }
  while (index < input.length) {
    const char = input[index]
    if (/\s/.test(char)) {
      index += 1
      continue
    }
    if (/[0-9.]/.test(char)) {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(input.slice(index))
      if (!match) {
        throw new ExpressionError(`位置 ${index + 1} 处的数字格式无效`)
      }
      push('number', match[0], index)
      index += match[0].length
      continue
    }
    if (/[A-Za-z_]/.test(char)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(input.slice(index))
      if (!match) {
        throw new ExpressionError(`位置 ${index + 1} 处的标识符格式无效`)
      }
      push('identifier', match[0], index)
      index += match[0].length
      continue
    }
    if ('+-*/^'.includes(char)) {
      push('op', char, index)
      index += 1
      continue
    }
    if (char === '(') {
      push('lparen', char, index)
      index += 1
      continue
    }
    if (char === ')') {
      push('rparen', char, index)
      index += 1
      continue
    }
    if (char === ',') {
      push('comma', char, index)
      index += 1
      continue
    }
    throw new ExpressionError(`位置 ${index + 1} 处存在不支持的字符「${char}」`)
  }
  push('eof', '', input.length)
  return tokens
}

function mapUnary(value: Value, fn: (x: number) => number): Value {
  if (value.kind === 'scalar') {
    return { kind: 'scalar', value: fn(value.value) }
  }
  const length = value.values.length
  const result = new Float64Array(length)
  for (let index = 0; index < length; index += 1) {
    result[index] = fn(value.values[index])
  }
  return { kind: 'series', values: result }
}

function mapBinary(left: Value, right: Value, fn: (a: number, b: number) => number): Value {
  if (left.kind === 'scalar' && right.kind === 'scalar') {
    return { kind: 'scalar', value: fn(left.value, right.value) }
  }
  if (left.kind === 'series' && right.kind === 'series') {
    if (left.values.length !== right.values.length) {
      throw new ExpressionError('两个信号序列长度不一致')
    }
    const result = new Float64Array(left.values.length)
    for (let index = 0; index < result.length; index += 1) {
      result[index] = fn(left.values[index], right.values[index])
    }
    return { kind: 'series', values: result }
  }
  if (left.kind === 'series' && right.kind === 'scalar') {
    const result = new Float64Array(left.values.length)
    for (let index = 0; index < result.length; index += 1) {
      result[index] = fn(left.values[index], right.value)
    }
    return { kind: 'series', values: result }
  }
  if (left.kind === 'scalar' && right.kind === 'series') {
    const result = new Float64Array(right.values.length)
    for (let index = 0; index < result.length; index += 1) {
      result[index] = fn(left.value, right.values[index])
    }
    return { kind: 'series', values: result }
  }
  throw new ExpressionError('不支持的表达式参数类型')
}

const AGGREGATE_FUNCTIONS = new Set([
  'mean',
  'rms',
  'acRms',
  'min',
  'max',
  'first',
  'final',
  'peakToPeak',
  'absoluteMax',
])

function aggregateSeries(name: string, values: Float64Array): number {
  let count = 0
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let sum = 0
  let sumSquares = 0
  let first = Number.NaN
  let last = Number.NaN
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      continue
    }
    count += 1
    if (count === 1) {
      first = value
    }
    last = value
    if (value < min) min = value
    if (value > max) max = value
    sum += value
    sumSquares += value * value
  }
  if (count === 0) {
    return Number.NaN
  }
  const mean = sum / count
  const rms = Math.sqrt(Math.max(0, sumSquares / count))
  switch (name) {
    case 'mean':
      return mean
    case 'rms':
      return rms
    case 'acRms':
      return Math.sqrt(Math.max(0, rms * rms - mean * mean))
    case 'min':
      return min
    case 'max':
      return max
    case 'first':
      return first
    case 'final':
      return last
    case 'peakToPeak':
      return max - min
    case 'absoluteMax':
      return Math.max(Math.abs(min), Math.abs(max))
    default:
      throw new ExpressionError(`未知聚合函数 ${name}`)
  }
}

function clamp(value: Value, minimum: Value, maximum: Value): Value {
  const low = minimum.kind === 'series' ? Number.NaN : minimum.value
  const high = maximum.kind === 'series' ? Number.NaN : maximum.value
  if (Number.isNaN(low) || Number.isNaN(high)) {
    throw new ExpressionError('clamp 的上下限必须是标量')
  }
  if (low > high) {
    throw new ExpressionError('clamp 的下限不能大于上限')
  }
  return mapUnary(value, (x) => Math.min(high, Math.max(low, x)))
}

class Parser {
  private index = 0
  private depth = 0

  constructor(
    private readonly tokens: Token[],
    private readonly variables: Map<string, Float64Array>,
  ) {}

  private peek(): Token {
    return this.tokens[this.index] as Token
  }

  private next(): Token {
    const token = this.peek()
    this.index += 1
    return token
  }

  private enter(): void {
    this.depth += 1
    if (this.depth > MAX_DEPTH) {
      throw new ExpressionError(`表达式嵌套过深（超过 ${MAX_DEPTH} 层）`)
    }
  }

  private leave(): void {
    this.depth -= 1
  }

  parse(): number {
    const value = this.parseAdditive()
    const token = this.peek()
    if (token.type !== 'eof') {
      throw new ExpressionError(`位置 ${token.pos + 1} 处存在多余内容「${token.value}」`)
    }
    if (value.kind !== 'scalar') {
      throw new ExpressionError('表达式结果必须是标量，请使用 mean / rms / final 等聚合函数')
    }
    return value.value
  }

  private parseAdditive(): Value {
    this.enter()
    let left = this.parseMultiplicative()
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const operator = this.next().value
      const right = this.parseMultiplicative()
      left = mapBinary(left, right, operator === '+' ? (a, b) => a + b : (a, b) => a - b)
    }
    this.leave()
    return left
  }

  private parseMultiplicative(): Value {
    this.enter()
    let left = this.parseUnary()
    while (this.peek().type === 'op' && (this.peek().value === '*' || this.peek().value === '/')) {
      const operator = this.next().value
      const right = this.parseUnary()
      left = mapBinary(left, right, operator === '*' ? (a, b) => a * b : (a, b) => a / b)
    }
    this.leave()
    return left
  }

  private parseUnary(): Value {
    const token = this.peek()
    if (token.type === 'op' && (token.value === '+' || token.value === '-')) {
      this.next()
      const operand = this.parseUnary()
      return token.value === '-' ? mapUnary(operand, (x) => -x) : operand
    }
    return this.parsePower()
  }

  private parsePower(): Value {
    this.enter()
    const base = this.parsePrimary()
    if (this.peek().type === 'op' && this.peek().value === '^') {
      this.next()
      const exponent = this.parseUnary()
      const result = mapBinary(base, exponent, (a, b) => Math.pow(a, b))
      this.leave()
      return result
    }
    this.leave()
    return base
  }

  private parsePrimary(): Value {
    const token = this.next()
    if (token.type === 'number') {
      const value = Number(token.value)
      if (!Number.isFinite(value)) {
        throw new ExpressionError(`位置 ${token.pos + 1} 处的数值无效`)
      }
      return { kind: 'scalar', value }
    }
    if (token.type === 'lparen') {
      const value = this.parseAdditive()
      const close = this.next()
      if (close.type !== 'rparen') {
        throw new ExpressionError(`位置 ${close.pos + 1} 处缺少右括号`)
      }
      return value
    }
    if (token.type === 'identifier') {
      const name = token.value
      if (this.peek().type === 'lparen') {
        this.next()
        const args: Value[] = []
        if (this.peek().type !== 'rparen') {
          while (true) {
            args.push(this.parseAdditive())
            if (this.peek().type === 'comma') {
              this.next()
              continue
            }
            break
          }
        }
        const close = this.next()
        if (close.type !== 'rparen') {
          throw new ExpressionError(`位置 ${close.pos + 1} 处函数 ${name} 缺少右括号`)
        }
        return this.callFunction(name, args, token.pos)
      }
      if (name === 'pi') {
        return { kind: 'scalar', value: Math.PI }
      }
      const series = this.variables.get(name)
      if (!series) {
        throw new ExpressionError(`未知变量或信号：${name}`)
      }
      return { kind: 'series', values: series }
    }
    throw new ExpressionError(
      `位置 ${token.pos + 1} 处出现意外的${token.type === 'eof' ? '表达式结尾' : `「${token.value}」`}`,
    )
  }

  private callFunction(name: string, args: Value[], pos: number): Value {
    const requireArgs = (min: number, max = min): void => {
      if (args.length < min || args.length > max) {
        const expected = min === max ? `${min}` : `${min}–${max}`
        throw new ExpressionError(
          `位置 ${pos + 1} 处函数 ${name} 需要 ${expected} 个参数，实际 ${args.length} 个`,
        )
      }
    }
    if (AGGREGATE_FUNCTIONS.has(name)) {
      if (name === 'min' || name === 'max') {
        if (args.length === 1) {
          const arg = args[0]
          if (arg.kind === 'scalar') {
            return arg
          }
          return { kind: 'scalar', value: aggregateSeries(name, arg.values) }
        }
        requireArgs(2)
        const [left, right] = args
        return mapBinary(left, right, name === 'min' ? Math.min : Math.max)
      }
      requireArgs(1)
      const arg = args[0]
      if (arg.kind === 'scalar') {
        return arg
      }
      return { kind: 'scalar', value: aggregateSeries(name, arg.values) }
    }
    switch (name) {
      case 'abs':
        requireArgs(1)
        return mapUnary(args[0], Math.abs)
      case 'sqrt':
        requireArgs(1)
        return mapUnary(args[0], (x) => (x < 0 ? Number.NaN : Math.sqrt(x)))
      case 'ln':
        requireArgs(1)
        return mapUnary(args[0], (x) => (x <= 0 ? Number.NaN : Math.log(x)))
      case 'exp':
        requireArgs(1)
        return mapUnary(args[0], Math.exp)
      case 'pow':
        requireArgs(2)
        return mapBinary(args[0], args[1], (a, b) => Math.pow(a, b))
      case 'clamp':
        requireArgs(3)
        return clamp(args[0], args[1], args[2])
      default:
        throw new ExpressionError(`位置 ${pos + 1} 处未知函数：${name}`)
    }
  }
}

export function evaluateSeriesExpression(
  expression: string,
  variables: Map<string, Float64Array>,
): number {
  const trimmed = expression.trim()
  if (trimmed.length === 0) {
    throw new ExpressionError('表达式不能为空')
  }
  if (trimmed.length > 2000) {
    throw new ExpressionError('表达式过长（上限 2000 字符）')
  }
  const tokens = tokenize(trimmed)
  const parser = new Parser(tokens, variables)
  return parser.parse()
}
