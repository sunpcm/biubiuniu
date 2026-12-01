# Nexty 平台远端开发交接

本文用于从当前 checkout 接续 Nexty 平台开发。先读完本文的基线、状态和安全边界，再按
[`TODO.md`](TODO.md) 顺序选择下一项；需要理解长期合同和验证方法时，再读
[`docs/platform-architecture.md`](docs/platform-architecture.md)、
[`docs/plans/2026-11-04-nexty-platform-migration.md`](docs/plans/2026-11-04-nexty-platform-migration.md)
和 [`docs/agent-review-loop.md`](docs/agent-review-loop.md)。不要求复读整段开发历史，也不要依赖
未随仓库提供的本机提示词或私有报告。

2026-11-21 最新状态：用户已确认阶段 3 r1，S3-1～S3-4 已实施并完成本地自检，待独立 Review。
以下早期记录保留其当时状态；当前结果、写集和限制以[最新阶段 3 记录](#阶段-3-r1-实施与自检2026-11-21)为准。

## 仓库与固定来源

- 主仓：`sunpcm/biubiuniu`。开发分支为 `codex/nexty-platform-overnight-20261105`，集成迁移交接
  基线为 `b3820206f9828d32a19bd35cc1cd22dec3c73c20`。
- 本次新增交接文档所在提交是基线之后的纯文档提交。实际 checkout 以 `git rev-parse HEAD` 为准；
  本文不虚构该提交 SHA，也不记录尚未核实的 push 状态。
- 可选新版来源：[`WeNextDev/nexty.dev`](https://github.com/WeNextDev/nexty.dev)，固定在
  `002e97e4a4d9ae79914af054513711a90158cca5`，对应原 `next2`。
- 可选旧定制来源：[`sunpcm/nexty.dev`](https://github.com/sunpcm/nexty.dev)，固定在
  `b2342532513ffe0a36fb1951f763b44d2b7e3c52`。
- 主仓 `main` 尚未包含本次平台迁移成果；外层 `nexty_monorepo` 只是本地工作区，不是 Git
  仓库。不要把任一来源 checkout 直接复制进主仓分支。来源后续更新不改变固定的迁移基线；若任务
  要改基线，需另立明确合同并重新验证。

开始工作先核对：

```bash
git rev-parse HEAD
git status --short --branch
node --version
pnpm --version
```

已有 WIP 和任务声明的 untracked 证据应保留。不要用 `git clean`、`git stash` 或
`git reset` 清理工作树。

## 2026-11-11 更新

产品开发已由用户恢复，下文“状态口径”描述的是 2026-11-10 的暂停状态，仅作历史参考。
当前事项以 [`TODO.md`](TODO.md) 为准，方向以
[`docs/plans/2026-11-11-platform-roadmap.md`](docs/plans/2026-11-11-platform-roadmap.md) 为准，
可直接领取的任务卡在
[`docs/plans/2026-11-11-nano-followups.md`](docs/plans/2026-11-11-nano-followups.md)。

`ae5ae2c..9d5f3f8` 的改动已合并进开发分支，但没有经过独立 Review，其中的页面改动没有做过浏览器验证。

## 2026-11-18 更新

本节按用户同步的 PR #1 独立复核结果更新；本轮实际接续核对日期为 2026-11-20。
主仓仍是 `sunpcm/biubiuniu`，目标为平台产品，非来源框架仓 `WeNextDev/nexty.dev`。开工核对
分支 `codex/nexty-platform-overnight-20261105`、HEAD `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`，
初始 `git status --short --branch` 无改动，Node `v24.15.0`、pnpm `10.26.0`。

[PR #1](https://github.com/sunpcm/biubiuniu/pull/1) 范围
`main@b2b3114..codex/nexty-platform-overnight-20261105@a1f04f9` 已获下一位 harness 整体独立
`APPROVED`；产品代码基线为 `574e29e8d0405c9108d2983448ea96620131ea51`。复核使用隔离 PG16
`16.16`（仅 `127.0.0.1`、14 个独占合成库、`nexty_overnight_test` 角色），domain 283/283、
packages 211/211、迁移定向 16/16（domain 8 + packages 8），零 skip；`build:packages` 9/9、
`check:boundaries` 零违规、`typecheck` 20/20、`lint` 11/11（106 个既有 warning / 0 error /
0 新增）、routing 4/4、离线 engineering 4/4，均 exit 0。这是用户同步的独立复核证据，本轮不
冒称重跑或自行批准；不提升为真实依赖、线上、合并或发布通过。

下一步四卡的完整合同见 [TODO 的开发计划](TODO.md#下一步开发计划供执行-harness-按卡推进)：

| 卡   | 目标与门禁                                                                                                                                                                      | 本轮范围                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| E3-1 | 默认 V8 堆下只读剖析 Webpack client/server/edge 峰值、前三大贡献来源，列出 E3-2 白名单和回退；不重复已失败的单一 memory optimization 开关。                                     | 优先执行，实验全部还原。            |
| E3-2 | 按 E3-1 的最小写集修复，清 `.next` 后默认堆冷构建与静态/routing/离线 engineering 全绿；触及边界补 packages/PG。保留官方 Webpack，不硬编码扩堆，Turbo/env 改动同步 engineering。 | 本轮不执行。                        |
| P2-0 | 一页设计：私有样板仅 Auth + 组织、静态 billing、tarball/exports 消费、`auth` 迁移与只读启动 gate、验收/停止/回退/摩擦模板。                                                     | 仅设计，待独立 Review 和用户确认。  |
| P2-1 | 按确认设计零复制应用文件，隔离 PG16 跑通认证与组织，输出排序后的装配摩擦，驱动阶段 3。                                                                                          | P2-0 获用户确认后执行，本轮不执行。 |

本轮最终写集仅 `TODO.md`、`HANDOFF.md`、
[`docs/plans/2026-11-18-platform-phase2-design.md`](docs/plans/2026-11-18-platform-phase2-design.md)。
`PRODUCT_ID="BiuBiuNiu"`、冻结迁移 SQL/module/meta/`legacy-reference`、PG16 接管合同保持字节不变；
存量 `_n2` 接管前停用旧应用 DDL，扣退费与任务状态同事务。来源仓、其他 checkout 和既有 WIP 保留。

## 2026-11-21 更新（P2-1）

P2-0 已获用户确认，本轮按设计落地 `fixtures/sample-auth-app`：private、从零编写模板、workspace 外
新消费者、本地真实 tarball、Auth + 组织、`auth` profile、固定 5 席，未改参考应用或平台包源码。
主仓/分支/HEAD 仍为 `sunpcm/biubiuniu` / `codex/nexty-platform-overnight-20261105` / `a1f04f9`。
上轮三份文档 WIP 已保留，本节覆盖此前“P2-0 待确认 / P2-1 不执行”的当前状态，历史证据不改写。

- 入口：`pnpm --filter @niu/sample-auth-app verify`，说明见
  [样板 README](fixtures/sample-auth-app/README.md)。包从公开 exports 消费，七个公开入口加载与两个
  私有深路径拒绝通过，所有平台入口 realpath 位于独立消费者 node_modules。
- 以完整十包 manifest 打包，只把所需七包闭包安装进样板；Commerce/Nano 的强依赖多余已记录，
  不当场改 peer 或启动阶段 3。独立消费者默认堆官方 Webpack build、typecheck、lint 均 exit 0。
- 新建隔离 PG16 实际为 **16.14**（本机已有镜像，`--pull=never`），仅 `127.0.0.1`、独占库/角色、
  tmpfs；真实迁移/幂等、身份 guard、注册登录/OTP/Origin、会话、组织切换、席位并发、成员撤销及
  四种失败启动共 **15/15、零 skip**。失败前后列/关系/索引/约束/enum、业务数据及两张账本快照一致；
  正常退出 code 0，失败启动 code 1，未将 Ready 日志当通过。服务与本轮 PG 容器已停止并删除。
- 最终样板证据在本机临时目录
  `/private/tmp/nexty-p2-1-20261120-ji3h9ovw/sample-auth-oXIrKe/`，含 manifest、auth evidence、
  source audit、consumer lock、真实 tarball、安装/编译/HTTP TAP 与 cleanup commands。
  manifestHash 为 `b8d3bcf946ddb02a4102dc37b9cbb55081079940419765ddb4313907f0bee0d4`；
  `auth-evidence.json` 仅覆盖现有 auth profile，未宣称完整 release gate 或真实发布通过。
- [平台装配摩擦清单](docs/plans/2026-11-21-platform-assembly-friction.md) 已按优先级列出被迫阅读的
  平台源码、仍留应用内的运行时/装配、安装图的多余依赖及阶段 3 拆卡建议。
- 验收工具增加 `scripts/consumer-lock.mjs`，复用既有 registry integrity/快照并检查真实 tarball 与 peer，
  生成消费者独立锁文件；`test/engineering.test.mjs` 在 offline 模式冻结安装，仍真实运行插件，不放宽
  原断言，并增加缺 peer/未知版本拒绝。根仅新增已有缓存的工具依赖 `yaml@2.8.2`；lock 同步五行。
  安装使用实际根 node_modules 记录的 store，不再误用内容不完整的工作区 store。
- 后续恢复：先独立 Review 本轮 P2-1；E3-2 与阶段 3 均未实施，按后续明确任务领取。PR #1 的历史
  APPROVED 不等于本轮候选自行获批；不 commit/push/merge/发布，不接真实 provider/registry/SSO。

本轮写集：`fixtures/sample-auth-app/**`、`scripts/consumer-lock.mjs`、`test/engineering.test.mjs`、
根 `package.json` / `pnpm-lock.yaml`、P2 设计状态与摩擦清单、`TODO.md`、`HANDOFF.md`。
`apps/web/**`、`packages/**`、冻结 SQL/module/meta/legacy-reference、PG16 接管合同、`PRODUCT_ID`
保持原字节；扣退费与任务状态同事务的现行合同不变。

全部源码 writer 停手后的五组串行门禁均 exit 0：

| 命令                            | 本轮实测                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm test:pg:local`            | PG16.14，domain 283/283 + packages 211/211，零 skip，14 个独占合成库；本轮容器已清理。 |
| `pnpm check:boundaries`         | 零违规。                                                                               |
| `pnpm exec turbo run typecheck` | 20/20，11 项缓存命中。                                                                 |
| `pnpm exec turbo run lint`      | 11/11，0 项缓存，106 个既有 warning / 0 error；参考应用与平台源码未变。                |
| 离线 `pnpm test:engineering`    | 4/4，零 skip；真实 tarball 安装/插件运行及缺 peer/未知版本拒绝通过；hash 变异已恢复。  |

离线工程检查设置 `ENGINEERING_PNPM_INSTALL_MODE=offline`，store 指向实际安装记录中的全局
`pnpm/store/v10`；执行全程固定 Node `24.15.0`、pnpm `10.26.0`。日志为本机
`/private/tmp/nexty-p2-1-20261120-ji3h9ovw/gate-{pg,boundaries,typecheck,lint,engineering}.log`，
汇总为 `gates.json`。样板自己的外部消费者验收另有上述完整证据，不用根静态缓存结果代替。
上轮 engineering 3/4 的失败保留为历史，本轮 4/4 依赖真实缓存与锁信息，不是把失败改写成通过。

修改后格式、相对文件链接、`git diff --check` 与冻结字节核对通过；停在独立 Review，未自行批准交付。

## 2026-11-21 继续实施与目标澄清（独立 Review 后置）

用户要求先不 Review、继续完成可做的工作；实施者仍不批准自己的交付，不 commit/push/merge/发布。
用户进一步明确：Nano 是此前的生图测试环节，可不加入主功能；平台目标是组件化、插件化，容易接入
类似新能力。因此本节覆盖此前以 Nano 下沉/样板为阶段 3 必做的计划，历史实测和兼容合同保留。

- E3-2：`apps/web/next.config.mjs` 仅在 `!dev` 设 `config.cache=false`，保留 dev cache、Sentry、
  source maps、官方 Webpack 和原 build/analyze 脚本；未改 Turbo/env 合同，未扩堆。
  首次完整冷构建已 exit 0，详细回归结果见下文 E3-2 记录；不是只越过编译，也包括 sitemap 预渲染。
- [阶段 3 初稿](docs/plans/2026-11-21-platform-phase3-design.md) 已标记由
  [r1 组件/插件装配设计](docs/plans/2026-11-21-platform-phase3-design-r1.md) 取代。r1 拟用独立无框架
  `niu-runtime` host、PG 可选 peer、公开 Auth 装配与无外部依赖的小插件示例；待用户确认后编码。
  不把通用 host 塞入 PG，不引入远程市场/动态扫描/热卸载；Nano 下沉不再是当前必做。
- Nano 包、数据、路由与历史运行时均保持兼容，不新增主功能或开启真实生图；现有领域回归照跑。
  生图专属指标/留存/团队任务权限不作为通用底座门禁。真实 AI/支付/SSO/registry/D1b 保留各自授权边界。
- 恢复顺序：完成 E3-2 自检 → 如用户确认 r1 则按卡实现 → 独立 Review 按用户指令后置。
  未确认 r1 时继续无依赖的实现/验证/文档准备，不能据“继续”冒称设计已批准。

## 状态口径

截至 2026-11-10，历史产品实测候选为
`709dbb70a9f4d31474079fe3ef207d00c0cf6430`。N1–N3、N5 的本地验收为 `APPROVED`；
N4 的本地合成登录态浏览器验收单独为 `APPROVED`。历史本地证据还包括根测试 `448/448`、零
skip、静态 `22/22`、`106` 个既有 warnings，以及默认 Webpack 在临时 8 GiB 内存下通过。

这些数字是绑定历史候选的证据。本轮只准备文档，没有重新运行产品验收，也没有验证云端环境；
不能把历史数字写成当前 HEAD、远端 CI 或线上整体通过。

真实 AI/支付、SSO、私有 registry 和 D1b 四组仍待外部验收。N4 整体外部门槛尚未批准，P6
尚未授权。SSO 不只是联调旧入口：它需要受维护的 OAuth/OIDC 实现、精确回调和严格会话及角色
验证。原产品任务停在 Review；当前只授权文档准备和后续按权提交，任何产品实施都需用户明确恢复。

## 远端环境准备

固定运行时：

```bash
node --version   # 期望 v24.15.0
pnpm --version   # 期望 10.26.0
HUSKY=0 pnpm install --frozen-lockfile
pnpm build:packages
```

`apps/web/.env.example` 只作为变量模板；实际值由宿主安全注入。不得复制本机真实 `.env`。
数据库使用云端新建的隔离合成 PostgreSQL，不连接生产库。精确测试变量、库名/角色 guard 和
skip 语义见 [`docs/agent-review-loop.md`](docs/agent-review-loop.md)；迁移入口和合同见
[`docs/migrations-canonical.md`](docs/migrations-canonical.md)。缺变量导致用例 skip 时，该项仍为
未验证。

正式启动 Web 前，由宿主或受控密钥入口显式安全注入 `DATABASE_URL`；不要读取真实 `.env` 或把连接串
写入仓库。只在已授权的合成数据库或明确授权的开发数据库上执行构建包和迁移步骤：

```bash
pnpm --filter @niu/web db:migrate
pnpm dev:web
```

不要复制会话、数据库卷、依赖缓存或整个 review 目录。本机技能、模型别名、MCP、浏览器和历史
资源在远端不保证可用；先按宿主实际能力核验。缺少浏览器能力时，把浏览器验收保留为本地执行点，
不伪造云端结果。

安装和部分根测试可能需要网络，应在环境中显式配置并记录。E3-2 已在默认堆完整冷构建通过；历史
8 GiB 通过不代表当时已修复。E2 已改为自托管 Google 字体，独立 PR 复核已覆盖；不再列为待实施项。

## 恢复顺序

按 [`TODO.md`](TODO.md) 的四张卡推进，已完成的阶段 0/1、E1/E2 不重新列为开发项：

1. 只读核对主仓身份、HEAD `a1f04f9`、dirty/index、Node/pnpm；保留原文档 WIP 与本轮 P2-1 候选。
2. P2-0 已确认，P2-1 样板已交付；按用户最新指令独立 Review 后置，实施者不得自行批准或提交。
3. E3-1 证据保留，E3-2 已最小修复且完整默认堆冷构建通过；以本轮回归结果核对完成状态。
4. 用户已确认阶段 3 r1 并授权开发，S3-1～S3-4 已实施；先读最新实施与自检记录，再做独立 Review。
5. Nano 下沉不作为必做，外部门禁保留；未选能力不得迫使新增消费者安装或初始化。

先只读核对 HEAD、dirty/index、工具版本和隔离数据库归属，再从授权待办中选择一项做轻量实施与
独立 Review。全部 writer 停写后，按授权串行执行源码变异、PG、build、typecheck 和 root
engineering 检查。没有新的具体授权时，不 push、不调用真实 AI/支付、不访问真实 registry、
不做 D1b 存量演练、不部署，也不推进 P6。

可复制的短开场语：

```text
请先读 AGENTS.md、HANDOFF.md、TODO.md 和 docs/plans/2026-11-11-platform-roadmap.md；
只读核对主仓、当前 HEAD、dirty 和 Node/pnpm，按 TODO 卡及当次授权接续。沿用实施与独立 Review
分离；当前阶段 3 r1 已获确认并实施，待独立 Review，Nano 为可选示例；保留 WIP，不读真实 .env、不接真实依赖，不提交或发布。
```

## E3-1 只读剖析记录（2026-11-20）

**结论：原配置默认堆 OOM 保持开放；配置级候选已越过三段编译，尚未证明完整冷构建 exit 0。**
剖析绑定 `a1f04f9` 的产品源码；只暂改 `apps/web/next.config.mjs` 加探针/对照，随后从原字节备份恢复。
原 `.next` 每次先移到本轮临时目录，实验产物移出仓库后再将原目录移回，不删除已有缓存或 WIP。
未重试已失败的单一 `webpackMemoryOptimizations`，未改 `build`/`analyze`、Turbo、业务代码或迁移。

运行方式：`pnpm --filter @niu/web build`，实际仍为官方 `next build --webpack`；子进程 PATH 固定
本机 Node `24.15.0` 的目录，pnpm `10.26.0`，V8 heapLimit **4288 MiB**，`NODE_OPTIONS` 仅载入
临时采样器，无 `max-old-space-size`。初次误用 Node 26 的实验已剔除；另有一次宿主禁止 `ps` 的
启动尝试已中止并恢复。最终数据用进程内 `memoryUsage()` 每 500ms 与 compiler hooks 采样，
可选 inspector allocation sampling 为 256 KiB；无强制 GC 或近上限 heap snapshot。

只注入合成配置，不读 `.env`；本机目标目录仅有 `.env.example`。Next/Sentry telemetry 在实验中关闭，
未提供 Sentry 上传 token，探针对 Node TCP 连接 fail closed，各有效实验 blocked 计数为 0。
这不证明真实 Sentry 上传可用，也不宣称包含所有原生子进程的网络审计。

| 冷编译对照（均默认堆）                          | server 堆峰值 MiB                  | edge 堆峰值 MiB | client 堆峰值 MiB | 命令结果                                                             |
| ----------------------------------------------- | ---------------------------------- | --------------- | ----------------- | -------------------------------------------------------------------- |
| 原配置，关闭 allocation sampler                 | 4048.60                            | 未进入          | 未进入            | 69.02s，pnpm exit 1，Next SIGABRT / heap OOM。                       |
| 原配置，启用 allocation sampler                 | 4054.05                            | 未进入          | 未进入            | 69.56s，SIGABRT / heap OOM。                                         |
| 仅 `cache=false`，保留 Sentry 与 maps           | 2999.47                            | 2727.93         | 3442.00           | 三段编译通过；93.39s 后 build exit 1，离线 sitemap 缺 DATABASE_URL。 |
| 仅关闭 source maps，保留 filesystem cache       | 2760.98                            | 2648.50         | 2354.01           | 三段编译通过；94.92s 后 build exit 1，同一离线 sitemap 门槛。        |
| 仅设 filesystem cache `maxMemoryGenerations: 0` | 采样下界 3353.19；GC 日志达 4071.1 | 未进入          | 未进入            | 61.43s，SIGABRT / heap OOM，已撤回。                                 |

表内是同一 compiler 进程依次经过各阶段的**累计驻留峰值**，不是各编译器的独立增量；采样有扰动，
不能把差值当成精确 retained heap 因果分摊。原配置无 allocation sampler 时单进程 RSS 峰值
5456.36 MiB，`cache=false` 完整三段编译单进程峰值 RSS 4902.31 MiB；不含完整进程树合计，
也不证明可在 4 GiB 机器/容器运行。原配置峰值在 server assets/source maps 和 done 后的 cache
收尾附近，尚未开始 edge/client。
`maxMemoryGenerations: 0` 在同步 source map/asset 处理期间超出采样间隔，不能把最后一次
3353.19 MiB 读数误报成实际峰值；GC 日志补充证实仍逼近默认堆上限，该候选不推荐。

前三类主要贡献来源（对照和分配热点会重叠，不是 npm 包的精确 heap 排名）：

1. **源码与 source map 表示驻留。** 原 server 输出 212 张 map，共 112,790,865 bytes；
   inspector 的 server-done 前 80 个分配热点中，`webpack-sources3` 累计估计约 1503 MiB，包含
   `_ensureInnerSourceMapString` / `_ensureSourceMapObject`。关闭 maps 后同图 server 峰值降至
   2760.98 MiB。Sentry 包装把 server/edge devtool 设为 `source-map`、client 设为
   `hidden-source-map`；只改 `productionBrowserSourceMaps` 不足以覆盖它。保留观测能力优先，
   不把关闭 maps 直接作为 E3-2 首选。
2. **Webpack 模块/缓存对象跨编译阶段驻留。** Next 16.3.3 的生产 filesystem cache 默认
   `maxMemoryGenerations: Infinity`；server done 仍约 4 GiB。禁用 cache、保持 Sentry/maps 与
   模块图后，server 峰值降到 2999.47 MiB，三段编译得以完成。采样中的 Webpack compiler
   分配热点约 663 MiB，另有未能归到具体库的 V8/native 容器与 Buffer，不将它们冒算给 SDK。
3. **重型依赖与 barrel 导入放大的模块图。** server 共 24,685 个模块；按模块源码 size 聚合，
   `react-icons` 11,543,716 bytes（`si/index.mjs` 单份约 5.49 MiB、两个 layer）、cloudflare
   3498 模块 / 9,326,793 bytes、zod 526 / 4,375,292 bytes；lucide 3392 / 3,250,507 bytes，
   Sentry/Better Auth/Creem/PayPal 图也较大。源码 size 不是内存占用，跨 layer 重复不等于多版本重复。
   `DynamicIcon.tsx` 导入整张 `icons` 表；mail providers map 引入 cloudflare SDK；后台 PostForm
   静态引入 Tiptap，lowlight 使用 common，highlight.js 有 194 模块 / 1,561,385 bytes。
   MDX/语法高亮、后台及 SDK 均已纳入图核对，但未单独测得每包 retained heap。

`ANALYZE` 未启用，默认构建没有 bundle analyzer 插件；本轮未做完整移除 Sentry 的归因对照，不能把
所有 maps/native 分配归罪于 Sentry。Next 已默认将 `lucide-react`、`react-icons/si`、date-fns、
recharts 放进 `optimizePackageImports`，重复添加配置不能算优化。具名导入优化不能裁剪运行时
`icons[name]`；动态 import 虽可改变 chunk，依赖仍可能参与整个构建，未实测不承诺降低峰值。

E3-2 建议初始白名单仅 **`apps/web/next.config.mjs`**：在非 dev 的 Webpack 配置上设 `cache=false`，
保留 dev cache、Sentry、source maps 与官方 Webpack；不改默认 build/analyze，不添加扩堆变量。
代价是丢失生产 Webpack cache 的复用收益；本轮未测 warm build 的耗时回归，不虚构性能提升。
若需要 Turbo/env 变化，必须另把 `turbo.json`、`test/engineering.test.mjs` 纳入确认写集。
依赖拆分暂不纳入：只有配置方案不能达到门槛时，才另确认 `DynamicIcon.tsx`、mail provider 装配、
`PostForm.tsx`/Tiptap/MDX 的最小范围，并先盘点图标名、保持菜单与编辑器行为；不盲目删 SDK 或源码。

E3-2 验收必须新建本轮合成 PG16、用受控配置完成 sitemap 所需 schema，再在移出/清理本轮 `.next`
后运行**无探针、无扩堆**的默认冷构建直到 exit 0，并按卡跑静态/routing/离线 engineering，必要时
packages/PG 全树。回退先备份白名单原字节和既有 WIP；停掉本轮构建后仅还原本轮配置与受控产物，
不使用 `git reset`/`git clean`/覆盖他人文件，不改冻结迁移、不切回旧 DDL 入口。

原始证据位于本机临时目录 `/private/tmp/nexty-e3-p2-20261120-4t142115/`：`baseline.json` 为
开工 tracked 文件 SHA256 清单；`run-probe.py`、`preload.cjs`、`webpack-probe.mjs` 为复现探针；
每个有效对照子目录中的 `build.log`、`result.json`、`memory-*.ndjson`、`modules-*.json`、
`alloc-*.json` 及 `summary.json` 保存日志/采样/分配热点；根 `summary.json` 汇总。临时目录不会随 Git
传递，Review 应在本机读取或重跑；不能假定远端能读该路径。`result.json` 的进程树字段因 `ps` 禁用
未采集，零值表示缺数据；只使用上表与 memory 文件中的单进程指标，不当成零 RSS。

### 本轮自检与停止点

- `pnpm exec prettier --check TODO.md HANDOFF.md docs/plans/2026-11-18-platform-phase2-design.md`、
  `git diff --check`、三份文档的相对文件链接检查均通过；`pnpm check:boundaries` exit 0、零违规，
  `pnpm test:routing` 4/4、零 skip、exit 0。
- `ENGINEERING_PNPM_INSTALL_MODE=offline ENGINEERING_PNPM_STORE_DIR=<工作区 .pnpm-store/v10>
pnpm test:engineering` 为 **3/4，零 skip，exit 1**。真实 tarball 消费用例因
  `ERR_PNPM_NO_OFFLINE_META` 无法解析 `prettier@3.8.0`；缺的是本机 registry metadata，已安装
  node_modules 不等于完整离线缓存。不在线补包、不伪造缓存；另外三项通过，四个 hash 变异源文件已恢复。
  这不推翻用户同步的 PR #1 历史独立复核 4/4，也不把历史结果写作本轮全绿。
- 开工 1230 个 tracked 文件 SHA256 对照：除 `TODO.md`、`HANDOFF.md` 外全部保持原字节，
  包括构建配置、`PRODUCT_ID`、迁移资产与 PG16 接管合同；新增文件仅 P2-0 设计，index 为空，
  HEAD 未变。最终写集核对与原始检查日志分别为 `restoration-check.json`、`checks.json` 和同名 log。
- 本轮不重跑 domain/packages/PG 全树、lint/typecheck 全树，不进行真实依赖或 Sentry 上传验收。
  P2-0 仅设计、未建样板或库；E3-2、P2-1、阶段 3、commit/push/merge/发布均未执行。
  交付停在独立 Review，P2-1 另等本设计获用户确认。

## E3-2 默认堆构建修复（2026-11-21，独立 Review 后置）

唯一产品配置改动为 `apps/web/next.config.mjs` 的 Webpack hook：非 dev 设置 `cache=false`。
dev cache、Sentry 插件/source maps、Next Intl、analyzer 包装保持；build/analyze 仍是官方 Webpack，
`package.json`、`turbo.json` 与环境合同本轮未变。生产 warm cache 的复用收益降低，尚未计量 warm
build 回归；没有以扩大 V8 堆或关闭 source maps 换通过，也未新增生图/业务功能。

验证从新建 PG16.14 独占合成库开始，canonical `pnpm --filter @niu/web db:migrate` exit 0。
数据库仅监听 `127.0.0.1`，本轮 tmpfs、独占 owner 标签、随机库名/凭据；无真实 `.env` 或业务依赖。
旧 `apps/web/.next` 先移到本轮证据目录的 `next.before` 原样保留，确认 `.next` 不存在后冷构建：

```bash
pnpm --filter @niu/web build
```

实际由清理继承业务变量的 runner 注入合成 DB/Origin/secret，套 `/usr/bin/time -l` 记录资源，
macOS sandbox 只允许 localhost 出站。**未设置 NODE_OPTIONS/V8_OPTIONS，无 Node 内存探针或扩堆**，
Node `v24.15.0`、pnpm `10.26.0`，V8 heapLimit 4288 MiB。OS 网络限制也覆盖原生子进程；
Sentry 日志显示 telemetry 尝试，但外联受 OS 拒绝，未提供上传 token，真实上传仍未验。

完整默认堆冷构建 **exit 0，104.595s**，含 34 页生成和 sitemap 预渲染，
BUILD_ID 为 `KZzHnbkQUr2NyUG4EftAS`。`time -l` 最大 RSS 为 4,879,794,176 bytes，
这是工具的峰值指标、不是完整进程树内存合计，不能据此声称适合 4 GiB 机器/容器。
保留现有动态依赖和 Sentry 接线警告；没有将这张卡扩为后台组件/SDK 重构。

证据在 `/private/tmp/nexty-remaining-20261121-6bp_m63b/e3-cold-1795254484812/`：
`cold-build.log` / `cold-build.result.json` / `receipt.json`、canonical migration 与包构建日志；
`receipt.json` 绑定 `a1f04f9` + dirty 清单、配置 SHA256、实际命令、工具版本和 build ID。
成功构建保留于当前 `.next`，旧缓存 `next.before` 不清除；本轮 PG 容器已停止并核对删除。

配置源码停写后已串行完成以下自检，全部 exit 0：

| 检查                            | 本轮结果                                                                   |
| ------------------------------- | -------------------------------------------------------------------------- |
| `pnpm test:pg:local`            | domain 283/283 + packages 211/211，零 skip；新建独占 PG16 合成容器已清理。 |
| `pnpm check:boundaries`         | 零违规。                                                                   |
| `pnpm exec turbo run typecheck` | 20/20，其中 19 项缓存。                                                    |
| `pnpm exec turbo run lint`      | 11/11，其中 10 项缓存；106 个既有 warning、0 error。                       |
| `pnpm test:routing`             | 4/4，零 skip。                                                             |
| 离线 `pnpm test:engineering`    | 4/4，零 skip；真实 tarball/插件验证与临时 hash 变异恢复通过。              |

回归日志与 `gates.json` 位于本轮父目录 `/private/tmp/nexty-remaining-20261121-6bp_m63b/`。
这些属于实施自检，不是独立 Review。阶段 3 r1 仍待用户确认，未编码。
所有既有 P2-1 源码/fixture/lock 及冻结迁移、PG16 接管合同保持本轮开工字节。
回退时停写并按证据中的 `next.config.original.mjs` 原字节还原配置；必要时先移出本轮 `.next`
再移回 `next.before`，不 clean/reset/stash 既有 WIP，不恢复旧 DDL 入口。

## 阶段 3 r1 实施与自检（2026-11-21）

主目标仍为 Nexty 通用组件/插件底座，用户已确认 r1 并授权继续开发；Nano 只是可选生图测试，
本轮未做 Nano 下沉/新样板。主仓 `sunpcm/biubiuniu`，实施 worktree `phase0-remote-20261111`，
分支 `codex/nexty-platform-overnight-20261105`，HEAD `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`。
不因聊天 cwd 的来源仓 `next2` 切换主目标；来源仓和其他 checkout 保持只读。

**实施结果。** PG 的 Auth/Commerce/Nano、DB/runtime/Better Auth 改为 optional peers，构建 dev deps
保留，迁移入口隔离。新增零依赖 `@sunpcm/niu-runtime` 为第 11 个发布物，类型合同、预检/拓扑、
setup/start、先逆序 stop 再逆序 close、失败清理/错误保留、幂等 Promise 均有用例。
PG `/composition` 提供 owned DB、Auth adapter、同步装配、静态席位配对与可选 host 插件。
参考应用与 Auth 样板共享这些工厂；前者保留同步 API/原产品端口，后者由 host 管理 DB。
Auth 仅提取原纯配置校验为 `assertAuthConfiguration`，保证缺所选配置在 DB gate 前失败。
产品配置、邮件/reward/signup/Redis、catalog、信号、界面/路由和业务运行时仍留应用，不宣称生产已全部 host 化。
私有文本插件样板证明选中/未选安装图、加载图和真实 HTTP 功能不同，不依赖 DB/AI/SDK，也不复制应用文件。

**本轮阶段 3 白名单写集。**

- 新增 `packages/runtime/**`、`packages/persistence-pg/src/composition/**`、`fixtures/sample-plugin-app/**`；
  以及 `test/packages/runtime.test.mjs`、`composition.test.mjs`、Auth 样板 `template/test/public-types.mjs`。
- 公共包：`packages/persistence-pg/package.json` / `README.md`，
  `packages/auth/src/factory.ts` / `index.ts`（共享原校验的最小扩展，已补记 r1）。
- 消费者：`apps/web/src/composition/auth.ts` / `db.ts`；Auth 样板 `README.md`、`scripts/verify.mjs`、
  `template/src/platform.ts`、`template/test/acceptance.test.mjs`。
- 装配接线：根 `package.json`、`pnpm-lock.yaml`、`release/packages.json`、
  `scripts/dependency-boundaries.mjs`、`test/packages/drizzle-peer-contract.test.mjs` / `release-artifacts.test.mjs`。
- 文档：`TODO.md`、`HANDOFF.md`、`docs/platform-architecture.md`、路线图、阶段 3 r1 与摩擦清单。

开工完整 WIP 指纹在 `/private/tmp/nexty-phase3-20261121-wq93x55n/baseline.json`。
前轮 E3 配置/engineering/consumer-lock、AGENTS、阶段 2 设计、其他 Auth fixture 和全部冻结资产保留。
回退须按本轮文件指纹/匹配 manifest+lock 恢复，不对共享工作树 reset/stash/clean，不 down migration，
不恢复旧应用 DDL 入口；保留参考应用原同步 API。`PRODUCT_ID="BiuBiuNiu"`、PG16 接管合同及
SQL/module/meta/legacy-reference 逐文件哈希不变，扣退费/任务状态同事务的代码未改。

| 最终自检命令                                  | 结果                                                                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:pg:local`                          | 独占回环 PG16.14：domain 283/283、packages 222/222，零 skip；build:packages 10/10。                                  |
| `pnpm check:boundaries`                       | 零违规。                                                                                                             |
| `pnpm exec turbo run typecheck`               | 22/22，10 缓存。                                                                                                     |
| `pnpm exec turbo run lint`                    | 12/12，0 缓存；106 既有 warning、0 error。                                                                           |
| `pnpm test:routing`                           | 4/4，零 skip。                                                                                                       |
| 离线 `pnpm test:engineering`                  | 4/4，零 skip；内容 store `/Users/sunpcm/Library/pnpm/store/v10`。                                                    |
| `pnpm --filter @niu/sample-auth-app verify`   | 官方 Webpack build/typecheck/lint、9 公开 exports/2 深路径拒绝、缺所选 peer 反例、HTTP/PG 16/16，零 skip。           |
| `pnpm --filter @niu/sample-plugin-app verify` | 两套 workspace 外真 tarball 消费者，两组 HTTP/生命周期 2/2，零 skip；双方完整 strict + skipLibCheck:false 类型检查。 |
| `pnpm --filter @niu/web build`                | 本轮改动后重新完整冷构建 exit 0，100.513s，含 sitemap；默认 heapLimit 4288 MiB，无扩堆/探针，官方 Webpack。          |

构建 BUILD_ID `5Zmls6bNZH5ITzvaV8Yac`；既有 `.next` 移出保留，起始无 `.next`。
构建 OS sandbox 限回环网络；测试清除继承业务配置，仅本轮合成连接，未读取真实 `.env`。
Auth-only 五个直接平台包+Contracts 的六包闭包不含 Commerce/Nano；迁移使用 `auth` profile，启动只读 gate。
真 PG 连接在正常 close/下游 start 失败后归零，static seats 只配一次。

**类型检查限制。** `public-types` 以 skipLibCheck:false 构建完整 TS program，29 个可达平台声明文件
及消费者零自有诊断；上游 100 条原始诊断独立保留（Better Auth/Core/Fetch 30、Drizzle 66、Next 4）。
这不是第三方整树严格通过；未增加 ambient stub、source alias 或未选领域包去掩盖。
初次整树 tsc 的非零退出和修复前尝试日志保留；后续依赖兼容/peer context 精简列入摩擦清单，
不在当前冻结锁基础上盲目升级。runtime/文本插件零运行依赖的整树严格检查通过。

证据父目录 `/private/tmp/nexty-phase3-20261121-wq93x55n/`：
`gates.json` 与六份 gate 日志；`sample-auth-N7U3In/`（manifest/payload/source SHA256、安装清单、
public-types 与 16 项 TAP）；`sample-plugin-wtPWo4/`（双安装树、实际解析审计、tarball SHA256、类型/HTTP）；
`e3-cold-1795258474087/`（receipt、命令/heap/冷构建日志与旧 .next）；失败尝试也保留，不混成通过。
最终白名单/冻结字节核对留在 `final-state.json`；所有 checks 都是实施自检，独立 Review 未执行。

**恢复/未执行。** 下一步先基于本次未提交 WIP 做独立 Review，有 finding 才在本轮范围返修；
PR #1 历史 APPROVED 不覆盖本轮。未 commit/push/merge/发布、未连真实 AI/支付/registry/SSO，
未做 D1b 存量演练。阶段 4 只按实际启用插件的产品口径推进，Nano 专属决策不作为通用底座阻塞项。
不自动跨阶段或解除外部门禁。当前没有其他并行 writer。

## 验收入口

- 当前事项和恢复顺序：[`TODO.md`](TODO.md)
- 外部验收准备：[`docs/external-acceptance.md`](docs/external-acceptance.md)
- 架构边界：[`docs/platform-architecture.md`](docs/platform-architecture.md)
- 迁移计划：[`docs/plans/2026-11-04-nexty-platform-migration.md`](docs/plans/2026-11-04-nexty-platform-migration.md)
- 测试、隔离 PG 与历史口径：[`docs/agent-review-loop.md`](docs/agent-review-loop.md)
- canonical migration：[`docs/migrations-canonical.md`](docs/migrations-canonical.md)

## R1 P1 返修交接（2026-11-21，待独立 Review）

公开 P1 只涉及 runtime 直接对象在入口擦除 token/service 关联。已采用维护成本更低的
factory-only 合同：`definePlugin` 返回带名义 brand 的受约束插件，`createRuntime` 拒绝直接对象及
展开副本；合法异构插件、`requires/context.get` 推断和 setup/start/stop/close 顺序保持。
runtime 尚未发布，故直接对象 TypeScript API 的兼容影响是为定义包进 `definePlugin`；仓库现有真实
consumer 均由 `definePlugin` 或 PG 工厂构造。

`Capability<T>` 现为不变，已关闭 `Capability<number>` 扩宽为 `Capability<unknown>` 后用原 token
读回错误服务的同类路径。PG `/composition` 仅增加 `TSchema extends Schema` 并把
`Capability<DatabaseClient<TSchema>>` 绑定到实参 schema；未改运行逻辑、DB ownership、迁移、
Auth 或财务行为。

精确写集、确切 PG diff、修前真实 tarball 红例、修后定向绿例和兼容面详见
`/private/tmp/nexty-independent-review-20261121-4vesjp6z/implementation/repair-r1.md`。
修后完整 tarball 验收未重跑：共享 pnpm store 已在
`repair-r1-post-runtime/sample-plugin-6GJR0y/disabled-install.log` 返回 `ERR_PNPM_EPERM`；
按规则未重试或换方式绕过，由主会话在 `require_escalated` 控制点串行代跑。根门禁、两个样板、
默认堆冷构建、PG/HTTP/Docker 和正式 Review 同样尚未在本节点执行。

当前 HEAD `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`、index 空、既有 WIP 保留；不自行
APPROVED，不 commit/push/merge/deploy。源码已停写并停在本轮独立 Review 入口。
