# 函数库与面向对象函数对象

> 对应规范第 7 节：内置函数对象、init / getter、自定义函数对象与旧 userFunction 兼容。

## 7. 函数库与面向对象函数对象

> **性能约定（重要）：内置能力尽量使用函数库而非组件库。** 内置组件在编译时展开为内部基础块图，每 tick 都要按拓扑序执行其中所有块（例如 SOGI 约 41 块、功率计约 99 块）；内置函数对象是单个 `functionCall` 节点，每 tick 只调用一次对应的 JS 方法，运行时块数、连线数、拓扑排序与调度开销都显著更低，仿真速度更快。因此 28 个内置算法（SOGI、软启动、一阶低通、二阶陷波、滑动平均、Kalman、谐波抑制、Goertzel、THD、SPLL、正弦分析器、单相功率计、DC Meter、MPPT、SPWM、P / PI / PD / PID / PR / QPR、阈值保护、CV/CC 双环、下垂控制与四种功率级）在能力等价时一律优先用 `functionCall` + `builtin.module.*`，除非用户明确要求使用组件 / 组件编辑器内部结构，或需要自定义内部图。

> **面向用户可读性的封装约定（重要）：** AI 生成工程时应充分利用库函数——内置算法、滤波、测量、控制器与标准功率级优先直接写 `functionCall` + `builtin.module.*`，一个语义化函数节点代替展开的基础块图（节点 `name` 写清用途，多实例用 `instanceId` 区分，初始化参数写 `functionInstances.initArgs`）。**功率级可直接封装为函数对象**：标准功率级用内置功率级模块，自定义拓扑写到 `functionModules`（`init` 接收 L / C / R / fsw / dead_time / 初值等，`update(d, vin)` 返回 `v_out` / `i_L` / `i_in` 等，getter 暴露内部状态），不要把功率器件、积分器、控制器拆成一堆基础元件摊在顶层。其他相对独立的子系统（控制环组合、调制 / 模式切换、保护 / 均流、测量调理等）适当封装为组件解耦；简单的单个函数调用或单个块不必再包一层组件。

函数库以「函数对象模块」为单位。一个模块是一段 JS 源码，导出一个方法对象；**每个模块必须提供特殊固定钩子 `init` 与 getter（默认名 `get`）**，其余导出函数是与 template 一一对应的普通方法：

```js
function init(step) {
  this.step = step
  this.count = 0
} // 特殊固定钩子：对象实例创建 / 仿真复位时自动调用

function bump() {
  this.count += this.step
  return { y: this.count }
} // 普通 template 方法：签名与返回语义与 template 一致

function get() {
  return { count: this.count }
} // 特殊固定钩子 getter：只读返回内部状态快照

module.exports = { init, bump, get }
```

画布上的 `functionCall` 节点只调用一个导出方法或特殊 getter。其 `params` 写 `moduleId`、`method`、`instanceId`；`instanceId` 缺省或为空字符串时按 `default` 处理。模块实例由 `moduleId + instanceId`（在同一图作用域内）标识，同一实例的多个调用节点通过 `this` / 闭包共享状态；每个组件实例内部会创建独立的模块实例。对象创建或仿真复位时自动调用一次 `init(...)`，参数按 `module.params` 顺序从 `functionInstances.initArgs` 读取，缺失时使用参数默认值。源码中可读取运行环境注入的 `this.tickRate` 与 `this.dt`。

- **普通方法严格对齐 template**：`method` 的输入参数、行为与输出字段都应与 template 一致；template 的 `update(...)` 返回单值时输出端口对应 `out` 字段，结果放在结构体 `out` 中时按 `out` 字段顺序映射为输出端口（`void` 返回类型与 `data_ready` 等独立接口按 template 单独处理）；既无返回值也无 `out` 字段的 `update` 不声明输出端口（不要为了暴露内部变量擅自给它加返回值）。
- **参数只在 init 时固定**：初始化配置（`kp`、`ki`、`kd`、`out_min`、`out_max`、`f0`、`wc`、初始值等）只通过 `functionInstances.initArgs` / `module.params` 传给 `init`，暂停时修改实例初始化参数会让该实例在下次调用时按新参数重新初始化（不重置仿真 tick），复位或重新创建实例同样生效；**不提供运行中动态 setter**（调用 `setGains`、`setOutput`、`setFrequency` 等方法会报方法不存在，并提示在实例初始化参数中修改）。运行时输入仅限 template 算法实际接收的输入端口。
- **特殊固定钩子**：`init` 不进入 `methods`、不作为画布节点；getter 也不放进普通 `methods`，而由模块的 `getter` 元数据声明，画布上使用带 `getter` 标记的特殊样式节点。每一调用节点放置一次；同 tick 需要“更新后读取”时，用触发作用域连线保证顺序（见下文）。
- **触发作用域**：`functionCall` 节点与所有可执行节点一致——未接 `__trigger` 时位于根作用域、每 tick 执行且没有 `__done`；接入 `__trigger` 后成为触发作用域节点并获得 `__done`（本 tick 实际执行时为 1，冻结时为 0）。`update.__done → getter.__trigger` 可保证同 tick 更新后读取（此时 `update` 自身必须已接入 `__trigger`，例如由 `triggerClock` 或上游 `__done` 触发；根作用域节点不提供 `__done`）。冻结时不调用方法、不读取输入，实例状态与数据输出保持，`dataReady` 等 trigger 输出清零。
- **template 的 dataReady 类函数**：按 template 对应函数行为实现（例如读取并清除内部就绪标志），作为普通 `methods` 项声明，但输出端口 `kind: "trigger"`（即使 JS 返回 `0/1` 或布尔）。一个调用节点的输出扇出到多个下游时只执行一次（下游共享同一触发脉冲）；需要多次调用就放置多个调用节点。示例：`sin-analyzer` / `power-meter` / `dc-meter` / `thd` 的 `update` 返回值不包含 `data_ready`，就绪标志由单独的 `dataReady()` 方法读取并清零。`data_ready` 是函数体内部为 `dataReady()` 提供的特殊就绪变量，**不允许通用 getter 读取或声明 `data_ready` 字段**：内置模块的 `get()` 与 getter 元数据均不包含它，运行时在解析 getter 字段时会过滤该字段，工程校验与函数对象对话框也会报错拒绝。

### 7.1 内置函数对象

内置模块 `moduleId` 以 `builtin.module.` 开头，引用时 `functionModules` 可省略（导入时自动补齐）：

| moduleId                                | 名称                     | 库     | init 参数                                                                                                   | 普通 template 方法（输入 → 输出）                                                                                                                                      | 特殊 getter 字段（`get()`）                                                     |
| --------------------------------------- | ------------------------ | ------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `builtin.module.sogi`                   | SOGI 正交信号发生器      | 基础   | 无（采样频率取工程 tickRate；`grid_freq` 对应 SOGI_Init / SOGI_Set_Grid_Frequency）                        | `update(sample, grid_freq)` → `alpha`、`beta`；`reset()`                                                                                                                         | `alpha`、`beta`                                                                 |
| `builtin.module.soft-start`             | 软启动                   | 基础   | `step=0.01`、`start=0`                                                                                      | `update(target)` → `out`；`reset()`                                                                                                                            | `out`                                                                           |
| `builtin.module.lpf`                    | 一阶低通滤波             | 滤波   | `cutoff_freq=100`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                         | `update(x)` → `out`；`reset()` → `out`                                                                                                                                     | `out`                                                                           |
| `builtin.module.notch`                  | 二阶陷波滤波             | 滤波   | `freq=50`、`q=30`、`initial_value=0`                                                                        | `update(x)` → `out`；`reset()` → `out`                                                                                                                                     | `out`                                                                           |
| `builtin.module.sliding`                | 滑动平均滤波（5点）      | 滤波   | `out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                                            | `update(x)` → `out`；`reset(initial_value)` → `out`                                                                                                                                | `out`                                                                           |
| `builtin.module.kalman`                 | Kalman 滤波              | 滤波   | `Q=1e-4`、`R=0.01`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                        | `update(x)` → `out`；`reset()` → `out`                                                                                                                                     | `out`、`p`                                                                      |
| `builtin.module.harmonic`               | 谐波抑制滤波（2/3/5次）  | 滤波   | `gain_2=1`、`gain_3=1`、`gain_5=1`、`grid_freq=50`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0`        | `update(x)` → `out`；`reset()` → `out`                                                                                                                                     | `out`                                                                           |
| `builtin.module.spll`                   | SOGI 单相锁相环          | 测量   | `grid_freq=50`、`omega_n=125.663704`、`zeta=0.707`（`isr_freq` 取工程 tickRate）                            | `update(ac_voltage)` → `fo`、`theta`、`sine`、`cosine`、`u_Q`、`u_D`；`reset()`                                                                                       | `fo`、`theta`、`sine`、`cosine`、`u_Q`、`u_D`                                   |
| `builtin.module.sin-analyzer`           | 正弦分析器               | 测量   | `grid_freq=50`（GRID_FREQUENCY）、`min_freq=45`、`max_freq=55`、`zcd_threshold=0.01`（`measure_freq` 取工程 tickRate） | `update(sample)` → `rms`、`freq`、`amplitude`、`theta`、`rms_total`、`dc_offset`、`locked`（bool）；`reset()`；`dataReady()` → `data_ready`（trigger，读取并清除标志） | `rms`、`freq`、`amplitude`、`theta`、`rms_total`、`dc_offset`、`locked`（bool） |
| `builtin.module.power-meter`            | 单相功率计               | 测量   | `grid_freq=50`（GRID_FREQUENCY）、`min_freq=45`、`max_freq=55`（`sample_freq` 取工程 tickRate）            | `update(voltage_sample, current_sample)` → `active_power`、`reactive_power`、`apparent_power`、`power_factor`、`rms_voltage`、`rms_current`、`freq`、`locked`（bool）；`reset()`；`dataReady()` → `data_ready`（trigger，读取并清除标志） | `active_power`、`reactive_power`、`apparent_power`、`power_factor`、`rms_voltage`、`rms_current`、`freq`、`locked`（bool） |
| `builtin.module.goertzel`               | Goertzel 单频 DFT        | 测量   | `target_freq=50`、`window_size=1000`                                                                        | `update(sample)` → `magnitude`、`phase`、`ready`（bool）；`reset()`                                                                                                    | `magnitude`、`phase`、`ready`（bool）                                           |
| `builtin.module.thd`                    | THD 总谐波畸变率         | 测量   | `fundamental_freq=50`、`max_order=15`（≤15）                                                                | `update(sample)` → `fundamental`、`thd`；`reset()`；`dataReady()` → `data_ready`（trigger，读取并清除标志）                                                            | `fundamental`、`thd`                                                            |
| `builtin.module.dc-meter`               | DC Meter 直流测量        | 测量   | `window_size=1000`（0 表示无限窗口）                                                                        | `update(sample)` → `average`、`ripple`、`min_value`、`max_value`；`reset()`；`dataReady()` → `data_ready`（trigger，读取并清除标志）                                   | `average`、`ripple`、`min_value`、`max_value`                                   |
| `builtin.module.mppt`                   | MPPT 扰动观察法          | 控制器 | `step=0.01`、`min_duty=0`、`max_duty=1`、`period=1000`                                                      | `update(v_in, i_in)` → `out`；`reset()`                                                                                                                       | `out`                                                                           |
| `builtin.module.spwm`                   | SPWM 调制器              | 控制器 | `pwm_freq=20000`、`phase_sync=false`                                                                        | `update(amp, freq, phase?)` → `duty`、`theta`；`reset()`                                                                                                               | `duty`、`theta`                                                                 |
| `builtin.module.p`                      | P 控制器                 | 控制器 | `kp=1`、`out_min=-10`、`out_max=10`、`initial_output=0`                                                     | `update(now, target)` → `out`；`reset(initial_output)`                                                                                                             | `out`                                                                           |
| `builtin.module.pi`                     | PI 控制器                | 控制器 | `kp=1`、`ki=50`、`out_min=-10`、`out_max=10`、`initial_output=0`                                            | `update(now, target)` → `out`；`reset(initial_output)`                                                                                                             | `out`、`previousError`                                                       |
| `builtin.module.pd`                     | PD 控制器                | 控制器 | `kp=1`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`                                         | `update(now, target)` → `out`；`reset(initial_output)`                                                                                                             | `out`、`previousError`                                                       |
| `builtin.module.pid`                    | PID 控制器               | 控制器 | `kp=1`、`ki=50`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`                                | `update(now, target)` → `out`；`reset(initial_output)`                                                                                                             | `out`、`previousError`                                                       |
| `builtin.module.pr`                     | PR 控制器                | 控制器 | `kp=1`、`kr=100`、`f0=50`、`out_min=-10`、`out_max=10`                                                      | `update(now, target)` → `out`；`reset()`                                                                                                                                 | `out`                                                                           |
| `builtin.module.qpr`                    | QPR 控制器               | 控制器 | `kp=1`、`kr=100`、`f0=50`、`wc=5`、`out_min=-10`、`out_max=10`、`initial_output=0`                          | `update(now, target)` → `out`；`reset(initial_output)`                                                                                                             | `out`、`error`、`resonance`                                                  |
| `builtin.module.protect`                | 阈值保护                 | 控制器 | `over_threshold=1`、`under_threshold=0`、`hysteresis=0.1`、`trip_count=1`（0 按 1 处理）                    | `update(value)` → `over`、`under`、`tripped`（bool）；`reset()`                                                                                                        | `over`、`under`、`tripped`（bool）、`over_count`、`under_count`                 |
| `builtin.module.cv-cc`                  | CV/CC 双环控制器         | 控制器 | `kp_v=1`、`ki_v=50`、`kp_i=1`、`ki_i=50`、`switch_margin=0.1`、`out_min=0`、`out_max=1`、`initial_output=0` | `update(v_out, i_out, v_target, i_target)` → `out`；`reset(initial_output)`                                                                                    | `out`、`mode`（0=CV，1=CC）、`voltage_output`、`current_output`                 |
| `builtin.module.droop`                  | 下垂控制                 | 控制器 | `freq_noload=50`、`amp_noload=1`、`m=0`、`n=0`、`filter_cutoff=10`                                          | `update(p, q)` → `freq`、`amplitude`；`reset()`                                                                                                  | `freq`、`amplitude`、`p_filtered`、`q_filtered`                                 |
| `builtin.module.half-bridge-buck`       | 半桥 Buck 开关电路       | 功率级 | `L=1e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=10`、`no_load=false`、`iL0=0`、`vout0=0`             | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`；`reset()`                                                                                                  | `v_out`、`i_L`、`i_load`、`loss`                                                |
| `builtin.module.half-bridge-boost`      | 半桥 Boost 开关电路      | 功率级 | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`           | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`；`reset()`                                                                                                  | `v_out`、`i_L`、`i_load`、`loss`                                                |
| `builtin.module.four-switch-buck-boost` | 四管 Buck-Boost 开关电路 | 功率级 | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`           | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`；`reset()`                                                                                                  | `v_out`、`i_L`、`i_load`、`loss`                                                |
| `builtin.module.full-bridge-inverter`   | 全桥单相逆变开关电路     | 功率级 | `L=2e-3`、`C=1e-5`、`dead_time=0.5`、`fsw=20000`、`R=12`、`no_load=false`、`iL0=0`、`vout0=0`               | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`、`v_bridge`；`reset()`                                                                                      | `v_out`、`i_L`、`i_load`、`loss`                                                |

> 内置模块只提供 template 中定义的方法，不包含 `setGains`、`setOutput`、`setFrequency`、`getOutput` 等动态 setter / getter；初始化参数写在 `functionInstances.initArgs` 中，读取内部状态使用特殊 getter 调用节点。

函数调用块形状（输入端口 id 等于方法输入 id，按 `inputs` 顺序映射为实参；输出 id 等于返回值对象键）：

```json
{
  "id": "pid-update",
  "type": "functionCall",
  "name": "PID 控制器 · 更新",
  "position": { "x": 320, "y": 180 },
  "params": {
    "moduleId": "builtin.module.pid",
    "method": "update",
    "instanceId": "default"
  }
}
```

- 方法输入未连接时可用 `inputValues` 设定常数；所有非可选输入必须连接或提供设定值；声明为 `optional: true` 的输入未连接时实参按 0 传入。
- 返回值可为对象（按输出 id 写端口，未返回的键保持上次值）、数组（按输出顺序）、标量（仅单输出）或 `undefined`（纯副作用调用，输出保持）。普通方法的 `outputs` 必须与 template 一致：返回单值的 `update` 输出 `out`，结果在结构体 `out` 中时按 `out` 字段顺序声明输出端口（内置模块的 `data_ready` 由独立 `dataReady()` 方法声明）；既无返回值也无 `out` 字段的 `update` 不声明输出端口。
- **getter 调用节点（特殊固定钩子）**：`params.method` 写模块 `getter.name`（默认 `get`），`params.outputs` 是选中的字段 id 数组（缺省时默认选择第一个字段；工程 JSON 中保留选择）。只有选中字段生成输出端口，并按模块 `getter.fields` 定义顺序排列；支持的字段 `kind` 为 `number` / `bool` / `trigger`。getter 返回内部状态快照，不改变实例状态；字段缺失或为 `null` 时输出 0。取消已连接字段时界面会自动断开其输出连线。
- 函数调用节点自动带可选触发端口 `__trigger`，并遵循 3.1 节作用域规则：未连接时位于根作用域、每 tick 调用且没有 `__done`；连接后成为触发作用域节点并获得系统输出 `__done`（本 tick 实际执行时为 1，冻结时为 0）。冻结时不调用方法、不读取输入，实例状态与数据输出保持，`kind: "trigger"` 输出清零。
- `dataReady()` 等方法按 template 语义读取并清除标志，其 `kind: "trigger"` 输出可直接接任意元件 / 组件 / 函数调用节点的 `__trigger` 或布尔使能输入；一个调用节点的输出扇出到多个下游时只执行一次，需要多次调用请放置多个节点。
- 同一实例的 update 与 getter 需要“更新后同 tick 读取”时有两种方式，按语义选择：
  - **需要触发作用域 / 冻结联动**（update 冻结时 getter 也冻结、只在更新完成后读取）：让 update 接入 `__trigger`（例如 `triggerClock.trig → update.__trigger`，period=1 可每 tick 执行），再连 `update.__done → getter.__trigger`；根作用域节点没有 `__done`，不能直接作为作用域上游。
  - **只需要纯排序、不想进入触发作用域或传播冻结**（例如两者都是根作用域节点，每 tick 都执行）：在顶层 `orderEdges` 添加最少量顺序约束 `{ "id": "ord_update_getter", "from": "update", "to": "getter" }`；顺序连线不传数据、不占 `__trigger`、不产生 `__done`、不传播冻结。`functionCall`（含 getter）是合法的顺序端点；不要给所有调用节点两两加线。
- 一个节点只有一个函数体；需要多个方法时放置多个调用节点，共享同一 `instanceId` 即可共享同一个对象实例；同 tick 调用顺序由数据依赖、触发作用域链（`__done → __trigger`）或显式 `orderEdges` 决定；这些依赖都未确定先后时，松判保持引擎默认确定性拓扑序（不作为语义保证），严判会报 `order-ambiguous` 要求补最少量 `orderEdges` 或调整依赖。函数调用节点不支持 constexpr（不能作为已折叠 constexpr，始终按逐拍调度节点参与顺序检查与排序）。
- 方法内部递归、互递归按普通 JS 调用栈完成，不推进 tick；画布上的数据 / bool 回环读取上一 tick 快照，至少延迟一拍；触发回边不允许。JS 方法执行期间不会同步重入组件调度器。

### 7.2 自定义函数对象定义

函数对象模块定义放在工程 `functionModules` 中（内置 `builtin.module.*` 可省略），块参数只存引用与实例 id：

```json
{
  "version": 1,
  "meta": {
    "name": "函数对象示例",
    "createdAt": "2026-12-15T00:00:00.000Z",
    "updatedAt": "2026-12-15T00:00:00.000Z"
  },
  "global": { "tickRate": 20000, "mode": "realtime" },
  "blocks": [
    {
      "id": "src",
      "type": "constant",
      "name": "输入",
      "position": { "x": 80, "y": 160 },
      "params": { "value": 2 },
      "constexpr": true
    },
    {
      "id": "clk",
      "type": "triggerClock",
      "name": "每 tick 触发",
      "position": { "x": 80, "y": 280 },
      "params": { "period": 1, "offset": 0 }
    },
    {
      "id": "call",
      "type": "functionCall",
      "name": "计数器 · 累加",
      "position": { "x": 320, "y": 160 },
      "params": { "moduleId": "module.counter", "method": "step", "instanceId": "default" }
    },
    {
      "id": "get",
      "type": "functionCall",
      "name": "计数器 · 读取状态",
      "position": { "x": 320, "y": 360 },
      "params": {
        "moduleId": "module.counter",
        "method": "get",
        "instanceId": "default",
        "outputs": ["count"]
      }
    },
    {
      "id": "scope",
      "type": "scope",
      "name": "示波器",
      "position": { "x": 620, "y": 160 },
      "params": { "bufferSize": 100000, "timeWindow": 0.02 }
    }
  ],
  "connections": [
    {
      "id": "c0",
      "from": { "blockId": "clk", "port": "trig" },
      "to": { "blockId": "call", "port": "__trigger" }
    },
    {
      "id": "c1",
      "from": { "blockId": "src", "port": "v" },
      "to": { "blockId": "call", "port": "x" }
    },
    {
      "id": "c2",
      "from": { "blockId": "call", "port": "y" },
      "to": { "blockId": "scope", "port": "ch1" }
    },
    {
      "id": "c3",
      "from": { "blockId": "call", "port": "__done" },
      "to": { "blockId": "get", "port": "__trigger" }
    },
    {
      "id": "c4",
      "from": { "blockId": "get", "port": "count" },
      "to": { "blockId": "scope", "port": "ch2" }
    }
  ],
  "components": [],
  "functionModules": [
    {
      "id": "module.counter",
      "name": "计数器",
      "description": "每次触发累加",
      "libraryId": "local",
      "libraryName": "本地函数",
      "source": "function init() { this.count = 0 }\nfunction step(x) { this.count += x; return { y: this.count } }\nfunction get() { return { count: this.count } }\nmodule.exports = { init, step, get }",
      "params": [],
      "methods": [
        {
          "name": "step",
          "label": "累加",
          "inputs": [{ "id": "x", "label": "x" }],
          "outputs": [{ "id": "y", "label": "y", "kind": "number" }]
        }
      ],
      "getter": {
        "name": "get",
        "label": "读取状态",
        "fields": [{ "id": "count", "label": "计数", "kind": "number" }]
      }
    }
  ],
  "functionInstances": []
}
```

字段规则：

| 字段 / 结构                                            | 规则                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `functionModules[].id`                                 | 在 `functionModules` 中使用不重复的英文 / 数字 / 下划线标识（如 `function_1`、`my_filter_1`）；自定义不要以 `builtin.` 开头；中文显示名写在 `name`；源码不能为空。                                                                                                                                                                                                                                                                                                             |
| `functionModules[].source`                             | JS 源码；通过 `module.exports`（或直接 `return` 对象）导出方法对象。不能使用 `import` / `require` / DOM；可使用 `Math` 等内置对象。**必须导出 `init(...)` 和 getter 同名函数**（默认 `get`）：`init` 自动调用，getter 只读返回内部状态快照，其余导出函数是与 template 对齐的普通方法。`this` 绑定到对象实例，可使用注入的 `this.tickRate` / `this.dt`。                                                                                                                        |
| `functionModules[].params`                             | `init` 参数描述数组，元素同组件参数 `{id,label,kind,defaultValue,unit?,min?,max?,step?}`；顺序即传给 `init` 的实参顺序；参数 `id` 唯一且不能叫 `componentId` / `functionDefinition`。初始化参数只在创建 / 复位 / 重新初始化实例时生效，不提供动态 setter。                                                                                                                                                                                                                     |
| `functionModules[].methods[]`                          | `{name,label?,description?,inputs,outputs}`；`name` 是普通 template 导出函数名，不能是 `init` 或 getter 名，模块内唯一；签名、输出语义需与 template 一致（返回单值对应 `out`，结果在结构体 `out` 中按字段顺序声明输出；既无返回值也无 `out` 字段时 `outputs` 为空）；`inputs` 按顺序映射为实参并按端口 id 接线（可设 `optional: true`，未连接时实参为 0）；`outputs` 按 id 映射返回值，`kind` 可选 `number/bool/trigger`（`dataReady` 等返回 0/1 的触发方法必须声明 `trigger`）。同一方法内端口 id 唯一，接口不能使用保留系统端口名 `__trigger` / `__done`。 |
| `functionModules[].getter`                             | 强制特殊固定钩子元数据：`{name,label?,description?,fields:[{id,label?,unit?,kind?}]}`。`name` 默认 `"get"`，必须是合法 JS 标识符且对应源码导出的 getter 函数；`fields` 声明可读取内部状态字段，`id` 唯一且不能用保留系统端口名，`kind` 可为 `number`（缺省）/`bool`/`trigger`。缺少 `getter` 时校验给出警告且该模块没有可用 getter 节点；工程中的自定义模块必须提供。                                                                                                                |
| `functionModules[].methods[]` 未列出但源码中存在的函数 | 仍可在 JS 内部通过 `this.other()` 或闭包调用，只是不能在画布上直接放置调用节点。                                                                                                                                                                                                                                                                                                                                                                                               |
| `functionInstances[]`                                  | `{id, moduleId, initArgs}`；`id` 对应 `functionCall.params.instanceId`，`moduleId` 对应 `params.moduleId`；`initArgs` 按模块参数 id 覆盖默认值，用于创建 / 复位实例时自动调用 `init`，未提供的参数使用默认值。修改初始化参数后该实例会在下次调用时按新参数重新初始化（不重置仿真 tick），复位也会重新调用 init。                                                                                                                                                               |

导入 / 编译期静态校验（基于 acorn AST，不执行源码）：

- 源码语法错误会给出带行列位置的错误；
- 校验 `module.exports = { ... }` / `module.exports.foo = ...` / 顶层 `return { ... }` 对象导出是否包含 `init`、全部 `methods[].name` 与 getter 方法；缺失导出报错；
- `init` 声明参数数量必须等于 `module.params` 数量；每个方法声明参数数量必须等于 `methods[].inputs` 数量（存在剩余参数 `...args` 时跳过数量检查）；getter 声明参数数量 > 0 给警告；
- getter 若在源码中直接 `return { ... }` 或箭头函数返回对象，字段未在返回对象键中出现时给**警告**（不阻塞运行，缺失字段运行时输出 0）；
- 普通方法若在源码中直接返回对象字面量：`methods[].outputs` 声明的输出字段未出现在返回对象键中、或返回对象包含未声明的输出字段时给**警告**（多分支返回对象键不一致或非字面量返回时跳过检查）；
- 工厂函数导出等非对象形式给出警告并跳过导出 / 参数数量静态检查；内置 `builtin.*` 模块视为可信规范定义，不做重复静态检查。
- 功率级等有内部状态的模型适合写成自定义函数对象：在 `init` 中按参数初始化电感电流 / 电容电压等状态并保存在 `this` 上，普通方法（如 `update(d, vin)`）更新状态并返回输出对象（如 `{ v_out, i_L, i_in }`），getter 返回需要观测的状态字段；同一 `instanceId` 的调用节点共享实例，不同 `instanceId` 相互隔离；不要在模块里使用隐式全局变量或依赖其他节点状态。

### 7.3 旧 `userFunction` 兼容

兼容加载：`type: "userFunction"` 块（`functionDefinition` + `bindings` 的 update/trigger/init/reset 模型）仍可运行；工程生成、内置库与 AI 生成统一使用 `functionCall` + `functionModules` 的面向对象模型。
