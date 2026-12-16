# Shared home-manager config — imported by flake.nix, parameterized by username.
# Paths are relative to this file (modules/), so dotfiles are at ../home/.
username: { config, pkgs, lib, ... }: {
  home.stateVersion = "24.11";
  home.username = username;
  home.packages = with pkgs; [
    # User-level packages go here (not system-wide)
  ];

  xdg.configFile = {
    "espanso/match/base.yml".source = ../home/espanso/match/base.yml;
    "espanso/config/default.yml".source = ../home/espanso/config/default.yml;

    "yazi/yazi.toml".source = ../home/yazi/yazi.toml;
    "yazi/theme.toml".source = ../home/yazi/theme.toml;

    "btop/btop.conf".source = ../home/btop/btop.conf;

    "kitty/kitty.conf".source = ../home/kitty/kitty.conf;

    "lazygit/config.yml".source = ../home/lazygit/config.yml;
    "jj/config.toml".source = ../home/jj/config.toml;

    "zellij/config.kdl".source = ../home/zellij/config.kdl;
    "zellij/layouts/blog.kdl".source = ../home/zellij/layouts/blog.kdl;
    "zellij/open_blog" = {
      source = ../home/zellij/open_blog;
      executable = true;
    };

    "ghostty/config".source = ../home/ghostty/config;

    "rex/init.lua".source = ../home/rex/init.lua;

    "fish/config.fish".source = ../home/fish/config.fish;

    "wezterm/wezterm.lua".source = ../home/wezterm/wezterm.lua;

    "karabiner/karabiner.json".source = ../home/karabiner/karabiner.json;

    "cmux/cmux.json".source = ../home/cmux/cmux.json;

    "git/ignore".text = ''
      .pi-subagents/*
      .playwright-mcp/
    '';
  };

  home.file = {
    ".zshrc".source = ../home/zsh/.zshrc;
    "Library/Application Support/lazygit/config.yml".source = ../home/lazygit/config.yml;
  };

  programs.brave = {
    enable = true;
    extensions = [
      { id = "amddgdnlkmohapieeekfknakgdnpbleb"; }  # xTab
      { id = "nngceckbapebfimnlniiiahkandclblb"; }  # Bitwarden
      { id = "nffaoalbilbmmfgbnbgppjihopabppdk"; }  # Video Speed Controller
    ];
  };

  programs.mise = {
    enable = true;
    globalConfig = {
      tools = {
        node = "24.16.0";
        # Pinned — bump here to update; don't run `pi update self`.
        "npm:@earendil-works/pi-coding-agent" = "1.4.0";
        "npm:@anthropic-ai/claude-code" = "2.1.351";
        python = "3.12";
      };
    };
  };

  # Auto-install mise tools after config change
  home.activation.installMiseTools = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    # The mise npm shim calls bare `mise reshim` after global installs; mise
    # isn't on PATH during activation, so expose it explicitly and skip the
    # in-shim reshim (we reshim deterministically below instead).
    export PATH="${pkgs.mise}/bin:$PATH"
    export MISE_SKIP_RESHIM=1
    run ${pkgs.mise}/bin/mise install
    run ${pkgs.mise}/bin/mise reshim
  '';

  # Keep corepack pnpm/pnpx shims available for every mise-installed Node.
  home.activation.enableCorepackPnpmForMiseNodes = lib.hm.dag.entryAfter [ "installMiseTools" ] ''
    for node_dir in "$HOME/.local/share/mise/installs/node"/*; do
      if [ -d "$node_dir" ] && [ ! -L "$node_dir" ] && [ -f "$node_dir/lib/node_modules/corepack/dist/pnpm.js" ]; then
        run ln -sf ../lib/node_modules/corepack/dist/pnpm.js "$node_dir/bin/pnpm"
        run ln -sf ../lib/node_modules/corepack/dist/pnpx.js "$node_dir/bin/pnpx"
      fi
    done
    run ${pkgs.mise}/bin/mise reshim node
  '';

  # bob's nvim proxy is a copy of the bob binary and a symlink won't work, so
  # recopy brew's bob, which has no /nix/store library paths for GC to delete.
  home.activation.installBobNvim = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    if [ -x /opt/homebrew/bin/bob ]; then
      run env HOME=${config.home.homeDirectory} /opt/homebrew/bin/bob install 0.11.3 || true
      proxy=${config.home.homeDirectory}/.local/share/bob/nvim-bin/nvim
      run mkdir -p "$(dirname "$proxy")"
      run rm -f "$proxy"
      run cp "$(readlink -f /opt/homebrew/bin/bob)" "$proxy"
      run chmod 755 "$proxy"
    fi
  '';

  # Register Rectangle as a login item on macOS startup
  home.activation.registerRectangleLoginItem = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    if [ -d "/Applications/Rectangle.app" ]; then
      /usr/bin/osascript -e 'tell application "System Events" to get name of every login item' 2>/dev/null | grep -q "Rectangle" || \
      /usr/bin/osascript -e 'tell application "System Events" to make login item at end with properties {path:"/Applications/Rectangle.app", hidden:false}' >/dev/null 2>&1 || true
    fi
  '';

  # Register Tinycast as a login item on macOS startup (and remove Raycast)
  home.activation.registerTinycastLoginItem = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    if [ -d "/Applications/Tinycast.app" ]; then
      /usr/bin/osascript -e 'tell application "System Events" to get name of every login item' 2>/dev/null | grep -q "Tinycast" || \
      /usr/bin/osascript -e 'tell application "System Events" to make login item at end with properties {path:"/Applications/Tinycast.app", hidden:false}' >/dev/null 2>&1 || true
    fi
    /usr/bin/osascript -e 'tell application "System Events" to delete (every login item whose name is "Raycast")' >/dev/null 2>&1 || true
  '';

  # Dotfile-driven Snippets, Notes, and Extensions directories for Tinycast
  # Note: The parent directories must be real directories (not symlinks),
  # because Swift's FileManager.contentsOfDirectory fails with ENOTDIR on symlinked folders.
  home.activation.setupTinycast = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    APP_DIR="$HOME/Library/Application Support/com.abueammar.tinycast"
    mkdir -p "$APP_DIR"

    # Extensions
    EXT_DIR="$APP_DIR/extensions"
    if [ -L "$EXT_DIR" ]; then
      run rm -f "$EXT_DIR"
    fi
    mkdir -p "$EXT_DIR"
    if [ -d "$HOME/dotfiles/nix-darwin/.config/nix-darwin/home/tinycast/extensions" ]; then
      for item in "$HOME/dotfiles/nix-darwin/.config/nix-darwin/home/tinycast/extensions/"*; do
        if [ -d "$item" ]; then
          run ln -sfn "$item" "$EXT_DIR/$(basename "$item")"
        fi
      done
    fi

    # Notes
    NOTES_DIR="$APP_DIR/Notes"
    if [ -L "$NOTES_DIR" ]; then
      run rm -f "$NOTES_DIR"
    fi
    mkdir -p "$NOTES_DIR"
    if [ -d "$HOME/dotfiles/nix-darwin/.config/nix-darwin/home/tinycast/notes" ]; then
      for item in "$HOME/dotfiles/nix-darwin/.config/nix-darwin/home/tinycast/notes/"*; do
        if [ -f "$item" ] && [ "$(basename "$item")" != ".gitkeep" ]; then
          run ln -sfn "$item" "$NOTES_DIR/$(basename "$item")"
        fi
      done
    fi

    # Auto-restart Tinycast if running so new extensions and configs reload
    if pgrep -x "Tinycast" >/dev/null 2>&1; then
      pkill -x "Tinycast" 2>/dev/null || true
      sleep 1
      open -a "/Applications/Tinycast.app" 2>/dev/null || true
    fi
  '';

  home.activation.setupEspanso = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    MATCH_DIR="$HOME/.config/espanso/match"
    mkdir -p "$MATCH_DIR"
    for item in "$HOME/.work-contexts/espanso/"*.yml; do
      if [ -f "$item" ]; then
        run ln -sfn "$item" "$MATCH_DIR/work-$(basename "$item")"
      fi
    done
  '';

  launchd.agents.espanso-restart = {
    enable = true;
    config = {
      ProgramArguments = [ "/opt/homebrew/bin/espanso" "restart" ];
      StartInterval = 7200;
      StandardErrorPath = "/tmp/espanso-restart.log";
      StandardOutPath = "/tmp/espanso-restart.log";
    };
  };

  launchd.agents.handy = {
    enable = true;
    config = {
      ProgramArguments = [ "/usr/bin/open" "-a" "/Applications/Handy.app" ];
      RunAtLoad = true;
    };
  };
}
