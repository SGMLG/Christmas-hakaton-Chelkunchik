# Щелкунчик: Снежный Рубеж — Итоговый файл проекта и ссылок

## 1. Ссылки на ключевые материалы проекта (локальные файлы)

### Чистые функциональные карты (9×5, 16:9)
- Акт I («Ночь у камина»): `references/map_and_ui/03_map_act1_hearth.jpg`
- Акт II («Окно в Караганду»): `references/map_and_ui/04_map_act2_window.jpg`
- Акт III («Осада Мышиного Короля»): `references/map_and_ui/05_map_act3_siege.jpg`
- Выживание («Сияние»): `references/map_and_ui/06_map_survival.jpg`
- Спецификация и чек-лист: `references/map_and_ui/MAP_DESIGN_SPEC.md`, `references/ASSET_CHECKLIST.md`

### 3D-сцены Tripo Studio (`v3.5-20261108`, PBR `.glb`, ~90k–100k полигонов)
- Акт I: `references/scenes/map_act1_hearth.glb` (`89 464` треугольников, `3.46 MB`, task `01a24b02-f89c-7932-8ba6-e03fb8fa6ac9`, model `01a24b04-011c-7ad8-9823-dc1671ac1bf4`)
- Акт II: `references/scenes/map_act2_window.glb` (`92 934` треугольников, `3.62 MB`, task `01a24b05-78c6-7b81-8510-b228f08a11df`, model `01a24b06-7997-7307-bcb8-4b59493daeb2`)
- Акт III: `references/scenes/map_act3_siege.glb` (`88 630` треугольников, `3.51 MB`, task `01a24b06-fa95-706d-8ae7-5477403a9e5e`, model `01a24b13-21f6-73a5-a6ce-07c31e274fb9`)
- Выживание: `references/scenes/map_survival.glb` (`86 800` треугольников, `3.10 MB`, task `01a24b13-c322-7b3d-8f00-6b22f6a964b9`, model `01a24b14-bac6-75c9-8093-c44e0f3b47a7`)

### Ключевые файлы игры (`src/`)
- Конфигурация уровней 9×5: `src/config/levelConfigs.ts`
- Симуляция сетки снега и тепла: `src/sim/SnowGridSim.ts`
- 3D-диорамы 4 актов (каминная пасхалка, Ёлка за 9-м столбцом, встроенные решётки): `src/render/KaragandaDiorama3D.ts`
- Рендер сетки и камеры: `src/render/BoardSceneView.ts`, `src/render/BoardRaycaster.ts`, `src/render/AssetVault.ts`
- Контроллер (включая `?mapPreview=1..4`) и UI: `src/app/AppController.ts`, `src/ui/DomShell.ts`, `src/ui/uiShell.css`
- GitHub Pages CI/CD: `.github/workflows/deploy.yml`

---

## 2. Деплой в GitHub и GitHub Pages

- **Репозиторий GitHub:** https://github.com/SGMLG/Christmas-hakaton-Chelkunchik
- **GitHub Pages (игра):** https://sgmlg.github.io/Christmas-hakaton-Chelkunchik/ *(публикуется автоматически через `.github/workflows/deploy.yml` после пуша в `main`)*
