# MOSS Public Pricing & Models MCP (`moss-pricing-mcp`)

[![License: Banthropic 1.0](https://img.shields.io/badge/license-Banthropic%201.0-blue.svg)](LICENSE)

极轻量、**零凭据、零运行时依赖**的纯公开只读 MCP（Model Context Protocol）服务。通过 `stdio` 直连 [MOSS](https://www.moss.online) 匿名公开接口，帮助开发者与 AI 客户端实时查询在线模型、精确单价、费用试算比价与公开服务状态，**无需任何 API Key**。

- **官网与领取 API Key**：<https://www.moss.online>
- **开发者文档**：<https://www.moss.online/docs>
- **公开数据源**：`/v1/models` · `/v1/pricing` · `/v1/plans` · `/status`
- **隐私与条款**：<https://www.moss.online/privacy> · <https://www.moss.online/terms>

> **English documentation**: See [README_EN.md](README_EN.md).

## 安全边界

- **无需 API Key**：只发起匿名只读 HTTPS `GET` 请求，不产生推理调用、不读写本地敏感文件、不含任何凭据。
- **零外部依赖**：纯 Node.js ESM（`>=18.18.0`），无 `node_modules` 供应链负担，启动即用。
- **短缓存与兜底**：内置内存 TTL 缓存（状态 30s、模型/价目 60s、套餐 300s）与 10s 请求超时；上游瞬时失败时自动回退旧缓存并附 `stale: true`。
- **脱敏输出**：对 `/status` 与 `/v1/plans` 做字段白名单裁剪，仅暴露公开健康汇总与套餐规格。

## 提供的 4 个只读工具

| 工具名 | 功能说明 |
| --- | --- |
| `list_models` | 按厂商（`vendor`）、关键词（`query`）、能力标签（`capability`：`text`/`image`/`video`/`audio`/`file`/`tools`/`cache`）、健康状态与最少健康路数筛选实时在线模型 |
| `get_model_pricing` | 批量查询指定模型（1–50 个）的常规输入、缓存命中输入、输出单价（CNY 实付及按实时汇率估算 USD）、上下文窗口、长上下文阶梯价与促销到期信息 |
| `estimate_cost` | 精确试算单次请求成本并按总价升序比价；严格区分普通输入（`input_tokens - cached_input_tokens`）与缓存命中输入，**绝不重复计费**；若模型不支持缓存自动按常规价计费并提示；若触发 `whole_request` 长上下文阶梯自动切换阶梯单价 |
| `get_plans_and_status` | 返回公开服务健康汇总、套餐价格与额度规则、不自动续费合约说明、新用户邮箱验证领免费体验额与公开文档链接 |

## 客户端配置示例（stdio）

发布至 npm 后，可直接免安装通过 `npx` 启动（无需 `env`）：

```json
{
  "mcpServers": {
    "moss-pricing": {
      "command": "npx",
      "args": ["-y", "moss-pricing-mcp"]
    }
  }
}
```

本地源码直接启动：

```json
{
  "mcpServers": {
    "moss-pricing": {
      "command": "node",
      "args": ["/path/to/moss-pricing-mcp/bin/moss-pricing-mcp.mjs"]
    }
  }
}
```

## 本地校验

```bash
npm test
npm run test:live
```

## 开源许可

[Banthropic 1.0](LICENSE)
