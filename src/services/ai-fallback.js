import { config } from '../config.js'

/**
 * Call Qwen first; on failure, fall back to DeepSeek.
 * Both APIs are OpenAI-compatible (chat/completions).
 *
 * `requestBuilder(key)` → { url, headers, body }
 * where `key` is the API key for the current provider.
 */
export async function callAiWithFallback(requestBuilder) {
  // ── Try Qwen ──
  if (config.qwenApiKey) {
    try {
      const { url, headers, body } = requestBuilder(config.qwenApiKey, {
        model: config.qwenPickModel,
        url: config.qwenPickUrl,
      })
      const resp = await fetch(url, { method: 'POST', headers, body })
      if (resp.ok) {
        const data = await resp.json()
        return { ...data, _provider: 'qwen' }
      }
      const errText = await resp.text().catch(() => '')
      console.warn(`[ai-fallback] Qwen returned ${resp.status}: ${errText.slice(0, 200)}`)
    } catch (err) {
      console.warn(`[ai-fallback] Qwen error: ${err.message}`)
    }
  }

  // ── Fallback: DeepSeek ──
  if (!config.deepseekApiKey) {
    const err = new Error('QWEN_API_KEY and DEEPSEEK_API_KEY are both missing')
    err.statusCode = 503
    err.code = 'no_ai_provider'
    throw err
  }

  try {
    const { url, headers, body } = requestBuilder(config.deepseekApiKey, {
      model: config.deepseekModel,
      url: config.deepseekUrl,
    })
    const resp = await fetch(url, { method: 'POST', headers, body })
    if (resp.ok) {
      const data = await resp.json()
      return { ...data, _provider: 'deepseek' }
    }
    const errText = await resp.text().catch(() => '')
    const err = new Error(`DeepSeek returned ${resp.status}: ${errText.slice(0, 200)}`)
    err.statusCode = 502
    err.code = 'ai_error'
    throw err
  } catch (err) {
    if (err.statusCode) throw err
    const wrapped = new Error(`AI fallback exhausted: ${err.message}`)
    wrapped.statusCode = 502
    wrapped.code = 'ai_error'
    throw wrapped
  }
}

/**
 * Convenience: build a standard chat completion request body.
 * `extraBody` is merged into the JSON body — use for provider-specific fields
 * like `response_format` (Qwen only, DeepSeek ignores it).
 */
export function buildChatRequest(systemPrompt, userMessage, temperature = 0.1, extraBody = {}) {
  return (apiKey, { model, url }) => ({
    url,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
      temperature,
      ...extraBody,
    }),
  })
}

/**
 * Convenience: extract the assistant text from a chat completion response.
 */
export function extractTextFromResponse(data) {
  return data?.choices?.[0]?.message?.content || ''
}

/**
 * Convenience: try to parse JSON from AI response text.
 * Falls back to regex extraction if the whole response isn't JSON.
 */
export function parseJsonFromText(content) {
  try {
    return JSON.parse(content)
  } catch {
    const match = content.match(/\{[\s\S]*\}/)
    return match ? (JSON.parse(match[0]) || {}) : {}
  }
}
