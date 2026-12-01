# 平台装配摩擦清单（P2-1，2026-11-21）

范围：`sunpcm/biubiuniu`，固定 HEAD `a1f04f9`，已确认的
[P2-0 设计](2026-11-18-platform-phase2-design.md)。第二个消费者位于
[`fixtures/sample-auth-app`](../../fixtures/sample-auth-app/README.md)，只接 Auth + 组织、`auth` profile、
静态 5 席。本页保留阶段 2 的实施发现与后续处置；阶段 3 r1 已获用户确认，本页不是独立 Review 结论。

2026-11-21 范围修订：用户明确 Nano 仅为此前的生图测试，可不加入主功能。F-03 保留为可选示例
将来插件化的候选，不再属于必做/阶段出口；当前顺序以
[组件/插件装配 r1 设计](2026-11-21-platform-phase3-design-r1.md) 为准。

## 按优先级排序

| ID / 优先级             | 已观察事实与证据位置                                                                                                                                                                | 被迫理解/重复的逻辑及影响                                                                                                                                                                                | 后续最小卡与验收                                                                                                                                                                                | 回退                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| F-01 / P1               | Auth-only 消费者安装了 `niu-commerce`、`niu-feature-nano`；PG package.json 的强 dependencies 直接决定七包闭包。迁移后没有支付/积分/Nano/CMS 表。                                    | 只选 `auth` profile 不会裁剪 npm 安装图。Commerce/Nano 对本样板能力多余；Contracts 是基础合同包，不能与它们一并盲删。                                                                                    | S3-1：按公开子入口把 PG 的内部能力依赖改为可选 peer；Auth-only tarball 安装仅保留必需依赖，同时全能力消费者继续通过。以安装树、imports/types 和 PG 行为证明，不能只改 package.json。            | 回退同批包版本和 manifest，不改数据库。                      |
| F-02 / P1               | 样板重新写了 `platform.ts`、`gate.mjs`、`server.mjs`；参考应用仍有 composition/auth/db/commerce/nano 和独立 close/bootstrap。                                                       | 消费者需自己配对 Auth billing 与 PG billingQueries 的席位、adapter/schema、cookie 插件顺序、fresh guards、启动检查与关闭；这些通用接线不是产品界面或产品表。当前公开入口可装配，但仍要了解多个生命周期。 | S3-2：以参考应用与本样板两个实用例设计可选能力装配容器，统一 init/close 和失败清理。静态席位只传一份配置，隔离 Auth-only 与完整能力；先出设计再实施。                                           | 保留现有手写装配作为对照，切回原装配；不回滚 schema。        |
| F-03 / P1（有前置条件） | `NanoCoordinator` 定义于 PG adapter；应用的 runtime/dispatch/bootstrap 直接依赖它，派发、sweeper 和停机仍在应用内。                                                                 | 第二个产品若接 Nano，现行发布入口不足以提供这些运行时，仍有复制风险。本轮仅源码核对，未在 Auth-only 样板伪造 Nano 验收。                                                                                 | S3-3a：端口归 `feature-nano`；S3-3b：再下沉运行时子入口并让参考应用使用它；S3-3c：经新增范围确认后给样板增加 Nano，证明只有配置/路由/界面。保持 CAS/claim、unknown 不重发、扣退费与状态同事务。 | 回到已验参考应用运行时，保持账本单一事务语义；冻结迁移不动。 |
| F-04 / P2               | README 描述 ports，但从零装配仍需读 factory/types、organization、PG auth adapter、Next adapter、migration runner/guards 才能确认组合及失败语义。                                    | 缺少一份覆盖注册到组织切换、启动失败与 shutdown 的最小发布物消费者。阅读源码不等于复制源码；本样板补上可运行消费者，并保留所读来源。                                                                     | S3-4：从本样板提炼短装配指南与公开配置合同，编译公开 exports 示例；补 missing/wrong ports 和生命周期反例，不复制大段实现到文档。                                                                | 独立文档/示例可回退，不影响包行为。                          |
| F-05 / P2               | 原离线 engineering 依赖 registry metadata；已有 node_modules、甚至有内容 store 时，新 tarball 的传递依赖仍触发离线解析失败。实际安装记录指向全局 store，工作区另一个 store 不完整。 | 离线可复现需要 integrity/依赖快照与内容缓存同时存在。运行命令不能把“安装过”当作离线证明。                                                                                                                | 本轮限于验收工具解决：真实 tarball + 根锁快照生成显式消费者锁，检查 peer 后冻结离线安装，缺内容仍失败。复用到 engineering；不放宽 tarball 内容/导出/真实格式化断言。                            | 撤销消费者锁工具及离线接线即可，线上不受影响。               |
| F-06 / P2               | 包内迁移幂等时可输出 PostgreSQL NOTICE；Next 默认 Ready/bind 日志也不等于应用 gate 成功。                                                                                           | 只靠 stdout JSON.parse 或 Ready 文本会误判；消费者还要管理安全失败、HTTP readiness、连接与进程关闭。                                                                                                     | 样板用独立结果行、真实 HTTP/exit/snapshot 断言，公共 Next custom server 在 bind 前检查。容器设计须明确这些语义；暂不改变已有 runner API。                                                       | 回退样板接线，保留兼容检查合同，不启用旧 DDL 入口。          |

“P1”表示阻碍平台长期独立装配的结构性成本，不表示本轮引入了新的安全故障。没有证据支持的猜测不列为已确认 bug。

## 阶段 2 为完成装配实际阅读的实现

- Auth：`packages/auth/src/factory.ts` / `types.ts` / `organization.ts` / `policy-store.ts` / `guards.ts`
  / `client.ts`：核对能力必需端口、OTP 创建用户、静态 billing、席位补偿与 fresh 会话/成员规则。
- PG：`packages/persistence-pg/src/auth/index.ts`、`schema/auth.ts`、`migrations/runner.ts`、`types.ts`
  / `profiles.ts`：确认需要配对 `createStaticAuthPgBillingQueries`，以及 auth-only、guard、activation、
  supported version、只读检查/连接关闭的实际合同。
- Next/DB：`packages/next/src/index.ts` / `client.ts`、`packages/db/src/factory.ts` / `config.ts`：确认
  cookie 插件最后、请求上下文与 close 的归属。这些都通过发布 exports 消费，不按源码路径导入。
- 原应用仅做归属/残留逻辑核对：`apps/web/src/composition/*.ts`、`lib/nano/runtime.ts`、`dispatch.ts`、
  `bootstrap.ts`；没有从它们复制文件。Nano 的端口定义还核对了 `packages/persistence-pg/src/nano/index.ts`。

## 阶段 2 核对时仍留在参考应用里的逻辑

| 位置                                                                | 当前归属判断                                                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `apps/web/src/composition/auth.ts` / `db.ts`                        | 产品环境/邮件/signup policy 保持应用拥有；通用 Auth/PG/Next 端口装配与生命周期值得由两个消费者提取。    |
| `apps/web/src/composition/commerce.ts` / `nano.ts`                  | catalog、产品 ID、成本与 provider 配置属于产品；重复的能力实例接线和关闭交给容器设计。                  |
| `apps/web/src/lib/nano/runtime.ts` / `dispatch.ts` / `bootstrap.ts` | 派发、sweep、unknown 收尾、定时器与停止领取具有复用价值；先修端口方向，再发布子入口，应用接管进程信号。 |
| 页面、CMS、反馈、翻译、邮件文案、统计和外部服务配置                 | 保持产品拥有；本轮不把它们抽象成平台接口，也不复制进样板。                                              |

## 阶段 2 依赖与证据口径

消费者直接依赖四个平台包及 Next/React/Better Auth/Drizzle/Postgres；七包内部闭包中的 Commerce/Nano
是可选 peer 改造的明确对象。UI、Utils、Prettier config 虽为完整 release manifest 打包，但不安装进
本样板。TypeScript/ESLint 属于开发验收依赖，不算线上能力依赖。

根锁中的 Drizzle/Better Auth 等 registry peer context 会带入可选驱动；依赖清单须区分“平台强依赖”与
“复用既有 registry peer context”，不能把安装树中的每个多余 SDK 都归罪于平台。精确列表以证据中的
`dependency-inventory.json` 和消费者 `pnpm-lock.yaml` 为准，不把锁里未安装的所有 snapshot 当安装体积。

可复现入口：`pnpm --filter @niu/sample-auth-app verify`。每轮证据目录包含 release manifest 与 hash、
tarball/payload hash、安装/exports/build/typecheck/lint/HTTP TAP、启动失败快照断言和清理记录。
`auth-evidence.json` 只表示现有 `auth` profile 的一个真实消费者检查，不提升为完整 release gate 或对外发布。
本轮正式检查数字与停止点记录在 [`HANDOFF.md`](../../HANDOFF.md)，失败尝试同样保留在本机临时证据中。

阶段 3 当前建议顺序：**S3-1 可选 peer → S3-2 通用 host 与双消费者装配 → S3-3 无外部依赖的新插件示例**；
S3-4 文档随卡更新。F-03/Nano 下沉与 Nano 样板移入可选后续，不作为平台主线完成门槛。
本清单不自动授权任何阶段 3 编码，也不涉及真实 registry、provider、SSO、存量数据或生产部署。

## 阶段 3 r1 处置与剩余优先级（2026-11-21）

| 优先级                | 原摩擦/当前事实                                                    | 已实施处置或下一步                                                                                                                            |
| --------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 已处置，待独立 Review | F-01：PG 强带 Commerce/Nano                                        | 改为 optional peers；Auth-only 六包闭包、公开导入与缺所选 Auth peer 反例独立验证。Contracts 保留。                                            |
| 已处置，待独立 Review | F-02/F-04：通用接线和关闭需读源码                                  | 新零依赖 runtime、PG 公共工厂，参考应用/样板复用；seats 单值配对；README 与真实 tarball 示例覆盖类型、失败和生命周期。                        |
| P1 后续兼容工作       | 第三方 Better Auth/Drizzle 的整树严格声明有 Bun/Gel/其他诊断       | 平台声明以 skipLibCheck:false 单列检查，完整原始第三方诊断留存；另开依赖兼容卡再评估裁剪 peer context/受维护版本，不安装 Commerce/Nano 掩盖。 |
| P2 按需               | F-05：冻结离线依赖快照仍复用旧 registry peer context，多带可选驱动 | 验收工具已真实 tarball+冻结安装；精简第三方 peer context 与整体依赖升级分卡，禁止改坏 reviewed lock 或伪造缓存。                              |
| P2 产品拥有           | F-06：gate/HTTP/信号归属                                           | 样板保持 bind 前只读 gate、真实 HTTP 及退出断言；runtime 不注册信号、不自动 DDL。通用 host 不代表生产所有入口已 host 化。                     |
| 可选，非平台出口      | F-03：Nano runtime/coordinator 仍在应用/PG                         | 保持现有回归；仅正式选择该插件后再拆端口与运行时，不新增生图主功能。                                                                          |

本轮为核对兼容性仍阅读 Auth 原配置校验、DB handle 类型、PG Auth/schema 与发布工具；
对外消费者只用公开 exports。新增 assertAuthConfiguration 复用已有规则，避免把配置校验复制进 PG。
参考应用仍拥有环境、邮件、reward/signup/Redis、计费 catalog、路由/UI、信号与业务运行时；
公用 adapter/schema/DB ownership/静态席位配对已下沉。没有复制 apps/web 文件。
文本插件样板只依赖 runtime，选中/未选的安装、模块加载、真实路由和内存释放分开验收。
当前没有真实发布、外部调用或任意第三方插件兼容承诺；本轮数字与证据见 HANDOFF 最新记录。
