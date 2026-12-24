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
if ACTION == 'unsell':  # 판매 중지: TERR에 적은 나라(쉼표로 여럿)만 끈다
    want = {x.strip().upper() for x in os.environ.get('TERR', '').split(',') if x.strip()} or sys.exit('TERR 없음')
    aid = api('GET', f'/v1/apps/{APP}/appAvailabilityV2')['data']['id']; path = f'/v2/appAvailabilities/{aid}/territoryAvailabilities?limit=200&include=territory&fields[territoryAvailabilities]=available,territory'; hit = []
    while path:
        j = api('GET', path); hit += [(t['id'], t['relationships']['territory']['data']['id'], t['attributes'].get('available')) for t in j['data'] if t['relationships']['territory']['data']['id'] in want]
        nx = (j.get('links') or {}).get('next'); path = nx.replace('https://api.appstoreconnect.apple.com', '') if nx else None
    for tid, code, on in hit:
        if on: api('PATCH', f'/v1/territoryAvailabilities/{tid}', {'data': {'type': 'territoryAvailabilities', 'id': tid, 'attributes': {'available': False}}})
        print('끔' if on else '이미 꺼짐', code)
    print('못 찾음', sorted(want - {h[1] for h in hit}) or '-'); time.sleep(5); show_avail(); sys.exit(0)
if ACTION == 'testers':  # 읽기만: 최근 빌드의 TestFlight 상태와 테스터 모둠(이메일은 찍지 않고 수와 상태만)
    for b in api('GET', f'/v1/builds?filter[app]={APP}&sort=-uploadedDate&limit=2&include=buildBetaDetail&fields[builds]=version,processingState,expired,buildBetaDetail')['data']:
        d = api('GET', f"/v1/builds/{b['id']}/buildBetaDetail")['data']['attributes']; print('build', b['attributes']['version'], b['attributes']['processingState'], d.get('internalBuildState'), d.get('externalBuildState'))
    for g in api('GET', f'/v1/apps/{APP}/betaGroups?limit=20')['data']:
        t = api('GET', f"/v1/betaGroups/{g['id']}/betaTesters?limit=50")['data']; x = g['attributes']
        print('group', x['name'], '· internal', x['isInternalGroup'], '· all builds', x.get('hasAccessToAllBuilds'), '· testers', len(t), [y['attributes'].get('state') for y in t])
    sys.exit(0)
if ACTION == 'meta':  # 상점 글 읽기: 앱 정보(이름·부제)와 최근 버전의 설명·키워드·새로운 기능
    for ai in api('GET', f'/v1/apps/{APP}/appInfos')['data']:
        print('APPINFO', ai['id'], ai['attributes'].get('state') or ai['attributes'].get('appStoreState'))
        for L in api('GET', f"/v1/appInfos/{ai['id']}/appInfoLocalizations?limit=50")['data']: print('INFO', json.dumps({'id': L['id'], **L['attributes']}, ensure_ascii=False))
    for v in versions()[:2]:
        for L in api('GET', f'/v1/appStoreVersions/{v[0]}/appStoreVersionLocalizations?limit=50')['data']: print('VER', v[1], json.dumps({'id': L['id'], **L['attributes']}, ensure_ascii=False))
    sys.exit(0)
if ACTION == 'iap':  # 읽기만: 결제 상품의 언어별 이름·설명(애플 결제 창에 보이는 글)
    for p in api('GET', f'/v1/apps/{APP}/inAppPurchasesV2?limit=50')['data']:
        print('IAP', p['attributes'].get('productId'), p['attributes'].get('state'), p['attributes'].get('name'))
        for L in api('GET', f"/v2/inAppPurchases/{p['id']}/inAppPurchaseLocalizations?limit=50")['data']: print('  ', json.dumps(L['attributes'], ensure_ascii=False))
    for g in api('GET', f'/v1/apps/{APP}/subscriptionGroups?limit=50')['data']:
        print('GROUP', g['attributes'].get('referenceName'))
        for L in api('GET', f"/v1/subscriptionGroups/{g['id']}/subscriptionGroupLocalizations?limit=50")['data']: print('  ', json.dumps(L['attributes'], ensure_ascii=False))
        for p in api('GET', f"/v1/subscriptionGroups/{g['id']}/subscriptions?limit=50")['data']:
            print('SUB', p['attributes'].get('productId'), p['attributes'].get('state'), p['attributes'].get('name'))
            for L in api('GET', f"/v1/subscriptions/{p['id']}/subscriptionLocalizations?limit=50")['data']: print('  ', json.dumps(L['attributes'], ensure_ascii=False))
    sys.exit(0)
if ACTION in ('iaptext', 'iapsubmit'):  # 결제 상품의 이름·설명(docs/iap-text.json)을 새 상품 버전에 담는다. iapsubmit이면 그 버전만 따로 심사에 낸다(앱 버전과 무관, 승인된 글은 심사 동안 그대로 보인다)
    T = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'docs', 'iap-text.json')))
    for p in api('GET', f'/v1/apps/{APP}/inAppPurchasesV2?limit=50')['data']:
        want = T.get(p['attributes']['productId']); print('IAP', p['attributes'].get('productId'), p['attributes'].get('inAppPurchaseType'), p['attributes'].get('state'))
        if not want: continue
        vs = api('GET', f"/v2/inAppPurchases/{p['id']}/versions?limit=50")['data']; print('  상품 버전', [x['attributes'].get('state') for x in vs])
        if any(x['attributes'].get('state') in ('READY_FOR_REVIEW', 'WAITING_FOR_REVIEW', 'IN_REVIEW') for x in vs): print('  이미 심사에 있음'); continue
        d = next((x for x in vs if x['attributes'].get('state') == 'PREPARE_FOR_SUBMISSION'), None)
        if not d: d = api('POST', '/v1/inAppPurchaseVersions', {'data': {'type': 'inAppPurchaseVersions', 'relationships': {'inAppPurchase': {'data': {'type': 'inAppPurchases', 'id': p['id']}}}}})['data']; print('  새 상품 버전 만듦')
        locs = lambda: {L['attributes']['locale']: L for L in api('GET', f"/v1/inAppPurchaseVersions/{d['id']}/localizations?limit=50")['data']}
        have = locs()
        for loc, x in want.items():
            if loc in have: continue
            api('POST', '/v2/inAppPurchaseLocalizations', {'data': {'type': 'inAppPurchaseLocalizations', 'attributes': {'locale': loc, **x}, 'relationships': {'version': {'data': {'type': 'inAppPurchaseVersions', 'id': d['id']}}}}})
        have = locs()
        for loc, L in have.items(): print('  ', loc, L['attributes'].get('name'), '|', L['attributes'].get('description'))
        bad = [l for l, x in want.items() if l not in have or have[l]['attributes'].get('name') != x['name'] or have[l]['attributes'].get('description') != x['description']]
        if bad: print('  글이 다름', bad); sys.exit(1)
        if ACTION == 'iaptext': continue
        r = api('POST', '/v1/reviewSubmissions', {'data': {'type': 'reviewSubmissions', 'attributes': {'platform': 'IOS'}, 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}})['data']['id']
        api('POST', '/v1/reviewSubmissionItems', {'data': {'type': 'reviewSubmissionItems', 'relationships': {'reviewSubmission': {'data': {'type': 'reviewSubmissions', 'id': r}}, 'inAppPurchaseVersion': {'data': {'type': 'inAppPurchaseVersions', 'id': d['id']}}}}})
        api('PATCH', f'/v1/reviewSubmissions/{r}', {'data': {'type': 'reviewSubmissions', 'id': r, 'attributes': {'submitted': True}}}); time.sleep(5)
        print('  심사 냄', api('GET', f"/v1/inAppPurchaseVersions/{d['id']}")['data']['attributes'].get('state')); show()
    sys.exit(0)
if ACTION == 'cancel':  # 심사 대기 중인 앱 버전(VER)을 뺀다. 이미 심사 중이거나 통과했으면 안 건드린다. 결제 상품 제출은 둔다
    v = next((x for x in versions() if x[1] == VER), None)
    if not v or v[2] != 'WAITING_FOR_REVIEW': print('뺄 수 없는 상태', v and v[2]); sys.exit(1)
    for sid, st in subs():
        inc = api('GET', f'/v1/reviewSubmissions/{sid}/items?limit=5&include=appStoreVersion').get('included') or []
        if st == 'WAITING_FOR_REVIEW' and v[0] in [x['id'] for x in inc]: api('PATCH', f'/v1/reviewSubmissions/{sid}', {'data': {'type': 'reviewSubmissions', 'id': sid, 'attributes': {'canceled': True}}}); print('취소', VER)
    time.sleep(20); show(); sys.exit(0)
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
def store():  # docs/store-text.json의 언어별 상점 글을 앱 정보(이름·부제·개인정보 URL)와 VER 버전(설명·키워드·홍보 문구·새로운 기능)에 적는다. 없는 언어는 만든다
    S = {k: x for k, x in json.load(open(os.path.join(os.path.dirname(__file__), '..', 'docs', 'store-text.json'), encoding='utf-8')).items() if k != '_'}
    v = next((x for x in versions() if x[1] == VER), None) or sys.exit(f'no version {VER}')
    info = [ai for ai in api('GET', f'/v1/apps/{APP}/appInfos')['data'] if (ai['attributes'].get('state') or ai['attributes'].get('appStoreState')) not in ('READY_FOR_DISTRIBUTION', 'READY_FOR_SALE')]
    for ai in info[:1]:
        have = {L['attributes']['locale']: L['id'] for L in api('GET', f"/v1/appInfos/{ai['id']}/appInfoLocalizations?limit=50")['data']}
        for loc, x in S.items():
            at = {'name': x['name'], 'subtitle': x['subtitle'], 'privacyPolicyUrl': x['privacyPolicyUrl']}
            if loc in have: api('PATCH', f'/v1/appInfoLocalizations/{have[loc]}', {'data': {'type': 'appInfoLocalizations', 'id': have[loc], 'attributes': at}})
            else: api('POST', '/v1/appInfoLocalizations', {'data': {'type': 'appInfoLocalizations', 'attributes': {'locale': loc, **at}, 'relationships': {'appInfo': {'data': {'type': 'appInfos', 'id': ai['id']}}}}})
            print('앱 정보', loc, '고침' if loc in have else '만듦')
    if not info: print('고칠 수 있는 앱 정보 없음(이름·부제는 새 버전을 만든 뒤에 바뀜)')
    cur = api('GET', f'/v1/appStoreVersions/{v[0]}/appStoreVersionLocalizations?limit=50')['data']; have = {L['attributes']['locale']: L['id'] for L in cur}
    urls = {k: u for k in ('supportUrl', 'marketingUrl') for u in [next((L['attributes'].get(k) for L in cur if L['attributes']['locale'] == 'ko'), None)] if u}  # 지원·홍보 주소는 한국어 것을 같이 쓴다(새 언어에 없으면 심사에 못 낸다)
    for loc, x in S.items():
        at = {**urls, **{k: x[k] for k in ('description', 'keywords', 'promotionalText', 'whatsNew')}}
        if loc in have: api('PATCH', f'/v1/appStoreVersionLocalizations/{have[loc]}', {'data': {'type': 'appStoreVersionLocalizations', 'id': have[loc], 'attributes': at}})
        else:
            api('POST', '/v1/appStoreVersionLocalizations', {'data': {'type': 'appStoreVersionLocalizations', 'attributes': {'locale': loc, **at}, 'relationships': {'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': v[0]}}}}})
        print('버전 글', VER, loc, '고침' if loc in have else '만듦')
if ACTION == 'store': store(); sys.exit(0)
def shots():  # brand/store의 아이폰 스크린샷(iphone63-*.jpg)을 VER 버전의 언어마다 올린다. 한국어는 brand/store, 그 밖은 brand/store/<언어>. 아이패드(ipad13-*.jpg)도 언어마다 올린다
    import hashlib, glob
    root = os.path.join(os.path.dirname(__file__), '..', 'brand', 'store'); DIR = {'ko': '', 'en-US': 'en', 'en-GB': 'en', 'zh-Hans': 'zh-Hans', 'zh-Hant': 'zh-Hant', 'ja': 'ja', 'es-ES': 'es', 'es-MX': 'es', 'de-DE': 'de', 'fr-FR': 'fr'}
    v = next((x for x in versions() if x[1] == VER), None) or sys.exit(f'no version {VER}')
    locs = {L['attributes']['locale']: L['id'] for L in api('GET', f'/v1/appStoreVersions/{v[0]}/appStoreVersionLocalizations?limit=50')['data']}
    sets = lambda lid: {x['attributes']['screenshotDisplayType']: x['id'] for x in api('GET', f'/v1/appStoreVersionLocalizations/{lid}/appScreenshotSets?limit=50')['data']}
    typ = next((t for t in sets(locs['ko']) if 'IPHONE' in t), 'APP_IPHONE_67'); pad = next((t for t in sets(locs['ko']) if 'IPAD' in t), 'APP_IPAD_PRO_3GEN_129'); print('아이폰 칸', typ, '아이패드 칸', pad)
    for loc, sub in DIR.items():
        if loc not in locs: print('언어 없음', loc); continue
        for kind, pat in [(typ, 'iphone63-*.jpg'), (pad, 'ipad13-*.jpg')]:
            files = sorted(glob.glob(os.path.join(root, sub, pat)))
            if not files: print('스크린샷 없음(그 언어는 한국어 것이 보인다)', loc, kind); continue
            sid = sets(locs[loc]).get(kind) or api('POST', '/v1/appScreenshotSets', {'data': {'type': 'appScreenshotSets', 'attributes': {'screenshotDisplayType': kind}, 'relationships': {'appStoreVersionLocalization': {'data': {'type': 'appStoreVersionLocalizations', 'id': locs[loc]}}}}})['data']['id']
            for old in api('GET', f'/v1/appScreenshotSets/{sid}/appScreenshots?limit=20')['data']: api('DELETE', f"/v1/appScreenshots/{old['id']}")
            for f in files:
                data = open(f, 'rb').read()
                r = api('POST', '/v1/appScreenshots', {'data': {'type': 'appScreenshots', 'attributes': {'fileName': os.path.basename(f), 'fileSize': len(data)}, 'relationships': {'appScreenshotSet': {'data': {'type': 'appScreenshotSets', 'id': sid}}}}})['data']
                for op in r['attributes']['uploadOperations']:
                    q = urllib.request.Request(op['url'], method=op['method'], data=data[op['offset']:op['offset'] + op['length']], headers={h['name']: h['value'] for h in op['requestHeaders']}); urllib.request.urlopen(q).read()
                api('PATCH', f"/v1/appScreenshots/{r['id']}", {'data': {'type': 'appScreenshots', 'id': r['id'], 'attributes': {'uploaded': True, 'sourceFileChecksum': hashlib.md5(data).hexdigest()}}})
            print('스크린샷', loc, kind, len(files), '장')
    time.sleep(40)
    for loc, lid in locs.items():
        for t, sid in sets(lid).items(): print('확인', loc, t, [x['attributes']['assetDeliveryState']['state'] for x in api('GET', f'/v1/appScreenshotSets/{sid}/appScreenshots?limit=20')['data']])
def mkver():
    if not next((x for x in versions() if x[1] == VER), None):
        api('POST', '/v1/appStoreVersions', {'data': {'type': 'appStoreVersions', 'attributes': {'platform': 'IOS', 'versionString': VER, 'releaseType': 'MANUAL'}, 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}}); time.sleep(5); print('버전 만듦', VER)
if ACTION == 'shots': shots(); sys.exit(0)
if ACTION == 'prepare': mkver(); store(); shots(); sys.exit(0)  # 심사에 내지 않고 버전·상점 글·스크린샷만 준비
if ACTION == 'submit':  # 새 버전을 만들고(없으면) docs/store-text.json의 상점 글을 적은 뒤 아래 swap 길로 빌드를 붙여 심사에 낸다(수동 출시)
    v = next((x for x in versions() if x[1] == VER), None)
    if not v:
        api('POST', '/v1/appStoreVersions', {'data': {'type': 'appStoreVersions', 'attributes': {'platform': 'IOS', 'versionString': VER, 'releaseType': 'MANUAL'}, 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}}); time.sleep(5)
        print('버전 만듦', VER)
    store()
    ACTION = 'swap'
if ACTION != 'swap': sys.exit(0)
v = next((x for x in versions() if x[1] == VER), None)
if not v: print('버전 없음', VER); sys.exit(1)
if v[2] == 'IN_REVIEW': print('지금 심사 중이라 건드리지 않음'); sys.exit(1)
if v[2] not in ('WAITING_FOR_REVIEW', 'PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'READY_FOR_REVIEW', 'REJECTED', 'METADATA_REJECTED'): print('바꿀 수 없는 상태', v[2]); sys.exit(1)
bj = api('GET', f'/v1/builds?filter[app]={APP}&filter[version]={BUILD}&filter[preReleaseVersion.version]={VER}&limit=1')['data']
if not bj or bj[0]['attributes'].get('processingState') != 'VALID': print('빌드가 준비되지 않음', BUILD); sys.exit(1)
draft = next((sid for sid, st in subs() if st == 'READY_FOR_REVIEW' and not api('GET', f'/v1/reviewSubmissions/{sid}/items?limit=5')['data']), None)  # 앞선 실패로 남은 빈 제출은 취소가 안 되니 그대로 이어 쓴다
keep = set()  # 앱 버전이 없는 제출(결제 상품 등)은 그대로 둔다
for sid, st in subs():
    if sid != draft and not api('GET', f'/v1/reviewSubmissions/{sid}/items?limit=5&include=appStoreVersion').get('included'): print('앱 버전이 없는 제출(결제 상품 등)은 둠', st); keep.add(sid); continue
    if sid != draft and st in ('WAITING_FOR_REVIEW', 'READY_FOR_REVIEW', 'UNRESOLVED_ISSUES'): api('PATCH', f'/v1/reviewSubmissions/{sid}', {'data': {'type': 'reviewSubmissions', 'id': sid, 'attributes': {'canceled': True}}}); print('취소', st)
for _ in range(40):
    if not [x for x in subs() if x[0] != draft and x[0] not in keep]: break
    time.sleep(6)
else: print('취소가 끝나지 않음'); show(); sys.exit(1)
api('PATCH', f'/v1/appStoreVersions/{v[0]}/relationships/build', {'data': {'type': 'builds', 'id': bj[0]['id']}})
if v[3] != 'MANUAL': api('PATCH', f'/v1/appStoreVersions/{v[0]}', {'data': {'type': 'appStoreVersions', 'id': v[0], 'attributes': {'releaseType': 'MANUAL'}}})
s = draft or api('POST', '/v1/reviewSubmissions', {'data': {'type': 'reviewSubmissions', 'attributes': {'platform': 'IOS'}, 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}})['data']['id']
api('POST', '/v1/reviewSubmissionItems', {'data': {'type': 'reviewSubmissionItems', 'relationships': {'reviewSubmission': {'data': {'type': 'reviewSubmissions', 'id': s}}, 'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': v[0]}}}}})
api('PATCH', f'/v1/reviewSubmissions/{s}', {'data': {'type': 'reviewSubmissions', 'id': s, 'attributes': {'submitted': True}}})
time.sleep(8); print('--- 제출 뒤'); show()
