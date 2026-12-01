# 阶段 2：Auth + 组织最小样板（一页设计）

状态：P2-0 已获用户确认；P2-1 于 2026-11-21 按本设计实施，交付状态见
[`HANDOFF.md`](../../HANDOFF.md) 与[摩擦清单](2026-11-21-platform-assembly-friction.md)。本设计不授权阶段 3。
依据：[路线图阶段 2](2026-11-11-platform-roadmap.md#阶段-2第二个产品的最小样板)、
[现行架构合同](../platform-architecture.md)、[任务卡](../../TODO.md#下一步开发计划供执行-harness-按卡推进)。
主仓为 `sunpcm/biubiuniu`，基线 `a1f04f9`；来源框架仓和其他 checkout 不在写集。

## 边界与装配

选择 `fixtures/sample-auth-app`，`package.json` 声明 `"private": true`，不加入发布 allowlist。
它是从零编写的最小 Next 应用，只含配置、装配、注册/登录/会话/组织界面、迁移 CLI、启动 gate 和用例；
不复制任何 `apps/web` 文件，不引用 `@/` 指向参考应用，不用跨包相对路径、源码 alias、手工 symlink
或 `NODE_PATH`。现有 `fixtures/*` workspace 声明可复用，但**验收在 workspace 外的新消费者目录运行**。

| 边界          | 公开入口与装配决定                                                                                                                                                                                                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth 服务端   | `@sunpcm/niu-auth` 的 `createAuth`、`createStaticBillingPort({ seats: 5 })`；只启用 `emailOTP` 和 `organization`，不接 Commerce、Nano、支付、社交登录或真实邮件。                                                                                                                                          |
| 注册与登录    | 采用包现有 OTP 首次登录创建用户、后续 OTP 登录；不设计未暴露的密码注册工厂。`mail.sendVerificationOtp` 和组织必需的 `sendOrganizationInvitation` 使用合成收件箱，仅测试进程内存或父子进程 IPC 可读，不增设公开 OTP 查询路由。                                                                              |
| PG 与席位     | `@sunpcm/niu-db` 的 `createDatabase`，`@sunpcm/niu-persistence-pg/schema/auth` 的显式 schema，`better-auth/adapters/drizzle` 的 `drizzleAdapter`；`/auth` 的 `createAuthPolicyStore` + `createStaticAuthPgBillingQueries({ seats: 5 })`。预检和事务内席位查询必须同值，不能把 `billingQueries` 设为 null。 |
| Next 与客户端 | `@sunpcm/niu-next` 的 `toNextJsHandler`、`createNextAuthPlugins`（cookie 插件最后）、`createNextRequestSignal`、`createNextServerGuards`；`@sunpcm/niu-auth/client` 的客户端工厂，服务端与客户端能力一致。只用原生 HTML/最少 React 界面，不引入参考应用 UI/管理后台。                                      |
| 生命周期      | 应用显式注入配置、合成 secret、signup guard、`redis: null`，无 reward/attribution/真实 provider。统一保存并关闭本应用 DB handle；迁移、兼容检查各自关闭连接；退出停止接纳并关闭本进程资源，不提前抽象平台容器。                                                                                            |

Origin、`site.url`、`baseURL`、trusted origins 和 HTTP 请求保持同一回环 origin；不关闭 Origin/会话/成员
验证。`getFreshSession` 与 workspace guard 使用 fresh 封禁/成员状态，客户端 active organization 不能
当授权依据。应用层不改任何现行数据合同，`PRODUCT_ID` 仍为 `"BiuBiuNiu"`。

## tarball 消费与依赖边界

P2-1 先在固定 HEAD 构建发布包，按 `release/packages.json` 记录 name/version、tarball SHA256、
exports 与完整内部依赖闭包。每包执行 `pnpm --filter <包名> pack --pack-destination <本轮临时目录>`，
不修改压缩包或 packed manifest。新消费者将直接依赖写成 `file:<本地 .tgz>`，并以消费者自己的
`pnpm.overrides` 把**所有传递 `@sunpcm/niu-*`** 锁到本轮对应 tarball，防止偷偷从 registry 补包。
第三方 peer 使用当前 lock 中的精确版本（Better Auth `1.4.7`、Next `16.3.3`、Drizzle/React 等），从已
预热的本地 store 执行 `pnpm install --ignore-workspace --offline`；预热须包含该 registry 的 metadata
与内容缓存，现有 node_modules 不作替代，缺任一缓存即停，不在线补齐。

公开入口在消费者中做 import/typecheck 与行为验证，并检查 `import.meta.resolve`/realpath 全部落在
消费者安装树内；未导出的 `/src/*`、`/dist/*` 深路径必须被 exports 拒绝。不得借用仓库根 node_modules
或 workspace 源码解析。当前 `persistence-pg` 强依赖 Commerce/Nano/Contracts，因此 **auth profile
只裁剪数据库，不裁剪 npm 安装图**；如安装闭包包含它们或 SDK，照实计入摩擦，P2-1 不顺手改 peer。
现有 [release gate](../../scripts/release/lib/promote.mjs) 已有 `auth` profile ID，接入本样板的新实测证据并
绑定 HEAD/tarball hash，不能只重复登记 ID；不执行真实 registry 发布或提升。

## 合成 PG16 与只读启动 gate

仅使用本轮新建、监听 `127.0.0.1` 的 PG16，独占合成数据库/角色和随机端口；不复用历史 14 库或 `_n2`
存量库。宿主显式注入连接和预期库名/角色/端口，不加载真实 `.env`。迁移前校验 URL 为回环和分配端口，
查询 `current_database()`、`current_user()`、`server_version_num` 确认身份与 major 16；不符立即停止。

迁移 CLI 只从 `@sunpcm/niu-persistence-pg/migrations` 调用
`runMigrations({ url, profile: "auth", guard, verifySchema: true })`，首次 applied 为 `["auth"]`，
再次只 skipped，保留 `_niu_migration_journal` / `_niu_migration_profile`；无 payments/credits/nano/CMS
业务表。CLI 与运行服务分离，服务启动不得自动迁移。

Node 服务入口在 Auth 初始化和接受业务请求前 await 同入口的
`checkProfileCompatibility({ url, profile: "auth", guard, supportedContractVersions: [1],
requireProfileActivation: true, verifySchema: true })`；不兼容安全报错并 exit 1，finally 清理连接，
不执行 DDL/DML。Next `instrumentation.register` 跳过 build/export、仅 Node 执行，不新增 edge Auth。
Next 可能先 bind/打印 Ready，**验收以实际 HTTP readiness、进程退出和资源关闭为准**，不能用 Ready 日志
作为通过证据；gate 成功前不提供数据库业务能力。

## 验收、停止与回退

P2-1 先建立失败用例，再实施；至少交付以下实测，零 skip：

1. workspace 外离线 tarball 安装、公开 exports 正向/私有深路径负向、真实路径及 peer 闭包核对；
   新样板无 `apps/web` 复制文件或越界 import，manifest 为 private，打包前后冻结资产 hash 一致。
2. PG16 新空库 `auth` 迁移、二次幂等、错误库/角色/端口拒绝且无写入；确认只有 auth 业务表及两张账本。
3. 兼容库真实启动并返回成功 readiness；分别缺 auth 表、缺 profile 激活、checksum/合同版本不兼容时
   exit 1。失败前后结构、数据和账本快照相同，连接关闭，不能只测 mock 或日志。
4. 合成 A 首次 OTP 注册、退出、再次 OTP 登录、会话读取/退出失效，错误/过期 OTP、错误 Origin 被拒绝。
5. 创建组织 O1/O2、列出并切换 active organization、回到个人；独立 B 会话与非成员跨组织拒绝，移除
   live member 后旧会话不能继续获 workspace 权限。固定 5 席的预检/并发补偿边界至少有定向验证。
6. 样板 build/typecheck、根 `check:boundaries`、`typecheck`、`lint`、`test:routing`、离线
   `test:engineering` 和 `test:pg:local`；保留当前既有 lint warning 口径，不把 skip 写为通过。
   按本轮 tarball/HEAD 绑定 `auth` gate 证据并输出排序后的摩擦清单，停在独立 Review。

遇到必须复制参考应用、缺公开 exports、需变更包 API/冻结迁移/PG16 接管合同、需真实凭据/registry/
外部调用、需绕过身份/Origin 检查，或需扩展到积分/Nano/阶段 3 时，记录阻塞与最小后续卡，停止越界部分。
P2-1 编码门禁“本设计获用户确认”已满足；P2-0 设计轮未执行运行验收，P2-1 结果以交付记录为准。

回退：保存开工 WIP 和本轮变更清单，停止本轮进程，按备份还原本轮文件；临时消费者和合成库仅在
核对本轮 owner marker、路径、库/角色/端口后清理。无 down migration，不删旧 `_n2`、不恢复旧 DDL 入口、
不触及参考应用数据库。所有冻结 SQL/module/meta/`legacy-reference` 与 PG16 接管合同保持原字节；
存量接管运维必须停用旧 DDL；扣退费与任务状态同事务的现行合同保持不变。

## 《平台装配摩擦清单》模板

| ID / 优先级    | 触发步骤与复现命令      | HEAD / tarball hash / 证据 | 期望与实际、是否阻塞     | 根因边界与重复装配成本 | 最小改法 / 拟改文件 | 回退与验收 / 后续卡   |
| -------------- | ----------------------- | -------------------------- | ------------------------ | ---------------------- | ------------------- | --------------------- |
| F-001 / 待实测 | 例如 auth-only 离线安装 | 待 P2-1 填写               | 安装闭包与表闭包分开记录 | 不预判源码缺陷         | 先记录，不现场重构  | 用户确认后拆阶段 3 卡 |

按阻塞装配/安全正确性优先，其次重复装配成本、安装体积与体验排序；每条区分观察事实与推测。
Nano 运行时、统一装配容器、可选 peer 均由清单驱动下一阶段，不把本设计当作其实施授权。
