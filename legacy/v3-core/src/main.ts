import { SurveyModel } from './core/model.ts';
import { createCamera } from './app/camera.ts';
import { DEFAULT_HEIGHT_PRESETS } from './ui/panel.ts';

export function bootApp() {
  const model = new SurveyModel();
  const camera = createCamera();
  return { model, camera, presets: DEFAULT_HEIGHT_PRESETS };
}

if (typeof window !== 'undefined') {
  (window as any).__laserSurvey = bootApp();
}
