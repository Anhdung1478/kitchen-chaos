import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import type { Mesh } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { CHEF_COLORS, MAP_COLORS } from "../ui/theme";

function SpinningBox() {
  const meshRef = useRef<Mesh>(null);
  const geometry = useMemo(() => new RoundedBoxGeometry(1.4, 1.4, 1.4, 6, 0.25), []);

  useFrame((_state, delta) => {
    const mesh = meshRef.current;
    if (mesh) {
      mesh.rotation.y += delta * 0.6;
    }
  });

  return (
    <mesh ref={meshRef} geometry={geometry} castShadow rotation={[0.35, 0.6, 0]}>
      <meshStandardMaterial color={CHEF_COLORS.tomato} roughness={0.6} />
    </mesh>
  );
}

/** Milestone 1 scene: one lit, rounded box on a floor, proving the 3D pipeline works. */
export function HelloScene() {
  return (
    <Canvas shadows="percentage" camera={{ position: [3, 3, 4], fov: 45 }}>
      <color attach="background" args={["#FFF8EC"]} />
      <hemisphereLight args={["#ffffff", "#d8c3a5", 0.8]} />
      <directionalLight position={[4, 6, 3]} intensity={2} castShadow />
      <SpinningBox />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.1, 0]} receiveShadow>
        <planeGeometry args={[10, 10]} />
        <meshStandardMaterial color={MAP_COLORS.floor} roughness={0.9} />
      </mesh>
    </Canvas>
  );
}
