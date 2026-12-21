# Spikes

Código descartable para medir la arquitectura. Nada de acá se importa desde la app. Los resultados están en `docs/adr`.

Hace falta Google Chrome instalado. Usan un perfil temporal, sin ventana y sin micrófono real.

```sh
pnpm --filter @bassup/spikes build          # compila el detector (nativo y WASM)
pnpm --filter @bassup/spikes worklet 600    # spike 2, segundos
pnpm --filter @bassup/spikes sqlite speed   # spike 3, velocidad con 100.000 eventos
pnpm --filter @bassup/spikes sqlite kill 50 # spike 3, cierres forzados
pnpm --filter @bassup/spikes fake-mic 20    # spike 5, corridas
```
