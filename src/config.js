import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

dotenv.config({ quiet: true })

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function numberEnv(name, fallback) {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

export const config = {
  rootDir,
  host: process.env.HOST || '0.0.0.0',
  port: numberEnv('PORT', 3000),
  publicBaseUrl: process.env.PUBLIC_BASE_URL || 'http://127.0.0.1:3000',
  uploadDir: path.resolve(rootDir, process.env.UPLOAD_DIR || 'uploads/audio'),
  sqliteFile: path.resolve(rootDir, process.env.SQLITE_FILE || 'data/oleap.sqlite'),
  maxFileSizeBytes: numberEnv('MAX_FILE_SIZE_MB', 80) * 1024 * 1024,
  directAsrMaxFileSizeBytes: numberEnv('DIRECT_ASR_MAX_FILE_SIZE_MB', 20) * 1024 * 1024,
  recordsFile: path.resolve(rootDir, 'data/records.json'),
  volcengineApiKey: process.env.VOLCENGINE_API_KEY || '',
  volcengineResourceId: process.env.VOLCENGINE_RESOURCE_ID || 'volc.seedasr.auc',
  volcengineFlashResourceId: process.env.VOLCENGINE_FLASH_RESOURCE_ID || 'volc.bigasr.auc_turbo',
  volcengineAsrSubmitUrl: process.env.VOLCENGINE_ASR_SUBMIT_URL || 'https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit',
  volcengineAsrQueryUrl: process.env.VOLCENGINE_ASR_QUERY_URL || 'https://openspeech.bytedance.com/api/v3/auc/bigmodel/query',
  volcengineAsrRecognizeUrl: process.env.VOLCENGINE_ASR_RECOGNIZE_URL || 'https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash',
  volcengineAsrPollIntervalMs: numberEnv('VOLCENGINE_ASR_POLL_INTERVAL_MS', 1500),
  volcengineAsrTimeoutMs: numberEnv('VOLCENGINE_ASR_TIMEOUT_MS', 90000),
  qwenApiKey: process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY || '',
  qwenAsrUrl: process.env.QWEN_ASR_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  qwenAsrModel: process.env.QWEN_ASR_MODEL || 'qwen3-asr-flash',
  qwenPickUrl: process.env.QWEN_PICK_URL || process.env.QWEN_CHAT_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  qwenPickModel: process.env.QWEN_PICK_MODEL || 'qwen-plus',
  qwenPickMock: process.env.QWEN_PICK_MOCK === '1',
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
  deepseekUrl: process.env.DEEPSEEK_URL || 'https://api.deepseek.com/v1/chat/completions',
  deepseekModel: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
  qiniuAccessKey: process.env.QINIU_ACCESS_KEY || '',
  qiniuSecretKey: process.env.QINIU_SECRET_KEY || '',
  qiniuBucket: process.env.QINIU_BUCKET || '',
  qiniuDomain: process.env.QINIU_DOMAIN || '',
  qiniuUploadUrl: process.env.QINIU_UPLOAD_URL || 'https://upload.qiniup.com',
  qiniuTokenExpiry: numberEnv('QINIU_TOKEN_EXPIRY', 600)
}
