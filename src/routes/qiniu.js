import { config } from '../config.js'
import { generateUploadToken } from '../services/qiniu-token.js'

const ALLOWED_FORMATS = new Set(['wav', 'mp3', 'ogg', 'raw'])

function normalizeFormat(value) {
  const format = `${value || ''}`.trim().toLowerCase()
  return ALLOWED_FORMATS.has(format) ? format : 'wav'
}

export async function qiniuRoutes(app) {
  app.post('/token', async (request) => {
    const { format } = request.body || {}
    const ext = normalizeFormat(format)
    const key = `audio/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`
    const token = generateUploadToken(key)

    return {
      ok: true,
      data: {
        token,
        key,
        domain: config.qiniuDomain,
        uploadUrl: config.qiniuUploadUrl,
        expiresIn: config.qiniuTokenExpiry
      }
    }
  })
}
