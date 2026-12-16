import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tourenbuch",
    short_name: "Tourenbuch",
    description: "Bergtouren erfassen, planen und teilen",
    lang: "de",
    start_url: "/tours",
    scope: "/",
    display: "standalone",
    background_color: "#F7F4EE",
    theme_color: "#1F4D3A",
    // Teilen-Menue (Android/Chrome, installierte PWA): "Teilen -> Tourenbuch" oeffnet /tours/add mit dem Link.
    // Manche Apps legen die Adresse in `text` statt `url`, die Seite zieht sie von dort heraus.
    share_target: {
      action: "/tours/add",
      method: "GET",
      params: { title: "title", text: "text", url: "url" },
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
