const THREE = require('three');
const { GLTFLoader } = require('three/examples/jsm/loaders/GLTFLoader');
const { DRACOLoader } = require('three/examples/jsm/loaders/DRACOLoader');

const loader1 = new GLTFLoader();
const loader2 = new GLTFLoader();
const draco = new DRACOLoader();

async function main() {
  const paths = [
    'C:/Users/nikhi/new_energy_vehicle_charging_station_-.glb',
    'C:/Users/nikhi/ev_charging_model.glb'
  ];
  
  for (let i = 0; i < paths.length; i++) {
    console.log('\n=== MODEL ' + (i+1) + ' ===');
    try {
      const gltf = await (i === 0 ? loader1 : loader2).loadAsync(paths[i]);
      const scene = gltf.scene;
      
      const meshes: any[] = [];
      function traverse(obj) {
        if (obj.isMesh) {
          meshes.push(obj);
        }
        obj.children.forEach(child => traverse(child));
      }
      traverse(scene);
      
      console.log('Total meshes:', meshes.length);
      for (let j = 0; j < Math.min(meshes.length, 20); j++) {
        const m = meshes[j];
        const mat = m.material;
        console.log(`  ${j+1}. ${m.name}`);
        console.log(`     type=${mat.type} color=${JSON.stringify(mat.color?.toJSON())} metalness=${mat.metalness?.toFixed(3)} roughness=${mat.roughness?.toFixed(3)}`);
        console.log(`     pos=[${m.position.x.toFixed(3)}, ${m.position.y.toFixed(3)}, ${m.position.z.toFixed(3)}]`);
        if (m.animations && m.animations.length > 0) {
          console.log(`     anims=${m.animations.map((a: any) => a.name).join(', ')}`);
        }
        const box = new THREE.Box3().setFromObject(m);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        console.log(`     bbox=[${size.x.toFixed(3)}, ${size.y.toFixed(3)}, ${size.z.toFixed(3)}] center=[${center.x.toFixed(3)}, ${center.y.toFixed(3)}, ${center.z.toFixed(3)}]`);
      }
      if (meshes.length > 20) console.log(`  ... and ${meshes.length - 20} more`);
      console.log('Root children:', scene.children.length);
    } catch (e: any) {
      console.log('ERROR model ' + (i+1) + ':', e.message);
      console.log('  stack:', e.stack?.split('\n').slice(0,3).join('\n'));
    }
  }
}

main();