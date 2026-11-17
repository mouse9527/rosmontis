# 私有镜像说明

本仓库是 [lingr25/Rosmontis](https://github.com/lingr25/Rosmontis) 的私有镜像，不是 GitHub fork，和上游没有公开关联。

| 项 | 值 |
|---|---|
| 上游地址 | https://github.com/lingr25/Rosmontis |
| 同步时的上游 SHA | `73234e0ee8686211fd2399f0c89870e0028725ff`（上游 main，2026-11-13 15:04 +0900） |
| 同步日期 | 2026-11-13 |
| 上游原样提交 | 分支 `upstream`、标签 `upstream-73234e0` 都指向上面这个 SHA；`main` 只在它之上多一个提交，就是本文件 |
| 许可证 | MIT（见 `LICENSE`） |

上游以后的更新不会自动同步。要同步时，把上游新的提交 fast-forward 到 `upstream` 分支，重新评估后再合进 `main`，并更新这张表。

## 固定的 QQ 版本

| 项 | 值 |
|---|---|
| `QQ_DEB_URL` | `https://qqdl.gtimg.cn/qqfile/QQNTV2/9.9.37/release/816b3c79/QQ_3.2.35_261103_amd64_01.deb` |
| `QQ_DEB_SHA256` | `7de03862327abbd16da27130413698c9517782b27194afc593bc3abf9b55f9ac` |
| 包版本 | `linuxqq 3.2.35-54395`（amd64，官方 pcConfig.json 2026-11-03 发布） |
| `src/package_patch.json` 里的版本 | `3.2.32-52194`：上游开发时所用的版本，只在镜像里找不到 `/opt/QQ/resources/app/package.json` 时才会用到；正常构建时以安装包自带的 package.json 为准 |

- `QQ_DEB_URL` 要填**不带签名**的地址。Dockerfile 构建时会去 `im.qq.com` 换一个临时签名链接，签名大约 10 分钟后失效，所以带 `sign=` 的地址不能固定下来。真正保证供应链的是 SHA256。
- 构建时必须带 `--build-arg REQUIRE_QQ_DEB_SHA256=1`，否则会去下载官方最新版而不做校验。
- 集群节点是 amd64。在 arm64 机器上用旧版构建器（没有 buildx）时，`--platform` 不生效，要用 buildx 或者把 `FROM` 固定成 amd64 的 digest。

## 本仓库在上游之上的改动

| 改动 | 位置 | 说明 |
|---|---|---|
| 消息事件带 `real_seq` | `src/onebot/event_formatter.js` | 值是 NT msgSeq 的字符串，和 NapCat 一致；历史消息里的每条消息也带上了。没有 msgSeq 时不输出这个字段 |
| 历史消息接受 `message_seq` 和 `reverseOrder` | `src/actions/message_actions.js` `getMessageHistory` | 没传 `message_id` 时，把 `message_seq` 当作起点 message_id；指定了起点时，`reverseOrder` / `reverse_order` 原样作为 NT queryOrder 传下去，不传就是 false（和上游原行为一样）；单次上限仍为 100 条 |
| 非 root 启动不再退出 | `scripts/entrypoint.sh` | 无法创建 `/var/run/dbus` 时跳过 system D-Bus；写不了 `/etc/hosts` 时打一行 warning，提示改用 k8s `hostAliases` |
| 测试 | `test/test_napcat_compat.js` | 已加进 `npm test` |
| 镜像 CI | `.github/workflows/image.yml` | 任意分支 push 都会跑 `npm test`、构建 amd64 镜像、冒烟，然后推到 `ghcr.io/mouse9527/rosmontis`。tag 是 `sha-<短 sha>` 和 `up-73234e0-qq-3.2.35-54395-sha-<短 sha>`，不打 latest。冒烟不启动 QQ、不联网，只验证 QQ 版本、桥接是否装好，以及 entrypoint 用 root 和 uid 1000 启动时都能走到启动 QQ 那一步 |

注意：Rosmontis 自己的 `get_msg` 兜底分支里，`message_seq` 表示 NT msgSeq；而历史消息接口收到的 `message_seq` 参数按 message_id 解析（qzone 插件就是这么传的）。两处含义不同，这是有意为之。

## 评估结论（2026-11-13）

**有条件满足**：能接上 AstrBot 的 aiocqhttp 反向 WS，基础收发、群和好友查询、戳一戳、点赞、改头像、改资料、改签名、QQ 空间都有真实实现。和 NapCat 相比有以下缺口，正式替换前要处理：

1. 没有 `send_packet`，消息事件和历史消息里都没有 `real_seq`；`get_group_msg_history` 不支持 `message_seq` 和 `reverseOrder`，单次最多返回 100 条。
2. `get_cookies` 和 QQ 空间的 7 个动作默认关闭，要设 `ROSMONTIS_ENABLE_WEB_CREDENTIAL_API=1` 才能用。
3. 合并转发发送失败时仍然返回 ok；`get_*_file_url` 失败时返回空 url，也是 ok。
4. 收到的语音和视频只给 `file://` 本地路径，图片可能是 `base64://` 内联内容；`message_id` 只存在内存里，重启后失效。
5. 只用环境变量时，HTTP 和正向 WS 一定会监听在 `0.0.0.0`，要关掉就得用 `rosmontis.json`；Protected Mode 自动生成的 token 会明文打到 stderr。
6. 以非 root 用户启动时，`scripts/entrypoint.sh:89` 的 `mkdir -p /var/run/dbus` 会导致脚本退出；用 root 启动后再降权到 1000 则正常。
7. 上游只在 QQ 3.2.32 上测过，3.2.35 能否用要实测。

完整的接口对照表和证据见内部任务 M-84。
