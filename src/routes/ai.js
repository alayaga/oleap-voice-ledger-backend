import { createMockTranscript, processAudioTask } from '../services/mock-ai.js'
import { addRecord } from '../storage/record-store.js'
import { config } from '../config.js'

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

  // Simple AI chat — no prompt constraints, raw text → Qwen → raw text
  app.post('/ai/chat', async (request, reply) => {
    const body = request.body || {}
    const message = (body.message || '').trim()

    if (!message) {
      return reply.code(400).send({ ok: false, error: 'bad_request', message: 'message is required' })
    }

    const apiKey = config.qwenApiKey
    if (!apiKey) {
      return reply.code(503).send({ ok: false, error: 'not_configured', message: 'QWEN_API_KEY not set' })
    }

    const resp = await fetch(config.qwenPickUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: config.qwenPickModel,
        messages: [{ role: 'user', content: message }]
      })
    })

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '')
      request.log.error({ status: resp.status, body: errText }, 'Qwen chat API error')
      return reply.code(502).send({ ok: false, error: 'ai_error', message: `Qwen API returned ${resp.status}` })
    }

    const data = await resp.json()
    const replyText = data?.choices?.[0]?.message?.content || ''

    return {
      ok: true,
      data: {
        reply: replyText,
        model: config.qwenPickModel
      }
    }
  })
}
