# Auth + 组织私有样板

本页只维护接口/使用说明；功能定义、架构与进度分别见 [README 统一导航](../../README.md)，不在这里维护验收结论。

此 fixture 是平台的第二个独立消费者，仅启用 OTP 注册/登录、会话和组织，使用 `auth` migration profile
及固定 5 席的两只静态 billing 端口。`package.json` 为 private，不进入 release allowlist。
`template/` 全部从零编写，不复制参考应用；它本身不从 workspace 链接运行。验证器将它复制到仓库外的
独占临时消费者，生成 private manifest，用本轮真实 `pnpm pack` tarball 安装公开包，再运行应用。

## 一条命令验证

前置条件：Node `24.15.0`、pnpm `10.26.0`，冻结安装的根工具依赖、本机已有 `postgres:16-alpine`
镜像、根 `node_modules/.modules.yaml` 中对应的完整 pnpm store，以及宿主显式提供的 Playwright
模块和 Chromium 可执行文件。浏览器变量缺失或驱动版本不匹配时验证失败，不降级为 skip。

```bash
export SAMPLE_AUTH_PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs
export SAMPLE_AUTH_BROWSER_EXECUTABLE=/absolute/path/to/chrome-headless-shell
pnpm --filter @niu/sample-auth-app verify
```

当前执行宿主的离线入口是
`/Users/sunpcm/.npm/_npx/9833c18b2d85bc59/node_modules/playwright/index.mjs` 和
`/Users/sunpcm/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`。
验证器只把两个变量转发给独立消费者测试；它们不进入应用 manifest，也不允许用 `NODE_PATH`、
源码 alias 或安装时网络补包替代。

验证器读取实际安装记录里的 store 路径；需要切换已有缓存或证据父目录时：

```bash
SAMPLE_AUTH_PNPM_STORE_DIR=/absolute/path/to/store/v10 \
SAMPLE_AUTH_EVIDENCE_ROOT=/absolute/path/to/existing/evidence-parent \
pnpm --filter @niu/sample-auth-app verify
```

不要传真实 `.env`、连接串、provider key 或已有数据库。验证器清除继承的业务配置；数据库、角色凭据、
Auth secret、HTTP origin 都由本轮生成。Docker 仅允许本机 socket，`--pull=never`，PG 数据在 tmpfs，
仅发布 `127.0.0.1` 的随机端口，退出按 owner 标签停止并核对容器删除，不挂载已有卷。

## 验证过程与证据

1. 构建本轮 WIP 发布包，打包 allowlist 中的全部候选发布物并走已有 `inspectTgz` / closure / manifest。
   sourceCommit 只代表基准；package-source-audit 包括未跟踪源码，另绑定 dirty、diff 和 payload hashes。
2. 独立消费者只直接声明 Auth、Next adapter、DB、PG、runtime 等实际选择的平台包；平台闭包全部由本地
   tarball 满足。消费公开 exports，私有深路径必须报 `ERR_PACKAGE_PATH_NOT_EXPORTED`，解析路径必须
   位于消费者 node_modules，禁止 `NODE_PATH`、源码 alias 和手工 symlink。
3. `scripts/consumer-lock.mjs` 从根锁文件复用 registry integrity 和快照，校验真实 tarball 的
   name/version/依赖/peer，写入显式单 peer 集合的独立锁文件。执行 pnpm
   `--ignore-workspace --offline --frozen-lockfile --ignore-scripts`；不重写发布包，不伪造缓存 metadata。
   消费者只声明所选平台包和子入口需要的 peers；optional peer 可缺席，出现时必须兼容。alias 锁引用
   保留真实目标名和最终 context，不能冒充另一个真实包名的 peer provider。精确 patch selector 以包内
   compatibility manifest 与外部 release manifest 为准，不从根工作区整图继承。
   若已审查的组合确实需要兼容例外，只从消费者已选的精确父包版本、peer 与 provider 生成一次；
   其它父版本、peer 版本或全局 selector 仍按原 peer 范围 fail closed。
4. 在消费者自己的安装树内执行官方 Webpack build、真实 TypeScript 和 ESLint；HTTP 进程从该产物启动。
   根 Turbo 不把 fixture 模板当作另一个 workspace 应用编译；本入口的独立编译是对应的正式验收。
5. 本轮新建独占 PG16，通过真实 CLI 迁移/幂等、身份拒绝、启动兼容、OTP/Origin/会话、组织与席位并发、
   fresh 封禁/成员撤销、各类失败启动及其只读快照。Node TAP 无 skip；失败即非零退出。
6. 同一轮真实 tarball 消费者、真实 build 和合成 PG 上运行桌面 `1440×960` 与移动 `390×844` 浏览器
   测试，覆盖加载/OTP/错误关联/pending 防重/键盘焦点/会话恢复、个人与组织切换、SDK 返回的会话
   错误、短网络故障后的重新检查，以及退出失败后重试。会话检查失败会清除陈旧账号展示并提供
   “重新检查会话”；退出请求失败也会清除陈旧展示，但明确说明服务端退出尚未确认并允许重试。
   会话存在时，组织列表或工作区接口的明确 401/403 会按确认失效清理并要求重新登录；503、429
   以及其它未知传输错误只清理陈旧账号/组织展示，同时保留“重新检查会话”入口。服务恢复后可直接
   重检原会话和工作区，无需重新发送 OTP。
   原始 SDK `message`、响应正文或异常文本不会进入 UI 或日志。至少两个隔离 context 验证会话隔离；
   HTTP 与 WebSocket 只允许本轮 `server.base` 的精确 origin，其它地址一律阻断，包括同机不同端口。
   Browser TAP 同样要求零 skip。

阶段 3 更新：公开 DB/Auth 插件由 runtime 管理，seats 只传一份；公开入口可加载，私有深路径拒绝。
真实安装树禁止 Commerce/Nano；另建缺 Auth peer 消费者，迁移入口可加载，显式 Auth 装配拒绝缺 peer。
验收含真实 PG 连接在正常关闭和下游 start 失败后释放。官方 build 生成 `.next/types` 后，
`public-types` 以 `skipLibCheck:false` 检查真实安装树中的可达平台、供应商和消费者声明；
`public-types-diagnostics.log` 保留原始诊断，遇到任意诊断即非零退出。最终验收结果以
[TODO](../../TODO.md#验收证据与版本范围)为准，该范围仍不代表完整候选包组合或所有 UI 浏览器已通过。
新 runtime 与文本插件的完整严格检查见另一私有样板。

起始日志打印证据目录。目录中保存 `release-manifest.json`、`auth-evidence.json`、`commands.json`、
各步骤日志、真实 tarball、消费者源码/安装树和依赖清单。OTP 只在测试父子进程 IPC 中传递，不写报告，
也没有公开 OTP 查询路由；组织邀请使用本地无发送副作用的 mail 端口。浏览器不写 cookie/storage
state、trace 或 HAR；截图前清空 OTP 输入，只保留登录前后、组织与移动状态。默认可观测输出通常在
每次固定 bucket 更新时尝试写出一行 JSON，只含 label、计数、耗时和稳定错误码；宿主也可注入自己的
`ObservationSink`。父 IPC `snapshot` 是可选的进程内汇总入口，不向正常 UI 暴露技术细节。页面可以
发送验证码和登录，但需要验证器的合成收件箱，不能直接当生产认证模板使用。
若 stdout 消费端关闭或传输失败，默认 sink 会停用该进程内的 stdout 输出并丢弃后续观察记录，
不改变业务返回值或生命周期；它只持有该 transport 的错误监听和写回调，不注册全局异常处理器。
若 stdout 写返回 backpressure，默认 sink 会停止继续排队并只保留当前固定 label 的待发送标记；
读端恢复触发 `drain` 后，再以每个 label 的最新累计 bucket 合并输出。中间记录可丢弃，但累计计数
保留，业务调用不被阻塞。该传输仍只持有固定的错误/`drain` 监听，不按事件增加 listener；注入的
自定义 `ObservationSink` 继续按原逐条调用语义运行。正常 stdout 输出也是 best-effort，不保证逐事件
日志、完整事件保留或持久化，不能当作监控平台、告警或审计存储。

消费默认 stdout 时可按 `kind="sample-auth.observation"` 过滤，例如只把匹配行发送到本地开发终端：

```bash
set -o pipefail
pnpm --filter @niu/sample-auth-app verify | grep '"kind":"sample-auth.observation"'
```

嵌入式宿主可先替换 sink：

```ts
import { setObservationSink } from "./observability";

const restore = setObservationSink({
  write(record) {
    receiveRedactedRecord(record);
  },
});
// 应用关闭或测试结束时调用 restore()。
```

输出字段是固定白名单，不含 URL/query、cookie、OTP、token、SQL、连接串、异常原文或业务 payload。

`auth-evidence.json` 绑定 release manifestHash、各已消费包 payloadHash 和执行命令，供现有 `auth`
profile gate 使用。**只覆盖 Auth profile，不代表完整 release gate、真实 registry 或生产可发布。**
真实数据/服务、支付、SSO、Nano 不在本样板范围。

## 停止、清理与回退

正常/失败均停止本轮服务并关闭 DB 连接，PG 按 owner 标签清理；证据和消费者临时目录保留供 Review。
清理证据前先核对目录内 `owner.json`、路径归属和进程已退出，再只删除该次目录，不删除共享 store。
回退只撤销本轮 fixture/验收接线，保留开工文档 WIP，不用 reset/clean/stash。无 down migration，
冻结 SQL/module/meta/legacy-reference、PG16 接管合同与 `PRODUCT_ID="BiuBiuNiu"` 保持原字节。

装配问题与后续优先级统一见 [总账问题单](../../TODO.md#问题与开单台账)。
