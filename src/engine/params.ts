export function paramNumber(params: Record<string, unknown>, key: string, fallback = 0): number {
  const value = params[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function paramBoolean(
  params: Record<string, unknown>,
  key: string,
  fallback = false,
): boolean {
  const value = params[key]
  return typeof value === 'boolean' ? value : fallback
}

export function paramString(params: Record<string, unknown>, key: string, fallback = ''): string {
  const value = params[key]
  return typeof value === 'string' ? value : fallback
}

export function paramNumberList(
  params: Record<string, unknown>,
  key: string,
  fallback: number[],
): number[] {
  const value = params[key]
  if (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'number')) {
    return value as number[]
  }
  return fallback
}
