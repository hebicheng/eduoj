"""Prepare a verified image bundle from export-bank.py's bank.sql. Requires Pillow."""
import concurrent.futures
import hashlib
import io
import os
from pathlib import Path
import re
import subprocess
import sys
from PIL import Image

os.umask(0o077)
source, target = map(Path, sys.argv[1:])
folder = target / 'bank'
folder.mkdir(exist_ok=True, parents=True)
fields = ['statement', 'input_description', 'output_description', 'constraints', 'hints']
# Only fetch known legacy hosts and paths, with no redirects.
allowed = re.compile(r'https://(?:cdn\.luogu\.com\.cn/upload/|img\.picui\.cn/free/)[a-zA-Z0-9_./-]+|https?://lx\.lanqiao\.cn/RequireFile\.do\?fid=[a-zA-Z0-9]+')
refs = {}
with source.open() as stream:
    header = next(line for line in stream if line.startswith('COPY problems ('))
    columns = header.split('(', 1)[1].split(')')[0].split(',')
    for line in stream:
        if line.startswith(r'\.'):
            break
        row = dict(zip(columns, line.rstrip('\n').split('\t'), strict=True))
        for name in fields:
            for url in re.findall(r'!\[[^\]]*\]\(([^)]*)\)', row[name]):
                refs.setdefault(url, []).append((int(row['id']), name))


def fetch(url):
    if not allowed.fullmatch(url) or '..' in url:
        return None
    try:
        data = subprocess.check_output(['curl', '-q', '-fs', '--retry', '1', '--max-time', '15',
                                        '--max-filesize', '10485760', url])
        with Image.open(io.BytesIO(data)) as img:
            ext = {'PNG': 'png', 'JPEG': 'jpg', 'GIF': 'gif', 'WEBP': 'webp'}[img.format]
            if img.width * img.height > 40000000:
                return None
            img.verify()
        with Image.open(io.BytesIO(data)) as img:
            img.load()
        return hashlib.sha256(data).hexdigest() + '.' + ext, data
    except (OSError, ValueError, SyntaxError, KeyError, subprocess.CalledProcessError):
        return None


sql = ['BEGIN;', "SET LOCAL lock_timeout = '4s';"]
files = set()
count = 0
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    for url, result in zip(refs, pool.map(fetch, refs)):
        if not result:
            print('Unchanged:', refs[url], url or '(empty)')
            continue
        filename, data = result
        (folder / filename).write_bytes(data)
        files.add(filename)
        count += len(refs[url])
        for pid, field in sorted(set(refs[url])):
            cast = '::jsonb' if field == 'hints' else ''
            old = f']({url})'
            new = f'](/new/uploads/bank/{filename})'
            sql.append(f"UPDATE problems SET {field}=replace({field}::text,'{old}','{new}'){cast} "
                       f"WHERE id={pid} AND strpos({field}::text,'{old}')>0;")
sql.append('COMMIT;')
(target / 'images.sql').write_text('\n'.join(sql) + '\n')
(target / 'SHA256SUMS').write_text(''.join(f"{name.split('.')[0]}  bank/{name}\n" for name in sorted(files)))
print(len(files), 'files,', count, 'references ready out of', sum(map(len, refs.values())))
