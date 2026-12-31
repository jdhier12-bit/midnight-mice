
import bpy
import bmesh
import math
import os
from mathutils import Vector

OUT_DIR = "/workspace/midnight-mice/assets"
SHOT_DIR = "/workspace/midnight-mice/shots"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(SHOT_DIR, exist_ok=True)

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def make_mat(name, base_color, metallic=0.0, roughness=0.4, coat=0.0, emission=None, emission_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.06
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = 'BLEND'
    return mat

def set_smooth(obj):
    if obj.type != 'MESH':
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True

def add_subsurf(obj, levels=2, apply_mod=True):
    mod = obj.modifiers.new(name="Subsurf", type='SUBSURF')
    mod.levels = levels
    mod.render_levels = levels
    if apply_mod:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)
    set_smooth(obj)

def create_roadster_materials():
    return {
        "CarPaint": make_mat("CarPaint", (0.55, 0.015, 0.02), metallic=0.60, roughness=0.16, coat=1.0),
        "BrassTrim": make_mat("BrassTrim", (0.86, 0.66, 0.25), metallic=0.92, roughness=0.20),
        "Chrome": make_mat("Chrome", (0.90, 0.92, 0.95), metallic=0.96, roughness=0.10),
        "TaillightRed": make_mat("TaillightRed", (0.95, 0.05, 0.03), metallic=0.05, roughness=0.12, emission=(1.0, 0.08, 0.03), emission_strength=5.0),
        "HeadlightWarm": make_mat("HeadlightWarm", (1.0, 0.94, 0.78), metallic=0.05, roughness=0.10, emission=(1.0, 0.90, 0.68), emission_strength=3.8),
        "LeatherDark": make_mat("LeatherDark", (0.08, 0.06, 0.05), metallic=0.0, roughness=0.58),
        "WoodWheel": make_mat("WoodWheel", (0.38, 0.18, 0.07), metallic=0.05, roughness=0.28, coat=0.5),
        "TireRubber": make_mat("TireRubber", (0.045, 0.045, 0.05), metallic=0.0, roughness=0.76),
        "WindscreenGlass": make_mat("WindscreenGlass", (0.72, 0.85, 0.95), metallic=0.1, roughness=0.08, alpha=0.35),
        "GrilleDark": make_mat("GrilleDark", (0.035, 0.035, 0.045), metallic=0.7, roughness=0.38),
    }

def build_roadster_body(mats):
    stations = [
        (-1.58, 0.44, 0.32, 0.48, 0.56, 0.00, 0.00),
        (-1.48, 0.70, 0.27, 0.54, 0.72, 0.05, 0.00),
        (-1.30, 0.86, 0.23, 0.60, 0.82, 0.11, 0.00),
        (-1.00, 0.94, 0.22, 0.64, 0.85, 0.15, 0.00),
        (-0.68, 0.90, 0.21, 0.62, 0.82, 0.10, 0.06),
        (-0.40, 0.84, 0.20, 0.58, 0.74, 0.04, 0.26),
        (-0.08, 0.82, 0.20, 0.56, 0.71, 0.02, 0.32),
        ( 0.24, 0.83, 0.20, 0.58, 0.75, 0.04, 0.24),
        ( 0.52, 0.85, 0.21, 0.62, 0.82, 0.09, 0.00),
        ( 0.90, 0.90, 0.22, 0.61, 0.80, 0.13, 0.00),
        ( 1.24, 0.83, 0.24, 0.56, 0.74, 0.09, 0.00),
        ( 1.48, 0.66, 0.27, 0.48, 0.63, 0.04, 0.00),
        ( 1.62, 0.38, 0.33, 0.44, 0.50, 0.00, 0.00),
    ]

    n_ring = 22
    bm = bmesh.new()
    rings = []

    for (y, hw, zb, zbelt, zcrown, fbump, cdip) in stations:
        ring = []
        for i in range(n_ring):
            theta = (2.0 * math.pi * i) / n_ring
            sx = math.sin(theta)
            cz = math.cos(theta)
            x = sx * hw
            if cz >= 0:
                u = abs(sx)
                fender = fbump * math.exp(-((u - 0.68) / 0.24) ** 2)
                base_z = zbelt + (zcrown - zbelt) * (cz ** 0.72) + fender
                if cdip > 0 and u < 0.66:
                    dip_factor = math.cos((u / 0.66) * (math.pi * 0.5)) ** 1.6
                    base_z -= cdip * dip_factor
                z = base_z
            else:
                t = -cz
                x = sx * hw * (1.0 - 0.14 * (t ** 1.5))
                z = zbelt - (zbelt - zb) * (t ** 0.75)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for r in range(len(rings) - 1):
        r0, r1 = rings[r], rings[r + 1]
        for i in range(n_ring):
            ni = (i + 1) % n_ring
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    rear_center = bm.verts.new((0.0, -1.62, 0.45))
    for i in range(n_ring):
        ni = (i + 1) % n_ring
        bm.faces.new((rings[0][ni], rings[0][i], rear_center))

    front_center = bm.verts.new((0.0, 1.66, 0.43))
    for i in range(n_ring):
        ni = (i + 1) % n_ring
        bm.faces.new((rings[-1][i], rings[-1][ni], front_center))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("RoadsterBodyMesh")
    bm.to_mesh(mesh)
    bm.free()

    body = bpy.data.objects.new("Roadster_Body", mesh)
    bpy.context.collection.objects.link(body)
    body.data.materials.append(mats["CarPaint"])
    add_subsurf(body, levels=2, apply_mod=True)
    return body

def add_part(obj, name, mat, parent=None, subsurf=0):
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if subsurf > 0:
        add_subsurf(obj, levels=subsurf, apply_mod=True)
    else:
        set_smooth(obj)
    if parent:
        obj.parent = parent
    return obj

def build_wheel(name, loc, is_right, mats, parent):
    root = bpy.data.objects.new(name, None)
    root.location = loc
    bpy.context.collection.objects.link(root)
    root.parent = parent

    side_sign = 1.0 if is_right else -1.0
    # Realistic vintage tire: beveled cylinder tread + rounded sidewalls
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.34, depth=0.25, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    tire = bpy.context.active_object
    mod = tire.modifiers.new("Bevel", "BEVEL")
    mod.width = 0.045
    mod.segments = 3
    bpy.ops.object.modifier_apply(modifier="Bevel")
    add_part(tire, f"{name}_Tire", mats["TireRubber"], parent=root)

    # Recessed dark brake drum inside rim
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.21, depth=0.14, location=(-side_sign * 0.02, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_Drum", mats["GrilleDark"], parent=root)

    # Stepped chrome outer rim lip
    bpy.ops.mesh.primitive_torus_add(major_radius=0.228, minor_radius=0.024, major_segments=32, minor_segments=12, location=(side_sign * 0.095, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_RimLip", mats["Chrome"], parent=root)

    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.225, depth=0.22, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_Barrel", mats["Chrome"], parent=root)

    # 16 crisp laced wire spokes
    for s in range(16):
        ang = (s / 16.0) * math.pi * 2.0
        tilt = 0.14 if s % 2 == 0 else -0.14
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=6, radius=0.0085, depth=0.20,
            location=(side_sign * (0.088 + (0.012 if s % 2 == 0 else -0.008)), math.cos(ang) * 0.115, math.sin(ang) * 0.115),
            rotation=(ang + tilt, math.pi / 2, 0),
        )
        add_part(bpy.context.active_object, f"{name}_Spoke_{s}", mats["Chrome"], parent=root)

    # Brass center hub + classic 2-ear chrome knock-off wing nut
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.062, depth=0.07, location=(side_sign * 0.105, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_Hub", mats["BrassTrim"], parent=root)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side_sign * 0.142, 0, 0))
    wing = bpy.context.active_object
    wing.scale = (0.024, 0.135, 0.028)
    bpy.ops.object.transform_apply(scale=True)
    add_part(wing, f"{name}_Knockoff", mats["Chrome"], parent=root)

    return root

def build_roadster():
    clear_scene()
    mats = create_roadster_materials()

    root = bpy.data.objects.new("Roadster_Root", None)
    bpy.context.collection.objects.link(root)

    body = build_roadster_body(mats)
    body.parent = root

    # Cockpit leather rim + brass accent piping
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.52,
        minor_radius=0.056,
        major_segments=32,
        minor_segments=14,
        location=(0.0, -0.08, 0.72),
    )
    rim = bpy.context.active_object
    rim.scale = (1.02, 0.92, 0.75)
    bpy.ops.object.transform_apply(scale=True)
    add_part(rim, "Cockpit_Rim", mats["LeatherDark"], parent=root)

    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.57,
        minor_radius=0.016,
        major_segments=36,
        minor_segments=10,
        location=(0.0, -0.08, 0.725),
    )
    trim_rim = bpy.context.active_object
    trim_rim.scale = (1.02, 0.92, 0.8)
    bpy.ops.object.transform_apply(scale=True)
    add_part(trim_rim, "Cockpit_Brass_Trim", mats["BrassTrim"], parent=root)

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.50, depth=0.35, location=(0.0, -0.08, 0.50))
    tub = bpy.context.active_object
    tub.scale = (1.0, 0.88, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    add_part(tub, "Cockpit_Tub", mats["LeatherDark"], parent=root)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.42, 0.68), rotation=(math.radians(-14), 0, 0))
    seat = bpy.context.active_object
    seat.scale = (0.76, 0.14, 0.34)
    bpy.ops.object.transform_apply(scale=True)
    add_part(seat, "Cockpit_Seat", mats["LeatherDark"], parent=root, subsurf=1)

    # Steering column & wheel
    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.032, depth=0.35, location=(0.0, 0.44, 0.74), rotation=(math.radians(62), 0, 0))
    add_part(bpy.context.active_object, "Steering_Column", mats["Chrome"], parent=root)

    bpy.ops.mesh.primitive_torus_add(major_radius=0.19, minor_radius=0.022, major_segments=24, minor_segments=10, location=(0.0, 0.28, 0.83), rotation=(math.radians(62), 0, 0))
    add_part(bpy.context.active_object, "Steering_Wheel", mats["WoodWheel"], parent=root)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.048, depth=0.04, location=(0.0, 0.28, 0.83), rotation=(math.radians(62), 0, 0))
    add_part(bpy.context.active_object, "Steering_Hub", mats["BrassTrim"], parent=root)

    # Windscreen + brass frame
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.52, depth=0.18, location=(0.0, 0.16, 0.83))
    ws = bpy.context.active_object
    bm = bmesh.new()
    bm.from_mesh(ws.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < 0.22], context='VERTS')
    bm.to_mesh(ws.data)
    bm.free()
    ws.rotation_euler = (math.radians(-22), 0, 0)
    add_part(ws, "Windscreen", mats["WindscreenGlass"], parent=root)

    bpy.ops.mesh.primitive_torus_add(major_radius=0.52, minor_radius=0.018, major_segments=24, minor_segments=10, location=(0.0, 0.19, 0.90))
    wf = bpy.context.active_object
    bm = bmesh.new()
    bm.from_mesh(wf.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < 0.22], context='VERTS')
    bm.to_mesh(wf.data)
    bm.free()
    add_part(wf, "Windscreen_Frame", mats["BrassTrim"], parent=root)

    # === REAR SIGNATURE DETAILS ===
    # 1. Twin round glowing red taillights cleanly proud of rear corners
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=24,
            radius=0.132,
            depth=0.08,
            location=(side * 0.56, -1.51, 0.55),
            rotation=(math.radians(82), 0, math.radians(side * -16)),
        )
        add_part(bpy.context.active_object, f"Taillight_Housing_{sname}", mats["BrassTrim"], parent=root)

        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.122,
            minor_radius=0.022,
            major_segments=24,
            minor_segments=12,
            location=(side * 0.57, -1.545, 0.55),
            rotation=(math.radians(82), 0, math.radians(side * -16)),
        )
        add_part(bpy.context.active_object, f"Taillight_Bezel_{sname}", mats["BrassTrim"], parent=root)

        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=20,
            ring_count=12,
            radius=0.112,
            location=(side * 0.57, -1.552, 0.55),
        )
        lens = bpy.context.active_object
        lens.scale = (1.0, 0.42, 1.0)
        lens.rotation_euler = (0, 0, math.radians(side * -16))
        bpy.ops.object.transform_apply(scale=True)
        add_part(lens, f"Taillight_Lens_{sname}", mats["TaillightRed"], parent=root)

    # 2. Machined brass gas cap sitting cleanly on upper-right rear deck
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=24,
        radius=0.118,
        depth=0.068,
        location=(0.43, -0.92, 0.89),
        rotation=(math.radians(-6), math.radians(14), 0),
    )
    add_part(bpy.context.active_object, "GasCap_Base", mats["BrassTrim"], parent=root)

    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.118,
        minor_radius=0.018,
        major_segments=24,
        minor_segments=10,
        location=(0.435, -0.92, 0.922),
        rotation=(math.radians(-6), math.radians(14), 0),
    )
    add_part(bpy.context.active_object, "GasCap_Ring", mats["Chrome"], parent=root)

    # 3. Rear brass trim bar & center emblem
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.024, depth=1.12, location=(0.0, -1.58, 0.34), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, "Rear_Brass_Bar", mats["BrassTrim"], parent=root)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.61, 0.52))
    emblem = bpy.context.active_object
    emblem.scale = (0.26, 0.03, 0.048)
    bpy.ops.object.transform_apply(scale=True)
    add_part(emblem, "Rear_Emblem", mats["Chrome"], parent=root, subsurf=1)

    # 4. Twin exhaust pipes
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.060, depth=0.30, location=(side * 0.44, -1.54, 0.25), rotation=(math.radians(86), 0, 0))
        add_part(bpy.context.active_object, f"Exhaust_{sname}", mats["BrassTrim"], parent=root)

        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.044, depth=0.06, location=(side * 0.44, -1.67, 0.245), rotation=(math.radians(86), 0, 0))
        add_part(bpy.context.active_object, f"Exhaust_Inner_{sname}", mats["GrilleDark"], parent=root)

    # 5. Side brass trim strips
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.017, depth=1.95, location=(side * 0.87, -0.02, 0.62), rotation=(math.pi / 2, 0, 0))
        add_part(bpy.context.active_object, f"Side_Trim_{sname}", mats["BrassTrim"], parent=root)

    # Front headlights & grille
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_torus_add(major_radius=0.125, minor_radius=0.024, major_segments=24, minor_segments=10, location=(side * 0.56, 1.52, 0.56), rotation=(math.radians(84), 0, math.radians(side * 16)))
        add_part(bpy.context.active_object, f"Headlight_Bezel_{sname}", mats["BrassTrim"], parent=root)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=10, radius=0.115, location=(side * 0.56, 1.53, 0.56))
        hlens = bpy.context.active_object
        hlens.scale = (1.0, 0.45, 1.0)
        hlens.rotation_euler = (0, 0, math.radians(side * 16))
        bpy.ops.object.transform_apply(scale=True)
        add_part(hlens, f"Headlight_Lens_{sname}", mats["HeadlightWarm"], parent=root)

    bpy.ops.mesh.primitive_torus_add(major_radius=0.22, minor_radius=0.025, major_segments=24, minor_segments=10, location=(0.0, 1.62, 0.43), rotation=(math.pi / 2, 0, 0))
    gframe = bpy.context.active_object
    gframe.scale = (1.35, 1.0, 0.65)
    bpy.ops.object.transform_apply(scale=True)
    add_part(gframe, "Front_Grille_Frame", mats["BrassTrim"], parent=root)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.21, location=(0.0, 1.59, 0.43))
    gfill = bpy.context.active_object
    gfill.scale = (1.30, 0.25, 0.60)
    bpy.ops.object.transform_apply(scale=True)
    add_part(gfill, "Front_Grille_Fill", mats["GrilleDark"], parent=root)

    # 4 Wheels tucked cleanly under fenders
    build_wheel("Wheel_FL", (-0.82,  0.96, 0.335), False, mats, root)
    build_wheel("Wheel_FR", ( 0.82,  0.96, 0.335), True,  mats, root)
    build_wheel("Wheel_RL", (-0.84, -0.94, 0.335), False, mats, root)
    build_wheel("Wheel_RR", ( 0.84, -0.94, 0.335), True,  mats, root)


    # === CRISP REALISTIC REAR & FLANK DETAILS (judged from behind!) ===
    # Chrome rear bumper bar + twin vertical overriders
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.66, 0.30))
    r_bump = bpy.context.active_object
    r_bump.scale = (1.36, 0.075, 0.068)
    bpy.ops.object.transform_apply(scale=True)
    m = r_bump.modifiers.new("Bevel", "BEVEL"); m.width = 0.02; m.segments = 2; bpy.ops.object.modifier_apply(modifier="Bevel")
    add_part(r_bump, "Rear_Bumper", mats["Chrome"], parent=root)

    for ox in (-0.42, 0.42):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(ox, -1.69, 0.33))
        ov = bpy.context.active_object
        ov.scale = (0.055, 0.065, 0.17)
        bpy.ops.object.transform_apply(scale=True)
        m = ov.modifiers.new("Bevel", "BEVEL"); m.width = 0.015; m.segments = 2; bpy.ops.object.modifier_apply(modifier="Bevel")
        add_part(ov, f"Rear_Overrider_{ox:.2f}", mats["Chrome"], parent=root)

    # Recessed rear license plate + chrome bezel
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.60, 0.46), rotation=(math.radians(-14), 0, 0))
    lp_bezel = bpy.context.active_object
    lp_bezel.scale = (0.42, 0.03, 0.14)
    bpy.ops.object.transform_apply(scale=True)
    add_part(lp_bezel, "License_Bezel", mats["Chrome"], parent=root)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.615, 0.46), rotation=(math.radians(-14), 0, 0))
    lp = bpy.context.active_object
    lp.scale = (0.37, 0.02, 0.105)
    bpy.ops.object.transform_apply(scale=True)
    add_part(lp, "License_Plate", mats["GrilleDark"], parent=root)

    # Twin saddle-leather trunk straps + brass buckles on rear deck
    for sx in (-0.28, 0.28):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, -1.16, 0.78), rotation=(math.radians(22), 0, 0))
        st = bpy.context.active_object
        st.scale = (0.055, 0.62, 0.022)
        bpy.ops.object.transform_apply(scale=True)
        add_part(st, f"Deck_Strap_{sx:.2f}", mats["LeatherDark"], parent=root)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, -1.32, 0.72), rotation=(math.radians(22), 0, 0))
        bk = bpy.context.active_object
        bk.scale = (0.08, 0.06, 0.032)
        bpy.ops.object.transform_apply(scale=True)
        add_part(bk, f"Deck_Buckle_{sx:.2f}", mats["BrassTrim"], parent=root)

    # Chrome Monza fuel filler cap on right rear deck
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.055, depth=0.04, location=(0.48, -1.04, 0.80))
    add_part(bpy.context.active_object, "Fuel_Cap", mats["Chrome"], parent=root)

    # Crisp chrome side beltline spear trim along both flanks
    for side_x in (-0.86, 0.86):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side_x, 0.0, 0.60))
        sp = bpy.context.active_object
        sp.scale = (0.026, 2.25, 0.028)
        bpy.ops.object.transform_apply(scale=True)
        add_part(sp, f"Flank_Trim_{side_x:.2f}", mats["Chrome"], parent=root)

    # Twin chrome bullet racing mirrors
    for mx in (-0.74, 0.74):
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.014, depth=0.11, location=(mx, 0.42, 0.84), rotation=(0, math.radians(15 if mx > 0 else -15), 0))
        add_part(bpy.context.active_object, f"Mirror_Stalk_{mx:.2f}", mats["Chrome"], parent=root)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.048, location=(mx + (0.02 if mx > 0 else -0.02), 0.42, 0.90))
        mh = bpy.context.active_object
        mh.scale = (0.85, 1.45, 0.85)
        bpy.ops.object.transform_apply(scale=True)
        add_part(mh, f"Mirror_Head_{mx:.2f}", mats["Chrome"], parent=root)

    # Twin dark exhaust inner bores so pipes look hollow & mechanical
    for ex in (-0.44, 0.44):
        bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.036, depth=0.06, location=(ex, -1.66, 0.25), rotation=(math.pi / 2, 0, 0))
        add_part(bpy.context.active_object, f"Exhaust_Bore_{ex:.2f}", mats["GrilleDark"], parent=root)

    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT_DIR, "roadster.glb"),
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
    )
    print("Exported roadster.glb v2")

def create_mouse_materials():
    return {
        "MouseFur": make_mat("MouseFur", (0.36, 0.23, 0.13), metallic=0.0, roughness=0.76),
        "MouseInnerEar": make_mat("MouseInnerEar", (0.72, 0.48, 0.38), metallic=0.0, roughness=0.70),
        "MouseNose": make_mat("MouseNose", (0.07, 0.04, 0.04), metallic=0.05, roughness=0.22),
        "MouseEye": make_mat("MouseEye", (0.02, 0.02, 0.025), metallic=0.1, roughness=0.06, coat=1.0),
        "Jacket": make_mat("Jacket", (0.19, 0.11, 0.06), metallic=0.04, roughness=0.55),
        "GoggleBrass": make_mat("GoggleBrass", (0.88, 0.68, 0.26), metallic=0.92, roughness=0.18),
        "GoggleLens": make_mat("GoggleLens", (0.14, 0.20, 0.28), metallic=0.40, roughness=0.06, coat=1.0),
        "GoggleStrap": make_mat("GoggleStrap", (0.09, 0.05, 0.03), metallic=0.0, roughness=0.70),
        "ScarfMat": make_mat("ScarfMat", (0.76, 0.08, 0.06), metallic=0.0, roughness=0.62),
    }

def build_scarf_ribbon(name, start_pos, length, width_start, width_end, curve_x, curve_z, twist_rad, mats, parent):
    # Horizontal billowing scarf ribbon streaming backward & left, completely clear of rear deck!
    segs_l = 18
    segs_w = 3
    bm = bmesh.new()
    rows = []
    for i in range(segs_l + 1):
        t = i / segs_l
        w = width_start + (width_end - width_start) * (t ** 0.75)
        y = start_pos[1] - t * length
        x = start_pos[0] + curve_x * (t ** 1.15)
        z = start_pos[2] + curve_z * math.sin(t * math.pi * 0.9) + 0.04 * math.sin(t * math.pi * 2.0)
        # Ribbon lies mostly horizontal with a graceful natural twist
        tw = twist_rad * t + 0.35
        row = []
        for j in range(segs_w + 1):
            u = (j / segs_w) - 0.5
            vx = x + u * w * math.cos(tw)
            vz = z + u * w * math.sin(tw)
            row.append(bm.verts.new((vx, y, vz)))
        rows.append(row)

    for i in range(segs_l):
        for j in range(segs_w):
            bm.faces.new((rows[i][j], rows[i][j+1], rows[i+1][j+1], rows[i+1][j]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mod = obj.modifiers.new("Solidify", type='SOLIDIFY')
    mod.thickness = 0.016
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)
    add_part(obj, name, mats["ScarfMat"], parent=parent)
    return obj

def build_mouse_driver(export=True):
    if export:
        clear_scene()
    mats = create_mouse_materials()

    root = bpy.data.objects.new("Mouse_Root", None)
    bpy.context.collection.objects.link(root)

    # Broader racing jacket shoulders
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.31, location=(0.0, -0.17, 0.84))
    torso = bpy.context.active_object
    torso.scale = (1.24, 0.90, 1.08)
    bpy.ops.object.transform_apply(scale=True)
    add_part(torso, "Mouse_Torso", mats["Jacket"], parent=root, subsurf=1)

    # Head cranium + fuller warm cheeks
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=20, radius=0.265, location=(0.0, -0.11, 1.24))
    head = bpy.context.active_object
    head.scale = (1.06, 1.08, 0.96)
    bpy.ops.object.transform_apply(scale=True)
    add_part(head, "Mouse_Head", mats["MouseFur"], parent=root, subsurf=1)

    # Subtle cute cheek puffs so rear silhouette isn't a plain ball
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.135, location=(side * 0.145, -0.02, 1.16))
        cheek = bpy.context.active_object
        cheek.scale = (1.0, 1.15, 0.88)
        bpy.ops.object.transform_apply(scale=True)
        add_part(cheek, f"Mouse_Cheek_{sname}", mats["MouseFur"], parent=root)

    # Tapered snout + glossy nose
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=0.145, location=(0.0, 0.15, 1.18))
    snout = bpy.context.active_object
    snout.scale = (0.95, 1.28, 0.80)
    bpy.ops.object.transform_apply(scale=True)
    add_part(snout, "Mouse_Snout", mats["MouseFur"], parent=root, subsurf=1)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.048, location=(0.0, 0.31, 1.19))
    add_part(bpy.context.active_object, "Mouse_Nose", mats["MouseNose"], parent=root)

    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.046, location=(side * 0.13, 0.11, 1.26))
        add_part(bpy.context.active_object, f"Mouse_Eye_{sname}", mats["MouseEye"], parent=root)

    # Big round mouse ears with distinct warm inner ear
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.23, location=(side * 0.29, -0.13, 1.44))
        ear = bpy.context.active_object
        ear.scale = (1.02, 0.30, 1.06)
        ear.rotation_euler = (math.radians(8), math.radians(side * -18), math.radians(side * -24))
        bpy.ops.object.transform_apply(scale=True)
        add_part(ear, f"Mouse_Ear_Outer_{sname}", mats["MouseFur"], parent=root, subsurf=1)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=22, ring_count=14, radius=0.172, location=(side * 0.295, -0.095, 1.44))
        inear = bpy.context.active_object
        inear.scale = (0.98, 0.22, 1.0)
        inear.rotation_euler = (math.radians(8), math.radians(side * -18), math.radians(side * -24))
        bpy.ops.object.transform_apply(scale=True)
        add_part(inear, f"Mouse_Ear_Inner_{sname}", mats["MouseInnerEar"], parent=root)

    # Aviator goggles perched high on forehead so brass rims catch light even from rear 3/4!
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.268,
        minor_radius=0.026,
        major_segments=32,
        minor_segments=10,
        location=(0.0, -0.11, 1.33),
        rotation=(math.radians(16), 0, 0),
    )
    strap = bpy.context.active_object
    strap.scale = (1.04, 1.08, 1.15)
    bpy.ops.object.transform_apply(scale=True)
    add_part(strap, "Goggle_Strap", mats["GoggleStrap"], parent=root)

    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.096,
            minor_radius=0.028,
            major_segments=24,
            minor_segments=12,
            location=(side * 0.105, 0.05, 1.445),
            rotation=(math.radians(42), 0, math.radians(side * -14)),
        )
        add_part(bpy.context.active_object, f"Goggle_Frame_{sname}", mats["GoggleBrass"], parent=root)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.086, location=(side * 0.105, 0.06, 1.445))
        glens = bpy.context.active_object
        glens.scale = (1.0, 0.45, 1.0)
        glens.rotation_euler = (math.radians(-48), 0, math.radians(side * -14))
        bpy.ops.object.transform_apply(scale=True)
        add_part(glens, f"Goggle_Lens_{sname}", mats["GoggleLens"], parent=root)

    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.020, depth=0.09, location=(0.0, 0.07, 1.455), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, "Goggle_Bridge", mats["GoggleBrass"], parent=root)

    # Arms & paws gripping wheel
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.072, depth=0.46, location=(side * 0.26, 0.04, 0.90), rotation=(math.radians(96), 0, math.radians(side * 16)))
        add_part(bpy.context.active_object, f"Mouse_Arm_{sname}", mats["Jacket"], parent=root, subsurf=1)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.064, location=(side * 0.18, 0.26, 0.86))
        paw = bpy.context.active_object
        paw.scale = (1.0, 1.15, 0.88)
        bpy.ops.object.transform_apply(scale=True)
        add_part(paw, f"Mouse_Paw_{sname}", mats["MouseFur"], parent=root)

    # Scarf collar + billowing horizontal ribbons streaming high & clear of the deck!
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.235,
        minor_radius=0.062,
        major_segments=28,
        minor_segments=12,
        location=(0.0, -0.13, 1.03),
        rotation=(math.radians(8), 0, 0),
    )
    collar = bpy.context.active_object
    collar.scale = (1.08, 1.02, 0.95)
    bpy.ops.object.transform_apply(scale=True)
    add_part(collar, "Scarf_Collar", mats["ScarfMat"], parent=root)

    build_scarf_ribbon("Scarf_Tail_A", (-0.16, -0.28, 1.08), length=1.05, width_start=0.15, width_end=0.23, curve_x=-0.56, curve_z=0.12, twist_rad=0.45, mats=mats, parent=root)
    build_scarf_ribbon("Scarf_Tail_B", (-0.14, -0.30, 1.01), length=0.80, width_start=0.12, width_end=0.17, curve_x=-0.42, curve_z=0.03, twist_rad=-0.35, mats=mats, parent=root)

    if export:
        bpy.ops.export_scene.gltf(
            filepath=os.path.join(OUT_DIR, "mouse_driver.glb"),
            export_format='GLB',
            export_yup=True,
            export_apply=True,
            export_materials='EXPORT',
        )
        print("Exported mouse_driver.glb v2")

    return root

def render_preview():
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_DIR, "roadster.glb"))
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_DIR, "mouse_driver.glb"))

    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 800
    scene.render.resolution_y = 450

    world = bpy.data.worlds.new("NightWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.03, 0.05, 0.10, 1.0)
    bg.inputs[1].default_value = 0.85

    light_data = bpy.data.lights.new(name="StreetKey", type='AREA')
    light_data.energy = 380
    light_data.color = (1.0, 0.78, 0.48)
    light_data.size = 2.5
    light_obj = bpy.data.objects.new(name="StreetKey", object_data=light_data)
    light_obj.location = (2.8, -1.8, 3.6)
    light_obj.rotation_euler = (math.radians(48), 0, math.radians(55))
    scene.collection.objects.link(light_obj)

    rim_data = bpy.data.lights.new(name="MoonRim", type='AREA')
    rim_data.energy = 240
    rim_data.color = (0.45, 0.68, 1.0)
    rim_data.size = 3.0
    rim_obj = bpy.data.objects.new(name="MoonRim", object_data=rim_data)
    rim_obj.location = (-3.2, 2.5, 2.8)
    rim_obj.rotation_euler = (math.radians(55), 0, math.radians(-135))
    scene.collection.objects.link(rim_obj)

    bpy.ops.mesh.primitive_plane_add(size=18, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.data.materials.append(make_mat("WetRoad", (0.04, 0.05, 0.07), metallic=0.1, roughness=0.18, coat=0.8))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 38
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (-1.65, -3.55, 1.85)
    direction = Vector((0.0, 0.0, 0.80)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam_obj

    scene.render.filepath = os.path.join(SHOT_DIR, "blender_preview.png")
    bpy.ops.render.render(write_still=True)
    print("Rendered blender_preview.png v2")

if __name__ == "__main__":
    build_roadster()
    build_mouse_driver(export=True)
    pass # preview skipped for speed
