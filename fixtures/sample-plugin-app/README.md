# 私有可选插件样板

本页只维护接口/使用说明；功能定义、架构与进度分别见 [README 统一导航](../../README.md)，不在这里维护验收结论。

这是普通 Node 产品，演示确定性文本转换与有界历史缓存。应用、插件、模板均为 private；插件不进入
平台发布 allowlist。所有源码从零编写，不复制 `apps/web`，不连接 DB/AI/支付。

```bash
pnpm --filter @niu/sample-plugin-app verify
```

前置 Node 24.15.0、pnpm 10.26.0、根冻结安装与完整现有 pnpm store。验证器将 runtime 和私有插件
分别 `pnpm pack`，在 workspace 外建立 disabled/enabled 两个全新消费者，按根锁完整性快照冻结离线安装。
只安装 runtime、TypeScript 和（选中时）插件，无框架/PG/Auth/Commerce/Nano/SDK。

两个消费者都以 `strict:true`、`skipLibCheck:false` 编译公开 token/服务类型及 `@ts-expect-error`
反例。runtime 入口要求 `definePlugin` 工厂产物；正确异构依赖图、直接对象拒绝、typed token
不变性及 `get` 返回值均有严格类型用例。产品按选择动态导入模块并显式注册；不选择时包不存在、
模块解析失败、加载审计没有插件、
`/text` 返回 404、无插件生命周期。选择时真实回环 HTTP 返回转换结果；有界缓存、stop 拒绝新工作、
close 清空自有内存、并发关闭幂等均断言。路由和 HTTP 服务关闭由应用拥有。

起始日志输出 `/tmp/sample-plugin-*` 证据位置，可用 `SAMPLE_PLUGIN_EVIDENCE_ROOT` 指定现有父目录、
`SAMPLE_PLUGIN_PNPM_STORE_DIR` 指定完整 store。`evidence.json` 记录安装树、实际模块解析、命令和
tarball SHA256，所有 TAP 必须零 skip。本例验证文本插件的公开合同，不承诺任意第三方插件兼容。
未提供热插拔、远程发现或安全隔离；平台 host 仅组合受信代码。
