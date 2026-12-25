/** Native landscapes for Roar scenes. @module roar-engine/landscape */
import type { Scene3D } from './world3d/Scene3D';
import type { DirectionalLight, Mesh, Points } from './engine3d/scene';
import { TerrainField, type TerrainOptions } from './landscape/terrain';
import { plant, type VegetationOptions } from './landscape/vegetation';
import { Climate, waveHeight, type Weather } from './landscape/climate';
import { LandscapeDetail, type LandscapeQuality } from './landscape/quality';
export { TerrainField, LandscapeDetail, Climate, waveHeight };
export type { TerrainOptions, VegetationOptions, Weather, LandscapeQuality };

export interface LandscapeOptions extends TerrainOptions, VegetationOptions {
  waterLevel?: number;
  snowLine?: number;
  weather?: Weather;
  quality?: LandscapeQuality;
}

/** Create once in Scene3D.create(). Call update(dt) from the scene update. */
export async function createLandscape(scene: Scene3D, options: LandscapeOptions = {}) {
  const { waterLevel = 0, snowLine = 9, trees = 480, grass = 30000 } = options;
  if (
    !Number.isInteger(trees) ||
    trees < 0 ||
    trees > 10000 ||
    !Number.isInteger(grass) ||
    grass < 0 ||
    grass > 200000
  )
    throw RangeError('Invalid vegetation budget');
  const climate = new Climate();
  climate.set(options.weather ?? 'clear', 0);
  const quality = new LandscapeDetail(options.quality);
  const field = new TerrainField(options);
  const terrain = field.install(scene, waterLevel, snowLine);
  const sun = await scene.realSky({ time: 'morning', clouds: 0.12, haze: 0.18 });
  scene.skyLight('#dcefff', '#879470', 1.25);
  const light = sun.obj as DirectionalLight,
    daylight = light.intensity;
  const water = await scene.water(field.size, {
    y: waterLevel,
    color: '#126478',
    waves: climate.waves,
    depth: (x, z) => waterLevel - field.heightAt(x, z),
  });
  const { forest, patches, treeCount } = await plant(scene, field, waterLevel, snowLine, options);
  const velocity = { x: 0, y: -19, z: 0 };
  const rain = scene.particles({
    count: 1800,
    size: 0.055,
    area: { x: 32, y: 25, z: 32 },
    centre: { x: 0, y: 0, z: 0 },
    speed: velocity,
    color: '#ccdfe8',
  });
  const animateRain = rain.onUpdate;
  rain.onUpdate = (dt, self) => {
    if (rain.visible) animateRain?.(dt, self);
  };
  let lastSky = -1,
    lastDensity = -1,
    drawnTrees = 0,
    blades = 0;
  const levelAt = (x: number, z: number) => waterLevel + waveHeight(x, z, scene.game.time, climate.waves);
  function update(dt: number) {
    climate.advance(dt);
    quality.sample(dt);
    const density = quality.density;
    const camera = scene.camera;
    const sky = scene.world.sky;
    const key =
      Math.round(climate.clouds * 12) * 256 +
      Math.round(climate.haze * 12) * 16 +
      Math.round(climate.storm * 12);
    if (sky) {
      sky.clouds = climate.clouds;
      sky.haze = climate.haze;
      sky.storm = climate.storm;
      if (key !== lastSky) sky.version++;
      lastSky = key;
    }
    if (sky) sky.wind = climate.wind;
    light.intensity = daylight * (1 - climate.storm * 0.78);
    // Preserve horizontal visibility when the camera moves up for a map view.
    const altitude = Math.max(0, camera.y - waterLevel - 5);
    const far = field.size * climate.visibility;
    if (!scene.world.fog) scene.fog('#b7cbd5');
    const fog = scene.world.fog!;
    fog.near = altitude + far * 0.19;
    fog.far = altitude + far;
    const shade = 1 - climate.storm * 0.74;
    fog.color[0] = 0.47 * shade;
    fog.color[1] = 0.6 * shade;
    fog.color[2] = 0.665 * shade;
    const waterMaterial = (water.obj as Mesh).material;
    waterMaterial.waves = climate.waves;
    rain.visible = climate.rain > 0.01;
    if (rain.visible) {
      rain.moveTo(camera.x, camera.y, camera.z);
      velocity.x = -climate.wind * 1.5;
      (rain.obj as Points).material.opacity = 0.74 * climate.rain;
    }
    if (lastDensity !== density) {
      drawnTrees = Math.ceil(treeCount * density);
      for (const mesh of forest) mesh.count = drawnTrees;
      lastDensity = density;
    }
    for (let i = 1; i < forest.length; i++) forest[i].material.sway = climate.wind * 0.065;
    blades = 0;
    const range = field.size * (0.19 + 0.29 * density);
    for (const { x, z, mesh, capacity } of patches) {
      const distance = Math.hypot(x - camera.x, z - camera.z);
      const fraction = Math.max(0, Math.min(1, (range - distance) / (field.size * 0.14)));
      mesh.count = Math.ceil(capacity * density * fraction);
      mesh.visible = mesh.count > 0;
      mesh.material.sway = 0.22 * climate.wind;
      blades += mesh.count;
    }
  }
  update(0);
  return {
    terrain,
    water,
    field,
    climate,
    quality,
    update,
    waterAt: levelAt,
    depthAt: (x: number, z: number) => Math.max(0, levelAt(x, z) - field.heightAt(x, z)),
    get trees() {
      return drawnTrees;
    },
    get blades() {
      return blades;
    },
  };
}
export type Landscape = Awaited<ReturnType<typeof createLandscape>>;
export * from './landscape/district';
export {treeSites} from './landscape/vegetation';
