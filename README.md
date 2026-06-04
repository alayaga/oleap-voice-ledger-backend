# 黄鹂智能语音作业台账（后端）

Oleap Voice Ledger · Fastify / SQLite 后端。

## 项目背景

传统一线作业（仓库分拣、餐饮点单、设备巡检等）中，工人双手被占用，无法操作手机或平板。黄鹂智能语音作业台账通过 Oleap 降噪蓝牙耳机 + AI 语音识别，让工人**边说边干**——口述作业内容，AI 自动提取结构化数据并写入台账。

本后端为上述场景提供 REST API，负责任务管理、音频转写、AI 草稿生成、语音意图解析等功能。AI 引擎支持千问（主）和 DeepSeek（兜底），自动故障切换。支持按用户名隔离数据，多用户互不干扰。

## 功能

- 仓库分拣：任务 CRUD、AI 草稿生成与确认、多任务批量草稿、语音意图解析、审计追溯
- 餐饮点单：语音订单创建、AI 菜单提取、混合意图处理（完成+删除+撤销+新单一口说完）
- 数据隔离：按 pickerId（用户名）隔离所有业务数据，新用户首次请求自动初始化种子数据
- 全局重置：`POST /api/pick/admin/reset-all` 密码验证后清空全部数据
- 音频转写：七牛上传 + URL 转写 / 直传转写，支持千问和豆包 ASR
- AI 兜底：千问 → DeepSeek 自动切换，两者均不可用时仓库拣货本地规则匹配
- SQLite 数据库，启动自动建表 + 种子数据
- 静态文件服务（上传音频的本地访问）

## 技术栈

- Node.js >= 20
- Fastify · better-sqlite3
- 千问 DashScope + DeepSeek（OpenAI 兼容接口）
- 七牛云对象存储
- 豆包 ASR（可选）

## 快速开始

```sh
npm install
cp .env.example .env      # 然后编辑 .env 填入 API Key
npm run dev
```

默认 `http://127.0.0.1:3000`，健康检查：

```sh
curl http://127.0.0.1:3000/health
```

## 环境变量

复制 `.env.example` 为 `.env` 后填入真实值。必须配置：

| 变量 | 说明 |
| --- | --- |
| `QWEN_API_KEY` | 千问 API Key（必填） |
| `DEEPSEEK_API_KEY` | DeepSeek API Key（可选，兜底用） |
| `QINIU_ACCESS_KEY` 等 | 七牛配置（可选，不填则走直传 ASR） |

其余端口、路径、模型名称等均有默认值，详见 `.env.example`。

## 目录结构

```text
src/
├── app.js          # Fastify 应用注册
├── server.js       # 启动入口
├── config.js       # 环境变量配置
├── database.js     # SQLite 建表、迁移、种子数据
├── routes/         # HTTP 路由（pick / catering / asr / ai / audio / health）
├── services/       # AI 兜底、千问草稿、豆包 ASR、七牛上传
└── storage/        # SQLite 数据访问层
scripts/
├── check.js        # smoke check
└── lan-ip.js       # 打印本机局域网 IP
```

## 前端联调

- 先启动后端，再启动前端
- 手机真机用电脑局域网 IP 访问
- Windows 防火墙需允许 Node.js 网络访问
- 查看本机 IP：`npm run ip`
