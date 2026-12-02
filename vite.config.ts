import { defineConfig } from 'vite';

// GitHub Pages는 /baysoball/ 아래에 올라간다. 개발 서버는 루트 그대로.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/baysoball/' : '/',
}));
