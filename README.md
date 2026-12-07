# dsh-codearts-gateway-ui

> CodeArts 网关的 DSH 设置页：账号池（余额 / 临期积分 / 签到状态）与 API Key 的增删改、限额和模型白名单。

- **版本**：1.0.1
- **类型**：DSH Web 插件（服务端 + 客户端设置卡）
- **镜像**：源码镜像（私有仓库，默认分支 `main`），不含 `node_modules`、备份文件与本机数据

## 功能

- 账号池：逐号查看余额、临期积分、签到状态
- API Key：增删改、限额配置、模型白名单
- 敏感字段只在后端流通：例如会随续期轮换的 token，手改会直接弄坏，所以后端拒绝、前端也不给入口

## 安装

前置：已安装 DSH，且本机已有 CodeArts 网关服务。

1. 把仓库放到本地目录，例如 `D:/plugins/dsh-codearts-gateway-ui`
2. 挂到 profile：

   ```bash
   dsh plugin --profile desktop add link:D:/plugins/dsh-codearts-gateway-ui
   ```

3. 重启 DSH（安装、更新、卸载后都要重启）。

若 `dsh plugin add` 不接受 `link:` 规格，改为在 `profiles/<profile>/package.json` 的 `dependencies` 里加一行
`"dsh-codearts-gateway-ui": "link:D:/plugins/dsh-codearts-gateway-ui"`，然后重启 DSH。

## 目录结构

| 路径 | 作用 |
|---|---|
| `package.json` | 插件清单（名称 / 版本 / 入口） |
| `cordis.patch.yml` | DSH（Cordis）插件声明 |
| `lib/index.js` | 服务端逻辑：账号与 Key 的读写、限额、白名单 |
| `lib/client.js` | 设置面板 UI |

## 版本规则

每次内容更新：先升 `package.json` 的 `version`（patch +1），同步本 README 的版本行，再推送到仓库。

## 许可

本仓库未声明开源许可，默认保留所有权利，仅供自用/内部使用。