![Cedge Foundry Platform](../brand/cedge-foundry-platform-card.svg)

<p align="center">
  <a href="https://www.cedge.co">在线快速开始</a> ·
  <a href="../getting-started/README.md">基础教程</a> ·
  <a href="#最快启动完整-docker-环境">Docker 部署</a> ·
  <a href="../deployment/zh-CN/source-deployment.md">源码部署</a> ·
  <a href="#项目结构">项目结构</a> ·
  <a href="#许可证">许可证</a> ·
  <a href="https://www.linkedin.com/company/cedgeco">LinkedIn</a> ·
  <a href="mailto:info@cedge.co">联系我们</a>
</p>

<p align="center"><strong>源码可用</strong> · Docker 优先 · 受治理本体 · AI 运营</p>

<p align="center">
  <a href="../../README.md">English</a> ·
  <strong>简体中文（中国大陆）</strong> ·
  <a href="README.zh-HK.md">繁體中文（香港）</a> ·
  <a href="README.de-DE.md">Deutsch</a> ·
  <a href="README.fr-FR.md">Français</a>
</p>

Cedge Foundry Platform 是一个受治理的数据与运营平台，使用 Node.js、TypeScript、
React、PostgreSQL、Redis、Milvus 和兼容 MapLibre 的服务。浏览器应用与 API
共用同一套身份、租户、本体和存储契约。

此公开版本不包含私有 `client` 目录、客户部署操作手册及私有工程造价测试
数据。

## 平台能力概览

- **本体驱动的运营**——将对象、关系、动作和受治理工作流组织为统一运营层。
- **互联数据底座**——通过受控连接器和明确的回写策略接入并同步企业数据源。
- **生产级 AI**——统一编排智能体、模型、检索、评估、审批和可观测性。
- **统一平台契约**——浏览器、API、自动化以及未来移动端共享身份、租户、授权
  和持久化存储。

## 项目结构

```text
apps/api             API 与生产 Web 服务
apps/foundry-web     React/Vite 浏览器应用
apps/connectors      受治理的连接器运行时
packages             共享契约、SDK 与运行时包
tools                构建、质量、数据库和运维工具
```

## 安装公开版

请按最新版[简体中文安装指南](../deployment/zh-CN/source-deployment.md)部署。指南包括 Docker、源码安装、数据库初始化及首个管理员设置。

## 许可证

Cedge Foundry Platform 按
[Cedge Foundry Platform Modified Apache License 2.0](../../LICENSE) 以源码可用方式
发布。它不是未经修改的 Apache License 2.0，也不是 OSI 批准的开源许可证。

- 集团年合并营收不超过 1000 万美元的个人和组织，可按社区条款使用和修改。
- 超过门槛的组织、多租户平台运营者、白标用户、转售方和托管平台服务商，
  必须取得[商业授权](../legal/COMMERCIAL-LICENSE.md)。
- 社区授权不允许删除或修改 Cedge Logo 和前端版权信息，详见
  [TRADEMARKS.md](../legal/TRADEMARKS.md)。

> [!NOTE]
> 如有商业授权、企业部署、白标使用、商务合作或其他商业需求，请联系
> **[info@cedge.co](mailto:info@cedge.co)**，或通过
> **[CedgeCo LinkedIn](https://www.linkedin.com/company/cedgeco)** 联系我们。

第三方组件仍受各自的许可证和声明约束。
