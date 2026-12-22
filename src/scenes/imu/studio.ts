// Studio lighting for the IMU: a procedural softbox environment, two direct
// lights and a contact shadow that stays correct while the unit is rotated.
//
// World frame: right handed, z up. The rig is laid out for a camera in the
// (-x, -y) quadrant looking towards the origin, so "left" below means camera left.

import * as THREE from 'three'
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js'
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js'
import type { ImuQuality } from './model.ts'
import { SHADOW_LAYER } from './materials.ts'

export interface Studio {
  /** Call once per frame before renderer.render when the model moved. Updates the contact shadow. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, model: THREE.Object3D): void
  /** World z of the ground plane the shadow lies on. */
  groundZ: number
  dispose(): void
}

const GROUND_Z = -2.6
/** Azimuth of the camera the rig is composed for, measured from +x towards +y. */
const RIG_AZIMUTH = THREE.MathUtils.degToRad(-145)

function gradientTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 128) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Softbox environment rendered once into a prefiltered cube map. */
function createEnvironment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene()
  const disposables: { dispose(): void }[] = []
  const toCamera = new THREE.Vector3(Math.cos(RIG_AZIMUTH), Math.sin(RIG_AZIMUTH), 0)
  const right = new THREE.Vector3(-toCamera.y, toCamera.x, 0)
  const up = new THREE.Vector3(0, 0, 1)
  const at = (r: number, c: number, h: number) =>
    new THREE.Vector3().addScaledVector(right, r).addScaledVector(toCamera, c).addScaledVector(up, h)

  // Soft edged panel. The falloff keeps reflections graded instead of flat.
  const soft = gradientTexture((ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.08, s / 2, s / 2, s * 0.7)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(0.55, '#b9b9b9')
    g.addColorStop(1, '#1c1c1c')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
  // Sweep that is brightest along its upper edge, for the long gradient across flat tops.
  const sweep = gradientTexture((ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(0.45, '#8c8c8c')
    g.addColorStop(1, '#101010')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
    const side = ctx.createLinearGradient(0, 0, s, 0)
    side.addColorStop(0, 'rgba(0,0,0,0.75)')
    side.addColorStop(0.3, 'rgba(0,0,0,0)')
    side.addColorStop(0.7, 'rgba(0,0,0,0)')
    side.addColorStop(1, 'rgba(0,0,0,0.75)')
    ctx.fillStyle = side
    ctx.fillRect(0, 0, s, s)
  })
  const pool = gradientTexture((ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(0.5, '#555555')
    g.addColorStop(1, '#000000')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
  disposables.push(soft, sweep, pool)

  function panel(width: number, height: number, position: THREE.Vector3, intensity: number, map: THREE.Texture | null, tint = 0xffffff) {
    const material = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, toneMapped: false })
    material.color.set(tint).multiplyScalar(intensity)
    const geometry = new THREE.PlaneGeometry(width, height)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.copy(position)
    mesh.up.set(0, 0, 1)
    mesh.lookAt(0, 0, 0)
    scene.add(mesh)
    disposables.push(material, geometry)
    return mesh
  }

  // Dark room so unlit directions are not pure black.
  const roomGeometry = new THREE.SphereGeometry(60, 24, 12)
  const roomMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.0125, 0.014), side: THREE.BackSide, toneMapped: false })
  scene.add(new THREE.Mesh(roomGeometry, roomMaterial))
  disposables.push(roomGeometry, roomMaterial)

  panel(10, 7, at(-7.5, 4, 8), 6.5, soft, 0xfff6ea)   // key softbox, upper left, slightly warm
  panel(20, 9, at(1, -11, 6.2), 3.2, sweep)            // sweep behind the unit, lights the lid and top chamfers
  panel(0.7, 11, at(10.5, -2, 2.5), 11, null, 0xeaf2ff) // tall strip, right rear, cool edge highlight
  panel(7, 5, at(8, 7, 1.5), 0.45, soft)               // dim fill, camera right
  panel(34, 9, at(-3, 17, 0.5), 1.15, soft)            // broad card behind the camera, gives vertical faces a soft gradient
  panel(12, 6, at(11, 3, -2.5), 0.5, soft)             // low card on the right, keeps the shaded side readable
  panel(14, 14, at(0, 0, 15), 0.55, soft)              // overhead, so a plan view is not black

  // Lit bench under the unit. Vertical faces reflect it, brighter towards the key.
  const bench = panel(40, 40, at(-5, 4, -3.4), 2.2, pool)
  bench.rotation.set(0, 0, 0)

  const generator = new THREE.PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0.035, 0.1, 100)
  generator.dispose()
  for (const item of disposables) item.dispose()
  return target
}

export function createStudio(renderer: THREE.WebGLRenderer, scene: THREE.Scene, quality: ImuQuality): Studio {
  const high = quality === 'high'

  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = high
  renderer.shadowMap.type = THREE.PCFShadowMap

  const environment = createEnvironment(renderer)
  const previousEnvironment = scene.environment
  scene.environment = environment.texture

  const toCamera = new THREE.Vector3(Math.cos(RIG_AZIMUTH), Math.sin(RIG_AZIMUTH), 0)
  const right = new THREE.Vector3(-toCamera.y, toCamera.x, 0)
  const place = (r: number, c: number, h: number) =>
    new THREE.Vector3().addScaledVector(right, r).addScaledVector(toCamera, c).setZ(h)

  // Key light from the softbox direction. It shapes the non metallic parts and casts the fine shadows.
  const key = new THREE.DirectionalLight(0xfff4e6, 2.4)
  key.position.copy(place(-7.5, 4, 9))
  if (high) {
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.camera.left = key.shadow.camera.bottom = -5.5
    key.shadow.camera.right = key.shadow.camera.top = 5.5
    key.shadow.camera.near = 2
    key.shadow.camera.far = 26
    key.shadow.bias = -0.0006
    key.shadow.normalBias = 0.012
    key.shadow.radius = 5
  }
  // Rim from the strip direction to separate the far edges from the background.
  const rim = new THREE.DirectionalLight(0xdfeaff, 1.1)
  rim.position.copy(place(9, -5, 4))
  scene.add(key, key.target, rim, rim.target)

  // ------------------------------------------------------- ground group
  const ground = new THREE.Group()
  ground.name = 'studio-ground'
  ground.position.z = GROUND_Z
  scene.add(ground)

  // Faint pool of light on the bench so the contact shadow has something to darken.
  const poolTexture = gradientTexture((ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)')
    g.addColorStop(0.7, 'rgba(255,255,255,0.14)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  }, 256)
  const poolMaterial = new THREE.MeshBasicMaterial({
    map: poolTexture, color: 0xf2f1ed, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false
  })
  const poolGeometry = new THREE.PlaneGeometry(30, 30)
  const pool = new THREE.Mesh(poolGeometry, poolMaterial)
  pool.renderOrder = -2
  ground.add(pool)

  // ------------------------------------------------------ contact shadow
  // The unit is drawn from below into a small target as "distance to the bench",
  // blurred, and laid on the bench. It follows any rotation and the exploded view.
  const extent = 13
  const reach = 5.2
  const resolution = high ? 512 : 256
  const blur = high ? 2.6 : 2.0
  const targetOptions = { depthBuffer: true, generateMipmaps: false }
  const shadowTarget = new THREE.WebGLRenderTarget(resolution, resolution, targetOptions)
  const blurTarget = new THREE.WebGLRenderTarget(resolution, resolution, { ...targetOptions, depthBuffer: false })

  const shadowCamera = new THREE.OrthographicCamera(-extent / 2, extent / 2, extent / 2, -extent / 2, 0, reach)
  shadowCamera.up.set(0, 1, 0)
  shadowCamera.position.set(0, 0, 0)
  shadowCamera.lookAt(0, 0, 1)
  shadowCamera.layers.set(SHADOW_LAYER)
  ground.add(shadowCamera)

  const depthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })
  const darkness = { value: 1.0 }
  depthMaterial.onBeforeCompile = shader => {
    shader.uniforms.darkness = darkness
    shader.fragmentShader = 'uniform float darkness;\n' + shader.fragmentShader.replace(
      'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
      'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );'
    )
  }

  // Seen from below, image right is world -x, so mirror u when laying the result on the bench.
  const shadowGeometry = new THREE.PlaneGeometry(extent, extent)
  const uv = shadowGeometry.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowTarget.texture, transparent: true, opacity: high ? 0.92 : 0.85, depthWrite: false, toneMapped: false
  })
  const shadowPlane = new THREE.Mesh(shadowGeometry, shadowMaterial)
  shadowPlane.position.z = 0.002
  shadowPlane.renderOrder = -1
  ground.add(shadowPlane)

  const blurScene = new THREE.Scene()
  const blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quadGeometry = new THREE.PlaneGeometry(2, 2)
  const horizontal = new THREE.ShaderMaterial({ ...HorizontalBlurShader, uniforms: THREE.UniformsUtils.clone(HorizontalBlurShader.uniforms), depthTest: false })
  const vertical = new THREE.ShaderMaterial({ ...VerticalBlurShader, uniforms: THREE.UniformsUtils.clone(VerticalBlurShader.uniforms), depthTest: false })
  const quad = new THREE.Mesh(quadGeometry, horizontal)
  blurScene.add(quad)

  function blurPass(renderer: THREE.WebGLRenderer, amount: number) {
    quad.material = horizontal
    horizontal.uniforms.tDiffuse.value = shadowTarget.texture
    horizontal.uniforms.h.value = amount / 256
    renderer.setRenderTarget(blurTarget)
    renderer.render(blurScene, blurCamera)
    quad.material = vertical
    vertical.uniforms.tDiffuse.value = blurTarget.texture
    vertical.uniforms.v.value = amount / 256
    renderer.setRenderTarget(shadowTarget)
    renderer.render(blurScene, blurCamera)
  }

  const clearColor = new THREE.Color()
  const world = new THREE.Vector3()

  function update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, model: THREE.Object3D) {
    // Keep the bench effects under the unit if the caller moves it sideways.
    model.getWorldPosition(world)
    ground.position.set(world.x, world.y, GROUND_Z)
    ground.updateMatrixWorld(true)

    const target = renderer.getRenderTarget()
    renderer.getClearColor(clearColor)
    const clearAlpha = renderer.getClearAlpha()
    const override = scene.overrideMaterial
    const background = scene.background
    const autoUpdate = renderer.shadowMap.autoUpdate
    const xr = renderer.xr.enabled

    scene.overrideMaterial = depthMaterial
    scene.background = null
    renderer.shadowMap.autoUpdate = false
    renderer.xr.enabled = false
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(shadowTarget)
    renderer.clear()
    renderer.render(scene, shadowCamera)
    scene.overrideMaterial = override

    blurPass(renderer, blur)
    if (high) blurPass(renderer, blur * 0.4)

    scene.background = background
    renderer.shadowMap.autoUpdate = autoUpdate
    renderer.xr.enabled = xr
    renderer.setRenderTarget(target)
    renderer.setClearColor(clearColor, clearAlpha)
  }

  return {
    update,
    groundZ: GROUND_Z,
    dispose() {
      scene.remove(ground, key, key.target, rim, rim.target)
      if (scene.environment === environment.texture) scene.environment = previousEnvironment
      environment.dispose()
      key.shadow.map?.dispose()
      key.dispose()
      rim.dispose()
      shadowTarget.dispose()
      blurTarget.dispose()
      for (const item of [poolTexture, poolMaterial, poolGeometry, depthMaterial, shadowGeometry, shadowMaterial, quadGeometry, horizontal, vertical]) {
        item.dispose()
      }
    }
  }
}
