import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'))

const runtimeNames = new Set(
  Object.entries(lock.packages)
    .filter(([key, meta]) => key.startsWith('node_modules/') && !meta.dev && !meta.link)
    .map(([key]) => key.split('node_modules/').pop())
    .filter(Boolean),
)

const directRuntime = Object.keys(pkg.dependencies ?? {}).sort()
const directDev = Object.keys(pkg.devDependencies ?? {}).sort()
const runtime = [...new Set([...directRuntime, ...runtimeNames])].sort()
const dev = directDev.filter((name) => !runtime.includes(name))

const LICENSES_DIR = path.join(root, 'LICENSES')
mkdirSync(LICENSES_DIR, { recursive: true })

function packageDir(name) {
  return path.join(root, 'node_modules', ...name.split('/'))
}

function readPackage(name) {
  const metaPath = path.join(packageDir(name), 'package.json')
  if (!existsSync(metaPath)) {
    return null
  }
  return JSON.parse(readFileSync(metaPath, 'utf8'))
}

function findLicenseFile(dir) {
  if (!existsSync(dir)) {
    return null
  }
  return readdirSync(dir).find((file) => /^licen[cs]e(\.(md|txt))?$/i.test(file)) ?? null
}

function slugify(name) {
  return name.replace(/^@/, '').replace(/\//g, '-')
}

function sourceUrl(meta) {
  let url =
    typeof meta.repository === 'string'
      ? meta.repository
      : (meta.repository && meta.repository.url) || meta.homepage || ''
  url = url.replace(/^git\+/, '').replace(/\.git$/, '')
  if (/^github:/.test(url)) {
    url = `https://github.com/${url.slice(7)}`
  } else if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(url)) {
    url = `https://github.com/${url}`
  } else if (/^git:\/\//.test(url)) {
    url = url.replace(/^git:\/\//, 'https://')
  } else if (/^http:\/\//.test(url)) {
    url = url.replace(/^http:\/\//, 'https://')
  }
  return url || '（见 npm 包元数据）'
}

function copyrightLine(licensePath, meta) {
  if (licensePath && existsSync(licensePath)) {
    const text = readFileSync(licensePath, 'utf8')
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && line.length < 200 && /copyright/i.test(line))
      .filter((line) => !/shall mean|means that|definition|owner or entity/i.test(line))
    const preferred = lines.find((line) => /copyright\s*(\(c\)|©|\d{4})/i.test(line))
    if (preferred) {
      return preferred
    }
    if (lines.length > 0) {
      return lines[0]
    }
  }
  const author = typeof meta.author === 'string' ? meta.author : meta.author && meta.author.name
  return author ? `Copyright (c) ${author}` : '见许可证全文'
}

function copyLicense(name, spdx) {
  const dir = packageDir(name)
  const licenseFile = findLicenseFile(dir)
  const targetRelative = `LICENSES/${slugify(name)}-${spdx.replace(/\//g, '-')}.txt`
  const target = path.join(root, ...targetRelative.split('/'))

  if (!licenseFile) {
    // 某些包未随包提供 LICENSE，许可证全文已人工补充到 LICENSES/
    return existsSync(target)
      ? { target: targetRelative, full: target }
      : { target: '（未随包提供许可证文件）', full: null }
  }

  const source = path.join(dir, licenseFile)
  if (!existsSync(target) || readFileSync(source).compare(readFileSync(target)) !== 0) {
    copyFileSync(source, target)
  }
  return { target: targetRelative, full: target }
}

const aboutComponents = []

function entry(name, transitive) {
  const meta = readPackage(name)
  if (!meta) {
    return `### ${name}\n\n- Source: （未安装）\n- Modifications: none\n\n`
  }
  const spdx = String(meta.license ?? 'UNKNOWN')
  const { target, full } = copyLicense(name, spdx)
  aboutComponents.push({
    name,
    version: meta.version,
    license: spdx,
    source: sourceUrl(meta),
  })
  return [
    `### ${name} ${meta.version}`,
    '',
    `- Source: ${sourceUrl(meta)}`,
    `- License: ${spdx}`,
    `- Copyright: ${copyrightLine(full, meta)}`,
    `- Modifications: none (${transitive ? 'transitive ' : ''}npm dependency)`,
    `- License text: \`${target}\``,
    '',
  ].join('\n')
}

let output = `# 第三方组件与许可证告示（Third-Party Notices）

本项目（可视化控制系统仿真器）以 **MIT** 许可证发布，完整许可证见 [LICENSE](./LICENSE)。

本文件登记 **直接使用** 的第三方 npm 依赖及其许可证；随构建产物分发的运行时传递依赖也一并登记。分发依赖由 \`npm run license:check\`（license-checker \`--production\`）审计，仅允许 MIT / ISC / Apache-2.0 / BSD / 0BSD / CC0-1.0 / Unlicense 等宽松许可证。

> 本文件由 \`npm run notices\`（\`scripts/generate-notices.mjs\`）依据 \`package.json\` 与各包内的许可证文件生成。新增、升级或移除依赖后必须重新生成并提交。

构建 / 开发工具链的间接依赖不随应用产物分发，其许可证保留在各自 npm 包内。全量依赖审查未发现 GPL / AGPL；其中 MPL-2.0（lightningcss）与 CC-BY（caniuse-lite 等）仅用于构建期。

## 运行时依赖（随应用分发）

`
for (const name of runtime) {
  output += entry(name, !directRuntime.includes(name))
}

output += '## 构建 / 开发 / 测试工具（不随应用分发）\n\n'
for (const name of dev) {
  output += entry(name, false)
}

output += `## 许可策略

1. 新项目默认 MIT；只复用 MIT / BSD / Apache-2.0 代码，并保留版权与许可声明。
2. GPL / AGPL 代码不得混入本项目；商业软件仅作行为与交互参考，不复制、不反编译。
3. 复制任何上游代码片段前，必须核对其 \`LICENSE\` 文件的 SPDX 许可证，并在本文件登记来源与修改说明。
4. 新增依赖后运行 \`npm run license:check\`，出现未知或许可证不兼容的包时必须人工确认。
5. 发布构建产物时，应同时保留本文件与 \`LICENSES/\` 目录。
`

writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), output)

const aboutDir = path.join(root, 'src', 'about')
mkdirSync(aboutDir, { recursive: true })
aboutComponents.sort((left, right) => left.name.localeCompare(right.name))
writeFileSync(
  path.join(aboutDir, 'thirdParty.ts'),
  `// 此文件由 npm run notices（scripts/generate-notices.mjs）生成，请勿手工修改。

export interface ThirdPartyComponent {
  name: string
  version: string
  license: string
  source: string
}

export const thirdPartyComponents: ThirdPartyComponent[] = ${JSON.stringify(
    aboutComponents,
    null,
    2,
  )}
`,
)

console.log(
  `THIRD_PARTY_NOTICES.md / src/about/thirdParty.ts 已生成：运行时 ${runtime.length} 个，开发 ${dev.length} 个直接依赖`,
)
