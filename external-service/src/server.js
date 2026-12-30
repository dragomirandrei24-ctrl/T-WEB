import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createExternalApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load external-service/.env first, then fallback to project root ../.env without overriding
dotenv.config({ path: path.resolve(__dirname, '../.env') });
const localPort = process.env.PORT;
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
const PORT = parseInt(process.env.EXTERNAL_SERVICE_PORT || localPort || '5001', 10);

const app = createExternalApp();

app.listen(PORT, () => {
  console.log(`[EXT] Simulated Supplier & Delivery Service running on port ${PORT}`);
});
