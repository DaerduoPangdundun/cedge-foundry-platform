import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { connect } from "node:net";
import { createDataConnectionSourceFetch } from "../../apps/api/src/data_connection/egress/source_network_fetch.ts";

async function endpoint(t, handle, maxResponseBytes = 1024) {
  const server = createServer(handle);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  const {port} = server.address();
  const destination = {protocol:"http", hostname:"test.internal", port};
  const policy = {kind:"data_connection_network_egress_policy", policyId:"p", name:"HTTP",
    mode:"agent_proxy", status:"active", address:{type:"dns", value:destination.hostname},
    ports:{from:port,to:port}, protocols:["http"], agentIds:["agent"], tcpLevelAllowlisting:true,
    markings:[], importers:{actors:["tester"],groups:[]}, createdAt:new Date().toISOString()};
  const binding = {kind:"data_connection_source_egress_binding", sourceId:"test", policyId:"p", destination,
    attachedAt:policy.createdAt, attachedBy:"tester"};
  let opened = 0;
  const hub = {async openTunnel({signal}) {
    opened++;
    const socket = connect({port, host:"127.0.0.1", signal});
    await once(socket,"connect");
    return socket;
  }};
  const sourceFetch = createDataConnectionSourceFetch({
    route:{sourceId:"test",policy,binding,destination}, connectorId:"platform.rest",hub,maxResponseBytes
  });
  return {sourceFetch,route:{sourceId:"test",policy,binding,destination},url:"http://test.internal:"+port,opened:()=>opened};
}

test("a Request retains its method, metadata and binary payload through the proxy", {timeout:5000}, async t => {
  const {sourceFetch,url} = await endpoint(t, async (req,res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.end(JSON.stringify([req.method,req.url,req.headers["x-source"],Buffer.concat(chunks).toString("hex")]));
  });
  const request = new Request(url+"/rows?offset=3",{method:"PATCH",headers:{"x-source":"inventory"},body:new Uint8Array([0,4,255])});
  const result = await sourceFetch(request);
  assert.deepEqual(await result.json(), ["PATCH","/rows?offset=3","inventory","0004ff"]);
  assert.equal(request.bodyUsed,true);
  await assert.rejects(sourceFetch(request),/consumed|used|locked/i);
  const other = new Request(url,{method:"POST",headers:{"x-source":"old"},body:"old"});
  const fresh = await sourceFetch(other,{method:"PUT",headers:{"x-source":"new"},body:"new"});
  assert.deepEqual(await fresh.json(),["PUT","/","new","6e6577"]);
});

test("pre-cancelled requests never occupy a tunnel or become retryable", {timeout:5000}, async t => {
  const {sourceFetch,url,opened} = await endpoint(t,(_req,res)=>res.end("unexpected"));
  const request = new Request(url,{signal:AbortSignal.abort()});
  await assert.rejects(sourceFetch(request),e=>e.retryable===false && e.diagnosticCode==="data_connection.network.aborted");
  assert.equal(opened(),0);
});

test("HEAD, 204, 205 and 304 produce null bodies, even with representation-size metadata", {timeout:5000}, async t => {
  const {sourceFetch,url} = await endpoint(t,(req,res)=>{
    const code = Number(req.url.slice(1));
    if (req.method==="HEAD" || code===304) res.setHeader("content-length","6000");
    res.writeHead(code,{"etag":"demo"});
    res.end();
  },10);
  for (const code of [200,204,205,304]) {
    const result = await sourceFetch(url+"/"+code,{method:code===200?"HEAD":"GET"});
    assert.equal(result.status,code);
    assert.equal(result.headers.get("etag"),"demo");
    assert.equal(result.body,null);
  }
});

test("proxy response limits still reject declared and streamed overflow", {timeout:5000}, async t => {
  const {sourceFetch,url} = await endpoint(t,(req,res)=>{
    if(req.url==="/declared") res.setHeader("content-length","5");
    else res.writeHead(200,{"transfer-encoding":"chunked"});
    res.end("12345");
  },4);
  for(const path of ["/declared","/streamed"]) {
    await assert.rejects(async()=> (await sourceFetch(url+path)).arrayBuffer(), /exceeded 4 bytes/);
  }
});

test("custom cancellation reasons suppress retries on both network paths", async t => {
  const {sourceFetch,route,url,opened}=await endpoint(t,(_req,res)=>res.end("unexpected"));
  let sent=0;
  const direct=createDataConnectionSourceFetch({
    route:{...route,policy:{...route.policy,mode:"direct_egress",agentIds:[]}},connectorId:"platform.rest",
    directFetch:async()=>{ sent++; return new Response("unexpected"); }
  });
  for (const call of [direct,sourceFetch]) {
    const signal=AbortSignal.abort(new Error("navigation changed"));
    await assert.rejects(call(url,{signal}),e=>e.retryable===false && e.diagnosticCode==="data_connection.network.aborted");
  }
  assert.equal(sent,0);
  assert.equal(opened(),0);
});

test("an invalid upstream status rejects the call without crashing the worker", {timeout:5000}, async t => {
  const {sourceFetch,url}=await endpoint(t,(_req,res)=>{res.writeHead(700);res.end();});
  await assert.rejects(sourceFetch(url),error=>error.phase==="agent_proxy_request" && /status/i.test(error.message));
});

test("consumer cancellation closes an unfinished upstream and a subsequent request succeeds", {timeout:5000}, async t=>{
  const closed=Promise.withResolvers();
  const {sourceFetch,url}=await endpoint(t,(req,res)=>{
    if(req.url==="/next") return res.end("ok");
    res.once("close",closed.resolve);
    res.write("partial");
  });
  const response=await sourceFetch(url);
  const reader=response.body.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value),"partial");
  await reader.cancel();
  await closed.promise;
  assert.equal(await (await sourceFetch(url+"/next")).text(),"ok");
});

test("a truncated response is reported to the body reader", {timeout:5000}, async t=>{
  const {sourceFetch,url}=await endpoint(t,(_req,res)=>{
    res.writeHead(200,{"content-length":"100"});
    res.write("partial",()=>res.socket?.destroy());
  });
  await assert.rejects(async()=> (await sourceFetch(url)).text(),/abort|closed|reset|premature/i);
});
