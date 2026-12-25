<p align="center">
  <img src="media/icon.png" alt="siGit Code" width="96">
</p>

<h1 align="center">siGit Code for VS Code</h1>

<p align="center"><strong>The coding agent that runs where your code lives.</strong></p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=getsigit.sigit-code"><img src="https://vsmarketplacebadges.dev/version-short/getsigit.sigit-code.svg" alt="VS Code Marketplace"></a>
  <a href="https://open-vsx.org/extension/getsigit/sigit-code"><img src="https://img.shields.io/open-vsx/v/getsigit/sigit-code?style=flat-square&labelColor=17211D&color=235843" alt="Open VSX"></a>
  <a href="https://github.com/getsigit/sigit-vscode/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/getsigit/sigit-vscode/ci.yml?style=flat-square&labelColor=17211D&label=ci" alt="CI"></a>
  <a href="https://sigitcode.com/"><img src="https://img.shields.io/badge/sigitcode.com-235843?style=flat-square&labelColor=17211D" alt="Website"></a>
  <a href="https://github.com/getsigit/sigit-vscode/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-235843?style=flat-square&labelColor=17211D" alt="License"></a>
</p>

This extension puts a chat view for [siGit Code](https://github.com/getsigit/sigit) in VS Code. It starts the `sigit` agent over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). By default the model runs on your device, works offline and needs no API key, so your prompts and code stay on your machine. You can also add other ACP agents. The hosted, paid side is [siGit Code Cloud](https://code.sigit.si).

## Install

1. Install the `sigit` agent and check that `sigit` runs in your terminal. For example, `npm install -g @getsigit/sigit`. Other ways are in the [install guide](https://github.com/getsigit/sigit/blob/main/docs/install.md).
2. Install the extension from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=getsigit.sigit-code) or [Open VSX](https://open-vsx.org/extension/getsigit/sigit-code). It needs VS Code 1.90 or later.

## Use it

Click the **siGit Code** icon in the Activity Bar, type a prompt and press **Enter**. The agent works in your workspace folder and streams its reply. Commands are listed in [usage](docs/usage.md).

## Docs

[Usage](docs/usage.md), [configuration](docs/configuration.md), [development](docs/development.md), [releasing](docs/releasing.md). The index is [docs/README.md](docs/README.md).

## Contributing

Issues and pull requests are welcome. Open one against `development`.

## License

[MIT](./LICENSE)

## Copyright

© 2026 siGit Code & Deploy.
