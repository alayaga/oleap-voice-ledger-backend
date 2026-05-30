import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { config } from '../config.js'

const MODEL_NAME = 'bigmodel'
const STATUS_SUCCESS = 20000000
const STATUS_PENDING = new Set([20000001, 20000002])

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
  if (!config.volcengineApiKey) {
    throw createHttpError(500, 'volcengine_api_key_missing', 'VOLCENGINE_API_KEY is not configured')
  }
}

function parseStatusCode(headers) {
  const code = Number(headers.get('x-api-status-code'))
  return Number.isFinite(code) ? code : null
}

function parseResponseMeta(headers) {
  return {
    statusCode: parseStatusCode(headers),
    message: headers.get('x-api-message') || '',
    logId: headers.get('x-tt-logid') || headers.get('x-api-logid') || '',
    requestId: headers.get('x-api-request-id') || ''
  }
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

function buildHeaders(resourceId, requestId, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Api-Key': config.volcengineApiKey,
    'X-Api-Resource-Id': resourceId,
    'X-Api-Request-Id': requestId
  }

  if (options.includeSequence) {
    headers['X-Api-Sequence'] = '-1'
  }

  if (options.logId) {
    headers['X-Tt-Logid'] = options.logId
  }

  return headers
}

function buildRequest(input = {}) {
  const request = {
    model_name: MODEL_NAME,
    show_utterances: true
  }

  if (input.language) {
    request.language = input.language
  }

  if (input.contextText) {
    request.corpus = {
      context: input.contextText
    }
  }

  return request
}

function defaultUid(input = {}) {
  return input.uid || config.volcengineApiKey || 'oleap-backend'
}

function pickResultEntries(body) {
  const root =
    body?.result ??
    body?.data?.result ??
    body?.resp?.result ??
    body?.data ??
    body

  if (Array.isArray(root)) {
    return root.filter(Boolean)
  }

  if (root && typeof root === 'object') {
    return [root]
  }

  return []
}

function normalizeText(value) {
  return `${value || ''}`.trim()
}

function pickTranscriptText(entries) {
  const chunks = []

  for (const entry of entries) {
    const directText = normalizeText(entry?.text || entry?.transcript || entry?.result)
    if (directText) {
      chunks.push(directText)
      continue
    }

    const utteranceSources = [
      entry?.utterances,
      entry?.utterance_list,
      entry?.segments,
      entry?.items
    ]

    for (const source of utteranceSources) {
      if (!Array.isArray(source)) {
        continue
      }

      const text = source
        .map((item) => normalizeText(item?.text || item?.utterance || item?.content))
        .filter(Boolean)
        .join('')

      if (text) {
        chunks.push(text)
        break
      }
    }
  }

  return chunks.join('').trim()
}

function pickDurationMs(entries) {
  for (const entry of entries) {
    const candidates = [
      entry?.duration,
      entry?.duration_ms,
      entry?.audio_duration,
      entry?.audio_duration_ms,
      entry?.audio_info?.duration,
      entry?.audio_info?.duration_ms
    ]

    for (const candidate of candidates) {
      const value = Number(candidate)
      if (Number.isFinite(value) && value >= 0) {
        return value
      }
    }
  }

  return null
}

function normalizeUtterance(item) {
  const text = normalizeText(item?.text || item?.utterance || item?.content)
  const startTime = Number(item?.start_time ?? item?.start ?? item?.offset_start ?? 0)
  const endTime = Number(item?.end_time ?? item?.end ?? item?.offset_end ?? startTime)

  if (!text) {
    return null
  }

  return {
    text,
    startTime: Number.isFinite(startTime) ? startTime : 0,
    endTime: Number.isFinite(endTime) ? endTime : 0
  }
}

function normalizeUtterances(entries) {
  const utterances = []

  for (const entry of entries) {
    const sources = [
      entry?.utterances,
      entry?.utterance_list,
      entry?.segments,
      entry?.items
    ]

    for (const source of sources) {
      if (!Array.isArray(source)) {
        continue
      }

      for (const item of source) {
        const normalized = normalizeUtterance(item)
        if (normalized) {
          utterances.push(normalized)
        }
      }
    }
  }

  return utterances
}

function normalizeResult(input, taskId, body, meta, mode) {
  const entries = pickResultEntries(body)
  const primaryEntry = entries[0] || {}
  const durationMs = pickDurationMs(entries)
  const utterances = normalizeUtterances(entries)
  const text = pickTranscriptText(entries)
  const language = primaryEntry?.language || primaryEntry?.lang || input.language || ''

  return {
    taskId,
    source: {
      audioUrl: input.audioUrl || '',
      fileName: input.fileName || '',
      format: input.format,
      provider: 'volcengine',
      mode
    },
    transcript: {
      text,
      language,
      durationMs,
      durationSeconds: durationMs === null ? null : Number((durationMs / 1000).toFixed(3)),
      utterances
    },
    provider: {
      resourceId: mode === 'direct' ? config.volcengineFlashResourceId : config.volcengineResourceId,
      statusCode: meta.statusCode,
      message: meta.message,
      logId: meta.logId
    },
    raw: body
  }
}

function assertHttpSuccess(response, meta, body, rawText, phase) {
  if (!response.ok) {
    throw createHttpError(
      response.status === 403 ? 403 : 502,
      response.status === 403 ? 'volcengine_forbidden' : 'volcengine_http_error',
      `Volcengine ${phase} request failed with HTTP ${response.status}`,
      { meta, body, rawText }
    )
  }
}

function assertApiSuccess(meta, body, rawText, phase) {
  if (meta.statusCode !== STATUS_SUCCESS) {
    throw createHttpError(
      502,
      `volcengine_${phase}_failed`,
      meta.message || `Volcengine ${phase} request failed`,
      { meta, body, rawText }
    )
  }
}

export async function submitRecognitionTask(input) {
  requireApiKey()

  const taskId = randomUUID()
  const response = await fetch(config.volcengineAsrSubmitUrl, {
    method: 'POST',
    headers: buildHeaders(config.volcengineResourceId, taskId, { includeSequence: true }),
    body: JSON.stringify({
      user: {
        uid: defaultUid(input)
      },
      audio: {
        url: input.audioUrl,
        format: input.format
      },
      request: buildRequest(input)
    })
  })

  const { body, rawText } = await readResponseBody(response)
  const meta = parseResponseMeta(response.headers)
  assertHttpSuccess(response, meta, body, rawText, 'submit')
  assertApiSuccess(meta, body, rawText, 'submit')

  return { taskId, body, meta }
}

export async function queryRecognitionTask(taskId, submitLogId = '') {
  requireApiKey()

  const response = await fetch(config.volcengineAsrQueryUrl, {
    method: 'POST',
    headers: buildHeaders(config.volcengineResourceId, taskId, {
      includeSequence: true,
      logId: submitLogId
    }),
    body: JSON.stringify({})
  })

  const { body, rawText } = await readResponseBody(response)
  const meta = parseResponseMeta(response.headers)
  assertHttpSuccess(response, meta, body, rawText, 'query')

  return { body, rawText, meta }
}

export async function transcribeByUrl(input) {
  const startedAt = Date.now()
  const submitted = await submitRecognitionTask(input)

  for (;;) {
    const queried = await queryRecognitionTask(submitted.taskId, submitted.meta.logId)

    if (queried.meta.statusCode === STATUS_SUCCESS) {
      return normalizeResult(input, submitted.taskId, queried.body, queried.meta, 'url')
    }

    if (queried.meta.statusCode === 20000003) {
      throw createHttpError(
        502,
        'volcengine_silent_audio',
        'Volcengine reported silent audio; please resubmit with a non-silent file',
        { taskId: submitted.taskId, meta: queried.meta }
      )
    }

    if (!STATUS_PENDING.has(queried.meta.statusCode)) {
      throw createHttpError(
        502,
        'volcengine_query_failed',
        'Volcengine query request failed',
        { meta: queried.meta, body: queried.body }
      )
    }

    if (Date.now() - startedAt >= config.volcengineAsrTimeoutMs) {
      throw createHttpError(
        504,
        'volcengine_query_timeout',
        'Volcengine transcription timed out',
        { taskId: submitted.taskId, meta: queried.meta }
      )
    }

    await delay(config.volcengineAsrPollIntervalMs)
  }
}

export async function transcribeByBuffer(input) {
  requireApiKey()

  const taskId = randomUUID()
  const response = await fetch(config.volcengineAsrRecognizeUrl, {
    method: 'POST',
    headers: buildHeaders(config.volcengineFlashResourceId, taskId, { includeSequence: true }),
    body: JSON.stringify({
      user: {
        uid: defaultUid(input)
      },
      audio: {
        data: input.buffer.toString('base64')
      },
      request: buildRequest(input)
    })
  })

  const { body, rawText } = await readResponseBody(response)
  const meta = parseResponseMeta(response.headers)
  assertHttpSuccess(response, meta, body, rawText, 'recognize')
  assertApiSuccess(meta, body, rawText, 'recognize')

  return normalizeResult(input, taskId, body, meta, 'direct')
}
