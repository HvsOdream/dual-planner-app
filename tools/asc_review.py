# App Store 심사 상태 보기 / 심사 중인 빌드 바꿔 다시 제출(수동 출시 유지). 손으로 돌리는 워크플로(asc-review.yml)에서만 쓴다.
import os, sys, time, json, jwt, urllib.request, urllib.error
APP = '6839877220'; ACTION = os.environ['ACTION']; BUILD = os.environ.get('BUILD', '').strip(); VER = os.environ.get('VER', '').strip()
def _key():
    import re, textwrap
    b = re.sub(r'-----[A-Z ]+-----|\\n|\s', '', os.environ['ASC_KEY_P8'])  # 줄바꿈이 뭉개져 들어와도 읽는다
    return '-----BEGIN PRIVATE KEY-----\n' + '\n'.join(textwrap.wrap(b, 64)) + '\n-----END PRIVATE KEY-----\n'
def tok(): return jwt.encode({'iss': os.environ['ASC_ISSUER_ID'], 'iat': int(time.time()), 'exp': int(time.time()) + 900, 'aud': 'appstoreconnect-v1'}, _key(), algorithm='ES256', headers={'kid': os.environ['ASC_KEY_ID']})
def api(m, path, body=None):
    r = urllib.request.Request('https://api.appstoreconnect.apple.com' + path, method=m, data=json.dumps(body).encode() if body else None, headers={'Authorization': 'Bearer ' + tok(), 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(r) as f: t = f.read(); return json.loads(t) if t else {}
    except urllib.error.HTTPError as e: print('HTTP', e.code, m, path, e.read().decode()[:800]); sys.exit(1)
def versions():
    j = api('GET', f'/v1/apps/{APP}/appStoreVersions?filter[platform]=IOS&limit=5&include=build&fields[builds]=version')
    b = {x['id']: x['attributes']['version'] for x in j.get('included', [])}
    return [(v['id'], v['attributes']['versionString'], v['attributes'].get('appVersionState') or v['attributes'].get('appStoreState'), v['attributes'].get('releaseType'), b.get(((v['relationships'].get('build') or {}).get('data') or {}).get('id'))) for v in j['data']]
def subs(): return [(s['id'], s['attributes']['state']) for s in api('GET', f'/v1/reviewSubmissions?filter[app]={APP}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES,CANCELING&limit=10')['data']]
def show(): 
    for v in versions(): print('version', v[1], '·', v[2], '·', v[3], '· build', v[4])
    for s in subs(): print('submission', s[1])
show()
def avail():
    aid = api('GET', f'/v1/apps/{APP}/appAvailabilityV2')['data']['id']; out = []; path = f'/v2/appAvailabilities/{aid}/territoryAvailabilities?limit=200&fields[territoryAvailabilities]=available,contentStatuses,releaseDate'
    while path:
        j = api('GET', path); out += [(t['id'], t['attributes'].get('available'), ','.join(t['attributes'].get('contentStatuses') or [])) for t in j['data']]
        nx = (j.get('links') or {}).get('next'); path = nx.replace('https://api.appstoreconnect.apple.com', '') if nx else None
    return out
def show_avail():
    a = avail(); on = [x for x in a if x[1]]; st = {}
    for x in a: st[x[2]] = st.get(x[2], 0) + 1
    print('territories', len(a), '· available', len(on), '·', st)
show_avail()
if ACTION == 'territories':  # 나라별 판매 상태(나라 코드 · 켜짐 · 막힌 이유)
    aid = api('GET', f'/v1/apps/{APP}/appAvailabilityV2')['data']['id']; path = f'/v2/appAvailabilities/{aid}/territoryAvailabilities?limit=200&include=territory&fields[territoryAvailabilities]=available,contentStatuses,territory'
    while path:
        j = api('GET', path)
        for t in j['data']: print('T', t['relationships']['territory']['data']['id'], t['attributes'].get('available'), ','.join(t['attributes'].get('contentStatuses') or []))
        nx = (j.get('links') or {}).get('next'); path = nx.replace('https://api.appstoreconnect.apple.com', '') if nx else None
    sys.exit(0)
if ACTION == 'meta':  # 상점 글 읽기: 앱 정보(이름·부제)와 최근 버전의 설명·키워드·새로운 기능
    for ai in api('GET', f'/v1/apps/{APP}/appInfos')['data']:
        print('APPINFO', ai['id'], ai['attributes'].get('state') or ai['attributes'].get('appStoreState'))
        for L in api('GET', f"/v1/appInfos/{ai['id']}/appInfoLocalizations?limit=50")['data']: print('INFO', json.dumps({'id': L['id'], **L['attributes']}, ensure_ascii=False))
    for v in versions()[:2]:
        for L in api('GET', f'/v1/appStoreVersions/{v[0]}/appStoreVersionLocalizations?limit=50')['data']: print('VER', v[1], json.dumps({'id': L['id'], **L['attributes']}, ensure_ascii=False))
    sys.exit(0)
if ACTION == 'release':  # 심사 통과한 버전을 스토어에 낸다(수동 출시)
    v = next((x for x in versions() if x[1] == VER), None)
    if not v or v[2] != 'PENDING_DEVELOPER_RELEASE': print('출시할 수 없는 상태', v and v[2]); sys.exit(1)
    api('POST', '/v1/appStoreVersionReleaseRequests', {'data': {'type': 'appStoreVersionReleaseRequests', 'relationships': {'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': v[0]}}}}})
    time.sleep(10); print('--- 출시 요청 뒤'); show(); sys.exit(0)
if ACTION == 'sell':  # 판매 재개: 꺼 둔 나라를 다시 켠다
    off = [x for x in avail() if not x[1]]; print('켤 나라', len(off))
    for tid, _, _ in off: api('PATCH', f'/v1/territoryAvailabilities/{tid}', {'data': {'type': 'territoryAvailabilities', 'id': tid, 'attributes': {'available': True}}})
    time.sleep(8); print('--- 판매 재개 뒤'); show(); show_avail(); sys.exit(0)
if ACTION == 'auto':  # 심사를 통과하면 바로 스토어에 나가게 한다(자동 출시). swap을 다시 돌리면 수동으로 돌아간다
    v = next((x for x in versions() if x[1] == VER), None) or sys.exit(f'no version {VER}')
    api('PATCH', f'/v1/appStoreVersions/{v[0]}', {'data': {'type': 'appStoreVersions', 'id': v[0], 'attributes': {'releaseType': 'AFTER_APPROVAL'}}})
    print('--- 바꾼 뒤'); show(); sys.exit(0)
if ACTION == 'submit':  # 새 버전을 만들고(없으면) 「새로운 기능」을 채운 뒤 아래 swap 길로 빌드를 붙여 심사에 낸다(수동 출시)
    NEW = {'ko': '• Claude 커넥터 목록에서 「연결」 한 번으로 AI 비서를 연결해요.\n• 시작할 때 아침 알림을 켤지 물어봐요.\n• 자잘한 문구를 다듬었어요.',
           'en': '• Connect your AI assistant in one tap from the Claude connector directory.\n• Setup now asks whether to turn on the morning alert.\n• Small wording fixes.',
           'zh-Hans': '• 在 Claude 连接器目录中点一下“连接”即可连上 AI 助手。\n• 开始设置时会询问是否打开早晨提醒。\n• 修饰了一些文字。',
           'zh-Hant': '• 在 Claude 連接器目錄中點一下「連接」即可連上 AI 助理。\n• 開始設定時會詢問是否開啟早晨提醒。\n• 修飾了一些文字。'}
    v = next((x for x in versions() if x[1] == VER), None)
    if not v:
        api('POST', '/v1/appStoreVersions', {'data': {'type': 'appStoreVersions', 'attributes': {'platform': 'IOS', 'versionString': VER, 'releaseType': 'MANUAL'}, 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}}); time.sleep(5)
        v = next((x for x in versions() if x[1] == VER), None); print('버전 만듦', VER)
    for L in api('GET', f'/v1/appStoreVersions/{v[0]}/appStoreVersionLocalizations?limit=50')['data']:
        loc = L['attributes']['locale']; t = NEW.get(loc) or NEW.get(loc.split('-')[0]) or NEW['en']
        api('PATCH', f"/v1/appStoreVersionLocalizations/{L['id']}", {'data': {'type': 'appStoreVersionLocalizations', 'id': L['id'], 'attributes': {'whatsNew': t}}}); print('새로운 기능', loc)
    ACTION = 'swap'
if ACTION != 'swap': sys.exit(0)
v = next((x for x in versions() if x[1] == VER), None)
if not v: print('버전 없음', VER); sys.exit(1)
if v[2] == 'IN_REVIEW': print('지금 심사 중이라 건드리지 않음'); sys.exit(1)
if v[2] not in ('WAITING_FOR_REVIEW', 'PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'READY_FOR_REVIEW', 'REJECTED', 'METADATA_REJECTED'): print('바꿀 수 없는 상태', v[2]); sys.exit(1)
bj = api('GET', f'/v1/builds?filter[app]={APP}&filter[version]={BUILD}&filter[preReleaseVersion.version]={VER}&limit=1')['data']
if not bj or bj[0]['attributes'].get('processingState') != 'VALID': print('빌드가 준비되지 않음', BUILD); sys.exit(1)
for sid, st in subs():
    if st in ('WAITING_FOR_REVIEW', 'READY_FOR_REVIEW', 'UNRESOLVED_ISSUES'): api('PATCH', f'/v1/reviewSubmissions/{sid}', {'data': {'type': 'reviewSubmissions', 'id': sid, 'attributes': {'canceled': True}}}); print('취소', st)
for _ in range(40):
    if not subs(): break
    time.sleep(6)
else: print('취소가 끝나지 않음'); show(); sys.exit(1)
api('PATCH', f'/v1/appStoreVersions/{v[0]}/relationships/build', {'data': {'type': 'builds', 'id': bj[0]['id']}})
if v[3] != 'MANUAL': api('PATCH', f'/v1/appStoreVersions/{v[0]}', {'data': {'type': 'appStoreVersions', 'id': v[0], 'attributes': {'releaseType': 'MANUAL'}}})
s = api('POST', '/v1/reviewSubmissions', {'data': {'type': 'reviewSubmissions', 'attributes': {'platform': 'IOS'}, 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}})['data']['id']
api('POST', '/v1/reviewSubmissionItems', {'data': {'type': 'reviewSubmissionItems', 'relationships': {'reviewSubmission': {'data': {'type': 'reviewSubmissions', 'id': s}}, 'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': v[0]}}}}})
api('PATCH', f'/v1/reviewSubmissions/{s}', {'data': {'type': 'reviewSubmissions', 'id': s, 'attributes': {'submitted': True}}})
time.sleep(8); print('--- 제출 뒤'); show()
