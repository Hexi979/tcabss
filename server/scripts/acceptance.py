"""云端验收：按 6.1 的顺序逐条调用已部署的云函数（CLI 侧）。

用法：python scripts/acceptance.py [envId]
依赖：已安装 @cloudbase/cli 并 tcb login。
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

ENV = sys.argv[1] if len(sys.argv) > 1 else 'cloud1-d8g73vasv3c6b1572'
TCB = shutil.which('tcb') or shutil.which('tcb.cmd')


def invoke(fn, payload):
    fd, path = tempfile.mkstemp(suffix='.json')
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False)
    try:
        proc = subprocess.run(
            [TCB, 'fn', 'invoke', fn, '-e', ENV, '-d', '@' + path, '--json'],
            capture_output=True, text=True, shell=False,
        )
        raw = proc.stdout.strip()
        start = raw.find('{')
        if start < 0:
            return {'__raw': raw, '__err': proc.stderr[-800:]}
        outer = json.loads(raw[start:])
        ret = outer.get('data', {}).get('RetMsg') or outer.get('RetMsg')
        if not ret:
            return {'__raw': raw[-800:]}
        return json.loads(ret)
    finally:
        os.unlink(path)


def show(label, res):
    code = res.get('code', '?')
    data = res.get('data')
    print(f'{label}: code={code}')
    print('   data=' + json.dumps(data, ensure_ascii=False)[:600])


def main():
    steps = []
    steps.append(('发布配置 v1', 'admin', {
        'action': 'admin.configPublish',
        'payload': json.dumps({'season': '20261202', 'tiers': 1}),
        'rolloutPercent': 100,
        'expectedVersion': '',
    }))
    steps.append(('读配置', 'config', {'action': 'config.get'}))
    steps.append(('ping', 'save', {'action': 'ping'}))
    steps.append(('写存档 A', 'save', {
        'action': 'save.put', 'schemaVersion': 1,
        'payload': json.dumps({'node': 6, 'hp': 52}),
        'clientUpdatedAt': 1700000000001, '__asOpenid': 'harness-a',
    }))
    steps.append(('读存档 A', 'save', {'action': 'save.get', '__asOpenid': 'harness-a'}))
    steps.append(('旧时间戳冲突', 'save', {
        'action': 'save.put', 'schemaVersion': 1,
        'payload': json.dumps({'node': 3}),
        'clientUpdatedAt': 1700000000000, '__asOpenid': 'harness-a',
    }))
    steps.append(('提交满血通关', 'rank', {
        'action': 'rank.submit', 'boardId': 'clear_time_d1', 'runId': 'acc-1',
        'difficulty': 1, 'node': 12, 'hp': 80, 'maxHp': 80,
        'turns': 20, 'durationMs': 600000, '__asOpenid': 'harness-a',
    }))
    steps.append(('榜单列表', 'rank', {'action': 'rank.list', 'boardId': 'clear_time_d1'}))
    steps.append(('另一身份编号', 'profile', {'action': 'profile.get', '__asOpenid': 'harness-b'}))
    steps.append(('建表自检', 'admin', {'action': 'admin.schemaStatus'}))

    for label, fn, payload in steps:
        res = invoke(fn, payload)
        show(label, res)


if __name__ == '__main__':
    main()
