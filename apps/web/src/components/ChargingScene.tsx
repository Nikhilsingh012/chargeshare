import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

const STATION_URL = '/models/charging-station-new.glb';

function Model({
  url,
  height,
  position,
  rotation = [0, 0, 0],
}: {
  url: string;
  height: number;
  position: [number, number, number];
  rotation?: [number, number, number];
}) {
  const { scene } = useGLTF(url);
  const model = useMemo(() => {
    const clone = scene.clone(true);
    const bounds = new THREE.Box3().setFromObject(clone);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = height / Math.max(size.y, 0.001);
    clone.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    clone.scale.setScalar(scale);
    clone.traverse((object) => {
      object.visible = true;
      object.frustumCulled = false;
      if ((object as THREE.Mesh).isMesh) {
        const mesh = object as THREE.Mesh;
        mesh.visible = true;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mesh.material = materials.map((material) => {
          const prepared = material.clone();
          prepared.visible = true;
          if ('side' in prepared) prepared.side = THREE.DoubleSide;
          return prepared;
        });
      }
    });
    return clone;
  }, [scene, height]);
  return <primitive object={model} position={position} rotation={rotation} />;
}

function CameraMotion({ progress }: { progress: number }) {
  const { camera } = useThree();
  useFrame(() => {
    const target = new THREE.Vector3(
      THREE.MathUtils.lerp(12, 9, progress),
      THREE.MathUtils.lerp(8, 5.5, progress),
      THREE.MathUtils.lerp(14, 10, progress),
    );
    camera.position.lerp(target, 0.045);
    camera.lookAt(0, THREE.MathUtils.lerp(2.2, 2.8, progress), 0);
  });
  return null;
}

function Scene({ progress, showStation, compact }: { progress: number; showStation: boolean; compact: boolean }) {
  const station = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    if (station.current) station.current.rotation.y = Math.sin(time * 0.16) * 0.08 + progress * 0.18;
  });
  return (
    <>
      <color attach="background" args={['#9FB0A8']} />
      <ambientLight intensity={2} />
      <hemisphereLight args={['#FFFFFF', '#52645C', 2]} />
      <directionalLight position={[8, 14, 8]} intensity={4} />
      <directionalLight position={[-8, 8, 4]} intensity={2} />
      {showStation && (
        <group ref={station}>
          <Suspense fallback={null}>
            <Model url={STATION_URL} height={compact ? 4.4 : 10} position={[0, 0, 0]} rotation={[0, compact ? 0.75 : 0.25, 0]} />
          </Suspense>
        </group>
      )}
      {!compact && <CameraMotion progress={progress} />}
    </>
  );
}

export default function ChargingScene({ progress = 0, showStation = true, compact = false }: { progress?: number; showStation?: boolean; compact?: boolean }) {
  const [webglAvailable, setWebglAvailable] = useState(true);
  useEffect(() => {
    try {
      const testCanvas = document.createElement('canvas');
      setWebglAvailable(Boolean(testCanvas.getContext('webgl2') ?? testCanvas.getContext('webgl')));
    } catch {
      setWebglAvailable(false);
    }
  }, []);
  if (!webglAvailable) {
    return (
      <div className="charging-fallback" aria-label="Electric car at a charging station">
        <div className="fallback-station" />
        <div className="fallback-car"><span /><span /></div>
      </div>
    );
  }
  return (
    <div className="scene-container">
      <Canvas
        dpr={1}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ position: compact ? [14, 11, 16] : [7.2, 4.2, 9.2], fov: compact ? 38 : 34 }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            setWebglAvailable(false);
          });
        }}
      >
        <Scene progress={progress} showStation={showStation} compact={compact} />
        <OrbitControls enablePan={false} enableZoom={compact} enableRotate={true} minDistance={compact ? 18 : 5} maxDistance={compact ? 30 : 12} target={[0, 1, 0]} />
      </Canvas>
    </div>
  );
}

useGLTF.preload(STATION_URL);
