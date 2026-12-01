# 技术架构与关键链路

本页维护跨模块技术设计、责任边界和关键时序，依据当前工作树源码整理。功能范围用
[F01～F11](product-overview.md)关联；**当前完成度、问题单、实测数字、独立批准和恢复顺序
只在 [TODO](../TODO.md) 维护**；未来改动仍须按该处的验收与独立 Review 边界重新绑定证据。
精确 API/命令参数留在就近手册，迁移逐项合同以冻结原件为准。

## 阅读导航

- [整体形态与设计取舍](#整体形态与设计取舍)
- [目录与包职责](#目录与包职责)
- [依赖与可选能力](#依赖与可选能力)
- [插件装配与资源生命周期](#插件装配与资源生命周期)
- [数据库迁移、接管与启动](#数据库迁移接管与启动)
- [认证、工作区与席位链路](#认证工作区与席位链路)
- [Commerce 事务与支付链路](#commerce-事务与支付链路)
- [可选 Nano 任务链路](#可选-nano-任务链路)
- [参考应用、界面与构建](#参考应用界面与构建)
- [产物消费、发布与版本回退](#产物消费发布与版本回退)
- [上游更新与定制保护边界](#upstream-update-boundaries)
- [新功能接入方式](#新功能接入方式)
- [信任与故障边界](#信任与故障边界)
- [源码导航](#源码导航)

## 整体形态与设计取舍

平台采用**模块化单体**：领域能力拆成可消费包，每个产品在自己的进程和数据库中显式装配。
包是代码复用边界，产品是配置、数据、部署与运行策略边界。当前不要求独立微服务、跨库事务或
集中插件控制面；需要这些形态时应先明确真实负载、运维成本与合同。

```mermaid
flowchart TD
    Product["产品：路由 / 界面 / 配置 / 自有表"] --> Compose["产品 composition：选能力、注入端口"]
    Product --> Framework["UI / Next 适配"]
    Compose --> Host["可选 runtime host：依赖与生命周期"]
    Compose --> Domain["Auth / Commerce / 可选功能领域"]
    Host --> Domain
    Host --> PG["PG adapter / 公共装配"]
    Domain --> Ports["存储、身份、邮件、时钟等端口"]
    PG --> Ports
    PG --> DB[("本产品 PostgreSQL")]
    Compose --> External["明确子入口接 SDK / 外部服务"]
```

图中的 host 是公共装配路径之一；同步兼容工厂仍可直接被现有应用使用，不能据此声称整个
参考应用都已异步 host 化。领域定义业务规则和端口，PG 实现持久化，Next 处理框架上下文；
产品将它们接起来。平台包不反向导入 `apps/web`。

| 选择                               | 原因与代价                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| TypeScript + 公开 ESM/声明入口     | 让消费者通过产物获得类型合同；仍需验证第三方声明和实际安装图，类型不提供运行期安全沙箱 |
| pnpm workspace + Turbo             | 仓内统一依赖/任务顺序；workspace 可解析不证明发布后可用，必须另建 tarball 消费者       |
| PostgreSQL + Drizzle + postgres.js | 显式 schema 与事务满足账本、迁移及任务一致性；SQL 合同和驱动行为仍需 PG 实测           |
| Better Auth + 端口注入             | 复用认证协议实现，平台提供组织/权限接线；邮件、注册政策和业务奖励留给产品              |
| 显式插件图，工厂构造               | 在资源创建前发现错误依赖，类型和生命周期可理解；不提供自动发现、动态市场或热卸载       |
| 每产品独立数据库                   | 降低表结构和业务策略耦合；共享 PG 实例仍共享容量、连接、备份和故障域                   |
| 显式迁移 + 启动只读 gate           | 分离 DDL 权限和服务启动，拒绝隐式结构变化；运维必须另行安排迁移与回退                  |
| 最小公共能力，产品保留策略         | 新功能无需复制整套应用；若只有一个消费者，避免提前提炼产品调度/UI/运营政策             |

## 目录与包职责

| 目录                         | 职责                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/web`                   | 参考产品：Next 页面/actions/API、品牌、价格目录、composition、自有 CMS/反馈迁移、运行策略 |
| `packages`                   | 可复用合同、领域、adapter、UI 与工程配置；公开范围由每包 exports 决定                     |
| `fixtures/sample-auth-app`   | 私有 Auth + 组织消费者模板与隔离验收 runner，独立消费 tarball                             |
| `fixtures/sample-plugin-app` | 私有文本插件及选中/未选消费者，验证通用插件装配                                           |
| `release`                    | 产物准入、检查、manifest、发布演练、回读与提升门禁                                        |
| `scripts` / `test`           | 依赖边界、消费者锁、隔离 PG，以及领域/包/路由/工程验证入口                                |

下表是公共候选包的职责导航，**不表示已发布到 registry**。机器准入只维护在
[release/packages.json](../release/packages.json)，这里不另定版本或发布授权。

| 包                            | 职责与公开入口                                                                         | 使用说明                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `@sunpcm/niu-contracts`       | 跨包标识、错误、原语及类型合同                                                         | [README](../packages/contracts/README.md)                |
| `@sunpcm/niu-utils`           | 无产品环境的纯工具；React 样式辅助归 UI                                                | [README](../packages/utils/README.md)                    |
| `@sunpcm/niu-auth`            | 认证工厂、组织/权限策略、服务端 guards；`/client`                                      | [README](../packages/auth/README.md)                     |
| `@sunpcm/niu-commerce`        | 订单、订阅、双桶积分领域；`/providers/stripe`、`/providers/creem`、`/providers/paypal` | [公开入口](../packages/commerce/src/index.ts)            |
| `@sunpcm/niu-db`              | 显式 Drizzle/Postgres 连接工厂                                                         | [README](../packages/db/README.md)                       |
| `@sunpcm/niu-persistence-pg`  | `/migrations`、`/schema/*`、`/auth`、`/commerce`、`/nano`、`/composition`              | [README](../packages/persistence-pg/README.md)           |
| `@sunpcm/niu-runtime`         | 无框架的能力 token、插件依赖图与生命周期，零运行依赖                                   | [README](../packages/runtime/README.md)                  |
| `@sunpcm/niu-next`            | Next 的 server/cookie/request/React 适配；`/client`                                    | [README](../packages/next/README.md)                     |
| `@sunpcm/niu-ui`              | React 组件、hooks、主题与预编译 CSS                                                    | [README](../packages/ui/README.md)                       |
| `@sunpcm/niu-feature-nano`    | 可选任务领域；Google `/provider/google` 与 `/react` 分入口                             | [README](../packages/feature-nano/README.md)             |
| `@sunpcm/niu-prettier-config` | 可独立消费的 Prettier/Tailwind 插件配置                                                | [配置](../packages/configs/prettier-config/package.json) |

内部 Mail、根应用、fixtures/templates 与非准入配置包不自动成为发布物。生成器原始许可不覆盖
迁入资产；许可与 NOTICE 的处理规则留在[发布手册](../release/README.md#准入产物与许可)。

## 依赖与可选能力

对应 [F01](product-overview.md#f01)、[F05](product-overview.md#f05)、[F06](product-overview.md#f06)。
可选能力必须同时考虑三张图：**npm 安装图、JS/声明导入图、数据库迁移图**。其中一张变小，
不意味着另外两张自动变小；运行期开关也不会阻止静态 import 求值。

| 边界               | 当前约束                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 纯领域 / 根入口    | 不偷偷初始化数据库、不读取产品 env；SDK 和框架依赖从明确子入口进入                                                |
| PG 根与 migrations | 根只导出迁移能力，不聚合 Auth/Commerce/Nano 适配器或整份 schema                                                   |
| PG 必需依赖        | 运行依赖是 Contracts、postgres；Drizzle 是必需 peer                                                               |
| PG 可选 peer       | Auth、Commerce、Nano、DB、runtime、Better Auth 均为 optional peers；开发依赖仍供本仓构建使用                      |
| PG `/composition`  | 此入口静态使用 Auth、DB、runtime、Better Auth；选择它就必须提供相应 peers，不能把每个导出工厂视作可单独无依赖加载 |
| Nano 子入口        | 根领域仍依赖 Commerce；Google SDK 与 React 是 optional peers，分别选 provider/react 子入口才需要对应能力          |
| UI 与 Next         | UI 的 React peer 不等于强带 Next/PG/SDK；Next 适配不拥有领域权限政策                                              |
| 产品装配           | 应用只导入自己选择的能力；路由、UI 与配置须一起匹配，不靠 `enabled=false` 隐藏安装副作用                          |

Auth-only 样板直接消费 Auth、Next、DB、PG、runtime 及所需第三方 peers，Contracts 随依赖闭包进入；
不装 Commerce/Nano。静态席位的查询只读身份与组织表，不需要支付表。
反过来，即便 npm 没装支付 SDK，选择含积分的 DB profile 仍会包含它的物理支付表依赖，见下节。

同一逻辑能力的提供方和消费者须共享 token 与兼容的 runtime 实例。重复装载 runtime 副本或分别
创建同 ID token 并不保证互认；稳定字符串 ID 用于诊断，实际服务身份还包含 symbol。

消费者 manifest 只声明自己选择的平台包与子入口，以及这些选择需要的 peer。根锁可以提供 registry
metadata、integrity、版本和已审核的 peer context，但不能把根工作区整张可选能力图复制给消费者。
生成消费者锁时应按实际选择重建闭包：保留硬依赖、必需 peer、已选择的 optional peer、
`optionalDependencies` 及平台 `cpu/os` 标记；optional peer 可以缺席，出现时必须满足范围。
确需兼容例外时，只接受精确的父包版本、peer 和 provider 组合并显式记录，不能用全局放宽。

安装别名是锁引用边界：当 manifest 的安装名与真实包名不同，snapshot 依赖、peer 边和 direct importer
仍须指向真实包名及其最终 peer/patch context；snapshot key 使用真实包名。alias 只能满足使用该
安装名的依赖，不能据此冒充真实包名下另一个 peer 的 provider。缺失、歧义或不兼容的必需路径应
fail closed。安装大小、修前/最终诊断数量与批准结果只在 [TODO](../TODO.md) 维护。

## 插件装配与资源生命周期

对应 [F06](product-overview.md#f06)、[F09](product-overview.md#f09)。精确用法见
[runtime README](../packages/runtime/README.md)，下面解释设计与顺序。

`createCapability<T>` 创建带稳定 ID 与独立 symbol 的能力 token；`Capability<T>` 的类型参数保持
不变，避免把 number 能力扩成 unknown 后配入 string 服务。异构依赖列表用不带服务泛型的
`CapabilityToken` 表达，获取服务时仍用原 typed token。

插件必须由 `definePlugin` 或调用它的公共工厂创建。名义类型阻止直接对象绕过服务类型匹配，
运行期 private slot 检查在 validate/setup 前拒绝裸对象、spread/assign 副本。
这不验证任意 JavaScript payload 的实际类型，也不能抵御恶意可信代码或显式不安全类型断言。

```mermaid
flowchart TD
    Input["产品显式传入工厂插件"] --> Brand["验证工厂身份"]
    Brand --> Graph["重复 ID / 缺依赖 / token 冲突 / 环检查"]
    Graph --> Validate["拓扑序执行全部同步 validate"]
    Validate --> Setup["拓扑序 setup，保存已返回实例"]
    Setup --> Start["全部 setup 成功后，拓扑序 start"]
    Start --> Ready["返回 host，按 token 获取能力"]
    Setup -- 失败 --> Stop["逆序 stop 全部已返回实例"]
    Start -- 失败 --> Stop
    Ready -- close --> Stop
    Stop --> Close["逆序 close 全部实例，清空服务"]
```

`validate` 负责同步纯配置检查，不应创建连接或定时器；全部配置验证结束才进行 setup。
setup 的 `context.get()` 只允许访问直接声明在 `requires` 中的能力，不是任意全局服务定位器。
所有 setup 完成后才启动服务，因此插件的 stop 必须兼容尚未 start 的实例。

关闭分两轮：先把所有实例按逆拓扑 stop，再按逆拓扑 close，避免依赖仍接工作时底层 DB 已关。
进入 closing 后 host.get 拒绝，但之前借出的服务引用仍存在，由它自己的 stop 拒绝新工作。
重复和并发 host.close 复用同一个 Promise。某处清理失败不阻止其他清理；初始化原错与清理错误保留，
单独初始化失败保持原异常。**setup 中途尚未返回的部分资源不在 host 登记，由插件自己释放。**

PG 公共装配将资源所有权明确化：

- `createOwnedPgDatabase` 创建并幂等关闭自有 handle；DB 插件先等待应用提供的只读 check，再创建 handle。
- `assemblePgAuth` 保留同步路径，复用公开 schema 与 Drizzle adapter。
- `createStaticPgAuth` 把同一 seats 参数同时交给 Auth billing 与 PG 补偿查询，避免两套席位口径。
- Auth 插件依赖 DB token、复用配置校验，借用连接，不重复关闭 DB。schema 泛型沿 token 传递。

host 不接管进程信号、HTTP 路由、持久化 profile 或停机宽限期。产品负责先停止入口，再停止能力和
释放自有资源。当前文本样板先关闭 HTTP 再关 host；Auth 样板先关 HTTP，再关 host，最后关 Next。
这套顺序提供资源管理基础，不自动实现远端任务的在途排空。

### 可选生命周期观察

`createRuntime(plugins, { observer })` 是向后兼容的可选第二参数。observer 在 `validate`、`setup`、
`start`、`stop`、`close` 的完成点收到冻结事件
`{ phase, plugin, status, durationMs, code? }`：`plugin` 是已校验的能力稳定 ID，成功时没有
`code`，失败时为对应阶段的固定 `*_failed`。事件不携带 Error、message、stack、配置或业务 payload。
初始化未到达的阶段不会伪报完成，已经进入 rollback 的 stop/close 仍按原顺序记录。

同步抛错会被 runtime 边界忽略；异步 reject 在调用点立即挂接 handler，不延迟或改写宿主生命周期。
因此 observer 不能替换原业务异常、改变停止顺序、产生未处理拒绝或成为业务结果依赖。未配置时既没有
事件记录，也没有环境读取、全局 host、SDK 或运行依赖。

Auth fixture 只把固定的两插件 ID 映射到编译期 label，记录计数、错误数、总耗时、最大耗时和稳定
错误码，不保存无界事件数组。启动兼容检查、数据库兼容检查、Auth/工作区 HTTP 结果和 runtime
生命周期分别接入；fixture 不声称每条业务 DB 查询都已插桩。页面请求与服务端进程各自使用进程内
`Symbol.for` 状态，不以全局单例替代平台 runtime。

默认 sink 通常在每次固定 bucket 更新时尝试向 stdout 写一行脱敏 JSON，字段仅为
`schemaVersion/kind/label/count/errorCount/totalDurationMs/maxDurationMs/lastErrorCode`。若
`write() === false`，默认 transport 停止继续排队，只按固定 label 保留待发送标记；stdout 恢复并触发
`drain` 后，再合并输出各 label 的最新累计 bucket。因此中间记录可以丢弃，累计计数保留，但不保证
逐事件日志、完整事件保留或持久化。stdout 已关闭或发生 EPIPE 时，默认 transport 降级丢弃日志，
不改变业务返回值或生命周期；它只保留固定的 transport 错误/`drain` 监听，不按事件增加 listener，
也不安装全局异常处理器。

宿主可通过 `setObservationSink({ write })` 注入自己的可消费 sink，自定义 sink 仍按原逐条调用语义
运行。显式父 IPC `snapshot` 仍是可选的事件计数快照接口，停止完成时再发送最终快照；正常 UI 没有
debug/metrics/OTP 查询端点。合成 OTP 继续走独立父子 IPC 收件箱，实际 URL、cookie、token、SQL、
连接串和业务 payload 不进入任何观察字段。sink 抛错被隔离，异步拒绝会被消费；该 fixture 不提供
告警、持久化、导出保留或排空。

<a id="6-migration-profile-与数据库合同"></a>

## 数据库迁移、接管与启动

对应 [F05](product-overview.md#f05)。逐项 SQL/元数据/接管指纹以
[冻结迁移合同](migrations-canonical.md)及包内 `legacy-reference` 为准，本页不重列它们。
上方旧锚点保留给冻结合同的原有链接。

### 模块、profile 与物理结构

迁移模块是 append-only 清单，planner 在执行前展开依赖闭包并拒绝未知模块、重复和环。
profile 是明确的模块选择，不随运行时开关重写；已经创建的表不会因为关掉插件而被自动删除。

| profile             | 选择及结果                                                    |
| ------------------- | ------------------------------------------------------------- |
| `minimal`           | 无业务模块，只初始化迁移元数据                                |
| `auth`              | 身份、组织和归因能力                                          |
| `auth_credits`      | Auth + Payments + Credits；积分的订单外键使支付表成为物理依赖 |
| `nano_payments`     | Auth + Payments + Credits + Nano                              |
| `nano_payments_cms` | 参考应用在上一 profile 基础上追加产品自有 CMS/feedback 模块   |

物理依赖为 `payments → auth`、`credits → auth + payments`、`nano → auth + credits`。
参考应用的自有模块在
[apps/web/src/lib/db/product-migrations](../apps/web/src/lib/db/product-migrations)，不在 PG 包中；
产品计划将其与平台模块放进同一 runner，避免复制平台表 DDL。

### 显式迁移与旧库接管

活跃产品入口是 [apps/web/scripts/migrate.ts](../apps/web/scripts/migrate.ts)。它先 SELECT
核对数据库、用户与 `public._n2` relation kind；普通表/分区表的旧 journal 才进入接管分支，
view 等对象不能冒充；没有旧 journal 才按新安装路径执行 canonical runner。

```mermaid
flowchart TD
    CLI["显式产品迁移 CLI"] --> Identity["数据库 / 用户 / 旧 journal 身份核验"]
    Identity --> Mode{"是否存在合法旧 journal 表"}
    Mode -- 否 --> New["展开模块计划 / 校验版本与 checksum"]
    New --> Tx["单事务 advisory lock + DDL + journal/profile 登记"]
    Mode -- 是 --> Take["要求旧 DDL 入口已停用；核对冻结 PG16 合同"]
    Take --> Meta["接管只补 _niu 元数据，不重跑业务 DDL"]
    Tx --> Done["提交；失败回滚"]
    Meta --> Done
```

旧 runner 与新 runner 的锁域不同，**新锁不能阻止旧应用继续写 DDL**。运维必须在接管前停用旧
DDL 入口；接管检查不等于已完成线上停写或真实存量升级。结构接管也不替代业务数据映射和对账。
冻结 SQL/module/meta/legacy-reference 不通过改写来适配不符的旧库。

### 只读启动兼容 gate

启动检查核对 journal、逐模块合同、profile activation 与必要表/enum/sentinel，只读 SELECT，
不自动迁移。public view 不作为目标表通过。连接配置、SSL、池大小和平台识别由应用提供，
包导入不自动连库；借用连接与自有连接必须分别管理。

```mermaid
sequenceDiagram
    participant Product as 产品启动器
    participant Gate as 只读兼容检查
    participant DB as 合成或已授权产品库
    participant App as 框架 / host
    Product->>Gate: 指定期望 profile / 合同
    Gate->>DB: SELECT journal / contract / 结构标识
    DB-->>Gate: 检查结果
    alt 不兼容
        Gate-->>Product: 拒绝继续
        Note over Product,App: 不执行 DDL；产品报告失败并退出
    else 兼容
        Gate-->>Product: 通过
        Product->>App: 按产品启动时序继续
    end
```

两个产品启动时序不能混写：

| 消费方          | 实际顺序与保证                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 参考 `apps/web` | Node 真实运行阶段 instrumentation 先做产品 gate，再 Sentry，再 Nano bootstrap；gate 失败 exit 1。Next 可能已 bind/打印 Ready，因此不承诺失败前绝无端口监听 |
| 参考构建/导出   | 不运行上述业务 DB gate；edge instrumentation 单独加载其 Sentry 配置                                                                                        |
| Auth 样板       | custom server 在 app.prepare/listen 前执行 databaseReady；后续 lazy host 的 DB 插件也执行 check，之后创建自有 DB/Auth                                      |

npm 包版本、模块 version、模块 contractVersion、总体 DB contract 与激活 profile 是不同层次。
包升级不能自动视为数据库升级；没有通用 down migration。回退前先判断旧应用是否接受当前合同，
必要时使用经过验证的备份恢复/前向兼容方案，不能删除旧账本或降级冻结 SQL 来“回退”。

## 认证、工作区与席位链路

对应 [F02](product-overview.md#f02)、[F03](product-overview.md#f03)、[F08](product-overview.md#f08)。
Auth 工厂按 capabilities 创建所选 Better Auth 能力；邮件、signupGuard、奖励、Redis、request
signal、站点与可信来源由应用注入。缺少已选能力的必需配置在装配校验中拒绝。
静态 billing 让组织管理不必依赖 Commerce，也不等于用伪造订阅绕过收费。

### 登录与敏感操作

登录 HTTP 由产品路由交给 Auth handler；adapter 使用公开 Auth schema，OTP/Magic Link 通过
产品邮件端口送出。Next 适配层只处理 headers、cookies、React.cache 与 handler，不决定业务角色。
参考应用验收保留真实 product/Resend SDK 调用路径，只把 SDK base URL 指向父进程持有的 loopback
HTTP 内存 mail sink；这是参考应用收信，不是父子 IPC。独立 Auth 样板才用合成 IPC 收件箱而非真实
发送。两种合成收件都不对外提供生产 HTTP 查询 API。

```mermaid
sequenceDiagram
    participant Caller as 请求 / 页面 action
    participant Guard as Auth guards
    participant Auth as Auth session API
    participant Policy as PG policy store
    participant Business as 产品资源操作
    Caller->>Guard: 获取 fresh 身份 / workspace
    Guard->>Auth: getSession，禁 cookie cache 与 refresh
    Auth-->>Guard: session + user
    Guard->>Policy: 重读封禁状态
    opt 存在 active organization
        Guard->>Policy: 核对当前 live membership
    end
    Guard-->>Caller: 可信个人或组织上下文 / 无会话
    Caller->>Business: 按真实 subject 与资源归属执行授权
```

常规 getSession 可用于页面呈现；敏感操作必须用 fresh 通道，不能长期信任客户端角色或 cookie
内旧状态。memoizer 仅允许请求内复用，不能跨请求缓存可信角色；admin/superadmin 判断也走 fresh。
客户端 SDK 的成功与失败结果必须分别检查 `data` 和 `error`：成功 `data:null` 才表示无会话；
返回 `error` 或网络抛错表示暂时无法确认，不能冒充用户主动退出。失败时清除陈旧账号展示，只使用
本地稳定提示，并提供重新检查会话或退出重试入口；SDK 的 message、响应正文和异常文本不进入 UI 或日志。

### 客户端确认状态与工作区切换

客户端读取必须按结果来源分层，不能只看 Promise 是否 resolve：

- 只有 `error:null` 且 `data` 符合该 endpoint 的预期结构，才可标记读取成功；`getSession` 的明确
  `data:null` 才表示确认无会话，organization/member 的 `null` 只表示对应的“无当前对象”，不能推成
  整个账号退出或授权拒绝。
- 显式 `error`、已知 401/403 与非授权业务拒绝是失败；网络丢包、响应截断、hook 被拒后仍以
  `void` resolve、缺少预期 data 或其它无法归类的结果都进入 unknown。unknown 是可恢复的未确认，
  不是成功、无会话、已退出或授权拒绝。
- Better Auth hook 的 refetch 即使最终 resolve，也可能没有可判定的 data/error。需要把读取成功用于
  安全或恢复决策时，组件应保留底层公开结果，或通过公开 imperative API 读取并检查返回值；hook 的
  resolve 本身不能清锁、换确认状态或作为“无数据即成功”的证据，也不读取私有 query/store。

确认 mutation 成功后，页面状态至少包含 mutation 已确认与刷新是否完成两个维度。已确认结果按当前
`organizationId + userId` 绑定；后续成员/概览刷新失败时保留“操作已成功但刷新失败”、现有输入锁和
重检入口，只重试读取，不重放原 mutation。没有 confirmed mutation 时才显示普通读取失败。scope
匹配的 snapshot 在读取 pending/重试期间仍用于恢复展示；组织或用户键变化后，旧 snapshot、旧错误
提示与旧 retry 不能跨到新 scope。

成员和团队快照还必须核对返回值中的实际 organization/user，key 正确不能替代内容校验。组织切换
后不能把甲组织数据用于乙，也不能把旧恢复动作发送给新组织。安装版 Better Auth 的 `set-active`
会通知 active organization/session signal，但不保证通知 active member signal；因此新 TeamDashboard
挂载或 org:user scope 变化时，应用需用公开的 active-member refetch/显式读取同步本人成员状态，
再让 scope 严格 guard 决定是否展示团队数据。读取 pending/恢复请求期间不能因暂时 pending 卸载仍与
scope 匹配的确认状态。

普通 organization/member null、401/403、ban 或无效 member 必须 fail closed，隐藏陈旧团队数据、
成员操作和邀请入口。已确认本人 leave 是独立的安全恢复状态：团队卡可以卸载，但父级保留只调用
`setActive(null)` 的恢复入口，不能恢复已失效成员、邀请或团队操作，也不能重放 leave。网络 unknown
仍按未确认、可重检处理，不升级成授权拒绝。

`getWorkspaceContext()` 在 active organization 已不是 live member 时，将 organizationId 降为
`null`，返回个人上下文；**它本身不是统一抛 403 的组织授权器**。组织资源/actions 必须进一步
按实际 subject 与目标资源核对归属，不能把客户端传入的 userId/organizationId 当可信身份，
也不能把“降为个人”解读为仍可读取原组织数据。
页面展示可以使用 cookie cache；权限仍只认 fresh session 与 live membership。撤会话后落在同源
公共首页、或 Header 暂时显示缓存姓名，都不授予团队数据，敏感读取/写入必须由 fresh guard 拒绝。

### 组织席位与并发补偿

邀请、接受邀请、加成员先做 policy 预检。Better Auth 完成原始新增后，PG policy store 另开补偿
事务，取得组织级 `org-seats-<id>` advisory lock，在同一连接/事务内重读席位、成员和未过期 pending
邀请，超额时只删除本次新增 ID；补偿事务提交后才报告超额。

原插入与补偿**不在同一大事务**，因此存在短暂超额窗口。它提供并发收敛，不能写成任何时刻都不
超限的强原子预留。应用对更强席位合同有需求时，应另作设计，不能仅改文档提升保证。
接受邀请时，若后置席位补偿返回 403，补偿只删除本次新增的 live member；邀请可能保留 `accepted`
历史状态，旧 session 的 active organization 也可能暂时保留。权限判断始终以 live member 和
fresh guard 的回退结果为准，不承诺 Auth 元数据随补偿全部回滚。

订阅模式可注入 live billing 查询与删除阻塞；固定席位模式由同一 seats 值配对 Auth port 与
PG 查询，避免前置校验和后置补偿不同口径。实时成员检查确认组织归属。读取具体任务或资源时，还需按[团队资源读取规则](product-overview.md#team-resource-read-policy)判断角色与资源归属。

旧 cross-login 页面安全关闭，token/verify/refresh 路由返回 410，不签发长期 bearer，不回显
redirect；这不提供正式 SSO 协议。SSO 的开发和外部条件集中在 TODO 的 SSO-01。

## Commerce 事务与支付链路

对应 [F04](product-overview.md#f04)。Commerce 通过实例依赖接收 productId、catalog、store、
identity、clock、logger、notifier 和提交后调度器。应用负责把当前可信 subject 与产品目录交入，
领域不从产品 env 或任意 caller ID 推导授权。

### 账本与原子性

余额按个人/组织 subject 区分 subscription/purchased 双桶，整数最小单位参与账本运算。
发放、扣减、按原 spendTxId 退款和退款回收保存来源/唯一性；历史订阅权益按当时绑定处理，
不能根据当前价格目录重新推算旧权益。管理员调整还需 fresh 角色、稳定 actor ID 与原因留痕。

普通 Commerce 调用由自己的 store.transaction 开事务。与另一领域共享原子操作时，使用
`coordinatePgCommerce(store, commerce, ({ handle, unit }) => ...)`：

1. 必须是注入该 Commerce 实例的同一个 PG store；coordinate 只在它自己的 db 上开启事务。
2. `handle` 是该次真实 Drizzle transaction，另一领域 repository 绑定它；`commerce.join(unit)`
   复用同一 unit，拒绝外来/已结束的 unit 或在活跃上下文另开 Commerce 事务。
3. 扣退费、领域状态和关联标识在一次提交中成功或整体回滚，不是两个连接各自“成功”。
4. 成功提交才 flush 提交后任务；回滚丢弃任务。事务主体异常或关闭后不能继续借用该 unit。

### 提交后副作用与支付提供方

提交后通知/邮件通过注入的 scheduler 运行，避免事务未提交就发送。这里是**内存中的提交后队列**，
不是持久化 outbox；提交后进程崩溃或 scheduler 失败不能保证通知必达，亦不能撤回已提交账本。
也没有自动提供通用 webhookInbox 表。需要可靠投递时必须显式设计持久化合同，不能假定已有。

提供方 SDK 由 Stripe/Creem/PayPal 子入口接入，产品拥有 secret、价格映射、callback/webhook 路由。
付款事件进入对应 adapter 后按来源绑定、幂等与状态合同调用领域；PayPal 包含 pending capture、
互动捕获授权和超期对账。关闭新购买不等于可丢弃存量订阅/退款事件，也不应误捕获新款。
重复/乱序/签名/HMAC 的本地合同验证与远端 sandbox 实际扣款是不同验收，结果只见 TODO。

## 可选 Nano 任务链路

对应 [F10](product-overview.md#f10)。这是保留的任务型外部服务案例；下面说明现有资金安全合同，
不将其变成通用插件的必装运行时。领域在 feature-nano，PG repository/coordinator 在 PG adapter，
进程调度、环境、HTTP 与产品权限仍在 `apps/web`。

```mermaid
sequenceDiagram
    participant HTTP as 产品请求
    participant Coord as PG coordinator
    participant DB as 同一产品库
    participant Worker as 应用 dispatch/runtime
    participant Provider as 可选 provider
    HTTP->>Coord: 可信 subject + requestKey 接纳
    Coord->>DB: 同事务：去重 / 扣积分 / task / active job / 待派发状态
    DB-->>HTTP: 提交后的 task
    Worker->>DB: 短事务 claim，记录 owner/token/state
    Worker->>Provider: 事务外请求
    alt 得到可持久化结果
        Worker->>DB: 校验 claim 后暂存结果
        Worker->>Coord: 完成收尾
        Coord->>DB: 同事务：结果 / 终态 / active job 清理
    else 确定失败或允许取消
        Worker->>Coord: 失败 / 取消
        Coord->>DB: 同事务：CAS 终态 / 必要退款 / 清理
    else 结果不确定
        Worker->>DB: CAS 标记 unknown，保留恢复机会
    end
```

接纳的 requestKey、spendTxId、任务与 active job 关联在同一事务内；claim 的 owner/token/state
作为 fencing，旧实例不能覆盖新领取或终态。远端请求始终在数据库事务外，避免长持锁。
queued 可以取消；成功、失败、取消及 unknown 到期收敛的关键状态与必要资金变化共享事务。

网络异常不一定证明 provider 没收请求，不能据最终 ECONNREFUSED 或重定向后的错误就立即
退款/重发。unknown 不盲重发；无持久结果且进入 unknown 超过阈值后，以 CAS 转 failed 并同事务
退款，竞争中的已暂存结果按既有守卫处理，避免同时退款与交付。参考应用默认阈值为十五分钟，
这是产品策略，不是所有插件的固定合同。

参考 scheduler 依次处理 queued dispatch、staged result finalize、stale-in-flight 标 unknown、
expired unknown 收敛，各步失败隔离。关闭新接纳后仍可读历史/收尾，缺 provider 不阻止已有
staged/stale 的恢复。active-job 外键避免关联对象被
在途删除而孤立。当前并发上限是进程内限制，进程信号停止领取不等于完整在途排空。

任务列表、详情和图片共享 PG 读取条件。列表在排序和分页前按产品、当前工作区、实时成员关系及[团队资源读取规则](product-overview.md#team-resource-read-policy)过滤。团队任务由组织持有，普通成员的发起人身份来自原扣费流水。服务端按 PG 微秒时间和任务 ID 排序，新游标以文本绑定六位小数时间后交给数据库解析，避免 JavaScript Date 截断。旧游标可从仍然可见的锚点找回精确时间，锚点消失后只能使用旧游标的毫秒边界。

客户端按账号和工作区隔离任务状态，在页面重新聚焦或手动刷新时重查权限。列表、详情和图片均使用私有且禁止存储的 HTTP 响应。写操作完成后，回执中的任务信息同样需要读取授权。[接口与消费约定](../apps/web/src/lib/nano/CLAUDE.md)

coordinator 端口、调度与产品策略尚未全部下沉；是否提炼由真实第二消费者和插件需求触发，
对应后续单号见 TODO。新建普通插件不应复制 Nano 的账本、Google SDK 或调度循环。

## 参考应用、界面与构建

对应 [F07](product-overview.md#f07)、[F01](product-overview.md#f01)。UI 包提供组件、hooks、主题和
预编译 CSS，Next adapter 提供框架上下文；应用仍拥有页面布局、Link/Toaster 主题注入、品牌、
语言、SEO、价格、邮件及运营规则。组件存在不代表全组件可访问性或全产品浏览器验收已完成。

参考应用只通过公开的 `@sunpcm/niu-ui/styles.css` 消费 UI 包样式。该文件提供 UI 主题和预编译
fallback；应用入口先加载它，再由唯一一次 `@import "tailwindcss"` 生成应用最终 utility 表。
应用 Tailwind 通过 `@source` 扫描已安装包的公开 `dist` JavaScript，而不是读取 UI 私有源码，使
应用与 UI 组件引用的 class 进入同一候选集并按统一顺序生成。这样 `hidden/md:flex`、
`hidden/lg:flex` 与 `lg:hidden` 的响应式状态不会因两套 utility 表的加载先后互相覆盖。重复引入
Tailwind 或只移动预编译表不能消除相反方向的风险；该合同不改变 Sidebar 或 Header 的服务端权限
与产品业务规则。桌面 Sidebar、Header 双断点和窄屏 Sheet 均需由真实浏览器可见性断言覆盖。

窄屏 Header 菜单应同时约束到 viewport 的可用宽度，并让姓名、邮箱等长文本在 `min-w-0` 容器中
完整换行，头像等固定内容保持尺寸。不能用隐藏 overflow、省略邮箱或依赖测试文本长度来规避真实
内容溢出；菜单键盘打开、Escape、焦点返回和长内容可读性属于同一基础可用性合同。

`apps/web/src/composition` 是产品接线入口：DB/Auth 复用公共工厂，但保留同步、延迟使用的应用
单例路径；Commerce 注入产品目录与通知，Nano bootstrap 保留产品调度。环境识别、连接池选择
与进程信号属于应用，不隐藏到领域包。
CMS/feedback schema 与迁移、内容编辑/翻译、管理后台、Newsletter、Storage 和 AI demo 目前
仍是应用自有业务或接线。内部 Mail 不作为所有消费者的强制发布依赖。

默认 `build` 与 `analyze` 使用 `next build --webpack`，明确的 Turbopack 可选命令不改变默认。
当前配置仅在生产编译令 `config.cache=false`，降低连续 compiler 阶段间 filesystem cache 对
source/map 对象的驻留；代价是放弃生产缓存复用，开发 cache 保留。Sentry/source maps、Intl、
analyzer 的现有接线未因此被删掉。Google 字体自托管，避免默认构建的远端字体依赖。
构建峰值、历史 OOM 与冷构建证据只记 TODO；heapLimit 不能当整机内存要求，不能将扩堆或局部
编译通过记作默认堆完整成功。

## 产物消费、发布与版本回退

对应 [F08](product-overview.md#f08)、[F09](product-overview.md#f09)、[F11](product-overview.md#f11)。
仓内 build 只证明工作区；对外合同以实际 tarball 的 JS、d.ts、exports、文件与依赖闭包为准。
消费者必须独立安装，不使用源码 alias、越界相对路径、NODE_PATH 或复制参考应用文件补洞。

```mermaid
flowchart LR
    Source["固定源码 / WIP 指纹"] --> Pack["显式候选 build / pack"]
    Pack --> Inspect["inspect / closure / 许可"]
    Inspect --> Compat["Auth compatibility manifest + exact patches"]
    Compat --> Manifest["release manifest + tarball hashes"]
    Manifest --> Consumers["独立 Node / Vite / Next 与样板"]
    Consumers --> Gates["profile / runtime Gate 绑定同一产物"]
    Gates --> Review["独立批准，权限另行核验"]
    Review --> Local["本地 publish / readback / promote 演练"]
```

Auth 样板验证真实 Auth/PG 接入；文本样板提供选中/未选两套安装与导入图、HTTP、生命周期及
严格类型正反例。通用消费者检查 UI/Next/Node 等公开产物。各自有范围，不能互相替代，亦不能用
只检查平台声明零错来冒充第三方整树声明通过。

Auth 的第三方声明兼容修复随包分发生命周期如下：

- `patches/` 与 `compatibility.json` 是源码侧唯一真源；普通包 build 在 TypeScript 输出后生成
  `dist/compatibility/manifest.json` 和所选 patch，`prepack` 复用同一 build。公开
  `@sunpcm/niu-auth/compatibility/manifest.json` 指向该生成产物，tarball 不记录自身 integrity。
- 外部 release manifest 绑定 Auth tarball 的 SHA256/SRI，避免包内自引用形成循环。消费者先校验
  外部 release manifest，再从已校验 tarball 的公开发布入口定位 manifest 和 patch。
- 提取工具只写自有目标文件并保留无关内容。消费者只复制当前安装图实际选择的精确 patch selector，
  写入自己的 `pnpm.patchedDependencies`，再重新生成消费者锁；`patch_hash` 是内容绑定，不是
  “未审查 patch 可安全应用”的证明。
- 供应商版本变化会改变 patch context 和上游运行期事实。升级必须重新核对 JS/d.ts、生成标准 patch、
  重做外部 integrity 绑定，并以新 tarball 的真实消费者和严格声明检查复验，不能只更新 hash。

`consumer-lock.mjs` 从根锁已知的 integrity/registry 快照生成独立消费者锁，离线复现依赖已有
完整内容缓存；缺 metadata/内容应失败，不伪造 registry 信息。锁文件中的 peer context 不等于
运行时实际加载，安装清单和 import 图需分别核实。TypeScript 严格声明检查须在样板 build 生成
`.next/types` 后、真实安装树内执行；任何实际可达诊断都应使检查失败。该结果只覆盖该消费者实际
选择的声明闭包，不推出所有包组合、全部 UI 浏览器或所有第三方声明都已通过。

manifest 绑定 sourceCommit、payload/manifest hash、SRI/sha256 和 DB contract；未提交工作树
还需 WIP 指纹，HEAD 相同不足以绑定候选。提升门禁覆盖 minimal/auth/auth_credits/nano_payments
及 node/vite/next，绑定同一 manifest/payload。稳定产物准备是从已审 tarball 变换版本与内部
精确依赖，再重新核验 manifest，不假装重新构建。

本地发布 CLI 只接受 loopback registry，使用隔离 npmrc/cache/合成认证及持久 receipts；
它不是远端生产发布入口。跨包 dist-tag 更新不具原子事务，中途失败必须逐包核对 receipts/实际
状态恢复；不能宣称全批原子回滚。真实 registry 的权限、许可、回读、升级/回退由 TODO REG-01
约束。完整参数与限制以[发布工具手册](../release/README.md)为唯一操作说明。

### 受控 registry 分发设计

实际 registry、首发包范围、dist-tag 与验证位置只以
[TODO REG-01 决策与条件](../TODO.md#reg-01-方案条件清单方案已确认未发布)为唯一维护处；本段只描述
通用分发边界。候选产物使用明确 SemVer，preview 与 stable 使用分离 tag；上传者只获得目标 scope 的
写角色，独立消费者只获得读角色，凭据由受控 secret 引用注入，发布日志、argv、manifest 和回执不保存
凭据值。网络可达性、组织策略、受众 ACL 和实际权限仍须在获准执行时单独核实。

发布前先绑定已审 tarball 的 SHA256/SRI、`payloadHash`、source/WIP 指纹和 NOTICE/许可审核结果。
真实回读必须由独立消费者完成安装、公开 imports、build/运行与升级；回退计划分别覆盖消费者
版本、包的稳定 tag 与数据库合同，回退演练以实际回读而非本地 receipts 代替。

跨包 tag 更新没有原子事务。发布器要先固定 baseline，逐包写候选 tag 并回读；任一失败均标记
incomplete，只对实际已改包按 receipts 和远端事实恢复，不能承诺全批回滚。Auth 的五个第三方声明
兼容 patch 必须从已审 tarball 的 compatibility manifest 提取，按消费者实际版本/peer/patch
context 写入独立 manifest 与 lock，再重新安装和回读；不得由 registry 发布器静默改写消费者。

现有 `publish-local`/`promote-local` 等命令继续只接受 loopback registry，保持 request guard、
隔离 cache、合成凭据和本地 receipts 的接口，不因 REG-01 设计放宽。未来真实入口应是独立命令与
权限边界，复用已审 manifest 和回读合同，但不得把本地 guard 改成可配置远端目标，也不能把本地
演练结果升级为真实发布批准。

应用回退、包版本回退、tag 恢复、数据库恢复是不同动作：前两者先核对公开 API 和当前 DB 合同，
tag 按真实 receipts 恢复，数据库按迁移章节判断兼容性并使用已验证备份；均不自动删表。

<a id="upstream-update-boundaries"></a>

## 上游更新与定制保护边界

上游模板是参考来源，不是本平台可直接覆盖的工作树。能力去向只见
[产品总览索引](product-overview.md#upstream-capability-map)，来源 SHA、比较结论、待验收项和
未来排序只见 [TODO 上游对比](../TODO.md#upstream-comparison)；本节只维护更新时必须保护的设计。

产品标识保留 `PRODUCT_ID="BiuBiuNiu"`；冻结迁移 SQL/module/meta/legacy-reference 与 PG16 接管
合同按字节保留，存量 `_n2` 库接管前运维须停用旧应用 DDL 入口。扣退费与任务状态同事务，
claim/CAS/unknown 的保守语义保持不变。

| 更新触及的边界       | 为什么会冲突，以及迁入原则                                                                                                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 插件装配与可选依赖   | 上游单体入口会把配置读取、SDK 和业务模块绑在一起。保留[显式依赖与可选能力](#依赖与可选能力)，按公开 exports、端口和资源所有权迁入；不得反向依赖 `apps/web`，或让未选功能重新进入安装/导入/初始化图        |
| 认证与组织           | 保留[认证与席位链路](#认证工作区与席位链路)的可信身份、实时成员校验、最小能力选择及静态 billing 接线；不以单体 Auth/DB 入口替换工厂，也不默认启用管理代登录等敏感产品能力                                 |
| 资金与任务           | 上游账本或 Redis 临时任务实现不能覆盖双桶账本、[Commerce 事务合同](#commerce-事务与支付链路)及[持久任务链路](#可选-nano-任务链路)；产品交互也必须保留单桶调整、原因校验与操作者留痕                       |
| schema 与迁移        | 上游表结构变化只作为需求输入，不能替换冻结原件或在启动时执行 DDL；按[迁移与接管合同](#数据库迁移接管与启动)判断新增模块、兼容性和回退，不能把旧库迁移当文件同步                                           |
| 品牌、语言与运营配置 | 品牌、首页、语言/旧链接回退、打赏开关、价格与历史套餐是产品自有策略；更新模板不得恢复上游默认域名、价目、追踪账号或模型配置。定义见 [F07](product-overview.md#f07)，实际策略以应用配置为准                |
| 构建、字体与兼容补丁 | 不整文件覆盖 `next.config.mjs`、包 manifest 或锁文件；保护[构建取舍](#参考应用界面与构建)和[公开产物/严格声明兼容](#产物消费发布与版本回退)，升级第三方版本时重新验证补丁及真实消费者，而非直接套用来源锁 |
| SSO 与可选 Nano      | 更新不能恢复旧跨站 token 入口；正式 SSO 按独立协议需求处理。Nano 的产品定位只见 [F10](product-overview.md#f10)，不得由模板更新改成基础平台的必装能力                                                      |
| 应用页面与通用插件   | CMS、反馈、PWA、后台及产品调度先遵循现有应用归属；出现稳定合同和真实复用需求后再提炼，不为同步上游把应用策略全部下沉                                                                                      |

后续获准处理新上游版本时，先比较上一次固定来源与新来源的功能差异，再映射到目标层、列出最小
写集及回退方式。平台已经重组包与迁移合同，整仓 merge、原样 cherry-pick 或整文件覆盖均不能作为
默认迁入方法。升级应保留未选能力反例、受影响领域/PG/路由与独立产物消费证据；只有实际获准的
新改动才进入实施和独立 Review，不因阅读本节恢复暂停任务。

## 新功能接入方式

下面是沿用现有架构的接入顺序，不是恢复开工或新任务授权。

1. 在产品总览定义使用结果与 F 编号，TODO 记录状态/单号。明确是纯功能、带存储能力还是外部服务，
   不把 Nano、支付或 Next 当统一前提。
2. 定义小而明确的 typed capability 和领域端口；提供方/消费者共享 token，公开 API 只经 exports。
   产品自己选择模块并拥有 HTTP/UI，避免插件反向导入 `apps/web`。
3. 用工厂提供插件，声明直接依赖。validate 做配置校验；setup 创建自有资源；start 接纳；stop 拒新；
   close 释放。借用资源不关，setup 中途失败自行清理。
4. 有持久化需求才新增 adapter/迁移模块及依赖闭包，显式运行迁移，启动用只读 gate。
   若涉及资金与状态，必须复用真实同事务 unit；远端调用在事务外。
5. SDK、框架与可选 peer 只从明确入口引入。未选场景要验证包不安装/不导入/不初始化/无对应路由，
   不能只检查按钮隐藏或实例 enabled=false。
6. 从 tarball 建独立私有消费者，覆盖最小功能、缺依赖/配置、类型反例和失败关闭。复用现有
   样板 runner 和验收工具，精确执行方式见就近手册，不另建平行流程。
7. 产品选择进程策略、并发/费用上限、日志、数据留存和退出行为。只有出现重复消费者或稳定公共
   合同才继续下沉；将摩擦和阶段拆卡写入 TODO，而非新建另一本进度文档。

## 信任与故障边界

| 边界             | 需要正确理解的保证                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------ |
| 插件与类型       | 可信代码在同进程运行；private brand 与 TS 合同防误装配，不隔离恶意代码，不验证任意 payload |
| 进程与 DB        | 产品进程退出影响它的插件；独立库不消除共享 PG 实例的连接、磁盘、容量与故障风险             |
| 数据库事务与远端 | 原子性只覆盖同库同事务写入；付款/AI/邮件调用及内存 post-commit 队列不受数据库回滚保护      |
| 迁移与旧 writer  | 新锁不等于旧 runner 停用；启动只读 gate 不执行迁移，也不承担数据 cutover                   |
| 权限与呈现       | UI、caller IDs、cookie 旧角色和组织选择都不能替代 fresh 身份/实时成员/资源归属核验         |
| 生命周期与排空   | stop/close 管理已登记资源，不能自动等待/撤销远端在途工作；产品需明确宽限期与结果处置       |
| 发布与验收       | 本地合成合同、独立 Review、真实外部验收、提交/发布各自有证据，互不升级结论                 |

上游更新时的产品标识、冻结资产与资金/任务不变量只见[定制保护边界](#upstream-update-boundaries)。
容量预算、异机备份与恢复演练属于实际部署设计，不以同机副本或“包已拆开”代替灾备。

## 源码导航

| 查什么                        | 当前实现 / 技术手册                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 能力 token、图预检、生命周期  | [runtime 源码](../packages/runtime/src/index.ts)、[接口说明](../packages/runtime/README.md)                                                                  |
| owned DB 与静态 Auth 装配     | [PG composition](../packages/persistence-pg/src/composition/index.ts)                                                                                        |
| Auth 配置与 fresh guards      | [factory](../packages/auth/src/factory.ts)、[guards](../packages/auth/src/guards.ts)、[组织策略](../packages/auth/src/organization.ts)                       |
| 组织补偿与 billing 查询       | [PG Auth adapter](../packages/persistence-pg/src/auth/index.ts)                                                                                              |
| Next 请求适配                 | [Next 入口](../packages/next/src/index.ts)                                                                                                                   |
| DB 显式连接                   | [DB factory](../packages/db/src/factory.ts)、[产品 DB composition](../apps/web/src/composition/db.ts)                                                        |
| 模块、profile、迁移与只读检查 | [迁移入口](../packages/persistence-pg/src/migrations/index.ts)、[冻结合同](migrations-canonical.md)                                                          |
| 产品迁移与真实启动            | [迁移 CLI](../apps/web/scripts/migrate.ts)、[产品迁移目录](../apps/web/src/lib/db/product-migrations)、[instrumentation](../apps/web/src/instrumentation.ts) |
| Commerce 同事务 / 提交后调度  | [PG store/coordinator](../packages/persistence-pg/src/commerce/index.ts)、[领域 context](../packages/commerce/src/context.ts)                                |
| Nano 领域与持久化             | [领域 core](../packages/feature-nano/src/core.ts)、[PG adapter](../packages/persistence-pg/src/nano/index.ts)                                                |
| Nano 产品调度                 | [runtime](../apps/web/src/lib/nano/runtime.ts)、[dispatch](../apps/web/src/lib/nano/dispatch.ts)                                                             |
| Auth 最小消费者               | [样板 README](../fixtures/sample-auth-app/README.md)、[platform 接线](../fixtures/sample-auth-app/template/src/platform.ts)                                  |
| 小插件最小消费者              | [样板 README](../fixtures/sample-plugin-app/README.md)、[application 接线](../fixtures/sample-plugin-app/template/application.mjs)                           |
| 产物与独立消费                | [发布手册](../release/README.md)、[消费者锁工具](../scripts/consumer-lock.mjs)                                                                               |
| 执行与隔离规则                | [测试操作手册](agent-review-loop.md)、[隔离 PG 手册](local-pg-tests.md)                                                                                      |

遇到事实变化时，按 [README 信息归属](../README.md#文档维护规则)更新对应来源。
本页不提供独立批准、发布权限或当前开发状态，恢复入口只见 [TODO](../TODO.md#恢复执行入口)。
