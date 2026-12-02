import {spawn,execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {once} from 'node:events';
import {loadConfig,root} from './runtime.mjs';
import {createStableProxy} from './stable-link-proxy.mjs';
import {probeLoginPage,watchPublicLogin} from './stable-link-monitor.mjs';

const runtime=loadConfig();
const privateRoot=resolve(root,'private/runtime');
const binary=resolve(privateRoot,'tools/ngrok/ngrok.exe');
const configFile=resolve(privateRoot,'ngrok-agent.yml');
const stateFile=resolve(privateRoot,'stable-link-current.json');
const startup=process.argv.includes('--windows-startup');
const assignedOrigin=startup?
 JSON.parse(readFileSync(resolve(privateRoot,'windows-startup/settings.json'),'utf8')).origin:null;
const assignedDomain=/^https:\/\/[a-z0-9-]+\.ngrok-free\.(?:dev|app)$/;
if(startup&&!assignedDomain.test(assignedOrigin))throw new Error('SiteFlow startup requires its existing free ngrok domain.');
if(!existsSync(binary)||!existsSync(resolve(privateRoot,startup?'windows-startup/authtoken.dpapi':'ngrok-secret/authtoken.dpapi')))throw new Error('Run Add-ngrok-Token.cmd first.');
if(existsSync(stateFile)){
 const old=JSON.parse(readFileSync(stateFile,'utf8'));
 if(Number.isInteger(old.pid)){try{process.kill(old.pid,0);throw new Error('SiteFlow stable link is already running.');}catch(error){if(error.code!=='ESRCH')throw error;}}
}
let origin='',agent,monitor,closing=false;
const proxy=createStableProxy({origin:()=>origin,backendOrigin:runtime.origin,backendPort:runtime.port});
proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
const port=proxy.address().port;
if(startup){
 const headers={Host:new URL(runtime.origin).host,'x-forwarded-proto':'https'};
 const until=Date.now()+30000;
 let ready=false;
 do{
  ready=(await probeLoginPage('http://127.0.0.1:'+runtime.port+'/',headers)).ok;
  if(!ready)await new Promise(resolve=>setTimeout(resolve,1000));
 }while(!ready&&Date.now()<until);
 if(!ready)throw new Error('SiteFlow did not serve its local login page before the tunnel startup deadline.');
}
mkdirSync(resolve(privateRoot,'logs'),{recursive:true});
writeFileSync(configFile,['version: 3','agent:','  web_addr: false','  remote_management: false','  update_check: false',''].join(String.fromCharCode(10)),{mode:0o600});
let tokenBytes;
try{tokenBytes=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',resolve(root,'scripts/read-ngrok-token.ps1'),...(startup?['-Startup']:[])],{windowsHide:true,stdio:['ignore','pipe','pipe'],maxBuffer:4096});}
catch{console.error('Unable to load the protected key for this Windows user. Run Add-ngrok-Token.cmd again.');proxy.close();process.exit(1);}
let token=tokenBytes.toString('utf8').trim();tokenBytes.fill(0);
if(!/^[A-Za-z0-9_+./=-]{20,256}$/.test(token))throw new Error('Invalid saved ngrok key. Run Add-ngrok-Token.cmd again.');
const env={};for(const key of ['SystemRoot','WINDIR','PATH','TEMP','TMP'])if(process.env[key])env[key]=process.env[key];
Object.assign(env,{NGROK_AUTHTOKEN:token,USERPROFILE:privateRoot,HOME:privateRoot});
const redactions=[token,...token.split('_').filter(part=>part.length>=8)];
agent=spawn(binary,['http','http://127.0.0.1:'+port,'--config',configFile,'--inspect=false','--log=stdout','--log-format=json',...(assignedOrigin?['--url',assignedOrigin]:[])],
 {cwd:privateRoot,windowsHide:true,env,stdio:['ignore','pipe','pipe']});
delete env.NGROK_AUTHTOKEN;token=null;
let logBuffer='';
function recordLine(raw){
 const line=redactions.reduce((value,key)=>value.split(key).join('[redacted]'),raw);
 appendFileSync(resolve(privateRoot,'logs/ngrok.log'),line,{mode:0o600});
 let entry;
 try{entry=JSON.parse(line);}catch{return;}
 if(entry?.msg==='started tunnel'&&!origin){
  if((assignedOrigin&&entry.url!==assignedOrigin)||
     !/^https:\/\/[a-z0-9-]+\.(?:ngrok-free\.(?:app|dev)|ngrok\.(?:app|dev|io))$/.test(entry.url)){
   console.error('ngrok did not start the expected SiteFlow endpoint.');stop(1);return;
  }
  origin=entry.url;
  writeFileSync(stateFile,JSON.stringify({origin,pid:process.pid,agentPid:agent.pid,port,backendPort:runtime.port,
   backendOrigin:runtime.origin,started:new Date().toISOString(),inspect:false},null,2),{mode:0o600});
  console.log('SiteFlow stable link ready: '+origin);
  if(startup)monitor=watchPublicLogin({
   origin,backendOrigin:runtime.origin,backendPort:runtime.port,
   onBadGateway:()=>{console.error('Restarting the SiteFlow link after repeated public gateway failures.');stop(1);},
  });
 }else if(entry?.msg==='client session established'){
  monitor?.reconnected();
 }
}
for(const stream of [agent.stdout,agent.stderr])stream.on('data',chunk=>{
 logBuffer+=String(chunk);
 let end;
 while((end=logBuffer.indexOf(String.fromCharCode(10)))>=0){recordLine(logBuffer.slice(0,end+1));logBuffer=logBuffer.slice(end+1);}
 if(logBuffer.length>65536){logBuffer='';recordLine('[oversized log line omitted]'+String.fromCharCode(10));}
});
function stop(code=0){
 if(closing)return;closing=true;monitor?.close();
 if(agent&&!agent.killed)agent.kill();
 proxy.closeAllConnections();proxy.close(()=>process.exit(code));
}
agent.on('error',()=>{console.error('Unable to start ngrok. Check the private log.');stop(1);});
agent.on('exit',code=>{if(!closing){console.error('ngrok stopped. The existing SiteFlow link was left running.');stop(code||1);}});
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
setTimeout(()=>{if(!origin){console.error('ngrok did not provide a stable link. Check the private log; no paid plan was enabled.');stop(1);}},60000).unref();
