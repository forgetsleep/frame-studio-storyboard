#!/usr/bin/env python3
"""Local supervisor and offline paired backups. Standard library only; macOS/Linux."""
import argparse, contextlib, fcntl, hashlib, json, os, pathlib, shutil, signal, socket, subprocess, sys, time, tempfile
ROOT = pathlib.Path(__file__).resolve().parents[2]
PROJECT = ROOT / 'video-content-workflow'
STATE = ROOT / 'app/.runtime'

def require(name):
    if not shutil.which(name): raise RuntimeError(f'缺少依赖：{name}')

def identity(pid):
    return subprocess.check_output(['ps', '-p', str(pid), '-o', 'lstart=', '-o', 'command='], text=True).strip()

def stop():
    for file in STATE.glob('*.pid.json'):
        record = json.loads(file.read_text())
        try: current = identity(record['pid'])
        except subprocess.CalledProcessError: file.unlink(); continue
        if current != record['identity']: raise RuntimeError(f'进程身份已变化，拒绝停止：{file}')
        os.kill(record['pid'], signal.SIGTERM)
        for _ in range(100):
            probe = subprocess.run(['ps', '-p', str(record['pid']), '-o', 'stat='], capture_output=True, text=True)
            if probe.stderr.strip() or probe.returncode not in (0, 1):
                raise RuntimeError('无法确认服务是否退出，保留进程记录；请检查进程查询权限')
            status = probe.stdout.strip()
            if not status or status.startswith('Z'): break
            try: os.kill(record['pid'], 0)
            except ProcessLookupError: break
            time.sleep(.1)
        else: raise RuntimeError('服务尚未退出，保留记录，请检查日志；不会强杀')
        file.unlink()
    print('已停止脚本记录且身份匹配的服务；其他服务未处理。')

def port_free(port):
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(('127.0.0.1', port))

def runtime_jar(source):
    # A running Spring Boot loader must never read a JAR replaced by Maven.
    releases = STATE / 'releases'
    releases.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=releases, suffix='.jar', delete=False) as out:
        target = pathlib.Path(out.name)
        with source.open('rb') as incoming:
            shutil.copyfileobj(incoming, out)
    target.chmod(0o444)
    return target

def start(args):
    for name in ['java', 'node', 'npm', 'ps']: require(name)
    identity(os.getpid())  # Fail before spawning if this environment disallows process inspection.
    java_version = subprocess.run(['java', '-version'], capture_output=True, text=True)
    node_version = subprocess.check_output(['node', '--version'], text=True).strip()
    import re
    java_major = re.search(r'version "(\d+)', java_version.stderr + java_version.stdout)
    node_parts = tuple(map(int, node_version.lstrip('v').split('.')[:2]))
    if not java_major or int(java_major[1]) < 17 or node_parts < (22, 12):
        raise RuntimeError('需要 Java 17+、Node 22.12+')
    db = pathlib.Path(str(args.db) + '.mv.db')
    if not db.is_file() or not args.uploads.is_dir(): raise RuntimeError('数据库或附件目录不存在，拒绝创建空库')
    if any(STATE.glob('*.pid.json')): raise RuntimeError('已有启动记录，请先 stop 或核查日志')
    release = getattr(args, 'release', None)
    if release:
        from release import verify
        verify(release)
    jar = release / 'application.jar' if release else PROJECT / 'backend/target/video-workflow-0.6.0.jar'
    if not jar.is_file() or not (PROJECT / 'frontend/node_modules/vite/bin/vite.js').is_file():
        raise RuntimeError('请先在 backend 执行 mvn package，在 frontend 执行 npm ci 和 npm run build')
    if args.backend_port == args.frontend_port: raise RuntimeError('前后端端口不能相同')
    port_free(args.backend_port); port_free(args.frontend_port)
    with offline(db): pass
    jar = runtime_jar(jar)
    print(f'数据库：{db}\n附件：{args.uploads}', flush=True)
    env = os.environ.copy()
    env.update(VITE_API_BASE_URL='/api', VITE_PROXY_TARGET=f'http://127.0.0.1:{args.backend_port}')
    frontend_command = [str(pathlib.Path(shutil.which('node')).resolve()), 'node_modules/vite/bin/vite.js']
    if release:
        frontend_command += ['preview', '--config', str(ROOT / 'app/deploy/preview.config.mjs'), '--outDir', str(release / 'web')]
    frontend_command += ['--host', '127.0.0.1', '--port', str(args.frontend_port), '--strictPort']
    commands = [
        ('backend', [str(pathlib.Path(shutil.which('java')).resolve()), '-jar', str(jar), '--spring.profiles.active=default', '--spring.jpa.hibernate.ddl-auto=validate', '--server.address=127.0.0.1', f'--server.port={args.backend_port}', f'--spring.datasource.url=jdbc:h2:file:{args.db};IFEXISTS=TRUE;MODE=MySQL;DB_CLOSE_ON_EXIT=FALSE', '--spring.datasource.username=sa', '--spring.datasource.password=', f'--app.upload-dir={args.uploads}', f'--app.cors-origins=http://127.0.0.1:{args.frontend_port}'], PROJECT / 'backend', args.backend_port),
        ('frontend', frontend_command, PROJECT / 'frontend', args.frontend_port)]
    try:
        for name, command, cwd, port in commands:
            with (STATE / f'{name}.log').open('ab') as log:
                proc = subprocess.Popen(command, cwd=cwd, env=env, stdout=log, stderr=log, start_new_session=True)
            (STATE / f'{name}.pid.json').write_text(json.dumps({'pid': proc.pid, 'identity': identity(proc.pid), 'release': str(release) if release else None, 'runtime_jar': str(jar) if name == 'backend' else None}))
            for _ in range(300):
                if proc.poll() is not None: raise RuntimeError(f'{name} 启动失败，查看 {STATE}/{name}.log')
                try:
                    with socket.create_connection(('127.0.0.1', port), timeout=.2): break
                except OSError: time.sleep(.2)
            else: raise RuntimeError(f'{name} 启动超时')
    except BaseException:
        stop(); raise
    print(f'打开 http://127.0.0.1:{args.frontend_port}；日志：{STATE}')

@contextlib.contextmanager
def offline(db):
    if not db.is_file(): raise FileNotFoundError(f'数据库不存在：{db}')
    require('lsof')
    result = subprocess.run(['lsof', '-t', str(db)], capture_output=True, text=True)
    if result.stdout.strip(): raise RuntimeError('数据库被进程打开，请在原终端停止后再备份/启动；不会停止外部服务')
    if result.returncode not in (0, 1) or result.stderr.strip(): raise RuntimeError('无法确认数据库是否停用，拒绝继续：' + result.stderr)
    with db.open('r+b') as handle:
        try: fcntl.lockf(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: raise RuntimeError('数据库仍被锁定，拒绝复制')
        try: yield
        finally: fcntl.lockf(handle, fcntl.LOCK_UN)

def hashes(folder):
    result = {}
    for file in sorted(folder.rglob('*')):
        if file.is_symlink(): raise RuntimeError('备份不接受符号链接：' + str(file))
        if file.is_file() and file != folder / 'manifest.json':
            digest = hashlib.sha256()
            with file.open('rb') as stream:
                for block in iter(lambda: stream.read(1024 * 1024), b''): digest.update(block)
            result[str(file.relative_to(folder))] = digest.hexdigest()
    return result

def backup(args):
    db = pathlib.Path(str(args.db) + '.mv.db')
    if not args.uploads.is_dir(): raise RuntimeError('附件目录不存在')
    if any(file.is_symlink() for file in args.uploads.rglob('*')): raise RuntimeError('附件目录含符号链接，拒绝备份')
    dest = args.destination
    if dest.is_relative_to(args.uploads): raise RuntimeError('备份目录不能位于附件目录内')
    if dest.exists(): raise RuntimeError('备份目标必须不存在')
    with offline(db):
        dest.mkdir(parents=True)
        shutil.copy2(db, dest / 'database.mv.db')
        shutil.copytree(args.uploads, dest / 'uploads')
        manifest = {'database': str(args.db), 'uploads': str(args.uploads), 'sha256': hashes(dest), 'mode': 'offline-exclusive-lock'}
        (dest / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f'成对离线备份完成：{dest}')

def restore(args):
    source, dest = args.source, args.destination
    manifest = json.loads((source / 'manifest.json').read_text())
    if hashes(source) != manifest['sha256']: raise RuntimeError('备份校验失败')
    if not (source / 'database.mv.db').is_file() or not (source / 'uploads').is_dir(): raise RuntimeError('备份不完整')
    if dest.exists(): raise RuntimeError('仅允许恢复到不存在的新目录，禁止覆盖原数据')
    shutil.copytree(source, dest)
    if hashes(dest) != manifest['sha256']: raise RuntimeError('恢复后校验失败')
    print(f'恢复副本：{dest}\n数据库参数：--db {dest}/database\n附件参数：--uploads {dest}/uploads')

def status():
    for file in sorted(STATE.glob('*.pid.json')):
        record = json.loads(file.read_text())
        try:
            matched = identity(record['pid']) == record['identity']
        except subprocess.CalledProcessError:
            matched = False
        result = {'service': file.stem, 'process_identity_matches': matched,
                  'release': record.get('release'), 'database_version': '尚未核验'}
        if matched and record.get('release'):
            from release import verify
            release = pathlib.Path(record['release'])
            result['manifest'] = verify(release)
            if record.get('runtime_jar'):
                digest = hashlib.sha256(pathlib.Path(record['runtime_jar']).read_bytes()).hexdigest()
                result['runtime_jar_matches_release'] = digest == result['manifest']['sha256']['application.jar']
        print(json.dumps(result, ensure_ascii=False, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['start', 'stop', 'status', 'backup', 'restore'])
    parser.add_argument('--release', type=pathlib.Path, help='校验后的独立发布包；本机以 preview 提供静态页面与 API 代理')
    parser.add_argument('--db', type=pathlib.Path, default=PROJECT / 'backend/data/workflow-v5-preview')
    parser.add_argument('--uploads', type=pathlib.Path, default=PROJECT / 'backend/uploads')
    parser.add_argument('--backend-port', type=int, default=8084)
    parser.add_argument('--frontend-port', type=int, default=5173)
    parser.add_argument('--source', type=pathlib.Path)
    parser.add_argument('--destination', type=pathlib.Path)
    args = parser.parse_args()
    for key in ['db','uploads','source','destination','release']:
        if getattr(args,key) is not None: setattr(args,key,getattr(args,key).resolve())
    if args.action in ('backup','restore') and args.destination is None: parser.error('需要 --destination')
    if args.action == 'restore' and args.source is None: parser.error('需要 --source')
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE / 'control.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        {'start': lambda: start(args), 'stop': stop, 'status': status, 'backup': lambda: backup(args), 'restore': lambda: restore(args)}[args.action]()

if __name__ == '__main__':
    try: main()
    except (RuntimeError, OSError, subprocess.SubprocessError, ValueError) as error:
        print(f'错误：{error}', file=sys.stderr); sys.exit(1)
