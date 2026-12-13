# Homebrew module — casks and brews
{ ... }: {
  nix-homebrew.trust.formulae = [
    "databricks/tap/databricks"
  ];

  nix-homebrew.trust.casks = [
    "abue-ammar/tinycast/tinycast"
    "stablyai/orca/orca"
  ];

  homebrew = {
    enable = true;
    onActivation = {
      autoUpdate = false;
      upgrade = false;
      cleanup = "none";
    };
    taps = [
      "databricks/tap"
      "abue-ammar/tinycast"
      "stripe/stripe-cli"
      "stablyai/orca"
    ];
    brews = [
      "hunk"
      "worktrunk"
      "jj"
      "railway"
      "uv"
      "colima"
      "docker"
      "docker-compose"
      "docker-buildx"
      "gettext"
      "openssl@3"
      "glib"
      "pango"
      "libmagic"
      "ffmpeg"
      "defaultbrowser"
      "stripe/stripe-cli/stripe"
      "databricks/tap/databricks"
      "temporal"
      "bob"
    ];
    casks = [
      "devin-cli"
      "karabiner-elements"
      "font-iosevka"
      "font-iosevka-nerd-font"
      "bitwarden"
      "ghostty"
      "1password"
      "1password-cli"
      "tinycast"
      "espanso"
      "devtoys"
      "stablyai/orca/orca"
      "jetbrains-toolbox"
      "whatsapp"
      "google-gemini"
      "meetingbar"
      "surfshark"
      "notion"
      "grok-bot"
      "bruno"
      "linear"
      "rectangle"
      "grandperspective"
      "background-music"
      "obs"
      "todoist-app"
      "helium-browser"
      "handy"
      "tailscale-app"
    ];
  };
}
