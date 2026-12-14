import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter, getEventListeners} from "node:events";
import {createDataConnectionAgentProxyHub} from "../../apps/api/src/data_connection/egress/agent_proxy_hub.ts";

function fixture(t) {
  let elapsed = 0;
  const now = () => new Date(1700000000000 + elapsed).toISOString();
  const hub = createDataConnectionAgentProxyHub({ now, heartbeatIntervalMs: 60000, staleAfterMs: 500, maxChannelsPerAgent: 1 });
  t.after(() => hub.close());
  function connect(agentId, defer = false) {
    const socket = Object.assign(new EventEmitter(), {
      readyState: 1, frames: [],
      send(raw, callback) { this.frames.push(JSON.parse(raw)); callback?.(); },
      close() { this.readyState = 2; },
      deliver(frame) { this.emit("message", JSON.stringify(frame)); }
    });
    hub.accept(socket, agentId);
    if (defer) return socket;
    socket.deliver({kind:"data_connection_agent_proxy_hello", protocolVersion:"1", agentId,
      displayName:agentId, capabilities:["tcp_tunnel"], generatedAt:now()});
    return socket;
  }
  const destination = {protocol:"postgresql", hostname:"db.internal.example", port:5432};
  const policy = {kind:"data_connection_network_egress_policy",policyId:"policy",name:"Test",mode:"agent_proxy",
    status:"active",address:{type:"dns",value:destination.hostname},ports:{from:5432,to:5432},protocols:["postgresql"],
    agentIds:["a"],tcpLevelAllowlisting:true,markings:[],importers:{actors:["tester"],groups:[]},createdAt:now()};
  const binding = {kind:"data_connection_source_egress_binding",sourceId:"source",policyId:policy.policyId,
    destination,attachedAt:now(),attachedBy:"tester"};
  return {hub,connect,now,expire:()=>{elapsed+=501;},open:signal=>hub.openTunnel({
    sourceId:binding.sourceId,connectorId:"platform.postgresql",policy,binding,destination,signal
  })};
}

test("a healthy proxy keeps its lease, an expired one is replaced before the next heartbeat", async t => {
  const {hub,connect,expire,open,now} = fixture(t);
  const old = connect("a");
  assert.equal(connect("a").frames[0].code,"duplicate_agent");
  const pending = assert.rejects(open(), /heartbeat expired/);
  expire();
  const current = connect("a");
  assert.equal(current.frames[0].kind,"data_connection_agent_proxy_accepted");
  assert.equal(old.readyState,2);
  await pending;
  const next = open();
  const channelId = current.frames.at(-1).channelId;
  old.emit("close");
  const close = {kind:"data_connection_agent_proxy_tunnel_closed",channelId,closedAt:now()};
  old.deliver(close);
  connect("b").deliver(close);
  current.deliver({kind:"data_connection_agent_proxy_tunnel_opened",channelId,openedAt:now()});
  const stream = await next;
  assert.equal(hub.listAgents().agents[0].activeTunnels,1);
  stream.destroy();
});

test("expired proxies disappear from selection and inventory even before close acknowledgement", async t => {
  const {hub,connect,expire,open} = fixture(t);
  const agent = connect("a");
  connect("b");
  expire();
  await assert.rejects(open(), /No online/);
  assert.equal(agent.frames.length,1);
  assert.deepEqual(hub.listAgents().agents,[]);
});

test("cancellation before or during opening releases the proxy slot and abort listener", async t => {
  const {hub,connect,open} = fixture(t);
  const agent = connect("a");
  await assert.rejects(open(AbortSignal.abort()), /abort/i);
  assert.equal(agent.frames.length,1);
  const controller = new AbortController();
  const failed = assert.rejects(open(controller.signal), /abort/i);
  controller.abort();
  await failed;
  assert.equal(getEventListeners(controller.signal,"abort").length,0);
  assert.equal(hub.listAgents().agents[0].activeTunnels,0);
});

test("an unsent open frame fails immediately and frees the channel", async t => {
  const {hub,connect,open} = fixture(t);
  const socket = connect("a");
  socket.send = () => { throw new Error("transport closed"); };
  await assert.rejects(open(), /transport closed/);
  socket.send = (_,callback) => callback(new Error("write failed"));
  await assert.rejects(open(), /write failed/);
  assert.equal(hub.listAgents().agents[0].activeTunnels,0);
});

test("a pending handshake cannot resurrect a retired hub", t => {
  const {hub,connect,now} = fixture(t);
  const pending = connect("a",true);
  hub.close();
  hub.close();
  assert.equal(pending.readyState,2);
  pending.deliver({kind:"data_connection_agent_proxy_hello",protocolVersion:"1",agentId:"a",
    displayName:"a",capabilities:["tcp_tunnel"],generatedAt:now()});
  assert.equal(connect("b").readyState,2);
  assert.deepEqual(hub.listAgents().agents,[]);
});

test("a broken transport after partial delivery must not look like a clean EOF", async t => {
  const {connect,open,now} = fixture(t);
  const socket = connect("a");
  const pending = open();
  const channelId = socket.frames.at(-1).channelId;
  socket.deliver({kind:"data_connection_agent_proxy_tunnel_opened",channelId,openedAt:now()});
  const stream = await pending;
  socket.deliver({kind:"data_connection_agent_proxy_tunnel_data",channelId,sequence:0,dataBase64:"YQ=="});
  assert.equal(stream.read().toString(),"a");
  const result = (async () => { for await (const _chunk of stream) {} })();
  socket.emit("close");
  await assert.rejects(result,/disconnected/);
});

test("unsolicited data cannot precede the tunnel opening acknowledgement", async t => {
  const {connect,open,now} = fixture(t);
  const socket = connect("a");
  const pending = open();
  const channelId = socket.frames.at(-1).channelId;
  socket.deliver({kind:"data_connection_agent_proxy_tunnel_data",channelId,sequence:0,dataBase64:"YQ=="});
  socket.deliver({kind:"data_connection_agent_proxy_tunnel_opened",channelId,openedAt:now()});
  await assert.rejects(pending,/before opening/);
});

test("normal EOF releases listeners and leaves the Agent available for another tunnel", async t => {
  const {connect,open,now,hub} = fixture(t);
  const socket = connect("a");
  const controller = new AbortController();
  const pending = open(controller.signal);
  const channelId = socket.frames.at(-1).channelId;
  socket.deliver({kind:"data_connection_agent_proxy_tunnel_opened",channelId,openedAt:now()});
  const stream = await pending;
  socket.deliver({kind:"data_connection_agent_proxy_tunnel_closed",channelId,closedAt:now()});
  assert.equal(getEventListeners(controller.signal,"abort").length,0);
  controller.abort();
  for await (const chunk of stream) assert.fail("unexpected bytes after EOF");
  assert.equal(hub.listAgents().agents[0].activeTunnels,0);
});
