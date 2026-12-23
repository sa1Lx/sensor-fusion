// The pair of floodlights. Shadows sharpen where an object touches the ground
// and soften with distance, as they do under a real lamp.

import * as THREE from 'three'
import { BLUE, YELLOW, type Quality } from './palette.ts'

/** Near over far of every lamp's shadow camera. The shader below relies on it. */
const RATIO = 0.05

// Percentage closer soft shadows in the slot of three's unfiltered shadow type.
// `shadowRadius` carries the lamp radius over the width of the shadow camera at its near plane.
let patched = false
function patchShadows() {
  if (patched) return
  patched = true
  // The published build of three has no comments in its shaders, so match the code itself.
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
  const from = chunk.search(/#else[^\n]*\n\s*float getShadow\(/)
  const to = from + chunk.slice(from).search(/#endif\s*#if NUM_SUN_LIGHT_SHADOWS > 0/)
  if (from < 0 || to < from) { console.warn('Soft shadows need an update for this version of three.'); return }
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, from) + /* glsl */`#else
		vec2 lampDisk( int i, int n, float phi ) {
			float r = sqrt( ( float( i ) + 0.5 ) / float( n ) );
			float a = float( i ) * 2.399963229728653 + phi;
			return vec2( cos( a ), sin( a ) ) * r;
		}
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			shadowCoord.xyz /= shadowCoord.w;
			shadowCoord.z += shadowBias;
			if ( shadowCoord.x < 0.0 || shadowCoord.x > 1.0 || shadowCoord.y < 0.0 || shadowCoord.y > 1.0 || shadowCoord.z > 1.0 ) return 1.0;
			float phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.28318530718;
			float here = 1.0 - shadowCoord.z * ${(1 - RATIO).toFixed(4)};
			float search = max( shadowRadius * ( 1.0 - here ) * 0.16, 2.0 / shadowMapSize.x );
			float found = 0.0, total = 0.0;
			for ( int i = 0; i < 12; i ++ ) {
				// The first sample looks straight up the ray, so that a thin blocker cannot slip between the others.
				float depth = textureLod( shadowMap, shadowCoord.xy + ( i == 0 ? vec2( 0.0 ) : lampDisk( i, 12, phi ) * search ), 0.0 ).r;
				if ( depth < shadowCoord.z ) { total += 1.0 - depth * ${(1 - RATIO).toFixed(4)}; found += 1.0; }
			}
			if ( found < 0.5 ) return 1.0;
			float width = clamp( shadowRadius * ( total / found - here ), 0.75 / shadowMapSize.x, search * 1.6 );
			float lit = 0.0;
			for ( int i = 0; i < 20; i ++ ) {
				lit += step( shadowCoord.z, textureLod( shadowMap, shadowCoord.xy + lampDisk( i, 20, phi + 1.7 ) * width, 0.0 ).r );
			}
			lit /= 20.0;
			// Close to the ground the scattered samples fall within one or two texels and show as speckle. An even filter takes over there.
			float narrow = 1.0 - smoothstep( 1.2, 3.0, width * shadowMapSize.x );
			if ( narrow > 0.0 ) {
				vec2 at = shadowCoord.xy * shadowMapSize, f = fract( at ) - 0.5;
				mat3x2 w = mat3x2( 0.5 * ( 0.5 - f ) * ( 0.5 - f ), 0.75 - f * f, 0.5 * ( 0.5 + f ) * ( 0.5 + f ) );
				float even = 0.0;
				for ( int y = 0; y < 3; y ++ ) for ( int x = 0; x < 3; x ++ ) {
					even += w[ x ].x * w[ y ].y * step( shadowCoord.z, texelFetch( shadowMap, clamp( ivec2( at ) + ivec2( x - 1, y - 1 ), ivec2( 0 ), ivec2( shadowMapSize ) - 1 ), 0 ).r );
				}
				lit = mix( lit, even, narrow );
			}
			return mix( 1.0, lit, shadowIntensity );
		}
	` + chunk.slice(to)
}

/** Beam cross-section: an even middle, a soft shoulder and the faint rings of a lens. */
function lens() {
  const size = 256, canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1, r = Math.hypot(dx, dy)
    const edge = Math.min(1, Math.max(0, (1 - r) / 0.62))
    const value = edge * edge * (3 - 2 * edge) * (1 + 0.035 * Math.sin(r * 46) * (1 - r)) * (0.86 + 0.14 * (1 - r))
    const i = (y * size + x) * 4
    image.data[i] = image.data[i + 1] = image.data[i + 2] = Math.min(255, value * 255)
    image.data[i + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  return texture
}

export interface LampPose {
  /** Degrees around z from the target. 0 looks along +x, 90 along +y. */
  azimuth: number
  /** Degrees above the ground. Lower means longer shadows. */
  elevation: number
  /** Metres from the target. */
  distance: number
  /** Brightness at the target, where 1 is the usual level. 0 switches the lamp off. */
  level: number
}

export class Lamp {
  readonly light: THREE.SpotLight
  readonly pose: LampPose
  readonly target = new THREE.Vector3()

  constructor(colour: THREE.Color, pose: LampPose, quality: Quality, cookie: THREE.Texture, options: LampOptions) {
    this.pose = { ...pose }
    this.light = new THREE.SpotLight(colour.clone(), 1, 0, THREE.MathUtils.degToRad(options.beam ?? 27), 1, 2)
    this.light.map = cookie
    this.light.castShadow = true
    const size = options.shadow ?? (quality === 'high' ? 2048 : 1024)
    this.light.shadow.mapSize.set(size, size)
    this.light.shadow.normalBias = options.normalBias ?? 0.02
    this.light.shadow.bias = options.bias ?? -0.0006
    this.radius = options.radius ?? 0.3
    this.soft = quality === 'high'
    this.reach = options.reach ?? 1.9
    this.aim()
  }
  private radius: number
  private soft: boolean
  private reach: number

  /** Applies the pose. Call it after changing `pose` or `target`. */
  aim() {
    const { azimuth, elevation, distance, level } = this.pose
    const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation)
    this.light.position.set(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)).multiplyScalar(distance).add(this.target)
    this.light.target.position.copy(this.target)
    this.light.target.updateMatrixWorld()
    this.light.intensity = Math.max(0, level) * distance * distance * 3
    // A dark lamp stays in the scene. Taking it out would change the number of lights, and every material would compile again.
    this.light.shadow.autoUpdate = level > 0.002
    const camera = this.light.shadow.camera
    const far = distance * this.reach
    if (Math.abs(camera.far - far) > 0.01) { camera.far = far; camera.near = far * RATIO; camera.updateProjectionMatrix() }
    this.light.shadow.radius = this.soft ? this.radius / (2 * camera.near * Math.tan(this.light.angle)) : 2.5
  }
}

export interface LampOptions {
  /** Half angle of the beam in degrees. */
  beam?: number
  /** Lamp radius in metres. Larger is softer. */
  radius?: number
  shadow?: number
  normalBias?: number
  bias?: number
  /** Far limit of the shadow camera as a multiple of the lamp distance. */
  reach?: number
}

export interface Lamps {
  group: THREE.Group
  /** The IMU lamp, on the left of the picture. */
  blue: Lamp
  /** The wheel speed lamp, on the right of the picture. */
  yellow: Lamp
  aim(): void
  dispose(): void
}

/** Two lamps placed for a camera that looks along +y: blue from the left, yellow from the right. */
export function createLamps(quality: Quality, blue: Partial<LampPose> = {}, yellow: Partial<LampPose> = {}, options: LampOptions = {}): Lamps {
  if (quality === 'high') patchShadows()
  const cookie = lens()
  const group = new THREE.Group()
  const pair = {
    blue: new Lamp(BLUE, { azimuth: -145, elevation: 30, distance: 14, level: 1, ...blue }, quality, cookie, options),
    yellow: new Lamp(YELLOW, { azimuth: -35, elevation: 30, distance: 14, level: 1, ...yellow }, quality, cookie, options)
  }
  group.add(pair.blue.light, pair.blue.light.target, pair.yellow.light, pair.yellow.light.target)
  return {
    group, ...pair,
    aim() { pair.blue.aim(); pair.yellow.aim() },
    dispose() { cookie.dispose(); pair.blue.light.dispose(); pair.yellow.light.dispose() }
  }
}

/** Shadow type that goes with the lamps. */
export const shadowType = (quality: Quality) => quality === 'high' ? THREE.BasicShadowMap : THREE.PCFShadowMap
