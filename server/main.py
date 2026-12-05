import os, sqlite3, csv
from datetime import datetime, timezone
from contextlib import contextmanager
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, StrictInt
from pathlib import Path
DB=os.getenv('WAREHOUSE_DB',str(Path(__file__).with_name('warehouse_v2.db')))
app=FastAPI(title='Smart Warehouse')
app.add_middleware(CORSMiddleware,allow_origins=['*'],allow_methods=['*'],allow_headers=['*'])
@contextmanager
def db():
    c=sqlite3.connect(DB,timeout=15); c.row_factory=sqlite3.Row; c.execute('PRAGMA foreign_keys=ON')
    try:
        yield c; c.commit()
    except Exception:
        c.rollback(); raise
    finally: c.close()
def now(): return datetime.now(timezone.utc).isoformat()
def init():
    with db() as c:
        c.executescript('''CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT,code TEXT UNIQUE);
        CREATE TABLE IF NOT EXISTS cells(address TEXT PRIMARY KEY,capacity INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS stocks(address TEXT REFERENCES cells(address),product_id INTEGER REFERENCES products(id),qty INTEGER CHECK(qty>=0),PRIMARY KEY(address,product_id));
        CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,kind TEXT,product_id INTEGER REFERENCES products(id),source TEXT REFERENCES cells(address),target TEXT REFERENCES cells(address),qty INTEGER,status TEXT DEFAULT 'pending',actual INTEGER,created TEXT,completed TEXT);
        CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY,task_id INTEGER UNIQUE REFERENCES tasks(id),kind TEXT,product_id INTEGER,source TEXT,target TEXT,qty INTEGER,time TEXT);''')
        if not c.execute('SELECT 1 FROM products').fetchone():
            # Загружаем официальный набор данных только при создании базы.
            folder = Path(__file__).resolve().parents[1] / 'data'
            def read(name):
                with (folder / name).open(encoding='utf-8-sig', newline='') as f:
                    return list(csv.DictReader(f))
            products = read('products.csv')
            ids = {p['product_id']: i for i, p in enumerate(products, 1)}
            c.executemany('INSERT INTO products VALUES(?,?,?)', [(ids[p['product_id']], p['product_name'], p['barcode']) for p in products])
            c.executemany('INSERT INTO cells VALUES(?,?)', [(r['location_id'], int(r['capacity_units'])) for r in read('locations.csv')])
            for r in read('inventory_initial.csv'):
                c.execute('INSERT INTO stocks VALUES(?,?,?) ON CONFLICT(address,product_id) DO UPDATE SET qty=qty+excluded.qty', (r['location_id'], ids[r['product_id']], int(r['quantity'])))

init()
def rows(c,q,args=()): return [dict(r) for r in c.execute(q,args)]
def fail(msg): raise HTTPException(400,msg)
def qty(c,a,p):
    r=c.execute('SELECT qty FROM stocks WHERE address=? AND product_id=?',(a,p)).fetchone(); return r[0] if r else 0
def used(c,a): return c.execute('SELECT COALESCE(SUM(qty),0) FROM stocks WHERE address=?',(a,)).fetchone()[0]
@app.get('/state')
def state():
    with db() as c:
        c.execute('BEGIN')
        return dict(products=rows(c,'SELECT * FROM products'),cells=rows(c,'SELECT * FROM cells'),stocks=rows(c,'SELECT * FROM stocks WHERE qty>0'),tasks=rows(c,'SELECT t.*,p.name,p.code FROM tasks t JOIN products p ON p.id=t.product_id ORDER BY t.id DESC'),journal=rows(c,'SELECT j.*,p.name FROM journal j JOIN products p ON p.id=j.product_id ORDER BY j.id DESC'))
@app.get('/cells/{address}')
def cell(address:str):
    with db() as c:
        if not c.execute('SELECT 1 FROM cells WHERE address=?',(address,)).fetchone(): fail('Ячейка не найдена')
        return dict(address=address,items=rows(c,'SELECT p.name,s.qty FROM stocks s JOIN products p ON p.id=s.product_id WHERE address=? AND qty>0',(address,)))
@app.get('/recommend/{product_id}')
def recommend(product_id:int,quantity:int=1):
    with db() as c:
        if quantity<=0: fail('Количество должно быть положительным')
        candidates=[dict(address=r['address'],free=r['capacity']-used(c,r['address']),same=qty(c,r['address'],product_id)>0) for r in c.execute('SELECT * FROM cells')]
        return sorted([r for r in candidates if r['free']>=quantity],key=lambda r:(not r['same'],-r['free'],r['address']))
class Task(BaseModel):
    kind:str; product_id:int; source:str|None=None; target:str|None=None; qty:StrictInt
@app.post('/tasks')
def create(t:Task):
    if t.kind not in ('place','move','pick') or t.qty<=0: fail('Некорректная операция или количество')
    if (t.kind=='place' and (t.source or not t.target)) or (t.kind=='pick' and (not t.source or t.target)) or (t.kind=='move' and (not t.source or not t.target or t.source==t.target)): fail('Проверьте адреса')
    with db() as c:
        if not c.execute('SELECT 1 FROM products WHERE id=?',(t.product_id,)).fetchone(): fail('Товар не найден')
        for a in (t.source,t.target):
            if a and not c.execute('SELECT 1 FROM cells WHERE address=?',(a,)).fetchone(): fail('Ячейка не найдена')
        id=c.execute('INSERT INTO tasks(kind,product_id,source,target,qty,created) VALUES(?,?,?,?,?,?)',(t.kind,t.product_id,t.source,t.target,t.qty,now())).lastrowid
        return {'id':id}
class Confirm(BaseModel):
    actual:StrictInt; code:str=''; address:str; target_address:str|None=None
@app.post('/tasks/{id}/confirm')
def confirm(id:int,v:Confirm):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        t=c.execute('SELECT t.*,p.code FROM tasks t JOIN products p ON p.id=t.product_id WHERE t.id=?',(id,)).fetchone()
        if not t: raise HTTPException(404,'Задание не найдено')
        if t['status']=='done': return {'status':'already_done'}
        n=v.actual; p=t['product_id']; s=t['source']; d=t['target']
        if n<=0 or n>t['qty']: fail('Недопустимое количество')
        if v.address!=(s or d) or (s and d and v.target_address!=d): fail('Неверный адрес')
        if t['kind']=='pick' and v.code!=t['code']:
            if not c.execute('SELECT 1 FROM products WHERE code=?',(v.code,)).fetchone(): fail('Неизвестный код товара')
            fail('Код не соответствует товару')
        if s and qty(c,s,p)<n: fail('Недостаточно товара')
        if d and used(c,d)+n>c.execute('SELECT capacity FROM cells WHERE address=?',(d,)).fetchone()[0]: fail('Недостаточно места')
        for a,delta in ((s,-n),(d,n)):
            if a: c.execute('INSERT INTO stocks VALUES(?,?,?) ON CONFLICT(address,product_id) DO UPDATE SET qty=excluded.qty',(a,p,qty(c,a,p)+delta))
        time=now(); c.execute("UPDATE tasks SET status='done',actual=?,completed=? WHERE id=?",(n,time,id)); c.execute('INSERT INTO journal(task_id,kind,product_id,source,target,qty,time) VALUES(?,?,?,?,?,?,?)',(id,t['kind'],p,s,d,n,time))
        return {'status':'done'}
