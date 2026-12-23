# Bassup

Práctica de bajo eléctrico manos libres: escucha lo que tocás, lo verifica y avanza sola. En desarrollo.

## Requisitos

Node 24, pnpm 12, Rust (rustup) y Git LFS. En Windows, además, las Build Tools de C++ de Visual Studio.

## Empezar

```sh
pnpm install
pnpm e2e:install
pnpm check
pnpm dev
```

## Versiones

Cada cambio en `main` publica la web y el [instalador de Windows](https://bassup.pages.dev/desktop/Bassup-setup.exe). Para que la app de escritorio se pueda actualizar con un botón, el dueño del repo corre una vez `pnpm desktop:key` ([ADR 0023](docs/adr/0023-actualizacion-del-escritorio.md)).

`release-please` arma el changelog y la versión a partir de los commits, y publica el instalador de Windows. Está apagado hasta que el dueño del repo:

1. Active **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**.
2. Cree la variable de Actions `RELEASES` con el valor `true`.

Renovate propone las actualizaciones de dependencias. Usa `renovate.json` y necesita que se instale [su app](https://github.com/apps/renovate) en el repo.

La [filosofía](docs/filosofia.md) dice hacia dónde va y la [hoja de ruta](docs/hoja-de-ruta.md), qué falta. La consigna está en [SPEC.md](SPEC.md) y las decisiones en [docs/adr](docs/adr).
