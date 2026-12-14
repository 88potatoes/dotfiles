# Fish config — a port of ../zsh/.zshrc for trying fish alongside zsh.
# Linked to ~/.config/fish/config.fish by home-manager. Machine-local extras
# go in ~/.config/fish/local.fish (not tracked).

# ── Secrets (sh-syntax file shared with zsh) ───────────────────────────
if test -f ~/.env_secrets
    for line in (env -i HOME=$HOME /bin/sh -c 'set -a; . "$HOME/.env_secrets" >/dev/null 2>&1; env')
        set -l kv (string split -m 1 = -- $line)
        contains -- $kv[1] PATH PWD OLDPWD SHLVL _ HOME; or set -gx $kv[1] $kv[2]
    end
end

# ── Environment ────────────────────────────────────────────────────────
if set -q SSH_CONNECTION
    set -gx EDITOR vim
else
    set -gx EDITOR nvim
end

set -gx PNPM_HOME $HOME/Library/pnpm
set -gx BUN_INSTALL $HOME/.bun
set -gx DOCKER_HOST unix://$HOME/.colima/default/docker.sock

# PATH — same order as .zshrc (later lines end up earlier in PATH)
fish_add_path -ga $HOME/.pub-cache/bin
fish_add_path -g /run/current-system/sw/bin
fish_add_path -g $HOME/.npm-global/bin
fish_add_path -g $HOME/.cargo/bin
fish_add_path -g /Applications/Alacritty.app/Contents/MacOS
fish_add_path -g $HOME/dotfiles/scripts
fish_add_path -g $PNPM_HOME/bin $PNPM_HOME
fish_add_path -g $BUN_INSTALL/bin
fish_add_path -g $HOME/.local/share/mise/shims
fish_add_path -g $HOME/.local/share/bob/nvim-bin
fish_add_path -g $HOME/.local/bin

# Rex CLI (nix-darwin's environment setup drops Rex's own PATH entry)
set -l rex_bin $REX_BIN_DIR
if test -z "$rex_bin"
    for d in ~/Library/Application\ Support/com.superlogical.rex/RexServer/Versions/Current/*.app/Contents/MacOS \
             /Applications/Rex*.app/Contents/Helpers/*.rex/Contents/MacOS
        if test -x "$d/rex"
            set rex_bin $d
            break
        end
    end
end
test -n "$rex_bin"; and fish_add_path -g $rex_bin

status is-interactive; or return

# ── Abbreviations (expand as you type) ─────────────────────────────────
abbr -a v nvim
abbr -a vim nvim
abbr -a lg lazygit
abbr -a gs git status
abbr -a gp git push
abbr -a gl git loga
abbr -a gd git diff
abbr -a gdc git diff --cached
abbr -a gcam git commit -a -m
abbr -a gvr gh pr view -w
abbr -a grm git restore --source=main
abbr -a hdh hunk diff HEAD~1
abbr -a taks task
abbr -a wts wt switch
abbr -a wtss wt switch
abbr -a wst wt switch
abbr -a wtsn wt switch -c
abbr -a wtsc wt switch -c
abbr -a wstn wt switch -c
abbr -a wtr wt remove
abbr -a zel zellij -l welcome
abbr -a secret openssl rand -base64 32
abbr -a spt TERM=tmux-256color spotify_player

# ── Functions ──────────────────────────────────────────────────────────
function __default_branch
    git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null; or echo main
end

# diff HEAD against merge-base (three-dot range), e.g. `hdm` or `hdm origin/main`
function hdm
    set -l base (test -n "$argv[1]"; and echo $argv[1]; or __default_branch)
    hunk diff --watch "$base...HEAD"
end

# diff working tree (incl. unstaged) against merge-base
function hdw
    set -l base (test -n "$argv[1]"; and echo $argv[1]; or __default_branch)
    hunk diff --watch (git merge-base $base HEAD)
end

# Copy a file to the clipboard (as a file, for pasting into Finder/apps)
function fcopy
    osascript -e "set the clipboard to (POSIX file \"$(realpath $argv[1])\")"
end

# yazi, cd into its last directory on exit
function y
    set -l tmp (mktemp -t yazi-cwd.XXXXXX)
    yazi $argv --cwd-file=$tmp
    set -l cwd (command cat -- $tmp)
    if test -n "$cwd"; and test "$cwd" != "$PWD"
        builtin cd -- $cwd
    end
    rm -f -- $tmp
end

function cols
    head -n 1 $argv[1] | awk -F, '{for(i=1; i<=NF; i++) print i, $i}'
end

function wtfev
    if test -z "$argv[1]"
        echo "❌ Error: You must provide a branch name! Usage: wtfev <branch-name>"
        return 1
    end
    cd ~/Code/scribe-fe-v2; and git checkout main; and git pull; and wt switch -c $argv[1]
end

# Nix rebuild + restow (same as the zsh version)
function nix-reload
    set -l profile $argv[1]
    test -n "$profile"; or set profile (cat ~/.config/nix-profile 2>/dev/null)
    if test -z "$profile"
        echo 'Error: ~/.config/nix-profile not found. Create it with your profile name (e.g. Mac or WorkMac), or pass one explicitly.' >&2
        return 1
    end
    echo "Rebuilding nix profile: $profile"
    sudo -v
    mkdir -p ~/.config
    echo $profile >~/.config/nix-profile
    if darwin-rebuild switch --flake "$HOME/dotfiles/nix-darwin/.config/nix-darwin#$profile"
        nix-collect-garbage --delete-older-than 14d
        sudo nix-collect-garbage --delete-older-than 14d
    end
    rm -rf ~/.cache/zsh-init ~/.cache/fish-init
    stow -d $HOME/dotfiles local-bin pi
    command -q rex; and rex config reload
end

# ── Tool init ──────────────────────────────────────────────────────────
# Endpoint security makes every process launch slow, so cache each tool's
# init script per binary version (same trick as .zshrc).
set -g FISH_INIT_CACHE ~/.cache/fish-init
function __cached_init --argument-names name
    set -l bin (command -s $name); or return 1
    set -l ver (path basename (path dirname (path dirname (path resolve $bin))))
    set -l file $FISH_INIT_CACHE/$name-$ver.fish
    if not test -s $file
        mkdir -p $FISH_INIT_CACHE
        set -l stale $FISH_INIT_CACHE/$name-*.fish # unmatched glob is fine in `set`
        rm -f -- $stale
        $argv[2..] >$file.tmp; and mv -f $file.tmp $file; or begin
            rm -f $file.tmp
            return 1
        end
    end
    source $file
end

set -g fish_greeting
__cached_init fzf fzf --fish
__cached_init zoxide zoxide init fish
__cached_init mise mise activate fish
__cached_init wt wt config shell init fish
__cached_init starship starship init fish --print-full-init

if test -f ~/.config/fish/local.fish
    source ~/.config/fish/local.fish
end
