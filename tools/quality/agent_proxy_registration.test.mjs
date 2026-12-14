import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {createHash} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import {WebSocketServer} from "ws";
import {agentProxyWebSocketUrl,startDataConnectionAgentProxy} from "../../apps/connectors/src/agent_proxy.ts";
import {createDataConnectionAgentProxyHub} from "../../apps/api/src/data_connection/egress/agent_proxy_hub.ts";
import {attachDataConnectionAgentProxyWebSocketServer} from "../../apps/api/src/data_connection/egress/agent_proxy_websocket_server.ts";

const agentId="loopback",claimToken="registration-test-only";
async function serverFor(t) {
  const server=createServer();
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>server.close());
  return {server, options:{agentId,claimToken,reconnectDelayMs:20,registrationTimeoutMs:500,
    platformBaseUrl:"http://127.0.0.1:"+server.address().port}};
}

test("the shipped Agent registers through the API's actual WebSocket upgrade path", {timeout:4000},async t=>{
  const {server,options}=await serverFor(t);
  const hub=createDataConnectionAgentProxyHub();
  const ws=attachDataConnectionAgentProxyWebSocketServer(server,hub,{
    claimTokenSha256ByAgentId:{[agentId]:createHash("sha256").update(claimToken).digest("hex")}
  });
  const proxy=await startDataConnectionAgentProxy({...options,automaticReconnect:false});
  try {
    assert.equal(proxy.connected,true);
    assert.deepEqual(hub.listAgents().agents.map(a=>a.agentId),[agentId]);
  } finally {
    await proxy.close();
    await ws.close();
    hub.close();
  }
});

test("an explicit duplicate rejection cannot leave an unowned reconnect timer", {timeout:3000},async t=>{
  const {server,options}=await serverFor(t);
  const ws=new WebSocketServer({server});
  let count=0;
  ws.on("connection",socket=>{
    count++;
    socket.once("message",()=>socket.send(JSON.stringify({kind:"data_connection_agent_proxy_rejected",
      code:"duplicate_agent",message:"Already connected."})));
  });
  t.after(()=>ws.close());
  await assert.rejects(startDataConnectionAgentProxy(options),/Already connected/);
  await pause(140);
  assert.equal(count,1);
});

test("registration has a deadline even if the upgraded server never acknowledges hello", {timeout:3000},async t=>{
  const {server,options}=await serverFor(t);
  const ws=new WebSocketServer({server});
  t.after(()=>ws.close());
  await assert.rejects(startDataConnectionAgentProxy({...options,registrationTimeoutMs:120}),/timed out/);
});

test("an established Agent reconnects after transport loss and stops on close", {timeout:4000},async t=>{
  const {server,options}=await serverFor(t);
  const ws=new WebSocketServer({server});
  let count=0,first;
  ws.on("connection",socket=>{
    count++;
    first??=socket;
    socket.once("message",()=>socket.send(JSON.stringify({kind:"data_connection_agent_proxy_accepted",
      protocolVersion:"1",agentId,connectedAt:new Date().toISOString(),heartbeatIntervalMs:10000})));
  });
  const proxy=await startDataConnectionAgentProxy(options);
  try {
    const next=once(ws,"connection",{signal:AbortSignal.timeout(1500)});
    first.terminate();
    await next;
    for(let i=0;!proxy.connected&&i<50;i++) await pause(10);
    assert.equal(proxy.connected,true);
    assert.equal(count,2);
  } finally {
    await proxy.close();
    ws.close();
  }
  await pause(80);
  assert.equal(count,2);
});

test("secure WebSocket endpoints stay secure and unsupported schemes fail early", () => {
  assert.equal(new URL(agentProxyWebSocketUrl("wss://example.test")).protocol,"wss:");
  assert.throws(()=>agentProxyWebSocketUrl("ftp://example.test"),/protocol/);
});

test("platform pings renew the Agent lease and a silent peer triggers reconnection", {timeout:5000},async t=>{
  const {server,options}=await serverFor(t);
  const ws=new WebSocketServer({server});
  let first,count=0;
  ws.on("connection",socket=>{
    count++;
    first??=socket;
    socket.once("message",()=>socket.send(JSON.stringify({kind:"data_connection_agent_proxy_accepted",
      protocolVersion:"1",agentId,connectedAt:new Date().toISOString(),heartbeatIntervalMs:150})));
  });
  const proxy=await startDataConnectionAgentProxy(options);
  try {
    for(let i=0;i<6;i++){
      await pause(100);
      assert.equal(count,1);
      const pong=once(first,"message",{signal:AbortSignal.timeout(800)});
      first.send(JSON.stringify({kind:"data_connection_agent_proxy_ping",nonce:String(i),generatedAt:new Date().toISOString()}));
      assert.equal(JSON.parse((await pong)[0]).nonce,String(i));
    }
    await once(ws,"connection",{signal:AbortSignal.timeout(2000)});
    assert.equal(count,2);
  } finally {
    await proxy.close();
    ws.close();
  }
});

test("a server policy close stops reconnects even without a rejection frame", {timeout:3000},async t=>{
  const {server,options}=await serverFor(t);
  const ws=new WebSocketServer({server});
  let count=0,first;
  ws.on("connection",socket=>{
    first??=socket;
    count++;
    socket.once("message",()=>socket.send(JSON.stringify({kind:"data_connection_agent_proxy_accepted",
      protocolVersion:"1",agentId,connectedAt:new Date().toISOString(),heartbeatIntervalMs:10000})));
  });
  const proxy=await startDataConnectionAgentProxy(options);
  try {
    first.close(1008,"Registration expired.");
    await once(first,"close");
    await pause(140);
    assert.equal(proxy.connected,false);
    assert.equal(count,1);
  } finally {
    await proxy.close();
    ws.close();
  }
});

test("an invalid heartbeat interval cannot install a hot timer", {timeout:3000},async t=>{
  const {server,options}=await serverFor(t);
  const ws=new WebSocketServer({server});
  t.after(()=>ws.close());
  ws.on("connection",socket=>{
    socket.once("message",()=>socket.send(JSON.stringify({kind:"data_connection_agent_proxy_accepted",
      protocolVersion:"1",agentId,connectedAt:new Date().toISOString(),heartbeatIntervalMs:2147483647})));
  });
  await assert.rejects(startDataConnectionAgentProxy(options),/closed before registration/);
});
