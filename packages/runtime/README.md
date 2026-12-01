# @sunpcm/niu-runtime

本页只维护接口/使用说明；功能定义、架构与进度分别见 [README 统一导航](../../README.md)，不在这里维护验收结论。

无框架的可信插件装配与生命周期。运行包零依赖，无环境读取、进程信号、目录扫描、数据库或 SDK。
它是显式代码组合，不是安全沙箱；不提供远程插件市场、热卸载或跨库事务。

```ts
import { createCapability, definePlugin, createRuntime } from "@sunpcm/niu-runtime";

const text = createCapability<{ normalize(value: string): string }>("product.text");
const host = await createRuntime([
  definePlugin({
    provides: text,
    validate: () => {
      /* 同步纯配置校验 */
    },
    setup: () => ({ value: { normalize: (value) => value.trim() } }),
  }),
]);
host.get(text).normalize(" hello ");
await host.close();
```

可选 observer 通过 `createRuntime` 的第二个参数注入；省略时保持原有 API、生命周期和零依赖边界：

```ts
const host = await createRuntime(plugins, {
  observer: {
    record(event) {
      // event 只含 phase/plugin/status/durationMs，失败时增加固定 error code。
      // observer 不接收 Error、message、stack、配置或业务 payload。
    },
  },
});
```

observer 在 `validate`、`setup`、`start`、`stop`、`close` 完成点收到冻结结构事件。初始化未到达的
阶段不会伪报完成；已到达的 rollback 阶段会照常记录。同步抛错和异步 reject 由 runtime 边界隔离，
不会替换宿主结果、改变生命周期顺序或造成未处理拒绝。observer 调用不等待异步完成，也不能作为
业务日志、追踪 SDK、远端指标或持久化队列。

提供方和消费者共享同一个 typed token；同 ID 不同 token 不等价。插件用 `requires: [token]`
声明直接依赖，通过 setup 的 `context.get(token)` 获取，未声明依赖拒绝。host `get` 在关闭开始后拒绝；
已经借出的服务由插件的 `stop` 负责阻止新工作。

`createRuntime` 只接受公开的 `definePlugin` 工厂产物。直接对象即使形状相同也会被类型系统拒绝；
原有直接对象消费者需要把定义包进 `definePlugin`，不改变 setup、start、stop 或 close 行为。
`Capability<T>` 保持不变性，不能把 `Capability<number>` 宽化后复用原 token 绕过服务类型；异构
`requires` 使用不携带服务泛型的 `CapabilityToken`。

结构/全部 `validate` → 拓扑序 `setup` → 全部 setup 成功后拓扑序 `start`。
关闭时先逆序 `stop` 所有已创建实例，再逆序 `close`，保障停止接收工作后才释放底层资源。
`stop` 必须兼容尚未 start 的实例。setup/start 失败同样清理已返回的实例；setup 中途尚未返回的
资源由插件自己 try/finally 释放。仅关闭插件拥有的资源，借用的 DB/服务不能再次关闭。
`close()` 并发/重复调用返回同一 Promise，错误后仍继续清理其他资源。
初始化与清理同时失败时 `RuntimeLifecycleError.errors` 保留原错误和各清理错误，`cause` 是原错误；
单独初始化失败保持原异常，单独清理失败使用 `runtime_cleanup_failed`。

关闭能力应从产品 import/安装图移除对应模块；显式静态 import 的代码仍会按 JS 规则求值。
产品拥有环境、路由/UI、信号、停机宽限期和持久化 profile；migration 只能显式执行。

独立真实 tarball 示例和严格类型反例见 `fixtures/sample-plugin-app`；Auth/PG 接线见
`fixtures/sample-auth-app` 和 PG `/composition`。两者都不复制 `apps/web` 文件，不通过源码路径消费。
