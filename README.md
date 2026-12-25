# Bassup

Práctica de bajo, y de guitarra en beta, con las manos libres: escucha lo que tocás, lo verifica y avanza sola. En desarrollo.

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

Cada cambio en `main` publica la web y el [instalador de Windows](https://bassup.pages.dev/desktop/Bassup-setup.exe). La web queda publicada en unos minutos y el escritorio un poco después ([ADR 0035](docs/adr/0035-publicar-mas-rapido.md)). El instalador se firma con una clave que el dueño del repo crea una vez con `pnpm desktop:key` ([ADR 0023](docs/adr/0023-actualizacion-del-escritorio.md)).

Renovate propone las actualizaciones de dependencias. Usa `renovate.json` y necesita que se instale [su app](https://github.com/apps/renovate) en el repo.

La [filosofía](docs/filosofia.md) dice hacia dónde va y la [hoja de ruta](docs/hoja-de-ruta.md), qué falta. La consigna está en [SPEC.md](SPEC.md) y las decisiones en [docs/adr](docs/adr).
