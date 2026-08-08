import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/** Directory containing the static web app assets (index.html, app.js, style.css). */
export const WEB_UI_DIR = join(dirname(fileURLToPath(import.meta.url)), 'public');
