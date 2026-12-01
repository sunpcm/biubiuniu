# 本地发布工具与许可说明

本页只维护工具接口和固定约束。包职责与发布链路见[架构](../docs/platform-architecture.md#产物消费发布与版本回退)；
阶段进度、待办/授权条件与验收结论只见 [TODO](../TODO.md)。原来的两份发布说明已合并到本页。

## 准入、产物与许可

机器准入集合是 [packages.json](packages.json)，每次从实际 package.json/exports 展开所选依赖闭包，
这里不重复维护包名单/数量/版本。根、app、fixtures/templates、内部 Mail 与非准入配置包必须私有。
allowlist 仅允许本地打包检查，不授权上传，也不证明消费者有读取权限。

保留原有 `ISC`/`UNLICENSED`/NOTICE，发布前核实上游模板与案例素材再分发范围；不能把生成器 ISC
当作所有迁入资产许可，不能删 NOTICE 或改 license 洗去来源。产品环境/域名/价格/模型/素材、真实
`.env`/凭据、数据/备份、缓存/日志和测试数据库不能进入包。

工具只消费已审 tarball，不自行 build/pack/prepublish。最终产物不能残留未解析的
`catalog:`/`workspace:`/`link:` 或越界 file 引用，消费者不挂平台源码或跨仓 alias。
内部依赖、optional peer、数据库 profile 与兼容范围分别检查；选最小 profile 不自动裁剪 npm 安装图。

## 执行环境与网络边界

Node `24.15.0`、pnpm `10.26.0`；publish/promote 还检查 npm 主版本至少 11。
CLI 使用根依赖的 semver，不声称零第三方工具依赖。

`--registry` 只接受 `http://127.0.0.1:<port>` 或 `http://[::1]:<port>`，拒绝 localhost、https、
userinfo、额外 path/query/fragment、跨 origin tarball 与 redirect。npm 子进程使用最小环境、
`--ignore-scripts`、隔离的 0600 npmrc/cache 和 request guard，不继承任意 NODE_OPTIONS。
父进程回读同样限定 origin/redirect。CLI 不是远端生产发布入口。

认证参数仅限自有 loopback 的合成凭据；argv 参数仍可能进入进程列表/历史，不能放真实 secret。
stock Verdaccio 7.0.2 的默认 JWT API 模式下，publish/whoami 需要服务端签发 Bearer token；
直接 Basic publish 或用明文密码代替 token 不成立。CLI 无 login 子命令，登录由受控 fixture 完成。
真实 registry 准入和凭据注入按总账 REG-01 另行处理。

本地命令的 registry 参数保持 loopback-only，不能通过配置指向远端。真实 registry 发布需要独立的
受控入口、读写凭据引用与回读合同；它不是本 CLI 的放宽开关，也不在本页预置远端命令。两边的共同
输入只应是已经审核并完成 manifest 绑定的 tarball，具体条件与状态归 TODO 的 REG-01。

## 命令接口

先固定源码/WIP、审核实际 tgz 和证据，再使用：

```bash
node scripts/release/cli.mjs --help
node scripts/release/cli.mjs inspect <preview.tgz> --json
node scripts/release/cli.mjs manifest \
  --artifact <package-name>=<preview.tgz> \
  --source-commit <40-hex-sha> --channel preview --out <preview-manifest.json>
node scripts/release/cli.mjs prepare-stable <preview.tgz> \
  --version <stable-semver> \
  --internal-versions '{"<package-name>":"<stable-semver>"}' --out <stable.tgz>
node scripts/release/cli.mjs publish-local <candidate-manifest.json> \
  --registry http://127.0.0.1:<port> --tag candidate --receipts <receipts.json>
node scripts/release/cli.mjs verify-local <candidate-manifest.json> \
  --registry http://127.0.0.1:<port> --receipts <receipts.json> --json
node scripts/release/cli.mjs promote-local <candidate-manifest.json> \
  --registry http://127.0.0.1:<port> --receipts <receipts.json> --gate <gate.json> \
  --stable-manifest <stable-manifest.json> --tag stable
```

上面是参数位置示例，不是已生成产物或已授权执行的回执。每个入选包各给一条 `--artifact`，
`--allowlist` 可覆盖默认机器清单，但不能借此扩大当次授权。

- **inspect**：检查身份/版本、tar 成员/路径、exports、依赖协议和禁止的产品配置。
- **manifest**：确定性 manifestHash/payloadHash、sha256/SRI、sourceCommit、数据库合同与依赖闭包。
  dirty 源码需另绑定文件 hash，sourceCommit 不能冒充未提交内容。
- **prepare-stable**：只改产物版本和内部精确依赖，不重新构建，不覆盖输入/既有输出；peer 不兼容即失败。
  对 stable tgz 重新 inspect/manifest/Gate，不复用 preview 证据。
- **publish-local**：只允许 candidate/next，保护 latest/stable；副作用前保存 baseline/pending receipts，
  回读一致后记完成。重试依据原 receipts 与实际 registry，不用当前 tag 重新发明 baseline。
- **verify-local**：固定按 candidate 检查版本/tag/integrity/latest。走稳定提升要完整 receipts；
  `next` 发布不能当作等价 candidate 提升输入。
- **promote-local**：要求稳定 SemVer、candidate receipts 与实际 Gate；逐包更新 stable 并回读。
  多包 dist-tag 非事务，中途失败为 incomplete，不能声称整体回滚。

成功提升后才原子写 stable manifest，已有文件可保存到 `.previous`；该文件只是上次本地 manifest，
不是 registry 多版本回滚点，也不保证它与新 manifest 的写入构成同一事务。

## Gate 与数据库绑定

必需 ID 以 [promote.mjs](../scripts/release/lib/promote.mjs) 的实现为准：
profile 为 `minimal`、`auth`、`auth_credits`、`nano_payments`；runtime 为 `node`、`vite`、`next`。
每项必须匹配同一 manifestHash/payloadHash，真实结果 passed/exit0，非空执行命令，
逐包 version/payloadHash/sha256 与 evidence 字节哈希一致；每个入选包至少有真实消费/内容证据覆盖。
占位 JSON、空 evidence、旧 manifest、错 hash、失败 check 或缺 ID 都不能通过。
工具检查绑定/结构，执行真实性仍由真实运行与独立核验负责。

数据库合同来自实现的 DATABASE_CONTRACT_VERSION，不是 SQL journal 条数。兼容区间、profile/module
version/checksum 必须与消费者一致；只读启动检查不代替显式迁移，没有自动 down migration。
真实发布、私有权限、供应商、SSO 和存量数据的进度都只回写总账，不能从本地工具可用推导外部已通过。
