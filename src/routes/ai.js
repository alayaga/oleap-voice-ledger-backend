import { createMockTranscript, processAudioTask } from '../services/mock-ai.js'
import { addRecord } from '../storage/record-store.js'
import { config } from '../config.js'
import { callAiWithFallback, buildChatRequest, extractTextFromResponse } from '../services/ai-fallback.js'

export async function aiRoutes(app) {
  app.post('/transcript/mock', async (request) => {
    const body = request.body || {}
    const transcript = createMockTranscript(body)
    return {
      ok: true,
      data: transcript
    }
  })

  app.post('/ai/process', async (request) => {
    const body = request.body || {}
    const result = processAudioTask(body)
    const record = await addRecord({
      topic: result.topic,
      scene: body.scene || result.transcript.scene,
      filePath: body.filePath || '',
      result
    })

    return {
      ok: true,
      data: {
        ...result,
        recordId: record.id
      }
    }
  })

  // Simple AI chat — no prompt constraints, raw text → AI → raw text
  app.post('/ai/chat', async (request, reply) => {
    const body = request.body || {}
    const message = (body.message || '').trim()
    const forceProvider = body.provider || ''  // 'qwen' | 'deepseek' — force a specific provider

    if (!message) {
      return reply.code(400).send({ ok: false, error: 'bad_request', message: 'message is required' })
    }

    try {
      let data
      if (forceProvider === 'deepseek') {
        // Skip fallback — go directly to DeepSeek
        if (!config.deepseekApiKey) {
          return reply.code(503).send({ ok: false, error: 'not_configured', message: 'DEEPSEEK_API_KEY not set' })
        }
        const builder = buildChatRequest('', message, 0.7)
        const { url, headers, body: reqBody } = builder(config.deepseekApiKey, {
          model: config.deepseekModel,
          url: config.deepseekUrl,
        })
        const resp = await fetch(url, { method: 'POST', headers, body: reqBody })
        if (!resp.ok) {
          const errText = await resp.text().catch(() => '')
          return reply.code(502).send({ ok: false, error: 'ai_error', message: `DeepSeek returned ${resp.status}: ${errText.slice(0, 200)}` })
        }
        data = await resp.json()
        data._provider = 'deepseek'
      } else if (forceProvider === 'qwen') {
        // Skip fallback — go directly to Qwen
        if (!config.qwenApiKey) {
          return reply.code(503).send({ ok: false, error: 'not_configured', message: 'QWEN_API_KEY not set' })
        }
        const builder = buildChatRequest('', message, 0.7)
        const { url, headers, body: reqBody } = builder(config.qwenApiKey, {
          model: config.qwenPickModel,
          url: config.qwenPickUrl,
        })
        const resp = await fetch(url, { method: 'POST', headers, body: reqBody })
        if (!resp.ok) {
          const errText = await resp.text().catch(() => '')
          return reply.code(502).send({ ok: false, error: 'ai_error', message: `Qwen returned ${resp.status}: ${errText.slice(0, 200)}` })
        }
        data = await resp.json()
        data._provider = 'qwen'
      } else {
        // Default: Qwen → DeepSeek fallback
        data = await callAiWithFallback(
          buildChatRequest('', message, 0.7),
        )
      }

      const replyText = extractTextFromResponse(data)
      const model = data._provider === 'deepseek' ? config.deepseekModel : config.qwenPickModel
      const provider = data._provider || 'qwen'

      return { ok: true, data: { reply: replyText, model, provider } }
    } catch (error) {
      request.log.error({ err: error.message }, 'AI chat error')
      return reply.code(502).send({ ok: false, error: 'ai_error', message: error.message })
    }
  })
}
