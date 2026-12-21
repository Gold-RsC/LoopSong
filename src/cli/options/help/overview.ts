/** 参数层：命令行总览帮助文本。 */
export const OVERVIEW_HELP = `LoopSong 命令行仿真

用法：
  npm run sim -- <模块> <子命令> [选项]
  npm run sim -- <模块> --help           查看模块帮助
  npm run sim -- <模块> <子命令> --help  查看子命令帮助
  npm run sim -- help [模块 [子命令]]    查看指定帮助

模块与子命令：
  sim      仿真运行
    run        运行工程并导出信号 / CSV / JSON
    summary    运行工程并输出测量摘要
    trace      运行工程并导出结构化诊断 trace
  eval     评估与调参
    evaluate   按 testbench 评估指标
    sweep      参数扫描（有 testbench 时按评估结果排序）
  check    校验与布局
    validate   校验工程格式 / 语义 / 编译（可加 --audit-layout）
    pins       检查未连接输入 / 未使用输出等空引脚
    order      检查顺序连线与严判 / 松判执行顺序确定性（--policy / --strict）
    layout     仅做布局审计
    autolayout 自动布局节点并写出工程（--out <文件> / --write）
  query    结构化查询
    signals    列出运行时信号
    functions  列出内置 + 工程自定义函数对象
    function   查看单个函数对象模块详情（含源码）
    block      查看基础元件定义

通用选项：
  --project, -p <文件>   工程 JSON 路径（部分查询可省略）
  --set <path=值>        覆盖参数，可重复；值按 JSON 解析
  --json <文件>          导出 / 输出 JSON
  --quiet                只输出错误与最终结果；查询 / 摘要无 --json 时输出 JSON
  --help, -h             查看帮助

示例：
  npm run sim -- sim run -p proj.json -s 2 --signal gain.y --csv out.csv --json result.json
  npm run sim -- sim summary -p proj.json -n 40000 --at-tick 4000:load.current=5 --json result.json
  npm run sim -- sim trace -p proj.json -n 40000 --trace trace.json --trace-from 0 --trace-to 100 --trace-every 10
  npm run sim -- eval evaluate -p proj.json --json eval.json --quiet
  npm run sim -- eval sweep -p proj.json --sweep pi.kp=1..5:0.5 --sweep pi.ki=20,40,80 --json sweep.json
  npm run sim -- check validate -p proj.json --audit-layout --json validate.json --quiet
  npm run sim -- check pins -p proj.json --json pins.json --quiet
  npm run sim -- check order -p proj.json --strict --json order.json --quiet
  npm run sim -- check layout -p proj.json --quiet
  npm run sim -- check autolayout -p proj.json --write --quiet
  npm run sim -- query signals -p proj.json --json signals.json
  npm run sim -- query functions --quiet
  npm run sim -- query function builtin.module.pid --quiet
  npm run sim -- query block gain

说明：
  - 仿真在命令行中按 "max" 模式尽快推进；eval evaluate 参考输出恒为 max 模式。
  - 同时兼容平铺参数写法（如 \`npm run sim -- -p proj.json --evaluate\`）；推荐使用上述分模块子命令。
`
