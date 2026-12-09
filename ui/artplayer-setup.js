"use strict";

Artplayer.CONTEXTMENU = false;
Artplayer.DBCLICK_FULLSCREEN = false;
const art = new Artplayer({
  container: "#artplayer",
  theme: "#9fd3a9",
  lang: "pt-br",
  setting: true,
  playbackRate: true,
  fullscreen: false,
  controls: [{
    name: "guia-fullscreen",
    position: "right",
    tooltip: "Tela cheia",
    html: '<svg class="art-expand-icon" viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>',
    click: async () => {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (art.fullscreenWeb) {
        art.fullscreenWeb = false;
      } else {
        try {
          await document.getElementById("artplayer").requestFullscreen();
        } catch {
          art.fullscreenWeb = true;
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
