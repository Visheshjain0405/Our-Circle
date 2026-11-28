const { describe, it, before, beforeEach, after, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { io: ioClient } = require('socket.io-client');
const mongoose = require('mongoose');

const app = require('../src/app');
const { initSocket, closeSocket } = require('../src/socket');
const { isUserOnline } = require('../src/socket/handlers/presence.handler');
const { generateAccessToken } = require('../src/utils/jwt');
const User = require('../src/models/user.model');
const Conversation = require('../src/models/conversation.model');
const Message = require('../src/models/message.model');

describe('Our Circle - Real-Time Socket.IO Events Tests', () => {
  let server;
  let serverPort;
  let testUrl;
  let activeClients = [];

  // Test users
  const member1Id = '60d0fe4f5311236168a109ca';
  const member2Id = '60d0fe4f5311236168a109cb';
  const nonMemberId = '60d0fe4f5311236168a109cc';
  const inactiveUserId = '60d0fe4f5311236168a109cd';

  const member1 = new User({
    _id: new mongoose.Types.ObjectId(member1Id),
    name: 'Vishesh Jain',
    email: 'vishesh@example.com',
    isActive: true,
  });

  const member2 = new User({
    _id: new mongoose.Types.ObjectId(member2Id),
    name: 'Sarah Connor',
    email: 'sarah@example.com',
    isActive: true,
  });

  const nonMember = new User({
    _id: new mongoose.Types.ObjectId(nonMemberId),
    name: 'Outsider User',
    email: 'outsider@example.com',
    isActive: true,
  });

  const inactiveUser = new User({
    _id: new mongoose.Types.ObjectId(inactiveUserId),
    name: 'Deactivated User',
    email: 'inactive@example.com',
    isActive: false,
  });

  const allUsers = [member1, member2, nonMember, inactiveUser];

  // Auth tokens
  const tokenMember1 = generateAccessToken({ userId: member1Id });
  const tokenMember2 = generateAccessToken({ userId: member2Id });
  const tokenNonMember = generateAccessToken({ userId: nonMemberId });
  const tokenInactive = generateAccessToken({ userId: inactiveUserId });

  // In-memory data store for Mongoose stubs
  let storeConversations = [];
  let storeMessages = [];

  // Original Mongoose methods
  const origUserFindById = User.findById;
  const origUserFind = User.find;
  const origConvFindOne = Conversation.findOne;
  const origConvFindById = Conversation.findById;
  const origConvCreate = Conversation.create;
  const origConvFindByIdAndUpdate = Conversation.findByIdAndUpdate;
  const origMsgFind = Message.find;
  const origMsgFindById = Message.findById;
  const origMsgFindOne = Message.findOne;
  const origMsgCreate = Message.create;

  function attachDocHelpers(doc) {
    if (!doc) return doc;
    doc.save = async function () {
      if (typeof this.validate === 'function') {
        await this.validate();
      }
      return this;
    };
    doc.populate = async function (path) {
      const targetPath = typeof path === 'object' ? path.path : path;
      if (targetPath === 'senderId') {
        const sId = (this.senderId?._id || this.senderId)?.toString();
        const u = allUsers.find((user) => user._id.toString() === sId);
        if (u) {
          const populatedSender = { _id: u._id, name: u.name, email: u.email, avatar: u.avatar };
          if (this._doc) this._doc.senderId = populatedSender;
          this.senderId = populatedSender;
        }
      }
      return this;
    };
    return doc;
  }

  function connectClient(token) {
    return new Promise((resolve, reject) => {
      const client = ioClient(testUrl, {
        auth: { token },
        reconnection: false,
        transports: ['websocket'],
      });
      activeClients.push(client);

      client.on('connect', () => resolve(client));
      client.on('connect_error', (err) => reject(err));
    });
  }

  before(async () => {
    // Stub User queries
    User.findById = (id) => {
      const u = allUsers.find((user) => user._id.toString() === id?.toString());
      return Promise.resolve(u || null);
    };

    User.find = (criteria) => {
      let filtered = allUsers;
      if (criteria?.isActive) {
        filtered = filtered.filter((u) => u.isActive);
      }
      return {
        select: () => Promise.resolve(filtered),
        then: (resolve) => resolve(filtered),
      };
    };

    // Stub Conversation queries
    Conversation.findOne = (criteria) => {
      let found = null;
      if (criteria?.type === 'group') {
        found = storeConversations.find((c) => c.type === 'group');
      }
      return Promise.resolve(found ? attachDocHelpers(found) : null);
    };

    Conversation.findById = (id) => {
      const found = storeConversations.find((c) => c._id.toString() === id?.toString());
      return Promise.resolve(found ? attachDocHelpers(found) : null);
    };

    Conversation.create = async (doc) => {
      const conv = new Conversation({
        ...doc,
        _id: doc._id || new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      attachDocHelpers(conv);
      storeConversations.push(conv);
      return conv;
    };

    Conversation.findByIdAndUpdate = async (id, update) => {
      const conv = storeConversations.find((c) => c._id.toString() === id.toString());
      if (conv) {
        if (update.lastMessage !== undefined) conv.lastMessage = update.lastMessage;
        if (update.lastMessageAt !== undefined) conv.lastMessageAt = update.lastMessageAt;
      }
      return conv;
    };

    // Stub Message queries
    Message.find = (query) => {
      let result = [...storeMessages];
      if (query.conversationId) {
        result = result.filter(
          (m) => m.conversationId.toString() === query.conversationId.toString()
        );
      }
      result.forEach(attachDocHelpers);
      return Promise.resolve(result);
    };

    Message.findById = (id) => {
      const found = storeMessages.find((m) => m._id.toString() === id?.toString());
      return Promise.resolve(found ? attachDocHelpers(found) : null);
    };

    Message.findOne = (query) => {
      let result = [...storeMessages];
      if (query.conversationId) {
        result = result.filter(
          (m) => m.conversationId.toString() === query.conversationId.toString()
        );
      }
      if (query.deletedAt === null) {
        result = result.filter((m) => m.deletedAt === null);
      }
      result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const found = result[0] || null;
      return {
        sort: () => Promise.resolve(found ? attachDocHelpers(found) : null),
        then: (resolve) => resolve(found ? attachDocHelpers(found) : null),
      };
    };

    Message.create = async (doc) => {
      const msg = new Message({
        ...doc,
        _id: doc._id || new mongoose.Types.ObjectId(),
        createdAt: doc.createdAt || new Date(),
        updatedAt: doc.updatedAt || new Date(),
        readBy: doc.readBy || [{ userId: doc.senderId, readAt: new Date() }],
        attachments: doc.attachments || [],
      });
      attachDocHelpers(msg);
      storeMessages.push(msg);
      return msg;
    };

    // Spin up test server with Socket.IO
    server = http.createServer(app);
    initSocket(server);

    await new Promise((resolve) => {
      server.listen(0, () => {
        serverPort = server.address().port;
        testUrl = `http://localhost:${serverPort}`;
        resolve();
      });
    });
  });

  beforeEach(() => {
    storeConversations = [];
    storeMessages = [];

    const defaultConv = new Conversation({
      _id: new mongoose.Types.ObjectId('60d0fe4f5311236168a109ff'),
      name: 'Our Circle',
      type: 'group',
      members: [member1._id, member2._id],
      lastMessage: null,
      lastMessageAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    attachDocHelpers(defaultConv);
    storeConversations.push(defaultConv);
  });

  afterEach(() => {
    activeClients.forEach((client) => {
      if (client.connected) client.disconnect();
      client.close();
    });
    activeClients = [];
  });

  after(async () => {
    User.findById = origUserFindById;
    User.find = origUserFind;
    Conversation.findOne = origConvFindOne;
    Conversation.findById = origConvFindById;
    Conversation.create = origConvCreate;
    Conversation.findByIdAndUpdate = origConvFindByIdAndUpdate;
    Message.find = origMsgFind;
    Message.findById = origMsgFindById;
    Message.findOne = origMsgFindOne;
    Message.create = origMsgCreate;

    await closeSocket();
    await new Promise((resolve) => server.close(resolve));
  });

  // ----------------------------------------------------
  // Test 1 & 2: Room Joining (Unauthorized & Authorized)
  // ----------------------------------------------------
  it('1. should reject unauthorized room joining for non-member', async () => {
    const client = await connectClient(tokenNonMember);

    const result = await new Promise((resolve) => {
      client.emit(
        'join_conversation',
        { conversationId: storeConversations[0]._id.toString() },
        (res) => resolve(res)
      );
    });

    assert.strictEqual(result.success, false);
    assert.ok(result.error.includes('Access denied'));
  });

  it('2. should permit authorized room joining for conversation member', async () => {
    const client = await connectClient(tokenMember1);

    const result = await new Promise((resolve) => {
      client.emit(
        'join_conversation',
        { conversationId: storeConversations[0]._id.toString() },
        (res) => resolve(res)
      );
    });

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.conversationId, storeConversations[0]._id.toString());
    assert.strictEqual(result.room, `conversation:${storeConversations[0]._id.toString()}`);
  });

  // ----------------------------------------------------
  // Test 3, 4 & 5: Message Sending, Broadcast & Acknowledgement
  // ----------------------------------------------------
  it('3. should persist message in MongoDB when sent via Socket.IO', async () => {
    const client = await connectClient(tokenMember1);
    await new Promise((resolve) => client.emit('join_conversation', {}, resolve));

    const ack = await new Promise((resolve) => {
      client.emit(
        'send_message',
        {
          conversationId: storeConversations[0]._id.toString(),
          type: 'text',
          text: 'Hello from socket!',
          clientMsgId: 'client-temp-1',
        },
        resolve
      );
    });

    assert.strictEqual(ack.success, true);
    assert.strictEqual(ack.clientMsgId, 'client-temp-1');
    assert.strictEqual(storeMessages.length, 1);
    assert.strictEqual(storeMessages[0].text, 'Hello from socket!');
  });

  it('4. should broadcast new_message to other members in the conversation room', async () => {
    const client1 = await connectClient(tokenMember1);
    const client2 = await connectClient(tokenMember2);

    // Both join conversation room
    await new Promise((resolve) => client1.emit('join_conversation', {}, resolve));
    await new Promise((resolve) => client2.emit('join_conversation', {}, resolve));

    // Client2 listens for new_message
    const messagePromise = new Promise((resolve) => {
      client2.on('new_message', (msg) => resolve(msg));
    });

    // Client1 sends message
    client1.emit('send_message', {
      type: 'text',
      text: 'Broadcast testing message',
      clientMsgId: 'msg-broadcast-1',
    });

    const received = await messagePromise;
    assert.strictEqual(received.text, 'Broadcast testing message');
    assert.strictEqual(received.clientMsgId, 'msg-broadcast-1');
    assert.strictEqual(received.conversationId.toString(), storeConversations[0]._id.toString());
  });

  it('5. should acknowledge successful delivery to the sender', async () => {
    const client = await connectClient(tokenMember1);
    await new Promise((resolve) => client.emit('join_conversation', {}, resolve));

    const ack = await new Promise((resolve) => {
      client.emit(
        'send_message',
        {
          type: 'text',
          text: 'Acknowledgement test',
          clientMsgId: 'ack-test-123',
        },
        resolve
      );
    });

    assert.strictEqual(ack.success, true);
    assert.ok(ack.data);
    assert.strictEqual(ack.data.text, 'Acknowledgement test');
    assert.strictEqual(ack.clientMsgId, 'ack-test-123');
  });

  // ----------------------------------------------------
  // Test 6: Duplicate Message Prevention
  // ----------------------------------------------------
  it('6. should prevent duplicate message creation using clientMsgId idempotency', async () => {
    const client = await connectClient(tokenMember1);
    await new Promise((resolve) => client.emit('join_conversation', {}, resolve));

    const idempotencyId = 'idempotent-key-999';

    // First attempt
    const ack1 = await new Promise((resolve) => {
      client.emit(
        'send_message',
        { type: 'text', text: 'Idempotency test', clientMsgId: idempotencyId },
        resolve
      );
    });
    assert.strictEqual(ack1.success, true);
    assert.strictEqual(storeMessages.length, 1);

    // Second attempt with exact same clientMsgId
    const ack2 = await new Promise((resolve) => {
      client.emit(
        'send_message',
        { type: 'text', text: 'Idempotency test', clientMsgId: idempotencyId },
        resolve
      );
    });

    assert.strictEqual(ack2.success, true);
    assert.strictEqual(ack2.duplicate, true);
    // Verified: No second message was persisted in the database
    assert.strictEqual(storeMessages.length, 1);
  });

  // ----------------------------------------------------
  // Test 7: Typing Start and Stop
  // ----------------------------------------------------
  it('7. should broadcast typing_start and typing_stop without broadcasting back to sender', async () => {
    const client1 = await connectClient(tokenMember1);
    const client2 = await connectClient(tokenMember2);

    await new Promise((resolve) => client1.emit('join_conversation', {}, resolve));
    await new Promise((resolve) => client2.emit('join_conversation', {}, resolve));

    let senderReceivedTyping = false;
    client1.on('typing_start', () => {
      senderReceivedTyping = true;
    });

    const typingStartPromise = new Promise((resolve) => {
      client2.on('typing_start', (data) => resolve(data));
    });

    client1.emit('typing_start', {
      conversationId: storeConversations[0]._id.toString(),
    });

    const typingData = await typingStartPromise;
    assert.strictEqual(typingData.user._id.toString(), member1Id);
    assert.strictEqual(typingData.user.name, 'Vishesh Jain');
    assert.strictEqual(senderReceivedTyping, false, 'Sender must not receive their own typing event');

    // Test typing_stop
    const typingStopPromise = new Promise((resolve) => {
      client2.on('typing_stop', (data) => resolve(data));
    });

    client1.emit('typing_stop', {
      conversationId: storeConversations[0]._id.toString(),
    });

    const stopData = await typingStopPromise;
    assert.strictEqual(stopData.user._id.toString(), member1Id);
  });

  // ----------------------------------------------------
  // Test 8: Read Receipts
  // ----------------------------------------------------
  it('8. should update read receipt and broadcast message_read to conversation members', async () => {
    const client1 = await connectClient(tokenMember1);
    const client2 = await connectClient(tokenMember2);

    await new Promise((resolve) => client1.emit('join_conversation', {}, resolve));
    await new Promise((resolve) => client2.emit('join_conversation', {}, resolve));

    // Create a message sent by Member 1
    const msg = await Message.create({
      conversationId: storeConversations[0]._id,
      senderId: member1._id,
      type: 'text',
      text: 'Please read me',
    });

    const readPromise = new Promise((resolve) => {
      client1.on('message_read', (data) => resolve(data));
    });

    // Member 2 marks message as read
    client2.emit('mark_read', { messageId: msg._id.toString() });

    const readData = await readPromise;
    assert.strictEqual(readData.messageId, msg._id.toString());
    assert.strictEqual(readData.reader._id.toString(), member2Id);

    // Verify in database store
    const updatedMsg = storeMessages.find((m) => m._id.toString() === msg._id.toString());
    const member2Receipt = updatedMsg.readBy.find((r) => r.userId.toString() === member2Id);
    assert.ok(member2Receipt);
  });

  // ----------------------------------------------------
  // Test 9: Multiple Connected Devices for One User
  // ----------------------------------------------------
  it('9. should support multiple connected devices for one user without premature offline status', async () => {
    // Connect Device A
    const deviceA = await connectClient(tokenMember1);
    assert.strictEqual(isUserOnline(member1Id), true);

    // Connect Device B
    const deviceB = await connectClient(tokenMember1);
    assert.strictEqual(isUserOnline(member1Id), true);

    // Disconnect Device A
    deviceA.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Device B is still connected; user must still be online!
    assert.strictEqual(isUserOnline(member1Id), true);

    // Disconnect Device B
    deviceB.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Both disconnected; user is now offline
    assert.strictEqual(isUserOnline(member1Id), false);
  });

  // ----------------------------------------------------
  // Test 10: Presence Changes on Connect / Disconnect
  // ----------------------------------------------------
  it('10. should broadcast user_online on initial connect and user_offline on full disconnect', async () => {
    const observer = await connectClient(tokenMember2);

    const onlinePromise = new Promise((resolve) => {
      observer.on('user_online', (data) => resolve(data));
    });

    // Member 1 connects
    const member1Socket = await connectClient(tokenMember1);
    const onlineData = await onlinePromise;
    assert.strictEqual(onlineData.userId, member1Id);
    assert.strictEqual(onlineData.user.name, 'Vishesh Jain');

    // Member 1 disconnects
    const offlinePromise = new Promise((resolve) => {
      observer.on('user_offline', (data) => resolve(data));
    });

    member1Socket.disconnect();
    const offlineData = await offlinePromise;
    assert.strictEqual(offlineData.userId, member1Id);
  });

  // ----------------------------------------------------
  // Test 11: Message Edit Broadcast
  // ----------------------------------------------------
  it('11. should broadcast message_updated when owner edits message', async () => {
    const client1 = await connectClient(tokenMember1);
    const client2 = await connectClient(tokenMember2);

    await new Promise((resolve) => client1.emit('join_conversation', {}, resolve));
    await new Promise((resolve) => client2.emit('join_conversation', {}, resolve));

    const msg = await Message.create({
      conversationId: storeConversations[0]._id,
      senderId: member1._id,
      type: 'text',
      text: 'Original message text',
    });

    const updatePromise = new Promise((resolve) => {
      client2.on('message_updated', (updated) => resolve(updated));
    });

    client1.emit('edit_message', {
      messageId: msg._id.toString(),
      text: 'Edited via socket!',
    });

    const updated = await updatePromise;
    assert.strictEqual(updated._id.toString(), msg._id.toString());
    assert.strictEqual(updated.text, 'Edited via socket!');
    assert.ok(updated.editedAt);
  });

  // ----------------------------------------------------
  // Test 12: Message Delete Broadcast
  // ----------------------------------------------------
  it('12. should broadcast message_deleted when owner deletes message', async () => {
    const client1 = await connectClient(tokenMember1);
    const client2 = await connectClient(tokenMember2);

    await new Promise((resolve) => client1.emit('join_conversation', {}, resolve));
    await new Promise((resolve) => client2.emit('join_conversation', {}, resolve));

    const msg = await Message.create({
      conversationId: storeConversations[0]._id,
      senderId: member1._id,
      type: 'text',
      text: 'To be deleted',
    });

    const deletePromise = new Promise((resolve) => {
      client2.on('message_deleted', (deleted) => resolve(deleted));
    });

    client1.emit('delete_message', {
      messageId: msg._id.toString(),
    });

    const deleted = await deletePromise;
    assert.strictEqual(deleted.messageId, msg._id.toString());
    assert.ok(deleted.deletedAt);

    // Verify soft-deletion in store
    const found = storeMessages.find((m) => m._id.toString() === msg._id.toString());
    assert.ok(found.deletedAt);
    assert.strictEqual(found.text, null);

    // Repeated deletion should fail safely
    const repeatedResult = await new Promise((resolve) => {
      client1.emit('delete_message', { messageId: msg._id.toString() }, resolve);
    });
    assert.strictEqual(repeatedResult.success, false);
    assert.ok(repeatedResult.error.includes('Message not found'));
  });

  // ----------------------------------------------------
  // Test 13: Inactive User Rejection
  // ----------------------------------------------------
  it('13. should reject socket connection for deactivated/inactive user', async () => {
    await assert.rejects(
      async () => await connectClient(tokenInactive),
      /Authentication error: Account deactivated\./
    );
  });

  // ----------------------------------------------------
  // Task 4: Security & Reliability Audit Verification Tests
  // ----------------------------------------------------
  describe('Task 4: Security & Reliability Audit Scenarios', () => {
    it('should handle concurrent duplicate message requests without creating duplicate database records', async () => {
      const client = await connectClient(tokenMember1);
      await new Promise((resolve) => client.emit('join_conversation', {}, resolve));

      const concurrentKey = 'concurrent-msg-race-1';

      // Send two identical send_message requests concurrently in the exact same event tick
      const [res1, res2] = await Promise.all([
        new Promise((resolve) =>
          client.emit(
            'send_message',
            { type: 'text', text: 'Concurrent race test', clientMsgId: concurrentKey },
            resolve
          )
        ),
        new Promise((resolve) =>
          client.emit(
            'send_message',
            { type: 'text', text: 'Concurrent race test', clientMsgId: concurrentKey },
            resolve
          )
        ),
      ]);

      assert.strictEqual(res1.success, true);
      assert.strictEqual(res2.success, true);
      // Exactly one must be marked duplicate
      assert.ok(res1.duplicate || res2.duplicate);
      // Verified: Exactly ONE database record was created in store
      assert.strictEqual(storeMessages.length, 1);
      assert.strictEqual(storeMessages[0].text, 'Concurrent race test');
    });

    it('should allow different users to use the same clientMsgId independently', async () => {
      const client1 = await connectClient(tokenMember1);
      const client2 = await connectClient(tokenMember2);

      await new Promise((resolve) => client1.emit('join_conversation', {}, resolve));
      await new Promise((resolve) => client2.emit('join_conversation', {}, resolve));

      const sharedKey = 'client-id-user-independent-1';

      const res1 = await new Promise((resolve) =>
        client1.emit(
          'send_message',
          { type: 'text', text: 'Message from Member 1', clientMsgId: sharedKey },
          resolve
        )
      );

      const res2 = await new Promise((resolve) =>
        client2.emit(
          'send_message',
          { type: 'text', text: 'Message from Member 2', clientMsgId: sharedKey },
          resolve
        )
      );

      assert.strictEqual(res1.success, true);
      assert.strictEqual(res2.success, true);
      assert.strictEqual(res1.duplicate, undefined);
      assert.strictEqual(res2.duplicate, undefined);
      // Both messages must exist independently with distinct senders
      assert.strictEqual(storeMessages.length, 2);
      assert.strictEqual(storeMessages[0].senderId._id.toString(), member1Id);
      assert.strictEqual(storeMessages[1].senderId._id.toString(), member2Id);
    });

    it('should isolate presence events so non-circle users cannot observe or broadcast presence', async () => {
      const circleObserver = await connectClient(tokenMember1);
      let circleReceivedNonMemberOnline = false;
      circleObserver.on('user_online', (data) => {
        if (data.userId === nonMemberId) {
          circleReceivedNonMemberOnline = true;
        }
      });

      // Non-member connects
      const nonMemberClient = await connectClient(tokenNonMember);

      let nonMemberReceivedCircleOnline = false;
      nonMemberClient.on('user_online', (data) => {
        if (data.userId === member2Id) {
          nonMemberReceivedCircleOnline = true;
        }
      });

      // Member 2 connects
      const member2Client = await connectClient(tokenMember2);

      await new Promise((resolve) => setTimeout(resolve, 50));

      // Circle observer must NOT have received presence for non-member
      assert.strictEqual(circleReceivedNonMemberOnline, false);
      // Non-member must NOT have received presence for member2
      assert.strictEqual(nonMemberReceivedCircleOnline, false);

      // Non-member querying get_online_users must be rejected
      const queryResult = await new Promise((resolve) =>
        nonMemberClient.emit('get_online_users', resolve)
      );
      assert.strictEqual(queryResult.success, false);
      assert.ok(queryResult.error.includes('Access denied'));

      member2Client.disconnect();
    });

    it('should handle invalid or null payloads safely without crashing server', async () => {
      const client = await connectClient(tokenMember1);

      // Null payload to send_message
      const res1 = await new Promise((resolve) => client.emit('send_message', null, resolve));
      assert.strictEqual(res1.success, false);
      assert.ok(res1.error.includes('empty'));

      // Non-object payload to edit_message
      const res2 = await new Promise((resolve) => client.emit('edit_message', 'bad-input', resolve));
      assert.strictEqual(res2.success, false);
      assert.ok(res2.error.includes('required'));

      // Non-object payload to delete_message
      const res3 = await new Promise((resolve) => client.emit('delete_message', 12345, resolve));
      assert.strictEqual(res3.success, false);
      assert.ok(res3.error.includes('required'));
    });

    it('should reject non-member from typing_start and leave_conversation', async () => {
      const nonMemberClient = await connectClient(tokenNonMember);

      const typingRes = await new Promise((resolve) =>
        nonMemberClient.emit(
          'typing_start',
          { conversationId: storeConversations[0]._id.toString() },
          resolve
        )
      );
      assert.strictEqual(typingRes.success, false);
      assert.ok(typingRes.error.includes('Access denied'));

      const leaveRes = await new Promise((resolve) =>
        nonMemberClient.emit(
          'leave_conversation',
          { conversationId: storeConversations[0]._id.toString() },
          resolve
        )
      );
      assert.strictEqual(leaveRes.success, false);
      assert.ok(leaveRes.error.includes('Access denied'));
    });

    it('should prevent editing already deleted messages', async () => {
      const client = await connectClient(tokenMember1);
      await new Promise((resolve) => client.emit('join_conversation', {}, resolve));

      const msg = await Message.create({
        conversationId: storeConversations[0]._id,
        senderId: member1._id,
        type: 'text',
        text: 'Soon to be deleted',
      });

      // Delete message
      await new Promise((resolve) =>
        client.emit('delete_message', { messageId: msg._id.toString() }, resolve)
      );

      // Attempt to edit deleted message
      const editRes = await new Promise((resolve) =>
        client.emit(
          'edit_message',
          { messageId: msg._id.toString(), text: 'Zombie edit' },
          resolve
        )
      );

      assert.strictEqual(editRes.success, false);
      assert.ok(editRes.error.includes('not found'));
    });
  });
});
