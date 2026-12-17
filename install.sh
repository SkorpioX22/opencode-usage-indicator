#!/usr/bin/env bash

install_usage_indicator() (
    set -euo pipefail
    local raw='https://raw.githubusercontent.com/SkorpioX22/opencode-usage-indicator/main/plugin'
    local files=(index.ts rpc.ts tui.tsx)
    local config="${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}"
    local source='' file plugins target lock stage stamp backup=''

    if command -v cygpath >/dev/null 2>&1; then
        config="$(cygpath -u "$config")"
    fi
    config="$(mkdir -p -- "$config" && cd -- "$config" && pwd -P)"
    plugins="$config/plugins"
    target="$plugins/openrouter-spend"
    lock="$config/.openrouter-spend-install.lock"
    if ! mkdir -- "$lock"; then
        echo "Could not acquire the installer lock at $lock." >&2
        exit 1
    fi
    trap 'rm -rf -- "$lock"' EXIT
    trap 'exit 1' HUP INT TERM
    stage="$(mktemp -d "$lock/stage.XXXXXXXX")"

    if [[ -n "${BASH_SOURCE[0]:-}" && -d "$(dirname -- "${BASH_SOURCE[0]}")/plugin" ]]; then
        source="$(dirname -- "${BASH_SOURCE[0]}")/plugin"
    fi
    for file in "${files[@]}"; do
        if [[ -n "$source" ]]; then
            cp -- "$source/$file" "$stage/$file"
        else
            curl -fsSL --max-time 60 --output "$stage/$file" "$raw/$file"
        fi
        if [[ ! -s "$stage/$file" ]]; then
            echo "The plugin file $file is empty." >&2
            exit 1
        fi
    done

    if [[ -e "$target" || -L "$target" ]]; then
        if [[ ! -d "$target" || -L "$target" ]]; then
            echo "The destination is not a regular directory: $target" >&2
            exit 1
        fi

        local identical=true
        for file in "${files[@]}"; do
            if [[ ! -f "$target/$file" || -L "$target/$file" ]]; then
                identical=false
                break
            fi
        done
        if [[ "$identical" == true ]] && diff -qr -- "$stage" "$target" >/dev/null; then
            echo "The plugin is already up to date at $target."
            echo 'Open OpenCode or run /reload, then select an OpenAI or OpenRouter model.'
            exit 0
        fi

        mkdir -p -- "$config/plugin-backups"
        stamp="$(date -u +%Y%m%dT%H%M%SZ)"
        backup="$config/plugin-backups/openrouter-spend.$stamp.${stage##*.}.bak"
        mv -- "$target" "$backup"
    fi

    if ! { mkdir -p -- "$plugins" && mv -- "$stage" "$target"; }; then
        if [[ -n "$backup" && ! -e "$target" && ! -L "$target" ]]; then
            mv -- "$backup" "$target"
        fi
        exit 1
    fi

    echo "Installed the plugin at $target."
    if [[ -n "$backup" ]]; then
        echo "Backed up the previous plugin to $backup."
    fi
    echo 'Open OpenCode or run /reload, then select an OpenAI or OpenRouter model.'
)

install_usage_indicator
