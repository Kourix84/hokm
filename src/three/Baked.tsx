import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BufferAttribute, Color, Matrix4, type BufferGeometry, type Group, type Mesh, type MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wake } from './pump';

type Parts = { metal: BufferGeometry | null; plain: BufferGeometry | null };

/**
 * Furniture is built from many small shapes that never move. This melts them into two,
 * one shiny and one matt, with the colours stored in the corners: two draws instead of twenty.
 * Shapes with a texture stay as they are.
 */
export function Baked({ children, shadows, matte }: { children: ReactNode; shadows: boolean; matte: boolean }) {
  const source = useRef<Group>(null);
  const [parts, setParts] = useState<Parts | null>(null);
  useLayoutEffect(() => {
    const root = source.current;
    if (!root) return;
    root.updateWorldMatrix(true, true);
    const home = new Matrix4().copy(root.matrixWorld).invert();
    const bins: Record<keyof Parts, BufferGeometry[]> = { metal: [], plain: [] };
    root.traverse((o) => {
      const mesh = o as Mesh<BufferGeometry, MeshStandardMaterial>;
      if (!mesh.isMesh || mesh.material.map) return;
      const m = mesh.material;
      const copy = mesh.geometry.clone();
      const g = copy.index ? copy.toNonIndexed() : copy;
      g.applyMatrix4(new Matrix4().multiplyMatrices(home, mesh.matrixWorld));
      if (m.flatShading) g.computeVertexNormals();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      const n = g.getAttribute('position').count;
      const c = new Float32Array(n * 3);
      const { r, g: green, b } = new Color(m.color);
      for (let i = 0; i < n; i++) c.set([r, green, b], i * 3);
      g.setAttribute('color', new BufferAttribute(c, 3));
      bins[m.metalness > 0.5 ? 'metal' : 'plain'].push(g);
      mesh.visible = false;
    });
    const melt = (list: BufferGeometry[]) => (list.length ? (mergeGeometries(list) as BufferGeometry | null) : null);
    const next = { metal: melt(bins.metal), plain: melt(bins.plain) };
    [...bins.metal, ...bins.plain].forEach((g) => g.dispose());
    setParts(next);
    wake(300);
    return () => {
      next.metal?.dispose();
      next.plain?.dispose();
    };
  }, []);
  const colour = useMemo(() => new Color(matte ? MATTE : 1, matte ? MATTE : 1, matte ? MATTE : 1), [matte]);
  return (
    <>
      <group ref={source}>{children}</group>
      {parts?.metal && (
        <mesh geometry={parts.metal} castShadow={shadows}>
          <meshStandardMaterial vertexColors metalness={0.82} roughness={0.27} emissive="#efb94e" emissiveIntensity={0.14} />
        </mesh>
      )}
      {parts?.plain && (
        <mesh geometry={parts.plain} castShadow={shadows} receiveShadow={shadows}>
          {matte ? <meshLambertMaterial key="l" vertexColors color={colour} /> : <meshStandardMaterial key="s" vertexColors roughness={0.6} side={2} />}
        </mesh>
      )}
    </>
  );
}

/** Matt materials ignore the reflected light of the room; this makes up for it. */
export const MATTE = 1.12;
