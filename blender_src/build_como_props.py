
import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

# Reset scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def make_mat(name, color, roughness=0.65, metallic=0.0, coat=0.0):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
    return m

# Rich Pixar/Luca Mediterranean palette
MAT_OCHRE       = make_mat("VillaOchre",       (0.86, 0.54, 0.17), 0.78)
MAT_PEACH       = make_mat("VillaPeach",       (0.84, 0.35, 0.20), 0.78)
MAT_BLUSH       = make_mat("VillaBlush",       (0.80, 0.42, 0.44), 0.78)
MAT_CREAM       = make_mat("VillaCream",       (0.90, 0.83, 0.68), 0.76)
MAT_TERRACOTTA  = make_mat("Terracotta",       (0.56, 0.13, 0.05), 0.72)
MAT_TERRACOTTA2 = make_mat("TerracottaDark",   (0.40, 0.09, 0.03), 0.74)
MAT_SHUTTER     = make_mat("ShutterGreen",     (0.06, 0.22, 0.13), 0.65)
MAT_WINDOW      = make_mat("WindowGlass",      (0.16, 0.26, 0.36), 0.18, 0.1, 0.4)
MAT_STONE       = make_mat("WarmStone",        (0.76, 0.70, 0.60), 0.82)
MAT_STONE_DARK  = make_mat("StoneTrim",        (0.54, 0.49, 0.42), 0.85)
MAT_IRON        = make_mat("WroughtIron",      (0.12, 0.14, 0.16), 0.42, 0.8)
MAT_BRONZE      = make_mat("Bronze",           (0.68, 0.52, 0.26), 0.35, 0.85)
MAT_TRUNK       = make_mat("WoodTrunk",        (0.32, 0.21, 0.14), 0.88)
MAT_CYPRESS_A   = make_mat("CypressDeep",      (0.04, 0.15, 0.05), 0.76)
MAT_CYPRESS_B   = make_mat("CypressMid",       (0.08, 0.23, 0.07), 0.74)
MAT_PINE_A      = make_mat("PineCanopy",       (0.06, 0.22, 0.07), 0.75)
MAT_PINE_B      = make_mat("PineHighlight",    (0.12, 0.31, 0.09), 0.73)
MAT_BOUGAIN     = make_mat("Bougainvillea",    (0.82, 0.16, 0.44), 0.70)
MAT_MAHOGANY    = make_mat("RivaMahogany",     (0.24, 0.05, 0.015), 0.16, 0.05, 0.9)
MAT_BOAT_CREAM  = make_mat("BoatCream",        (0.96, 0.94, 0.88), 0.22, 0.0, 0.6)
MAT_BOAT_TURQ   = make_mat("BoatTurquoise",    (0.14, 0.62, 0.66), 0.42)
MAT_CHROME      = make_mat("Chrome",           (0.88, 0.90, 0.94), 0.12, 0.95)
MAT_LAMP_GLASS  = make_mat("LampGlass",        (1.00, 0.95, 0.82), 0.18)

def set_smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True

def add_box_uvs(obj, scale=0.22):
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (v.x * scale, v.y * scale)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * scale, v.z * scale)
            else:
                uv_layer[li].uv = (v.x * scale, v.z * scale)

def join_parts(parts, name):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    add_box_uvs(obj)
    return obj

def add_box(name, size, loc, mat, bevel=0.04, rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier="Bevel")
    set_smooth(o)
    o.data.materials.append(mat)
    return o

def add_cyl(name, r1, r2, depth, segs, loc, mat, rot=(0,0,0)):
    bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    set_smooth(o)
    o.data.materials.append(mat)
    return o

def add_sphere(name, radius, loc, mat, scale=(1,1,1), segs=14, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(o)
    o.data.materials.append(mat)
    return o

# ===== 1. CYPRESS TREE (organic multi-lobed Tuscan/Como cypress) =====
def build_cypress():
    parts = []
    # Slender trunk
    parts.append(add_cyl("trunk", 0.28, 0.16, 2.2, 10, (0, 0, 1.1), MAT_TRUNK))
    # Layered organic foliage puffs tapering gracefully to a soft flame tip
    layers = [
        (2.0, 0.0, 0.0, 1.05, 1.35, MAT_CYPRESS_A),
        (3.1, 0.18, 0.12, 1.12, 1.45, MAT_CYPRESS_B),
        (3.3, -0.22, -0.10, 1.02, 1.35, MAT_CYPRESS_A),
        (4.5, 0.10, -0.16, 1.00, 1.45, MAT_CYPRESS_B),
        (4.9, -0.14, 0.16, 0.94, 1.40, MAT_CYPRESS_A),
        (6.2, 0.12, 0.08, 0.86, 1.40, MAT_CYPRESS_B),
        (6.7, -0.10, -0.10, 0.78, 1.35, MAT_CYPRESS_A),
        (8.0, 0.06, -0.05, 0.66, 1.35, MAT_CYPRESS_B),
        (9.3, -0.04, 0.04, 0.50, 1.30, MAT_CYPRESS_A),
        (10.5, 0.0, 0.0, 0.34, 1.15, MAT_CYPRESS_B),
        (11.5, 0.0, 0.0, 0.18, 0.80, MAT_CYPRESS_B),
    ]
    for idx, (z, ox, oy, rx, rz, mat) in enumerate(layers):
        parts.append(add_sphere(f"cyp_{idx}", 1.0, (ox, oy, z), mat, scale=(rx, rx*0.95, rz), segs=12, rings=8))
    return join_parts(parts, "CypressTree")

# ===== 2. MEDITERRANEAN UMBRELLA PINE =====
def build_umbrella_pine():
    parts = []
    # Gently curved trunk + 3 limbs
    parts.append(add_cyl("trunk_lo", 0.42, 0.32, 3.2, 10, (0, 0, 1.6), MAT_TRUNK, rot=(0.05, 0.03, 0)))
    parts.append(add_cyl("trunk_hi", 0.32, 0.22, 3.4, 10, (0.12, -0.08, 4.7), MAT_TRUNK, rot=(-0.06, 0.06, 0)))
    parts.append(add_cyl("limb1", 0.18, 0.10, 2.2, 8, (0.9, 0.4, 6.4), MAT_TRUNK, rot=(-0.35, 0.55, 0.2)))
    parts.append(add_cyl("limb2", 0.18, 0.10, 2.2, 8, (-0.8, 0.5, 6.3), MAT_TRUNK, rot=(-0.45, -0.5, -0.2)))
    parts.append(add_cyl("limb3", 0.18, 0.10, 2.1, 8, (0.0, -0.9, 6.3), MAT_TRUNK, rot=(0.55, 0.05, 0.0)))
    # Lush broad sculpted umbrella canopy (clustered flattened pillows)
    puffs = [
        (0.0, 0.0, 7.8, 2.8, 2.6, 1.15, MAT_PINE_A),
        (1.6, 0.8, 7.4, 1.9, 1.7, 0.90, MAT_PINE_B),
        (-1.6, 0.9, 7.3, 1.8, 1.8, 0.88, MAT_PINE_A),
        (0.1, -1.7, 7.3, 2.0, 1.6, 0.85, MAT_PINE_B),
        (1.4, -1.1, 7.5, 1.6, 1.5, 0.80, MAT_PINE_A),
        (-1.5, -1.0, 7.4, 1.6, 1.5, 0.80, MAT_PINE_B),
        (0.0, 0.2, 8.4, 1.9, 1.8, 0.85, MAT_PINE_B),
    ]
    for i, (x, y, z, sx, sy, sz, mat) in enumerate(puffs):
        parts.append(add_sphere(f"pine_{i}", 1.0, (x, y, z), mat, scale=(sx, sy, sz), segs=12, rings=8))
    return join_parts(parts, "UmbrellaPine")

# ===== 3. ITALIAN VILLAS (3 color/shape variations) =====
def build_villa(name, wall_mat, w=8.0, d=6.4, h=7.4, has_balcony=True):
    parts = []
    # Deep stone foundation plinth (goes 3.5m below z=0 so villas sit flush on steep hillsides!)
    parts.append(add_box("plinth", (w + 0.8, d + 0.8, 9.0), (0, 0, -3.9), MAT_STONE_DARK, bevel=0.06))
    # Main stucco body
    parts.append(add_box("body", (w, d, h), (0, 0, 0.5 + h * 0.5), wall_mat, bevel=0.08))
    # Stone cornice belt between floors
    parts.append(add_box("belt", (w + 0.26, d + 0.26, 0.28), (0, 0, 0.5 + h * 0.48), MAT_STONE, bevel=0.04))
    # Eaves cornice under roof
    parts.append(add_box("eaves", (w + 0.65, d + 0.65, 0.34), (0, 0, 0.5 + h + 0.12), MAT_CREAM, bevel=0.05))

    # Hipped terracotta roof (4-sided pyramid with flat ridge cap)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=1.0, radius2=0.22, depth=2.3, location=(0, 0, 0.5 + h + 1.38), rotation=(0, 0, math.pi / 4))
    roof = bpy.context.active_object
    roof.scale = (w * 0.80, d * 0.80, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(roof)
    roof.data.materials.append(MAT_TERRACOTTA)
    parts.append(roof)

    # Terracotta ridge cap
    parts.append(add_box("ridge", (w * 0.32, 0.34, 0.28), (0, 0, 0.5 + h + 2.55), MAT_TERRACOTTA2, bevel=0.06))
    # Little chimney
    parts.append(add_box("chimney", (0.65, 0.65, 1.5), (w * 0.22, -d * 0.16, 0.5 + h + 2.1), MAT_CREAM, bevel=0.04))
    parts.append(add_box("chimcap", (0.85, 0.85, 0.18), (w * 0.22, -d * 0.16, 0.5 + h + 2.9), MAT_TERRACOTTA2, bevel=0.03))

    # Windows + green shutters on front (-Y) and back (+Y)
    for side in (-1, 1):
        wy = side * (d * 0.5 + 0.04)
        floors = (2.2, 5.0, 7.6) if h > 8.0 else (2.3, 5.3)
        for floor_z in floors:
            for wx in (-w * 0.28, 0.0, w * 0.28):
                # Window recess/glass
                parts.append(add_box("win", (1.05, 0.14, 1.55), (wx, wy, floor_z), MAT_WINDOW, bevel=0.02))
                # Stone sill & lintel
                parts.append(add_box("sill", (1.30, 0.28, 0.16), (wx, wy + side * 0.05, floor_z - 0.82), MAT_STONE, bevel=0.02))
                parts.append(add_box("lintel", (1.32, 0.24, 0.18), (wx, wy + side * 0.04, floor_z + 0.84), MAT_STONE, bevel=0.02))
                # Pair of green wooden shutters
                for sh in (-1, 1):
                    parts.append(add_box("shut", (0.46, 0.10, 1.52), (wx + sh * 0.78, wy + side * 0.04, floor_z), MAT_SHUTTER, bevel=0.02))

    # Juliet balcony on front upper center
    if has_balcony:
        by = -(d * 0.5 + 0.42)
        parts.append(add_box("balc_slab", (2.3, 0.85, 0.18), (0, by, 4.45), MAT_STONE, bevel=0.03))
        parts.append(add_box("balc_rail", (2.25, 0.08, 0.10), (0, by - 0.36, 5.15), MAT_IRON, bevel=0.02))
        for bx in (-1.0, -0.5, 0.0, 0.5, 1.0):
            parts.append(add_box("balc_p", (0.07, 0.07, 0.72), (bx, by - 0.36, 4.82), MAT_IRON, bevel=0.01))
        # Blooming bougainvillea flower box
        parts.append(add_sphere("flw1", 0.36, (-0.45, by - 0.32, 5.18), MAT_BOUGAIN, scale=(1.2, 0.8, 0.7), segs=10, rings=7))
        parts.append(add_sphere("flw2", 0.32, (0.35, by - 0.32, 5.14), MAT_BOUGAIN, scale=(1.1, 0.8, 0.7), segs=10, rings=7))

    return join_parts(parts, name)

# ===== 4. LAKE COMO BELL TOWER (CAMPANILE) =====
def build_bell_tower():
    parts = []
    parts.append(add_box("bt_base", (5.6, 5.6, 10.0), (0, 0, -4.0), MAT_STONE_DARK, bevel=0.08))
    parts.append(add_box("bt_shaft", (4.4, 4.4, 14.0), (0, 0, 8.0), MAT_CREAM, bevel=0.08))
    parts.append(add_box("bt_corn1", (4.9, 4.9, 0.45), (0, 0, 15.0), MAT_STONE, bevel=0.05))
    # Belfry pillars (4 corners) so you see the bronze bell inside!
    for sx in (-1.65, 1.65):
        for sy in (-1.65, 1.65):
            parts.append(add_box("bt_pil", (0.95, 0.95, 3.8), (sx, sy, 17.1), MAT_CREAM, bevel=0.05))
    # Bronze bell hanging inside belfry
    parts.append(add_cyl("bell", 0.85, 0.35, 1.4, 14, (0, 0, 17.3), MAT_BRONZE))
    # Top cornice + pyramidal terracotta spire
    parts.append(add_box("bt_corn2", (5.0, 5.0, 0.45), (0, 0, 19.2), MAT_STONE, bevel=0.05))
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=3.55, radius2=0.12, depth=4.8, location=(0, 0, 21.8), rotation=(0, 0, math.pi / 4))
    spire = bpy.context.active_object
    set_smooth(spire)
    spire.data.materials.append(MAT_TERRACOTTA)
    parts.append(spire)
    # Finial orb
    parts.append(add_sphere("finial", 0.35, (0, 0, 24.35), MAT_BRONZE, segs=12, rings=8))
    # Clock face on front (-Y)
    parts.append(add_cyl("clock", 1.05, 1.05, 0.16, 18, (0, -2.25, 12.6), MAT_STONE, rot=(math.pi/2, 0, 0)))
    parts.append(add_cyl("clock_in", 0.86, 0.86, 0.18, 18, (0, -2.27, 12.6), MAT_BOAT_CREAM, rot=(math.pi/2, 0, 0)))
    return join_parts(parts, "BellTower")

# ===== 5. CLASSIC RIVA WOODEN LAKE BOAT =====
def build_riva_boat():
    parts = []
    # Sleek tapered mahogany hull (aligned along Y, bow at +Y)
    hull = add_sphere("hull", 1.0, (0, 0, 0.35), MAT_MAHOGANY, scale=(1.25, 3.6, 0.58), segs=18, rings=12)
    # Flatten top deck slightly
    for v in hull.data.vertices:
        if v.co.z > 0.65:
            v.co.z = 0.65
        if v.co.y < -2.6:
            v.co.y = -2.6
    hull.data.update()
    parts.append(hull)
    # Cream hull stripe & cockpit trim
    parts.append(add_box("trim", (2.15, 4.8, 0.14), (0, -0.1, 0.42), MAT_BOAT_CREAM, bevel=0.04))
    # Cockpit interior + turquoise seats
    parts.append(add_box("cockpit", (1.65, 2.5, 0.35), (0, -0.65, 0.62), MAT_BOAT_CREAM, bevel=0.05))
    parts.append(add_box("seat1", (1.45, 0.55, 0.42), (0, -0.15, 0.82), MAT_BOAT_TURQ, bevel=0.08))
    parts.append(add_box("seat2", (1.45, 0.55, 0.42), (0, -1.35, 0.82), MAT_BOAT_TURQ, bevel=0.08))
    # Chrome-framed raked windshield
    parts.append(add_box("ws", (1.72, 0.08, 0.52), (0, 0.68, 0.92), MAT_WINDOW, bevel=0.02, rot=(-0.48, 0, 0)))
    parts.append(add_box("ws_top", (1.78, 0.10, 0.07), (0, 0.56, 1.15), MAT_CHROME, bevel=0.02))
    return join_parts(parts, "RivaBoat")

# ===== 6. STONE LAKESIDE BALUSTRADE MODULE (4.5m segment along +X) =====
def build_balustrade_module():
    parts = []
    # Stone curb base
    parts.append(add_box("b_base", (4.5, 0.48, 0.28), (0, 0, 0.14), MAT_STONE_DARK, bevel=0.03))
    # Top beveled stone rail
    parts.append(add_box("b_top", (4.5, 0.44, 0.16), (0, 0, 1.06), MAT_STONE, bevel=0.04))
    # End stone pier + rounded stone finial
    parts.append(add_box("pier", (0.58, 0.58, 1.24), (-2.25, 0, 0.62), MAT_STONE, bevel=0.04))
    parts.append(add_sphere("pier_orb", 0.22, (-2.25, 0, 1.38), MAT_STONE, segs=12, rings=8))
    # 6 classical turned stone balusters
    for i in range(6):
        bx = -1.6 + i * 0.64
        parts.append(add_cyl(f"bal_lo_{i}", 0.11, 0.07, 0.36, 10, (bx, 0, 0.44), MAT_STONE))
        parts.append(add_sphere(f"bal_mid_{i}", 0.115, (bx, 0, 0.64), MAT_STONE, scale=(1,1,1.15), segs=10, rings=7))
        parts.append(add_cyl(f"bal_hi_{i}", 0.07, 0.10, 0.28, 10, (bx, 0, 0.85), MAT_STONE))
    return join_parts(parts, "StoneBalustrade")

# ===== 7. VINTAGE ITALIAN PROMENADE LAMP =====
def build_como_lamp():
    parts = []
    parts.append(add_cyl("l_base", 0.26, 0.16, 0.85, 10, (0, 0, 0.42), MAT_IRON))
    parts.append(add_cyl("l_pole", 0.11, 0.07, 4.4, 10, (0, 0, 2.95), MAT_IRON))
    parts.append(add_sphere("l_collar", 0.16, (0, 0, 5.15), MAT_IRON, segs=10, rings=7))
    parts.append(add_cyl("l_glass", 0.18, 0.26, 0.62, 8, (0, 0, 5.55), MAT_LAMP_GLASS))
    parts.append(add_cyl("l_cap", 0.32, 0.04, 0.28, 8, (0, 0, 5.98), MAT_IRON))
    return join_parts(parts, "ComoLamp")

# Build all assets
objs = [
    build_cypress(),
    build_umbrella_pine(),
    build_villa("VillaOchre", MAT_OCHRE, w=8.4, d=6.4, h=7.4, has_balcony=True),
    build_villa("VillaPeach", MAT_PEACH, w=7.2, d=5.8, h=8.8, has_balcony=True),
    build_villa("VillaBlush", MAT_BLUSH, w=9.2, d=6.2, h=6.6, has_balcony=False),
    build_bell_tower(),
    build_riva_boat(),
    build_balustrade_module(),
    build_como_lamp(),
]

# Export all props cleanly centered at origin (exporting each at (0,0,0) so Three.js clones them cleanly!)
for o in objs:
    o.location = (0, 0, 0)

out_glb = "/workspace/midnight-mice/assets/como_props.glb"
bpy.ops.export_scene.gltf(
    filepath=out_glb,
    export_format='GLB',
    export_apply=True,
    export_materials='EXPORT',
    export_normals=True,
)
print("Exported:", out_glb, "bytes:", os.path.getsize(out_glb))

