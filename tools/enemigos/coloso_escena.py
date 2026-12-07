"""Renders de prueba del coloso: vistas de estudio con la sonda del módulo central y el pasillo de la estación
con su lightmap a la altura de los ojos del jugador (se ejecuta dentro de Blender, lo llama coloso.py).

Misma escena que los renders del reptador (reptador.py): entorno = panorama de una sonda decodificado como el
lightmap (k · v^2,2); en el pasillo, la geometría real del nivel con emisión = color × k · lightmap^2,2 (solo
visible para la cámara) y el dron iluminado únicamente por la sonda del pasillo, que es lo que recibirá en el juego.
"""
import json, math, os, time
import bpy
import bmesh
from mathutils import Vector
import pintura

E = {}          # estado de la escena (cámara, luz de relleno, nodos del mundo...)


def log(*a):
    print('[coloso escena]', *a, flush=True)


def materiales_planos(mats):
    """Modo `forma`: un Principled por zona con los valores base de pintura.ZONA (sin horneado)."""
    for z, m in mats.items():
        p = pintura.ZONA.get(z, pintura.ZONA['gris'])
        N = pintura.Nodos(m)
        b = N.nodo('ShaderNodeBsdfPrincipled')
        N.nt.links.new(b.outputs[0], N.salida.inputs['Surface'])
        base = p['base']
        if z == 'franjas':
            t = N.nodo('ShaderNodeTexCoord')
            sep = N.nodo('ShaderNodeSeparateXYZ')
            N.nt.links.new(t.outputs['Object'], sep.inputs[0])
            f = N.math('SINE', N.math('MULTIPLY', N.math('ADD', sep.outputs['X'], sep.outputs['Z']), 6.2832 / 0.085))
            N._con(b.inputs['Base Color'], N.mezcla(N.suave(f, -0.08, 0.08), base, (0.016, 0.016, 0.017)))
        else:
            b.inputs['Base Color'].default_value = tuple(base) + (1,)
        b.inputs['Roughness'].default_value = p['rug']
        b.inputs['Metallic'].default_value = p['metal']
        if z in pintura.EMISION:
            b.inputs['Emission Color'].default_value = tuple(pintura.EMISION[z]) + (1,)
            b.inputs['Emission Strength'].default_value = pintura.INTENSIDAD_EMISIVA


def preparar(sc, Q, hilos, prueba, raiz):
    E.update(sc=sc, Q=Q, prueba=prueba, raiz=raiz)
    sc.render.engine = 'CYCLES'
    cy = sc.cycles
    cy.device = 'CPU'
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = hilos
    cy.use_denoising = True
    try:
        cy.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces = 8, 3, 4, 4
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.exposure = float(os.environ.get('DERIVA_EXPOSICION', '0.0'))
    sc.render.resolution_x, sc.render.resolution_y = Q['res']
    sc.render.resolution_percentage = 100
    ims = sc.render.image_settings
    ims.file_format, ims.color_depth, ims.color_mode = 'PNG', '8', 'RGB'
    est = json.load(open(os.path.join(raiz, 'src', 'nivel', 'estacion.json')))
    E['est'] = est
    E['sondas'] = {s['archivo']: s.get('k', est['lightmap']['k']) for s in est['sondas']}
    mundo = bpy.data.worlds.new('estacion')
    sc.world = mundo
    try:
        mundo.use_nodes = True
    except Exception:
        pass
    WN = pintura.Nodos.__new__(pintura.Nodos)
    WN.nt = mundo.node_tree
    WN.nt.nodes.clear()
    WN.salida = WN.nt.nodes.new('ShaderNodeOutputWorld')
    envn = WN.nodo('ShaderNodeTexEnvironment')
    gam = WN.nodo('ShaderNodeGamma')
    WN.nt.links.new(envn.outputs['Color'], gam.inputs['Color'])
    gam.inputs['Gamma'].default_value = 2.2
    fondo = WN.nodo('ShaderNodeBackground')
    WN.nt.links.new(gam.outputs[0], fondo.inputs['Color'])
    oscuro = WN.nodo('ShaderNodeBackground')
    oscuro.inputs['Color'].default_value = (0.010, 0.011, 0.013, 1)
    lp = WN.nodo('ShaderNodeLightPath')
    mx = WN.nodo('ShaderNodeMixShader')
    WN.nt.links.new(fondo.outputs[0], mx.inputs[1])
    WN.nt.links.new(oscuro.outputs[0], mx.inputs[2])
    WN.nt.links.new(lp.outputs['Is Camera Ray'], mx.inputs[0])
    WN.nt.links.new(mx.outputs[0], WN.salida.inputs['Surface'])
    E.update(WN=WN, envn=envn, fondo=fondo, mx=mx)
    ld = bpy.data.lights.new('relleno', 'AREA')
    ld.size = 2.5
    ld.color = (0.82, 0.90, 1.0)
    lo = bpy.data.objects.new('relleno', ld)
    sc.collection.objects.link(lo)
    E.update(ld=ld, lo=lo)


def sonda(archivo):
    envn, fondo = E['envn'], E['fondo']
    envn.image = bpy.data.images.load(os.path.join(E['raiz'], 'public', 'nivel', archivo), check_existing=True)
    envn.image.colorspace_settings.name = 'Non-Color'
    fondo.inputs['Strength'].default_value = E['sondas'].get(archivo, 1.0)


def colocar(ob, pos, mira):
    ob.location = pos
    ob.rotation_euler = (Vector(mira) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()


def render(nombre, ojo, mira, lente=50, fov=None, relleno=(3.0, 2.0, 3.5), energia=140.0):
    sc = E['sc']
    cd = bpy.data.cameras.new(nombre)
    co = bpy.data.objects.new(nombre, cd)
    sc.collection.objects.link(co)
    colocar(co, Vector(ojo), Vector(mira))
    cd.clip_start = 0.02
    if fov:
        cd.lens_unit = 'FOV'
        cd.sensor_fit = 'HORIZONTAL'
        cd.angle = math.radians(fov)
    else:
        cd.lens = lente
    sc.camera = co
    E['ld'].energy = energia
    colocar(E['lo'], Vector(relleno), Vector((0, 0, 1.0)))
    sc.render.filepath = os.path.join(E['prueba'], f'coloso_{nombre}.png')
    sc.cycles.samples = E['Q']['render']
    t = time.time()
    bpy.ops.render.render(write_still=True)
    log(f'render coloso_{nombre}: {time.time() - t:.0f} s')


def estudio(prefijo, raiz_ob, extra=False):
    """Vistas de estudio con la luz del módulo central (sonda0) y un relleno frío."""
    sonda('sonda0.webp')
    p = prefijo
    render(p + 'tres_cuartos', (4.1, 5.4, 2.9), (0.0, 0.05, 1.08), lente=50)
    render(p + 'lateral', (-6.2, 0.05, 1.10), (0.0, 0.05, 1.10), lente=50, relleno=(-3.5, 1.5, 3.0))
    render(p + 'arriba', (0.0, -0.001, 6.2), (0.0, 0.0, 1.0), lente=50, relleno=(2.0, 2.5, 5.0))
    if extra:
        render(p + 'trasero', (-3.4, -4.9, 2.6), (0.0, -0.10, 1.12), lente=50, relleno=(-2.5, -3.0, 3.5))
        render(p + 'frente', (0.4, 6.3, 1.65), (0.0, 0.1, 1.08), lente=50, relleno=(2.0, 3.5, 2.5))


def pasillo(raiz_ob):
    """Nivel real con su lightmap; el dron al fondo del pasillo, girado hacia el jugador."""
    sc, est, raiz = E['sc'], E['est'], E['raiz']
    E['ld'].energy = 0.0
    E['lo'].hide_render = True
    antes = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(raiz, 'public', 'nivel', 'estacion.glb'))
    nivel = [o for o in bpy.data.objects if o not in antes and o.type == 'MESH']
    k_lm = est['lightmap']['k']
    lm = bpy.data.images.load(os.path.join(raiz, 'public', 'nivel', est['lightmap']['archivo']))
    lm.colorspace_settings.name = 'Non-Color'
    mats = {}

    def material_nivel(nombre, uv0, uv1):
        if nombre in mats:
            return mats[nombre]
        info = est['materiales'].get(nombre)
        m = bpy.data.materials.new('nivel_' + nombre)
        try:
            m.use_nodes = True
        except Exception:
            pass
        N = pintura.Nodos(m)
        u0 = N.nodo('ShaderNodeUVMap', uv_map=uv0)
        u1 = N.nodo('ShaderNodeUVMap', uv_map=uv1)
        if info:
            img = bpy.data.images.load(os.path.join(raiz, 'public', 'nivel', info['color']), check_existing=True)
            col = N.imagen(img, u0.outputs['UV']).outputs['Color']
            emis = info.get('emisivo', [0, 0, 0])
        else:
            col, emis = N.rgb((0.2, 0.2, 0.2)), [0, 0, 0]
        lmc = N.imagen(lm, u1.outputs['UV'], 'EXTEND').outputs['Color']
        g = N.nodo('ShaderNodeGamma')
        N._con(g.inputs['Color'], lmc)
        g.inputs['Gamma'].default_value = 2.2
        luz = N.mezcla(1.0, col, g.outputs[0], 'RGBA')
        luz.node.blend_type = 'MULTIPLY'
        em = N.nodo('ShaderNodeEmission')
        N._con(em.inputs['Color'], luz)
        em.inputs['Strength'].default_value = k_lm
        em2 = N.nodo('ShaderNodeEmission')
        em2.inputs['Strength'].default_value = max(emis) if max(emis) > 0 else 0.0
        em2.inputs['Color'].default_value = (0, 0, 0, 1)
        if max(emis) > 0:
            mul = N.mezcla(1.0, col, tuple(c / max(emis) for c in emis), 'RGBA')
            mul.node.blend_type = 'MULTIPLY'
            N._con(em2.inputs['Color'], mul)
        add = N.nodo('ShaderNodeAddShader')
        N.nt.links.new(em.outputs[0], add.inputs[0])
        N.nt.links.new(em2.outputs[0], add.inputs[1])
        N.nt.links.new(add.outputs[0], N.salida.inputs['Surface'])
        mats[nombre] = m
        return m

    for o in nivel:
        uvs = [u.name for u in o.data.uv_layers]
        for slot in o.material_slots:
            base = slot.material.name.split('.')[0] if slot.material else 'fondo'
            slot.material = material_nivel(base, uvs[0], uvs[1] if len(uvs) > 1 else uvs[0])
        o.visible_diffuse = o.visible_glossy = o.visible_shadow = o.visible_transmission = o.visible_volume_scatter = False
    log('nivel importado:', len(nivel), 'mallas,', len(mats), 'materiales')

    # sombra de contacto falsa (mancha) bajo el dron, como la que pondrá el juego
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=1.05, segments=40)
    me = bpy.data.meshes.new('mancha')
    bm.to_mesh(me)
    bm.free()
    mancha = bpy.data.objects.new('mancha', me)
    sc.collection.objects.link(mancha)
    mancha.parent = raiz_ob
    mancha.location = (0, 0, 0.004)
    mm = bpy.data.materials.new('mancha')
    try:
        mm.use_nodes = True
    except Exception:
        pass
    N = pintura.Nodos(mm)
    tc = N.nodo('ShaderNodeTexCoord')
    dist = N.vmath('LENGTH', N.vmath('MULTIPLY', tc.outputs['Object'], (1.25, 1.0, 1.0)))
    alfa = N.math('MULTIPLY', N.suave(dist, 1.0, 0.2), 0.75)
    mezcla = N.nodo('ShaderNodeMixShader')
    N._con(mezcla.inputs[0], alfa)
    tr = N.nodo('ShaderNodeBsdfTransparent')
    negro = N.nodo('ShaderNodeEmission')
    negro.inputs['Color'].default_value = (0, 0, 0, 1)
    N.nt.links.new(tr.outputs[0], mezcla.inputs[1])
    N.nt.links.new(negro.outputs[0], mezcla.inputs[2])
    N.nt.links.new(mezcla.outputs[0], N.salida.inputs['Surface'])
    me.materials.append(mm)
    mancha.visible_diffuse = mancha.visible_glossy = mancha.visible_shadow = mancha.visible_transmission = False

    sonda('sonda1.webp')
    WN, mx = E['WN'], E['mx']
    WN.nt.links.remove(mx.inputs[0].links[0])
    mx.inputs[0].default_value = 0.0            # todos los rayos ven la sonda (la cámara ve el nivel delante)
    # juego z = -13,3 -> Blender y = 13,3 (cerca del fondo del pasillo); girado hacia el jugador
    y_dron = 13.3
    raiz_ob.location = (0.0, y_dron, 0.0)
    raiz_ob.rotation_euler = (0, 0, math.radians(180 - 18))
    bpy.context.view_layer.update()
    # ojos del jugador a 1,65 m, a 4 y a 10 m del dron, campo de visión horizontal del juego (90°)
    render('pasillo_4m', (0.0, y_dron - 4.0, 1.65), (0.0, y_dron, 1.10), fov=90, energia=0.0)
    render('pasillo_10m', (0.0, y_dron - 10.0, 1.65), (0.0, y_dron, 1.10), fov=90, energia=0.0)
