export type AssetPath = string | null;

export interface PhotoAssets {
  strength: string;
  running: string;
  hyrox: string;
  hybrid: string;
  finale: string;
  lunch: string;
}

export interface MovivoAssets {
  photos: PhotoAssets;
  people: { leonardo: AssetPath };
  og: { image: AssetPath };
}

export const movivoAssets: MovivoAssets = {
  photos: {
    strength: '/assets/movivo/photos/musculacao.webp',
    running: '/assets/movivo/photos/corrida.webp',
    hyrox: '/assets/movivo/photos/hyrox.webp',
    hybrid: '/assets/movivo/photos/hibrido.webp',
    finale: '/assets/movivo/photos/sombras.webp',
    lunch: '/assets/movivo/photos/pf-almoco.webp',
  },
  people: {
    leonardo: '/professional/leonardo-rodrigues.png',
  },
  og: {
    image: null,
  },
};
