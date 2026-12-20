/** 参数层：sim 模块及子命令帮助文本。 */
export const SIM_HELP = `sim — 仿真运行

用法：
  npm run sim -- sim run [选项]       运行工程并导出信号（CSV / JSON）
  npm run sim -- sim summary [选项]   运行工程并输出测量摘要
  npm run sim -- sim trace [选项]     运行工程并导出结构化诊断 trace

查看子命令选项：
  npm run sim -- sim run --help
  npm run sim -- sim summary --help
  npm run sim -- sim trace --help
`

export const SIM_RUN_HELP = `sim run — 运行工程并导出信号

用法：
  npm run sim -- sim run -p <工程.json> [选项]

运行时长（二选一，默认 1 秒）：
  --ticks, -n <整数>            运行指定 tick 数
  --seconds, -s <秒>            运行指定秒数（按工程 tickRate 换算）

信号选择：
  --signal <blockId.port|别名>  指定导出信号，可重复；默认取示波器通道源
  --scope <scopeId>             用指定示波器的通道作为默认信号
  --sample-every <整数>         CSV 采样间隔 tick，默认 1

输出：
  --csv <文件>                  导出 CSV：tick,time,信号...
  --json <文件>                 导出结果 JSON（final signals / measurements / events / trace 路径）
  --summary, --measure          同时计算测量摘要（min/max/mean/rms/acRms/峰值因数/频率/THD/谐波/RMS包络）
  --trace <文件>                同时导出运行诊断（trace 选项见 sim trace --help）
  --quiet                       只输出错误与最终文件信息

参数与事件：
  --set <path=值>               覆盖参数，可重复；路径支持 blockId.param / inputValues /
                                instance: / function: / component:
  --events <文件>               事件文件 { "events": [...] }，与 testbench 事件共用 schema
  --at-tick <tick>:<path>=<值>  指定 tick 执行前修改参数，可重复
  --at-seconds <秒>:<path>=<值> 按秒换算 tick（round(秒*tickRate)）修改参数，可重复

  --project, -p <文件>          工程 JSON 路径

示例：
  npm run sim -- sim run -p proj.json -s 2 --signal gain.y --csv out.csv --json result.json
  npm run sim -- sim run -p proj.json -n 40000 --at-tick 4000:load.current=5 --events events.json --json result.json
`

export const SIM_SUMMARY_HELP = `sim summary — 运行工程并输出测量摘要

用法：
  npm run sim -- sim summary -p <工程.json> [选项]

自动开启测量摘要（等价于 sim run --summary）；其余选项同 sim run：
  -p / -n / -s、--signal / --scope、--csv / --json、--set、--events / --at-tick / --at-seconds、--quiet。

输出：
  --json 的 measurements 字段按信号给出基础统计（min / max / peakToPeak / mean / rms / first / last）、
  增强统计（absoluteMax / acRms / crestFactor）、频率与谐波（frequencyHz / periodSeconds / thdPercent /
  harmonics / rmsEnvelope）；--quiet 且未指定 --json 时把完整结果 JSON 打印到标准输出。

示例：
  npm run sim -- sim summary -p proj.json -s 0.1 --signal src.y --quiet
  npm run sim -- sim summary -p proj.json -s 2 --signal gain.y --json result.json --quiet
`

export const SIM_TRACE_HELP = `sim trace — 运行工程并导出结构化诊断 trace

用法：
  npm run sim -- sim trace -p <工程.json> --trace <文件> [选项]

trace 选项：
  --trace <文件>                必填，写出 trace JSON 文件
  --trace-tick <tick>           记录指定 tick 的逐块输入 / 输出，可重复
  --trace-from <tick>           快照区间起点（含），默认 0
  --trace-to <tick>             快照区间终点（含），默认最后一个 tick
  --trace-every <n>             区间内每 n 个 tick 记录一个快照，默认 1
  --trace-signal <blockId.port|别名>  只保留指定信号的端口值，可重复
  --trace-max-snapshots <n>     快照数量上限，默认 200

其余选项同 sim run（-p / -n / -s、--signal / --scope、--json、--set、--events / --at-*、--quiet 等）。
输出包含 executionOrder、blocks、saturation / nearZeroDivisor / events 摘要、tickSnapshots、
signalFilter 与 snapshotPolicy。

示例：
  npm run sim -- sim trace -p proj.json -n 40000 --trace trace.json \
    --trace-tick 0 --trace-from 0 --trace-to 200 --trace-every 10 --trace-signal gain.y --json result.json
`
