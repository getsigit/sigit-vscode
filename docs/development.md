# Development

This project uses [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm run watch       # esbuild in watch mode
# Press F5 to launch the Extension Development Host
```

Other scripts:

```bash
pnpm run compile     # tsc --noEmit type check
pnpm run lint        # eslint
pnpm run build       # production bundle (esbuild)
pnpm run test:smoke  # ACP round-trip against a mock agent
pnpm run package     # vsce package (.vsix)
```
