import { randomUUID } from 'node:crypto'
import { getDb } from '../database.js'

function parseJson(value, fallback = null) {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function mapRecord(row) {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    topic: row.topic,
    scene: row.scene,
    filePath: row.file_path,
    uploadedFile: parseJson(row.uploaded_file_json, null),
    result: parseJson(row.result_json, null)
  }
}

export async function listRecords() {
  const rows = getDb().prepare('SELECT * FROM records ORDER BY created_at DESC').all()
  return rows.map(mapRecord)
}

export async function getRecord(id) {
  const row = getDb().prepare('SELECT * FROM records WHERE id = ?').get(id)
  return row ? mapRecord(row) : null
}

export async function addRecord(input) {
  const now = new Date().toISOString()
  const record = {
    id: randomUUID(),
    createdAt: now,
    updatedAt: now,
    topic: input.topic || '未命名项目',
    scene: input.scene || 'classroom',
    filePath: input.filePath || '',
    uploadedFile: input.uploadedFile || null,
    result: input.result || null
  }
  getDb().prepare(`
    INSERT INTO records (
      id, created_at, updated_at, topic, scene, file_path, uploaded_file_json, result_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    record.id,
    record.createdAt,
    record.updatedAt,
    record.topic,
    record.scene,
    record.filePath,
    record.uploadedFile ? JSON.stringify(record.uploadedFile) : null,
    record.result ? JSON.stringify(record.result) : null
  )
  return record
}

export async function clearRecords() {
  getDb().prepare('DELETE FROM records').run()
  return []
}
