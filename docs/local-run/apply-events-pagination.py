"""Install the reviewed event pagination patch on the local 0efde3c preview."""
from datetime import datetime
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request

workspace=Path(__file__).resolve().parents[2]
site=workspace.parent/'Dormly-local'
runtime=workspace.parent/'Dormly-local-runtime'
patch=workspace/'changes/events-pagination.patch'
source='0efde3c9e6f89c28c72c44274ef1e6d40a31d911'
files=['server/modules/events.ts','client/social.js','client/home.js']
launcher=Path(__file__).with_name('site.py')
hidden=subprocess.CREATE_NO_WINDOW

def run(command,**kwargs):
    return subprocess.run(command,check=True,creationflags=hidden,**kwargs)

def output(command):
    return subprocess.check_output(command,creationflags=hidden,text=True).strip()

if output(['git','-C',str(site),'rev-parse','HEAD'])!=source:
    raise SystemExit('This patch requires the reviewed 0efde3c version; no files changed')
if output(['git','-C',str(site),'status','--porcelain']):
    raise SystemExit('Preview has local changes. Preserve/review them before applying; no files changed')
run(['git','-C',str(site),'apply','--check',str(patch)])
backup=runtime/'backups'/('before-events-pagination-'+datetime.now().strftime('%Y%m%d-%H%M%S'))
backup.mkdir(parents=True)
for name in files:
    destination=backup/name
    destination.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(site/name,destination)
docker=Path.home()/'AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe'
db=['exec','dormly-manual-local-db-1']
query="""SELECT json_build_object('users',(SELECT count(*) FROM users),'blocks',(SELECT count(*) FROM blocks),
 'memberships',(SELECT count(*) FROM block_memberships),'events',(SELECT count(*) FROM events),
 'membershipFingerprint',(SELECT md5(coalesce(string_agg(to_jsonb(m)::text,'|' ORDER BY m.id::text),'')) FROM block_memberships m))::text"""
# Tables are checked before stopping anything. No application rows are modified here.
def snapshot():
    return json.loads(output([str(docker),*db,'psql','-U','dormly','-d','dormly','-At','-c',query]))
before=snapshot()
with (backup/'database.dump').open('wb') as stream:
    run([str(docker),*db,'pg_dump','-U','dormly','-d','dormly','-Fc'],stdout=stream)
config_hash=hashlib.sha256((site/'config/.env').read_bytes()).hexdigest()
run([sys.executable,'-X','utf8',str(launcher),'stop'])
try:
    run(['git','-C',str(site),'apply',str(patch)])
    run([sys.executable,'-X','utf8',str(launcher),'start'])
    for url in ['http://127.0.0.1:3000/api/v1/health/ready','http://127.0.0.1:3000/login','http://127.0.0.1:18025']:
        with urllib.request.urlopen(url,timeout=10) as response:
            if response.status!=200:raise RuntimeError('Preview endpoint is unavailable')
    after=snapshot()
    config_preserved=config_hash==hashlib.sha256((site/'config/.env').read_bytes()).hexdigest()
    if before!=after or not config_preserved:raise RuntimeError('Preview data or configuration changed; inspect backup')
except Exception:
    run([sys.executable,'-X','utf8',str(launcher),'stop'])
    for name in files:shutil.copy2(backup/name,site/name)
    run([sys.executable,'-X','utf8',str(launcher),'start'])
    raise
result=dict(sourceCommit=source,patch='changes/events-pagination.patch',patchSha256=hashlib.sha256(patch.read_bytes()).hexdigest(),
 installedAt=datetime.now().astimezone().isoformat(),backup=str(backup),before=before,after=after,configPreserved=config_preserved,
 files={name:hashlib.sha256((site/name).read_bytes()).hexdigest() for name in files},ready=True)
(runtime/'events-pagination-feature.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False,indent=2))
