# 阶段 3：组件与可选插件装配（P3-0 r1 已确认设计）

状态：2026-11-21 按用户澄清修订，替代[初稿](2026-11-21-platform-phase3-design.md)。Nano 是此前的
测试生图环节，可不加入主功能；平台目标是后续组件化、插件化，容易接入类似能力。
**用户已于 2026-11-21 确认并授权继续开发；独立 Review 后置。** P2-1 与现有 WIP 保留，不提交或发布。
主仓 `sunpcm/biubiuniu`，分支 `codex/nexty-platform-overnight-20261105`，开工 HEAD `a1f04f9`。
依据为[路线图](2026-11-11-platform-roadmap.md)、[摩擦清单](2026-11-21-platform-assembly-friction.md)
与[现行架构合同](../platform-architecture.md)。本文是确认后的实施目标；实际自检与限制见 TODO/HANDOFF。

## 最小方案

交付 **公开组件包、显式注册、能力可选、统一生命周期**。插件可以只提供前端组件或后端能力，不要求
每个插件都拥有 UI、数据库或后台任务。未选择的能力不应被强迫安装、导入、建表或启动；保持模块化单体、
每产品独立 DB。前端通过公开 React/client 子入口和产品路由接入，不做客户端动态插件解释器。

新增小型 `@sunpcm/niu-runtime`（第 11 个发布物），只提供无框架的依赖排序和生命周期，
接收显式传入的可信插件数组，类型合同随包发布。不把通用 host 放进 PG adapter 或 utils，使未来存储、
内容处理等能力不依赖 Auth/PG/Nano；代价是增加一项发布 allowlist/闭包维护，须同步产物测试。
现有十包保留，不为命名整齐重排目录。

PG 新增独立 `/composition` 或 `/plugins/auth` 子入口封装可选 Auth/PG 装配，不从 migration 根聚合。
Next 只负责 cookie、request signal 与路由/React 适配。环境、产品配置、邮件、页面/导航、进程信号
仍由应用拥有。首轮只从 Auth/PG 两个真实消费者和一个本地小插件提炼 API，不预设通用 AI 工作流。

## 合同与副作用边界

- 插件有稳定 `id`、显式依赖和初始化入口，以及可选 `start` / `close`。通过有类型的 capability token
  或公开工厂传递服务，不以全局单例/任意路径找对象。先写类型用例，避免形成 `any` 服务容器。
- host 在副作用前校验重复 ID、未知依赖、循环和缺所选能力的配置；合法拓扑才初始化。
  显式开启而缺依赖必须失败，不能静默降级；关闭能力不初始化其实现。
- init 失败逆序关闭已成功创建的自有资源，插件自己负责 init 中途未返回资源；全部 init 成功才 start，
  start 失败也逆序清理。保留原始和清理错误。并发/重复 close 复用 Promise，借用 DB 不由 host 关闭。
- 库不注册进程信号。先停止新工作再关闭自有资源；对已有业务责任保持原合同，不擅自退款/丢弃回调。
  远端调用宽限期、强制中断与留存由对应产品确定，不塞进通用 host。
- 显式 import 的模块会按 JS 规则求值，不能声称 `enabled:false` 防止静态 import 求值；未选插件须
  不进入装配 import 图。npm 安装图与数据库 profile 分别验收。
- 插件是可信代码组合，**不是安全沙箱**；不做远程市场、目录扫描、任意 JS、热插拔/卸载、微服务或跨库事务。
  migration 仅 canonical CLI 显式执行，启动只读兼容检查，不通过插件 start 自动建表。

## 拆卡与白名单

| 卡              | 目标与写集                                                                                                                                                                     | 验收                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| S3-1 可选 peer  | PG manifest/必要公开声明组织、根 lock、peer/边界/产物测试、样板 verifier；Auth/Commerce/Nano 改 optional peer，构建 dev deps 保留，Contracts 先保留。冻结 migration 文件不动。 | Auth-only tarball 不装 Commerce/Nano，严格公开 types/import/PG 正常；完整能力仍通过，缺所选 peer 明确拒绝，不靠 skipLibCheck/source alias。           |
| S3-2a host      | `packages/runtime/**`、release allowlist、root lock、产物/边界/类型/生命周期测试。                                                                                             | 重复/缺依赖/环在副作用前拒绝；partial init/start failure 清理，多实例与并发 close 隔离；普通 Node 独立 tarball 消费通过，无框架/PG/SDK 强依赖。       |
| S3-2b Auth 装配 | PG 新 composition/plugin 子入口、exports/dev peers、两端 Auth/DB 薄接线、fixture verifier 与 tests。静态席位只传一个值，工厂配对两只端口。                                     | 参考应用与样板复用公开工厂；OTP/组织/席位/Origin/会话/启动失败 15 项保持；产品 mail/reward/signup/Redis/财务语义不漂移，真资源 close 和失败清理可验。 |
| S3-3 新插件示例 | 私有 `fixtures/sample-plugin-app/**` 或独立 profile、消费者/类型/生命周期用例。可选确定性文本转换等无外部依赖的小能力。                                                        | 显式注册可调用；未选时不安装/初始化、无其路由/UI；产品显式提供路由，插件不改全局；只写插件/配置/界面，不复制应用或 host。                             |
| S3-4 文档       | runtime/PG README、架构/样板说明、TODO/HANDOFF。                                                                                                                               | 两个真实消费者的公开 exports 示例可编译运行，明确产品与共用逻辑，不宣称远端发布或未知第三方插件兼容。                                                 |

每卡先建立失败用例再实现。write set 的实现性小增量在同卡记录；若需改冻结资产、资金/权限或真实依赖，
停止相关部分并列决策。独立 Review 后置不等于批准自己、豁免验收或授权发布。

实施写集补记：S3-2b 仅在 `packages/auth/src/factory.ts` / `index.ts` 提取并公开原有纯配置校验
`assertAuthConfiguration`，供 host 在 DB gate 前复用，原同步 createAuth 继续调用同一规则，未新增认证政策。
S3-3 使用 `fixtures/sample-plugin-app` 的 private 文本转换插件和独立消费者，未新增 Nano 示例。
公开平台声明以 `skipLibCheck:false` 单独检查；现有第三方 Better Auth/Drizzle 声明诊断需独立记录，
不以平台声明检查通过冒称全第三方依赖树严格通过。

## Nano 与业务专属后续

Nano 保留可选领域包/测试示例、现有关闭开关与兼容行为，不新增主功能入口，也不删除历史包/表/账本/路由。
其 coordinator 端口方向、应用 runtime 下沉仅在将来正式插件化该示例时再做，**不是当前必做或阶段出口**。
不增加 Nano 样板，不调真实生图，不让平台以 AI/支付任务账本为固定中心；现有 Nano/Commerce 回归照跑。

unknown 指标、图片留存、团队任务权限、provider 5xx 退款等属于对应可选插件/产品，按需决策，
不阻塞通用底座。通用 host 只提供生命周期/错误传播/可注入日志端口，不自建指标平台。

## 验收、回退、不变量

各卡 writer 停写后串行运行独立 tarball、合成 PG16 零 skip、边界、typecheck、lint、routing、离线
engineering 及参考应用默认堆官方 Webpack 冷构建。auth gate ID 已存在，绑定真实 manifest/payload
证据；新增 host 同步完整发布闭包，不进行真实发布。阶段出口：Auth-only 不牵连生图/计费依赖、两个
消费者复用公开装配、简单新插件可显式接入/移除且资源可核验；新增产品不复制应用/平台源码。

`PRODUCT_ID="BiuBiuNiu"`、冻结 SQL/module/meta/legacy-reference、PG16 接管合同保持原字节；
存量 `_n2` 接管前停旧 DDL；扣退费/任务状态同事务、claim/CAS、unknown 兜底不变。只用本轮回环合成库，
不读真实 `.env`、不调真实 provider/registry/SSO、不部署。
逐卡保存原字节/WIP 指纹；回退本轮包/exports/消费者接线和 manifest/lock 的匹配版本，不 down migration，
不 reset/clean/stash 他人改动。保留原 API 兼容面，无法兼容时先列明新旧消费者影响再决策。
