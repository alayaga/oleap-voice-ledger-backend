import { config } from '../config.js'
import { DEFAULT_PICKER } from '../database.js'
import { createQwenPickDraft, createQwenPickDrafts } from '../services/qwen-pick-draft.js'
import {
  confirmAiDraft,
  createAiDraft,
  createPickTask,
  createVoiceRecord,
  getAppSettings,
  getPickSummary,
  getPickTask,
  getVoiceRecord,
  importPickTasks,
  listBatches,
  listAuditLogs,
  listExceptionReviews,
  listInventoryLocations,
  listPickTasks,
  listPendingDrafts,
  listSkuItems,
  rejectAiDraft,
  reviewPickTask,
  upsertInventoryLocation,
  upsertSkuItem,
  updatePickTaskManual,
  resetPickTasks,
  ensureSeedData
} from '../storage/pick-store.js'

function pickerIdFrom(request) {
  return `${request.query?.pickerId || request.body?.pickerId || DEFAULT_PICKER.id}`.trim() || DEFAULT_PICKER.id
}

function badRequest(reply, error, message) {
  return reply.code(400).send({
    ok: false,
    error,
    message
  })
}

const VOICE_INTENT_KEYWORDS = {
  confirm: ['确认', '是的', '对', '可以', '没问题', '写入', '提交', '完成确认'],
  retry: ['重说', '重新', '不对', '修改', '再来', '重录'],
  continue: ['继续', '还没', '稍等', '等一下', '未完成', '没完成'],
  exception: ['异常', '缺货', '找不到', '破损', '损坏', '少货', '数量不对'],
  reject: ['取消', '驳回', '不要', '放弃'],
  complete: ['完成', '已完成', '好了', '拣完']
}

function parseVoiceIntentText(text, stage = '') {
  const normalized = `${text || ''}`.replace(/\s+/g, '').toLowerCase()
  if (!normalized) {
    return { intent: 'unknown', confidence: 0, matchedKeywords: [] }
  }

  const priority = stage === 'check'
    ? ['exception', 'continue', 'complete', 'confirm', 'retry', 'reject']
    : ['confirm', 'retry', 'reject', 'continue', 'exception', 'complete']

  for (const intent of priority) {
    const matchedKeywords = VOICE_INTENT_KEYWORDS[intent].filter((keyword) => normalized.includes(keyword.toLowerCase()))
    if (matchedKeywords.length > 0) {
      return {
        intent,
        confidence: Math.min(0.95, 0.72 + matchedKeywords.length * 0.08),
        matchedKeywords
      }
    }
  }

  return { intent: 'unknown', confidence: 0.2, matchedKeywords: [] }
}

export async function pickRoutes(app) {
  app.get('/tasks', async (request) => {
    const pid = pickerIdFrom(request)
    ensureSeedData(pid)
    return {
      ok: true,
      data: listPickTasks(pid, {
        status: request.query?.status,
        batchNo: request.query?.batchNo,
        priority: request.query?.priority,
        reviewStatus: request.query?.reviewStatus,
        keyword: request.query?.keyword,
        sortBy: request.query?.sortBy
      })
    }
  })

  app.post('/tasks/import', async (request, reply) => {
    const tasks = request.body?.tasks || []
    if (!Array.isArray(tasks) || tasks.length === 0) {
      return badRequest(reply, 'tasks_required', 'tasks must be a non-empty array')
    }

    return {
      ok: true,
      data: importPickTasks(pickerIdFrom(request), tasks)
    }
  })

  app.post('/tasks', async (request, reply) => {
    const result = createPickTask({
      ...(request.body || {}),
      pickerId: pickerIdFrom(request)
    })
    if (result?.error === 'invalid_task') {
      return badRequest(reply, result.error, '任务至少需要货架、SKU 名称和大于 0 的应拣数量')
    }

    return {
      ok: true,
      data: result
    }
  })

  app.get('/summary', async (request) => {
    const pid = pickerIdFrom(request)
    ensureSeedData(pid)
    return {
      ok: true,
      data: getPickSummary(pid)
    }
  })

  app.get('/tasks/:id', async (request, reply) => {
    const task = getPickTask(request.params.id)
    if (!task) {
      return reply.code(404).send({
        ok: false,
        error: 'task_not_found',
        message: '任务不存在'
      })
    }
    return {
      ok: true,
      data: {
        task,
        exceptionReviews: listExceptionReviews(task.id)
      }
    }
  })

  app.post('/tasks/reset', async (request) => {
    const pid = pickerIdFrom(request)
    const pickResult = resetPickTasks(pid)
    let cateringResult = { deleted: 0 }
    try {
      const { resetCateringOrders } = await import('../storage/catering-store.js')
      cateringResult = resetCateringOrders(pid)
    } catch {}
    return {
      ok: true,
      data: { pickTasks: pickResult, cateringOrders: cateringResult }
    }
  })

  // Global reset — wipe all data for all users
  app.post('/admin/reset-all', async (request, reply) => {
    const body = request.body || {}
    if (body.password !== 'lym666') {
      return reply.code(403).send({ ok: false, error: 'forbidden', message: '密码错误' })
    }

    const db = await import('../database.js').then(m => m.getDb())
    const tables = [
      'task_audit_logs', 'exception_reviews', 'ai_drafts', 'voice_records',
      'pick_tasks', 'pick_batches', 'sku_items', 'inventory_locations',
      'catering_orders', 'pickers', 'app_settings'
    ]
    const counts = {}
    for (const table of tables) {
      try {
        counts[table] = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c
        db.prepare(`DELETE FROM ${table}`).run()
      } catch {}
    }
    return { ok: true, data: { message: '所有数据已重置，用户重新登录将自动初始化', counts } }
  })

  app.get('/audit-logs', async (request) => {
    return {
      ok: true,
      data: listAuditLogs(pickerIdFrom(request))
    }
  })

  app.get('/batches', async () => {
    return {
      ok: true,
      data: listBatches()
    }
  })

  app.get('/skus', async () => {
    return {
      ok: true,
      data: listSkuItems()
    }
  })

  app.put('/skus/:skuCode', async (request, reply) => {
    const result = upsertSkuItem({
      ...(request.body || {}),
      skuCode: request.params.skuCode
    })
    if (result?.error === 'invalid_sku') {
      return badRequest(reply, result.error, 'SKU 编码和名称不能为空')
    }

    return {
      ok: true,
      data: result
    }
  })

  app.get('/locations', async () => {
    return {
      ok: true,
      data: listInventoryLocations()
    }
  })

  app.put('/locations/:id', async (request, reply) => {
    const result = upsertInventoryLocation({
      ...(request.body || {}),
      id: request.params.id
    })
    if (result?.error === 'invalid_location') {
      return badRequest(reply, result.error, '库区、通道和货架不能为空')
    }

    return {
      ok: true,
      data: result
    }
  })

  app.get('/settings', async () => {
    return {
      ok: true,
      data: getAppSettings()
    }
  })

  app.get('/model-health', async () => {
    return {
      ok: true,
      data: {
        qwenApiKeyConfigured: Boolean(config.qwenApiKey),
        qwenAsrModel: config.qwenAsrModel,
        qwenPickModel: config.qwenPickModel,
        qwenPickMock: config.qwenPickMock,
        qiniuConfigured: Boolean(config.qiniuAccessKey && config.qiniuSecretKey && config.qiniuBucket && config.qiniuDomain),
        sqliteFile: config.sqliteFile
      }
    }
  })

  app.post('/voice-intent', async (request, reply) => {
    const body = request.body || {}
    const transcriptText = `${body.transcriptText || ''}`.trim()
    if (!transcriptText) {
      return badRequest(reply, 'transcript_text_required', 'transcriptText is required')
    }

    return {
      ok: true,
      data: {
        ...parseVoiceIntentText(transcriptText, body.stage),
        transcriptText
      }
    }
  })


  app.patch('/tasks/:id/manual', async (request, reply) => {
    const result = updatePickTaskManual(request.params.id, {
      operatorId: `${request.body?.operatorId || DEFAULT_PICKER.id}`,
      patch: request.body?.patch || {}
    })
    if (!result) {
      return reply.code(404).send({
        ok: false,
        error: 'task_not_found',
        message: '任务不存在'
      })
    }
    return {
      ok: true,
      data: result
    }
  })

  app.post('/tasks/:id/review', async (request, reply) => {
    const result = reviewPickTask(request.params.id, {
      operatorId: `${request.body?.operatorId || DEFAULT_PICKER.id}`,
      reviewStatus: request.body?.reviewStatus,
      exceptionType: request.body?.exceptionType,
      reviewNote: request.body?.reviewNote
    })
    if (!result) {
      return reply.code(404).send({
        ok: false,
        error: 'task_not_found',
        message: '任务不存在'
      })
    }
    return {
      ok: true,
      data: result
    }
  })

  app.post('/voice-records', async (request, reply) => {
    const body = request.body || {}
    const transcriptText = `${body.transcriptText || ''}`.trim()
    if (!transcriptText) {
      return badRequest(reply, 'transcript_text_required', 'transcriptText is required')
    }

    const record = createVoiceRecord({
      pickerId: pickerIdFrom(request),
      deviceId: body.deviceId,
      audioUrl: body.audioUrl,
      audioPath: body.audioPath,
      durationSeconds: body.durationSeconds,
      transcriptText,
      asrConfidence: body.asrConfidence
    })

    return {
      ok: true,
      data: record
    }
  })

  app.post('/ai-drafts', async (request, reply) => {
    const body = request.body || {}
    const pickerId = pickerIdFrom(request)
    let voiceRecordId = `${body.voiceRecordId || ''}`.trim() || null
    let transcriptText = `${body.transcriptText || ''}`.trim()

    if (voiceRecordId) {
      const voiceRecord = getVoiceRecord(voiceRecordId)
      if (!voiceRecord) {
        return badRequest(reply, 'voice_record_not_found', 'voiceRecordId does not exist')
      }
      transcriptText = transcriptText || voiceRecord.transcriptText
    }

    if (!transcriptText) {
      return badRequest(reply, 'transcript_text_required', 'transcriptText or voiceRecordId is required')
    }

    if (!voiceRecordId) {
      voiceRecordId = createVoiceRecord({
        pickerId,
        transcriptText
      }).id
    }

    const tasks = listPickTasks(pickerId)
    const draftInput = await createQwenPickDraft({
      transcriptText,
      tasks
    })
    const draft = createAiDraft({
      ...draftInput,
      pickerId,
      voiceRecordId
    })

    return {
      ok: true,
      data: draft
    }
  })

  // List pending drafts (for restoring stashed state)
  app.get('/ai-drafts/pending', async (request) => {
    const pid = pickerIdFrom(request)
    const drafts = listPendingDrafts(pid)
    return { ok: true, data: drafts }
  })

  // Multi-draft: one recording → multiple drafts
  app.post('/ai-drafts/batch', async (request, reply) => {
    const body = request.body || {}
    const pickerId = pickerIdFrom(request)
    let voiceRecordId = `${body.voiceRecordId || ''}`.trim() || null
    let transcriptText = `${body.transcriptText || ''}`.trim()

    if (voiceRecordId) {
      const voiceRecord = getVoiceRecord(voiceRecordId)
      if (!voiceRecord) {
        return badRequest(reply, 'voice_record_not_found', 'voiceRecordId does not exist')
      }
      transcriptText = transcriptText || voiceRecord.transcriptText
    }

    if (!transcriptText) {
      return badRequest(reply, 'transcript_text_required', 'transcriptText or voiceRecordId is required')
    }

    if (!voiceRecordId) {
      voiceRecordId = createVoiceRecord({ pickerId, transcriptText }).id
    }

    const tasks = listPickTasks(pickerId)
    const draftInputs = await createQwenPickDrafts({ transcriptText, tasks })
    const drafts = draftInputs.map((input) =>
      createAiDraft({ ...input, pickerId, voiceRecordId })
    )

    return {
      ok: true,
      data: { drafts, transcriptText, voiceRecordId }
    }
  })

  app.post('/ai-drafts/:draftId/confirm', async (request, reply) => {
    const result = confirmAiDraft(request.params.draftId, {
      operatorId: `${request.body?.operatorId || DEFAULT_PICKER.id}`,
      finalUpdate: request.body?.finalUpdate || {}
    })

    if (result?.error === 'draft_not_found') {
      return reply.code(404).send({
        ok: false,
        error: result.error,
        message: 'AI 草稿不存在'
      })
    }
    if (result?.error) {
      return badRequest(reply, result.error, 'AI 草稿无法确认')
    }

    return {
      ok: true,
      data: result
    }
  })

  app.post('/ai-drafts/:draftId/reject', async (request, reply) => {
    const draft = rejectAiDraft(request.params.draftId, {
      operatorId: `${request.body?.operatorId || DEFAULT_PICKER.id}`
    })

    if (!draft) {
      return reply.code(404).send({
        ok: false,
        error: 'draft_not_found',
        message: 'AI 草稿不存在'
      })
    }

    return {
      ok: true,
      data: draft
    }
  })
}
