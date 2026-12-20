import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DATA, META } from './assets_data.js';

function toBuf(b64) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

export async function loadAll() {
  const loader = new GLTFLoader();
  const parse = (k) => new Promise((res, rej) => loader.parse(toBuf(DATA[k]), '', res, rej));
  const [scene, guard, booth, sedan, suv, hatch, van, pickup] = await Promise.all(
    ['scene', 'guard', 'booth', 'car_sedan', 'car_suv', 'car_hatch', 'car_van', 'car_pickup'].map(parse));
  return {
    scene: scene.scene,
    guard: guard.scene,
    booth: booth.scene,
    cars: { sedan: sedan.scene, suv: suv.scene, hatch: hatch.scene, van: van.scene, pickup: pickup.scene },
    meta: META,
  };
}
