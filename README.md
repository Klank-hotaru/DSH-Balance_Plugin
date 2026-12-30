# API 余额与用量

DeepSeek Harness 插件：在设置中提供“API 余额与用量”页面入口，并配独立图标。

## 当前范围

本次仅实现 PRD 的 FR-01（设置页入口）：

- 在设置导航新增一个独立的 `settings.section` 页面，标题为“API 余额与用量”。
- 导航使用本插件自己的图标，不替换或接管任何现有设置项。
- 支持中英文文案与明暗主题；页面正文明确说明数据尚未接入，不展示虚假数值。
- 余额查询、工作区汇总等能力尚未接入，见 `PRD.md` 的 FR-02 至 FR-10。

## 安装与使用

要求 DeepSeek Harness 0.4.0-rc.2。

在 DSH 的 **插件** 页面选择添加本地插件并指向本目录；安装并启用后，打开 **设置 → API 余额与用量**。

## 开发与验证

```sh
npm test
node --check client.js
node --check index.js
```

插件结构：

- `index.js`：Host 入口，当前不注册服务。
- `client.js`：Client 入口，注册 `settings.section` 与 `settings.section.icon`。
- `cordis.patch.yml`：Bundle 补丁，插入 `balance-usage` 插件行。
- `icon.svg`、`locale/*.json`：插件管理器展示资源。
- `test/client.test.cjs`：入口注册与渲染的单元测试。
