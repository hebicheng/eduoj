"""Read the EduOJ bank from ss, without exporting identities, credentials or submission history."""
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

os.umask(0o077)
out = Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True, parents=True)
source = os.environ.get('OJ_SOURCE', 'ss')
if not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_@.-]*', source):
    raise ValueError('Invalid source host')

query = """
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT json_build_object(
 'problems', (SELECT json_agg(p ORDER BY id) FROM problems p),
 'problem_testcase', (SELECT json_agg(t ORDER BY id) FROM problem_testcase t),
 'tags', (SELECT json_agg(t ORDER BY id) FROM tags t),
 'contexts', (SELECT json_agg(c ORDER BY id) FROM context_problems c),
 'problems_seq', (SELECT last_value FROM problems_id_seq),
 'tags_seq', (SELECT last_value FROM tags_id_seq)
);
COMMIT;
"""

def snapshot():
    return subprocess.check_output(['ssh', '-oBatchMode=yes', source,
        'cd /tmp && sudo -n -u postgres psql -XqAt -v ON_ERROR_STOP=1 -d eduoj'], input=query.encode())


def copy_value(value):
    if value is None:
        return r'\N'
    if isinstance(value, (list, dict)):
        value = json.dumps(value, ensure_ascii=False)
    return str(value).replace('\\','\\\\').replace('\t',r'\t').replace('\n',r'\n').replace('\r',r'\r')


def emit(table, rows):
    if not rows:
        return
    columns = list(rows[0])
    if not all(re.fullmatch('[a-z_0-9]+', c) for c in columns):
        raise ValueError(columns)
    print(f"COPY {table} ({','.join(columns)}) FROM stdin;", file=sql)
    for row in rows:
        print('\t'.join(copy_value(row[c]) for c in columns), file=sql)
    print(r'\.', file=sql)


raw = snapshot()
bank = json.loads(raw)
problems = bank['problems']
cases = bank['problem_testcase']
if not cases or not problems:
    raise ValueError('Empty source')
ids = {t['id'] for t in cases}
expected = set()
for t in cases:
    if not re.fullmatch('[A-Za-z0-9][A-Za-z0-9._-]{0,63}', t['id']):
        raise ValueError(t['id'])
    items = t['mate_json']['testcases']
    if len(items) != t['case_count'] or not items:
        raise ValueError(t['id'])
    for item in items:
        for k in ('inputFile','outputFile'):
            if not re.fullmatch('[a-zA-Z0-9_-]+[.](in|out)',item[k]):
                raise ValueError(item[k])
            expected.add(t['id']+'/'+item[k])
for p in problems:
    if p['testcase_id'] and p['testcase_id'] not in ids:
        raise ValueError(p['id'])
    if p['kind'] == 'context' and (p['visibility']=='public' or not p['source_context_id']):
        raise ValueError(p['id'])
print(f'Source has {len(problems)} problems, {len(ids)} packages, {len(expected)} files',flush=True)
files = out/'testcase'
files.mkdir(exist_ok=True)
subprocess.run(['rsync', '-rtzc', '--partial', '--files-from=-', '--rsync-path=sudo -n rsync',
                source+':/home/eduoj/.eduoj/testcase/', str(files)+'/'],
               input='\n'.join(sorted(expected))+'\n', text=True, check=True)
found = {str(f.relative_to(files)) for f in files.rglob('*') if f.is_file()}
if found != expected:
    raise ValueError(f'Use a fresh directory, unexpected or missing files: {len(found ^ expected)}')
if json.loads(snapshot()) != json.loads(raw):
    raise RuntimeError('Source changed during transfer. Retry to capture a consistent bank.')

# Preserve the context mappings for later recovery, without registering orphan contests or courses.
(out/'context-problems.json').write_text(json.dumps(bank['contexts'],ensure_ascii=False))
# In the new database only the newly provisioned super account owns the migrated material.
refs = {}
for p in problems:
    p.update(creator_id=1, owner_id=1, submission_count=0, accepted_count=0, reference_count=0)
    if p['testcase_id']:
        refs.setdefault(p['testcase_id'], []).append(p['id'])
for t in cases:
    t.update(uploaded_by=1, synced_at=None)
    linked = refs.get(t['id'], [])
    if t['bound_problem_id'] not in linked:
        t['bound_problem_id'] = min(linked, default=None)
    actual = sum(f.stat().st_size for f in (files/t['id']).iterdir())
    if actual != t['total_bytes']:
        raise ValueError(f"Size mismatch for {t['id']}: {actual} vs {t['total_bytes']}")
for t in bank['tags']:
    t.update(created_by=1, reviewed_by=1 if t['reviewed_by'] else None)
with (out/'bank.sql').open('w') as sql:
    print("""BEGIN;
LOCK TABLE problems, problem_testcase, tags IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
IF EXISTS (SELECT FROM problems) OR EXISTS (SELECT FROM problem_testcase) OR EXISTS (SELECT FROM tags)
THEN RAISE EXCEPTION 'Seed requires empty bank'; END IF;
END $$;""", file=sql)
    for table in ('tags','problems','problem_testcase'):
        emit(table, bank[table])
    for table in ('tags','problems'):
        last = int(bank[table+'_seq'])
        print(f"SELECT setval('{table}_id_seq', GREATEST({last}, (SELECT max(id) FROM {table})));", file=sql)
    print('COMMIT;', file=sql)
with (out/'SHA256SUMS').open('w') as manifest:
    for p in sorted(out.rglob('*')):
        if p.is_file() and p.name!='SHA256SUMS':
            print(hashlib.sha256(p.read_bytes()).hexdigest(), ' '+str(p.relative_to(out)), file=manifest)
print(dict(problems=len(problems), public=sum(p['visibility']=='public' for p in problems),
           packages=len(cases), points=sum(c['case_count'] for c in cases), tags=len(bank['tags'])))
