"""Deliver the latest committed changes through the linked GitHub API gateway.
Preserves remote-only files, release workflows and history; never force-updates a ref.
"""
import argparse
import base64
import os
import subprocess
import requests


def git(*args):
    return subprocess.check_output(['git', *args])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--branch', default='main')
    parser.add_argument('--base', default='HEAD^')
    parser.add_argument('--snapshot', action='store_true', help='Deliver the complete migrated source, retaining remote-only native files.')
    args = parser.parse_args()
    app_key = os.environ.get('LOVABLE_API_KEY')
    connection_key = os.environ.get('GITHUB_API_KEY')
    if not app_key or not connection_key:
        raise SystemExit('Linked GitHub credentials are unavailable.')
    session = requests.Session()
    session.headers.update({'Authorization': f'Bearer {app_key}', 'X-Connection-Api-Key': connection_key,
                            'Accept': 'application/vnd.github+json'})
    root = 'https://connector-gateway.lovable.dev/github/repos/MrAnujBabu/Navinbharat'

    def api(method, path, body=None):
        response = session.request(method, root + path, json=body, timeout=60)
        if not response.ok:
            raise RuntimeError(f'GitHub delivery failed: HTTP {response.status} {response.text[:600]}')
        return response.json()

    remote_sha = api('GET', f'/git/ref/heads/{args.branch}')['object']['sha']
    base_tree = api('GET', f'/git/commits/{remote_sha}')['tree']['sha']
    if args.snapshot:
        remote = api('GET', f'/git/trees/{base_tree}?recursive=1')
        if remote.get('truncated'):
            raise RuntimeError('Remote source listing was truncated; refusing incomplete delivery.')
        remote_files = {entry['path']: entry['sha'] for entry in remote['tree'] if entry['type'] == 'blob'}
        entries = []
        for record in git('ls-tree', '-rz', 'HEAD').split(b'\0'):
            if not record:
                continue
            metadata, raw_path = record.split(b'\t', 1)
            mode, kind, sha = metadata.decode().split()
            path = raw_path.decode()
            if kind != 'blob' or path == '.env' or path.startswith('.env.') or path.startswith('.lovable/') and path != '.lovable/tools/push_github.py':
                continue
            if remote_files.get(path) == sha:
                continue
            data = git('show', f'HEAD:{path}')
            entry = {'path': path, 'mode': mode, 'type': 'blob'}
            try:
                text = data.decode('utf-8')
                if '\0' in text:
                    raise UnicodeError('Binary content')
                entry['content'] = text
            except UnicodeError:
                entry['sha'] = api('POST', '/git/blobs', {'encoding': 'base64', 'content': base64.b64encode(data).decode()})['sha']
            entries.append(entry)
        deleted = git('diff', '--diff-filter=D', '--name-only', '-z', args.base, 'HEAD').split(b'\0')
        entries.extend({'path': path.decode(), 'mode': '100644', 'type': 'blob', 'sha': None} for path in deleted if path and path.decode() in remote_files)
        if not entries:
            print('Complete migrated source is already delivered.')
            return
        # Bound each tree request while preserving the remote-only Android tree.
        tree_sha = base_tree
        batch = []
        size = 0
        for entry in entries:
            entry_size = len(str(entry).encode())
            if batch and size + entry_size > 2 * 1024 * 1024:
                tree_sha = api('POST', '/git/trees', {'base_tree': tree_sha, 'tree': batch})['sha']
                batch, size = [], 0
            batch.append(entry)
            size += entry_size
        if batch:
            tree_sha = api('POST', '/git/trees', {'base_tree': tree_sha, 'tree': batch})['sha']
        commit = api('POST', '/git/commits', {'message': 'Deliver verified My Library fixes and complete migrated web source', 'tree': tree_sha, 'parents': [remote_sha]})['sha']
        if api('GET', f'/git/ref/heads/{args.branch}')['object']['sha'] != remote_sha:
            raise RuntimeError('Repository changed during delivery; no branch was overwritten.')
        api('PATCH', f'/git/refs/heads/{args.branch}', {'sha': commit, 'force': False})
        print(f'Delivered complete migrated source ({len(entries)} files) to {args.branch}: {commit}')
        return
    changed = git('diff', '--name-status', '-z', '--no-renames', args.base, 'HEAD').split(b'\0')
    tree = []
    for index in range(0, len(changed) - 1, 2):
        status, path = changed[index].decode(), changed[index + 1].decode()
        if not path or any(part in {'.git', '.jj'} for part in path.split('/')):
            continue
        if status == 'D':
            tree.append({'path': path, 'mode': '100644', 'type': 'blob', 'sha': None})
            continue
        data = git('show', f'HEAD:{path}')
        mode = git('ls-tree', 'HEAD', '--', path).decode().split()[0]
        blob = api('POST', '/git/blobs', {'encoding': 'base64', 'content': base64.b64encode(data).decode()})
        tree.append({'path': path, 'mode': mode, 'type': 'blob', 'sha': blob['sha']})
    if not tree:
        print('No committed changes to deliver.')
        return
    new_tree = api('POST', '/git/trees', {'base_tree': base_tree, 'tree': tree})['sha']
    message = git('log', '-1', '--format=%s').decode().strip()
    commit = api('POST', '/git/commits', {'message': message, 'tree': new_tree, 'parents': [remote_sha]})['sha']
    if api('GET', f'/git/ref/heads/{args.branch}')['object']['sha'] != remote_sha:
        raise RuntimeError('Repository changed during delivery. Retry against its latest state.')
    api('PATCH', f'/git/refs/heads/{args.branch}', {'sha': commit, 'force': False})
    print(f'Delivered {len(tree)} files to {args.branch}: {commit}')


if __name__ == '__main__':
    main()
