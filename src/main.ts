import theme from './config/theme.json';

const app = document.getElementById('app');
if (app) {
  app.style.background = theme.light.canvasBg;
}
