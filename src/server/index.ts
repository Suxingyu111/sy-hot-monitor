import { createApp } from './app.js';
import { getServerConfig, loadDotenv } from './config/env.js';

loadDotenv();
const config = getServerConfig();
const app = createApp();

app.listen(config.port, '127.0.0.1', () => {
  console.log(`sy-hot-monitor api listening on http://127.0.0.1:${config.port}`);
});
