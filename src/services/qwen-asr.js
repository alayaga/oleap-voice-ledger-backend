import { randomUUID } from 'node:crypto'
import { config } from '../config.js'

function createHttpError(statusCode, code, message, details) {
  const error = new Error(message)
  error.statusCode = statusCode
  error.code = code
  if (details !== undefined) {
    error.details = details
  }
  return error
}

function requireApiKey() {
  if (!config.qwenApiKey) {
    throw createHttpError(500, 'qwen_api_key_missing', 'QWEN_API_KEY or DASHSCOPE_API_KEY is not configured')
  }
}

function mimeForFormat(format = '') {
  const normalized = `${format}`.toLowerCase()
  if (normalized === 'wav') return 'audio/wav'
  if (normalized === 'mp3') return 'audio/mpeg'
  if (normalized === 'ogg') return 'audio/ogg'
  return 'application/octet-stream'
}

function normalizeLanguage(language = '') {
  const normalized = `${language}`.trim().toLowerCase()
  if (normalized.startsWith('zh')) return 'zh'
  if (normalized.startsWith('en')) return 'en'
  return ''
}

function buildAsrOptions(input = {}) {
  const options = {
    enable_itn: false
  }
  const language = normalizeLanguage(input.language)
  if (language) {
    options.language = language
  }
  return options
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

function pickTranscript(body) {
  return `${body?.choices?.[0]?.message?.content || ''}`.trim()
}

function pickAudioInfo(body) {
  const annotations = body?.choices?.[0]?.message?.annotations
  if (!Array.isArray(annotations)) return {}
  return annotations.find((item) => item?.type === 'audio_info') || {}
}

function normalizeResult(input, requestId, body, mode) {
  const transcriptText = pickTranscript(body)
  const audioInfo = pickAudioInfo(body)
  const seconds = Number(body?.usage?.seconds)
  const durationSeconds = Number.isFinite(seconds) ? seconds : null

  return {
    taskId: requestId,
    source: {
      audioUrl: input.audioUrl || '',
      fileName: input.fileName || '',
      format: input.format,
      provider: 'qwen',
      mode
    },
    transcript: {
      text: transcriptText,
      language: audioInfo.language || normalizeLanguage(input.language),
      durationMs: durationSeconds === null ? null : Math.round(durationSeconds * 1000),
      durationSeconds,
      utterances: []
    },
    provider: {
      model: config.qwenAsrModel,
      requestId,
      usage: body?.usage || null,
      annotations: body?.choices?.[0]?.message?.annotations || []
    },
    raw: body
  }
}

async function transcribeByInputAudio(data, input, mode) {
  requireApiKey()

  const requestId = randomUUID()
  const response = await fetch(config.qwenAsrUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.qwenApiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: config.qwenAsrModel,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              input_audio: {
                data
              }
            }
          ]
        }
      ],
      stream: false,
      asr_options: buildAsrOptions(input)
    })
  })

  const { body, rawText } = await readResponseBody(response)
  if (!response.ok) {
    throw createHttpError(
      response.status,
      'qwen_http_error',
      body?.message || body?.error?.message || `Qwen ASR request failed with HTTP ${response.status}`,
      { body, rawText }
    )
  }

  const result = normalizeResult(input, requestId, body, mode)
  if (!result.transcript.text) {
    throw createHttpError(
      502,
      'qwen_empty_transcript',
      'Qwen ASR returned empty transcript',
      { body, rawText }
    )
  }

  return result
}

export function transcribeQwenByUrl(input) {
  return transcribeByInputAudio(input.audioUrl, input, 'url')
}

export function transcribeQwenByBuffer(input) {
  const dataUri = `data:${mimeForFormat(input.format)};base64,${input.buffer.toString('base64')}`
  return transcribeByInputAudio(dataUri, input, 'direct')
}
