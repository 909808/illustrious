#!/usr/bin/env bash
# Install (or symlink) Spearhead and Para-RAID into an Obsidian vault.
#
#   ./install.sh ~/Vaults/MyVault            # symlink — edits here go live
#   ./install.sh ~/Vaults/MyVault --copy     # copy — for a real install
#   ./install.sh ~/Vaults/MyVault --theme    # just the theme
#   ./install.sh ~/Vaults/MyVault --plugin   # just the plugin
#
# Symlinking is the one to use while iterating: change a file in this repo,
# then run "Reload app without saving" in Obsidian and it is already there.

set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VAULT="${1:-}"
MODE="link"
WHAT="both"

if [[ -z "$VAULT" ]]; then
	echo "usage: ./install.sh /path/to/vault [--copy|--link] [--theme|--plugin]" >&2
	exit 1
fi
shift

for arg in "$@"; do
	case "$arg" in
		--copy) MODE="copy" ;;
		--link) MODE="link" ;;
		--theme) WHAT="theme" ;;
		--plugin) WHAT="plugin" ;;
		*) echo "unknown option: $arg" >&2; exit 1 ;;
	esac
done

if [[ ! -d "$VAULT/.obsidian" ]]; then
	echo "error: $VAULT does not look like a vault (no .obsidian directory)." >&2
	echo "Open it in Obsidian once, then try again." >&2
	exit 1
fi

# $1 source dir, $2 destination dir
place() {
	local src="$1" dest="$2"
	mkdir -p "$(dirname "$dest")"
	# Replace whatever is there — including a stale symlink, which -d alone
	# would report as a directory.
	if [[ -L "$dest" || -e "$dest" ]]; then
		rm -rf "$dest"
	fi
	if [[ "$MODE" == "link" ]]; then
		ln -s "$src" "$dest"
		echo "  linked  $dest -> $src"
	else
		cp -R "$src" "$dest"
		echo "  copied  $dest"
	fi
}

echo "Installing into $VAULT ($MODE)"

if [[ "$WHAT" == "both" || "$WHAT" == "theme" ]]; then
	place "$REPO/theme" "$VAULT/.obsidian/themes/Spearhead"
fi

if [[ "$WHAT" == "both" || "$WHAT" == "plugin" ]]; then
	place "$REPO/plugin" "$VAULT/.obsidian/plugins/para-raid"
fi

cat <<'DONE'

Done. In Obsidian:
  Settings -> Appearance -> Themes            -> Spearhead
  Settings -> Community plugins               -> enable Para-RAID
  (if the plugin is not listed, toggle Restricted Mode off, then Reload plugins)

Editing files in this repo after a --link install? Ctrl/Cmd+P -> "Reload app
without saving" picks up both the CSS and the plugin.
DONE
