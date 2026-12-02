// Vercel: satu serverless function untuk /api/* dan /health (lihat vercel.json). Frontend (dist/) disajikan
// statis oleh Vercel. Docker / server biasa tetap memakai backend/src/index.js.
import { createApp } from '../backend/src/app.js';

export default createApp();
