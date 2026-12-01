import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setImmediate } from 'node:timers';
import { Buffer } from 'node:buffer';
import { listenNativePush, waitForNativeToken } from '../src/lib/nativePush.js';
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
function bridge() {
  const listeners = new Map(), calls = [], pending = [];
  let permission = 'granted', mode = 'success';
  const push = {
    requestPermissions: async () => ({receive:permission}), checkPermissions: async () => ({receive:permission}),
    async addListener(name, callback) {
      calls.push('listen:'+name);
      const listener = {name,callback,removed:0};
      if (!listeners.has(name)) listeners.set(name,new Set()); listeners.get(name).add(listener);
      const handle = {remove:async()=> { listener.removed++; listeners.get(name).delete(listener); }};
      if (push.delay === name) { const wait=deferred(); pending.push({wait,handle}); await wait.promise; }
      if (push.retained === name) callback({value:'stale-retained-token'});
      return handle;
    },
    async register() {
      calls.push('register');
      assert.equal(listeners.get('registration')?.size,1);
      assert.equal(listeners.get('registrationError')?.size,1);
      if (mode==='success') emit('registration',{value:'current-token'});
      else if (mode==='error') emit('registrationError',{error:'unavailable'});
      else if (mode==='reject') throw Error('register rejected');
    },
    unregister: async () => { calls.push('unregister'); },
  };
  const emit = (name,value) => { for (const row of [...(listeners.get(name)||[])]) row.callback(value); };
  const timers = {active:new Set(),setTimeout(fn) { const item={fn}; this.active.add(item); return item; },clearTimeout(item) {this.active.delete(item);} };
  const count = () => [...listeners.values()].reduce((n,rows)=>n+rows.size,0);
  return {push,emit,calls,pending,timers,count,setMode:v=>mode=v,setPermission:v=>permission=v};
}

test('repeated native registration installs both listeners before register and leaves no listeners/timers', async () => {
  const b=bridge();
  for(let i=0;i<20;i++) {assert.equal(await waitForNativeToken(b.push,{timers:b.timers}),'current-token');await tick();assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);}
  assert.deepEqual(b.calls.slice(0,3),['listen:registration','listen:registrationError','register']);
});

test('registration errors and register failures clean both listeners and timeout', async () => {
  for(const mode of ['error','reject']) {const b=bridge();b.setMode(mode);assert.equal(await waitForNativeToken(b.push,{timers:b.timers}),null);await tick();assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);}
});

test('native timeout settles once and ignores late callbacks', async () => {
  const b=bridge();b.setMode('pending');const result=waitForNativeToken(b.push,{timers:b.timers});await tick();
  for(const item of [...b.timers.active]) item.fn();
  assert.equal(await result,null);await tick();b.emit('registration',{value:'late'});assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);
});

test('native permission denial, failure and already aborted sessions do not install listeners', async () => {
  const b=bridge();b.setPermission('denied');assert.equal(await waitForNativeToken(b.push,{timers:b.timers}),null);assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);
  b.push.requestPermissions=async()=> {throw Error('permission failed');};assert.equal(await waitForNativeToken(b.push,{timers:b.timers}),null);
  const c=new AbortController();c.abort();assert.equal(await waitForNativeToken(b.push,{signal:c.signal,timers:b.timers}),null);assert.equal(b.calls.length,0);
});

test('abort while registration handle is pending removes the late handle without registering', async () => {
  const b=bridge();b.push.delay='registration';const c=new AbortController();const result=waitForNativeToken(b.push,{signal:c.signal,timers:b.timers});await tick();c.abort();assert.equal(await result,null);
  b.pending[0].wait.resolve();await tick();assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);assert.ok(!b.calls.includes('register'));
});

test('abort while error handle is pending removes both handles including late resolution', async () => {
  const b=bridge();b.push.delay='registrationError';const c=new AbortController();const result=waitForNativeToken(b.push,{signal:c.signal,timers:b.timers});await tick();c.abort();assert.equal(await result,null);
  b.pending[0].wait.resolve();await tick();assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);assert.ok(!b.calls.includes('register'));
});

test('changed session during permission request cannot register or return token', async () => {
  const b=bridge(), permission=deferred();let current=true;b.push.requestPermissions=()=>permission.promise;
  const result=waitForNativeToken(b.push,{isCurrent:()=>current,timers:b.timers});current=false;permission.resolve({receive:'granted'});
  assert.equal(await result,null);assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);
});

test('retained native registration events before register do not associate a stale token', async () => {
  const b=bridge();b.push.retained='registration';assert.equal(await waitForNativeToken(b.push,{timers:b.timers}),'current-token');await tick();assert.equal(b.count(),0);
});

test('failed asynchronous addListener cleans installed handles without unhandled rejection', async () => {
  const b=bridge(), add=b.push.addListener;b.push.addListener=(name,cb)=>name==='registrationError'?Promise.reject(Error('listener failed')):add(name,cb);
  assert.equal(await waitForNativeToken(b.push,{timers:b.timers}),null);await tick();assert.equal(b.count(),0);assert.equal(b.timers.active.size,0);
});

test('foreground listener unsubscribe before handle resolves removes late handle and suppresses callbacks', async () => {
  const b=bridge();b.push.delay='pushNotificationReceived';let received=0;
  const stop=listenNativePush(b.push,'pushNotificationReceived',()=>received++);await tick();stop();stop();
  b.emit('pushNotificationReceived',{});b.pending[0].wait.resolve();await tick();assert.equal(received,0);assert.equal(b.count(),0);
});

test('foreground unsubscribe removes only owned listener and suppresses queued callbacks', async () => {
  const b=bridge();let ours=0,other=0;
  await b.push.addListener('pushNotificationReceived',()=>other++);
  const stop=listenNativePush(b.push,'pushNotificationReceived',()=>ours++);await tick();b.emit('pushNotificationReceived',{});stop();await tick();b.emit('pushNotificationReceived',{});
  assert.equal(ours,1);assert.equal(other,2);assert.equal(b.count(),1);
});

// Load the production fcm module with only external transports substituted. This
// exercises its real lifecycle/session checks without touching Firebase or a device.
let moduleNumber=0;
async function fcmFixture(native=true) {
  const b=bridge(), auth={currentUser:{uid:'old'}}, writes=[], deletes=[];
  const transport={Capacitor:{isNativePlatform:()=>native},PushNotifications:b.push,auth,messaging:{},firebaseApp:{},firestoreDb:{},
    getMessaging:()=>transport.messaging,
    getToken:(...args)=>transport.readWebToken(...args),readWebToken:async()=> 'web-token',onMessage:()=>()=>{},deleteToken:(...args)=>transport.removeWebToken(...args),removeWebToken:async()=>{deletes.push('web-token');},
    doc:(_db,col,id)=>col+'/'+id,setDoc:async(path,data)=>writes.push({path,data}),deleteDoc:async path=>deletes.push(path),serverTimestamp:()=> 'server-time',
  };
  const key='__nativePushFixture'+(++moduleNumber);globalThis[key]=transport;
  let source=await fs.readFile(new URL('../src/lib/fcm.js',import.meta.url),'utf8');
  source=source.replace(/^import .*;\n/gm,'');
  const injected=Object.keys(transport).filter(name=>name!=='messaging');
  source=`import {listenNativePush,waitForNativeToken} from ${JSON.stringify(new URL('../src/lib/nativePush.js',import.meta.url).href)};\nconst {${injected.join(',')}}=globalThis.${key};\n`+source;
  const originalWindow=globalThis.window,originalNotification=globalThis.Notification;
  globalThis.window={Notification:{}};globalThis.Notification={permission:'granted',requestPermission:async()=> 'granted'};
  const api=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  return {...b,auth,writes,deletes,transport,api,close:()=>{delete globalThis[key];globalThis.window=originalWindow;globalThis.Notification=originalNotification;}};
}

test('real FCM module cancels an old native login before token association', async () => {
  const b=await fcmFixture();try {
    b.setMode('pending');const c=new AbortController();const old=b.api.registerNativeToken('old','old@example.test',{signal:c.signal});await tick();
    b.auth.currentUser={uid:'new'};c.abort();await b.api.unregisterFcmToken({signal:c.signal});assert.equal(await old,null);
    const newer=new AbortController();b.setMode('success');assert.equal(await b.api.registerNativeToken('new','new@example.test',{signal:newer.signal}),'current-token');
    assert.deepEqual(b.writes.map(row=>row.data.uid),['new']);await tick();assert.equal(b.count(),0);
  }finally{b.close();}
});

test('new registration waits for native logout and stale cleanup cannot unregister the new session', async () => {
  const b=await fcmFixture();try {
    const c=new AbortController();assert.equal(await b.api.registerNativeToken('old','old@example.test',{signal:c.signal}),'current-token');
    const cleanup=deferred();b.push.unregister=async()=>{b.calls.push('unregister-start');await cleanup.promise;b.calls.push('unregister-end');};
    c.abort();const removed=b.api.unregisterFcmToken({signal:c.signal});b.auth.currentUser={uid:'new'};
    const newer=new AbortController(), result=b.api.registerNativeToken('new','new@example.test',{signal:newer.signal});await tick();assert.equal(b.calls.filter(x=>x==='register').length,1);
    cleanup.resolve();await removed;assert.equal(await result,'current-token');
    await b.api.unregisterFcmToken({signal:c.signal});assert.equal(b.calls.filter(x=>x==='unregister-start').length,1);
    assert.ok(b.calls.lastIndexOf('register')>b.calls.indexOf('unregister-end'));assert.deepEqual(b.writes.map(row=>row.data.uid),['old','new']);
  }finally{b.close();}
});

test('real FCM module checks current auth before registration and before a web-token write', async () => {
  const b=await fcmFixture(false);try {
    assert.equal(await b.api.registerFcmToken('other','other@example.test'),null);assert.equal(b.writes.length,0);
    const token=deferred();b.transport.readWebToken=()=>token.promise;
    const c=new AbortController();const pending=b.api.registerFcmToken('old','old@example.test',{signal:c.signal});await tick();c.abort();b.auth.currentUser=null;token.resolve('late-web-token');
    assert.equal(await pending,null);assert.equal(b.writes.length,0);
  }finally{b.close();}
});

test('native unregister rejection remains noncritical and next registration can recover', async () => {
  const b=await fcmFixture();try {
    const c=new AbortController();await b.api.registerNativeToken('old','old@example.test',{signal:c.signal});b.push.unregister=async()=>{throw Error('native cleanup unavailable');};
    c.abort();await b.api.unregisterFcmToken({signal:c.signal});assert.equal(await b.api.registerNativeToken('old','old@example.test'),'current-token');
  }finally{b.close();}
});


test('web relogin waits for old token cleanup instead of deleting a new registration', async () => {
  const b=await fcmFixture(false);try {
    const oldSession=new AbortController();assert.equal(await b.api.registerFcmToken('old','old@example.test',{signal:oldSession.signal}),'web-token');
    const deletion=deferred();b.transport.removeWebToken=async()=>{b.deletes.push('web-token');await deletion.promise;};
    const newer=new AbortController();const removed=b.api.unregisterFcmToken({signal:oldSession.signal});b.auth.currentUser={uid:'new'};
    const next=b.api.registerFcmToken('new','new@example.test',{signal:newer.signal});await tick();assert.deepEqual(b.writes.map(row=>row.data.uid),['old']);
    deletion.resolve();await removed;assert.equal(await next,'web-token');
    const before=b.deletes.length;await b.api.unregisterFcmToken({signal:oldSession.signal});assert.equal(b.deletes.length,before);
    assert.deepEqual(b.writes.map(row=>row.data.uid),['old','new']);assert.deepEqual(b.deletes,['web-token']);
  }finally{b.close();}
});
