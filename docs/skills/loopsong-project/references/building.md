# 仿真搭建

> 对应规范第 8.1–8.8 节：tickRate、开环 / 闭环、级联、功率级、constexpr、可读性与组件化、布局规则、完整闭环示例。

## 8. 仿真搭建方法

### 8.1 选 tickRate

- 电力电子 / 50 Hz 交流：`20000`（`dt=50 µs`）是默认值；开关级平均模型可继续使用。
- 机械 / 温度 / 电机外环：`1000`–`5000` 通常足够。
- `tickRate` 越高越精确但越慢；典型 100 块场景可达到 20k tick/s 以上。
- **运行模式默认使用 `"realtime"`**：用户通常希望在浏览器里以真实时间观察波形和调参，`"realtime"` 是默认且推荐的选择。
- 只有用户明确要求“尽快”“离线批量运行”或“性能测试”时，才使用 `"mode": "max"`；不要自行把默认模式改成 `"max"`。命令行 `npm run sim` 会自行按 `max` 运行，不需要因此把工程文件改成 `max`。

### 8.2 开环

信号源 → 增益 / 对象 → 示波器。先把输出调到期望的静态值，再接控制器。

### 8.3 闭环

```text
参考源 → 控制器(r,y) → 对象 → 输出
                 ↑__________反馈________|
```

- 控制器组件自带误差求和，接 `r` 与 `y` 即可，不要在外面重复相减。
- 如果使用自定义控制器，用 `sum` 的 `signs: [1, -1, 0, 0]` 计算误差，再进入控制器。
- 数据 / bool 反馈环直接连线即可：引擎自动把成环的回边作为上一 tick 快照读取，不会产生代数环；**不要为了“断开反馈环”而额外插入 `unitDelay`**，否则会多出一拍相位滞后。只有算法确实需要一拍延迟（例如测量延迟一拍、保存上一拍误差）时才显式使用 `unitDelay`。

### 8.4 级联 / 离散控制

- 外环输出作为内环参考。
- 需要固定采样周期时，用 `triggerClock`（或组件 `data_ready` 输出 / 函数 `dataReady()` 方法的 trigger 输出）接组件 / 元件的 `__trigger`，让整个控制子系统按触发执行；需要多个节点同 tick 顺序执行时，用 `A.__done → B.__trigger` 串链。
- 调参或验证中间量时，可在关键信号（如 `v_out`、误差、占空比）上并联数显笔 `probe`，直接读取实时值与最小 / 最大 / 平均 / RMS；数显笔高阻只读，不影响控制环或数据流。
- 触发信号为 `>= 0.5` 时有效；周期脉冲由 `triggerClock` 产生，单 tick 边沿脉冲由 `triggerOut(mode="rising")` 产生，启动脉冲由 `triggerStart` 产生。

### 8.5 功率级

- Buck / Boost / Buck-Boost：`d` 为占空比，`vin` 为输入电压；`v_out` 为电容电压。
- 全桥单相逆变：`d=0.5` 为零输出；`d` 偏离 0.5 产生桥臂电压。
- 先给 `iL0` / `vout0` 合理初值，避免启动冲击。
- 空载用 `no_load=true`；不要用极大 `R` 或 `R=0`。
- 死区由 `dead_time`（µs）与 `fsw` 折算；`fsw` 不生成纹波。

### 8.6 常数与 constexpr

- 常量源（`constant`）自动按 constexpr 折叠，不需要手动处理。
- 其他块只有在输入全是常数时才建议标记 constexpr；普通仿真不需要标记。
- 时钟、积分器、延迟、滤波器、控制器不要标记 constexpr。

### 8.7 可读性与控制可见性

- **默认优先封装复用**：控制算法较复杂或会被复用时，封装进组件或函数对象，保持顶层简洁。建议（非强制阈值）：顶层块数尽量不超过 12、闭环子系统不超过 2；PI / QPR / 误差求和 / 控制滤波 / 限幅等控制器内部算法优先封装在组件或函数对象中。
- **显式控制展示需求**：用户明确要求“显式看控制链路 / 不要封装控制器 / 软件视角 / 教学展示”时，不强制封装；参考、误差、PI / QPR、软启动、限幅、模式切换、保护 / 均流等控制环节可以直接放在顶层，被控对象 / 功率级可用单个黑盒 `plant` 表示。
- 无论是否封装，都必须保证触发作用域、反馈延迟、信号类型等仿真语义正确。

#### 8.7.1 组件扁平模式（`presentation: "flat"`）

- 组件定义可选 `presentation: "node" | "flat"`（缺省 `node`）：`node` 显示为单个组件节点；`flat` 在画布上以类似分组的窄虚线框展开显示内部块预览与组件端口。
- 扁平模式仍是真实组件实例：外部连线连接组件端口；参数、`inputValues`、`$param` 绑定、`__trigger` / `__done` 语义不变；支持组件嵌套（内部块与嵌套组件参数绑定逐层解析）。
- 需要把一段控制逻辑作为整体区域展示时，把它封装为组件并设 `presentation: "flat"`；不再使用独立的 `groups` 元数据。
- 扁平模式组件框不得与其它元件或其它扁平模式组件框重叠；框内节点按真实高度估算排布，不遮挡其他元素。

#### 8.7.2 节点布局硬性规则

- 每个块都必须有确定的 `position`；元件、组件、函数实例和组件内部块的坐标都随工程 JSON 保存 / 恢复。
- 同一张图内节点不得重叠；节点边缘间距不小于 16px。布局审计与自动布局按节点实际占用尺寸计算（宽 196px；高度按端口行、参数行、探针读数区与扁平模式组件展开框估算），而不是固定 180px 或按中心点估算，避免高度较大的元件 / 组件与相邻元素互相遮挡。
- 信号流从左到右；反馈线可以回到左侧。组件输入接口应在内部图左侧，输出接口应在右侧。
- 连线由画布自动路由；生成工程时只需保证节点按列排布并留出走线通道，不需要在工程 JSON 中描述走线路径。
- **导线之间的交叉 / 重合不算违规**：不要为了消除导线交叉或重合而强行改拓扑、拉长走线或把画布铺得过大；优先保证元件不重叠、流向可辨认。
- **生成 / 修改工程后必须先自动布局，再做布局审计**（AI 生成或手工调整节点坐标后都执行）：

  ```bash
  npm run sim -- check autolayout -p <工程.json> --write --quiet
  npm run sim -- check layout -p <工程.json> --quiet
  ```

  `check autolayout` 会自底向上自动排布顶层与各组件定义的节点坐标（含扁平模式组件框与嵌套组件留白），`--write` 原地写回、`--out <文件>` 写到新文件、不指定时把布局后的工程 JSON 打印到标准输出。`check layout` 返回 0 表示布局检查通过；返回 1 表示存在重叠、间距过小、组件接口方向错误或扁平组件框重叠。该命令离线检查节点矩形（含扁平组件框），不检查屏幕上的导线路径。

### 8.8 完整闭环示例

下面工程使用内置 PI 与一个增益对象，导入时会自动补齐 PI 组件定义：

```json
{
  "version": 1,
  "meta": {
    "name": "AI PI 闭环示例",
    "createdAt": "2026-12-14T00:00:00.000Z",
    "updatedAt": "2026-12-14T00:00:00.000Z"
  },
  "global": { "tickRate": 20000, "mode": "realtime" },
  "blocks": [
    {
      "id": "ref",
      "type": "function",
      "name": "阶跃参考",
      "position": { "x": 60, "y": 160 },
      "params": {
        "waveform": "step",
        "amplitude": 1,
        "frequency": 50,
        "phase": 0,
        "offset": 0,
        "duty": 0.5,
        "startTime": 0,
        "softStart": 0,
        "noiseSeed": 1
      }
    },
    {
      "id": "pi",
      "type": "component",
      "name": "PI 控制器",
      "position": { "x": 320, "y": 160 },
      "params": {
        "componentId": "builtin.diansai-pi",
        "kp": 2,
        "ki": 40,
        "out_min": -12,
        "out_max": 12,
        "initial_output": 0
      }
    },
    {
      "id": "plant",
      "type": "gain",
      "name": "被控增益对象",
      "position": { "x": 580, "y": 160 },
      "params": { "k": 2 }
    },
    {
      "id": "scope",
      "type": "scope",
      "name": "示波器",
      "position": { "x": 840, "y": 160 },
      "params": {
        "bufferSize": 100000,
        "timeWindow": 0.5,
        "triggerMode": "auto",
        "triggerEdge": "rising",
        "triggerLevel": 0.5,
        "triggerSource": "",
        "triggerHoldoff": 0,
        "triggerPreFraction": 0.3
      }
    }
  ],
  "connections": [
    {
      "id": "c1",
      "from": { "blockId": "ref", "port": "y" },
      "to": { "blockId": "pi", "port": "r" }
    },
    {
      "id": "c2",
      "from": { "blockId": "plant", "port": "y" },
      "to": { "blockId": "pi", "port": "y" }
    },
    {
      "id": "c3",
      "from": { "blockId": "pi", "port": "u" },
      "to": { "blockId": "plant", "port": "u" }
    },
    {
      "id": "c4",
      "from": { "blockId": "plant", "port": "y" },
      "to": { "blockId": "scope", "port": "ch1" }
    },
    {
      "id": "c5",
      "from": { "blockId": "ref", "port": "y" },
      "to": { "blockId": "scope", "port": "ch2" }
    }
  ],
  "components": []
}
```
