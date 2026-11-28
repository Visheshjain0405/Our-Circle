const { describe, it, beforeEach, afterEach, before, after } = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');

const StorageCleanup = require('../src/models/storageCleanup.model');
const { CleanupService } = require('../src/services/cleanup.service');
const { storageService } = require('../src/services/storage.service');

describe('Our Circle - B2 Storage Cleanup Worker & Scheduler Tests', () => {
  let mockCleanups = [];
  let deletedB2Keys = [];
  let cleanupService;

  // Preserve originals
  const origFindOne = StorageCleanup.findOne;
  const origCreate = StorageCleanup.create;
  const origFind = StorageCleanup.find;
  const origFindOneAndUpdate = StorageCleanup.findOneAndUpdate;
  let customStorageDeleter = null;

  const attachHelpers = (doc) => {
    if (!doc) return doc;
    doc.save = async function () {
      return this;
    };
    return doc;
  };

  before(() => {
    // Mock StorageCleanup Mongoose methods with in-memory atomic emulation
    StorageCleanup.create = async (doc) => {
      const item = new StorageCleanup({
        ...doc,
        _id: doc._id || new mongoose.Types.ObjectId(),
        status: doc.status || 'pending',
        attempts: doc.attempts || 1,
        maxAttempts: doc.maxAttempts || 5,
        nextRetryAt: doc.nextRetryAt || new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      attachHelpers(item);
      mockCleanups.push(item);
      return item;
    };

    StorageCleanup.findOne = async (query) => {
      let result = [...mockCleanups];
      if (query?.objectKey) {
        result = result.filter((c) => c.objectKey === query.objectKey);
      }
      if (query?.status?.$in) {
        result = result.filter((c) => query.status.$in.includes(c.status));
      }
      const found = result[0] || null;
      return found ? attachHelpers(found) : null;
    };

    // Atomic findOneAndUpdate simulation
    StorageCleanup.findOneAndUpdate = async (query, update, options) => {
      const now = new Date();

      const candidate = mockCleanups.find((c) => {
        // attempts limit check
        if (query?.$and) {
          const attemptsCond = query.$and.find((cond) => cond.attempts?.$lt !== undefined);
          if (attemptsCond && c.attempts >= attemptsCond.attempts.$lt) {
            return false;
          }
        }

        // status & time conditions
        if (['pending', 'failed'].includes(c.status)) {
          return !c.nextRetryAt || c.nextRetryAt <= now;
        }

        if (c.status === 'processing') {
          return c.leaseExpiresAt && c.leaseExpiresAt <= now;
        }

        return false;
      });

      if (!candidate) return null;

      if (update?.$set) {
        Object.assign(candidate, update.$set);
      }

      attachHelpers(candidate);
      return candidate;
    };

    storageService._customAlbumObjectDeleter = async ({ objectKey, albumId }) => {
      if (customStorageDeleter) {
        return await customStorageDeleter({ objectKey, albumId });
      }
      deletedB2Keys.push(objectKey);
      return true;
    };
  });

  after(() => {
    StorageCleanup.findOne = origFindOne;
    StorageCleanup.create = origCreate;
    StorageCleanup.find = origFind;
    StorageCleanup.findOneAndUpdate = origFindOneAndUpdate;
    storageService._customAlbumObjectDeleter = null;
  });

  beforeEach(() => {
    mockCleanups = [];
    deletedB2Keys = [];
    customStorageDeleter = null;
    cleanupService = new CleanupService();
  });

  afterEach(() => {
    if (cleanupService) {
      cleanupService.stopScheduler();
    }
  });

  // 1. Cleanup runs once after successful database startup
  it('1. Cleanup runs once after successful database startup', async () => {
    let runsCount = 0;
    cleanupService.retryPendingCleanups = async () => {
      runsCount += 1;
      return { total: 0, deleted: [], skipped: [], failed: [] };
    };

    cleanupService.startScheduler({ intervalMs: 60000 });

    // Allow the startup promise tick to execute
    await new Promise((resolve) => setImmediate(resolve));

    assert.strictEqual(runsCount, 1, 'Cleanup should run once immediately upon scheduler start');
  });

  // 2. Recurring cleanup scheduling
  it('2. Recurring cleanup scheduling triggers periodically', async () => {
    let runsCount = 0;
    cleanupService.retryPendingCleanups = async () => {
      runsCount += 1;
      return { total: 0, deleted: [], skipped: [], failed: [] };
    };

    // Use a short interval for testing recurring scheduling
    cleanupService.startScheduler({ intervalMs: 25 });

    await new Promise((resolve) => setTimeout(resolve, 85));
    cleanupService.stopScheduler();

    assert.ok(runsCount >= 3, `Expected at least 3 runs (initial + periodic), got ${runsCount}`);
  });

  // 3. No overlapping cleanup runs
  it('3. No overlapping cleanup runs within the same server process', async () => {
    let concurrentCount = 0;
    let maxConcurrent = 0;

    cleanupService.retryPendingCleanups = async () => {
      concurrentCount += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrentCount);
      // Simulate long-running cleanup
      await new Promise((resolve) => setTimeout(resolve, 40));
      concurrentCount -= 1;
      return { total: 0, deleted: [], skipped: [], failed: [] };
    };

    cleanupService.startScheduler({ intervalMs: 10 });

    await new Promise((resolve) => setTimeout(resolve, 60));
    cleanupService.stopScheduler();

    assert.strictEqual(maxConcurrent, 1, 'Concurrent runs must not exceed 1 (no overlapping)');
  });

  // 4. Atomic task claiming
  it('4. Atomic task claiming sets status processing and lease', async () => {
    const albumId = new mongoose.Types.ObjectId();
    const task = await StorageCleanup.create({
      objectKey: `our-circle/albums/${albumId}/2026/11/photo1.png`,
      albumId,
      source: 'photo_delete',
      status: 'pending',
      attempts: 1,
      maxAttempts: 5,
      nextRetryAt: new Date(Date.now() - 5000),
    });

    const claimed = await cleanupService.claimNextPendingTask({
      workerId: 'worker-alpha',
      leaseDurationMs: 60000,
    });

    assert.ok(claimed, 'Task should be claimed');
    assert.strictEqual(claimed._id.toString(), task._id.toString());
    assert.strictEqual(claimed.status, 'processing');
    assert.strictEqual(claimed.lockedBy, 'worker-alpha');
    assert.ok(claimed.lockedAt instanceof Date);
    assert.ok(claimed.leaseExpiresAt instanceof Date);
    assert.ok(claimed.leaseExpiresAt.getTime() > Date.now());
  });

  // 5. Two workers cannot process the same task simultaneously
  it('5. Two workers cannot process the same task simultaneously (competing claims)', async () => {
    const albumId = new mongoose.Types.ObjectId();
    await StorageCleanup.create({
      objectKey: `our-circle/albums/${albumId}/2026/11/only-one.png`,
      albumId,
      source: 'photo_delete',
      status: 'pending',
      attempts: 1,
      maxAttempts: 5,
      nextRetryAt: new Date(Date.now() - 1000),
    });

    // Worker 1 and Worker 2 try to claim concurrently
    const [claimed1, claimed2] = await Promise.all([
      cleanupService.claimNextPendingTask({ workerId: 'worker-1', leaseDurationMs: 60000 }),
      cleanupService.claimNextPendingTask({ workerId: 'worker-2', leaseDurationMs: 60000 }),
    ]);

    // Exactly one worker must receive the task, and the other gets null
    const claimedCount = (claimed1 ? 1 : 0) + (claimed2 ? 1 : 0);
    assert.strictEqual(claimedCount, 1, 'Only one worker must succeed in claiming the single task');
  });

  // 6. A crashed worker's expired processing lease can be recovered
  it('6. A crashed worker expired processing lease can be recovered by a healthy worker', async () => {
    const albumId = new mongoose.Types.ObjectId();
    const crashedTime = new Date(Date.now() - 120000); // 2 minutes ago
    const expiredLeaseTime = new Date(Date.now() - 10000); // Expired 10s ago

    const abandonedTask = await StorageCleanup.create({
      objectKey: `our-circle/albums/${albumId}/2026/11/crashed.png`,
      albumId,
      source: 'photo_delete',
      status: 'processing',
      attempts: 1,
      maxAttempts: 5,
      lockedBy: 'crashed-worker-pid-9999',
      lockedAt: crashedTime,
      leaseExpiresAt: expiredLeaseTime,
    });

    // Healthy worker tries to claim
    const recovered = await cleanupService.claimNextPendingTask({
      workerId: 'healthy-worker-pid-1234',
      leaseDurationMs: 60000,
    });

    assert.ok(recovered, 'Expired lease task must be recovered');
    assert.strictEqual(recovered._id.toString(), abandonedTask._id.toString());
    assert.strictEqual(recovered.status, 'processing');
    assert.strictEqual(recovered.lockedBy, 'healthy-worker-pid-1234');
    assert.ok(recovered.leaseExpiresAt.getTime() > Date.now());
  });

  // 7. Maximum retry attempts transition a task to failed
  it('7. Maximum retry attempts transition a task to failed and stop processing', async () => {
    const albumId = new mongoose.Types.ObjectId();
    await StorageCleanup.create({
      objectKey: `our-circle/albums/${albumId}/2026/11/failing.png`,
      albumId,
      source: 'photo_delete',
      status: 'pending',
      attempts: 4, // 4 attempts already made
      maxAttempts: 5,
      nextRetryAt: new Date(Date.now() - 5000),
    });

    customStorageDeleter = async () => {
      throw new Error('Persistent 503 B2 Service Unavailable');
    };

    cleanupService.isObjectReferencedElsewhere = async () => false;

    const result = await cleanupService.retryPendingCleanups({ limit: 1 });

    assert.strictEqual(result.total, 1);
    assert.strictEqual(result.failed.length, 1);

    const task = mockCleanups[0];
    assert.strictEqual(task.attempts, 5);
    assert.strictEqual(task.status, 'failed', 'Task reaching maxAttempts must become failed');

    // Trying to claim again should return null because attempts >= maxAttempts
    const nextClaim = await cleanupService.claimNextPendingTask({ workerId: 'worker-1' });
    assert.strictEqual(nextClaim, null, 'Exhausted failed tasks cannot be claimed again');
  });

  // 8. Failed tasks retain useful error information
  it('8. Failed tasks retain useful error information in lastError', async () => {
    const albumId = new mongoose.Types.ObjectId();
    const key = `our-circle/albums/${albumId}/2026/11/err-info.png`;
    await StorageCleanup.create({
      objectKey: key,
      albumId,
      source: 'photo_delete',
      status: 'pending',
      attempts: 1,
      maxAttempts: 5,
      nextRetryAt: new Date(Date.now() - 1000),
    });

    const expectedErrorMsg = 'Backblaze B2 connection reset by peer (ETIMEDOUT)';
    customStorageDeleter = async () => {
      throw new Error(expectedErrorMsg);
    };

    cleanupService.isObjectReferencedElsewhere = async () => false;

    await cleanupService.retryPendingCleanups({ limit: 1 });

    const task = mockCleanups[0];
    assert.strictEqual(task.lastError, expectedErrorMsg);
    assert.strictEqual(task.lockedBy, null, 'Lock should be released on failure');
    assert.strictEqual(task.leaseExpiresAt, null);
  });

  // 9. Referenced objects are never deleted
  it('9. Referenced objects are never deleted from B2 storage and marked completed safely', async () => {
    const albumId = new mongoose.Types.ObjectId();
    const key = `our-circle/albums/${albumId}/2026/11/shared-photo.png`;
    await StorageCleanup.create({
      objectKey: key,
      albumId,
      source: 'photo_delete',
      status: 'pending',
      attempts: 1,
      maxAttempts: 5,
      nextRetryAt: new Date(Date.now() - 1000),
    });

    // Object is still referenced elsewhere
    cleanupService.isObjectReferencedElsewhere = async () => true;

    const result = await cleanupService.retryPendingCleanups({ limit: 1 });

    assert.strictEqual(result.total, 1);
    assert.strictEqual(result.skipped.length, 1);
    assert.strictEqual(result.deleted.length, 0);
    assert.strictEqual(deletedB2Keys.length, 0, 'No B2 deletion should occur for referenced objects');

    const task = mockCleanups[0];
    assert.strictEqual(task.status, 'completed');
    assert.match(task.lastError, /preserved safely/i);
    assert.strictEqual(task.lockedBy, null);
  });

  // 10. Successful tasks become completed
  it('10. Successful tasks become completed and remove locks', async () => {
    const albumId = new mongoose.Types.ObjectId();
    const key = `our-circle/albums/${albumId}/2026/11/success.png`;
    await StorageCleanup.create({
      objectKey: key,
      albumId,
      source: 'photo_delete',
      status: 'pending',
      attempts: 1,
      maxAttempts: 5,
      nextRetryAt: new Date(Date.now() - 1000),
    });

    cleanupService.isObjectReferencedElsewhere = async () => false;

    const result = await cleanupService.retryPendingCleanups({ limit: 1 });

    assert.strictEqual(result.total, 1);
    assert.strictEqual(result.deleted.length, 1);
    assert.strictEqual(deletedB2Keys.length, 1);
    assert.strictEqual(deletedB2Keys[0], key);

    const task = mockCleanups[0];
    assert.strictEqual(task.status, 'completed');
    assert.strictEqual(task.lastError, null);
    assert.strictEqual(task.lockedBy, null);
    assert.strictEqual(task.leaseExpiresAt, null);
    assert.strictEqual(task.lockedAt, null);

    // Completed task cannot be claimed again
    const nextClaim = await cleanupService.claimNextPendingTask({ workerId: 'worker-1' });
    assert.strictEqual(nextClaim, null, 'Completed tasks cannot be claimed again');
  });
});
