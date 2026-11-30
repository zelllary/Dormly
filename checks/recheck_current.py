"""Reproduce QA in a fresh archive and disposable headless Edge profiles.

Run from the workspace using Python 3.12+ with Edge installed. No dependencies.
Ports 8765 and 9335 must be free. Only created child processes are terminated.
Source is a snapshot of the current workspace, identified by source-hashes.json.
"""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output',required=True,type=Path)
parser.add_argument('--extra-only',action='store_true')
parser.add_argument('--edge',type=Path,default=Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'))
args=parser.parse_args()
workspace=Path.cwd()
evidence=args.output.resolve()
if evidence.is_relative_to(workspace):
    parser.error('--output must be outside the repository workspace')
evidence.mkdir(parents=True,exist_ok=True)
if not args.edge.is_file():raise SystemExit('Edge not found; provide --edge with the installed executable')
for port in (8765,9335):
    with socket.socket() as probe:
        try:probe.bind(('127.0.0.1',port))
        except OSError:raise SystemExit(f'Port {port} is in use; no existing service/browser was touched')
if args.extra_only and not (evidence/'baseline-results.json').is_file():
    raise SystemExit('Extra-only mode requires an existing baseline report')
previous_files=[evidence/name for name in ('extra-results.json','extra-output.txt','run-metadata.json') if (evidence/name).is_file()]
if previous_files:
    index=1
    while (evidence/('attempt-'+str(index))).exists():index+=1
    backup=evidence/('attempt-'+str(index))
    backup.mkdir()
    for existing in previous_files:shutil.copyfile(existing,backup/existing.name)

root=Path(tempfile.mkdtemp(prefix='dormly-qa-repeat-'))
for item in workspace.iterdir():
    if item.is_file() and item.suffix in ('.html','.css','.js'):
        shutil.copy2(item,root/item.name)
for folder in ('assets','checks','client'):
    shutil.copytree(workspace/folder,root/folder)
source_hashes={str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob('*') if p.is_file()}
(evidence/'source-hashes.json').write_text(json.dumps(source_hashes,indent=2),encoding='utf-8')
hidden=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0
server=None
browser_version=None

def wait_for(url):
    deadline=time.monotonic()+25
    while True:
        try:
            with urllib.request.urlopen(url,timeout=1) as response:return response.read()
        except Exception:
            if time.monotonic()>=deadline:raise RuntimeError('Local test endpoint did not become ready: '+url)
            time.sleep(.2)

def run_browser(label,command):
    global browser_version
    browser=None
    try:
        with (root/(label+'-edge.log')).open('w') as log:
            browser=subprocess.Popen([str(args.edge),'--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=9335','--remote-debugging-address=127.0.0.1','--remote-allow-origins=http://localhost:9335','--user-data-dir='+str(root/(label+'-profile')),'about:blank'],stdout=log,stderr=subprocess.STDOUT,creationflags=hidden)
            browser_version=json.loads(wait_for('http://127.0.0.1:9335/json/version')).get('Browser')
            result=subprocess.run(command,cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf-8',timeout=240)
            (evidence/(label+'-output.txt')).write_text(result.stdout,encoding='utf-8')
            print(result.stdout,end='',flush=True)
            return result.returncode
    finally:
        stop(browser)

def stop(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)

try:
    print('SOURCE current workspace snapshot',flush=True)
    with (root/'server.log').open('w') as log:
        server=subprocess.Popen([sys.executable,'-m','http.server','8765','--bind','127.0.0.1','--directory',str(root)],stdout=log,stderr=subprocess.STDOUT,creationflags=hidden)
        wait_for('http://127.0.0.1:8765/index.html')
        if not args.extra_only:
            code=run_browser('baseline',[sys.executable,'-X','utf8',str(root/'checks'/'prototype_browser_check.py'),'--output',str(evidence)])
            if code:raise SystemExit('Baseline script stopped; see baseline-output.txt')
        extra_script=workspace/'Dormly-modules/docs/qa/tools/prototype_extra_checks.py'
        extra_code=run_browser('extra',[sys.executable,'-X','utf8',str(extra_script),'--source',str(root),'--output',str(evidence)])
        metadata=dict(date=datetime.now(timezone(timedelta(hours=3))).date().isoformat(),timezone='Europe/Moscow',sourceCommit=None,sourceRef='current workspace snapshot; see source-hashes.json',browser=browser_version,python=sys.version,extraExitCode=extra_code,extraScriptSha256=hashlib.sha256(extra_script.read_bytes()).hexdigest(),temporaryCheckout=str(root),baselineReused=args.extra_only)
        (evidence/'run-metadata.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2),encoding='utf-8')
        if extra_code:raise SystemExit('Extra script stopped; see extra-output.txt')
        report=json.loads((evidence/'extra-results.json').read_text(encoding='utf-8'))
        report['sourceCommit']=None
        report['sourceVersion']='current workspace snapshot; see source-hashes.json'
        (evidence/'extra-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        failed=sum(case['status']=='failed' for case in report['observations'])
        blocked=sum(case['status']=='blocked' for case in report['observations'])
        print('RESULT',json.dumps(dict(failed=failed,blocked=blocked)),flush=True)
        raise SystemExit(1 if failed or blocked else 0)
finally:
    stop(server)
