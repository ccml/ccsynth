/**
 * Babylon.js 9 déclare ses modules "sans effet de bord" : les imports nus
 * (import '...SceneComponent') sont éliminés par le bundler. On enregistre
 * donc explicitement les extensions utilisées par la scène.
 */
import { RegisterRay } from '@babylonjs/core/Culling/ray.pure';
import { EffectLayer } from '@babylonjs/core/Layers/effectLayer';
import { RegisterEffectLayerSceneComponent } from '@babylonjs/core/Layers/effectLayerSceneComponent.pure';
import { RegisterGlowLayer } from '@babylonjs/core/Layers/glowLayer.pure';

let registered = false;

export function registerBabylonExtensions(): void {
  if (registered) {
    return;
  }
  registered = true;
  RegisterRay(); // picking (scene.pick)
  RegisterEffectLayerSceneComponent(EffectLayer);
  RegisterGlowLayer();
}
