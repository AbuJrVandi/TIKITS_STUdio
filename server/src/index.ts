import { app, cleanup } from './app.js';
import { config } from './config.js';
app.listen(config.port,config.host,()=>console.log(`TIKITS Print Studio server: http://${config.host}:${config.port}`));
setInterval(()=>{void cleanup().catch(()=>{});},60_000).unref();
void cleanup();
