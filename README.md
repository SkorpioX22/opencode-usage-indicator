# OpenCode Usage Indicator

The `openrouter-spend` plugin adds a usage indicator to OpenCode's home and prompt footers. The display follows the selected model:

- **OpenAI (`openai`):** `5H: 76% (2h 15m) | WK: 54% (3d 4h)` shows the percentage of ChatGPT quota **remaining** and the reset countdown for each window, when available.
- **OpenRouter (`openrouter`):** `wk $8.42/$10.00` shows this week's spend for the configured key and its limit, when available. The text uses the warning color at 80% of a positive limit and the error color at 100%.

The footer adds nothing for other providers.

## Quick install

Use OpenCode **V2** (`opencode --version`). This plugin targets the V2 plugin API and was checked against **v2.5.1**.

**Windows PowerShell**

```powershell
irm https://raw.githubusercontent.com/SkorpioX22/opencode-usage-indicator/main/install.ps1 | iex
```

**Bash (macOS or Linux; requires `curl`)**

```bash
curl -fsSL https://raw.githubusercontent.com/SkorpioX22/opencode-usage-indicator/main/install.sh | bash
```

Open OpenCode or run `/reload` in an existing TUI, then use `/models` to select an OpenAI or OpenRouter model. No `opencode.jsonc` edit, `opencode plugin add`, or dependency installation is required for the local plugin.

## Connect a provider

- **OpenAI:** Run `opencode auth login openai` or use `/connect`. Choose the ChatGPT/Codex OAuth method and make that account active. An OpenAI API-key login does not provide ChatGPT quota.
- **OpenRouter:** Run `opencode auth login openrouter` or use `/connect` to connect your model provider, or use `OPENROUTER_API_KEY` for environment-based authentication. For the indicator, make `OPENROUTER_API_KEY` available to the terminal process that launches OpenCode. The indicator can also use a pre-existing legacy `auth.json` with an `openrouter` key entry. A fresh V2 login stores the key in SQLite, which this plugin does not read, so a login alone may leave the footer blank.

## Manual install and configuration

Clone this repository:

```bash
git clone https://github.com/SkorpioX22/opencode-usage-indicator.git
```

Copy `index.ts`, `rpc.ts`, and `tui.tsx` from the clone's `plugin/` folder into `<config>/plugins/openrouter-spend/`. If that folder already exists, move it out of `plugins/` first to keep a backup. You can also run `bash install.sh` or `.\install.ps1` from the clone to use the local files with automatic backup.

`<config>` is the OpenCode configuration directory. Set `OPENCODE_CONFIG_DIR` to override it, or set `XDG_CONFIG_HOME` to use its `opencode` subdirectory. The default is `~/.config/opencode` (`%USERPROFILE%\.config\opencode` on Windows). Use the same environment when launching OpenCode.

```text
<config>/
└── plugins/
    └── openrouter-spend/
        ├── index.ts
        ├── rpc.ts
        └── tui.tsx
```

OpenCode [discovers global local plugins](https://opencode.ai/docs/plugins/#discover) and [uses these filenames](https://opencode.ai/docs/build/plugins/#load) to find the server, RPC and TUI parts. The local loader supplies the runtime modules (`@opencode/plugin`, `@opencode/plugin/rpc`, `@opencode/plugin/tui`, and `solid-js`).

## How it works

- The server resolves the active OpenAI OAuth connection through OpenCode and reads the ChatGPT usage endpoint. It caches the result for 55 seconds per connection. The RPC sends the formatted reading to the TUI without sending the OAuth credential.
- The TUI reads `OPENROUTER_API_KEY` first, then the legacy `~/.local/share/opencode/auth.json` (or `$XDG_DATA_HOME/opencode/auth.json`). It queries OpenRouter's key endpoint and prefers a weekly budget; it falls back to the key's weekly usage and shows the key's reported limit if supplied. Without a limit, it can show spend alone.
- The footer refreshes the selected provider every 60 seconds. OpenRouter also refreshes after a successful session turn.

## Troubleshooting

- **Nothing appears:** Check the selected model's provider ID and make sure the three files are directly inside the plugin directory shown above. Run `/reload`. For OpenAI, verify the active connection is OAuth. For OpenRouter, verify the key is available in the TUI process; after changing its environment, start a new TUI from that shell.
- **The footer shows `n/a`:** The request failed or the provider did not return the required usage data. Check network access and the active account or key. Individual ChatGPT windows can be unavailable independently.
- **A previous version still loads:** Keep backups outside `plugins/`. Check for a second copy under a project's `.opencode/plugins/` or an old explicit `plugins` entry.

## Update, uninstall, or restore

Rerun the installer to update. Identical files are left in place. A different existing plugin folder is moved to `<config>/plugin-backups/openrouter-spend.<UTC timestamp>.<unique suffix>.bak` before the replacement goes live. The installer prints the exact backup path.

To uninstall, remove or move `<config>/plugins/openrouter-spend/` and run `/reload`. To restore, move the current folder out of `plugins/`, then move the chosen `.bak` folder back to `<config>/plugins/openrouter-spend/` and run `/reload`.

## Credits and license

SkorpioX22 publishes the original `openrouter-spend` plugin for OpenCode. This project is licensed under the [MIT License](LICENSE).
