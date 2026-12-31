# AI密钥管家 · HarmonyOS NEXT 版（v2.0 · 融合 CC-Switch）

由 `hygge666/AI-API_Key-Manage-apk`（Android v1.4.0，versionCode 5）移植的 HarmonyOS NEXT（Stage 模型，API 12+）工程，并在 **2.0.0** 中融合了 [CC-Switch](https://github.com/farion1231/cc-switch) 的核心功能：多工具 Provider 管理与切换、MCP 服务管理、Prompt 预设管理、实时配置预览与 `ccswitch://` 深链。
界面与业务逻辑仍是纯本地 H5（`entry/src/main/resources/rawfile/www/`），外层用 ArkWeb 承载，并提供原生 HTTP / 文件选择 / 文件导出桥。

- 包名：`com.apikeymgr.app`（与旧版一致，可直接覆盖安装）
- 版本：`2.0.0`（versionCode `6`）
- 工程配置：`compatibleSdkVersion: 5.0.0(12)`，`targetSdkVersion: 5.0.2(14)`，`modelVersion: 6.0.0`
- 权限：仅 `ohos.permission.INTERNET`（文件导入导出走系统 Picker 的临时 URI 授权，不需要存储权限）
- 构建产物：未签名 HAP（`entry-default-unsigned.hap`）

---

## 一、上传到 GitHub 并构建

1. **解压** `AI-Key-Manager-HarmonyOS.zip`。
2. 把解压出来的**全部内容**上传到 GitHub 仓库的**根目录**，并确认默认分支是 `main`。注意要一起上传隐藏文件夹 **`.github/`**（工作流文件是 `.github/workflows/build-hap.yml`）。
   - 如果网页拖拽上传时 `.github` 没上去：进入仓库 **Add file → Create new file**，文件名填 `.github/workflows/build-hap.yml`，把本地该文件的内容粘贴进去提交即可；或者用 `git push` 上传整个目录。
3. 打开仓库的 **Actions** 标签页 → 选择 **Build HarmonyOS HAP** → 点 **Run workflow**（`main` 分支）。
   之后每次向 `main` 推送也会自动构建。
4. 等待构建完成（首次要下载约 1.8 GB 的命令行工具，通常 5–15 分钟；之后有缓存会快很多）。
5. 在该次运行页面底部 **Artifacts** 下载 **`AI-Key-Manager-HarmonyOS-HAP`**（保留 30 天），解压后得到 `entry-default-unsigned.hap`。

> 工作流使用 `ErBWs/setup-ohos@v2`（`version: 6.0.0.858`，`cache: true`）+ `ohpm install --all` + `hvigorw assembleHap --mode module -p product=default -p buildMode=debug --no-daemon`。

---

## 二、安装到手机（侧载未签名 HAP）

构建出来的是**未签名 HAP**，不能直接点开安装，需要借助签名/调试工具（常见如 **小白调试助手**、**HoKit** 或 DevEco Studio）调用华为签名服务自动签名后安装。

安装前检查：

- **华为账号已实名认证满 180 天**：第三方调试工具要调用华为签名服务，账号实名不足 180 天通常会签名失败（这是华为侧限制，不是安装包问题）。
- 手机已开启 **开发者模式** 和 **USB 调试**（设置 → 关于手机 → 连续点“版本号”开启开发者模式；再到“系统和更新 → 开发人员选项”打开 USB 调试）。
- 安装时**关闭手机上的代理 / VPN / 广告拦截**，避免拦截华为签名服务或云服务请求。
- 用数据线连接电脑，选择“传输文件”模式；打开小白调试助手 / HoKit，选择解压出来的 `entry-default-unsigned.hap`，按提示确认签名并安装。
- 若手机上有旧版 `com.apikeymgr.app`，先卸载再装，避免签名不一致导致覆盖安装失败。
- 如果安装失败：先看工具提示是“实名不足 / 未登录华为账号 / 签名失败 / 设备未授权”，再检查开发者模式、USB 调试、网络（关代理）和数据线。

---

## 三、本次移植做了什么

### 1. 页面资源与安全上下文

- `assets/www/` 下的 `index.html`、`app.css`、`app.js`、`manifest.webmanifest`、`icons/` 全部放到 `entry/src/main/resources/rawfile/www/`。
- `Index.ets` 让 Web 组件加载虚拟地址 `https://apikeymgr.local/index.html`，在 `onInterceptRequest` 中拦截 `https://apikeymgr.local/*`，从 rawfile 返回对应文件：
  - 正确的 MIME（html/css/js/json/webmanifest/svg/png 等）与 `charset=utf-8`
  - `Cache-Control: no-store`
  - 拦截 `/` → `/index.html`，忽略 `?v=...` 查询参数，阻止 `..` 路径穿越
- 用 `https://apikeymgr.local` 而不是 `file://` 或 `resource://`，保证 WebCrypto（`crypto.subtle`）可用的安全上下文与稳定的 `localStorage` 来源；AES-256-GCM 加密逻辑保持不变（不支持 WebCrypto 时仍会自动降级到原 `app.js` 的 XOR 混淆）。

### 2. `window.Native` 桥（`entry/src/main/ets/pages/Index.ets`）

`assets/www/app.js` 中所有 `window.Native` 调用点与对应实现：

| `app.js` 调用 | 原始契约 | HarmonyOS 实现 |
| --- | --- | --- |
| `window.Native.http(JSON.stringify({ id, url, method, headers, body }))` | 同步调用、忽略返回值；稍后由原生回调 `window.__nativeHttp(id, resultJson)`，`resultJson` 为 `{ ok, status, msg, resp }` | `NativeBridge.http` 解析 JSON 后调用 `@kit.NetworkKit` 的 `http.createHttp().request()`；连接/读取超时 8000ms，`maxLimit: 1048576`（1 MB），`usingCache: false`，仅允许 `http://`/`https://`，透传自定义请求头，缺省 `User-Agent: apikeymgr/1.4`，跟随重定向；完成后 `runJavaScript('window.__nativeHttp(id, json)')` 回调。错误码转成 `status: 0` 与中文 `msg`（域名解析失败、超时、TLS/证书、明文被拦截等）。 |
| `window.Native.exportJson(fileName, txt)` | 同步返回 JSON 字符串 `{ ok: true, path }`；失败时回退复制 JSON 到剪贴板 | 使用 `picker.DocumentViewPicker.save()` 弹出系统保存对话框（预填 `apikeys-backup-YYYY-MM-DD.json`），`fileIo.openSync` + `writeSync` 写入用户选择的位置；返回 `Promise<string>`（解析为 `{ ok, path }` 或 `{ ok: false, msg/canceled }`）。 |
| `window.Native.pickJson()` | 同步调用、忽略返回值；稍后回调 `window.__nativeImportJson(txt)`，失败回调 `window.__nativeImportErr(msg)` | 使用 `picker.DocumentViewPicker.select()` 选 `.json` 文件，`fileIo.openSync` + `statSync` + `readSync` 读取（限制 10 MB 以内），`util.TextDecoder` 按 UTF-8 解码后 `runJavaScript('window.__nativeImportJson(txt)')`；取消选择不提示错误。 |

桥对象方法用**箭头函数字段**实现且不依赖 `this`（ArkWeb `javaScriptProxy` 只注册方法、不暴露对象属性），用模块级变量保存 `UIAbilityContext` 与 `WebviewController`，避免 `this` 指向丢失。

Web 组件还开启了：`javaScriptAccess(true)`、`domStorageAccess(true)`、`databaseAccess(true)`、`fileAccess(true)`、`mixedMode(MixedMode.All)`、`cacheMode(CacheMode.None)`；返回键在 WebView 可后退时执行后退，否则交回系统。

### 3. 对 `app.js` 的兼容改动（已写入 rawfile）

原 `exportData()` 假定 `exportJson` **同步**返回 JSON 字符串，而 HarmonyOS 的系统文件保存对话框只能异步返回，因此 `exportData()` 中 `window.Native.exportJson` 分支改为**同时兼容同步字符串和 Promise**：

- Android 原来的同步返回路径解析逻辑与提示完全不变；
- HarmonyOS 返回 Promise 时，等保存结果再 toast 和关闭弹层；
- 导出失败或用户取消时，沿用原逻辑：提示失败并把备份 JSON 复制到剪贴板兜底（避免密钥备份丢失）。

除上述兼容分支外，`index.html`、`app.css`、`app.js` 还做了“沉浸式全屏 + 底栏上滑隐藏”的样式与交互调整（见第 5 节），`manifest.webmanifest`、`icons/*` 与源仓库逐字节一致。

### 4. 图标与资源

- `AppScope/resources/base/media/app_icon.png` 取自源仓库 `icons/icon-512.png`。
- `entry/src/main/resources/base/media/icon.png`、`startIcon.png` 取自源仓库 `icons/icon-192.png`。
- 资源字符串 `AI密钥管家`、页面配置 `pages/Index`、启动窗口背景色 `#EEF4FF`。

### 5. 沉浸式全屏与底部工具栏上滑隐藏（2026-12-29 更新）

- **`EntryAbility.ets`**：`onWindowStageCreate` 里取 `windowStage.getMainWindowSync()`，调用 `setWindowLayoutFullScreen(true)` 让页面铺满整屏，并用 `setWindowSystemBarProperties` 把状态栏、底部手势条背景都设为透明（`#00000000`），图标/文字用深色 `#1C1F2E`。
- **`Index.ets`**：根 `Column` 与 `Web` 都加了 `.expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])`，让 ArkWeb 真正画到状态栏和手势条下面；通过 `getWindowAvoidArea(TYPE_SYSTEM / TYPE_NAVIGATION_INDICATOR)` 读取安全区高度，在 `onPageEnd` / `onAreaChange` 时用 `runJavaScript` 调用页面的 `window.__setSafeArea(top, bottom)`（单位 vp = 网页 CSS px）。
- **`app.css`**：`--safe-top` / `--safe-bottom` 优先使用 ArkTS 注入的值（浏览器里退回 `env(safe-area-inset-*)`）；顶栏 `#head` 用 `--safe-top` 留出状态栏/挖孔高度，但页面背景渐变 `#bg` 铺满到屏幕最顶/最底；删除了底部原来那条发白的 `body:after` 固定渐变遮罩；底部悬浮胶囊 `#tabs` 的 `bottom` 用 `--safe-bottom`。
- **底部工具栏隐藏/弹出**：所有可滚动视图（`.page` 四个分页、`#detail` 详情与 `#dashView` 仪表盘）监听 `scroll` —— 手指上滑（`scrollTop` 增大超过 6px 且位置 > 40px）时给 `#tabs` 加 `.nav-hidden`，以 `translateY(calc(115% + var(--safe-bottom)))` + 淡出平滑收起；手指下拉（`scrollTop` 减小超过 6px）或回到顶部（`scrollTop <= 24`）时移除 `.nav-hidden` 弹回；切换 Tab、打开/关闭详情时也会重置，避免底栏卡在隐藏状态。

---

## 四、v2.0.0 更新：融合 CC-Switch 核心功能（2026-12-29）

底部导航仍保持 4 个胶囊 Tab：**密钥 · MCP · 提示词 · 日志**；原「仪表盘」改为密钥页 Hero 上的「仪表盘」按钮打开的独立子页（内容更丰富：活跃密钥 / 已加密 / 可用率 / MCP / 提示词 / 今日调用 + 当前工具启用列表）。

### 1. 多工具 Provider 管理与切换

- 密钥页顶部工具标签：`全部` / `Claude` / `Codex` / `Gemini` / `OpenCode` / `通用`（渠道筛选收进「密钥列表」右侧下拉 `全部渠道`，搜索仍覆盖名称 / 提供商 / 模型 / URL / 备注）。
- 每条密钥新增加密存储的可选字段（旧数据懒迁移、不覆盖旧值）：
  - `apps`：目标工具数组（`claude` / `codex` / `gemini` / `opencode`，选 ≥ 3 项归入「通用」），旧密钥按提供商类型自动补默认值（Anthropic → Claude；OpenAI/OpenRouter → Codex+OpenCode；国内平台 → Claude+OpenCode；自定义/Console → OpenCode）
  - `apiFormat`：`anthropic` / `openai_chat` / `openai_responses` / `gemini_native`（缺失时根据提供商与 URL 自动推断）
  - `model`、`haikuModel` / `sonnetModel` / `opusModel`（Claude Code 模型映射）、`homepage`
- **当前使用中切换**：`activeProviders: { claude, codex, gemini, opencode }` 与 MCP / Prompt 一起保存在新加密存储 `apikeymgr_cc_v1`（同一把 WebCrypto AES-GCM 密钥）。
  - 在具体工具标签页下，每张卡片右上角有「启用 / 当前使用中」胶囊，点「启用」即切换到该 Provider，卡片高亮并置顶；
  - `全部` / `通用` 页卡片显示已启用到的工具胶囊 +「应用到…」按钮，可多选工具或「全部工具」一键应用。
- **实时配置预览 + 复制**（密钥详情页「CC-Switch 实时配置」卡片，可切换 4 个工具）：
  - Claude Code → `~/.claude/settings.json`（`env.ANTHROPIC_API_KEY` / `ANTHROPIC_BASE_URL` / 可选 `ANTHROPIC_MODEL` 与 Haiku/Sonnet/Opus 映射）
  - Codex → `~/.codex/auth.json` + `~/.codex/config.toml`（`model_providers.custom`，`wire_api` 随 `apiFormat` 取 `chat` / `responses`）
  - Gemini CLI → `~/.gemini/.env`（`GEMINI_API_KEY` / `GOOGLE_GEMINI_BASE_URL` / `GEMINI_MODEL`）
  - OpenCode → `~/.config/opencode/opencode.json`（`provider.<slug>`，按 `apiFormat` 选择 `@ai-sdk/*` npm 包）
  - 一键「复制配置」与「复制 ccswitch:// 深链」（`ccswitch://v1/import?resource=provider&app=...&name=...&endpoint=...&apiKey=...&apiFormat=...&model=...`，Claude 额外带 `haikuModel/sonnetModel/opusModel`）。

### 2. MCP 服务管理（MCP 页）

- CRUD：`name`、`serverId`（`mcpServers` 下的键名，重复校验）、`type`（`stdio` / `http` / `sse`）、`command` + `args` + `env`（stdio）或 `url` + `headers`（http/sse）、`apps`、`enabled`、`notes`。
- 「JSON」按钮：弹出 `{ "mcpServers": { ... } }` 配置预览与一键复制；「深链」：复制 `ccswitch://v1/import?resource=mcp&apps=...&config=<base64>`（已按 v1 规范做 Base64 + URL 二次编码）。
- **HTTP / SSE 一键探测**：复用 `window.Native.http` 发 `POST` JSON-RPC `initialize`（带自定义 headers），结果写入卡片（可达 / 鉴权失败 / 不可达）并记入日志（`MCP 探测`）。
- 数据保存在 `apikeymgr_cc_v1`（与密钥同一套 AES-GCM 加密）。

### 3. Prompt 预设管理（提示词页）

- CRUD：`name`、`app`（Claude Code → CLAUDE.md / Codex → AGENTS.md / Gemini CLI → GEMINI.md / OpenCode → AGENTS.md）、`content`（多行等宽编辑器 + 实时字符数）、`enabled`、`notes`。
- 同一工具仅一个「当前生效」：启用新预设会自动取消同工具其它预设；卡片支持「启用 / 当前生效」切换、一键复制内容、复制 `ccswitch://v1/import?resource=prompt&app=...&name=...&content=<base64>` 深链、点击卡片查看全文。

### 4. 统一备份 / 导入（完全向后兼容）

- 导出的 JSON（`version: 2`）包含 `keys`（同旧版）与 `providers`（同内容）、`activeProviders`、`mcpServers`、`prompts` 与日志；提示语会列出「N 个密钥 · N 个 MCP · N 个提示词」。
- 导入时自动识别旧版 AI密钥管家备份（只有 `keys` 或裸数组）并照常合并；旧密钥自动补 `apps/apiFormat`；`activeProviders` 按导入映射到新密钥 ID；MCP 按 `serverId`、Prompt 按「工具 + 名称」去重跳过。
- `window.Native.exportJson`（同步 / Promise 双兼容）与 `window.Native.pickJson` 桥接方式不变。

### 5. 其他

- `index.html` 缓存参数更新为 `app.css?v=20261229b` / `app.js?v=20261229b`；`AppScope/app.json5` 升至 `versionCode 6` / `versionName 2.0.0`；`oh-package.json5` 同步 `2.0.0`。
- 原有能力全部保留：密钥加密 / 掩码 / 显隐 / 复制、延迟与连接测试（`Native.http`）、API 调用测试、读取模型、SDK / cURL 示例、仪表盘、日志、设置、导出提示悬浮胶囊。安全区注入、底栏滚动自动隐藏 / 弹出、横向滑动切页都按 4 个 Tab 适配。
- `.github/workflows/build-hap.yml` 未改动（仍含 `permissions: contents: write` 与 `Publish GitHub Release`）。

---

## 五、需要知道的限制与排查

- **本地构建已验证**：使用与工作流相同的 HarmonyOS CLI 工具 `6.0.0.858`（API 20 SDK，hvigor 6.0.6、ohpm 5.3.2）+ OpenJDK 17，执行 `ohpm install --all` 和 `hvigorw assembleHap --mode module -p product=default -p buildMode=debug --no-daemon` 构建成功，产出未签名包 `entry-default-unsigned.hap`（约 313 KB）；只有 `getContext` 已弃用的编译警告，不影响构建。
- **真机运行未验证**：当前环境没有 HarmonyOS 设备，网页加载、`crypto.subtle`、剪贴板、系统文件选择器与实际 API 请求的运行时表现需要安装后实测。如果 Actions 首次运行遇到 SDK 小版本差异（例如 `modelVersion` 或 `targetSdkVersion` 校验提示），按日志把 `hvigor/hvigor-config.json5` 与 `oh-package.json5` 的 `modelVersion` 改成对应 SDK 版本即可（例如换用 6.1.1.280 时改成 `6.1.1`）。
- **导出对话框的 Promise 桥接**依赖 ArkWeb 对“方法返回 Promise”的支持（官方文档支持将 Promise 作为返回值传给前端）。如果个别 SDK 版本行为不同，`app.js` 已保留剪贴板兜底：会提示“文件写入失败，已复制全部备份 JSON”，此时把剪贴板内容自行保存为 `.json` 也能完成备份。
- **剪贴板**：ArkWeb 中 `navigator.clipboard` 在某些设备上可能不可用；`app.js` 自带 `document.execCommand('copy')` 兜底，极端情况下长按手动复制。
- **自定义 `http://` 端点**：`targetSdkVersion` 设为 `5.0.2(14)`，系统默认允许明文 HTTP；若以后把 target 升到 API 20+ 且仍要访问 `http://`，需再加网络安全配置（`network_config.json` 的 `cleartextTrafficPermitted: true` 并在 `module.json5` 中声明）。
- **数据安全**：密钥、MCP 与 Prompt 仍保存在应用 WebView 的 `localStorage`（`apikeymgr_keys_v1` + `apikeymgr_cc_v1`，同一把本地密钥 AES-GCM 加密），卸载或清除应用数据会丢失；换机请用「导出 JSON 备份」。导出的备份是**明文密钥**，不要上传公开仓库或公共网盘链接。
- **未签名包**：Artifacts 里的 HAP 是 unsigned 的，必须签名后安装（见上文）。
