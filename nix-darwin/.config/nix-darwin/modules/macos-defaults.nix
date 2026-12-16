# macOS system defaults module
{ ... }: {
  system.defaults = {
    dock = {
      autohide = true;
      autohide-delay = 0.0;
      autohide-time-modifier = 0.3;
      minimize-to-application = true;
      show-recents = false;
      static-only = true;
    };

    finder = {
      AppleShowAllExtensions = true;
      AppleShowAllFiles = false;
      ShowPathbar = true;
      ShowStatusBar = true;
      FXPreferredViewStyle = "Nlsv";
    };

    NSGlobalDomain = {
      AppleShowAllExtensions = true;
      AppleShowScrollBars = "Always";
      NSAutomaticCapitalizationEnabled = false;
      NSAutomaticDashSubstitutionEnabled = false;
      NSAutomaticPeriodSubstitutionEnabled = false;
      NSAutomaticQuoteSubstitutionEnabled = false;
      NSAutomaticSpellingCorrectionEnabled = false;
      NSNavPanelExpandedStateForSaveMode = true;
      NSNavPanelExpandedStateForSaveMode2 = true;
    };

    trackpad = {
      Clicking = true;
      TrackpadThreeFingerDrag = true;
    };

    CustomUserPreferences = {
      "com.apple.symbolichotkeys" = {
        AppleSymbolicHotKeys = {
          "64" = {
            enabled = false;
          };
        };
      };
      "com.cmuxterm.app" = {
        browserDisabledOverride = 1;
      };
      "com.knollsoft.Rectangle" = {
        launchOnLogin = true;
      };
      "com.superlogical.rex" = {
        "rex.client.remoteControl" = true;
      };
      "com.google.Chrome" = {
        GenAILocalFoundationalModelSettings = 1;
      };
      "com.abueammar.tinycast" = {
        searchScopes = [
          "/Applications"
          "/Applications/Utilities"
          "/System/Applications"
          "/System/Applications/Utilities"
          "/System/Library/CoreServices/Applications"
          "/System/Volumes/Preboot/Cryptexes/App/System/Applications"
          "/System/Library/CoreServices/Finder.app"
          "~/Applications"
          "/Applications/Nix Apps"
        ];
        showInMenuBar = 1;
        extensionsEnabled = 1;
        snippetsEnabled = 1;
        calendarMenuBarDisplay = 0;
        "hotkey.togglePalette" = "{\"combo\":{\"_0\":{\"carbonModifiers\":256,\"carbonKeyCode\":49}}}";
        "hotkey.command:clipboard-history" = "{\"combo\":{\"_0\":{\"carbonKeyCode\":9,\"carbonModifiers\":768}}}";
        "hotkey.extensionCommand.extension:stickers/stickers" = "{\"combo\":{\"_0\":{\"carbonKeyCode\":1,\"carbonModifiers\":768}}}";
        "hotkey.extensionCommand.extension:stickers/save-sticker" = "{\"combo\":{\"_0\":{\"carbonKeyCode\":1,\"carbonModifiers\":2560}}}";
        "hotkey.extensionCommand.extension:open-pr/open-pr" = "{\"combo\":{\"_0\":{\"carbonKeyCode\":35,\"carbonModifiers\":2304}}}";
      };
    };
  };
}