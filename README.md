# CRIMSON LOTUS

A third-person 3D beat 'em up set in a rain-soaked night market. Choose Mai Shiranui, Kage, or the Shadow Empress, fight through five waves of the Shadow Syndicate, and defeat the syndicate's final blade.

**Run:** serve the repository root over HTTP (for example `python3 -m http.server 3000`) and open `index.html`. Touch controls appear automatically on coarse pointers.

**Controls:** `WASD` move · `J` light attack · `K` heavy attack · `Space` dodge (invulnerable) · `Q` special at 100 SP · `L` guard · `Shift` run · `Esc`/pause button to pause.

**Roster:** each fighter has unique health, speed, power, meter gain, combo timing and a themed special move. Mai uses her 53 motion-captured clips; Kage and the Shadow Empress use bespoke procedural move sets authored on their own skeletons — separate light chains, heavies, finishers and specials, so they do not share a move set.

**Attribution:** “Mai Shiranui - KOF All Stars” by **yASIN**, “Animated Female Fighter 3D Model – Rigged & Game” by **Maryapro**, and “2B IK rigged” by **kishiman**, all licensed **CC BY**. The models were converted to metallic-roughness and integrated for real-time play; Kage and the Shadow Empress use custom procedural animation. Attribution is also shown on the title screen, help panel, and credits.

**Graphics:** open **GRAPHICS** from the title or pause screen to customize quality, render resolution, effects and textures. Quality sets world detail and crowd/lighting budgets; resolution is **AUTO** (adaptive, capped per tier) or a fixed **50–150%** pixel ratio; effects controls shadows, bloom, point lights and particles; textures controls anisotropic filtering and mipmaps. Changes apply live, persist in `localStorage` (`crimson-lotus-graphics-v1`), and **RESET DEFAULTS** restores AUTO. URL overrides: `?quality=low|medium|high`, `?effects=low|medium|high`, `?textures=low|medium|high`, `?res=50..150|auto`.

**Performance:** the game picks a quality tier automatically — `low` on software rasterizers, `medium` on coarse/mobile pointers, `high` on desktop GPUs — and steps down if the frame rate stays low. Override it with `?quality=low|medium|high`; add `?fixed=1` to disable adaptive resolution and tier changes while profiling. The renderer uses static batching, instanced lanterns/crowd, batched glow and steam sprites, throttled 1024px shadows, and a capped pixel budget.

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Remixed using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/vitorjktd-coder/Gru)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/vitorjktd-coder/Gru)

- 🎮 [Open the project](https://go.ondev.store/vitorjktd-coder/Gru).
- ✨ [Remix this project](https://go.ondev.store/vitorjktd-coder/Gru?remix=1).
- 💻 [Explore the source](https://github.com/vitorjktd-coder/Gru).
- 🛠️ [Check build runs](https://github.com/vitorjktd-coder/Gru/actions).
- 🐛 [Report an issue](https://github.com/vitorjktd-coder/Gru/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/vitorjktd-coder).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
- 🧬 [Explore the remix source](https://github.com/vitorjktd-coder/Gru).
<!-- omgithub:readme:end -->
