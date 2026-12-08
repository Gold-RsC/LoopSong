# 第三方组件与许可证告示（Third-Party Notices）

本项目（可视化控制系统仿真器）以 **MIT** 许可证发布，完整许可证见 [LICENSE](./LICENSE)。

本文件登记 **直接使用** 的第三方 npm 依赖及其许可证；随构建产物分发的运行时传递依赖也一并登记。分发依赖由 `npm run license:check`（license-checker `--production`）审计，仅允许 MIT / ISC / Apache-2.0 / BSD / 0BSD / CC0-1.0 / Unlicense 等宽松许可证。

> 本文件由 `npm run notices`（`scripts/generate-notices.mjs`）依据 `package.json` 与各包内的许可证文件生成。新增、升级或移除依赖后必须重新生成并提交。

构建 / 开发工具链的间接依赖不随应用产物分发，其许可证保留在各自 npm 包内。全量依赖审查未发现 GPL / AGPL；其中 MPL-2.0（lightningcss）与 CC-BY（caniuse-lite 等）仅用于构建期。

## 运行时依赖（随应用分发）

### @types/d3-color 3.1.3

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-d3-color-MIT.txt`

### @types/d3-drag 3.0.7

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-d3-drag-MIT.txt`

### @types/d3-interpolate 3.0.4

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-d3-interpolate-MIT.txt`

### @types/d3-selection 3.0.14

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-d3-selection-MIT.txt`

### @types/d3-transition 3.0.9

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-d3-transition-MIT.txt`

### @types/d3-zoom 3.0.9

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-d3-zoom-MIT.txt`

### @types/prop-types 15.7.15

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-prop-types-MIT.txt`

### @types/react 18.3.32

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-react-MIT.txt`

### @types/react-dom 18.3.7

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/types-react-dom-MIT.txt`

### @xyflow/react 13.0.3

- Source: https://github.com/xyflow/xyflow
- License: MIT
- Copyright: Copyright (c) 2019-2025 webkid GmbH
- Modifications: none (npm dependency)
- License text: `LICENSES/xyflow-react-MIT.txt`

### @xyflow/system 1.0.1

- Source: https://github.com/xyflow/xyflow
- License: MIT
- Copyright: Copyright (c) 2019-2025 webkid GmbH
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/xyflow-system-MIT.txt`

### classcat 5.0.5

- Source: https://github.com/jorgebucaran/classcat
- License: MIT
- Copyright: Copyright © Jorge Bucaran <<https://jorgebucaran.com>>
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/classcat-MIT.txt`

### comlink 4.4.2

- Source: https://github.com/GoogleChromeLabs/comlink
- License: Apache-2.0
- Copyright: Copyright 2017 Google Inc.
- Modifications: none (npm dependency)
- License text: `LICENSES/comlink-Apache-2.0.txt`

### csstype 3.2.4

- Source: https://github.com/frenic/csstype
- License: MIT
- Copyright: Copyright (c) 2017-2018 Fredrik Nicol
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/csstype-MIT.txt`

### d3-color 3.1.1

- Source: https://github.com/d3/d3-color
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-color-ISC.txt`

### d3-dispatch 3.0.2

- Source: https://github.com/d3/d3-dispatch
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-dispatch-ISC.txt`

### d3-drag 3.0.1

- Source: https://github.com/d3/d3-drag
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-drag-ISC.txt`

### d3-ease 3.0.2

- Source: https://github.com/d3/d3-ease
- License: BSD-3-Clause
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-ease-BSD-3-Clause.txt`

### d3-interpolate 3.0.2

- Source: https://github.com/d3/d3-interpolate
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-interpolate-ISC.txt`

### d3-selection 3.0.1

- Source: https://github.com/d3/d3-selection
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-selection-ISC.txt`

### d3-timer 3.0.2

- Source: https://github.com/d3/d3-timer
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-timer-ISC.txt`

### d3-transition 3.0.2

- Source: https://github.com/d3/d3-transition
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-transition-ISC.txt`

### d3-zoom 3.0.1

- Source: https://github.com/d3/d3-zoom
- License: ISC
- Copyright: Copyright 2010-2026 Mike Bostock
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/d3-zoom-ISC.txt`

### immer 11.2.14

- Source: https://github.com/immerjs/immer
- License: MIT
- Copyright: Copyright (c) 2017 Michel Weststrate
- Modifications: none (npm dependency)
- License text: `LICENSES/immer-MIT.txt`

### js-tokens 4.0.0

- Source: https://github.com/lydell/js-tokens
- License: MIT
- Copyright: Copyright (c) 2014, 2015, 2016, 2017, 2018 Simon Lydell
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/js-tokens-MIT.txt`

### loose-envify 1.4.0

- Source: https://github.com/zertosh/loose-envify
- License: MIT
- Copyright: Copyright (c) 2015 Andres Suarez <zertosh@gmail.com>
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/loose-envify-MIT.txt`

### react 18.3.1

- Source: https://github.com/facebook/react
- License: MIT
- Copyright: Copyright (c) Facebook, Inc. and its affiliates.
- Modifications: none (npm dependency)
- License text: `LICENSES/react-MIT.txt`

### react-compiler-runtime 1.0.0

- Source: https://github.com/facebook/react
- License: MIT
- Copyright: Copyright (c) Facebook, Inc. and its affiliates.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/react-compiler-runtime-MIT.txt`

### react-dom 18.3.1

- Source: https://github.com/facebook/react
- License: MIT
- Copyright: Copyright (c) Facebook, Inc. and its affiliates.
- Modifications: none (npm dependency)
- License text: `LICENSES/react-dom-MIT.txt`

### scheduler 0.23.2

- Source: https://github.com/facebook/react
- License: MIT
- Copyright: Copyright (c) Facebook, Inc. and its affiliates.
- Modifications: none (transitive npm dependency)
- License text: `LICENSES/scheduler-MIT.txt`

### seedrandom 3.0.5

- Source: https://github.com/davidbau/seedrandom
- License: MIT
- Copyright: Copyright 2019 David Bau.
- Modifications: none (npm dependency)
- License text: `LICENSES/seedrandom-MIT.txt`

### uplot 1.6.32

- Source: https://github.com/leeoniya/uPlot
- License: MIT
- Copyright: Copyright (c) 2022 Leon Sorokin
- Modifications: none (npm dependency)
- License text: `LICENSES/uplot-MIT.txt`

### zod 4.6.7

- Source: https://github.com/colinhacks/zod
- License: MIT
- Copyright: Copyright (c) 2025 Colin McDonnell
- Modifications: none (npm dependency)
- License text: `LICENSES/zod-MIT.txt`

### zustand 5.1.0

- Source: https://github.com/pmndrs/zustand
- License: MIT
- Copyright: Copyright (c) 2019 Paul Henschel
- Modifications: none (npm dependency)
- License text: `LICENSES/zustand-MIT.txt`

## 构建 / 开发 / 测试工具（不随应用分发）

### @eslint/js 10.0.1

- Source: https://github.com/eslint/eslint
- License: MIT
- Copyright: Copyright OpenJS Foundation and other contributors, <www.openjsf.org>
- Modifications: none (npm dependency)
- License text: `LICENSES/eslint-js-MIT.txt`

### @playwright/test 1.65.2

- Source: https://github.com/microsoft/playwright
- License: Apache-2.0
- Copyright: Portions Copyright (c) Microsoft Corporation.
- Modifications: none (npm dependency)
- License text: `LICENSES/playwright-test-Apache-2.0.txt`

### @types/node 26.6.11

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (npm dependency)
- License text: `LICENSES/types-node-MIT.txt`

### @types/seedrandom 3.0.8

- Source: https://github.com/DefinitelyTyped/DefinitelyTyped
- License: MIT
- Copyright: Copyright (c) Microsoft Corporation.
- Modifications: none (npm dependency)
- License text: `LICENSES/types-seedrandom-MIT.txt`

### @vitejs/plugin-react 6.3.1

- Source: https://github.com/vitejs/vite-plugin-react
- License: MIT
- Copyright: Copyright (c) 2019-present, Yuxi (Evan) You and Vite contributors
- Modifications: none (npm dependency)
- License text: `LICENSES/vitejs-plugin-react-MIT.txt`

### eslint 10.16.0

- Source: https://github.com/eslint/eslint
- License: MIT
- Copyright: Copyright OpenJS Foundation and other contributors, <www.openjsf.org>
- Modifications: none (npm dependency)
- License text: `LICENSES/eslint-MIT.txt`

### eslint-config-prettier 10.1.9

- Source: https://github.com/prettier/eslint-config-prettier
- License: MIT
- Copyright: Copyright (c) 2017, 2018, 2019, 2020, 2021, 2022, 2023 Simon Lydell and contributors
- Modifications: none (npm dependency)
- License text: `LICENSES/eslint-config-prettier-MIT.txt`

### eslint-plugin-react-hooks 7.1.1

- Source: https://github.com/facebook/react
- License: MIT
- Copyright: Copyright (c) Meta Platforms, Inc. and affiliates.
- Modifications: none (npm dependency)
- License text: `LICENSES/eslint-plugin-react-hooks-MIT.txt`

### eslint-plugin-react-refresh 0.5.8

- Source: https://github.com/ArnaudBarre/eslint-plugin-react-refresh
- License: MIT
- Copyright: Copyright (c) Arnaud Barré (https://github.com/ArnaudBarre)
- Modifications: none (npm dependency)
- License text: `LICENSES/eslint-plugin-react-refresh-MIT.txt`

### globals 17.15.0

- Source: https://github.com/sindresorhus/globals
- License: MIT
- Copyright: Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)
- Modifications: none (npm dependency)
- License text: `LICENSES/globals-MIT.txt`

### license-checker 25.0.1

- Source: https://github.com/davglass/license-checker
- License: BSD-3-Clause
- Copyright: Copyright 2012 Yahoo Inc.
- Modifications: none (npm dependency)
- License text: `LICENSES/license-checker-BSD-3-Clause.txt`

### prettier 3.10.2

- Source: https://github.com/prettier/prettier
- License: MIT
- Copyright: Copyright © James Long and contributors
- Modifications: none (npm dependency)
- License text: `LICENSES/prettier-MIT.txt`

### typescript 6.0.3

- Source: https://github.com/microsoft/TypeScript
- License: Apache-2.0
- Copyright: Copyright (c) Microsoft Corp.
- Modifications: none (npm dependency)
- License text: `LICENSES/typescript-Apache-2.0.txt`

### typescript-eslint 8.75.0

- Source: https://github.com/typescript-eslint/typescript-eslint
- License: MIT
- Copyright: Copyright (c) 2019 typescript-eslint and other contributors
- Modifications: none (npm dependency)
- License text: `LICENSES/typescript-eslint-MIT.txt`

### vite 8.4.1

- Source: https://github.com/vitejs/vite
- License: MIT
- Copyright: Copyright (c) 2019-present, VoidZero Inc. and Vite contributors
- Modifications: none (npm dependency)
- License text: `LICENSES/vite-MIT.txt`

### vitest 5.1.2

- Source: https://github.com/vitest-dev/vitest
- License: MIT
- Copyright: Copyright (c) 2021-Present VoidZero Inc. and Vitest contributors
- Modifications: none (npm dependency)
- License text: `LICENSES/vitest-MIT.txt`

## 许可策略

1. 新项目默认 MIT；只复用 MIT / BSD / Apache-2.0 代码，并保留版权与许可声明。
2. GPL / AGPL 代码不得混入本项目；商业软件仅作行为与交互参考，不复制、不反编译。
3. 复制任何上游代码片段前，必须核对其 `LICENSE` 文件的 SPDX 许可证，并在本文件登记来源与修改说明。
4. 新增依赖后运行 `npm run license:check`，出现未知或许可证不兼容的包时必须人工确认。
5. 发布构建产物时，应同时保留本文件与 `LICENSES/` 目录。
