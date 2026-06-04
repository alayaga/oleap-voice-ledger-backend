import { config } from '../config.js'
import { createPickDraftFromTranscript } from './pick-workflow.js'
import { callAiWithFallback, buildChatRequest, extractTextFromResponse } from './ai-fallback.js'

const VALID_STATUSES = new Set(['pending', 'in_progress', 'completed', 'exception'])
const VALID_INTENTS = new Set(['complete_task', 'partial_complete', 'exception_report', 'correction', 'unknown'])
const VALID_EXCEPTION_TYPES = new Set(['shortage', 'location_mismatch', 'damaged', 'not_found', 'quantity_mismatch', 'other'])
const PROMPT_VERSION = 'warehouse_pick_v2'

function createHttpError(statusCode, code, message, details) {
  const error = new Error(message)
  error.statusCode = statusCode
  error.code = code
  if (details !== undefined) {
    error.details = details
  }
  return error
}

function compactTask(task) {
  return {
    id: task.id,
    taskNo: task.taskNo,
    shelfCode: task.shelfCode,
    shelfLevel: task.shelfLevel,
    boxNo: task.boxNo,
    skuCode: task.skuCode,
    skuName: task.skuName,
    expectedQty: task.expectedQty,
    pickedQty: task.pickedQty,
    status: task.status,
    exceptionType: task.exceptionType || '',
    reviewStatus: task.reviewStatus || 'none',
    batchNo: task.batchNo || '',
    priority: task.priority,
    dueAt: task.dueAt || '',
    remark: task.remark
  }
}

function systemPrompt() {
  return [
    '你是仓库分拣任务语音助手，只负责把语音转写文本和当前任务列表整理成待人工确认的修改草稿。',
    '你必须返回严格 JSON，不要输出 Markdown，不要输出解释文字。',
    '业务规则：',
    '1. 只能从给定 taskList 中匹配任务，不能编造任务。',
    '2. 无法确定任务时 matchedTaskId 必须为 null，intent 设为 unknown。',
    '3. 不能直接决定写库，只能返回 proposedUpdate 给前端人工确认。',
    '4. 数量、货架、箱号、SKU 冲突时写入 warnings。',
    '5. 如果用户只说“任务一完成”，可以按任务列表顺序匹配。',
    '6. 如果用户说货架、层号、箱号、商品或数量，应综合匹配。',
    '7. 输出 JSON 字段必须完整，缺失信息用 null 或空字符串。',
    '8. allowed status: pending, in_progress, completed, exception。',
    '9. intent 只能是 complete_task, partial_complete, exception_report, correction, unknown。',
    '10. exceptionType 只能是 shortage, location_mismatch, damaged, not_found, quantity_mismatch, other 或 null。',
    '11. proposedUpdate 只能包含 pickedQty, status, exceptionType, remark 四个字段。',
    '12. 异常、缺货、找不到、损坏、货位不符、数量不一致时 status 应为 exception，并判断 exceptionType。'
  ].join('\n')
}

function userPrompt({ transcriptText, tasks }) {
  return [
    '请根据下面的转写文本和当前任务列表，返回一个严格 JSON 对象。',
    '重要：转写文本中可能包含多个任务的完成情况，请全部识别出来。',
    '',
    'JSON schema 形状如下（drafts 是数组，每个元素对应一个被提及的任务）：',
    JSON.stringify({
      drafts: [
        {
          intent: 'complete_task | partial_complete | exception_report | correction | unknown',
          matchedTaskId: 'string | null',
          confidence: 0.91,
          extracted: {
            taskNo: 'string | null',
            shelfCode: 'string | null',
            shelfLevel: 'string | null',
            boxNo: 'string | null',
            skuName: 'string | null',
            pickedQty: 'number | null',
            exceptionType: 'shortage | location_mismatch | damaged | not_found | quantity_mismatch | other | null',
            status: 'pending | in_progress | completed | exception | null',
            remark: 'string'
          },
          proposedUpdate: {
            pickedQty: 'number | null',
            status: 'pending | in_progress | completed | exception | null',
            exceptionType: 'shortage | location_mismatch | damaged | not_found | quantity_mismatch | other | null',
            remark: 'string'
          },
          warnings: ['string'],
          needsHumanConfirm: true,
          needsSupervisorReview: false,
          confirmText: '给分拣员看的简短确认文案'
        }
      ]
    }, null, 2),
    '',
    '注意：',
    '- 如果文本提到多个任务，drafts 数组应包含多个元素。',
    '- 如果文本只提到一个任务，drafts 数组只有一个元素。',
    '- 无法匹配任何任务时，drafts 数组可以为空 []。',
    '',
    '语音转写 transcriptText：',
    transcriptText,
    '',
    '当前任务 taskList JSON：',
    JSON.stringify(tasks.map(compactTask), null, 2)
  ].join('\n')
}

async function readResponseBody(response) {
  const text = await response.text()
  if (!text.trim()) {
    return { body: null, rawText: '' }
  }

  try {
    return { body: JSON.parse(text), rawText: text }
  } catch {
    return { body: null, rawText: text }
  }
}

function parseAssistantJson(content) {
  const text = `${content || ''}`.trim()
  if (!text) {
    throw createHttpError(502, 'qwen_pick_empty_content', 'Qwen pick draft returned empty content')
  }

  try {
    return JSON.parse(text)
  } catch {
    const match = text.match(/\{[\s\S]*\}/)
    if (!match) {
      throw createHttpError(502, 'qwen_pick_invalid_json', 'Qwen pick draft did not return JSON')
    }
    return JSON.parse(match[0])
  }
}

function normalizeNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : null
}

function normalizeStatus(value) {
  const status = `${value || ''}`.trim()
  return VALID_STATUSES.has(status) ? status : null
}

function normalizeIntent(value) {
  const intent = `${value || ''}`.trim()
  return VALID_INTENTS.has(intent) ? intent : 'unknown'
}

function normalizeExceptionType(value) {
  const type = `${value || ''}`.trim()
  return VALID_EXCEPTION_TYPES.has(type) ? type : ''
}

function normalizeWarnings(value) {
  if (!Array.isArray(value)) return []
  return value.map((item) => `${item || ''}`.trim()).filter(Boolean)
}

function normalizeDraft(raw, { transcriptText, tasks }) {
  const taskIds = new Set(tasks.map((task) => task.id))
  const matchedTaskId = raw?.matchedTaskId && taskIds.has(raw.matchedTaskId)
    ? raw.matchedTaskId
    : null
  const warnings = normalizeWarnings(raw?.warnings)

  if (raw?.matchedTaskId && !matchedTaskId) {
    warnings.push(`AI 返回的 matchedTaskId 不在当前任务列表中：${raw.matchedTaskId}`)
  }

  const matchedTask = tasks.find((task) => task.id === matchedTaskId) || null
  const intent = matchedTaskId ? normalizeIntent(raw?.intent) : 'unknown'
  const extractedStatus = normalizeStatus(raw?.extracted?.status)
  const updateStatus = normalizeStatus(raw?.proposedUpdate?.status) ||
    (intent === 'complete_task' ? 'completed' : intent === 'partial_complete' ? 'in_progress' : intent === 'exception_report' ? 'exception' : null)
  const exceptionType = normalizeExceptionType(raw?.proposedUpdate?.exceptionType || raw?.extracted?.exceptionType)
  const rawPickedQty = normalizeNumber(raw?.proposedUpdate?.pickedQty)
  const pickedQty = rawPickedQty ?? (matchedTask && updateStatus === 'completed' ? matchedTask.expectedQty : null)
  const confidence = Number(raw?.confidence)
  const remark = `${raw?.proposedUpdate?.remark || ''}`.trim() ||
    (updateStatus === 'exception' ? '语音反馈存在异常，请复核数量或货位' : updateStatus === 'completed' ? '语音确认已完成' : updateStatus === 'in_progress' ? '语音确认部分完成' : '请人工复核')
  const validationErrors = []
  if (pickedQty != null && pickedQty < 0) {
    validationErrors.push('pickedQty 不能小于 0')
  }
  if (matchedTask && pickedQty != null && pickedQty > matchedTask.expectedQty * 2) {
    warnings.push(`语音数量 ${pickedQty} 明显高于应拣数量 ${matchedTask.expectedQty}`)
  }
  if (matchedTask && raw?.extracted?.shelfCode && raw.extracted.shelfCode !== matchedTask.shelfCode) {
    warnings.push(`语音货架 ${raw.extracted.shelfCode} 与任务货架 ${matchedTask.shelfCode} 不一致`)
  }
  if (matchedTask && raw?.extracted?.boxNo && raw.extracted.boxNo !== matchedTask.boxNo) {
    warnings.push(`语音箱号 ${raw.extracted.boxNo} 与任务箱号 ${matchedTask.boxNo} 不一致`)
  }

  return {
    matchedTaskId,
    intent,
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.3,
    transcriptText,
    extracted: {
      taskNo: raw?.extracted?.taskNo ?? null,
      shelfCode: raw?.extracted?.shelfCode ?? null,
      shelfLevel: raw?.extracted?.shelfLevel ?? null,
      boxNo: raw?.extracted?.boxNo ?? null,
      skuName: raw?.extracted?.skuName ?? null,
      pickedQty: normalizeNumber(raw?.extracted?.pickedQty),
      exceptionType: normalizeExceptionType(raw?.extracted?.exceptionType),
      status: extractedStatus,
      remark: `${raw?.extracted?.remark || ''}`
    },
    proposedUpdate: {
      pickedQty,
      status: updateStatus,
      exceptionType,
      remark
    },
    warnings,
    validationErrors,
    model: config.qwenPickModel,
    promptVersion: PROMPT_VERSION,
    rawResponse: raw,
    needsHumanConfirm: true,
    needsSupervisorReview: updateStatus === 'exception' || warnings.length > 0,
    confirmText: `${raw?.confirmText || (matchedTaskId ? 'AI 已生成修改草稿，请确认是否写入。' : '未能明确识别任务，请重新录音或人工处理。')}`,
    status: 'pending_confirm'
  }
}

export async function createQwenPickDraft({ transcriptText, tasks }) {
  const text = `${transcriptText || ''}`.trim()
  if (!text) {
    throw createHttpError(400, 'transcript_text_required', 'transcriptText is required')
  }

  if (config.qwenPickMock) {
    const fallback = createPickDraftFromTranscript(text, tasks)
    return {
      ...fallback,
      model: 'local-rule-fallback',
      promptVersion: PROMPT_VERSION,
      rawResponse: fallback,
      validationErrors: [],
    }
  }

  if (!config.qwenApiKey && !config.deepseekApiKey) {
    const fallback = createPickDraftFromTranscript(text, tasks)
    return {
      ...fallback,
      model: 'local-rule-fallback',
      promptVersion: PROMPT_VERSION,
      rawResponse: fallback,
      validationErrors: [],
    }
  }

  const data = await callAiWithFallback(
    buildChatRequest(
      systemPrompt(),
      userPrompt({ transcriptText: text, tasks }),
      0.1,
      { response_format: { type: 'json_object' } },  // Qwen only; DeepSeek ignores extra fields
    ),
  )

  const content = extractTextFromResponse(data)
  const rawDraft = parseAssistantJson(content)
  const draft = normalizeDraft(rawDraft, { transcriptText: text, tasks })
  if (data._provider) draft.model = data._provider === 'deepseek' ? config.deepseekModel : draft.model
  return draft
}

export async function createQwenPickDrafts({ transcriptText, tasks }) {
  const text = `${transcriptText || ''}`.trim()
  if (!text) {
    throw createHttpError(400, 'transcript_text_required', 'transcriptText is required')
  }

  if (config.qwenPickMock) {
    const fallback = createPickDraftFromTranscript(text, tasks)
    return [{
      ...fallback,
      model: 'local-rule-fallback',
      promptVersion: PROMPT_VERSION,
      rawResponse: fallback,
      validationErrors: [],
    }]
  }

  if (!config.qwenApiKey && !config.deepseekApiKey) {
    const fallback = createPickDraftFromTranscript(text, tasks)
    return [{
      ...fallback,
      model: 'local-rule-fallback',
      promptVersion: PROMPT_VERSION,
      rawResponse: fallback,
      validationErrors: [],
    }]
  }

  const data = await callAiWithFallback(
    buildChatRequest(
      systemPrompt(),
      userPrompt({ transcriptText: text, tasks }),
      0.1,
      { response_format: { type: 'json_object' } },
    ),
  )

  const content = extractTextFromResponse(data)
  const parsed = parseAssistantJson(content)
  const provider = data._provider || 'qwen'
  const modelName = provider === 'deepseek' ? config.deepseekModel : config.qwenPickModel

  // Support both single-draft (backward compat) and multi-draft
  let rawDrafts = []
  if (Array.isArray(parsed.drafts)) {
    rawDrafts = parsed.drafts
  } else if (parsed.matchedTaskId || parsed.intent) {
    // Old single-draft format
    rawDrafts = [parsed]
  }

  return rawDrafts.map((raw) => {
    const draft = normalizeDraft(raw, { transcriptText: text, tasks })
    draft.model = modelName
    return draft
  })
}
