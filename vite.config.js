import { defineConfig } from 'vite';

// De 3D-wereld draait altijd op poort 5174, want de Vue-app zoekt hem op dat adres.
// strictPort: is de poort al bezet, dan stopt Vite met een fout in plaats van
// stilletjes een andere poort te kiezen.
export default defineConfig({
  server: { port: 5174, strictPort: true },
  preview: { port: 5174, strictPort: true },
});
