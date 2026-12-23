#!/usr/bin/env python3
"""How fast the iPhone and iPad app is, measured in a Simulator with vaults made for it.

    python3 apps/mobile/speed.py <simulator UDID> [cards ...]      (default 235 and 2000)

Needs a debug build installed there. Numbers compare builds with each other; a real device is faster or slower."""
import json, os, random, re, subprocess, sys, time

APP = 'com.notebauer.universal.preview'
udid, sizes = sys.argv[1], [int(n) for n in sys.argv[2:]] or [235, 2000]
words = 'memory reading cards Leibniz Eco Darwin thought index drawer note argument source Aquinas Luhmann habit writing order'.split()
home = subprocess.run(['xcrun', 'simctl', 'get_app_container', udid, APP, 'data'], capture_output=True, text=True, check=True).stdout.strip() + '/Documents'

def vault(count):
    random.seed(1)
    for i in range(count):
        folder = f'{home}/Speed{count}/Folder {i % 12}'
        os.makedirs(folder, exist_ok=True)
        body = '\n\n'.join(' '.join(random.choice(words) for _ in range(60)) for _ in range(4))
        with open(f'{folder}/Card {i:04}.md', 'w') as file:
            file.write(f'---\nuid: b{i:06}\ncard_type: quick\n---\n# Card {i:04}\n\n{body} #tag{i % 9}\n\n[[Card {(i * 7) % count:04}]]\n')
    return f'Speed{count}'

for count in sizes:
    env = dict(os.environ, SIMCTL_CHILD_NOTEBAUER_VAULT=vault(count), SIMCTL_CHILD_NOTEBAUER_SCRIPT=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'speed.js'))
    subprocess.run(['xcrun', 'simctl', 'terminate', udid, APP], capture_output=True)
    log = subprocess.Popen(['xcrun', 'simctl', 'launch', '--console-pty', udid, APP], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    end = time.time() + 90
    for line in log.stdout:
        found = re.search(r'SPEED (\{.*\})', line)
        if found: print(count, json.dumps(json.loads(found[1]))); break
        if time.time() > end: print(count, 'no answer'); break
    log.kill()
