import './ui/styles.css';
import { loadPortfolioData } from './data/firebaseAdapter';
import { RunnerController } from './engine/runnerController';
import { RunnerHUD } from './ui/runnerHud';

async function bootstrap() {
  const container = document.getElementById('canvas-container');
  const uiRoot = document.getElementById('ui-root');
  if (!container || !uiRoot) return;

  if (document.fonts && document.fonts.ready) {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
  }

  const data = await loadPortfolioData();

  let hud: RunnerHUD | null = null;
  const controller = new RunnerController(container, data, {
    onHudUpdate: (snap) => hud?.update(snap),
    onReadBillboard: (cp) => hud?.showBillboardReader(cp),
    onAchievement: (toast) => hud?.showToast(toast),
  });

  hud = new RunnerHUD(uiRoot, data, controller);

  if (import.meta.hot) {
    import.meta.hot.dispose(() => controller.dispose());
  }
}

void bootstrap();
