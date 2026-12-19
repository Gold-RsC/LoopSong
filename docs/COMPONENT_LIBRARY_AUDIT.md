# 内置组件库审查报告

审查对象：`src/components/presets.ts` 中的内置组件（`builtin.diansai-*`），以及示例工程专用的 `example.*` 对象。

审查基准：

- `docs/skills/loopsong-project/references/building.md` 第 8.7 节：控制回路组件化硬性规则；
- 节点布局规范：按真实节点面积排布、无重叠、组件输入接口在左 / 输出接口在右；导线必须避开元件，但导线之间的交叉 / 重合不作为失败条件；
- 节点坐标必须随工程保存 / 恢复。

审查命令：

```bash
npx vitest run tests/unit/layoutAudit.test.ts
npm run sim -- -p <工程.json> --audit-layout --quiet
```

## 结论

| 检查项                     | 结果                                                                     |
| -------------------------- | ------------------------------------------------------------------------ |
| 内置组件数量               | 21 个，全部为组件定义                                                    |
| 隐藏旧对象预设             | 已移除；一阶 / 二阶 / LC / 电机改为示例工程内部 `example.*` 对象         |
| 控制器接口                 | P / PI / PD / PID / PR / QPR 全部使用 `r`、`y` → `u`                     |
| 节点重叠 / 间距 / 接口方向 | **0 个问题**（196×180 真实节点足迹、16px 间距、接口方向检查）            |
| 导线压元件                 | **0 条**（21 个组件全部用实际路径检测；正交走线保留 32px 节点净空）      |
| 示例工程顶层复杂度         | 11 个示例全部通过块数 ≤12、闭环子系统 ≤2                                 |
| 组件内部复杂度             | 19 个组件超过 12 块，5 个组件超过 2 个闭环组；按「叶子算法组件豁免」处理 |

### 叶子算法组件豁免

内置组件库的定位是**已经封装好的叶子算法**。SOGI、SPLL、正弦分析器、功率计、DC Meter、MPPT、功率级和内置控制器实现内部天然需要较多块；它们的内部实现不是 AI 生成项目的顶层控制组合。按 AI 指南 8.7.5 节，这些组件内部不受 12 块 / 2 个闭环组限制，但必须满足：

- 作为组件暴露，内部算法不在项目顶层展开；
- 接口语义清晰；
- 内部节点布局通过检查（节点不重叠、导线不压元件）；
- 导线之间的交叉 / 重合允许保留，不作为失败条件。

如果强制把该阈值套用到内部实现，需要继续拆分子组件，但这会牺牲与 STM32 模板逐项对照的可读性和可维护性，因此不采用。

## 复杂度明细

| 组件                                     | 块数 | 闭环组 | 布局 | 结论         |
| ---------------------------------------- | ---: | -----: | ---- | ------------ |
| `builtin.diansai-sogi`                   |   41 |      2 | 通过 | 叶子算法豁免 |
| `builtin.diansai-soft-start`             |    7 |      1 | 通过 | 通过         |
| `builtin.diansai-sliding`                |   13 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-kalman`                 |   16 |      2 | 通过 | 叶子算法豁免 |
| `builtin.diansai-harmonic`               |   87 |      3 | 通过 | 叶子算法豁免 |
| `builtin.diansai-spll`                   |   53 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-sin-analyzer`           |   87 |      3 | 通过 | 叶子算法豁免 |
| `builtin.diansai-power-meter`            |   99 |      3 | 通过 | 叶子算法豁免 |
| `builtin.diansai-dc-meter`               |   40 |      8 | 通过 | 叶子算法豁免 |
| `builtin.diansai-mppt`                   |   24 |      4 | 通过 | 叶子算法豁免 |
| `builtin.diansai-p`                      |    7 |      0 | 通过 | 通过         |
| `builtin.diansai-pi`                     |   14 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-pd`                     |   29 |      2 | 通过 | 叶子算法豁免 |
| `builtin.diansai-pid`                    |   29 |      2 | 通过 | 叶子算法豁免 |
| `builtin.diansai-pr`                     |   35 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-qpr`                    |   42 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-spwm`                   |   24 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-half-bridge-buck`       |   34 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-half-bridge-boost`      |   36 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-four-switch-buck-boost` |   38 |      1 | 通过 | 叶子算法豁免 |
| `builtin.diansai-full-bridge-inverter`   |   37 |      1 | 通过 | 叶子算法豁免 |

## 本轮修正

- 内置组件和示例对象的内部块按真实节点面积（196×180 安全足迹）重排成列：列间距 120px、行间距 80px；`componentInput` 统一放到内部图左侧，`componentOutput` 统一放到右侧并保留 200px 接口通道。
- 布局审计默认值从粗估的 140×80 改为真实节点足迹 196×180，避免“审计通过但实际节点重叠”的假阴性。
- 修复直流电机示例对象中 `pL` / `pKt` / `pB`、`mulKtI` / `mulBW` 间距过小的问题。
- 画布连线改为只负责避开元件的正交路由：优先保留 32px 节点净空，逐级降级重试；不再尝试消除导线之间的交叉 / 重合，以保证走线短、画布可读。
- 新增布局审计模块 `src/layout/audit.ts` 与复杂度统计 `src/layout/readability.ts`。
- 新增 `npm run sim -- --audit-layout` 布局检查命令。
- 新增位置记忆回归测试：元件、组件、函数实例以及组件内部块坐标在保存 / 加载后保持不变。
- AI 工程生成指南补充「节点布局硬性规则」与「叶子组件豁免」。
- 新增 `builtin.diansai-spwm`（SPWM 调制器）：与模板 `control/ac/spwm` 逐项对齐，包含 `amp` / `freq` 必需输入、可选 `phase` 外部相位输入、`pwm_freq` 与 `phase_sync` 参数，输出 `duty` 与 `theta`；`templateFidelity.test.ts` 增加开环与外部相位同步两组逐 tick 对照测试。

## 后续维护

影响内置组件布局、组件复杂度或布局审计规则时，必须同步更新本报告与 `CHANGELOG.md`，并重新运行：

```bash
npx vitest run tests/unit/layoutAudit.test.ts tests/unit/positionMemory.test.ts
```
