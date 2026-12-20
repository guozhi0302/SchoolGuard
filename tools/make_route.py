"""產生校園內車輛路徑 src/route.json (遊戲座標 x,z)。
src/path.js (車輛行駛) 與 blender/build_assets.py (地面車道線) 都讀這份檔案，所以兩邊一定一致。
要改路線只要改下面的 WAYPOINTS 再執行: python3 tools/make_route.py
"""
import json, math, os

# 路線控制點：校門口 (0,-22) 直行到 z≈-5，之後逐漸向左(畫面左下方)彎，最後朝畫面左側駛出
WAYPOINTS = [(0, -22), (0, -12), (0, -6), (-0.15, -3.7), (-0.5, -1.5), (-0.95, 0.3), (-1.55, 1.9), (-2.25, 3.1),
             (-3.1, 3.95), (-4.2, 4.65), (-5.6, 5.4), (-7.0, 6.0), (-8.6, 6.55), (-10.8, 7.1), (-14, 7.9), (-20, 9.5), (-30, 12.2)]
STEP = 0.4
STOP_Z = 1.0   # 檢查位置：車頭停在路徑上 z=1.0 的地方

def catmull(p0, p1, p2, p3, n=24):
    out = []
    for i in range(n):
        t = i / n
        t2, t3 = t * t, t * t * t
        out.append(tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2
                                + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3) for k in range(2)))
    return out

P = [WAYPOINTS[0]] + WAYPOINTS + [WAYPOINTS[-1]]
dense = []
for i in range(1, len(P) - 2):
    dense += catmull(P[i - 1], P[i], P[i + 1], P[i + 2])
dense.append(WAYPOINTS[-1])
# 依弧長重新取樣
res = [dense[0]]; acc = 0.0
for a, b in zip(dense, dense[1:]):
    seg = math.dist(a, b)
    while acc + seg >= STEP:
        t = (STEP - acc) / seg
        a = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        res.append(a); seg = math.dist(a, b); acc = 0.0
    acc += seg
res.append(dense[-1])
out = {'stopZ': STOP_Z, 'pts': [[round(x, 3), round(z, 3)] for x, z in res]}
path = os.path.join(os.path.dirname(__file__), '..', 'src', 'route.json')
json.dump(out, open(path, 'w'))
print('points', len(res), 'end', res[-1])
