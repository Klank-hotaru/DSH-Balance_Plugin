# API 余额与用量

DeepSeek Harness 插件：在设置中提供“API 余额与用量”页面入口，并配独立图标。

## 当前范围

当前实现 PRD 的 FR-01 至 FR-10：

- 在设置导航新增一个独立的 `settings.section` 页面，标题为“API 余额与用量”。
- 导航使用本插件自己的图标，不替换或接管任何现有设置项。
- 使用 DSH 原生设置插槽、宿主主题 token 与中英文文案；页面沿用设置页字号、间距和卡片形态，
  刷新与重试为原生按钮，支持悬停、按下、键盘焦点以及忙碌/禁用语义；加载、空和错误状态均有文本说明，
  明暗主题下可读，不展示虚假数值。
- Host 通过 DSH 的 `deepseekAuth` 只读解析现有官方 DeepSeek API Key，凭据可来自模型配置、
  凭据存储或环境变量；仅接受 API Key，不复用账号登录态，不新增密钥录入、复制或修改能力。
- 凭据只释放到 `https://api.deepseek.com` 官方域名；自定义或第三方 API 地址不会套用余额接口能力。
- Host 通过官方余额接口查询 API 余额；设置页按币种展示总额、赠金/充值构成、可用状态和更新时间，不合并币种、不做费用估算。
- 余额状态覆盖加载中、未配置 API Key、凭据无效、DSH 凭据不可用、网络或服务端失败和响应格式错误；失败时不显示为 0，也不回退到账号余额，并提供可键盘触发的重试。
- 设置页按 `workspaceRegistry` 顺序展示全部工作区，每行显示名称与累计 Token；同名工作区分别成行，
  必要时显示主目录加以区分，无工作区时显示空状态。
- 工作区累计 Token 只汇总工作区登记且仍存在的成员会话，按各会话自身产生的 `tokenUsage` 四项之和累计；
  归档、隐藏会话继续计入，未归属、已删除会话和 Fork 继承的历史不计入；无已记录用量显示 `0`，
  单个工作区读取失败时该行显示“暂不可用”，不展示不完整总数；余额失败不影响工作区列表，
  工作区汇总失败也不影响余额。
- 打开设置页时并行读取余额与工作区用量；页面提供“刷新”操作，同时重新读取余额并重算工作区用量，
  刷新期间保留最近一次成功快照并显示加载状态，失败时保留旧快照并显示错误与重试入口；首版不做后台轮询。
- 只读与安全：两个 Host 路由声明为认证必需且只提供只读 GET；API Key 只在 Host 解析并用于官方余额请求，
  不进入客户端、日志或错误消息；插件不修改工作区、会话和凭据，不新增独立账本或持久化用量数据。

## 安装与使用

要求 DeepSeek Harness 0.4.0-rc.2。

在 DSH 的 **插件** 页面选择添加本地插件并指向本目录；安装并启用后，打开 **设置 → API 余额与用量**。

## 开发与验证

```sh
npm test
node --check client.js
node --check index.js
node --check host/deepseek-credential.js
node --check host/workspace-usage.js
```

插件结构：

- `index.js`：Host 入口，提供 `balanceUsage` Host 服务（余额、工作区用量与脱敏凭据状态）。
- `host/deepseek-credential.js`：通过 `ctx.deepseekAuth` 解析官方 API Key，固定请求官方余额接口域名。
- `host/deepseek-balance.js`：请求并校验官方余额响应，提供受保护的 Host API 路由。
- `host/workspace-usage.js`：读取工作区注册表与 `tokenUsage` 投影，汇总工作区累计 Token，提供 Host API 路由。
- `client.js`：Client 入口，注册 `settings.section` 与 `settings.section.icon`，通过宿主主题 token 与中英文文案
  加载并展示多币种余额和工作区列表，提供键盘可达的刷新与重试。
- `cordis.patch.yml`：Bundle 补丁，插入 `balance-usage` 插件行。
- `icon.svg`、`locale/*.json`：插件管理器展示资源。
- `test/client.test.cjs`、`test/credential.test.mjs`、`test/balance.test.mjs`、`test/workspace.test.mjs`：
  入口注册、渲染、主题与无障碍、凭据解析、余额查询与工作区汇总的单元测试。
