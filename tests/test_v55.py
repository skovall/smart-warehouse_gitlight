import sqlite3
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import main


@pytest.fixture
def fresh(monkeypatch, tmp_path):
    monkeypatch.setattr(main, 'DB', str(tmp_path / 'v55.db'))
    monkeypatch.setenv('WAREHOUSE_OPERATOR_TOKEN', 'test-operator-token')
    main.init()
    return TestClient(main.app)


def create(client, kind, n, source=None, target=None):
    response = client.post('/tasks', json=dict(kind=kind, product_id=1, qty=n, source=source, target=target))
    assert response.status_code == 200, response.text
    return response.json()['id']


def complete(client, task_id, n, address, target=None):
    response = client.post(f'/tasks/{task_id}/confirm', json=dict(
        actual=n, address=address, target_address=target, code='2000000000015'))
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize('kind', ['place', 'move', 'pick'])
def test_partial_is_terminal_and_reports_real_balances(fresh, kind):
    c = fresh
    if kind != 'place':
        complete(c, create(c, 'place', 30, target='A-1-1'), 30, 'A-1-1')
    source = None if kind == 'place' else 'A-1-1'
    target = 'A-1-1' if kind == 'place' else 'A-1-2' if kind == 'move' else None
    task_id = create(c, kind, 30, source, target)
    result = complete(c, task_id, 5, source or target, target if kind == 'move' else None)
    assert result['status'] == 'partial'
    assert result['task']['status'] == 'partial'
    assert result['task']['qty'] == 30 and result['task']['actual'] == 5
    expected = {'A-1-1': 5} if kind == 'place' else {'A-1-1': 25, 'A-1-2': 5} if kind == 'move' else {'A-1-1': 25}
    assert {r['address']: r['product_qty'] for r in result['cells']} == expected
    before = c.get('/state').json()
    repeat = complete(c, task_id, 30, source or target, target if kind == 'move' else None)
    assert repeat['status'] == 'already_done' and repeat['task']['actual'] == 5
    after = c.get('/state').json()
    assert before['stocks'] == after['stocks'] and before['journal'] == after['journal']
    assert len([r for r in after['journal'] if r['task_id'] == task_id]) == 1
    assert c.post(f'/tasks/{task_id}/cancel-request', json={}).status_code == 400
    detail = c.get(f'/tasks/{task_id}').json()
    assert detail['status'] == 'partial' and detail['cells'] == result['cells']
    # Unperformed quantity is released; no automatic follow-up task is created.
    assert len(after['tasks']) == (1 if kind == 'place' else 2)
    if kind != 'place':
        assert create(c, 'pick', 25, source='A-1-1')


def test_completion_reports_empty_cell_and_full_completion(fresh):
    c = fresh
    placed = complete(c, create(c, 'place', 3, target='A-1-1'), 3, 'A-1-1')
    assert placed['status'] == 'done'
    taken = complete(c, create(c, 'pick', 3, source='A-1-1'), 3, 'A-1-1')
    assert taken['cells'][0]['product_qty'] == 0
    assert taken['cells'][0]['items'] == []


def test_existing_short_completions_migrate_once(fresh):
    c = fresh
    result = complete(c, create(c, 'place', 30, target='A-1-1'), 5, 'A-1-1')
    task_id = result['task']['id']
    with sqlite3.connect(main.DB) as db:
        db.execute("UPDATE tasks SET status='done' WHERE id=?", (task_id,))
    before = c.get('/state').json()
    main.init()
    main.init()
    after = c.get('/state').json()
    assert after['stocks'] == before['stocks']
    assert after['journal'] == before['journal']
    assert after['tasks'][0]['status'] == 'partial'
    assert after['tasks'][0]['actual'] == 5
    assert after['tasks'][0]['completed'] == before['tasks'][0]['completed']


def test_cells_and_recommendations_have_natural_order(fresh):
    c = fresh
    complete(c, create(c, 'place', 1, target='B-1-20'), 1, 'B-1-20')
    addresses = [r['address'] for r in c.get('/state').json()['cells']]
    assert addresses[:3] == ['A-1-1', 'A-1-2', 'A-1-3']
    assert addresses.index('A-1-2') < addresses.index('A-1-10') < addresses.index('B-1-1')
    candidates = c.get('/recommend/1?quantity=5').json()
    assert candidates[0]['address'] == 'A-1-1'  # same-product B cell has no priority.
    assert [r['address'] for r in candidates] == sorted((r['address'] for r in candidates), key=main.address_key)
    capacity = next(r['capacity'] for r in c.get('/state').json()['cells'] if r['address'] == 'A-1-1')
    create(c, 'place', capacity, target='A-1-1')
    assert c.get('/recommend/1?quantity=5').json()[0]['address'] == 'A-1-2'
