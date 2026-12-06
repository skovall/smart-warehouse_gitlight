import os,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
_tmp=tempfile.TemporaryDirectory();os.environ['WAREHOUSE_DB']=str(Path(_tmp.name)/'test.db')
os.environ['WAREHOUSE_OPERATOR_TOKEN']='test-operator-token'
from main import app
from fastapi.testclient import TestClient
c=TestClient(app)
OP={'X-Operator-Token':'test-operator-token'}
def task(kind,s,d,n):
 r=c.post('/tasks',json=dict(kind=kind,product_id=1,source=s,target=d,qty=n));assert r.status_code==200,r.text;return r.json()['id']
def confirm(i,n,a,code='',target=None):return c.post(f'/tasks/{i}/confirm',json=dict(actual=n,address=a,code=code,target_address=target))
def balances():return [sum(x['qty'] for x in c.get('/cells/'+a).json()['items']) for a in ['A-1-1','A-1-2']]
def test_flow():
 i=task('place',None,'A-1-1',10);assert confirm(i,10,'A-1-1').status_code==200;assert balances()==[10,0]
 i=task('move','A-1-1','A-1-2',4);assert confirm(i,4,'A-1-1',target='A-1-2').status_code==200;assert balances()==[6,4]
 i=task('pick','A-1-2',None,3);assert confirm(i,3,'A-1-2','2000000000022').status_code==400;assert confirm(i,3,'A-1-2','unknown').status_code==400;assert confirm(i,3,'A-1-2','2000000000013').status_code==200;assert balances()==[6,1]
 assert confirm(i,3,'A-1-2','2000000000013').json()['status']=='already_done';assert c.post('/tasks',json=dict(kind='pick',product_id=1,source='A-1-2',qty=2)).status_code==400;assert balances()==[6,1];assert len(c.get('/state').json()['journal'])==3

def test_quantity_limits():
    # Независимая ячейка: 17 единиц товара №2 в исходном наборе.
    def create(n, kind='move', source='A-1-3', target='A-1-1'):
        return c.post('/tasks', json=dict(kind=kind, product_id=2, source=source, target=target, qty=n))
    before = len(c.get('/state').json()['tasks'])
    for n in [-1, 0, 18, 1.5]:
        assert create(n).status_code in (400, 422)
    assert len(c.get('/state').json()['tasks']) == before
    assert create(10).status_code == 200
    assert create(8).status_code == 400  # 7 осталось доступно
    assert create(8, 'pick', target=None).status_code == 400
    assert create(7, 'pick', target=None).status_code == 200
    assert create(1).status_code == 400
    assert create(100000, 'place', source=None).status_code == 400

def test_cancel_and_duplicate():
    i = task('place', None, 'A-1-2', 2)
    payload = dict(kind='place', product_id=1, target='A-1-2', qty=2)
    assert c.post('/tasks', json=payload).status_code == 400
    before = balances()
    assert c.post(f'/tasks/{i}/cancel',headers=OP).status_code == 200
    assert c.post(f'/tasks/{i}/cancel',headers=OP).status_code == 400
    assert confirm(i, 2, 'A-1-2').status_code == 400
    assert balances() == before
    assert c.post('/tasks', json=payload).status_code == 200


def test_stock_dates_and_manual_selection(monkeypatch, tmp_path):
    import main
    from datetime import datetime, timezone
    monkeypatch.setattr(main, 'DB', str(tmp_path/'fresh.db'))
    main.init()
    # Date is unknown for imported balances, not fabricated as today's date.
    assert all(s['updated_at'] is None for s in c.get('/state').json()['stocks'])
    def stock(address):
        return next(s for s in c.get('/state').json()['stocks'] if s['address']==address and s['product_id']==1)
    times=iter(['2026-01-01T10:00:00+00:00','2026-01-01T10:01:00+00:00','2026-01-01T10:02:00+00:00','2026-01-01T10:03:00+00:00','2026-01-01T10:04:00+00:00','2026-01-01T10:05:00+00:00','2026-01-01T10:06:00+00:00'])
    monkeypatch.setattr(main,'now',lambda:next(times))
    place=task('place',None,'A-1-1',10)
    assert confirm(place,10,'A-1-2').status_code==400
    assert confirm(place,10,'A-1-1').status_code==200
    assert stock('A-1-1')['updated_at']=='2026-01-01T10:01:00+00:00'
    move=task('move','A-1-1','A-1-2',4)
    assert confirm(move,4,'A-1-1',target='A-1-3').status_code==400
    assert confirm(move,4,'A-1-1',target='A-1-2').status_code==200
    assert stock('A-1-1')['updated_at']==stock('A-1-2')['updated_at']=='2026-01-01T10:03:00+00:00'
    pick=task('pick','A-1-2',None,2)
    catalog=c.get('/state').json()['products']
    wrong=next(p['code'] for p in catalog if p['id']==2)
    correct=next(p['code'] for p in catalog if p['id']==1)
    assert confirm(pick,2,'A-1-2',wrong).status_code==400
    assert stock('A-1-2')['updated_at']=='2026-01-01T10:03:00+00:00'
    assert confirm(pick,2,'A-1-2',correct).status_code==200
    assert confirm(pick,2,'A-1-2',correct).json()['status']=='already_done'
    assert stock('A-1-2')['updated_at']=='2026-01-01T10:05:00+00:00'
    assert stock('A-1-1')['updated_at']=='2026-01-01T10:03:00+00:00'
    row=c.get('/cells/A-1-2').json()['items'][0]
    assert row['qty']==2 and row['address']=='A-1-2' and row['updated_at']=='2026-01-01T10:05:00+00:00'
    cancelled=task('pick','A-1-2',None,1)
    assert c.post(f'/tasks/{cancelled}/cancel',headers=OP).status_code==200
    assert stock('A-1-2')['updated_at']==row['updated_at']


def test_legacy_database_migration(monkeypatch, tmp_path):
    import main, sqlite3, shutil
    original=Path(__file__).resolve().parents[1]/'server'/'warehouse_v2.db'
    migrated=tmp_path/'legacy.db'
    if original.exists():
        shutil.copyfile(original,migrated)
    else:
        # A Git checkout need not contain the ignored runtime database.
        monkeypatch.setattr(main,'DB',str(migrated)); main.init()
        i=task('place',None,'A-1-1',3)
        assert confirm(i,3,'A-1-1').status_code==200
    with sqlite3.connect(migrated) as db:
        if 'updated_at' in {r[1] for r in db.execute('PRAGMA table_info(stocks)')}:
            db.execute('ALTER TABLE stocks DROP COLUMN updated_at')
        before=db.execute('SELECT address,product_id,qty FROM stocks ORDER BY address,product_id').fetchall()
        journal=db.execute('SELECT * FROM journal ORDER BY id').fetchall()
    monkeypatch.setattr(main,'DB',str(migrated))
    main.init()
    main.init()  # Repeat startup must not rewrite stored data.
    with sqlite3.connect(migrated) as db:
        assert db.execute('SELECT address,product_id,qty FROM stocks ORDER BY address,product_id').fetchall()==before
        assert db.execute('SELECT * FROM journal ORDER BY id').fetchall()==journal
        for address,pid,qty,stamp in db.execute('SELECT * FROM stocks'):
            expected=db.execute('SELECT MAX(time) FROM journal WHERE product_id=? AND (source=? OR target=?)',(pid,address,address)).fetchone()[0]
            assert stamp==expected


def test_cancel_request_decision_and_reservation(monkeypatch,tmp_path):
    import main
    monkeypatch.setattr(main,'DB',str(tmp_path/'cancel.db')); main.init()
    payload=dict(kind='pick',product_id=2,source='A-1-3',qty=17)
    i=c.post('/tasks',json=payload).json()['id']
    before=c.get('/state').json(); code=next(p['code'] for p in before['products'] if p['id']==2)
    assert c.post(f'/tasks/{i}/cancel').status_code==403
    assert c.post(f'/tasks/{i}/cancel-request',json={'reason':'Нет товара на месте'}).json()['status']=='cancel_requested'
    assert c.get(f'/tasks/{i}').json()['cancel_reason']=='Нет товара на месте'
    assert c.post(f'/tasks/{i}/cancel-request',json={}).status_code==400
    assert confirm(i,17,'A-1-3',code).status_code==400
    assert c.post('/tasks',json={**payload,'qty':1}).status_code==400
    assert c.post(f'/tasks/{i}/cancel-decision',json={'approve':True}).status_code==403
    assert c.post(f'/tasks/{i}/cancel-decision',json={'approve':True},headers={'X-Operator-Token':'wrong'}).status_code==403
    assert c.post(f'/tasks/{i}/cancel-decision',json={'approve':False},headers=OP).json()['status']=='pending'
    assert c.get(f'/tasks/{i}').json()['cancel_decision']=='rejected'
    assert c.post('/tasks',json={**payload,'qty':1}).status_code==400
    assert c.post(f'/tasks/{i}/cancel-decision',json={'approve':True},headers=OP).status_code==400
    assert c.post(f'/tasks/{i}/cancel-request',json={}).status_code==200
    assert c.post(f'/tasks/{i}/cancel-decision',json={'approve':True},headers=OP).json()['status']=='cancelled'
    assert c.get(f'/tasks/{i}').json()['cancel_decision']=='approved'
    assert confirm(i,17,'A-1-3',code).status_code==400
    after=c.get('/state').json()
    assert before['stocks']==after['stocks'] and before['journal']==after['journal']
    assert c.post('/tasks',json=payload).status_code==200


def test_rejected_can_complete_and_corrected_barcode(monkeypatch,tmp_path):
    import main
    monkeypatch.setattr(main,'DB',str(tmp_path/'scan.db')); main.init()
    catalog=c.get('/state').json()['products']
    assert len(catalog)==100 and len({p['scan_code'] for p in catalog})==100
    assert sum(p['code']!=p['scan_code'] for p in catalog)==80
    assert all(main.corrected_ean(p['scan_code'])==p['scan_code'] for p in catalog)
    p=next(p for p in catalog if p['id']==1)
    assert p['code']=='2000000000013' and p['scan_code']=='2000000000015'
    i=task('place',None,'A-1-1',3); assert confirm(i,3,'A-1-1').status_code==200
    i=task('pick','A-1-1',None,2)
    assert c.post(f'/tasks/{i}/cancel-request',json={}).status_code==200
    assert c.post(f'/tasks/{i}/cancel-decision',json={'approve':False},headers=OP).status_code==200
    assert confirm(i,2,'A-1-1',catalog[1]['scan_code']).status_code==400
    assert confirm(i,2,'A-1-1',p['scan_code']).status_code==200
    assert c.get(f'/tasks/{i}').json()['status']=='done'
    assert c.post(f'/tasks/{i}/cancel-request',json={}).status_code==400


def test_cancel_request_reserves_destination(monkeypatch,tmp_path):
    import main
    monkeypatch.setattr(main,'DB',str(tmp_path/'target.db')); main.init()
    state=c.get('/state').json(); addr='A-1-1'
    capacity=next(x['capacity'] for x in state['cells'] if x['address']==addr)
    free=capacity-sum(x['qty'] for x in state['stocks'] if x['address']==addr)
    i=task('place',None,addr,free)
    assert c.post(f'/tasks/{i}/cancel-request',json={}).status_code==200
    assert c.post('/tasks',json=dict(kind='place',product_id=2,target=addr,qty=1)).status_code==400
    assert addr not in [x['address'] for x in c.get('/recommend/2').json()]
    assert c.post(f'/tasks/{i}/cancel-decision',json={'approve':True},headers=OP).status_code==200
    assert c.post('/tasks',json=dict(kind='place',product_id=2,target=addr,qty=1)).status_code==200
