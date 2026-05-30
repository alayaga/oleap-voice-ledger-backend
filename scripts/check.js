process.env.QWEN_PICK_MOCK = '1'

const { buildApp } = await import('../src/app.js')

const app = await buildApp({
  logger: false
})

const health = await app.inject({
  method: 'GET',
  url: '/health'
})

if (health.statusCode !== 200) {
  throw new Error(`GET /health failed: ${health.statusCode}`)
}

const ai = await app.inject({
  method: 'POST',
  url: '/api/ai/process',
  payload: {
    topic: '语音知识库系统',
    filePath: '/mock/audio.wav'
  }
})

if (ai.statusCode !== 200) {
  throw new Error(`POST /api/ai/process failed: ${ai.statusCode}`)
}

const body = JSON.parse(ai.body)
if (!body.ok || !body.data?.summary || !body.data?.recordId) {
  throw new Error('POST /api/ai/process returned invalid body')
}

const records = await app.inject({
  method: 'GET',
  url: '/api/records'
})

if (records.statusCode !== 200) {
  throw new Error(`GET /api/records failed: ${records.statusCode}`)
}

const tasks = await app.inject({
  method: 'GET',
  url: '/api/pick/tasks?pickerId=picker_001'
})

if (tasks.statusCode !== 200) {
  throw new Error(`GET /api/pick/tasks failed: ${tasks.statusCode}`)
}

const taskBody = JSON.parse(tasks.body)
if (!taskBody.ok || !Array.isArray(taskBody.data) || taskBody.data.length === 0) {
  throw new Error('GET /api/pick/tasks returned invalid body')
}

const summary = await app.inject({
  method: 'GET',
  url: '/api/pick/summary?pickerId=picker_001'
})

if (summary.statusCode !== 200) {
  throw new Error(`GET /api/pick/summary failed: ${summary.statusCode}`)
}

const summaryBody = JSON.parse(summary.body)
if (!summaryBody.ok || typeof summaryBody.data?.total !== 'number') {
  throw new Error('GET /api/pick/summary returned invalid body')
}

const filteredTasks = await app.inject({
  method: 'GET',
  url: '/api/pick/tasks?pickerId=picker_001&status=pending&sortBy=priority'
})

if (filteredTasks.statusCode !== 200) {
  throw new Error(`GET /api/pick/tasks filters failed: ${filteredTasks.statusCode}`)
}

const taskDetail = await app.inject({
  method: 'GET',
  url: `/api/pick/tasks/${taskBody.data[0].id}`
})

if (taskDetail.statusCode !== 200) {
  throw new Error(`GET /api/pick/tasks/:id failed: ${taskDetail.statusCode}`)
}

const batches = await app.inject({
  method: 'GET',
  url: '/api/pick/batches'
})

if (batches.statusCode !== 200 || !JSON.parse(batches.body).data?.length) {
  throw new Error('GET /api/pick/batches returned invalid body')
}

const skus = await app.inject({
  method: 'GET',
  url: '/api/pick/skus'
})

if (skus.statusCode !== 200 || !JSON.parse(skus.body).data?.length) {
  throw new Error('GET /api/pick/skus returned invalid body')
}

const locations = await app.inject({
  method: 'GET',
  url: '/api/pick/locations'
})

if (locations.statusCode !== 200 || !JSON.parse(locations.body).data?.length) {
  throw new Error('GET /api/pick/locations returned invalid body')
}

const settings = await app.inject({
  method: 'GET',
  url: '/api/pick/settings'
})

if (settings.statusCode !== 200 || !JSON.parse(settings.body).data?.defaultPickerId) {
  throw new Error('GET /api/pick/settings returned invalid body')
}

const modelHealth = await app.inject({
  method: 'GET',
  url: '/api/pick/model-health'
})

if (modelHealth.statusCode !== 200 || !JSON.parse(modelHealth.body).data?.qwenPickModel) {
  throw new Error('GET /api/pick/model-health returned invalid body')
}

const voiceIntent = await app.inject({
  method: 'POST',
  url: '/api/pick/voice-intent',
  payload: {
    transcriptText: '确认写入没问题',
    stage: 'confirm'
  }
})

if (voiceIntent.statusCode !== 200 || JSON.parse(voiceIntent.body).data?.intent !== 'confirm') {
  throw new Error('POST /api/pick/voice-intent returned invalid body')
}

const draft = await app.inject({
  method: 'POST',
  url: '/api/pick/ai-drafts',
  payload: {
    pickerId: 'picker_001',
    transcriptText: '第一个任务完成了，A04货架2层B17箱6个螺丝拿完了'
  }
})

if (draft.statusCode !== 200) {
  throw new Error(`POST /api/pick/ai-drafts failed: ${draft.statusCode}`)
}

const draftBody = JSON.parse(draft.body)
if (!draftBody.ok || !draftBody.data?.id || !draftBody.data?.matchedTaskId) {
  throw new Error('POST /api/pick/ai-drafts returned invalid body')
}

const confirm = await app.inject({
  method: 'POST',
  url: `/api/pick/ai-drafts/${draftBody.data.id}/confirm`,
  payload: {
    operatorId: 'picker_001',
    finalUpdate: draftBody.data.proposedUpdate
  }
})

if (confirm.statusCode !== 200) {
  throw new Error(`POST /api/pick/ai-drafts/:id/confirm failed: ${confirm.statusCode}`)
}

const manual = await app.inject({
  method: 'PATCH',
  url: '/api/pick/tasks/task_2/manual',
  payload: {
    operatorId: 'picker_001',
    patch: {
      pickedQty: 8,
      status: 'exception',
      exceptionType: 'shortage',
      reviewStatus: 'pending',
      remark: '测试缺货异常'
    }
  }
})

if (manual.statusCode !== 200) {
  throw new Error(`PATCH /api/pick/tasks/:id/manual failed: ${manual.statusCode}`)
}

const review = await app.inject({
  method: 'POST',
  url: '/api/pick/tasks/task_2/review',
  payload: {
    operatorId: 'picker_001',
    reviewStatus: 'approved',
    exceptionType: 'shortage',
    reviewNote: '测试复核通过'
  }
})

if (review.statusCode !== 200) {
  throw new Error(`POST /api/pick/tasks/:id/review failed: ${review.statusCode}`)
}

const savedSku = await app.inject({
  method: 'PUT',
  url: '/api/pick/skus/SKU-CHECK-MANUAL',
  payload: {
    skuName: '检查维护物资',
    spec: '1件',
    unit: '件',
    barcode: 'CHECK-MANUAL'
  }
})

if (savedSku.statusCode !== 200 || JSON.parse(savedSku.body).data?.skuCode !== 'SKU-CHECK-MANUAL') {
  throw new Error('PUT /api/pick/skus/:skuCode returned invalid body')
}

const savedLocation = await app.inject({
  method: 'PUT',
  url: '/api/pick/locations/loc_check_manual',
  payload: {
    zoneCode: 'Z-T',
    aisleCode: 'T01',
    shelfCode: 'T01',
    shelfLevel: '1',
    boxNo: 'A01',
    skuCode: 'SKU-CHECK-MANUAL',
    availableQty: 20,
    reservedQty: 2,
    safetyStock: 5
  }
})

if (savedLocation.statusCode !== 200 || JSON.parse(savedLocation.body).data?.availableQty !== 20) {
  throw new Error('PUT /api/pick/locations/:id returned invalid body')
}

const createdTask = await app.inject({
  method: 'POST',
  url: '/api/pick/tasks',
  payload: {
    pickerId: 'picker_001',
    locationId: 'loc_check_manual',
    batchNo: 'CHECK-MANUAL',
    priority: 2,
    expectedQty: 3,
    remark: '自动检查新增任务'
  }
})

if (createdTask.statusCode !== 200 || !JSON.parse(createdTask.body).data?.task?.id) {
  throw new Error('POST /api/pick/tasks returned invalid body')
}

const imported = await app.inject({
  method: 'POST',
  url: '/api/pick/tasks/import',
  payload: {
    pickerId: 'picker_001',
    tasks: [
      {
        id: 'import_check_1',
        taskNo: 'IMPORT-CHECK-001',
        batchNo: 'IMPORT-CHECK',
        shelfCode: 'T01',
        shelfLevel: '1',
        boxNo: 'A01',
        skuCode: 'SKU-CHECK',
        skuName: '检查导入物资',
        expectedQty: 1
      }
    ]
  }
})

if (imported.statusCode !== 200 || JSON.parse(imported.body).data?.length !== 1) {
  throw new Error('POST /api/pick/tasks/import returned invalid body')
}

const auditLogs = await app.inject({
  method: 'GET',
  url: '/api/pick/audit-logs?pickerId=picker_001'
})

if (auditLogs.statusCode !== 200) {
  throw new Error(`GET /api/pick/audit-logs failed: ${auditLogs.statusCode}`)
}

await app.inject({
  method: 'DELETE',
  url: '/api/records'
})

await app.inject({
  method: 'POST',
  url: '/api/pick/tasks/reset',
  payload: {
    pickerId: 'picker_001'
  }
})

await app.close()
console.log('oleap-fastify-demo check passed')
