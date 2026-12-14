import {defineConfig} from 'vite';
import motionCanvas from '@motion-canvas/vite-plugin';
import ffmpeg from '@motion-canvas/ffmpeg';

// Add an episode here after creating src/projects/epNN.ts.
export const EPISODES = ['ep01', 'ep02', 'ep03', 'ep04', 'ep05', 'ep06', 'ep07', 'ep08', 'ep09', 'ep10'];

export default defineConfig({
  plugins: [
    motionCanvas({project: EPISODES.map(e => `./src/projects/${e}.ts`)}),
    ffmpeg(),
  ],
  // The scenes import C source straight from the repo root.
  server: {fs: {allow: ['..']}},
});
