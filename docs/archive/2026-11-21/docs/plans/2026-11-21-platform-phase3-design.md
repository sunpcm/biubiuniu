# 阶段 3：按真实消费者摩擦下沉能力（P3-0 设计候选）

**已被 [r1：组件与可选插件装配](2026-11-21-platform-phase3-design-r1.md) 取代，未获实施批准。**
用户 2026-11-21 明确 Nano 是可选生图测试环节，核心目标为组件化/插件化。下文保留原草案，
Nano 必做项与固定十包约束不再作为当前计划；待确认的是 r1，不按本初稿编码。

状态：根据用户“先不 Review，继续完成能做的工作”编写；本页待用户确认，确认后按卡实施，独立 Review
按用户指令后置，不把此前 P2-1 自检或 PR #1 APPROVED 当作本轮批准。E3-2 独立推进。
依据：[路线图阶段 3](2026-11-11-platform-roadmap.md#阶段-3把可复用的东西从应用里下沉)、
[装配摩擦清单](2026-11-21-platform-assembly-friction.md)、[现行架构合同](../platform-architecture.md)。
主仓 `sunpcm/biubiuniu`，分支 `codex/nexty-platform-overnight-20261105`；开工 HEAD `a1f04f9`，
P2-1 与文档 WIP 保留，来源框架仓和其他 checkout 只读。不存在本页已经发布的 API。

## 方案与边界

推荐复用十包发布集合：PG 适配包提供新的显式 `/composition` 子入口，纯领域端口与 Nano 运行时归
`feature-nano`；不新增平台大包，不把 composition 聚合进 migration 根入口，不反向引用 `apps/web`。
这样减少一次新包发布/版本闭包维护，代价是 composition 明确面向 Node + PostgreSQL；Next cookie/
request signal、产品 catalog、邮件、provider、环境和进程信号仍由应用注入。未来存在非 PG 的第二种
真实装配，再评估提取独立容器包，本轮不提前抽象。

| 卡 / 顺序 | 改动与公开合同                                                                                                                                                                        | 最小写集                                                                                                                                   | 可证伪验收                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S3-1      | PG 的 Auth/Commerce/Nano 强内部依赖改为显式 optional peer，保留构建 devDependency；Contracts 作为共享 schema 合同先保留。Auth-only 不再安装 Commerce/Nano。                           | `packages/persistence-pg/package.json`、根 lock、包闭包/边界/peer 测试、样板 verifier 的选择规则和依赖断言。                               | workspace 外冻结离线 tarball 安装，Auth profile/公开 types 正常且 Commerce/Nano 未安装；完整能力安装、全树 PG 继续通过。不能靠 NODE_PATH、source alias、skip 或关闭 types 验证掩盖缺 peer。 |
| S3-2a     | 新增 `@sunpcm/niu-persistence-pg/composition`：异步工厂接收显式连接、migration compatibility plan、能力选择和端口，返回所选能力及幂等 `close()`。只读 gate 先于能力启动，不自动迁移。 | PG 新 `src/composition/*`、exports、必要 optional peers/dev deps；只动所需 Auth/DB 装配，相关测试。                                        | 缺配置/peer/不兼容 schema 明确失败；初始化失败关闭已创建资源；两实例/两库隔离；无能力时不导入对应领域/SDK、无隐式计时器/DDL；重复 close 安全。                                              |
| S3-2b     | 参考应用 Auth/DB 与 Auth 样板改走同一 composition 发布子入口；产品配置保留应用拥有。两端不复制彼此文件。                                                                              | `apps/web/src/composition/auth.ts` / `db.ts` 及必要接线、`fixtures/sample-auth-app/template` / verifier、边界与实例测试。                  | 保留样板全部 OTP/Origin/组织/席位/会话/启动拒绝用例；参考应用原 mail/reward/signup/Redis/角色合同不漂移，原 canonical migration 与启动 gate 保留。                                          |
| S3-3a     | 将 `NanoCoordinator` 纯 TypeScript 端口移到 `feature-nano`，PG 只实现；原 `/nano` type re-export 兼容现有消费者。                                                                     | `packages/feature-nano/src`、`packages/persistence-pg/src/nano/index.ts`、必要 type import 与边界测试。                                    | 领域包不依赖 PG/Next/Drizzle；旧与新 type 入口均可编译，PG adapter 与全部财务/任务回归不变。                                                                                                |
| S3-3b     | `feature-nano/runtime` 发布派发、四类 sweep 与生命周期工厂，接收 coordinator/provider/logger/options；`start()` 才计时，`stop()` 停止新领取；应用仅保留配置、路由和信号入口。         | feature-nano 新 runtime 子入口、应用 `lib/nano/runtime.ts` / `dispatch.ts` / `bootstrap.ts` 的薄接线、composition 的可选 Nano 接线与测试。 | 保留 claim/CAS、失败与取消原子退款、unknown 超时收尾、迟到结果拒绝、sweep 隔离/不重叠、停止后不领取、计时器清理；纯 Node tarball 消费，不依赖应用 logger。                                  |
| S3-3c     | 在同一私有 fixture 中增加独立、显式选择的 Nano 合成验收 profile；Auth-only 默认不变，Nano 使用本地 fake provider，不调真实 AI/支付。                                                  | fixture 的独立 Nano consumer 与测试、必要发布物验证记录；不复制应用源码。                                                                  | 隔离 PG16 跑通接纳/成功、确定失败、取消、unknown 过期、迟到响应；余额/ledger/task 与幂等一致。新增只需配置、路由/界面和测试，不再复制调度/装配实现。                                        |

通用容器采用显式能力配置，禁用能力不创建其对象。Auth 组织静态席位只传一份值，由装配层生成
domain billing 与 PG billingQueries；真实 Commerce billing 复用同一事务 queryable，不回退到静态值。
根导入不读 process.env、不初始化数据库/SDK/计时器。migration/root/types 不因 `/composition` 而强迫
消费者安装 Next、Commerce、Nano 或 provider SDK；缺所选 optional peer 必须明确失败，不能静默降级。

`close()` 的顺序为停止本容器新领取、释放本容器资源、关闭自己的 DB handle；不关闭借用资源，不把进程
信号注册在库内。保留已有停止领取和 durable unknown 收尾语义，不在本阶段自行选择“强制中断远端调用/
退款”的业务策略；完整停机排空与宽限期属于阶段 4 的显式决定。任何无法无漂移接线的生命周期差异单列
finding/方案，不以“只是重构”跳过行为验收。

## 数据、迁移与版本不变量

- `PRODUCT_ID` 保持 `"BiuBiuNiu"`。每产品独立 DB；容器接收应用自有 CMS module、sentinel 与 profile，
  不将 CMS 放进平台包，不做跨库事务或统一租户控制面。
- 所有冻结 SQL/module/meta/`legacy-reference` 和 PG16 接管结构合同保持原字节，不增加/删除/改写 DDL。
  新库显式 canonical CLI 迁移，服务只读检查；存量 `_n2` 接管前停用旧应用 DDL 活跃入口。
- 扣退费与任务状态同事务、claim token/CAS、unknown 不盲目重发与默认超期原子退款保持；关闭新接纳
  不丢弃已有任务收尾。真实 provider、支付、SSO、registry、旧数据演练和部署均不在本页授权内。
- API 变化通过显式子入口/兼容 re-export；本地 tarball 用真实 payload hash 绑定，不能把未提交源码写成
  已发布版本。真实版本提升与发布另行授权。

## 验收与回退

每卡先建立能失败的定向用例再实施，writer 停写后串行验证；不得批准自己的交付。S3-1 除现有 Auth
消费者外，增加最小 consumer 的严格公开声明检查，确保 optional peer 的声明文件不会要求未选能力。
S3-2/3 增加缺配置/初始化失败/重复 close/停机与多实例用例，不用与实现同构的浅层断言代替运行行为。

阶段出口：完整独立 tarball 消费（含 Auth-only 与 Nano）、本地合成 PG16 零 skip、包边界、typecheck、
lint、routing、离线 engineering 全绿；参考应用在 E3-2 之后的默认堆官方 Webpack 冷构建 exit 0。
公开 README/exports/架构说明随最终实现更新，不保留两套活跃运行时或源码越界捷径。

回退按每卡备份和文件指纹只还原本轮变更，不 reset/clean/stash 他人 WIP；包/API 与两个消费者接线
成组回退，无 down migration。旧端口 re-export 可保留过渡，应用接线移除后确认计时器/进程已停止。
若触及冻结资产、改变资金/权限口径、要求真实凭据或无法保持兼容，停止相应部分，交回明确决策。

阶段 4 的指标/留存/停机宽限/团队权限，以及 5xx 是否立即退款，须独立确定口径；本设计不代替这些决定。
