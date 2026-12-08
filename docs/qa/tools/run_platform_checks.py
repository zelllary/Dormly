"""QA of the pinned multi-user Dormly revision in an isolated temporary checkout.

Requires Python 3.12+, installed Edge, and Docker Desktop for database/E2E tests.
Downloads official portable Node 24 with checksum verification if not supplied.
No worktree switch, source edit, commit or push. Runtime secrets stay temporary.
"""
import argparse
from datetime import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

SOURCE='e78a1630c535cdae9fd5cead45f31f3d45348ea7'
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output',required=True,type=Path)
parser.add_argument('--source',default=SOURCE,help='Commit or ref; resolved to an immutable commit before archiving')
parser.add_argument('--patch',type=Path,help='Apply a reviewed local feature patch to the isolated archive before testing')
parser.add_argument('--focused-spec',type=Path,help='Copy and run only this additional Playwright spec')
parser.add_argument('--additional-spec',type=Path,help='Include this spec in the full Playwright run')
parser.add_argument('--browser-spec',nargs='+',help='Run only named existing spec files; record as a selective follow-up')
parser.add_argument('--browser-grep',help='Select browser test titles for a focused retry without changing source tests')
parser.add_argument('--dependency-cache',type=Path,help='Reuse dependencies only if package-lock.json matches exactly')
parser.add_argument('--native-mailpit-exe',type=Path,help='Reuse an existing native Mailpit executable')
parser.add_argument('--smtp-port',type=int,default=11025)
parser.add_argument('--mailpit-port',type=int,default=18025)
parser.add_argument('--database-port',type=int,default=15435)
parser.add_argument('--node-dir',type=Path)
parser.add_argument('--docker',type=Path,default=Path(r'C:\Users\LECOO\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe'))
parser.add_argument('--edge',type=Path,default=Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'))
parser.add_argument('--runtime',type=Path,help='Reuse a runtime created by this tool')
parser.add_argument('--unit-only',action='store_true')
parser.add_argument('--server-only',action='store_true',help='Reuse installed dependencies; typecheck/unit evidence stays in the earlier run')
parser.add_argument('--diagnose-mail',action='store_true',help='Add non-secret queue diagnostics to test helper on mail timeout')
parser.add_argument('--diagnose-transport',action='store_true',help='Observe SMTP exceptions through a preload hook without editing application code')
parser.add_argument('--skip-e2e',action='store_true',help='Run integration tests only, for SMTP diagnosis')
parser.add_argument('--native-mailpit',action='store_true',help='Use official Windows Mailpit 1.27.10 instead of Docker SMTP forwarding')
parser.add_argument('--e2e-only',action='store_true',help='Skip already completed integration tests')
parser.add_argument('--browser-timeout',type=int,default=70000,help='Per-test browser budget in milliseconds; recorded in evidence')
parser.add_argument('--existing-browser-only',action='store_true',help='Rerun original browser chains, leaving the separately reproduced rubles failure alone')
args=parser.parse_args()
workspace=Path(__file__).resolve().parents[3]
SOURCE=subprocess.check_output(['git','-C',str(workspace),'rev-parse',args.source],text=True).strip()
output=args.output.resolve()
output.relative_to(workspace/'docs'/'qa')
output.mkdir(parents=True,exist_ok=True)
metadata_path=output/'platform-results.json'
if metadata_path.exists():raise SystemExit('Choose a new output folder; earlier QA evidence is not overwritten')
runtime=args.runtime.resolve() if args.runtime else Path(tempfile.mkdtemp(prefix='dormly-platform-qa-20261128-'))
checkout=runtime/'checkout'
report=dict(date=datetime.now().astimezone().date().isoformat(),startedAt=datetime.now().astimezone().isoformat(),sourceCommit=SOURCE,sourceRef=args.source,runtime=str(runtime),stages=[],limits=[])
hidden=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0
env=os.environ.copy()
compose=None
compose_started=False
mail_process=None
mail_log=None

def save():
    metadata_path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')

def run_stage(name,command,timeout=240,working=None):
    print('START',name,flush=True)
    began=time.monotonic()
    logfile=output/(name+'.log')
    try:
        with logfile.open('w',encoding='utf-8') as log:
            done=subprocess.run(command,cwd=working or checkout,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=timeout,creationflags=hidden)
        stage=dict(name=name,command=command,exitCode=done.returncode,status='passed' if done.returncode==0 else 'failed',seconds=round(time.monotonic()-began,2),log=logfile.name)
    except subprocess.TimeoutExpired:
        stage=dict(name=name,status='blocked',reason='Process timeout',seconds=round(time.monotonic()-began,2),log=logfile.name)
    report['stages'].append(stage)
    save()
    print('END',name,json.dumps(stage),flush=True)
    if stage['status']!='passed' and logfile.exists():
        print(logfile.read_text(encoding='utf-8',errors='replace')[-6500:],flush=True)
    return stage['status']=='passed'

try:
    runtime.mkdir(parents=True,exist_ok=True)
    if not checkout.exists():
        archive=subprocess.check_output(['git','-C',str(workspace),'archive',SOURCE])
        checkout.mkdir()
        with tarfile.open(fileobj=io.BytesIO(archive),mode='r:') as tar:tar.extractall(checkout,filter='data')
        (runtime/'source-commit.txt').write_text(SOURCE,encoding='ascii')
    elif (runtime/'source-commit.txt').read_text(encoding='ascii')!=SOURCE:
        raise RuntimeError('Runtime checkout does not match reviewed commit')
    patch_stamp=runtime/'applied-patch.sha256'
    if args.patch:
        patch=args.patch.resolve()
        patch_hash=hashlib.sha256(patch.read_bytes()).hexdigest()
        if patch_stamp.exists():
            if patch_stamp.read_text(encoding='ascii')!=patch_hash:raise RuntimeError('Runtime already contains a different feature patch; use a fresh runtime')
        else:
            # An archive inside the QA workspace must not discover the parent
            # repository and silently skip patch paths outside its subdirectory.
            patch_env={**os.environ,'GIT_CEILING_DIRECTORIES':str(runtime)}
            subprocess.run(['git','apply','--check',str(patch)],cwd=checkout,env=patch_env,check=True,creationflags=hidden)
            subprocess.run(['git','apply',str(patch)],cwd=checkout,env=patch_env,check=True,creationflags=hidden)
            patch_stamp.write_text(patch_hash,encoding='ascii')
        report['sourcePatch']=dict(path=str(patch),sha256=patch_hash)
    elif patch_stamp.exists():raise RuntimeError('Runtime contains a feature patch; pass the same --patch explicitly')
    save()
    node_dir=args.node_dir
    if node_dir is None:
        print('Resolving official Node 24 portable release',flush=True)
        base='https://nodejs.org/dist/latest-v24.x/'
        checksums=urllib.request.urlopen(base+'SHASUMS256.txt',timeout=45).read().decode('utf-8')
        candidates=[line.split() for line in checksums.splitlines() if line.endswith('-win-x64.zip')]
        if len(candidates)!=1:raise RuntimeError('Unexpected official Node checksum listing')
        digest,filename=candidates[0]
        node_dir=runtime/filename.removesuffix('.zip')
        if not node_dir.exists():
            archive_path=runtime/filename
            with urllib.request.urlopen(base+filename,timeout=90) as response,archive_path.open('wb') as archive:
                shutil.copyfileobj(response,archive)
            if hashlib.sha256(archive_path.read_bytes()).hexdigest()!=digest:raise RuntimeError('Node archive checksum mismatch')
            with zipfile.ZipFile(archive_path) as archive:archive.extractall(runtime)
        report['nodeArchive']=dict(filename=filename,sha256=digest,source=base)
    node_dir=node_dir.resolve()
    node=node_dir/'node.exe'
    npm=node_dir/'node_modules'/'npm'/'bin'/'npm-cli.js'
    report['nodeVersion']=subprocess.check_output([str(node),'--version'],text=True).strip()
    report['nodeDirectory']=str(node_dir)
    env['PATH']=str(node_dir)+os.pathsep+env.get('PATH','')
    env['CI']='1'
    env['NO_COLOR']='1'
    env['QA_SOURCE_COMMIT']=SOURCE
    env.pop('NODE_OPTIONS',None)
    if args.diagnose_transport:
        hook_source=Path(__file__).with_name('mail-transport-diagnostics.mjs')
        hook=checkout/'qa-mail-transport-diagnostics.mjs'
        shutil.copyfile(hook_source,hook)
        env['NODE_OPTIONS']='--import='+hook.as_uri()
        report['smtpObservationHookSha256']=hashlib.sha256(hook.read_bytes()).hexdigest()
    print('NODE',report['nodeVersion'],flush=True)
    save()
    if args.dependency_cache and not (checkout/'node_modules'/'typescript'/'bin'/'tsc').exists():
        cached=args.dependency_cache.resolve()
        if (cached/'package-lock.json').read_bytes()!=(checkout/'package-lock.json').read_bytes():raise RuntimeError('Dependency cache lockfile does not match the archived source')
        shutil.copytree(cached/'node_modules',checkout/'node_modules')
        report['dependencyCache']=dict(path=str(cached),lockSha256=hashlib.sha256((checkout/'package-lock.json').read_bytes()).hexdigest())
        save()
    if not (checkout/'node_modules'/'typescript'/'bin'/'tsc').exists():
        if not run_stage('01-npm-ci',[str(node),str(npm),'ci','--ignore-scripts','--no-audit','--no-fund'],timeout=420):
            report['limits'].append('Dependencies could not be installed; application checks are blocked')
            raise SystemExit(2)
    if not args.server_only:
        run_stage('02-typecheck',[str(node),str(npm),'run','typecheck'])
        run_stage('03-unit',[str(node),str(npm),'test'])
    if args.unit_only:
        report['limits'].append('Database and browser tests were not requested in unit-only mode')
        raise SystemExit(2 if any(s['status']=='blocked' for s in report['stages']) else 1 if any(s['status']=='failed' for s in report['stages']) else 0)
    if not args.docker.is_file():
        report['limits'].append('Docker executable is unavailable; integration and browser tests blocked')
        raise SystemExit(2)
    if not run_stage('04-docker-version',[str(args.docker),'version','--format','{{json .Server}}'],timeout=30):
        report['limits'].append('Docker Engine is unavailable; integration and browser tests blocked')
        raise SystemExit(2)
    for port in (args.database_port,args.smtp_port,args.mailpit_port,3210,3211,3212,3213,3214,3215,3216,3217,3218):
        with socket.socket() as probe:
            try:probe.bind(('127.0.0.1',port))
            except OSError:
                report['limits'].append(f'Port {port} belongs to an existing process; no service was replaced')
                raise SystemExit(2)
    secret=os.urandom(24).hex()
    env.update(NODE_ENV='test',DATABASE_URL='postgresql://unused@127.0.0.1:65432/unused',TEST_DATABASE_URL=f'postgresql://dormly:{secret}@127.0.0.1:{args.database_port}/dormly_test',SMTP_HOST='127.0.0.1',SMTP_PORT=str(args.smtp_port),MAILPIT_HTTP_PORT=str(args.mailpit_port),MAILPIT_URL=f'http://127.0.0.1:{args.mailpit_port}',MAIL_FROM='Dormly <dormly@example.test>',MAIL_JOB_KEY=os.urandom(32).hex(),APP_ORIGIN='http://127.0.0.1:3211')
    # Only the disposable test harness changes its Mailpit address. Application
    # sources and assertions remain identical to the archived revision.
    helper=checkout/'tests'/'helpers.ts'
    original_helper=subprocess.check_output(['git','-C',str(workspace),'show',SOURCE+':tests/helpers.ts']).decode('utf-8')
    needle="mail='http://127.0.0.1:8025'"
    if original_helper.count(needle)==1:
        adapted_helper=original_helper.replace(needle,f"mail='http://127.0.0.1:{args.mailpit_port}'")
    elif 'process.env.MAILPIT_URL' in original_helper:
        adapted_helper=original_helper
    else:raise RuntimeError('Unexpected Mailpit helper; review before adapting ports')
    if args.diagnose_mail:
        diagnostic=Path(__file__).with_name('mail-diagnostics.ts.txt').read_text(encoding='utf-8')
        marker="  throw new Error('Test message was not delivered');"
        if adapted_helper.count(marker)!=1:raise RuntimeError('Unexpected helper timeout marker')
        adapted_helper=adapted_helper.replace(marker,diagnostic+'\n'+marker)
        report['mailTimeoutDiagnosticsSha256']=hashlib.sha256(diagnostic.encode()).hexdigest()
    helper.write_text(adapted_helper,encoding='utf-8')
    report['testHarnessPortOverride']=dict(originalMailpit=8025,mailpit=args.mailpit_port,smtp=args.smtp_port,postgres=args.database_port,helperOriginalSha256=hashlib.sha256(original_helper.encode()).hexdigest(),helperAdaptedSha256=hashlib.sha256(adapted_helper.encode()).hexdigest())
    compose_text=(checkout/'ops'/'compose.yml').read_text(encoding='utf-8')
    if compose_text.count('127.0.0.1:5435:5432')!=1:raise RuntimeError('Unexpected test database port declaration')
    compose_text=compose_text.replace('127.0.0.1:5435:5432',f'127.0.0.1:{args.database_port}:5432')
    for before,after in [('127.0.0.1:1025:1025',f'127.0.0.1:{args.smtp_port}:1025'),('127.0.0.1:8025:8025',f'127.0.0.1:{args.mailpit_port}:8025')]:
        if before in compose_text:compose_text=compose_text.replace(before,after)
    qa_compose=checkout/'ops'/'qa-compose.yml'
    qa_compose.write_text(compose_text,encoding='utf-8')
    config_file=runtime/'qa-compose.env'
    config_file.write_text('POSTGRES_PASSWORD='+secret+'\n',encoding='utf-8')
    project='dormly-qa-'+os.urandom(5).hex()
    report['composeProject']=project
    compose=[str(args.docker),'compose','--project-name',project,'--env-file',str(config_file),'-f',str(qa_compose),'--profile','test']
    compose_started=True
    if args.native_mailpit and not args.native_mailpit_exe:
        release_url='https://api.github.com/repos/axllent/mailpit/releases/tags/v1.27.10'
        cached_asset=runtime/'qa-mailpit-asset.json'
        if cached_asset.is_file():
            asset=json.loads(cached_asset.read_text(encoding='utf-8-sig'))
        else:
            release=json.load(urllib.request.urlopen(urllib.request.Request(release_url,headers={'User-Agent':'Dormly-QA'}),timeout=30))
            asset=next(item for item in release['assets'] if item['name']=='mailpit-windows-amd64.zip')
        if asset['browser_download_url']!='https://github.com/axllent/mailpit/releases/download/v1.27.10/mailpit-windows-amd64.zip':raise RuntimeError('Unexpected native Mailpit URL')
        digest=asset.get('digest','')
        if not digest.startswith('sha256:'):raise RuntimeError('Official Mailpit archive has no SHA-256 release digest')
        archive_path=runtime/asset['name']
        if not archive_path.exists():
            print('Downloading official native Mailpit 1.27.10',flush=True)
            with urllib.request.urlopen(asset['browser_download_url'],timeout=90) as response,archive_path.open('wb') as archive:
                shutil.copyfileobj(response,archive)
        if hashlib.sha256(archive_path.read_bytes()).hexdigest()!=digest[7:]:raise RuntimeError('Mailpit checksum mismatch')
        mail_dir=runtime/'native-mailpit'
        mail_dir.mkdir(exist_ok=True)
        with zipfile.ZipFile(archive_path) as archive:archive.extractall(mail_dir)
        executable=mail_dir/'mailpit.exe'
        report['nativeMailpit']=dict(version='1.27.10',sha256=digest[7:],source=asset['browser_download_url'],reason='Docker-forwarded SMTP intermittently timed out; native process uses same version')
    if args.native_mailpit_exe:
        executable=args.native_mailpit_exe.resolve()
        if not executable.is_file():raise RuntimeError('Native Mailpit executable not found')
        report['nativeMailpit']=dict(version=subprocess.check_output([str(executable),'version'],text=True,creationflags=hidden).strip(),binarySha256=hashlib.sha256(executable.read_bytes()).hexdigest(),reusedExecutable=str(executable))
    if args.native_mailpit or args.native_mailpit_exe:
        mail_log=(output/'05-native-mailpit.log').open('w',encoding='utf-8')
        mail_process=subprocess.Popen([str(executable),'--listen',f'127.0.0.1:{args.mailpit_port}','--smtp',f'127.0.0.1:{args.smtp_port}','--disable-version-check'],stdout=mail_log,stderr=subprocess.STDOUT,creationflags=hidden)
        deadline=time.monotonic()+20
        while True:
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{args.mailpit_port}/api/v1/messages',timeout=1) as response:response.read()
                break
            except Exception:
                if mail_process.poll() is not None or time.monotonic()>deadline:raise RuntimeError('Native Mailpit did not become ready; inspect its log')
                time.sleep(.2)
        save()
    services=['test-db'] if args.native_mailpit or args.native_mailpit_exe else ['test-db','mail']
    if not run_stage('05-test-services',compose+['up','-d','--wait']+services,timeout=1800):
        report['limits'].append('Isolated PostgreSQL/Mailpit could not start')
        raise SystemExit(2)
    if not args.e2e_only:
        run_stage('06-integration',[str(node),str(npm),'run','test:integration'],timeout=180)
    if args.skip_e2e:
        report['limits'].append('Browser tests intentionally skipped in this integration diagnostic run')
        raise SystemExit(1 if any(s['status']=='failed' for s in report['stages']) else 0)
    if not args.edge.is_file():
        report['limits'].append('Installed Edge not found; Playwright tests blocked')
        raise SystemExit(2)
    # Override only the temporary QA config to use installed Edge instead of
    # downloading Chromium. Project code and original Playwright config stay intact.
    config=checkout/'qa.playwright.config.ts'
    qa_spec=Path(__file__).with_name('platform-extra.spec.ts')
    if qa_spec.is_file():
        shutil.copyfile(qa_spec,checkout/'tests'/'qa-extra.spec.ts')
        report['additionalQaSpecSha256']=hashlib.sha256(qa_spec.read_bytes()).hexdigest()
    report['browserTestTimeoutMs']=args.browser_timeout
    report['existingBrowserOnly']=args.existing_browser_only
    config.write_text("import base from './playwright.config.ts';\nexport default {...base,timeout:"+str(args.browser_timeout)+",reporter:[['line'],['json',{outputFile:"+json.dumps(str(output/'playwright-results.json'))+"}]],outputDir:"+json.dumps(str(output/'playwright-artifacts'))+",use:{...base.use,launchOptions:{executablePath:"+json.dumps(str(args.edge))+"},screenshot:'only-on-failure',trace:'retain-on-failure'}};\n",encoding='utf-8')
    selected=['platform.spec.ts','social.spec.ts'] if args.existing_browser_only else []
    if args.browser_spec:
        for name in args.browser_spec:
            if Path(name).name!=name or not name.endswith('.spec.ts'):
                raise RuntimeError('Browser selection requires a spec basename')
        selected=args.browser_spec
        report['selectedBrowserSpecs']=selected
        report['limits'].append('Selective browser follow-up; previous full-run evidence is preserved separately')
        save()
    if args.additional_spec:
        additional=args.additional_spec.resolve()
        shutil.copyfile(additional,checkout/'tests'/'qa-additional.spec.ts')
        report['additionalSpec']=dict(path=str(additional),sha256=hashlib.sha256(additional.read_bytes()).hexdigest())
        save()
    if args.focused_spec:
        focused=args.focused_spec.resolve()
        shutil.copyfile(focused,checkout/'tests'/'qa-focused.spec.ts')
        report['focusedSpec']=dict(path=str(focused),sha256=hashlib.sha256(focused.read_bytes()).hexdigest())
        report['limits'].append('Only the focused browser scenario was requested; this is not a full regression run')
        save()
        selected=['qa-focused.spec.ts']
    browser_command=[str(node),str(npm),'run','test:e2e','--']+selected+['--config',str(config)]
    if args.browser_grep:
        browser_command+=['--grep',args.browser_grep]
        report['selectedBrowserGrep']=args.browser_grep
        report['limits'].append('Browser titles filtered for an explicitly focused follow-up')
        save()
    run_stage('07-e2e',browser_command,timeout=max(240,args.browser_timeout/1000*3+60))
except Exception as error:
    report['limits'].append(type(error).__name__+': '+str(error))
    print('BLOCKED',report['limits'][-1],flush=True)
    raise SystemExit(2)
finally:
    if mail_process is not None:
        mail_process.terminate()
        try:mail_process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            mail_process.kill()
            mail_process.wait(timeout=5)
        report['nativeMailpitStopped']=True
    if mail_log is not None:mail_log.close()
    if compose_started and compose:
        # This unique project is created by this run only; no global prune/stop.
        run_stage('99-cleanup',compose+['down','--volumes','--remove-orphans'],timeout=90)
    report['completedAt']=datetime.now().astimezone().isoformat()
    save()
    print('REPORT',metadata_path,flush=True)
if any(stage['status']=='blocked' for stage in report['stages']):raise SystemExit(2)
if any(stage['status']=='failed' for stage in report['stages']):raise SystemExit(1)
