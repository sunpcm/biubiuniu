# Nano 任务读取边界

产品规则见 [团队资源读取规则](../../../../../docs/product-overview.md#team-resource-read-policy)；本页仅解释实现和消费接口，不维护进度。

- `identity.ts` 从 fresh workspace guard 派生读取 scope（当前用户、活动组织），不接收客户端提供的用户、组织或角色。组织读取在 PG 语句内再次验证成员关系和团队角色；站点 admin/superadmin 不参与。普通团队成员通过任务 `spend_tx_id` 指向的原始同组织 `usage` 流水识别发起人，缺失 actor 的历史任务仅团队 owner/admin 可读，不猜测或改写冻结记录。个人空间按个人 subject、user_id 读取。
- `NanoCoordinator.listReadable/getReadable/canRead` 共用 PG 内部读取谓词，前者在 cursor/order/limit 之前限定 product、subject 和成员/actor，且不取输入或结果 payload。内部 `get/listBySubject` 不是用户读取授权接口，原任务调度和写入另有合同。详情及图片入口统一通过 `getReadable`。
- 新 opaque cursor 仍含 `createdAt/id`，额外保存 PG UTC 微秒级 `createdAtExact`，排序和比较均使用原 timestamp、ID。旧 Date-only cursor 在原锚点仍可读且毫秒匹配时找回完整时间；锚点已不存在或不再可读时，仅能退回旧毫秒边界，跨权限/数据变化不保证旧 cursor 的无遗漏快照。
- 发起、扣费、幂等键和取消的写授权不变。新接纳直接返回原 DTO；重复命中只有当前可读才返回任务元数据，不可读用通用 NOT_FOUND。取消仍按既有 subject 写规则执行；未决定「能否取消他人任务」。已执行的取消若没有可读结果（含投影读取失败），返回无内容 204；SDK 保持原成功 DTO 类型，在该状态产生固定 `NanoHttpError(204, NO_READABLE_RESULT)` 回执信号，不重试，UI 显示已受理而非失败，不伪造状态或退款。不可读的状态特定取消错误也不返回任务状态。
- 私有任务 API 使用 `Cache-Control: private, no-store`；React 客户端不复用 HTTP 缓存，历史与选中结果在账号/工作区变化时重建，localStorage v3 键包含账号与组织，旧的共享团队键不迁移。重新聚焦、返回标签页和手动刷新触发读取复核，授权失败清理详情/历史。已经交付至客户端的字节不能被服务端远程收回，本卡不引入实时推送撤销。
- `/api/ai-demo/video` 的生成写入口仍关闭，历史 demo 状态接口独立于 Nano 的持久交付合同，不扩大本卡 scope 或引入 demo 功能；正式开放该能力须另定任务所有权及读取合同。
