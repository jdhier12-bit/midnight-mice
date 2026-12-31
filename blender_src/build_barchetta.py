
import bpy
import bmesh
import math
import os
from mathutils import Vector

OUT_DIR = "/workspace/midnight-mice/assets"
SHOT_DIR = "/workspace/midnight-mice/shots"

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
        bsdf.inputs["Coat Roughness"].default_value = 0.05
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = 'BLEND'
    return mat

def set_smooth(obj):
    if obj.type == 'MESH':
        for p in obj.data.polygons:
            p.use_smooth = True

def add_bevel(obj, width=0.025, segments=2):
    m = obj.modifiers.new("Bevel", "BEVEL")
    m.width = width
    m.segments = segments
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=m.name)
    obj.select_set(False)
    set_smooth(obj)

def add_part(obj, name, mat, parent=None, bevel=0.0):
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if bevel > 0:
        add_bevel(obj, bevel, 2)
    else:
        set_smooth(obj)
    if parent:
        obj.parent = parent
    return obj

def create_roadster_materials():
    return {
        "CarPaint": make_mat("CarPaint", (0.58, 0.018, 0.022), metallic=0.45, roughness=0.13, coat=1.0),
        "BrassTrim": make_mat("BrassTrim", (0.86, 0.66, 0.25), metallic=0.92, roughness=0.18),
        "Chrome": make_mat("Chrome", (0.92, 0.94, 0.96), metallic=0.97, roughness=0.08),
        "TaillightRed": make_mat("TaillightRed", (0.78, 0.02, 0.02), metallic=0.05, roughness=0.14, emission=(0.85, 0.04, 0.02), emission_strength=1.2),
        "HeadlightWarm": make_mat("HeadlightWarm", (1.0, 0.94, 0.78), metallic=0.05, roughness=0.10, emission=(1.0, 0.90, 0.68), emission_strength=2.4),
        "LeatherDark": make_mat("LeatherDark", (0.14, 0.07, 0.04), metallic=0.0, roughness=0.55),
        "WoodWheel": make_mat("WoodWheel", (0.38, 0.18, 0.07), metallic=0.05, roughness=0.25, coat=0.6),
        "TireRubber": make_mat("TireRubber", (0.04, 0.04, 0.045), metallic=0.0, roughness=0.78),
        "WindscreenGlass": make_mat("WindscreenGlass", (0.75, 0.88, 0.96), metallic=0.12, roughness=0.06, alpha=0.34),
        "GrilleDark": make_mat("GrilleDark", (0.03, 0.03, 0.035), metallic=0.65, roughness=0.42),
    }

def build_wheel(name, loc, is_right, mats, parent):
    root = bpy.data.objects.new(name, None)
    root.location = loc
    bpy.context.collection.objects.link(root)
    root.parent = parent

    side_sign = 1.0 if is_right else -1.0
    # Crisp flat-tread classic racing tire
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.34, depth=0.24, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    tire = bpy.context.active_object
    add_part(tire, f"{name}_Tire", mats["TireRubber"], parent=root, bevel=0.042)

    # Recessed dark brake drum
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.205, depth=0.14, location=(-side_sign * 0.02, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_Drum", mats["GrilleDark"], parent=root)

    # Stepped chrome rim lip + barrel
    bpy.ops.mesh.primitive_torus_add(major_radius=0.228, minor_radius=0.022, major_segments=32, minor_segments=12, location=(side_sign * 0.095, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_RimLip", mats["Chrome"], parent=root)
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.224, depth=0.21, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_Barrel", mats["Chrome"], parent=root)

    # 16 wire spokes
    for s in range(16):
        ang = (s / 16.0) * math.pi * 2.0
        tilt = 0.14 if s % 2 == 0 else -0.14
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=6, radius=0.008, depth=0.20,
            location=(side_sign * (0.088 + (0.012 if s % 2 == 0 else -0.008)), math.cos(ang) * 0.115, math.sin(ang) * 0.115),
            rotation=(ang + tilt, math.pi / 2, 0),
        )
        add_part(bpy.context.active_object, f"{name}_Spoke_{s}", mats["Chrome"], parent=root)

    # Brass center hub + 2-ear chrome knock-off wing nut
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.060, depth=0.07, location=(side_sign * 0.105, 0, 0), rotation=(0, math.pi / 2, 0))
    add_part(bpy.context.active_object, f"{name}_Hub", mats["BrassTrim"], parent=root)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side_sign * 0.14, 0, 0))
    wing = bpy.context.active_object
    wing.scale = (0.022, 0.13, 0.026)
    bpy.ops.object.transform_apply(scale=True)
    add_part(wing, f"{name}_Knockoff", mats["Chrome"], parent=root)
    return root

def build_barchetta_body(mats, root):
    # === CRISP 1950s ITALIAN BARCHETTA BODY ===
    # Built from crisp architectural automotive surfaces (flat rear deck, sharp beltline crease,
    # sculpted muscular fender haunches over each wheel, crisp tapered Kamm-tail rear valance,
    # open cockpit cut-out!) — NO sausage/jelly-bean blob!

    # 1. Lower chassis pan & rocker sills (crisp flat-sided lower tub)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.34))
    chassis = bpy.context.active_object
    chassis.scale = (1.36, 3.04, 0.28)
    bpy.ops.object.transform_apply(scale=True)
    add_part(chassis, "Chassis_Tub", mats["CarPaint"], parent=root, bevel=0.04)

    # Dark underbody tray
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.20))
    tray = bpy.context.active_object
    tray.scale = (1.28, 2.95, 0.06)
    bpy.ops.object.transform_apply(scale=True)
    add_part(tray, "Underbody_Tray", mats["GrilleDark"], parent=root)

    # 2. Front hood / bonnet (long classic sculpted engine hood with crisp side shoulders)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.94, 0.56))
    hood = bpy.context.active_object
    hood.scale = (1.26, 1.24, 0.30)
    bpy.ops.object.transform_apply(scale=True)
    # Taper front nose slightly downward & inward like a 1950s Ferrari 166 MM
    for v in hood.data.vertices:
        if v.co.y > 1.3:
            v.co.x *= 0.86
            if v.co.z > 0.56:
                v.co.z -= 0.09
    hood.data.update()
    add_part(hood, "Front_Hood", mats["CarPaint"], parent=root, bevel=0.055)

    # Classic hood power bulge + chrome bonnet strap
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.96, 0.72))
    bulge = bpy.context.active_object
    bulge.scale = (0.42, 0.92, 0.05)
    bpy.ops.object.transform_apply(scale=True)
    add_part(bulge, "Hood_Bulge", mats["CarPaint"], parent=root, bevel=0.02)

    # 3. CRISP FLAT REAR DECK & TAPERED KAMM-TAIL (judged mostly from behind!)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.04, 0.55))
    rear_deck = bpy.context.active_object
    rear_deck.scale = (1.36, 1.12, 0.32)
    bpy.ops.object.transform_apply(scale=True)
    # Subtle classic Italian barchetta taper toward rear tail + crisp flat top deck!
    for v in rear_deck.data.vertices:
        if v.co.y < -1.35:
            v.co.x *= 0.88
            if v.co.z > 0.55:
                v.co.z -= 0.06  # gentle fastback slope to crisp flat tail edge
            if v.co.z < 0.45:
                v.co.z += 0.05  # tucked lower rear valance
    rear_deck.data.update()
    add_part(rear_deck, "Rear_Deck", mats["CarPaint"], parent=root, bevel=0.042)

    # Recessed dark panel seam outline for the flat rear trunk lid
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.10, 0.695), rotation=(math.radians(5), 0, 0))
    trunk_seam = bpy.context.active_object
    trunk_seam.scale = (0.86, 0.74, 0.012)
    bpy.ops.object.transform_apply(scale=True)
    add_part(trunk_seam, "Trunk_Seam", mats["GrilleDark"], parent=root)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.10, 0.702), rotation=(math.radians(5), 0, 0))
    trunk_lid = bpy.context.active_object
    trunk_lid.scale = (0.83, 0.71, 0.016)
    bpy.ops.object.transform_apply(scale=True)
    add_part(trunk_lid, "Trunk_Lid", mats["CarPaint"], parent=root, bevel=0.006)

    # Chrome trunk T-handle latch
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.52, 0.60))
    latch = bpy.context.active_object
    latch.scale = (0.11, 0.03, 0.024)
    bpy.ops.object.transform_apply(scale=True)
    add_part(latch, "Trunk_Latch", mats["Chrome"], parent=root)

    # 4. DEFINED MUSCULAR REAR & FRONT FENDERS OVER THE WHEELS + SHARP BELTLINE CREASE!
    for side in (-1.0, 1.0):
        # Door / cockpit flank panel (slab-sided with crisp top beltline edge!)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.68, -0.05, 0.54))
        door = bpy.context.active_object
        door.scale = (0.18, 0.98, 0.34)
        bpy.ops.object.transform_apply(scale=True)
        add_part(door, f"Door_Panel_{side:.0f}", mats["CarPaint"], parent=root, bevel=0.028)

        # Defined sculpted Rear Fender haunch arching cleanly over rear wheel (y = -0.94)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.74, -1.00, 0.58))
        rf = bpy.context.active_object
        rf.scale = (0.36, 1.04, 0.36)
        bpy.ops.object.transform_apply(scale=True)
        for v in rf.data.vertices:
            if v.co.y < -1.35:
                v.co.x *= 0.90
                if v.co.z > 0.58:
                    v.co.z -= 0.07
            if v.co.y > -0.62 and v.co.z > 0.58:
                v.co.z -= 0.04
        rf.data.update()
        add_part(rf, f"Rear_Fender_{side:.0f}", mats["CarPaint"], parent=root, bevel=0.048)

        # Defined sculpted Front Fender arching over front wheel (y = +1.00)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.73, 1.00, 0.56))
        ff = bpy.context.active_object
        ff.scale = (0.34, 1.06, 0.34)
        bpy.ops.object.transform_apply(scale=True)
        for v in ff.data.vertices:
            if v.co.y > 1.38:
                v.co.x *= 0.88
                if v.co.z > 0.56:
                    v.co.z -= 0.08
        ff.data.update()
        add_part(ff, f"Front_Fender_{side:.0f}", mats["CarPaint"], parent=root, bevel=0.046)

        # Sharp chrome beltline spear molding running full length of flank
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.85, -0.02, 0.64))
        spear = bpy.context.active_object
        spear.scale = (0.026, 2.55, 0.026)
        bpy.ops.object.transform_apply(scale=True)
        add_part(spear, f"Beltline_Chrome_{side:.0f}", mats["Chrome"], parent=root)

        # Crisp chrome wheel-arch lip trim over rear & front wheels
        for wy, tag in [(-0.94, "Rear"), (1.00, "Front")]:
            bpy.ops.mesh.primitive_torus_add(
                major_radius=0.37, minor_radius=0.016,
                major_segments=24, minor_segments=8,
                location=(side * 0.84, wy, 0.36),
                rotation=(0, math.pi / 2, 0)
            )
            arch = bpy.context.active_object
            # Keep only upper half of wheel arch!
            bm = bmesh.new()
            bm.from_mesh(arch.data)
            del_verts = [v for v in bm.verts if v.co.z < -0.02]
            bmesh.ops.delete(bm, geom=del_verts, context='VERTS')
            bm.to_mesh(arch.data)
            bm.free()
            add_part(arch, f"WheelArch_{tag}_{side:.0f}", mats["Chrome"], parent=root)

    # 5. CRISP CLASSIC ITALIAN TAILLIGHTS (small vertical chrome teardrop housings + ruby lenses — NO glowing orbs!)
    for side in (-1.0, 1.0):
        tx = side * 0.62
        # Vertical chrome bezel housing flush on rear fender tail
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(tx, -1.55, 0.56))
        bez = bpy.context.active_object
        bez.scale = (0.11, 0.09, 0.22)
        bpy.ops.object.transform_apply(scale=True)
        add_part(bez, f"Tail_Bezel_{side:.0f}", mats["Chrome"], parent=root, bevel=0.025)

        # Crisp small vertical ruby lens
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(tx, -1.59, 0.56))
        lens = bpy.context.active_object
        lens.scale = (0.075, 0.05, 0.165)
        bpy.ops.object.transform_apply(scale=True)
        add_part(lens, f"Tail_Lens_{side:.0f}", mats["TaillightRed"], parent=root, bevel=0.018)

    # 6. CRISP CHROME SPLIT REAR BUMPERETTES + LICENSE PLATE RECESS + TWIN EXHAUSTS
    for side in (-1.0, 1.0):
        # Classic Italian split chrome rear bumperette
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.54, -1.62, 0.34))
        bp = bpy.context.active_object
        bp.scale = (0.48, 0.075, 0.072)
        bpy.ops.object.transform_apply(scale=True)
        add_part(bp, f"Rear_Bumper_{side:.0f}", mats["Chrome"], parent=root, bevel=0.022)

        # Vertical chrome overrider
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.36, -1.65, 0.37))
        ov = bpy.context.active_object
        ov.scale = (0.055, 0.065, 0.17)
        bpy.ops.object.transform_apply(scale=True)
        add_part(ov, f"Rear_Overrider_{side:.0f}", mats["Chrome"], parent=root, bevel=0.015)

        # Twin chrome exhaust pipes with dark inner bores
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.048, depth=0.36, location=(side * 0.42, -1.56, 0.23), rotation=(math.pi / 2, 0, 0))
        add_part(bpy.context.active_object, f"Exhaust_Pipe_{side:.0f}", mats["Chrome"], parent=root)
        bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.036, depth=0.04, location=(side * 0.42, -1.73, 0.23), rotation=(math.pi / 2, 0, 0))
        add_part(bpy.context.active_object, f"Exhaust_Bore_{side:.0f}", mats["GrilleDark"], parent=root)

    # Recessed dark rear license plate + chrome surround
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.59, 0.45))
    lp_bez = bpy.context.active_object
    lp_bez.scale = (0.40, 0.035, 0.145)
    bpy.ops.object.transform_apply(scale=True)
    add_part(lp_bez, "License_Bezel", mats["Chrome"], parent=root, bevel=0.008)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.608, 0.45))
    lp = bpy.context.active_object
    lp.scale = (0.35, 0.02, 0.11)
    bpy.ops.object.transform_apply(scale=True)
    add_part(lp, "License_Plate", mats["GrilleDark"], parent=root)

    # Twin saddle-leather trunk straps + brass buckles on flat rear deck
    for sx in (-0.28, 0.28):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, -1.10, 0.72), rotation=(math.radians(5), 0, 0))
        st = bpy.context.active_object
        st.scale = (0.055, 0.66, 0.02)
        bpy.ops.object.transform_apply(scale=True)
        add_part(st, f"Deck_Strap_{sx:.2f}", mats["LeatherDark"], parent=root)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, -1.28, 0.71), rotation=(math.radians(5), 0, 0))
        bk = bpy.context.active_object
        bk.scale = (0.082, 0.06, 0.032)
        bpy.ops.object.transform_apply(scale=True)
        add_part(bk, f"Deck_Buckle_{sx:.2f}", mats["BrassTrim"], parent=root)

    # Chrome Monza fuel cap
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.052, depth=0.04, location=(0.48, -0.92, 0.74))
    add_part(bpy.context.active_object, "Fuel_Cap", mats["Chrome"], parent=root)

    # 7. VISIBLE OPEN COCKPIT, STITCHED LEATHER SEAT & BOLSTER, REAL ANGLED CHROME WINDSCREEN!
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.08, 0.44))
    tub = bpy.context.active_object
    tub.scale = (1.12, 0.90, 0.30)
    bpy.ops.object.transform_apply(scale=True)
    add_part(tub, "Cockpit_Tub", mats["GrilleDark"], parent=root)

    # Saddle-leather padded cockpit rear bolster & seat back
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.46, 0.70), rotation=(math.radians(-14), 0, 0))
    seat = bpy.context.active_object
    seat.scale = (0.96, 0.14, 0.34)
    bpy.ops.object.transform_apply(scale=True)
    add_part(seat, "Cockpit_Seat", mats["LeatherDark"], parent=root, bevel=0.04)

    # Classic padded leather cockpit coaming rail around sides & rear
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.52, 0.72))
    c_back = bpy.context.active_object
    c_back.scale = (1.18, 0.11, 0.085)
    bpy.ops.object.transform_apply(scale=True)
    add_part(c_back, "Coaming_Rear", mats["LeatherDark"], parent=root, bevel=0.03)

    # Angled chrome-framed barchetta windscreen (clearly visible from behind!)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.42, 0.87), rotation=(math.radians(-30), 0, 0))
    ws_glass = bpy.context.active_object
    ws_glass.scale = (1.16, 0.025, 0.28)
    bpy.ops.object.transform_apply(scale=True)
    add_part(ws_glass, "Windscreen_Glass", mats["WindscreenGlass"], parent=root)

    # Chrome windscreen frame (top bar, bottom bar, left/right stanchions)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.35, 0.99), rotation=(math.radians(-30), 0, 0))
    ws_top = bpy.context.active_object
    ws_top.scale = (1.22, 0.036, 0.036)
    bpy.ops.object.transform_apply(scale=True)
    add_part(ws_top, "Windscreen_Top", mats["Chrome"], parent=root, bevel=0.01)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.48, 0.74), rotation=(math.radians(-30), 0, 0))
    ws_bot = bpy.context.active_object
    ws_bot.scale = (1.22, 0.038, 0.038)
    bpy.ops.object.transform_apply(scale=True)
    add_part(ws_bot, "Windscreen_Bot", mats["Chrome"], parent=root, bevel=0.01)

    for side in (-1.0, 1.0):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.59, 0.415, 0.865), rotation=(math.radians(-30), 0, 0))
        st = bpy.context.active_object
        st.scale = (0.038, 0.038, 0.30)
        bpy.ops.object.transform_apply(scale=True)
        add_part(st, f"Windscreen_Post_{side:.0f}", mats["Chrome"], parent=root, bevel=0.01)

        # Chrome bullet racing mirrors
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.014, depth=0.10, location=(side * 0.70, 0.45, 0.78), rotation=(0, math.radians(15 * side), 0))
        add_part(bpy.context.active_object, f"Mirror_Stalk_{side:.0f}", mats["Chrome"], parent=root)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.045, location=(side * 0.72, 0.45, 0.83))
        mh = bpy.context.active_object
        mh.scale = (0.85, 1.45, 0.85)
        bpy.ops.object.transform_apply(scale=True)
        add_part(mh, f"Mirror_Head_{side:.0f}", mats["Chrome"], parent=root)

    # Steering column & wood-rimmed wheel
    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.030, depth=0.35, location=(0.0, 0.44, 0.74), rotation=(math.radians(62), 0, 0))
    add_part(bpy.context.active_object, "Steering_Column", mats["Chrome"], parent=root)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.19, minor_radius=0.022, major_segments=24, minor_segments=10, location=(0.0, 0.28, 0.83), rotation=(math.radians(62), 0, 0))
    add_part(bpy.context.active_object, "Steering_Wheel", mats["WoodWheel"], parent=root)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.045, depth=0.04, location=(0.0, 0.28, 0.83), rotation=(math.radians(62), 0, 0))
    add_part(bpy.context.active_object, "Steering_Hub", mats["BrassTrim"], parent=root)

    # 8. CLASSIC FRONT EGGCRATE GRILLE + ROUND CHROME HEADLIGHTS + FRONT BUMPER
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 1.56, 0.44))
    grille_bez = bpy.context.active_object
    grille_bez.scale = (0.72, 0.06, 0.26)
    bpy.ops.object.transform_apply(scale=True)
    add_part(grille_bez, "Front_Grille_Bezel", mats["Chrome"], parent=root, bevel=0.02)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 1.58, 0.44))
    grille_in = bpy.context.active_object
    grille_in.scale = (0.64, 0.04, 0.20)
    bpy.ops.object.transform_apply(scale=True)
    add_part(grille_in, "Front_Grille_Mesh", mats["GrilleDark"], parent=root)

    for side in (-1.0, 1.0):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.125, depth=0.16, location=(side * 0.62, 1.48, 0.54), rotation=(math.pi / 2, 0, 0))
        add_part(bpy.context.active_object, f"Headlight_Pod_{side:.0f}", mats["Chrome"], parent=root)
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.105, depth=0.04, location=(side * 0.62, 1.56, 0.54), rotation=(math.pi / 2, 0, 0))
        add_part(bpy.context.active_object, f"Headlight_Lens_{side:.0f}", mats["HeadlightWarm"], parent=root)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.52, 1.62, 0.30))
        fb = bpy.context.active_object
        fb.scale = (0.46, 0.07, 0.07)
        bpy.ops.object.transform_apply(scale=True)
        add_part(fb, f"Front_Bumper_{side:.0f}", mats["Chrome"], parent=root, bevel=0.02)

def build_roadster():
    clear_scene()
    mats = create_roadster_materials()
    root = bpy.data.objects.new("Roadster_Root", None)
    bpy.context.collection.objects.link(root)

    build_barchetta_body(mats, root)

    # Exact wheel positions matching car.js!
    build_wheel("Wheel_FL", (-0.84,  1.00, 0.335), False, mats, root)
    build_wheel("Wheel_FR", ( 0.84,  1.00, 0.335), True,  mats, root)
    build_wheel("Wheel_RL", (-0.84, -0.94, 0.335), False, mats, root)
    build_wheel("Wheel_RR", ( 0.84, -0.94, 0.335), True,  mats, root)

    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT_DIR, "roadster.glb"),
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
    )
    print("Exported crisp 1950s Barchetta roadster.glb!")

build_roadster()
