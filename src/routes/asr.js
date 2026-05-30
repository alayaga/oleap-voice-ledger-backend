import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { config } from '../config.js'
import { addRecord } from '../storage/record-store.js'
import { createVoiceRecord } from '../storage/pick-store.js'
import { generatePrivateUrl, uploadBufferToQiniu } from '../services/qiniu-token.js'
import { transcribeQwenByBuffer, transcribeQwenByUrl } from '../services/qwen-asr.js'
import { transcribeByBuffer as transcribeVolcengineByBuffer, transcribeByUrl as transcribeVolcengineByUrl } from '../services/volcengine-asr.js'

const ALLOWED_FORMATS = new Set(['wav', 'mp3', 'ogg', 'raw'])
const ALLOWED_PROVIDERS = new Set(['qwen', 'volcengine'])
const DEFAULT_PROVIDER = 'qwen'
const ASR_TOPIC = '语音转文字'

function createBadRequest(message, code) {
  const error = new Error(message)
  error.statusCode = 400
  error.code = code
  return error
}

function isHttpUrl(value) {
  try {
    const url = new URL(`${value || ''}`)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function normalizeFormat(value, fallback = '') {
  const format = `${value || fallback || ''}`.trim().toLowerCase()
  if (!format) {
    throw createBadRequest('format is required', 'audio_format_required')
  }

  if (!ALLOWED_FORMATS.has(format)) {
    throw createBadRequest('format must be one of wav, mp3, ogg, raw', 'audio_format_invalid')
  }

  return format
}

function normalizeProvider(value) {
  const provider = `${value || DEFAULT_PROVIDER}`.trim().toLowerCase()
  if (!ALLOWED_PROVIDERS.has(provider)) {
    throw createBadRequest('provider must be one of qwen, volcengine', 'asr_provider_invalid')
  }

  return provider
}

function formatFromFilename(filename) {
  const ext = path.extname(`${filename || ''}`).replace(/^\./, '').toLowerCase()
  return ALLOWED_FORMATS.has(ext) ? ext : ''
}

function detectAudioFormat(buffer) {
  if (buffer.length >= 12 && buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WAVE') {
    return 'wav'
  }

  if (buffer.length >= 3 && buffer.slice(0, 3).toString('ascii') === 'ID3') {
    return 'mp3'
  }

  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
    return 'mp3'
  }

  if (buffer.length >= 4 && buffer.slice(0, 4).toString('ascii') === 'OggS') {
    return 'ogg'
  }

  if (buffer.length >= 12 && buffer.slice(4, 8).toString('ascii') === 'ftyp') {
    return 'm4a'
  }

  if (buffer.length >= 6 && buffer.slice(0, 6).toString('ascii') === '#!AMR\n') {
    return 'amr'
  }

  return ''
}

function execFileAsync(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }

      resolve({ stdout, stderr })
    })
  })
}

function assertSupportedAudio(buffer, requestedFormat) {
  const detectedFormat = detectAudioFormat(buffer)
  if (!detectedFormat) {
    return requestedFormat
  }

  if (!ALLOWED_FORMATS.has(detectedFormat)) {
    throw createBadRequest(
      `当前录音实际格式是 ${detectedFormat}，ASR 仅支持 wav、mp3、ogg、raw。请改用 WAV 录音。`,
      'audio_format_unsupported'
    )
  }

  return detectedFormat
}

async function prepareAudioForAsr(uploadedFile, buffer, requestedFormat) {
  const detectedFormat = detectAudioFormat(buffer)
  const sourceFormat = detectedFormat || requestedFormat

  const outputFileName = `${Date.now()}-${randomUUID()}.wav`
  const outputPath = path.join(config.uploadDir, outputFileName)

  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    uploadedFile.path,
    '-ac',
    '1',
    '-ar',
    '16000',
    '-acodec',
    'pcm_s16le',
    '-f',
    'wav',
    outputPath
  ])

  return {
    buffer: await fs.readFile(outputPath),
    format: 'wav',
    convertedFile: {
      originalFormat: sourceFormat || 'unknown',
      fileName: outputFileName,
      path: outputPath,
      format: 'wav'
    }
  }
}

function normalizeUrlInput(body = {}) {
  const audioUrl = `${body.audioUrl || ''}`.trim()
  if (!audioUrl) {
    throw createBadRequest('audioUrl is required', 'audio_url_required')
  }

  if (!isHttpUrl(audioUrl)) {
    throw createBadRequest('audioUrl must be an http or https URL', 'audio_url_invalid')
  }

  return {
    audioUrl,
    format: normalizeFormat(body.format),
    provider: normalizeProvider(body.provider),
    language: `${body.language || ''}`.trim() || undefined,
    contextText: `${body.contextText || ''}`.trim() || undefined,
    uid: `${body.uid || ''}`.trim() || undefined
  }
}

function transcribeByProviderUrl(provider, input) {
  if (provider === 'volcengine') {
    return transcribeVolcengineByUrl(input)
  }

  return transcribeQwenByUrl(input)
}

function transcribeByProviderBuffer(provider, input) {
  if (provider === 'volcengine') {
    return transcribeVolcengineByBuffer(input)
  }

  return transcribeQwenByBuffer(input)
}

function qiniuKeyFromUrl(audioUrl) {
  const domain = config.qiniuDomain.replace(/\/$/, '')
  if (!domain || !audioUrl.startsWith(`${domain}/`)) {
    return ''
  }

  return decodeURIComponent(audioUrl.slice(domain.length + 1))
}

async function makePublicOrSignedAudioUrl(audioUrl) {
  const key = qiniuKeyFromUrl(audioUrl)
  return key ? generatePrivateUrl(key) : audioUrl
}

async function readAudioPart(request) {
  const part = await request.file()
  if (!part) {
    throw createBadRequest('请使用字段名 audio 上传文件', 'audio_file_missing')
  }

  if (part.fieldname !== 'audio') {
    throw createBadRequest('上传字段名必须是 audio', 'audio_field_invalid')
  }

  const fields = {}
  for (const [key, value] of Object.entries(part.fields || {})) {
    fields[key] = value?.value ?? value
  }

  const buffer = await part.toBuffer()
  if (buffer.length > config.directAsrMaxFileSizeBytes) {
    throw createBadRequest(
      `音频文件过大，直接识别最大支持 ${Math.round(config.directAsrMaxFileSizeBytes / 1024 / 1024)}MB`,
      'audio_file_too_large'
    )
  }

  return { part, fields, buffer }
}

async function saveUploadedAudio(part, buffer) {
  const ext = path.extname(part.filename || '').toLowerCase() || '.bin'
  const fileName = `${Date.now()}-${randomUUID()}${ext}`
  const filePath = path.join(config.uploadDir, fileName)
  await fs.writeFile(filePath, buffer)

  return {
    originalName: part.filename,
    fileName,
    mimetype: part.mimetype,
    size: buffer.length,
    path: filePath
  }
}

async function saveAsrRecord({ scene, filePath = '', uploadedFile = null, result }) {
  const record = await addRecord({
    topic: ASR_TOPIC,
    scene: scene || 'asr',
    filePath,
    uploadedFile,
    result
  })

  return {
    ...result,
    recordId: record.id
  }
}

function saveVoiceRecordFromAsr({ pickerId, audioUrl = '', audioPath = '', result, uploadedFile = null }) {
  return createVoiceRecord({
    pickerId,
    audioUrl,
    audioPath,
    provider: result?.source?.provider || result?.provider?.model || '',
    rawResult: result?.provider || null,
    audioFormat: result?.source?.format || '',
    audioSize: uploadedFile?.size,
    durationSeconds: result?.transcript?.durationSeconds,
    transcriptText: result?.transcript?.text || '',
    asrConfidence: result?.transcript?.confidence
  })
}

export async function asrRoutes(app) {
  app.post('/transcribe', async (request) => {
    const input = normalizeUrlInput(request.body || {})
    const audioUrlForAsr = await makePublicOrSignedAudioUrl(input.audioUrl)
    const result = await transcribeByProviderUrl(input.provider, {
      ...input,
      audioUrl: audioUrlForAsr
    })

    const responseData = await saveAsrRecord({
      scene: 'asr-url',
      result: {
        ...result,
        source: {
          ...result.source,
          originalAudioUrl: input.audioUrl
        }
      }
    })
    const voiceRecord = saveVoiceRecordFromAsr({
      pickerId: input.uid,
      audioUrl: input.audioUrl,
      result
    })

    return {
      ok: true,
      data: {
        ...responseData,
        voiceRecordId: voiceRecord.id
      }
    }
  })

  app.post('/upload', async (request) => {
    const { part, fields, buffer } = await readAudioPart(request)
    const uploadedFile = await saveUploadedAudio(part, buffer)
    const prepared = await prepareAudioForAsr(
      uploadedFile,
      buffer,
      normalizeFormat(fields.format, formatFromFilename(part.filename))
    )
    const asrInput = {
      format: prepared.format,
      fileName: part.filename,
      provider: normalizeProvider(fields.provider),
      language: `${fields.language || ''}`.trim() || undefined,
      contextText: `${fields.contextText || ''}`.trim() || undefined,
      uid: `${fields.uid || ''}`.trim() || undefined
    }
    let result
    let convertedUpload = null

    try {
      result = await transcribeByProviderBuffer(asrInput.provider, {
        ...asrInput,
        buffer: prepared.buffer
      })
    } catch (error) {
      const key = `audio/converted/${Date.now()}-${randomUUID()}.wav`
      convertedUpload = await uploadBufferToQiniu(prepared.buffer, key, 'audio/wav')
      const audioUrlForAsr = await makePublicOrSignedAudioUrl(convertedUpload.url)
      result = await transcribeByProviderUrl(asrInput.provider, {
        ...asrInput,
        audioUrl: audioUrlForAsr,
        format: 'wav'
      })
    }

    const responseData = await saveAsrRecord({
      scene: 'asr-direct-upload',
      filePath: uploadedFile.path,
      uploadedFile: {
        ...uploadedFile,
        convertedFile: prepared.convertedFile,
        convertedUpload
      },
      result: {
        ...result,
        source: {
          ...result.source,
          originalFormat: prepared.convertedFile?.originalFormat || prepared.format,
          convertedFormat: prepared.convertedFile?.format || ''
        }
      }
    })
    const voiceRecord = saveVoiceRecordFromAsr({
      pickerId: asrInput.uid,
      audioUrl: convertedUpload?.url || '',
      audioPath: uploadedFile.path,
      uploadedFile,
      result
    })

    return {
      ok: true,
      data: {
        ...responseData,
        voiceRecordId: voiceRecord.id
      }
    }
  })
}
