import { randomUUID } from 'node:crypto'
import { getDb } from '../database.js'

const VALID_STATUSES = new Set(['active', 'completed', 'cancelled'])

function mapOrder(row) {
  return {
    id: row.id,
    pickerId: row.picker_id || '',
    tableInfo: row.table_info || '',
    items: parseItems(row.items_json),
    transcriptText: row.transcript_text || '',
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at || null,
  }
}

function parseItems(json) {
  if (!json) return []
  try {
    const items = JSON.parse(json)
    return items.map((item) => ({
      name: item.name || '',
      quantity: Math.max(1, Number(item.quantity) || 1),
      originalQuantity: Math.max(Number(item.originalQuantity) || Number(item.quantity) || 1, Math.max(1, Number(item.quantity) || 1)),
      picked: Math.max(0, Math.min(Number(item.picked) || 0, Math.max(1, Number(item.quantity) || 1))),
      removed: item.removed === true,
      customizations: item.customizations || '',
    }))
  } catch {
    return []
  }
}

function normalizeItems(items) {
  return (Array.isArray(items) ? items : []).map((item) => ({
    name: item.name || '',
    quantity: Math.max(1, Number(item.quantity) || 1),
    originalQuantity: Math.max(Number(item.originalQuantity) || Number(item.quantity) || 1, Math.max(1, Number(item.quantity) || 1)),
    picked: Math.max(0, Math.min(Number(item.picked) || 0, Math.max(1, Number(item.quantity) || 1))),
    removed: item.removed === true,
    customizations: item.customizations || '',
  }))
}

export function createCateringOrder(input = {}) {
  const now = new Date().toISOString()
  const items = normalizeItems(input.items)
  const pickerId = input.pickerId || 'picker_001'
  const order = {
    id: input.id || randomUUID(),
    pickerId,
    tableInfo: (input.tableInfo || '').trim(),
    items,
    transcriptText: input.transcriptText || '',
    status: VALID_STATUSES.has(input.status) ? input.status : 'active',
    createdAt: now,
    completedAt: null,
  }

  getDb()
    .prepare(
      `INSERT INTO catering_orders (id, picker_id, table_info, items_json, transcript_text, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(order.id, pickerId, order.tableInfo, JSON.stringify(items), order.transcriptText, order.status, now)

  return order
}

export function listCateringOrders(pickerId = 'picker_001', statusFilter) {
  let query = 'SELECT * FROM catering_orders WHERE picker_id = ?'
  const params = [pickerId]

  if (statusFilter && VALID_STATUSES.has(statusFilter)) {
    query += ' AND status = ?'
    params.push(statusFilter)
  }

  query += ' ORDER BY created_at DESC'

  return getDb()
    .prepare(query)
    .all(...params)
    .map(mapOrder)
}

export function getCateringSummary(pickerId = 'picker_001') {
  const db = getDb()
  const today = new Date().toISOString().slice(0, 10)
  const all = db
    .prepare("SELECT status FROM catering_orders WHERE picker_id = ? AND created_at >= ? || ''")
    .all(pickerId, today)
    .map((r) => r.status)

  const active = all.filter((s) => s === 'active').length
  const completed = all.filter((s) => s === 'completed').length
  return {
    total: active + completed,
    active,
    completed,
    cancelled: all.filter((s) => s === 'cancelled').length,
  }
}

export function updateCateringOrderItems(id, items, pickerId = 'picker_001') {
  const normalized = normalizeItems(items)
  const allDone = normalized.length > 0 && normalized.every((item) => item.picked >= item.quantity)
  const now = new Date().toISOString()
  const status = allDone ? 'completed' : 'active'
  const completedAt = allDone ? now : null

  const result = getDb()
    .prepare(
      `UPDATE catering_orders SET items_json = ?, status = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND picker_id = ?`,
    )
    .run(JSON.stringify(normalized), status, completedAt, now, id, pickerId)

  if (result.changes === 0) return null

  const row = getDb().prepare('SELECT * FROM catering_orders WHERE id = ? AND picker_id = ?').get(id, pickerId)
  return row ? mapOrder(row) : null
}

export function updateCateringOrderStatus(id, status, pickerId = 'picker_001') {
  if (!VALID_STATUSES.has(status)) return null

  const now = new Date().toISOString()
  const completedAt = status === 'completed' ? now : null

  const result = getDb()
    .prepare(
      `UPDATE catering_orders SET status = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND picker_id = ?`,
    )
    .run(status, completedAt, now, id, pickerId)

  if (result.changes === 0) return null

  const row = getDb().prepare('SELECT * FROM catering_orders WHERE id = ? AND picker_id = ?').get(id, pickerId)
  return row ? mapOrder(row) : null
}

export function resetCateringOrders(pickerId = 'picker_001') {
  const db = getDb()
  const count = db.prepare('SELECT COUNT(*) AS c FROM catering_orders WHERE picker_id = ?').get(pickerId).c
  db.prepare('DELETE FROM catering_orders WHERE picker_id = ?').run(pickerId)
  return { deleted: count }
}
