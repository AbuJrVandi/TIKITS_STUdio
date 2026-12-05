import { app, cleanup } from './app.js';
import { config } from './config.js';
app.listen(config.port,'127.0.0.1',()=>console.log(`TIKITS Print Studio server: http://127.0.0.1:${config.port}`));
setInterval(()=>{void cleanup().catch(()=>{});},60_000).unref();
void cleanup();
