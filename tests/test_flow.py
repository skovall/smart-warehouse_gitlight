import os,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
_tmp=tempfile.TemporaryDirectory();os.environ['WAREHOUSE_DB']=str(Path(_tmp.name)/'test.db')
from main import app
from fastapi.testclient import TestClient
c=TestClient(app)
def task(kind,s,d,n):
 r=c.post('/tasks',json=dict(kind=kind,product_id=1,source=s,target=d,qty=n));assert r.status_code==200,r.text;return r.json()['id']
def confirm(i,n,a,code='',target=None):return c.post(f'/tasks/{i}/confirm',json=dict(actual=n,address=a,code=code,target_address=target))
def balances():return [sum(x['qty'] for x in c.get('/cells/'+a).json()['items']) for a in ['A-1-1','A-1-2']]
def test_flow():
 i=task('place',None,'A-1-1',10);assert confirm(i,10,'A-1-1').status_code==200;assert balances()==[10,0]
 i=task('move','A-1-1','A-1-2',4);assert confirm(i,4,'A-1-1',target='A-1-2').status_code==200;assert balances()==[6,4]
 i=task('pick','A-1-2',None,3);assert confirm(i,3,'A-1-2','2000000000022').status_code==400;assert confirm(i,3,'A-1-2','unknown').status_code==400;assert confirm(i,3,'A-1-2','2000000000013').status_code==200;assert balances()==[6,1]
 assert confirm(i,3,'A-1-2','2000000000013').json()['status']=='already_done';i=task('pick','A-1-2',None,2);assert confirm(i,2,'A-1-2','2000000000013').status_code==400;assert balances()==[6,1];assert len(c.get('/state').json()['journal'])==3
