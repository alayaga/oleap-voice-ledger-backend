function numberFromText(text) {
  const map = {
    零: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10
  }
  const match = text.match(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3})/)
  if (!match) return null
  const raw = match[1]
  if (/^\d/.test(raw)) return Number(raw)
  if (raw.length === 1) return map[raw] ?? null
  if (raw === '十') return 10
  if (raw.startsWith('十')) return 10 + (map[raw.slice(1)] ?? 0)
  if (raw.includes('十')) {
    const [tenRaw, unitRaw] = raw.split('十')
    return (map[tenRaw] ?? 1) * 10 + (unitRaw ? map[unitRaw] ?? 0 : 0)
  }
  return null
}

function quantityFromText(text) {
  const quantityPattern = /(\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3})\s*(?:个|件|包|套|只|卷|双|箱|条|台|公斤|kg)/gi
  const matches = Array.from(text.matchAll(quantityPattern))
  const quantityMatch = matches.find((match) => match.index == null || text[match.index - 1] !== '第')
  return quantityMatch ? numberFromText(quantityMatch[1]) : null
}

function normalizeText(text) {
  return text.replace(/\s+/g, '').toUpperCase()
}

function parseTaskIndex(text) {
  const match = text.match(/(?:任务|第)(\d+|[一二两三四五六七八九十]{1,3})(?:条|个|项)?/)
  return match ? numberFromText(match[1]) : null
}

function matchTask(text, tasks) {
  const indexNumber = parseTaskIndex(text)
  if (indexNumber != null && tasks[indexNumber - 1]) {
    return tasks[indexNumber - 1]
  }

  const normalized = normalizeText(text)
  const scored = tasks
    .map((task) => {
      let score = 0
      if (normalized.includes(`${task.shelfCode}`.toUpperCase())) score += 3
      if (normalized.includes(`${task.boxNo}`.toUpperCase())) score += 3
      if (`${task.shelfLevel}` && normalized.includes(`${task.shelfLevel}`)) score += 1
      if (task.skuName && text.includes(task.skuName)) score += 3
      if (task.taskNo && text.includes(task.taskNo)) score += 4
      return { task, score }
    })
    .sort((a, b) => b.score - a.score)

  return scored[0]?.score > 0 ? scored[0].task : tasks.find((task) => task.status !== 'completed') || tasks[0] || null
}

function intentFromText(text, pickedQty) {
  if (/异常|不对|缺|少|坏|找不到|隐患|驳回|报警/.test(text)) return 'exception_report'
  if (/完成|拿完|拣完|取完|通过|正常|合格|齐备|已拿|已查|记一下/.test(text)) return 'complete_task'
  if (pickedQty != null && /拿了|拣了|取了/.test(text)) return 'partial_complete'
  return 'unknown'
}

function statusFromIntent(intent, task, pickedQty) {
  if (intent === 'exception_report') return 'exception'
  if (intent === 'unknown') return null
  const finalQty = pickedQty ?? task?.expectedQty
  if (task && finalQty != null && finalQty < task.expectedQty) return 'in_progress'
  return 'completed'
}

function confidenceFor(task, intent, text) {
  if (!task || intent === 'unknown') return 0.28

  let confidence = 0.62
  const normalized = normalizeText(text)
  if (normalized.includes(`${task.shelfCode}`.toUpperCase())) confidence += 0.1
  if (normalized.includes(`${task.boxNo}`.toUpperCase())) confidence += 0.1
  if (text.includes(task.skuName)) confidence += 0.1
  if (parseTaskIndex(text) != null) confidence += 0.08
  return Math.min(0.96, Number(confidence.toFixed(2)))
}

function warningList(task, proposedUpdate, confidence) {
  const warnings = []
  if (!task) warnings.push('未能从当前任务列表中明确匹配任务')
  if (confidence < 0.75) warnings.push('置信度较低，需要人工重点核对')
  if (task && proposedUpdate.pickedQty != null && proposedUpdate.pickedQty !== task.expectedQty) {
    warnings.push(`语音数量 ${proposedUpdate.pickedQty} 与应拣数量 ${task.expectedQty} 不一致`)
  }
  return warnings
}

export function createPickDraftFromTranscript(transcriptText, tasks) {
  const text = `${transcriptText || ''}`.trim()
  const task = matchTask(text, tasks)
  const pickedQty = quantityFromText(text) ?? numberFromText(text)
  const intent = intentFromText(text, pickedQty)
  const status = statusFromIntent(intent, task, pickedQty)
  const confidence = confidenceFor(task, intent, text)
  const proposedUpdate = {
    pickedQty: task && intent !== 'unknown' ? pickedQty ?? task.expectedQty : null,
    status,
    remark: intent === 'exception_report'
      ? '语音反馈存在异常，请复核数量或货位'
      : intent === 'unknown'
        ? '无法明确匹配任务，请人工选择或重新录音'
        : status === 'completed'
          ? '语音确认已完成'
          : '语音确认部分完成'
  }

  return {
    matchedTaskId: task?.id || null,
    intent,
    confidence,
    transcriptText: text,
    extracted: {
      taskNo: task?.taskNo || null,
      shelfCode: task?.shelfCode || null,
      shelfLevel: task?.shelfLevel || null,
      boxNo: task?.boxNo || null,
      skuName: task?.skuName || null,
      pickedQty: proposedUpdate.pickedQty,
      status: proposedUpdate.status,
      remark: proposedUpdate.remark
    },
    proposedUpdate,
    warnings: warningList(task, proposedUpdate, confidence),
    needsHumanConfirm: true,
    confirmText: task
      ? `识别为 ${task.shelfCode} 货架 ${task.shelfLevel} 层 ${task.boxNo} 箱的 ${task.skuName}，是否确认写入？`
      : '未能明确识别任务，请重新录音或人工处理。',
    status: 'pending_confirm'
  }
}
