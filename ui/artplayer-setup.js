"use strict";

Artplayer.CONTEXTMENU = false;
Artplayer.DBCLICK_FULLSCREEN = false;
const art = new Artplayer({
  container: "#artplayer",
  theme: "#2563eb",
  lang: "pt-br",
  setting: false,
  playbackRate: false,
  fullscreen: false,
  controls: [{
    name: "guia-speed",
    position: "right",
    tooltip: "Velocidade",
    html: '<details id="dashboard-speed-menu" class="player-speed-menu"><summary aria-label="Velocidade do vídeo" title="Velocidade do vídeo"><span id="dashboard-speed-label">1x</span></summary><div id="dashboard-speed-options" class="player-speed-options" role="group" aria-label="Escolher velocidade"></div></details>',
  }, {
    name: "guia-notes",
    position: "right",
    tooltip: "Anotar neste ponto (Alt+N)",
    html: '<button id="player-note" class="player-note" type="button" data-icon="edit" aria-label="Anotar neste ponto (Alt+N)" title="Anotar neste ponto (Alt+N)"></button>',
  }, {
    name: "guia-fullscreen",
    position: "right",
    tooltip: "Tela cheia",
    html: '<svg class="art-expand-icon" viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>',
    click: async () => {
      const screen = document.getElementById("player-screen");
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (screen.classList.contains("web-fullscreen")) {
        screen.classList.remove("web-fullscreen");
        window.dispatchEvent(new Event("guia-fullscreen-change"));
      } else {
        try {
          await screen.requestFullscreen();
        } catch {
          screen.classList.add("web-fullscreen");
          window.dispatchEvent(new Event("guia-fullscreen-change"));
        }
      }
    },
  }],
  hotkey: true,
  backdrop: false,
  autoSize: false,
  mutex: false,
  moreVideoAttr: { preload: "metadata", playsInline: true },
  i18n: {
    "pt-br": {
      Play: "Reproduzir", Pause: "Pausar", Volume: "Volume", Mute: "Silenciar",
      Fullscreen: "Tela cheia", "Exit fullscreen": "Sair da tela cheia",
      Setting: "Configurações", "Play Speed": "Velocidade", Normal: "Normal",
    },
  },
});
art.video.id = "player";
art.video.setAttribute("aria-label", "Reprodutor de vídeo");
let artPlaybackRate = 1;
art.on("video:ratechange", () => {
  if (art.video.readyState > 0) artPlaybackRate = art.video.playbackRate;
});
