-- Rex config — mirrors the Ghostty config in ../ghostty/config
-- Reload with: rex config reload

-- Local overrides, like Ghostty's config-file = ?~/.config/ghostty/config.local
local local_config = os.getenv("HOME") .. "/.config/rex/config.local.lua"
local f = io.open(local_config, "r")
if f ~= nil then
  f:close()
  require("config.local")
end

-- keybind = cmd+shift+r = rename session
rex.bind("cmd+shift+r", "session.rename")

-- cmd+n = new session (not a new window)
rex.unbind("cmd+n")
rex.bind("cmd+n", "session.new")

-- keybind = cmd+p = command palette
rex.bind("cmd+p", "client.palette.toggle")

-- Ghostty's super+a=unbind: Rex has no default cmd+a binding, so no unbind needed.

-- keybind = super+d=new_split:right
rex.bind("cmd+d", "pane.split", { direction = "right" })

-- keybind = super+opt+left=previous_tab
-- keybind = super+opt+right=next_tab
rex.bind("cmd+opt+left", "client.tab.previous")
rex.bind("cmd+opt+right", "client.tab.next")

-- shift+opt+arrow = move between panes in the current tab
for _, direction in ipairs({ "left", "right", "up", "down" }) do
  rex.bind("shift+opt+" .. direction, "pane.focus", { direction = direction })
end

-- keybind = opt+left=unbind, opt+right=unbind
-- Rex sends unbound keys (like opt+arrows) to the shell by default, so no unbind needed.

-- Not ported from Ghostty:
--   ctrl+l=clear_screen and ctrl+c=text:\x15\x03 — Rex sends keys straight
--   through to the shell by default, so ^L clears and ^C interrupts as usual.
--   super+z=text:\x1b[122;9u — Rex can't send raw text from a keybinding.
--   Font (Iosevka 9), option-as-alt, background, and window styling are set
--   in the Rex app's settings, not the config file.

local function find_float_layer(view, bid, prefix, label)
  local by_label
  for _, window in ipairs(view.windows or {}) do
    for _, layer in ipairs(window.layers or {}) do
      if layer.kind ~= "tiled" then
        for _, block in ipairs(layer.blocks or {}) do
          if block.block_id == bid and (block.label or ""):sub(1, #prefix) == prefix then
            return layer
          end
          if block.label == label then
            by_label = layer
          end
        end
      end
    end
  end
  return by_label
end

local function ensure_float_layer(sid, view, bid, cwd, spec)
  local label = spec.prefix .. cwd
  local layer = find_float_layer(view, bid, spec.prefix, label)
  if layer then
    return layer.layer_id, layer.state, false
  end
  local created = rex.call("session.new_layer", {
    session_id = sid,
    window_id = view.active_window_id,
    bounds = { 0.1, 0.1, 0.8, 0.8 },
    focus = true,
    layout = {
      block = {
        flavor = "com.superlogical.terminal.shell",
        label = label,
        options = { command = spec.command, cwd = cwd },
      },
    },
  })
  return created.layer_id, "normal", true
end

local function minimize_other_floats(sid, view, keep_layer_id)
  for _, window in ipairs(view.windows or {}) do
    if window.window_id == view.active_window_id then
      for _, layer in ipairs(window.layers or {}) do
        if layer.kind ~= "tiled" and layer.layer_id ~= keep_layer_id and layer.state ~= "minimized" then
          rex.call("session.set_layer_state", {
            session_id = sid,
            layer_id = layer.layer_id,
            state = "minimized",
          })
        end
      end
    end
  end
end

local function float_toggle_action(spec)
  rex.action({
    name = spec.name,
    title = spec.title,
    run = function(ctx)
      local sid = ctx.session_id
      local bid = ctx.block_id

      local process = rex.call("block.method", {
        session_id = sid,
        block_id = bid,
        method = "process",
        args = {},
      })
      local cwd = process.foreground and process.foreground.cwd or os.getenv("HOME")

      local view = rex.call("session.view", { session_id = sid })
      local layer_id, state, created = ensure_float_layer(sid, view, bid, cwd, spec)
      if created or state == "minimized" then
        minimize_other_floats(sid, view, layer_id)
      end
      if created then
        return
      end

      if state == "minimized" then
        rex.call("session.set_layer_state", {
          session_id = sid,
          layer_id = layer_id,
          state = "normal",
          focus = true,
        })
      else
        rex.call("session.set_layer_state", {
          session_id = sid,
          layer_id = layer_id,
          state = "minimized",
        })
      end
    end,
  })
end

float_toggle_action({
  name = "lazygit_float",
  title = "Toggle floating lazygit",
  prefix = "lazygit ",
  command = { "fish", "-ic", "lazygit" },
})
rex.bind("cmd+opt+l", "lazygit_float")

float_toggle_action({
  name = "hunk_float",
  title = "Toggle floating hunk diff of working tree vs main",
  prefix = "hunk ",
  command = { "fish", "-ic", "hdw; or read -n1 -P 'hunk failed. Press any key to close.'" },
})
rex.bind("cmd+opt+;", "hunk_float")

rex.action({
  name = "nvim_tab",
  title = "Open nvim in a new tab",
  run = function(ctx)
    local process = rex.call("block.method", {
      session_id = ctx.session_id,
      block_id = ctx.block_id,
      method = "process",
      args = {},
    })
    local cwd = process.foreground and process.foreground.cwd or os.getenv("HOME")
    rex.call("session.new_window", {
      session_id = ctx.session_id,
      window_label = "nvim",
      layout = {
        block = {
          flavor = "com.superlogical.terminal.shell",
          label = "nvim",
          options = { command = { "fish", "-ic", "nvim" }, cwd = cwd },
        },
      },
    })
  end,
})
rex.bind("cmd+opt+.", "nvim_tab")

rex.action({
  name = "run_float",
  title = "Run a command in a floating pane",
  args = { command = "string", cwd = "string?" },
  run = function(ctx, args)
    rex.call("session.new_layer", {
      session_id = ctx.session_id,
      bounds = { 0.1, 0.1, 0.8, 0.8 },
      focus = true,
      layout = {
        block = {
          flavor = "com.superlogical.terminal.shell",
          label = "run " .. args.command,
          options = {
            command = { "fish", "-ic", args.command .. "\nexec fish -i" },
            cwd = args.cwd or os.getenv("HOME"),
          },
        },
      },
    })
  end,
})

local function first_value(answer)
  if type(answer) == "string" then
    return answer
  end
  if type(answer) ~= "table" or answer.cancelled then
    return nil
  end
  if answer.text then
    return answer.text
  end
  if answer.ids then
    return answer.ids[1]
  end
  return answer[1]
end

local function pick_repo()
  local listed = rex.exec({
    "sh",
    "-c",
    'for d in "$HOME"/Code/*/; do [ -d "$d.git" ] && basename "$d"; done',
  })
  local items = {}
  for name in listed.stdout:gmatch("[^\n]+") do
    items[#items + 1] = { id = name, title = name }
  end
  return first_value(rex.ui.pick({ title = "Repo", items = items }))
end

rex.action({
  name = "worktree_session",
  title = "New session: new worktree",
  run = function()
    local repo = pick_repo()
    if not repo then
      return
    end

    local branch = first_value(rex.ui.input({ title = "Worktree name" }))
    if not branch or branch == "" then
      return
    end

    local cwd = os.getenv("HOME") .. "/Code/" .. repo
    rex.call("session.create", {
      label = branch,
      initial_windows = {
        {
          layout = {
            block = {
              flavor = "com.superlogical.terminal.shell",
              options = {
                command = { "fish", "-ic", 'wt switch -c $argv[1]; exec fish -i', branch },
                cwd = cwd,
              },
            },
          },
        },
      },
    })
  end,
})
rex.bind("cmd+shift+n", "worktree_session")

rex.action({
  name = "ticket_session",
  title = "New session: execute ticket in a worktree",
  run = function()
    local repo = pick_repo()
    if not repo then
      return
    end

    local ref = first_value(rex.ui.input({ title = "Linear ticket ID, URL, or branch" }))
    if not ref or ref == "" then
      return
    end

    local home = os.getenv("HOME")
    rex.call("session.create", {
      label = ref:match("[A-Za-z]+%-%d+") or ref,
      initial_windows = {
        {
          layout = {
            block = {
              flavor = "com.superlogical.terminal.shell",
              options = {
                command = { "fish", "-ic", 'ticket-session $argv[1] $argv[2]; exec fish -i', home .. "/Code/" .. repo, ref },
                cwd = home .. "/Code/" .. repo,
              },
            },
          },
        },
      },
    })
  end,
})
rex.bind("cmd+l", "ticket_session")

rex.action({
  name = "babysit_pr",
  title = "Babysit the PR link on the clipboard",
  run = function()
    local clip = rex.exec({ "pbpaste" }).stdout or ""
    local ref = clip:match("https://github%.com/[^/%s]+/[^/%s]+/pull/%d+")
    local repo = ref and ref:match("github%.com/[^/]+/([^/]+)/pull/")
    if not ref then
      rex.exec({
        "osascript",
        "-e",
        'display notification "Copy a GitHub PR link first" with title "Babysit"',
      })
      return
    end

    local home = os.getenv("HOME")
    local cwd = home .. "/Code/" .. repo
    if rex.exec({ "test", "-d", cwd .. "/.git" }).code ~= 0 then
      rex.exec({
        "osascript",
        "-e",
        'display notification "No local clone at ~/Code/' .. repo .. '" with title "Babysit"',
      })
      return
    end
    local label = ref:match("/pull/(%d+)")
    label = label and (repo .. "#" .. label) or ref
    local layout = {
      block = {
        flavor = "com.superlogical.terminal.shell",
        label = label,
        options = {
          command = { "fish", "-ic", 'babysit-pr $argv[1] $argv[2]; exec fish -i', cwd, ref },
          cwd = cwd,
        },
      },
    }

    local session_id
    for _, session in ipairs(rex.call("session.list").sessions or {}) do
      if session.label == "Babysitters" then
        session_id = session.session_id
      end
    end

    if session_id then
      rex.call("session.new_window", { session_id = session_id, window_label = label, layout = layout })
    else
      rex.call("session.create", {
        label = "Babysitters",
        initial_windows = { { window_label = label, layout = layout } },
      })
    end
  end,
})
rex.bind("cmd+b", "babysit_pr")
