#!/usr/bin/env python3
"""Repeatable end-to-end workflow against a running HTTP service (DEMO_MODE=true); stdlib only."""
import argparse
import json
from pathlib import Path
from uuid import uuid4
from urllib.request import Request, urlopen
from urllib.error import HTTPError


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://localhost:4188')
    parser.add_argument('--output', help='Optional private JSON session receipt for persistence checks')
    parser.add_argument('--verify', help='Verify a saved session after restart; creates no new data')
    args = parser.parse_args()
    receipt = json.loads(Path(args.verify).read_text()) if args.verify else None
    base = (receipt['base_url'] if receipt else args.base_url).rstrip('/')

    def call(path, token='', body=None, method=None, expected=200):
        req = Request(base + '/api/v1' + path, method=method or ('POST' if body is not None else 'GET'),
                      data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
                      headers={'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + token} if token else {})})
        try:
            with urlopen(req, timeout=150) as r:
                assert r.status == expected, (path, r.status)
                data = r.read()
                return json.loads(data) if data else None
        except HTTPError as e:
            if e.code == expected:
                return None
            raise AssertionError(f'{path}: {e.code} {e.read().decode()}') from e

    if receipt:
        detail = call('/projects/' + receipt['project_id'], receipt['customer_token'])
        assert detail['updates'] and detail['tasks'][0]['status'] == 'done'
        assert any(c['status'] == 'confirmed' for c in detail['changes'])
        print('PASS: project, tasks, published report and customer confirmation persisted after restart')
        return

    vis_c = call('/auth/demo-login', body={'name': '端到端示例客户（虚构）', 'role': 'customer'})
    sandbox_id = vis_c['sandbox_id']
    customer = vis_c['access_token']
    staff = call('/auth/demo-login', body={'name': '端到端示例员工', 'role': 'company_admin', 'sandbox_id': sandbox_id})['access_token']
    body = {'request_id': str(uuid4()), 'customer_name': '示例客户', 'contact': '13800000000',
            'text': '虚构示例：89平米两居室，厨房增加收纳，台面换成岩板，颜色未确认可能影响工期。预算20万元。',
            'processing_consent': True, 'marketing_consent': False}
    intake = call('/intakes', customer, body, expected=201)
    assert call('/intakes', customer, body, expected=201)['id'] == intake['id']
    run = call(f'/intakes/{intake["id"]}/analyze', customer, {})
    assert run['status'] == 'completed'
    project = call(f'/leads/{intake["lead_id"]}/convert-project', staff, {'name': '端到端虚构示例项目'})
    pid = project['id']
    assert not call(f'/projects/{pid}', staff)['tasks']
    for _ in range(2):
        call(f'/analyses/{run["id"]}/approve', staff, {})
    detail = call(f'/projects/{pid}', staff)
    assert len(detail['tasks']) == 1
    task = detail['tasks'][0]
    call(f'/tasks/{task["id"]}', staff, {'status': 'done', 'owner_role': '示例设计师', 'due_date': '2026-11-01'}, 'PATCH')
    change = detail['changes'][0]
    call(f'/change-requests/{change["id"]}', staff, {'status': 'awaiting_customer', 'impact': '需双方核对费用及安装时间'}, 'PATCH')
    call(f'/change-requests/{change["id"]}', customer, {'status': 'confirmed'})
    report = call(f'/projects/{pid}/client-updates', staff, {}, expected=201)
    assert not call(f'/projects/{pid}', customer)['updates']
    call(f'/client-updates/{report["id"]}', staff, {'body': report['body'], 'status': 'published'}, 'PATCH')
    customer_view = call(f'/projects/{pid}', customer)
    assert customer_view['updates'] and not customer_view['analyses'] and not customer_view['marketing_drafts']
    call(f'/projects/{pid}/marketing-drafts', staff, {}, expected=403)
    call(f'/leads/{intake["lead_id"]}/consent', customer, {'marketing_consent': True})
    for kind in ('moments', 'case_study', 'follow_up'):
        draft = call(f'/projects/{pid}/marketing-drafts', staff, {'draft_type': kind}, expected=201)
        assert '13800000000' not in draft['body']
    call(f'/leads/{intake["lead_id"]}/consent', customer, {'marketing_consent': False})
    assert not call(f'/projects/{pid}', staff)['marketing_drafts']
    stranger = call('/auth/demo-login', body={'role': 'customer'})['access_token']
    call(f'/projects/{pid}', stranger, expected=404)
    assert not call('/me/intakes', stranger)
    if args.output:
        path = Path(args.output)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'base_url': base, 'project_id': pid, 'customer_token': customer, 'staff_token': staff}, indent=2))
        path.chmod(0o600)
    print(json.dumps({'result': 'PASS', 'project_id': pid, 'checks': ['intake retry', 'human approval', 'task update', 'customer change confirmation', 'published report', 'three marketing types', 'consent withdrawal', 'customer isolation']}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
