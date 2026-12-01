"""Start/stop the isolated, persistent Dormly preview on this Windows computer."""
import argparse
import ctypes
from datetime import datetime
from ctypes import wintypes
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import time
import urllib.request

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('action',choices=['start','stop','status','update'])
parser.add_argument('--ref',help='Revision for an explicit update; starts otherwise reuse the saved version')
args=parser.parse_args()
workspace=Path(__file__).resolve().parents[2]
site=workspace.parent/'Dormly-local'
runtime=workspace.parent/'Dormly-local-runtime'
cache=Path(os.environ['LOCALAPPDATA'])/'Temp'/'dormly-platform-qa-20261128-5elcgbw4'
docker=Path(os.environ['LOCALAPPDATA'])/'Programs'/'DockerDesktop'/'resources'/'bin'/'docker.exe'
state_file=runtime/'processes.json'
state=json.loads(state_file.read_text(encoding='utf-8')) if state_file.exists() else {}
hidden=subprocess.CREATE_NO_WINDOW
node_dir=runtime/'node'
node=node_dir/'node.exe'
compose=[str(docker),'compose','--project-name','dormly-manual-local','--env-file',str(site/'config'/'.env'),'-f',str(runtime/'compose.yml')]

# Match the process creation time before stopping it, so reused PIDs are safe.
kernel=ctypes.WinDLL('kernel32',use_last_error=True)
kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD]
kernel.OpenProcess.restype=wintypes.HANDLE
kernel.GetProcessTimes.argtypes=[wintypes.HANDLE,ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME)]
kernel.CloseHandle.argtypes=[wintypes.HANDLE]
def birth(pid):
    handle=kernel.OpenProcess(0x1000,False,pid)
    if not handle:return None
    try:
        values=[wintypes.FILETIME() for _ in range(4)]
        if not kernel.GetProcessTimes(handle,*[ctypes.byref(v) for v in values]):return None
        return values[0].dwHighDateTime<<32|values[0].dwLowDateTime
    finally:kernel.CloseHandle(handle)

def alive(name):
    entry=state.get(name,{})
    return bool(entry.get('created') and birth(entry['pid'])==entry['created'])

def save():
    runtime.mkdir(parents=True,exist_ok=True)
    state_file.write_text(json.dumps(state,ensure_ascii=False,indent=2),encoding='utf-8')

def run(label,command,env=None,timeout=180):
    print(label,flush=True)
    with (runtime/(label+'.log')).open('w',encoding='utf-8') as log:
        result=subprocess.run(command,cwd=site if site.exists() else workspace,env=env,stdout=log,stderr=subprocess.STDOUT,creationflags=hidden,timeout=timeout)
    if result.returncode:raise RuntimeError(label+' failed; inspect '+str(runtime/(label+'.log')))

def free(port):
    with socket.socket() as probe:
        try:probe.bind(('127.0.0.1',port))
        except OSError:raise RuntimeError(f'Port {port} is occupied; no existing process was stopped')

def wait_http(url,timeout=40):
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        try:
            with urllib.request.urlopen(url,timeout=2) as response:
                if response.status==200:return
        except Exception:time.sleep(.3)
    raise RuntimeError('Endpoint did not become ready: '+url)

def background(name,command,env):
    if alive(name):return
    with (runtime/(name+'.log')).open('a',encoding='utf-8') as log:
        process=subprocess.Popen(command,cwd=site,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.DETACHED_PROCESS|subprocess.CREATE_NEW_PROCESS_GROUP)
    state[name]={'pid':process.pid,'created':birth(process.pid)}
    save()
    time.sleep(.3)
    if not alive(name):raise RuntimeError(name+' exited; inspect '+str(runtime/(name+'.log')))

def stop_processes():
    for name in ('worker','api','mail'):
        if alive(name):os.kill(state[name]['pid'],signal.SIGTERM)
        state.pop(name,None)
    save()

if args.action=='status':
    print(json.dumps({'site':'http://127.0.0.1:3000/register','mail':'http://127.0.0.1:18025','processes':{name:alive(name) for name in ('api','worker','mail')},'folder':str(site)},ensure_ascii=False,indent=2))
elif args.action=='stop':
    stop_processes()
    if (runtime/'compose.yml').exists():run('stop-database',compose+['stop'])
    print('Stopped. Database and mail are preserved.',flush=True)
else:
    runtime.mkdir(parents=True,exist_ok=True)
    if not docker.is_file():raise SystemExit('Docker Desktop executable not found')
    run('docker-engine',[str(docker),'version','--format','{{json .Server}}'],timeout=30)
    selected_ref=(args.ref or 'origin/developer') if args.action=='update' else (state.get('sourceCommit') or args.ref or 'origin/developer')
    source=subprocess.check_output(['git','-C',str(workspace),'rev-parse',selected_ref],text=True,creationflags=hidden).strip()
    if not site.exists():
        run('create-worktree',['git','-C',str(workspace),'worktree','add','--detach',str(site),source])
    else:
        head=subprocess.check_output(['git','-C',str(site),'rev-parse','HEAD'],text=True,creationflags=hidden).strip()
        if head!=source:
            if args.action!='update':raise SystemExit('Existing preview uses another revision; use the explicit update action')
            changes=subprocess.check_output(['git','-C',str(site),'status','--porcelain'],text=True,creationflags=hidden).strip()
            if changes:raise SystemExit('Preview has local source changes; update stopped without replacing them')
            # Keep the same database/credentials and snapshot it before migrations.
            run('prepare-database',compose+['up','-d','--wait'],timeout=180)
            stop_processes()
            backups=runtime/'backups'
            backups.mkdir(exist_ok=True)
            backup=backups/('before-update-'+datetime.now().strftime('%Y%m%d-%H%M%S')+'.dump')
            print('Backing up the existing local database',flush=True)
            with backup.open('wb') as stream:
                result=subprocess.run(compose+['exec','-T','db','pg_dump','-U','dormly','-d','dormly','-Fc'],stdout=stream,stderr=subprocess.PIPE,creationflags=hidden,timeout=90)
            if result.returncode:raise SystemExit('Database backup failed; source was not updated')
            state['lastBackup']=str(backup)
            save()
            run('update-worktree',['git','-C',str(site),'checkout','--detach',source])
            state['sourceCommit']=source
            save()
    if not node.is_file():
        available=next(cache.glob('node-v24*-win-x64'),None)
        if available is None:raise SystemExit('Portable Node 24 cache not found; Node setup is needed')
        shutil.copytree(available,node_dir,dirs_exist_ok=True)
    mail_exe=runtime/'mailpit.exe'
    if not mail_exe.exists():shutil.copy2(cache/'native-mailpit'/'mailpit.exe',mail_exe)
    npm=node_dir/'node_modules'/'npm'/'bin'/'npm-cli.js'
    env=os.environ.copy()
    env['PATH']=str(node_dir)+os.pathsep+env.get('PATH','')
    env.pop('NODE_OPTIONS',None)
    if not (site/'node_modules'/'tsx').exists():
        cached=cache/'checkout'
        if (cached/'node_modules').exists() and (cached/'package-lock.json').read_bytes()==(site/'package-lock.json').read_bytes():
            print('Copying dependencies from the verified matching lockfile cache',flush=True)
            shutil.copytree(cached/'node_modules',site/'node_modules',dirs_exist_ok=True)
        else:run('install-dependencies',[str(node),str(npm),'ci','--no-audit','--no-fund'],env,timeout=600)
    config=site/'config'/'.env'
    if not config.exists():
        password=secrets.token_hex(24)
        config.write_text('NODE_ENV=development\nPORT=3000\nBIND_HOST=127.0.0.1\nAPP_ORIGIN=http://127.0.0.1:3000\nDATABASE_URL=postgresql://dormly:'+password+'@127.0.0.1:15434/dormly\nPOSTGRES_PASSWORD='+password+'\nSMTP_HOST=127.0.0.1\nSMTP_PORT=11025\nMAIL_FROM=Dormly <dormly@example.test>\nMAIL_JOB_KEY='+secrets.token_hex(32)+'\n',encoding='utf-8')
    # Node's env-file must use this site's own values, rather than inherited ones.
    for line in config.read_text(encoding='utf-8').splitlines():
        if '=' in line and not line.startswith('#'):env.pop(line.split('=',1)[0],None)
    compose_file=runtime/'compose.yml'
    if not compose_file.exists():
        compose_file.write_text('services:\n  db:\n    image: postgres:18\n    environment:\n      POSTGRES_USER: dormly\n      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Missing local password}\n      POSTGRES_DB: dormly\n    ports: ["127.0.0.1:15434:5432"]\n    volumes: ["database:/var/lib/postgresql"]\n    healthcheck:\n      test: ["CMD-SHELL", "pg_isready -U dormly -d dormly"]\n      interval: 2s\n      timeout: 2s\n      retries: 30\nvolumes:\n  database:\n',encoding='utf-8')
    if not alive('api'):free(3000)
    if not alive('mail'):
        free(11025)
        free(18025)
    run('start-database',compose+['up','-d','--wait'],timeout=180)
    run('migrate',[str(node),str(npm),'run','db:migrate'],env)
    scripts=json.loads((site/'package.json').read_text(encoding='utf-8'))['scripts']
    if 'db:import-universities' in scripts:
        run('import-universities',[str(node),str(npm),'run','db:import-universities'],env)
    if 'db:import-dormitories' in scripts:
        run('import-dormitories',[str(node),str(npm),'run','db:import-dormitories'],env)
    run('seed',[str(node),str(npm),'run','db:seed'],env)
    try:
        background('mail',[str(mail_exe),'--listen','127.0.0.1:18025','--smtp','127.0.0.1:11025','--database',str(runtime/'mailpit.sqlite'),'--disable-version-check'],env)
        wait_http('http://127.0.0.1:18025/api/v1/messages')
        background('api',[str(node),'--env-file='+str(config),'--import','tsx',str(site/'server'/'main.ts')],env)
        background('worker',[str(node),'--env-file='+str(config),'--import','tsx',str(site/'server'/'worker.ts')],env)
        wait_http('http://127.0.0.1:3000/api/v1/health/ready')
    except Exception:
        stop_processes()
        raise
    state.update(sourceCommit=source,site=str(site),origin='http://127.0.0.1:3000',mailOrigin='http://127.0.0.1:18025')
    save()
    print('READY http://127.0.0.1:3000/register',flush=True)
    print('MAIL http://127.0.0.1:18025',flush=True)
    print('FOLDER '+str(site),flush=True)
