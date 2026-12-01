# 进度、问题与验收总账

> 本文件是当前进度、问题单、验收证据与恢复顺序的唯一维护处。
> 最近更新见[当前停点](#当前停点与结论)，最近一次团队权限验收见[团队任务读取验收](#ops04-team-read-local)。
> 功能定义见[产品与功能总览](docs/product-overview.md)，技术设计见[技术架构](docs/platform-architecture.md)，
> 完整导航和文档维护规则见 [README](README.md)。

## 阅读导航

- [当前停点与结论](#当前停点与结论)
- [功能进度索引](#功能进度索引)
- [上游对比、迁入与待验收](#upstream-comparison)
- [阶段进度与已完成事项](#阶段进度与已完成事项)
- [问题与开单台账](#问题与开单台账)
- [验收证据与版本范围](#验收证据与版本范围)
- [团队任务读取验收](#ops04-team-read-local)
- [后台统计、反馈与健康验收](#admin-stats-local)
- [后台单用户积分调整验收](#admin-credit-local)
- [用户与组织生命周期验收](#reference-lifecycle-local)
- [UI-01 恢复与后台角色测试稳定化](#ui-01-recovery-r3-final)
- [F02 后台 Auth 定向验收](#f02-admin-auth-local-approval)
- [UI-01 R11 本地批准](#ui-01-r11-local-approval)
- [参考应用 Auth P1 最终验收](#reference-auth-p1-final)
- [恢复执行入口](#恢复执行入口)
- [文档整理记录](#文档整理记录)

## 当前停点与结论

本轮已完成 OPS-04 的[团队任务读取验收](#ops04-team-read-local)，独立 Review 为 `APPROVED`。取消他人任务的写权限仍待产品决定。

**2026-11-30**　参考应用首页 FAQ 锚点和 PWA 图标声明经独立 Review 获 `APPROVED`。默认堆 Webpack 冷构建后，Chromium 在中英文首页分别确认 `#faq` 和 `#testimonials` 唯一且指向对应标题，实取 manifest 的四条图标均与 PNG 尺寸、类型一致。Web 类型检查、定向 ESLint、路由 4/4 通过。已移除旧工作目录 `platform-overnight-20261105`，旧分支在 `biubiuniu` 仓仍指向 `7cf9a4d`，两个版本的验收日志均保存在工作区外层的 `review` 目录。后续仍在 phase0 开发。

**2026-11-28**　[用户与组织生命周期验收](#reference-lifecycle-local)已完成，独立 Review 为 `APPROVED`。UI-01 整卡仍为
**P2 / 子范围已验**。REG-01、真实邮件/OAuth/Captcha/SSO、PAY、AI、DATA、真机/VoiceOver、
axe/全 WCAG、全产品 UI、真实服务、团队资源权限矩阵、奖励规则及其他产品决策项继续暂停。
不得由本次批准推导 commit、push、merge、pull/rebase、发布或部署授权。

| 项目                 | 当前事实                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 主项目               | Nexty 可复用平台，主仓 `sunpcm/biubiuniu`；`next2` 与旧 `nexty.dev` 是来源仓                                                                                             |
| 唯一实施 worktree    | `nexty_monorepo/.worktrees/phase0-remote-20261111`；从本文件所在 Git 根继续，不在来源仓开发                                                                              |
| 分支 / HEAD          | `codex/nexty-platform-overnight-20261105` / `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`                                                                                   |
| 运行时               | Node `24.15.0`，pnpm `10.26.0`；本地数据库验收固定隔离 PG16                                                                                                              |
| 历史正式批准         | PR #1 整体独立复核 `APPROVED`，由用户同步；该批准不覆盖后来未提交的 WIP                                                                                                  |
| r4 最终 Review       | 范围为 REV-01、TYPES-01、DEPS-01；保留其 `APPROVED`、九门禁和九组私有探针证据，当前轮次不改写                                                                            |
| r4 源码绑定          | HEAD `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`；非 Markdown 候选指纹 `44f4aa60e0aedfe2031a2e34baae964a5346218cc604f3b72375db1cee3ae009`                                 |
| 2026-11-22 UI/OPS r2 | 独立代码 Review 仅为 UI-01 Auth+组织子范围和 OPS-01 可选 observer/fixture 聚合子范围 `APPROVED`；REG-01 同日另确认方案，其余范围暂停                                     |
| UI/OPS r2 源码绑定   | HEAD `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`；历史非 Markdown 指纹 `6efe53fa9547422edf443f83ee5ce329dcedad8f296691d0652ef3163bf1a286`；不覆盖后续新增参考应用测试文件 |
| UI-01 历史结果       | 2026-11-22 UI/OPS r2 的私有样板 Auth+组织、错误/恢复、桌面/移动、双 context、键盘与可访问性子范围通过；与当时的参考应用 P1 分开计算                                      |
| OPS-01 本轮结果      | 可选 observer、脱敏结构与有限 bucket、可注入 sink、受控 IPC 快照、EPIPE 与 20k 背压安全通过；不表示通用监控/日志平台完成                                                 |
| REG-01 当前状态      | 方案保留、执行暂缓；已确认决策及待准备材料仅见[REG-01](#reg-01-方案条件清单方案已确认未发布)，不表示真实 registry 可用或已经发布                                         |
| 参考 Auth P1 Review  | 主控独立 Review `APPROVED`；正式证据为 r18 official 与 final-r3，详见[最终验收](#reference-auth-p1-final)                                                                |
| 参考 Auth P1 绑定    | HEAD 不变；index 为空；冻结资产变化 0；既有 WIP 保留；本轮非 Markdown 指纹与根锁 hash 见[最终绑定](#reference-auth-p1-final)                                             |
| UI-01 R11 Review     | 主控独立 Review 仅对本轮三个本地子范围 `APPROVED`；正式证据为 r11-official 与 final-r1，详见[R11 本地批准](#ui-01-r11-local-approval)                                    |
| UI-01 R11 绑定       | HEAD、branch、index 原样；冻结资产变化 0；任务 35 路径保留；非 Markdown 指纹、锁 hash 与 BUILD_ID 文件 SHA256 见[R11 绑定](#ui-01-r11-local-approval)                    |
| F02 后台 Auth Review | 主控独立 Review 仅批准新增后台 Auth 定向回归子范围 `APPROVED`；不表示完整后台或参考应用全绿，详见[F02 定向验收](#f02-admin-auth-local-approval)                          |
| 2026-11-27 Review    | 仅批准两个测试文件的稳定化，不表示产品修复或完整 UI-01 已验；正式证据见[测试稳定化验收](#ui-01-recovery-r3-final)                                                        |
| r5 历史参考应用      | r5 的 `5/6`、旧 UI 超时与聚合 `exit 1` 是 2026-11-26 当时停点，原样保留在[H](#f02-admin-auth-local-approval)；后续事实见[测试稳定化验收](#ui-01-recovery-r3-final)       |
| r5 历史 final-gates  | 2026-11-26 串行 8 项均 `exit 0`；历史明细见[F02 定向验收](#f02-admin-auth-local-approval)，不改写后续候选绑定                                                            |
| r5 历史源码绑定      | HEAD/branch/index、冻结与 WIP 状态见[F02 绑定](#f02-admin-auth-local-approval)；2026-11-27 独立绑定见[测试稳定化验收](#ui-01-recovery-r3-final)                          |
| UI-01 导向           | 2026-11-27 的返修前后归因、验证结果、源码绑定和暂停边界统一见[正式验收](#ui-01-recovery-r3-final)，不主动恢复                                                            |
| 当前停点             | 首页两处修复与旧工作目录清理完成，其他卡继续暂停                                                                                                                         |
| Git / 外部状态       | 本轮未 commit/push/merge/发布/部署；保留全部既有 WIP；没有读取真实 `.env`、`.npmrc`、凭据或连接真实业务依赖                                                              |

历史轮次按“修前 R1 → 返修 R2 → 暂停点 R3”理解；r4 才是最终九门禁、私有探针与独立批准。
**2026-11-22 UI/OPS r2**、**参考应用 Auth P1** 与 **UI-01 R11** 是三次独立验收，不能互相扩写为
完整 UI 已批准；R11 只覆盖本轮三个本地子范围。
TYPES-01 的最终严格检查只代表指定 Auth-only 消费图及其实际可达声明，不代表 11 包所有组合或全部
第三方声明都已严格通过。DEPS-01 的尺寸是同一主机上 `du -sk` 的目录占用，不是下载量、独占物理磁盘量
或对任意消费者依赖图的保证。

状态用语：**历史已审**只表示指定旧基线获批；**历史 P1 已验**表示参考应用 Auth+组织本地范围获批；
**本轮 UI-01 子范围已验**表示 R11 的三个本地子范围及后续已审本地子范围获批，具体轮次分别链接；
**已有实现**表示源码存在；
**待条件/决策**表示需要用户产品口径、外部准备或明确后续授权。它们互不替代。

### 过程返修收口

各轮中间红例与早期长过程保留在最终证据链中，不作为全历史绿灯。它们已经解决以下问题：

- 清理所有权：db/browser/mail/Next/PG 与 `.next` 备份绑定到同一 cleanup controller；并发关闭复用
  同一 Promise，失败资源保留身份以支持重试，Next 未停止时不恢复其正在使用的 `.next`。
- 运行隔离与失败可定位：参考应用 Next 在 macOS 已实测的 OS profile 下运行，先 allow default，
  再 deny 外部出站并只允许 loopback；该 profile 不承诺拒绝全部 Unix socket 或本地 DNS IPC。
  Auth 样板另有 Socket guard，严格拒绝 DNS 名、IPv6 与 Unix socket。其他平台未验，需适配等价隔离。
  child 失败只暴露固定 operation/command basename/exit/kind。Auth 样板新增宿主侧只读 PG16 身份预检，
  只对 `CONNECT_TIMEOUT`、`ECONNREFUSED`、`57P03` 有界重试，正式 acceptance 不重跑掩盖失败。
- 收信：参考应用保留真实 product/Resend SDK 调用路径，但 SDK base URL 指向父进程持有的 loopback
  HTTP 内存 mail sink，OTP/邀请链接不落盘；独立 Auth 样板才使用父子 IPC 合成 OTP 收件箱。
- Next Flight 与界面触发：真实 Server Action 使用完整 RSC envelope、官方 Node decoder 和可验证依赖
  子流解析；`waitForURL`/`waitForRequest` 与触发器共同等待；登录按钮限定真实表单。撤会话后的
  同源公共首页、团队错误页或个人 onboarding 均按现有产品表现严格识别，不把任意导航或空页当成功。
- 业务合同：保留同动作正常成功正对照、精确结构化拒绝、拒绝后 DB 不变；错误账号、取消/过期/重放
  邀请、最后 pending 席位、并发接受和恢复均进入真实 UI/Server Action 用例。席位 403 后允许邀请
  保留 `accepted` 历史状态，判定 live membership 与终态人数，不把历史元数据回滚提升为新合同。
- 产品缺陷：唯一产品修复是 `getTeamOverview` / `getTeamCreditHistory` 两个团队敏感读改走既有
  `getFreshSession`。其余改动均为测试基础设施，角色、席位、订阅、邀请期限、`PRODUCT_ID`、资金事务
  与冻结 SQL/module/meta/legacy-reference 合同未改。

## 功能进度索引

此表只回答“做到哪里”，功能定义和小功能编号在链接目标维护；技术原因见架构，不在这里复制。
状态用语见[当前停点](#当前停点与结论)。

| 功能                                                    | 当前进度                                                                                                         | 问题 / 待验收边界                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [F01 工程底座与包边界](docs/product-overview.md#f01)    | 已有实现；r4 九门禁、严格声明与独立消费通过                                                                      | TYPES-01、DEPS-01 已关闭；其他条件项按各自单号暂停                                          |
| [F02 认证与会话](docs/product-overview.md#f02)          | 历史 Auth P1、R11 会话恢复、后台 Auth 及 [11-27 测试稳定化](#ui-01-recovery-r3-final) 分别限定                   | [用户与组织生命周期验收](#reference-lifecycle-local)已验；真实认证、SSO 暂停 |
| [F03 组织与工作区](docs/product-overview.md#f03)        | 历史邀请/席位 P1、R11 org/member 与 self-leave 恢复子范围已验；[11-27 测试稳定化](#ui-01-recovery-r3-final) 另记 | [用户与组织生命周期验收](#reference-lifecycle-local)已验；[团队任务读取验收](#ops04-team-read-local)已通过，完整组织 UI 暂停          |
| [F04 Commerce 计费与积分](docs/product-overview.md#f04) | 本地合同、PG、[单用户调账](#admin-credit-local)及[统计与批量发放](#admin-stats-local)已验                                                                               | PAY-01 暂停；真实 sandbox 未验                                                              |
| [F05 数据库与迁移](docs/product-overview.md#f05)        | 冻结合同保留；final-r3 PG16 根门禁通过，明细见[最终验收](#reference-auth-p1-final)                               | DATA-01 暂停；真实 D1b 未做                                                                 |
| [F06 插件与公共装配](docs/product-overview.md#f06)      | factory-only、负例与可选 observer 子范围通过；REV-01 已关闭                                                      | 通用监控、告警和持久化不在 OPS-01 子范围                                                    |
| [F07 UI、Next 与参考应用](docs/product-overview.md#f07) | R11、[测试稳定化](#ui-01-recovery-r3-final)及[后台统计、反馈和健康检查](#admin-stats-local)有本地验收                  | 真机/VoiceOver/axe/全 WCAG、完整 UI 与可选登录模式暂停                                      |
| [F08 独立 Auth 样板](docs/product-overview.md#f08)      | final-r3 tarball 与真实消费者验收通过，明细见[最终验收](#reference-auth-p1-final)                                | 生产认证、真实外部依赖与发布不在本卡范围                                                    |
| [F09 独立文本插件样板](docs/product-overview.md#f09)    | 双场景及插件类型/运行期负例通过                                                                                  | 其他产品插件需另行接入验收                                                                  |
| [F10 Nano 可选示例](docs/product-overview.md#f10)       | 既有兼容能力保留，不列为平台主功能                                                                               | AI-01、NANO-01、NANO-02/T7 均暂停                                                           |
| [F11 发布与验收工具](docs/product-overview.md#f11)      | 11 tarball 离线/frozen 消费者、36 个公开入口及 alias 导入通过                                                    | REG-01 方案已确认；外部条件与真实 registry 发布未执行                                       |

小功能的验收边界：F02.08 仅旧入口关闭，正式 SSO 未实现；F07.09 的真实邮件/存储/翻译、
F07.10 的真实供应商链路需单独验收；F10.04 的“请求完全未发送”判定仍缺依据；
F11.05 仅本地发布演练，非真实 registry。r4 的 11 包消费者 smoke 不覆盖 UI 浏览器或所有第三方
声明组合；R11 子范围也不覆盖完整浏览器、主题、全产品 UI 或其他条件单。

<a id="upstream-comparison"></a>

## 上游对比、迁入与待验收

### 比较范围与结论

**2026-11-22 只读核对：上游没有超出平台固定来源的新提交，当前无需再做一轮上游迁入。**
这是当日远端与源码快照的结论，不保证上游以后不再更新，也不等于所有产品功能已验收。

| 比较对象     | 本次核对的来源与版本                                                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Nexty 上游   | `WeNextDev/nexty.dev` 的实时 `main`、`v4` 和 `v4.0.1` 均为 `002e97e4a4d9ae79914af054513711a90158cca5`；模板 4.0.1，最后提交日期为 2026-09-21 |
| 平台固定来源 | 与上述上游 SHA 相同；比较包含[当前源码绑定](#当前停点与结论)所指的 HEAD **及现有 WIP**，不能只从 HEAD 判断拆包功能是否存在                   |
| 旧定制 fork  | `sunpcm/nexty.dev main` 为 `b2342532513ffe0a36fb1951f763b44d2b7e3c52`，模板 3.3.1；它不是当前平台实现基线                                    |

证据方法：通过已有 Git SSH 授权执行只读 `git ls-remote` 核对远端 refs，未 fetch、改引用或读取
凭据；本地读取上游提交历史、来源文件及平台实际落点。连接器无法读取上游私库时使用本机 Git
核对，不能据连接器的 404 推断用户失去上游访问权。本次没有运行测试、调用业务服务或进行独立 Review。

### 已迁入与剩余验收边界

本表只维护本次比较的状态；具体功能及源码归属见
[产品总览的上游能力索引](docs/product-overview.md#upstream-capability-map)，技术冲突见
[更新保护边界](docs/platform-architecture.md#upstream-update-boundaries)。既有验收结果仍以
[功能进度](#功能进度索引)和[问题台账](#问题与开单台账)为准，不在这里另开平行任务单。

| 能力                                      | 代码迁入核对                                                                                               | 剩余事项属于什么                                                                                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F02 会话、角色与封禁                      | 已迁入 fresh session、即时封禁/角色检查与敏感操作授权                                                      | 参考应用两个团队敏感读已验；2026-11-26 又定向验过后台权限合同、合法管理、封禁、角色升降、合成 session 撤销和受控代登录；账户删除见[用户与组织生命周期验收](#reference-lifecycle-local)，调账权限见[后台积分验收](#admin-credit-local)，真实认证待验 |
| F02.06 注册限制、奖励与来源               | 黑名单、IP/设备奖励限制、来源归因及设备同步均有实现和接线                                                  | 不需重迁；奖励限额、可信信号及故障放行策略须由产品确认，再做真实场景补验，不能视为单纯缺 key                                                                                                                     |
| F03 组织与席位                            | 已迁入组织、邀请、成员、工作区和席位能力，支持无收费静态席位                                               | 参考应用邀请/成员与席位边界 P1 已验；完整团队界面仍属 UI-01 扩大范围，团队资源读取规则与待定操作见 OPS-04，不能全写成“只差验收”                                                                                     |
| F04 积分与统计                            | 已有账本、积分调整、下次刷新时间和净消费统计，保留自有双桶调整能力                                         | 单用户调账见[K 节](#admin-credit-local)，详情、概览及批量发放见[L 节](#admin-stats-local)                                                                                                                               |
| F04 支付、订阅与优惠                      | 已有 Commerce、provider 适配、对账与应用入口                                                               | 剩余真实 sandbox 全链按 PAY-01；现有本地合同与 PG 结果不能提升为真实支付可用                                                                                                                                     |
| F07 内容、反馈与后台                      | CMS、反馈/回复、用户详情、优惠券和概览已有应用落点                                                         | 反馈提交、回复及概览统计见[L 节](#admin-stats-local)，其余 CMS 与优惠券页面仍待验                                                                                                  |
| F07.12～F07.13 健康检查、PWA 与浏览器兼容 | 已有健康探针、PWA 接线及翻译 DOM 保护；健康响应保留禁止缓存处理                                            | 本地 PG 故障恢复见[L 节](#admin-stats-local)，目标部署探针、已配置 Redis 和 PWA 缓存/更新仍待验                                                                                                                  |
| F07 最新 effect 修复                      | 已保留上游最后提交对三个组件的修复；黑名单面板、视频结果组件与固定来源原文件一致，积分调整弹窗保留自有操作 | 无需重复移植；这只是源码比较证据，不等于本轮新增浏览器验收；其完整页面场景随 UI-01 扩大范围补验                                                                                                                  |

“无需重复迁入”只针对本次核对的上述能力，不是对所有上游文件逐字等价的保证。
**SSO-01 的正式协议、DATA-01 的真实数据映射/切换、OPS-02～OPS-04 的其余产品策略，以及按条件触发的
Nano 改造仍不只是验收问题**；具体缺口只在问题台账维护。真实发布仍归 REG-01，本次比较不改变其条件。

### 后续收到授权时的建议顺序

1. 先保护 Auth+组织主线的安全回归：会话/权限撤销、成员变更、席位并发与失败恢复；保留已批准
   子范围，只针对新差异或确实扩大的产品场景补验。
2. 已验的用户详情、后台统计、反馈与健康检查见[L 节](#admin-stats-local)。后续本地可优先补个人设置表单的标签关联，或按实际使用补优惠券、内容管理页面。
3. 收费、存量数据和 SSO 分别按 PAY-01、DATA-01、SSO-01 准备决策/条件；得到专项授权后再实施
   或联调，不夹带在界面更新中。
4. PWA、AI、Nano 由实际产品需求触发，REG-01 继续独立按发布条件处理。

以上只是未来排序，**不恢复开发、Review 或任一暂停任务**。若上游出现新 SHA，再按架构中的
保护边界逐功能评估；不整仓合并或整文件覆盖，不因旧 fork 的历史差距重复迁入已有功能。

## 阶段进度与已完成事项

| 阶段 / 历史卡              | 做了什么                                                                                        | 目前状态                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 原迁移工程 P0～P4 / N 系列 | 来源固定、工程修复、Auth/Commerce/PG/UI 拆包、参考应用与本地发布底座                            | 已有实现；历史计划已归档，不再与新阶段编号混用                                       |
| 阶段 0：T1～T6             | Origin 环境核对、subject 输入隔离、PG 一键入口、auth gate、双链 DDL 等价守护、冻结资产/文档修正 | 历史独立 Review 已通过                                                               |
| 阶段 0：T7                 | 连接建立前错误改判确定失败                                                                      | 未做，缺可靠“请求未发送”证据；按触发条件保留，不算漏开发                             |
| 阶段 1：P1-1               | 产品 CMS/反馈迁移模块与包内迁移装配                                                             | PR #1 历史整体批准覆盖                                                               |
| 阶段 1：P1-2               | PG16 旧库结构接管合同、补账本、零业务 DDL                                                       | PR #1 历史整体批准覆盖；合同冻结                                                     |
| 阶段 1：P1-3               | 参考应用 CLI 切包内 runner、真实启动只读 gate、失败 exit 1                                      | PR #1 历史整体批准覆盖；不是 D1b 真实数据升级                                        |
| E1                         | 管理员积分账本 query key 统一                                                                   | 历史已审，分支含 `9bc85df`                                                           |
| E2                         | Google 字体自托管                                                                               | 历史已审，分支含 `3f78981`                                                           |
| E3-1                       | 默认 V8 heap Webpack 只读剖析，定位生产 cache 驻留收益                                          | 已完成剖析；临时实验已恢复                                                           |
| E3-2                       | 仅关闭生产 Webpack cache 的最小修复                                                             | r4 默认堆完整冷构建 98.957s，exit 0，含 sitemap                                      |
| 阶段 2：P2-0 / P2-1        | 用户确认 Auth+组织设计；落地独立 private tarball 样板和摩擦清单                                 | Auth+组织范围随 r4 收口；真实外部能力仍按专项单暂停                                  |
| 阶段 3：S3-1               | PG 可选 peer 与 Auth-only 安装闭包                                                              | DEPS-01 关闭；实际包目录 476→359，未选能力不入图                                     |
| 阶段 3：S3-2a              | 零依赖 runtime，第 11 个候选包                                                                  | REV-01 关闭；类型、运行期与生命周期负例通过                                          |
| 阶段 3：S3-2b              | 公共 Auth/DB 工厂、两端消费、owned/借用边界                                                     | r4 Auth-only、PG 合同和完整候选消费通过                                              |
| 阶段 3：S3-3 / S3-4        | 文本插件独立样板、安装/导入/关闭差异、接口说明                                                  | 双场景与插件负例通过；条件产品接入未自动恢复                                         |
| 本轮 UI-01 / OPS-01        | Auth+组织 UI 错误/恢复与可选 observer/fixture 可观测子范围                                      | 2026-11-22 UI/OPS r2 子范围 `APPROVED`；扩大范围暂停                                 |
| 参考应用 Auth P1           | Auth+组织真实页面/actions、邀请成员、席位并发与测试基础设施                                     | 主控独立 Review `APPROVED`；其他任务暂停                                             |
| UI-01 R11 本地子范围       | SDK 故障恢复、本地电脑/窄屏主链、基础可访问性                                                   | 主控独立 Review `APPROVED`；扩大范围仍暂停                                           |
| 2026-11-26 F02 后台 Auth   | 新增公开 extra case，定向覆盖后台权限合同、合成角色管理与受控代登录                             | 主控独立 Review `APPROVED`；仅限新增测试覆盖子范围                                   |
| 2026-11-27 UI-01 稳定化    | 邀请接受/离队恢复与后台角色测试时序稳定化                                                       | 主控独立 Review `APPROVED`；仅限两测试文件，详见[正式验收](#ui-01-recovery-r3-final) |
| 阶段 4                     | 按实际启用能力决定可观测、留存、排空、团队权限                                                  | 未进入实施；先有产品口径，不为可选 Nano 强行开工                                     |
| 阶段 5 / 原 P5 外部门槛    | 真实 registry、SSO、真实支付/AI、D1b                                                            | 有条件待办；真实 SSO 还需要协议实现                                                  |
| 原 P6                      | 独立 Worker / 前端等部署拆分                                                                    | 未推进，按真实负载/运行环境触发，非当前前置                                          |

历史摩擦处理结果：PG 强带 Commerce/Nano 已改 optional peer；通用 adapter/DB/静态 seats 接线已下沉；
简单插件可独立装配；第三方 peer context/声明兼容与产品专属 runtime 通过显式消费者选择、精确兼容
补丁和专项单处理。它们都在下表登记，不再维护另一份摩擦清单。

## 问题与开单台账

下表是唯一现行本地任务/问题单。**REV-01、TYPES-01、DEPS-01 保持历史关闭；2026-11-22 UI/OPS r2
的 UI-01 样板/OPS-01 子范围保持原批准；参考应用 Auth P1 已独立 `APPROVED`；R11 的三个 UI-01
本地子范围也已独立 `APPROVED`；2026-11-26 F02 后台 Auth 定向回归子范围另获独立 `APPROVED`；
11-27 测试稳定化与 11-28 [用户与组织生命周期验收](#reference-lifecycle-local)分别获独立 `APPROVED`。
REG-01 的目标分发方案保留、执行暂缓；其他卡及 UI-01 扩大范围暂停。各次批准不合并为“全 UI 已验”
或“完整后台已验”。**
“待外部条件”不能写成“只差跑验收”。

| 单号         | 优先级 / 类别          | 问题或目标                                          | 当前状态、前置与关闭条件                                                                                                               |
| ------------ | ---------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| REV-01       | P1 / 已关闭            | runtime 类型 P1、运行期 brand 与生命周期            | r4 通过 factory-only、token 不变、直接对象/显式泛型失配负例及停止/关闭顺序；关闭                                                       |
| TYPES-01     | P1 / 已关闭            | 指定 Auth-only 消费者可达声明的第三方严格兼容       | 历史 100 条 → build 后含 `.next/types` 的平台声明 29 文件、`skipLibCheck:false`、全部诊断 0；五份精确版本补丁升级须复验；关闭          |
| DEPS-01      | P2 / 已关闭            | Auth-only 实际安装图带入未选驱动与可选 peer context | 实际包目录 476→359、`du -sk` 759532→475596 KiB、未选能力为空；完整候选消费者仍可 offline/frozen 消费；关闭                             |
| REG-01       | 按发布计划 / 外部      | 真实私有 registry 与发布权限/许可证闭环             | 目标方案保留、执行暂缓；逐项条件见下表。真实上传/登录/凭据读取/远端探测仍禁止，不表示可访问或已发布                                    |
| SSO-01       | 按产品选择 / 开发+外部 | 受维护 OAuth/OIDC 实现及真实消费者登录/退出         | 当前只有旧入口关闭。先确认 issuer/client/scopes/claims/账号关联、精确回调、PKCE/state/nonce、撤销/fresh 角色/退出合同，再实现并联调    |
| PAY-01       | 按收费需求 / 外部      | Stripe/Creem/PayPal 真实 sandbox 全链               | 支付专项延后。恢复时准备测试账号与密钥引用、产品/价格映射、webhook、费用与退款额度及执行授权，覆盖首购、订阅/升级、乱序重复、退款与对账                        |
| AI-01        | 可选 / 外部            | 真实 AI/生图供应商链路                              | 仅选择对应能力后开工；待模型/endpoint 合同、费用预算和授权、最小无敏感样本；不作为基础平台出口                                         |
| DATA-01      | 按迁移需求 / 外部      | D1b 存量数据映射、升级和回退演练                    | 待授权脱敏快照、精确旧 commit/schema/journal、最终映射、统计/水位、冻结窗口和 writer fencing；不能拿合成 PG 或 test 套餐代替           |
| OPS-01       | P2 / 子范围已验        | 插件生命周期/业务关键指标                           | 可选 observer/fixture 聚合子范围在 UI/OPS r2 通过；通用监控平台、告警、持久化和排空仍暂停                                              |
| OPS-02       | P2 / 待设计            | 进程停机宽限期与在途排空                            | host stop/close 已有；产品远端在途等待/取消策略未定，不能擅自丢回调或改变资金终态                                                      |
| OPS-03       | 按存储产品需求         | 数据/图片留存及到期删除                             | 先定范围、时间和恢复/审计口径；参考应用存储接口不等于通用留存策略已实现                                                                |
| OPS-04       | 按团队产品需求         | 团队内任务/资源可见性与操作矩阵                     | [团队资源读取规则](docs/product-overview.md#team-resource-read-policy)已按现有任务类型完成本地实施与[团队任务读取验收](#ops04-team-read-local)。能否取消他人任务待产品决定。                                                           |
| NANO-01      | 可选 / 非阶段出口      | Nano coordinator 端口与 runtime 下沉                | 仅正式插件化且出现真实消费者后拆卡；保持 CAS/claim/unknown/同事务扣退费，不复制应用 runtime                                            |
| NANO-02 / T7 | 条件触发               | 确定“请求完全未发送”的失败分类                      | 当前证据不足，继续 unknown 兜底；需供应商/SDK 可验证发送状态或幂等/查询合同，不能仅凭最终网络错误改判                                  |
| UI-01        | P2 / 子范围已验        | 全组件运行时、可访问性及完整产品浏览器验收          | 历史样板、Auth P1、R11 与 2026-11-27 测试稳定化分别限定；整卡仍 P2，真机和扩大范围暂停；现行定位见[正式验收](#ui-01-recovery-r3-final) |

UI-01 历史子范围已验（2026-11-22 UI/OPS r2，独立于本次 P1）：首次 OTP 注册、退出后再登录，
错误 OTP/输入/网络失败，加载与 pending 防重，会话 reload 与退出清理，组织创建及个人/组织切换，
无权限、成员撤销、封禁或会话失效时清除陈旧界面；桌面与移动真实浏览器、至少两个隔离 context，
不把 HTTP 字符串或 mock 当作浏览器验收。该批准不覆盖完整应用。

该历史子范围还验证了历史私有样板的 `getSession()`/`signOut()` 分别检查 `data` 与 `error`：
SDK 错误返回及网络抛错时清除陈旧 UI，但不冒充“无会话”或“已退出”，只显示本地稳定提示并提供
会话重检或退出重试；只有确认的 401/403 视为失效，5xx、429 和其它未知临时故障保留“重新检查会话”，
恢复后无需再次 OTP 即可取回原会话与工作区。这些属于 2026-11-22 独立 Auth 样板 UI/OPS r2 的历史
验收；当时参考应用的 Header/UserInfo.signOut 只使用 `onSuccess` refresh，故本次 Auth P1 未扩大
SDK 故障恢复。后续 R11 单独增加了 Header/Sidebar 退出与读失败恢复并已获批，不追写历史 P1 范围。

参考应用 Auth P1 子范围已验：匿名/OTP、跨组织与 Origin、降权/移除成员、保留成员行
时的 ban 与 revoke 两个团队敏感 action、邀请创建/接受/取消/错误账号/48 小时期限/过期重放、
最后 pending 席位占位与取消/到期释放、并发接受后补偿收敛及恢复。真实 UI 覆盖公共首页缓存落点、
真实 Header 退出、OTP 重登、默认个人工作区并通过现有 UI 显式选回原组织。该结果不等于移动布局、
完整可访问性、后台、资源权限矩阵或全 UI 已验；R11 只另补本轮三个本地子范围。

<a id="ui-01-local-acceptance-decision"></a>

**UI-01 参考应用 r1-r5 历史口径与返修链（本段保留）**

以下是当时确认的本地补验口径和中间返修事实。r1-r5 的未通过/待测状态保留为历史，
不追写成一次全过；r5 之后的继续实施与最终结果见[R11 本地批准](#ui-01-r11-local-approval)。

- **异常恢复**：异常时不冒充退出或组织切换成功，提供重检或重试；结果未确认时不冒充“无会话”。
  区分全局会话失效与组织权限不足，不因单个组织的权限拒绝直接退出整个账号。
- **本地范围**：先完成电脑浏览器、窄屏布局和基础可访问性补验，包括键盘与焦点、输入标签与错误提示、
  页面缩放及基本读屏；真机体验留待后续专项验收，不把本机视口模拟算作真机通过。
- **规则边界**：沿用现有服务端授权、角色、邀请期限、套餐席位及重新登录默认个人工作区规则；
  团队任务/资源权限矩阵与注册奖励规则继续暂停，不在本次口径确认中改动。

主控已恢复上述三个参考应用子范围的实施。r1 的独立 Review 为 `CHANGES REQUESTED`：
`r1-official` 的默认堆冷构建、原 12 组 core 与独立 12 个反例通过，但 UI desktop 组在约 500ms
因登录页全页“登录”按钮定位歧义失败，后续组未执行；该失败保留为原始结果，不能改写为通过。

r2 的定位歧义与受控菜单修复保留。r2 完整 CLI 的原始结果仍为失败：原 12 组 core 与独立 12 个
private 反例通过，新 desktop 组约 31 秒在 `WorkspaceSwitcher` trigger 的 `locator.waitFor` 超时；
同源码定向 `r2-locate` 仅诊断、`--skip-core` 不算全验，已结束且 `sourceDelta=0`、`cleanup=[]`。
失败暴露的新根因是 Better Auth 查询错误时数据为 null，而 `DashboardSidebar` 的
`session?.user` 条件会卸载 workspace recovery trigger。r3 因此让 Dashboard Sidebar 成为唯一
session 查询所有者，在 pending/error 时保留 `WorkspaceSwitcher`；仅错误不当作确认登出，最后确认
身份可保留但显示未知状态，首次失败不伪造账户身份。`WorkspaceSwitcher` 复用父级状态提供 loading/
unavailable/recheck；Header 与 dashboard 的两个真实退出入口统一处理未知退出结果并只在服务端确认
成功后刷新。三语 Login/Team 文案改为“暂时无法确认”，不再声称未知结果下会话或工作区一定未变。

r3 的 UI extra-case 覆盖首次 dashboard `get-session` 失败、已登录正常视图转为失败，以及真实
`sign-out` 已送达服务端后丢弃响应：UI 不冒充成功，服务端 session 已撤销时仍显示未知状态，重试一次
后收敛到退出；不读取或记录 cookie/OTP。实施方截至停写已做低成本语法、6 个 case 加载、三语
common/Team 叶子键一致、恢复分类、未知文案与 locator/转发源断言、目标 ESLint 和 `git diff --check`；
尚未执行冷构建、真实浏览器、隔离 PG16、全树门禁、真机/VoiceOver。最终结果由主控串行代跑并独立
Review，执行方未自行批准；完整后台、资源权限矩阵、奖励规则、真实服务、REG 及原有
commit/push/merge/发布/部署限制保持有效。

r3 完整 CLI 仍为失败：原 12 组 core 与独立 12 个 private 反例通过，但 desktop 组约 31 秒等待
workspace trigger 超时；`r3-locate` 已结束且 `sourceDelta=0`、`cleanup=[]`。真实 DOM 显示 Sidebar
外框为 `256×1000`、`sidebar-inner` 为 `0×0`，工作区按钮存在但不可见，排除了单纯 locator 问题。
根因是应用先加载 `@sunpcm/niu-ui/styles.css`、后生成应用 utility，后置 `.hidden` 覆盖前置
`md:flex`。r4 保留公开 UI 样式消费，移除 `custom.utilities.css` 内重复的 Tailwind 引入，让应用
Tailwind 成为唯一 utility 生成器并扫描已安装 UI 包的公开 `dist` JavaScript；UI 组件与 app class
因此进入同一排序候选集，避免简单移动整表后反向覆盖 app 的 `lg` 响应式状态。UI extra-case 在桌面
注入故障前与 390px 打开 Sheet 后增加真实可见性/正尺寸断言，并验证登录页 Header 在 1440px/390px
各只有一个响应式登录入口可见、移动菜单仅窄屏可见。主控随后完成 r4 冷构建、原 12 组 core 与独立
12 个 private 反例，均通过；真实 DOM/截图确认 `sidebar-inner` 为 `240×984`、workspace trigger
可见，错误 popover 实际显示加载失败与重试。r4 desktop 组仍在 workspace menu 的
`locator.waitFor` 超时，该失败不改写为通过。

r5 当时沿用已确认成功的 CSS 与恢复状态，只修正 Radix 菜单定位。安装版 DropdownMenuContent 默认以
当前 trigger id 设置 `aria-labelledby`，其名称优先级高于产品额外设置的 `aria-label`；因此测试
改为从当前 trigger 的 `aria-controls` 找到 popup id，核对 popup `aria-labelledby` 引用 trigger
id，并以 trigger 动态 accessible name 验证名称非空。工作区、Dashboard Sidebar 账户与 Header
移动导航使用同一合同，不使用固定菜单名、`force` 或 `first()`。完整 6 组公共 case 均保留；r5
当时仍待主控统一执行真实浏览器与根门禁，执行方未自行批准。后续修复与最终批准单独记录，
不能把该历史停点写成 r5 自身已验。

OPS-01 子范围已验：observer 是零依赖 runtime 的可选端口，不读环境、不建全局 host、不接 SDK；
只发送受控结构与稳定分类码，不携带 Error/message/stack/配置/业务 payload、OTP、cookie/token/secret、
URL/query、SQL 或连接串。同步抛错和异步 reject 不改变 host 结果、顺序与原异常且不产生未处理拒绝；
未启用时语义不变。fixture 仅聚合有限 label 计数/耗时，默认输出脱敏 JSON stdout，也支持注入 sink 和
父子 IPC 受控快照，不伪称每项 DB 查询都已插桩；若选择快照端口，读取入口和字段白名单必须明确。
默认 stdout 通常在每个固定 bucket 更新时尝试输出；`write() === false` 后停止继续排队，只保留固定
label 的待发送标记，`drain` 后输出各 label 的最新累计 bucket。中间记录可丢，计数的累计值保留，
但不保证逐事件日志、完整事件保留或持久化；EPIPE/读端关闭不改变业务结果。

### REG-01 方案条件清单（方案已确认，未发布）

2026-11-22 用户确认目标分发方案：使用 GitHub Packages（`npm.pkg.github.com`）和 `@sunpcm`
私有 scope，首发只分发 Auth+组织所需的 `@sunpcm/niu-auth`、`@sunpcm/niu-contracts`、
`@sunpcm/niu-db`、`@sunpcm/niu-next`、`@sunpcm/niu-persistence-pg`、
`@sunpcm/niu-runtime` 六包；使用 `next` 预发布 tag，并建议消费者锁精确版本
`0.1.0-next.0`。该版本只是本地静态候选，用户确认 `next` 不等于确认它可发布或远端无重号，
版本可用性仍待后续授权验证。验证位置确认在本机隔离的 Node `24.15.0`、pnpm `10.26.0` 与合成
PostgreSQL 16 环境，位置确认不等于现在允许运行。

具体 GitHub 用户/组织受众、仓库 ACL、许可与凭据仍待准备。本次只确认分发方案，不确认外部可用、
成员权限、发版或源码提交授权；网络/组织准入、长期证据位置、具体可用版本、独立远端发布入口、
真实回读、升级/回退、5 个 patch 接线和部分发布恢复也均未执行或授权。

| 状态                   | 条件 / 待办                                                                                                                                              | 核对责任角色                                       | 关闭证据                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 用户已确认；执行未授权 | 目标为 GitHub Packages（`npm.pkg.github.com`）、`@sunpcm` 私有分发；具体允许访问的用户/组织、仓库 ACL 和发布/读取受众仍待准备。                          | 用户、registry 管理员、独立 Reviewer               | 用户决策记录；manifest 的 `publishConfig`/registry 核对记录；未来受众与 ACL 确认。                           |
| 用户已确认；执行未授权 | 首发范围为 `@sunpcm/niu-auth`、`@sunpcm/niu-contracts`、`@sunpcm/niu-db`、`@sunpcm/niu-next`、`@sunpcm/niu-persistence-pg`、`@sunpcm/niu-runtime` 六包。 | 用户、实施 harness、独立 Reviewer                  | 用户确认的六包范围；独立消费者 manifest、安装图和公开 imports 的对应证据。                                   |
| 用户已确认；执行未授权 | 首发使用 `next` 预发布 tag；建议消费者锁精确版本 `0.1.0-next.0`。该版本仅为本地静态候选，可用性和远端无重号仍待后续授权验证。                            | 用户、registry 管理员、独立 Reviewer               | tag/版本决策记录；未来远端版本查询、精确版本表和无重号证据。                                                 |
| 用户已确认；执行未授权 | 验证位置为本机隔离 Node `24.15.0`、pnpm `10.26.0`、合成 PostgreSQL 16；位置确认不授权本次或后续运行。                                                    | 用户、实施 harness、独立 Reviewer                  | 未来获授权后的隔离环境核对、命令回执与合成数据范围记录。                                                     |
| 待准备；执行未授权     | 核对并统一 ISC、UNLICENSED、NOTICE、上游许可证文本和实际再分发资格；不改现有 license 文件，未确认前不得上传或提升。                                      | 用户、独立 Reviewer、registry 管理员               | 许可文件清单及 hash、上游许可映射、再分发结论和 Reviewer 核对记录。                                          |
| 待准备；执行未授权     | 分离 registry 写角色与独立消费者读角色；只保存受控 secret 引用，不读取凭据值，不把凭据写入仓库、argv、manifest、日志或回执。                             | 用户、registry 管理员、运维、独立 Reviewer         | 最小权限矩阵、principal/scope 映射、secret 引用清单和脱敏的角色验证报告；不含凭据值。                        |
| 待外部准备；执行未授权 | 确认 registry 域名、代理/TLS、组织策略和允许的只读验证入口；未来仅在明确授权下做 `@sunpcm` scope 的准入访问与回读。                                      | registry 管理员、运维、独立 Reviewer               | 网络 allowlist/代理配置、组织策略快照和未来受控准入测试的脱敏结果。                                          |
| 待后续授权             | 确定长期证据位置，将已审 tarball 的 SHA256/SRI、`payloadHash`、源码/WIP fingerprint 和外部 manifest 绑定并持久保存；当前 HEAD 仅作 WIP 基线。            | 实施 harness、独立 Reviewer                        | 持久化的 release manifest、package-source audit、source binding 和 payload/hash 清单；复核时的新旧指纹对照。 |
| 待后续实现 / 授权      | 建立独立真实发布入口；保留现有 loopback-only guard 不改，并单独实现远端权限边界、停止门和审计。                                                          | 实施 harness、独立 Reviewer、运维                  | 发布入口文档、权限边界设计、受控 dry-run/负例日志，以及用户对该次真实发布的明确授权记录。                    |
| 待后续实现 / 授权      | 把 Auth 公开 compatibility manifest 中的五份精确 patch 接到独立消费者 lock，重新安装并证明实际 patch context 生效。                                      | 实施 harness、独立 Reviewer                        | compatibility manifest、消费者 patch selector/lock 差分、安装图和运行期/严格声明复验日志。                   |
| 待后续实现 / 授权      | 用独立消费者从真实 registry 回读精确版本，验证公开 imports、安装、build 和运行，并确认解析路径不在 WIP 源码树。                                          | 独立 Reviewer、运维                                | 使用真实 registry 的安装记录、解析路径、build/run 日志和回读 receipt；不保存凭据或敏感下载内容。             |
| 待后续实现 / 授权      | 验证消费者从已发布基线升级到候选精确版本，再回退到已发布精确版本；分别核对包版本、公开 API 和数据库合同。                                                | 实施 harness、独立 Reviewer、运维                  | 升级前/后/回退三份回执，包含安装版本、公开 imports、build/run 结果和数据库合同判断。                         |
| 待后续实现 / 授权      | 跨包 tag 更新前固定 baseline，逐包写候选 tag 并回读；部分失败时标 `incomplete`、保留 baseline 与每包 receipts，只按实际改动恢复。                        | Registry 管理员、运维、实施 harness、独立 Reviewer | baseline 指针、每包发布回执、失败时的远端事实快照、`incomplete` 标记和恢复回执。                             |

REG-01 的可执行停止规则：

- 具体受众 ACL、版本可用性、长期证据位置、许可/再分发资格、凭据、网络/组织准入或提交/发布授权缺失时，不得上传或提升。
- 已审 tarball 的 SHA/SRI、`payloadHash` 或源码/WIP fingerprint 与记录不一致时，立即停止；重新生成产物并交独立 Reviewer 绑定后才能继续。
- 读写权限、secret 引用、网络或组织策略未验证时，不得执行真实发布；验证须在单独授权下由运维和 registry 管理员按准入执行。
- 真实独立回读、升级或回退任一结果不一致时，不得提升新版本；保留失败证据和原 baseline，由 Reviewer 判断修复后重跑范围。
- 跨包 tag 部分失败时，必须标 `incomplete`，保留 baseline 和已有 receipts，并按远端实际已改事实恢复；不承诺全批原子回滚，未发布项也不会因“补齐”自动获得发布授权。

本轮文档收口不读取凭据、不探测 registry。未来的条件验证不属于本次授权：应在新的明确授权下，由运维通过受控 secret 引用和网络/组织准入执行读取、只读验证和回读，并把脱敏结果交给独立 Reviewer。

以上方案确认不构成 registry 可访问、已发布或外部可用，也不表示表中的责任角色已经执行或通过。REG 条件只在本表维护，架构文档只保留设计与取舍，不复制本表状态。

SSO-01 最小关闭标准：精确 allowlist、PKCE S256、state/nonce/单次短码、issuer/audience/签名/过期校验，
封禁/降权/移除成员即时拒绝、重放与恶意 redirect 负例、退出/撤销跨端失效；不用自制长期 JWT 转发填绿。

DATA-01 最小关闭标准：同一快照重跑确定且幂等，逐用户/组织/币种核对双桶、订单/累计退款/发放，
保留 provider ID 与唯一性、不重发首月，明确 pending/unknown 与无法映射项，演练旧 writer 停用、
webhook 接收和切换/回退。合成测试通过不表示真实存量已迁移，演练不等于生产 cutover。

触发后再立专项的事项：跨实例全局并发、独立 Worker/serverless 运行时、多产品共享库、人工 unknown
处置台。当前不把它们算成必须完成的功能，也不自动重拆包或引入微服务。

## 验收证据与版本范围

### A. 历史 PR #1：已批准的指定基线

用户同步的独立 Review 范围为 `main@b2b3114..codex/nexty-platform-overnight-20261105@a1f04f9`，
产品代码基线 `574e29e8d0405c9108d2983448ea96620131ea51`。PG16.16 合成实测 domain 283/283、
packages 211/211、迁移定向 16/16，零 skip；build:packages 9/9、边界零违规、typecheck 20/20、
lint 11/11（106 既有 warning / 0 error）、routing 4/4、离线 engineering 4/4。该批准不覆盖当前 WIP。

### B. 历史修前 R1：全量已重跑，发现 P1

协调端受控代跑、独立 Reviewer 分析源码与原始日志，记录如下：

| 检查                                    | 历史 R1 实测结果                                                   | 历史解释                                  |
| --------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------- |
| `pnpm test:pg:local`                    | PG16.14，domain 283/283 + packages 222/222，零 skip；容器清理      | 绑定修前源码                              |
| `pnpm check:boundaries`                 | 零违规                                                             | 绑定修前源码                              |
| `pnpm exec turbo run typecheck --force` | 22/22，0 cache                                                     | 不能覆盖之后 WIP                          |
| `pnpm exec turbo run lint --force`      | 12/12，0 cache，106 既有 warning / 0 error                         | 不能覆盖之后 WIP                          |
| `pnpm test:routing`                     | 4/4，零 skip                                                       | 绑定修前源码                              |
| 离线 `pnpm test:engineering`            | 4/4，零 skip                                                       | 绑定修前源码                              |
| Auth tarball 样板                       | 16/16 TAP、零 skip；9 公共入口、2 深路径拒绝、缺 Auth peer 反例    | 历史产物，不等于 r4 最终 tarball          |
| 文本插件 tarball 样板                   | 选中/未选双场景 strict + HTTP/资源与导入审计通过                   | 历史产物，不等于 r4 最终 tarball          |
| 默认堆官方 Webpack 冷构建               | 完整 exit 0，101.279s，heapLimit 4288 MiB，无扩堆/探针，含 sitemap | 历史构建结果                              |
| 可达平台严格声明                        | 29 文件/消费者零自有诊断，上游 100 条单列                          | 历史窄探针，不能当最终全诊断通过          |
| 独立类型反例                            | 裸对象与 number token + string 服务合法编译                        | P1 根因证据；当时总体 `CHANGES REQUESTED` |

R1 原始证据父目录：`/private/tmp/nexty-independent-review-20261121-4vesjp6z/reviewer/`。
R1 冷构建 BUILD_ID `WsQIImRX54g-u9qqV6KBw`。这些证据绑定修前源码；全绿检查没有覆盖该类型漏洞。

E3-1 原只读剖析：原配置在 server 收尾 OOM，堆峰值 4048.60 MiB；仅禁生产 cache 后 server/edge/client
探针峰值为 2999.47/2727.93/3442.00 MiB，三段编译通过但当时完整 build 仍因无 DB 退出，不能算修复。
之后 E3-2 无探针完整冷构建 104.595s 与阶段 3 实施后 100.513s 均 exit 0，R1 又复验 101.279s。
这些是不同源码/实验条件，不把探针峰值当成当前无探针冷构建实测内存，也不把 4288 MiB heapLimit
当作整机 4 GiB 能稳定构建的保证。`experimental.webpackMemoryOptimizations` 单开已失败并撤回，不重复该实验。

### C. 历史返修 R2 与暂停点 R3

| 历史轮次  | 当时实际结果                                                                                  | 历史状态                             |
| --------- | --------------------------------------------------------------------------------------------- | ------------------------------------ |
| P1 修前红 | 新类型负例对旧 tarball 报 unused expect-error，证明原检查漏掉直接对象与 token 扩宽            | 红例保留，不混作环境故障             |
| R2 主修复 | 工厂名义构造 + token 不变；新 tarball 双场景 strict/HTTP/导入图通过；独立反例支持类型缺口关闭 | 该包不含最后 lint 补正               |
| R2 lint   | `#pluginBrand defined but never used`，exit 1                                                 | 当时阻断；后续源码继续返修           |
| R3 暂停点 | private slot 用于 guard；Node24.15/pnpm10.26 下 runtime build/lint、9/9 unit 通过             | 历史中间绿灯，不覆盖 r4 最终 tarball |

返修报告：`/private/tmp/nexty-independent-review-20261121-4vesjp6z/implementation/repair-r1.md`。
独立 R1 报告：同父目录 `reviewer/review-r1-flash.md`；R2 中间报告与反例在 `reviewer/r2/`。
R3 是当时暂停点，不是最终轮次。临时目录可能被清理，不能以路径存在代替结果。

### D. r4 最终验收与批准

r4 在 writer 停写后的固定源码/产物上完成九门禁与九组私有探针。独立最终代码/产物 Review 的结论为
`APPROVED`，关闭范围仅为 REV-01、TYPES-01、DEPS-01。

| 门禁 / 探针           | r4 最终事实                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PG16.14               | domain 283/283、packages 243/243、零 skip；冻结合同和迁移资产保持不变                                                                                      |
| 边界 / type / lint    | 边界零违规；typecheck 22/22；lint 12/12、106 既有 warning、0 error                                                                                         |
| routing / engineering | routing 4/4；离线 engineering 4/4，均零 skip                                                                                                               |
| Auth tarball          | HTTP 16/16；9 公共入口；2 个私有路径拒绝；缺 Auth peer 反例保持 fail closed                                                                                |
| 文本插件 tarball      | 选中/未选 2 场景通过；插件类型负例 6 项、私有不变量与生命周期探针通过                                                                                      |
| 默认堆冷构建          | `next build --webpack` cold `.next`、无扩堆，98.957s，heapLimit 4288 MiB，exit 0 含 sitemap                                                                |
| Auth strict           | 真实安装消费者在 build 后含 `.next/types`；29 个平台声明文件，`skipLibCheck:false`，全部诊断 0                                                             |
| 完整候选消费者        | 11 tarball offline/frozen 安装；36 个公开 exports 可解析/加载；直接 npm alias import 通过                                                                  |
| 项目专用合同          | 7 项 Auth API 负例、11 项自定义权限/角色负例；PG roots 独立打开 `exactOptionalPropertyTypes` 并通过                                                        |
| 依赖裁剪              | 实际包目录 476→359；`du -sk` 759532→475596 KiB；Commerce/Nano/Google SDK 与未选驱动均未进入 Auth-only 图                                                   |
| 源码与产物绑定        | `codeSourceChangedDuringChecks=false`；`frozenAssetChanges=[]`；根锁 SHA256 `fe4e9ce41f54b28dc3c2e83b2b8aeef876d9f2aaa5331ed8df39281aff63190e`；index 为空 |
| 范围限制              | 不支持从结果推导所有 UI 浏览器、所有第三方声明组合、真实 registry/支付/SSO 或生产发布已完成                                                                |

TYPES-01 的五份补丁分别对应 Better Auth、Better Auth Core、Fetch、Drizzle 和 Next 的精确版本选择器。
选择器与声明目标以 `patches/compatibility.json`、包内 manifest 和外部 release manifest 为准。依赖版本
一旦变化，旧 patch context 与运行期依据都可能失效，必须重新做源码核对、标准 patch 生成、strict
消费者和新 tarball 验证；不能只更新 hash、放宽 peer 或从安装图移除已选依赖来维持绿灯。

DEPS-01 的完整候选消费者 smoke 只验证指定 11 包组合可安装并加载公开入口，不等于 UI 浏览器验收，
也不等于任意可选能力组合都已验证。包目录数来自实际安装树；KiB 来自同一主机 `du -sk node_modules`，
不是网络下载量或独占物理磁盘量。

本轮返修内容包括公开 compatibility 产物生命周期、peer selector 重复版本修正，以及 npm alias
目标名/引用修正；这些修复由 r4 绑定结果复核。早期失败仅作追溯证据，不作为最终绿灯。

本轮可选核对快照与证据：
`/private/tmp/nexty-closeout-20261121-5fmpfdbf/implementation/flash/closeout-facts.json`。
它用于追溯本轮核验，不替代本页的现行事实，也不是恢复工作的前置条件。该快照绑定以下 r4 证据路径：

- `/private/tmp/nexty-closeout-20261121-5fmpfdbf/reviewer/r4/gates.json`
- `/private/tmp/nexty-closeout-20261121-5fmpfdbf/reviewer/r4/private-final/results.json`
- `/private/tmp/nexty-closeout-20261121-5fmpfdbf/reviewer/r4/private-final/full/receipt.json`
- `/private/tmp/nexty-closeout-20261121-5fmpfdbf/reviewer/r4/post-private-source-binding.json`

### E. 2026-11-22 UI/OPS r2 最终验收与批准

以下结果由主控提供，绑定 writer 停写后的当前 WIP，只覆盖 UI-01 的 Auth+组织私有样板子范围和
OPS-01 的可选 observer/fixture 聚合子范围。实施 writer 的任务约束是不读取 reviewer 目录；本节
事实来自主控转述，不能据此证明 OS 层零访问、目录隔离或已有独立访问审计。

| 检查 / 验证                | 实际结果                                                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 九门禁 r2                  | 全部 `exit 0`；检查期间源码变化为 `[]`                                                                                                                                  |
| PG 16.14                   | domain `283/283`、packages `252/252`，零 skip                                                                                                                           |
| type / lint                | type `22/22`、lint `12/12`，均强制 `0 cache`；lint 为 106 个既有 warning、0 error                                                                                       |
| routing / 离线 engineering | routing `4/4`；离线 engineering `4/4`                                                                                                                                   |
| Auth 新 tarball            | build/type/strict/lint 通过；原 HTTP `16/16`、browser `2/2` 通过                                                                                                        |
| 插件样板                   | 选中/未选双场景通过                                                                                                                                                     |
| 默认 V8 无扩堆冷 Webpack   | 完整 `exit 0`，含 sitemap；冷构建子命令墙钟耗时 `104.157s`。wrapper 为 `107.92s`，两者不可混用                                                                          |
| 私有 r1 前段               | 13 组通过；修前 browser 因 organization list 的 503 被误判为确认失效而失败                                                                                              |
| 返修写集与证据复用         | 只动 `account.tsx`、`browser.test.mjs` 和 fixture README；返修前后 11 个平台 payloadHash 全部相同，因此复用已验包、类型与 observer 证据                                 |
| 私有 browser r2            | 13 个流程、2 个隔离 context、1280 与 390 宽度；5 个状态的 axe 4.11.1 检查零违规；零 skip；95 条脱敏结构 records                                                         |
| 背压 20k                   | `count=20000`、`value=42`、`writableLength=writableHighWaterMark=65536 bytes`；error/drain listeners 各 1                                                               |
| EPIPE / stdout sink        | 真实关闭读端后业务仍返回 `42`、进程 `exit 0`；默认 sink transport 失败降级丢弃，不杀业务，保留固定有界监听                                                              |
| 严格类型声明               | Auth tarball 消费者 build 后 0 诊断；只覆盖本轮 Auth-only 范围                                                                                                          |
| 源码、Git 与冻结资产       | HEAD 不变 `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`；index 为空；非 Markdown 源码指纹 `6efe53fa9547422edf443f83ee5ce329dcedad8f296691d0652ef3163bf1a286`；冻资产变化 0 |

主控提供的证据父目录为
`/private/tmp/nexty-auth-ui-ops-20261122-aa2klkkg/reviewer/`。以下路径清单由主控提供、只作为交接
索引；writer 的约束是不读取它，不能把该约束写成已由系统证明的零访问结论：

- `r2/gates.json`
- `r2/source-changes-during-checks.json`
- `r2/private-final/browser/receipt.json`
- `r2/private-final/browser/accessibility.json`
- `r2/input-reuse.json`
- `r1/private-final/results.json`
- `r1/private-final/backpressure.json`
- `r1/private-final/stdout-sink.json`

独立代码 Review 结论为 `APPROVED`，范围仅为上述两个子范围。UI-01 不表示全组件或完整产品 UI 完成；
OPS-01 不表示通用监控平台、告警、持久化或排空完成；REG-01 的目标方案已由用户确认，但仍不表示
registry 可访问或真实发布完成。

<a id="ui-01-r11-local-approval"></a>

### F. UI-01 R11 本地子范围最终验收

主控独立 Review 仅批准本轮三个本地子范围：SDK 故障恢复、本地电脑/窄屏主链、基础可访问性。
org:user 快照与成员显式刷新是 SDK/工作区故障恢复的实现机制，不另列为独立目标。UI-01 整卡仍为
**P2 / 子范围已验**；这次批准不扩大为完整 UI、
真机、实际 VoiceOver、axe、全 WCAG、默认 page 以外的可选 LoginDialog 模式或其他暂停项。

本轮实施过程中确有失败与返修，相关原始失败证据保留在本任务证据链；旧 REV/TYPES/DEPS 等失败
不能并入、替代或混作本轮 UI 轮次。任何失败都未改写成一次全过，本轮现行结论只引用
`r11-official` 与 `final-r1`。最终实现的主要边界是：

- SDK 返回、`data`、`error` 与 unknown 分层处理；refetch/hook 的 `resolve(void 0)` 不当作读取成功，
  初次无数据不伪造空成功，原始 SDK message 不进入 UI。
- confirmed mutation 后只刷新、不重放；刷新 pending/连续失败时保留确认提示、输入锁与恢复入口，
  并明确“操作已成功但刷新失败/勿重复”。只有没有 confirmed mutation 时才使用普通刷新失败提示。
- 组织/成员快照同时绑定 organization 与 user，并校验返回值中的实际 id/user；scope 切换后续读取
  pending 不卸载已确认状态，也不把甲组织数据或旧 retry 发给乙组织。
- `set-active` 不保证通知 active member signal，因此新 TeamDashboard 挂载/scope 切换通过公开
  member refetch/读取同步本人成员状态，不使用私有 store。
- 已确认本人 leave 后，仅保留父级安全恢复入口，重试只允许 `setActive(null)`；不恢复失效团队数据、
  邀请或操作。普通 null、401/403、ban 或其它明确拒绝隐藏旧敏感数据和操作；network/其他 unknown
  保持未确认、可重检，不冒充成功或授权拒绝，并在 scope 快照仍匹配时保留安全恢复上下文。
- Header 窄屏菜单以 viewport 宽度上限约束，姓名/邮箱在 `min-w-0` 容器中完整换行，头像不收缩；
  保留公开 `@sunpcm/niu-ui/styles.css` 与唯一应用 Tailwind utility 生成合同。

| 检查 / 证据       | 最终事实                                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `r11-official`    | 官方 CLI exit `0`、零 skip：core `12/12`、旧独立 P1 private `12/12`、public `6/6`、SDK 独立 `14/14`、visual/基础 a11y `7/7`、readRecovery `2/2`、deniedRead `1/1`     |
| 默认堆冷构建      | 官方 Webpack、默认 V8 heap、无扩堆，真实冷构建 exit `0`；cleanup `[]`                                                                                                 |
| 窄屏键盘          | 稳定菜单 bbox `x=0 width=320 height=342.5`，viewport `360`；Escape 与焦点返回真实通过，主控已查看截图                                                                 |
| `final-r1` 根门禁 | 串行 8 门禁全 exit `0`：PG domain `283` / packages `254` 零 skip、boundaries `0` 违规                                                                                 |
| type / lint       | force typecheck `22/22`、force lint `12/12`，均 `0 cache`；lint `103 warning / 0 error`                                                                               |
| routing / 离线    | routing `4/4`、offline engineering `4/4`，均 exit `0`、零 skip                                                                                                        |
| `final-r1` Auth   | 主控新核实 `sample-auth-MeW9zY` 的 `acceptance.log` / `browser.log`：HTTP `16/16`、browser `2/2`，零 skip                                                             |
| 插件样板          | plugin enabled/disabled 真实消费者 verify 均 exit `0`、零 skip                                                                                                        |
| lint 差分         | 与旧 `106` warning 比较 `added=[]`、`removed=3`：LoginPage missing router dep、DashboardSidebar any、LoginForm any                                                    |
| 源码 / Git 绑定   | 非 Markdown 指纹 `8bad77f5ee2a2618c94b0be48c2ba512d15c448553473185fd03c62ac2548f17`；根锁 hash `fe4e9ce41f54b28dc3c2e83b2b8aeef876d9f2aaa5331ed8df39281aff63190e`     |
| 冻结 / Git 状态   | 冻结资产变化 `0`；branch/HEAD/index 原样；任务 35 路径保留；原 `.next/BUILD_ID` 文件 SHA256 恢复为 `c1d7d3464142103997170f2b127dd572383b86db5347d4eb2504270f3f14a231` |
| 独立 Review       | 主控完成独立 Review，正式结论 `APPROVED`；仅限本节三个本地子范围                                                                                                      |

公开复现入口如下；本轮完整 CLI 另加主控独立反例，详情见上述证据标签。
`pnpm --filter @niu/web build` 由该 harness 内部执行，不是另一次独立外部冷构建。

```bash
node scripts/test-reference-auth-local.mjs \
  --extra-case=./test/reference-auth/ui01-cases.mjs
```

`final-r1` 串行根门禁的公开入口如下；这次文档收口没有重跑它们：

```bash
pnpm test:pg:local
pnpm check:boundaries
pnpm exec turbo run typecheck --force
pnpm exec turbo run lint --force
pnpm test:routing
ENGINEERING_PNPM_INSTALL_MODE=offline \
ENGINEERING_PNPM_STORE_DIR=/Users/sunpcm/Library/pnpm/store/v10 \
pnpm test:engineering
pnpm --filter @niu/sample-auth-app verify
pnpm --filter @niu/sample-plugin-app verify
```

非 Markdown 指纹口径为 Git 可见 path/hash，排除 `.md`、`.env*`、`.npmrc`，以 key 排序的 compact
JSON 序列化后计算 SHA256；它不是整个 worktree、ignored 文件或真实配置的证明。

主控指定的证据根为
`/private/tmp/nexty-ui01-local-20261123-0d9w5k2s`，本轮只引用以下主控证据标签：

- `r11-official`
- `final-r1`

临时证据可能被清理，不是恢复任何任务的先决条件；它也不能替代后续改动所需的重新绑定与受影响门禁。
真机、实际 VoiceOver、axe、全 WCAG、默认 page 以外的 LoginDialog 模式、完整浏览器/主题/全产品 UI、
真实邮件/OAuth/Captcha/SSO、REG、团队资源权限矩阵、奖励规则及其他暂停项均未由本轮批准。

<a id="reference-auth-p1-final"></a>

### G. 参考应用 Auth P1 最终验收

范围仅为参考应用的 Auth+组织本地 P1 及必要测试基础设施：匿名/OTP、组织授权/Origin/跨组织隔离、
邀请接受与成员管理真实界面、席位边界/并发补偿，以及保留 signed cookie 与 member 行时的 ban/revoke
敏感读拒绝。产品行为沿用既有角色、邀请期限、组织和套餐规则；真实团队套餐订阅使用合成 fixture，
不调用支付。静态五席只属于独立样板，没有改写成参考应用规则。

相对本轮起始 WIP，主控 audit 确认的本轮写集为以下 12 个路径。worktree 仍包含其他本轮之前已有的
合法 WIP，这份列表不代表整个 worktree 仅有这些改动：

- `TODO.md`
- `apps/web/src/actions/team/index.ts`
- `docs/agent-review-loop.md`
- `docs/platform-architecture.md`
- `fixtures/sample-auth-app/scripts/network-guard.cjs`
- `fixtures/sample-auth-app/scripts/verify.mjs`
- `package.json`
- `scripts/test-reference-auth-local.mjs`
- `test/packages/sample-auth-network-guard.test.mjs`
- `test/reference-auth/core-cases.mjs`
- `test/reference-auth/harness.mjs`
- `test/reference-auth/next-email-hook.mjs`

| 检查 / 证据          | 最终事实                                                                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `r18-official`       | 默认 CLI 的 core `12/12`、独立 private `12/12`，零 skip；覆盖真实 UI、Server Action、DB 断言和恢复流程                                                                              |
| 默认堆完整冷构建     | 官方 Webpack、默认 V8 heap、无扩堆完整 `exit 0`；清理完成 `[]`，检查期间 `sourceDelta=[]`                                                                                           |
| 参考输入复用         | 后续唯一新增代码差异为 `sample-auth network-guard.cjs`、`scripts/verify.mjs` 与新 guard unit；hash 证明参考应用、runner、hook、core、全部平台包和锁字节不变，因此复用 24 项与冷构建 |
| final-r3 PG16.14     | domain `283/283`、packages `254/254`，含新增 guard `2` 项；零 skip                                                                                                                  |
| final-r3 根门禁      | boundaries `0` 违规；force type `22/22`、force lint `12/12` 均 `0 cache`，lint `106 warning / 0 error`；routing `4/4`、离线 engineering `4/4`，零 skip                              |
| final-r3 Auth / 插件 | 新 tarball build/type/public-types/lint 均 0；HTTP `16/16`、browser `2/2`，零 skip；插件 enabled/disabled 真实消费者均 `exit 0`、零 skip                                            |
| 定向私有探针         | cleanup `3`、Flight `12`、guard `2` 与 baseline mutation `red -> restore green`、host-readiness 逻辑 `9` 均通过                                                                     |
| Auth 宿主就绪        | `host-identity-preflight` 记录 configuration passed、`CONNECT_TIMEOUT` retry、assertIdentity passed；只读调用确认无 DDL/迁移，正式 acceptance 仅运行一次                            |
| 最终源码 / Git       | HEAD `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`；branch 不变；index 为空；冻结资产变化 0；锁 hash `fe4e9ce41f54b28dc3c2e83b2b8aeef876d9f2aaa5331ed8df39281aff63190e`；WIP 保留      |
| 独立 Review          | 主控完成独立 Review，正式结论 `APPROVED`；批准范围仅为本节 P1，不包含完整 UI 或其他暂停卡                                                                                           |

最终非 Markdown 指纹为
`e9c4b55f7e473f5a0c894513a0a598ebf7ad117fcbb0ff96c11931850ae0d9ac`。算法为：
对 Git 可见的非 `.md` 文件先计算各自文件 hash，组成 map 后按 key 排序，以 UTF-8 JSON、
`,` / `:` 无空格分隔符序列化，再计算 SHA256；snapshot 排除真实 env/npmrc 与 ignored 文件。
该口径与旧 UI/OPS 指纹 `6efe53fa9547422edf443f83ee5ce329dcedad8f296691d0652ef3163bf1a286`
不同，不能混用。

主控提供的证据基址为
`/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/`。以下路径由主控提供，只作为交接
索引；文档 writer 的任务约束是不读取 reviewer 目录，本节事实均由主控转述。该约束不证明 OS 层零访问、
目录隔离或已有独立访问审计：

- [review-final.md](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/review-final.md)
- [pre-doc-binding.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/pre-doc-binding.json)
- [result.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/r18-official/result.json)
- [reference-auth-summary.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/r18-official/reference-auth-summary.json)
- [independent-cases.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/r18-official/independent-cases.json)
- [reference-input-reuse-final.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/reference-input-reuse-final.json)
- [gates.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/final-r3/gates.json)
- [source-changes-during-checks.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/final-r3/source-changes-during-checks.json)
- [guard results.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/guard-regression-r2/results.json)
- [flight-contract receipt](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/flight-contract-r12-receipt.json)
- [host-ready contract](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/host-ready-contract.json)
- [audit-final-code.json](/private/tmp/nexty-reference-auth-p1-20261122-kywj0lgh/reviewer/audit-final-code.json)

`final-r1`、`final-r2` 的早期失败继续保留为返修历史，不写成“全历史一次通过”。最终判断只引用
`final-r3` 与上述固定候选；中间 mobile 失败也继续属于未获本轮授权的 P2 扩大范围。

<a id="f02-admin-auth-local-approval"></a>

### H. 2026-11-26 F02 后台 Auth 定向验收

主控独立 Review 批准的是本轮新增后台 Auth 回归模块及其定向覆盖，不表示完整后台、完整 UI-01、
全部参考应用或真实认证服务全绿。本轮范围仅新增
`test/reference-auth/admin-auth-cases.mjs`；没有产品行为修复，先前后台定位失败均保留。覆盖包括
公开权限合同与 fresh server guard、正常管理员功能、普通用户/管理员/超级管理员职责差异、管理员
封禁普通用户、角色提升/撤销、合成数据库 session 撤销、超级管理员受控代登录及退出恢复。

删除账户、积分和其他后台业务、真实邮件/OAuth/Captcha/SSO/AI、真实用户数据及其他权限规则未验。
测试只使用合成账号、合成角色和隔离 PG16，通过现有正常 UI、Server Action、Better Auth session
端点与局部 guard 合同验证允许/拒绝；不包含漏洞复现、请求篡改或绕过路线。

| 检查 / 证据             | 最终事实                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `r5-full` 默认 P1       | core `12/12` 通过                                                                                                               |
| `r5-full` 新增后台 Auth | contract、admin-positive、role-session-impersonation、normal-denial 共 `4/4` 通过                                               |
| 旧 UI-01 差异           | r1 原公共 UI `6/6`；r2 与 r5 均未完成，r5 为 `5/6`，剩余 `accept/leave retry only unfinished activation` 以 `TimeoutError` 结束 |
| 失败归因                | r5 的旧 UI 文件与产品源码均与起始候选一致；当前不能据此确定产品 bug，也不能声称已修复或全绿                                     |
| 聚合 CLI                | 正式参考应用聚合 `exit 1`，唯一未完成项是上述旧 UI 组；不能写成整体 `exit 0`                                                    |
| 冷构建                  | 官方默认堆完整冷构建成功；cleanup `[]`、检查期间 `sourceDelta=[]`                                                               |
| 历史诊断保留            | r5 之前后台正常角色定位失败及中间结果继续保留；最终测试修正未扩大权限合同，也没有产品修复                                       |

`final-gates` 与参考应用聚合结果分开计算。以下 8 项串行门禁均 `exit 0`：

| 门禁              | 结果                                          |
| ----------------- | --------------------------------------------- |
| PG16              | domain `283/283`、packages `254/254`，零 skip |
| boundary          | `0` 违规                                      |
| force typecheck   | `22/22`，`0 cache`                            |
| force lint        | `12/12`，`0 cache`；`103 warning / 0 error`   |
| routing           | `4/4`，零 skip                                |
| 离线 engineering  | `4/4`，零 skip                                |
| Auth 真实 tarball | verify `exit 0`，零 skip                      |
| 插件真实 tarball  | verify `exit 0`，零 skip                      |

源码与证据绑定如下：

- 非 Markdown 指纹：`258ae26b9149fede045a1988ee9b7e91ded114d247c2fda83100a103bf219a2`。
- 新 case SHA256：`141a120dddea9d6af6a4713e5288e5e859fc92a656d11ab51086029c85e3f6bc`。
- 根锁 SHA256：`fe4e9ce41f54b28dc3c2e83b2b8aeef876d9f2aaa5331ed8df39281aff63190e`。
- `.next/BUILD_ID` 恢复后文件 SHA256：
  `c1d7d3464142103997170f2b127dd572383b86db5347d4eb2504270f3f14a231`。
- branch/HEAD/index 原样，冻结资产与既有 WIP 保持；HEAD 仍为
  `a1f04f9eaa0a8e2480f55e3dc03cf4ddeaee73c4`。

主控提供的运行证据文件为
[extra-groups.json](/private/tmp/nexty-admin-auth-jyddcV/reviewer/r5-full/reference/extra-groups.json)
与 [results.json](/private/tmp/nexty-admin-auth-jyddcV/reviewer/final-gates/results.json)。这些事实由主控
消息转述，文档 writer 不读取 `reviewer`。临时证据可能被清理，不是恢复任何任务的先决条件，也不能
替代后续源码变化所需的重新绑定和受影响门禁。

旧 UI-01 超时只列为后续待定位项，不主动恢复；本轮批准没有下一卡授权，其他工作继续暂停。

H 节保留的是 2026-11-26 当时停点，包括 r5 的旧 UI `5/6` 与聚合 `exit 1`，不追写成通过；
2026-11-27 之后形成的独立诊断、正式验收和当前边界统一见下节。

<a id="ui-01-recovery-r3-final"></a>

### I. 2026-11-27 UI-01 恢复与后台角色测试稳定化正式验收

主控独立 Review `APPROVED` 的范围仅为 `test/reference-auth/ui01-cases.mjs` 与
`test/reference-auth/admin-auth-cases.mjs` 的时序稳定化。没有产品行为、锁、迁移、权限、角色、
席位、资金、邀请期限或奖励规则变化。本次参考应用已定义的完整本地验收全绿；不代表完整产品 UI、
全部后台、参考应用未纳入本次验收的场景或真实外部服务全覆盖。不能把本节批准写成产品 bug 已定位或
修复。

本轮返修前，旧 UI-01 `accept/leave group timeout` 未复现：`baseline-diagnostic` 目标 `4/4`、
`baseline-original-lifetime` 目标 `3/3`，合计 `7/7`。2026-11-26 r2/r5 的旧间歇超时根因仍不确定；
历史 H 节保留当时结论，不用本轮结果反推产品根因或声称已修。

两个测试文件只做必要的等待同步：

- 离队场景使用可控 in-flight latch，在真实本地 `set-active` 重试已经到达、UI pending 仍锁定且仅见
  一个请求时释放；随后等待响应、合成 DB 与最终真实个人工作区页面，不重复 accept/leave。
- 后台用户在正常 UI 搜索后等待当前筛选结果稳定，再定位行和动作；操作结果以合成 DB、session 与真实
  UI 为准，不依赖短暂的成功 toast。明确拒绝反馈和原有业务断言保留。

候选与正式运行均绑定同一 r3 源码：

| 检查 / 证据                | 主控提供的事实                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `candidate-r2` 历史对照    | 目标 `4/4` 通过，但后台 role-session-impersonation 仍失败；`candidate-r3` 才稳定测试时序                                                                                        |
| `candidate-r3` 聚合        | 22 个原组加 3 个额外重复共 `25/25`；聚合日志内 13 个额外组、默认 12 个；目标 UI 组加 3 次重复为 `4/4`；`exit 0`、零 skip                                                        |
| `official-r3` 正式参考应用 | core `12/12`、UI `6/6`、admin `4/4`，合计 `22/22`；`exit 0`、零 skip。目标在同一 r3 候选合计 `5/5`（诊断 4 + 正式 1）                                                           |
| 默认堆冷构建               | 两轮官方 Webpack 冷构建均成功；`cleanup=[]`、`sourceDelta=[]`                                                                                                                   |
| 源码 / 锁 / 构建恢复       | 候选非 Markdown map SHA256 `9096bb9c745fd181480bab710fde64fa291eaa549752b0146dc0695c44e421fa`；全部候选及检查前后 hash 一致                                                     |
| 测试文件 SHA256            | UI-01 `5ddd3e545682bd8a5c5199ba0b4c3f72a9bca814089905cb71c1daa28adcb011`；admin `bdb188ca05676bbc767626f41332d25489d6a47bd07bdc89846220a818d78991`                              |
| 根锁 / BUILD_ID            | 根锁 `fe4e9ce41f54b28dc3c2e83b2b8aeef876d9f2aaa5331ed8df39281aff63190e`；恢复后 `.next/BUILD_ID` 文件 SHA256 `c1d7d3464142103997170f2b127dd572383b86db5347d4eb2504270f3f14a231` |
| Git / 冻结状态             | HEAD、index、冻结资产和既有 WIP 原样；没有 commit/push/merge/pull/rebase，也没有产品、后端或依赖改动                                                                            |

`final-gates` 八项均 `exit 0`：

1. PG16 domain `283/283`、packages `254/254`，零 skip。
2. boundary `0` 违规。
3. force typecheck `22/22`，`0 cache`。
4. force lint `12/12`、`0 cache`，`103 warning / 0 error`。
5. routing `4/4`、零 skip。
6. offline engineering `4/4`、零 skip。
7. Auth 真实 tarball verify：build、public types、HTTP、browser 等通过，零 skip。
8. plugin enabled/disabled 真实 tarball 的 strict 与 acceptance 均通过，零 skip。

以下证据路径由主控提供，writer 没有读取 `reviewer` 目录；临时证据可能被清理，不能替代后续代码变化
所需的重新绑定与受影响门禁：

- [diagnostic-results.json](/private/tmp/nexty-ui01-recovery-lEYHp0/reviewer/candidate-r3/reference/diagnostic-results.json)
- [reference-auth-summary.json](/private/tmp/nexty-ui01-recovery-lEYHp0/reviewer/official-r3/reference/reference-auth-summary.json)
- [final-gates/results.json](/private/tmp/nexty-ui01-recovery-lEYHp0/reviewer/final-gates/results.json)
- [final-code.json](/private/tmp/nexty-ui01-recovery-lEYHp0/reviewer/final-code.json)

UI-01 整卡仍为 **P2 / 子范围已验**。真机、实际 VoiceOver、axe/全 WCAG、全产品 UI、真实服务、
REG-01、产品决策及其他卡均未由本节批准；当前没有下一卡，暂停状态见[当前停点](#当前停点与结论)。

<a id="reference-lifecycle-local"></a>

### J. 2026-11-28 用户生命周期、后台及组织管理本地验收

独立 Review `APPROVED`。本轮为参考应用的两个本地场景增加回归测试，并修正后台用户表格的测试定位。产品规则沿用现有实现。

| 操作入口             | 本轮验收结果                                                                                                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 个人设置和后台详情页 | 用户修改姓名后，刷新页面、实时会话、合成库与后台详情均显示新姓名。后台详情也核对邮箱和无有效订阅状态。                                                                                                                                          |
| 用户本人注销         | 公开 Auth 接口在用户拥有组织或有有效个人订阅时拒绝注销，账号和会话仍有效。符合条件的用户注销后，关联登录记录和会话清除，访问设置页返回登录。                                                                                                    |
| 后台账户管理         | 普通管理员查看合成用户时没有代删操作。超级管理员取消确认会保留目标账号。确认删除时分别验证组织所有者、有效订阅阻塞。成功删除后，成员、来源、余额及登录记录清除，订单、终态订阅和积分流水保留原 ID，用户关联置空。对象存储采用未配置 R2 的路径。 |
| 组织管理             | 真实浏览器登录并创建团队。负责人通过公开接口更名、切换和删除。更名保留成员，干净组织删除后清除其成员关系，独立对照组织保持原状。                                                                                                                |
| 组织拒删与恢复       | 有效团队订阅、已过期订阅历史、仅有组织积分流水三种条件均返回 403，保留各自的组织、成员及账务记录。删除当前组织被拒时，安装版会先清空会话的活动组织，三次均回到个人工作区；负责人显式选回均成功。当前参考应用通过公开接口提供更名和删除。        |

**正式结果**　`official-r4` 通过 24/24（既有 22 组、用户与组织各 1 组），零跳过，默认堆 Webpack 冷构建成功，自有资源全部清理。根级八项串行门禁均退出 0。PG16 domain 283/283、packages 254/254，边界零违规，强制类型检查 22/22、lint 12/12（103 个既有 warning，0 error），routing 和离线 engineering 各 4/4。Auth 及插件 tarball 消费者验证通过。

返修记录保留在本轮证据中。首轮等待姓名保存超时，返修后验证真实初始化、提交和持久化。第二轮收紧后台详情卡定位。其后正式回归在重复筛选用户时等不到 HTTP 响应，诊断确认表格已经空闲且只剩目标行。最终用例等待唯一精确目标行及空闲状态，兼容查询缓存命中。

正式参考应用与根门禁共用非 Markdown 指纹 `e014b73d95103421f078fd234535304408d00bb4db519d9b444d71883aa32ce7`。检查前后源码一致。真实 R2 对象清理、支付联调、完整后台和 UI-01 扩展仍在各自专项。设置页姓名标签与输入框缺少显式关联，留待基础可访问性扩大范围时处理。

[本地运行入口](docs/agent-review-loop.md#reference-lifecycle-command) · [正式验收回执](/private/tmp/nexty-lifecycle-wwM4NW/reviewer/official-r4/reference/reference-auth-summary.json) · [根门禁回执](/private/tmp/nexty-lifecycle-wwM4NW/reviewer/final-gates/results.json)。这两份回执存于本机临时目录。

<a id="admin-credit-local"></a>

### K. 2026-11-30 后台用户积分调整与退款后统计

独立 Review 对本地调账与列表净消费子范围给出 `APPROVED`。测试使用合成账户、订单和隔离 PG16。普通用户访问后台用户列表回到设置页，导航没有后台入口。管理员从列表行内按钮操作，超级管理员从详情页操作。调账 action 的服务端 fresh 管理员检查另经源码核对。

- **余额与流水。** 订阅、购买积分分别验证增加、设置和扣减，包含显式清零、超额扣减限零。每笔有效变化追加一条有符号的流水，核对两个桶的差额和余额、实际操作者、去空白后的理由。详情中已打开的流水会自动更新。零增量与取消没有新增流水，纯空白理由无法提交，对照用户的余额和流水均保持原值。
- **订单退款。** 同一笔合成订单从 12.34 美元部分退款 4.00 美元，再全额退款，列表与单币详情分别显示 12.34、8.34、0.00。美元大小写归并，列表按币种分别显示 5.31 美元和 4.56 欧元，待付款及失败订单不计，对照用户保持 98.76 美元。该用例直接更新合成订单退款记录。
- **当轮观察一｜详情净收入。** 上述两个币种在详情中显示为 9.87。再加入待付款 70 美元、失败 80 美元后显示 159.87。建议采用列表的已结算订单范围，抵扣退款后按币种分别展示。
- **当轮观察二｜积分用量。** 消耗 12 积分再全额退回，两笔关联流水合计为零，两个余额桶恢复。详情“累计消耗积分”依次显示 0、12、12。建议保留累计用量，注明包含后续退回的消耗。若需了解实际消耗，可另列扣除退回的净用量。

定向首轮修正了测试对行内按钮的定位，第二轮三组通过。正式参考应用在默认堆 Webpack 冷构建后 27/27 通过，含原有 24 组、两个新增公共用例及一个独立积分退回观察。根门禁八项通过，PG domain 283/283、packages 254/254，边界检查三项为空，强制 typecheck 22/22、lint 12/12（103 个既有 warning、0 error），routing 和离线 engineering 各 4/4，Auth 及插件 tarball 消费者验收通过。非 Markdown 文件在正式验收与根门禁前后相同，运行结束后原构建缓存已恢复。本轮非 Markdown 候选指纹为 `0f0cd5b3745b4ddde6120ded4d77d2bc2292ec4536c77ef121c3780082ecba90`。此次仅改测试与文档，真实支付专项 PAY-01 继续暂停。

[公共用例运行入口](docs/agent-review-loop.md#admin-credit-command) · [正式回执](/private/tmp/nexty-admin-credits-7yn_gw65/reviewer/official-r1/reference/reference-auth-summary.json) · [积分退回观察](/private/tmp/nexty-admin-credits-7yn_gw65/reviewer/official-r1/reference/usage-observation.json) · [根门禁回执](/private/tmp/nexty-admin-credits-7yn_gw65/reviewer/final-gates/results.json)。运行回执位于本机临时目录。

<a id="admin-stats-local"></a>

### L. 后台统计、反馈与健康检查的本地验收

独立 Review 为 `APPROVED`，覆盖下列参考应用场景。统计口径见[产品总览 F04](docs/product-overview.md#f04) 和 [F07](docs/product-overview.md#f07)。

| 场景 | 在隔离 PG16、真实 Next 和 Chromium 中核对的结果 |
| --- | --- |
| 个人详情与订单 | USD 和 EUR 分别列出，大小写归并。只有待付或失败订单时显示无已结算订单，全额退款保留相应币种的零额。订单数仍含所有状态。中英文详情核对通过。 |
| 累计积分用量 | 通过 Commerce SDK 消耗 13 分，再按原流水全额退回，详情仍显示 13 并说明包含已退回的用量。两桶余额恢复，关联流水相抵。独立对照另测得 0 → 12 → 12。 |
| 批量发放与订阅 | 两个收件人各有一笔购买积分流水，大小写重复邮箱不会多发。核对未注册邮箱反馈、取消、操作人、理由、两桶及对照账户。分别读取年付的下次发放日、月付无分期日和终态无有效订阅，读取前后比对账本。 |
| 后台概览 | 7 天和 30 天页面分别与数据库对照。原查询计入未来的订单、退款、注册、用量、活跃人数和订阅变动，修复后按各自事件时间排除。用窗口外的原订单验证窗口内退款，用同一条积分退回验证跨窗净用量。累计用户及 MRR 存量对照通过。日趋势、来源、收入分布及窗口订单提醒的筛选经源码核对。 |
| 反馈 | 两个合成用户提交后均能直接看到自己的新反馈。管理员改状态、回复后，提交者重新读取可见回复，对照用户的列表与记录保持隔离。修复前两次提交均需手动刷新。 |
| 应用健康 | 匿名回环探针校验公开字段和禁止缓存头。暂停、恢复当轮独占 PG，依次得到 200、503、200。Redis 未配置，接口明确返回 `skipped`。 |

正式参考应用在默认 V8 堆的 Webpack 冷构建后 **34/34** 通过。其中 32 组可从[仓内验收入口](docs/agent-review-loop.md#admin-credit-command)复跑，另两组独立检查积分退回和 PG 故障恢复。八项根门禁全部通过。PG16 的 domain 283/283、packages 254/254 均零跳过，包边界三项为空。强制 typecheck 22/22、lint 12/12 均零缓存命中，lint 有 103 个既有警告、0 错误。路由与离线工程各 4/4。Auth tarball 的声明、构建、HTTP 和真实浏览器，以及插件启用和禁用两种 tarball 消费者均通过。

临时让用户详情计入未结算订单，公共用例在对应业务断言失败，随后还原并核对工作树指纹。正式验收与根门禁绑定同一非 Markdown 候选 `1d2ec2ce4680795328e3970f2c4464dcc934c3fbb15593a891b559041898aa67`，均已恢复原构建缓存和临时资源。使用本地合成订单和积分流水，真实支付、部署、SSO、REG-01、Nano 和其他待决策项继续暂停。

[正式参考应用回执](/private/tmp/nexty-local-stats-6u7bkw95/reviewer/official-r1/reference/reference-auth-summary.json) · [八项根门禁](/private/tmp/nexty-local-stats-6u7bkw95/reviewer/final-gates/results.json) · [未结算订单反证](/private/tmp/nexty-local-stats-6u7bkw95/reviewer/mutation-proof/summary.json) · [活动指标修复前对照](/private/tmp/nexty-local-stats-6u7bkw95/reviewer/activity-before/reference/activity.json)。这些临时运行回执保存在本机。

<a id="ops04-team-read-local"></a>

### M. 2026-12-01 团队任务和结果读取

OPS-04 的读取部分获独立 Review `APPROVED`。通过参考应用已有的可选任务历史入口，验证[团队资源读取规则](docs/product-overview.md#team-resource-read-policy)。本地生成开关关闭，使用合成任务和图片。

- 同一团队的普通成员只看到自己发起的 5 条任务。团队 owner 和 admin 均看到本团队全部 13 条，包括 2 条无法确认发起人的旧记录。站点 admin 作为普通团队成员时也只看到自己的记录。
- 三个账号分别切到个人空间，负责人切到另一个团队，每次核对列表、结果详情和图片。普通成员升权后在原会话打开队友的结果，降权后在原页面刷新，旧结果和列表项消失，本人的任务仍可读。
- 首轮冷构建通过，测试数据回读发现 `.123800` 被驱动截成 `.123000`。修复分页时间参数后，在真实 PG16 核对了同毫秒不同微秒、同时间不同 ID 和旧游标的翻页结果。临时移除团队 admin 的团队读取权后，领域测试仅有对应角色断言失败，随后已按字节恢复。

正式参考应用采用默认堆 Webpack 冷构建，33/33 组公共用例通过，零跳过。八项根门禁通过。PG16 的 domain 287/287、packages 254/254，均零跳过。包边界三个检查项为空，强制 typecheck 22/22、lint 12/12（103 个既有警告，0 错误），routing 与离线 engineering 各 4/4。Auth 及插件的离线 tarball 消费者验收通过。两套验收绑定同一非 Markdown 指纹 `413c127694663429b3819f14603aefc4d36d4999a5f9d95f1c6b69547697ab07`，运行期间源码无变化，原构建缓存已恢复，参考应用临时资源已清理。

本次批准仅覆盖已有任务历史及结果读取。取消他人任务的写权限仍待决定，支付及其他暂停项保留原状态。

[公共复验入口](docs/agent-review-loop.md#admin-credit-command) · [正式参考应用回执](/private/tmp/nexty-team-read-a46y_je7/reviewer/official-final/reference/reference-auth-summary.json) · [八项门禁](/private/tmp/nexty-team-read-a46y_je7/reviewer/gates-final/results.json) · [权限回归反证](/private/tmp/nexty-team-read-a46y_je7/reviewer/mutation-proof-r2/summary.json)。运行回执保存在本机临时目录。

## 恢复执行入口

**最新参考应用验收见[团队任务读取验收](#ops04-team-read-local)，暂停范围见
[当前停点](#当前停点与结论)。** 本节记录的是未来专项收到明确任务后如何重建可信起点，不代表恢复
开发或 Review；上游相关工作的建议顺序见[上游对比](#upstream-comparison)。

1. 先读本页的当前停点、已关闭范围和证据边界，再从本文件所在 worktree 核对主仓、分支/HEAD、
   dirty/index、Node/pnpm、根锁 hash 和冻结资产；保留所有 tracked/untracked WIP。可选的
   `closeout-facts.json` 快照存在时用于追证；快照缺失不影响从本页理解既有结论，也不是恢复前置。
   若任务涉及上游更新，先按[更新保护边界](docs/platform-architecture.md#upstream-update-boundaries)
   核对来源新 SHA、功能去向与定制差异，不直接套用来源仓文件。
2. 临时证据可能被清理。若后续改动触及本平台候选，必须重新生成同一源码/产物绑定并运行受影响门禁；
   不能只引用历史 r4、UI/OPS r2、参考 Auth P1、2026-11-26 F02 后台 Auth、R11 或 2026-11-27
   测试稳定化绿灯。2026-11-27 的候选、正式结果与证据边界只由
   [I 节](#ui-01-recovery-r3-final)维护。只有
   `reference-input-reuse-final.json` 所绑定的参考应用、runner/hook/core、平台包和锁字节保持
   不变时，才允许复用历史参考 P1 的 24 项与冷构建；这不自动复用 F02 后台 Auth 定向组。F02 以
   本节新 case hash 和 `r5-full` 证据绑定为准，任何相关输入变化都重新验收。已批准子范围不为后续
   无关改动自动重开，但扩大范围也没有获授权。R11 的临时证据同样不是恢复前置；Markdown 收口不改
   已审非 Markdown 指纹，后续代码变化仍须重新绑定并执行受影响范围。
3. 精确声明补丁升级时，先核对上游运行期源码和公开 d.ts，再重做最小 patch；消费者只复制其实际选择的
   精确 selector，更新自己的 `pnpm.patchedDependencies` 并重新生成锁。`patch_hash` 只绑定内容，
   不证明语义兼容。
4. 需要重新验收时，串行执行新 tarball 正反例、PG、边界、强制 type/lint、routing、离线 engineering、
   Auth/插件样板与默认堆完整冷构建。以下命令是入口示例，本次文档收口没有重跑：

```bash
node --version
pnpm --version
pnpm test:pg:local
pnpm check:boundaries
pnpm exec turbo run typecheck --force
pnpm exec turbo run lint --force
pnpm test:routing
ENGINEERING_PNPM_INSTALL_MODE=offline \
ENGINEERING_PNPM_STORE_DIR=/Users/sunpcm/Library/pnpm/store/v10 \
pnpm test:engineering
pnpm test:reference-auth:local
pnpm --filter @niu/sample-auth-app verify
pnpm --filter @niu/sample-plugin-app verify
```

参考 Auth 默认入口运行 12 个 P1 core 组；`--skip-core` 只用于诊断 extra case，不能代表 P1。
必备环境、离线 Playwright/Chromium、PG16 与 macOS sandbox 约束见
[测试与 Review 操作说明](docs/agent-review-loop.md)。

5. 冷构建需独占合成 PG 和安全配置注入、起始 `.next` 移出保留、默认 V8 堆无扩容，运行
   `pnpm --filter @niu/web build`；核对完整退出与 sitemap。不得为了成功读取真实 `.env` 或接真实服务。
6. writer、门禁执行方和独立 Review 继续分项绑定同一源码/产物。当前停点不包含下一步实施授权，
   也不包含 commit/push/merge/真实发布/部署；REG-01 的已确认方案、外部准备和后续授权条件见问题台账，
   UI-01 扩大范围及其他卡只在各自条件满足并收到新任务后启动，不得从
   [最新验收](#ops04-team-read-local)推定下一卡授权。

迁移/启动/外部验收还需守住：身份先核验、迁移显式执行、启动仅只读检查、真实外部调用另有具体授权。
日志只记合成环境的结果；不写真实 key、连接串、会话或业务数据。数据库回退不能靠删表/降级冻结 SQL。

## 文档整理记录

2026-11-21：保留 26 份旧输入原文及 SHA256，移出 19 个重复/过时现行路径；随后按用户确认
拆分三份核心文档，补全技术架构与关键链路。

本轮三单收口：r4 最终独立 Review 批准后，关闭 REV-01、TYPES-01、DEPS-01，并把架构、Auth 样板、
Auth 包与补丁说明对齐到最终事实。文档收口不重跑已通过源码门禁，不新增功能，不改变冻结资产，
不表示真实 registry/支付/SSO/生产发布已完成。

2026-11-22 UI/OPS r2 文档收口：把当前停点统一到已批准的 Auth+组织 UI 子范围和可选
observer/fixture 聚合子范围；补录主控提供的九门禁、私有 browser、背压、EPIPE、源码指纹与证据路径；
把 REG-01 拆成可执行的分状态条件清单。其他 9 张卡和 UI/OPS 扩大范围继续暂停。本次文档收口步骤
只改 Markdown，没有重跑门禁、修改源码、commit、push 或发布；这不会抹除此前本轮已批准的源码实施和
验收事实。

同日 REG-01 文档决策更新：记录用户确认的 GitHub Packages、`@sunpcm` 私有首发六包、`next`
预发布 tag 与本机隔离验证位置，同时保留版本可用性、ACL、许可、凭据、网络、真实发布、回读、
升级/回退和部分失败恢复等未执行门禁。本次没有开发、运行门禁、commit、push 或真实发布。

同日上游对比回写：产品总览增加能力归属索引，架构集中维护更新保护边界，本页维护比较快照、
已迁入/待验收分类与未来顺序。仅做文档自检，没有重跑源码门禁或改变历史批准；暂停范围见当前停点。

参考应用 Auth P1 文档收口：将各轮长过程压缩为已解决问题、唯一产品修复和关键追证；
新增最终验收节，集中记录 r18 official、final-r3、参考输入复用、安全指纹和独立 Review。历史 UI/OPS
r2 批准、REV-01/TYPES-01/DEPS-01 关闭保持原范围，不合并成本次全 UI 批准。操作说明补录参考 Auth
CLI、环境与离线隔离约束。本次只改 Markdown，没有启动服务/PG/build/门禁，没有 commit、push、merge
或发布；当前仍没有下一卡授权。

UI-01 R11 文档收口：记录 SDK 故障恢复、本地电脑/窄屏主链、基础可访问性三个本地子范围的独立批准，
补录 r11-official、final-r1 的计数、公开复现入口、lint 差分、源码/锁/BUILD_ID 文件 SHA256 和
临时证据边界；本轮失败证据与历史 P1 批准原样保留。整张 UI-01 仍停在子范围已验，本轮只改 Markdown，
没有改源码、锁、CLAUDE、tests、冻结资产或 Git index，也没有重跑门禁、build、PG 或浏览器。

2026-11-26 F02 后台 Auth 文档收口：补录新增 extra case 的独立批准、实际运行证据、8 项最终门禁、
源码/锁/BUILD_ID 绑定和临时证据边界；明确旧 UI-01 `accept/leave retry only unfinished
activation` 超时仍待定位，参考应用聚合 CLI 因该旧组非零退出，不能写成全绿。R11、参考 Auth P1、
UI/OPS r2 和更早全绿事实均保持原范围。本轮只改 Markdown，没有修改源码、锁、CLAUDE、测试或冻结资产，
也没有重跑门禁、build、PG 或浏览器；没有下一卡授权。

2026-11-27 UI-01 恢复与后台角色测试稳定化文档收口：新增 I 节集中记录返修前目标未复现、仅两测试
文件的等待同步、候选/正式参考应用结果、两轮冷构建、八项 final-gates、源码/锁/BUILD_ID 哈希和
临时证据路径；H 节 r5 `exit 1` 与当时停点原样保留。UI-01 整卡仍为 P2 / 子范围已验，真机、
VoiceOver、axe、全产品 UI、真实服务、REG-01、产品决策及其他卡继续暂停。本轮只改本 Markdown，
未运行门禁、PG、build 或浏览器，未修改源码、锁、CLAUDE、测试或冻结资产，未 commit/push。

历史设计、阶段计划、摩擦清单、模块迁移记录与旧日志见[归档索引](docs/archive/2026-11-21/README.md)。
以后按 [README 的信息归属规则](README.md#文档维护规则)维护，不另建平行路线图、状态表或摩擦清单。
