import qiniu from 'qiniu'
import { config } from '../config.js'

function createConfigError(code, message) {
  const error = new Error(message)
  error.statusCode = 500
  error.code = code
  return error
}

function getMac() {
  if (!config.qiniuAccessKey || !config.qiniuSecretKey) {
    throw createConfigError(
      'qiniu_credentials_missing',
      'QINIU_ACCESS_KEY or QINIU_SECRET_KEY is not configured'
    )
  }

  return new qiniu.auth.digest.Mac(config.qiniuAccessKey, config.qiniuSecretKey)
}

export function generateUploadToken(key) {
  if (!config.qiniuBucket) {
    throw createConfigError('qiniu_bucket_missing', 'QINIU_BUCKET is not configured')
  }

  const mac = getMac()
  const putPolicy = new qiniu.rs.PutPolicy({
    scope: key ? `${config.qiniuBucket}:${key}` : config.qiniuBucket,
    expires: config.qiniuTokenExpiry
  })

  return putPolicy.uploadToken(mac)
}

export function generatePrivateUrl(key) {
  if (!config.qiniuDomain) {
    throw createConfigError('qiniu_domain_missing', 'QINIU_DOMAIN is not configured')
  }

  const mac = getMac()
  const bucketManager = new qiniu.rs.BucketManager(mac, new qiniu.conf.Config())
  const domain = config.qiniuDomain.replace(/\/$/, '')
  const deadline = Math.floor(Date.now() / 1000) + 3600

  return bucketManager.privateDownloadUrl(domain, key, deadline)
}

export async function uploadBufferToQiniu(buffer, key, contentType = 'application/octet-stream') {
  if (!config.qiniuDomain) {
    throw createConfigError('qiniu_domain_missing', 'QINIU_DOMAIN is not configured')
  }

  const token = generateUploadToken(key)
  const formData = new FormData()
  formData.append('token', token)
  formData.append('key', key)
  formData.append('file', new Blob([buffer], { type: contentType }), key)

  const response = await fetch(config.qiniuUploadUrl, {
    method: 'POST',
    body: formData
  })

  const text = await response.text()
  let body = {}
  if (text.trim()) {
    try {
      body = JSON.parse(text)
    } catch {
      body = { raw: text }
    }
  }

  if (!response.ok) {
    const error = new Error(body.error || `Qiniu upload failed with HTTP ${response.status}`)
    error.statusCode = 502
    error.code = 'qiniu_upload_failed'
    error.details = body
    throw error
  }

  const uploadedKey = body.key || key
  return {
    key: uploadedKey,
    url: `${config.qiniuDomain.replace(/\/$/, '')}/${uploadedKey}`,
    hash: body.hash || ''
  }
}
