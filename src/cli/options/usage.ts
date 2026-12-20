/** 参数层：命令行用法错误类型（返回码 2）。 */
export class CliUsageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CliUsageError'
  }
}
