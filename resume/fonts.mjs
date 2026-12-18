import { readFileSync } from 'node:fs';
export const LATO = `<style>${readFileSync(new URL('./fonts/lato-local.css', import.meta.url), 'utf8')}</style>`;
