import math, random
"""
校門警衛 - Blender 建模腳本
用法 (擇一):
    pip install bpy ; python build_assets.py ../assets
    blender -b -P build_assets.py -- ../assets
輸出: guard.glb / car_<type>.glb / scene.glb / cars_meta.json

座標約定: 腳本內全部用「遊戲座標」 x=右, y=上, z=前方(車頭/人臉朝 +z),
內部再轉成 Blender 座標 (x, -z, y)，glTF 匯出時剛好轉回 y-up、朝 +z。
"""
import bpy, bmesh, math, os, sys, json, random
from mathutils import Matrix, Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[0] if argv else "../assets")
os.makedirs(OUT, exist_ok=True)

P = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # 遊戲 -> Blender


def s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexcol(h):
    h = h.lstrip('#')
    return tuple(s2l(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def new_mat(name, hexc, rough=0.7, metal=0.0, emit=None, es=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*hexcol(hexc), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*hexcol(emit), 1)
        b.inputs["Emission Strength"].default_value = es
    return m


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


class MB:
    """以 bmesh 累積幾何，最後輸出成單一物件 (原點可自訂 = 關節)。"""

    def __init__(s):
        s.bm = bmesh.new()
        s.mats = []

    def mi(s, m):
        if m not in s.mats:
            s.mats.append(m)
        return s.mats.index(m)

    @staticmethod
    def xf(c, sc=(1, 1, 1), rot=(0, 0, 0), basis=None):
        Rg = Matrix(basis) if basis is not None else Euler(rot, 'XYZ').to_matrix()
        M = (P @ Rg @ Matrix.Diagonal(sc)).to_4x4()
        M.translation = Vector((c[0], -c[2], c[1]))
        return M

    def fin(s, verts, m, smooth=False):
        mi = s.mi(m)
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = mi
            f.smooth = smooth

    def box(s, c, sz, m, rot=(0, 0, 0)):
        r = bmesh.ops.create_cube(s.bm, size=1.0, matrix=s.xf(c, sz, rot))
        s.fin(r['verts'], m)

    def bar(s, p0, p1, w, m):
        """兩點之間的細桿 (假設桿子不含 x 方向分量)。"""
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        L = d.length
        z = d.normalized()
        x = Vector((1, 0, 0))
        y = z.cross(x)
        basis = ((x.x, y.x, z.x), (x.y, y.y, z.y), (x.z, y.z, z.z))
        r = bmesh.ops.create_cube(s.bm, size=1.0, matrix=s.xf((p0 + p1) / 2, (w, w, L), basis=basis))
        s.fin(r['verts'], m)

    def cyl(s, c, r, h, m, axis='y', seg=12, r2=None):
        rot = {'z': (0, 0, 0), 'y': (-math.pi / 2, 0, 0), 'x': (0, math.pi / 2, 0)}[axis]
        r2 = r if r2 is None else r2
        res = bmesh.ops.create_cone(s.bm, cap_ends=True, cap_tris=False, segments=seg,
                                    radius1=r, radius2=r2, depth=h, matrix=s.xf(c, (1, 1, 1), rot))
        s.fin(res['verts'], m)

    def sphere(s, c, r, m, seg=(12, 8)):
        rx, ry, rz = r if isinstance(r, (tuple, list)) else (r, r, r)
        try:
            res = bmesh.ops.create_uvsphere(s.bm, u_segments=seg[0], v_segments=seg[1], radius=1.0,
                                            matrix=s.xf(c, (rx, ry, rz)))
        except TypeError:
            res = bmesh.ops.create_uvsphere(s.bm, u_segments=seg[0], v_segments=seg[1], diameter=1.0,
                                            matrix=s.xf(c, (rx, ry, rz)))
        s.fin(res['verts'], m, True)

    def blob(s, c, r, m, rnd, jitter=0.18):
        """低多邊形不規則球 (樹葉)。"""
        try:
            res = bmesh.ops.create_icosphere(s.bm, subdivisions=1, radius=1.0, matrix=s.xf(c, (r, r * 0.8, r)))
        except TypeError:
            res = bmesh.ops.create_icosphere(s.bm, subdivisions=1, diameter=1.0, matrix=s.xf(c, (r, r * 0.8, r)))
        for v in res['verts']:
            v.co += Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * r * jitter
        s.fin(res['verts'], m)

    def prism(s, pts_zy, x0, x1, m):
        """側面輪廓 (z,y) 沿 x 擠出。"""
        bm = s.bm
        vs = [bm.verts.new((x0, -z, y)) for z, y in pts_zy]
        f = bm.faces.new(vs)
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        nv = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=(x1 - x0, 0, 0), verts=nv)
        fs = [e for e in r['geom'] if isinstance(e, bmesh.types.BMFace)] + [f]
        mi = s.mi(m)
        for e in r['geom']:
            if isinstance(e, bmesh.types.BMFace):
                e.material_index = mi
        f.material_index = mi

    def quad(s, pts, m, uvs, want_normal):
        bm = s.bm
        vs = [bm.verts.new((p[0], -p[2], p[1])) for p in pts]
        f = bm.faces.new(vs)
        f.material_index = s.mi(m)
        f.normal_update()
        wn = Vector((want_normal[0], -want_normal[2], want_normal[1]))
        if f.normal.dot(wn) < 0:
            f.normal_flip()
        uvl = bm.loops.layers.uv.verify()
        for l, uv in zip(f.loops, uvs):
            l[uvl].uv = uv

    def build(s, name, pivot=(0, 0, 0), recalc=True):
        if recalc:
            bmesh.ops.recalc_face_normals(s.bm, faces=s.bm.faces)
        pv = Vector((pivot[0], -pivot[2], pivot[1]))
        bmesh.ops.translate(s.bm, vec=-pv, verts=s.bm.verts)
        me = bpy.data.meshes.new(name)
        s.bm.to_mesh(me)
        s.bm.free()
        for m in s.mats:
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        ob.location = pv
        bpy.context.scene.collection.objects.link(ob)
        return ob


def export(fn):
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, fn), export_format='GLB', export_apply=True,
                              export_yup=True, export_cameras=False, export_lights=False,
                              use_selection=False)
    bdir = os.path.join(os.path.dirname(OUT), 'blender', 'blend')
    os.makedirs(bdir, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(bdir, fn.replace('.glb', '.blend')), copy=True)
    print("exported", fn)


# ---------------------------------------------------------------- 警衛
def build_guard():
    reset()
    M = {
        'Shirt': new_mat('Shirt', '#8ec5ee', 0.85),
        'Collar': new_mat('Collar', '#dff0fb', 0.85),
        'Pants': new_mat('Pants', '#17181c', 0.9),
        'Shoe': new_mat('Shoe', '#0c0c0e', 0.4),
        'Skin': new_mat('Skin', '#e8b99a', 0.75),
        'Cap': new_mat('Cap', '#1d2b4a', 0.8),
        'Badge': new_mat('Badge', '#d9b640', 0.4, 0.6),
        'Black': new_mat('Black', '#050505', 0.5),
        'Belt': new_mat('Belt', '#0b0b0d', 0.5),
    }
    # torso (樞軸在腰)
    t = MB()
    t.box((0, 0.96, 0), (0.35, 0.16, 0.21), M['Pants'])
    t.box((0, 1.0, 0), (0.385, 0.05, 0.225), M['Belt'])
    t.box((0, 1.27, 0), (0.38, 0.54, 0.22), M['Shirt'])
    t.box((0, 1.47, 0), (0.50, 0.09, 0.21), M['Shirt'])
    t.box((0, 1.535, 0.01), (0.19, 0.04, 0.17), M['Collar'])
    t.box((0.09, 1.38, 0.113), (0.075, 0.055, 0.012), M['Badge'])
    t.box((-0.09, 1.38, 0.113), (0.09, 0.07, 0.012), M['Collar'])
    t.cyl((0, 1.585, 0), 0.045, 0.08, M['Skin'], 'y', 10)
    t.build('torso', (0, 0.9, 0))
    # head
    h = MB()
    h.sphere((0, 1.67, 0), (0.10, 0.115, 0.105), M['Skin'])
    h.sphere((0, 1.735, -0.005), (0.118, 0.075, 0.118), M['Cap'])
    h.box((0, 1.705, 0.115), (0.17, 0.018, 0.10), M['Cap'])
    h.sphere((0.037, 1.675, 0.094), 0.014, M['Black'], (6, 4))
    h.sphere((-0.037, 1.675, 0.094), 0.014, M['Black'], (6, 4))
    h.build('head', (0, 1.58, 0))
    # arms (樞軸在肩)
    for nm, x in (('armL', 0.255), ('armR', -0.255)):
        a = MB()
        a.cyl((x, 1.31, 0), 0.058, 0.30, M['Shirt'], 'y', 10)
        a.cyl((x, 1.04, 0), 0.044, 0.26, M['Skin'], 'y', 10)
        a.sphere((x, 0.89, 0), 0.05, M['Skin'], (8, 6))
        a.build(nm, (x, 1.46, 0))
    # legs (樞軸在髖)
    for nm, x in (('legL', 0.1), ('legR', -0.1)):
        l = MB()
        l.cyl((x, 0.5, 0), 0.078, 0.84, M['Pants'], 'y', 10)
        l.box((x, 0.045, 0.05), (0.12, 0.09, 0.28), M['Shoe'])
        l.build(nm, (x, 0.92, 0))
    export('guard.glb')


# ---------------------------------------------------------------- 車輛
CARS = {
    'sedan': dict(L=4.60, W=1.82, h0=0.26, nose=0.74, belt=0.96, tail=0.94, zws=0.95, zrf=0.28, zrb=-0.95, zrs=-1.45, roof=1.46, wb=2.70, wr=0.33),
    'suv': dict(L=4.55, W=1.92, h0=0.40, nose=1.00, belt=1.14, tail=1.30, zws=1.00, zrf=0.60, zrb=-1.95, zrs=-2.15, roof=1.74, wb=2.75, wr=0.37),
    'hatch': dict(L=3.95, W=1.72, h0=0.22, nose=0.68, belt=0.92, tail=1.02, zws=0.80, zrf=0.32, zrb=-1.00, zrs=-1.78, roof=1.48, wb=2.50, wr=0.31),
    'van': dict(L=4.90, W=1.92, h0=0.30, nose=1.02, belt=1.16, tail=1.30, zws=1.28, zrf=0.98, zrb=-2.30, zrs=-2.42, roof=1.98, wb=3.00, wr=0.36),
    # 小貨車：平頭 (cab-over) 輕型貨車——車頭短、引擎室不往前凸，擋風玻璃近乎直立，後面是貨斗
    'pickup': dict(L=4.30, W=1.78, h0=0.26, nose=0.92, belt=1.00, tail=0.85, zws=1.86, zrf=1.50, zrb=0.98, zrs=0.88, roof=1.80, wb=2.60, wr=0.31, bed=True),
}


def build_car(key, p):
    reset()
    M = {
        'Paint': new_mat('Paint', '#ffffff', 0.35, 0.3),
        'Glass': new_mat('Glass', '#4a6378', 0.1, 0.0),
        'Trim': new_mat('Trim', '#202226', 0.6),
        'Tire': new_mat('Tire', '#101012', 0.9),
        'Hub': new_mat('Hub', '#b9bcc2', 0.3, 0.8),
        'Plate': new_mat('Plate', '#f4f4ee', 0.6),
        'Headlight': new_mat('Headlight', '#fff3c4', 0.2, emit='#fff3c4', es=0.8),
        'Taillight': new_mat('Taillight', '#a01010', 0.3, emit='#ff2020', es=0.6),
        'Interior': new_mat('Interior', '#1b1d22', 0.9),
        'DriverSkin': new_mat('DriverSkin', '#d9a98a', 0.8),
        'DriverShirt': new_mat('DriverShirt', '#3b4252', 0.9),
        'Sticker': new_mat('Sticker', '#ffffff', 0.6),
    }
    L, W, h0, nose, belt, tail = p['L'], p['W'], p['h0'], p['nose'], p['belt'], p['tail']
    zws, zrf, zrb, zrs, roof = p['zws'], p['zrf'], p['zrb'], p['zrs'], p['roof']
    wb, wr = p['wb'], p['wr']
    b = MB()
    # 車身
    if p.get('bed'):
        pts = [(-L / 2, h0), (L / 2, h0), (L / 2, nose), (zws, belt), (zrs, belt), (zrs, 0.80), (-L / 2, 0.80)]
    else:
        pts = [(-L / 2, h0), (L / 2, h0), (L / 2, nose), (zws, belt), (zrs, belt), (-L / 2, tail)]
    b.prism(pts, -W / 2, W / 2, M['Paint'])
    # 玻璃艙
    gw = W * 0.45
    b.prism([(zws, belt - 0.02), (zrf, roof - 0.06), (zrb, roof - 0.06), (zrs, belt - 0.02)], -gw, gw, M['Glass'])
    # 擋風玻璃 / 後窗：明確補上玻璃面 (稜柱的斜面沒有輸出，會露出底下的車身塗色)
    gz0, gy0, gz1, gy1 = zws, belt - 0.02, zrf, roof - 0.06
    gq = MB()
    # 玻璃面與上面稜柱的斜面完全共面 (深度競爭 → 後窗/擋風玻璃閃爍成條紋)：把玻璃面沿外法線外推一點點
    GO = 0.035
    def outn(dz, dy, sign):   # 斜面 (z,y) 方向向量的外法線 (z,y 分量)
        n = math.hypot(dz, dy)
        return (sign * dy / n, -sign * dz / n)
    nz, ny = outn(gz1 - gz0, gy1 - gy0, 1)
    gq.quad([(-gw, gy0 + ny * GO, gz0 + nz * GO), (gw, gy0 + ny * GO, gz0 + nz * GO), (gw, gy1 + ny * GO, gz1 + nz * GO), (-gw, gy1 + ny * GO, gz1 + nz * GO)], M['Glass'], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, gz0 - gz1, gy1 - gy0))
    rz0, rz1 = zrs, zrb
    nz, ny = outn(rz1 - rz0, gy1 - gy0, -1)
    gq.quad([(-gw, gy0 + ny * GO, rz0 + nz * GO), (gw, gy0 + ny * GO, rz0 + nz * GO), (gw, gy1 + ny * GO, rz1 + nz * GO), (-gw, gy1 + ny * GO, rz1 + nz * GO)], M['Glass'], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, rz1 - rz0, -(gy1 - gy0)))
    # 車頂與立柱
    b.box((0, roof - 0.03, (zrf + zrb) / 2 + 0.0), (W * 0.95, 0.07, (zrf - zrb) + 0.16), M['Paint'])
    for sx in (-1, 1):
        px = sx * W * 0.465
        b.bar((px, belt - 0.02, zws), (px, roof - 0.05, zrf), 0.07, M['Paint'])
        b.bar((px, belt - 0.02, zrs), (px, roof - 0.05, zrb), 0.08, M['Paint'])
        if not p.get('bed'):
            b.box((px, (belt + roof) / 2 - 0.02, (zrf + zrb) / 2 - 0.05), (0.06, roof - belt - 0.05, 0.10), M['Paint'])   # B 柱 (平頭貨車：車門後緣就是駕駛艙後柱，不另設)
    # 保險桿 / 水箱罩 / 燈 / 車牌
    b.box((0, h0 + 0.15, L / 2 - 0.03), (W * 0.97, 0.30, 0.16), M['Trim'])
    b.box((0, h0 + 0.15, -L / 2 + 0.03), (W * 0.97, 0.30, 0.16), M['Trim'])
    b.box((0, nose - 0.2, L / 2 + 0.005), (W * 0.42, 0.16, 0.06), M['Trim'])
    for sx in (-1, 1):
        b.box((sx * W * 0.36, nose - 0.08, L / 2 - 0.01), (0.30, 0.12, 0.07), M['Headlight'])
        b.box((sx * W * 0.38, tail - 0.18 if not p.get('bed') else 0.62, -L / 2 + 0.01), (0.26, 0.14, 0.07), M['Taillight'])
        # 後照鏡
        b.box((sx * (W / 2 + 0.09), belt + 0.10, zws - 0.22), (0.13, 0.10, 0.17), M['Paint'])
    b.box((0, h0 + 0.17, L / 2 + 0.05), (0.38, 0.13, 0.02), M['Plate'])
    b.box((0, h0 + 0.20, -L / 2 - 0.05), (0.38, 0.13, 0.02), M['Plate'])
    # 內裝 + 駕駛 (在左側 = +x)
    zmid = (zws + zrs) / 2
    if p.get('bed'):
        b.box((0, belt + 0.13, zmid - 0.2), (W * 0.82, 0.26, (zws - zrs) - 0.65), M['Interior'])   # 儀表板縮短壓低，不戳出擋風玻璃
    else:
        sl = (roof - 0.06 - (belt - 0.02)) / (zws - zrf)                                          # 擋風玻璃斜率：儀表板頂面必須低於玻璃，不能戳出去
        dt = belt - 0.02 + sl * 0.32 - 0.06
        b.box((0, (dt + belt - 0.15) / 2, zws - 0.32 - 0.25), (W * 0.82, dt - (belt - 0.15), 0.50), M['Interior'])   # 儀表板：退到擋風玻璃下方內側
        zs1 = zws - 1.25                                                                          # 前座椅背 (駕駛後方)
        b.box((0, belt + 0.14, zs1), (W * 0.80, 0.40, 0.16), M['Interior'])
        zs2 = zrs + 0.55                                                                          # 後座椅背 (緊貼後窗下緣前方，不是一整塊長方體)
        if zs1 - zs2 > 0.6:
            b.box((0, belt + 0.12, zs2), (W * 0.80, 0.36, 0.16), M['Interior'])
    dz = zws - (0.60 if p.get('bed') else 0.95)
    b.box((W * 0.22, belt + 0.14, dz), (0.40, 0.30, 0.22), M['DriverShirt'])
    b.sphere((W * 0.22, roof - 0.33, dz), 0.10, M['DriverSkin'], (10, 6))
    b.cyl((W * 0.22, belt + 0.20, zws - (0.38 if p.get('bed') else 0.65)), 0.15, 0.025, M['Trim'], 'z', 14)
    # 皮卡後斗 / 休旅車行李架
    if p.get('bed'):
        zb0, zb1 = zrs, -L / 2
        zc, zl = (zb0 + zb1) / 2, zb0 - zb1
        for sx in (-1, 1):
            b.box((sx * (W / 2 - 0.04), 0.96, zc), (0.08, 0.34, zl), M['Paint'])
        b.box((0, 0.96, zb0 - 0.04), (W, 0.34, 0.08), M['Paint'])
        b.box((0, 0.96, zb1 + 0.04), (W, 0.34, 0.08), M['Paint'])
        b.box((0, 0.82, zc), (W - 0.1, 0.04, zl - 0.1), M['Interior'])
    if key == 'suv':
        for sx in (-1, 1):
            b.box((sx * W * 0.38, roof + 0.05, (zrf + zrb) / 2), (0.05, 0.05, (zrf - zrb)), M['Trim'])
    b.build('body')
    gq.build('glass_front', recalc=False)
    # 輪子 (各自獨立、原點在輪心，可旋轉)
    for nm, sx, sz in (('wheel_FL', 1, 1), ('wheel_FR', -1, 1), ('wheel_RL', 1, -1), ('wheel_RR', -1, -1)):
        w = MB()
        cx = sx * (W / 2 - 0.08)
        c = (cx, wr, sz * wb / 2)
        w.cyl(c, wr, 0.26, M['Tire'], 'x', 14)
        w.cyl((cx + sx * 0.02, wr, sz * wb / 2), wr * 0.6, 0.26, M['Hub'], 'x', 10)
        w.build(nm, c)
    # 擋風玻璃上的停車證貼紙 (駕駛側 = +x)，名稱 sticker
    tz, ty = zrf - zws, (roof - 0.06) - belt
    tl = math.hypot(tz, ty)
    t = (tz / tl, ty / tl)          # 沿玻璃向上 (z,y)
    n = (ty / tl, -tz / tl)         # 外法線 (z,y)
    along = 0.22
    cz = zws + t[0] * along + n[0] * 0.012
    cy = belt + t[1] * along + n[1] * 0.012
    cx = W * 0.27
    sw, sh = 0.34, 0.25
    xs = (-1, 1, 1, -1)
    hs = (-1, -1, 1, 1)
    pts = []
    for a, bb in zip(xs, hs):
        pts.append((cx + a * sw / 2, cy + bb * sh / 2 * t[1], cz + bb * sh / 2 * t[0]))
    st = MB()
    st.quad(pts, M['Sticker'], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, n[1], n[0]))
    st.build('sticker', recalc=False)
    export(f'car_{key}.glb')
    return dict(L=L, W=W, H=roof, wb=wb, wr=wr, sticker=[cx, cy, cz])


# ---------------------------------------------------------------- 場景
ROAD_SHIFT = 15.2   # 馬路為 4 線道 x 3.2 m (z -22 ~ -34.8)：馬路對側 (人行道/行道樹/高架橋/大樓/號誌) 整體往學校方向平移 15.2 m
ROAD_FAR = -34.8    # 馬路對側路緣 z


def build_scene():
    reset()
    rnd = random.Random(7)
    M = {n: new_mat(n, *a) for n, a in {
        'Stone': ('#60666e', 0.85), 'Asphalt': ('#383a3e', 0.95), 'Paint': ('#d6d2c6', 0.8),
        'Tan': ('#c9b184', 0.8), 'White': ('#e8e8e4', 0.8), 'Yellow': ('#e2b81b', 0.6), 'Black': ('#0d0d0f', 0.6),
        'GraniteRed': ('#7b4a42', 0.55), 'GraniteRose': ('#a98073', 0.5), 'RoseBand': ('#c2a398', 0.45),
        'Slate': ('#555c74', 0.5), 'WallCream': ('#d8d1c2', 0.8), 'PlanterWhite': ('#e8e3d8', 0.8),
        'Leaf1': ('#4f7a34', 0.9), 'Leaf2': ('#6d8f2f', 0.9), 'Leaf3': ('#9aa63a', 0.9), 'Leaf4': ('#3f6a33', 0.9),
        'Trunk': ('#4a3b30', 0.95), 'GlassTeal': ('#2c7f7a', 0.15), 'GlassDark': ('#2a5d66', 0.15),
        'Fence': ('#dcc27c', 0.6), 'Concrete': ('#8d9096', 0.9), 'Concrete2': ('#a9acb0', 0.9),
        'Tower': ('#727b88', 0.7), 'TowerDark': ('#4d5663', 0.5), 'Steel': ('#7e838b', 0.5, 0.6),
        'Cream': ('#e9e2c9', 0.7), 'Pole': ('#4c5a50', 0.6), 'RedLamp': ('#ff2a2a', 0.3),
        'GlassLight': ('#a8bcc8', 0.12, 0.2), 'TowerBand': ('#a9acb0', 0.9), 'Brick': ('#9c5b3f', 0.85), 'RoofRed': ('#c4572f', 0.7), 'Cream2': ('#e3d3a8', 0.8), 'Tan2': ('#c8a76a', 0.8), 'PinkWall': ('#b99a8e', 0.8), 'WinGreen': ('#2f7a5c', 0.3), 'TowerWarm': ('#9a8f84', 0.75), 'TowerBlue': ('#7d8ea0', 0.7), 'TowerFar': ('#8e9aa8', 0.8), 'FenceWhite': ('#e6e6e2', 0.8), 'Lawn': ('#5d8a3a', 0.95), 'SignBoard': ('#101114', 0.6),
    }.items()}
    M['RedLamp'] = new_mat('RedLamp', '#ff2a2a', 0.3, emit='#ff2020', es=2.5)

    # ---- 地面 (含 UV: 1 單位 = 4 公尺)
    g = MB()
    x0, x1, z0, z1 = -130, 60, -22, 90   # 往左延伸，避免左側露出背景色 (淺藍色)
    g.quad([(x0, 0, z1), (x1, 0, z1), (x1, 0, z0), (x0, 0, z0)], M['Stone'],
           [(x0 / 4, -z1 / 4), (x1 / 4, -z1 / 4), (x1 / 4, -z0 / 4), (x0 / 4, -z0 / 4)], (0, 1, 0))
    g.build('ground_plaza', recalc=False)
    r = MB()
    r.quad([(-90, -0.03, -22), (90, -0.03, -22), (90, -0.03, ROAD_FAR), (-90, -0.03, ROAD_FAR)], M['Asphalt'],
           [(-90 / 8, -22 / 8), (90 / 8, -22 / 8), (90 / 8, ROAD_FAR / 8), (-90 / 8, ROAD_FAR / 8)], (0, 1, 0))
    r.build('ground_road', recalc=False)
    # 馬路對側 (人行道、高架橋下) 的地面：鋪面一路延伸到遠景，避免露出背景
    f = MB()
    f.quad([(-300, -0.02, ROAD_FAR), (300, -0.02, ROAD_FAR), (300, -0.02, -140), (-300, -0.02, -140)], M['Stone'],
           [(-300 / 4, -ROAD_FAR / 4), (300 / 4, -ROAD_FAR / 4), (300 / 4, 140 / 4), (-300 / 4, 140 / 4)], (0, 1, 0))
    f.build('ground_far', recalc=False)

    e = MB()  # 靜態物件
    e2 = MB()  # 馬路與馬路對側 (人行道、高架橋、紅綠燈、遠景大樓)：整體往學校方向平移 ROAD_SHIFT
    # 車道線 / 停止線：沿 src/route.json (由 tools/make_route.py 產生) 的車輛路線，左右各 2 m
    ll = MB()  # 車道線 (獨立物件 lane_lines，第三關起由遊戲隱藏)
    import json as _json
    route = _json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'route.json')))
    RP = route['pts']

    def line_seg(p0, p1, mat, w=0.12):
        dx, dz = p1[0] - p0[0], p1[1] - p0[1]
        L = math.hypot(dx, dz)
        ll.box(((p0[0] + p1[0]) / 2, 0.006, (p0[1] + p1[1]) / 2), (w, 0.012, L + 0.06), mat, rot=(0, math.atan2(dx, dz), 0))

    def normal(i):  # 路徑右側(+x 方向)的單位法向量
        a, b = RP[max(0, i - 1)], RP[min(len(RP) - 1, i + 1)]
        dx, dz = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dz)
        return dz / L, -dx / L

    for off in (-2.0, 2.0):
        prev = None
        for i in range(0, len(RP), 3):
            nx, nz = normal(i)
            pt = (RP[i][0] + nx * off, RP[i][1] + nz * off)
            if prev: line_seg(prev, pt, M['Tan'])
            prev = pt
        # 路線盡頭之後沿最後方向再延伸
        nx, nz = normal(len(RP) - 1)
        a, b = RP[-2], RP[-1]
        dl = math.hypot(b[0] - a[0], b[1] - a[1])
        dx, dz = (b[0] - a[0]) / dl, (b[1] - a[1]) / dl
        line_seg(prev, (prev[0] + dx * 12, prev[1] + dz * 12), M['Tan'])
    # 停止線：垂直於路線，位於 stopZ
    si = next(i for i, q in enumerate(RP) if q[1] >= route['stopZ'])
    nx, nz = normal(si)
    line_seg((RP[si][0] - nx * 2.05, RP[si][1] - nz * 2.05), (RP[si][0] + nx * 2.05, RP[si][1] + nz * 2.05), M['White'], w=0.22)
    ll.build('lane_lines', recalc=False)
    # 道路標線 (每線道 3.2 m)：近側外線 z -22~-25.2、近側內線 -25.2~-28.4、雙黃線 z=-28.4、
    # 遠側內線 -28.4~-31.6、遠側外線 -31.6~-34.8；用不平移的 mk 建構
    LW = 3.2
    ZY = -22 - 2 * LW                 # 雙黃線 (道路中線)
    ZD = (-22 - LW, -22 - 3 * LW)     # 白色虛線：分隔各方向兩線道
    mk = MB()
    for (xa, xb) in [(-100.0, -15.8), (14.6, 100.0)]:   # 黃色雙實線；兩側斑馬線之間的路口不畫
        for dz in (-0.22, 0.22):
            mk.box(((xa + xb) / 2, 0.004, ZY + dz), (xb - xa, 0.012, 0.2), M['Yellow'])
    for zdiv in ZD:   # 白色虛線分隔各方向兩線道 (路口內不畫)
        for (xa, xb) in [(-100.0, -15.8), (14.6, 100.0)]:
            x = xa
            while x + 3.0 <= xb:
                mk.box((x + 1.5, 0.004, zdiv), (3.0, 0.012, 0.15), M['White'])
                x += 6.0
    # 停止線：往 +x 的兩線道停在左斑馬線左邊；往 -x 的兩線道停在右斑馬線右邊
    mk.box((-15.0, 0.004, -22 - LW), (0.4, 0.012, 2 * LW), M['White'])
    mk.box((13.8, 0.004, -22 - 3 * LW), (0.4, 0.012, 2 * LW), M['White'])
    mk.box((0, 0.004, -22.3), (140, 0.012, 0.18), M['White'])    # 近側路緣邊線
    mk.box((0, 0.004, ROAD_FAR + 0.3), (140, 0.012, 0.18), M['White'])    # 遠側邊線
    # 斑馬線：橫跨馬路 (行人沿 z 方向穿越)，條紋與車流平行 (沿 x 方向的長條)；12.8 m 寬的路面 11 條
    for k in range(11):
        mk.box((-12.6, 0.004, -22.9 - k * 1.14), (3.0, 0.012, 0.6), M['White'])
        mk.box((11.5, 0.004, -22.9 - k * 1.14), (3.0, 0.012, 0.6), M['White'])   # 右側斑馬線
    mk.build('env_marks')
    # 對面 (高架橋下) 的人行道：路緣 + 鋪面，斑馬線連接到這裡
    e2.box((0, 0.07, -49.95), (200, 0.16, 0.3), M['Concrete2'])
    # 人行道鋪面：獨立物件 ground_farwalk (JS 會貼上與地面相同的地磚貼圖)，UV 以平移後的世界座標計算讓磚縫與高架橋下地面對齊
    fw = MB()
    zw0, zw1 = -50.1, -58.0
    fw.quad([(-100, 0.13, zw0), (100, 0.13, zw0), (100, 0.13, zw1), (-100, 0.13, zw1)], M['Stone'],
            [(-100 / 4, -(zw0 + ROAD_SHIFT) / 4), (100 / 4, -(zw0 + ROAD_SHIFT) / 4), (100 / 4, -(zw1 + ROAD_SHIFT) / 4), (-100 / 4, -(zw1 + ROAD_SHIFT) / 4)], (0, 1, 0))
    fwo = fw.build('ground_farwalk', recalc=False); fwo.location.y -= ROAD_SHIFT
    # 路緣 (校門口留出車道缺口)
    # (校門口前的凸起路緣已移除，人行道與路面齊平)
    # ---- 左側: 紅褐色門柱 + 矮牆 + 黃色格柵
    e.box((-7.6, 2.4, -9.0), (1.7, 4.8, 1.7), M['GraniteRed'])
    e.box((-7.6, 4.85, -9.0), (1.9, 0.14, 1.9), M['Concrete2'])
    e.box((-13.825, 0.6, -9.0), (12.35, 1.2, 0.9), M['GraniteRed'])    # 矮牆止於 x=-20 (鄰宅圍牆轉角)，不凸進鄰宅花園
    e.box((-13.825, 1.25, -9.0), (12.35, 0.1, 1.0), M['Concrete2'])
    for i in range(0, 32):
        x = -8.6 - i * 0.36
        e.box((x, 1.72, -9.0), (0.07, 0.9, 0.07), M['Fence'])
        if i % 4 == 0:
            e.box((x - 0.18, 1.72, -9.0), (0.36, 0.06, 0.06), M['Fence'])
    e.box((-13.5, 1.30, -9.0), (9.6, 0.05, 0.12), M['Fence'])
    e.box((-13.5, 2.20, -9.0), (9.6, 0.05, 0.12), M['Fence'])
    e.box((-6.6, 0.45, -8.4), (0.5, 0.9, 0.5), M['Cream'])   # 柵欄機箱
    # 左後草地帶
    # 校園草地：單一梯形，左邊緣貼著 45° 圍牆線 (z=-7.5 時 x=-21.5、z=-0.5 時 x=-28.5)，一路鋪到牆底
    e.quad([(-20.5, 0.04, -8.5), (-6.0, 0.04, -8.5), (-6.0, 0.04, -0.5), (-28.5, 0.04, -0.5)], M['Lawn'], [(0, 0)] * 4, (0, 1, 0))
    # ---- 左側鄰宅：通透的矮圍牆 (矮牆 + 細鐵欄) + 簡單庭園 (x -70 ~ -24, z -9 ~ 8，階梯形外緣避開校園道路)
    def yard_fence(x0, z0, x1, z1):
        L = math.hypot(x1 - x0, z1 - z0); n = max(1, int(L / 0.5))
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        rot = (0, math.atan2(x1 - x0, z1 - z0), 0)   # 長邊沿 z 的方塊，繞鉛直軸旋轉到線段方向
        e.box((cx, 0.25, cz), (0.3, 0.5, L), M['Concrete'], rot=rot)
        e.box((cx, 0.54, cz), (0.38, 0.07, L), M['Concrete2'], rot=rot)
        e.box((cx, 1.40, cz), (0.07, 0.05, L), M['Black'], rot=rot)
        for i in range(n + 1):
            e.box((x0 + (x1 - x0) * i / n, 0.97, z0 + (z1 - z0) * i / n), (0.045, 0.85, 0.045), M['Black'])
    # 與校園之間的圍牆斜約 45 度 (依空照圖)：從街側矮牆轉角 (-24,-9) 往校園內 (+z) 且往 -x 斜出
    yard = [(-20, -9), (-37, 8), (-70, 8), (-70, -13), (-20, -13), (-20, -9)]   # 南緣(-Z)外推到 z=-13，與誠愛花圃大樓南緣齊平   # 圍牆往校門口方向平移 5 格地磚 (4 m)；最後一段接校園原有的矮牆端點
    for (ax, az), (bx, bz) in zip(yard, yard[1:]):
        yard_fence(ax, az, bx, bz)
    for pt in yard[:-1]:
        e.box((pt[0], 0.85, pt[1]), (0.4, 1.7, 0.4), M['Concrete2'])
    # 草皮 (梯形，斜邊貼著 45 度圍牆內側)
    e.quad([(-21.2, 0.03, -8.6), (-37.4, 0.03, 7.6), (-69.6, 0.03, 7.6), (-69.6, 0.03, -8.6)], M['Lawn'], [(0, 0)] * 4, (0, 1, 0))
    e.quad([(-20.4, 0.03, -12.6), (-20.4, 0.03, -8.6), (-69.6, 0.03, -8.6), (-69.6, 0.03, -12.6)], M['Lawn'], [(0, 0)] * 4, (0, 1, 0))   # 南側外推的草皮
    # 石板小徑 (彎曲的踏石) 與碎石鋪面
    for i in range(12):
        sx = -32.0 - i * 2.7
        sz = -2.0 + 2.6 * math.sin(i * 0.55) + (0.0 if i < 4 else 0.7 * (i - 4) * 0.25)
        e.box((sx, 0.05, sz), (1.3, 0.05, 0.9), M['Stone'], rot=(0, 0, rnd.uniform(-0.3, 0.3)))
    for (sx, sz) in [(-33.2, -1.5), (-34.6, -2.5), (-35.5, -3.9), (-35.9, -5.4)]:   # 步道延伸到水池東側池邊
        e.box((sx, 0.05, sz), (1.2, 0.05, 0.9), M['Stone'], rot=(0, 0, rnd.uniform(-0.3, 0.3)))
    e.box((-50, 0.045, -4.6), (6.0, 0.04, 2.4), M['Concrete2'])
    # 小池塘 + 池邊石
    e.cyl((-32, 0.05, -6.0), 2.6, 0.06, M['GlassTeal'], 'y', 24)
    for k in range(10):
        a = k * math.tau / 10
        e.sphere((-32 + 2.75 * math.cos(a), 0.14, -6.0 + 2.75 * math.sin(a)), (0.45, 0.22, 0.38), M['Concrete'])
    # 涼亭 (四柱 + 屋頂) 與長椅
    for dx in (-1.6, 1.6):
        for dz in (-1.3, 1.3):
            e.cyl((-61 + dx, 1.3, -2.5 + dz), 0.1, 2.6, M['GraniteRed'], 'y', 8)
    e.box((-61, 2.7, -2.5), (4.4, 0.18, 3.8), M['Slate'])
    e.box((-61, 3.0, -2.5), (3.0, 0.3, 2.6), M['Slate'])
    e.box((-61, 0.1, -2.5), (3.6, 0.2, 3.0), M['Concrete2'])
    e.box((-61, 0.55, -1.2), (2.0, 0.08, 0.5), M['Trunk'])
    e.box((-61, 0.28, -1.2), (1.8, 0.5, 0.4), M['Concrete'])
    # 花圃灌木 (沿圍牆內側) 與庭園燈
    for i in range(0, 25):                                                # 新南緣內側灌木
        e.blob((-21.5 - i * 1.95, 0.45, -12.3), rnd.uniform(0.5, 0.75), M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])], rnd)
        if i % 3 == 0:
            e.blob((-21.5 - i * 1.95 + 0.5, 0.78, -12.0), 0.2, M['Yellow'], rnd)
    for i in range(0, 4):
        e.blob((-68.9, 0.5, -8.5 - i * 1.3), rnd.uniform(0.5, 0.7), M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])], rnd)
    for i in range(0, 12):
        e.blob((-68.9, 0.5, -7.5 + i * 1.3), rnd.uniform(0.5, 0.7), M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])], rnd)
    for lx, lz in [(-37, -0.5), (-52, -2.0), (-66, 4.5)]:
        e.cyl((lx, 0.5, lz), 0.07, 1.0, M['Black'], 'y', 8)
        e.box((lx, 1.12, lz), (0.28, 0.26, 0.28), M['Cream'])
    # ---- 右側: 誠愛樓
    zc, zl = 5, 36
    DY = 3.4                            # 收發室/車道入口上方加一層樓 (同樣玫瑰紅棕色花崗岩)：深色框與以上樓層整體上移 DY
    e.box((12, (5.0 + DY) / 2, zc), (12, 5.0 + DY, zl), M['GraniteRose'])
    for yb in (3.9 + DY, 4.45 + DY):
        e.box((5.95, yb, zc), (0.12, 0.14, zl), M['RoseBand'])
    for yb in (3.9, 4.45):
        e.box((5.95, yb, zc), (0.12, 0.14, zl), M['RoseBand'])
    # 汽車入口
    e.box((5.96, 1.9, 1.0), (0.08, 3.8, 9.0), M['Black'])   # 雙向車道入口：往攝影機方向 (+z) 加寬 1.6 m (2 格地磚)
    e.box((5.2, 4.0, 1.0), (1.8, 0.26, 10.2), M['Steel'])
    e.box((5.88, 3.78, 1.0), (0.1, 0.12, 9.0), M['Yellow'])
    for k in range(-17, 17):
        if k % 2 == 0:
            e.box((5.88, 3.78, 1.0 + k * 0.26), (0.11, 0.13, 0.13), M['Black'])
    for z in (-0.5, 2.5):   # 出入口三等分 (z -3.5~5.5)：兩根分隔柱在 1/3、2/3 處；最南 1/3 = 出口車道 (z=-2.0)、中間 1/3 = 入口車道 (z=1.0)、最北 1/3 不通行
        e.cyl((5.0, 1.6, z), 0.11, 3.2, M['Steel'], 'y', 10)
        for k in range(0, 5):
            e.cyl((5.0, 0.35 + k * 0.62, z), 0.115, 0.3, M['Yellow'] if k % 2 == 0 else M['Black'], 'y', 10)
    # 警衛亭
    # 窗戶跨過花圃建築西南轉角 (x=6, z=-13)：車道側 (x=6 面) 與馬路側 (z=-13 面) 各一段落地窗，下有窗台、上有窗楣，轉角立柱相接 (參考照片)
    for (cx, cy, cz, sx, sy, sz, mm) in [
        (5.97, 1.85, -10.45, 0.06, 1.8, 5.1, 'GlassTeal'),        # 車道側窗
        (8.4, 1.85, -13.03, 4.8, 1.8, 0.06, 'GlassTeal'),       # 馬路側窗
        # 凸起的花崗岩裝飾框 (形狀類似上方深色框：上下橫條 + 兩端立柱，連續繞過轉角)
        (5.85, 0.75, -10.3, 0.32, 0.4, 5.7, 'RoseBand'),         # 下框 (車道側)
        (8.55, 0.75, -13.16, 5.3, 0.4, 0.32, 'RoseBand'),        # 下框 (馬路側)
        (5.85, 2.95, -10.3, 0.32, 0.4, 5.7, 'RoseBand'),         # 上框 (車道側)
        (8.55, 2.95, -13.16, 5.3, 0.4, 0.32, 'RoseBand'),        # 上框 (馬路側)
        (5.85, 1.85, -7.65, 0.32, 2.6, 0.4, 'RoseBand'),         # 車道側端柱
        (11.0, 1.85, -13.16, 0.4, 2.6, 0.32, 'RoseBand'),        # 馬路側端柱
    ]:
        e.box((cx, cy, cz), (sx, sy, sz), M[mm])
    for zz in (-12.0, -10.9, -9.8, -8.7):                        # 窗格分隔
        e.box((5.95, 1.85, zz), (0.05, 1.8, 0.05), M['Steel'])
    for xx in (7.2, 8.4, 9.6):
        e.box((xx, 1.85, -13.0), (0.05, 1.8, 0.05), M['Steel'])
    # 樓層疊懸挑 + 植栽槽
    # 特色設計：收發室 (警衛亭) 正上方約 2~4 樓的轉角 (近馬路、近校門的一角) 挖空，內種大樹，外緣用深灰色建材框起、各層設植栽槽
    zs, ze = zc - zl / 2, zc + zl / 2   # 樓體 z 範圍 (-13 ~ 23)
    ZCUT = -5.0                         # 挖空範圍 z ∈ [zs, ZCUT]
    k = 0
    y0 = 5.0 + DY
    while y0 < 19 + DY:                      # 參考照片：深色框上緣 (y=15.2) 之上只再一層樓，其上就是空中花園平台 (k=4 的樓板)
        off = 1.7 if k % 2 == 0 else 0.7
        cutS = k in (1, 2)              # 2~4 樓中間的樓板 (3F、4F 地板) 在挖空處不做
        cutW = k in (0, 1, 2)           # 2~4 樓的牆在挖空處不做
        za = ZCUT if cutS else zs
        e.box((6 - off / 2 + 3, y0 + 0.17, (za + ze) / 2), (6 + off, 0.34, ze - za), M['Slate'])
        e.box((6 - off + 0.3, y0 + 0.55, (za + ze) / 2), (0.6, 0.45, ze - za), M['PlanterWhite'])
        z = za
        while z < ze - 0.5:
            hgt = rnd.uniform(0.25, 0.8)
            seg = rnd.uniform(1.2, 2.4)
            e.box((6 - off + 0.3, y0 + 0.78 + hgt / 2, z + seg / 2), (0.55, hgt, seg), M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])])
            z += seg
        zw = ZCUT if cutW else zs
        if k < 4:                       # k=4 是頂層樓板 (空中花園平台)，其上不再蓋樓層牆
            e.box((6.6 + 2, y0 + 1.9, (zw + ze) / 2), (4.0, 3.0, ze - zw), M['WallCream'])
        y0 += 3.4
        k += 1
    # ---- 空中花園 (頂層樓板上方；北側 z≥10 起是玻璃塔樓)。東緣 (x=4.3) 到低矮建築東牆 (x=14.3) 之間 10 m 是花園主體：步道、草坪、紅磚鋪面、小樹、灌木、路燈
    GY = 18.94 + DY
    GX0, GX1, GZ0, GZ1 = 4.3, 18.4, zs, 10.0
    def LF(): return M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])]
    e.box(((GX0 + GX1) / 2, GY - 0.19, (GZ0 + GZ1) / 2), (GX1 - GX0, 0.34, GZ1 - GZ0), M['Slate'])                  # 台面
    e.box(((GX0 + GX1) / 2 + 0.3, GY + 0.04, (GZ0 + GZ1) / 2), (GX1 - GX0 - 1.0, 0.08, GZ1 - GZ0 - 1.0), M['Paint'])   # 淺色鋪面
    # 步道：南北向主步道 (含導盲磚帶) + 東西向支步道通往低矮建築入口
    e.box((10.2, GY + 0.09, (GZ0 + GZ1) / 2), (1.8, 0.05, GZ1 - GZ0 - 1.4), M['Concrete2'])
    e.box((10.2, GY + 0.12, (GZ0 + GZ1) / 2), (0.5, 0.04, GZ1 - GZ0 - 1.4), M['Tan'])
    e.box((12.2, GY + 0.09, -8.0), (4.0, 0.05, 1.4), M['Concrete2'])
    # 紅磚鋪面 (低矮建築門前)
    e.box((12.3, GY + 0.1, -2.2), (3.4, 0.08, 8.4), M['GraniteRed'])
    e.box((12.3, GY + 0.1, 6.6), (3.4, 0.08, 4.4), M['GraniteRed'])
    # 草坪 (步道西側兩塊、東北小塊)，各有矮緣
    for (cx, cz, sx, sz) in [(7.2, -5.8, 5.2, 9.0), (7.2, 4.0, 5.2, 8.0), (16.0, -10.9, 3.4, 2.4)]:
        e.box((cx, GY + 0.1, cz), (sx, 0.1, sz), M['Lawn'])
        for dz in (-sz / 2, sz / 2):
            e.box((cx, GY + 0.2, cz + dz), (sx, 0.2, 0.2), M['PlanterWhite'])
        for dx in (-sx / 2, sx / 2):
            e.box((cx + dx, GY + 0.2, cz), (0.2, 0.2, sz), M['PlanterWhite'])
    # 小樹與灌木
    for (tx, tz, th) in [(6.2, -7.0, 2.4), (8.4, -3.0, 2.2), (6.4, 3.2, 2.6), (8.6, 6.4, 2.0), (12.6, -9.6, 2.0), (11.6, 8.4, 1.8), (13.2, 1.0, 2.4)]:
        e.cyl((tx, GY + 0.1 + th / 2, tz), 0.14, th, M['Trunk'], 'y', 8)
        for (dx, dy, dz, r) in [(0, th + 0.2, 0, 0.95), (-0.5, th - 0.1, 0.3, 0.7), (0.5, th, -0.3, 0.7)]:
            e.blob((tx + dx, GY + 0.1 + dy, tz + dz), r, LF(), rnd)
    for (bx, bz, br) in [(7.8, -9.4, 0.5), (5.6, -1.6, 0.45), (8.9, 0.9, 0.55), (5.8, 8.0, 0.5), (11.0, 2.5, 0.5), (13.8, -5.5, 0.5), (13.6, 4.8, 0.45)]:
        e.blob((bx, GY + 0.35, bz), br, M[rnd.choice(['Leaf3', 'Leaf1', 'Leaf4'])], rnd)
    e.blob((6.9, GY + 0.3, -0.4), 0.35, M['RedLamp'], rnd)           # 紅花灌木
    e.blob((9.3, GY + 0.3, 8.9), 0.3, M['RedLamp'], rnd)
    for (lx, lz) in [(9.5, -9.0), (9.5, -1.0), (9.5, 6.5), (13.4, -5.0), (13.4, 4.0)]:                                # 路燈
        e.cyl((lx, GY + 1.2, lz), 0.05, 2.4, M['Pole'], 'y', 8)
        e.box((lx, GY + 2.45, lz), (0.22, 0.12, 0.22), M['Cream'])
    # 低矮建築 (參考照片紅框)：玻璃面朝東 (-X) 面向花園；東牆 x=14.3 距花圃大樓東緣 (x=4.3) 10 m；南緣距整棟樓南緣 (z=zs) 4 m → z -9~10
    LX0, LX1, LZ0, LZ1, LH = 14.3, 18.0, zs + 4.0, zs + 4.0 + 19.0, 4.2
    LCZ = (LZ0 + LZ1) / 2
    e.box(((LX0 + LX1) / 2, GY + LH / 2, LCZ), (LX1 - LX0, LH, LZ1 - LZ0), M['Concrete2'])
    e.box((LX0 - 0.03, GY + 3.45, LCZ), (0.08, 1.5, LZ1 - LZ0), M['Concrete'])                                  # 上段灰色面板
    e.box((LX0 - 0.03, GY + 1.1, LCZ + 0.6), (0.08, 2.0, LZ1 - LZ0 - 2.4), M['GlassLight'])                       # 下段大面玻璃
    e.box((LX0 - 0.03, GY + 1.1, LZ0 + 0.5), (0.08, 2.0, 0.9), M['Concrete'])                                      # 入口暗部
    for q in range(0, 8):
        e.box((LX0 - 0.05, GY + 1.1, LZ0 + 2.0 + q * 2.25), (0.06, 2.0, 0.06), M['Steel'])                       # 玻璃分格
    e.box((LX0 - 0.5, GY + 2.2, LCZ), (1.0, 0.12, LZ1 - LZ0), M['Concrete2'])                                       # 中段出挑小雨遮
    e.box(((LX0 + LX1) / 2, GY + LH + 0.06, LCZ), (LX1 - LX0 + 0.2, 0.12, LZ1 - LZ0 + 0.2), M['Concrete2'])         # 屋頂收邊
    # 邊緣欄杆 (道路側 z=zs、東緣 x=GX0、西緣 x=GX1)：細立柱 + 上下橫桿
    for ax, (x0, z0, x1, z1) in enumerate([(GX0 + 0.2, zs + 0.2, GX1 - 0.1, zs + 0.2), (GX0 + 0.2, zs + 0.2, GX0 + 0.2, GZ1), (GX1 - 0.1, zs + 0.2, GX1 - 0.1, GZ1)]):
        n = int(max(abs(x1 - x0), abs(z1 - z0)) / 0.55)
        for q in range(n + 1):
            px, pz = x0 + (x1 - x0) * q / n, z0 + (z1 - z0) * q / n
            e.box((px, GY + 0.75, pz), (0.04, 1.3, 0.04), M['Steel'])
        mid = ((x0 + x1) / 2, (z0 + z1) / 2)
        sz = (abs(x1 - x0) + 0.04, 0.04, 0.04) if ax == 0 else (0.04, 0.04, abs(z1 - z0) + 0.04)
        e.box((mid[0], GY + 1.38, mid[1]), sz, M['Steel'])
        e.box((mid[0], GY + 0.3, mid[1]), sz, M['Steel'])
    # 欄杆內側綠籬 (東緣與南緣)
    zz = zs + 0.8
    while zz < GZ1 - 0.3:
        e.blob((GX0 + 0.7, GY + 0.45, zz), rnd.uniform(0.35, 0.5), LF(), rnd); zz += 0.75
    xx = GX0 + 1.4
    while xx < GX1 - 0.6:
        e.blob((xx, GY + 0.45, zs + 0.7), rnd.uniform(0.35, 0.5), LF(), rnd); xx += 0.75
    # ---- 轉角挖空處 (x 5~10.6, z -13~-5, y 5.34~15.2)
    YF, YT = 5.34 + DY, 15.2 + DY
    e.box((10.7, (YF + YT) / 2, (zs + ZCUT) / 2), (0.2, YT - YF, ZCUT - zs), M['WallCream'])           # 後牆 (退縮)
    e.box((8.4, (YF + YT) / 2, ZCUT + 0.05), (4.6, YT - YF, 0.1), M['WallCream'])                       # 側牆 (與未挖空樓體相接)
    # 深灰色外框：粗細一致 (FT)，沿外緣完整框起兩個開口面 (校門車道側 x=5.5 面、馬路側 z=-13 面)，只有外圈，框內沒有橫樑
    FT = 0.6
    ZF = 3.9                            # 校門車道側的框一路延伸到車道入口靠攝影機一側的邊緣 (z=3.9) 上方；挖空範圍仍只到 ZCUT
    XF = 10.6                           # 馬路側的框到後牆 (x=10.6)
    XC = 5.5                            # 校門車道側框的 x 中心
    H = YT - YF
    # 校門車道側 (x=XC 面)：z ∈ [zs, ZF]
    XO = 4.1                            # 框的外緣 x：和底邊 (花圃外側) 一樣向外凸起到 x=4.1
    FB = 0.9                            # 上邊、車道邊立柱的粗細 (和底邊高度一致)
    e.box(((XO + 5.8) / 2, YT - FB / 2, (zs + ZF) / 2), (5.8 - XO, FB, ZF - zs), M['Slate'])   # 上
    e.box((4.2, YF + 0.05, (zs + ZF) / 2), (0.2, FB, ZF - zs), M['Slate'])             # 下：1、2 樓之間花圃的外側整面做成深色框
    # (轉角處已有白色立柱，不另做深色立柱)
    e.box(((XO + 5.8) / 2, YF + H / 2, ZF - FB / 2), (5.8 - XO, H, FB), M['Slate'])    # 車道邊緣立柱
    # 馬路側 (z=zs 面)：x ∈ [XC, XF]
    e.box(((XC + XF) / 2, YT - FT / 2, zs + FT / 2), (XF - XC, FT, FT), M['Slate'])    # 上
    e.box(((XC + XF) / 2, YF + FT / 2, zs + FT / 2), (XF - XC, FT, FT), M['Slate'])    # 下
    e.box((XF - FT / 2, YF + H / 2, zs + FT / 2), (FT, H, FT), M['Slate'])             # 後端立柱
    # 內側白色立柱 (退縮、靠近轉角)
    e.box((7.3, (YF + YT) / 2, zs + 1.6), (0.6, YT - YF, 0.6), M['PlanterWhite'])
    # (挖空處的 3F、4F 位置不做任何橫向平台或橫樑，保持上下貫通)
    # 底層 (2F 地板上) 邊緣植栽槽
    e.box((8.1, YF + 0.55, zs + 0.5), (5.2, 0.45, 0.5), M['PlanterWhite'])
    e.box((5.6, YF + 0.55, (zs + ZCUT) / 2 + 0.3), (0.5, 0.45, ZCUT - zs - 1.2), M['PlanterWhite'])
    for i in range(0, 9):
        e.blob((5.8 + i * 0.58, YF + 1.0, zs + 0.5), rnd.uniform(0.3, 0.5), M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])], rnd)
    for i in range(0, 7):
        e.blob((5.6, YF + 1.0, zs + 1.8 + i * 0.9), rnd.uniform(0.3, 0.5), M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])], rnd)
    # 大樹 (種在挖空處的底層)
    e.cyl((8.6, YF + 1.7, zs + 3.2), 0.24, 3.4, M['Trunk'], 'y', 8)
    for (dx, dy, dz, r) in [(0, 4.6, 0, 1.7), (-1.1, 4.0, -0.7, 1.25), (1.0, 4.2, 0.8, 1.3), (0.2, 5.8, -0.2, 1.2), (-1.0, 5.0, 0.9, 1.1), (1.2, 5.2, -0.9, 1.0)]:
        e.blob((8.6 + dx, YF + dy, zs + 3.2 + dz), r, M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])], rnd)
    # 玻璃塔樓：往南移與低矮建築北端相連 (x -13~19、z 10~34)；整體比花圃建築更北更東，花圃建築 z>10 的部分嵌在塔樓內
    TX, TZ, TSX, TSZ = 3.0, 22.0, 32.0, 24.0
    e.box((TX, 22, TZ), (TSX, 44, TSZ), M['GlassDark'])
    for i in range(0, 22):
        e.box((TX - TSX / 2 - 0.1, 2 + i * 2.0 + 6, TZ), (0.25, 0.25, TSZ), M['TowerBand'])   # 東側面水平遮陽帶
        e.box((TX, 2 + i * 2.0 + 6, TZ - TSZ / 2 - 0.1), (TSX, 0.25, 0.25), M['TowerBand'])  # 南側面 (面向空中花園)
    # ---- 遠景: 高架橋、住宅大樓、紅綠燈
    # 高架橋面：寬 9 m (z -60.5 ~ -69.5)。馬路對側先是 8 m 寬的人行道 (z -50 ~ -58，含行道樹)，高架橋再往後退
    VZ = -65.0
    e2.box((0, 6.2, VZ), (200, 1.4, 9.0), M['Concrete'])
    e2.box((0, 7.4, VZ + 4.4), (200, 1.2, 0.3), M['Concrete2'])      # 近側護欄
    e2.box((0, 7.4, VZ - 4.4), (200, 1.2, 0.3), M['Concrete2'])      # 遠側護欄
    for zt in (VZ + 2.0, VZ - 2.0):                                   # 兩條軌道：道碴 + 鋼軌 (軌距 1067 mm，軌道中心距 4.0 m)
        e2.box((0, 6.94, zt), (200, 0.08, 3.6), M['Stone'])
        for d2 in (-0.5335, 0.5335):
            e2.box((0, 7.0, zt + d2), (200, 0.12, 0.1), M['Pole'])
    for i in range(-10, 11):
        e2.box((i * 14, 3.0, VZ), (1.6, 6.0, 4.4), M['Concrete'])
    # ---- 對側街景 (高架橋後方)：由近到遠 ① 小城堡式幼兒園建築群 (約在花圃大樓正對面) ② 中低樓層 (形式各異) ③ 高層住宅 ④ 更遠的淡色高樓
    def win(x, y, z, w=0.7, h=1.2):
        e2.box((x, y, z), (w, h, 0.08), M['WinGreen'])
    _v0 = len(e2.bm.verts)                        # 記下頂點起點：城堡群建完後整體垂直放大，讓屋頂探出高架橋上方
    ZC = -77.0                                   # 建築群前排中線 (前緣約 z=-73.5，高架橋後緣 z=-69.5 之後留 4 m)；群組向後(-Z)延伸約 3 倍深
    def octa_wins(cx, cz, ap, y, w=0.9, h=1.5):
        """八角柱每一面各貼一扇窗：面法線角度 22.5°+45°k，窗板繞 y 轉到與該面平行。"""
        for k in range(8):
            phi = math.radians(22.5 + 45 * k)
            e2.box((cx + (ap + 0.03) * math.cos(phi), y, cz + (ap + 0.03) * math.sin(phi)), (w, h, 0.08), M['WinGreen'],
                   rot=(0, math.pi / 2 - phi, 0))
    def octa_tower(cx, cz, r, h_body, mat_lo, mat_hi, roof_h=3.4, lo_h=None):
        lo_h = lo_h or h_body * 0.5
        e2.cyl((cx, lo_h / 2, cz), r + 0.2, lo_h, M[mat_lo], 'y', 8)
        e2.cyl((cx, lo_h + (h_body - lo_h) / 2, cz), r, h_body - lo_h, M[mat_hi], 'y', 8)
        e2.cyl((cx, h_body + 0.15, cz), r + 0.9, 0.3, M['RoofRed'], 'y', 8)                      # 屋簷環
        e2.cyl((cx, h_body + 0.3 + roof_h / 2, cz), r + 0.7, roof_h, M['RoofRed'], 'y', 8, 0.25)  # 八角錐屋頂
        octa_wins(cx, cz, r * 0.9239 , lo_h + (h_body - lo_h) / 2)
        octa_wins(cx, cz, (r + 0.2) * 0.9239, lo_h / 2, 1.0, 1.6)
    def gable_wing(x0, x1, z0, z1, h, mat, roof_rise=2.0):
        """長方形棟 + 沿 x 方向山形紅瓦屋頂。"""
        e2.box(((x0 + x1) / 2, h / 2, (z0 + z1) / 2), (x1 - x0, h, z1 - z0), M[mat])
        e2.prism([(z0 - 0.3, h), (z1 + 0.3, h), ((z0 + z1) / 2, h + roof_rise)], x0 - 0.2, x1 + 0.2, M['RoofRed'])
    def cone_tower(cx, cz, r, h, mat, seg=14, roof_h=3.4):
        e2.cyl((cx, h / 2, cz), r, h, M[mat], 'y', seg)
        e2.cyl((cx, h + roof_h / 2 - 0.2, cz), r + 0.5, roof_h, M['RoofRed'], 'y', seg, 0.2)
    # ---- 前排 (z≈-74~-80)
    octa_tower(5.0, ZC, 3.2, 8.4, 'PinkWall', 'Brick')                      # 左側大八角塔
    for k in range(4):                                                      # 中間條紋棟 (米色/土黃橫條)
        e2.box((11.6, 0.9 + k * 1.1, ZC + 0.2), (7.4, 1.1, 5.6), M['Cream2'] if k % 2 == 0 else M['Tan2'])
    e2.prism([(ZC - 3.4, 4.6), (ZC + 3.8, 4.6), (ZC + 0.2, 6.4)], 7.9, 15.5, M['RoofRed'])
    cone_tower(18.4, ZC + 0.5, 2.6, 5.8, 'PinkWall')                       # 小圓塔
    win(18.4, 3.2, ZC + 3.1, 1.2, 1.1); win(16.6, 3.2, ZC + 2.7, 0.9, 1.1); win(20.2, 3.2, ZC + 2.7, 0.9, 1.1)
    e2.box((27.2, 2.2, ZC + 0.2), (11.0, 4.4, 5.8), M['PinkWall'])           # 右側長棟
    e2.prism([(ZC - 3.2, 4.4), (ZC + 3.6, 4.4), (ZC + 0.2, 6.6)], 21.7, 32.7, M['RoofRed'])
    for wx in (23.6, 26.4, 29.2):
        win(wx, 2.6, ZC + 3.15, 1.4, 1.3)
    e2.box((14.4, 2.9, ZC + 3.4), (3.6, 0.25, 2.4), M['RoofRed'])            # 入口雨遮
    for px in (12.9, 15.9):
        e2.cyl((px, 1.4, ZC + 4.4), 0.12, 2.8, M['Brick'], 'y', 8)
    # ---- 後排 (z≈-80~-98)：深度延伸，堆出庭院式城堡群
    # 中央條紋後棟 (帶紅瓦大山形屋頂)
    for k in range(4):
        e2.box((11.6, 0.9 + k * 1.1, ZC - 9.5), (7.4, 1.1, 10.0), M['Tan2'] if k % 2 == 0 else M['Cream2'])
    e2.prism([(ZC - 14.8, 4.6), (ZC - 4.2, 4.6), (ZC - 9.5, 7.4)], 7.9, 15.5, M['RoofRed'])
    for wz in (ZC - 6.5, ZC - 12.5):                                         # 側面窗
        for sx in (7.78, 15.42):
            e2.box((sx, 2.5, wz), (0.08, 1.3, 0.9), M['WinGreen'])
    # 右後長棟 (與前排長棟平行，隔一道庭院)
    gable_wing(21.7, 33.5, ZC - 12.5, ZC - 6.0, 4.4, 'PinkWall', 2.2)
    for wx in (23.6, 26.4, 29.2, 32.0):
        win(wx, 2.6, ZC - 5.9, 1.4, 1.3)
    # 角落與後方塔樓：方錐 (菱形) 主塔、第二座八角塔、右端圓塔
    e2.cyl((15.0, 5.0, ZC - 18.0), 3.2, 10.0, M['PinkWall'], 'y', 4)
    e2.cyl((15.0, 10.4, ZC - 18.0), 4.4, 0.4, M['RoofRed'], 'y', 4)
    e2.cyl((15.0, 13.4, ZC - 18.0), 4.0, 5.6, M['RoofRed'], 'y', 4, 0.2)
    for sgn in (-1, 1):
        for q in (-1.0, 1.0):
            e2.box((15.0 + sgn * 1.15, 6.2, ZC - 18.0 + q * 1.15), (0.9, 1.5, 0.9), M['WinGreen'])
    octa_tower(-2.5, ZC - 13.0, 2.7, 9.0, 'Cream2', 'Brick', 3.6)             # 第二座八角塔
    cone_tower(35.5, ZC - 11.0, 2.3, 7.0, 'PinkWall', 14, 3.2)               # 右端圓塔
    gable_wing(-8.0, 3.0, ZC - 21.0, ZC - 14.0, 5.0, 'Cream2', 2.4)           # 左後小棟
    gable_wing(19.0, 31.0, ZC - 23.0, ZC - 16.5, 6.0, 'Tan2', 2.6)            # 右後倉棟
    # 前排白圍籬與大門缺口、前院小樹
    for (x0, x1) in [(-1.0, 12.0), (17.0, 33.5)]:
        e2.box(((x0 + x1) / 2, 0.7, ZC + 5.6), (x1 - x0, 1.4, 0.25), M['FenceWhite'])
    for (tx, tz, th) in [(1.0, ZC + 4.4, 3.2), (22.0, ZC + 4.6, 2.8), (32.0, ZC + 4.4, 3.0), (-6.0, ZC - 6.0, 3.4), (10.0, ZC - 17.0, 3.0), (36.0, ZC - 3.0, 3.0)]:
        e2.cyl((tx, th / 2, tz), 0.22, th, M['Trunk'], 'y', 8)
        for (dx, dy, dz, r) in [(0, th + 0.4, 0, 1.4), (-0.9, th, 0.4, 1.0), (0.9, th + 0.1, -0.3, 1.1)]:
            e2.blob((tx + dx, dy, tz + dz), r, M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf4'])], rnd)
    e2.bm.verts.ensure_lookup_table()
    for _v in list(e2.bm.verts)[_v0:]:
        _v.co.z *= 1.45
    # ② 中低樓層：形式各異，沿馬路方向由東(-X)到西(+X)錯落排開 (z≈-80~-102)
    e2.box((-36, 7, -87), (16, 14, 9), M['Tan2'])                              # 低樓層 + 斜屋頂
    e2.prism([(-91.5, 14.0), (-82.5, 14.0), (-87, 17.5)], -44, -28, M['RoofRed'])
    gable_wing(-27.0, -19.0, -86.0, -79.0, 6.0, 'Cream2', 2.2)                  # 填 -X 空隙的小棟
    gable_wing(-62.0, -50.0, -88.0, -80.0, 9.0, 'PinkWall', 3.0)               # 淺粉三層樓
    for fx in (-59.0, -55.0, -51.5):
        for fy in (2.6, 5.4, 8.0):
            e2.box((fx, fy, -79.95), (1.4, 1.3, 0.08), M['WinGreen'])
    e2.box((-74, 8, -86), (11, 16, 9), M['TowerBlue'])                         # 淡藍方塊 + 圓頂
    e2.cyl((-74, 16.6, -86), 4.2, 1.8, M['TowerWarm'], 'y', 16, 2.0)
    cone_tower(-86.0, -84.0, 3.2, 10.0, 'Tan2', 16, 4.0)                        # 圓塔
    e2.box((-98, 10, -90), (12, 20, 10), M['TowerWarm'])
    e2.cyl((50, 14, -98), 6.0, 28, M['TowerBlue'], 'y', 20)                    # 圓柱塔
    for j in range(9):
        e2.cyl((50, 3 + j * 3.0, -98), 6.08, 0.5, M['TowerDark'], 'y', 20)
    e2.box((66, 9, -98), (14, 18, 10), M['TowerBlue'])                         # 梯形退縮
    e2.box((66, 22, -98), (10, 8, 8), M['TowerBlue'])
    # ③ 高層住宅：深色縱向柱列 + 陽台橫帶
    for (cx, cy, cz, sx, sy, sz, mt) in [(4, 25, -112, 18, 50, 12, 'Tower'), (-22, 20, -110, 12, 40, 10, 'TowerWarm'), (30, 19, -114, 14, 38, 12, 'TowerBlue'),
                                         (-48, 22, -104, 12, 44, 10, 'Tower'), (-76, 18, -106, 14, 36, 10, 'TowerBlue')]:
        e2.box((cx, cy, cz), (sx, sy, sz), M[mt])
        for j in range(int(sy // 3)):
            e2.box((cx, 2 + j * 3.0, cz + sz / 2 + 0.03), (sx * 0.96, 0.9, 0.06), M['TowerDark'])
        for q in range(int(sx // 3.2) + 1):
            e2.box((cx - sx / 2 + 0.8 + q * 3.2, sy / 2, cz + sz / 2 + 0.06), (0.35, sy, 0.1), M['TowerDark'])
    for (cx, cy, cz, sx, sy, sz, mt) in [(-110, 14, -100, 16, 28, 14, 'Tower'), (80, 13, -104, 14, 26, 12, 'TowerWarm')]:
        e2.box((cx, cy, cz), (sx, sy, sz), M[mt])
        for j in range(int(sy // 3)):
            e2.box((cx, 2 + j * 3.0, cz + sz / 2 + 0.03), (sx * 0.96, 0.9, 0.06), M['TowerDark'])
    # ④ 更遠的淡色高樓
    for (cx, cy, cz, sx, sy, sz) in [(-4, 32, -140, 22, 64, 14), (24, 28, -146, 16, 56, 14), (-34, 24, -136, 18, 48, 12), (50, 22, -138, 18, 44, 12), (-70, 26, -134, 18, 52, 12), (-100, 22, -130, 16, 44, 12)]:
        e2.box((cx, cy, cz), (sx, sy, sz), M['TowerFar'])
    # 對側大樓之間穿插種樹 (避開各棟建築占地)
    _fp = [(-10, 38, -104, -71), (-44, -28, -91.5, -82.5), (-27, -19, -86, -79), (-62, -50, -88, -80), (-79.5, -68.5, -90.5, -81.5),
           (-89.5, -82.5, -88, -80), (-104, -92, -95, -85), (44, 56, -104, -92), (59, 73, -103, -93),
           (-5, 13, -118, -106), (-28, -16, -115, -105), (23, 37, -120, -108), (-54, -42, -109, -99), (-83, -69, -111, -101),
           (-118, -102, -107, -93), (73, 87, -110, -98)]
    _trng = random.Random(77)
    for zr in (-73.0, -84.0, -96.0, -108.0):
        for gx in range(-118, 92, 6):
            tx = gx + _trng.uniform(-1.8, 1.8); tz = zr + _trng.uniform(-2.0, 2.0)
            if any(x0 - 2.5 < tx < x1 + 2.5 and z0 - 2.5 < tz < z1 + 2.5 for (x0, x1, z0, z1) in _fp):
                continue
            if _trng.random() < 0.18:
                continue
            th = _trng.uniform(4.2, 7.0)
            e2.cyl((tx, th * 0.3, tz), 0.25, th * 0.6, M['Trunk'], 'y', 8, 0.15)
            for _ in range(3):
                ang = _trng.uniform(0, math.tau); rad = _trng.uniform(0.2, 1.0)
                e2.blob((tx + math.cos(ang) * rad, th * _trng.uniform(0.66, 1.0), tz + math.sin(ang) * rad), _trng.uniform(1.4, 2.2),
                        M[_trng.choice(['Leaf1', 'Leaf2', 'Leaf3', 'Leaf4'])], rnd)
    # 紅綠燈 (近側燈桿改由 JS 在人行道邊緣建立，燈號才會變化)
    # 對側紅綠燈：燈桿在對面人行道上，原與誠愛樓外緣 (x=6) 對齊，再往右移一台轎車長 (約 4.5 m)，橫桿往左伸向馬路
    e2.cyl((10.5, 3.2, -50.8), 0.13, 6.4, M['Pole'], 'y', 10)
    e2.box((6.8, 6.15, -50.8), (7.4, 0.14, 0.14), M['Pole'])
    e2.box((3.5, 5.88, -50.8), (1.1, 0.4, 0.3), M['Black'])
    for dx, mt in ((-0.33, 'RedLamp'), (0.0, 'Pole'), (0.33, 'Pole')):
        e2.box((3.5 + dx, 5.88, -50.6), (0.24, 0.24, 0.05), M[mt])
    # 路邊小樹 (街道)
    # (校門口旁淺灰色的人行道邊條已移除)
    e.build('env_static')
    ob = e2.build('env_road'); ob.location.y -= ROAD_SHIFT   # 遊戲 +z = Blender -y

    # ---- 招牌 (JS 貼文字 "汽車入口")
    sg = MB()
    sg.quad([(5.9, 3.12, -3.6), (5.9, 3.12, 5.6), (5.9, 3.72, 5.6), (5.9, 3.72, -3.6)], M['SignBoard'],
            [(0, 0), (1, 0), (1, 1), (0, 1)], (-1, 0, 0))
    sg.build('sign_garage', recalc=False)

    # ---- 樹
    tr = MB()
    for (tx, tz, hgt, sc) in [(-12.5, -4.5, 8.5, 1.0), (-17.5, -2.5, 9.5, 1.1), (-9.8, -12.5, 7.0, 0.9), (-22, -6, 9, 1.1),
                              (26, -21.5, 5.0, 0.8), (-24, -21.5, 5.5, 0.8),
                              (-26.5, -7.0, 5.2, 0.8), (-37.8, -9.5, 5.0, 0.8), (-27.5, -1.5, 4.8, 0.75), (-55, 4.5, 5.8, 0.9), (-67, -5.5, 6.2, 0.9), (-47, 5.6, 4.6, 0.7)]:
        tr.cyl((tx, hgt * 0.3, tz), 0.34 * sc, hgt * 0.6, M['Trunk'], 'y', 8, 0.18 * sc)
        for _ in range(9):
            ang = rnd.uniform(0, math.tau)
            rad = rnd.uniform(0.2, 2.4) * sc
            tr.blob((tx + math.cos(ang) * rad, hgt * rnd.uniform(0.62, 1.0), tz + math.sin(ang) * rad), rnd.uniform(1.3, 2.3) * sc,
                    M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf3', 'Leaf4'])], rnd)
    # 鄰居花園前方人行道行道樹 (與對面同樣的間距 8.5 m、樹形)
    for kk, tx in enumerate((-32.5, -41.0, -49.5, -58.0, -66.5)):
        hgt = 5.6 + (kk % 3) * 0.5; tz = -21.5
        tr.cyl((tx, hgt * 0.3 + 0.1, tz), 0.2, hgt * 0.6, M['Trunk'], 'y', 8, 0.12)
        for _ in range(8):
            ang = rnd.uniform(0, math.tau); rad = rnd.uniform(0.2, 1.7)
            tr.blob((tx + math.cos(ang) * rad, hgt * rnd.uniform(0.66, 1.0), tz + math.sin(ang) * rad), rnd.uniform(1.0, 1.7),
                    M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf3', 'Leaf4'])], rnd)
    tr.build('trees')
    tr = MB()
    # 行道樹：馬路對側人行道上，沿路緣每 8.5 m 一棵 (避開斑馬線、紅綠燈桿)
    k = 0
    for i in range(-11, 12):
        tx = i * 8.5 + 2.0
        if -16.5 < tx < -9.5 or 1.5 < tx < 14.5:
            continue
        hgt = 5.6 + (k % 3) * 0.5; k += 1
        tz = -52.4
        tr.cyl((tx, hgt * 0.3 + 0.1, tz), 0.2, hgt * 0.6, M['Trunk'], 'y', 8, 0.12)
        for _ in range(8):
            ang = rnd.uniform(0, math.tau); rad = rnd.uniform(0.2, 1.7)
            tr.blob((tx + math.cos(ang) * rad, hgt * rnd.uniform(0.66, 1.0), tz + math.sin(ang) * rad), rnd.uniform(1.0, 1.7),
                    M[rnd.choice(['Leaf1', 'Leaf2', 'Leaf3', 'Leaf4'])], rnd)
    ob = tr.build('trees_far'); ob.location.y -= ROAD_SHIFT
    export('scene.glb')


def build_booth():
    """第六關「理想校門」：校門車道旁的中島式警衛室 (含窗形冷氣、玻璃、擋桿座)。擋桿的桿子由遊戲程式產生以便升降。
    模型座標：中島 x -0.05..1.55、z -3..3；警衛室 x 0.05..1.4、z -2.2..1.0；擋桿座在 (0.12, 1.5)。
    遊戲中整體往 z 負向平移 5 m (遠離校內、靠近校門)，並夾在進場車道 (x≈-1.3) 與出場車道 (x≈2.9) 之間，不擋住任何車道。"""
    reset()
    M = {n: new_mat(n, *a) for n, a in {
        'Island': ('#8c8f93', 0.9), 'Kerb': ('#d9b52a', 0.7), 'Wall': ('#e8e4d8', 0.8), 'Roof': ('#34475c', 0.7),
        'Frame': ('#c9ccd0', 0.5, 0.3), 'BoothGlass': ('#8fc0de', 0.05), 'Floor': ('#6d6a63', 0.9), 'Desk': ('#8a6a47', 0.7),
        'AC': ('#eceff1', 0.6), 'ACDark': ('#4b5058', 0.7), 'ACLed': ('#58d27a', 0.5, 0.0, '#58d27a', 1.5),
        'Post': ('#f0f0f0', 0.6), 'PostRed': ('#c8322a', 0.6), 'Black': ('#1b1c1e', 0.8),
    }.items()}
    x0, x1, zA, zB = -0.55, 1.4, -2.2, 1.0
    SP1, SP2 = -0.08, 0.93    # 前牆：左段玻璃 (警衛，進校門側) | 中段冷氣 | 右段玻璃
    cx, cz = (x0 + x1) / 2, (zA + zB) / 2
    b = MB()
    # 中島與路緣
    b.box((0.45, 0.09, 0.0), (2.2, 0.18, 6.0), M['Island'])
    b.box((-0.605, 0.185, 0.0), (0.09, 0.012, 6.0), M['Kerb'])
    b.box((1.51, 0.185, 0.0), (0.09, 0.012, 6.0), M['Kerb'])
    for zz in (-3.0, 3.0):
        b.box((0.45, 0.185, zz - math.copysign(0.04, zz)), (2.2, 0.012, 0.09), M['Kerb'])
    b.box((cx, 0.21, cz), (x1 - x0, 0.04, zB - zA), M['Floor'])
    # 牆 (下半實牆 0.2~1.0)、角柱、門
    h0, h1 = 0.23, 1.02
    b.box((cx, (h0 + h1) / 2, zB), (x1 - x0, h1 - h0, 0.08), M['Wall'])
    b.box((cx, (h0 + h1) / 2, zA), (x1 - x0, h1 - h0, 0.08), M['Wall'])
    b.box((x0, (h0 + h1) / 2, cz), (0.08, h1 - h0, zB - zA), M['Wall'])
    b.box((x1, (h0 + h1) / 2, cz), (0.08, h1 - h0, zB - zA), M['Wall'])
    for (px, pz) in [(x0, zA), (x0, zB), (x1, zA), (x1, zB)]:
        b.box((px, 1.38, pz), (0.10, 2.3, 0.10), M['Frame'])
    # 上半窗框 + 玻璃 (1.02~2.35)；-x 側 (面向來車) 與 +z 側 (面向鏡頭) 與 -z、+x 側
    gy, gh = 1.69, 1.33
    b.box((x0, 2.36, cz), (0.10, 0.06, zB - zA), M['Frame'])
    b.box((x1, 2.36, cz), (0.10, 0.06, zB - zA), M['Frame'])
    b.box((cx, 2.36, zA), (x1 - x0, 0.06, 0.10), M['Frame'])
    b.box((cx, 2.36, zB), (x1 - x0, 0.06, 0.10), M['Frame'])
    b.box((x0, 1.02, cz), (0.10, 0.04, zB - zA), M['Frame'])
    b.box((cx, 1.02, zA), (x1 - x0, 0.04, 0.10), M['Frame'])
    b.box((x1, 1.02, cz), (0.10, 0.04, zB - zA), M['Frame'])
    g = MB()
    g.box((x0, gy, cz), (0.025, gh, zB - zA - 0.1), M['BoothGlass'])     # -x 側 (來車側)
    g.box((x1, gy, cz), (0.025, gh, zB - zA - 0.1), M['BoothGlass'])     # +x 側
    g.box((cx, gy, zA), (x1 - x0 - 0.1, gh, 0.025), M['BoothGlass'])     # -z 側
    g.box(((x0 + SP1) / 2, gy, zB), (SP1 - x0 - 0.1, gh, 0.025), M['BoothGlass'])   # +z 側左段玻璃 (警衛)
    g.box(((SP2 + x1) / 2, gy, zB), (x1 - SP2 - 0.1, gh, 0.025), M['BoothGlass'])   # +z 側右段玻璃
    # 前牆上段 (冷氣窗框)
    b.box(((SP1 + SP2) / 2, gy, zB), (SP2 - SP1, gh, 0.08), M['Wall'])
    b.box((SP1, gy, zB), (0.07, gh, 0.1), M['Frame'])
    b.box((SP2, gy, zB), (0.07, gh, 0.1), M['Frame'])
    # 窗形冷氣 (掛在前牆上段，一半伸出牆外)
    ac_x, ac_y = (SP1 + SP2) / 2, 1.72
    b.box((ac_x, ac_y, zB + 0.17), (0.82, 0.46, 0.46), M['AC'])
    b.box((ac_x, ac_y, zB + 0.405), (0.74, 0.38, 0.03), M['ACDark'])
    for i in range(5):
        b.box((ac_x - 0.06, ac_y + 0.12 - i * 0.065, zB + 0.425), (0.55, 0.018, 0.02), M['AC'])
    b.box((ac_x + 0.30, ac_y - 0.12, zB + 0.425), (0.05, 0.05, 0.02), M['ACLed'])
    b.box((ac_x, ac_y - 0.26, zB + 0.2), (0.86, 0.03, 0.52), M['ACDark'])
    b.box((ac_x, ac_y, zB - 0.14), (0.78, 0.40, 0.30), M['AC'])          # 室內機身
    # 屋頂
    b.box((cx, 2.47, cz), (x1 - x0 + 0.5, 0.14, zB - zA + 0.7), M['Roof'])
    b.box((cx, 2.56, cz), (x1 - x0 + 0.25, 0.05, zB - zA + 0.4), M['Frame'])
    # 桌子 (靠來車側窗)
    b.box((1.12, 0.9, cz), (0.5, 0.05, 2.4), M['Desk'])
    b.box((1.14, 0.55, cz), (0.44, 0.7, 2.3), M['Desk'])
    # 擋桿座 (桿子由遊戲產生)：進場側在左端、出場側在右端，都在中島朝校園內的一端 (z=1.5)；出場擋桿往校園內移，路邊等燈排兩台車時橫桿才放得下來
    for (px, pz) in [(-0.5, 1.5), (1.4, 1.5)]:
        b.box((px, 0.65, pz), (0.30, 0.95, 0.32), M['Post'])
        b.box((px, 0.95, pz), (0.31, 0.12, 0.33), M['PostRed'])
        b.box((px, 1.15, pz), (0.26, 0.04, 0.28), M['Black'])
    b.build('booth_body')
    g.build('booth_glass', recalc=False)
    export('booth.glb')


if __name__ == '__main__':
    build_guard()
    meta = {}
    for k, p in CARS.items():
        meta[k] = build_car(k, p)
    with open(os.path.join(OUT, 'cars_meta.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    build_scene()
    build_booth()
    print("done ->", OUT)
