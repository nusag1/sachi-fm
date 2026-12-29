"""幸FM：話題ごとの頭出しの時刻（starts）を、できあがった MP3 と台本から求める。

  python -X utf8 tools/chapters.py            # docs/episodes.json のうち starts が無い回に付ける

ふだんは要らない（2026-12-29 からは make_episode.py が作るときに正確な時刻を出す）。
昔の回には時刻が無いので、台本の長い間（gap 0.8 以上・pause）と、音声の無音を順番に合わせて求める。
"""
import json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from make_episode import FFMPEG

# 各話題が始まる行の番号（ch の印が無い台本のぶん）
OLD = {
    '2026-10-22': [0, 7, 21, 31, 41, 55],
    '2026-10-24': [0, 12, 36, 57, 79, 97, 116, 145, 159],
    '2026-10-25': [0, 13, 84, 133],
    '2026-10-27': [0, 13, 34, 52, 68, 83, 100, 128, 142],
    '2026-10-30': [0, 13, 32, 50, 66, 82, 98, 125, 138],
    '2026-10-31': [0, 11, 34, 57, 77, 98, 116, 141, 153],
    '2026-11-11': [0, 10, 31, 54, 72, 88, 104, 137, 149],
    '2026-11-12': [0, 11, 35, 58, 79, 97, 117, 151, 163],
    '2026-11-13': [0, 13, 36, 57, 78, 97, 114, 149, 163],
    '2026-11-14': [0, 9, 28, 46, 62, 78, 93, 118, 131],
    '2026-11-15': [0, 12, 31, 49, 66, 104],
    '2026-11-16': [0, 8, 32, 52, 71, 88, 111, 121],
    '2026-11-17': [0, 12, 30, 44, 62, 78, 92, 117, 129],
    '2026-11-18': [0, 12, 31, 43, 58, 71, 81, 108, 120],
    '2026-11-24': [0, 10, 28, 46, 64, 78, 94, 121, 135],
    '2026-11-25': [0, 10, 28, 46, 66, 84, 102, 130, 148],
    '2026-11-26': [0, 10, 30, 52, 67, 87, 103, 131, 151],
    '2026-11-27': [0, 10, 30, 49, 67, 83, 102, 130, 143],
    '2026-11-28': [0, 10, 34, 57, 81, 104, 131, 144],
    '2026-11-29': [0, 11, 31, 49, 71, 113],
    '2026-11-30': [0, 9, 32, 47, 63, 81, 100, 131, 143],
    '2026-12-01': [0, 9, 30, 51, 72, 93, 118, 131],
    '2026-12-04': [0, 12, 31, 49, 66, 81, 97, 125, 141],
    '2026-12-29': [0, 9, 32, 54, 79, 97, 114, 142, 155],
}


def silences(mp3, least=0.3):
    r = subprocess.run([FFMPEG, '-hide_banner', '-nostats', '-i', str(mp3), '-af', f'silencedetect=noise=-45dB:d={least}', '-f', 'null', '-'],
                       capture_output=True, text=True, encoding='utf-8', errors='replace')
    return [(float(e), float(d)) for e, d in re.findall(r'silence_end: ([\d.]+) \| silence_duration: ([\d.]+)', r.stderr)]


def match(anchors, same, est, lines):
    """台本の長い間と音声の長い無音を、順番を守って1つずつ対応させる（間かくと無音の長さがいちばん合う組）"""
    if len(same) < len(anchors): return {}
    def size(j, k):  # 無音の長さのちがい
        l = lines[anchors[j] - 1]
        return 4 * abs((float(l['pause']) if l.get('pause') else float(l['gap'])) + 0.15 - same[k][1])
    best = [{k: (abs(same[k][0] - est[anchors[0]]) + size(0, k), None) for k in range(len(same) - len(anchors) + 1)}]
    for j in range(1, len(anchors)):
        step, row = est[anchors[j]] - est[anchors[j - 1]], {}
        for k in range(j, len(same) - len(anchors) + j + 1):
            c, prev = min((best[-1][q][0] + abs(same[k][0] - same[q][0] - step), q) for q in best[-1] if q < k)
            row[k] = (c + size(j, k), prev)
        best.append(row)
    k = min(best[-1], key=lambda q: best[-1][q][0]); got = {}
    for j in range(len(anchors) - 1, -1, -1):
        got[anchors[j]] = same[k][0]; k = best[j][k][1]
    return got


def starts(script, mp3, seconds):
    lines, idx = script['lines'], OLD[script['date']]
    # 台本から見積もった、各行の始まり（1文字あたりの秒数は全体の長さから）
    fixed = lambda l: float(l['pause']) if l.get('pause') else float(l.get('gap', 0.35)) + 0.1
    chars = sum(len(l.get('t', '')) for l in lines)
    per = (seconds - 4.4 - sum(map(fixed, lines))) / chars
    est, t = [], 1.9
    for l in lines:
        est.append(t); t += len(l.get('t', '')) * per + fixed(l)
    sil = silences(mp3)
    # 長い間は、台本と音声で同じ順番・同じ数だけ出てくるはず
    anchors = []
    for i, l in enumerate(lines[:-1]):
        if l.get('gap', 0) >= 0.8 or l.get('pause'):
            anchors.append(i + 1)
    same = [(e, d) for e, d in sil if d >= 0.82 and 3 < e < seconds - 3]
    out, notes = [0], []
    if len(same) != len(anchors): notes.append(f'間の数：台本{len(anchors)}・音声{len(same)}')
    known = match(anchors, same, est, lines)
    pts = sorted([(0, 1.9)] + list(known.items()) + [(len(lines), seconds - 2.5)])
    for i in idx[1:]:
        if i in known: out.append(round(known[i], 1)); continue
        a = max(p for p in pts if p[0] <= i); b = min(p for p in pts if p[0] > i)
        ea = est[a[0]]; eb = est[b[0]] if b[0] < len(lines) else t
        guess = a[1] + (est[i] - ea) / (eb - ea) * (b[1] - a[1])
        near = min((e for e, d in sil if d >= 0.42), key=lambda e: abs(e - guess))
        out.append(round(near, 1)); notes.append(f'{i}行目は見積もり {guess:.1f} → {near:.1f}')
    worst = max(abs(o - est[i]) for o, i in zip(out[1:], idx[1:]))
    return out, worst, notes


def main():
    p = ROOT / 'docs' / 'episodes.json'
    eps = json.loads(p.read_text(encoding='utf-8'))
    todo = [e for e in eps if not e.get('starts')]

    def one(e):
        s = json.loads((ROOT / 'scripts' / f"{e['date']}.json").read_text(encoding='utf-8'))
        return starts(s, ROOT / 'docs' / 'audio' / e['url'].rsplit('/', 1)[1], e['seconds'])
    with ThreadPoolExecutor(4) as pool:
        for e, (got, worst, notes) in zip(todo, pool.map(one, todo)):
            ok = len(got) == len(e['chapters']) and got == sorted(got)
            print(e['date'], 'OK' if ok else 'NG', f'見積もりとの差 最大{worst:.0f}秒', *notes)
            if ok: e['starts'] = got
    p.write_text(json.dumps(eps, ensure_ascii=False, indent=1), encoding='utf-8')


if __name__ == '__main__':
    main()
