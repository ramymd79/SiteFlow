import { readFileSync } from 'node:fs';
import { loadConfig,localHealth } from './runtime.mjs';
const config=loadConfig();
const state=JSON.parse(readFileSync(config.stateFile,'utf8'));
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
console.log(JSON.stringify({source:state.source,database:state.database,backendPid:state.pid,backendAlive:alive(state.pid),
  relayPid:state.relayPid,relayAlive:alive(state.relayPid),tunnelPid:state.tunnelPid,tunnelAlive:alive(state.tunnelPid)},null,2));
const response=await localHealth(config);
if(response.status!==200)throw new Error('SiteFlow health failed');
console.log(JSON.stringify(response.data));
