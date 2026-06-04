import { randomUUID } from 'node:crypto'
import { DEFAULT_PICK_TASKS, DEFAULT_PICKER, getDb } from '../database.js'

const VALID_TASK_STATUSES = new Set(['pending', 'in_progress', 'completed', 'exception'])

function parseJson(value, fallback) {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function mapTask(row) {
  return {
    id: row.id,
    taskNo: row.task_no,
    pickerId: row.picker_id,
    batchNo: row.batch_no || '',
    priority: row.priority ?? 3,
    dueAt: row.due_at || '',
    zoneCode: row.zone_code || '',
    aisleCode: row.aisle_code || '',
    shelfCode: row.shelf_code,
    shelfLevel: row.shelf_level || '',
    boxNo: row.box_no || '',
    skuCode: row.sku_code || '',
    skuName: row.sku_name,
    expectedQty: row.expected_qty,
    pickedQty: row.picked_qty,
    status: row.status,
    exceptionType: row.exception_type || '',
    reviewStatus: row.review_status || 'none',
    reviewedBy: row.reviewed_by || '',
    reviewedAt: row.reviewed_at || '',
    remark: row.remark || '',
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function mapVoiceRecord(row) {
  return {
    id: row.id,
    pickerId: row.picker_id,
    deviceId: row.device_id || '',
    audioUrl: row.audio_url || '',
    audioPath: row.audio_path || '',
    provider: row.provider || '',
    rawResult: parseJson(row.raw_result_json, null),
    audioFormat: row.audio_format || '',
    audioSize: row.audio_size || 0,
    durationSeconds: row.duration_seconds,
    transcriptText: row.transcript_text || '',
    asrConfidence: row.asr_confidence,
    createdAt: row.created_at
  }
}

function mapDraft(row) {
  return {
    id: row.id,
    voiceRecordId: row.voice_record_id || null,
    pickerId: row.picker_id,
    matchedTaskId: row.matched_task_id || null,
    intent: row.intent || 'unknown',
    transcriptText: row.transcript_text || '',
    extracted: parseJson(row.extracted_json, {}),
    proposedUpdate: parseJson(row.proposed_update_json, {}),
    confidence: row.confidence ?? 0,
    warnings: parseJson(row.warnings_json, []),
    model: row.model || '',
    promptVersion: row.prompt_version || '',
    rawResponse: parseJson(row.raw_response_json, null),
    validationErrors: parseJson(row.validation_errors_json, []),
    needsHumanConfirm: true,
    confirmText: row.confirm_text || '',
    status: row.status,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at || null,
    confirmedBy: row.confirmed_by || null
  }
}

function mapExceptionReview(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    operatorId: row.operator_id,
    reviewStatus: row.review_status,
    exceptionType: row.exception_type || '',
    reviewNote: row.review_note || '',
    createdAt: row.created_at,
    resolvedAt: row.resolved_at || ''
  }
}

function mapAuditLog(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    operatorId: row.operator_id,
    source: row.source,
    beforeJson: row.before_json,
    afterJson: row.after_json,
    voiceRecordId: row.voice_record_id || null,
    aiDraftId: row.ai_draft_id || null,
    transcriptText: row.transcript_text || '',
    createdAt: row.created_at
  }
}

function mapSkuItem(row) {
  return {
    skuCode: row.sku_code,
    skuName: row.sku_name,
    spec: row.spec || '',
    unit: row.unit || '',
    barcode: row.barcode || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function mapInventoryLocation(row) {
  return {
    id: row.id,
    zoneCode: row.zone_code,
    aisleCode: row.aisle_code,
    shelfCode: row.shelf_code,
    shelfLevel: row.shelf_level || '',
    boxNo: row.box_no || '',
    skuCode: row.sku_code || '',
    availableQty: row.available_qty ?? 0,
    reservedQty: row.reserved_qty ?? 0,
    safetyStock: row.safety_stock ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toSafeInteger(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback
}

function ensurePicker(pickerId = DEFAULT_PICKER.id) {
  const now = new Date().toISOString()
  getDb().prepare(`
    INSERT OR IGNORE INTO pickers (id, name, employee_no, role, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(pickerId, pickerId, '', 'picker', now, now)
}

export function ensureSeedData(pickerId = DEFAULT_PICKER.id) {
  const count = getDb().prepare('SELECT COUNT(*) AS c FROM pick_tasks WHERE picker_id = ?').get(pickerId).c
  if (count === 0) {
    resetPickTasks(pickerId)
  }
}

export function listPickTasks(pickerId = DEFAULT_PICKER.id, filters = {}) {
  ensurePicker(pickerId)
  const where = ['picker_id = ?']
  const params = [pickerId]

  if (filters.status) {
    where.push('status = ?')
    params.push(filters.status)
  }
  if (filters.batchNo) {
    where.push('batch_no = ?')
    params.push(filters.batchNo)
  }
  if (filters.priority) {
    where.push('priority = ?')
    params.push(Number(filters.priority))
  }
  if (filters.reviewStatus) {
    where.push('review_status = ?')
    params.push(filters.reviewStatus)
  }
  if (filters.keyword) {
    where.push('(task_no LIKE ? OR sku_name LIKE ? OR sku_code LIKE ? OR shelf_code LIKE ? OR box_no LIKE ?)')
    const keyword = `%${filters.keyword}%`
    params.push(keyword, keyword, keyword, keyword, keyword)
  }

  const orderBy = filters.sortBy === 'dueAt'
    ? 'due_at ASC, priority ASC'
    : filters.sortBy === 'priority'
      ? 'priority ASC, due_at ASC'
      : filters.sortBy === 'location'
        ? 'shelf_code ASC, shelf_level ASC, box_no ASC'
        : 'task_no ASC, id ASC'

  return getDb()
    .prepare(`SELECT * FROM pick_tasks WHERE ${where.join(' AND ')} ORDER BY ${orderBy}`)
    .all(...params)
    .map(mapTask)
}

export function getPickSummary(pickerId = DEFAULT_PICKER.id) {
  const tasks = listPickTasks(pickerId)
  const byStatus = tasks.reduce((acc, task) => {
    acc[task.status] = (acc[task.status] || 0) + 1
    return acc
  }, {})
  const byBatch = tasks.reduce((acc, task) => {
    const key = task.batchNo || '未分批'
    acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})

  return {
    total: tasks.length,
    pending: byStatus.pending || 0,
    inProgress: byStatus.in_progress || 0,
    completed: byStatus.completed || 0,
    exception: byStatus.exception || 0,
    reviewPending: tasks.filter((task) => task.reviewStatus === 'pending').length,
    byBatch
  }
}

export function getPickTask(id) {
  const row = getDb().prepare('SELECT * FROM pick_tasks WHERE id = ?').get(id)
  return row ? mapTask(row) : null
}

export function resetPickTasks(pickerId = DEFAULT_PICKER.id) {
  ensurePicker(pickerId)
  const now = new Date().toISOString()
  const database = getDb()
  const reset = database.transaction(() => {
    database.prepare('DELETE FROM task_audit_logs WHERE task_id IN (SELECT id FROM pick_tasks WHERE picker_id = ?)').run(pickerId)
    database.prepare('DELETE FROM exception_reviews WHERE task_id IN (SELECT id FROM pick_tasks WHERE picker_id = ?)').run(pickerId)
    database.prepare('DELETE FROM ai_drafts WHERE picker_id = ?').run(pickerId)
    database.prepare('DELETE FROM voice_records WHERE picker_id = ?').run(pickerId)
    database.prepare('DELETE FROM pick_tasks WHERE picker_id = ?').run(pickerId)

    const insertTask = database.prepare(`
      INSERT INTO pick_tasks (
        id, task_no, picker_id, batch_no, priority, due_at, zone_code, aisle_code,
        shelf_code, shelf_level, box_no, sku_code, sku_name, expected_qty, picked_qty,
        status, exception_type, review_status, remark, version, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `)

    for (const task of DEFAULT_PICK_TASKS) {
      insertTask.run(
        `${task.id}_${pickerId}`,
        task.taskNo,
        pickerId,
        task.batchNo,
        task.priority,
        task.dueAt,
        task.zoneCode,
        task.aisleCode,
        task.shelfCode,
        task.shelfLevel,
        task.boxNo,
        task.skuCode,
        task.skuName,
        task.expectedQty,
        0,
        'pending',
        '',
        'none',
        '',
        now,
        now
      )
    }
  })

  reset()
  return listPickTasks(pickerId)
}

export function importPickTasks(pickerId = DEFAULT_PICKER.id, tasks = []) {
  ensurePicker(pickerId)
  const now = new Date().toISOString()
  const database = getDb()
  const importedTasks = Array.isArray(tasks) ? tasks : []
  const importAll = database.transaction(() => {
    database.prepare('DELETE FROM task_audit_logs WHERE task_id IN (SELECT id FROM pick_tasks WHERE picker_id = ?)').run(pickerId)
    database.prepare('DELETE FROM exception_reviews WHERE task_id IN (SELECT id FROM pick_tasks WHERE picker_id = ?)').run(pickerId)
    database.prepare('DELETE FROM ai_drafts WHERE picker_id = ?').run(pickerId)
    database.prepare('DELETE FROM voice_records WHERE picker_id = ?').run(pickerId)
    database.prepare('DELETE FROM pick_tasks WHERE picker_id = ?').run(pickerId)

    const insertTask = database.prepare(`
      INSERT INTO pick_tasks (
        id, task_no, picker_id, batch_no, priority, due_at, zone_code, aisle_code,
        shelf_code, shelf_level, box_no, sku_code, sku_name, expected_qty, picked_qty,
        status, exception_type, review_status, remark, version, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `)

    importedTasks.forEach((task, index) => {
      insertTask.run(
        task.id || `import_task_${index + 1}`,
        task.taskNo || `IMPORT-${String(index + 1).padStart(3, '0')}`,
        pickerId,
        task.batchNo || 'IMPORT-BATCH',
        Number(task.priority || 3),
        task.dueAt || '',
        task.zoneCode || '',
        task.aisleCode || task.shelfCode || '',
        task.shelfCode || '',
        task.shelfLevel || '',
        task.boxNo || '',
        task.skuCode || '',
        task.skuName || '未命名物资',
        Number(task.expectedQty || 0),
        Number(task.pickedQty || 0),
        task.status || 'pending',
        task.exceptionType || '',
        task.reviewStatus || 'none',
        task.remark || '',
        now,
        now
      )
    })
  })

  importAll()
  return listPickTasks(pickerId)
}

export function createPickTask(input = {}) {
  const pickerId = input.pickerId || DEFAULT_PICKER.id
  ensurePicker(pickerId)
  const database = getDb()
  const now = new Date().toISOString()
  const location = input.locationId
    ? database.prepare('SELECT * FROM inventory_locations WHERE id = ?').get(input.locationId)
    : null
  const skuCode = input.skuCode || location?.sku_code || ''
  const sku = skuCode ? database.prepare('SELECT * FROM sku_items WHERE sku_code = ?').get(skuCode) : null
  const taskId = input.id || randomUUID()
  const taskNo = `${input.taskNo || ''}`.trim() || `PICK-${now.slice(5, 10).replace('-', '')}-${taskId.slice(0, 4).toUpperCase()}`
  const task = {
    id: taskId,
    taskNo,
    pickerId,
    batchNo: input.batchNo || 'MANUAL-BATCH',
    priority: toSafeInteger(input.priority, 3) || 3,
    dueAt: input.dueAt || '',
    zoneCode: input.zoneCode || location?.zone_code || '',
    aisleCode: input.aisleCode || location?.aisle_code || '',
    shelfCode: input.shelfCode || location?.shelf_code || '',
    shelfLevel: input.shelfLevel || location?.shelf_level || '',
    boxNo: input.boxNo || location?.box_no || '',
    skuCode,
    skuName: input.skuName || sku?.sku_name || '未命名物资',
    expectedQty: toSafeInteger(input.expectedQty, 1) || 1,
    pickedQty: toSafeInteger(input.pickedQty, 0),
    status: VALID_TASK_STATUSES.has(`${input.status || ''}`) ? `${input.status}` : 'pending',
    exceptionType: input.exceptionType || '',
    reviewStatus: input.reviewStatus || 'none',
    remark: input.remark || ''
  }

  if (!task.shelfCode || !task.skuName || task.expectedQty <= 0) {
    return { error: 'invalid_task' }
  }

  const create = database.transaction(() => {
    database.prepare(`
      INSERT INTO pick_tasks (
        id, task_no, picker_id, batch_no, priority, due_at, zone_code, aisle_code,
        shelf_code, shelf_level, box_no, sku_code, sku_name, expected_qty, picked_qty,
        status, exception_type, review_status, remark, version, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      task.id,
      task.taskNo,
      task.pickerId,
      task.batchNo,
      task.priority,
      task.dueAt,
      task.zoneCode,
      task.aisleCode,
      task.shelfCode,
      task.shelfLevel,
      task.boxNo,
      task.skuCode,
      task.skuName,
      task.expectedQty,
      task.pickedQty,
      task.status,
      task.exceptionType,
      task.reviewStatus,
      task.remark,
      now,
      now
    )

    const createdTask = getPickTask(task.id)
    const auditLog = createAudit(database, {
      taskId: task.id,
      operatorId: pickerId,
      source: 'manual_task_create',
      before: null,
      after: createdTask,
      createdAt: now
    })
    return { task: createdTask, auditLog }
  })

  return create()
}

export function createVoiceRecord(input = {}) {
  const pickerId = input.pickerId || DEFAULT_PICKER.id
  ensurePicker(pickerId)
  const record = {
    id: input.id || randomUUID(),
    pickerId,
    deviceId: input.deviceId || '',
    audioUrl: input.audioUrl || '',
    audioPath: input.audioPath || '',
    provider: input.provider || '',
    rawResult: input.rawResult || null,
    audioFormat: input.audioFormat || '',
    audioSize: Number.isFinite(Number(input.audioSize)) ? Number(input.audioSize) : null,
    durationSeconds: Number.isFinite(Number(input.durationSeconds)) ? Math.round(Number(input.durationSeconds)) : null,
    transcriptText: input.transcriptText || '',
    asrConfidence: Number.isFinite(Number(input.asrConfidence)) ? Number(input.asrConfidence) : null,
    createdAt: input.createdAt || new Date().toISOString()
  }

  getDb().prepare(`
    INSERT INTO voice_records (
      id, picker_id, device_id, audio_url, audio_path, provider, raw_result_json,
      audio_format, audio_size, duration_seconds, transcript_text, asr_confidence, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    record.id,
    record.pickerId,
    record.deviceId,
    record.audioUrl,
    record.audioPath,
    record.provider,
    record.rawResult ? JSON.stringify(record.rawResult) : null,
    record.audioFormat,
    record.audioSize,
    record.durationSeconds,
    record.transcriptText,
    record.asrConfidence,
    record.createdAt
  )

  return record
}

export function getVoiceRecord(id) {
  const row = getDb().prepare('SELECT * FROM voice_records WHERE id = ?').get(id)
  return row ? mapVoiceRecord(row) : null
}

export function createAiDraft(input = {}) {
  const pickerId = input.pickerId || DEFAULT_PICKER.id
  ensurePicker(pickerId)
  const draft = {
    id: input.id || randomUUID(),
    voiceRecordId: input.voiceRecordId || null,
    pickerId,
    matchedTaskId: input.matchedTaskId || null,
    intent: input.intent || 'unknown',
    transcriptText: input.transcriptText || '',
    extracted: input.extracted || {},
    proposedUpdate: input.proposedUpdate || {},
    confidence: Number.isFinite(Number(input.confidence)) ? Number(input.confidence) : 0,
    warnings: Array.isArray(input.warnings) ? input.warnings : [],
    model: input.model || '',
    promptVersion: input.promptVersion || '',
    rawResponse: input.rawResponse || null,
    validationErrors: Array.isArray(input.validationErrors) ? input.validationErrors : [],
    confirmText: input.confirmText || '',
    status: input.status || 'pending_confirm',
    createdAt: input.createdAt || new Date().toISOString()
  }

  getDb().prepare(`
    INSERT INTO ai_drafts (
      id, voice_record_id, picker_id, matched_task_id, intent, transcript_text,
      extracted_json, proposed_update_json, warnings_json, model, prompt_version,
      raw_response_json, validation_errors_json, confidence, status, confirm_text, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    draft.id,
    draft.voiceRecordId,
    draft.pickerId,
    draft.matchedTaskId,
    draft.intent,
    draft.transcriptText,
    JSON.stringify(draft.extracted),
    JSON.stringify(draft.proposedUpdate),
    JSON.stringify(draft.warnings),
    draft.model,
    draft.promptVersion,
    draft.rawResponse ? JSON.stringify(draft.rawResponse) : null,
    JSON.stringify(draft.validationErrors),
    draft.confidence,
    draft.status,
    draft.confirmText,
    draft.createdAt
  )

  return draft
}

export function getAiDraft(id) {
  const row = getDb().prepare('SELECT * FROM ai_drafts WHERE id = ?').get(id)
  return row ? mapDraft(row) : null
}

export function listPendingDrafts(pickerId = DEFAULT_PICKER.id) {
  return getDb()
    .prepare(`SELECT * FROM ai_drafts WHERE picker_id = ? AND status = 'pending_confirm' ORDER BY created_at DESC`)
    .all(pickerId)
    .map(mapDraft)
}

export function listAuditLogs(pickerId = DEFAULT_PICKER.id) {
  ensurePicker(pickerId)
  return getDb()
    .prepare(`
      SELECT task_audit_logs.*
      FROM task_audit_logs
      INNER JOIN pick_tasks ON pick_tasks.id = task_audit_logs.task_id
      WHERE pick_tasks.picker_id = ?
      ORDER BY task_audit_logs.created_at DESC
    `)
    .all(pickerId)
    .map(mapAuditLog)
}

function normalizeFinalUpdate(finalUpdate = {}, task) {
  const pickedQty = finalUpdate.pickedQty == null || finalUpdate.pickedQty === ''
    ? task.pickedQty
    : Number(finalUpdate.pickedQty)
  const status = VALID_TASK_STATUSES.has(`${finalUpdate.status || ''}`)
    ? `${finalUpdate.status}`
    : task.status

  const reviewStatus = finalUpdate.reviewStatus == null ? task.reviewStatus : `${finalUpdate.reviewStatus}`
  return {
    pickedQty: Number.isFinite(pickedQty) ? pickedQty : task.pickedQty,
    status,
    exceptionType: finalUpdate.exceptionType == null ? task.exceptionType : `${finalUpdate.exceptionType}`,
    reviewStatus: status === 'exception' && (!reviewStatus || reviewStatus === 'none') ? 'pending' : reviewStatus,
    remark: finalUpdate.remark == null ? task.remark : `${finalUpdate.remark}`
  }
}

function createAudit(database, input) {
  const audit = {
    id: randomUUID(),
    taskId: input.taskId,
    operatorId: input.operatorId || DEFAULT_PICKER.id,
    source: input.source,
    beforeJson: JSON.stringify(input.before),
    afterJson: JSON.stringify(input.after),
    voiceRecordId: input.voiceRecordId || null,
    aiDraftId: input.aiDraftId || null,
    transcriptText: input.transcriptText || '',
    createdAt: input.createdAt || new Date().toISOString()
  }

  database.prepare(`
    INSERT INTO task_audit_logs (
      id, task_id, operator_id, source, before_json, after_json,
      voice_record_id, ai_draft_id, transcript_text, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    audit.id,
    audit.taskId,
    audit.operatorId,
    audit.source,
    audit.beforeJson,
    audit.afterJson,
    audit.voiceRecordId,
    audit.aiDraftId,
    audit.transcriptText,
    audit.createdAt
  )

  return audit
}

export function confirmAiDraft(draftId, { operatorId = DEFAULT_PICKER.id, finalUpdate = {} } = {}) {
  const database = getDb()
  const confirm = database.transaction(() => {
    const draftRow = database.prepare('SELECT * FROM ai_drafts WHERE id = ?').get(draftId)
    if (!draftRow) {
      return { error: 'draft_not_found' }
    }
    if (draftRow.status !== 'pending_confirm') {
      return { error: 'draft_already_resolved' }
    }
    if (!draftRow.matched_task_id) {
      return { error: 'draft_task_missing' }
    }

    const taskRow = database.prepare('SELECT * FROM pick_tasks WHERE id = ?').get(draftRow.matched_task_id)
    if (!taskRow) {
      return { error: 'task_not_found' }
    }

    const before = mapTask(taskRow)
    const update = normalizeFinalUpdate(finalUpdate, before)
    const now = new Date().toISOString()

    database.prepare(`
      UPDATE pick_tasks
      SET picked_qty = ?, status = ?, exception_type = ?, review_status = ?, remark = ?,
        version = version + 1, updated_at = ?
      WHERE id = ?
    `).run(update.pickedQty, update.status, update.exceptionType, update.reviewStatus, update.remark, now, before.id)

    database.prepare(`
      UPDATE ai_drafts
      SET status = 'confirmed', proposed_update_json = ?, confirmed_at = ?, confirmed_by = ?
      WHERE id = ?
    `).run(JSON.stringify(update), now, operatorId, draftId)

    const after = mapTask(database.prepare('SELECT * FROM pick_tasks WHERE id = ?').get(before.id))
    const audit = createAudit(database, {
      taskId: after.id,
      operatorId,
      source: 'ai_draft_confirm',
      before,
      after,
      voiceRecordId: draftRow.voice_record_id || null,
      aiDraftId: draftId,
      transcriptText: draftRow.transcript_text || '',
      createdAt: now
    })

    return {
      task: after,
      auditLog: audit,
      draft: getAiDraft(draftId)
    }
  })

  return confirm()
}

export function rejectAiDraft(draftId, { operatorId = DEFAULT_PICKER.id } = {}) {
  const now = new Date().toISOString()
  const result = getDb().prepare(`
    UPDATE ai_drafts
    SET status = 'rejected', confirmed_at = ?, confirmed_by = ?
    WHERE id = ?
  `).run(now, operatorId, draftId)

  if (result.changes === 0) {
    return null
  }

  return getAiDraft(draftId)
}

export function updatePickTaskManual(taskId, { operatorId = DEFAULT_PICKER.id, patch = {} } = {}) {
  const database = getDb()
  const update = database.transaction(() => {
    const row = database.prepare('SELECT * FROM pick_tasks WHERE id = ?').get(taskId)
    if (!row) return null
    const before = mapTask(row)
    const next = {
      pickedQty: patch.pickedQty == null ? before.pickedQty : Number(patch.pickedQty),
      status: VALID_TASK_STATUSES.has(`${patch.status || ''}`) ? `${patch.status}` : before.status,
      exceptionType: patch.exceptionType == null ? before.exceptionType : `${patch.exceptionType}`,
      reviewStatus: patch.reviewStatus == null ? before.reviewStatus : `${patch.reviewStatus}`,
      remark: patch.remark == null ? before.remark : `${patch.remark}`
    }
    const now = new Date().toISOString()

    database.prepare(`
      UPDATE pick_tasks
      SET picked_qty = ?, status = ?, exception_type = ?, review_status = ?, remark = ?,
        version = version + 1, updated_at = ?
      WHERE id = ?
    `).run(
      Number.isFinite(next.pickedQty) ? next.pickedQty : before.pickedQty,
      next.status,
      next.exceptionType,
      next.reviewStatus,
      next.remark,
      now,
      taskId
    )

    const after = mapTask(database.prepare('SELECT * FROM pick_tasks WHERE id = ?').get(taskId))
    const auditLog = createAudit(database, {
      taskId,
      operatorId,
      source: 'manual_edit',
      before,
      after,
      createdAt: now
    })

    return { task: after, auditLog }
  })

  return update()
}

export function reviewPickTask(taskId, { operatorId = DEFAULT_PICKER.id, reviewStatus = 'approved', exceptionType = '', reviewNote = '' } = {}) {
  const database = getDb()
  const review = database.transaction(() => {
    const row = database.prepare('SELECT * FROM pick_tasks WHERE id = ?').get(taskId)
    if (!row) return null
    const before = mapTask(row)
    const now = new Date().toISOString()
    const normalizedStatus = `${reviewStatus || 'approved'}`
    const taskReviewStatus = normalizedStatus === 'rejected' ? 'rejected' : normalizedStatus === 'pending' ? 'pending' : 'approved'
    const resolvedAt = taskReviewStatus === 'pending' ? null : now

    database.prepare(`
      UPDATE pick_tasks
      SET review_status = ?, exception_type = ?, reviewed_by = ?, reviewed_at = ?,
        version = version + 1, updated_at = ?
      WHERE id = ?
    `).run(taskReviewStatus, exceptionType || before.exceptionType, operatorId, resolvedAt, now, taskId)

    const reviewRow = {
      id: randomUUID(),
      taskId,
      operatorId,
      reviewStatus: taskReviewStatus,
      exceptionType: exceptionType || before.exceptionType,
      reviewNote,
      createdAt: now,
      resolvedAt: resolvedAt || ''
    }

    database.prepare(`
      INSERT INTO exception_reviews (
        id, task_id, operator_id, review_status, exception_type, review_note, created_at, resolved_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      reviewRow.id,
      reviewRow.taskId,
      reviewRow.operatorId,
      reviewRow.reviewStatus,
      reviewRow.exceptionType,
      reviewRow.reviewNote,
      reviewRow.createdAt,
      resolvedAt
    )

    const after = mapTask(database.prepare('SELECT * FROM pick_tasks WHERE id = ?').get(taskId))
    const auditLog = createAudit(database, {
      taskId,
      operatorId,
      source: 'exception_review',
      before,
      after,
      createdAt: now
    })

    return { task: after, review: reviewRow, auditLog }
  })

  return review()
}

export function listExceptionReviews(taskId) {
  return getDb()
    .prepare('SELECT * FROM exception_reviews WHERE task_id = ? ORDER BY created_at DESC')
    .all(taskId)
    .map(mapExceptionReview)
}

export function listBatches() {
  return getDb().prepare('SELECT * FROM pick_batches ORDER BY planned_at ASC').all().map((row) => ({
    id: row.id,
    batchNo: row.batch_no,
    name: row.name,
    plannedAt: row.planned_at || '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }))
}

export function listSkuItems() {
  return getDb().prepare('SELECT * FROM sku_items ORDER BY sku_code ASC').all().map(mapSkuItem)
}

export function listInventoryLocations() {
  return getDb().prepare('SELECT * FROM inventory_locations ORDER BY zone_code ASC, aisle_code ASC, shelf_code ASC').all().map(mapInventoryLocation)
}

export function upsertSkuItem(input = {}) {
  const skuCode = `${input.skuCode || ''}`.trim()
  const skuName = `${input.skuName || ''}`.trim()
  if (!skuCode || !skuName) {
    return { error: 'invalid_sku' }
  }

  const now = new Date().toISOString()
  getDb().prepare(`
    INSERT INTO sku_items (sku_code, sku_name, spec, unit, barcode, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sku_code) DO UPDATE SET
      sku_name = excluded.sku_name,
      spec = excluded.spec,
      unit = excluded.unit,
      barcode = excluded.barcode,
      updated_at = excluded.updated_at
  `).run(skuCode, skuName, input.spec || '', input.unit || '', input.barcode || '', now, now)

  return mapSkuItem(getDb().prepare('SELECT * FROM sku_items WHERE sku_code = ?').get(skuCode))
}

export function upsertInventoryLocation(input = {}) {
  const id = `${input.id || ''}`.trim() || randomUUID()
  const zoneCode = `${input.zoneCode || ''}`.trim()
  const aisleCode = `${input.aisleCode || input.shelfCode || ''}`.trim()
  const shelfCode = `${input.shelfCode || ''}`.trim()
  if (!zoneCode || !aisleCode || !shelfCode) {
    return { error: 'invalid_location' }
  }

  const now = new Date().toISOString()
  getDb().prepare(`
    INSERT INTO inventory_locations (
      id, zone_code, aisle_code, shelf_code, shelf_level, box_no, sku_code,
      available_qty, reserved_qty, safety_stock, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      zone_code = excluded.zone_code,
      aisle_code = excluded.aisle_code,
      shelf_code = excluded.shelf_code,
      shelf_level = excluded.shelf_level,
      box_no = excluded.box_no,
      sku_code = excluded.sku_code,
      available_qty = excluded.available_qty,
      reserved_qty = excluded.reserved_qty,
      safety_stock = excluded.safety_stock,
      updated_at = excluded.updated_at
  `).run(
    id,
    zoneCode,
    aisleCode,
    shelfCode,
    input.shelfLevel || '',
    input.boxNo || '',
    input.skuCode || '',
    toSafeInteger(input.availableQty, 0),
    toSafeInteger(input.reservedQty, 0),
    toSafeInteger(input.safetyStock, 0),
    now,
    now
  )

  return mapInventoryLocation(getDb().prepare('SELECT * FROM inventory_locations WHERE id = ?').get(id))
}

export function getAppSettings() {
  const rows = getDb().prepare('SELECT * FROM app_settings ORDER BY key ASC').all()
  return rows.reduce((acc, row) => {
    acc[row.key] = row.value
    return acc
  }, {})
}
