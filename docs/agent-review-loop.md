# 测试与 Review 操作说明

本页只维护执行入口与隔离约束。功能与架构见 [README 统一导航](../README.md)；
当前进度、问题单、批准结论和暂停/恢复位置只见 [TODO](../TODO.md)，不复制历史验收数字。

## 运行环境

目标 Node `24.15.0`、pnpm `10.26.0`；先实际核对版本。安装设 `HUSKY=0`，使用冻结锁，
不安装共享 Git hooks。离线安装依赖已有的完整 pnpm 内容 store，缺包就报告缺口，不自动联网补包。
不使用 `NODE_PATH`、手工 symlink 或临时源码 alias 伪造模块解析。

## 固定入口

| 命令                                          | 实际范围                                                                      |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm test:pg:local`                          | 本机临时 PG16、合成身份/独占库、串行 domain/packages、拒绝 skip、owner 清理   |
| `pnpm build:packages`                         | 构建声明 build 的 `@sunpcm/niu-*` 产物                                        |
| `pnpm check:boundaries`                       | workspace/公开 exports/JS+d.ts 根闭包/运行依赖方向                            |
| `pnpm test:domain`                            | `test/domain/*.test.ts`，部分用例要求受控合成 PG 变量                         |
| `pnpm test:packages`                          | 先 build/边界，再 `test/packages/*.test.mjs`；缺 PG 变量可能 skip，不能计全绿 |
| `pnpm test:routing`                           | 通过 Next adapter 验证路由合同                                                |
| `pnpm test:engineering`                       | 私有包/env 边界、真实 tarball 外部消费、Prettier 插件、Turbo hash             |
| `pnpm exec turbo run typecheck --force`       | 强制实际执行已声明的类型任务及其构建依赖                                      |
| `pnpm exec turbo run lint --force`            | 强制实际执行已声明的 lint 任务                                                |
| `pnpm --filter @niu/sample-auth-app verify`   | workspace 外 Auth tarball、profile/gate、HTTP/PG/资源释放                     |
| `pnpm --filter @niu/sample-plugin-app verify` | 两套 workspace 外插件 tarball、strict 类型、导入/HTTP/生命周期                |
| `pnpm test:reference-auth:local`              | 参考应用 Auth+组织 P1；默认 12 组 core、真实 Next/UI/action、PG16 与冷构建    |
| `pnpm --filter @niu/web build`                | 官方 `next build --webpack`；需安全合成配置和冷构建前置                       |
| `pnpm --filter @niu/web db:migrate`           | 显式产品 canonical CLI；只对当次授权数据库执行                                |

Turbo 仅执行实际声明的 scripts。配置包没有 runner 时不能宣称通过；包内没有 test script 时，
行为用例可由根 runner 收集。fixture 模板的正式编译/验收在自己的 verify 中，不由根 Turbo 代替。
UI 产物检查不等于所有组件浏览器/可访问性测试，Mail 合同不等于真实邮件发送。

## 参考应用 Auth P1 CLI

`pnpm test:reference-auth:local` 默认执行 12 个 P1 core 组，真实使用当前参考应用 UI、Next
Server Action、合成 PG16 和数据库断言。必备环境变量：

- `REFERENCE_AUTH_EVIDENCE_DIR`：本轮独占、可写、可清理的脱敏证据目录。
- `REFERENCE_AUTH_PLAYWRIGHT_MODULE`：现有离线安装中的 Playwright 模块入口。
- `REFERENCE_AUTH_CHROMIUM_EXECUTABLE`：现有 Playwright 缓存中的 Chromium 可执行文件。
- `REFERENCE_AUTH_SANDBOX_EXEC`：OS 级 loopback-only sandbox 可执行入口。macOS 的
  `sandbox-exec` 路径已实测并可省略该变量；其他平台必须显式提供，但仅设置该入口不证明 profile
  语义兼容，仍需适配等价隔离且当前未验。

`REFERENCE_AUTH_ORIGIN` 可显式注入其他独占端口；未指定时固定为
`http://127.0.0.1:31337`，不会自动分配端口。该变量只接受 `http`、hostname 精确为 `127.0.0.1`、
显式 `1024..65535` 端口，且不得含路径、query 或 hash。PG16 只使用本机已有的
`postgres:16-alpine` 镜像，缺镜像就报告，不 pull；容器创建/删除由 runner 按 owner 标签管理。
编译器 origin、运行时 origin 和浏览器访问必须一致。

runner 始终执行默认 V8 heap、官方 Webpack 冷构建：现有 `.next` 移到本轮证据自有 scratch，
新构建完成后才启动 Next；只有 Next 确认停止后才恢复原 `.next`，失败身份保留供重试。

参考应用进程使用 `allow default` 后 deny 外部出站、仅放行 loopback 的 OS profile；它不承诺拒绝
所有 Unix socket 或本地 DNS IPC。独立 Auth 样板的 Socket guard 才严格拒绝 DNS 名、IPv6 与 Unix
socket。当前只有 macOS profile 已实测；其他平台未验，不能把同类可执行文件存在当作等价保证。

浏览器阻断 Service Worker，并且只允许本轮 Next 同源的 HTTP/WS，不允许其他本地端口。参考应用
收信由父进程持有的 loopback HTTP 内存 mail sink 完成，真实 Resend SDK 的 base URL 指向它；
OTP/邀请链接只保留在内存。独立 Auth 样板才使用 IPC 合成 OTP 收件箱。两者都不暴露生产 HTTP
查询端点，也不把 cookie、OTP、token、SQL 或连接串写到证据。

默认正式入口可追加 [UI-01](#ui-01-extra-cases) 或
[F02 后台 Auth](#f02-admin-auth-extra-case) 的公开 extra case，由同一 CLI 执行 core 与额外范围。

`--skip-core` 只供诊断额外 case，不能代表 P1 或完整 UI；它不会因 extra case 全绿而升级为正式验收。
独立 Reviewer 另备的私有反例是受控诊断，不是这个通用脚本或公开 case 的运行前置，不把 reviewer
路径、私有不变量或一次性缺口写进日常命令。任何正式执行都要核对零 skip、完整清理、源码变化为空与
对应源码/产物绑定。本机绝对依赖路径和临时证据路径由执行环境注入，不写成通用默认值。

<a id="ui-01-extra-cases"></a>

## UI-01 参考应用 extra cases

UI-01 的真实浏览器诊断入口复用同一 runner、冷构建、隔离 PG16、内存收件箱与清理合同：

```bash
node scripts/test-reference-auth-local.mjs \
  --extra-case=./test/reference-auth/ui01-cases.mjs
```

公开模块覆盖桌面、窄屏、登录、邀请、席位、创建/切换组织、退出、接受邀请、离开团队、读取失败、
confirmed mutation 后只刷新、跨 scope guard、键盘焦点、accessible name、pending 防重及 401/403
分流。登录提交限定在真实登录表单内，工作区与退出入口限定在可见 Dashboard Sidebar。故障只在浏览器层
拦截对应 Auth HTTP 响应，仍执行真实产品界面、Server Action、本地服务和数据库断言；不能以 HTTP
字符串或 mock 代替浏览器结果。

菜单测试从当前 trigger 打开后的 `aria-controls` 找到 popup，再核对 popup `aria-labelledby` 引用
同一条 trigger id，并验证 trigger 的动态 accessible name。固定 `aria-label` 不是 Radix 的最终
菜单名；也不使用固定弹出层名称、`force` 或 `first()` 猜测当前菜单。窄屏和桌面都要先断言响应式入口
真实可见且有正尺寸，再执行键盘与恢复行为。

键盘检查必须按当前实际页面登录模式选择元素。默认产品使用 page 登录；只有明确配置并启用
`NEXT_PUBLIC_LOGIN_MODE=dialog` 且页面真实显示 dialog 时，才可检查 LoginDialog。默认 page 场景应
检查实际登录表单、成员移除 alertdialog 的 Escape、焦点 trap/返回等合同，不能等待不存在的
LoginDialog，也不能把某一次模式的结果写成两种模式都已验。keyboard/ARIA 检查不等于 axe、真机读屏
或完整 WCAG。

应用样式自检需核对只公开消费 `@sunpcm/niu-ui/styles.css`、应用 Tailwind 唯一生成器扫描已安装包的
公开 `dist`，以及 `custom.utilities.css` 不重复引入 Tailwind。源检查与 CSS-only 编译不能替代主控
冷构建后的计算样式、真实 viewport 和菜单边界结果。

低成本实施自检可串行运行 `git diff --check`、目标 JSON 解析、`node --check` 与目标文件
Prettier/lint。冷构建、真实浏览器、隔离 PG16、完整全树门禁以及真机/VoiceOver/浏览器缩放手测
由主控在写入停止后统一执行；实施自检不能替代这些结果。若环境未安装 axe-core，不为本地验收联网
补装；也不把 keyboard/ARIA 检查写成自动 axe、真机读屏或完整 WCAG 已验收。

<a id="f02-admin-auth-extra-case"></a>

## F02 后台 Auth 参考应用 extra case

后台 Auth 定向诊断复用参考应用同一 runner、冷构建、隔离 PG16、真实 Next/UI/Server Action、内存
收件箱与清理合同：

```bash
node scripts/test-reference-auth-local.mjs \
  --extra-case=./test/reference-auth/admin-auth-cases.mjs
```

该模块只使用合成账号、合成角色和隔离数据库。它验证公开权限/fresh guard 合同、正常后台导航、
普通用户/管理员/超级管理员职责差异、管理员合法管理普通用户、封禁、角色升降、合成 session
撤销，以及现行规则下的受控代登录和退出恢复。删除账户、积分和其他后台业务不主动执行；需要观察
已有合法 UI 权限时只读，不触发生效。

测试走正式应用提供的正常操作和防御性允许/拒绝合同，不构造漏洞复现、绕过、恶意输入、请求篡改、
攻击自动化或真实目标探测。受控代登录只保留现有产品条款；不设计新权限。正常浏览器断言应使用真实
页面里程碑、当前 session、语义 dialog/alertdialog、菜单和导航状态；服务端 guard 可用隔离单元
检查覆盖允许/拒绝，不以 HTTP 字符串或 mock 代替真实 UI/action 结果。

运行仍禁止读取真实 `.env`/凭据/用户数据，禁止调用真实邮件、支付、OAuth、Captcha、SSO 或 AI，
也不得安装或联网补包。后台 extra case 通过只代表该定向模块，不升级为完整后台、完整 UI-01、参考
应用全绿或真实认证验收；旧 UI-01 extra case 的独立结果不能与该模块互相替代。`--skip-core` 仍只供
诊断，不能用于声称正式聚合通过。

<a id="reference-lifecycle-command"></a>

## 用户生命周期与组织管理本地验收

在上面的参考应用隔离环境中，从仓库根目录执行以下命令。两个生命周期模块仅操作当轮创建的合成账户与组织。用户模块通过个人设置和后台页面及公开注销接口操作。组织模块通过页面创建团队，通过公开 Auth 接口更名、删除和重新选择工作区。

```bash
pnpm test:reference-auth:local \
  --extra-case=./test/reference-auth/ui01-cases.mjs \
  --extra-case=./test/reference-auth/admin-auth-cases.mjs \
  --extra-case=./test/reference-auth/user-lifecycle-cases.mjs \
  --extra-case=./test/reference-auth/org-management-cases.mjs
```

<a id="admin-credit-command"></a>

## 参考应用后台、反馈、健康检查与团队任务读取

在本页所述回环环境、离线浏览器及独占 PG16 中，从仓库根目录运行完整公共用例。

```bash
pnpm test:reference-auth:local \
  --extra-case=./test/reference-auth/ui01-cases.mjs \
  --extra-case=./test/reference-auth/admin-auth-cases.mjs \
  --extra-case=./test/reference-auth/user-lifecycle-cases.mjs \
  --extra-case=./test/reference-auth/org-management-cases.mjs \
  --extra-case=./test/reference-auth/admin-credit-cases.mjs \
  --extra-case=./test/reference-auth/admin-net-spend-cases.mjs \
  --extra-case=./test/reference-auth/admin-batch-credit-cases.mjs \
  --extra-case=./test/reference-auth/admin-subscription-display-cases.mjs \
  --extra-case=./test/reference-auth/admin-overview-revenue-cases.mjs \
  --extra-case=./test/reference-auth/admin-overview-activity-cases.mjs \
  --extra-case=./test/reference-auth/feedback-cases.mjs \
  --extra-case=./test/reference-auth/health-cases.mjs \
  --extra-case=./test/reference-auth/team-resource-read-cases.mjs
```

订单用例写入本轮合成订单和退款金额，积分扣退使用本地 Commerce SDK 与 PG adapter。概览用例比较页面以及独占库中相同时间窗的结果。公共健康用例读取匿名就绪响应；独立的数据库中断恢复演练只操作当轮创建且已核对所有权的容器。

## 离线 engineering 参数

`ENGINEERING_PNPM_INSTALL_MODE=offline` 与 `ENGINEERING_PNPM_STORE_DIR` 指向已有完整 store。
实际安装记录在 `node_modules/.modules.yaml`；不要因为另一个 store 目录存在就假定内容齐全。
其余可注入项由 `test/engineering.test.mjs` 读取：

- `ENGINEERING_TEST_SCRATCH_ROOT`、`ENGINEERING_KEEP_SCRATCH`：独占临时证据及保留策略。
- `ENGINEERING_PNPM_EXECUTABLE`、`ENGINEERING_TAR_EXECUTABLE`：明确工具入口。

工程测试会串行暂改指定源码以验证 Turbo hash，再恢复原字节。它运行时不得有其他 writer、
变异或同树 build/typecheck。外部消费者必须来自真实 tarball，不能用 workspace 安装结果填绿。

## 隔离与执行顺序

1. 先核主仓、分支、HEAD、dirty/index、版本和当次授权；用户暂停时不开始测试或 Review。
2. 全部 writer 停写后才串行运行源码变异、PG、build、全树类型/lint、样板与工程测试。
3. 数据库使用新建合成库；优先一键入口，由脚本生成精确库名/角色/端口/连接与 guard。
   手工入口的精确变量以 `scripts/test-pg-local.mjs` 的 `syntheticEnvironment` 和目标 runner 为准，
   不从真实 `.env`、生产连接或已有卷兜底。
4. Canonical 迁移显式执行；启动 gate 只读。冻结合同见 `migrations-canonical.md`，不得通过改 SQL、
   放宽接管指纹或删除旧账本让测试通过。
5. 每步记录真实 command/cwd/HEAD/WIP 指纹、产物 hash、退出码、TAP 收集和 skip 数。
   缓存命中、mock、局部编译与完整冷构建分开，旧产物证据不覆盖新补丁。
6. 检查权限拒绝、业务失败、未执行与独立复核分项记录。子节点受阻时由已授权执行方受控代跑，
   不绕权限、不假装子节点已验证。

## Review 分工

实施节点负责写集内代码和自检；未参与实施的 Reviewer 负责源码/合同、反例与独立结论。
协调端可以执行受控检查，但不能把实施自检换名为独立批准。发现返修后重新固定候选与受影响证据；
错误传播、资金事务、插件可选边界按[架构](platform-architecture.md)核对；问题与验收结果回写 TODO。
提交、push、merge、真实依赖调用和部署分别遵循用户当次授权；Review 通过本身不解除这些边界。
