"use strict";

// NapCat-compatibility fields consumed by AstrBot plugins:
// - message events carry `real_seq` (NT msgSeq as string)
// - get_*_msg_history accepts `message_seq` (a message_id) as start and passes `reverseOrder` through

const assert = require("assert");

process.env.ROSMONTIS_QUIET = process.env.ROSMONTIS_QUIET || "1";

const onebot = require("../src/bridge_onebot.js");
const { formatNtMsgToOneBotEvent } = require("../src/onebot/event_formatter.js");
const messageActions = require("../src/actions/message_actions.js");

function groupNtMsg(msgId, msgSeq, text) {
  return {
    msgId,
    msgSeq,
    msgTime: "1730000000",
    chatType: 2,
    peerUid: "654321",
    peerUin: "654321",
    senderUid: "u_uid_100020002",
    senderUin: "100020002",
    sendNickName: "Doctor",
    elements: [{ elementType: 1, textElement: { content: text } }],
  };
}

function fakeBridge(store, invokeCalls, msgList) {
  return {
    selfUin: "100010001",
    config: { messageFormat: "array" },
    messageIdStore: store,
    uinUidStore: null,
    async invokeNt(cmd, payload) {
      invokeCalls.push({ cmd, payload });
      return { msgList: msgList.map((m) => ({ ...m })) };
    },
    async _hydrateNtMsgMedia() {},
    _formatEventForEndpoint(ev) {
      return ev;
    },
  };
}

async function runTests() {
  let passed = 0;
  async function check(name, fn) {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  }

  console.log("=== NapCat compatibility ===");

  await check("message event carries real_seq as NT msgSeq string", () => {
    const store = new onebot.MessageIdStore(50);
    const ev = formatNtMsgToOneBotEvent(groupNtMsg("7400000000000000001", "4242", "hi"), {
      selfId: "100010001",
      messageIdStore: store,
    });
    assert.strictEqual(ev.post_type, "message");
    assert.strictEqual(ev.real_seq, "4242");
    assert.ok(Number.isInteger(ev.message_id) && ev.message_id > 0);
  });

  await check("message event omits real_seq when NT msgSeq is missing", () => {
    const ev = formatNtMsgToOneBotEvent(groupNtMsg("7400000000000000002", undefined, "hi"), {
      selfId: "100010001",
    });
    assert.ok(!Object.prototype.hasOwnProperty.call(ev, "real_seq"));
  });

  await check("get_group_msg_history items carry real_seq", async () => {
    const store = new onebot.MessageIdStore(50);
    const calls = [];
    const bridge = fakeBridge(store, calls, [
      groupNtMsg("7400000000000000010", "10", "a"),
      groupNtMsg("7400000000000000011", "11", "b"),
    ]);
    const res = await messageActions.dispatch.call(bridge, "get_group_msg_history", {
      group_id: 654321,
      count: 20,
    });
    assert.deepStrictEqual(
      res.messages.map((m) => m.real_seq),
      ["10", "11"]
    );
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].payload.msgId, "0");
    assert.strictEqual(calls[0].payload.queryOrder, true);
  });

  await check("get_group_msg_history accepts message_seq (a message_id) as start", async () => {
    const store = new onebot.MessageIdStore(50);
    const startShortId = store.register({
      msgId: "7400000000000000020",
      chatType: 2,
      peerUid: "654321",
      msgSeq: "20",
    });
    const calls = [];
    const bridge = fakeBridge(store, calls, [groupNtMsg("7400000000000000019", "19", "x")]);
    await messageActions.dispatch.call(bridge, "get_group_msg_history", {
      group_id: 654321,
      message_seq: startShortId,
      count: 200,
    });
    assert.strictEqual(calls[0].payload.msgId, "7400000000000000020");
    assert.strictEqual(calls[0].payload.queryOrder, false);
    assert.strictEqual(calls[0].payload.cnt, 100);
  });

  await check("message_id takes precedence over message_seq; reverseOrder passes through", async () => {
    const store = new onebot.MessageIdStore(50);
    const a = store.register({ msgId: "7400000000000000030", chatType: 2, peerUid: "654321", msgSeq: "30" });
    const b = store.register({ msgId: "7400000000000000031", chatType: 2, peerUid: "654321", msgSeq: "31" });
    const calls = [];
    const bridge = fakeBridge(store, calls, []);
    await messageActions.dispatch.call(bridge, "get_group_msg_history", {
      group_id: 654321,
      message_id: a,
      message_seq: b,
      reverseOrder: true,
    });
    await messageActions.dispatch.call(bridge, "get_group_msg_history", {
      group_id: 654321,
      message_seq: b,
      reverse_order: true,
    });
    assert.strictEqual(calls.length, 2, "explicit start must not trigger the empty-list fallback query");
    assert.strictEqual(calls[0].payload.msgId, "7400000000000000030");
    assert.strictEqual(calls[0].payload.queryOrder, true);
    assert.strictEqual(calls[1].payload.msgId, "7400000000000000031");
    assert.strictEqual(calls[1].payload.queryOrder, true);
  });

  await check("message_seq=0 keeps latest-messages behaviour with fallback", async () => {
    const store = new onebot.MessageIdStore(50);
    const calls = [];
    const bridge = fakeBridge(store, calls, []);
    await messageActions.dispatch.call(bridge, "get_group_msg_history", {
      group_id: 654321,
      message_seq: 0,
      reverseOrder: true,
    });
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0].payload.msgId, "0");
    assert.strictEqual(calls[0].payload.queryOrder, true);
    assert.strictEqual(calls[1].payload.queryOrder, false);
  });

  console.log(`\nALL ${passed} NAPCAT COMPAT CHECKS PASSED`);
}

runTests().catch((err) => {
  console.error("NapCat compat test failed:", err);
  process.exit(1);
});
