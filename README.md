# 智能语音作业助手后端

`oleap-backend` 是智能语音作业助手的 Fastify 后端，当前主要服务于仓库分拣员语音作业闭环：任务下发、音频转写、AI 草稿生成、人工/语音确认写库、库存任务管理和审计追溯。

## 核心能力

- 使用 SQLite 持久化任务、SKU、库位、语音记录、AI 草稿和审计日志。
- 提供分拣任务列表、任务创建、任务导入、任务重置、手动修改、异常复核接口。
- 提供 SKU 和库位库存维护接口，支持前端管理页创建测试任务。
- 提供七牛上传 token，前端可将音频直传七牛后再提交 ASR。
- 支持 ASR URL 转写和短音频直接上传转写。
- 支持 `qwen` 和 `volcengine` 两种 ASR provider，默认使用 Qwen。
- 使用通义千问生成结构化 AI 草稿，确认后才正式更新任务。
- 提供语音确认意图解析接口，用于自动任务流程中的“确认/重说/继续/异常”判断。

## 技术栈

- Node.js >= 20
- Fastify
- better-sqlite3
- Qiniu SDK
- 通义千问 / DashScope OpenAI 兼容接口
- Volcengine ASR（可选）

## 快速开始

```sh
npm install
npm run dev
```

默认服务地址：

```text
http://127.0.0.1:3000
```

健康检查：

```sh
curl http://127.0.0.1:3000/health
```

手机真机联调时，前端不能访问 `localhost`，需要使用电脑局域网 IP。可先查看本机 IP：

```sh
npm run ip
```

## 环境变量

复制 `.env.example` 为 `.env` 后配置真实值。关键配置包括：

```env
HOST=0.0.0.0
PORT=3000
PUBLIC_BASE_URL=http://127.0.0.1:3000
UPLOAD_DIR=uploads/audio
SQLITE_FILE=data/oleap.sqlite

QWEN_API_KEY=your-dashscope-api-key
QWEN_ASR_MODEL=qwen3-asr-flash
QWEN_PICK_MODEL=qwen-plus
QWEN_PICK_MOCK=0

QINIU_ACCESS_KEY=your-access-key
QINIU_SECRET_KEY=your-secret-key
QINIU_BUCKET=your-bucket
QINIU_DOMAIN=https://your-cdn-domain.com
QINIU_UPLOAD_URL=https://upload-z2.qiniup.com
```

说明：

- `HOST=0.0.0.0` 用于让同一局域网手机访问电脑后端。
- `SQLITE_FILE` 是 SQLite 数据库文件路径。
- `QWEN_PICK_MOCK=1` 时不请求通义草稿模型，使用本地规则 fallback，适合离线检查。
- `.env` 包含密钥，不应提交到仓库。

## 常用命令

```sh
npm run dev      # 开发模式，文件变化自动重启
npm run start    # 普通启动
npm run ip       # 打印本机局域网 IP
npm run check    # 后端 smoke check
```

## 主要接口

### 基础

- `GET /health`
- `GET /api/pick/model-health`
- `GET /api/pick/settings`

### 分拣任务

- `GET /api/pick/tasks`
- `GET /api/pick/tasks/:id`
- `POST /api/pick/tasks`
- `POST /api/pick/tasks/import`
- `POST /api/pick/tasks/reset`
- `PATCH /api/pick/tasks/:id/manual`
- `POST /api/pick/tasks/:id/review`
- `GET /api/pick/summary`
- `GET /api/pick/audit-logs`

### SKU、批次、库位

- `GET /api/pick/batches`
- `GET /api/pick/skus`
- `PUT /api/pick/skus/:skuCode`
- `GET /api/pick/locations`
- `PUT /api/pick/locations/:id`

### 语音、ASR、AI 草稿

- `POST /api/qiniu/token`
- `POST /api/asr/transcribe`
- `POST /api/asr/upload`
- `POST /api/pick/voice-records`
- `POST /api/pick/ai-drafts`
- `POST /api/pick/ai-drafts/:draftId/confirm`
- `POST /api/pick/ai-drafts/:draftId/reject`
- `POST /api/pick/voice-intent`

## 数据库

默认 SQLite 文件：

```text
data/oleap.sqlite
```

主要表：

- `records`
- `pickers`
- `pick_batches`
- `sku_items`
- `inventory_locations`
- `pick_tasks`
- `voice_records`
- `ai_drafts`
- `task_audit_logs`
- `exception_reviews`
- `app_settings`

数据库会在服务启动时自动迁移和写入演示种子数据。

## 目录说明

```text
src/
├── app.js                 # Fastify 应用注册
├── server.js              # 服务启动入口
├── config.js              # 环境变量配置
├── database.js            # SQLite 表结构、迁移、种子数据
├── routes/                # HTTP 路由
├── services/              # ASR、Qwen 草稿、七牛等服务
└── storage/               # SQLite 数据访问层

scripts/
├── check.js               # smoke check
└── lan-ip.js              # 局域网 IP 辅助
```

## 前端联调注意

- 先启动后端，再启动前端。
- 手机真机访问后端时使用电脑局域网 IP。
- Windows 防火墙需要允许 Node.js 网络访问。
- 如果 ASR 走 URL 模式，七牛域名需要能被外网访问。
- 如果只验证 AI 草稿，也可以用前端测试页的预设文本，不必录音。
