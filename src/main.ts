import { AppController } from './app/AppController.ts';

async function bootstrap(): Promise<void> {
  const gameRoot = document.getElementById('game-root');
  const uiRoot = document.getElementById('ui-root');
  if (!gameRoot || !uiRoot) {
    throw new Error('Missing #game-root or #ui-root container in index.html');
  }

  // Wait briefly for Rubik.ttf so UI/HUD layout measures with final font metrics
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => window.setTimeout(resolve, 500)),
    ]);
  }

  const app = new AppController(gameRoot, uiRoot);
  await app.init();

  window.addEventListener('beforeunload', () => {
    app.dispose();
  });
}

void bootstrap();
