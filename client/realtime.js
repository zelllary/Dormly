import { csrfToken } from './api.js';
let scriptPromise;
export async function connectRealtime() {
  scriptPromise??=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='/socket.io/socket.io.js';
    script.onload=resolve;
    script.onerror=reject;
    document.head.append(script);
  });
  await scriptPromise;
  return window.io({transports:['websocket'],auth:async callback=>{
    try {callback({csrf:await csrfToken(true)});} catch {callback({});}
  }});
}
