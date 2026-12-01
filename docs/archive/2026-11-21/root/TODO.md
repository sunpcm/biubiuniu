# Nexty 平台 · 当前 TODO（2026-11-21）

状态：[PR #1](https://github.com/sunpcm/biubiuniu/pull/1) 已由下一位 harness 整体独立复核并给出
`APPROVED`（用户同步的复核结果，本轮不冒称重新执行或批准）。开发分支为
`codex/nexty-platform-overnight-20261105`，上一轮产品代码验收基线为
`574e29e8d0405c9108d2983448ea96620131ea51`。

- 长期方向和阶段划分：[docs/plans/2026-11-11-platform-roadmap.md](docs/plans/2026-11-11-platform-roadmap.md)
- 阶段 0 历史任务卡 T1–T7：[docs/plans/2026-11-11-nano-followups.md](docs/plans/2026-11-11-nano-followups.md)

2026-11-21 续作：用户要求先不 Review，继续完成可做工作，实施与独立 Review 仍分离。
平台目标已澄清为组件化/插件化接入新能力；Nano 仅为此前生图测试，可不加入主功能。
E3-2 默认堆冷构建已本地 exit 0，回归结果见最新交接；阶段 3 以
[r1 设计](docs/plans/2026-11-21-platform-phase3-design-r1.md) 已获用户确认并按卡实施，
原 Nano 下沉/新增 Nano 样板不再是必做。PR #1 历史批准不覆盖当前 WIP。

| 范围       | 当前状态                                                                                                                                                                                                                                                                                                       | 证据 / 下一门                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 阶段 0     | T1–T6 已完成，含[一键本地合成 PG 入口](docs/local-pg-tests.md)；T7 保留待触发。                                                                                                                                                                                                                                | 历史分段验收见下文并保留原数字。                                                                 |
| 阶段 1     | P1-1、P1-2、P1-3 及三处 P1 修复均在 PR #1 中，整体独立复核 APPROVED。产品代码验收基线仍为 `574e29e`；临时 8 GiB 冷构建通过只代表历史 workaround。                                                                                                                                                              | 复核范围 `main@b2b3114..codex/nexty-platform-overnight-20261105@a1f04f9`，未授权本轮合并或发布。 |
| E1 / E2    | E1 管理员 credit ledger query key 统一提交 [`9bc85df`](https://github.com/sunpcm/biubiuniu/commit/9bc85dff1b28ec1989d02038862e7950d95a6dd8)；E2 Google 字体构建依赖提交 [`3f78981`](https://github.com/sunpcm/biubiuniu/commit/3f78981c36876c6584d1ff2ed53e58dcbd23b2d2)。两项均已独立 Review 并在 PR 分支中。 | PR #1 整体独立复核已覆盖。                                                                       |
| E3         | E3-1 剖析已完成；E3-2 最小配置修复及完整默认堆冷构建已通过，独立 Review 按用户指令后置。                                                                                                                                                                                                                       | 本轮合成 PG16.14 冷构建 exit 0，回归结果见 HANDOFF；未提交或发布。                               |
| 阶段 2 / 3 | P2-0/r1 均已确认；P2-1 与 S3-1～S3-4 已实施并完成本地自检，独立 Review 按用户要求后置。                                                                                                                                                                                                                        | Auth-only 六包闭包、私有小插件、完整回归及默认堆冷构建结果见最新交接；未提交。                   |
| 外部待验   | AI/支付、SSO、真实 registry、D1b 四组均未做真实验收。                                                                                                                                                                                                                                                          | 保持外部门禁；需对应 owner 提供合同、授权和隔离环境后再推进。                                    |

## 2026-11-11 已合并（未经独立 Review，T1、T2 验证未完成）

- Nano `unknown` 超时自动退款（默认 15 分钟，`NANO_UNKNOWN_REFUND_AFTER_MS`），停机后停止领取新任务，
  sweeper 各步隔离并记录 unknown 与退款日志。
- 稳定产品 ID 常量 `PRODUCT_ID`，取值保持 `"BiuBiuNiu"`。
- Nano 状态轮询、列表和 lease 转换不再读取输入图。
- Nano 页面的本地任务键和表单状态按 subject（团队工作区或个人）隔离。原“按 userId 隔离”一项以此完成，
  但**没有做过浏览器验证**，见任务卡 T2。
- 无计费组织可用的静态 billing 端口；`turbo run typecheck` 不再需要先手动 build。

当时的本地证据：typecheck、lint（106 个既有 warning）、`test:packages` 176 通过 / 8 项因缺 PG 变量
skip、`test:routing` 4/4、`test:engineering` 4/4（离线模式）、Nano 相关 PG 用例 55/55（自建的本地合成库，
不是主控的标准隔离库）。全量 `test:domain` 没有得到全绿结果，原因见任务卡 T1。这些是历史证据，
不代表当前 HEAD 通过。

## 阶段 0 本轮实施状态：独立 Review 已通过

本轮候选分支 `claude/phase0-hardening-20261111` 从远端开发分支 HEAD
`06fcd791f639589a146026322f1d805455d545df` 开始。本轮候选已获独立 Review `APPROVED`，
检查命令、未执行项和剩余风险见本轮交付与独立评审记录。

1. **T1：只读核查完成**。基线与候选均可复现两项 403；对齐合成 `NEXT_PUBLIC_SITE_URL`、
   `NEXT_PUBLIC_BETTER_AUTH_URL` 和请求 Origin 后均通过，未发现该两项回归；没有关闭 Origin 校验。
2. **T2：修复与浏览器自检完成，独立 Review 已通过**。按 subject 隔离已完成；为原生文件输入增加 subject key，
   换号时与提示词、预览一起清空。六项浏览器用例已实跑；沿用用户确认的禁用日语口径，
   `/ja/nano` 回默认中文页，不声明日语翻译浏览器通过。
3. **一键本地 PG 脚本：已实现并实跑，独立 Review 已通过**。入口 `pnpm test:pg:local`，本机临时 PG16，
   全部 domain/packages、零 skip 校验、仅监听 `127.0.0.1`、执行后清理；见
   [本地测试说明](docs/local-pg-tests.md)。PG18 的 RESTRICT SQLSTATE 与现有断言不同，本轮不宣称支持。
4. **T3、T4、T5：实施与自检完成，独立 Review 已通过**。gate 要求 `auth` profile；新增双链 DDL 等价守护，
   双向内存变异会失败且迁移字节未改；冻结 README 明确截至 0001，五个资源 SHA256 核对一致。
5. **T7：按任务卡“不确定就不做”，本轮不实施**。真实 SDK 的回环反例中，第一跳已收到带 body 的 POST，
   307 后第二跳仍可报 `cause.code=ECONNREFUSED`，最终错误码不足以证明请求未发出，保持 unknown 兜底。
6. **T6：文档口径已修正，独立 Review 已通过**。区分应用库/旧链参考库、domain fail/package skip、两条迁移链、
   未接入启动检查以及工程测试离线模式；“按 userId 隔离”已由本页原有 subject 完成条目取代。

实施节点未自行提交或推送。用户随后明确授权主控在独立 Review 通过后按卡提交，
只推送 `claude/phase0-hardening-20261111`；不开 PR、不合并、不部署。

## 下一步

阶段 0 独立 Review 已通过。阶段 1（参考应用改用包内迁移链，P1-D）方案 A 已于 2026-11-18 由用户确认。
P1-1、P1-2、P1-3 及三处 P1 修复均已提交并在 PR #1 中；`574e29e` 是产品代码实测基线。PR #1
整体独立复核已 APPROVED；本轮仅推进下列 E3-1 和 P2-0，不自行合并或发布。设计见
[阶段 1 设计](docs/plans/2026-11-17-platform-phase1-design.md)。

- **P1-1 产品 CMS/反馈迁移模块**：已完成并纳入 PR 分支，提交为 `260f664`。产品模块以静态 SQL 复用旧链的
  5 张表、6 个枚举、13 个约束和 21 个索引；`nano_payments_cms` 装配由四个平台模块加
  `cms_feedback` 组成。
- **P1-2 接管核对 + 账本回填**：已独立 Review 并纳入 PR 分支，提交为 `ac42561`。包内
  `/migrations` 导出 `captureMigrationSchemaContract` 与 `takeoverMigrations`；公开合同固定为
  `formatVersion`、`postgresMajor`、`profile`、`modules`、`schemaHash`，完整结构类别在包内生成摘要并保留
  分项 hash 诊断。接管复用普通 runner 的默认 advisory lock、事务、账本 DDL 与写入，锁后先核完整旧
  `_n2` journal、实际结构指纹和完整 `_niu` 元数据，验证通过才允许缺失账本的首次回填；接管路径不执行
  任何 `module.statements`。半份账本、错误旧 ref、结构漂移和自定义账本名均 fail closed，旧账本与旧业务
  数据保留。正式 PG16 测试还以合成触发器令第二个元数据 DDL 报错，确认两个账本原子回滚。
- **P1-3 应用接线 + 启动只读检查**：实施、合成验收和三处 P1 修复已完成；原始提交 `9048ff5`，产品代码
  实测基线为 `574e29e`，均已纳入 PR 分支。`pnpm --filter @niu/web db:migrate` 现使用
  `PRODUCT_MIGRATION_PLAN`：单连接只读探针先核对连接身份和 `_n2` 是否存在，探针关闭连接后，空库/原生
  `_niu` 库走包内 `runMigrations`，保留 `_n2` 的旧库走 `takeoverMigrations` 与冻结的 PG16 结构合同。
  真实 Node 服务的 `instrumentation.register` 在 Sentry、Nano 启动前执行只读产品兼容检查；build/export
  跳过，edge 分支保持原状。Next 16.3.3 的框架层会先 bind 并打印 `Ready`，随后执行 `instrumentation`；
  兼容性失败使进程 exit 1，不启动 Sentry/Nano，不进入可服务状态。

历史阶段验收保留如下，均只代表当次冻结范围：

- **P1-1（P1-2 开始前）**：PG16 domain 267、packages 211，零 skip；合成库在验收后清理。
- **P1-2（P1-3 开始前）**：typecheck 20、lint 106 个既有 warning/0 error、PG16 domain 273、packages 211、
  routing 4、离线 engineering 4。包链参考结构指纹与完整旧链匹配；并发接管得到一次 applied[5]、一次
  skipped[5]，重复接管与普通 runner 均保持 `_n2`、`_niu` 两代账本；故障注入确认两个账本原子回滚。
- **P1-3（2026-11-18 最终门禁）**：PG16 domain 280、packages 211，零 skip、14 个独立合成库；
  typecheck 20、lint 106 个既有 warning/0 error/0 新增、routing 4、离线 engineering 4，均 exit 0。
  Webpack 冷构建在临时 8 GiB 堆内存条件下 exit 0；兼容库 `next start` 返回 HTTP 200，删除
  `feedback_replies` 后 `next start` exit 1，两张 `_niu` 元数据和缺表状态保持不变。测试容器已清理。

首轮真实 Next 16.3.3 启动验收曾出现“检查已报告安全错误，但 `prepare().catch` 只记录日志、进程继续存活
30 秒”的 RED。修正后 Node 实际服务入口在兼容检查失败时先完成只读检查的 `finally` 清理，再输出安全错误并
显式非零退出；真实 `next start` 复验通过。该结果不包含真实 provider、SSO、registry、真实业务数据或生产
环境，真实依赖/环境仍未验；E3 的默认构建内存问题仍未解决，8 GiB 只是本次冷构建 workaround。

接管期间必须在运维上停用旧应用 DDL 执行入口（包括旧 `db:migrate`/旧 runner 的活跃调用）。包内
advisory lock 只协调包内迁移与 takeover；旧 runner 使用不同锁域，不能假定二者会互斥。历史迁移 SQL、
module、meta 和 `legacy-reference` 仍按字节冻结，停用的是活跃执行入口，不是删除历史资产。

- **E1 管理员 credit ledger query key 统一**：独立 Review 已通过，已提交并推送（`9bc85df`）。
- **E2 Google 字体构建期下载依赖**：独立 Review 已通过并提交推送（`3f78981`）；由当前 PR 整体复核统一
  覆盖阶段 1、E1 和 E2。
- **E3 构建默认 V8 堆内存不足**：默认 V8 堆 OOM 已复现；单独
  `webpackMemoryOptimizations` 候选同条件仍失败，已撤回；未修，本轮剖析见 E3-1；不能等同
  4 GiB 容器限制。

## 下一步开发计划（供执行 harness 按卡推进）

### PR #1 独立复核通过（2026-11-18 状态同步）

用户同步的下一位 harness 结论为 `APPROVED`，范围为
`main@b2b3114..codex/nexty-platform-overnight-20261105@a1f04f9`，产品代码基线
`574e29e8d0405c9108d2983448ea96620131ea51`。隔离 PG16 `16.16` 仅监听 `127.0.0.1`，
14 个独占合成库、角色 `nexty_overnight_test`：domain 283/283、packages 211/211、迁移定向
16/16（`test/domain/migration.test.ts` 8 项、`test/packages/pg-profiles-pg.test.mjs` 8 项），零 skip。
`build:packages` 9/9、`check:boundaries` 零违规、`typecheck` 20/20、`lint` 11/11
（106 个既有 warning / 0 error / 0 新增）、`test:routing` 4/4、离线 `test:engineering` 4/4，均 exit 0。
这些是独立复核的历史证据，不代表本轮重跑、远端 CI 或线上验收。

1. **E3-1：默认 V8 堆 OOM 只读剖析，优先领取；本轮剖析完成，待独立 Review。** 在不带
   `--max-old-space-size=8192` 的默认堆下剖析 `pnpm --filter @niu/web build`
   （`next build --webpack`）的 client/server/edge 编译期峰值。单独启用
   `experimental.webpackMemoryOptimizations` 已失败并撤回，不原样重试；排查 lucide-react、
   Tiptap、MDX/语法高亮、管理后台及 SDK 的 barrel import/重复打包，生产 source map、Webpack
   cache、Sentry/bundle analyzer 驻留对象，以及 `optimizePackageImports`/按需动态导入收益。
   只做临时实验并还原，交付峰值位置、前三大贡献来源、E3-2 文件白名单及回退方式。
2. **E3-2：默认堆修复与冷构建复验；最小配置修复和完整冷构建已通过，Review 后置。** 按最小写集优化，
   清理 `apps/web/.next` 后默认 V8 堆冷构建必须 exit 0。`build` 和 `analyze` 继续用官方
   `next build --webpack`；不静默切 Turbopack，不在 `package.json` 硬编码 8192 扩容。
   改 `turbo.json` 或环境变量时同步 `test/engineering.test.mjs`。验收为默认堆冷构建、
   `typecheck`、`lint`、`test:routing`、离线 `test:engineering` 全绿；触及包边界时补
   `test:packages` / `test:pg:local`，skip 不算通过。
3. **P2-0：阶段 2 一页设计，编码前门禁；已获用户确认，P2-1 实施门禁已满足。** 仅 Auth + 组织，使用 `auth`
   migration profile 与固定席位静态 billing；明确私有样板目录、本地 tarball 与公开 exports
   消费方式、合成库迁移和只读启动检查、验收/停止/回退及《平台装配摩擦清单》模板。
   设计：[2026-11-18-platform-phase2-design.md](docs/plans/2026-11-18-platform-phase2-design.md)。
   写集仅该设计、`TODO.md`、`HANDOFF.md`；不改业务或包源码。
4. **P2-1：最小样板与摩擦清单；实施和自检已完成，待独立 Review。** 按确认设计零复制
   `apps/web` 文件，在隔离合成 PG16 跑通 `auth` 迁移、启动兼容检查、注册、登录、会话、组织创建
   与切换，产出按优先级排序的摩擦清单，以实测驱动阶段 3 的通用装配容器与
   `persistence-pg` 可选 peer 改造；Nano 下沉按需另议。

全卡不变量：`PRODUCT_ID` 保持 `"BiuBiuNiu"`；冻结迁移 SQL/module/meta/`legacy-reference` 与 PG16
接管合同按字节保留，存量 `_n2` 库接管前运维须停用旧应用 DDL 入口；扣退费与任务状态同事务。
保留 WIP，不读真实 `.env`，不调真实依赖，不自行 commit/push/merge/发布。E3-1 实验全部还原后，
最终工作树写集仅 `TODO.md`、`HANDOFF.md`、上述 P2-0 设计；停在独立 Review。

### 本轮交付（2026-11-20，未自行批准）

- E3-1：Node 24 默认 heapLimit 4288 MiB；关闭 allocation sampler 的原配置对照仍在 server 收尾
  OOM，堆峰值 4048.60 MiB，edge/client 未开始。仅关闭生产 Webpack cache 后，三段编译通过，
  server/edge/client 堆峰值分别为 2999.47 / 2727.93 / 3442.00 MiB；全 build 在无数据库的离线
  sitemap 预渲染阶段 exit 1，**不是冷构建 exit 0，也不代表 E3-2 已完成**。
- 内存热点、其他对照、证据入口、最小 E3-2 白名单与回退详见 [HANDOFF 的剖析记录](HANDOFF.md#e3-1-只读剖析记录2026-11-20)。
  所有临时配置与原 `.next` 在每次实验后恢复，最终源码与冻结迁移资产保持开工字节。
- P2-0：推荐 `fixtures/sample-auth-app`，私有、workspace 外 tarball 消费、OTP 注册/登录、组织与
  配对的固定 5 席 billing/PG 查询端口、`auth` profile 和只读启动 gate。现有 release gate 已含
  `auth` ID，后续补真实样板证据；不重做同一 ID。设计候选不授予 P2-1 或阶段 3 实施权。
- 本轮自检：文档格式/链接/差异、包边界通过，routing 4/4；离线 engineering 3/4、exit 1，
  tarball 消费缺本机 `prettier@3.8.0` registry metadata，未在线补包，不能写成全绿。1230 个
  tracked 文件除两份授权文档外 SHA256 均不变，新增仅设计文件；详见 HANDOFF 自检记录。

## P2-1 交付（2026-11-21，待独立 Review）

- [私有样板与运行入口](fixtures/sample-auth-app/README.md)：`pnpm --filter @niu/sample-auth-app verify`，
  从零编写模板、workspace 外真实 tarball 安装、OTP/会话/组织、auth profile、配对的 5 席端口。
  十包 manifest、七包安装闭包，7 个公开入口 + 2 个私有深路径拒绝；独立默认堆 Webpack build、
  typecheck、lint 全部 exit 0，合成 PG16.14 的真实 HTTP/迁移/启动拒绝 15/15、零 skip。
- [平台装配摩擦清单](docs/plans/2026-11-21-platform-assembly-friction.md)：明确源码阅读、应用内残留、
  多余依赖均已记录；该轮未实施阶段 3，后续按已确认 r1 为可选 peer、通用 host/Auth 装配、新插件示例。
- 全部源码写入停手后的五组串行门禁：`test:pg:local` domain 283、packages 211、零 skip；
  `check:boundaries` 零违规；`turbo run typecheck` 20/20；`turbo run lint` 11/11
  （106 个既有 warning / 0 error）；离线 `test:engineering` 4/4、零 skip，全部 exit 0。
  其中 typecheck 11 项缓存命中，lint 0 项缓存；独立消费者为本轮新安装/新构建。
- 本轮无 commit/push/merge/发布，不读真实 `.env` 或调用真实外部依赖；主仓 HEAD 保持 `a1f04f9`。
  原文档 WIP 保留，参考应用、平台包与冻结迁移/PG16 接管合同原字节保持，E3-2 仍未实施。
  证据、白名单与恢复顺序见 [HANDOFF](HANDOFF.md#2026-11-21-更新p2-1)。

## E3-2 交付快照（2026-11-21，早于本轮阶段 3）

- **E3-2 本地修复/自检完成**：仅 `apps/web/next.config.mjs` 生产 cache=false，保留 dev cache、
  Sentry/maps 与官方 Webpack；无扩堆/探针的完整默认堆冷构建 exit 0，104.595s，含 sitemap。
  BUILD_ID `KZzHnbkQUr2NyUG4EftAS`，V8 heapLimit 4288 MiB，合成 PG16.14 已清理。
- 源码停写后回归全绿：domain 283、packages 211、边界零违规、typecheck 20（19 缓存）、
  lint 11（10 缓存；106 既有 warning/0 error）、routing 4、离线 engineering 4，测试零 skip。
  证据和回退见 [HANDOFF 的 E3-2 记录](HANDOFF.md#e3-2-默认堆构建修复2026-11-21独立-review-后置)。
- **平台定位已修订**：Nano 仅为可选生图测试示例，现有行为保留，不新增为主功能；通用底座以
  组件/插件可选接入为目标，Nano 下沉与样板不再是必做。路线图/摩擦清单/架构说明已同步。
- **P3-0 r1 设计已获用户确认并授权开发**：新增无框架 `niu-runtime` host，PG 可选 peer、
  Auth 公共装配、无外部依赖小插件；[r1 设计与逐卡白名单](docs/plans/2026-11-21-platform-phase3-design-r1.md)。
  初稿保留并标记被取代，不将其 Nano 方案当当前执行依据。
- 本轮产品源码写集仅构建配置；其余为状态/计划文档。既有 P2-1 代码、fixture、lock 和冻结资产
  保持本轮开工字节。独立 Review 后置，不自行提交/推送/合并/发布，无真实外部调用。

## 阶段 3 r1 最新交付（2026-11-21，待独立 Review）

用户已确认 r1 并要求继续开发，本节覆盖前文早期的“待确认/未实施”快照。

- **S3-1**：PG 能力依赖改 optional peers；Auth-only 真 tarball 六包闭包不安装 Commerce/Nano。
  缺 Auth peer 的消费者仍可导入 migration，显式 Auth 装配明确拒绝缺 peer。
- **S3-2a**：第 11 个发布物 `niu-runtime`，零运行依赖，typed token/显式依赖、拓扑与配置预检、
  setup/start、先 stop 后逆序 close、失败清理/错误保留及幂等关闭。
- **S3-2b**：PG `/composition` 公共工厂由参考应用和样板共同消费。参考应用保留同步 API，
  样板使用 host；静态 seats 单值配对，真实 PG 连接关闭与 start 失败清理通过。
  原 Auth 配置校验提取为公开 `assertAuthConfiguration`，不新增认证规则。
- **S3-3/4**：private 文本插件与两套独立 tarball 消费者；选中/未选的安装、导入、真实 HTTP 路由、
  有界内存释放及完整严格类型检查通过。Nano 保持可选示例，未新增生图主功能。
- 停写源码后六组根门禁均 exit 0：PG domain **283/283** + packages **222/222**、零 skip；
  边界零违规；typecheck **22/22**（10 缓存）；lint **12/12**（0 缓存，106 既有 warning/0 error）；
  routing **4/4**；离线 engineering **4/4**、零 skip。Auth 样板 **16/16**，插件两组 **2/2**。
- 参考应用最终默认堆官方 Webpack 冷构建 **exit 0 / 100.513s**，BUILD_ID `5Zmls6bNZH5ITzvaV8Yac`，
  heapLimit **4288 MiB**，无扩堆、无探针、起始 `.next` 不存在，含 sitemap，独占合成 PG16.14 已清理。
- **明确限制**：29 个可达平台声明文件/消费者用 `skipLibCheck:false` 检查，零自有错误；
  第三方整树仍有 100 条声明诊断（Auth/Fetch 30、Drizzle 66、Next 4），没有冒称整树严格全绿。
  该兼容工作已进入[摩擦清单](docs/plans/2026-11-21-platform-assembly-friction.md)后续优先项；
  新 runtime/文本插件的完整严格检查均通过，不需要第三方适配器。
- 完整证据、白名单、回退和恢复顺序见 [HANDOFF 最新记录](HANDOFF.md#阶段-3-r1-实施与自检2026-11-21)。
  当前 HEAD `a1f04f9` / index 空 / 保留既有 WIP；不自行提交或批准，不连真实依赖或发布。

## 可选插件的产品口径，非当前底座出口

- provider 返回 5xx 时是否立即退款（取决于 provider 计费口径）。
- 输入图和结果图的保留期；结果图迁出 PG 行。
- 团队工作区内成员能否互相查看、取消任务。

## 外部待验（四组全部未验，P6 不推进）

| 组            | 需 owner 提供                                                                            |
| ------------- | ---------------------------------------------------------------------------------------- |
| AI / 支付     | 具体 sandbox、key 引用、费用调用授权                                                     |
| SSO 消费者    | 合同/精确回调、PKCE/state/撤销、角色刷新退出；需受维护的 OAuth/OIDC 协议实施，不只是联调 |
| 真实 registry | 精确版本/tag、权限、独立消费者、上传授权；本地 Verdaccio 不等于真实发布                  |
| D1b 数据      | 授权脱敏快照、最终映射、旧 Schema 和包版本、升级回退演练范围                             |

不臆造日期或外部授权。不合并到 `main`、不部署、不做生产迁移、不调用真实 provider 或 registry。

## R1 P1 返修状态（2026-11-21，待独立 Review）

- 已按公开 finding 关闭 `createRuntime` 直接对象擦除 token/service 关联的 P1：当前采用
  factory-only 名义插件，`definePlugin` 与 PG/领域工厂保持合法异构依赖和生命周期；直接对象
  在 strict TS 被拒绝，运行期也在 `validate/setup` 前拒绝。
- `Capability<T>` 已加入不变性，同类 `Capability<number> → Capability<unknown> → 原 number token`
  读回路径在严格消费中失败；PG 仅增加 schema 泛型适配，运行逻辑/DB/Auth/财务政策未改。
- 源码已停写，定向 runtime/PG typecheck、build 和 9 项 runtime 测试通过；完整 tarball、根门禁
  与默认堆冷构建由主会话串行受控代跑。共享 pnpm store 的 EPERM 未重试、未绕过。
- 详情与修前红/修后绿证据见
  `/private/tmp/nexty-independent-review-20261121-4vesjp6z/implementation/repair-r1.md`。
  当前停待独立 Reviewer，不自行 APPROVED，不 commit/push/merge/deploy。
