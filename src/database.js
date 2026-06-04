import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { config } from './config.js'

export const DEFAULT_PICKER = {
  id: 'picker_001',
  name: '物资拣货员',
  employeeNo: 'PICKER-001',
  role: 'picker'
}

export const DEFAULT_BATCHES = [
  {
    id: 'batch_morning',
    batchNo: 'BATCH-0528-AM',
    name: '上午五金补货波次',
    plannedAt: '2026-05-28T08:30:00.000Z',
    status: 'active'
  },
  {
    id: 'batch_urgent',
    batchNo: 'BATCH-0528-URGENT',
    name: '加急维修物料波次',
    plannedAt: '2026-05-28T10:00:00.000Z',
    status: 'active'
  }
]

export const DEFAULT_SKUS = [
  { skuCode: 'SKU-001', skuName: '苹果汁', spec: '250ml/盒', unit: '盒', barcode: '690000000001' },
  { skuCode: 'SKU-002', skuName: '三文鱼', spec: '500g/盒', unit: '盒', barcode: '690000000002' },
  { skuCode: 'SKU-003', skuName: '冻虾仁', spec: '1kg/袋', unit: '袋', barcode: '690000000003' },
  { skuCode: 'SKU-004', skuName: '牛肉卷', spec: '300g/盒', unit: '盒', barcode: '690000000004' },
  { skuCode: 'SKU-005', skuName: '速冻水饺', spec: '500g/袋', unit: '袋', barcode: '690000000005' },
  { skuCode: 'SKU-006', skuName: '酸奶', spec: '200ml/瓶', unit: '瓶', barcode: '690000000006' },
  { skuCode: 'SKU-007', skuName: '洗衣液', spec: '2L/瓶', unit: '瓶', barcode: '690000000007' },
  { skuCode: 'SKU-008', skuName: '矿泉水', spec: '550ml/瓶', unit: '瓶', barcode: '690000000008' }
]

export const DEFAULT_LOCATIONS = [
  { id: 'loc_a04_2_b17', zoneCode: 'Z-A', aisleCode: 'A04', shelfCode: 'A04', shelfLevel: '2', boxNo: 'B17', skuCode: 'SKU-M6-001', availableQty: 42, reservedQty: 6, safetyStock: 10 },
  { id: 'loc_a04_3_b21', zoneCode: 'Z-A', aisleCode: 'A04', shelfCode: 'A04', shelfLevel: '3', boxNo: 'B21', skuCode: 'SKU-NUT-002', availableQty: 38, reservedQty: 12, safetyStock: 12 },
  { id: 'loc_a05_1_c02', zoneCode: 'Z-A', aisleCode: 'A05', shelfCode: 'A05', shelfLevel: '1', boxNo: 'C02', skuCode: 'SKU-TIE-003', availableQty: 24, reservedQty: 4, safetyStock: 6 },
  { id: 'loc_b12_2_f08', zoneCode: 'Z-B', aisleCode: 'B12', shelfCode: 'B12', shelfLevel: '2', boxNo: 'F08', skuCode: 'SKU-SAW-004', availableQty: 5, reservedQty: 1, safetyStock: 2 },
  { id: 'loc_b02_3_d09', zoneCode: 'Z-B', aisleCode: 'B02', shelfCode: 'B02', shelfLevel: '3', boxNo: 'D09', skuCode: 'SKU-GLOVE-006', availableQty: 30, reservedQty: 8, safetyStock: 10 },
  { id: 'loc_c03_1_a11', zoneCode: 'Z-C', aisleCode: 'C03', shelfCode: 'C03', shelfLevel: '1', boxNo: 'A11', skuCode: 'SKU-TAPE-005', availableQty: 56, reservedQty: 10, safetyStock: 14 },
  { id: 'loc_c07_4_h02', zoneCode: 'Z-C', aisleCode: 'C07', shelfCode: 'C07', shelfLevel: '4', boxNo: 'H02', skuCode: 'SKU-DRILL-007', availableQty: 13, reservedQty: 3, safetyStock: 4 },
  { id: 'loc_d01_2_l05', zoneCode: 'Z-D', aisleCode: 'D01', shelfCode: 'D01', shelfLevel: '2', boxNo: 'L05', skuCode: 'SKU-LABEL-008', availableQty: 45, reservedQty: 5, safetyStock: 8 }
]

export const DEFAULT_PICK_TASKS = [
  {
    id: 'task_1',
    taskNo: 'PICK-0528-01',
    batchNo: 'BATCH-0528-AM',
    priority: 1,
    dueAt: '2026-05-28T11:00:00.000Z',
    zoneCode: 'Z-A',
    aisleCode: 'A04',
    shelfCode: 'A04',
    shelfLevel: '2',
    boxNo: 'B17',
    skuCode: 'SKU-001',
    skuName: '苹果汁',
    expectedQty: 6,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  },
  {
    id: 'task_2',
    taskNo: 'PICK-0528-02',
    batchNo: 'BATCH-0528-AM',
    priority: 2,
    dueAt: '2026-05-28T11:15:00.000Z',
    zoneCode: 'Z-A',
    aisleCode: 'A04',
    shelfCode: 'A04',
    shelfLevel: '3',
    boxNo: 'B21',
    skuCode: 'SKU-002',
    skuName: '三文鱼',
    expectedQty: 12,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  },
  {
    id: 'task_3',
    taskNo: 'PICK-0528-03',
    batchNo: 'BATCH-0528-AM',
    priority: 3,
    dueAt: '2026-05-28T11:30:00.000Z',
    zoneCode: 'Z-A',
    aisleCode: 'A05',
    shelfCode: 'A05',
    shelfLevel: '1',
    boxNo: 'C02',
    skuCode: 'SKU-003',
    skuName: '冻虾仁',
    expectedQty: 4,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  },
  {
    id: 'task_4',
    taskNo: 'PICK-0528-04',
    batchNo: 'BATCH-0528-URGENT',
    priority: 1,
    dueAt: '2026-05-28T10:45:00.000Z',
    zoneCode: 'Z-B',
    aisleCode: 'B12',
    shelfCode: 'B12',
    shelfLevel: '2',
    boxNo: 'F08',
    skuCode: 'SKU-004',
    skuName: '牛肉卷',
    expectedQty: 1,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  },
  {
    id: 'task_5',
    taskNo: 'PICK-0528-05',
    batchNo: 'BATCH-0528-AM',
    priority: 2,
    dueAt: '2026-05-28T11:40:00.000Z',
    zoneCode: 'Z-C',
    aisleCode: 'C03',
    shelfCode: 'C03',
    shelfLevel: '1',
    boxNo: 'A11',
    skuCode: 'SKU-005',
    skuName: '速冻水饺',
    expectedQty: 10,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  },
  {
    id: 'task_6',
    taskNo: 'PICK-0528-06',
    batchNo: 'BATCH-0528-AM',
    priority: 3,
    dueAt: '2026-05-28T11:50:00.000Z',
    zoneCode: 'Z-B',
    aisleCode: 'B02',
    shelfCode: 'B02',
    shelfLevel: '3',
    boxNo: 'D09',
    skuCode: 'SKU-006',
    skuName: '酸奶',
    expectedQty: 8,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  },
  {
    id: 'task_7',
    taskNo: 'PICK-0528-07',
    batchNo: 'BATCH-0528-URGENT',
    priority: 1,
    dueAt: '2026-05-28T10:30:00.000Z',
    zoneCode: 'Z-C',
    aisleCode: 'C07',
    shelfCode: 'C07',
    shelfLevel: '4',
    boxNo: 'H02',
    skuCode: 'SKU-007',
    skuName: '洗衣液',
    expectedQty: 3,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  },
  {
    id: 'task_8',
    taskNo: 'PICK-0528-08',
    batchNo: 'BATCH-0528-AM',
    priority: 4,
    dueAt: '2026-05-28T12:00:00.000Z',
    zoneCode: 'Z-D',
    aisleCode: 'D01',
    shelfCode: 'D01',
    shelfLevel: '2',
    boxNo: 'L05',
    skuCode: 'SKU-008',
    skuName: '矿泉水',
    expectedQty: 5,
    pickedQty: 0,
    status: 'pending',
    remark: '',
    exceptionType: '',
    reviewStatus: 'none'
  }
]

let db

function ensureColumn(database, tableName, columnName, columnSql) {
  const columns = database.prepare(`PRAGMA table_info(${tableName})`).all()
  if (columns.some((column) => column.name === columnName)) {
    return
  }

  database.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnSql}`)
}

function migrate(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      topic TEXT NOT NULL,
      scene TEXT NOT NULL,
      file_path TEXT NOT NULL DEFAULT '',
      uploaded_file_json TEXT,
      result_json TEXT
    );

    CREATE TABLE IF NOT EXISTS pickers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      employee_no TEXT,
      role TEXT NOT NULL DEFAULT 'picker',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pick_tasks (
      id TEXT PRIMARY KEY,
      task_no TEXT NOT NULL,
      picker_id TEXT NOT NULL,
      batch_no TEXT,
      priority INTEGER NOT NULL DEFAULT 3,
      due_at TEXT,
      zone_code TEXT,
      aisle_code TEXT,
      shelf_code TEXT NOT NULL,
      shelf_level TEXT,
      box_no TEXT,
      sku_code TEXT,
      sku_name TEXT NOT NULL,
      expected_qty INTEGER NOT NULL,
      picked_qty INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      exception_type TEXT,
      review_status TEXT NOT NULL DEFAULT 'none',
      reviewed_by TEXT,
      reviewed_at TEXT,
      remark TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (picker_id) REFERENCES pickers(id)
    );

    CREATE TABLE IF NOT EXISTS voice_records (
      id TEXT PRIMARY KEY,
      picker_id TEXT NOT NULL,
      device_id TEXT,
      audio_url TEXT NOT NULL DEFAULT '',
      audio_path TEXT,
      provider TEXT,
      raw_result_json TEXT,
      audio_format TEXT,
      audio_size INTEGER,
      duration_seconds INTEGER,
      transcript_text TEXT,
      asr_confidence REAL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (picker_id) REFERENCES pickers(id)
    );

    CREATE TABLE IF NOT EXISTS ai_drafts (
      id TEXT PRIMARY KEY,
      voice_record_id TEXT,
      picker_id TEXT NOT NULL,
      matched_task_id TEXT,
      intent TEXT,
      transcript_text TEXT NOT NULL DEFAULT '',
      extracted_json TEXT NOT NULL,
      proposed_update_json TEXT NOT NULL,
      warnings_json TEXT NOT NULL DEFAULT '[]',
      model TEXT,
      prompt_version TEXT,
      raw_response_json TEXT,
      validation_errors_json TEXT,
      confidence REAL,
      status TEXT NOT NULL DEFAULT 'pending_confirm',
      confirm_text TEXT,
      created_at TEXT NOT NULL,
      confirmed_at TEXT,
      confirmed_by TEXT,
      FOREIGN KEY (voice_record_id) REFERENCES voice_records(id),
      FOREIGN KEY (picker_id) REFERENCES pickers(id),
      FOREIGN KEY (matched_task_id) REFERENCES pick_tasks(id)
    );

    CREATE TABLE IF NOT EXISTS task_audit_logs (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      operator_id TEXT NOT NULL,
      source TEXT NOT NULL,
      before_json TEXT NOT NULL,
      after_json TEXT NOT NULL,
      voice_record_id TEXT,
      ai_draft_id TEXT,
      transcript_text TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES pick_tasks(id),
      FOREIGN KEY (voice_record_id) REFERENCES voice_records(id),
      FOREIGN KEY (ai_draft_id) REFERENCES ai_drafts(id)
    );

    CREATE TABLE IF NOT EXISTS pick_batches (
      id TEXT PRIMARY KEY,
      batch_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      planned_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sku_items (
      sku_code TEXT PRIMARY KEY,
      sku_name TEXT NOT NULL,
      spec TEXT,
      unit TEXT,
      barcode TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_locations (
      id TEXT PRIMARY KEY,
      zone_code TEXT NOT NULL,
      aisle_code TEXT NOT NULL,
      shelf_code TEXT NOT NULL,
      shelf_level TEXT,
      box_no TEXT,
      sku_code TEXT,
      available_qty INTEGER NOT NULL DEFAULT 0,
      reserved_qty INTEGER NOT NULL DEFAULT 0,
      safety_stock INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (sku_code) REFERENCES sku_items(sku_code)
    );

    CREATE TABLE IF NOT EXISTS exception_reviews (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      operator_id TEXT NOT NULL,
      review_status TEXT NOT NULL,
      exception_type TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (task_id) REFERENCES pick_tasks(id)
    );

    CREATE TABLE IF NOT EXISTS catering_orders (
      id TEXT PRIMARY KEY,
      table_info TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      transcript_text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pick_tasks_picker_id ON pick_tasks(picker_id);
    CREATE INDEX IF NOT EXISTS idx_voice_records_picker_id ON voice_records(picker_id);
    CREATE INDEX IF NOT EXISTS idx_ai_drafts_picker_id ON ai_drafts(picker_id);
    CREATE INDEX IF NOT EXISTS idx_task_audit_logs_task_id ON task_audit_logs(task_id);
    CREATE INDEX IF NOT EXISTS idx_exception_reviews_task_id ON exception_reviews(task_id);
  `)

  ensureColumn(database, 'ai_drafts', 'warnings_json', "TEXT NOT NULL DEFAULT '[]'")
  ensureColumn(database, 'ai_drafts', 'model', 'TEXT')
  ensureColumn(database, 'catering_orders', 'picker_id', "TEXT NOT NULL DEFAULT 'picker_001'")

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_catering_orders_picker_id ON catering_orders(picker_id);
  `)
  ensureColumn(database, 'ai_drafts', 'prompt_version', 'TEXT')
  ensureColumn(database, 'ai_drafts', 'raw_response_json', 'TEXT')
  ensureColumn(database, 'ai_drafts', 'validation_errors_json', 'TEXT')
  ensureColumn(database, 'pick_tasks', 'batch_no', 'TEXT')
  ensureColumn(database, 'pick_tasks', 'priority', 'INTEGER NOT NULL DEFAULT 3')
  ensureColumn(database, 'pick_tasks', 'due_at', 'TEXT')
  ensureColumn(database, 'pick_tasks', 'zone_code', 'TEXT')
  ensureColumn(database, 'pick_tasks', 'aisle_code', 'TEXT')
  ensureColumn(database, 'pick_tasks', 'exception_type', 'TEXT')
  ensureColumn(database, 'pick_tasks', 'review_status', "TEXT NOT NULL DEFAULT 'none'")
  ensureColumn(database, 'pick_tasks', 'reviewed_by', 'TEXT')
  ensureColumn(database, 'pick_tasks', 'reviewed_at', 'TEXT')
  ensureColumn(database, 'voice_records', 'provider', 'TEXT')
  ensureColumn(database, 'voice_records', 'raw_result_json', 'TEXT')
  ensureColumn(database, 'voice_records', 'audio_format', 'TEXT')
  ensureColumn(database, 'voice_records', 'audio_size', 'INTEGER')
  ensureColumn(database, 'inventory_locations', 'available_qty', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(database, 'inventory_locations', 'reserved_qty', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(database, 'inventory_locations', 'safety_stock', 'INTEGER NOT NULL DEFAULT 0')

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_pick_tasks_status ON pick_tasks(status);
    CREATE INDEX IF NOT EXISTS idx_pick_tasks_batch_no ON pick_tasks(batch_no);
  `)
}

function seed(database) {
  const now = new Date().toISOString()
  database.prepare(`
    INSERT OR IGNORE INTO pickers (id, name, employee_no, role, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(DEFAULT_PICKER.id, DEFAULT_PICKER.name, DEFAULT_PICKER.employeeNo, DEFAULT_PICKER.role, now, now)

  const seedMasterData = database.transaction(() => {
    const insertBatch = database.prepare(`
      INSERT OR IGNORE INTO pick_batches (id, batch_no, name, planned_at, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    for (const batch of DEFAULT_BATCHES) {
      insertBatch.run(batch.id, batch.batchNo, batch.name, batch.plannedAt, batch.status, now, now)
    }

    const insertSku = database.prepare(`
      INSERT OR IGNORE INTO sku_items (sku_code, sku_name, spec, unit, barcode, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    for (const sku of DEFAULT_SKUS) {
      insertSku.run(sku.skuCode, sku.skuName, sku.spec, sku.unit, sku.barcode, now, now)
    }

    const insertLocation = database.prepare(`
      INSERT OR IGNORE INTO inventory_locations (
        id, zone_code, aisle_code, shelf_code, shelf_level, box_no, sku_code,
        available_qty, reserved_qty, safety_stock, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const backfillLocationQty = database.prepare(`
      UPDATE inventory_locations
      SET available_qty = ?, reserved_qty = ?, safety_stock = ?, updated_at = ?
      WHERE id = ? AND available_qty = 0 AND reserved_qty = 0 AND safety_stock = 0
    `)
    for (const location of DEFAULT_LOCATIONS) {
      insertLocation.run(
        location.id,
        location.zoneCode,
        location.aisleCode,
        location.shelfCode,
        location.shelfLevel,
        location.boxNo,
        location.skuCode,
        location.availableQty,
        location.reservedQty,
        location.safetyStock,
        now,
        now
      )
      backfillLocationQty.run(location.availableQty, location.reservedQty, location.safetyStock, now, location.id)
    }

    const insertSetting = database.prepare(`
      INSERT OR IGNORE INTO app_settings (key, value, updated_at)
      VALUES (?, ?, ?)
    `)
    insertSetting.run('defaultPickerId', DEFAULT_PICKER.id, now)
    insertSetting.run('defaultAsrProvider', 'qwen', now)
    insertSetting.run('demoMode', '1', now)
  })
  seedMasterData()

  const taskCount = database.prepare('SELECT COUNT(*) AS count FROM pick_tasks').get().count
  if (taskCount > 0) {
    return
  }

  const insertTask = database.prepare(`
    INSERT INTO pick_tasks (
      id, task_no, picker_id, batch_no, priority, due_at, zone_code, aisle_code,
      shelf_code, shelf_level, box_no, sku_code, sku_name, expected_qty, picked_qty,
      status, exception_type, review_status, remark, version, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `)

  const insertAll = database.transaction(() => {
    for (const task of DEFAULT_PICK_TASKS) {
      insertTask.run(
        task.id,
        task.taskNo,
        DEFAULT_PICKER.id,
        task.batchNo,
        task.priority,
        task.dueAt,
        task.zoneCode,
        task.aisleCode,
        task.shelfCode,
        task.shelfLevel,
        task.boxNo,
        task.skuCode,
        task.skuName,
        task.expectedQty,
        task.pickedQty,
        task.status,
        task.exceptionType,
        task.reviewStatus,
        task.remark,
        now,
        now
      )
    }
  })

  insertAll()
}

export function getDb() {
  if (!db) {
    fs.mkdirSync(path.dirname(config.sqliteFile), { recursive: true })
    db = new Database(config.sqliteFile)
    db.pragma('foreign_keys = ON')
    db.pragma('journal_mode = WAL')
    migrate(db)
    seed(db)
  }

  return db
}

export function initializeDatabase() {
  return getDb()
}
