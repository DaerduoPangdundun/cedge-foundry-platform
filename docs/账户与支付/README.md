# 账户与支付接入调研

本文记录 Foundry Platform CN 在账户登录、第三方身份、订阅计费和支付通道上的接入判断。目标是先把国内可用路径跑通，同时保留海外商业化能力。

## 当前结论

- 国内主登录不建议依赖 Google。Google OAuth 本身免费，但大陆用户访问 Google 登录链路不稳定，适合作为海外或备用入口。
- 微信登录适合作为国内主登录入口，但它不是标准 OIDC，需要单独实现微信 OAuth2 登录分支。
- Stripe 适合海外主体或跨境收款；大陆本地主体不应默认按 Stripe 直开账户设计。
- 国内支付应预留微信支付、支付宝或聚合支付通道，订阅与权益系统要与具体支付渠道解耦。

## 账户登录路线

### 现有能力

当前账户系统已经具备本地账号、外部身份源、会话、外部身份绑定和订阅状态能力。Google 登录已经按 OIDC 方式接入到外部身份源模型：

- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `GOOGLE_OAUTH_ALLOWED_DOMAINS`

对应说明见 `docs/external-services-setup.md` 的 Google OIDC 章节。

### Google 登录判断

Google OAuth Client 本身不收费。只做登录时使用 `openid email profile` 即可，不需要读取 Gmail、Drive、Calendar 等敏感数据。

风险点：

- 大陆用户可能无法稳定打开 `accounts.google.com`、`oauth2.googleapis.com` 等 OAuth 链路。
- Google 登录按钮只能作为海外或备用入口，不应作为国内默认入口。
- 简体中文语言切换只影响授权页展示语言，不能解决访问可用性问题。

### 微信登录判断

PC 网站的微信登录应走微信开放平台「网站应用」扫码登录。官方流程是 OAuth2 authorization code 模式：

1. 在微信开放平台注册开发者账号。
2. 创建并审核通过网站应用。
3. 获得 `AppID` 和 `AppSecret`。
4. 配置授权回调域名。
5. 浏览器跳转到 `https://open.weixin.qq.com/connect/qrconnect`。
6. 用户扫码确认后，微信回调平台后端并带回 `code` 和 `state`。
7. 后端用 `code + AppSecret` 请求 `https://api.weixin.qq.com/sns/oauth2/access_token`。
8. 后端拿到 `openid`、可用时拿到 `unionid`，再映射或创建平台用户。

微信扫码登录的 scope 为：

```text
snsapi_login
```

微信登录启动 URL 形态：

```text
https://open.weixin.qq.com/connect/qrconnect?appid=APPID&redirect_uri=REDIRECT_URI&response_type=code&scope=snsapi_login&state=STATE#wechat_redirect
```

回调后端需要校验：

- `state` 必须和服务端保存的一次性登录状态匹配，防止 CSRF。
- `code` 只能使用一次，失败后必须重新发起登录。
- `AppSecret`、`access_token`、`refresh_token` 只能保存在后端，不能暴露给前端。
- 优先使用 `unionid` 做跨应用稳定身份；没有 `unionid` 时使用当前网站应用下的 `openid`。

### 微信登录需要的账号与资料

- 微信开放平台账号。
- 企业或主体认证，个人开发者通常不适合作为正式网站应用主体。
- 已审核通过的网站应用。
- 可访问的 HTTPS 业务域名。
- 授权回调域名，微信后台填写域名，不是完整 URL。
- 后端回调地址，例如：

```text
https://api.example.com/api/auth/wechat/callback
```

本地开发可以先完成代码和模拟测试，真实扫码联调通常需要线上域名和微信后台审核通过。

## 数据库设计注意事项

微信接入后不要把第三方身份直接等同于邮箱账号。建议沿用现有外部身份模型，但补充微信身份协议：

- `sourceId`: `wechat`
- `realmId`: `wechat`
- `subject`: 优先 `unionid`，否则 `openid`
- `issuer`: `https://open.weixin.qq.com`
- `email`: 微信登录一般拿不到可靠邮箱，不要用邮箱自动合并账号。

账号合并策略应保守：

- 如果微信身份第一次出现，按配置决定是否即时创建用户。
- 如果已有本地账号同名或同手机号，不自动合并。
- 后续可以做“登录后绑定微信”，由已登录用户主动绑定。
- 管理员可在后台人工处理异常绑定和解绑。

建议新增或扩展的概念：

- 外部登录协议增加 `wechat`。
- 身份源类型增加 `wechat`，或在现有外部身份源 metadata 中表达微信协议。
- 登录 state 表或临时缓存保存 `state`、`returnTo`、过期时间、nonce。
- 外部身份唯一约束继续按 `(sourceId, subject)` 控制，避免一个微信身份绑定多个平台用户。

## 支付与订阅路线

### 现有能力

当前订阅和计费层已经有 Stripe 接入准备：

- 订阅套餐目录。
- Checkout intent。
- 手动激活。
- Stripe webhook。
- 订阅状态持久化表。

对应说明见 `docs/external-services-setup.md` 的 Stripe Billing 章节。

### Stripe 判断

Stripe 官方全球可用性列表面向支持国家和地区的商户开户；其中国跨境说明也明确支付相关服务由中国大陆以外的 Stripe 海外实体提供，并非在中国大陆提供支付服务。

因此：

- 如果有香港、新加坡、美国等支持地区主体，可以继续推进 Stripe。
- 如果只有大陆主体，不应把 Stripe 作为默认正式支付通道。
- Stripe 可保留为海外客户和跨境商业化通道。

### 国内支付建议

国内正式支付建议优先考虑：

- 微信支付：适合微信生态、扫码和 H5 支付。
- 支付宝：适合网页和企业客户付款。
- 聚合支付：适合先快速覆盖微信、支付宝、对公转账等多通道。
- 企业客户：可先支持线下合同、银行转账、管理员手动开通订阅。

订阅权益层必须和支付通道分离：

- 支付通道只负责创建订单、收款、回调和退款状态。
- 订阅系统负责套餐、席位、额度、到期时间、权益开关。
- Webhook 或支付回调只触发订阅状态机，不直接散落修改业务权限。

## 推荐推进顺序

1. 保留账号密码登录作为兜底。
2. 接微信扫码登录，作为国内主登录。
3. 保留 Google 登录，作为海外或备用登录。
4. 订阅系统继续用现有套餐和权益模型。
5. 支付先保留 Stripe 海外通道，同时设计国内支付 provider 接口。
6. 国内上线前优先打通微信支付或聚合支付。

## 本仓库实现清单

### 微信登录

- 共享类型增加 `wechat` 外部登录协议。
- 后端增加 `/api/auth/wechat/start` 和 `/api/auth/wechat/callback`。
- 后端增加微信 token exchange client。
- 增加 `WECHAT_OAUTH_APP_ID`、`WECHAT_OAUTH_APP_SECRET`、`WECHAT_OAUTH_CALLBACK_ORIGIN` 环境变量。
- 前端登录页增加“使用微信注册/登录”按钮。
- 外部身份绑定使用 `unionid` 或 `openid`，不按邮箱自动合并。
- 增加单元测试覆盖 state 校验、token exchange、首次登录创建用户、重复微信身份登录。

### 支付

- 抽象 billing provider：`stripe`、`wechat_pay`、`alipay`、`manual`。
- 国内通道先实现订单创建、回调验签、订阅激活和退款/关闭状态同步。
- 企业线下付款保留管理员手动激活路径。
- 前端价格页根据 provider readiness 显示可用支付按钮。

## 参考资料

- Google OAuth 2.0 文档：https://developers.google.com/identity/protocols/oauth2
- Google Web Server OAuth 文档：https://developers.google.com/identity/protocols/oauth2/web-server
- 微信开放平台网站应用微信登录文档：https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html
- Stripe 全球可用性：https://stripe.com/global
- Stripe 中国跨境支付说明：https://stripe.com/lp/china-cross-border
