# 组件库

> 对应规范第 6 节：内置组件、组件导入与自定义组件定义。

## 6. 组件库

> **性能提示（优先函数库）**：内置组件库与内置函数库的算法一一对应。除非用户明确要求使用组件 / 展开内部图，或需要自定义内部结构，否则内置算法优先使用函数库 `functionCall` + `builtin.module.*`，不要优先使用 `builtin.diansai-*` 组件。组件编译时会把内部图展开为基础块并每 tick 调度，函数对象则只保留一个 `functionCall` 节点调用 JS 方法，运行更快。

组件是封装好的子图。实例块使用 `type: "component"`，`params.componentId` 指向组件定义；组件参数直接写在实例 `params` 的顶层。

```json
{
  "id": "pi1",
  "type": "component",
  "name": "PI 电压环",
  "position": { "x": 320, "y": 180 },
  "params": {
    "componentId": "builtin.diansai-pi",
    "kp": 1.2,
    "ki": 80,
    "out_min": -12,
    "out_max": 12,
    "initial_output": 0
  }
}
```

注意：

- 组件的输入端口默认都是必需的，必须逐条连接（或在实例 `inputValues` 中提供设定值）；组件定义中显式标了 `optional: true` 的输入可以省略（例如 SPWM 的 `phase` 外部相位输入，仅在 `phase_sync=true` 时需要连接）。实例上的 `__trigger` 是可选触发端口；接入后实例成为触发作用域节点并获得系统输出 `__done`，内部全部块继承该作用域，外层冻结时内部全部冻结且不读取输入。
- 输出端口用组件定义中的 id：多输出组件使用 `out1`、`out2`（显示标签对应模板 `out` 字段名），单输出模板算法统一使用 `out`；不要用显示标签当端口 id。
- `params.componentId` 不能省略；其余参数可以省略并使用组件默认值，但推荐写全。
- 组件实例通过 `__trigger` 端口接入触发作用域，没有独立的 `trigger` 配置；未连接 `__trigger` 时位于根作用域、内部所有块每 tick 按拓扑序执行；实例接入 `__trigger` 后整个内部图受触发作用域门控，并可通过实例的 `__done → 下游.__trigger` 延续作用域。组件内部可通过 `__done → 内部节点.__trigger` 延续触发链（不算新触发源），也可接入内部触发源开启子作用域；外层冻结时内部全部冻结。

### 6.1 组件随工程导入

- **自定义组件定义会随工程 JSON 一起保存和导入**：定义写在 `components` 中，实例通过 `params.componentId` 引用；导入同一个工程文件即可恢复组件和实例，不需要另外导入组件库。
- **节点坐标也会随工程保存 / 恢复**：元件、组件、函数实例以及组件内部块的 `position` 都是工程数据；生成时不要省略，也不要全部写成 `0,0`。
- 使用内置组件时，`components` 可以留空或只放自定义组件；导入时会自动补齐内置定义及嵌套依赖。
- 如果工程里已经有同 ID 的 `builtin.*` 旧副本，导入时会被替换成当前内置实现。
- 自定义组件的 ID 不要以 `builtin.` 开头。

### 6.2 内置组件目录

连接时使用**输入 / 输出 id**；括号内是界面显示标签。

#### 基础 / 滤波 / 测量

| componentId                    | 名称                    | 输入                               | 输出                                                                                                                                                  | 主要参数                                                                                             |
| ------------------------------ | ----------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `builtin.diansai-sogi`         | SOGI 正交信号发生器     | `sample`（sample（采样值））、`grid_freq`（grid_freq（电网频率），**必需**） | `alpha`（alpha）、`beta`（beta）                                                                                                                      | 无（采样频率取工程 tickRate）                                                                        |
| `builtin.diansai-soft-start`   | 软启动                  | `in1`（目标值）                    | `out`（out）                                                                                                                                          | `step=0.01`、`start=0`                                                                               |
| `builtin.diansai-lpf`          | 一阶低通滤波            | `x`（x）                           | `out`（out）                                                                                                                                          | `cutoff_freq=100`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                  |
| `builtin.diansai-notch`        | 二阶陷波滤波            | `x`（x）                           | `out`（out）                                                                                                                                          | `freq=50`、`q=30`、`initial_value=0`                                                                 |
| `builtin.diansai-sliding`      | 滑动平均滤波（5点）     | `in1`（x）                         | `out`（out）                                                                                                                                          | `out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                                     |
| `builtin.diansai-kalman`       | Kalman 滤波             | `in1`（测量值）                    | `out`（out）                                                                                                                                          | `Q=1e-4`、`R=0.01`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                 |
| `builtin.diansai-harmonic`     | 谐波抑制滤波（2/3/5次） | `in1`（x）                         | `out`（out）                                                                                                                                          | `gain_2=1`、`gain_3=1`、`gain_5=1`、`grid_freq=50`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0` |
| `builtin.diansai-spll`         | SOGI 单相锁相环         | `in1`（ac_voltage）                | `out1`（fo/Hz）、`out2`（theta/rad）、`out3`（sine）、`out4`（cosine）、`out5`（u_Q）、`out6`（u_D）                                                  | `grid_freq=50`、`omega_n=125.663704`、`zeta=0.707`                                                   |
| `builtin.diansai-sin-analyzer` | 正弦分析器              | `in1`（采样值）                    | `out1`（rms）、`out2`（freq）、`out3`（amplitude）、`out4`（theta）、`out5`（rms_total）、`out6`（dc_offset）、`out7`（locked）、`out8`（data_ready） | `grid_freq=50`、`min_freq=45`、`max_freq=55`、`zcd_threshold=0.01`                                   |
| `builtin.diansai-power-meter`  | 单相功率计              | `in1`（voltage_sample）、`in2`（current_sample） | `out1`（active_power）、`out2`（reactive_power）、`out3`（apparent_power）、`out4`（power_factor）、`out5`（rms_voltage）、`out6`（rms_current）、`out7`（freq）、`out8`（locked）、`out9`（data_ready） | `grid_freq=50`、`min_freq=45`、`max_freq=55`                                                         |
| `builtin.diansai-dc-meter`     | DC Meter 直流测量       | `in1`（采样值）                    | `out1`（average）、`out2`（ripple）、`out3`（min_value）、`out4`（max_value）、`out5`（data_ready）                                                   | `window_size=1000`；0 表示无限窗口                                                                   |
| `builtin.diansai-goertzel`     | Goertzel 单频 DFT       | `sample`（采样值）                 | `magnitude`（幅值）、`phase`（相位 rad）、`ready`（bool，单拍脉冲）                                                                                   | `target_freq=50`、`window_size=1000`                                                                 |
| `builtin.diansai-thd`          | THD 总谐波畸变率        | `sample`（采样值）                 | `fundamental`（基波幅值）、`thd`（THD）、`data_ready`（trigger，单拍脉冲）                                                                            | `fundamental_freq=50`、`max_order=15`（≤15）                                                         |

`builtin.diansai-sin-analyzer.out8`、`power-meter.out9`、`thd.data_ready` 是单 tick 触发脉冲；`dc-meter.out5` 在 `window_size>0` 时也是单 tick 触发脉冲，在 `window_size=0`（无限窗口）时保持高电平；`goertzel.ready` 与 `protect` 的 `over` / `under` / `tripped` 为 `bool`。上述触发输出为 `trigger` 类型，可以直接接组件 / 元件的 `__trigger` 或布尔使能输入；`sin-analyzer.out7` / `power-meter.out8` 的 `locked` 为 `bool`，其余端口按 `number` 处理。`sin-analyzer` 与 `power-meter` 的输出顺序分别对齐模板 `sin_analyzer.h` 与 `power_meter.h` 的 `out` 字段顺序，`data_ready` 对应 `trigger.data_ready` 放在最后。内置组件内部块的输入参数统一写在 `inputValues`。

#### 控制器

| componentId               | 名称             | 输入                                                                       | 输出                                               | 主要参数                                                                                                    |
| ------------------------- | ---------------- | -------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `builtin.diansai-p`       | P 控制器         | `r`、`y`                                                                   | `out`                                              | `kp=1`、`out_min=-10`、`out_max=10`                                                                         |
| `builtin.diansai-pi`      | PI 控制器        | `r`、`y`                                                                   | `out`                                              | `kp=1`、`ki=50`、`out_min=-10`、`out_max=10`、`initial_output=0`                                            |
| `builtin.diansai-pd`      | PD 控制器        | `r`、`y`                                                                   | `out`                                              | `kp=1`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`                                         |
| `builtin.diansai-pid`     | PID 控制器       | `r`、`y`                                                                   | `out`                                              | `kp=1`、`ki=50`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`                                |
| `builtin.diansai-pr`      | PR 控制器        | `r`、`y`                                                                   | `out`                                              | `kp=1`、`kr=100`、`f0=50`、`out_min=-10`、`out_max=10`                                                      |
| `builtin.diansai-qpr`     | QPR 控制器       | `r`、`y`                                                                   | `out`                                              | `kp=1`、`kr=100`、`f0=50`、`wc=5`、`out_min=-10`、`out_max=10`                                              |
| `builtin.diansai-mppt`    | MPPT 扰动观察法  | `v_in`（输入电压）、`i_in`（输入电流）                                     | `out`（占空比）                                    | `step=0.01`、`min_duty=0`、`max_duty=1`、`period=1000`                                                      |
| `builtin.diansai-spwm`    | SPWM 调制器      | `amp`（调制比 0~1）、`freq`（输出频率 Hz）、`phase?`（外部相位 rad，可选） | `duty`（占空比）、`theta`（本拍相位 rad）          | `pwm_freq=20000`、`phase_sync=false`                                                                        |
| `builtin.diansai-protect` | 阈值保护         | `value`（监测值）                                                          | `over`（bool）、`under`（bool）、`tripped`（bool） | `over_threshold=1`、`under_threshold=0`、`hysteresis=0.1`、`trip_count=1`（0 按 1 处理）                    |
| `builtin.diansai-cv-cc`   | CV/CC 双环控制器 | `v_out`（V）、`i_out`（A）、`v_target`（V）、`i_target`（A）               | `out`（占空比）                                    | `kp_v=1`、`ki_v=50`、`kp_i=1`、`ki_i=50`、`switch_margin=0.1`、`out_min=0`、`out_max=1`、`initial_output=0` |
| `builtin.diansai-droop`   | 下垂控制         | `p`（有功 W）、`q`（无功 var）                                             | `freq`（Hz）、`amplitude`（V）                     | `freq_noload=50`、`amp_noload=1`、`m=0`、`n=0`、`filter_cutoff=10`                                          |

`builtin.diansai-spwm` 对齐模板 `control/ac/spwm`，是纯调制器，不包含测量与控制器：

- 每个 PWM 周期调用一次；仿真中工程 `tickRate` 应与 `pwm_freq` 一致（默认都是 `20000`）。
- 调制公式：`duty = clamp(0.5 + 0.5 * amp * Sin_Lut_Get(theta), 0.02, 0.98)`；`amp` 内部限幅到 `[0, 1]`，对应 `SPWM_Set_Amplitude`。
- `freq` 对应 `SPWM_Set_Frequency`：每拍更新 `delta = 2π * freq / pwm_freq`。
- 默认使用内部相位累加器：每拍输出当前 `theta` 后推进 `delta`，超过 `2π` 时减去 `2π`。
- `phase_sync=true` 时每拍把 `phase` 输入归一化到 `[0, 2π)` 后作为本拍相位，对应 `SPWM_Set_Phase`；此时应连接 `phase` 输入，若未连接按 0 处理（该端口在定义中为可选，不连接不会报错）。默认 `phase_sync=false` 时 `phase` 可省略。
- 典型组合：`Sin_Analyzer -> PI / QPR -> amp`；并网时 `SPLL -> phase`（打开 `phase_sync`）并可将 `SPLL.fo -> freq`。输出 `duty` 可直接接全桥 / 半桥功率级的 `d` 输入。

#### 功率级

| componentId                              | 名称                     | 输入                        | 输出                                                | 主要参数                                                                                              |
| ---------------------------------------- | ------------------------ | --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `builtin.diansai-half-bridge-buck`       | 半桥 Buck 开关电路       | `d`（占空比）、`vin`（Vin） | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`             | `L=1e-4`、`C=4.7e-4`、`dead_time=0.5`（µs）、`fsw=20000`、`R=10`、`no_load=false`、`iL0=0`、`vout0=0` |
| `builtin.diansai-half-bridge-boost`      | 半桥 Boost 开关电路      | `d`、`vin`                  | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`             | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`     |
| `builtin.diansai-four-switch-buck-boost` | 四管 Buck-Boost 开关电路 | `d`、`vin`                  | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`             | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`     |
| `builtin.diansai-full-bridge-inverter`   | 全桥单相逆变开关电路     | `d`（0.5 为零输出）、`vin`  | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`、`v_bridge` | `L=0.002`、`C=1e-5`、`dead_time=0.5`、`fsw=20000`、`R=12`、`no_load=false`、`iL0=0`、`vout0=0`        |

功率级注意事项：

- 使用平均开关模型，`fsw` 只参与死区占空比折算，不产生 PWM 纹波。
- 空载请勾选 `no_load=true`，不要用超大 `R` 代替；非空载 `R=0` 是短路，可能产生非有限值。
- 空载理想 LC 无阻尼，Buck 可能围绕 `d·Vin` 振荡，Boost / Buck-Boost 可能持续爬升，这是模型特性。
- 输出电压是电容电压；`i_C` 是电容电流；`i_load = v_out / R`（空载为 0）。

### 6.3 自定义组件定义

自定义组件必须完整写在 `components` 中：

```json
{
  "id": "ex.scale",
  "name": "比例环节",
  "description": "y = k · u",
  "inputs": [{ "id": "in1", "label": "u" }],
  "outputs": [{ "id": "out1", "label": "y" }],
  "params": [{ "id": "k", "label": "增益 K", "kind": "number", "defaultValue": 2, "step": 0.1 }],
  "blocks": [
    {
      "id": "in",
      "type": "componentInput",
      "name": "输入 in1",
      "position": { "x": 0, "y": 0 },
      "params": { "portId": "in1" }
    },
    {
      "id": "gain",
      "type": "gain",
      "name": "增益",
      "position": { "x": 220, "y": 0 },
      "params": { "k": { "$param": "k" } }
    },
    {
      "id": "out",
      "type": "componentOutput",
      "name": "输出 out1",
      "position": { "x": 440, "y": 0 },
      "params": { "portId": "out1" }
    },
    {
      "id": "k-src",
      "type": "componentParam",
      "name": "参数 k",
      "position": { "x": 0, "y": 180 },
      "params": { "paramId": "k" }
    }
  ],
  "connections": [
    {
      "id": "c1",
      "from": { "blockId": "in", "port": "y" },
      "to": { "blockId": "gain", "port": "u" }
    },
    {
      "id": "c2",
      "from": { "blockId": "gain", "port": "y" },
      "to": { "blockId": "out", "port": "u" }
    }
  ]
}
```

组件定义规则：

- 组件的画布展现由工程级扁平模式开关控制（顶层 `flatMode: true` 或工程设置中的「扁平模式」），组件定义不包含展现字段；按控制环组合、调制、保护 / 均流、测量调理等子系统封装组件后，开启扁平模式即以组件框作为分组展示（分组信息由组件与 `flatMode` 表达，不使用 `groups` 元数据；功率级优先保持函数对象）；开启后所有组件实例以类似分组的轻量虚线框展开，内部块与内部连线是真实可交互节点（可选中、拖动、连线，并在属性面板编辑内部块）；扁平模式仍是真实组件实例，外部连线连接组件端口，内部参数 / 输入设定值 / `$param` 绑定 / `__trigger` / `__done` 照常生效，支持嵌套组件；扁平组件框不得与其它元件或其它扁平组件框重叠。
- `inputs` / `outputs` 中每个接口都必须在内部图里有一个对应的 `componentInput` / `componentOutput` 接口块，且只能有一个。
- `inputs` / `outputs` 端口可声明 `kind: "number" | "bool" | "trigger"`（缺省 `"number"`）；`bool` / `trigger` 端口按对应信号语义传播和着色，其输入 `inputValues` 只能是 `0` 或 `1`。
- 每个 `params` 项都必须在内部图里有一个 `componentParam` 源块，且 `paramId` 匹配。
- 接口块的 `portId` 必须匹配组件接口 id。
- 内部元件与嵌套组件实例的参数绑定组件参数用 `{ "$param": "参数id" }`；该写法只能出现在组件定义内部，嵌套组件实例的绑定会按父组件实例参数逐层解析。
- 组件适用场景（适当封装、解耦）：当一组控制 / 测量 / 调制 / 保护逻辑共同完成一个可命名子系统、需要复用或需要嵌套时，再封装为组件——例如控制环组合（外环 / 内环、误差 + 限幅）、模式切换、保护 / 均流、测量调理；功率级与标准算法优先直接作为函数对象调用（见 `functions.md`），不要为了“加组件”而把单个函数调用或单个块包成空壳组件；组件端口与参数语义化，职责单一。
- 组件扁平模式（工程设置开关）：开启后组件实例在画布上展开为轻量虚线框，框内显示完整的内部块端口、参数、信号配色与内部连线，嵌套组件递归展开；可直接在画布中选中 / 拖动内部块、连接或删除内部连线、在属性面板编辑内部块，并支持撤销重做；组件框随内部块拖动自动调整尺寸。属性面板仍可编辑组件实例参数与输入设定值，双击组件标题进入组件编辑器修改内部图。
- 组件内部不支持 `scope` 与 `probe`（示波器 / 数显笔只能在顶层）。
- 嵌套组件必须在同一工程的 `components` 中，或使用可自动补齐的内置组件。
- 组件定义不能直接声明保留系统端口名 `__trigger` / `__done`；触发 `__trigger`、条件性触发完成输出 `__done` 只存在于组件实例上，由引擎自动附加（界面显示名分别为「触发」「触发完成」）。
- 组件定义可选字段 `orderEdges: [{ id, from, to }]` 定义**组件内部图**的纯调度顺序约束（与组件内部 `connections` 分离、不占端口、不触发、不传播冻结；随组件导入导出与嵌套展开递归生效）；`from` / `to` 必须是组件内部块 id（接口块、参数源与嵌套组件实例也可作为端点；嵌套组件实例按内部全部块复合展开排序）；首版不支持跨组件边界排序（顶层 `orderEdges` 不能连到组件内部块；组件定义内部图也可通过顶层画布上的组件实例作为顺序端点整体排序）。组件内部图独立接受工程 `orderPolicy` 的严判 / 松判唯一性检查；扁平模式画布显示并允许编辑组件内部顺序连线，组件实例本身也可在父图中作为顺序约束端点。最小必要原则、constexpr 阶段规则与 `orderPolicy` 详见 `project-format.md` §3.4 与 `building.md` §8.9。
- 组件实例必须连接所有必需输入，或在实例 `inputValues` 中提供设定值；定义中标记 `optional: true` 的输入可以省略，未连接时内部读到 0。
- `componentInput` 接口块的 `in` 输入由外部实例连线在展开时自动接入，不需要也不应在组件定义内部连接；`componentOutput` 接口块的 `u` 输入必须在组件内部连接。

---
