# MCP 外部访问与认证边界

MCP endpoint 的 URL 只负责定位协议入口和项目作用域，不承担权限本身。

```text
POST /api/mcp/rpc?projectId=<projectId>
Authorization: Bearer <api-key>
Content-Type: application/json
```

复杂产品里的长 URL 通常包含租户、项目、资源、版本和应用路由信息。它可以帮助服务端定位资源，但不能替代认证和授权。本平台的外部 MCP 访问按下面的分层处理：

1. **URL scope**
   - `projectId`、`resourceId`、`resourceType` 只描述请求想访问哪个项目或资源。
   - MCP route 会通过 `requireRouteProjectAccess(..., mode: "read")` 检查项目访问。

2. **Credential**
   - 浏览器内访问继续使用 `platform_session` cookie。
   - 外部客户端可以使用 `Authorization: Bearer <token>`。
   - 也兼容 `X-Platform-API-Key` 和 `X-API-Key`。

3. **Identity mapping**
   - API key 不直接赋权。
   - API key 存在 `platform_auth_api_keys` 表，只保存 hash、前缀、状态、过期时间和最后使用时间。
   - 每个 key 归属于一个 `platform_auth_service_accounts` 服务账号。
   - 权限来自服务账号对应平台用户的角色、组、显式 permissions 和项目成员关系。

4. **Function exposure**
   - Function 是否出现在 MCP `tools/list` 里，由 Function 的 `mcp_server` 发布入口开关决定。
   - 关闭 `mcp_server` 只影响 MCP Server 暴露，不影响 API、Agent 工具、Workshop 等其它发布入口。

## 服务账号和 API key

外部 MCP 客户端不通过环境变量接入。管理员需要在平台设置中创建服务账号，并为服务账号生成 API key：

1. 打开 `用户设置 -> 平台设置 -> 服务账号与 API Keys`。
2. 创建服务账号，并只授予所需角色、用户组和显式 permissions。
3. 在服务账号详情中生成 API key。明文 token 只在创建时返回一次。
4. 把服务账号加入需要访问的项目，赋予 viewer/member/owner 等项目角色。
5. 外部客户端使用 `Authorization: Bearer <token>` 调用 MCP JSON-RPC。

服务账号被关闭、对应平台用户被禁用、API key 被吊销或过期时，Bearer 调用都会被拒绝。

## Smoke Test

浏览器 cookie 登录路径：

```bash
node tools/quality/check_mcp_protocol.mjs --baseUrl=http://127.0.0.1:5174 --projectId=demo-manufacturing-ops
```

外部 Bearer token 路径：

```bash
node tools/quality/check_mcp_protocol.mjs --baseUrl=http://127.0.0.1:5174 --projectId=demo-manufacturing-ops --bearerToken=<api-key>
```

该脚本会调用 `initialize` 和 `tools/list`，并确认默认 MCP 工具列表没有泄漏内部调试工具。
