// Trees that give way (engine/treeFade.tsx): the patch works out how much of a tree is kept once per
// tree, in the vertex shader, from the tree's anchor, and the fragment shader only dithers against
// it. So a tree fades as one object only if every part of it (trunk, limbs, crown) is drawn with a
// patched material and carries the same anchor. These tests fail if a trunk does not fade with its
// crown: a trunk on a material that stays, or with an anchor other than its crown's.
import { describe, expect, test } from 'vitest'
import * as THREE from 'three'
import { FADE_FAR, FADE_NEAR, TREE_ANCHOR, TREE_REACH, fadeTrees, fadesWithTree, treeAnchored, treeFadeUniforms, whiteVertices, type TreeAnchor } from '../../../src/engine/treeFade'
import { plantTrees } from '../../../src/engine/Village'
import { forest } from '../../../src/engine/Site'
import { fixtureParts, type FixtureItem } from '../../../src/engine/Fixtures'
import { buildWith, fadesAsTree, NEW_BUILDERS } from '../../../src/features/studio/catalog/builders'
import type { SiteScene } from '../../../src/engine/siteScene'

function compile(m: THREE.Material) {
  const sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms
  m.onBeforeCompile(sh, {} as THREE.WebGLRenderer)
  return sh
}

describe('the shader patch', () => {
  test('the vertex shader works out the fade from the tree anchor, the fragment shader only dithers against it, patched once', () => {
    const m = fadeTrees(fadeTrees(new THREE.MeshStandardMaterial()))
    expect(fadesWithTree(m)).toBe(true)
    const sh = compile(m)
    expect(sh.uniforms.uTreeFade).toBe(treeFadeUniforms.uTreeFade)
    expect(sh.uniforms.uTreeHouse).toBe(treeFadeUniforms.uTreeHouse)
    expect(sh.vertexShader.match(/attribute vec4 treeAnchor;/g)).toHaveLength(1)
    expect(sh.vertexShader.match(/attribute float treeReach;/g)).toHaveLength(1)
    expect(sh.vertexShader).toContain('modelMatrix * vec4(treeAnchor.xyz, 1.0)')
    expect(sh.vertexShader).toContain('vTreeKeep = treeKeep();')
    expect(sh.fragmentShader.match(/uniform vec4 uTreeFade;/g)).toHaveLength(1)
    expect(sh.fragmentShader).toContain('vTreeKeep < treeDither(gl_FragCoord.xy)) discard')
    // nothing in the fragment shader's fade depends on where the fragment is, so a trunk and its
    // crown (the same anchor) are kept or dropped alike
    const fade = sh.fragmentShader.slice(sh.fragmentShader.indexOf('uniform vec4 uTreeFade;'), sh.fragmentShader.indexOf('discard;'))
    expect(fade).not.toMatch(/vViewPosition|vWorldPosition|treeAnchor|treeReach/)
    // the rest of both shaders is three's own
    expect(sh.vertexShader).toContain('#include <project_vertex>')
    expect(sh.fragmentShader).toContain('#include <dithering_fragment>')
  })

  test('a copy of a patched material is patched once as well', () => {
    const a = fadeTrees(new THREE.MeshStandardMaterial())
    const b = a.clone()
    b.onBeforeCompile = a.onBeforeCompile
    fadeTrees(b)
    const sh = compile(b)
    expect(sh.fragmentShader.match(/uniform vec4 uTreeFade;/g)).toHaveLength(1)
    expect(sh.vertexShader.match(/attribute vec4 treeAnchor;/g)).toHaveLength(1)
  })

  test('its program is kept apart from an unpatched material, and the fade is off until the studio turns it on', () => {
    const plain = new THREE.MeshStandardMaterial()
    const m = fadeTrees(new THREE.MeshStandardMaterial())
    expect(m.customProgramCacheKey()).not.toBe(plain.customProgramCacheKey())
    expect(treeFadeUniforms.uTreeFade.value.toArray()).toEqual([FADE_NEAR, FADE_FAR, 0, 0])
    expect(treeFadeUniforms.uTreeHouse.value.w).toBe(0)
  })

  test('an instanced copy carries one anchor per instance and leaves the shared geometry alone', () => {
    const g = whiteVertices(new THREE.CylinderGeometry(1, 1, 1, 6))
    expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count)
    const anchors: TreeAnchor[] = [[1, 2, 3, 7, 2.5], [4, 5, 6, -1, 1]]
    const c = treeAnchored(g, anchors)
    expect(g.getAttribute(TREE_ANCHOR)).toBeUndefined()
    const a = c.getAttribute(TREE_ANCHOR) as THREE.InstancedBufferAttribute
    const r = c.getAttribute(TREE_REACH) as THREE.InstancedBufferAttribute
    expect(a.isInstancedBufferAttribute && r.isInstancedBufferAttribute).toBe(true)
    expect(Array.from(a.array)).toEqual([1, 2, 3, 7, 4, 5, 6, -1])
    expect(Array.from(r.array)).toEqual([2.5, 1])
  })
})

const key = (a: TreeAnchor | undefined) => (a ? a.map(v => v.toFixed(4)).join(',') : 'none')

describe('every part of a tree carries the same anchor', () => {
  test('the village: trunks and crowns of the data trees and of the scattered trees', () => {
    const sq = (x: number, y: number, r: number): [number, number][] => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]
    const s = {
      buildings: [], roads: [],
      village: { settlement: {
        buildings: [],
        areas: [{ kind: 'olive', polygon: sq(60, 0, 15) }, { kind: 'wood', polygon: sq(-60, 0, 15) }],
        trees: [
          { at: [10, 5], height: 9, form: 'broadleaf' }, { at: [-12, 3], height: 7, crown: 5, form: 'olive' },
          { at: [4, -15], height: 14, form: 'pine' }, { at: [0, 20], height: 10, form: 'palm' }, { at: [-6, -20], height: 12, form: 'cypress' },
        ],
      } },
    } as unknown as SiteScene
    const t = plantTrees(s, () => 2, [0, 0])
    const crowns = new Set([...t.crowns, ...t.scatterNear].map(i => key(i.a)))
    expect(t.trunks.length).toBeGreaterThan(10)
    for (const trunk of t.trunks) {
      // the trunk's anchor is its own foot, and a crown carries the very same one
      expect(trunk.a).toBeDefined()
      const p = new THREE.Vector3().setFromMatrixPosition(trunk.m)
      expect(trunk.a!.slice(0, 3)).toEqual([p.x, p.y, p.z])
      expect(trunk.a![3]).toBeGreaterThan(0)
      expect(trunk.a![4]).toBeGreaterThan(0)
      expect(crowns.has(key(trunk.a))).toBe(true)
    }
    for (const i of [...t.crowns, ...t.scatterNear, ...t.scatter, ...t.cypress]) expect(i.a?.[3]).toBeGreaterThan(0)
  })

  test('the site: trunk, limbs and lobes of a tree; a bush never fades', () => {
    const trees: SiteScene['trees'] = [
      { at: [3, 4], bush: false, conifer: false, height: 8, crown: 6 },
      { at: [-5, 2], bush: false, conifer: true, height: 11, crown: 4 },
      { at: [0, -6], bush: true, conifer: false, height: 1.5, crown: 2 },
    ]
    const f = forest(trees, () => 1)
    const parts = [...f.lobes.flat(), ...f.cones, ...f.wood]
    // three trees, three anchors, each the tree's foot, height and crown radius (a bush: never)
    expect(new Set(parts.map(i => key(i.a)))).toEqual(new Set([key([3, 1, -4, 8, 3]), key([-5, 1, -2, 11, 2]), key([0, 1, 6, -1, 1])]))
    // the trunks and limbs carry their tree's anchor like its crown
    expect(new Set(f.wood.map(i => key(i.a)))).toEqual(new Set([key([3, 1, -4, 8, 3]), key([-5, 1, -2, 11, 2])]))
    // the wood is coloured per instance, so it shares the crowns' program (white vertex colours)
    for (const w of f.wood) expect(w.c).toBeDefined()
  })

  const item = (type: string, size: [number, number], height: number): FixtureItem => ({
    id: `t-${type}`, floor: 'plan 1', type, name: type, room: '', at: [0, 0], size, rotation_deg: 0, height, elevation: 0, furniture: true, status: 'new',
  })

  test.each([
    ['träd-litet', [2.5, 2.5], 4],
    ['träd-stort', [5, 5], 8],
    ['lovtrad-oppet', [5.5, 5.5], 7],
  ] as const)('the garden tree %s: trunk and crown fade, with one anchor at its foot', (type, size, h) => {
    const parts = fixtureParts(item(type, [...size], h))
    const mats = parts.map(p => p.mat)
    // a trunk of its own and a crown; no part on a material that stays (such as 'bark')
    expect(mats).toContain('trunk')
    expect(mats.some(m => m.startsWith('canopy:'))).toBe(true)
    expect(mats.filter(m => !fadesAsTree(m))).toEqual([])
    const anchors = new Set<string>()
    for (const p of parts) {
      const a = p.geo.getAttribute(TREE_ANCHOR), r = p.geo.getAttribute(TREE_REACH)
      expect(a, p.mat).toBeDefined()
      expect(r, p.mat).toBeDefined()
      expect(a.count).toBe(p.geo.getAttribute('position').count)
      for (let i = 0; i < a.count; i++) anchors.add(key([a.getX(i), a.getY(i), a.getZ(i), a.getW(i), r.getX(i)]))
    }
    expect([...anchors]).toHaveLength(1)
    const [x, y, z, top, reach] = [...anchors][0].split(',').map(Number)
    expect([x, y, z]).toEqual([0, 0, 0])
    expect(top).toBeGreaterThan(h * 0.8)
    expect(reach).toBeGreaterThan(size[0] * 0.3)
    expect(reach).toBeLessThan(size[0] * 0.6)
  })

  test('the catalogue tree builder uses only parts that fade together, the potted plant none', () => {
    const lov = buildWith(NEW_BUILDERS['lovtrad-oppet'].build, { w: 5.5, d: 5.5, h: 7, seed: 3 } as never).meshes.map(m => m.mat)
    expect(lov.length).toBeGreaterThan(1)
    expect(lov.filter(m => !fadesAsTree(m))).toEqual([])
    const pot = buildWith(NEW_BUILDERS['kruka-terrakotta'].build, { w: 0.7, d: 0.7, h: 1.1, seed: 3 } as never).meshes.map(m => m.mat)
    expect(pot.length).toBeGreaterThan(0)
    expect(pot.filter(fadesAsTree)).toEqual([])
  })
})
