const StorageCleanup = require('../models/storageCleanup.model');
const Album = require('../models/album.model');
const Message = require('../models/message.model');
const { storageService } = require('./storage.service');

class CleanupService {
  constructor() {
    this.schedulerInterval = null;
    this.isProcessing = false;
  }

  /**
   * Persist a durable record of a failed or pending B2 storage deletion.
   */
  async recordFailedCleanup({
    objectKey,
    albumId = null,
    conversationId = null,
    source,
    lastError = null,
  }) {
    if (!objectKey) return null;

    try {
      const existing = await StorageCleanup.findOne({
        objectKey,
        status: { $in: ['pending', 'failed', 'processing'] },
      });

      if (existing) {
        existing.attempts += 1;
        existing.lastError = lastError ? String(lastError) : existing.lastError;
        existing.status = existing.attempts >= existing.maxAttempts ? 'failed' : 'pending';
        existing.nextRetryAt = new Date(Date.now() + 60000 * Math.min(existing.attempts, 5));
        existing.lockedAt = null;
        existing.leaseExpiresAt = null;
        existing.lockedBy = null;
        await existing.save();
        return existing;
      }

      const item = await StorageCleanup.create({
        objectKey,
        albumId: albumId || null,
        conversationId: conversationId || null,
        source: source || 'photo_delete',
        lastError: lastError ? String(lastError) : null,
        status: 'pending',
        attempts: 1,
        maxAttempts: 5,
        nextRetryAt: new Date(Date.now() + 30000), // First retry in 30s
      });

      return item;
    } catch (err) {
      console.error('[CleanupService] Failed to record durable cleanup item:', err);
      return null;
    }
  }

  /**
   * Check whether an object key is still referenced by any album or active chat message.
   */
  async isObjectReferencedElsewhere({ objectKey, excludeAlbumId = null }) {
    if (!objectKey) return false;

    // Check Album references
    const albumQuery = {
      $or: [
        { 'photos.objectKey': objectKey },
        { 'photos.key': objectKey },
        { 'coverImage.objectKey': objectKey },
        { 'coverImage.key': objectKey },
      ],
    };

    if (excludeAlbumId) {
      albumQuery._id = { $ne: excludeAlbumId };
    }

    const albumRef = await Album.findOne(albumQuery);
    if (albumRef) return true;

    // Check Chat Message references (active, not deleted)
    const messageRef = await Message.findOne({
      'attachments.objectKey': objectKey,
      deletedAt: null,
    });
    if (messageRef) return true;

    return false;
  }

  /**
   * Atomically claim the next eligible cleanup task using findOneAndUpdate.
   * Ensures that only one worker can process a task at any given time.
   * If a worker crashed, tasks with expired leases can be claimed and recovered.
   */
  async claimNextPendingTask({ workerId, leaseDurationMs = 5 * 60 * 1000 } = {}) {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);

    const query = {
      $and: [
        { attempts: { $lt: 5 } },
        {
          $or: [
            {
              status: { $in: ['pending', 'failed'] },
              nextRetryAt: { $lte: now },
            },
            {
              status: 'processing',
              leaseExpiresAt: { $lte: now },
            },
          ],
        },
      ],
    };

    const update = {
      $set: {
        status: 'processing',
        lockedAt: now,
        leaseExpiresAt,
        lockedBy: workerId || `worker-${process.pid}`,
      },
    };

    const claimedTask = await StorageCleanup.findOneAndUpdate(query, update, {
      new: true,
      sort: { nextRetryAt: 1, createdAt: 1 },
    });

    return claimedTask;
  }

  /**
   * Process pending cleanup items in the durable queue with atomic task claiming.
   * Rechecks object references immediately before B2 deletion so referenced objects are never deleted.
   */
  async retryPendingCleanups({ limit = 20, leaseDurationMs = 5 * 60 * 1000, workerId } = {}) {
    const results = {
      total: 0,
      deleted: [],
      skipped: [],
      failed: [],
    };

    for (let i = 0; i < limit; i++) {
      const task = await this.claimNextPendingTask({ workerId, leaseDurationMs });
      if (!task) {
        break; // No more tasks ready for claiming
      }

      results.total += 1;

      try {
        // 1. Recheck object references immediately before B2 deletion
        const isReferenced = await this.isObjectReferencedElsewhere({
          objectKey: task.objectKey,
        });

        if (isReferenced) {
          // Object became or remained referenced; preserve safely
          task.status = 'completed';
          task.lockedAt = null;
          task.leaseExpiresAt = null;
          task.lockedBy = null;
          task.lastError = 'Object referenced elsewhere; preserved safely.';
          await task.save();
          results.skipped.push(task.objectKey);
          continue;
        }

        // 2. Perform B2 object deletion
        if (task.albumId) {
          await storageService.deleteAlbumObject({
            objectKey: task.objectKey,
            albumId: task.albumId.toString(),
          });
        } else if (task.conversationId) {
          await storageService.deleteObject({
            objectKey: task.objectKey,
            conversationId: task.conversationId.toString(),
          });
        } else {
          // Fallback album prefix check
          const parts = task.objectKey.split('/');
          const albumIndex = parts.indexOf('albums');
          if (albumIndex !== -1 && parts[albumIndex + 1]) {
            await storageService.deleteAlbumObject({
              objectKey: task.objectKey,
              albumId: parts[albumIndex + 1],
            });
          }
        }

        task.status = 'completed';
        task.lockedAt = null;
        task.leaseExpiresAt = null;
        task.lockedBy = null;
        task.lastError = null;
        await task.save();
        results.deleted.push(task.objectKey);
      } catch (err) {
        task.attempts += 1;
        task.lastError = err.message || 'Storage deletion failed during retry';
        task.lockedAt = null;
        task.leaseExpiresAt = null;
        task.lockedBy = null;
        task.status = task.attempts >= task.maxAttempts ? 'failed' : 'pending';
        task.nextRetryAt = new Date(Date.now() + 60000 * Math.pow(2, task.attempts));
        await task.save();
        results.failed.push({ objectKey: task.objectKey, error: err.message });
      }
    }

    return results;
  }

  /**
   * Start the automatic cleanup scheduler.
   * Runs once after MongoDB is ready and then runs recurringly every 15 minutes.
   * Prevents overlapping executions within the same process.
   */
  startScheduler({ intervalMs = 15 * 60 * 1000, leaseDurationMs = 5 * 60 * 1000 } = {}) {
    if (this.schedulerInterval) {
      return;
    }

    const runCycle = async () => {
      if (this.isProcessing) {
        console.log('[CleanupScheduler] Previous cleanup cycle still running; skipping iteration.');
        return;
      }

      this.isProcessing = true;
      try {
        await this.retryPendingCleanups({ leaseDurationMs });
      } catch (err) {
        console.error('[CleanupScheduler] Error during cleanup cycle:', err.message);
      } finally {
        this.isProcessing = false;
      }
    };

    // Run once after database connection
    runCycle().catch((err) => {
      console.error('[CleanupScheduler] Initial startup cleanup run error:', err.message);
    });

    // Schedule recurring execution every 15 minutes
    this.schedulerInterval = setInterval(runCycle, intervalMs);
    if (this.schedulerInterval.unref) {
      this.schedulerInterval.unref();
    }
    console.log(`[CleanupScheduler] Started cleanup scheduler with interval ${intervalMs}ms.`);
  }

  /**
   * Stop the cleanup scheduler gracefully on server shutdown.
   */
  stopScheduler() {
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = null;
      console.log('[CleanupScheduler] Stopped cleanup scheduler.');
    }
    this.isProcessing = false;
  }
}

const cleanupService = new CleanupService();

module.exports = {
  cleanupService,
  CleanupService,
};
