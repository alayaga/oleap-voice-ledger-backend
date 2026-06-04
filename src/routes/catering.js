import { callAiWithFallback, buildChatRequest, extractTextFromResponse, parseJsonFromText } from '../services/ai-fallback.js'
import { createCateringOrder, listCateringOrders, getCateringSummary, updateCateringOrderStatus, updateCateringOrderItems } from '../storage/catering-store.js'

function parseItemsForOrder(order) {
  if (!order || !order.items) return []
  return order.items.map((item) => ({
    name: item.name || '',
    quantity: Math.max(1, Number(item.quantity) || 1),
    originalQuantity: Number(item.originalQuantity) || Number(item.quantity) || 1,
    picked: Math.max(0, Number(item.picked) || 0),
    removed: item.removed === true,
    customizations: item.customizations || '',
  }))
}

function createHttpError(statusCode, code, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  error.code = code
  return error
}

async function callAiExtract(transcriptText) {
  const systemPrompt = [
    '你是一个餐饮点餐语音助手，负责从摊主/食堂阿姨的口述文本中提取订单信息。',
    '你必须返回严格 JSON，不要输出 Markdown，不要输出解释文字。',
    '',
    '提取规则：',
    '1. tableInfo: 桌号或顾客标识。可能是"3号桌""打包""门口那个""穿红衣服的""外卖"。如果完全没提到，设为空字符串。',
    '2. items: 数组，每个元素包含：',
    '   - name: 菜品名（如"蛋炒饭""牛肉面""麻辣烫"）',
    '   - quantity: 数量，默认 1',
    '   - customizations: 特殊要求（如"不要香菜""加辣""少盐""去冰""多醋"），没有则为空字符串',
    '3. 数量可能隐含在表述中："两份蛋炒饭"→quantity=2，"蛋炒饭两份"→quantity=2，"蛋炒饭加一瓶可乐"→蛋炒饭×1+可乐×1',
    '4. 同菜名不同口味必须拆成不同行：如"一份麻辣烫加辣，一份麻辣烫不要香菜"→两个 items',
    '5. 同一个菜部分有备注时必须拆行：如"三份牛肉面，一份加辣"→牛肉面×2(customizations="") + 牛肉面×1(customizations="加辣")',
    '6. 识别套餐："宫保鸡丁盖饭套餐"→name="宫保鸡丁盖饭套餐"',
    '',
    '输出 JSON 格式：',
    '{',
    '  "tableInfo": "3号桌",',
    '  "items": [',
    '    {"name": "蛋炒饭", "quantity": 1, "customizations": ""},',
    '    {"name": "牛肉面", "quantity": 1, "customizations": "不要香菜"}',
    '  ]',
    '}',
  ].join('\n')

  const data = await callAiWithFallback(
    buildChatRequest(systemPrompt, transcriptText, 0.1),
  )
  const content = extractTextFromResponse(data)
  const extracted = parseJsonFromText(content)

  return {
    tableInfo: extracted.tableInfo || '',
    items: (Array.isArray(extracted.items) ? extracted.items : []).map((item) => ({
      name: item.name || '未知菜品',
      quantity: Math.max(1, parseInt(String(item.quantity), 10) || 1),
      customizations: item.customizations || '',
    })),
  }
}

async function callAiProcess(transcriptText) {
  const systemPrompt = [
    '你是一个餐饮点餐语音助手。用户可能同时对已有订单进行操作或新增菜品。你必须返回严格 JSON。',
    '',
    '任务1 - 识别已有订单的操作（operations 数组）：',
    '用户说"第一个完成了"→将整单标为完成。用户说"第一个的蛋炒饭完成"→只完成该行一份。',
    '用户说"第一个的牛肉面删除"→删除该行一份。用户说"第一个的蛋炒饭撤销"→撤销该行上一步。',
    '用户说"取消第一单"→取消整单。',
    '订单编号："第一个""第一单""一号""一"都是 1，"第二个"是 2，以此类推。',
    '菜品名必须和实际菜单中的菜名匹配，不要凭空编造。',
    'operations 每一项包含：',
    '  type: "complete_order"|"cancel_order"|"complete_item"|"remove_item"|"undo_item"',
    '  orderIndex: 订单编号（数字 1-based）',
    '  itemName: 菜品名（仅 complete_item/remove_item/undo_item 需要）',
    '如果没有操作，operations 为空数组 []。',
    '',
    '任务2 - 识别新菜品（items 数组）：',
    '格式：{name, quantity, customizations}。',
    '同一个菜部分有备注时必须拆成不同行。',
    '如果没有新菜品，items 为空数组 []。',
    '',
    '输出 JSON 示例：',
    '{',
    '  "operations": [',
    '    {"type": "complete_item", "orderIndex": 1, "itemName": "蛋炒饭"},',
    '    {"type": "cancel_order", "orderIndex": 2}',
    '  ],',
    '  "items": [{"name": "回锅肉", "quantity": 1, "customizations": ""}]',
    '}',
  ].join('\n')

  const data = await callAiWithFallback(
    buildChatRequest(systemPrompt, transcriptText, 0.1),
  )
  const content = extractTextFromResponse(data)
  const parsed = parseJsonFromText(content)

  return {
    operations: Array.isArray(parsed.operations) ? parsed.operations : [],
    newItems: (Array.isArray(parsed.items) ? parsed.items : []).map((item) => ({
      name: item.name || '未知菜品',
      quantity: Math.max(1, parseInt(String(item.quantity), 10) || 1),
      customizations: item.customizations || '',
    })),
    tableInfo: parsed.tableInfo || '',
  }
}

export async function cateringRoutes(app) {
  // Create order from voice transcript
  app.post('/orders', async (request, reply) => {
    const body = request.body || {}
    const transcriptText = (body.transcript_text || '').trim()
    const pickerId = body.pickerId || request.query?.pickerId || 'picker_001'

    if (!transcriptText) {
      return reply.code(400).send({ ok: false, error: 'bad_request', message: 'transcript_text is required' })
    }

    let extracted
    try {
      extracted = await callAiExtract(transcriptText)
    } catch (error) {
      if (error.statusCode) throw error
      request.log.error(error, 'AI extract failed')
      extracted = { tableInfo: '', items: [] }
    }

    if (extracted.items.length === 0) {
      return reply.code(422).send({ ok: false, error: 'no_items', message: '未能从语音中识别出菜品' })
    }

    const order = createCateringOrder({
      pickerId,
      tableInfo: extracted.tableInfo,
      items: extracted.items,
      transcriptText,
    })

    return { ok: true, data: order }
  })

  // Process mixed intent: complete orders + items + new items in one sentence
  app.post('/process', async (request, reply) => {
    const body = request.body || {}
    const transcriptText = (body.transcript_text || '').trim()
    const pickerId = body.pickerId || request.query?.pickerId || 'picker_001'

    if (!transcriptText) {
      return reply.code(400).send({ ok: false, error: 'bad_request', message: 'transcript_text is required' })
    }

    let parsed
    try {
      parsed = await callAiProcess(transcriptText)
    } catch (error) {
      if (error.statusCode) throw error
      request.log.error(error, 'AI process failed')
      parsed = { operations: [], newItems: [] }
    }

    const results = { completed: [], created: null, itemOps: [] }

    // Execute operations
    if (parsed.operations && parsed.operations.length > 0) {
      const activeOrders = listCateringOrders(pickerId, 'active')
      for (const op of parsed.operations) {
        const idx = Number(op.orderIndex) - 1
        if (idx < 0 || idx >= activeOrders.length) continue
        const order = activeOrders[idx]
        const items = parseItemsForOrder(order)

        switch (op.type) {
          case 'complete_order': {
            const updated = updateCateringOrderStatus(order.id, 'completed', pickerId)
            if (updated) results.completed.push({ order: updated, type: 'complete_order' })
            break
          }
          case 'cancel_order': {
            const cancelled = updateCateringOrderStatus(order.id, 'cancelled', pickerId)
            if (cancelled) results.completed.push({ order: cancelled, type: 'cancel_order' })
            break
          }
          case 'complete_item':
          case 'remove_item':
          case 'undo_item': {
            const itemName = (op.itemName || '').trim()
            if (!itemName) break
            let foundIdx = items.findIndex((it) => it.name === itemName)
            if (foundIdx < 0) {
              foundIdx = items.findIndex((it) => it.name.includes(itemName) || itemName.includes(it.name))
            }
            if (foundIdx < 0) break
            const item = items[foundIdx]
            if (op.type === 'complete_item') {
              item.picked = Math.min(item.quantity, (item.picked ?? 0) + 1)
            } else if (op.type === 'remove_item') {
              if (item.quantity > 1) {
                item.quantity -= 1
                if ((item.picked ?? 0) > item.quantity) item.picked = item.quantity
              } else {
                item.removed = true
                item.quantity = 0
              }
            } else if (op.type === 'undo_item') {
              if (item.removed) {
                item.removed = false
                item.quantity = 1
                item.picked = 0
              } else if ((item.picked ?? 0) > 0) {
                item.picked = (item.picked ?? 0) - 1
              } else if (item.quantity < (item.originalQuantity ?? item.quantity)) {
                item.quantity += 1
              }
            }
            const activeOnly = items.filter((it) => !it.removed)
            if (activeOnly.length === 0) {
              updateCateringOrderStatus(order.id, 'cancelled', pickerId)
            } else {
              updateCateringOrderItems(order.id, activeOnly, pickerId)
            }
            results.itemOps.push({ orderId: order.id, itemIndex: foundIdx, type: op.type })
            break
          }
        }
      }
    }

    // Create new orders
    if (parsed.newItems && parsed.newItems.length > 0) {
      results.created = createCateringOrder({
        pickerId,
        tableInfo: parsed.tableInfo || '',
        items: parsed.newItems,
        transcriptText,
      })
    }

    return { ok: true, data: results }
  })

  // List orders
  app.get('/orders', async (request) => {
    const { status, pickerId } = request.query || {}
    const orders = listCateringOrders(pickerId || 'picker_001', status || '')
    return { ok: true, data: orders }
  })

  // Summary
  app.get('/orders/summary', async (request) => {
    const { pickerId } = request.query || {}
    const summary = getCateringSummary(pickerId || 'picker_001')
    return { ok: true, data: summary }
  })

  // Update order status
  app.patch('/orders/:id', async (request, reply) => {
    const { id } = request.params
    const { status, items, pickerId } = request.body || {}
    const pid = pickerId || request.query?.pickerId || 'picker_001'

    if (items) {
      const order = updateCateringOrderItems(id, items, pid)
      if (!order) {
        return reply.code(404).send({ ok: false, error: 'not_found', message: 'order not found' })
      }
      return { ok: true, data: order }
    }

    if (!status) {
      return reply.code(400).send({ ok: false, error: 'bad_request', message: 'status or items is required' })
    }

    const order = updateCateringOrderStatus(id, status, pid)
    if (!order) {
      return reply.code(404).send({ ok: false, error: 'not_found', message: 'order not found' })
    }

    return { ok: true, data: order }
  })
}
