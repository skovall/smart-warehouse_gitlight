import logging, uuid, os, sqlite3, csv, secrets, hmac, re, time, threading
from datetime import datetime, timezone
from contextlib import contextmanager
from fastapi import FastAPI, HTTPException, Header, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, StrictInt
from pathlib import Path
DB = os.getenv('WAREHOUSE_DB', str(Path(__file__).with_name('warehouse_v2.db')))
app = FastAPI(title='Smart Warehouse')
TOKEN_PATH = Path(__file__).with_name('.operator-token')

def operator_token():
    # Local desktop shares this secret with the server; mobile never receives it.
    configured = os.getenv('WAREHOUSE_OPERATOR_TOKEN')
    if configured:
        return configured
    if not TOKEN_PATH.exists():
        try:
            with os.fdopen(os.open(TOKEN_PATH, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
                f.write(secrets.token_hex(32))
        except FileExistsError:
            pass
    return TOKEN_PATH.read_text(encoding='ascii').strip()

def require_operator(x_operator_token: str = Header(default='')):
    expected = operator_token()
    if not expected or not hmac.compare_digest(x_operator_token.encode(), expected.encode()):
        raise HTTPException(403, 'Только оператор может отменять задания и принимать решения')

def corrected_ean(code):
    if not code or len(code) != 13 or not code.isascii() or not code.isdigit():
        return code
    return code[:12] + str((-sum(int(n) * (1 if i % 2 == 0 else 3) for i,n in enumerate(code[:12]))) % 10)

def address_key(address):
    # A-1-2 precedes A-1-10, consistently across API and both clients.
    return tuple((1, int(part)) if part.isdigit() else (0, part)
                 for part in re.split(r'(\d+)', address.upper()))

app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['*'], allow_headers=['*'])

_db_lock = threading.RLock()

@contextmanager
def db():
    with _db_lock:
        with _db_unlocked() as c:
            yield c

@contextmanager
def _db_unlocked():
    c = sqlite3.connect(DB, timeout=15)
    c.row_factory = sqlite3.Row
    c.execute('PRAGMA foreign_keys=ON')
    try:
        yield c
        c.commit()
    except Exception:
        c.rollback()
        raise
    finally:
        c.close()

def now():
    return datetime.now(timezone.utc).isoformat()

# Создание таблиц и загрузка исходного набора данных.
def init():
    with db() as c:
        c.executescript("CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT,code TEXT UNIQUE);\n        CREATE TABLE IF NOT EXISTS cells(address TEXT PRIMARY KEY,capacity INTEGER NOT NULL);\n        CREATE TABLE IF NOT EXISTS stocks(address TEXT REFERENCES cells(address),product_id INTEGER REFERENCES products(id),qty INTEGER CHECK(qty>=0),PRIMARY KEY(address,product_id));\n        CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,kind TEXT,product_id INTEGER REFERENCES products(id),source TEXT REFERENCES cells(address),target TEXT REFERENCES cells(address),qty INTEGER,status TEXT DEFAULT 'pending',actual INTEGER,created TEXT,completed TEXT);\n        CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY,task_id INTEGER UNIQUE REFERENCES tasks(id),kind TEXT,product_id INTEGER,source TEXT,target TEXT,qty INTEGER,time TEXT);")
        # Старые базы сохраняются: восстанавливаем даты только из реального журнала.
        if 'updated_at' not in {r['name'] for r in c.execute('PRAGMA table_info(stocks)')}:
            c.execute('ALTER TABLE stocks ADD COLUMN updated_at TEXT')
            c.execute('''UPDATE stocks SET updated_at=(SELECT MAX(j.time) FROM journal j
                         WHERE j.product_id=stocks.product_id
                         AND (j.source=stocks.address OR j.target=stocks.address))''')
        task_columns = {r['name'] for r in c.execute('PRAGMA table_info(tasks)')}
        for column in ('cancel_requested_at', 'cancel_reason', 'cancel_decision', 'cancel_decided_at'):
            if column not in task_columns:
                c.execute('ALTER TABLE tasks ADD COLUMN ' + column + ' TEXT')
        # Preserve quantities and journal; classify historical short completions.
        c.execute("UPDATE tasks SET status='partial' WHERE status='done' AND actual>0 AND actual<qty")
        if not c.execute('SELECT 1 FROM products').fetchone():
            folder = Path(os.getenv(
                'WAREHOUSE_DATA_DIR',
                str(Path(__file__).resolve().parents[1] / 'data')
            ))

            def read(name):
                with (folder / name).open(encoding='utf-8-sig', newline='') as f:
                    return list(csv.DictReader(f))
            products = read('products.csv')
            ids = {p['product_id']: i for i, p in enumerate(products, 1)}
            c.executemany('INSERT INTO products VALUES(?,?,?)', [(ids[p['product_id']], p['product_name'], p['barcode']) for p in products])
            c.executemany('INSERT INTO cells VALUES(?,?)', [(r['location_id'], int(r['capacity_units'])) for r in read('locations.csv')])
            for r in read('inventory_initial.csv'):
                c.execute('INSERT INTO stocks(address,product_id,qty) VALUES(?,?,?) ON CONFLICT(address,product_id) DO UPDATE SET qty=qty+excluded.qty', (r['location_id'], ids[r['product_id']], int(r['quantity'])))
init()
operator_token()

def rows(c, q, args=()):
    return [dict(r) for r in c.execute(q, args)]

def fail(msg):
    raise HTTPException(400, msg)

def qty(c, a, p):
    r = c.execute('SELECT qty FROM stocks WHERE address=? AND product_id=?', (a, p)).fetchone()
    return r[0] if r else 0

def used(c, a):
    return c.execute('SELECT COALESCE(SUM(qty),0) FROM stocks WHERE address=?', (a,)).fetchone()[0]

# Diagnostic activity is kept in memory, never in the warehouse database.
_mobile_lock = threading.Lock()
_mobile_last = None

@app.post('/health/mobile')
def mobile_heartbeat():
    global _mobile_last
    with _mobile_lock:
        _mobile_last = time.monotonic()
    return {'ok': True}

@app.get('/health', dependencies=[Depends(require_operator)])
def health():
    database_ok = False
    try:
        # Read-only connection: never create a missing database during diagnosis.
        with _health_db() as c:
            for table in ('products', 'cells', 'stocks', 'tasks', 'journal'):
                c.execute('SELECT 1 FROM ' + table + ' LIMIT 1').fetchone()
        database_ok = True
    except (sqlite3.Error, OSError):
        pass
    with _mobile_lock:
        age = None if _mobile_last is None else round(time.monotonic() - _mobile_last, 1)
    return {'server': True, 'database': database_ok, 'mobile_age': age}

@contextmanager
def _health_db():
    c = sqlite3.connect(Path(DB).resolve().as_uri() + '?mode=ro', uri=True, timeout=0.5)
    try:
        yield c
    finally:
        c.close()

@app.get('/state')
def state():
    with db() as c:
        c.execute('BEGIN')
        products=rows(c, 'SELECT * FROM products')
        for p in products:
            p['scan_code'] = corrected_ean(p['code'])
        tasks=rows(c, 'SELECT t.*,p.name,p.code FROM tasks t JOIN products p ON p.id=t.product_id ORDER BY t.id DESC')
        for t in tasks:
            t['scan_code'] = corrected_ean(t['code'])
        return dict(products=products, cells=sorted(rows(c, 'SELECT * FROM cells'), key=lambda r: address_key(r['address'])), stocks=rows(c, 'SELECT * FROM stocks WHERE qty>0'), tasks=tasks, journal=rows(c, 'SELECT j.*,p.name FROM journal j JOIN products p ON p.id=j.product_id ORDER BY j.id DESC'))

@app.get('/cells/{address}')
def cell(address: str):
    with db() as c:
        if not c.execute('SELECT 1 FROM cells WHERE address=?', (address,)).fetchone():
            fail('Ячейка не найдена')
        return dict(address=address, items=rows(c, 'SELECT p.name,s.qty,s.updated_at,s.address FROM stocks s JOIN products p ON p.id=s.product_id WHERE s.address=? AND s.qty>0 ORDER BY p.name', (address,)))

@app.get('/recommend/{product_id}')
def recommend(product_id: int, quantity: int=1):
    with db() as c:
        if quantity <= 0:
            fail('Количество должно быть положительным')
        candidates = []
        for r in c.execute('SELECT * FROM cells'):
            reserved = c.execute("SELECT COALESCE(SUM(qty),0) FROM tasks WHERE target=? AND status IN ('pending','cancel_requested')", (r['address'],)).fetchone()[0]
            candidates.append(dict(address=r['address'], free=r['capacity'] - used(c, r['address']) - reserved, same=qty(c, r['address'], product_id) > 0))
        return sorted([r for r in candidates if r['free'] >= quantity], key=lambda r: (not r['same'], r['free'], address_key(r['address'])))

class Task(BaseModel):
    kind: str
    product_id: int
    source: str | None = None
    target: str | None = None
    qty: StrictInt

@app.post('/tasks')
# Проверка остатков и свободного места перед выдачей задания.
def create(t: Task):
    if t.kind not in ('place', 'move', 'pick') or t.qty <= 0:
        fail('Некорректная операция или количество')
    if t.kind == 'place' and (t.source or not t.target) or (t.kind == 'pick' and (not t.source or t.target)) or (t.kind == 'move' and (not t.source or not t.target or t.source == t.target)):
        fail('Проверьте адреса')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        if not c.execute('SELECT 1 FROM products WHERE id=?', (t.product_id,)).fetchone():
            fail('Товар не найден')
        for a in (t.source, t.target):
            if a and (not c.execute('SELECT 1 FROM cells WHERE address=?', (a,)).fetchone()):
                fail('Ячейка не найдена')
        if t.source:
            reserved = c.execute("SELECT COALESCE(SUM(qty),0) FROM tasks WHERE source=? AND product_id=? AND status IN ('pending','cancel_requested')", (t.source, t.product_id)).fetchone()[0]
            available = max(0, qty(c, t.source, t.product_id) - reserved)
            if t.qty > available:
                fail(f'Недостаточно товара. Доступно: {available} шт.')
        if t.target:
            capacity = c.execute('SELECT capacity FROM cells WHERE address=?', (t.target,)).fetchone()[0]
            reserved = c.execute("SELECT COALESCE(SUM(qty),0) FROM tasks WHERE target=? AND status IN ('pending','cancel_requested')", (t.target,)).fetchone()[0]
            free = max(0, capacity - used(c, t.target) - reserved)
            if t.qty > free:
                fail(f'Недостаточно места. Свободно: {free} шт.')
        # Не создаём одинаковое ожидающее задание повторно.
        duplicate = c.execute("SELECT id FROM tasks WHERE status IN ('pending','cancel_requested') AND kind=? AND product_id=? AND source IS ? AND target IS ? AND qty=?", (t.kind,t.product_id,t.source,t.target,t.qty)).fetchone()
        if duplicate:
            fail('Такое задание уже ожидает выполнения')
        id = c.execute('INSERT INTO tasks(kind,product_id,source,target,qty,created) VALUES(?,?,?,?,?,?)', (t.kind, t.product_id, t.source, t.target, t.qty, now())).lastrowid
        return {'id': id}

@app.get('/tasks/{id}')
def task_detail(id: int):
    with db() as c:
        c.execute('BEGIN')
        t = c.execute('SELECT t.*,p.name,p.code FROM tasks t JOIN products p ON p.id=t.product_id WHERE t.id=?', (id,)).fetchone()
        if not t:
            raise HTTPException(404, 'Задание не найдено')
        result = dict(t)
        result['scan_code'] = corrected_ean(result['code'])
        if result['status'] in ('done', 'partial'):
            result['cells'] = completion_cells(c, result)
        return result

def completion_cells(c, task):
    addresses = sorted({a for a in (task['source'], task['target']) if a}, key=address_key)
    return [dict(address=a, product_qty=qty(c, a, task['product_id']), items=rows(c,
        '''SELECT p.id AS product_id,p.name,s.qty FROM stocks s
           JOIN products p ON p.id=s.product_id WHERE s.address=? AND s.qty>0 ORDER BY p.name''', (a,)))
        for a in addresses]

def completion_result(c, task_id, status):
    task = dict(c.execute('SELECT t.*,p.name,p.code FROM tasks t JOIN products p ON p.id=t.product_id WHERE t.id=?', (task_id,)).fetchone())
    task['scan_code'] = corrected_ean(task['code'])
    cells = completion_cells(c, task)
    task['cells'] = cells
    return dict(status=status, task=task, cells=cells)

class CancelRequest(BaseModel):
    reason: str = ''

@app.post('/tasks/{id}/cancel-request')
def request_cancel(id: int, v: CancelRequest):
    reason = v.reason.strip()
    if len(reason) > 500:
        fail('Причина должна содержать не более 500 символов')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        result = c.execute("""UPDATE tasks SET status='cancel_requested', cancel_requested_at=?, cancel_reason=?,
            cancel_decision=NULL, cancel_decided_at=NULL WHERE id=? AND status='pending'""", (now(),reason,id))
        if not result.rowcount:
            fail('Заявку можно подать только для ожидающего задания')
        return {'status': 'cancel_requested'}

class CancelDecision(BaseModel):
    approve: bool

@app.post('/tasks/{id}/cancel-decision', dependencies=[Depends(require_operator)])
def decide_cancel(id: int, v: CancelDecision):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        status = 'cancelled' if v.approve else 'pending'
        result = c.execute("""UPDATE tasks SET status=?, cancel_decision=?, cancel_decided_at=?
            WHERE id=? AND status='cancel_requested'""", (status,'approved' if v.approve else 'rejected',now(),id))
        if not result.rowcount:
            fail('Нет активной заявки на отмену')
        return {'status': status}

@app.post('/tasks/{id}/cancel', dependencies=[Depends(require_operator)])
def cancel(id: int):
    # Direct cancellation is reserved for the operator; requests use cancel-decision.
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        result = c.execute("UPDATE tasks SET status='cancelled' WHERE id=? AND status='pending'", (id,))
        if not result.rowcount:
            fail('Отменить можно только ожидающее задание')
        return {'status': 'cancelled'}

class Confirm(BaseModel):
    actual: StrictInt
    code: str = ''
    address: str
    target_address: str | None = None

@app.post('/tasks/{id}/confirm')
# Повторная проверка и изменение остатков при выполнении.
def confirm(id: int, v: Confirm):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        t = c.execute('SELECT t.*,p.code FROM tasks t JOIN products p ON p.id=t.product_id WHERE t.id=?', (id,)).fetchone()
        if not t:
            raise HTTPException(404, 'Задание не найдено')
        if t['status'] in ('done', 'partial'):
            return completion_result(c, id, 'already_done')
        if t['status'] == 'cancel_requested':
            fail('Задание ожидает решения оператора по заявке на отмену')
        if t['status'] != 'pending':
            fail('Задание отменено')
        n = v.actual
        p = t['product_id']
        s = t['source']
        d = t['target']
        if n <= 0 or n > t['qty']:
            fail('Недопустимое количество')
        if v.address != (s or d) or (s and d and (v.target_address != d)):
            fail('Неверный адрес')
        if t['kind'] == 'pick':
            matches = [r['id'] for r in c.execute('SELECT id,code FROM products')
                       if v.code in (r['code'], corrected_ean(r['code']))]
            if not matches:
                fail('Неизвестный код товара')
            if matches != [p]:
                fail('Код неоднозначен или не соответствует товару')
        if s and qty(c, s, p) < n:
            fail('Недостаточно товара')
        if d and used(c, d) + n > c.execute('SELECT capacity FROM cells WHERE address=?', (d,)).fetchone()[0]:
            fail('Недостаточно места')
        time = now()
        for a, delta in ((s, -n), (d, n)):
            if a:
                c.execute('INSERT INTO stocks(address,product_id,qty,updated_at) VALUES(?,?,?,?) ON CONFLICT(address,product_id) DO UPDATE SET qty=excluded.qty,updated_at=excluded.updated_at', (a, p, qty(c, a, p) + delta, time))
        completed_status = 'partial' if n < t['qty'] else 'done'
        c.execute("UPDATE tasks SET status=?,actual=?,completed=? WHERE id=?", (completed_status, n, time, id))
        c.execute('INSERT INTO journal(task_id,kind,product_id,source,target,qty,time) VALUES(?,?,?,?,?,?,?)', (id, t['kind'], p, s, d, n, time))
        return completion_result(c, id, completed_status)


# Stage 5: consistent SQLite snapshots, serialized with warehouse operations.
BACKUPS = Path(DB).resolve().parent / 'backups'
_backup_error = None
_backup_stop = threading.Event()
_backup_thread = None
_backup_pattern = re.compile(r'warehouse_(auto|manual|protect)_([0-9]{8}T[0-9]{12})_([0-9a-f]{8})\.db')

def backup_files():
    BACKUPS.mkdir(parents=True, exist_ok=True)
    result = []
    for p in BACKUPS.iterdir():
        m = _backup_pattern.fullmatch(p.name)
        if m and p.is_file() and not p.is_symlink():
            result.append(dict(name=p.name, kind=m[1], date=datetime.strptime(m[2], '%Y%m%dT%H%M%S%f').isoformat(), size=p.stat().st_size))
    return sorted(result, key=lambda x: x['date'], reverse=True)

def validate_snapshot(c):
    if c.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
        raise ValueError('Повреждённая копия')
    if c.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('Нарушена целостность связей')
    for table in ('products','cells','stocks','tasks','journal'):
        c.execute('SELECT * FROM ' + table + ' LIMIT 1')

def ro(path):
    return sqlite3.connect(Path(path).resolve().as_uri() + '?mode=ro', uri=True, timeout=15)

def snapshot(kind):
    BACKUPS.mkdir(parents=True, exist_ok=True)
    name = 'warehouse_' + kind + '_' + datetime.now().strftime('%Y%m%dT%H%M%S%f') + '_' + uuid.uuid4().hex[:8] + '.db'
    target = BACKUPS / name
    temp = target.with_suffix('.tmp')
    try:
        with contextmanager_connection(ro(DB)) as src, contextmanager_connection(sqlite3.connect(temp)) as dst:
            src.backup(dst)
            validate_snapshot(dst)
        os.replace(temp, target)
        return name
    finally:
        temp.unlink(missing_ok=True)

from contextlib import closing as contextmanager_connection

def automatic_backup():
    global _backup_error
    with _db_lock:
        try:
            today = datetime.now().date().isoformat()
            if not any(x['kind']=='auto' and x['date'].startswith(today) for x in backup_files()):
                snapshot('auto')
            for x in [x for x in backup_files() if x['kind']=='auto'][7:]:
                (BACKUPS / x['name']).unlink()
            _backup_error = None
        except Exception:
            _backup_error = 'Не удалось создать автоматическую копию'
            logging.exception('Automatic backup failed')

def backup_worker():
    while not _backup_stop.is_set():
        automatic_backup()
        _backup_stop.wait(60)

@app.on_event('startup')
def start_backup_worker():
    global _backup_thread
    _backup_stop.clear()
    _backup_thread = threading.Thread(target=backup_worker, daemon=True)
    _backup_thread.start()

@app.on_event('shutdown')
def stop_backup_worker():
    _backup_stop.set()

@app.get('/backups', dependencies=[Depends(require_operator)])
def list_backups():
    with _db_lock:
        return dict(items=backup_files(), error=_backup_error)

@app.post('/backups', dependencies=[Depends(require_operator)])
def create_backup():
    with _db_lock:
        try:
            return dict(name=snapshot('manual'))
        except Exception:
            logging.exception('Manual backup failed')
            raise HTTPException(500, 'Не удалось создать резервную копию')

def selected_backup(name):
    if not _backup_pattern.fullmatch(name) or name not in {x['name'] for x in backup_files()}:
        raise HTTPException(404, 'Копия не найдена')
    return BACKUPS / name

@app.delete('/backups/{name}', dependencies=[Depends(require_operator)])
def delete_backup(name: str):
    with _db_lock:
        selected_backup(name).unlink()
        return dict(ok=True)

@app.post('/backups/{name}/restore', dependencies=[Depends(require_operator)])
def restore_backup(name: str):
    if os.getenv('WAREHOUSE_MODE') != 'local':
        raise HTTPException(409, 'Для восстановления выберите режим Только компьютер')
    with _db_lock:
        source = selected_backup(name)
        try:
            with contextmanager_connection(ro(source)) as src, contextmanager_connection(ro(DB)) as current:
                validate_snapshot(src)
                for table in ('products','cells','stocks','tasks','journal'):
                    if src.execute('PRAGMA table_info('+table+')').fetchall() != current.execute('PRAGMA table_info('+table+')').fetchall():
                        raise ValueError('Несовместимая структура')
            protection = snapshot('protect')
            with contextmanager_connection(ro(source)) as src, contextmanager_connection(sqlite3.connect(DB, timeout=15)) as dst:
                src.backup(dst)
            return dict(ok=True, protection=protection)
        except Exception:
            logging.exception('Restore failed')
            raise HTTPException(500, 'Восстановление не завершено. Проверьте журнал и защитную копию.')
